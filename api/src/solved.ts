import { Hono } from 'hono';
import { howFound, JUDGES, judgeName, LOGGED_JUDGES, normaliseProblemLink } from 'shared/judges';
import { istDate, istDateStart, periodStart } from 'shared/time';
import { requireUser, type AppEnv } from './auth';
import { findUserId } from './routes';
import { getSettings } from './settings';

const PAGE_SIZE = 25;
const MAX_TOPICS = 10;
const SORTS: Record<string, string> = {
  new: 'solvedAt DESC',
  old: 'solvedAt ASC',
  high: 'rating IS NULL, rating DESC, solvedAt DESC',
  low: 'rating IS NULL, rating ASC, solvedAt DESC',
};

// One row per solve and per logged problem. Ratings that aren't numbers (LeetCode's Easy, Medium, Hard) show as none; a CP Ladder estimate stands in for a missing official rating and is flagged `estimated`.
const RECORD = `WITH r AS (
  SELECT s.platform AS judge, s.problem_id AS code, COALESCE(p.name, s.problem_id) AS name, p.url AS url,
         COALESCE(CASE WHEN typeof(p.rating) = 'integer' THEN p.rating END, p.est_rating) AS rating, p.tags AS topics, s.solved_at AS solvedAt,
         s.points AS points, s.live AS live, s.found AS found, 0 AS logged, NULL AS loggedId, NULL AS solutionUrl,
         typeof(p.rating) IS NOT 'integer' AND p.est_rating IS NOT NULL AS estimated
  FROM solves s LEFT JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id WHERE s.user_id = ?1
  UNION ALL
  SELECT l.judge, l.problem_id, l.name, l.url, l.rating, l.topics, l.solved_at, 0, 0, 'logged', 1, l.id, l.solution_url,
         l.rating IS NOT NULL AND typeof(p.rating) IS NOT 'integer' AND l.rating IS p.est_rating
  FROM logged_problems l LEFT JOIN problems p ON p.platform = l.platform AND p.problem_id = l.problem_id WHERE l.user_id = ?1)`;

type Row = { judge: string; code: string | null; name: string; url: string | null; rating: number | null; topics: string | null; solvedAt: number; points: number; live: number; found: string | null; estimated: number; logged: number; loggedId: number | null; solutionUrl: string | null };

// Filters are applied in SQL. The rating filter is "min-max", either end optional.
function filterSql(query: Record<string, string>): { where: string; binds: (string | number)[] } {
  const where: string[] = [];
  const binds: (string | number)[] = [];
  const { platform, q, rating, topic } = query;
  const add = (sql: string, ...values: (string | number)[]) => {
    where.push(sql);
    binds.push(...values);
  };
  if (platform === 'logged') add('logged = 1');
  else if (platform && platform in JUDGES) add('judge = ?', platform);
  const text = q?.trim().toLowerCase();
  if (text) add('(instr(lower(name), ?) > 0 OR instr(lower(code), ?) > 0)', text, text);
  const [low, high] = (rating ?? '').split('-').map((n) => (n === '' ? NaN : Number(n)));
  if (Number.isFinite(low)) add('rating >= ?', low);
  if (Number.isFinite(high)) add('rating <= ?', high);
  if (topic) add('EXISTS (SELECT 1 FROM json_each(r.topics) WHERE value = ?)', topic);
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', binds };
}

const shape = (row: Row) => ({
  judge: row.judge,
  code: row.code,
  name: row.name,
  url: row.url,
  rating: row.rating,
  estimated: Boolean(row.estimated),
  topics: row.topics ? (JSON.parse(row.topics) as string[]) : [],
  solvedAt: row.solvedAt,
  points: row.points,
  found: howFound({ found: row.found, platform: row.judge, live: row.live, points: row.points }),
  loggedId: row.loggedId,
  solutionUrl: row.solutionUrl,
});

const csvCell = (value: string | number | null) => {
  const text = value === null ? '' : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export const solvedRoutes = new Hono<AppEnv>();
solvedRoutes.use(requireUser);

solvedRoutes.get('/users/:id/solved', async (c) => {
  const db = c.env.DB;
  const id = await findUserId(db, c.req.param('id'));
  if (!id || !(await db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').bind(id).first())) return c.json({ error: 'Student not found' }, 404);
  const query = c.req.query();
  const { where, binds } = filterSql(query);
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const [counts, total, topics, rows] = await db.batch([
    db.prepare(`${RECORD} SELECT judge, COUNT(*) AS n, SUM(logged) AS logged FROM r GROUP BY judge`).bind(id),
    db.prepare(`${RECORD} SELECT COUNT(*) AS n FROM r ${where}`).bind(id, ...binds),
    db.prepare(`${RECORD} SELECT DISTINCT t.value AS topic FROM r, json_each(r.topics) t ORDER BY 1`).bind(id),
    db.prepare(`${RECORD} SELECT * FROM r ${where} ORDER BY ${SORTS[query.sort] ?? SORTS.new}, name LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`).bind(id, ...binds),
  ]);
  const byJudge = counts.results as { judge: string; n: number; logged: number }[];
  return c.json({
    own: c.get('user').id === id,
    counts: { all: byJudge.reduce((sum, j) => sum + j.n, 0), logged: byJudge.reduce((sum, j) => sum + j.logged, 0), ...Object.fromEntries(byJudge.map((j) => [j.judge, j.n])) },
    total: (total.results[0] as { n: number }).n,
    page,
    pageSize: PAGE_SIZE,
    topics: (topics.results as { topic: string }[]).map((t) => t.topic),
    rows: (rows.results as Row[]).map(shape),
  });
});

solvedRoutes.get('/me/solved.csv', async (c) => {
  const { where, binds } = filterSql(c.req.query());
  const { results } = await c.env.DB.prepare(`${RECORD} SELECT * FROM r ${where} ORDER BY ${SORTS[c.req.query('sort') ?? ''] ?? SORTS.new}, name`).bind(c.get('user').id, ...binds).all<Row>();
  const lines = [['Problem', 'Code', 'Judge', 'Rating', 'Topics', 'Solved (IST)', 'How found', 'Points', 'Link'].join(',')];
  for (const row of results.map(shape)) {
    lines.push([row.name, row.code, judgeName(row.judge), row.rating, row.topics.join('; '), istDate(row.solvedAt), row.found, row.points, row.url].map(csvCell).join(','));
  }
  return c.body(lines.join('\n'), 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="problems-solved.csv"' });
});

type LoggedBody = { url?: string; judge?: string; name?: string; date?: string; rating?: number | null; topics?: string[]; solutionUrl?: string };

const cleanUrl = (raw: unknown): string | null | false => {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const full = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
  try {
    new URL(full);
    return full.length <= 500 ? full : false;
  } catch {
    return false;
  }
};

// Returns the row to save, or the message for a 400. A rating or topics left out are filled from the problems table when we know the problem.
async function readLogged(db: D1Database, body: LoggedBody, now: number) {
  const url = cleanUrl(body.url);
  const solutionUrl = cleanUrl(body.solutionUrl);
  if (url === false || solutionUrl === false) return 'That link does not look right';
  const link = url ? normaliseProblemLink(url) : null;
  const judge = link?.judge ?? body.judge ?? '';
  if (!(judge in LOGGED_JUDGES) && !(link?.platform && judge in JUDGES)) return 'Pick a judge';
  const known = link?.platform && link.problemId
    ? await db.prepare('SELECT name, rating, est_rating AS estimate, tags FROM problems WHERE platform = ? AND problem_id = ?').bind(link.platform, link.problemId).first<{ name: string | null; rating: number | string | null; estimate: number | null; tags: string | null }>()
    : null;
  const name = (typeof body.name === 'string' && body.name.trim()) || known?.name || link?.problemId || '';
  if (!name || name.length > 200) return 'Give the problem a name of up to 200 characters';
  const date = body.date ?? istDate(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(istDateStart(date))) return 'Pick a valid date';
  if (istDateStart(date) > now) return 'The date can’t be in the future';
  const rating = body.rating === undefined ? (typeof known?.rating === 'number' ? known.rating : (known?.estimate ?? null)) : body.rating;
  if (rating !== null && !(Number.isInteger(rating) && rating >= 0 && rating <= 5000)) return 'Rating must be a whole number from 0 to 5000';
  const topics = body.topics === undefined ? (known?.tags ? (JSON.parse(known.tags) as string[]) : []) : body.topics;
  if (!Array.isArray(topics) || topics.length > MAX_TOPICS || topics.some((t) => typeof t !== 'string' || !t.trim() || t.length > 40)) return `Up to ${MAX_TOPICS} topics, each up to 40 characters`;
  return { judge, platform: link?.platform ?? null, problemId: link?.problemId ?? null, name, url, solvedAt: istDateStart(date), rating, topics: topics.length ? JSON.stringify(topics.map((t) => t.trim())) : null, solutionUrl };
}

// The problem is already there as a synced solve or another logged row (not counting `self`).
const isDuplicate = (db: D1Database, userId: number, row: Exclude<Awaited<ReturnType<typeof readLogged>>, string>, self: number | null) =>
  db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM logged_problems WHERE user_id = ?1 AND id IS NOT ?2 AND ((platform = ?3 AND problem_id = ?4) OR (judge = ?5 AND lower(name) = lower(?6))))
           OR EXISTS (SELECT 1 FROM solves WHERE user_id = ?1 AND platform = ?3 AND problem_id = ?4) AS found`,
    )
    .bind(userId, self, row.platform, row.problemId, row.judge, row.name)
    .first<{ found: number }>();

const saved = (row: Exclude<Awaited<ReturnType<typeof readLogged>>, string>) => [row.judge, row.platform, row.problemId, row.name, row.url, row.solvedAt, row.rating, row.topics, row.solutionUrl];

solvedRoutes.post('/me/logged', async (c) => {
  const db = c.env.DB;
  const userId = c.get('user').id;
  const now = Math.floor(Date.now() / 1000);
  const row = await readLogged(db, await c.req.json<LoggedBody>(), now);
  if (typeof row === 'string') return c.json({ error: row }, 400);
  if ((await isDuplicate(db, userId, row, null))?.found) return c.json({ error: 'Already in your list' }, 409);
  const limit = (await getSettings(db, now)).logged_per_day;
  const today = await db.prepare('SELECT COUNT(*) AS n FROM logged_problems WHERE user_id = ? AND created_at >= ?').bind(userId, periodStart('day', now)).first<{ n: number }>();
  if ((today?.n ?? 0) >= limit) return c.json({ error: `You can log up to ${limit} problems a day` }, 429);
  const created = await db
    .prepare('INSERT INTO logged_problems (user_id, judge, platform, problem_id, name, url, solved_at, rating, topics, solution_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
    .bind(userId, ...saved(row), now)
    .first<{ id: number }>();
  return c.json({ id: created?.id }, 201);
});

solvedRoutes.patch('/me/logged/:id', async (c) => {
  const db = c.env.DB;
  const userId = c.get('user').id;
  const id = Number(c.req.param('id'));
  const owner = await db.prepare('SELECT user_id AS userId FROM logged_problems WHERE id = ?').bind(id).first<{ userId: number }>();
  if (!owner) return c.json({ error: 'Not found' }, 404);
  if (owner.userId !== userId) return c.json({ error: 'Only the member who logged it can change it' }, 403);
  const row = await readLogged(db, await c.req.json<LoggedBody>(), Math.floor(Date.now() / 1000));
  if (typeof row === 'string') return c.json({ error: row }, 400);
  if ((await isDuplicate(db, userId, row, id))?.found) return c.json({ error: 'Already in your list' }, 409);
  await db
    .prepare('UPDATE logged_problems SET judge = ?, platform = ?, problem_id = ?, name = ?, url = ?, solved_at = ?, rating = ?, topics = ?, solution_url = ? WHERE id = ?')
    .bind(...saved(row), id)
    .run();
  return c.json({ ok: true });
});

solvedRoutes.delete('/me/logged/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const owner = await c.env.DB.prepare('SELECT user_id AS userId FROM logged_problems WHERE id = ?').bind(id).first<{ userId: number }>();
  if (!owner) return c.json({ error: 'Not found' }, 404);
  if (owner.userId !== c.get('user').id) return c.json({ error: 'Only the member who logged it can remove it' }, 403);
  await c.env.DB.prepare('DELETE FROM logged_problems WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});
