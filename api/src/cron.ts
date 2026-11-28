import { SETTING_DEFAULTS, type Settings } from 'shared/settings';
import { IST_OFFSET, formatIST, istDay } from 'shared/time';
import { sendDueAnnouncements } from './announcements';
import { assignmentSyncDue, sendAssignmentReminders, sendNewAssignmentPushes } from './assignments';
import { inExamWeek, isNightlyJobMinute, istMinute, runAdminJobs } from './admin-jobs';
import { sweepBadges } from './badges';
import { refreshRatings, runCfQueue } from './cf-queue';
import type { Bindings } from './auth';
import { duelHousekeeping } from './duels';
import { mealAt, mealPush, type Meal } from './meal-pushes';
import { pickMissingPotd, pickPotd, sendPotdPush, sendUpsolveReminders } from './practice';
import { drainPushQueue, pushUsers } from './push';
import { sendRecapPush } from './recap';
import { checkRivals } from './rivals';
import { finishVirtual } from './virtuals';
import { createAttendanceRows, finishContest, trackedMember } from './records';
import { getSettings } from './settings';

const REMINDER_LEAD = 3600;
const RSVP_LEAD = 420;
const RSVP_PUSH_LEAD = 300;
const VERIFY_DELAY = 1200;
// Free plan: 50 subrequests per run. Workflow dispatches, contest verifies and the rating refresh above take at most this many.
const SUBREQUEST_LIMIT = 50;
const OTHER_SUBREQUESTS = 8;
const HOUR = 3600;
const REDISPATCH_FOR = 86400;
const CRON_TICK = 60;
const RATING_REFRESH_SECOND_OF_DAY = 18.5 * HOUR;
const SOLVE_JOB_SECONDS = 5 * 60;
const CONTEST_JOB_SECONDS = 6 * HOUR;
const HEALTH_JOB_SECOND_OF_DAY = 0.5 * HOUR;
const PROBLEMSET_JOB_SECOND_OF_DAY = 16.5 * HOUR;
// 03:40 IST, after the badge sweep's 03:00-03:29 slices, so the job's dispatch is not in a heavy minute.
const JUDGES_JOB_SECOND_OF_DAY = 22 * HOUR + 10 * 60;
const DAY = 86400;
const CRON_RUNS_KEPT_MINUTES = 2 * 1440;
const SUNDAY = 6; // Days after Monday.

type ContestRow = {
  id: number;
  platform: string;
  external_id: string;
  alt_external_id: string | null;
  name: string;
  url: string;
  start_at: number;
  end_at: number;
  counts: number;
  stage: number;
  kind?: string;
  source?: string;
};

export function contestAction(contest: ContestRow, now: number): 'reminder' | 'rsvp' | 'catchup' | 'verify' | null {
  if ((!contest.counts && contest.kind !== 'virtual') || contest.stage >= 4) return null;
  const sinceVerify = now - (contest.end_at + VERIFY_DELAY);
  if (contest.stage === 3) {
    const retry = sinceVerify >= HOUR && sinceVerify <= REDISPATCH_FOR && sinceVerify % HOUR < CRON_TICK;
    return retry ? 'verify' : null;
  }
  if (sinceVerify >= 0) return 'verify';
  if (contest.stage === 2) return null;
  if (now >= contest.start_at) return 'catchup';
  if (now >= contest.start_at - RSVP_LEAD) return 'rsvp';
  if (contest.stage === 0 && now >= contest.start_at - REMINDER_LEAD) return 'reminder';
  return null;
}

function isDailyTick(now: number, secondOfDay: number): boolean {
  const second = now % DAY;
  return second >= secondOfDay && second < secondOfDay + CRON_TICK;
}

export const isRatingRefreshTick = (now: number) => isDailyTick(now, RATING_REFRESH_SECOND_OF_DAY);
export const isHealthJobTick = (now: number) => isDailyTick(now, HEALTH_JOB_SECOND_OF_DAY);
export const isStreakReminderTick = (now: number, minute: number = SETTING_DEFAULTS.streak_push_minute) => istMinute(now) === minute;
export const isRecapTick = (now: number, minute: number = SETTING_DEFAULTS.recap_push_minute) => istMinute(now) === minute && (istDay(now) + 3) % 7 === SUNDAY;
export const isPotdPushTick = (now: number, minute: number = SETTING_DEFAULTS.potd_push_minute) => istMinute(now) === minute;
export const isJudgesJobTick = (now: number) => isDailyTick(now, JUDGES_JOB_SECOND_OF_DAY);
export const isProblemsetJobTick = (now: number) => isDailyTick(now, PROBLEMSET_JOB_SECOND_OF_DAY);
export const isSolveJobTick = (now: number) => now % SOLVE_JOB_SECONDS < CRON_TICK;
export const isContestJobTick = (now: number) => now % CONTEST_JOB_SECONDS < CRON_TICK;

async function participantIds(db: D1Database, platform: string, now: number): Promise<number[]> {
  const { results } = await db
    .prepare(
      `SELECT u.id FROM users u
       WHERE ${trackedMember('u', now)} AND COALESCE(u.batch_year, 0) NOT IN (${inExamWeek('excuse', now)})
         AND (?1 = 'other' OR EXISTS (SELECT 1 FROM handles h WHERE h.user_id = u.id AND h.platform = ?1 AND h.approved_at IS NOT NULL))`,
    )
    .bind(platform)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

function setStage(db: D1Database, contest: ContestRow, stage: number): Promise<D1Result> {
  return db.prepare('UPDATE contests SET stage = ? WHERE id = ?').bind(stage, contest.id).run();
}

export async function dispatchWorkflow(env: Bindings, workflow: string, inputs: Record<string, string> = {}): Promise<void> {
  const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'User-Agent': 'cp-club-tracker',
    },
    body: JSON.stringify({ ref: 'main', inputs }),
  });
  if (!response.ok) throw new Error(`GitHub dispatch returned ${response.status}: ${await response.text()}`);
}

async function advanceContest(env: Bindings, contest: ContestRow, now: number): Promise<void> {
  const db = env.DB;
  const action = contestAction(contest, now);
  if (!action) return;

  if (action === 'verify' && contest.kind === 'virtual') {
    await finishVirtual(env, contest);
    return;
  }

  if (action === 'verify' && contest.source === 'other') {
    await finishContest(env, contest, []);
    return;
  }

  if (action === 'verify' && contest.source === 'offline') {
    const { results } = await db
      .prepare('SELECT k.user_id AS id FROM session_checkins k JOIN sessions s ON s.id = k.session_id WHERE s.contest_id = ?')
      .bind(contest.id)
      .all<{ id: number }>();
    await finishContest(env, contest, [], results.map((row) => row.id));
    return;
  }

  if (action === 'verify') {
    await dispatchWorkflow(env, 'participation.yml', {
      platform: contest.platform,
      contest: contest.external_id,
      alt: contest.alt_external_id ?? '',
      start: String(contest.start_at),
      end: String(contest.end_at),
    });
    await setStage(db, contest, 3);
    return;
  }

  if (action === 'reminder') {
    const startsAt = formatIST(contest.start_at).split(' · ')[1];
    const ids = await participantIds(db, contest.platform, now);
    await pushUsers(env, `reminder_${contest.id}`, ids.map((userId) => ({ userId, body: `${contest.name} starts at ${startsAt} — in 1 hour.`, data: { url: contest.url } })), { preference: 'notify_hour' });
    await setStage(db, contest, 1);
    return;
  }

  await createAttendanceRows(db, contest).run();
  if (action === 'rsvp') {
    const ids = await participantIds(db, contest.platform, now);
    const messages = ids.map((userId) => ({ userId, body: `${contest.name} starts in 5 min. Giving it?`, categoryId: 'rsvp', data: { contestId: contest.id } }));
    // Web gets it now (T-7) because web pushes can lag; phones wait for T-5.
    await pushUsers(env, `rsvp_${contest.id}`, messages, { preference: 'notify_rsvp', notBefore: contest.start_at - RSVP_PUSH_LEAD, webNotBefore: now });
  }
  await setStage(db, contest, 2);
}

// A solve on an IST day, written as a range so the solves index can be used.
const dayStart = (day: number) => day * DAY - IST_OFFSET;
const onDay = (start: string) => `s.solved_at >= ${start} AND s.solved_at < ${start} + ${DAY}`;

export function streakReminderQuery(db: D1Database, now: number): D1PreparedStatement {
  const today = istDay(now);
  return db
    .prepare(
      `SELECT u.id FROM users u
       WHERE u.active = 1 AND u.notify_streak = 1
         AND EXISTS (SELECT 1 FROM solves s WHERE s.user_id = u.id AND ${onDay('?1')})
         AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = u.id AND ${onDay('?2')})`,
    )
    .bind(dayStart(today - 1), dayStart(today));
}

async function sendStreakReminders(env: Bindings, now: number): Promise<void> {
  const { results } = await streakReminderQuery(env.DB, now).all<{ id: number }>();
  await pushUsers(env, 'streak', results.map((r) => ({ userId: r.id, body: 'One problem today keeps your streak alive.', data: { screen: 'home' } })), { preference: 'notify_streak' });
}

export function mealRecipientsQuery(db: D1Database, now: number): D1PreparedStatement {
  return db
    .prepare(
      `SELECT u.id, EXISTS (SELECT 1 FROM solves s WHERE s.user_id = u.id AND ${onDay('?1')}) AS solvedToday
       FROM users u
       WHERE u.active = 1 AND u.notify_meals = 1`,
    )
    .bind(dayStart(istDay(now)));
}

// The 9 PM streak reminder and Sunday's recap replace dinner's line for the people they go to, so nobody gets both.
async function sendMealPushes(env: Bindings, meal: Meal, now: number, settings: Settings): Promise<void> {
  const today = istDay(now);
  const { results } = await mealRecipientsQuery(env.DB, now).all<{ id: number; solvedToday: number }>();
  const peers = await env.DB.prepare(`SELECT COUNT(DISTINCT s.user_id) AS n FROM solves s JOIN users u ON u.id = s.user_id WHERE u.active = 1 AND ${onDay('?1')}`)
    .bind(dayStart(today))
    .first<{ n: number }>();
  const streak = isStreakReminderTick(now, settings.streak_push_minute) ? (await streakReminderQuery(env.DB, now).all<{ id: number }>()).results.map((r) => r.id) : [];
  if (isRecapTick(now, settings.recap_push_minute)) {
    const recap = await env.DB.prepare('SELECT id FROM users WHERE active = 1 AND notify_recap = 1').all<{ id: number }>();
    streak.push(...recap.results.map((r) => r.id));
  }
  await pushUsers(
    env,
    'meal',
    results.filter((r) => !streak.includes(r.id)).map((r) => ({ userId: r.id, ...mealPush(meal, today, !!r.solvedToday, peers?.n ?? 0), data: { screen: 'home' } })),
    { preference: 'notify_meals' },
  );
}

async function sendMandatoryReminders(env: Bindings, settings: Settings, now: number): Promise<void> {
  const claimed = await env.DB.prepare(
    `UPDATE contests SET mandatory_reminded = 1 WHERE mandatory = 1 AND mandatory_reminded = 0 AND counts = 1 AND start_at > ?1 AND start_at <= ?1 + ?2 * 3600
     RETURNING id, platform, name, url, start_at AS startAt`,
  )
    .bind(now, settings.mandatory_reminder_hours)
    .all<{ id: number; platform: string; name: string; url: string; startAt: number }>();
  for (const contest of claimed.results) {
    const ids = await participantIds(env.DB, contest.platform, now);
    const at = formatIST(contest.startAt).split(' · ')[1];
    await pushUsers(env, `mandatory_${contest.id}`, ids.map((userId) => ({ userId, body: `Must attend: ${contest.name} starts at ${at}`, data: { url: contest.url } })), { preference: 'notify_hour' });
  }
}

async function attempt(label: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (err) {
    console.error(`Cron failed: ${label}:`, err);
  }
}

export async function runCron(env: Bindings, now: number): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT id, platform, external_id, alt_external_id, name, url, start_at, end_at, counts, stage, kind, source
     FROM contests WHERE (counts = 1 OR kind = 'virtual') AND stage < 4 AND start_at <= ?`,
  )
    .bind(now + REMINDER_LEAD)
    .all<ContestRow>();
  for (const contest of results) {
    await attempt(`contest ${contest.id}`, () => advanceContest(env, contest, now));
  }
  const settings = await getSettings(env.DB, now);
  await attempt('mandatory reminders', () => sendMandatoryReminders(env, settings, now));
  await attempt('admin jobs', () => runAdminJobs(env, now));
  await attempt('duel housekeeping', () => duelHousekeeping(env, now));
  await attempt('badge sweep', () => sweepBadges(env, now));
  await attempt('announcements', () => sendDueAnnouncements(env, now));
  if (isRecapTick(now, settings.recap_push_minute)) await attempt('recap', () => sendRecapPush(env));
  if (isStreakReminderTick(now, settings.streak_push_minute)) await attempt('streak reminder', () => sendStreakReminders(env, now));
  const meal = mealAt(now);
  if (meal) await attempt('meal push', () => sendMealPushes(env, meal, now, settings));
  if (isSolveJobTick(now)) {
    await attempt('solve job', () => dispatchWorkflow(env, 'sync-solves.yml'));
    await attempt('rivals', () => checkRivals(env, now));
    await attempt('upsolve reminders', () => sendUpsolveReminders(env, now));
    await attempt('missing problem of the day', () => pickMissingPotd(env.DB, now));
  }
  if (isPotdPushTick(now, settings.potd_push_minute)) await attempt('problem of the day push', () => sendPotdPush(env, now));
  await attempt('new assignment pushes', () => sendNewAssignmentPushes(env, now, settings));
  await attempt('assignment reminders', () => sendAssignmentReminders(env, now, settings));
  await attempt('assignment sync job', async () => {
    if (await assignmentSyncDue(env.DB, now, settings)) await dispatchWorkflow(env, 'sync-cpladder.yml');
  });
  if (isProblemsetJobTick(now)) await attempt('problemset job', () => dispatchWorkflow(env, 'sync-problemset.yml'));
  if (isJudgesJobTick(now)) await attempt('daily judges job', () => dispatchWorkflow(env, 'daily-judges.yml'));
  if (isContestJobTick(now)) await attempt('contest job', () => dispatchWorkflow(env, 'sync-contests.yml'));
  if (isHealthJobTick(now)) await attempt('health job', () => dispatchWorkflow(env, 'health.yml'));
  if (isRatingRefreshTick(now)) {
    await attempt('rating refresh', () => refreshRatings(env));
    await attempt('problem of the day', () => pickPotd(env.DB, istDay(now)));
  }
  let pushCalls = 0;
  await attempt('push queue', async () => {
    pushCalls = await drainPushQueue(env);
  });
  // The nightly admin jobs get these minutes to themselves, so the two costs don't add up. Solve sync catches up next minute.
  // Last, because it runs for most of a minute and shouldn't delay anything above.
  if (!isNightlyJobMinute(now)) await attempt('codeforces queue', () => runCfQueue(env, now, SUBREQUEST_LIMIT - OTHER_SUBREQUESTS - pushCalls));
  // The very last step: a run killed for CPU never gets here, and health reads the gap.
  const minute = Math.floor(now / 60);
  await attempt('cron run record', async () => {
    await env.DB.batch([
      env.DB.prepare('INSERT OR REPLACE INTO cron_runs (minute, finished_at) VALUES (?, ?)').bind(minute, now),
      env.DB.prepare('DELETE FROM cron_runs WHERE minute < ?').bind(minute - CRON_RUNS_KEPT_MINUTES),
    ]);
  });
}
