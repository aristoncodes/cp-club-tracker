import { Hono } from 'hono';
import { PRACTICE_WINDOW_DAYS } from 'shared/divisions';
import { CHALLENGE_MIN_RATING, CHALLENGE_TARGET } from 'shared/scoring';
import { IST_OFFSET, istDay, pastFinalSince, periodStart, solveStreak } from 'shared/time';
import type { Period } from 'shared/types';
import { finishedAssignments } from './assignments';
import { canFinishOnboarding, handleFromInput, normalizeUsername, usernameError } from './accounts';
import { requireUser, type AppEnv } from './auth';
import { pushUsers } from './push';
import { adjustmentSum, trackedMember } from './records';
import { getSettings } from './settings';
import { remember } from './memo';
import { standing } from './standing';
import { approveHandle, AUTO_VERIFIED, startVerify, verifyHandle, VerifyError } from './verify';
import { isTracked } from 'shared/batch';

const DAY = 86400;
const PLATFORMS = ['cf', 'cc', 'atcoder', 'leetcode', 'cses', 'spoj', 'vjudge', 'uva'];
const MEMBER_KINDS = ['student', 'coach', 'alumni'];
const REASON_TYPES = ['exams', 'travel', 'illness', 'clash', 'forgot', 'other'];
const PERIODS = ['day', 'week', 'month', 'season'];
const FEED_SIZE = 30;
const SEARCH_SIZE = 8;
const HEATMAP_DAYS = 183;
const TOP_TAGS = 6;
const WEAK_TAGS = 2;
const RECENT_SOLVES = 8;
const PROFILE_CONTESTS = 6;
const PAST_CONTESTS = 20;
const TOP_EXTRAS = 3;
const DELETE_REASON_MAX = 500;
const NOTIFY_COLUMNS: Record<string, string> = {
  notifyHour: 'notify_hour',
  notifyRsvp: 'notify_rsvp',
  notifyResult: 'notify_result',
  notifyStreak: 'notify_streak',
  notifyMeals: 'notify_meals',
  notifyPractice: 'notify_practice',
  notifyRival: 'notify_rival',
  notifyBadges: 'notify_badges',
  notifyRecap: 'notify_recap',
  notifyAssignments: 'notify_assignments',
};

type DuelFeedRow = { id: number; status: string; winnerId: number | null; time: number | null; finishedAt: number; rating: number | null; aId: number; aName: string; bId: number; bName: string };

export function duelFeedText({ status, winnerId, time, rating, aId, aName, bName }: Pick<DuelFeedRow, 'status' | 'winnerId' | 'time' | 'rating' | 'aId' | 'aName' | 'bName'>): string {
  const problem = rating ? `a ${rating}` : 'a problem';
  if (status === 'draw') return `@${aName} and @${bName} drew on ${problem}: nobody solved it`;
  const [winner, loser] = winnerId === aId ? [aName, bName] : [bName, aName];
  return time === null ? `@${winner} beat @${loser} on ${problem}` : `@${winner} beat @${loser} on ${problem} in ${Math.max(1, Math.round(time / 60))} min`;
}

type ReasonBody = { reasonType?: string; reasonText?: string };

function reasonError({ reasonType, reasonText }: ReasonBody): string | null {
  if (!reasonType || !REASON_TYPES.includes(reasonType)) return 'A valid reason type is required';
  if (reasonType === 'other' && !reasonText?.trim()) return 'Please say a little about the reason';
  return null;
}

export function withRanks<T extends { points: number }>(rows: T[]): (T & { rank: number })[] {
  const rounded = rows.map((row) => ({ ...row, points: Math.round(row.points * 10) / 10 }));
  return rounded.map((row) => ({ ...row, rank: rounded.findIndex((r) => r.points === row.points) + 1 }));
}

export function biggestClimbers<T extends { userId: number; rank: number }>(
  current: T[],
  previous: { userId: number; rank: number }[],
): (T & { gained: number })[] {
  const before = new Map(previous.map((row) => [row.userId, row.rank]));
  return current
    .flatMap((row) => {
      const earlier = before.get(row.userId);
      return earlier && earlier > row.rank ? [{ ...row, gained: earlier - row.rank }] : [];
    })
    .sort((a, b) => b.gained - a.gained)
    .slice(0, TOP_EXTRAS);
}

type RatingPoint = { contestId: number; delta: number };

async function pastContests(db: D1Database, userId: number, before: number, limit: number) {
  const history = await db.prepare('SELECT cf_rating_history AS history FROM users WHERE id = ?').bind(userId).first<{ history: string | null }>();
  const deltas = new Map((JSON.parse(history?.history ?? '[]') as RatingPoint[]).map((p) => [String(p.contestId), p.delta]));
  const { results } = await db
    .prepare(
      `SELECT c.id, c.platform, c.external_id AS externalId, c.alt_external_id AS altExternalId, c.name, c.url,
              c.start_at AS startAt, c.mandatory, c.source, a.status, a.rsvp, a.reason_type AS reasonType, a.reason_text AS reasonText, a.note, a.claimed_at AS claimedAt,
              (SELECT COUNT(*) FROM solves s WHERE s.user_id = ?1 AND s.live = 1 AND s.solved_at BETWEEN c.start_at AND c.end_at) AS liveSolves
       FROM contests c LEFT JOIN attendance a ON a.contest_id = c.id AND a.user_id = ?1
       WHERE c.counts = 1 AND c.end_at < unixepoch() AND c.start_at < ?2
       ORDER BY c.start_at DESC LIMIT ?3`,
    )
    .bind(userId, before, limit)
    .all<{ externalId: string; altExternalId: string | null; platform: string }>();
  return results.map(({ externalId, altExternalId, ...row }) => ({
    ...row,
    ratingDelta: row.platform === 'cf' ? (deltas.get(externalId) ?? deltas.get(altExternalId ?? '') ?? null) : null,
  }));
}

export const studentRoutes = new Hono<AppEnv>();

studentRoutes.use(requireUser);

studentRoutes.get('/me', async (c) => {
  const user = c.get('user');
  const now = Math.floor(Date.now() / 1000);
  const { verify_minutes: verifyMinutes } = await getSettings(c.env.DB, now);
  const [handles, pendingReasons, days, unread, newBadges, deletion] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT h.platform, h.handle, h.status, h.approved_at IS NOT NULL AS approved, h.verify_started_at + ? * 60 AS verifyDeadline,
              p.problem_id AS verifyProblem, p.name AS verifyProblemName, p.url AS verifyProblemUrl
       FROM handles h LEFT JOIN problems p ON p.platform = h.platform AND p.problem_id = h.verify_problem WHERE h.user_id = ?`,
    ).bind(verifyMinutes, user.id),
    c.env.DB.prepare(
      `SELECT c.id, c.name FROM attendance a JOIN contests c ON c.id = a.contest_id
       WHERE a.user_id = ? AND a.status = 'absent' AND a.reason_type IS NULL AND c.counts = 1
       ORDER BY c.start_at DESC`,
    ).bind(user.id),
    c.env.DB.prepare(
      `SELECT (solved_at + ${IST_OFFSET}) / 86400 AS day FROM solves WHERE user_id = ? AND solved_at >= ? GROUP BY day`,
    ).bind(user.id, now - HEATMAP_DAYS * 86400),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM announcements a JOIN users u ON u.id = ?
       WHERE a.sent_at > u.inbox_seen_at AND (a.audience = 'all' OR (a.audience = 'admins' AND u.role = 'admin') OR (a.audience = 'batch' AND u.batch_year = a.batch_year))`,
    ).bind(user.id),
    c.env.DB.prepare('SELECT badge FROM badges WHERE user_id = ? AND seen_at IS NULL ORDER BY earned_at').bind(user.id),
    c.env.DB.prepare('SELECT at FROM deletion_requests WHERE user_id = ?').bind(user.id),
  ]);
  const streak = solveStreak((days.results as { day: number }[]).map((d) => d.day), istDay(now));
  return c.json({ user, handles: handles.results, pendingReasons: pendingReasons.results, streak, unreadAnnouncements: (unread.results[0] as { n: number }).n, newBadges: (newBadges.results as { badge: string }[]).map((row) => row.badge), deletionRequestedAt: (deletion.results[0] as { at: number } | undefined)?.at ?? null });
});

studentRoutes.put('/me', async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ name?: string; batchYear?: number | null; username?: string; kind?: string }>();
  const kind = body.kind ?? 'student';
  if (!MEMBER_KINDS.includes(kind)) return c.json({ error: 'Choose a year, Alumni or Coach' }, 400);
  if (!body.name?.trim() || (kind === 'student' && !Number.isInteger(body.batchYear))) {
    return c.json({ error: 'Name and year are required' }, 400);
  }
  const batchYear = kind === 'student' ? body.batchYear! : null;
  const username = body.username === undefined || user.onboardingStep === 'done' ? user.username : normalizeUsername(body.username);
  const invalid = username && username !== user.username ? usernameError(username) : null;
  if (invalid) return c.json({ error: invalid }, 400);
  try {
    await c.env.DB.prepare('UPDATE users SET name = ?, batch_year = ?, kind = ?, username = ? WHERE id = ?')
      .bind(body.name.trim(), batchYear, kind, username, user.id)
      .run();
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE')) return c.json({ error: 'That name is taken' }, 409);
    throw err;
  }
  return c.json({ ok: true });
});

studentRoutes.post('/me/onboarding', async (c) => {
  const user = c.get('user');
  const { results: linked } = await c.env.DB.prepare(`SELECT platform FROM handles WHERE user_id = ? AND platform IN ('cf', 'cc')`)
    .bind(user.id)
    .all<{ platform: string }>();
  const allowed = canFinishOnboarding({
    hasUsername: !!user.username,
    kind: user.kind,
    hasBatch: !!user.batchYear,
    hasCodeforces: linked.some((h) => h.platform === 'cf'),
    hasCodechef: linked.some((h) => h.platform === 'cc'),
    isAdmin: user.role === 'admin',
  });
  if (!allowed) return c.json({ error: 'Add your username, year and handles first' }, 400);
  await c.env.DB.prepare(`UPDATE users SET onboarding_step = 'done' WHERE id = ?`).bind(user.id).run();
  return c.json({ ok: true });
});

studentRoutes.patch('/me/username', async (c) => {
  const user = c.get('user');
  if (user.usernameChangesLeft < 1) return c.json({ error: "You've used your one change" }, 403);
  const username = normalizeUsername((await c.req.json<{ username?: string }>()).username);
  const invalid = usernameError(username);
  if (invalid) return c.json({ error: invalid }, 400);
  if (username === user.username) return c.json({ ok: true });
  try {
    await c.env.DB.prepare('UPDATE users SET username = ?, username_changes = username_changes + 1 WHERE id = ?').bind(username, user.id).run();
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE')) return c.json({ error: 'That name is taken' }, 409);
    throw err;
  }
  return c.json({ ok: true });
});

studentRoutes.patch('/me/notifications', async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const updates = Object.entries(NOTIFY_COLUMNS).filter(([key]) => typeof body[key] === 'boolean');
  if (!updates.length) return c.json({ error: 'Nothing to update' }, 400);
  await c.env.DB.prepare(`UPDATE users SET ${updates.map(([, column]) => `${column} = ?`).join(', ')} WHERE id = ?`)
    .bind(...updates.map(([key]) => (body[key] ? 1 : 0)), c.get('user').id)
    .run();
  return c.json({ ok: true });
});

studentRoutes.put('/me/handles/:platform', async (c) => {
  const platform = c.req.param('platform');
  const body = await c.req.json<{ handle?: string }>();
  const handle = handleFromInput(body.handle ?? '');
  if (!PLATFORMS.includes(platform)) return c.json({ error: 'Unknown platform' }, 400);
  if (!handle) return c.json({ error: 'Handle is required' }, 400);
  try {
    await c.env.DB.prepare(
      `INSERT INTO handles (user_id, platform, handle) VALUES (?, ?, ?)
       ON CONFLICT (user_id, platform) DO UPDATE SET
         handle = excluded.handle,
         approved_at = CASE WHEN handle = excluded.handle THEN approved_at END,
         broken = CASE WHEN handle = excluded.handle THEN broken ELSE 0 END,
         last_seen_submission = CASE WHEN handle = excluded.handle THEN last_seen_submission END,
         history_imported_at = CASE WHEN handle = excluded.handle THEN history_imported_at END,
         verify_problem = CASE WHEN handle = excluded.handle THEN verify_problem END,
         verify_started_at = CASE WHEN handle = excluded.handle THEN verify_started_at END,
         status = CASE WHEN handle = excluded.handle THEN status ELSE 'waiting' END`,
    )
      .bind(c.get('user').id, platform, handle)
      .run();
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE')) {
      return c.json({ error: 'That handle is already linked to another student' }, 409);
    }
    throw err;
  }
  if (AUTO_VERIFIED.includes(platform)) await approveHandle(c.env, c.get('user').id, platform);
  return c.json({ ok: true });
});

studentRoutes.post('/me/handles/:platform/verify/start', async (c) => {
  try {
    await startVerify(c.env, c.get('user').id, c.req.param('platform'));
    return c.json({ ok: true });
  } catch (err) {
    if (err instanceof VerifyError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

studentRoutes.post('/me/handles/:platform/verify', async (c) => {
  try {
    return c.json({ result: await verifyHandle(c.env, c.get('user').id, c.req.param('platform')) });
  } catch (err) {
    if (err instanceof VerifyError) return c.json({ error: err.message }, 400);
    throw err;
  }
});

// Admins delete accounts; a member asks, with a reason, and every admin is told.
studentRoutes.post('/me/delete-request', async (c) => {
  const user = c.get('user');
  const reason = (await c.req.json<{ reason?: string }>()).reason?.trim().slice(0, DELETE_REASON_MAX);
  if (!reason) return c.json({ error: 'Tell us why you want to delete your account' }, 400);
  await c.env.DB.prepare('INSERT OR REPLACE INTO deletion_requests (user_id, reason, at) VALUES (?, ?, unixepoch())').bind(user.id, reason).run();
  const { results: admins } = await c.env.DB.prepare(`SELECT id FROM users WHERE role = 'admin' AND active = 1`).all<{ id: number }>();
  c.executionCtx.waitUntil(
    pushUsers(c.env, 'deletion', admins.map((a) => ({ userId: a.id, title: `${user.name} wants their account deleted`, body: reason }))).catch((err) => console.error('Deletion push failed:', err)),
  );
  return c.json({ ok: true });
});

studentRoutes.post('/me/push-token', async (c) => {
  const { token, kind } = await c.req.json<{ token?: string; kind?: string }>();
  if (!token || (kind !== 'expo' && kind !== 'web')) {
    return c.json({ error: 'token and a valid kind are required' }, 400);
  }
  await c.env.DB.prepare('INSERT OR REPLACE INTO push_tokens (token, user_id, kind) VALUES (?, ?, ?)')
    .bind(token, c.get('user').id, kind)
    .run();
  return c.json({ ok: true });
});

const UPCOMING = 10;
const UPCOMING_KEPT = 20;
const UPCOMING_SECONDS = 3600;

// The contests and how many members can take part are the same for everyone: kept an hour (contest ingest and admin writes clear them), with spares so contests that
// start meanwhile just drop off. The member's RSVP and the going count are read live.
studentRoutes.get('/contests/upcoming', async (c) => {
  const db = c.env.DB;
  const userId = c.get('user').id;
  const now = Math.floor(Date.now() / 1000);
  const kept = await remember(db, 'upcoming', now - UPCOMING_SECONDS, now, async () => {
    const { results } = await db
      .prepare(
        `SELECT c.id, c.platform, c.name, c.url, c.start_at AS startAt, c.end_at AS endAt, c.kind, c.mandatory, c.source,
                (SELECT COUNT(*) FROM users u WHERE u.active = 1 AND ${trackedMember('u')} AND (c.platform = 'other' OR EXISTS (SELECT 1 FROM handles h WHERE h.user_id = u.id AND h.platform = c.platform AND h.approved_at IS NOT NULL))) AS participantCount
         FROM contests c WHERE (c.counts = 1 OR c.kind = 'virtual') AND c.start_at > ? ORDER BY c.start_at LIMIT ${UPCOMING_KEPT}`,
      )
      .bind(now)
      .all<{ id: number; startAt: number }>();
    return results;
  });
  const contests = kept.filter((contest) => contest.startAt > now).slice(0, UPCOMING);
  const { results: mine } = await db
    .prepare(
      `SELECT j.value AS id, a.rsvp, a.claimed_at AS claimedAt, (SELECT COUNT(*) FROM attendance x WHERE x.contest_id = j.value AND x.rsvp = 'yes') AS goingCount,
              (SELECT ${trackedMember('m')} FROM users m WHERE m.id = ?1) AS canRsvp
       FROM json_each(?2) j LEFT JOIN attendance a ON a.contest_id = j.value AND a.user_id = ?1`,
    )
    .bind(userId, JSON.stringify(contests.map((contest) => contest.id)))
    .all<{ id: number; rsvp: string | null; claimedAt: number | null; goingCount: number; canRsvp: number }>();
  const byId = new Map(mine.map(({ id, ...row }) => [id, row]));
  return c.json(contests.map((contest) => ({ ...contest, ...byId.get(contest.id) })));
});

studentRoutes.get('/contests/past', async (c) => {
  const before = Number(c.req.query('before')) || Math.floor(Date.now() / 1000);
  return c.json(await pastContests(c.env.DB, c.get('user').id, before, PAST_CONTESTS));
});

studentRoutes.post('/contests/:id/rsvp', async (c) => {
  const userId = c.get('user').id;
  const contestId = Number(c.req.param('id'));
  const body = await c.req.json<ReasonBody & { going?: boolean }>();
  if (typeof body.going !== 'boolean') return c.json({ error: 'going must be true or false' }, 400);
  const invalid = body.going ? null : reasonError(body);
  if (invalid) return c.json({ error: invalid }, 400);

  if (!isTracked(c.get('user').kind, c.get('user').batchYear, Math.floor(Date.now() / 1000))) return c.json({ error: "Coaches and alumni aren't tracked for attendance" }, 403);
  const contest = await c.env.DB.prepare(
    `SELECT c.stage FROM contests c
     WHERE c.id = ?2 AND (c.counts = 1 OR c.kind = 'virtual')
       AND (c.platform = 'other' OR EXISTS (SELECT 1 FROM handles h WHERE h.platform = c.platform AND h.user_id = ?1 AND h.approved_at IS NOT NULL))`,
  )
    .bind(userId, contestId)
    .first<{ stage: number }>();
  if (!contest) return c.json({ error: 'Contest not found' }, 404);
  if (contest.stage === 4) return c.json({ error: 'This contest has already been verified' }, 409);

  await c.env.DB.prepare(
    `INSERT INTO attendance (contest_id, user_id, rsvp, reason_type, reason_text) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (contest_id, user_id) DO UPDATE SET
       rsvp = excluded.rsvp,
       reason_type = excluded.reason_type,
       reason_text = excluded.reason_text`,
  )
    .bind(
      contestId,
      userId,
      body.going ? 'yes' : 'no',
      body.going ? null : body.reasonType,
      body.going ? null : body.reasonText?.trim() || null,
    )
    .run();
  return c.json({ ok: true });
});

// Only for contests on other sites, where nothing can read attendance. An admin confirms it on the Attendance page.
studentRoutes.post('/contests/:id/took-part', async (c) => {
  const contestId = Number(c.req.param('id'));
  const contest = await c.env.DB.prepare(`SELECT source, start_at AS startAt FROM contests WHERE id = ?`).bind(contestId).first<{ source: string; startAt: number }>();
  if (!contest || contest.source !== 'other') return c.json({ error: 'Contest not found' }, 404);
  if (contest.startAt > Math.floor(Date.now() / 1000)) return c.json({ error: "This contest hasn't started yet" }, 409);
  await c.env.DB.prepare(
    `INSERT INTO attendance (contest_id, user_id, claimed_at) VALUES (?, ?, unixepoch())
     ON CONFLICT (contest_id, user_id) DO UPDATE SET claimed_at = excluded.claimed_at, status = NULL WHERE manual = 0`,
  )
    .bind(contestId, c.get('user').id)
    .run();
  return c.json({ ok: true });
});

studentRoutes.post('/contests/:id/reason', async (c) => {
  const body = await c.req.json<ReasonBody>();
  const invalid = reasonError(body);
  if (invalid) return c.json({ error: invalid }, 400);
  const result = await c.env.DB.prepare(
    `UPDATE attendance SET reason_type = ?, reason_text = ?
     WHERE contest_id = ? AND user_id = ? AND status = 'absent'`,
  )
    .bind(body.reasonType, body.reasonText?.trim() || null, Number(c.req.param('id')), c.get('user').id)
    .run();
  if (!result.meta.changes) return c.json({ error: 'You were not marked absent for this contest' }, 409);
  return c.json({ ok: true });
});

type PeriodWindow = { start: number; previousStart: number };

function periodWindow(period: Period, now: number): PeriodWindow {
  const start = periodStart(period, now);
  return { start, previousStart: periodStart(period, start - 1) };
}

// A season has no "previous period", so its window has none: moved comes back null.
async function boardWindow(db: D1Database, period: Period | 'season', now: number): Promise<PeriodWindow | null> {
  if (period !== 'season') return periodWindow(period, now);
  const season = await currentSeason(db, now);
  return season ? { start: season.startAt, previousStart: season.startAt } : null;
}

type Season = { id: number; name: string; startAt: number; endAt: number };

// Seasons change only when an admin starts one or the midnight job freezes one, and both clear the kept list.
const currentSeason = async (db: D1Database, now: number): Promise<Season | null> =>
  (await remember(db, 'seasons', 0, now, async () => (await db.prepare('SELECT id, name, start_at AS startAt, end_at AS endAt FROM seasons WHERE frozen_at IS NULL ORDER BY start_at').all<Season>()).results)).find(
    (season) => season.startAt <= now && season.endAt > now,
  ) ?? null;

type Sum = { userId: number; points: number; solves: number; hardest: number | null };
type Tough = { userId: number; name: string; username: string | null; platform: string; problemId: string; problemName: string | null; rp: number; solvedAt: number };
// One stretch of a board: each member's scored solves, the adjustments made in it (kept apart, since they count for anyone who solved anywhere in the period), points per year of study and the toughest solves.
type Part = { sums: Sum[]; adjustments: [number, number][]; years: [number, number][]; toughest: Tough[] };

// Walks the members and adds up their rows of daily_points for the days in [from, to), one read a member-day (a GROUP BY over the whole window would also sort it).
// `from` and `to` are IST midnights: periods, seasons (they start at midnight) and today. The years and toughest lists are only for the sidebar (`extras`).
async function boardPart(db: D1Database, from: number, to: number, batch: number | null, platform: string | null, extras: boolean): Promise<Part> {
  if (from >= to) return { sums: [], adjustments: [], years: [], toughest: [] };
  const [fromDay, toDay] = [istDay(from), istDay(to)];
  const [sums, adjustments, years = { results: [] }, toughest = { results: [] }] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT u.id AS userId, SUM(d.points) AS points, SUM(d.solves) AS solves, MAX(d.hardest) AS hardest
         FROM users u CROSS JOIN daily_points d ON d.user_id = u.id AND d.day >= ?1 AND d.day < ?2 AND (?4 IS NULL OR d.platform = ?4)
         WHERE u.active = 1 AND (?3 IS NULL OR u.batch_year = ?3) GROUP BY u.id`,
      )
      .bind(fromDay, toDay, batch, platform),
    db.prepare(`SELECT user_id AS userId, SUM(points) AS points FROM point_adjustments WHERE kind = 'adjust' AND undone_at IS NULL AND at >= ? AND at < ? GROUP BY user_id`).bind(from, to),
    ...(extras
      ? [
          db
            .prepare(
              `SELECT u.batch_year AS batchYear, SUM(d.points) AS points FROM users u CROSS JOIN daily_points d ON d.user_id = u.id AND d.day >= ?1 AND d.day < ?2 AND (?3 IS NULL OR d.platform = ?3)
               WHERE u.active = 1 AND u.batch_year IS NOT NULL GROUP BY u.batch_year`,
            )
            .bind(fromDay, toDay, platform),
          db
            .prepare(
              `SELECT s.user_id AS userId, u.name, u.username, s.platform, s.problem_id AS problemId, p.name AS problemName, s.rp, s.solved_at AS solvedAt
               FROM solves s JOIN users u ON u.id = s.user_id
               LEFT JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id
               WHERE s.solved_at >= ?1 AND s.solved_at < ?2 AND s.points > 0 AND u.active = 1 AND (?3 IS NULL OR s.platform = ?3)
               ORDER BY s.rp DESC, s.solved_at DESC LIMIT ${TOP_EXTRAS}`,
            )
            .bind(from, to, platform),
        ]
      : []),
  ]);
  return {
    sums: sums.results as Sum[],
    adjustments: (adjustments.results as { userId: number; points: number }[]).map((row) => [row.userId, row.points]),
    years: (years.results as { batchYear: number; points: number }[]).map((row) => [row.batchYear, row.points]),
    toughest: toughest.results as Tough[],
  };
}

// Days before today are final, so they are summed once and kept until PAST_FINAL_MINUTE (late solves for earlier days arrive by then; a backfill clears it).
// Today is kept a minute and shared by every board that ends now: the day, week, month and season.
const TODAY_SECONDS = 60;

async function periodParts(db: D1Database, from: number, to: number, batch: number | null, platform: string | null, now: number, extras: boolean): Promise<Part[]> {
  const today = Math.max(from, periodStart('day', now));
  const key = JSON.stringify([batch, platform, extras]);
  return Promise.all([
    remember(db, `board-past:${from}:${Math.min(today, to)}:${key}`, pastFinalSince(now), now, () => boardPart(db, from, Math.min(today, to), batch, platform, extras)),
    to > today ? remember(db, `board-today:${today}:${key}`, now - TODAY_SECONDS, now, () => boardPart(db, today, today + DAY, batch, platform, extras)) : boardPart(db, 0, 0, null, null, false),
  ]);
}

// Adds the parts up per member, with adjustments counted only for members who solved in the period, highest first.
function addUp(parts: Part[]): Sum[] {
  const byUser = new Map<number, Sum>();
  for (const sum of parts.flatMap((part) => part.sums)) {
    const seen = byUser.get(sum.userId);
    const hardest = seen?.hardest === null || seen?.hardest === undefined ? sum.hardest : sum.hardest === null ? seen.hardest : Math.max(seen.hardest, sum.hardest);
    byUser.set(sum.userId, seen ? { ...seen, points: seen.points + sum.points, solves: seen.solves + sum.solves, hardest } : { ...sum });
  }
  for (const [userId, points] of parts.flatMap((part) => part.adjustments)) {
    const seen = byUser.get(userId);
    if (seen) seen.points += points;
  }
  return [...byUser.values()].map((sum) => ({ ...sum, points: Math.round(sum.points * 10) / 10 })).sort((a, b) => b.points - a.points);
}

function periodFrom(value: string | undefined): Period | 'season' | null {
  return PERIODS.includes(value ?? 'day') ? ((value ?? 'day') as Period | 'season') : null;
}

const BOARD_SECONDS = 60;
// Names, years and ratings for the rows; admin and rating writes clear them, and a member's own name change shows within this time.
const PEOPLE_SECONDS = 600;

type Person = { userId: number; name: string; username: string | null; batchYear: number | null; kind: string; cfRating: number | null; divisionOverride: number | null; clubMember: number };
type BoardRow = Sum & Person & { rank: number; moved: number | null };

const boardPeople = (db: D1Database, now: number) =>
  remember(db, 'board-people', now - PEOPLE_SECONDS, now, async () =>
    (
      await db
        .prepare('SELECT id AS userId, name, username, batch_year AS batchYear, kind, cf_rating AS cfRating, division_override AS divisionOverride, club_member AS clubMember FROM users WHERE active = 1')
        .all<Person>()
    ).results,
  );

// The practice tag counts a member's solves in the last PRACTICE_WINDOW_DAYS, up to `cap`. The newest `cap` solve times before today are final (kept until PAST_FINAL_MINUTE)
// and today's count is kept a minute, so the count is exact without rereading every member's month of solves.
async function recentCounts(db: D1Database, now: number, cap: number): Promise<Map<number, number>> {
  const today = periodStart('day', now);
  const [before, todays] = await Promise.all([
    remember(db, `board-recent:${today}:${cap}`, pastFinalSince(now), now, async () =>
      (
        await db
          .prepare(
            `SELECT u.id AS userId, (SELECT json_group_array(solved_at) FROM (SELECT solved_at FROM solves WHERE user_id = u.id AND solved_at >= ?1 AND solved_at < ?2 ORDER BY solved_at DESC LIMIT ?3)) AS times
             FROM users u WHERE u.active = 1`,
          )
          .bind(today - PRACTICE_WINDOW_DAYS * DAY, today, cap)
          .all<{ userId: number; times: string }>()
      ).results.map((row): [number, number[]] => [row.userId, JSON.parse(row.times)]),
    ),
    remember(db, `board-recent-today:${today}`, now - TODAY_SECONDS, now, async () =>
      (
        await db
          .prepare('SELECT u.id AS userId, COUNT(*) AS n FROM users u CROSS JOIN solves s INDEXED BY solves_by_user_time ON s.user_id = u.id AND s.solved_at >= ? WHERE u.active = 1 GROUP BY u.id')
          .bind(today)
          .all<{ userId: number; n: number }>()
      ).results.map((row): [number, number] => [row.userId, row.n]),
    ),
  ]);
  const todayCount = new Map(todays);
  const since = now - PRACTICE_WINDOW_DAYS * DAY;
  return new Map(before.map(([userId, times]) => [userId, Math.min(cap, times.filter((at) => at >= since).length + (todayCount.get(userId) ?? 0))]));
}

// The board as members see it, the same for everyone, so a burst of visits reads the database once. With today kept a minute, a solve shows within about 2 minutes (PRD 11.2).
async function leaderboard(db: D1Database, period: Period | 'season', batch: number | null, platform: string | null, now: number): Promise<BoardRow[]> {
  return remember(db, `board:${JSON.stringify([period, batch, platform])}`, now - BOARD_SECONDS, now, async () => {
    const window = await boardWindow(db, period, now);
    if (!window) return [];
    const settings = await getSettings(db, now);
    const [sums, before] = await Promise.all([
      periodParts(db, window.start, now + DAY, batch, platform, now, false).then(addUp),
      // The previous period is over, so its ranks are final too.
      remember(db, `board-before:${window.previousStart}:${window.start}:${JSON.stringify([batch, platform])}`, pastFinalSince(now), now, async () =>
        withRanks(addUp([await boardPart(db, window.previousStart, window.start, batch, platform, false)])).map((row): [number, number] => [row.userId, row.rank]),
      ),
    ]);
    const [people, recent] = await Promise.all([
      boardPeople(db, now),
      recentCounts(db, now, Math.max(1, Math.floor(settings.inactive_solves_30d))),
    ]);
    const byId = new Map(people.map((person) => [person.userId, person]));
    const earlier = new Map(before);
    // A member who joined in the last few minutes waits for the next copy of `people`.
    return withRanks(sums.filter((sum) => byId.has(sum.userId))).map((row) => {
      const person = byId.get(row.userId)!;
      const was = earlier.get(row.userId);
      return { ...person, ...row, ...standing({ ...person, recent: recent.get(row.userId) ?? 0 }, settings.inactive_solves_30d), moved: was ? was - row.rank : null };
    });
  });
}

type WeekRanks = { ranked: { userId: number; name: string; username: string | null; points: number; rank: number }[]; before: { userId: number; rank: number }[] };

// A week's ranks and the week before's, as the Sunday recap shows them. This week is the week board; an earlier week is over, so it is kept until PAST_FINAL_MINUTE.
export async function weekRanks(db: D1Database, week: number, now: number): Promise<WeekRanks> {
  if (week === periodStart('week', now)) {
    const board = await leaderboard(db, 'week', null, null, now);
    return { ranked: board, before: board.flatMap((row) => (row.moved === null ? [] : [{ userId: row.userId, rank: row.rank + row.moved }])) };
  }
  return remember(db, `recap-week:${week}`, pastFinalSince(now), now, async () => {
    const [current, previous, people] = await Promise.all([boardPart(db, week, week + 7 * DAY, null, null, false), boardPart(db, week - 7 * DAY, week, null, null, false), boardPeople(db, now)]);
    const names = new Map(people.map((person) => [person.userId, person]));
    return {
      ranked: withRanks(addUp([current])).map((row) => ({ ...row, name: names.get(row.userId)?.name ?? '', username: names.get(row.userId)?.username ?? null })),
      before: withRanks(addUp([previous])).map(({ userId, rank }) => ({ userId, rank })),
    };
  });
}

studentRoutes.get('/leaderboard', async (c) => {
  const period = periodFrom(c.req.query('period'));
  if (!period) return c.json({ error: 'period must be day, week, month or season' }, 400);
  return c.json(await leaderboard(c.env.DB, period, Number(c.req.query('batch')) || null, c.req.query('platform') || null, Math.floor(Date.now() / 1000)));
});

studentRoutes.get('/leaderboard/extras', async (c) => {
  const period = periodFrom(c.req.query('period'));
  if (!period) return c.json({ error: 'period must be day, week, month or season' }, 400);
  const platform = c.req.query('platform') || null;
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const window = await boardWindow(db, period, now);
  if (!window) return c.json({ years: [], climbers: [], toughest: [] });
  const [board, parts, adjusted] = await Promise.all([
    leaderboard(db, period, null, platform, now),
    periodParts(db, window.start, now + DAY, null, platform, now, true),
    // Adjustments count for the whole year of study, also for members who didn't solve.
    db
      .prepare(`SELECT v.batch_year AS batchYear, SUM(adj.points) AS points FROM point_adjustments adj JOIN users v ON v.id = adj.user_id WHERE adj.kind = 'adjust' AND adj.undone_at IS NULL AND adj.at >= ? GROUP BY v.batch_year`)
      .bind(window.start)
      .all<{ batchYear: number | null; points: number }>(),
  ]);
  const years = new Map<number, number>();
  for (const [batchYear, points] of parts.flatMap((part) => part.years)) years.set(batchYear, (years.get(batchYear) ?? 0) + points);
  for (const row of adjusted.results) if (row.batchYear !== null && years.has(row.batchYear)) years.set(row.batchYear, years.get(row.batchYear)! + row.points);
  const toughest = parts
    .flatMap((part) => part.toughest)
    .sort((a, b) => b.rp - a.rp || b.solvedAt - a.solvedAt)
    .slice(0, TOP_EXTRAS)
    .map(({ solvedAt, ...row }) => row);
  const before = board.flatMap((row) => (row.moved === null ? [] : [{ userId: row.userId, rank: row.rank + row.moved }]));
  return c.json({ years: [...years].map(([batchYear, points]) => ({ batchYear, points })), climbers: biggestClimbers(board, before), toughest });
});

studentRoutes.get('/seasons/current', async (c) => c.json(await currentSeason(c.env.DB, Math.floor(Date.now() / 1000))));

studentRoutes.get('/me/note', async (c) =>
  c.json(await c.env.DB.prepare(`SELECT text, at FROM admin_notes WHERE user_id = ? AND text != ''`).bind(c.get('user').id).first()));

studentRoutes.get('/me/point-notices', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, kind, points, reason, at FROM point_adjustments WHERE user_id = ? AND undone_at IS NULL ORDER BY at DESC LIMIT 5`,
  )
    .bind(c.get('user').id)
    .all();
  return c.json(results);
});

// Qualifying solves (rated CHALLENGE_MIN_RATING or more, counted in daily_points) per member for the days in [from, to); both are IST midnights.
const challengeCounts = async (db: D1Database, from: number, to: number) =>
  (
    await db
      .prepare(`SELECT u.id AS userId, SUM(d.challenge) AS n FROM users u CROSS JOIN daily_points d ON d.user_id = u.id AND d.day >= ?1 AND d.day < ?2 WHERE u.active = 1 GROUP BY u.id`)
      .bind(istDay(from), istDay(to))
      .all<{ userId: number; n: number }>()
  ).results.map((row): [number, number] => [row.userId, row.n]);

// The week's days before today are final (kept until PAST_FINAL_MINUTE) and today is kept a minute; both are the same for everyone.
studentRoutes.get('/challenge', async (c) => {
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const week = periodStart('week', now);
  const today = periodStart('day', now);
  const parts = await Promise.all([
    remember(db, `challenge-past:${week}:${today}`, pastFinalSince(now), now, () => (today > week ? challengeCounts(db, week, today) : Promise.resolve([]))),
    remember(db, `challenge-today:${today}`, now - TODAY_SECONDS, now, () => challengeCounts(db, today, today + DAY)),
  ]);
  const counts = parts.flat();
  const me = c.get('user').id;
  return c.json({
    solved: counts.reduce((sum, [, n]) => sum + n, 0),
    mine: counts.reduce((sum, [userId, n]) => sum + (userId === me ? n : 0), 0),
    target: CHALLENGE_TARGET,
    minRating: CHALLENGE_MIN_RATING,
  });
});

studentRoutes.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim().toLowerCase();
  if (!q) return c.json({ people: [], problems: [] });
  const db = c.env.DB;
  const [people, problems] = await db.batch([
    db.prepare(`SELECT id, name, username FROM users WHERE active = 1 AND (instr(lower(name), ?1) > 0 OR instr(lower(username), ?1) > 0) ORDER BY name LIMIT ${SEARCH_SIZE}`).bind(q),
    db.prepare(`SELECT platform, problem_id AS problemId, name, url, est_rating AS estRating, confidence FROM problems WHERE est_rating IS NOT NULL AND instr(lower(name), ?) > 0 ORDER BY stars DESC LIMIT ${SEARCH_SIZE}`).bind(q),
  ]);
  return c.json({ people: people.results, problems: problems.results });
});

studentRoutes.get('/feed', async (c) => {
  const before = Number(c.req.query('before')) || Math.floor(Date.now() / 1000) + 1;
  const db = c.env.DB;
  const [solves, duels] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT s.user_id AS userId, u.name, u.username, s.platform, s.problem_id AS problemId, p.name AS problemName, p.url,
                p.tags, s.rp, s.points, s.live, s.solved_at AS solvedAt
         FROM solves s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id
         WHERE s.solved_at < ? AND s.points > 0 AND u.active = 1
         ORDER BY s.solved_at DESC LIMIT ?`,
      )
      .bind(before, FEED_SIZE),
    db
      .prepare(
        `SELECT d.id, d.status, d.winner_id AS winnerId, d.winning_time AS time, d.finished_at AS finishedAt, p.rating,
                d.challenger_id AS aId, a.username AS aName, d.opponent_id AS bId, b.username AS bName
         FROM duels d JOIN users a ON a.id = d.challenger_id JOIN users b ON b.id = d.opponent_id
         LEFT JOIN problems p ON p.platform = 'cf' AND p.problem_id = d.problem_id
         WHERE d.status IN ('won','draw') AND d.finished_at < ? ORDER BY d.finished_at DESC LIMIT ?`,
      )
      .bind(before, FEED_SIZE),
  ]);
  const solveItems = (solves.results as { tags: string | null; solvedAt: number }[]).map((row) => ({ ...row, kind: 'solve', tags: row.tags ? JSON.parse(row.tags) : [] }));
  // The empty solve fields keep older app builds from crashing until they take the over-the-air update.
  const duelItems = (duels.results as DuelFeedRow[]).map((row) => {
    const text = duelFeedText(row);
    return { kind: 'duel', id: row.id, userId: row.winnerId ?? row.aId, solvedAt: row.finishedAt, text, name: '', username: null, platform: 'cf', problemId: `duel-${row.id}`, problemName: text, url: null, tags: [], rp: row.rating ?? 0, points: 0, live: 0 };
  });
  const assignmentItems = (await finishedAssignments(db, before, Math.floor(Date.now() / 1000))).map((a) => ({ kind: 'assignment', userId: a.userId, solvedAt: a.at, text: a.title, name: a.name, username: a.username, platform: 'cf', problemId: `assignment-${a.id}-${a.userId}`, problemName: a.title, url: null, tags: [], rp: 0, points: 0, live: 0 }));
  return c.json([...solveItems, ...duelItems, ...assignmentItems].sort((x, y) => y.solvedAt - x.solvedAt).slice(0, FEED_SIZE));
});

// A profile is looked up by id or by username; usernames always contain a letter.
export async function findUserId(db: D1Database, key: string): Promise<number | undefined> {
  return /^\d+$/.test(key) ? Number(key) : (await db.prepare('SELECT id FROM users WHERE username = ?').bind(key.toLowerCase()).first<{ id: number }>())?.id;
}

studentRoutes.get('/users/:id', async (c) => {
  const db = c.env.DB;
  const id = await findUserId(db, c.req.param('id'));
  if (!id) return c.json({ error: 'Student not found' }, 404);
  const viewer = c.get('user');
  const seesPrivate = viewer.id === id || viewer.role === 'admin';
  const now = Math.floor(Date.now() / 1000);
  const today = istDay(now);
  const profile = await db
    .prepare(
      'SELECT id, name, username, batch_year AS batchYear, kind, cf_rating AS cfRating, division_override AS divisionOverride, club_member AS clubMember, cf_rating_history AS ratingHistory FROM users WHERE id = ? AND active = 1',
    )
    .bind(id)
    .first<{ ratingHistory: string | null; cfRating: number | null; divisionOverride: number | null; clubMember: number }>();
  if (!profile) return c.json({ error: 'Student not found' }, 404);

  const tagQuery = (order: string, limit: number) =>
    db
      .prepare(
        `SELECT t.value AS tag, COUNT(*) AS count
         FROM solves s JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id, json_each(p.tags) t
         WHERE s.user_id = ? AND p.tags IS NOT NULL
         GROUP BY t.value ORDER BY count ${order}, t.value LIMIT ${limit}`,
      )
      .bind(id);
  // Days before today are final: the heatmap and the week and month sums up to today are kept until PAST_FINAL_MINUTE, under the member's own key. Today is read live.
  const dayStart = periodStart('day', now);
  const weekStart = periodStart('week', now);
  const monthStart = periodStart('month', now);
  const past = await remember(db, `profile-past:${id}:${dayStart}`, pastFinalSince(now), now, async () => {
    const [sums, days] = await db.batch<Record<string, number>>([
      db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN solved_at >= ?1 THEN points END), 0) AS weekPoints, COUNT(CASE WHEN solved_at >= ?1 AND points > 0 THEN 1 END) AS weekSolves,
                  COALESCE(SUM(CASE WHEN solved_at >= ?2 THEN points END), 0) AS monthPoints, COUNT(CASE WHEN solved_at >= ?2 AND points > 0 THEN 1 END) AS monthSolves, COUNT(*) AS totalSolves
           FROM solves WHERE user_id = ?3 AND solved_at < ?4`,
        )
        .bind(weekStart, monthStart, id, dayStart),
      db.prepare(`SELECT (solved_at + ${IST_OFFSET}) / 86400 AS day, COUNT(*) AS count FROM solves WHERE user_id = ? AND solved_at >= ? AND solved_at < ? GROUP BY day`).bind(id, now - HEATMAP_DAYS * 86400, dayStart),
    ]);
    return { sums: sums.results[0], days: days.results as { day: number; count: number }[] };
  });
  const [handles, stats, topTags, weakTags, recent, attendance] = await db.batch([
    db
      .prepare(
        `SELECT platform, handle, rating, approved_at IS NOT NULL AS approved FROM handles WHERE user_id = ?1 AND (?2 OR approved_at IS NOT NULL)`,
      )
      .bind(id, seesPrivate ? 1 : 0),
    db
      .prepare(
        `SELECT COALESCE(SUM(points), 0) AS points, COUNT(CASE WHEN points > 0 THEN 1 END) AS solves, COUNT(*) AS total,
                ${adjustmentSum('?4', '?1')} AS dayAdjust, ${adjustmentSum('?4', '?2')} AS weekAdjust, ${adjustmentSum('?4', '?3')} AS monthAdjust,
                (SELECT COUNT(*) FROM logged_problems WHERE user_id = ?4) AS loggedSolves
         FROM solves WHERE user_id = ?4 AND solved_at >= ?1`,
      )
      .bind(dayStart, weekStart, monthStart, id),
    tagQuery('DESC', TOP_TAGS),
    tagQuery('ASC', WEAK_TAGS),
    db
      .prepare(
        `SELECT s.platform, s.problem_id AS problemId, p.name AS problemName, p.url, p.tags, s.rp, s.points, s.solved_at AS solvedAt
         FROM solves s LEFT JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id
         WHERE s.user_id = ? AND s.points > 0 ORDER BY s.solved_at DESC LIMIT ${RECENT_SOLVES}`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT COUNT(*) AS total, COUNT(CASE WHEN a.status = 'present' THEN 1 END) AS present
         FROM attendance a JOIN contests c ON c.id = a.contest_id
         WHERE a.user_id = ? AND c.counts = 1 AND a.status IN ('present','absent')`,
      )
      .bind(id),
  ]);
  const live = stats.results[0] as { points: number; solves: number; total: number; dayAdjust: number; weekAdjust: number; monthAdjust: number; loggedSolves: number };
  const heatmap = live.total ? [...past.days, { day: today, count: live.total }] : past.days;
  const { ratingHistory, divisionOverride, clubMember, ...rest } = profile;
  const settings = await getSettings(db, now);
  const recentCount = (await recentCounts(db, now, Math.max(1, Math.floor(settings.inactive_solves_30d)))).get(id) ?? 0;
  return c.json({
    ...rest,
    ...standing({ cfRating: profile.cfRating, divisionOverride, clubMember, recent: recentCount }, settings.inactive_solves_30d),
    ratingHistory: JSON.parse(ratingHistory ?? '[]'),
    handles: handles.results,
    stats: {
      dayPoints: live.points + live.dayAdjust,
      daySolves: live.solves,
      weekPoints: past.sums.weekPoints + live.points + live.weekAdjust,
      weekSolves: past.sums.weekSolves + live.solves,
      monthPoints: past.sums.monthPoints + live.points + live.monthAdjust,
      monthSolves: past.sums.monthSolves + live.solves,
      totalSolves: past.sums.totalSolves + live.total,
      loggedSolves: live.loggedSolves,
    },
    streak: solveStreak(heatmap.map((d) => d.day), today),
    topTags: topTags.results,
    weakTags: weakTags.results,
    recentSolves: (recent.results as { tags: string | null }[]).map((row) => ({ ...row, tags: row.tags ? JSON.parse(row.tags) : [] })),
    heatmap,
    today,
    ...(seesPrivate ? { attendance: attendance.results[0], contests: await pastContests(db, id, now, PROFILE_CONTESTS) } : {}),
  });
});
