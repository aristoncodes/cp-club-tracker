import { Hono, type Context } from 'hono';
import type { Confidence, LearnTopics } from 'shared/learn';
import { benchmarkFor, biggestGaps, buildWeek, freeDay, gapRows, nextTarget, pickProblems, PER_DAY, RANKS, readyTopics, strongest, type Candidate, type PlanKind } from 'shared/plan';
import type { Settings } from 'shared/settings';
import { periodStart } from 'shared/time';
import { contestType, defaultKey, goalFor, goalLabels, type ContestType } from 'shared/upsolve';
import type { AppEnv, User } from './auth';
import { loadGroups } from './coach';
import { topicProgress } from './learn';
import { getSettings } from './settings';

const DAY = 86400;
const CANDIDATES_PER_TOPIC = 12;
const WARMUPS_KEPT = 10;
const CARRIED_FIRST = 1000;

export const planRoutes = new Hono<AppEnv>();

// Topics and their categories are static JSON on the website, so every call reads them through the edge cache (about 100 KB to parse).
async function loadTopics(c: Context<AppEnv>): Promise<LearnTopics | null> {
  const response = await fetch(`${c.env.WEB_ORIGIN}/learn/topics.json`, { cf: { cacheTtl: 3600, cacheEverything: true } });
  return response.ok ? ((await response.json()) as LearnTopics) : null;
}
const NO_CONTENT = { error: 'Learn content is not loaded yet' };

// ?1 is a JSON object of topic id to category. Looking a category up in it costs no rows; joining the pairs as a table rereads them for every solve.
const CATEGORY = `json_extract(?1, '$."' || pt.topic_id || '"')`;
// The first time each member's Codeforces rating reached ?2 (cf_rating_history is JSON: at, rating, contestId, delta).
const REACHED = `reached(user_id, at) AS (
  SELECT u.id, (SELECT MIN(json_extract(j.value, '$.at')) FROM json_each(u.cf_rating_history) j WHERE json_extract(j.value, '$.rating') >= ?2)
  FROM users u WHERE u.active = 1 AND u.cf_rating_history IS NOT NULL)`;
const TOPIC_JOIN = `JOIN problem_topics pt ON pt.platform = s.platform AND pt.problem_id = s.problem_id`;

type Counted = { category: string; n: number };

type Benchmark = ReturnType<typeof benchmarkFor>;

// The club's median of the "you" count at the moment each member first reached the target. The same for everyone, so a plan build saves it per target and views reuse it for a day.
// It runs only once enough members have reached the target.
async function clubBenchmark(db: D1Database, target: number, categories: string[], pairs: string, settings: Settings, now: number, building: boolean): Promise<Benchmark> {
  // A build works it out fresh and saves it; a view reuses today's copy and, without one, works it out but never writes.
  const saved = building ? null : await db.prepare('SELECT benchmark FROM plan_benchmarks WHERE target = ? AND built_at > ?').bind(target, now - DAY).first<{ benchmark: string }>();
  if (saved) return JSON.parse(saved.benchmark) as Benchmark;
  const floor = target - settings.plan_you_below;
  const { results: reached } = await db.prepare(`WITH ${REACHED.replace('?2', '?1')} SELECT user_id AS userId FROM reached WHERE at IS NOT NULL`).bind(target).all<{ userId: number }>();
  const counts = new Map(reached.map((r) => [r.userId, {} as Record<string, number>]));
  if (reached.length >= settings.plan_min_members) {
    const { results } = await db
      .prepare(
        `WITH ${REACHED}
         SELECT s.user_id AS userId, ${CATEGORY} AS category, COUNT(DISTINCT s.platform || ':' || s.problem_id) AS n
         FROM reached r JOIN solves s ON s.user_id = r.user_id AND s.solved_at <= r.at AND s.points > 0 AND s.rp >= ?3 ${TOPIC_JOIN}
         WHERE r.at IS NOT NULL AND category IS NOT NULL GROUP BY s.user_id, category`,
      )
      .bind(pairs, target, floor)
      .all<Counted & { userId: number }>();
    for (const r of results) if (counts.has(r.userId)) counts.get(r.userId)![r.category] = r.n;
  }
  const benchmark = benchmarkFor([...counts.values()], categories, target, settings.plan_min_members);
  if (building) await db.prepare('INSERT INTO plan_benchmarks (target, built_at, benchmark) VALUES (?1, ?2, ?3) ON CONFLICT (target) DO UPDATE SET built_at = ?2, benchmark = ?3').bind(target, now, JSON.stringify(benchmark)).run();
  return benchmark;
}

// Your scored solves rated at least target - the "you" window, per category, against the club's benchmark.
async function gaps(db: D1Database, userId: number, target: number, topics: LearnTopics, settings: Settings, now: number, building = false) {
  const categories = topics.categories.map((c) => c.id);
  const pairs = JSON.stringify(Object.fromEntries(topics.topics.map((t) => [t.id, t.category])));
  const [{ results: mine }, benchmark] = await Promise.all([
    db
      .prepare(`SELECT ${CATEGORY} AS category, COUNT(DISTINCT s.platform || ':' || s.problem_id) AS n FROM solves s ${TOPIC_JOIN} WHERE s.user_id = ?2 AND s.points > 0 AND s.rp >= ?3 AND category IS NOT NULL GROUP BY category`)
      .bind(pairs, userId, target - settings.plan_you_below)
      .all<Counted>(),
    clubBenchmark(db, target, categories, pairs, settings, now, building),
  ]);
  const you = Object.fromEntries(mine.map((r) => [r.category, r.n]));
  const rows = gapRows(categories, you, benchmark.values, settings.plan_pink_percent, settings.plan_sun_percent);
  return { rows, members: benchmark.members, fallback: benchmark.fallback, strongest: strongest(rows).map((r) => r.category) };
}

type Chosen = { target: number; perDay: number; restDay: number };
type PlanRow = Chosen & { id: number; builtAt: number };

const CHOICES: Record<keyof Chosen, (v: unknown) => boolean> = {
  target: (v) => RANKS.some((r) => r.rating === v),
  perDay: (v) => Number.isInteger(v) && (v as number) >= PER_DAY.min && (v as number) <= PER_DAY.max,
  restDay: (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6,
};

// This week's plan row, or null. What the member chose last time carries into a new week: the same target until they reach it.
async function currentPlan(db: D1Database, userId: number, weekStart: number) {
  const [latest, mine] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT target, per_day AS perDay, rest_day AS restDay FROM plans WHERE user_id = ? ORDER BY week_start DESC LIMIT 1').bind(userId),
    db.prepare('SELECT id, target, per_day AS perDay, rest_day AS restDay, built_at AS builtAt FROM plans WHERE user_id = ? AND week_start = ?').bind(userId, weekStart),
  ]);
  return { latest: (latest.results[0] as Chosen | undefined) ?? null, plan: (mine.results[0] as PlanRow | undefined) ?? null };
}

const startRating = (user: User, settings: Settings) => user.cfRating ?? settings.plan_unrated;

function choose(user: User, settings: Settings, latest: Chosen | null, asked: Partial<Chosen> = {}): Chosen {
  const target = latest && latest.target > (user.cfRating ?? 0) ? latest.target : nextTarget(user.cfRating);
  return { target, perDay: latest?.perDay ?? settings.plan_per_day, restDay: latest?.restDay ?? settings.plan_rest_day, ...asked };
}

async function candidates(db: D1Database, userId: number, topicIds: string[], low: number, high: number): Promise<Map<string, Candidate[]>> {
  const { results } = await db
    .prepare(
      `SELECT topicId, platform, problemId, rating, essential FROM (
         SELECT pt.topic_id AS topicId, p.platform, p.problem_id AS problemId, p.est_rating AS rating, pt.essential,
                ROW_NUMBER() OVER (PARTITION BY pt.topic_id ORDER BY (p.est_rating BETWEEN ?2 AND ?3) DESC, pt.essential DESC, ABS(p.est_rating - (?2 + ?3) / 2), p.problem_id) AS rn
         FROM problem_topics pt JOIN problems p ON p.platform = pt.platform AND p.problem_id = pt.problem_id
         WHERE pt.topic_id IN (SELECT value FROM json_each(?1)) AND p.est_rating IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?4 AND s.platform = p.platform AND s.problem_id = p.problem_id))
       WHERE rn <= ${CANDIDATES_PER_TOPIC}`,
    )
    .bind(JSON.stringify(topicIds), low, high, userId)
    .all<Candidate & { topicId: string }>();
  const byTopic = new Map<string, Candidate[]>();
  for (const r of results) byTopic.set(r.topicId, [...(byTopic.get(r.topicId) ?? []), { platform: r.platform, problemId: r.problemId, rating: r.rating, essential: !!r.essential }]);
  return byTopic;
}

const weekContests = (db: D1Database, weekStart: number) =>
  db
    .prepare(`SELECT id, name, start_at AS startAt FROM contests WHERE counts = 1 AND kind = 'round' AND platform IN ('cf', 'cc') AND start_at >= ?1 AND start_at < ?2 ORDER BY start_at`)
    .bind(weekStart, weekStart + 7 * DAY);

const dayOf = (at: number, weekStart: number) => Math.floor((at - weekStart) / DAY);

// Builds this week from today on (days already gone keep their items) and replaces today and the days after it. The only place a plan is written, besides the nightly carry-over.
async function buildPlan(c: Context<AppEnv>, asked: Partial<Chosen>): Promise<{ ok: false } | { ok: true; chosen: Chosen }> {
  const topics = await loadTopics(c);
  if (!topics) return { ok: false };
  const db = c.env.DB;
  const user = c.get('user');
  const now = Math.floor(Date.now() / 1000);
  const settings = await getSettings(db, now);
  const weekStart = periodStart('week', now);
  const today = dayOf(now, weekStart);
  const chosen = choose(user, settings, (await currentPlan(db, user.id, weekStart)).latest, asked);
  const rating = startRating(user, settings);
  const low = rating - settings.plan_below;
  const high = rating + settings.plan_above;
  const [progress, contests, due, warmups] = await Promise.all([
    topicProgress(db, user.id),
    weekContests(db, weekStart).all<{ startAt: number }>(),
    db
      .prepare(
        `SELECT a.id, a.group_id AS groupId, a.due_at AS dueAt, ap.platform, ap.problem_id AS problemId
         FROM assignments a JOIN assignment_problems ap ON ap.assignment_id = a.id
         WHERE a.hidden = 0 AND ap.manual = 0 AND a.due_at > ?1 AND a.due_at <= ?2
           AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?3 AND s.platform = ap.platform AND s.problem_id = ap.problem_id)
         ORDER BY a.due_at, a.id, ap.position`,
      )
      .bind(now, weekStart + 8 * DAY, user.id)
      .all<{ id: number; groupId: number; dueAt: number; platform: string; problemId: string }>(),
    db
      .prepare(
        `SELECT p.platform, p.problem_id AS problemId, p.est_rating AS rating, 0 AS essential FROM problems p
         WHERE p.est_rating IS NOT NULL AND p.est_rating <= ?1 AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?2 AND s.platform = p.platform AND s.problem_id = p.problem_id)
         ORDER BY p.est_rating DESC, p.stars DESC LIMIT ${WARMUPS_KEPT}`,
      )
      .bind(rating - settings.plan_warmup_below, user.id)
      .all<Candidate>(),
  ]);
  const gap = await gaps(db, user.id, chosen.target, topics, settings, now, true);
  const gapCategories = biggestGaps(gap.rows).map((r) => r.category);
  const ready = readyTopics(topics.topics, progress, chosen.target).filter((t) => gapCategories.includes(t.category));
  const pool = await candidates(db, user.id, ready.map((t) => t.id), low, high);
  const groups = due.results.length ? await loadGroups(db, now) : [];
  const mine = due.results.filter((a) => groups.find((g) => g.id === a.groupId)?.memberIds.includes(user.id));
  const byDue = new Map<number, { dueDay: number; problems: { platform: string; problemId: string }[] }>();
  for (const a of mine) byDue.set(a.id, { dueDay: dayOf(a.dueAt - 1, weekStart), problems: [...(byDue.get(a.id)?.problems ?? []), { platform: a.platform, problemId: a.problemId }] });
  const items = buildWeek({
    fromDay: today,
    perDay: chosen.perDay,
    restDay: chosen.restDay,
    low,
    high,
    gapCategories,
    topics: ready.map((t) => ({ id: t.id, category: t.category, candidates: pool.get(t.id) ?? [] })),
    warmups: warmups.results.map((w) => ({ ...w, essential: false })),
    contestDays: contests.results.map((x) => dayOf(x.startAt, weekStart)),
    assignments: [...byDue.values()],
  });
  const plan = '(SELECT id FROM plans WHERE user_id = ?1 AND week_start = ?2)';
  await db.batch([
    db
      .prepare(
        `INSERT INTO plans (user_id, week_start, target, per_day, rest_day, built_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (user_id, week_start) DO UPDATE SET target = ?3, per_day = ?4, rest_day = ?5, built_at = ?6`,
      )
      .bind(user.id, weekStart, chosen.target, chosen.perDay, chosen.restDay, now),
    db.prepare(`DELETE FROM plan_items WHERE plan_id = ${plan} AND day >= ?3`).bind(user.id, weekStart, today),
    db
      .prepare(
        `INSERT OR IGNORE INTO plan_items (plan_id, day, position, platform, problem_id, topic_id, kind)
         SELECT ${plan}, json_extract(value, '$.day'), json_extract(value, '$.position'), json_extract(value, '$.platform'), json_extract(value, '$.problemId'), json_extract(value, '$.topicId'), json_extract(value, '$.kind')
         FROM json_each(?3)`,
      )
      .bind(user.id, weekStart, JSON.stringify(items)),
  ]);
  return { ok: true, chosen };
}

planRoutes.post('/learn/plan/build', async (c) => {
  const body = await c.req.json<Partial<Chosen>>().catch(() => ({}) as Partial<Chosen>);
  const asked: Partial<Chosen> = {};
  for (const key of Object.keys(CHOICES) as (keyof Chosen)[]) {
    if (body[key] === undefined) continue;
    if (!CHOICES[key](body[key])) return c.json({ error: `Invalid ${key}` }, 400);
    asked[key] = body[key];
  }
  const built = await buildPlan(c, asked);
  return built.ok ? c.json(built.chosen) : c.json(NO_CONTENT, 404);
});

// "Add to my plan": that topic's problems on the first empty day from today (today when none is free), building the week first when it has no plan.
planRoutes.post('/learn/plan/topic', async (c) => {
  const { topicId } = await c.req.json<{ topicId?: string }>().catch(() => ({ topicId: undefined }));
  const topics = await loadTopics(c);
  if (!topics) return c.json(NO_CONTENT, 404);
  const topic = topics.topics.find((t) => t.id === topicId);
  if (!topic) return c.json({ error: 'Unknown topic' }, 404);
  const db = c.env.DB;
  const user = c.get('user');
  const now = Math.floor(Date.now() / 1000);
  const settings = await getSettings(db, now);
  const weekStart = periodStart('week', now);
  const today = dayOf(now, weekStart);
  if (!(await currentPlan(db, user.id, weekStart)).plan && !(await buildPlan(c, {})).ok) return c.json(NO_CONTENT, 404);
  const { plan } = await currentPlan(db, user.id, weekStart);
  const { results: existing } = await db.prepare('SELECT day, platform, problem_id AS problemId FROM plan_items WHERE plan_id = ?').bind(plan!.id).all<{ day: number; platform: string; problemId: string }>();
  const rating = startRating(user, settings);
  const low = rating - settings.plan_below;
  const high = rating + settings.plan_above;
  const day = freeDay(today, plan!.restDay, existing.filter((i) => i.day >= today).map((i) => i.day));
  const picked = pickProblems((await candidates(db, user.id, [topic.id], low, high)).get(topic.id) ?? [], plan!.perDay, low, high, new Set(existing.map((i) => `${i.platform}:${i.problemId}`)));
  if (!picked.length) return c.json({ error: 'No unsolved problems left in that topic' }, 409);
  await db.batch(
    picked.map((p, i) =>
      db
        .prepare(`INSERT INTO plan_items (plan_id, day, position, platform, problem_id, topic_id, kind) VALUES (?1, ?2, (SELECT COALESCE(MAX(position), -1) + 1 FROM plan_items WHERE plan_id = ?1 AND day = ?2), ?3, ?4, ?5, 'gap')`)
        .bind(plan!.id, day, p.platform, p.problemId, topic.id),
    ),
  );
  return c.json({ day });
});

type ItemRow = { day: number; platform: string; problemId: string; name: string | null; url: string | null; estRating: number | null; confidence: Confidence | null; topicId: string | null; kind: PlanKind; carried: number; done: number };

// Nothing here changes a plan (at most it saves the club benchmark, once a day). A member with no plan this week gets `plan: null` and the page asks for a build.
planRoutes.get('/learn/plan', async (c) => {
  const topics = await loadTopics(c);
  if (!topics) return c.json(NO_CONTENT, 404);
  const db = c.env.DB;
  const user = c.get('user');
  const now = Math.floor(Date.now() / 1000);
  const settings = await getSettings(db, now);
  const weekStart = periodStart('week', now);
  const today = dayOf(now, weekStart);
  const { latest, plan } = await currentPlan(db, user.id, weekStart);
  const chosen = plan ?? choose(user, settings, latest);
  const pair = '(pi.platform = s.platform AND pi.problem_id = s.problem_id)';
  const [items, assignments, contests, defaults, overrides, lastWeek, peak] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT pi.day, pi.platform, pi.problem_id AS problemId, p.name, p.url, p.est_rating AS estRating, p.confidence, pi.topic_id AS topicId, pi.kind, pi.carried,
                EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?1 AND ${pair}) AS done
         FROM plans pl JOIN plan_items pi ON pi.plan_id = pl.id LEFT JOIN problems p ON p.platform = pi.platform AND p.problem_id = pi.problem_id
         WHERE pl.user_id = ?1 AND pl.week_start = ?2 ORDER BY pi.day, pi.position`,
      )
      .bind(user.id, weekStart),
    db
      .prepare(
        `SELECT pi.day, a.title, a.due_at AS dueAt FROM plans pl JOIN plan_items pi ON pi.plan_id = pl.id AND pi.kind = 'assignment'
         JOIN assignment_problems ap ON ap.platform = pi.platform AND ap.problem_id = pi.problem_id JOIN assignments a ON a.id = ap.assignment_id AND a.hidden = 0
         WHERE pl.user_id = ?1 AND pl.week_start = ?2 ORDER BY a.due_at`,
      )
      .bind(user.id, weekStart),
    weekContests(db, weekStart),
    db.prepare('SELECT contest_type AS type, goal FROM upsolve_goal_defaults WHERE user_id = ?').bind(user.id),
    db.prepare('SELECT contest_id AS contestId, goal FROM upsolve_goals WHERE user_id = ?1 AND contest_id IN (SELECT id FROM contests WHERE start_at >= ?2 AND start_at < ?3)').bind(user.id, weekStart, weekStart + 7 * DAY),
    db
      .prepare(
        `SELECT COUNT(*) AS planned, COALESCE(SUM(EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?1 AND ${pair})), 0) AS done
         FROM plans pl JOIN plan_items pi ON pi.plan_id = pl.id WHERE pl.user_id = ?1 AND pl.week_start = ?2`,
      )
      .bind(user.id, weekStart - 7 * DAY),
    db.prepare(`SELECT MAX(json_extract(j.value, '$.rating')) AS peak FROM json_each((SELECT cf_rating_history FROM users WHERE id = ?)) j`).bind(user.id),
  ]);
  const rows = items.results as ItemRow[];
  const goals = new Map((defaults.results as { type: ContestType; goal: number }[]).map((r) => [r.type, r.goal]));
  const own = new Map((overrides.results as { contestId: number; goal: number }[]).map((r) => [r.contestId, r.goal]));
  const days = Array.from({ length: 7 }, (_, day) => ({
    day,
    startAt: weekStart + day * DAY,
    items: rows.filter((r) => r.day === day),
    assignment: (assignments.results as { day: number; title: string; dueAt: number }[]).find((a) => a.day === day) ?? null,
    contests: (contests.results as { id: number; name: string; startAt: number }[])
      .filter((x) => dayOf(x.startAt, weekStart) === day)
      .map((x) => {
        const type = contestType(x.name);
        const labels = type ? goalLabels(type) : [];
        const goal = type ? goalFor(type, labels.length, user.cfRating, own.get(x.id), goals.get(defaultKey(type))) : null;
        return { id: x.id, name: x.name, startAt: x.startAt, goal: goal === null ? null : labels[goal - 1] };
      }),
  }));
  const done = rows.filter((r) => r.done).length;
  const gap = await gaps(db, user.id, chosen.target, topics, settings, now);
  return c.json({
    rating: user.cfRating,
    peak: (peak.results[0] as { peak: number | null } | undefined)?.peak ?? null,
    weekStart,
    today,
    plan: plan && { perDay: plan.perDay, restDay: plan.restDay, builtAt: plan.builtAt },
    target: chosen.target,
    perDay: chosen.perDay,
    restDay: chosen.restDay,
    days,
    ring: { done, planned: rows.length, onTrack: done >= rows.filter((r) => r.day < today).length, last: (lastWeek.results[0] as { planned: number; done: number }).planned ? lastWeek.results[0] : null },
    gaps: { rows: biggestGaps(gap.rows), minMembers: settings.plan_min_members, members: gap.members, fallback: gap.fallback, strongest: gap.strongest },
  });
});

// 00:01 IST: unsolved problems from yesterday move to today, at most `plan_carry_max` per member, earliest first. A problem moves once, a night's move runs once per member, and none moves into a new week.
export async function carryOver(db: D1Database, settings: Settings, now: number): Promise<void> {
  const weekStart = periodStart('week', now);
  const today = dayOf(now, weekStart);
  if (today === 0) return;
  await db
    .prepare(
      `UPDATE plan_items SET day = ?2, carried = ?2, position = position - ${CARRIED_FIRST} WHERE id IN (
         SELECT id FROM (
           SELECT pi.id, ROW_NUMBER() OVER (PARTITION BY pi.plan_id ORDER BY pi.position) AS rn
           FROM plan_items pi JOIN plans pl ON pl.id = pi.plan_id
           WHERE pl.week_start = ?1 AND pi.day = ?2 - 1 AND pi.carried = 0 AND pi.kind != 'warmup'
             AND NOT EXISTS (SELECT 1 FROM plan_items x WHERE x.plan_id = pi.plan_id AND x.carried = ?2)
             AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.user_id = pl.user_id AND s.platform = pi.platform AND s.problem_id = pi.problem_id))
         WHERE rn <= ?3)`,
    )
    .bind(weekStart, today, settings.plan_carry_max)
    .run();
}
