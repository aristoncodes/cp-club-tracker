import { Hono } from 'hono';
import { IST_OFFSET, istDay, pastFinalSince, periodStart, solveStreak } from 'shared/time';
import { requireUser, type AppEnv, type Bindings } from './auth';
import { pushUsers } from './push';
import { remember } from './memo';
import { biggestClimbers, weekRanks } from './routes';

const DAY = 86400;
const WEEK = 7 * DAY;
const STREAK_DAYS = 183;
const NEXT_CONTESTS = 4;

export async function sendRecapPush(env: Bindings): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id, name FROM users WHERE active = 1').all<{ id: number; name: string }>();
  await pushUsers(
    env,
    'recap',
    results.map((user) => ({ userId: user.id, title: 'Your week is in', body: `Your Sunday recap is ready, ${user.name.split(' ')[0]}.`, data: { path: '/recap' } })),
    { preference: 'notify_recap' },
  );
}

export const recapRoutes = new Hono<AppEnv>();
recapRoutes.use(requireUser);

recapRoutes.get('/', async (c) => {
  const userId = c.get('user').id;
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const week = Number(c.req.query('week')) || periodStart('week', now);
  const end = week + WEEK;
  // The member's own numbers for an earlier week are final, so they are kept under the member's key until PAST_FINAL_MINUTE; this week's are read live.
  const own = async () =>
    (
      await db.batch<Record<string, unknown>>([
        db.prepare('SELECT COUNT(*) AS solves FROM solves WHERE user_id = ? AND solved_at >= ? AND solved_at < ? AND points > 0').bind(userId, week, end),
        db
          .prepare(
            `SELECT s.rp, p.name FROM solves s LEFT JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id
             WHERE s.user_id = ? AND s.solved_at >= ? AND s.solved_at < ? AND s.points > 0 ORDER BY s.rp DESC LIMIT 1`,
          )
          .bind(userId, week, end),
        db.prepare(`SELECT COUNT(*) AS n FROM attendance a JOIN contests c ON c.id = a.contest_id WHERE a.user_id = ? AND a.status = 'present' AND c.start_at >= ? AND c.start_at < ?`).bind(userId, week, end),
        db
          .prepare(
            `SELECT t.value AS tag, COUNT(*) AS n FROM solves s JOIN problems p ON p.platform = s.platform AND p.problem_id = s.problem_id, json_each(p.tags) t
             WHERE s.user_id = ? AND s.solved_at >= ? AND s.solved_at < ? AND p.tags IS NOT NULL GROUP BY t.value ORDER BY n DESC, t.value LIMIT 1`,
          )
          .bind(userId, week, end),
        db
          .prepare(
            `SELECT COUNT(CASE WHEN winner_id = ?1 THEN 1 END) AS wins, COUNT(CASE WHEN status = 'won' AND winner_id != ?1 THEN 1 END) AS losses, COUNT(CASE WHEN status = 'draw' THEN 1 END) AS draws
             FROM duels WHERE (challenger_id = ?1 OR opponent_id = ?1) AND finished_at >= ?2 AND finished_at < ?3`,
          )
          .bind(userId, week, end),
        db
          .prepare(
            `SELECT g.target, g.min_rating AS minRating,
               (SELECT COUNT(*) FROM solves s WHERE s.user_id = g.user_id AND s.solved_at >= g.week_start AND s.solved_at < g.week_start + ${WEEK} AND s.points > 0 AND s.rp >= g.min_rating) AS done
             FROM goals g WHERE g.user_id = ? AND g.week_start = ?`,
          )
          .bind(userId, week),
        db
          .prepare(`SELECT id, name, platform, start_at AS startAt FROM contests WHERE (counts = 1 OR kind = 'virtual') AND start_at >= ? AND start_at < ? ORDER BY start_at LIMIT ${NEXT_CONTESTS}`)
          .bind(end, end + WEEK),
      ])
    ).map((result) => result.results);
  const [{ ranked, before }, [mine, hardest, contests, topic, duels, goal, upcoming], days] = await Promise.all([
    weekRanks(db, week, now),
    end <= periodStart('day', now) ? remember(db, `recap:${userId}:${week}`, pastFinalSince(now), now, own) : own(),
    db.prepare(`SELECT (solved_at + ${IST_OFFSET}) / ${DAY} AS day FROM solves WHERE user_id = ? AND solved_at >= ? GROUP BY day`).bind(userId, now - STREAK_DAYS * DAY).all<{ day: number }>(),
  ]);
  const me = ranked.find((row) => row.userId === userId);
  const earlier = before.find((row) => row.userId === userId);
  const climber = biggestClimbers(ranked, before)[0] ?? null;
  const top = ranked[0] ?? null;
  return c.json({
    week,
    points: me?.points ?? 0,
    rank: me?.rank ?? null,
    rankChange: me && earlier ? earlier.rank - me.rank : null,
    solves: (mine[0] as { solves: number }).solves,
    hardest: hardest[0] ?? null,
    contests: (contests[0] as { n: number }).n,
    streak: solveStreak(days.results.map((row) => row.day), istDay(now)),
    topTopic: (topic[0] as { tag: string } | undefined)?.tag ?? null,
    duels: duels[0],
    goal: goal[0] ?? null,
    shoutout: climber ? { kind: 'climber', userId: climber.userId, name: climber.name, username: climber.username, gained: climber.gained } : top ? { kind: 'top', userId: top.userId, name: top.name, username: top.username, gained: 0 } : null,
    upcoming,
  });
});
