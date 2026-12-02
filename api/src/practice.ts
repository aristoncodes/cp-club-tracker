import { Hono } from 'hono';
import { closestTarget, GOAL_RATINGS, GOAL_TARGETS, goalLocked, goalSuggestion } from 'shared/goal';
import { divisionFor, divisionLabel, DIVISIONS, isDivision, type Division } from 'shared/divisions';
import { potdChain, potdChainBonus, POTD_PLATFORMS, POTD_RANGES, POTD_REPEAT_DAYS } from 'shared/potd';
import { IST_OFFSET, istDay, periodStart, solveStreak, weekStrip } from 'shared/time';
import { contestType, defaultKey, goalFor, goalHit, goalLabels, problemLetter, sortByIndex, suggestRaise, TRACKED_TYPES, upsolveItems, upsolveReminderDue, type ContestType } from 'shared/upsolve';
import { inExamWeek } from './admin-jobs';
import { requireUser, type AppEnv, type Bindings } from './auth';
import { forgetAll, remember } from './memo';
import { pushUsers } from './push';
import { getSettings } from './settings';

const DAY = 86400;
const UPSOLVE_ROWS = 120;
const REMINDER_WINDOW = 8 * DAY;
const POTD_STREAK_DAYS = 400;
const WEEK = 7 * DAY;
const SUGGESTION_WEEKS = 4;

export type ContestProblem = { problemId: string; name: string; rating?: number; tags?: string[]; url?: string };

const ratingAt = `COALESCE(
  (SELECT json_extract(j.value, '$.rating') FROM json_each(u.cf_rating_history) j WHERE json_extract(j.value, '$.at') < ?1 ORDER BY json_extract(j.value, '$.at') DESC LIMIT 1),
  CASE WHEN u.cf_rating_history IS NULL OR u.cf_rating_history = '[]' THEN u.cf_rating END)`;

export async function createUpsolves(
  db: D1Database,
  contest: { id: number; name: string; startAt: number },
  problems: ContestProblem[],
  altProblems: ContestProblem[],
  solved: Record<string, string[]>,
): Promise<void> {
  const type = contestType(contest.name);
  if (!type || !problems.length) return;
  const { results: members } = await db
    .prepare(
      `SELECT u.id, lower(h.handle) AS handle, ${ratingAt} AS rating, g.goal AS contestGoal, d.goal AS defaultGoal
       FROM users u JOIN handles h ON h.user_id = u.id
       LEFT JOIN upsolve_goals g ON g.user_id = u.id AND g.contest_id = ?2
       LEFT JOIN upsolve_goal_defaults d ON d.user_id = u.id AND d.contest_type = ?3
       WHERE u.active = 1 AND h.platform = 'cf' AND h.approved_at IS NOT NULL`,
    )
    .bind(contest.startAt, contest.id, defaultKey(type))
    .all<{ id: number; handle: string; rating: number | null; contestGoal: number | null; defaultGoal: number | null }>();
  const solvedByHandle = new Map(Object.entries(solved).map(([handle, names]) => [handle.toLowerCase(), names]));
  const altByName = new Map(altProblems.map((problem) => [problem.name, problem.problemId]));
  const saveProblem = db.prepare(
    `INSERT INTO problems (platform, problem_id, name, rating, tags, url) VALUES ('cf', ?, ?, ?, ?, ?)
     ON CONFLICT (platform, problem_id) DO UPDATE SET name = excluded.name, rating = COALESCE(excluded.rating, rating), tags = COALESCE(excluded.tags, tags), url = COALESCE(excluded.url, url)`,
  );
  const saveItem = db.prepare('INSERT OR IGNORE INTO upsolves (user_id, contest_id, problem_id, alt_problem_id) VALUES (?, ?, ?, ?)');
  const saveResult = db.prepare('INSERT OR IGNORE INTO upsolve_results (user_id, contest_id, goal, n, solved_in_contest) VALUES (?, ?, ?, ?, ?)');
  await db.batch([
    ...[...problems, ...altProblems].map((p) => saveProblem.bind(p.problemId, p.name, p.rating ?? null, p.tags ? JSON.stringify(p.tags) : null, p.url ?? null)),
    ...members.flatMap((member) => {
      const goal = goalFor(type, problems.length, member.rating, member.contestGoal ?? undefined, member.defaultGoal ?? undefined);
      const left = upsolveItems(problems, goal, solvedByHandle.get(member.handle) ?? []);
      return [
        saveResult.bind(member.id, contest.id, goal, problems.length, goal - left.length),
        ...left.map((p) => saveItem.bind(member.id, contest.id, p.problemId, altByName.get(p.name) ?? null)),
      ];
    }),
  ]);
}

export async function sendUpsolveReminders(env: Bindings, now: number): Promise<void> {
  const { results: contests } = await env.DB.prepare(
    `SELECT id, name, end_at AS endAt, upsolve_pushes AS pushes FROM contests
     WHERE stage = 4 AND upsolve_pushes < 2 AND end_at BETWEEN ? AND ?`,
  )
    .bind(now - REMINDER_WINDOW, now)
    .all<{ id: number; name: string; endAt: number; pushes: number }>();
  for (const contest of contests.filter((c) => upsolveReminderDue(c.endAt, c.pushes, now))) {
    await env.DB.prepare('UPDATE contests SET upsolve_pushes = upsolve_pushes + 1 WHERE id = ?').bind(contest.id).run();
    const { results } = await env.DB.prepare(
      `SELECT x.user_id AS userId, COUNT(*) AS left_count FROM upsolves x
       JOIN users u ON u.id = x.user_id
       WHERE x.contest_id = ? AND COALESCE(u.batch_year, 0) NOT IN (${inExamWeek('mute_practice', now)})
         AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = x.user_id AND s.platform = 'cf' AND s.problem_id IN (x.problem_id, x.alt_problem_id))
       GROUP BY x.user_id`,
    )
      .bind(contest.id)
      .all<{ userId: number; left_count: number }>();
    await pushUsers(
      env,
      'upsolve',
      results.map((r) => ({
        userId: r.userId,
        title: `${r.left_count} ${r.left_count === 1 ? 'upsolve' : 'upsolves'} left`,
        body: `From ${contest.name}. One today?`,
        data: { path: '/practice' },
      })),
      { preference: 'notify_practice' },
    );
  }
}

type Member = { id: number; rating: number | null; override: number | null };

// One statement per division; the only reads are D1's, so this stays well under the Worker's CPU limit.
export async function pickPotd(db: D1Database, day: number): Promise<void> {
  const { results: members } = await db
    .prepare(
      `SELECT u.id, u.cf_rating AS rating, u.division_override AS override FROM users u JOIN handles h ON h.user_id = u.id
       WHERE u.active = 1 AND h.platform = 'cf' AND h.approved_at IS NOT NULL`,
    )
    .all<Member>();
  const pick = db.prepare(
    `INSERT OR IGNORE INTO potd (day, division, platform, problem_id)
     WITH band AS MATERIALIZED (
       SELECT p.platform, p.problem_id FROM problems p
       WHERE p.platform IN (SELECT value FROM json_each(?3)) AND p.est_rating BETWEEN ?4 AND ?5 AND p.name IS NOT NULL AND p.url IS NOT NULL
       ORDER BY RANDOM())
     SELECT ?1, ?2, p.platform, p.problem_id FROM band p
     WHERE NOT EXISTS (SELECT 1 FROM solves s WHERE s.platform = p.platform AND s.problem_id = p.problem_id AND s.user_id IN (SELECT value FROM json_each(?6)))
       AND NOT EXISTS (SELECT 1 FROM cf_history h WHERE p.platform = 'cf' AND h.problem_id = p.problem_id AND h.user_id IN (SELECT value FROM json_each(?6)))
       AND NOT EXISTS (SELECT 1 FROM potd d WHERE d.platform = p.platform AND d.problem_id = p.problem_id AND d.day > ?1 - ?7)
     LIMIT 1`,
  );
  await db.batch(
    DIVISIONS.map((division) => {
      const inDivision = members.filter((member) => divisionFor(member.rating, member.override) === division).map((member) => member.id);
      return pick.bind(day, division, JSON.stringify(POTD_PLATFORMS), POTD_RANGES[division].min, POTD_RANGES[division].max, JSON.stringify(inDivision), POTD_REPEAT_DAYS);
    }),
  );
  await forgetAll(db);
}

export async function pickMissingPotd(db: D1Database, now: number): Promise<void> {
  const day = istDay(now);
  const row = await db.prepare('SELECT COUNT(*) AS n FROM potd WHERE day = ?').bind(day).first<{ n: number }>();
  if ((row?.n ?? 0) < DIVISIONS.length) await pickPotd(db, day);
}

export async function sendPotdPush(env: Bindings, now: number): Promise<void> {
  const db = env.DB;
  const day = istDay(now);
  const [members, picks] = await db.batch([
    db.prepare(
      `SELECT u.id, u.cf_rating AS rating, u.division_override AS override FROM users u JOIN handles h ON h.user_id = u.id
       WHERE u.active = 1 AND h.platform = 'cf' AND h.approved_at IS NOT NULL AND COALESCE(u.batch_year, 0) NOT IN (${inExamWeek('mute_practice', now)})`,
    ),
    db.prepare('SELECT division FROM potd WHERE day = ?').bind(day),
  ]);
  const picked = new Set((picks.results as { division: number }[]).map((p) => p.division));
  await pushUsers(
    env,
    'potd',
    (members.results as Member[]).flatMap((member) => {
      const division = divisionFor(member.rating, member.override);
      if (!picked.has(division)) return [];
      return [{ userId: member.id, title: 'Problem of the day', body: `Problem of the day is up. Your ${divisionLabel(division)} problem is waiting.`, data: { path: '/practice' } }];
    }),
    { preference: 'notify_practice' },
  );
}

// Which solves are a problem of the day in the member's unlocked chain, and whether they revealed its tags first. The extra points go into the solve's points at insert, so every leaderboard includes them without changing. Solves come oldest first, so a chain solved in order counts each step.
export async function potdSolves(
  db: D1Database,
  solves: { userId: number; platform: string; problemId: string; solvedAt: number }[],
): Promise<Map<string, { division: Division; revealed: boolean }>> {
  const found = new Map<string, { division: Division; revealed: boolean }>();
  if (!solves.length) return found;
  const days = JSON.stringify([...new Set(solves.map((solve) => istDay(solve.solvedAt)))]);
  const users = JSON.stringify([...new Set(solves.map((solve) => solve.userId))]);
  const [picks, owners, earned, reveals] = await db.batch([
    db.prepare('SELECT day, division, platform, problem_id AS problemId FROM potd WHERE day IN (SELECT value FROM json_each(?))').bind(days),
    db.prepare('SELECT id, cf_rating AS rating, division_override AS override FROM users WHERE id IN (SELECT value FROM json_each(?))').bind(users),
    db
      .prepare(
        `SELECT s.user_id AS userId, d.day, d.division FROM solves s JOIN potd d ON d.platform = s.platform AND d.problem_id = s.problem_id
         WHERE d.day IN (SELECT value FROM json_each(?1)) AND (s.solved_at + ${IST_OFFSET}) / ${DAY} = d.day AND s.potd_division IS NOT NULL AND s.user_id IN (SELECT value FROM json_each(?2))`,
      )
      .bind(days, users),
    db.prepare('SELECT user_id AS userId, day, division, revealed_at AS at FROM potd_reveals WHERE day IN (SELECT value FROM json_each(?1)) AND user_id IN (SELECT value FROM json_each(?2))').bind(days, users),
  ]);
  const pickRows = picks.results as { day: number; division: Division; platform: string; problemId: string }[];
  const divisionOf = new Map((owners.results as { id: number; rating: number | null; override: number | null }[]).map((o) => [o.id, divisionFor(o.rating, o.override)]));
  const chainDivisions = new Map<string, Division[]>();
  for (const row of earned.results as { userId: number; day: number; division: Division }[]) chainDivisions.set(`${row.userId}:${row.day}`, [...(chainDivisions.get(`${row.userId}:${row.day}`) ?? []), row.division]);
  const revealedAt = new Map((reveals.results as { userId: number; day: number; division: number; at: number }[]).map((r) => [`${r.userId}:${r.day}:${r.division}`, r.at]));
  for (const solve of solves) {
    const day = istDay(solve.solvedAt);
    const pick = pickRows.find((p) => p.day === day && p.platform === solve.platform && p.problemId === solve.problemId);
    const own = divisionOf.get(solve.userId);
    const key = `${solve.userId}:${day}`;
    if (!pick || !own || !potdChainBonus(pick.division, own, chainDivisions.get(key) ?? [])) continue;
    chainDivisions.set(key, [...(chainDivisions.get(key) ?? []), pick.division]);
    const at = revealedAt.get(`${key}:${pick.division}`);
    found.set(`${solve.userId}:${solve.platform}:${solve.problemId}`, { division: pick.division, revealed: at !== undefined && at < solve.solvedAt });
  }
  return found;
}

const RECORD_CONTESTS = 8;
const RESULT_ROWS = 40;
const MAX_GOAL = 20;
const validGoal = (goal: unknown): goal is number => Number.isInteger(goal) && (goal as number) >= 1 && (goal as number) <= MAX_GOAL;
const contestProblems = `SELECT c.id AS contestId, p.problem_id AS problemId, p.name, p.rating, p.url FROM contests c
  JOIN problems p ON p.platform = 'cf' AND p.problem_id GLOB c.external_id || '[A-Z]*'`;
type ListedProblem = { contestId: number; problemId: string; name: string; rating: number | null; url: string | null };

export const upsolveGoalRoutes = new Hono<AppEnv>();
upsolveGoalRoutes.use(requireUser);

upsolveGoalRoutes.get('/me/upsolve-goals', async (c) => {
  const user = c.get('user');
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const [saved, results, upcoming, queued] = await db.batch([
    db.prepare('SELECT contest_type AS type, goal FROM upsolve_goal_defaults WHERE user_id = ?').bind(user.id),
    db
      .prepare(
        `SELECT r.contest_id AS contestId, c.name, c.end_at AS endAt, r.goal, r.n, r.solved_in_contest AS solved
         FROM upsolve_results r JOIN contests c ON c.id = r.contest_id WHERE r.user_id = ? ORDER BY c.start_at DESC LIMIT ${RESULT_ROWS}`,
      )
      .bind(user.id),
    db.prepare(`SELECT id, name, start_at AS startAt FROM contests WHERE counts = 1 AND kind = 'round' AND end_at > ? AND platform IN ('cf', 'cc') ORDER BY start_at LIMIT 10`).bind(now),
    db
      .prepare(
        `SELECT x.contest_id AS contestId,
                SUM(NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = x.user_id AND s.platform = 'cf' AND s.problem_id IN (x.problem_id, x.alt_problem_id))) AS remaining
         FROM upsolves x WHERE x.user_id = ? GROUP BY x.contest_id`,
      )
      .bind(user.id),
  ]);
  const defaults = new Map((saved.results as { type: ContestType; goal: number }[]).map((row) => [row.type, row.goal]));
  const rows = results.results as { contestId: number; name: string; endAt: number; goal: number; n: number; solved: number }[];
  const nextContest = (upcoming.results as { id: number; name: string; startAt: number }[]).find((contest) => contestType(contest.name));
  const shown = rows.slice(0, RECORD_CONTESTS);
  const ids = [...shown.map((row) => row.contestId), ...(nextContest ? [nextContest.id] : [])];
  const [lists, nextGoal, added] = await db.batch([
    db.prepare(`${contestProblems} WHERE c.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)),
    db.prepare('SELECT goal FROM upsolve_goals WHERE user_id = ? AND contest_id = ?').bind(user.id, nextContest?.id ?? 0),
    db.prepare('SELECT problem_id AS problemId FROM upsolves WHERE user_id = ? AND added = 1').bind(user.id),
  ]);
  const addedIds = new Set((added.results as { problemId: string }[]).map((row) => row.problemId));
  const problemsOf = (contestId: number) => sortByIndex((lists.results as ListedProblem[]).filter((p) => p.contestId === contestId));
  const labelsOf = (name: string, contestId: number) => goalLabels(contestType(name)!, problemsOf(contestId).map((p) => p.problemId));
  const labelOf = (type: ContestType) => TRACKED_TYPES.find((t) => t.type === defaultKey(type))!.label;
  const queueLeft = new Map((queued.results as { contestId: number; remaining: number }[]).map((row) => [row.contestId, row.remaining]));

  const next = nextContest && {
    contestId: nextContest.id,
    name: nextContest.name,
    startAt: nextContest.startAt,
    type: labelOf(contestType(nextContest.name)!),
    locked: nextContest.startAt <= now,
    labels: labelsOf(nextContest.name, nextContest.id),
    goal: (nextGoal.results[0] as { goal: number } | undefined)?.goal ?? null,
    defaultGoal: goalFor(contestType(nextContest.name)!, labelsOf(nextContest.name, nextContest.id).length, user.cfRating, undefined, defaults.get(defaultKey(contestType(nextContest.name)!))),
  };
  const contests = shown.map((row) => ({
    contestId: row.contestId,
    name: row.name,
    endAt: row.endAt,
    goal: row.goal,
    goalLabel: labelsOf(row.name, row.contestId)[row.goal - 1] ?? String(row.goal),
    solved: row.solved,
    status: goalHit(row.goal, row.solved) ? 'hit' : queueLeft.get(row.contestId) === 0 ? 'cleared' : 'missed',
    past: problemsOf(row.contestId).slice(row.goal).filter((p) => !addedIds.has(p.problemId)).map((p) => ({ problemId: p.problemId, name: p.name, rating: p.rating, url: p.url, label: problemLetter(p.problemId) })),
  }));

  let suggestion = null;
  for (const { type } of TRACKED_TYPES) {
    const own = rows.filter((row) => defaultKey(contestType(row.name)!) === type);
    const goal = own.length ? suggestRaise(own.map((r) => ({ goal: r.goal, solvedInContest: r.solved })), own[0].n) : null;
    if (goal === null) continue;
    const labels = labelsOf(own[0].name, own[0].contestId);
    suggestion = { type: labelOf(type), from: labels[goal - 2] ?? String(goal - 1), to: labels[goal - 1] ?? String(goal), goal };
    break;
  }

  return c.json({
    next,
    contests,
    record: shown.map((row) => ({ contestId: row.contestId, name: row.name, hit: goalHit(row.goal, row.solved) })),
    suggestion,
    defaults: TRACKED_TYPES.map(({ type, label }) => {
      const options = goalLabels(type);
      return { type, label, options, goal: defaults.get(type) ?? null, suggested: goalFor(type, options.length, user.cfRating) };
    }),
  });
});

upsolveGoalRoutes.put('/me/upsolve-goals', async (c) => {
  const { type, goal } = await c.req.json<{ type?: string; goal?: number | null }>();
  if (!TRACKED_TYPES.some((t) => t.type === type) || (goal !== null && !validGoal(goal))) return c.json({ error: 'Choose a contest type and a goal' }, 400);
  const userId = c.get('user').id;
  await (goal === null
    ? c.env.DB.prepare('DELETE FROM upsolve_goal_defaults WHERE user_id = ? AND contest_type = ?').bind(userId, type)
    : c.env.DB.prepare(
        `INSERT INTO upsolve_goal_defaults (user_id, contest_type, goal) VALUES (?, ?, ?)
         ON CONFLICT (user_id, contest_type) DO UPDATE SET goal = excluded.goal`,
      ).bind(userId, type, goal)
  ).run();
  return c.json({ ok: true });
});

upsolveGoalRoutes.put('/contests/:id/upsolve-goal', async (c) => {
  const { goal } = await c.req.json<{ goal?: number }>();
  if (!validGoal(goal)) return c.json({ error: 'Choose a goal' }, 400);
  const contest = await c.env.DB.prepare('SELECT id, name, start_at AS startAt FROM contests WHERE id = ? AND counts = 1').bind(c.req.param('id')).first<{ id: number; name: string; startAt: number }>();
  if (!contest || !contestType(contest.name)) return c.json({ error: 'This contest has no upsolve goal' }, 404);
  const now = Math.floor(Date.now() / 1000);
  if (contest.startAt <= now) return c.json({ error: 'This contest has started, so its goal is locked.' }, 409);
  await c.env.DB.prepare(
    `INSERT INTO upsolve_goals (user_id, contest_id, goal, set_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, contest_id) DO UPDATE SET goal = excluded.goal, set_at = excluded.set_at`,
  )
    .bind(c.get('user').id, contest.id, goal, now)
    .run();
  return c.json({ ok: true });
});

export const practiceRoutes = new Hono<AppEnv>();
practiceRoutes.use(requireUser);

practiceRoutes.get('/goal', async (c) => {
  const userId = c.get('user').id;
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const week = periodStart('week', now);
  const goal = await db.prepare('SELECT target, min_rating AS minRating FROM goals WHERE user_id = ? AND week_start = ?').bind(userId, week).first<{ target: number; minRating: number }>();
  const [progress, averages] = await db.batch<Record<string, number>>([
    db.prepare('SELECT COUNT(*) AS n FROM solves WHERE user_id = ? AND solved_at >= ? AND points > 0 AND rp >= ?').bind(userId, week, goal?.minRating ?? 0),
    db
      .prepare(`SELECT ${GOAL_RATINGS.map((rating) => `COUNT(CASE WHEN rp >= ${rating} THEN 1 END) AS r${rating}`).join(', ')} FROM solves WHERE user_id = ? AND solved_at >= ? AND solved_at < ? AND points > 0`)
      .bind(userId, week - SUGGESTION_WEEKS * WEEK, week),
  ]);
  const suggestions = Object.fromEntries(GOAL_RATINGS.map((rating) => [rating, closestTarget(goalSuggestion(averages.results[0][`r${rating}`] / SUGGESTION_WEEKS))]));
  return c.json({ goal, done: goal ? progress.results[0].n : 0, locked: goalLocked(now), suggestions });
});

practiceRoutes.put('/goal', async (c) => {
  const { target, minRating } = await c.req.json<{ target?: number; minRating?: number }>();
  if (!GOAL_TARGETS.includes(target ?? 0) || !GOAL_RATINGS.includes(minRating ?? 0)) return c.json({ error: 'Choose a count and a rating' }, 400);
  const now = Math.floor(Date.now() / 1000);
  if (goalLocked(now)) return c.json({ error: 'Goals lock on Thursday. Set a new one on Monday.' }, 409);
  await c.env.DB.prepare(
    `INSERT INTO goals (user_id, week_start, target, min_rating) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, week_start) DO UPDATE SET target = excluded.target, min_rating = excluded.min_rating`,
  )
    .bind(c.get('user').id, periodStart('week', now), target, minRating)
    .run();
  return c.json({ ok: true });
});

practiceRoutes.get('/upsolves', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT x.contest_id AS contestId, c.name AS contestName, c.end_at AS endAt, x.problem_id AS problemId, p.name, p.rating, p.url, x.added,
            EXISTS (SELECT 1 FROM solves s WHERE s.user_id = x.user_id AND s.platform = 'cf' AND s.problem_id IN (x.problem_id, x.alt_problem_id)) AS done
     FROM upsolves x JOIN contests c ON c.id = x.contest_id
     LEFT JOIN problems p ON p.platform = 'cf' AND p.problem_id = x.problem_id
     WHERE x.user_id = ? ORDER BY c.start_at DESC, x.problem_id LIMIT ${UPSOLVE_ROWS}`,
  )
    .bind(c.get('user').id)
    .all();
  return c.json(results);
});

// A member sees one problem at a time: their division's, then each division up once the one before is solved.
practiceRoutes.get('/potd', async (c) => {
  const user = c.get('user');
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const day = istDay(now);
  const handle = await db.prepare(`SELECT 1 FROM handles WHERE user_id = ? AND platform = 'cf' AND approved_at IS NOT NULL`).bind(user.id).first();
  if (!handle) return c.json({ problem: null, reason: 'needsHandle' });
  const division = divisionFor(user.cfRating, user.divisionOverride);
  const dayStart = day * DAY - IST_OFFSET;
  // The day's picks are the same for everyone and change only when pickPotd runs, which clears them (memo.ts).
  const picks = await remember(db, `potd:${day}`, 0, now, async () =>
    (
      await db
        .prepare(
          `SELECT d.division, p.platform, p.problem_id AS problemId, p.name, p.est_rating AS rating, p.url, p.tags FROM potd d
           JOIN problems p ON p.platform = d.platform AND p.problem_id = d.problem_id WHERE d.day = ?`,
        )
        .bind(day)
        .all()
    ).results,
  );
  const [solved, reveals, bonusDays] = await db.batch([
    db
      .prepare(
        `SELECT s.platform, s.problem_id AS problemId, s.solved_at AS solvedAt FROM solves s
         JOIN potd d ON d.platform = s.platform AND d.problem_id = s.problem_id AND d.day = ?1 WHERE s.user_id = ?2 AND s.solved_at >= ?3`,
      )
      .bind(day, user.id, dayStart),
    db.prepare('SELECT division, revealed_at AS at FROM potd_reveals WHERE user_id = ? AND day = ?').bind(user.id, day),
    db
      .prepare(`SELECT (solved_at + ${IST_OFFSET}) / ${DAY} AS day, 1 AS count FROM solves WHERE user_id = ? AND potd_division IS NOT NULL AND solved_at >= ? GROUP BY day`)
      .bind(user.id, now - POTD_STREAK_DAYS * DAY),
  ]);
  type Pick = { division: Division; platform: string; problemId: string; name: string; rating: number; url: string; tags: string | null };
  const byDivision = new Map((picks as Pick[]).map((pick) => [pick.division, pick]));
  const solvedAt = (pick: Pick) => (solved.results as { platform: string; problemId: string; solvedAt: number }[]).find((s) => s.platform === pick.platform && s.problemId === pick.problemId)?.solvedAt ?? null;
  const steps: (Pick & { solvedAt: number | null })[] = [];
  for (const step of potdChain(division)) {
    const pick = byDivision.get(step);
    if (!pick) break;
    steps.push({ ...pick, solvedAt: solvedAt(pick) });
  }
  if (!steps.length) return c.json({ problem: null, reason: 'notPicked' });
  const current = steps.find((step) => step.solvedAt === null) ?? steps[steps.length - 1];

  const { results: members } = await db
    .prepare(
      `SELECT u.id AS userId, u.name, u.username, u.cf_rating AS rating, u.division_override AS override, s.solved_at AS solvedAt
       FROM users u JOIN handles h ON h.user_id = u.id AND h.platform = 'cf' AND h.approved_at IS NOT NULL
       LEFT JOIN solves s ON s.user_id = u.id AND s.platform = ?1 AND s.problem_id = ?2 AND s.solved_at >= ?3
       WHERE u.active = 1 ORDER BY s.solved_at IS NULL, s.solved_at, u.name`,
    )
    .bind(current.platform, current.problemId, dayStart)
    .all<{ userId: number; name: string; username: string | null; rating: number | null; override: number | null; solvedAt: number | null }>();
  const peers = members.filter((m) => divisionFor(m.rating, m.override) === division);
  const revealedAt = (reveals.results as { division: number; at: number }[]).find((r) => r.division === current.division)?.at ?? null;
  const counts = bonusDays.results as { day: number; count: number }[];
  const revealedFirst = revealedAt !== null && (current.solvedAt === null || revealedAt < current.solvedAt);
  const settings = await getSettings(db, now);
  return c.json({
    day,
    division,
    currentDivision: current.division,
    multiplier: settings.potd_multiplier,
    multiplierRevealed: settings.potd_multiplier_revealed,
    problem: { platform: current.platform, problemId: current.problemId, name: current.name, rating: current.rating, url: current.url, tags: revealedAt !== null || current.solvedAt !== null ? JSON.parse(current.tags ?? '[]') : null },
    solvedBefore: steps.slice(0, steps.indexOf(current)).map((step) => step.division),
    revealed: revealedFirst,
    multiplied: revealedFirst ? settings.potd_multiplier_revealed : settings.potd_multiplier,
    solvedAt: current.solvedAt,
    solvedCount: peers.filter((m) => m.solvedAt !== null).length,
    divisionCount: peers.length,
    nextAt: dayStart + DAY,
    streak: solveStreak(counts.map((d) => d.day), day),
    strip: weekStrip(counts, day),
    members: peers.map(({ userId, name, username, solvedAt: at }) => ({ userId, name, username, solvedAt: at })),
  });
});

// A reveal is for one division's problem, and only one the member can reach.
practiceRoutes.post('/potd/reveal', async (c) => {
  const user = c.get('user');
  const { division } = await c.req.json<{ division?: number }>();
  if (!isDivision(division) || !potdChain(divisionFor(user.cfRating, user.divisionOverride)).includes(division)) return c.json({ error: 'That problem is not in your chain' }, 400);
  await c.env.DB.prepare('INSERT OR IGNORE INTO potd_reveals (user_id, day, division, revealed_at) VALUES (?, ?, ?, unixepoch())')
    .bind(user.id, istDay(Math.floor(Date.now() / 1000)), division)
    .run();
  return c.json({ ok: true });
});

practiceRoutes.post('/upsolves/:contestId/:problemId/add', async (c) => {
  const userId = c.get('user').id;
  const contestId = Number(c.req.param('contestId'));
  const problemId = c.req.param('problemId');
  const [result, list] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT goal FROM upsolve_results WHERE user_id = ? AND contest_id = ?').bind(userId, contestId),
    c.env.DB.prepare(`${contestProblems} WHERE c.id = ?`).bind(contestId),
  ]);
  const goal = (result.results[0] as { goal: number } | undefined)?.goal;
  const problem = goal === undefined ? undefined : sortByIndex(list.results as ListedProblem[]).slice(goal).find((p) => p.problemId === problemId);
  if (!problem) return c.json({ error: 'That problem is not past your goal' }, 400);
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO upsolves (user_id, contest_id, problem_id, alt_problem_id, added)
     VALUES (?1, ?2, ?3, (SELECT p.problem_id FROM contests c JOIN problems p ON p.platform = 'cf' AND p.name = ?4 AND p.problem_id GLOB c.alt_external_id || '[A-Z]*' WHERE c.id = ?2), 1)`,
  )
    .bind(userId, contestId, problemId, problem.name)
    .run();
  return c.json({ ok: true });
});
