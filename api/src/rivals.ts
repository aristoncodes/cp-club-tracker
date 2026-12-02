import { Hono } from 'hono';
import { istDay, periodStart } from 'shared/time';
import { requireUser, type AppEnv, type Bindings } from './auth';
import { pushUsers } from './push';
import { adjustmentSum } from './records';

export const shouldPushPassed = (wasAhead: boolean, isAhead: boolean, lastPushDay: number | null, today: number) => !wasAhead && isAhead && lastPushDay !== today;

// Points and solves come from daily_points (the week starts at an IST midnight, ?3 is its day).
function weekStats(db: D1Database, userId: number, week: number): D1PreparedStatement {
  return db
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(points), 0) FROM daily_points WHERE user_id = ?1 AND day >= ?3) + ${adjustmentSum('?1', '?2')} AS points,
         (SELECT COALESCE(SUM(solves), 0) FROM daily_points WHERE user_id = ?1 AND day >= ?3) AS solves,
         (SELECT COUNT(*) FROM attendance a JOIN contests c ON c.id = a.contest_id WHERE a.user_id = ?1 AND a.status = 'present' AND c.start_at >= ?2) AS contests,
         (SELECT COUNT(*) FROM duels WHERE winner_id = ?1 AND finished_at >= ?2) AS duels`,
    )
    .bind(userId, week, istDay(week));
}

export const rivalRoutes = new Hono<AppEnv>();
rivalRoutes.use(requireUser);

rivalRoutes.get('/', async (c) => {
  const db = c.env.DB;
  const userId = c.get('user').id;
  const rival = await db
    .prepare(
      `SELECT r.id, r.name, r.username FROM users u JOIN users r ON r.id = u.rival_id
       WHERE u.id = ? AND r.active = 1`,
    )
    .bind(userId)
    .first<{ id: number; name: string; username: string | null }>();
  if (!rival) return c.json({ rival: null });
  const week = periodStart('week', Math.floor(Date.now() / 1000));
  const [mine, theirs] = await db.batch([weekStats(db, userId, week), weekStats(db, rival.id, week)]);
  return c.json({ rival, me: mine.results[0], them: theirs.results[0] });
});

rivalRoutes.put('/', async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const { userId } = await c.req.json<{ userId?: number }>();
  if (!Number.isInteger(userId) || userId === user.id) return c.json({ error: 'Choose someone else as your rival' }, 400);
  const target = await db.prepare('SELECT id FROM users WHERE id = ? AND active = 1').bind(userId!).first();
  if (!target) return c.json({ error: 'Student not found' }, 404);
  await db.batch([db.prepare('UPDATE users SET rival_id = ?1, rival_ahead = 0 WHERE id = ?2 AND rival_id IS NOT ?1').bind(userId!, user.id), forgetMarker(db)]);
  return c.json({ ok: true });
});

rivalRoutes.delete('/', async (c) => {
  await c.env.DB.batch([c.env.DB.prepare('UPDATE users SET rival_id = NULL, rival_ahead = 0 WHERE id = ?').bind(c.get('user').id), forgetMarker(c.env.DB)]);
  return c.json({ ok: true });
});

// The next check looks at every pair again.
const forgetMarker = (db: D1Database) => db.prepare(`UPDATE sync_state SET marker = NULL WHERE lane = 'rivals'`);

// Points change only when a solve row arrives, an adjustment is made or undone, or the week turns. The marker (week, newest solve row, adjustments) says which, so a run with
// nothing new reads a handful of rows, and a run with new solves rereads only the members who solved and the people who have them as a rival.
export async function checkRivals(env: Bindings, now: number): Promise<void> {
  const week = periodStart('week', now);
  const today = istDay(now);
  const db = env.DB;
  const [saved, newest, adjustments] = await db.batch<Record<string, string | number | null>>([
    db.prepare(`SELECT marker FROM sync_state WHERE lane = 'rivals'`),
    db.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM solves'),
    db.prepare(`SELECT COUNT(*) || ':' || COUNT(undone_at) || ':' || COALESCE(MAX(id), 0) AS sig FROM point_adjustments`),
  ]);
  const [savedWeek, savedRow, savedAdjustments] = String((saved.results[0] as { marker: string | null } | undefined)?.marker ?? '').split('|');
  const row = (newest.results[0] as { n: number }).n;
  const sig = (adjustments.results[0] as { sig: string }).sig;
  const marker = `${week}|${row}|${sig}`;
  const everyone = savedWeek !== String(week) || savedAdjustments !== sig || !savedRow;
  if (!everyone && Number(savedRow) === row) return;
  const { results: solvers } = everyone ? { results: [] } : await db.prepare('SELECT DISTINCT user_id AS id FROM solves WHERE rowid > ?').bind(Number(savedRow)).all<{ id: number }>();
  const who = JSON.stringify(solvers.map((s) => s.id));
  const { results } = await db
    .prepare(
      `SELECT u.id, u.rival_ahead AS wasAhead, u.rival_pushed_day AS pushedDay, r.username, r.name,
         ROUND((SELECT COALESCE(SUM(points), 0) FROM daily_points WHERE user_id = u.id AND day >= ?4) + ${adjustmentSum('u.id', '?1')}, 1) AS mine,
         ROUND((SELECT COALESCE(SUM(points), 0) FROM daily_points WHERE user_id = r.id AND day >= ?4) + ${adjustmentSum('r.id', '?1')}, 1) AS theirs
       FROM users u JOIN users r ON r.id = u.rival_id
       WHERE u.active = 1 AND r.active = 1 AND (?2 = 1 OR u.id IN (SELECT value FROM json_each(?3)) OR u.rival_id IN (SELECT value FROM json_each(?3)))`,
    )
    .bind(week, everyone ? 1 : 0, who, istDay(week))
    .all<{ id: number; wasAhead: number; pushedDay: number | null; username: string | null; name: string; mine: number; theirs: number }>();
  const changed = results.filter((row) => !!row.wasAhead !== row.theirs > row.mine);
  const save = db.prepare('UPDATE users SET rival_ahead = ?, rival_pushed_day = ? WHERE id = ?');
  const passed = changed.filter((row) => shouldPushPassed(!!row.wasAhead, row.theirs > row.mine, row.pushedDay, today));
  await db.batch([
    ...changed.map((row) => save.bind(row.theirs > row.mine ? 1 : 0, passed.includes(row) ? today : row.pushedDay, row.id)),
    db.prepare(`INSERT INTO sync_state (lane, marker) VALUES ('rivals', ?1) ON CONFLICT (lane) DO UPDATE SET marker = ?1`).bind(marker),
  ]);
  await pushUsers(
    env,
    'rival',
    passed.map((row) => ({ userId: row.id, title: 'Your rival passed you', body: `@${row.username ?? row.name} is ahead this week. Time to answer.`, data: { path: '/' } })),
    { preference: 'notify_rival' },
  );
}
