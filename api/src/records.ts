import { judgeName } from 'shared/judges';
import { bonusExtras, CHALLENGE_MIN_RATING, problemRp, solvePoints } from 'shared/scoring';
import { IST_OFFSET, istDay } from 'shared/time';
import type { IngestSolve } from 'shared/types';
import type { Bindings } from './auth';
import { assignmentBonuses } from './assignments';
import { potdSolves } from './practice';
import { potdMultiplier } from 'shared/potd';
import { batchForStudyYear } from 'shared/batch';
import { pushUsers, type UserPush } from './push';

const LAST_STUDY_YEAR = 4;
import { getSettings } from './settings';

const DAY = 86400;

// `daily_points` (migration 0035) holds each member's scored points, solves, hardest rating and challenge solves per IST day and platform. A member's day is rebuilt
// from `solves` whenever its solves change (insertSolves, a void and its undo), and the 01:02 IST stats job rebuilds yesterday for everyone, so drift can't last.
export function rebuildDailyPoints(db: D1Database, userId: number, day: number): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM daily_points WHERE user_id = ? AND day = ?').bind(userId, day),
    db
      .prepare(
        `INSERT INTO daily_points (user_id, day, platform, points, solves, hardest, challenge)
         SELECT user_id, ?2, platform, SUM(points), COUNT(*), MAX(rp), COUNT(CASE WHEN rp >= ${CHALLENGE_MIN_RATING} THEN 1 END)
         FROM solves INDEXED BY solves_scored_by_user WHERE user_id = ?1 AND solved_at >= ?3 AND solved_at < ?3 + ${DAY} AND points > 0 GROUP BY platform`,
      )
      .bind(userId, day, day * DAY - IST_OFFSET),
  ];
}

// Every member's rows for one day, rebuilt in two statements (the nightly job runs it for yesterday).
export function rebuildDailyPointsDay(db: D1Database, day: number): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM daily_points WHERE (user_id, day) IN (SELECT id, ?1 FROM users)').bind(day),
    db
      .prepare(
        `INSERT INTO daily_points (user_id, day, platform, points, solves, hardest, challenge)
         SELECT s.user_id, ?1, s.platform, SUM(s.points), COUNT(*), MAX(s.rp), COUNT(CASE WHEN s.rp >= ${CHALLENGE_MIN_RATING} THEN 1 END)
         FROM users u CROSS JOIN solves s INDEXED BY solves_scored_by_user ON s.user_id = u.id AND s.solved_at >= ?2 AND s.solved_at < ?2 + ${DAY} AND s.points > 0
         GROUP BY s.user_id, s.platform`,
      )
      .bind(day, day * DAY - IST_OFFSET),
  ];
}

// Returns who got a new solve, so the caller can check their badges.
export async function insertSolves(db: D1Database, solves: IngestSolve[]): Promise<number[]> {
  // Only the handles this call names, found by the lower(handle) index.
  const wanted = [...new Set(solves.flatMap((s) => [`${s.platform}:${s.handle.toLowerCase()}`, `${s.via ?? s.platform}:${s.handle.toLowerCase()}`]))];
  const { results: handles } = await db
    .prepare(
      `SELECT h.platform, lower(h.handle) AS handle, h.user_id AS userId, h.approved_at AS approvedAt, u.cf_rating AS cfRating, h.history_imported_at AS historyImportedAt
       FROM json_each(?) j JOIN handles h ON h.platform = substr(j.value, 1, instr(j.value, ':') - 1) AND lower(h.handle) = substr(j.value, instr(j.value, ':') + 1)
       JOIN users u ON u.id = h.user_id
       WHERE h.approved_at IS NOT NULL AND u.active = 1`,
    )
    .bind(JSON.stringify(wanted))
    .all<{ platform: string; handle: string; userId: number; approvedAt: number; cfRating: number | null; historyImportedAt: number | null }>();
  const byHandle = new Map(handles.map((h) => [`${h.platform}:${h.handle}`, h]));

  const upsertProblem = db.prepare(
    `INSERT INTO problems (platform, problem_id, name, rating, tags, url)
     SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM solves WHERE user_id = ? AND platform = ? AND problem_id = ?)
     ON CONFLICT (platform, problem_id) DO UPDATE SET
       name = COALESCE(excluded.name, name),
       rating = COALESCE(excluded.rating, rating),
       tags = COALESCE(excluded.tags, tags),
       url = COALESCE(excluded.url, url)
     WHERE name IS NOT COALESCE(excluded.name, name) OR rating IS NOT COALESCE(excluded.rating, rating)
       OR tags IS NOT COALESCE(excluded.tags, tags) OR url IS NOT COALESCE(excluded.url, url)`,
  );
  const insertSolve = db.prepare(
    `INSERT OR IGNORE INTO solves (user_id, platform, problem_id, solved_at, live, rp, points, potd_bonus, potd_division, assignment_bonus, fingerprint, found) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // A synced solve replaces the same problem if the member had logged it by hand.
  const unlog = db.prepare('DELETE FROM logged_problems WHERE user_id = ? AND platform = ? AND problem_id = ?');
  const remember = db.prepare('INSERT OR IGNORE INTO cf_history (user_id, problem_id) VALUES (?, ?)');

  const oldestFirst = [...solves].sort((a, b) => a.solvedAt - b.solvedAt);
  // Daily judges score only with an official rating or a CP Ladder estimate, so those come from `problems`.
  const dailyKeys = oldestFirst.filter((s) => s.found === 'daily').map((s) => `${s.platform}:${s.problemId}`);
  const { results: known } = dailyKeys.length
    ? await db
        .prepare(
          `SELECT j.value AS key, p.rating, p.est_rating AS estimate FROM json_each(?) j
           JOIN problems p ON p.platform = substr(j.value, 1, instr(j.value, ':') - 1) AND p.problem_id = substr(j.value, instr(j.value, ':') + 1)`,
        )
        .bind(JSON.stringify(dailyKeys))
        .all<{ key: string; rating: number | string | null; estimate: number | null }>()
    : { results: [] };
  const ratings = new Map(known.map((k) => [k.key, k]));
  // A daily-judge handle's first sync is history; it is marked synced in the same batch.
  const firstSyncs = new Map<string, [number, string]>();
  const settings = await getSettings(db);
  const owned = oldestFirst.flatMap((s) => {
    const owner = byHandle.get(`${s.platform}:${s.handle.toLowerCase()}`);
    return owner && s.solvedAt >= owner.approvedAt ? [{ userId: owner.userId, platform: s.platform, problemId: s.problemId, solvedAt: s.solvedAt, via: s.via }] : [];
  });
  // Syncs send solves already stored again. Those are ignored at insert, so only new ones need the bonus checks, which read hundreds of rows each.
  const { results: stored } = owned.length
    ? await db
        .prepare(
          `SELECT s.user_id || ':' || s.platform || ':' || s.problem_id AS key FROM json_each(?) j
           JOIN solves s ON s.user_id = j.value ->> '$[0]' AND s.platform = j.value ->> '$[1]' AND s.problem_id = j.value ->> '$[2]'`,
        )
        .bind(JSON.stringify(owned.map((s) => [s.userId, s.platform, s.problemId])))
        .all<{ key: string }>()
    : { results: [] };
  const storedKeys = new Set(stored.map((row) => row.key));
  const fresh = owned.filter((s) => !storedKeys.has(`${s.userId}:${s.platform}:${s.problemId}`));
  const potd = await potdSolves(db, fresh.filter((solve) => !solve.via));
  const assignment = await assignmentBonuses(db, fresh, Math.floor(Date.now() / 1000));
  const solvers: (number | null)[] = [];
  const days: (number | null)[] = [];
  const statements = oldestFirst.flatMap((s) => {
    const owner = byHandle.get(`${s.via ?? s.platform}:${s.handle.toLowerCase()}`);
    if (!owner) return [];
    solvers.push(null, owner.userId, ...(s.platform === 'cf' ? [null] : []), null);
    const official = ratings.get(`${s.platform}:${s.problemId}`);
    const rp = problemRp(s.platform, s.rating ?? official?.rating ?? null, official?.estimate);
    const first = s.found === 'daily' && owner.historyImportedAt === null;
    if (first) firstSyncs.set(`${owner.userId}:${owner.platform}`, [owner.userId, owner.platform]);
    const scores = s.solvedAt >= owner.approvedAt && !first;
    days.push(null, scores ? istDay(s.solvedAt) : null, ...(s.platform === 'cf' ? [null] : []), null);
    const chain = scores ? potd.get(`${owner.userId}:${s.platform}:${s.problemId}`) : undefined;
    const base = solvePoints(rp, owner.cfRating, s.live, settings.live_multiplier);
    const extras = bonusExtras(base, {
      potd: chain ? potdMultiplier(chain.revealed, settings.potd_multiplier, settings.potd_multiplier_revealed) : null,
      assignment: scores ? (assignment.get(`${owner.userId}:${s.platform}:${s.problemId}`) ?? null) : null,
    });
    return [
      upsertProblem.bind(s.platform, s.problemId, s.name ?? null, s.rating ?? null, s.tags ? JSON.stringify(s.tags) : null, s.url ?? null, owner.userId, s.platform, s.problemId),
      insertSolve.bind(owner.userId, s.platform, s.problemId, s.solvedAt, s.live ? 1 : 0, rp, scores ? Math.round((base + extras.potd + extras.assignment) * 10) / 10 : 0, extras.potd, chain?.division ?? null, extras.assignment, s.fingerprint ?? null, scores ? (s.live ? 'live' : (s.found ?? 'sync')) : 'history'),
      ...(s.platform === 'cf' ? [remember.bind(owner.userId, s.problemId)] : []),
      unlog.bind(owner.userId, s.platform, s.problemId),
    ];
  });
  if (!statements.length) return [];
  for (const [userId, platform] of firstSyncs.values()) {
    statements.push(db.prepare('UPDATE handles SET history_imported_at = unixepoch() WHERE user_id = ? AND platform = ?').bind(userId, platform));
  }
  const results = await db.batch(statements);
  // Only the days a new scored solve fell on are rebuilt: syncs send solves already stored again, and those change nothing.
  const changed = new Set(results.flatMap((result, index) => (days[index] !== null && result.meta.changes > 0 ? [`${solvers[index]}:${days[index]}`] : [])));
  if (changed.size) await db.batch([...changed].flatMap((key) => rebuildDailyPoints(db, ...(key.split(':').map(Number) as [number, number]))));
  return [...new Set(solvers.filter((userId, index): userId is number => userId !== null && results[index].meta.changes > 0))];
}

// Marks a handle broken and tells its owner, only the first time, so a handle that stays broken doesn't push again.
export async function reportBrokenHandle(env: Bindings, platform: string, handle: string): Promise<void> {
  const { results } = await env.DB.prepare('UPDATE handles SET broken = 1 WHERE platform = ? AND lower(handle) = lower(?) AND broken = 0 RETURNING user_id AS userId')
    .bind(platform, handle)
    .all<{ userId: number }>();
  await pushUsers(
    env,
    'handle',
    results.map(({ userId }) => ({ userId, title: 'Your handle is wrong', body: `We can't find "${handle}" on ${judgeName(platform)}. Please update it in your profile.`, data: { path: '/profile' } })),
  );
}

export function adjustmentSum(user: string, from: string, to?: string): string {
  return `COALESCE((SELECT SUM(adj.points) FROM point_adjustments adj WHERE adj.user_id = ${user} AND adj.kind = 'adjust' AND adj.undone_at IS NULL AND adj.at >= ${from}${to ? ` AND adj.at < ${to}` : ''}), 0)`;
}

// Coaches, alumni and students past 4th year are on the boards but not tracked for attendance.
export const trackedMember = (alias: string, now = Math.floor(Date.now() / 1000)) =>
  `(${alias}.kind = 'student' AND (${alias}.batch_year IS NULL OR ${alias}.batch_year >= ${batchForStudyYear(LAST_STUDY_YEAR, now)}))`;

export function createAttendanceRows(db: D1Database, contest: { id: number; platform: string }): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR IGNORE INTO attendance (contest_id, user_id)
       SELECT ?1, u.id FROM users u
       WHERE u.active = 1 AND ${trackedMember('u')} AND (?2 = 'other' OR EXISTS (SELECT 1 FROM handles h WHERE h.user_id = u.id AND h.platform = ?2 AND h.approved_at IS NOT NULL))`,
    )
    .bind(contest.id, contest.platform);
}

// Rows an admin edited by hand (manual = 1) or a member is waiting on (claimed_at) are left alone.
export async function finishContest(
  env: Bindings,
  contest: { id: number; platform: string; name: string },
  presentHandles: string[],
  presentUsers: number[] = [],
): Promise<void> {
  const db = env.DB;
  const examWeek = `(SELECT e.id FROM exam_weeks e JOIN exam_week_batches b ON b.exam_week_id = e.id JOIN contests k ON k.id = ?3 JOIN users u ON u.id = attendance.user_id
     WHERE e.excuse = 1 AND b.batch_year = u.batch_year AND k.start_at >= e.from_at AND k.start_at <= e.to_at LIMIT 1)`;
  const isPresent = `(user_id IN (SELECT user_id FROM handles WHERE platform = ?1 AND lower(handle) IN (SELECT lower(value) FROM json_each(?2))) OR user_id IN (SELECT value FROM json_each(?4)))`;
  await db.batch([
    createAttendanceRows(db, contest),
    db
      .prepare(
        `UPDATE attendance SET
           status = CASE WHEN ${isPresent} THEN 'present' WHEN ${examWeek} IS NOT NULL THEN 'excused' ELSE 'absent' END,
           exam_week_id = CASE WHEN ${isPresent} THEN NULL ELSE ${examWeek} END
         WHERE contest_id = ?3 AND manual = 0 AND claimed_at IS NULL`,
      )
      .bind(contest.platform, JSON.stringify(presentHandles), contest.id, JSON.stringify(presentUsers)),
  ]);

  const { results } = await db
    .prepare(
      `SELECT a.user_id AS userId, a.status, a.reason_type AS reasonType
       FROM attendance a
       WHERE a.contest_id = ? AND a.status IN ('present','absent') AND a.manual = 0`,
    )
    .bind(contest.id)
    .all<{ userId: number; status: string; reasonType: string | null }>();
  const messages = results.flatMap((r): UserPush[] => {
    if (r.status === 'present') return [{ userId: r.userId, body: `Marked present for ${contest.name}.` }];
    if (r.reasonType) return [];
    return [{ userId: r.userId, body: `You missed ${contest.name}. Why?`, data: { contestId: contest.id, screen: 'reason' } }];
  });
  await pushUsers(env, `result_${contest.id}`, messages, { preference: 'notify_result' });

  await db.prepare('UPDATE contests SET stage = 4 WHERE id = ?').bind(contest.id).run();
  await alertAdminsOfMandatoryAbsences(env, contest);
}

async function alertAdminsOfMandatoryAbsences(env: Bindings, contest: { id: number; name: string }): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM attendance a JOIN contests c ON c.id = a.contest_id WHERE a.contest_id = ? AND c.mandatory = 1 AND a.status = 'absent' AND a.reason_type IS NULL`,
  )
    .bind(contest.id)
    .first<{ n: number }>();
  if (!row?.n) return;
  const { results } = await env.DB.prepare(`SELECT id FROM users WHERE role = 'admin' AND active = 1`).all<{ id: number }>();
  await pushUsers(env, 'mandatory', results.map((admin) => ({ userId: admin.id, title: 'Mandatory contest', body: `${row.n} absent with no reason from ${contest.name}.`, data: { url: `${env.WEB_ORIGIN}/admin/attendance` } })));
}
