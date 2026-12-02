import { Hono } from 'hono';
import { istDay } from 'shared/time';
import type { AssignmentSync, HealthReport, IngestContest, IngestRating, IngestSolve } from 'shared/types';
import { cpladderOwner, ingestAssignments } from './assignments';
import type { AppEnv } from './auth';
import { checkBadges } from './badges';
import { forgetAll } from './memo';
import { createUpsolves, type ContestProblem } from './practice';
import { finishContest, insertSolves, reportBrokenHandle } from './records';
import { finishCcVerify } from './verify';

const STUCK_CONTEST_SECONDS = 6 * 3600;
const PUSH_BACKLOG_SECONDS = 300;
const CRON_WATCH_MINUTES = 1440;

// Minutes in the last day with no cron_runs row, leaving out minutes before the first row and the run that may still be going.
export function missedCronMinutes(first: number | null, finished: number, nowMinute: number): number {
  if (first === null) return 0;
  return Math.max(0, nowMinute - 2 - Math.max(first, nowMinute - CRON_WATCH_MINUTES) + 1 - finished);
}
const DAY = 86400;
const ACTIVE_SECONDS = 7 * DAY;

export const ingestRoutes = new Hono<AppEnv>();

ingestRoutes.use(async (c, next) => {
  if (c.req.header('X-Ingest-Secret') !== c.env.INGEST_SECRET) {
    return c.json({ error: 'Invalid ingest secret' }, 401);
  }
  await next();
});

ingestRoutes.get('/health', async (c) => {
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const nowMinute = Math.floor(now / 60);
  const stuckAfter = now - STUCK_CONTEST_SECONDS;
  const [cf, platforms, latestContests, stuckContests, brokenHandles, pushErrors, potdPicks, cronRuns, pushBacklog] = await db.batch<Record<string, unknown>>([
    db.prepare(
      `SELECT COUNT(*) AS cfHandles, (SELECT COALESCE(pass_started_at, 0) FROM sync_state WHERE lane = 'cf') AS oldestCfSync FROM handles h JOIN users u ON u.id = h.user_id
       WHERE h.platform = 'cf' AND h.approved_at IS NOT NULL AND h.broken = 0 AND u.active = 1`,
    ),
    db.prepare(
      `SELECT h.platform, COUNT(*) AS approvedHandles, (SELECT last_run_at FROM sync_state WHERE lane = h.platform) AS lastRun, (SELECT MAX(s.solved_at) FROM solves s WHERE s.platform = h.platform) AS lastSolve
       FROM handles h JOIN users u ON u.id = h.user_id
       WHERE h.approved_at IS NOT NULL AND h.broken = 0 AND u.active = 1 GROUP BY h.platform`,
    ),
    db.prepare(`SELECT platform, MAX(start_at) AS startAt FROM contests WHERE kind = 'round' GROUP BY platform`),
    db.prepare('SELECT name FROM contests WHERE counts = 1 AND stage < 4 AND end_at < ?').bind(stuckAfter),
    db.prepare(`SELECT platform || ':' || handle AS handle FROM handles WHERE broken = 1`),
    db.prepare('SELECT DISTINCT error FROM push_errors WHERE at > unixepoch() - 86400'),
    db.prepare('SELECT COUNT(*) AS n FROM potd WHERE day = ?').bind(istDay(now)),
    db.prepare('SELECT (SELECT MIN(minute) FROM cron_runs) AS first, COUNT(*) AS finished FROM cron_runs WHERE minute >= ?1 - ?2 AND minute <= ?1 - 2').bind(nowMinute, CRON_WATCH_MINUTES),
    db.prepare('SELECT COUNT(*) AS n FROM push_queue WHERE not_before < ?').bind(now - PUSH_BACKLOG_SECONDS),
  ]);
  return c.json({
    ...(cf.results[0] as Pick<HealthReport, 'cfHandles' | 'oldestCfSync'>),
    platforms: platforms.results,
    latestContests: latestContests.results,
    stuckContests: stuckContests.results.map((row) => row.name),
    brokenHandles: brokenHandles.results.map((row) => row.handle),
    pushErrors: pushErrors.results.map((row) => row.error),
    potdPicks: (potdPicks.results[0] as { n: number }).n,
    cronMissed: missedCronMinutes((cronRuns.results[0] as { first: number | null }).first, (cronRuns.results[0] as { finished: number }).finished, nowMinute),
    pushBacklog: (pushBacklog.results[0] as { n: number }).n,
  });
});

ingestRoutes.post('/contests', async (c) => {
  const contests = await c.req.json<IngestContest[]>();
  const upsert = c.env.DB.prepare(
    `INSERT INTO contests (platform, external_id, alt_external_id, name, url, start_at, end_at, counts)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (platform, external_id) DO UPDATE SET
       alt_external_id = excluded.alt_external_id,
       name = excluded.name,
       url = excluded.url,
       start_at = excluded.start_at,
       end_at = excluded.end_at`,
  );
  if (contests.length) {
    await c.env.DB.batch(
      contests.map((x) =>
        upsert.bind(x.platform, x.externalId, x.altExternalId ?? null, x.name, x.url, x.startAt, x.endAt, x.counts ? 1 : 0),
      ),
    );
  }
  // Upcoming contests are kept for everyone (memo.ts).
  await forgetAll(c.env.DB);
  return c.json({ ok: true });
});

ingestRoutes.post('/solves', async (c) => {
  const solvers = await insertSolves(c.env.DB, await c.req.json<IngestSolve[]>());
  // A backfill can add scored solves to earlier days, which are otherwise kept as final until 04:30 IST (memo.ts).
  if (c.req.query('backfill')) await forgetAll(c.env.DB);
  c.executionCtx.waitUntil(checkBadges(c.env, solvers).catch((err) => console.error('Badge check failed:', err)));
  return c.json({ ok: true });
});

ingestRoutes.post('/broken', async (c) => {
  const { platform, handle } = await c.req.json<{ platform: string; handle: string }>();
  await reportBrokenHandle(c.env, platform, handle);
  return c.json({ ok: true });
});

ingestRoutes.post('/ratings', async (c) => {
  const ratings = await c.req.json<IngestRating[]>();
  const update = c.env.DB.prepare('UPDATE handles SET rating = ? WHERE platform = ? AND lower(handle) = lower(?)');
  if (ratings.length) await c.env.DB.batch(ratings.map((r) => update.bind(r.rating, r.platform, r.handle)));
  return c.json({ ok: true });
});

ingestRoutes.post('/participation', async (c) => {
  const { platform, externalId, presentHandles, brokenHandles = [], problems = [], altProblems = [], solved = {} } = await c.req.json<{
    platform: string;
    externalId: string;
    presentHandles: string[];
    brokenHandles?: string[];
    problems?: ContestProblem[];
    altProblems?: ContestProblem[];
    solved?: Record<string, string[]>;
  }>();
  const contest = await c.env.DB.prepare(
    'SELECT id, platform, name, stage, start_at AS startAt FROM contests WHERE platform = ? AND external_id = ? AND counts = 1',
  )
    .bind(platform, externalId)
    .first<{ id: number; platform: string; name: string; stage: number; startAt: number }>();
  if (!contest) return c.json({ error: 'Contest not found' }, 404);
  if (contest.stage === 4) return c.json({ ok: true });

  for (const handle of brokenHandles) await reportBrokenHandle(c.env, platform, handle);
  if (platform === 'cf') await createUpsolves(c.env.DB, contest, problems, altProblems, solved);
  await finishContest(c.env, contest, presentHandles);
  const { results: present } = await c.env.DB.prepare(`SELECT user_id AS id FROM attendance WHERE contest_id = ? AND status = 'present'`).bind(contest.id).all<{ id: number }>();
  c.executionCtx.waitUntil(checkBadges(c.env, present.map((row) => row.id)).catch((err) => console.error('Badge check failed:', err)));
  return c.json({ ok: true });
});

// The body is passed to SQLite unparsed, so a big chunk costs the Worker almost no CPU.
ingestRoutes.post('/problemset', async (c) => {
  const body = await c.req.text();
  const db = c.env.DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO cf_rounds (id, name, duration)
         SELECT json_extract(value, '$.id'), json_extract(value, '$.name'), json_extract(value, '$.duration') FROM json_each(?, '$.rounds') WHERE true
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, duration = excluded.duration
         WHERE name IS NOT excluded.name OR duration IS NOT excluded.duration`,
      )
      .bind(body),
    db
      .prepare(
        `INSERT INTO problems (platform, problem_id, name, rating, tags, url, contest_at)
         SELECT 'cf', json_extract(value, '$.problemId'), json_extract(value, '$.name'), json_extract(value, '$.rating'), json_extract(value, '$.tags'), json_extract(value, '$.url'), json_extract(value, '$.contestAt')
         FROM json_each(?, '$.problems') WHERE true
         ON CONFLICT (platform, problem_id) DO UPDATE SET name = excluded.name, rating = excluded.rating, tags = excluded.tags, url = excluded.url, contest_at = excluded.contest_at
         WHERE rating IS NOT excluded.rating OR contest_at IS NOT excluded.contest_at OR tags IS NOT excluded.tags OR name IS NOT excluded.name`,
      )
      .bind(body),
  ]);
  // Problems lists and totals are kept until the problems change (memo.ts).
  await forgetAll(db, true);
  return c.json({ ok: true });
});

// CP Ladder problems, 100 per request. Every upsert only writes when something differs, so an unchanged import writes nothing.
ingestRoutes.post('/learn', async (c) => {
  const body = await c.req.text();
  const db = c.env.DB;
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO problems (platform, problem_id, name, rating, url, est_rating, confidence, stars, ladder)
         SELECT json_extract(value, '$.platform'), json_extract(value, '$.problemId'), json_extract(value, '$.name'),
                CASE WHEN json_extract(value, '$.confidence') = 'official' THEN json_extract(value, '$.estRating') END, json_extract(value, '$.url'),
                json_extract(value, '$.estRating'), json_extract(value, '$.confidence'), json_extract(value, '$.stars'), json_extract(value, '$.ladder')
         FROM json_each(?) WHERE true
         ON CONFLICT (platform, problem_id) DO UPDATE SET
           name = COALESCE(name, excluded.name), url = COALESCE(url, excluded.url),
           est_rating = excluded.est_rating, confidence = excluded.confidence, stars = excluded.stars, ladder = excluded.ladder
         WHERE name IS NULL OR url IS NULL OR est_rating IS NOT excluded.est_rating OR confidence IS NOT excluded.confidence
           OR stars IS NOT excluded.stars OR ladder IS NOT excluded.ladder`,
      )
      .bind(body),
    db
      .prepare(
        `INSERT INTO problem_topics (platform, problem_id, topic_id, essential)
         SELECT json_extract(p.value, '$.platform'), json_extract(p.value, '$.problemId'), json_extract(t.value, '$.id'), json_extract(t.value, '$.essential')
         FROM json_each(?) p, json_each(p.value, '$.topics') t WHERE true
         ON CONFLICT (platform, problem_id, topic_id) DO UPDATE SET essential = excluded.essential WHERE essential IS NOT excluded.essential`,
      )
      .bind(body),
    db
      .prepare(
        // Starts from the posted problems and reads only their topic rows through the primary key; scanning problem_topics per row read millions of rows.
        `DELETE FROM problem_topics WHERE (platform, problem_id, topic_id) IN (
           SELECT pt.platform, pt.problem_id, pt.topic_id FROM json_each(?) p JOIN problem_topics pt
             ON pt.platform = json_extract(p.value, '$.platform') AND pt.problem_id = json_extract(p.value, '$.problemId')
           WHERE NOT EXISTS (SELECT 1 FROM json_each(p.value, '$.topics') t WHERE json_extract(t.value, '$.id') = pt.topic_id))`,
      )
      .bind(body),
  ]);
  await forgetAll(c.env.DB, true);
  return c.json({ ok: true, written: results.reduce((n, r) => n + (r.meta.rows_written ?? 0), 0) });
});

ingestRoutes.get('/assignments/owner', async (c) => c.json({ owner: await cpladderOwner(c.env.DB) }));

// The sync job posts what it read, or the error that stopped it.
ingestRoutes.post('/assignments', async (c) => {
  const body = await c.req.json<AssignmentSync>();
  if (!Number.isInteger(body.startedAt)) return c.json({ error: 'startedAt is required' }, 400);
  const summary = await ingestAssignments(c.env, body, Math.floor(Date.now() / 1000));
  await forgetAll(c.env.DB, true);
  return c.json(summary ?? { recordedError: true });
});

ingestRoutes.get('/history-missing', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT h.handle FROM handles h JOIN users u ON u.id = h.user_id
     WHERE h.platform = 'cf' AND h.approved_at IS NOT NULL AND h.broken = 0 AND u.active = 1 AND h.history_imported_at IS NULL`,
  ).all<{ handle: string }>();
  return c.json(results.map((r) => r.handle));
});

ingestRoutes.post('/cf-history', async (c) => {
  const { handle, problemIds, done } = await c.req.json<{ handle: string; problemIds: string[]; done?: boolean }>();
  const db = c.env.DB;
  const owner = await db.prepare(`SELECT user_id AS userId FROM handles WHERE platform = 'cf' AND lower(handle) = lower(?)`).bind(handle).first<{ userId: number }>();
  if (!owner) return c.json({ error: 'Handle not found' }, 404);
  const statements = [db.prepare('INSERT OR IGNORE INTO cf_history (user_id, problem_id) SELECT ?, value FROM json_each(?)').bind(owner.userId, JSON.stringify(problemIds))];
  if (done) statements.push(db.prepare(`UPDATE handles SET history_imported_at = unixepoch() WHERE user_id = ? AND platform = 'cf'`).bind(owner.userId));
  await db.batch(statements);
  return c.json({ ok: true });
});

ingestRoutes.post('/verify', async (c) => {
  const { handle, wrongAnswers } = await c.req.json<{ handle: string; wrongAnswers: { problemCode: string; at: number }[] }>();
  return c.json({ verified: await finishCcVerify(c.env, handle, wrongAnswers) });
});

// due=1 is the solve sync: members who solved or linked in the last week every run, everyone else when the lane's daily pass is due.
ingestRoutes.get('/handles', async (c) => {
  const now = Math.floor(Date.now() / 1000);
  const platform = c.req.query('platform') ?? '';
  const pass = await c.env.DB.prepare('SELECT pass_started_at AS at FROM sync_state WHERE lane = ?').bind(platform).first<{ at: number | null }>();
  const everyone = c.req.query('due') !== '1' || (pass?.at ?? 0) < now - DAY;
  const { results } = await c.env.DB.prepare(
    `SELECT h.handle FROM handles h JOIN users u ON u.id = h.user_id
     WHERE h.platform = ?1 AND h.approved_at IS NOT NULL AND h.broken = 0 AND u.active = 1
       AND (?2 = 1 OR h.approved_at >= ?3 - ${ACTIVE_SECONDS}
            OR EXISTS (SELECT 1 FROM solves s WHERE s.user_id = h.user_id AND s.solved_at >= ?3 - ${ACTIVE_SECONDS}))`,
  )
    .bind(platform, everyone ? 1 : 0, now)
    .all<{ handle: string }>();
  return c.json(results.map((r) => r.handle));
});

// One write per run, however many handles it read. A run that read everyone starts the next daily pass; a handle that failed waits for the next one.
ingestRoutes.post('/synced', async (c) => {
  const { platform, handles } = await c.req.json<{ platform: string; handles?: string[] }>();
  const now = Math.floor(Date.now() / 1000);
  const db = c.env.DB;
  const statements = [
    db
      .prepare(
        `INSERT INTO sync_state (lane, pass_started_at, last_run_at) VALUES (?1, ?2, ?2)
         ON CONFLICT (lane) DO UPDATE SET last_run_at = ?2, pass_started_at = CASE WHEN COALESCE(pass_started_at, 0) < ?2 - ${DAY} THEN ?2 ELSE pass_started_at END`,
      )
      .bind(platform, now),
  ];
  // Daily judges: a handle read successfully has had its history import even if it had no solves, so its next solves score.
  if (handles?.length) {
    statements.push(
      db
        .prepare('UPDATE handles SET history_imported_at = ?1 WHERE platform = ?2 AND history_imported_at IS NULL AND lower(handle) IN (SELECT lower(value) FROM json_each(?3))')
        .bind(now, platform, JSON.stringify(handles)),
    );
  }
  await db.batch(statements);
  return c.json({ ok: true });
});
