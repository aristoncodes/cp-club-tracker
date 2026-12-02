import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT } from 'jose';
import { istDate, istDateStart, periodStart } from 'shared/time';
import { parseAssignment } from '../../jobs/adapters/cpladder';
import detailFixture from '../../jobs/fixtures/cpladder-assignment-detail.json';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Runs the real Worker on a real local D1 in a throwaway folder. Handles are marked broken so nothing reaches Codeforces. Pushes go to a local stub, never to Expo or a browser.
const SECRET = 'integration-test-secret';
const INGEST = 'integration-test-ingest';
const PORT = 8700 + Math.floor(Math.random() * 90);
const STUB_PORT = PORT + 100;
const BASE = `http://127.0.0.1:${PORT}`;
const DAY = 86400;
const IST = 19800;
const NOW = Math.floor(Date.now() / 1000);
const TODAY_START = Math.floor((NOW + IST) / DAY) * DAY - IST;
const ADMIN = 1;
const OWNER = 2;
const ANA = 3;
const BEN = 4;
const CAL = 5;
const BATCH = 2024;
const OTHER_BATCH = 2025;

let dir: string;
let worker: ChildProcess;
let stub: Server;
const stubRequests = { expo: 0, expoMessages: 0, web: 0 };
const vapid = createECDH('prime256v1');
vapid.generateKeys();
const b64url = (bytes: Buffer) => bytes.toString('base64url');

function wrangler(args: string[]): void {
  execFileSync('pnpm', ['exec', 'wrangler', ...args, '--persist-to', dir], { cwd: process.cwd(), stdio: 'ignore', env: { ...process.env, CI: '1' } });
}

// A direct write skips what the API's own writes do: daily_points is emptied before it (so members can be deleted) and rebuilt from solves after, and the next request first clears the cache
// (memo.ts) through the problemset ingest, which empties all of it.
const REBUILD_DAILY_POINTS = `INSERT INTO daily_points (user_id, day, platform, points, solves, hardest, challenge)
  SELECT user_id, (solved_at + 19800) / 86400, platform, SUM(points), COUNT(*), MAX(rp), COUNT(CASE WHEN rp >= 1400 THEN 1 END) FROM solves WHERE points > 0 GROUP BY 1, 2, 3`;
let stale = false;
const sql = (command: string) => {
  wrangler(['d1', 'execute', 'cp-tracker', '--local', '--command', `DELETE FROM daily_points; ${command.trim().replace(/;$/, '')}; ${REBUILD_DAILY_POINTS}`]);
  stale = true;
};
async function fresh(): Promise<void> {
  if (!stale) return;
  stale = false;
  await fetch(`${BASE}/api/ingest/problemset`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Secret': INGEST }, body: '{"rounds":[],"problems":[]}' });
}

function query<T>(command: string): T[] {
  const out = execFileSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'cp-tracker', '--local', '--json', '--persist-to', dir, '--command', command], { cwd: process.cwd(), env: { ...process.env, CI: '1' } }).toString();
  return (JSON.parse(out.slice(out.indexOf('['))) as { results: T[] }[])[0].results;
}

async function call(user: number, path: string, method = 'GET', body?: unknown) {
  await fresh();
  const token = await new SignJWT({ role: 'x' }).setProtectedHeader({ alg: 'HS256' }).setSubject(String(user)).setExpirationTime('1h').sign(new TextEncoder().encode(SECRET));
  const response = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json };
}

async function ingest(path: string, body: unknown) {
  await fresh();
  const response = await fetch(`${BASE}/api/ingest${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Secret': INGEST }, body: JSON.stringify(body) });
  return response.status;
}

async function learn(rows: unknown[]) {
  await fresh();
  const response = await fetch(`${BASE}/api/ingest/learn`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Secret': INGEST }, body: JSON.stringify(rows) });
  return response.json() as Promise<{ written: number }>;
}
const row = (problemId: string, estRating: number, topics: string[], stars = 3, ladder = 1) => ({ platform: 'cf', problemId, name: problemId, url: 'https://codeforces.com', estRating, confidence: 'low', stars, ladder, topics: topics.map((id) => ({ id, essential: 1 })) });

// Served as the website's /learn/topics.json: two categories, and a second DP topic that needs the first.
const TOPICS = {
  categories: [{ id: 'dp', title: 'Dynamic Programming' }, { id: 'gr', title: 'Graphs' }],
  topics: [
    { id: 'p1', title: 'Knapsack', category: 'dp', ladder: 1, seq: 1, stars: 4, tag: '', minRating: 0, needs: [] },
    { id: 'p2', title: 'Bitmask DP', category: 'dp', ladder: 1, seq: 2, stars: 3, tag: '', minRating: 0, needs: ['p1'] },
    { id: 'g1', title: 'BFS', category: 'gr', ladder: 1, seq: 1, stars: 4, tag: '', minRating: 0, needs: [] },
  ],
};

const learnRow = row;

async function tick(at: number) {
  await fresh();
  return fetch(`${BASE}/cdn-cgi/handler/scheduled?time=${at * 1000}`);
}

async function until(check: () => Promise<boolean> | boolean, what: string): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const solve = (handle: string, problemId: string, solvedAt: number, rating = 1000) => ({ platform: 'cf', handle, problemId, name: problemId, rating, tags: ['dp'], url: 'https://codeforces.com', solvedAt, live: false });
const auditCount = () => query<{ n: number }>('SELECT COUNT(*) AS n FROM audit_log')[0].n;
const dayPoints = async (user: number) => ((await call(user, `/users/${user}`)).json.stats.dayPoints as number);
const istMinuteAt = (minute: number, days = 0) => TODAY_START + days * DAY + minute * 60;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'admin-test-'));
  wrangler(['d1', 'migrations', 'apply', 'cp-tracker', '--local']);
  const seed = join(dir, 'seed.sql');
  writeFileSync(
    seed,
    `INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES
      (${ADMIN}, 'admin@test.dev', 'Ada Admin', 'ada', ${BATCH}, 'admin', 1500, 'done', 1),
      (${OWNER}, 'owner@test.dev', 'Omar Owner', 'omar', ${BATCH}, 'admin', 1500, 'done', 1),
      (${ANA}, 'ana@test.dev', 'Ana', 'ana', ${BATCH}, 'student', 1200, 'done', 1),
      (${BEN}, 'ben@test.dev', 'Ben', 'ben', ${OTHER_BATCH}, 'student', 1200, 'done', 1),
      (${CAL}, 'cal@test.dev', 'Cal', 'cal', ${BATCH}, 'student', 1200, 'done', 1);
     INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES
      (${ADMIN}, 'cf', 'h_ada', 1, 'approved', 1), (${ANA}, 'cf', 'h_ana', 1, 'approved', 1), (${BEN}, 'cf', 'h_ben', 1, 'approved', 1), (${CAL}, 'cf', 'h_cal', NULL, 'waiting', 1);
     INSERT INTO contests (id, platform, external_id, name, url, start_at, end_at, counts, stage, source, mandatory) VALUES
      (1, 'cf', '901', 'Round A (Div. 2)', 'u', ${NOW - 20 * DAY}, ${NOW - 20 * DAY + 7200}, 1, 3, 'cf', 0),
      (2, 'cf', '902', 'Round B (Div. 2)', 'u', ${NOW - 10 * DAY}, ${NOW - 10 * DAY + 7200}, 1, 3, 'cf', 0),
      (3, 'cf', '903', 'Round C (Div. 2)', 'u', ${NOW - 5 * DAY}, ${NOW - 5 * DAY + 7200}, 0, 3, 'cf', 0),
      (4, 'cf', '904', 'Must Round (Div. 2)', 'u', ${NOW + 2 * 3600}, ${NOW + 4 * 3600}, 1, 0, 'cf', 1);`,
  );
  wrangler(['d1', 'execute', 'cp-tracker', '--local', '--file', seed]);
  stub = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      response.setHeader('Content-Type', 'application/json');
      if (request.url === '/learn/topics.json') {
        response.end(JSON.stringify(TOPICS));
      } else if (request.url === '/expo') {
        const messages = JSON.parse(body) as unknown[];
        stubRequests.expo += 1;
        stubRequests.expoMessages += messages.length;
        response.end(JSON.stringify({ data: messages.map(() => ({ status: 'ok' })) }));
      } else {
        stubRequests.web += 1;
        response.statusCode = 201;
        response.end();
      }
    });
  }).listen(STUB_PORT);
  worker = spawn(
    'pnpm',
    ['exec', 'wrangler', 'dev', '--local', '--test-scheduled', '--port', String(PORT), '--persist-to', dir, '--var', `SESSION_SECRET:${SECRET}`, '--var', `INGEST_SECRET:${INGEST}`, '--var', `WEB_ORIGIN:http://127.0.0.1:${STUB_PORT}`, '--var', 'ADMIN_EMAILS:owner@test.dev', '--var', 'GITHUB_TOKEN:none', '--var', 'GITHUB_REPO:none/none', '--var', `EXPO_PUSH_URL:http://127.0.0.1:${STUB_PORT}/expo`, '--var', `VAPID_PUBLIC_KEY:${b64url(vapid.getPublicKey())}`, '--var', `VAPID_PRIVATE_KEY:${b64url(vapid.getPrivateKey())}`],
    { cwd: process.cwd(), stdio: 'ignore', detached: true, env: { ...process.env, CI: '1' } },
  );
  await until(async () => {
    try {
      return (await fetch(`${BASE}/api/health`)).ok;
    } catch {
      return false;
    }
  }, 'the worker');
}, 180_000);

afterAll(() => {
  if (worker?.pid) process.kill(-worker.pid);
  stub?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('admin', { timeout: 120_000 }, () => {
  it('1. a handle that is not approved never counts, and removing approval stops new solves', async () => {
    await ingest('/solves', [solve('h_cal', '1A', NOW - 60)]);
    expect(await dayPoints(CAL)).toBe(0);
    expect((await call(ADMIN, `/admin/handles/${CAL}/cf`, 'PATCH', { status: 'rejected' })).status).toBe(200);
    await ingest('/solves', [solve('h_cal', '1B', NOW - 50)]);
    expect(await dayPoints(CAL)).toBe(0);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM solves WHERE user_id = ${CAL}`)[0].n).toBe(0);
    await call(ADMIN, `/admin/handles/${CAL}/cf`, 'PATCH', { status: 'approved' });
    await ingest('/solves', [solve('h_cal', '1C', Math.floor(Date.now() / 1000) + 2)]);
    const earned = await dayPoints(CAL);
    expect(earned).toBeGreaterThan(0);
    await call(ADMIN, `/admin/handles/${CAL}/cf`, 'PATCH', { status: 'waiting' });
    await ingest('/solves', [solve('h_cal', '1D', Math.floor(Date.now() / 1000) + 3)]);
    expect(await dayPoints(CAL)).toBe(earned);
  });


  it('1b. LeetCode counts when linked, CodeChef counts only after a wrong answer on the given problem in time', async () => {
    expect((await call(CAL, '/me/handles/leetcode', 'PUT', { handle: 'cal_lc' })).status).toBe(200);
    expect(query<{ status: string }>(`SELECT status FROM handles WHERE user_id = ${CAL} AND platform = 'leetcode'`)[0].status).toBe('approved');
    expect((await call(CAL, '/me/handles/cc', 'PUT', { handle: 'cal_cc' })).status).toBe(200);
    expect((await call(CAL, '/me/handles/cc/verify', 'POST')).status).toBe(400);
    sql(`INSERT INTO problems (platform, problem_id, name, url) VALUES ('cc', 'START01', 'Start', 'https://www.codechef.com/problems/START01')`);
    expect((await call(CAL, '/me/handles/cc/verify/start', 'POST')).status).toBe(200);
    const me = (await call(CAL, '/me')).json;
    const cc = me.handles.find((h: { platform: string }) => h.platform === 'cc');
    expect(cc).toMatchObject({ verifyProblem: 'START01', verifyProblemUrl: 'https://www.codechef.com/problems/START01' });
    const [{ startedAt }] = query<{ startedAt: number }>(`SELECT verify_started_at AS startedAt FROM handles WHERE user_id = ${CAL} AND platform = 'cc'`);
    expect(cc.verifyDeadline).toBe(startedAt + 300);
    const status = () => query<{ status: string }>(`SELECT status FROM handles WHERE user_id = ${CAL} AND platform = 'cc'`)[0].status;
    await ingest('/verify', { handle: 'cal_cc', wrongAnswers: [{ problemCode: 'OTHER', at: startedAt + 30 }, { problemCode: 'START01', at: startedAt + 900 }] });
    expect(status()).toBe('waiting');
    await ingest('/verify', { handle: 'CAL_CC', wrongAnswers: [{ problemCode: 'START01', at: startedAt + 60 }] });
    expect(status()).toBe('approved');
  });
  it('1c. the solve sync reads recently active members every run and everyone else once a day', async () => {
    const due = async () => (await (await fetch(`${BASE}/api/ingest/handles?platform=cc&due=1`, { headers: { 'X-Ingest-Secret': INGEST } })).json()) as string[];
    sql(`INSERT INTO handles (user_id, platform, handle, approved_at, status) VALUES (${ANA}, 'cc', 'ana_cc', 1, 'approved')`);
    expect(await due()).toContain('ana_cc');
    await ingest('/synced', { platform: 'cc' });
    expect(await due()).not.toContain('ana_cc');
    sql(`UPDATE sync_state SET pass_started_at = unixepoch() - 90000 WHERE lane = 'cc'`);
    expect(await due()).toContain('ana_cc');
    await ingest('/synced', { platform: 'cc' });
    sql(`INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES (${ANA}, 'cc', 'X1', unixepoch() - 3600, 1000, 0)`);
    expect(await due()).toContain('ana_cc');
    sql(`DELETE FROM solves WHERE user_id = ${ANA} AND problem_id = 'X1'; DELETE FROM handles WHERE handle = 'ana_cc'`);
  });

  it('1d. a member asks to be deleted with a reason, and an admin deleting them removes everything of theirs', async () => {
    const DEL = 60;
    sql(`INSERT INTO users (id, email, name, username, batch_year, created_at, onboarding_step) VALUES (${DEL}, 'del@test.dev', 'Del', 'del', ${BATCH}, 1, 'done');
      INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${DEL}, 'cf', 'h_del', 1, 'approved', 1);
      INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES (${DEL}, 'cf', 'D1', 1, 800, 1);
      INSERT INTO attendance (contest_id, user_id, status) VALUES (1, ${DEL}, 'present');
      INSERT INTO duels (challenger_id, opponent_id, rating_min, rating_max, minutes, status, created_at, winner_id) VALUES (${ANA}, ${DEL}, 800, 900, 30, 'won', 1, ${DEL});
      UPDATE users SET rival_id = ${DEL} WHERE id = ${ANA}`);
    expect((await call(DEL, '/me/delete-request', 'POST', { reason: ' ' })).status).toBe(400);
    expect((await call(DEL, '/me/delete-request', 'POST', { reason: 'Leaving the club' })).status).toBe(200);
    expect((await call(DEL, '/me')).json.deletionRequestedAt).toBeGreaterThan(0);
    const inbox = (await call(ADMIN, '/admin/overview')).json.inbox.deletions;
    expect(inbox).toEqual([expect.objectContaining({ userId: DEL, reason: 'Leaving the club' })]);
    expect((await call(ADMIN, `/admin/users/${OWNER}`, 'DELETE')).status).toBe(400);
    const audits = auditCount();
    expect((await call(ADMIN, `/admin/users/${DEL}`, 'DELETE')).status).toBe(200);
    expect(auditCount()).toBe(audits + 1);
    const left = query<{ n: number }>(`SELECT (SELECT COUNT(*) FROM users WHERE id = ${DEL}) + (SELECT COUNT(*) FROM handles WHERE user_id = ${DEL}) + (SELECT COUNT(*) FROM solves WHERE user_id = ${DEL})
      + (SELECT COUNT(*) FROM attendance WHERE user_id = ${DEL}) + (SELECT COUNT(*) FROM duels WHERE ${DEL} IN (challenger_id, opponent_id)) + (SELECT COUNT(*) FROM deletion_requests) AS n`)[0].n;
    expect(left).toBe(0);
    expect(query<{ rival: number | null }>(`SELECT rival_id AS rival FROM users WHERE id = ${ANA}`)[0].rival).toBeNull();
  });

  it('1e. profiles open by username, and a rival can be changed and removed straight away', async () => {
    expect((await call(BEN, '/users/ana')).json.id).toBe(ANA);
    expect((await call(BEN, `/users/${ANA}`)).json.id).toBe(ANA);
    expect((await call(BEN, '/users/nobody_here')).status).toBe(404);
    expect((await call(BEN, '/me/rival', 'PUT', { userId: ANA })).status).toBe(200);
    expect((await call(BEN, '/me/rival', 'PUT', { userId: CAL })).status).toBe(200);
    expect((await call(BEN, '/me/rival', 'DELETE')).status).toBe(200);
    expect((await call(BEN, '/me/rival', 'PUT', { userId: ANA })).status).toBe(200);
    expect(query<{ rival: number }>(`SELECT rival_id AS rival FROM users WHERE id = ${BEN}`)[0].rival).toBe(ANA);
    await call(BEN, '/me/rival', 'DELETE');
  });
  it('2. admin endpoints refuse students, and each write adds its audit row', async () => {
    const routes: [string, string][] = [
      ['GET', '/admin/badges'], ['GET', '/admin/overview'], ['GET', '/admin/members'], ['GET', '/admin/students'], ['GET', '/admin/audit'], ['GET', '/admin/at-risk'],
      ['GET', '/admin/attendance'], ['GET', '/admin/exam-weeks'], ['GET', '/admin/contests'], ['GET', '/admin/sessions'], ['GET', '/admin/engagement'], ['GET', '/admin/fairness'],
      ['GET', '/admin/seasons'], ['GET', '/admin/reports'], ['GET', '/admin/reports.csv'], ['GET', '/admin/rules'], ['GET', '/admin/digest'], ['GET', '/admin/announcements'],
      ['PUT', '/admin/rules'], ['POST', '/admin/seasons'], ['POST', '/admin/sessions'], ['POST', '/admin/exam-weeks'], ['POST', '/admin/contests'], ['POST', '/admin/virtuals'],
    ];
    for (const [method, path] of routes) expect([path, (await call(ANA, path, method, method === 'GET' ? undefined : {})).status]).toEqual([path, 403]);

    const writes: [string, string, unknown][] = [
      ['PUT', `/admin/members/${ANA}/notes`, { text: 'Doing fine' }],
      ['PATCH', `/admin/users/${BEN}`, { username: 'benny' }],
      ['PATCH', '/admin/contests/4', { mandatory: true, counts: true }],
      ['POST', '/admin/sessions', { title: 'Graphs', startAt: NOW + DAY, batches: [BATCH] }],
      ['POST', '/admin/seasons', { name: 'Audit season', startAt: TODAY_START - DAY, endAt: NOW + 30 * DAY }],
      ['POST', '/admin/announcements', { title: 'Hi', body: 'There', audience: 'all' }],
    ];
    for (const [method, path, body] of writes) {
      const before = auditCount();
      expect([path, (await call(ADMIN, path, method, body)).status]).toEqual([path, 200]);
      expect([path, auditCount() - before]).toEqual([path, 1]);
    }
    expect((await call(ANA, `/users/${ANA}`)).json).not.toHaveProperty('notes');
  });

  it('3. a manual attendance edit survives the automatic run', async () => {
    expect((await call(ADMIN, `/admin/attendance/1/${ANA}`, 'PATCH', { status: 'present', note: 'Laptop died, checked with them' })).status).toBe(200);
    expect(await ingest('/participation', { platform: 'cf', externalId: '901', presentHandles: ['h_ben'] })).toBe(200);
    const rows = query<{ user_id: number; status: string; note: string | null }>('SELECT user_id, status, note FROM attendance WHERE contest_id = 1');
    expect(rows.find((r) => r.user_id === ANA)).toMatchObject({ status: 'present', note: 'Laptop died, checked with them' });
    expect(rows.find((r) => r.user_id === BEN)?.status).toBe('present');
    expect(rows.find((r) => r.user_id === ADMIN)?.status).toBe('absent');
  });

  it('4. an exam week excuses entries, mutes its members, and deleting it reverts only automatic ones', async () => {
    expect(await ingest('/participation', { platform: 'cf', externalId: '902', presentHandles: [] })).toBe(200);
    await call(ADMIN, `/admin/attendance/2/${CAL}`, 'PATCH', { status: 'absent', note: 'By hand' });
    const week = { name: 'Mid-sems', from: NOW - 11 * DAY, to: NOW + DAY, batches: [BATCH] };
    const preview = (await call(ADMIN, '/admin/exam-weeks/preview', 'POST', week)).json;
    expect(preview.contests).toBeGreaterThan(0);
    const { json } = await call(ADMIN, '/admin/exam-weeks', 'POST', week);
    const statuses = () => Object.fromEntries(query<{ user_id: number; status: string }>('SELECT user_id, status FROM attendance WHERE contest_id = 2').map((r) => [r.user_id, r.status]));
    expect(statuses()[ANA]).toBe('excused');
    expect(statuses()[CAL]).toBe('absent');
    expect(statuses()[BEN]).toBe('absent');
    const { inExamWeek } = await import('./admin-jobs');
    expect(query<{ batch_year: number }>(inExamWeek('excuse', NOW)).map((r) => r.batch_year)).toEqual([BATCH]);
    expect(query<{ batch_year: number }>(inExamWeek('excuse', NOW + 5 * DAY))).toEqual([]);
    expect((await call(ADMIN, `/admin/exam-weeks/${json.id}`, 'DELETE')).status).toBe(200);
    expect(statuses()[ANA]).toBe('absent');
    expect(query<{ note: string }>(`SELECT note FROM attendance WHERE contest_id = 2 AND user_id = ${CAL}`)[0].note).toBe('By hand');
  });

  it('5. a mandatory contest gets its T-3h reminder once, and Counts off is ignored for attendance', async () => {
    await tick(istMinuteAt(600, 40));
    await tick(NOW + 60);
    await until(() => query<{ r: number }>('SELECT mandatory_reminded AS r FROM contests WHERE id = 4')[0].r === 1, 'the reminder');
    sql(`INSERT INTO attendance (contest_id, user_id, status) VALUES (3, ${BEN}, 'absent')`);
    const before = (await call(ADMIN, '/admin/members')).json.find((m: { id: number }) => m.id === BEN);
    sql(`UPDATE contests SET counts = 1 WHERE id = 3`);
    const after = (await call(ADMIN, '/admin/members')).json.find((m: { id: number }) => m.id === BEN);
    expect(after.total).toBe(before.total + 1);
    sql(`UPDATE contests SET counts = 0 WHERE id = 3`);
  });

  it('6. at-risk flags follow the rules, the nudge limit holds, and a snoozed member stays hidden', async () => {
    await ingest('/solves', [solve('h_ben', '6A', NOW - 40)]);
    sql(`INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES (${ANA}, 'cf', '6B', ${NOW - 8 * DAY}, 1000, 5)`);
    await tick(istMinuteAt(60));
    await until(() => query('SELECT 1 FROM at_risk').length > 0, 'the at-risk job');
    const risk = (await call(ADMIN, '/admin/at-risk')).json;
    const ana = risk.members.find((m: { userId: number }) => m.userId === ANA);
    expect(ana.signals.noSolveDays).toBeGreaterThanOrEqual(7);
    expect(risk.members.some((m: { userId: number; signals: { noSolveDays: number } }) => m.userId === BEN && m.signals.noSolveDays >= 7)).toBe(false);
    expect((await call(ADMIN, `/admin/at-risk/${ANA}/nudge`, 'POST', { body: 'Hey {name}' })).status).toBe(200);
    expect(query<{ body: string }>(`SELECT body FROM nudges WHERE user_id = ${ANA}`)[0].body).toBe('Hey Ana');
    expect((await call(ADMIN, `/admin/at-risk/${ANA}/nudge`, 'POST', { body: 'Again' })).status).toBe(409);
    expect((await call(ADMIN, `/admin/at-risk/${ANA}/snooze`, 'POST')).status).toBe(200);
    expect((await call(ADMIN, '/admin/at-risk')).json.members.some((m: { userId: number }) => m.userId === ANA)).toBe(false);
    sql(`UPDATE at_risk SET snoozed_until = ${NOW - 1} WHERE user_id = ${ANA}`);
    expect((await call(ADMIN, '/admin/at-risk')).json.members.some((m: { userId: number }) => m.userId === ANA)).toBe(true);
  });

  it('7. voiding removes points from every board, and undo restores them exactly', async () => {
    const values = Array.from({ length: 31 }, (_, i) => `(${BEN}, 'cf', 'V${i}', ${NOW - 100 - i}, 1000, 7.3)`).join(',');
    sql(`INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES ${values}`);
    const board = async () => (await call(ANA, '/leaderboard?period=day')).json.find((r: { userId: number }) => r.userId === BEN)?.points as number;
    const before = await board();
    await tick(istMinuteAt(61, 1));
    await until(() => query(`SELECT 1 FROM fairness_flags WHERE user_id = ${BEN} AND rule = 'max_solves'`).length > 0, 'the fairness job');
    const flag = (await call(ADMIN, '/admin/fairness')).json.open.find((f: { userId: number; rule: string }) => f.userId === BEN && f.rule === 'max_solves');
    expect((await call(ADMIN, `/admin/fairness/${flag.id}/void`, 'POST', {})).status).toBe(400);
    expect((await call(ADMIN, `/admin/fairness/${flag.id}/void`, 'POST', { reason: 'Same code as a friend' })).status).toBe(200);
    const voided = await board();
    expect(voided ?? 0).toBeLessThan(before);
    const season = (await call(ADMIN, '/admin/seasons')).json.live.board.find((r: { userId: number }) => r.userId === BEN);
    expect(season?.points ?? 0).toBeCloseTo(voided ?? 0, 1);
    expect((await call(BEN, '/me/point-notices')).json[0].reason).toBe('Same code as a friend');
    const history = (await call(ADMIN, '/admin/fairness')).json.history[0];
    expect((await call(ADMIN, `/admin/fairness/adjustments/${history.id}/undo`, 'POST')).status).toBe(200);
    expect(await board()).toBe(before);
    const adjust = (await call(ADMIN, `/admin/fairness/${flag.id}/adjust`, 'POST', { points: -10, reason: 'Partly' }));
    expect(adjust.status).toBe(200);
    expect(await board()).toBeCloseTo(before - 10, 1);
    const adjusted = (await call(ADMIN, '/admin/fairness')).json.history[0];
    await call(ADMIN, `/admin/fairness/adjustments/${adjusted.id}/undo`, 'POST');
    expect(await board()).toBe(before);
  });

  it('8. a Rules change applies the next day, and today keeps the old value', async () => {
    const before = auditCount();
    expect((await call(ADMIN, '/admin/rules', 'PUT', { values: { live_multiplier: 2, risk_absences: 5 } })).status).toBe(200);
    expect(auditCount() - before).toBe(2);
    const rule = (await call(ADMIN, '/admin/rules')).json.rules.find((r: { key: string }) => r.key === 'live_multiplier');
    expect(rule.current).toBe(1.5);
    expect(rule.pendingValue).toBe(2);
    expect(rule.pendingFrom).toBe(TODAY_START + DAY);
    await ingest('/solves', [{ ...solve('h_ana', '8A', NOW - 5, 1200), live: true }]);
    expect(query<{ points: number }>(`SELECT points FROM solves WHERE problem_id = '8A'`)[0].points).toBe(21.6);
    const { effectiveValue } = await import('shared/settings');
    expect(effectiveValue({ key: 'live_multiplier', value: rule.value, pendingValue: rule.pendingValue, pendingFrom: rule.pendingFrom }, TODAY_START + DAY)).toBe(2);
    expect((await call(ADMIN, '/admin/rules', 'PUT', { values: { live_multiplier: -1 } })).status).toBe(400);
    expect((await call(ADMIN, '/admin/rules', 'PUT', { values: { nope: 1 } })).status).toBe(400);
  });

  it('9. you cannot remove yourself, the last admin or an owner', async () => {
    expect((await call(ADMIN, `/admin/users/${ADMIN}`, 'PATCH', { role: 'student' })).status).toBe(400);
    expect((await call(ADMIN, `/admin/users/${OWNER}`, 'PATCH', { role: 'student' })).status).toBe(400);
    sql(`UPDATE users SET role = 'student' WHERE id = ${OWNER}`);
    expect((await call(OWNER, `/admin/users/${ADMIN}`, 'PATCH', { role: 'student' })).status).toBe(403);
    sql(`UPDATE users SET role = 'admin', email = 'other@test.dev' WHERE id = ${OWNER}`);
    sql(`UPDATE users SET active = 0 WHERE id = ${OWNER}`);
    expect((await call(ADMIN, `/admin/users/${OWNER}`, 'PATCH', { role: 'student' })).status).toBe(400);
    sql(`UPDATE users SET active = 1, email = 'owner@test.dev' WHERE id = ${OWNER}`);
    expect((await call(ADMIN, '/admin/admins', 'POST', { email: 'nobody@test.dev' })).status).toBe(404);
  });

  it('67. a coach reaches only the coach pages, and sees only members of groups a visible assignment targets', async () => {
    const COACH = 70;
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, onboarding_step, created_at) VALUES (${COACH}, 'coach2@test.dev', 'Kai Coach', 'kai', ${BATCH}, 'student', 'done', 1)`);
    expect((await call(COACH, '/admin/members')).status).toBe(403);
    const before = auditCount();
    expect((await call(ADMIN, `/admin/users/${COACH}`, 'PATCH', { role: 'coach' })).status).toBe(200);
    expect(query<{ action: string; area: string }>('SELECT action, area FROM audit_log ORDER BY id DESC LIMIT 1')[0]).toEqual({ action: 'made coach', area: 'admins' });
    expect(auditCount()).toBe(before + 1);
    for (const path of ['/admin/overview', '/admin/badges', '/admin/students', '/admin/audit', '/admin/rules', '/admin/at-risk']) expect((await call(COACH, path)).status).toBe(403);
    expect((await call(COACH, `/admin/attendance/1/${ANA}`, 'PATCH', { status: 'present' })).status).toBe(403);
    expect((await call(COACH, `/admin/members/${ANA}/notes`, 'PUT', { text: 'x' })).status).toBe(403);
    expect((await call(COACH, `/admin/users/${ANA}`, 'PATCH', { role: 'admin' })).status).toBe(403);
    expect((await call(COACH, '/admin/coach/nothing')).status).toBe(404);
    expect((await call(COACH, '/me')).json.user.role).toBe('coach');
    expect((await call(COACH, '/admin/members')).json).toEqual([]);
    expect((await call(COACH, '/admin/attendance')).json).toMatchObject({ students: [], cells: [] });
    sql(`INSERT INTO groups (id, name, kind) VALUES (900, 'Test group', 'custom'), (901, 'Other group', 'custom');
      INSERT INTO group_members (group_id, user_id) VALUES (900, ${ANA}), (901, ${BEN});
      INSERT INTO assignments (id, external_id, title, group_id, bonus, arrived_at, hidden) VALUES (9001, 't67a', 'Visible', 900, 3, 1, 0), (9002, 't67b', 'Hidden', 901, 3, 1, 1)`);
    expect(((await call(COACH, '/admin/members')).json as { id: number }[]).map((m) => m.id)).toEqual([ANA]);
    expect((await call(COACH, `/admin/members/${ANA}`)).status).toBe(200);
    expect((await call(COACH, `/admin/members/${BEN}`)).status).toBe(404);
    const grid = (await call(COACH, '/admin/attendance')).json;
    expect(grid.students.map((s: { id: number }) => s.id)).toEqual([ANA]);
    expect(grid.cells.every((cell: { userId: number }) => cell.userId === ANA)).toBe(true);
    expect(((await call(ADMIN, '/admin/members')).json as unknown[]).length).toBeGreaterThan(2);
    sql('DELETE FROM assignments WHERE id IN (9001, 9002); DELETE FROM group_members WHERE group_id IN (900, 901); DELETE FROM groups WHERE id IN (900, 901)');
    expect((await call(ADMIN, `/admin/users/${COACH}`, 'PATCH', { role: 'student' })).status).toBe(200);
    expect((await call(COACH, '/admin/members')).status).toBe(403);
  });

  it('68. year and ladder groups follow a member with nobody editing them, and every coach write is audited', async () => {
    const { batchForStudyYear } = await import('shared/batch');
    const COACH = 71;
    sql(`INSERT INTO users (id, email, name, username, role, onboarding_step, created_at) VALUES (${COACH}, 'coach3@test.dev', 'Kit Coach', 'kit', 'coach', 'done', 1)`);
    type Listed = { id: number; name: string; kind: string; members: number; handles: string[]; memberIds?: number[] };
    const list = async () => ((await call(COACH, '/admin/coach/groups')).json.groups as Listed[]);
    const size = (groups: Listed[], name: string) => groups.find((g) => g.name === name)!.members;
    expect((await call(ANA, '/admin/coach/groups')).status).toBe(403);
    sql(`UPDATE users SET batch_year = ${batchForStudyYear(2, NOW)}, cf_rating = 1250 WHERE id = ${ANA}`);
    const before = await list();
    sql(`UPDATE users SET batch_year = ${batchForStudyYear(3, NOW)}, cf_rating = 1450 WHERE id = ${ANA}`);
    const after = await list();
    expect(size(after, '2nd year')).toBe(size(before, '2nd year') - 1);
    expect(size(after, '3rd year')).toBe(size(before, '3rd year') + 1);
    expect(size(after, 'L2 Pupil to Specialist')).toBe(size(before, 'L2 Pupil to Specialist') - 1);
    expect(size(after, 'L3 Specialist to Expert')).toBe(size(before, 'L3 Specialist to Expert') + 1);
    expect(after.find((g) => g.name === 'All members')!.kind).toBe('all');
    const logged = auditCount();
    expect((await call(COACH, '/admin/coach/groups', 'POST', { name: ' ', memberIds: [ANA] })).status).toBe(400);
    expect((await call(COACH, '/admin/coach/groups', 'POST', { name: 'Empty' })).status).toBe(400);
    expect((await call(COACH, '/admin/coach/groups', 'POST', { name: 'Bad', handles: ['no spaces!'] })).status).toBe(400);
    expect(auditCount()).toBe(logged);
    expect((await call(COACH, '/admin/coach/groups', 'POST', { name: 'Pair', memberIds: [ANA], handles: ['H_BEN', 'outsider_x'] })).status).toBe(200);
    expect(auditCount()).toBe(logged + 1);
    const pair = (await list()).find((g) => g.name === 'Pair')!;
    expect(pair).toMatchObject({ kind: 'custom', members: 2, handles: ['outsider_x'] });
    expect([...pair.memberIds!].sort()).toEqual([ANA, BEN]);
    expect((await call(COACH, `/admin/coach/groups/${pair.id}`, 'PATCH', { name: 'Duo', memberIds: [BEN] })).status).toBe(200);
    expect(auditCount()).toBe(logged + 2);
    const duo = (await list()).find((g) => g.id === pair.id)!;
    expect(duo).toMatchObject({ name: 'Duo', members: 1, memberIds: [BEN], handles: ['outsider_x'] });
    expect(query<{ admin_id: number; action: string }>('SELECT admin_id, action FROM audit_log ORDER BY id DESC LIMIT 1')[0]).toEqual({ admin_id: COACH, action: 'edited group' });
    expect((await call(COACH, `/admin/coach/groups/${after[0].id}`, 'PATCH', { name: 'Everyone' })).status).toBe(400);
    expect(auditCount()).toBe(logged + 2);
  });

  it('73. every pick respects "already solved by" for a group with known solves, and a scheduled set shows in Compete > Virtuals', async () => {
    const COACH = 200;
    const members = [201, 202, 203];
    sql(
      `INSERT INTO users (id, email, name, username, role, onboarding_step, created_at) VALUES (${COACH}, 'coach73@test.dev', 'Dee Coach', 'dee73', 'coach', 'done', 1),
         ${members.map((id) => `(${id}, 'm${id}@test.dev', 'M${id}', 'm${id}', 'student', 'done', 1)`).join(', ')};
       INSERT INTO problems (platform, problem_id, name, rating, url) VALUES ('cf', '2001A', 'Zero', 800, 'u'), ('cf', '2002A', 'One', 800, 'u'), ('cf', '2003A', 'Three', 800, 'u'),
         ('cf', '2004A', 'Recent', 800, 'u'), ('cf', '2005B', 'Fresh', 850, 'u'), ('cf', '2007B', 'Dp', 850, 'u'), ('cf', '2006C', 'Two', 1000, 'u');
       INSERT INTO problem_topics (platform, problem_id, topic_id) VALUES ('cf', '2007B', 'dp73'), ('cf', '2001A', 't73'), ('cf', '2002A', 't73'), ('cf', '2003A', 't73'), ('cf', '2004A', 't73'), ('cf', '2005B', 't73'), ('cf', '2006C', 't73'), ('cf', '2007B', 't73');
       INSERT INTO contests (id, platform, external_id, name, url, start_at, end_at, counts, stage, source, mandatory) VALUES (2004, 'cf', '2004', 'Recent round', 'u', ${NOW - 10 * DAY}, ${NOW - 10 * DAY + 7200}, 0, 4, 'cf', 0);
       INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES (201, 'cf', '2002A', 1, 800, 0), (201, 'cf', '2003A', 1, 800, 0), (202, 'cf', '2003A', 1, 800, 0),
         (201, 'cf', '2006C', 1, 1000, 0), (201, 'cf', '2004A', 1, 800, 0);
       INSERT INTO cf_history (user_id, problem_id) VALUES (203, '2003A'), (202, '2006C');`,
    );
    const group = (await call(COACH, '/admin/coach/groups', 'POST', { name: 'Seventy-three', memberIds: members }));
    expect(group.status).toBe(200);
    const groupId = (await call(COACH, '/admin/coach/groups')).json.groups.find((g: { name: string }) => g.name === 'Seventy-three').id as number;
    // Every slot is limited to this test's own topic, so problems other tests added never match.
    const pick = async (solvedBy: number, slots: object[] = []) =>
      call(COACH, '/admin/coach/contest-designer/pick', 'POST', { preset: 'Div. 4', groupId, solvedBy, slots: Array.from({ length: 6 }, (_, i) => ({ topic: 't73', ...slots[i] })) });
    const logged = auditCount();
    expect((await call(ANA, '/admin/coach/contest-designer/pick', 'POST', { preset: 'Div. 4', groupId, solvedBy: 0 })).status).toBe(403);
    expect((await pick(2)).status).toBe(400);
    for (let round = 0; round < 12; round += 1) {
      const nobody = (await pick(0)).json.slots;
      expect(nobody[0]).toMatchObject({ problem: { problemId: '2001A', solvedBy: 0 }, loosened: false });
      expect(['2005B', '2007B']).toContain(nobody[1].problem.problemId);
      expect(nobody[2]).toMatchObject({ problem: { problemId: '2006C', solvedBy: 2 }, loosened: true });
      expect(nobody[3].problem).toBeNull();
      const one = (await pick(1)).json.slots;
      expect(['2001A', '2002A']).toContain(one[0].problem.problemId);
      expect(one[0].loosened).toBe(false);
      expect(one[2].loosened).toBe(true);
      expect(['2001A', '2002A', '2003A']).toContain((await pick(3)).json.slots[0].problem.problemId);
    }
    expect((await pick(0, [{}, { topic: 'dp73' }])).json.slots[1].problem.problemId).toBe('2007B');
    expect((await pick(0, [{ locked: '2002A' }])).json.slots[0]).toMatchObject({ locked: true, problem: { problemId: '2002A', solvedBy: 1 } });
    expect((await pick(0, [{}, { locked: '2001A' }])).json.slots[0]).toMatchObject({ problem: { problemId: '2002A' }, loosened: true });
    expect(auditCount()).toBe(logged);

    const startAt = NOW + 3 * DAY;
    const schedule = (body: object) => call(COACH, '/admin/coach/contest-designer/schedule', 'POST', { groupId, startAt, minutes: 120, counts: false, problems: ['2001A', '2005B'], ...body });
    expect((await schedule({ startAt: NOW - 5 })).status).toBe(400);
    expect((await schedule({ problems: ['2001A', 'nope'] })).status).toBe(400);
    expect(auditCount()).toBe(logged);
    const made = await schedule({});
    expect(made.status).toBe(200);
    expect(auditCount()).toBe(logged + 1);
    expect((await schedule({})).status).toBe(409);
    const listed = (await call(members[0], '/virtuals')).json as { id: number; name: string; counts: number; startAt: number }[];
    expect(listed.find((v) => v.id === made.json.id)).toMatchObject({ name: 'Club contest · Seventy-three', counts: 0, startAt });
    const standings = (await call(members[0], `/virtuals/${made.json.id}/standings`)).json;
    expect(standings.problems.map((p: { index: string; problemId: string }) => [p.index, p.problemId])).toEqual([['A', '2001A'], ['B', '2005B']]);
  });

  it('coaches and alumni need only Codeforces, and are never tracked for attendance', async () => {
    const COACH = 6;
    sql(`INSERT INTO users (id, email, name, username, created_at) VALUES (${COACH}, 'coach@test.dev', 'Cora Coach', 'cora', 1); INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${COACH}, 'cf', 'h_cora', 1, 'approved', 1)`);
    expect((await call(COACH, '/me', 'PUT', { name: 'Cora Coach', kind: 'coach', batchYear: null })).status).toBe(200);
    expect((await call(COACH, '/me', 'PUT', { name: 'Cora Coach', kind: 'nope' })).status).toBe(400);
    expect((await call(COACH, '/me/onboarding', 'POST')).status).toBe(200);
    expect((await call(COACH, '/me')).json.user).toMatchObject({ kind: 'coach', batchYear: null });
    expect((await call(COACH, '/contests/4/rsvp', 'POST', { going: true })).status).toBe(403);
    const upcoming = (await call(COACH, '/contests/upcoming')).json.find((c: { id: number }) => c.id === 4);
    expect(upcoming.canRsvp).toBe(0);
    expect((await call(ANA, '/contests/upcoming')).json.find((c: { id: number }) => c.id === 4).canRsvp).toBe(1);
    sql(`INSERT INTO contests (id, platform, external_id, name, url, start_at, end_at, counts, stage, source) VALUES (9, 'cf', '909', 'Round K (Div. 2)', 'u', ${NOW - 3 * DAY}, ${NOW - 3 * DAY + 7200}, 1, 3, 'cf')`);
    expect(await ingest('/participation', { platform: 'cf', externalId: '909', presentHandles: ['h_cora', 'h_ana'] })).toBe(200);
    const rows = query<{ user_id: number }>('SELECT user_id FROM attendance WHERE contest_id = 9').map((r) => r.user_id);
    expect(rows).toContain(ANA);
    expect(rows).not.toContain(COACH);
    await ingest('/solves', [solve('h_cora', 'K1', Math.floor(Date.now() / 1000))]);
    expect((await call(ANA, '/leaderboard?period=day')).json.some((r: { userId: number; kind: string }) => r.userId === COACH && r.kind === 'coach')).toBe(true);
  });

  it('10. the nightly jobs run on 50 members and 90 days of solves', async () => {
    const lines: string[] = [];
    const users = Array.from({ length: 50 }, (_, i) => 100 + i);
    lines.push(`INSERT INTO users (id, email, name, username, batch_year, cf_rating, onboarding_step, created_at) VALUES ${users.map((id) => `(${id}, 'm${id}@test.dev', 'Member ${id}', 'm${id}', ${BATCH + (id % 3)}, 1200, 'done', 1)`).join(',')};`);
    lines.push(`INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES ${users.map((id) => `(${id}, 'cf', 'h${id}', 1, 'approved', 1)`).join(',')};`);
    const rows: string[] = [];
    for (const id of users) for (let day = 0; day < 90; day += 2) rows.push(`(${id}, 'cf', 'S${day}', ${NOW - day * DAY}, 1200, 5)`);
    for (let i = 0; i < rows.length; i += 400) lines.push(`INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES ${rows.slice(i, i + 400).join(',')};`);
    const file = join(dir, 'scale.sql');
    writeFileSync(file, lines.join('\n'));
    wrangler(['d1', 'execute', 'cp-tracker', '--local', '--file', file]);
    sql('DELETE FROM at_risk; DELETE FROM stats_daily');
    await tick(istMinuteAt(60, 2));
    await until(() => query<{ n: number }>('SELECT COUNT(*) AS n FROM at_risk')[0].n >= 50, 'at-risk at scale');
    await tick(istMinuteAt(61, 2));
    await tick(istMinuteAt(62, 2));
    await until(() => query<{ n: number }>(`SELECT COUNT(*) AS n FROM stats_daily WHERE key = 'members' AND batch_year = -1`)[0].n === 1, 'stats at scale');
    const engagement = (await call(ADMIN, '/admin/engagement')).json;
    expect(engagement.kpis.members).toBeGreaterThanOrEqual(50);
    expect(engagement.weeks).toHaveLength(10);
  });

  it('11. a push to 100 devices (60 phones, 40 browsers) arrives within 3 cron runs, with at most 50 requests in each', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => {
      const token = i < 60 ? `ExponentPushToken[${i}]` : JSON.stringify({ endpoint: `http://127.0.0.1:${STUB_PORT}/web/${i}`, keys: { p256dh: b64url(createECDH('prime256v1').generateKeys()), auth: b64url(randomBytes(16)) } });
      return `(${ANA}, '${i < 60 ? 'expo' : 'web'}', '${token}', '{"body":"Hello"}', 0)`;
    });
    sql(`INSERT INTO push_queue (user_id, kind, token, payload, not_before) VALUES ${rows.join(',')}`);
    const queued = () => query<{ n: number }>('SELECT COUNT(*) AS n FROM push_queue')[0].n;
    const perRun: number[] = [];
    for (const [run, left] of [25, 10, 0].entries()) {
      const before = stubRequests.expo + stubRequests.web;
      await tick(istMinuteAt(14 * 60 + 12 + run));
      await until(() => queued() === left, `${left} pushes left after run ${run + 1}`);
      perRun.push(stubRequests.expo + stubRequests.web - before);
    }
    expect(stubRequests.expoMessages).toBe(60);
    expect(stubRequests.web).toBe(40);
    expect(Math.max(...perRun)).toBeLessThanOrEqual(50);
  });
  it('12. a finished run leaves its cron_runs row and prunes old ones, and each health check fires at its threshold', async () => {
    const at = istMinuteAt(14 * 60 + 21);
    const minute = Math.floor(at / 60);
    sql(`INSERT INTO cron_runs (minute, finished_at) VALUES (${minute - 2 * 1440 - 1}, 1)`);
    await tick(at);
    await until(() => query<{ n: number }>(`SELECT COUNT(*) AS n FROM cron_runs WHERE minute = ${minute}`)[0].n === 1, 'the cron_runs row');
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM cron_runs WHERE minute < ${minute - 2 * 1440}`)[0].n).toBe(0);

    const health = async () => (await (await fetch(`${BASE}/api/ingest/health`, { headers: { 'X-Ingest-Secret': INGEST } })).json()) as { cronMissed: number; pushBacklog: number; platforms: { platform: string; lastRun: number | null }[] };
    const now = Math.floor(Date.now() / 1000);
    const nowMinute = Math.floor(now / 60);
    // Rows from 1000 minutes ago to 1 minute ahead, so the minutes before the first row are not gaps and a minute rolling over mid-test isn't one either.
    const fill = (missing: string) => sql(`DELETE FROM cron_runs; INSERT INTO cron_runs (minute, finished_at) WITH RECURSIVE m(n) AS (SELECT ${nowMinute - 1000} UNION ALL SELECT n + 1 FROM m WHERE n < ${nowMinute + 1}) SELECT n, n * 60 FROM m ${missing}`);
    fill('');
    expect((await health()).cronMissed).toBe(0);
    fill(`WHERE n != ${nowMinute - 500}`);
    expect((await health()).cronMissed).toBe(1);

    const queue = (count: number, age: number) => sql(`INSERT INTO push_queue (user_id, kind, token, payload, not_before) WITH RECURSIVE m(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM m WHERE n < ${count}) SELECT ${ANA}, 'expo', 't' || n, '{}', ${now - age} FROM m`);
    queue(60, 100);
    queue(50, 400);
    expect((await health()).pushBacklog).toBe(50);
    sql(`INSERT INTO push_queue (user_id, kind, token, payload, not_before) VALUES (${ANA}, 'expo', 'late', '{}', ${now - 400})`);
    expect((await health()).pushBacklog).toBe(51);

    sql(`INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${ANA}, 'leetcode', 'h_ana_lc', 1, 'approved', 0); INSERT OR REPLACE INTO sync_state (lane, last_run_at) VALUES ('leetcode', ${now - 60})`);
    expect((await health()).platforms.find((p) => p.platform === 'leetcode')?.lastRun).toBe(now - 60);
  });

  it('13. upsolve queues follow the contest goal, then the default, then the fallback; the goal locks at the start; + Add and later solves work', async () => {
    const DAN = 80;
    const contest = 950;
    sql(`INSERT INTO users (id, email, name, username, batch_year, cf_rating, onboarding_step, created_at) VALUES (${DAN}, 'dan@test.dev', 'Dan', 'dan', ${BATCH}, 1500, 'done', 1);
         INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${DAN}, 'cf', 'h_dan', 1, 'approved', 1);
         UPDATE users SET cf_rating = 1500 WHERE id = ${ADMIN};
         INSERT INTO contests (id, platform, external_id, name, url, start_at, end_at, counts, stage, source, mandatory) VALUES (${contest}, 'cf', '950', 'Goals Round (Div. 2)', 'u', ${NOW + 3600}, ${NOW + 10800}, 1, 3, 'cf', 0);`);
    expect((await call(ANA, `/contests/${contest}/upsolve-goal`, 'PUT', { goal: 4 })).status).toBe(200);
    expect((await call(BEN, '/me/upsolve-goals', 'PUT', { type: 'div2', goal: 5 })).status).toBe(200);
    expect((await call(BEN, '/me/upsolve-goals', 'PUT', { type: 'atcoder', goal: 5 })).status).toBe(400);
    const next = (await call(ANA, '/me/upsolve-goals')).json.next;
    expect(next).toMatchObject({ contestId: contest, goal: 4, locked: false });
    expect(next.labels).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    sql(`UPDATE contests SET start_at = ${NOW - 3 * DAY}, end_at = ${NOW - 3 * DAY + 7200} WHERE id = ${contest}`);
    expect((await call(ANA, `/contests/${contest}/upsolve-goal`, 'PUT', { goal: 2 })).status).toBe(409);

    const problems = 'ABCDEF'.split('').map((letter) => ({ problemId: `950${letter}`, name: `Problem ${letter}`, rating: 1000 }));
    const solved = { h_ana: ['Problem A'], h_ben: ['Problem A', 'Problem B'], h_ada: ['Problem A'], h_dan: ['Problem A', 'Problem B', 'Problem C'] };
    expect(await ingest('/participation', { platform: 'cf', externalId: '950', presentHandles: [], problems, altProblems: [], solved })).toBe(200);
    const queue = (user: number) => query<{ problem_id: string }>(`SELECT problem_id FROM upsolves WHERE user_id = ${user} AND contest_id = ${contest} ORDER BY problem_id`).map((r) => r.problem_id.slice(3));
    expect(queue(ANA)).toEqual(['B', 'C', 'D']);
    expect(queue(BEN)).toEqual(['C', 'D', 'E']);
    expect(queue(ADMIN)).toEqual(['B', 'C']);
    expect(queue(DAN)).toEqual([]);
    expect(query<{ user_id: number; goal: number; solved_in_contest: number }>(`SELECT user_id, goal, solved_in_contest FROM upsolve_results WHERE contest_id = ${contest} AND user_id IN (${ADMIN}, ${ANA}, ${BEN}, ${DAN}) ORDER BY user_id`)).toEqual([
      { user_id: ADMIN, goal: 3, solved_in_contest: 1 },
      { user_id: ANA, goal: 4, solved_in_contest: 1 },
      { user_id: BEN, goal: 5, solved_in_contest: 2 },
      { user_id: DAN, goal: 3, solved_in_contest: 3 },
    ]);

    const goals = (await call(ANA, '/me/upsolve-goals')).json;
    expect(goals.contests[0]).toMatchObject({ contestId: contest, goal: 4, goalLabel: 'D', solved: 1, status: 'missed' });
    expect(goals.contests[0].past.map((p: { label: string }) => p.label)).toEqual(['E', 'F']);
    expect(goals.record).toEqual([{ contestId: contest, name: 'Goals Round (Div. 2)', hit: false }]);
    expect((await call(DAN, '/me/upsolve-goals')).json.contests[0].status).toBe('hit');
    expect((await call(ANA, `/practice/upsolves/${contest}/950B/add`, 'POST')).status).toBe(400);
    expect((await call(ANA, `/practice/upsolves/${contest}/950E/add`, 'POST')).status).toBe(200);
    expect(queue(ANA)).toEqual(['B', 'C', 'D', 'E']);
    expect(query<{ added: number }>(`SELECT added FROM upsolves WHERE user_id = ${ANA} AND problem_id = '950E'`)[0].added).toBe(1);
    expect((await call(ANA, '/me/upsolve-goals')).json.contests[0].past).toHaveLength(1);

    const rows = async () => ((await call(ANA, '/practice/upsolves')).json as { problemId: string; done: number; added: number }[]);
    expect((await rows()).find((r) => r.problemId === '950B')?.done).toBe(0);
    await ingest('/solves', [solve('h_ana', '950B', NOW - 30)]);
    expect((await rows()).find((r) => r.problemId === '950B')?.done).toBe(1);
    expect((await rows()).find((r) => r.problemId === '950E')?.added).toBe(1);
  });

  it('14. a Learn import writes rows once, nothing when repeated, and only the changed rows when one changes', async () => {
    const rows = [row('L1A', 800, ['t1', 't2']), row('L1B', 900, ['t1'])];
    expect((await learn(rows)).written).toBeGreaterThan(0);
    expect((await learn(rows)).written).toBe(0);
    expect((await learn([row('L1A', 800, ['t1']), rows[1]])).written).toBeGreaterThan(0);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM problem_topics WHERE problem_id = 'L1A'`)[0].n).toBe(1);
    expect((await learn([row('L1A', 800, ['t1']), rows[1]])).written).toBe(0);
  });

  it('15. topic progress and finishers follow solves, by hand count', async () => {
    sql(`UPDATE users SET cf_rating = 1300 WHERE id = ${ANA}`); // ladder 2; earlier tests move Ana's rating
    const progress = async () => (await call(ANA, '/learn/ladders')).json as { ladder: number; progress: Record<string, [number, number]> };
    expect((await progress()).progress.t1).toEqual([0, 2]);
    await ingest('/solves', [solve('h_ana', 'L1A', NOW - 30)]);
    expect((await progress()).progress.t1).toEqual([1, 2]);
    expect((await call(ANA, '/learn/topic/t1')).json.finishers.count).toBe(0);
    await ingest('/solves', [solve('h_ana', 'L1B', NOW - 20)]);
    const topic = (await call(ANA, '/learn/topic/t1')).json;
    expect((await progress()).progress.t1).toEqual([2, 2]);
    expect(topic.finishers).toMatchObject({ count: 1, people: [{ id: ANA }] });
    expect(topic.problems.map((p: { problemId: string; solved: number }) => [p.problemId, p.solved])).toEqual([['L1A', 1], ['L1B', 1]]);
    expect((await call(BEN, '/learn/ladders')).json.progress.t1).toEqual([0, 2]);
    expect((await progress()).ladder).toBe(2);
  });

  it('16. Problems filters match a hand count, and a bookmark shows in Saved', async () => {
    await learn([row('L2A', 1500, ['t3'], 4, 2), row('L2B', 1700, ['t3', 't1'], 2, 2)]);
    const find = async (query: string) => (await call(ANA, `/learn/problems?${query}`)).json as { total: number; items: { problemId: string; club: number; solved: number }[] };
    const ids = async (query: string) => (await find(query)).items.map((p) => p.problemId);
    expect((await find('')).total).toBe(4);
    expect(await ids('ladder=2&sort=rating')).toEqual(['L2A', 'L2B']);
    expect(await ids('min=900&max=1500&sort=rating')).toEqual(['L1B', 'L2A']);
    expect(await ids('status=unsolved&sort=rating')).toEqual(['L2A', 'L2B']);
    expect(await ids('status=solved&sort=rating')).toEqual(['L1A', 'L1B']);
    expect(await ids('stars=4')).toEqual(['L2A']);
    expect(await ids('topic=t1&sort=rating')).toEqual(['L1A', 'L1B', 'L2B']);
    expect(await ids('q=L2&sort=rating')).toEqual(['L2A', 'L2B']);
    expect((await find('source=atcoder')).total).toBe(0);
    expect(await ids('')).toEqual(['L2A', 'L1B', 'L1A', 'L2B']); // stars first, then closest to Ana's 1300
    expect(await ids('sort=newest')).toHaveLength(4);
    const shuffled = await ids('sort=shuffle&seed=7');
    expect([...shuffled].sort()).toEqual(['L1A', 'L1B', 'L2A', 'L2B']);
    expect(await ids('sort=shuffle&seed=7')).toEqual(shuffled);
    expect((await find('status=solved')).items.map((p) => p.club)).toEqual([1, 1]);
    expect((await call(ANA, '/me/bookmarks/cf/NOPE', 'PUT')).status).toBe(404);
    expect((await call(ANA, '/me/bookmarks/cf/L2A', 'PUT')).status).toBe(200);
    const saved = (await call(ANA, '/me/bookmarks')).json as { problemId: string; solved: number }[];
    expect(saved.map((p) => [p.problemId, p.solved])).toEqual([['L2A', 0]]);
    expect((await call(BEN, '/me/bookmarks')).json).toEqual([]);
    expect((await call(ANA, '/me/bookmarks/cf/L2A', 'DELETE')).status).toBe(200);
    expect((await call(ANA, '/me/bookmarks')).json).toEqual([]);
    const search = (await call(ANA, '/search?q=l2a')).json;
    expect(search.problems.map((p: { problemId: string }) => p.problemId)).toEqual(['L2A']);
  });

  it('17. Problems v2: For you and Most important order, quick picks, club solvers and the counts', async () => {
    const [ME, OTHER, THIRD] = [600, 601, 602];
    sql(`INSERT INTO users (id, email, name, username, cf_rating, onboarding_step, created_at) VALUES (${ME}, 'v600@test.dev', 'Vee Me', 'v600', 1487, 'done', 1), (${OTHER}, 'v601@test.dev', 'Otto Other', 'v601', 1000, 'done', 1), (${THIRD}, 'v602@test.dev', 'Thea Third', 'v602', 1000, 'done', 1)`);
    await learn([row('QV1', 1500, ['tv'], 2, 3), row('QV2', 1450, ['tv'], 4, 3), row('QV3', 1700, ['tv'], 4, 3), row('QV4', 1600, ['tv'], 3, 3)]);
    sql(`UPDATE problem_topics SET essential = 0 WHERE problem_id = 'QV2'`);
    sql(`INSERT INTO solves (user_id, platform, problem_id, solved_at, rp, points) VALUES (${ME}, 'cf', 'QV4', ${NOW - 90}, 1600, 1), (${OTHER}, 'cf', 'QV1', ${NOW - 80}, 1500, 1), (${THIRD}, 'cf', 'QV1', ${NOW - 70}, 1500, 1), (${THIRD}, 'cf', 'QV2', ${NOW - 60}, 1450, 1)`);
    const find = async (query: string) => (await call(ME, `/learn/problems?topic=tv&${query}`)).json as { total: number; items: { problemId: string; essential: number; assignment: number; club: number; solvers: { id: number }[] }[] };
    const ids = async (query: string) => (await find(query)).items.map((p) => p.problemId);
    // Essential first, then stars, then closest to 1487; Most important puts stars first.
    expect(await ids('')).toEqual(['QV3', 'QV4', 'QV1', 'QV2']);
    expect(await ids('sort=importance')).toEqual(['QV3', 'QV2', 'QV4', 'QV1']);
    expect(await ids('sort=rating')).toEqual(['QV2', 'QV1', 'QV4', 'QV3']);
    expect(await ids('sort=ratingdesc')).toEqual(['QV3', 'QV4', 'QV1', 'QV2']);
    expect(await ids('sort=club')).toEqual(['QV1', 'QV2', 'QV4', 'QV3']);
    expect(await ids('essential=1&status=unsolved')).toEqual(['QV3', 'QV1']);
    expect(await ids('nobody=1')).toEqual(['QV3']);
    expect(await ids('q=qv2')).toEqual(['QV2']);
    expect(await ids('q=tv&min=1500&max=1600&sort=rating')).toEqual(['QV1', 'QV4']);
    const first = (await find('sort=club')).items[0];
    expect(first).toMatchObject({ club: 2, essential: 1 });
    expect(first.solvers.map((s) => s.id).sort()).toEqual([OTHER, THIRD]);
    // The assignment pick follows the member's groups and open assignments.
    sql(`INSERT INTO groups (id, name, kind) VALUES (970, 'Pick group', 'custom'); INSERT INTO group_members (group_id, user_id) VALUES (970, ${ME});
      INSERT INTO assignments (id, external_id, title, group_id, due_at, bonus, arrived_at) VALUES (9701, 'v2-open', 'Picks', 970, ${NOW + DAY}, 0, ${NOW}), (9702, 'v2-old', 'Late', 970, ${NOW - DAY}, 0, ${NOW - 2 * DAY});
      INSERT INTO assignment_problems (assignment_id, platform, problem_id, position, added_at) VALUES (9701, 'cf', 'QV3', 0, ${NOW}), (9702, 'cf', 'QV1', 0, ${NOW});`);
    expect(await ids('assignment=1')).toEqual(['QV3']);
    expect((await find('assignment=1')).items[0].assignment).toBe(1);
    expect((await call(OTHER, '/learn/problems?assignment=1')).json.total).toBe(0);
    // Out-of-range paging and seeds from the URL give an empty or shuffled page, never an error.
    for (const query of ['page=1e400', 'page=-5', 'sort=shuffle&seed=1e400', 'sort=shuffle&seed=-3', 'min=abc']) expect((await call(ME, `/learn/problems?topic=tv&${query}`)).status, query).toBe(200);
    // Counts for the pills: a rating of 1487 is on L3 (1400–1700); L3 essentials not yet solved are V1 and V3.
    expect((await call(ME, '/learn/picks')).json).toMatchObject({ ladder: 3, min: 1400, max: 1700, essentialsLeft: 2, inAssignment: 1 });
    sql(`DELETE FROM assignment_problems WHERE assignment_id IN (9701, 9702); DELETE FROM assignments WHERE id IN (9701, 9702); DELETE FROM group_members WHERE group_id = 970; DELETE FROM groups WHERE id = 970;
      DELETE FROM solves WHERE user_id IN (${ME}, ${OTHER}, ${THIRD}); DELETE FROM problem_topics WHERE topic_id = 'tv'; DELETE FROM problems WHERE problem_id IN ('QV1', 'QV2', 'QV3', 'QV4'); DELETE FROM users WHERE id IN (${ME}, ${OTHER}, ${THIRD})`);
  });
});

describe('record', { timeout: 120_000 }, () => {
  const DEE = 9;
  const EVE = 10;
  const row = (platform: string, handle: string, problemId: string, name: string, rating: number | string | null, tags: string[], at: number) => ({ platform, handle, problemId, name, rating, tags, url: `https://example.com/${problemId}`, solvedAt: at, live: false });
  const solved = async (search = '') => (await call(DEE, `/users/${DEE}/solved${search}`)).json;
  const names = (json: { rows: { name: string }[] }) => json.rows.map((r) => r.name);
  const log = (user: number, body: unknown) => call(user, '/me/logged', 'POST', body);
  const loggedCount = () => query<{ n: number }>('SELECT COUNT(*) AS n FROM logged_problems')[0].n;

  it('1. counts, rows and filters match a hand count for a member with solves on 5 judges and 2 logged problems', async () => {
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES
      (${DEE}, 'dee@test.dev', 'Dee', 'dee', ${BATCH}, 'student', 1200, 'done', 1), (${EVE}, 'eve@test.dev', 'Eve', 'eve', ${BATCH}, 'student', 1200, 'done', 1)`);
    sql(`INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES
      (${DEE}, 'cf', 'h_dee', 1, 'approved', 1), (${DEE}, 'cc', 'h_dee_cc', 1, 'approved', 1), (${DEE}, 'leetcode', 'h_dee_lc', 1, 'approved', 1),
      (${DEE}, 'atcoder', 'h_dee_ac', 1, 'approved', 1), (${DEE}, 'spoj', 'h_dee_sp', 1, 'approved', 1)`);
    await ingest('/solves', [
      row('cf', 'h_dee', '1A', 'Theatre Square', 1200, ['dp', 'math'], NOW - 500),
      row('cf', 'h_dee', '2B', 'Left Right Box', 1600, ['graphs'], NOW - 400),
      row('cc', 'h_dee_cc', 'FLOW001', 'Add Two Numbers', 1400, [], NOW - 300),
      row('leetcode', 'h_dee_lc', 'two-sum', 'Two Sum', 'Easy', ['array'], NOW - 200),
      row('atcoder', 'h_dee_ac', 'abc100_a', 'Happy Birthday', 400, [], NOW - 100),
      row('spoj', 'h_dee_sp', 'TEST', 'Life, the Universe, and Everything', null, [], NOW - 50),
    ]);
    expect((await log(DEE, { judge: 'usaco', name: 'Bronze Haybales', rating: 900, topics: ['sorting'] })).status).toBe(201);
    expect((await log(DEE, { url: 'https://open.kattis.com/problems/hello', name: 'Hello World' })).status).toBe(201);

    const all = await solved();
    expect(all.counts).toEqual({ all: 8, logged: 2, cf: 2, cc: 1, leetcode: 1, atcoder: 1, spoj: 1, usaco: 1, kattis: 1 });
    expect(all.total).toBe(8);
    expect(all.own).toBe(true);
    expect((await call(BEN, '/users/dee/solved')).json).toMatchObject({ total: 8, own: false });
    expect(all.rows.find((r: { name: string }) => r.name === 'Theatre Square')).toMatchObject({ judge: 'cf', code: '1A', rating: 1200, topics: ['dp', 'math'], found: 'sync' });
    expect(all.rows.find((r: { name: string }) => r.name === 'Two Sum').rating).toBeNull();

    expect(names(await solved('?platform=cf'))).toEqual(['Left Right Box', 'Theatre Square']);
    expect((await solved('?platform=logged')).total).toBe(2);
    expect(names(await solved('?q=hay'))).toEqual(['Bronze Haybales']);
    expect(names(await solved('?q=1a'))).toEqual(['Theatre Square']);
    expect(names(await solved('?topic=dp'))).toEqual(['Theatre Square']);
    expect(names(await solved('?rating=1300-'))).toEqual(['Add Two Numbers', 'Left Right Box']);
    expect((await solved('?rating=-1000')).total).toBe(2);
    expect(names(await solved('?sort=high')).slice(0, 2)).toEqual(['Left Right Box', 'Add Two Numbers']);
    expect(names(await solved('?sort=old')).slice(-1)).toEqual(['Life, the Universe, and Everything']);
    expect((await solved('?page=2')).rows).toEqual([]);
    expect((await solved()).topics).toEqual(['array', 'dp', 'graphs', 'math', 'sorting']);
    expect((await call(BEN, '/users/9999/solved')).status).toBe(404);
  });

  it('2. the CSV has every filtered row', async () => {
    const csv = (await call(DEE, '/me/solved.csv')).json as string;
    const lines = csv.split('\n');
    expect(lines).toHaveLength(9);
    expect(lines[0]).toBe('Problem,Code,Judge,Rating,Topics,Solved (IST),How found,Points,Link');
    expect(csv).toContain('"Life, the Universe, and Everything"');
    expect(((await call(DEE, '/me/solved.csv?platform=logged')).json as string).split('\n')).toHaveLength(3);
    expect(((await call(DEE, '/me/solved.csv?q=zzz')).json as string).split('\n')).toHaveLength(1);
  });

  it('3. a logged problem gives 0 points, and duplicates, future dates and other members are refused', async () => {
    const before = (await call(DEE, `/users/${DEE}`)).json.stats.monthPoints;
    const made = await log(DEE, { url: 'https://www.spoj.com/problems/PRIME1/', name: 'Prime Generator', date: istDate(NOW) });
    expect(made.status).toBe(201);
    const id = made.json.id as number;
    expect((await call(DEE, `/users/${DEE}`)).json.stats.monthPoints).toBe(before);

    expect(await log(DEE, { url: 'https://www.spoj.com/problems/PRIME1/', name: 'Other name' })).toMatchObject({ status: 409, json: { error: 'Already in your list' } });
    expect((await log(DEE, { judge: 'usaco', name: 'bronze haybales' })).status).toBe(409);
    expect((await log(DEE, { url: 'https://codeforces.com/problemset/problem/1/A' })).status).toBe(409);
    expect((await log(DEE, { judge: 'usaco', name: 'Tomorrow', date: istDate(NOW + 2 * DAY) })).status).toBe(400);
    expect((await log(DEE, { judge: 'nowhere', name: 'x' })).status).toBe(400);

    expect((await call(ANA, `/me/logged/${id}`, 'PATCH', { judge: 'usaco', name: 'Mine now' })).status).toBe(403);
    expect((await call(ANA, `/me/logged/${id}`, 'DELETE')).status).toBe(403);
    expect((await call(DEE, `/me/logged/${id}`, 'PATCH', { url: 'https://www.spoj.com/problems/PRIME1/', name: 'Prime Generator II', rating: 1100, topics: ['math'] })).status).toBe(200);
    expect(query<{ name: string; rating: number }>(`SELECT name, rating FROM logged_problems WHERE id = ${id}`)).toEqual([{ name: 'Prime Generator II', rating: 1100 }]);
    expect((await call(DEE, '/me/logged/99999', 'DELETE')).status).toBe(404);
  });

  it('4. a later synced solve of the same problem deletes the logged row', async () => {
    expect(query(`SELECT 1 FROM logged_problems WHERE problem_id = 'PRIME1'`)).toHaveLength(1);
    await ingest('/solves', [row('spoj', 'h_dee_sp', 'PRIME1', 'Prime Generator', null, [], NOW - 10)]);
    expect(query(`SELECT 1 FROM logged_problems WHERE problem_id = 'PRIME1'`)).toHaveLength(0);
    const json = await solved('?q=prime');
    expect(json.rows).toHaveLength(1);
    expect(json.rows[0]).toMatchObject({ judge: 'spoj', found: 'sync', loggedId: null });
    expect(json.counts.all).toBe(9);
  });

  it('5. at most logged_per_day problems a day, from settings', async () => {
    sql(`UPDATE settings SET value = 3 WHERE key = 'logged_per_day'`);
    const before = loggedCount();
    for (const n of [1, 2, 3]) expect((await log(EVE, { judge: 'other', name: `Problem ${n}` })).status).toBe(201);
    expect(await log(EVE, { judge: 'other', name: 'Problem 4' })).toMatchObject({ status: 429 });
    expect(loggedCount()).toBe(before + 3);
  });
});

describe('daily judges', { timeout: 120_000 }, () => {
  const FAY = 300;
  const GUS = 301;
  const SEEN = NOW - 10;
  const solve = (platform: string, handle: string, problemId: string, extra: object = {}) => ({ platform, handle, problemId, solvedAt: SEEN, live: false, found: 'daily', ...extra });
  const mine = (user: number) => query<{ platform: string; problem_id: string; rp: number; points: number; found: string }>(`SELECT platform, problem_id, rp, points, found FROM solves WHERE user_id = ${user} ORDER BY platform, problem_id`);

  it('1. a new handle first sync is history; later syncs score only rated problems', async () => {
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES
      (${FAY}, 'fay@test.dev', 'Fay', 'fay', ${BATCH}, 'student', 1200, 'done', 1), (${GUS}, 'gus@test.dev', 'Gus', 'gus', ${BATCH}, 'student', 1200, 'done', 1)`);
    sql(`INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES
      (${FAY}, 'spoj', 'h_fay_sp', 1, 'approved', 0), (${FAY}, 'vjudge', 'h_fay_vj', 1, 'approved', 0), (${GUS}, 'vjudge', 'h_gus_vj', 1, 'approved', 0)`);
    sql(`INSERT INTO problems (platform, problem_id, name, rating, est_rating, confidence) VALUES
      ('spoj', 'D_EST', 'Estimated', NULL, 1500, 'low'), ('spoj', 'D_OFF', 'Official', 1100, NULL, 'official'), ('cf', '9991A', 'Mapped', 1200, NULL, 'official')
      ON CONFLICT (platform, problem_id) DO NOTHING`);

    expect(await ingest('/solves', [solve('spoj', 'h_fay_sp', 'D_EST'), solve('spoj', 'h_fay_sp', 'D_UNRATED')])).toBe(200);
    expect(mine(FAY).map((s) => [s.problem_id, s.points, s.found])).toEqual([['D_EST', 0, 'history'], ['D_UNRATED', 0, 'history']]);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM handles WHERE user_id = ${FAY} AND platform = 'spoj' AND history_imported_at IS NOT NULL`)[0].n).toBe(1);

    expect(await ingest('/solves', [solve('spoj', 'h_fay_sp', 'D_EST'), solve('spoj', 'h_fay_sp', 'D_OFF'), solve('spoj', 'h_fay_sp', 'D_NEW_UNRATED')])).toBe(200);
    const rows = mine(FAY);
    expect(rows.find((s) => s.problem_id === 'D_OFF')).toMatchObject({ rp: 1100, found: 'daily' });
    expect(rows.find((s) => s.problem_id === 'D_OFF')!.points).toBeGreaterThan(0);
    expect(rows.find((s) => s.problem_id === 'D_NEW_UNRATED')).toMatchObject({ rp: 0, points: 0, found: 'daily' });
    expect(rows.find((s) => s.problem_id === 'D_EST')).toMatchObject({ points: 0, found: 'history' });
  });

  it('2. a CP Ladder estimate scores at low confidence', async () => {
    sql(`INSERT INTO problems (platform, problem_id, name, est_rating, confidence) VALUES ('spoj', 'D_EST3', 'Estimated 3', 1500, 'low')`);
    expect(await ingest('/solves', [solve('spoj', 'h_fay_sp', 'D_EST3')])).toBe(200);
    const row = mine(FAY).find((s) => s.problem_id === 'D_EST3')!;
    expect(row).toMatchObject({ rp: 1500, found: 'daily' });
    expect(row.points).toBeGreaterThan(0);
  });

  it('3. a VJudge solve of a SPOJ or Codeforces problem counts once, whichever judge saw it first', async () => {
    // VJudge's first sync is history; the second finds the mapped problems.
    expect(await ingest('/solves', [solve('vjudge', 'h_fay_vj', 'HDU-1')])).toBe(200);
    expect(await ingest('/solves', [
      solve('spoj', 'h_fay_vj', 'D_OFF', { via: 'vjudge' }),
      solve('spoj', 'h_fay_vj', 'D_VJ_FIRST', { via: 'vjudge' }),
      solve('cf', 'h_fay_vj', '9991A', { via: 'vjudge' }),
      solve('vjudge', 'h_fay_vj', 'HDU-2'),
    ])).toBe(200);
    const rows = mine(FAY);
    expect(rows.filter((s) => s.problem_id === 'D_OFF')).toHaveLength(1);
    expect(rows.find((s) => s.problem_id === 'D_OFF')!.points).toBeGreaterThan(0);
    expect(rows.find((s) => s.problem_id === 'D_VJ_FIRST')).toMatchObject({ platform: 'spoj', found: 'daily', rp: 0 });
    expect(rows.find((s) => s.problem_id === '9991A')).toMatchObject({ platform: 'cf', rp: 1200, found: 'daily' });
    expect(rows.find((s) => s.problem_id === 'HDU-2')).toMatchObject({ platform: 'vjudge', found: 'daily' });

    expect(await ingest('/solves', [solve('spoj', 'h_fay_sp', 'D_VJ_FIRST')])).toBe(200);
    expect(mine(FAY).filter((s) => s.problem_id === 'D_VJ_FIRST')).toHaveLength(1);
    expect(mine(GUS)).toEqual([]);
  });

  it('3b. the record shows the CP Ladder estimate as estimated and the official rating as official', async () => {
    const rows = (await call(FAY, `/users/${FAY}/solved?platform=spoj`)).json.rows as { code: string; rating: number | null; estimated: boolean }[];
    expect(rows.find((r) => r.code === 'D_EST3')).toMatchObject({ rating: 1500, estimated: true });
    expect(rows.find((r) => r.code === 'D_OFF')).toMatchObject({ rating: 1100, estimated: false });
    expect(rows.find((r) => r.code === 'D_UNRATED')).toMatchObject({ rating: null, estimated: false });
  });

  it('3c. a logged problem left without a rating takes the estimate and shows it as estimated', async () => {
    sql(`INSERT INTO problems (platform, problem_id, name, est_rating, confidence) VALUES ('spoj', 'D_LOG', 'To log', 1400, 'medium')`);
    expect((await call(FAY, '/me/logged', 'POST', { url: 'https://www.spoj.com/problems/D_LOG/' })).status).toBe(201);
    const rows = (await call(FAY, `/users/${FAY}/solved?platform=logged`)).json.rows as { rating: number | null; estimated: boolean }[];
    expect(rows).toMatchObject([{ rating: 1400, estimated: true }]);
  });

  it('4. a handle the site does not know is marked broken', async () => {
    expect(await ingest('/broken', { platform: 'vjudge', handle: 'h_gus_vj' })).toBe(200);
    expect(query<{ broken: number }>(`SELECT broken FROM handles WHERE user_id = ${GUS}`)[0].broken).toBe(1);
  });

  it('5. a daily-judge handle goes to approval as waiting, with a CSES link cut down to the number', async () => {
    expect((await call(GUS, '/me/handles/cses', 'PUT', { handle: 'https://cses.fi/user/316452' })).status).toBe(200);
    expect(query(`SELECT handle, status, approved_at FROM handles WHERE user_id = ${GUS} AND platform = 'cses'`)).toEqual([{ handle: '316452', status: 'waiting', approved_at: null }]);
    expect((await call(ADMIN, `/admin/handles/${GUS}/cses`, 'PATCH', { status: 'approved' })).status).toBe(200);
    expect(query<{ status: string }>(`SELECT status FROM handles WHERE user_id = ${GUS} AND platform = 'cses'`)[0].status).toBe('approved');
  });

  it('6. a first read that finds no solves still counts as the history import, so the next solves score', async () => {
    sql(`INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${GUS}, 'spoj', 'h_gus_sp', 1, 'approved', 0)`);
    sql(`INSERT INTO problems (platform, problem_id, name, rating, confidence) VALUES ('spoj', 'D_GUS', 'Rated', 1300, 'official') ON CONFLICT (platform, problem_id) DO NOTHING`);
    expect(await ingest('/synced', { platform: 'spoj', handles: ['H_GUS_SP'] })).toBe(200);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM handles WHERE user_id = ${GUS} AND platform = 'spoj' AND history_imported_at IS NOT NULL`)[0].n).toBe(1);
    expect(await ingest('/solves', [solve('spoj', 'h_gus_sp', 'D_GUS')])).toBe(200);
    expect(mine(GUS).find((s) => s.problem_id === 'D_GUS')).toMatchObject({ found: 'daily', rp: 1300 });
    expect(mine(GUS).find((s) => s.problem_id === 'D_GUS')!.points).toBeGreaterThan(0);
  });
});

// CP Ladder assignments. Users 400+ and external ids "ext-*" belong to this block only.
describe('assignments', { timeout: 120_000 }, () => {
  const [AMY, BOB, CID, DAN] = [400, 401, 402, 403];
  const TEAM = 960;
  const base = parseAssignment(detailFixture);
  const making = (externalId: string, title: string, from: number, to: number) => ({ ...base, externalId, title, problems: base.problems.slice(from, to) });
  const post = async (body: unknown) => (await fetch(`${BASE}/api/ingest/assignments`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Secret': INGEST }, body: JSON.stringify(body) })).json() as Promise<Record<string, number>>;
  const sync = (assignments: unknown[]) => post({ startedAt: Math.floor(Date.now() / 1000), assignments });
  const idOf = (externalId: string) => query<{ id: number }>(`SELECT id FROM assignments WHERE external_id = '${externalId}'`)[0].id;
  const row = (externalId: string) => query<{ id: number; title: string; group_id: number; flagged: string | null; hidden: number; sent_at: number | null; due_at: number | null; bonus: number; arrived_at: number }>(`SELECT * FROM assignments WHERE external_id = '${externalId}'`)[0];
  const countProblems = (externalId: string) => query<{ n: number }>(`SELECT COUNT(*) AS n FROM assignment_problems WHERE assignment_id = ${idOf(externalId)}`)[0].n;
  const pushedTo = (type: string) => query<{ user_id: number }>(`SELECT user_id FROM push_log WHERE type = '${type}' ORDER BY user_id`).map((r) => r.user_id);
  const later = () => tick(Math.floor(Date.now() / 1000) + 400);

  it('69. a new assignment is flagged on All members, reaches exactly its group, a changed one pushes once and a deleted one is hidden', async () => {
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES
      (${AMY}, 'amy@asg.dev', 'Amy', 'asg_amy', ${BATCH}, 'student', 1200, 'done', 1), (${BOB}, 'bob@asg.dev', 'Bob', 'asg_bob', ${BATCH}, 'student', 1200, 'done', 1),
      (${CID}, 'cid@asg.dev', 'Cid', 'asg_cid', ${BATCH}, 'student', 1200, 'done', 1), (${DAN}, 'dan@asg.dev', 'Dan', 'asg_dan', ${BATCH}, 'student', 1200, 'done', 1);
      INSERT INTO groups (id, name, kind) VALUES (${TEAM}, 'Team', 'custom');
      INSERT INTO group_members (group_id, user_id) VALUES (${TEAM}, ${AMY}), (${TEAM}, ${BOB});
      INSERT INTO push_tokens (token, user_id, kind) VALUES ('ExponentPushToken[amy]', ${AMY}, 'expo'), ('ExponentPushToken[dan]', ${DAN}, 'expo')`);
    expect((await fetch(`${BASE}/api/ingest/assignments/owner`, { headers: { 'X-Ingest-Secret': INGEST } }).then((r) => r.json())) as unknown).toEqual({ owner: 'Anshul_Johri' });

    expect(await sync([making('ext-a', 'Dynamic Programming', 0, 35), making('ext-b', 'Short set', 0, 5)])).toMatchObject({ new: 2, changed: 0, unchanged: 0, gone: 0, problems: 40 });
    const all = query<{ id: number }>(`SELECT id FROM groups WHERE kind = 'all'`)[0].id;
    expect(row('ext-a')).toMatchObject({ group_id: all, flagged: 'group', hidden: 0, sent_at: null, bonus: 1.5 });
    expect(row('ext-a').due_at! - Math.floor(Date.now() / 1000)).toBeGreaterThan(6 * DAY);
    expect(countProblems('ext-a')).toBe(35);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM problems WHERE platform = 'atcoder' AND problem_id = 'dp_a' AND name = 'Frog 1' AND est_rating = 900`)[0].n).toBe(1);

    // An identical run changes nothing, and nobody is pushed until the 5 minutes are up.
    expect(await sync([making('ext-a', 'Dynamic Programming', 0, 35), making('ext-b', 'Short set', 0, 5)])).toMatchObject({ new: 0, changed: 0, unchanged: 2 });
    expect(query<{ n: number }>('SELECT COUNT(*) AS n FROM assignments')[0].n).toBe(2);

    // The coach picks the group within the 5 minutes; the push goes to that group only.
    sql(`UPDATE assignments SET group_id = ${TEAM}, flagged = NULL`);
    await tick(Math.floor(Date.now() / 1000) + 60);
    expect(row('ext-a').sent_at).toBeNull();
    await later();
    expect(pushedTo(`assignment_new_${idOf('ext-a')}`)).toEqual([AMY, BOB]);
    expect(pushedTo(`assignment_new_${idOf('ext-b')}`)).toEqual([AMY, BOB]);
    expect(row('ext-a').sent_at).not.toBeNull();
    const logged = query<{ n: number }>(`SELECT COUNT(*) AS n FROM push_log WHERE type LIKE 'assignment_new_%'`)[0].n;
    await later();
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM push_log WHERE type LIKE 'assignment_new_%'`)[0].n).toBe(logged);

    // A changed assignment: two problems removed, one added and a new title, all in place, and one push.
    const changed = { ...making('ext-a', 'DP (renamed)', 0, 35) };
    changed.problems = [...changed.problems.slice(2), { ...base.problems[0], problemId: 'new1', name: 'Fresh' }];
    expect(await sync([changed, making('ext-b', 'Short set', 0, 5)])).toMatchObject({ new: 0, changed: 1, unchanged: 1, added: 1 });
    expect(row('ext-a').title).toBe('DP (renamed)');
    expect(countProblems('ext-a')).toBe(34);
    expect(pushedTo(`assignment_added_${idOf('ext-a')}`)).toEqual([AMY, BOB]);
    expect(await sync([changed, making('ext-b', 'Short set', 0, 5)])).toMatchObject({ changed: 0, unchanged: 2, added: 0 });

    // Gone from CP Ladder: hidden. Back again: shown.
    expect(await sync([changed])).toMatchObject({ gone: 1 });
    expect(row('ext-b').hidden).toBe(1);
    expect(await sync([changed, making('ext-b', 'Short set', 0, 5)])).toMatchObject({ changed: 1, gone: 0 });
    expect(row('ext-b').hidden).toBe(0);

    // A failed run is recorded and changes nothing.
    await post({ startedAt: Math.floor(Date.now() / 1000), error: 'CP Ladder is down' });
    expect(query<{ ok: number; error: string }>('SELECT ok, error FROM cpladder_syncs ORDER BY id DESC LIMIT 1')[0]).toEqual({ ok: 0, error: 'CP Ladder is down' });
    expect(row('ext-a').title).toBe('DP (renamed)');
    expect((await fetch(`${BASE}/api/ingest/assignments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(401);
  });

  it('70. the coach page shows sync status and Needs a look, edits are audited, Sync now stops for 10 minutes, and students are refused', async () => {
    const COACH = 410;
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, onboarding_step, created_at) VALUES (${COACH}, 'coach@asg.dev', 'Cleo Coach', 'asg_cleo', ${BATCH}, 'coach', 'done', 1)`);
    const list = async () => (await call(COACH, '/admin/coach/assignments')).json;
    const edit = (id: number, body: unknown) => call(COACH, `/admin/coach/assignments/${id}`, 'PATCH', body);
    const switches = (body: unknown) => call(COACH, '/admin/coach/assignments/switches', 'PUT', body);
    for (const [method, path] of [['GET', ''], ['GET', '/count'], ['PATCH', '/1'], ['PUT', '/switches'], ['POST', '/sync']]) expect((await call(AMY, `/admin/coach/assignments${path}`, method, method === 'GET' ? undefined : {})).status).toBe(403);

    // A new arrival sits on All members with a flag until the coach picks a group.
    expect(await sync([making('ext-a', 'DP (renamed)', 0, 34), making('ext-b', 'Short set', 0, 5), making('ext-c', 'Fresh one', 5, 9)])).toMatchObject({ new: 1 });
    const fresh = idOf('ext-c');
    const count = async () => (await call(COACH, '/admin/coach/assignments/count')).json.assignments;
    expect(await count()).toBe(1);
    sql("UPDATE assignments SET arrived_at = arrived_at - 2 * 86400 WHERE external_id = 'ext-b'; UPDATE assignment_problems SET added_at = added_at - 2 * 86400 WHERE assignment_id = " + idOf('ext-b'));
    let page = await list();
    expect(page.sync.run).toMatchObject({ ok: true, summary: { new: 1 } });
    expect(page.sync.nextAt).toBeGreaterThan(page.now);
    expect(page.assignments[0]).toMatchObject({ id: fresh, title: 'Fresh one', tag: 'new', flagged: true, problems: 4, members: page.groups.find((g: { name: string }) => g.name === 'All members').members });
    expect(page.assignments.find((a: { id: number }) => a.id === idOf('ext-b'))).toMatchObject({ tag: 'live', flagged: false, groupId: TEAM, pushedTo: 2, finished: 0, members: 2 });
    expect(page.assignments.find((a: { id: number }) => a.id === idOf('ext-a'))).toMatchObject({ judges: expect.arrayContaining(['AtCoder', 'CSES']) });
    expect(page.switches).toEqual({ push: true, reminders: true, defaultDue: true, home: true });

    // Group, deadline and bonus only; bad input changes nothing and writes no audit row.
    const logged = auditCount();
    expect((await edit(fresh, { groupId: 99999 })).status).toBe(400);
    expect((await edit(fresh, { bonus: -1 })).status).toBe(400);
    expect((await edit(fresh, { bonus: 0.5 })).status).toBe(400);
    expect((await edit(fresh, { dueDate: 'next week' })).status).toBe(400);
    expect((await edit(424242, { bonus: 1 })).status).toBe(404);
    expect(auditCount()).toBe(logged);
    expect((await edit(fresh, { groupId: TEAM, dueDate: '2031-01-10', bonus: 2 })).status).toBe(200);
    expect(row('ext-c')).toMatchObject({ group_id: TEAM, flagged: null, bonus: 2, due_at: istDateStart('2031-01-10') + DAY });
    expect(auditCount()).toBe(logged + 1);
    expect(query<{ admin_id: number; action: string; target: string; before: string; after: string }>('SELECT admin_id, action, target, before, after FROM audit_log ORDER BY id DESC LIMIT 1')[0]).toMatchObject({ admin_id: COACH, action: 'edited assignment', target: 'Fresh one' });
    expect(JSON.parse(query<{ after: string }>('SELECT after FROM audit_log ORDER BY id DESC LIMIT 1')[0].after)).toEqual({ groupId: TEAM, dueAt: istDateStart('2031-01-10') + DAY, bonus: 2 });
    expect(await count()).toBe(0);
    expect((await edit(fresh, { dueDate: null })).status).toBe(200);
    expect(row('ext-c').due_at).toBeNull();

    // The four switches take effect at once and are audited; with the deadline switch off a new one has none.
    expect((await switches({ push: true })).status).toBe(400);
    expect((await switches({ push: false, reminders: true, defaultDue: false, home: true })).status).toBe(200);
    expect(auditCount()).toBe(logged + 4);
    expect(query<{ value: number; pending_value: number | null }>(`SELECT value, pending_value FROM settings WHERE key = 'assignment_push'`)[0]).toEqual({ value: 0, pending_value: null });
    expect(await sync([making('ext-a', 'DP (renamed)', 0, 34), making('ext-b', 'Short set', 0, 5), making('ext-c', 'Fresh one', 5, 9), making('ext-d', 'No deadline', 9, 11)])).toMatchObject({ new: 1 });
    expect(row('ext-d').due_at).toBeNull();
    expect((await list()).switches).toEqual({ push: false, reminders: true, defaultDue: false, home: true });
    expect((await switches({ push: true, reminders: true, defaultDue: true, home: true })).status).toBe(200);
    expect((await call(COACH, '/admin/coach/assignments')).json.assignments.some((a: { id: number }) => a.id === idOf('ext-d'))).toBe(true);

    // Sync now: the first press is logged (the dispatch itself can't reach GitHub here), the second inside 10 minutes is refused.
    const first = await call(COACH, '/admin/coach/assignments/sync', 'POST');
    expect([200, 502]).toContain(first.status);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'ran assignment sync'`)[0].n).toBe(1);
    expect(await call(COACH, '/admin/coach/assignments/sync', 'POST')).toMatchObject({ status: 429 });
    page = await list();
    expect(page.sync.cooldownUntil).toBeGreaterThan(page.now + 9 * 60);
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_log WHERE action = 'ran assignment sync'`)[0].n).toBe(1);

    // A failed sync shows its error; a manual (USACO) problem is listed as unchecked.
    await post({ startedAt: Math.floor(Date.now() / 1000), error: 'CP Ladder is down' });
    expect((await list()).sync.run).toMatchObject({ ok: false, error: 'CP Ladder is down' });
    const usaco = { ...making('ext-e', 'Manual one', 0, 0), problems: [{ platform: 'usaco', problemId: 'usaco-1', name: 'Haybales', url: 'https://usaco.org/x', estRating: null, confidence: null, manual: true }] };
    await sync([making('ext-a', 'DP (renamed)', 0, 34), making('ext-b', 'Short set', 0, 5), making('ext-c', 'Fresh one', 5, 9), making('ext-d', 'No deadline', 9, 11), usaco]);
    expect((await list()).manual).toEqual([{ id: idOf('ext-e'), title: 'Manual one', problems: ['Haybales'] }]);
  });

  it('71. a solve after arrival gets the bonus once and older solves only tick off; lists, chip, feed and reminders reach the right members', async () => {
    const EVE = 404;
    const cf = (id: string) => ({ platform: 'cf', problemId: id, name: `Problem ${id}`, url: `https://codeforces.com/problemset/problem/${id.slice(0, 4)}/A`, estRating: 1000, confidence: 'official' as const, manual: false });
    const usaco = { platform: 'usaco', problemId: 'usaco-7', name: 'Haybales 7', url: 'https://usaco.org/p7', estRating: null, confidence: null, manual: true };
    const four = { externalId: 'ext-f', title: 'Four', problems: [cf('7001A'), cf('7002A'), cf('7003A'), usaco] };
    const second = { externalId: 'ext-g', title: 'Second', problems: [cf('7002A')] };
    const older = { externalId: 'ext-h', title: 'Old one', problems: [cf('7004A')] };
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES (${EVE}, 'eve@asg.dev', 'Eve', 'asg_eve', ${OTHER_BATCH}, 'student', 1200, 'done', 1);
      INSERT INTO group_members (group_id, user_id) VALUES (${TEAM}, ${EVE});
      INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${AMY}, 'cf', 'asg_h_amy', 1, 'approved', 1), (${BOB}, 'cf', 'asg_h_bob', 1, 'approved', 1), (${DAN}, 'cf', 'asg_h_dan', 1, 'approved', 1)`);
    await sync([four, second, older]);
    const [fourId, secondId, oldId] = [idOf('ext-f'), idOf('ext-g'), idOf('ext-h')];
    for (const [id, body] of [[fourId, { groupId: TEAM }], [secondId, { groupId: TEAM, bonus: 2 }], [oldId, { groupId: TEAM, dueDate: '2020-01-01' }]] as const) expect((await call(ADMIN, `/admin/coach/assignments/${id}`, 'PATCH', body)).status).toBe(200);

    // Solves: AMY's was before the assignment arrived, BOB's after; DAN is not in the group; 7002A is in two assignments (1.5x and 2x, the best applies); 7004A is past its deadline.
    const arrived = row('ext-f').arrived_at;
    await ingest('/solves', [solve('asg_h_amy', '7001A', arrived - 3600), solve('asg_h_bob', '7001A', arrived + 1), solve('asg_h_dan', '7001A', arrived + 1), solve('asg_h_bob', '7002A', arrived + 1), solve('asg_h_bob', '7004A', arrived + 1)]);
    const stored = (user: number, problem: string) => query<{ assignment_bonus: number; points: number }>(`SELECT assignment_bonus, points FROM solves WHERE user_id = ${user} AND problem_id = '${problem}'`)[0];
    expect(stored(AMY, '7001A').assignment_bonus).toBe(0);
    // The extra is half the normal points at 1.5x, and all of them at 2x; it sits inside points.
    const earned = stored(BOB, '7001A').assignment_bonus;
    expect(earned).toBeGreaterThan(0);
    expect(earned).toBeCloseTo((stored(BOB, '7001A').points - earned) * 0.5, 1);
    expect(stored(DAN, '7001A').assignment_bonus).toBe(0);
    expect(stored(BOB, '7002A').assignment_bonus).toBeCloseTo(stored(BOB, '7002A').points - stored(BOB, '7002A').assignment_bonus, 1);
    expect(stored(BOB, '7004A').assignment_bonus).toBe(0);

    // The member's list: ticked problems, earned bonus, "N of M finished"; a manual problem is ticked by logging it.
    const mine = async (user: number) => (await call(user, '/practice/assignments')).json;
    const card = (json: { open: { title: string }[] }, title: string) => json.open.find((a) => a.title === title) as any;
    let view = await mine(BOB);
    expect(card(view, 'Four')).toMatchObject({ group: 'Team', bonus: 1.5, done: 2, total: 4, finished: 0, members: 3 });
    expect(card(view, 'Four').problems.map((p: { problemId: string; done: boolean; bonusEarned: number; manual: boolean }) => [p.problemId, p.done, p.bonusEarned, p.manual])).toEqual([['7001A', true, earned, false], ['7002A', true, stored(BOB, '7002A').assignment_bonus, false], ['7003A', false, 0, false], ['usaco-7', false, 0, true]]);
    expect(view.past).toEqual([expect.objectContaining({ title: 'Old one', done: 1, total: 1 })]);
    expect(view.home).toBe(true);
    expect(view.syncedAt).toBeGreaterThan(0);
    expect(card(await mine(AMY), 'Four')).toMatchObject({ done: 1 });
    expect((await mine(DAN)).open).toEqual([]);
    expect((await call(BOB, '/me/logged', 'POST', { url: 'https://usaco.org/p7', name: 'Haybales 7', date: istDate(NOW) })).status).toBe(201);
    expect(card(await mine(BOB), 'Four')).toMatchObject({ done: 3 });
    await ingest('/solves', [solve('asg_h_bob', '7003A', arrived + 2)]);
    view = await mine(BOB);
    expect(card(view, 'Four')).toMatchObject({ done: 4, finished: 1, members: 3 });
    expect(stored(BOB, '7003A').assignment_bonus).toBeGreaterThan(0);

    // The feed, the Learn chip and the Home card follow.
    const finished = ((await call(BOB, '/feed')).json as { kind: string; userId: number; text?: string }[]).find((item) => item.kind === 'assignment');
    expect(finished).toMatchObject({ userId: BOB, text: 'Four' });
    sql(`INSERT INTO problem_topics (platform, problem_id, topic_id, essential) VALUES ('cf', '7003A', 'tp71', 1)`);
    expect((await call(AMY, '/learn/topic/tp71')).json.assignment).toMatchObject({ title: 'Four' });
    expect((await call(DAN, '/learn/topic/tp71')).json.assignment).toBeNull();

    // Reminders: 2 days before and on the last day at 20:00 IST, only to members with problems left and not in an exam week. EVE is in one.
    const week = (await call(ADMIN, '/admin/exam-weeks', 'POST', { name: 'Asg exams', from: NOW - DAY, to: NOW + 2 * DAY, batches: [OTHER_BATCH] })).json;
    sql(`UPDATE assignments SET due_at = ${TODAY_START + 3 * DAY}, sent_at = 1 WHERE id = ${fourId}`);
    await tick(istMinuteAt(1200));
    expect(pushedTo(`assignment_reminder_${fourId}_1`)).toEqual([AMY]);
    sql(`UPDATE assignments SET due_at = ${TODAY_START + DAY} WHERE id = ${fourId}`);
    await tick(istMinuteAt(1200));
    expect(pushedTo(`assignment_reminder_${fourId}_2`)).toEqual([AMY]);
    await tick(istMinuteAt(1200));
    expect(query<{ n: number }>(`SELECT COUNT(*) AS n FROM push_log WHERE type LIKE 'assignment_reminder_${fourId}_%'`)[0].n).toBe(2);
    expect((await call(ADMIN, `/admin/exam-weeks/${week.id}`, 'DELETE')).status).toBe(200);

    // Gone from CP Ladder it disappears; a removed problem goes but the bonus already earned stays.
    await sync([second, older]);
    expect((await mine(BOB)).open.map((a: { title: string }) => a.title)).toEqual(['Second']);
    await sync([{ ...four, problems: four.problems.slice(1) }, second, older]);
    expect(card(await mine(BOB), 'Four')).toMatchObject({ total: 3, done: 3 });
    expect(stored(BOB, '7001A').assignment_bonus).toBe(earned);
  });

  it('72. the progress grid matches a hand count, and a nudge reaches only members who have not started, once a day', async () => {
    const [COACH, EVE] = [410, 404];
    const ids = ['7101A', '7102A', '7103A', '7104A'];
    const problems = ids.map((id) => ({ platform: 'cf', problemId: id, name: `Problem ${id}`, url: 'https://codeforces.com/x', estRating: 1000, confidence: 'official' as const, manual: false }));
    sql(`INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (${TEAM}, ${DAN})`);
    await sync([{ externalId: 'ext-i', title: 'Grid', problems }]);
    const id = idOf('ext-i');
    expect((await call(ADMIN, `/admin/coach/assignments/${id}`, 'PATCH', { groupId: TEAM })).status).toBe(200);
    const at = row('ext-i').arrived_at + 1;
    await ingest('/solves', [...ids.map((p) => solve('asg_h_bob', p, at)), solve('asg_h_amy', '7101A', at), solve('asg_h_amy', '7102A', at)]);

    // Amy 2 of 4, Bob 4 of 4, Dan and Eve nothing; solved by 2, 2, 1, 1.
    const progress = async (user = COACH) => call(user, `/admin/coach/assignments/${id}`);
    const { json } = await progress();
    expect(json.counts).toEqual({ finished: 1, halfway: 1, notStarted: 2 });
    expect(json.people.map((p: { name: string; solved: boolean[]; done: number }) => [p.name, p.solved, p.done])).toEqual([
      ['Amy', [true, true, false, false], 2],
      ['Bob', [true, true, true, true], 4],
      ['Dan', [false, false, false, false], 0],
      ['Eve', [false, false, false, false], 0],
    ]);
    expect(json.problems.map((p: { solvedBy: number }) => p.solvedBy)).toEqual([2, 2, 1, 1]);
    expect(json.stuck.map((p: { problemId: string }) => p.problemId)).toEqual(['7103A', '7104A']);
    expect(json.nudge).toMatchObject({ count: 2, canNudge: true, preview: { title: 'Your coach is waiting on you', body: 'Grid · start with 7101A' } });
    expect((await progress(AMY)).status).toBe(403);
    expect((await call(COACH, '/admin/coach/assignments/424242')).status).toBe(404);

    // The nudge goes to Dan and Eve only, once per day, and is audited.
    expect((await call(AMY, `/admin/coach/assignments/${id}/nudge`, 'POST')).status).toBe(403);
    expect(await call(COACH, `/admin/coach/assignments/${id}/nudge`, 'POST')).toMatchObject({ status: 200, json: { sent: 2 } });
    expect(pushedTo(`assignment_nudge_${id}`)).toEqual([DAN, EVE]);
    expect(query<{ admin_id: number }>(`SELECT admin_id FROM audit_log WHERE action = 'nudged assignment'`)).toEqual([{ admin_id: COACH }]);
    expect((await call(COACH, `/admin/coach/assignments/${id}/nudge`, 'POST')).status).toBe(429);
    expect((await progress()).json.nudge).toMatchObject({ canNudge: false });
    sql(`UPDATE assignments SET last_nudge_at = last_nudge_at - ${DAY} WHERE id = ${id}`);
    expect((await call(COACH, `/admin/coach/assignments/${id}/nudge`, 'POST')).status).toBe(200);

    // Everyone started: nothing to nudge. Extending the deadline re-arms its reminders.
    await ingest('/solves', [solve('asg_h_dan', '7101A', at), solve('asg_h_dan', '7102A', at)]);
    sql(`INSERT OR IGNORE INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${EVE}, 'cf', 'asg_h_eve', 1, 'approved', 1); UPDATE assignments SET last_nudge_at = NULL, reminders_sent = 3 WHERE id = ${id}`);
    await ingest('/solves', [solve('asg_h_eve', '7101A', at)]);
    expect((await call(COACH, `/admin/coach/assignments/${id}/nudge`, 'POST')).status).toBe(400);
    expect((await call(COACH, `/admin/coach/assignments/${id}`, 'PATCH', { dueDate: '2031-02-01' })).status).toBe(200);
    expect(query<{ reminders_sent: number }>(`SELECT reminders_sent FROM assignments WHERE id = ${id}`)[0].reminders_sent).toBe(0);
    expect((await progress()).json.counts).toEqual({ finished: 1, halfway: 3, notStarted: 0 });
  });

  it('90. My plan: gaps and benchmark, a built week, the light and due days, ticking off, carry-over, and no writes on view', async () => {
    const ME = 700;
    const weekStart = periodStart('week', NOW);
    const today = Math.floor((NOW - weekStart) / DAY);
    const restDay = today <= 4 ? 5 : 0;
    const contestDay = today < 6 ? 6 : null;
    const view = async () => (await call(ME, '/learn/plan')).json;
    const count = (table: string) => query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
    const reachedAt = NOW - 30 * DAY;
    sql(`UPDATE contests SET counts = 0;
      ${contestDay === null ? '' : `INSERT INTO contests (id, platform, external_id, name, url, start_at, end_at, counts, stage, source, mandatory) VALUES (4001, 'cf', '94001', 'Plan Round (Div. 2)', 'u', ${weekStart + 6 * DAY + 14 * 3600}, ${weekStart + 6 * DAY + 14 * 3600 + 7200}, 1, 0, 'cf', 0);`}
      INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES (${ME}, 'plan@test.dev', 'Pia', 'pia', ${BATCH}, 'student', 1000, 'done', 1);
      INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${ME}, 'cf', 'h_pia', 1, 'approved', 1);`);
    await learn([
      ...Array.from({ length: 60 }, (_, i) => learnRow(`PD${i}`, 800 + (i % 20) * 25, ['p1'])),
      ...Array.from({ length: 10 }, (_, i) => learnRow(`PE${i}`, 1000 + i * 10, ['p2'])),
      ...Array.from({ length: 40 }, (_, i) => learnRow(`PG${i}`, 800 + (i % 20) * 25, ['g1'])),
      learnRow('PW1', 600, ['g1']),
      learnRow('PA1', 1000, []),
      learnRow('PA2', 1020, []),
    ]);
    const solveRow = (user: number, id: string, at: number, rp = 1000, points = 5) => `INSERT OR IGNORE INTO solves (user_id, platform, problem_id, solved_at, live, rp, points) VALUES (${user}, 'cf', '${id}', ${at}, 0, ${rp}, ${points});`;
    const member = (id: number, dp: number) =>
      `INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, cf_rating_history, onboarding_step, created_at) VALUES (${id}, 'm${id}@test.dev', 'M${id}', 'm${id}', ${BATCH}, 'student', 1250, '[{"at":${reachedAt},"rating":1250,"contestId":1,"delta":50}]', 'done', 1);
       ${Array.from({ length: dp }, (_, i) => solveRow(id, `PD${i}`, reachedAt - 100 - i)).join('')}`;
    // Pia has 3 scored dp solves, one too easy to count and one unscored. Four members have reached 1200, so the fixed table applies.
    sql(`${solveRow(ME, 'PD0', NOW - 5 * DAY)}${solveRow(ME, 'PD1', NOW - 5 * DAY)}${solveRow(ME, 'PD2', NOW - 5 * DAY)}${solveRow(ME, 'PD3', NOW - 5 * DAY, 500)}${solveRow(ME, 'PD4', NOW - 5 * DAY, 1000, 0)}
      ${[701, 702, 703, 704].map((id, i) => member(id, (i + 1) * 10)).join('')}`);

    expect((await fetch(`${BASE}/api/learn/plan`)).status).toBe(401);
    const plansBefore = count('plans');
    const fresh = await view();
    expect(await view()).toEqual(fresh);
    expect(count('plans')).toBe(plansBefore);
    expect(fresh).toMatchObject({ plan: null, target: 1200, today, ring: { done: 0, planned: 0 }, gaps: { fallback: true, members: 4 } });
    expect(fresh.gaps.rows.find((g: { category: string }) => g.category === 'dp')).toMatchObject({ you: 3, benchmark: 6, colour: 'sun' });
    expect(fresh.gaps.rows[0]).toMatchObject({ category: 'gr', you: 0, colour: 'pink', toGo: 6 });

    // Building: bad choices are refused; the week is made from today on, one ready topic a day, nothing on the rest day.
    expect((await call(ME, '/learn/plan/build', 'POST', { perDay: 9 })).status).toBe(400);
    expect((await call(ME, '/learn/plan/build', 'POST', { target: 1300 })).status).toBe(400);
    expect((await call(ME, '/learn/plan/build', 'POST', { restDay, perDay: 3 })).status).toBe(200);
    const plan = await view();
    expect(plan.plan).toMatchObject({ perDay: 3, restDay });
    type Planned = { day: number; items: { kind: string; topicId: string | null; estRating: number; done: number; problemId: string }[] };
    const planned = (plan.days as Planned[]).flatMap((d) => d.items);
    expect(new Set(planned.map((i) => i.problemId)).size).toBe(planned.length);
    for (const d of plan.days as Planned[]) {
      if (d.day < today || d.day === restDay) expect(d.items).toEqual([]);
      else if (d.day === contestDay) {
        expect(d.items.map((i) => i.kind)).toEqual(['warmup']);
        expect(d.items[0].estRating).toBeLessThanOrEqual(700);
      } else {
        expect(d.items.length).toBeGreaterThan(0);
        expect(d.items.length).toBeLessThanOrEqual(3);
        expect(d.items.every((i) => i.kind === 'gap' && ['p1', 'g1'].includes(i.topicId!) && !i.done)).toBe(true);
        expect(d.items.map((i) => i.estRating)).toEqual([...d.items.map((i) => i.estRating)].sort((a, b) => a - b));
      }
    }
    expect(plan.days[today].items[0].topicId).toBe('g1'); // the biggest gap first
    if (contestDay !== null) expect(plan.days[6].contests[0]).toMatchObject({ name: 'Plan Round (Div. 2)' });

    // Solving a planned problem ticks it off with no write to the plan.
    const first = plan.days[today].items[0];
    sql(solveRow(ME, first.problemId, NOW - 10));
    const ticked = await view();
    expect(ticked.ring).toMatchObject({ done: 1, planned: plan.ring.planned });
    expect(ticked.days[today].items[0]).toMatchObject({ problemId: first.problemId, done: 1 });

    // A fifth member reaching 1200 switches the benchmark to the club median at the moment each reached it (30 dp solves; later solves don't count).
    sql(`${member(705, 50)}${solveRow(701, 'PD59', reachedAt + 5)}; DELETE FROM plan_benchmarks`); // the benchmark is kept for a day, so this is the next day
    const club = await view();
    expect(club.gaps).toMatchObject({ fallback: false, members: 5 });
    expect(club.gaps.rows.find((g: { category: string }) => g.category === 'dp')).toMatchObject({ benchmark: 30 });
    expect(club.gaps.rows.find((g: { category: string }) => g.category === 'gr')).toMatchObject({ benchmark: 1 });

    // An assignment due at the end of today takes today's slots.
    const group = query<{ id: number }>(`SELECT id FROM groups WHERE kind = 'all'`)[0].id;
    sql(`INSERT INTO assignments (id, external_id, title, group_id, due_at, bonus, arrived_at) VALUES (4701, 'plan-a', 'Plan homework', ${group}, ${weekStart + (today + 1) * DAY}, 0, 1);
      INSERT INTO assignment_problems (assignment_id, platform, problem_id, position, added_at) VALUES (4701, 'cf', 'PA1', 0, 1), (4701, 'cf', 'PA2', 1, 1);`);
    expect((await call(ME, '/learn/plan/build', 'POST', { restDay, perDay: 2 })).status).toBe(200);
    const due = (await view()).days[today];
    expect(due.items.map((i: { problemId: string; kind: string }) => [i.problemId, i.kind])).toEqual([['PA1', 'assignment'], ['PA2', 'assignment']]);
    expect(due.assignment.title).toBe('Plan homework');

    // Add to my plan: a topic's problems join a day; an unknown topic is refused.
    expect((await call(ME, '/learn/plan/topic', 'POST', { topicId: 'nope' })).status).toBe(404);
    const added = await call(ME, '/learn/plan/topic', 'POST', { topicId: 'p1' });
    expect(added.status).toBe(200);
    expect((await view()).days[added.json.day].items.filter((i: { topicId: string }) => i.topicId === 'p1').length).toBeGreaterThan(0);

    // 00:01 IST: yesterday's unsolved problems (two at most, earliest first, never a warm-up) move to today once; the rest stay.
    const planId = query<{ id: number }>(`SELECT id FROM plans WHERE user_id = ${ME} AND week_start = ${weekStart}`)[0].id;
    sql(`DELETE FROM plan_items WHERE plan_id = ${planId};
      INSERT INTO plan_items (plan_id, day, position, platform, problem_id, topic_id, kind, carried) VALUES
        (${planId}, 2, 0, 'cf', 'PD30', 'p1', 'gap', 0), (${planId}, 2, 1, 'cf', 'PD31', 'p1', 'gap', 0), (${planId}, 2, 2, 'cf', 'PD0', 'p1', 'gap', 0),
        (${planId}, 2, 3, 'cf', 'PD32', 'p1', 'gap', 0), (${planId}, 2, 4, 'cf', 'PW1', NULL, 'warmup', 0);`);
    const rows = () => query<{ day: number; problem_id: string; carried: number }>(`SELECT day, problem_id, carried FROM plan_items WHERE plan_id = ${planId} ORDER BY position`);
    await tick(weekStart + 3 * DAY + 65);
    await until(() => rows().some((i) => i.day === 3), 'the carry-over');
    expect(rows()).toEqual([
      { day: 3, problem_id: 'PD30', carried: 3 },
      { day: 3, problem_id: 'PD31', carried: 3 },
      { day: 2, problem_id: 'PD0', carried: 0 },
      { day: 2, problem_id: 'PD32', carried: 0 },
      { day: 2, problem_id: 'PW1', carried: 0 },
    ]);
    await tick(weekStart + 3 * DAY + 70);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(rows().filter((i) => i.day === 3).length).toBe(2);
  });
});

describe('divisions', { timeout: 120_000 }, () => {
  const D4 = 500;
  const D1 = 501;
  const D3 = 502;
  const when = (i: number) => NOW - 100 - i;
  const solvesFor = (user: number, count: number, prefix: string) =>
    sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count}) INSERT INTO solves (user_id, platform, problem_id, solved_at, live, rp, points) SELECT ${user}, 'cf', '${prefix}' || i, ${NOW} - 100 - i, 0, 800, 1 FROM n`);

  it('86. a division follows the rating until an admin sets it by hand, and every set or clear is audited', async () => {
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES
      (${D4}, 'd4@test.dev', 'Dee Four', 'deefour', ${BATCH}, 'student', 1100, 'done', 1),
      (${D1}, 'd1@test.dev', 'Dan One', 'danone', ${BATCH}, 'student', 1950, 'done', 1),
      (${D3}, 'd3@test.dev', 'Dot Three', 'dotthree', ${BATCH}, 'student', 1200, 'done', 1)`);
    const division = async (user: number) => (await call(user, `/users/${user}`)).json.division as number;
    expect([await division(D4), await division(D1), await division(D3)]).toEqual([4, 1, 3]);
    expect((await call(D4, `/admin/students/${D4}/division`, 'PATCH', { division: 2 })).status).toBe(403);
    expect((await call(ADMIN, `/admin/students/${D4}/division`, 'PATCH', { division: 5 })).status).toBe(400);
    expect((await call(ADMIN, '/admin/students/424242/division', 'PATCH', { division: 2 })).status).toBe(404);

    const before = auditCount();
    expect((await call(ADMIN, `/admin/students/${D4}/division`, 'PATCH', { division: 1 })).status).toBe(200);
    expect(auditCount()).toBe(before + 1);
    sql(`UPDATE users SET cf_rating = 1300 WHERE id = ${D4}`);
    expect(await division(D4)).toBe(1);
    const listed = (await call(ADMIN, '/admin/students')).json.users.find((u: { id: number }) => u.id === D4);
    expect(listed).toMatchObject({ division: 1, divisionOverride: 1 });
    expect((await call(ADMIN, `/admin/students/${D4}/division`, 'PATCH', { division: null })).status).toBe(200);
    expect(auditCount()).toBe(before + 2);
    expect(await division(D4)).toBe(3);
    sql(`UPDATE users SET cf_rating = 1100 WHERE id = ${D4}`);
    expect(await division(D4)).toBe(4);
  });

  it('86b. for a member, Inactive means under 30 distinct solves in the last 30 days, on the profile, the board and the Students list, and the 30 is a setting', async () => {
    sql(`UPDATE users SET club_member = 1 WHERE id IN (${D4}, ${D1})`);
    const tag = async () => (await call(D4, `/users/${D4}`)).json.practice === 'active';
    solvesFor(D4, 29, 'Z');
    sql(`INSERT INTO solves (user_id, platform, problem_id, solved_at, live, rp, points) VALUES (${D4}, 'cf', 'OLD', ${NOW - 31 * DAY}, 0, 800, 1)`);
    expect(await tag()).toBe(false);
    sql(`INSERT INTO solves (user_id, platform, problem_id, solved_at, live, rp, points) VALUES (${D4}, 'cf', 'Z30', ${when(30)}, 0, 800, 1)`);
    expect(await tag()).toBe(true);
    const board = (await call(D4, '/leaderboard?period=month')).json as { userId: number; division: number; practice: string }[];
    expect(board.find((r) => r.userId === D4)).toMatchObject({ division: 4, practice: 'active' });
    const listed = (await call(ADMIN, '/admin/students')).json.users as { id: number; practice: string }[];
    expect([listed.find((u) => u.id === D4)?.practice, listed.find((u) => u.id === D1)?.practice]).toEqual(['active', 'inactive']);
    sql(`UPDATE settings SET value = 31 WHERE key = 'inactive_solves_30d'`);
    expect(await tag()).toBe(false);
    sql(`UPDATE settings SET value = 30 WHERE key = 'inactive_solves_30d'`);
  });

  it('89. everyone starts as not a member; an admin makes them one, then the 30-solve rule shows Active or Inactive, and every change is audited', async () => {
    const NEW = 800;
    const NEW2 = 801;
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, onboarding_step, created_at) VALUES
      (${NEW}, 'mem1@test.dev', 'Mem One', 'memone', ${BATCH}, 'student', 'done', 1),
      (${NEW2}, 'mem2@test.dev', 'Mem Two', 'memtwo', ${BATCH}, 'student', 'done', 1)`);
    solvesFor(NEW, 30, 'M1_');
    solvesFor(NEW2, 3, 'M2_');
    const tags = async () => {
      const listed = (await call(ADMIN, '/admin/students')).json.users as { id: number; practice: string }[];
      return [(await call(NEW, `/users/${NEW}`)).json.practice, listed.find((u) => u.id === NEW)?.practice, listed.find((u) => u.id === NEW2)?.practice];
    };
    expect(await tags()).toEqual(['not_member', 'not_member', 'not_member']);
    expect((await call(NEW, `/admin/students/${NEW}/member`, 'PATCH', { member: true })).status).toBe(403);
    expect((await call(ADMIN, `/admin/students/${NEW}/member`, 'PATCH', { member: 'yes' })).status).toBe(400);
    expect((await call(ADMIN, '/admin/students/424242/member', 'PATCH', { member: true })).status).toBe(404);
    const before = auditCount();
    expect((await call(ADMIN, `/admin/students/${NEW}/member`, 'PATCH', { member: true })).status).toBe(200);
    expect((await call(ADMIN, `/admin/students/${NEW2}/member`, 'PATCH', { member: true })).status).toBe(200);
    expect(auditCount()).toBe(before + 2);
    expect(await tags()).toEqual(['active', 'active', 'inactive']);
    const board = (await call(NEW, '/leaderboard?period=month')).json as { userId: number; practice: string }[];
    expect(board.find((r) => r.userId === NEW)?.practice).toBe('active');
    const welcomed = () => query<{ user_id: number }>(`SELECT user_id FROM push_log WHERE type = 'membership' AND user_id IN (${NEW}, ${NEW2}) ORDER BY user_id`).map((r) => r.user_id);
    expect(welcomed()).toEqual([NEW, NEW2]);
    const bell = async (id: number) => ((await call(id, '/announcements')).json.items as { title: string; personal: number; unread: number }[]).filter((i) => i.personal);
    expect(await bell(NEW)).toEqual([expect.objectContaining({ title: 'Welcome to the club 🎉', unread: 1 })]);
    expect(await bell(ADMIN)).toEqual([]);
    expect(((await call(ADMIN, '/admin/announcements')).json.items as { title: string }[]).some((i) => i.title.startsWith('Welcome to the club'))).toBe(false);
    expect((await call(ADMIN, `/admin/students/${NEW}/member`, 'PATCH', { member: false })).status).toBe(200);
    expect(await bell(NEW)).toHaveLength(1);
    expect(auditCount()).toBe(before + 3);
    expect(welcomed()).toEqual([NEW, NEW2]);
    expect((await tags())[0]).toBe('not_member');
  });

  it('87. one problem a day per division from the CP Ladder; a solve in the unlocked chain earns 1.5x points, tags revealed first earn 1x, and the extra keeps its decimal', async () => {
    sql(`UPDATE problems SET est_rating = NULL`);
    await learn([row('P4A', 1000, []), row('P4B', 1200, []), row('P4C', 1250, []), row('P3A', 1400, []), row('P2A', 1600, []), row('P1A', 2000, []), row('P0X', 2500, []), { ...row('S3', 1400, []), platform: 'spoj' }]);
    const M4 = 510;
    const M4B = 511;
    const M2 = 512;
    const M3 = 513;
    const day = Math.floor((NOW + IST) / DAY);
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES
      (${M4}, 'm4@test.dev', 'M Four', 'mfour', ${BATCH}, 'student', 1000, 'done', 1), (${M4B}, 'm4b@test.dev', 'M Four B', 'mfourb', ${BATCH}, 'student', 1000, 'done', 1),
      (${M2}, 'm2@test.dev', 'M Two', 'mtwo', ${BATCH}, 'student', 1500, 'done', 1), (${M3}, 'm3@test.dev', 'M Three', 'mthree', ${BATCH}, 'student', 1000, 'done', 1);
     INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES
      (${M4}, 'cf', 'h_m4', 1, 'approved', 1), (${M4B}, 'cf', 'h_m4b', 1, 'approved', 1), (${M2}, 'cf', 'h_m2', 1, 'approved', 1), (${M3}, 'cf', 'h_m3', 1, 'approved', 1);
     INSERT INTO solves (user_id, platform, problem_id, solved_at, live, rp, points) VALUES (${M4}, 'cf', 'P4B', ${NOW - 3 * DAY}, 0, 1200, 1);
     DELETE FROM potd;
     INSERT INTO potd (day, division, platform, problem_id) VALUES (${day - 1}, 4, 'cf', 'P4C');`);

    // The pick: ranges, judges we sync, never solved by the division, never used in the last 90 days.
    await tick(TODAY_START + 12 * 3600);
    await until(() => query<{ n: number }>(`SELECT COUNT(*) AS n FROM potd WHERE day = ${day}`)[0].n === 4, 'the picks');
    expect(query<{ division: number; problem_id: string }>(`SELECT division, problem_id FROM potd WHERE day = ${day} ORDER BY division`)).toEqual([
      { division: 1, problem_id: 'P1A' }, { division: 2, problem_id: 'P2A' }, { division: 3, problem_id: 'P3A' }, { division: 4, problem_id: 'P4A' },
    ]);

    const at = TODAY_START + 5;
    const pts = (user: number, problem: string) => query<{ points: number; potd_bonus: number; potd_division: number | null }>(`SELECT points, potd_bonus, potd_division FROM solves WHERE user_id = ${user} AND problem_id = '${problem}'`)[0];
    // Solving the Div 3 problem before the Div 4 one earns nothing for it; the Div 4 one still counts.
    await ingest('/solves', [solve('h_m4', 'P3A', at, 1400), solve('h_m4', 'P4A', at + 1, 1000)]);
    expect(pts(M4, 'P3A')).toEqual({ points: 39.2, potd_bonus: 0, potd_division: null });
    expect(pts(M4, 'P4A')).toEqual({ points: 15, potd_bonus: 5, potd_division: 4 });

    // In order, each step of the chain is multiplied; the extra is a decimal and the column keeps it.
    await ingest('/solves', [solve('h_m4b', 'P3A', at + 3, 1400), solve('h_m4b', 'P4A', at + 2, 1000)]);
    expect(pts(M4B, 'P4A')).toEqual({ points: 15, potd_bonus: 5, potd_division: 4 });
    expect(pts(M4B, 'P3A')).toEqual({ points: 58.8, potd_bonus: 19.6, potd_division: 3 });
    expect(query<{ t: string }>(`SELECT typeof(potd_bonus) AS t FROM solves WHERE user_id = ${M4B} AND problem_id = 'P3A'`)[0].t).toBe('real');
    const card = (await call(M4B, '/practice/potd')).json;
    expect(card).toMatchObject({ division: 4, currentDivision: 2, solvedBefore: [4, 3], problem: { problemId: 'P2A' }, multiplier: 1.5, solvedAt: null });
    await ingest('/solves', [solve('h_m4b', 'P2A', at + 4, 1600)]);
    expect(pts(M4B, 'P2A')).toEqual({ points: 76.8, potd_bonus: 25.6, potd_division: 2 });

    // A Div 2 member starts at their own problem, then unlocks Div 1; lower divisions never count.
    await ingest('/solves', [solve('h_m2', 'P3A', at + 5, 1400), solve('h_m2', 'P2A', at + 6, 1600), solve('h_m2', 'P1A', at + 7, 2000)]);
    expect(pts(M2, 'P3A').potd_division).toBeNull();
    expect(pts(M2, 'P2A')).toEqual({ points: 48, potd_bonus: 16, potd_division: 2 });
    expect(pts(M2, 'P1A')).toEqual({ points: 120, potd_bonus: 40, potd_division: 1 });
    expect((await call(M2, '/practice/potd')).json).toMatchObject({ currentDivision: 1, solvedAt: at + 7 });

    // Revealing tags first gives normal points (1x) and still unlocks the next problem; a reveal outside the chain is refused.
    expect((await call(M2, '/practice/potd/reveal', 'POST', { division: 4 })).status).toBe(400);
    expect((await call(M3, '/practice/potd/reveal', 'POST', { division: 4 })).status).toBe(200);
    expect((await call(M3, '/practice/potd/reveal', 'POST', { division: 4 })).status).toBe(200);
    await ingest('/solves', [solve('h_m3', 'P4A', Math.floor(Date.now() / 1000) + 2, 1000)]);
    expect(pts(M3, 'P4A')).toEqual({ points: 10, potd_bonus: 0, potd_division: 4 });
    expect((await call(M3, '/practice/potd')).json).toMatchObject({ currentDivision: 3, solvedBefore: [4] });

    // A solve that is both today's problem and in an assignment gets only the bigger extra (the assignment at 2x), and still unlocks the chain.
    const M5 = 514;
    sql(`INSERT INTO users (id, email, name, username, batch_year, role, cf_rating, onboarding_step, created_at) VALUES (${M5}, 'm5@test.dev', 'M Five', 'mfive', ${BATCH}, 'student', 1000, 'done', 1);
      INSERT INTO handles (user_id, platform, handle, approved_at, status, broken) VALUES (${M5}, 'cf', 'h_m5', 1, 'approved', 1);
      INSERT INTO assignments (id, external_id, title, group_id, bonus, arrived_at, hidden) VALUES (9501, 't87', 'Stack', (SELECT id FROM groups WHERE kind = 'all'), 2, 1, 0);
      INSERT INTO assignment_problems (assignment_id, platform, problem_id, position, added_at) VALUES (9501, 'cf', 'P4A', 0, 1)`);
    await ingest('/solves', [solve('h_m5', 'P4A', at + 8, 1000)]);
    expect(query<{ points: number; potd_bonus: number; assignment_bonus: number; potd_division: number }>(`SELECT points, potd_bonus, assignment_bonus, potd_division FROM solves WHERE user_id = ${M5}`)[0]).toEqual({ points: 20, potd_bonus: 0, assignment_bonus: 10, potd_division: 4 });
  });
});
