import { Hono } from 'hono';
import { ladderFor, type TopicProgress } from 'shared/learn';
import { topicAssignment } from './assignments';
import { requireUser, type AppEnv } from './auth';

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
  const { results } = await db
    .prepare(
      `SELECT pt.topic_id AS id, COUNT(*) AS total, COUNT(s.user_id) AS solved
       FROM problem_topics pt LEFT JOIN solves s ON s.user_id = ? AND s.platform = pt.platform AND s.problem_id = pt.problem_id
       WHERE pt.essential = 1 GROUP BY pt.topic_id`,
    )
    .bind(userId)
    .all<{ id: string; total: number; solved: number }>();
  return Object.fromEntries(results.map((r) => [r.id, [r.solved, r.total]]));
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
const SORTS: Record<string, string> = {
  importance: 'p.stars DESC, p.est_rating, p.problem_id',
  rating: 'p.est_rating, p.stars DESC, p.problem_id',
  newest: 'COALESCE(p.contest_at, 0) DESC, p.rowid DESC',
};

// Every filter is part of one SQL query, so the count and the page always agree. ?1 is the member.
learnRoutes.get('/learn/problems', async (c) => {
  const userId = c.get('user').id;
  const q = c.req.query();
  const where = ['?1 IS NOT NULL', 'p.est_rating IS NOT NULL'];
  const binds: (string | number)[] = [userId];
  const add = (sql: string, value: string | number) => {
    binds.push(value);
    where.push(sql.replace('#', `?${binds.length}`));
  };
  const number = (key: string) => (q[key] ? (Number.isFinite(Number(q[key])) ? Number(q[key]) : null) : null);
  if (q.q?.trim()) add('instr(lower(p.name), #) > 0', q.q.trim().toLowerCase());
  for (const [key, sql] of [['ladder', 'p.ladder = #'], ['min', 'p.est_rating >= #'], ['max', 'p.est_rating <= #'], ['stars', 'p.stars = #']] as const) {
    const value = number(key);
    if (value !== null) add(sql, value);
  }
  if (q.source) add('p.platform = #', q.source);
  if (q.topic) add('EXISTS (SELECT 1 FROM problem_topics t WHERE t.topic_id = # AND t.platform = p.platform AND t.problem_id = p.problem_id)', q.topic);
  const solved = 'EXISTS (SELECT 1 FROM solves s WHERE s.user_id = ?1 AND s.platform = p.platform AND s.problem_id = p.problem_id)';
  if (q.status === 'solved') where.push(solved);
  if (q.status === 'unsolved') where.push(`NOT ${solved}`);
  // The seed keeps a shuffle stable from page to page.
  const order = q.sort === 'shuffle' ? `((p.rowid + ${Math.floor(number('seed') ?? 1)}) * 2654435761) % 4294967296` : (SORTS[q.sort ?? ''] ?? SORTS.importance);
  const page = Math.max(0, Math.floor(number('page') ?? 0));
  const db = c.env.DB;
  const from = `FROM problems p WHERE ${where.join(' AND ')}`;
  const [count, rows] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT COUNT(*) AS n ${from}`).bind(...binds),
    db
      .prepare(
        `SELECT p.platform, p.problem_id AS problemId, p.name, p.url, p.est_rating AS estRating, p.confidence, p.stars, ${solved} AS solved,
                EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = ?1 AND b.platform = p.platform AND b.problem_id = p.problem_id) AS saved
         ${from} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${page * PAGE}`,
      )
      .bind(...binds),
  ]);
  const items = rows.results as { platform: string; problemId: string }[];
  const pairs = items.map(() => '(?, ?)').join(',');
  const keys = items.flatMap((r) => [r.platform, r.problemId]);
  const [club, topics] = items.length
    ? await db.batch<Record<string, unknown>>([
        db.prepare(`SELECT s.platform, s.problem_id AS problemId, COUNT(*) AS n FROM solves s JOIN users u ON u.id = s.user_id AND u.active = 1 WHERE (s.platform, s.problem_id) IN (VALUES ${pairs}) GROUP BY s.platform, s.problem_id`).bind(...keys),
        db.prepare(`SELECT platform, problem_id AS problemId, topic_id AS topicId FROM problem_topics WHERE (platform, problem_id) IN (VALUES ${pairs}) ORDER BY essential DESC`).bind(...keys),
      ])
    : [{ results: [] }, { results: [] }];
  const clubCount = new Map((club.results as { platform: string; problemId: string; n: number }[]).map((r) => [`${r.platform}:${r.problemId}`, r.n]));
  const topicIds = new Map<string, string[]>();
  for (const t of topics.results as { platform: string; problemId: string; topicId: string }[]) {
    const key = `${t.platform}:${t.problemId}`;
    topicIds.set(key, [...(topicIds.get(key) ?? []), t.topicId]);
  }
  return c.json({
    total: (count.results[0] as { n: number }).n,
    pageSize: PAGE,
    items: items.map((r) => ({ ...r, club: clubCount.get(`${r.platform}:${r.problemId}`) ?? 0, topics: topicIds.get(`${r.platform}:${r.problemId}`) ?? [] })),
  });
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
