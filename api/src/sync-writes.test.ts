import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CfSubmission } from 'shared/cf';
import { runCfQueue } from './cf-queue';
import { ingestRoutes } from './ingest';

// No Codeforces calls and no 2 s gaps: the reader returns what this test has "submitted".
const submitted = new Map<string, CfSubmission[]>();
vi.mock('./cf', () => ({
  CfError: class extends Error {},
  fetchUserStatus: async (handle: string) => (submitted.get(handle) ?? []).slice(-10),
  fetchContestStatus: async () => [],
  fetchRatingHistory: async () => [{ contestId: 1, ratingUpdateTimeSeconds: 1, oldRating: 1200, newRating: 1250 }],
  fetchUserInfo: async () => [{ handle: 'x', rating: 1200 }],
}));

// Runs on a real local D1 and adds up `meta.rows_written` (index entries included, as D1 bills them) from every statement the code runs.
const MEMBERS = 100;
const HOUR = 3600;
const START = 1_800_000_000;
const LANES = ['cc', 'atcoder', 'leetcode'];
// ARCHITECTURE.md budgets about 900 new solves a day for 100 members: 60% Codeforces, the rest split over the other three.
const SOLVES_PER_DAY = 900;
const CF_SHARE = 0.6;
const NEW_SOLVES_PER_HOUR = 36;
const LIMIT = 16_000;

let dir: string;
let rowsWritten = 0;
let dispose: () => Promise<void>;
let env: { DB: D1Database; INGEST_SECRET: string };
let rawDb: D1Database;

function counting(db: D1Database): D1Database {
  const real = new WeakMap<object, D1PreparedStatement>();
  const add = <T extends D1Result>(result: T): T => {
    rowsWritten += result.meta.rows_written;
    return result;
  };
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, key) {
        if (key === 'bind') return (...values: unknown[]) => wrap(target.bind(...values));
        if (key === 'run' || key === 'all') return async () => add(await target[key]());
        return Reflect.get(target, key).bind(target);
      },
    });
    real.set(proxy, statement);
    return proxy;
  };
  return new Proxy(db, {
    get(target, key) {
      if (key === 'prepare') return (sql: string) => wrap(target.prepare(sql));
      if (key === 'batch') return async (statements: D1PreparedStatement[]) => (await target.batch(statements.map((s) => real.get(s) ?? s))).map(add);
      return Reflect.get(target, key).bind(target);
    },
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sync-writes-'));
  const wrangler = (args: string[]) => execFileSync('pnpm', ['exec', 'wrangler', ...args, '--persist-to', dir], { cwd: process.cwd(), stdio: 'ignore', env: { ...process.env, CI: '1' } });
  wrangler(['d1', 'migrations', 'apply', 'cp-tracker', '--local']);
  const users = Array.from({ length: MEMBERS }, (_, i) => `(${i + 1}, 'u${i + 1}@test.dev', 'U${i + 1}', 'u${i + 1}', 2024, 'student', 1200, 'done', 1)`).join(',');
  const handles = Array.from({ length: MEMBERS }, (_, i) =>
    ['cf', ...LANES].map((platform) => `(${i + 1}, '${platform}', '${platform}${i + 1}', 1, 'approved', ${platform === 'cf' ? START - HOUR : 'NULL'})`).join(','),
  ).join(',');
  // Everyone solved this week, so every member counts as active: the worst case for "active members every run".
  const solves = Array.from({ length: MEMBERS }, (_, i) => `(${i + 1}, 'cf', 'old${i + 1}', ${START - HOUR}, 1000, 1)`).join(',');
  wrangler([
    'd1',
    'execute',
    'cp-tracker',
    '--local',
    '--command',
    `INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES ${users};
     INSERT INTO handles (user_id, platform, handle, approved_at, status, last_seen_submission) VALUES ${handles};
     INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES ${solves}`,
  ]);
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: { path: join(dir, 'v3') } });
  dispose = proxy.dispose;
  rawDb = proxy.env.DB;
  env = { DB: counting(rawDb), INGEST_SECRET: 's' };
}, 120_000);

afterAll(async () => {
  await dispose?.();
  rmSync(dir, { recursive: true, force: true });
});

describe('sync writes', () => {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext;
  const ingest = (path: string, body?: unknown) =>
    ingestRoutes.request(path, { method: body ? 'POST' : 'GET', headers: { 'X-Ingest-Secret': 's', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, env, ctx);
  let serial = 0;
  let clock = START;

  // One simulated hour: 60 cron minutes and 12 five-minute solve jobs per lane. Returns the rows written.
  async function simulateHour(newSolves: number): Promise<number> {
    const before = rowsWritten;
    const perLane = Math.floor(newSolves * (1 - CF_SHARE) / LANES.length);
    for (let minute = 0; minute < 60; minute += 1) {
      clock += 60;
      if (minute < Math.round(newSolves * CF_SHARE)) {
        const user = ((serial * 7) % MEMBERS) + 1;
        serial += 1;
        // The nightly problem-set sync has already imported Codeforces problems, so their rows exist (not counted).
        await rawDb.prepare(`INSERT INTO problems (platform, problem_id, name, rating, tags, url) VALUES ('cf', ?1, ?2, 1200, '["dp"]', 'https://codeforces.com/contest/' || ?3 || '/problem/A')`).bind(`${1000 + serial}A`, `P${serial}`, 1000 + serial).run();
        submitted.set(`cf${user}`, [
          ...(submitted.get(`cf${user}`) ?? []),
          { id: serial, creationTimeSeconds: clock - 20, verdict: 'OK', problem: { contestId: 1000 + serial, index: 'A', name: `P${serial}`, rating: 1200, tags: ['dp'] }, author: { participantType: 'PRACTICE' } },
        ]);
      }
      await runCfQueue(env as never, clock, 50);
      if (minute % 5 === 0) {
        for (const lane of LANES) {
          const handles = (await (await ingest(`/handles?platform=${lane}&due=1`)).json()) as string[];
          expect(handles.length).toBe(MEMBERS);
          const solves = Array.from({ length: minute / 5 < perLane ? 1 : 0 }, () => {
            serial += 1;
            return { platform: lane, handle: `${lane}${(serial % MEMBERS) + 1}`, problemId: `${lane}${serial}`, name: 'p', rating: 1500, solvedAt: clock - 30, live: false };
          });
          if (solves.length) await ingest('/solves', solves);
          await ingest('/synced', { platform: lane });
        }
      }
    }
    await Promise.all(pending);
    return rowsWritten - before;
  }

  it('a simulated day for 100 members writes under 16,000 rows', async () => {
    for (let hour = 0; hour < 3; hour += 1) await simulateHour(NEW_SOLVES_PER_HOUR); // First visits, first rating histories and first badges happen once, so they are not part of a normal hour.
    const warmUpSolves = (await env.DB.prepare('SELECT COUNT(*) AS n FROM solves WHERE problem_id NOT LIKE ?').bind('old%').first<{ n: number }>())?.n ?? 0;
    const idle = await simulateHour(0);
    const busy = await simulateHour(NEW_SOLVES_PER_HOUR);
    const newSolves = ((await env.DB.prepare('SELECT COUNT(*) AS n FROM solves WHERE problem_id NOT LIKE ?').bind('old%').first<{ n: number }>())?.n ?? 0) - warmUpSolves;
    // A day is 24 idle hours (bookkeeping only) plus the rows each new solve costs (solve, problem, indexes, handle, badges) times the day's solves.
    const perSolve = (busy - idle) / newSolves;
    const perDay = idle * 24 + perSolve * SOLVES_PER_DAY;
    console.log(`idle hour ${idle} rows; busy hour ${busy} rows for ${newSolves} new solves (${perSolve.toFixed(1)} each); a day is about ${Math.round(perDay)} rows`);
        expect(perDay).toBeLessThan(LIMIT);
  }, 300_000);
});
