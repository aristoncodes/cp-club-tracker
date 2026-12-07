import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import { getPlatformProxy } from 'wrangler';
import { periodStart } from 'shared/time';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import worker from './index';
import type { Bindings } from './auth';
import { runCron } from './cron';
import { ingestRoutes } from './ingest';

// No Codeforces calls and no 2 s gaps: the reader returns nothing new.
vi.mock('./cf', () => ({
  CfError: class extends Error {},
  fetchUserStatus: async () => [],
  fetchContestStatus: async () => [],
  fetchRatingHistory: async () => [{ contestId: 1, ratingUpdateTimeSeconds: 1, oldRating: 1200, newRating: 1250 }],
  fetchUserInfo: async () => [{ handle: 'x', rating: 1200 }],
}));

// Runs on a real local D1 and adds up `meta.rows_read` (what D1 bills) from every statement the code runs, for one simulated day at 100 members:
// all 1,440 cron minutes, the three 5-minute solve lanes, and each member opening the site a few times.
const MEMBERS = Number(process.env.MEMBERS ?? 100);
const DAY = 86400;
const IST = 19800;
// D1's limit is 5,000,000 a day and the aim is 1,000,000 (see ARCHITECTURE.md, D1 read budget). This is today's cost with evenly spaced visits, with a little room, so a regression fails.
const LIMIT = 2_500_000;
const SESSIONS_PER_MEMBER = Number(process.env.SESSIONS_PER_MEMBER ?? 2);
const PROBLEMS = 6000;
const SOLVES_PER_MEMBER = 150;
const LANES = ['cc', 'atcoder', 'leetcode'];
const SECRET = 'read-budget-secret';
const NOW = Math.floor(Date.now() / 1000);
const START = Math.floor((NOW + IST) / DAY) * DAY - IST - DAY;
const TOPICS = {
  categories: Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, title: `Category ${i}` })),
  topics: Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, title: `Topic ${i}`, category: `c${i % 8}`, ladder: 1 + (i % 4), seq: i, stars: 3, tag: '', minRating: 0, needs: [] })),
};

// Seeded solves skip insertSolves, so daily_points is built from them the way migration 0035 does.
const REBUILD_DAILY_POINTS = `DELETE FROM daily_points; INSERT INTO daily_points (user_id, day, platform, points, solves, hardest, challenge)
  SELECT user_id, (solved_at + 19800) / 86400, platform, SUM(points), COUNT(*), MAX(rp), COUNT(CASE WHEN rp >= 1400 THEN 1 END) FROM solves WHERE points > 0 GROUP BY 1, 2, 3`;

type Tally = { runs: number; rows: number };
let phase = 'setup';
const tallies = new Map<string, Map<string, Tally>>();
let dir: string;
let dispose: () => Promise<void>;
let rawDb: D1Database;
let env: Bindings;

function add(sql: string, rows: number) {
  const byQuery = tallies.get(phase) ?? new Map<string, Tally>();
  tallies.set(phase, byQuery);
  const key = sql.replace(/\s+/g, ' ').trim().slice(0, 110);
  const tally = byQuery.get(key) ?? { runs: 0, rows: 0 };
  tally.runs += 1;
  tally.rows += rows;
  byQuery.set(key, tally);
}

function counting(db: D1Database): D1Database {
  const sqlOf = new WeakMap<object, string>();
  const real = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const proxy: D1PreparedStatement = new Proxy(statement, {
      get(target, key) {
        if (key === 'bind') return (...values: unknown[]) => wrap(target.bind(...values), sql);
        if (key === 'run' || key === 'all') return async () => {
          const result = await target[key]();
          add(sql, result.meta.rows_read);
          return result;
        };
        if (key === 'first') return async (column?: string) => {
          const result = await target.all<Record<string, unknown>>();
          add(sql, result.meta.rows_read);
          const row = result.results[0] ?? null;
          return column ? (row?.[column] ?? null) : row;
        };
        return Reflect.get(target, key).bind(target);
      },
    });
    real.set(proxy, statement);
    sqlOf.set(proxy, sql);
    return proxy;
  };
  return new Proxy(db, {
    get(target, key) {
      if (key === 'prepare') return (sql: string) => wrap(target.prepare(sql), sql);
      if (key === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements.map((s) => real.get(s) ?? s));
          results.forEach((result, i) => add(sqlOf.get(statements[i]) ?? '?', result.meta.rows_read));
          return results;
        };
      return Reflect.get(target, key).bind(target);
    },
  });
}

async function chunked(statements: D1PreparedStatement[]) {
  for (let i = 0; i < statements.length; i += 400) await rawDb.batch(statements.slice(i, i + 400));
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'read-budget-'));
  execFileSync('pnpm', ['exec', 'wrangler', 'd1', 'migrations', 'apply', 'cp-tracker', '--local', '--persist-to', dir], { cwd: process.cwd(), stdio: 'ignore', env: { ...process.env, CI: '1' } });
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ persist: { path: join(dir, 'v3') } });
  dispose = proxy.dispose;
  rawDb = proxy.env.DB;
  env = { DB: counting(rawDb), SESSION_SECRET: SECRET, INGEST_SECRET: 's', WEB_ORIGIN: 'https://club.test', GITHUB_REPO: 'x/y', GITHUB_TOKEN: 'x', ADMIN_EMAILS: '', APP_LATEST: '', APP_MIN: '', APP_URL: '', APP_NOTES: '', GOOGLE_CLIENT_IDS: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '' };

  const rand = (() => {
    let seed = 7;
    return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  })();
  const history = (rating: number) => JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ at: START - (6 - i) * 20 * DAY, rating: Math.round(800 + ((rating - 800) * (i + 1)) / 6), contestId: 1000 + i, delta: 20 })));
  await chunked(
    Array.from({ length: MEMBERS + 1 }, (_, i) => {
      const id = i + 1;
      const rating = 900 + Math.floor(rand() * 1300);
      return rawDb
        .prepare(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, cf_rating_history, onboarding_step, created_at, rival_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'done', ?, ?)`)
        .bind(id, `u${id}@test.dev`, `User ${id}`, `u${id}`, 2022 + (id % 4), id === MEMBERS + 1 ? 'admin' : 'student', rating, history(rating), START - 200 * DAY, null);
    }),
  );
  await rawDb.prepare('UPDATE users SET rival_id = id % ? + 1 WHERE id <= ?').bind(MEMBERS, MEMBERS).run();
  await chunked(
    Array.from({ length: MEMBERS }, (_, i) => i + 1).flatMap((id) =>
      ['cf', ...LANES].map((platform) =>
        rawDb.prepare(`INSERT INTO handles (user_id, platform, handle, approved_at, status, last_seen_submission, history_imported_at) VALUES (?, ?, ?, ?, 'approved', ?, ?)`).bind(id, platform, `${platform}${id}`, START - 150 * DAY, platform === 'cf' ? START - 3600 : null, START - 100 * DAY),
      ),
    ),
  );
  // Problems, their topics, then SOLVES_PER_MEMBER distinct Codeforces solves each (a quarter in the last week), all generated inside SQLite.
  const seq = `(WITH RECURSIVE c(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM c WHERE n < ${PROBLEMS - 1}) SELECT n FROM c)`;
  const one = (sql: string) => sql.replace(/\s+/g, ' ').trim();
  await rawDb.exec(
    [
      `INSERT INTO problems (platform, problem_id, name, rating, tags, url, est_rating, confidence, stars, ladder, contest_at)
         SELECT CASE WHEN n < 5000 THEN 'cf' ELSE 'atcoder' END, CASE WHEN n < 5000 THEN '' ELSE 'abc' END || (1000 + n / 4) || substr('ABCD', n % 4 + 1, 1), 'Problem ' || n, 800 + (n % 17) * 100,
                json_array(CASE n % 8 WHEN 0 THEN 'dp' WHEN 1 THEN 'math' WHEN 2 THEN 'greedy' WHEN 3 THEN 'graphs' WHEN 4 THEN 'strings' WHEN 5 THEN 'implementation' WHEN 6 THEN 'trees' ELSE 'binary search' END, 'math'),
                'https://x.test/' || n, 800 + (n % 17) * 100, 'official', 3, 1 + n % 4, ${START} - (n % 700) * ${DAY} FROM ${seq}`,
      `INSERT OR IGNORE INTO problem_topics (platform, problem_id, topic_id, essential) SELECT platform, problem_id, 't' || (rowid % 40), rowid % 3 = 0 FROM problems`,
      `INSERT OR IGNORE INTO solves (user_id, platform, problem_id, solved_at, rp, points, found)
         SELECT u.id, 'cf', p.problem_id, ${START} - CAST(CASE WHEN (u.id * 31 + s.n * 17) % 4 = 0 THEN (s.n * 977) % ${7 * DAY} ELSE (s.n * 9973 + u.id * 131) % ${180 * DAY} END AS INTEGER), p.rating, 10 + (p.rating - 800) / 100, 'sync'
         FROM users u JOIN ${seq} s ON s.n < ${SOLVES_PER_MEMBER} JOIN problems p ON p.platform = 'cf' AND p.rowid = 1 + ((u.id * 7919 + s.n * 104729) % 5000) WHERE u.id <= ${MEMBERS}`,
      `INSERT OR IGNORE INTO cf_history (user_id, problem_id) SELECT user_id, problem_id FROM solves`,
      REBUILD_DAILY_POINTS,
    ]
      .map(one)
      .join('\n'),
  );
  vi.stubGlobal('fetch', async (url: string) => (String(url).endsWith('topics.json') ? new Response(JSON.stringify(TOPICS)) : new Response('{}', { status: 404 })));
  vi.spyOn(console, 'error').mockImplementation(() => {});
}, 300_000);

afterAll(async () => {
  await dispose?.();
  rmSync(dir, { recursive: true, force: true });
});

const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
const key = new TextEncoder().encode(SECRET);
const tokens = new Map<number, string>();
async function call(user: number, path: string, method = 'GET', body?: unknown) {
  if (!tokens.has(user)) tokens.set(user, await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(String(user)).setExpirationTime('2d').sign(key));
  const response = await worker.fetch(new Request(`https://api.test/api${path}`, { method, headers: { Authorization: `Bearer ${tokens.get(user)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, ctx);
  const seen = `${path.split('?')[0].replace(/\/\d+$/, '/:id')} ${response.status}`;
  statuses.set(seen, (statuses.get(seen) ?? 0) + 1);
  return response.status;
}

const statuses = new Map<string, number>();
const total = (name: string) => [...(tallies.get(name)?.values() ?? [])].reduce((n, t) => n + t.rows, 0);

describe('rows read', () => {
  it('a simulated day for 100 members reads under 2,500,000 rows', async () => {
    // Members build their plan for the week, then use the site.
    phase = 'setup';
    for (let id = 1; id <= MEMBERS; id += 1) await call(id, '/learn/plan/build', 'POST', {});
    await call(1, '/leaderboard?period=week');

    phase = 'cron';
    for (let minute = 0; minute < 1440; minute += 1) await runCron(env, START + minute * 60);

    phase = 'ingest';
    const ingest = (path: string, body?: unknown) =>
      ingestRoutes.request(path, { method: body ? 'POST' : 'GET', headers: { 'X-Ingest-Secret': 's', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, env, ctx);
    let serial = 0;
    for (let run = 0; run < 288; run += 1) {
      for (const lane of LANES) {
        await ingest(`/handles?platform=${lane}&due=1`);
        // About 900 new solves a day, 40% off Codeforces.
        if (run % 2 === 0 && (serial += 1) % 3 !== 0) await ingest('/solves', [{ platform: lane, handle: `${lane}${(serial % MEMBERS) + 1}`, problemId: `${lane}${serial}`, name: 'p', rating: 1500, solvedAt: START + run * 300, live: false }]);
        await ingest('/synced', { platform: lane });
      }
    }

    phase = 'views';
    // Default: members arrive evenly through the day, one session every 4 minutes (closer together when MEMBERS × SESSIONS_PER_MEMBER would not fit in 15 hours), so nothing kept for a minute or so is reused. ARRIVAL=bursts: four evening-style bursts of 50 sessions, 12 seconds apart.
    let arrived = 0;
    const gap = () => (process.env.ARRIVAL === 'bursts' ? (arrived++ % 50 === 0 ? 3 * 3600_000 : 12_000) : Math.min(240_000, (15 * 3600_000) / (MEMBERS * SESSIONS_PER_MEMBER)));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime((START + 8 * 3600) * 1000);
    // Every session opens the home screen; a third of them go on to Learn, a quarter open the feed or a profile.
    const home = ['/me', '/leaderboard?period=week', '/practice/potd', '/me/rival', '/contests/upcoming', '/announcements'];
    const learn = ['/learn/ladders', '/learn/problems?sort=foryou', '/learn/picks', '/learn/plan'];
    for (let session = 0; session < SESSIONS_PER_MEMBER; session += 1) {
      for (let id = 1; id <= MEMBERS; id += 1) {
        vi.setSystemTime(Date.now() + gap());
        for (const page of home) await call(id, page);
        if ((id + session) % 3 === 0) for (const page of learn) await call(id, page);
        if ((id + session) % 4 === 0) for (const page of ['/feed', `/users/${(id % MEMBERS) + 1}`, '/practice/upsolves']) await call(id, page);
      }
    }
    vi.useRealTimers();
    const admin = MEMBERS + 1;
    for (let visit = 0; visit < 10; visit += 1) for (const page of ['/admin/overview', '/admin/students', '/admin/at-risk', '/admin/engagement', '/admin/reports']) await call(admin, page);

    const lines = ['', 'rows read in one simulated day at 100 members:'];
    for (const name of ['cron', 'ingest', 'views']) lines.push(`  ${name}: ${total(name)}`);
    const day = total('cron') + total('ingest') + total('views');
    lines.push(`  total: ${day}`);
    const all = new Map<string, Tally>();
    for (const name of ['cron', 'ingest', 'views']) for (const [sql, t] of tallies.get(name) ?? []) all.set(`${name.padEnd(6)} ${sql}`, t);
    for (const [sql, t] of [...all].sort((a, b) => b[1].rows - a[1].rows).slice(0, 25)) lines.push(`  ${String(t.rows).padStart(9)} / ${String(t.runs).padStart(6)} runs / ${String(Math.round(t.rows / t.runs)).padStart(6)} per run  ${sql}`);
    lines.push('  responses: ' + [...statuses].map(([k, n]) => `${k} x${n}`).join(', '));
    console.log(lines.join('\n'));
    expect(day).toBeLessThan(LIMIT);
  }, 1_800_000);
  // The boards add up days before today (kept) and today (live); the numbers must equal one query over the whole period, adjustments included.
  it('the leaderboard and weekly challenge match one query over the whole period', async () => {
    const at = START + DAY + 12 * 3600;
    await rawDb.prepare(`INSERT INTO point_adjustments (user_id, kind, points, reason, admin_id, at) VALUES (3, 'adjust', 4.5, 'x', ?1, ?2), (4, 'adjust', -2, 'x', ?1, ?3)`).bind(MEMBERS + 1, at - 3600, START + 3600).run();
    // Today's solves go in the way the sync posts them, so insertSolves keeps daily_points (so did the ingest phase's).
    await ingestRoutes.request('/solves', { method: 'POST', headers: { 'X-Ingest-Secret': 's', 'Content-Type': 'application/json' }, body: JSON.stringify([
      { platform: 'cf', handle: 'cf5', problemId: '1A', name: 'p', rating: 1600, solvedAt: at - 600, live: false },
      { platform: 'atcoder', handle: 'atcoder6', problemId: 'abc1A', name: 'p', rating: 1400, solvedAt: at - 600, live: false },
    ]) }, env, ctx);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at * 1000);
    for (const name of ['day', 'week', 'month'] as const) {
      for (const filter of ['', '&batch=2023', '&platform=cf']) {
        const response = await worker.fetch(new Request(`https://api.test/api/leaderboard?period=${name}${filter}`, { headers: { Authorization: `Bearer ${tokens.get(1)}` } }), env, ctx);
        const board = (await response.json()) as { userId: number; points: number; solves: number; hardest: number; rank: number }[];
        const start = periodStart(name, at);
        const batch = filter.startsWith('&batch') ? 2023 : null;
        const platform = filter.startsWith('&platform') ? 'cf' : null;
        const { results: old } = await rawDb
          .prepare(
            `SELECT u.id AS userId, SUM(s.points) + COALESCE((SELECT SUM(adj.points) FROM point_adjustments adj WHERE adj.user_id = u.id AND adj.kind = 'adjust' AND adj.undone_at IS NULL AND adj.at >= ?1), 0) AS points,
                    COUNT(*) AS solves, MAX(s.rp) AS hardest
             FROM users u JOIN solves s ON s.user_id = u.id AND s.solved_at >= ?1 AND s.points > 0 AND (?3 IS NULL OR s.platform = ?3)
             WHERE u.active = 1 AND (?2 IS NULL OR u.batch_year = ?2) GROUP BY u.id ORDER BY points DESC`,
          )
          .bind(start, batch, platform)
          .all<{ userId: number; points: number; solves: number; hardest: number }>();
        const rounded = old.map((row) => ({ ...row, points: Math.round(row.points * 10) / 10 }));
        const expected = rounded.map((row) => ({ ...row, rank: rounded.findIndex((r) => r.points === row.points) + 1 }));
        const byUser = (rows: { userId: number }[]) => [...rows].sort((a, b) => a.userId - b.userId);
        expect(byUser(board.map(({ userId, points, solves, hardest, rank }) => ({ userId, points, solves, hardest, rank }))), `${name}${filter}`).toEqual(byUser(expected));
      }
    }
    const weekStart = periodStart('week', at);
    const challenge = await (await worker.fetch(new Request('https://api.test/api/challenge', { headers: { Authorization: `Bearer ${tokens.get(5)}` } }), env, ctx)).json();
    const row = await rawDb
      .prepare(`SELECT COUNT(*) AS solved, COUNT(CASE WHEN s.user_id = 5 THEN 1 END) AS mine FROM solves s JOIN users u ON u.id = s.user_id WHERE s.solved_at >= ? AND s.rp >= 1400 AND s.points > 0 AND u.active = 1`)
      .bind(weekStart)
      .first<{ solved: number; mine: number }>();
    expect(challenge).toMatchObject(row!);
    // Rivals: user 5's rival is user 6 (seeded rival_id = id % MEMBERS + 1).
    const rival = (await (await worker.fetch(new Request('https://api.test/api/me/rival', { headers: { Authorization: `Bearer ${tokens.get(5)}` } }), env, ctx)).json()) as { me: { points: number; solves: number }; them: { points: number; solves: number } };
    const week = (user: number) =>
      rawDb
        .prepare(
          `SELECT (SELECT COALESCE(SUM(points), 0) FROM solves WHERE user_id = ?1 AND solved_at >= ?2) + COALESCE((SELECT SUM(points) FROM point_adjustments WHERE user_id = ?1 AND kind = 'adjust' AND undone_at IS NULL AND at >= ?2), 0) AS points,
                  (SELECT COUNT(*) FROM solves WHERE user_id = ?1 AND solved_at >= ?2 AND points > 0) AS solves`,
        )
        .bind(user, periodStart('week', at))
        .first<{ points: number; solves: number }>();
    for (const [side, user] of [['me', 5], ['them', 6]] as const) {
      const old = (await week(user))!;
      expect(rival[side].points).toBeCloseTo(old.points, 6);
      expect(rival[side].solves).toBe(old.solves);
    }
    vi.useRealTimers();
  }, 300_000);

  // Syncs send solves already stored again (Codeforces margin, the other judges' 48-hour window); those must not run the bonus checks.
  it('a solve sent again runs no bonus checks', async () => {
    phase = 'resend';
    const solve = { platform: 'atcoder', handle: 'atcoder6', problemId: 'abc1A', name: 'p', rating: 1400, solvedAt: START + DAY + 11 * 3600, live: false };
    await ingestRoutes.request('/solves', { method: 'POST', headers: { 'X-Ingest-Secret': 's', 'Content-Type': 'application/json' }, body: JSON.stringify([solve]) }, env, ctx);
    const ran = [...(tallies.get('resend') ?? new Map<string, Tally>()).keys()];
    expect(ran.some((sql) => sql.includes('AS key FROM json_each(?) j JOIN solves s'))).toBe(true);
    expect(ran.filter((sql) => sql.includes('JOIN potd d') || sql.includes('JOIN assignment_problems ap'))).toEqual([]);
  });
});
