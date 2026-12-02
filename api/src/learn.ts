import { Hono } from 'hono';
import { forYou, ladderFor, type TopicProgress } from 'shared/learn';
import { openAssignmentIds, topicAssignment } from './assignments';
import { requireUser, type AppEnv } from './auth';
import { remember } from './memo';

const FINISHERS_SHOWN = 8;
const TOPIC_PROBLEMS = 300;
const CONTENT_FILES = ['topics', 'resources'];

export const learnRoutes = new Hono<AppEnv>();
learnRoutes.use('/learn/*', requireUser);

// Topics, prerequisites and resources are static JSON on the website; the app reads them through here.
learnRoutes.get('/learn/content/:file', async (c) => {
  const file = c.req.param('file');
  if (!CONTENT_FILES.includes(file)) return c.json({ error: 'Not found' }, 404);
  const response = await fetch(`${c.env.WEB_ORIGIN}/learn/${file}.json`, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!response.ok) return c.json({ error: 'Learn content is not loaded yet' }, 404);
  return new Response(response.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=600' } });
});

// Progress is computed from solves every time, never stored: per topic, essential problems solved and in total.
export async function topicProgress(db: D1Database, userId: number): Promise<TopicProgress> {
  // The totals are the same for everyone and change only with the Learn import, which clears them (memo.ts); the solved counts start from the member's own solves.
  const [totals, solved] = await Promise.all([
    remember(db, 'problem-topic-totals', 0, Math.floor(Date.now() / 1000), async () => (await db.prepare('SELECT topic_id AS id, COUNT(*) AS n FROM problem_topics WHERE essential = 1 GROUP BY topic_id').all<{ id: string; n: number }>()).results),
    db
      .prepare(
        `SELECT pt.topic_id AS id, COUNT(*) AS n FROM solves s JOIN problem_topics pt ON pt.platform = s.platform AND pt.problem_id = s.problem_id AND pt.essential = 1
         WHERE s.user_id = ? GROUP BY pt.topic_id`,
      )
      .bind(userId)
      .all<{ id: string; n: number }>(),
  ]);
  const done = new Map(solved.results.map((r) => [r.id, r.n]));
  return Object.fromEntries(totals.map((r) => [r.id, [done.get(r.id) ?? 0, r.n]]));
}

learnRoutes.get('/learn/ladders', async (c) => {
  const user = c.get('user');
  return c.json({ rating: user.cfRating, ladder: ladderFor(user.cfRating), progress: await topicProgress(c.env.DB, user.id) });
});

learnRoutes.get('/learn/topic/:id', async (c) => {
  const userId = c.get('user').id;
  const topic = c.req.param('id');
  const db = c.env.DB;
  const [problems, finishers] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT p.platform, p.problem_id AS problemId, p.name, p.url, p.est_rating AS estRating, p.confidence, p.stars, pt.essential,
                EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?1 AND s.platform = p.platform AND s.problem_id = p.problem_id) AS solved,
                EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = ?1 AND b.platform = p.platform AND b.problem_id = p.problem_id) AS saved
         FROM problem_topics pt JOIN problems p ON p.platform = pt.platform AND p.problem_id = pt.problem_id
         WHERE pt.topic_id = ?2 ORDER BY pt.essential DESC, p.stars DESC, p.est_rating, p.problem_id LIMIT ${TOPIC_PROBLEMS}`,
      )
      .bind(userId, topic),
    db
      .prepare(
        `SELECT u.id, u.name, u.username FROM users u JOIN solves s ON s.user_id = u.id
         JOIN problem_topics pt ON pt.platform = s.platform AND pt.problem_id = s.problem_id AND pt.topic_id = ?1 AND pt.essential = 1
         WHERE u.active = 1 GROUP BY u.id HAVING COUNT(*) = (SELECT COUNT(*) FROM problem_topics WHERE topic_id = ?1 AND essential = 1)
         ORDER BY u.name`,
      )
      .bind(topic),
  ]);
  return c.json({ problems: problems.results, finishers: { count: finishers.results.length, people: finishers.results.slice(0, FINISHERS_SHOWN) }, assignment: await topicAssignment(db, userId, topic, Math.floor(Date.now() / 1000)) });
});

const PAGE = 30;
const ANCHOR_STEP = 100;
const MAX_PAGE = 1000;
const solvedBy = 'EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?1 AND s.platform = p.platform AND s.problem_id = p.problem_id)';
const essential = 'EXISTS (SELECT 1 FROM problem_topics t WHERE t.essential = 1 AND t.platform = p.platform AND t.problem_id = p.problem_id)';
const inAssignment = 'EXISTS (SELECT 1 FROM assignment_problems ap WHERE ap.assignment_id IN (SELECT value FROM json_each(?2)) AND ap.platform = p.platform AND ap.problem_id = p.problem_id)';
const clubSolves = '(SELECT COUNT(*) FROM solves s JOIN users u ON u.id = s.user_id AND u.active = 1 WHERE s.platform = p.platform AND s.problem_id = p.problem_id)';
const closest = 'ABS(p.est_rating - ?3)';
// For you and Most important differ only in what comes first: essential or stars.
const SORTS: Record<string, string> = {
  foryou: `${essential} DESC, p.stars DESC, ${closest}, p.problem_id`,
  importance: `p.stars DESC, ${essential} DESC, ${closest}, p.problem_id`,
  rating: 'p.est_rating, p.stars DESC, p.problem_id',
  ratingdesc: 'p.est_rating DESC, p.stars DESC, p.problem_id',
  club: `${clubSolves} DESC, p.stars DESC, p.problem_id`,
  newest: 'COALESCE(p.contest_at, 0) DESC, p.rowid DESC',
};

// Every filter except Solved / Unsolved and In my assignment is part of one SQL query, so the count and the page always agree. ?1 is the member, ?2 their open assignments, ?3 the rating to sit closest to.
function problemFilter(q: Record<string, string>, userId: number, assignmentIds: number[], anchor: number) {
  const where = ['?1 IS NOT NULL', '?2 IS NOT NULL', '?3 IS NOT NULL', 'p.est_rating IS NOT NULL'];
  const binds: (string | number)[] = [userId, JSON.stringify(assignmentIds), anchor];
  const add = (sql: string, value: string | number) => {
    binds.push(value);
    where.push(sql.replaceAll('#', `?${binds.length}`));
  };
  const number = (key: string) => (q[key] && Number.isFinite(Number(q[key])) ? Number(q[key]) : null);
  const text = q.q?.trim().toLowerCase();
  if (text) add('(instr(lower(p.name), #) > 0 OR instr(lower(p.problem_id), #) > 0 OR EXISTS (SELECT 1 FROM problem_topics t WHERE instr(t.topic_id, #) > 0 AND t.platform = p.platform AND t.problem_id = p.problem_id))', text);
  for (const [key, sql] of [['ladder', 'p.ladder = #'], ['min', 'p.est_rating >= #'], ['max', 'p.est_rating <= #'], ['stars', 'p.stars = #']] as const) {
    const value = number(key);
    if (value !== null) add(sql, value);
  }
  if (q.source) add('p.platform = #', q.source);
  if (q.topic) add('EXISTS (SELECT 1 FROM problem_topics t WHERE t.topic_id = # AND t.platform = p.platform AND t.problem_id = p.problem_id)', q.topic);
  if (q.essential) where.push(essential);
  if (q.nobody) where.push('NOT EXISTS (SELECT 1 FROM solves s JOIN users u ON u.id = s.user_id AND u.active = 1 WHERE s.platform = p.platform AND s.problem_id = p.problem_id)');
  return { where: where.join(' AND '), binds, number, status: q.status, assignment: !!q.assignment, bySolves: !!q.nobody };
}

type Filter = ReturnType<typeof problemFilter>;

// Which problems match, and in what order, depends on the filters and the sort but not on who asks, so it is kept for a day (see memo.ts)
// instead of rescanning every problem on every request. A change to `problems` or `problem_topics` clears it. The club sort and the nobody-solved filter
// depend on solves, so those lists keep only a few minutes.
const LIST_SECONDS = 86400;
const SOLVES_LIST_SECONDS = 300;

const problemList = (db: D1Database, filter: Filter, order: string, now: number): Promise<number[]> =>
  remember(db, `problems:${JSON.stringify([filter.where, filter.binds.slice(2), order])}`, now - (filter.bySolves || order === SORTS.club ? SOLVES_LIST_SECONDS : LIST_SECONDS), now, async () => {
    const { results } = await db.prepare(`SELECT p.rowid AS id FROM problems p WHERE ${filter.where} ORDER BY ${order}`).bind(...filter.binds).all<{ id: number }>();
    return results.map((r) => r.id);
  });

// The list narrowed to the member's own Solved / Unsolved and In my assignment, read as the member's own problem sets.
async function myProblems(db: D1Database, filter: Filter, userId: number, assignmentIds: number[], ids: number[]): Promise<number[]> {
  if (!filter.status && !filter.assignment) return ids;
  const [solved, assigned] = await db.batch<{ id: number }>([
    db.prepare('SELECT p.rowid AS id FROM solves s JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id WHERE s.user_id = ?').bind(filter.status ? userId : 0),
    db
      .prepare('SELECT p.rowid AS id FROM assignment_problems ap JOIN problems p ON p.platform = ap.platform AND p.problem_id = ap.problem_id WHERE ap.assignment_id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(filter.assignment ? assignmentIds : [])),
  ]);
  const done = new Set(solved.results.map((r) => r.id));
  const inAssignments = new Set(assigned.results.map((r) => r.id));
  return ids.filter((id) => (filter.status !== 'solved' || done.has(id)) && (filter.status !== 'unsolved' || !done.has(id)) && (!filter.assignment || inAssignments.has(id)));
}

learnRoutes.get('/learn/problems', async (c) => {
  const user = c.get('user');
  const q = c.req.query();
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const assignmentIds = await openAssignmentIds(db, user.id, now);
  const sort = q.sort === 'shuffle' || SORTS[q.sort ?? ''] ? q.sort! : 'foryou';
  // Only For you and Most important sit closest to the member's rating; rounded to the nearest 100, members near each other share one kept list.
  const anchor = sort === 'foryou' || sort === 'importance' ? Math.round(forYou(user.cfRating).anchor / ANCHOR_STEP) * ANCHOR_STEP : 0;
  const filter = problemFilter(q, user.id, assignmentIds, anchor);
  // The seed keeps a shuffle stable from page to page.
  // Both come from the URL as text, so they are clamped to whole numbers SQL can take.
  const seed = Math.abs(Math.floor(filter.number('seed') ?? 1)) % 1_000_000;
  const order = sort === 'shuffle' ? `((p.rowid + ${seed}) * 2654435761) % 4294967296` : SORTS[sort];
  const page = Math.min(MAX_PAGE, Math.max(0, Math.floor(filter.number('page') ?? 0)));
  const matching = await myProblems(db, filter, user.id, assignmentIds, await problemList(db, filter, order, now));
  const shown = matching.slice(page * PAGE, (page + 1) * PAGE);
  // The per-row columns (solved, saved, club, solvers) are worked out for the page's rows only.
  const { results } = await db
    .prepare(
      `SELECT p.rowid AS rid, p.platform, p.problem_id AS problemId, p.name, p.url, p.est_rating AS estRating, p.confidence, p.stars, ${solvedBy} AS solved,
              EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = ?1 AND b.platform = p.platform AND b.problem_id = p.problem_id) AS saved,
              ${essential} AS essential, ${inAssignment} AS assignment, ${clubSolves} AS club,
              (SELECT json_group_array(json_object('id', id, 'name', name)) FROM (SELECT u.id, u.name FROM solves s JOIN users u ON u.id = s.user_id AND u.active = 1 WHERE s.platform = p.platform AND s.problem_id = p.problem_id ORDER BY s.solved_at DESC LIMIT 3)) AS solvers
       FROM problems p WHERE p.rowid IN (SELECT value FROM json_each(?3))`,
    )
    .bind(user.id, JSON.stringify(assignmentIds), JSON.stringify(shown))
    .all<{ rid: number; platform: string; problemId: string; solvers: string }>();
  const position = new Map(shown.map((id, index) => [id, index]));
  const items = results.sort((x, y) => position.get(x.rid)! - position.get(y.rid)!);
  const topics = items.length
    ? await db
        .prepare(`SELECT platform, problem_id AS problemId, topic_id AS topicId FROM problem_topics WHERE (platform, problem_id) IN (VALUES ${items.map(() => '(?, ?)').join(',')}) ORDER BY essential DESC`)
        .bind(...items.flatMap((r) => [r.platform, r.problemId]))
        .all<{ platform: string; problemId: string; topicId: string }>()
    : { results: [] };
  const topicIds = new Map<string, string[]>();
  for (const t of topics.results) {
    const key = `${t.platform}:${t.problemId}`;
    topicIds.set(key, [...(topicIds.get(key) ?? []), t.topicId]);
  }
  return c.json({
    total: matching.length,
    pageSize: PAGE,
    items: items.map(({ rid, ...r }) => ({ ...r, solvers: JSON.parse(r.solvers), topics: topicIds.get(`${r.platform}:${r.problemId}`) ?? [] })),
  });
});

const TOTALS_SECONDS = 86400;

// The quick picks on Problems: the member's range and the counts behind two of them. The web sets the matching filters itself.
learnRoutes.get('/learn/picks', async (c) => {
  const user = c.get('user');
  const db = c.env.DB;
  const me = forYou(user.cfRating);
  const now = Math.floor(Date.now() / 1000);
  const assignmentIds = await openAssignmentIds(db, user.id, now);
  const count = async (q: Record<string, string>) => {
    const filter = problemFilter(q, user.id, assignmentIds, 0);
    return (await myProblems(db, filter, user.id, assignmentIds, await problemList(db, filter, 'p.rowid', now))).length;
  };
  const [essentialsLeft, inAssignment] = await Promise.all([count({ ladder: String(me.ladder), essential: '1', status: 'unsolved' }), count({ assignment: '1' })]);
  // The same for everyone and slow to change, and counting it reads every problem.
  const totals = await remember(db, 'problem-totals', now - TOTALS_SECONDS, now, async () => (await db.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT platform) AS judges FROM problems WHERE est_rating IS NOT NULL').first<{ n: number; judges: number }>())!);
  return c.json({ ladder: me.ladder, min: me.min, max: me.max, essentialsLeft, inAssignment, total: totals.n, judges: totals.judges });
});

// Bookmarks; Practice › Saved lists them.
learnRoutes.use('/me/bookmarks*', requireUser);

learnRoutes.get('/me/bookmarks', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.platform, p.problem_id AS problemId, p.name, p.url, p.est_rating AS estRating, p.confidence, p.stars, 1 AS saved,
            EXISTS (SELECT 1 FROM solves s WHERE s.user_id = b.user_id AND s.platform = p.platform AND s.problem_id = p.problem_id) AS solved
     FROM bookmarks b JOIN problems p ON p.platform = b.platform AND p.problem_id = b.problem_id WHERE b.user_id = ? ORDER BY b.saved_at DESC`,
  )
    .bind(c.get('user').id)
    .all();
  return c.json(results);
});

learnRoutes.put('/me/bookmarks/:platform/:problemId', async (c) => {
  const { platform, problemId } = c.req.param();
  const known = await c.env.DB.prepare('SELECT 1 FROM problems WHERE platform = ? AND problem_id = ?').bind(platform, problemId).first();
  if (!known) return c.json({ error: 'Unknown problem' }, 404);
  await c.env.DB.prepare('INSERT OR IGNORE INTO bookmarks (user_id, platform, problem_id, saved_at) VALUES (?, ?, ?, unixepoch())').bind(c.get('user').id, platform, problemId).run();
  return c.json({ ok: true });
});

learnRoutes.delete('/me/bookmarks/:platform/:problemId', async (c) => {
  const { platform, problemId } = c.req.param();
  await c.env.DB.prepare('DELETE FROM bookmarks WHERE user_id = ? AND platform = ? AND problem_id = ?').bind(c.get('user').id, platform, problemId).run();
  return c.json({ ok: true });
});
