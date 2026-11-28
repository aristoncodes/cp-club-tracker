import { Hono } from 'hono';
import { ladderFor, type TopicProgress } from 'shared/learn';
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
learnRoutes.get('/learn/ladders', async (c) => {
  const user = c.get('user');
  const { results } = await c.env.DB.prepare(
    `SELECT pt.topic_id AS id, COUNT(*) AS total, COUNT(s.user_id) AS solved
     FROM problem_topics pt LEFT JOIN solves s ON s.user_id = ? AND s.platform = pt.platform AND s.problem_id = pt.problem_id
     WHERE pt.essential = 1 GROUP BY pt.topic_id`,
  )
    .bind(user.id)
    .all<{ id: string; total: number; solved: number }>();
  const progress: TopicProgress = {};
  for (const r of results) progress[r.id] = [r.solved, r.total];
  return c.json({ rating: user.cfRating, ladder: ladderFor(user.cfRating), progress });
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
  return c.json({ problems: problems.results, finishers: { count: finishers.results.length, people: finishers.results.slice(0, FINISHERS_SHOWN) } });
});
