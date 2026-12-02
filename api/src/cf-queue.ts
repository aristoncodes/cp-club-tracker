import { brokenHandle, cfSolves, type CfSubmission } from 'shared/cf';
import type { Bindings } from './auth';
import { checkBadges } from './badges';
import { CfError, fetchContestStatus, fetchRatingHistory, fetchUserInfo, fetchUserStatus } from './cf';
import { checkNextDuel } from './duels';
import { forgetAll } from './memo';
import { insertSolves, reportBrokenHandle } from './records';
import { nextVirtualRead, recordVirtual } from './virtuals';

const SOLVE_SYNC_HANDLES = 16;
const QUEUE_BUDGET_MS = 48_000;
const FIRST_SYNC_SUBMISSIONS = 50;
const RECENT_SUBMISSIONS = 10;
const JUDGING_MARGIN = 600;
const DUEL_READ_SUBMISSIONS = 30;
const IDLE_WAIT_MS = 2000;
const HISTORY_SAMPLE = 8;

async function reportIfBroken(env: Bindings, err: unknown): Promise<boolean> {
  const handle = err instanceof CfError ? brokenHandle(err.message) : null;
  if (handle) await reportBrokenHandle(env, 'cf', handle);
  return handle !== null;
}

type CfHandleRow = { userId: number; handle: string; lastSeen: number | null };

// A handle's first fetch also reads its rating, so its first solves score correctly.
// `handles` is written only when a newer submission appears. Rating history is read on a first fetch and on about one visit in HISTORY_SAMPLE
// (roughly hourly), and written only when it changed.
async function syncCfHandle(env: Bindings, row: CfHandleRow, now: number): Promise<CfSubmission[]> {
  const db = env.DB;
  const first = row.lastSeen === null;
  try {
    if (first) {
      const [info] = await fetchUserInfo([row.handle]);
      await db.prepare('UPDATE users SET cf_rating = ?1 WHERE id = ?2 AND cf_rating IS NOT ?1').bind(info?.rating ?? null, row.userId).run();
      await forgetAll(db);
    }
    const submissions = await fetchUserStatus(row.handle, first ? FIRST_SYNC_SUBMISSIONS : RECENT_SUBMISSIONS);
    const since = (row.lastSeen ?? 0) - JUDGING_MARGIN;
    const solves = cfSolves(row.handle, submissions).filter((solve) => solve.solvedAt >= since);
    if (solves.length) await checkBadges(env, await insertSolves(db, solves));
    if (first || (row.userId + Math.floor(now / 60)) % HISTORY_SAMPLE === 0) {
      const history = JSON.stringify((await fetchRatingHistory(row.handle)).map((c) => ({ at: c.ratingUpdateTimeSeconds, rating: c.newRating, contestId: c.contestId, delta: c.newRating - c.oldRating })));
      await db.prepare('UPDATE users SET cf_rating_history = ?1 WHERE id = ?2 AND cf_rating_history IS NOT ?1').bind(history, row.userId).run();
    }
    const newest = Math.max(0, ...submissions.map((s) => s.creationTimeSeconds));
    if (first || newest > (row.lastSeen ?? 0)) {
      await db.prepare(`UPDATE handles SET last_seen_submission = ? WHERE user_id = ? AND platform = 'cf'`).bind(newest, row.userId).run();
    }
    return submissions;
  } catch (err) {
    if (!(await reportIfBroken(env, err))) console.error(`Solve sync failed for ${row.handle}:`, err);
    return [];
  }
}

// The only caller of Codeforces in the Worker, so the 2 s gap in cf.ts really is a gap.
// Before every call it looks again for urgent work: duels first, then virtuals, and solve sync gets what's left.
// `maxCalls` keeps the whole cron run under the Worker's subrequest limit; a duel check reads both players (2 calls) and a handle sync makes up to 3.
// Solve sync walks the handles in id order, SOLVE_SYNC_HANDLES a minute. The walk's place is the last handle visited, kept in the `marker` of the `cf` row of `sync_state`, so a minute reads
// only its own slice. A handle the budget cut off is still next in line. The pass ends when a slice runs out of handles, and that is when the row's pass times are written.
export async function runCfQueue(env: Bindings, now: number, maxCalls: number): Promise<void> {
  const startedAt = Date.now();
  const [saved, slice] = await env.DB.batch<{ marker: string | null } & CfHandleRow>([
    env.DB.prepare(`SELECT marker FROM sync_state WHERE lane = 'cf'`),
    env.DB.prepare(
      `SELECT h.user_id AS userId, h.handle, h.last_seen_submission AS lastSeen FROM handles h JOIN users u ON u.id = h.user_id
       WHERE h.platform = 'cf' AND h.approved_at IS NOT NULL AND h.broken = 0 AND u.active = 1
         AND h.user_id > COALESCE((SELECT CAST(marker AS INTEGER) FROM sync_state WHERE lane = 'cf'), 0)
       ORDER BY h.user_id LIMIT ?`,
    ).bind(SOLVE_SYNC_HANDLES),
  ]);
  const results = slice.results as CfHandleRow[];
  const walking = Number((saved.results[0] as { marker: string | null } | undefined)?.marker ?? 0) > 0;
  const readDuel = (contestId: string, handle: string) => fetchContestStatus(contestId, handle, DUEL_READ_SUBMISSIONS);
  let next = 0;
  let calls = 0;
  while (Date.now() - startedAt <= QUEUE_BUDGET_MS && calls + 3 <= maxCalls) {
    const duels = await checkNextDuel(env, readDuel);
    if (duels === 'checked') {
      calls += 2;
      continue;
    }
    const virtual = await nextVirtualRead(env.DB, Math.floor(Date.now() / 1000));
    if (virtual) {
      const readAt = Math.floor(Date.now() / 1000);
      const submissions = await syncCfHandle(env, virtual, readAt);
      await env.DB.prepare(`UPDATE handles SET synced_at = ? WHERE user_id = ? AND platform = 'cf'`).bind(readAt, virtual.userId).run();
      await recordVirtual(env.DB, virtual, submissions);
      calls += 3;
      continue;
    }
    const row = results[next];
    if (row) {
      next += 1;
      await syncCfHandle(env, row, now);
      calls += 3;
      continue;
    }
    if (duels === 'none') break;
    // Duels are live but none is due, so wait here: a "check now" gets picked up within seconds.
    await new Promise((resolve) => setTimeout(resolve, IDLE_WAIT_MS));
  }
  const walked = results.slice(0, next);
  if (next === results.length && results.length < SOLVE_SYNC_HANDLES && (walked.length || walking)) {
    await env.DB.prepare(
      `INSERT INTO sync_state (lane, pass_started_at, last_run_at, marker) VALUES ('cf', ?1, ?1, NULL)
       ON CONFLICT (lane) DO UPDATE SET pass_started_at = ?1, last_run_at = ?1, marker = NULL`,
    )
      .bind(now)
      .run();
  } else if (walked.length) {
    await env.DB.prepare(`INSERT INTO sync_state (lane, marker) VALUES ('cf', ?1) ON CONFLICT (lane) DO UPDATE SET marker = ?1`).bind(String(walked[walked.length - 1].userId)).run();
  }
}

export async function refreshRatings(env: Bindings): Promise<void> {
  const db = env.DB;
  const { results } = await db
    .prepare(
      `SELECT h.user_id AS userId, h.handle FROM handles h JOIN users u ON u.id = h.user_id
       WHERE h.platform = 'cf' AND h.approved_at IS NOT NULL AND h.broken = 0 AND u.active = 1`,
    )
    .all<{ userId: number; handle: string }>();
  if (!results.length) return;
  let info: { handle: string; rating?: number }[];
  try {
    info = await fetchUserInfo(results.map((r) => r.handle));
  } catch (err) {
    if (await reportIfBroken(env, err)) return;
    throw err;
  }
  const ratings = new Map(info.map((user) => [user.handle.toLowerCase(), user.rating ?? null]));
  const update = db.prepare('UPDATE users SET cf_rating = ?1 WHERE id = ?2 AND cf_rating IS NOT ?1');
  const known = results.filter((r) => ratings.has(r.handle.toLowerCase()));
  if (known.length) await db.batch(known.map((r) => update.bind(ratings.get(r.handle.toLowerCase()) ?? null, r.userId)));
  // Groups and divisions follow the ratings.
  await forgetAll(db);
}
