import { Hono } from 'hono';
import { PRESETS, solvedByFrom } from 'shared/designer';
import { adminWrite } from './admin-write';
import type { AppEnv } from './auth';
import { loadGroups } from './coach';

const FRESH_DAYS = 90;
const MAX_PROBLEMS = 12;
const MIN_MINUTES = 30;
const MAX_MINUTES = 300;
const clock = () => Math.floor(Date.now() / 1000);

type Slot = { topic?: string | null; locked?: string | null };
type Found = { problemId: string; name: string; rating: number | null; url: string; solvedBy: number };

// `solvedBy` counts members of the group (?1) who solved the problem, from synced solves and imported history.
const SELECT = `SELECT p.problem_id AS problemId, p.name, COALESCE(p.rating, p.est_rating) AS rating, p.url,
  (SELECT COUNT(*) FROM (SELECT s.user_id FROM solves s WHERE s.platform = 'cf' AND s.problem_id = p.problem_id AND s.user_id IN (SELECT value FROM json_each(?1))
     UNION SELECT h.user_id FROM cf_history h WHERE h.problem_id = p.problem_id AND h.user_id IN (SELECT value FROM json_each(?1)))) AS solvedBy
  FROM problems p WHERE p.platform = 'cf'`;

export const designerRoutes = new Hono<AppEnv>();

// Picks only; nothing is written. One query per unlocked slot, and another for each step the "already solved by" setting loosens.
designerRoutes.post('/pick', async (c) => {
  const { preset, groupId, solvedBy, slots = [] } = await c.req.json<{ preset?: string; groupId?: number; solvedBy?: number; slots?: Slot[] }>();
  const ranges = PRESETS[preset ?? ''];
  if (!ranges) return c.json({ error: 'Pick Div. 4, 3, 2 or 1' }, 400);
  const levels = solvedByFrom(solvedBy ?? -1);
  if (levels[0] !== solvedBy) return c.json({ error: 'Already solved by must be 0, 1 or 3' }, 400);
  const db = c.env.DB;
  const group = (await loadGroups(db, clock())).find((g) => g.id === groupId);
  if (!group) return c.json({ error: 'Group not found' }, 404);
  const members = JSON.stringify(group.memberIds);
  const locked = ranges.map((_, i) => slots[i]?.locked ?? null);
  const used = locked.filter((id): id is string => !!id);
  const lockedRows = new Map<string, Found>();
  for (const id of used) {
    const row = await db.prepare(`${SELECT} AND p.problem_id = ?2`).bind(members, id).first<Found>();
    if (!row) return c.json({ error: `${id} is not a Codeforces problem we know` }, 400);
    lockedRows.set(id, row);
  }
  const cutoff = clock() - FRESH_DAYS * 86400;
  const out = [];
  for (const [i, [min, max]] of ranges.entries()) {
    const topic = slots[i]?.topic || null;
    const slot = { index: String.fromCharCode(65 + i), min, max, topic };
    if (locked[i]) {
      out.push({ ...slot, locked: true, loosened: false, problem: lockedRows.get(locked[i]!) });
      continue;
    }
    let problem: Found | null = null;
    let allowed = levels[0];
    for (const level of levels) {
      allowed = level;
      problem = await db
        .prepare(
          `${SELECT} AND COALESCE(p.rating, p.est_rating) BETWEEN ?2 AND ?3
           AND (?4 IS NULL OR EXISTS (SELECT 1 FROM problem_topics t WHERE t.platform = 'cf' AND t.problem_id = p.problem_id AND t.topic_id = ?4))
           AND p.problem_id NOT IN (SELECT value FROM json_each(?5))
           AND NOT EXISTS (SELECT 1 FROM contests k WHERE k.platform = 'cf' AND k.start_at > ?6 AND p.problem_id GLOB k.external_id || '[A-Z]*')
           AND solvedBy <= ?7 ORDER BY RANDOM() LIMIT 1`,
        )
        .bind(members, min, max, topic, JSON.stringify(used), cutoff, level)
        .first<Found>();
      if (problem) break;
    }
    if (problem) used.push(problem.problemId);
    out.push({ ...slot, locked: false, loosened: !!problem && allowed > solvedBy!, problem });
  }
  return c.json({ members: group.memberIds.length, slots: out });
});

// A club virtual from the chosen problems. `cf_contest_id` 0 marks a designed set; its cells are named by slot letter.
designerRoutes.post('/schedule', async (c) => {
  const { groupId, startAt, minutes, counts, problems } = await c.req.json<{ groupId?: number; startAt?: number; minutes?: number; counts?: boolean; problems?: string[] }>();
  if (!Number.isInteger(startAt) || !Number.isInteger(minutes)) return c.json({ error: 'A start time and a length are required' }, 400);
  if (startAt! <= clock()) return c.json({ error: 'The start time must be in the future' }, 400);
  if (minutes! < MIN_MINUTES || minutes! > MAX_MINUTES) return c.json({ error: `The length must be ${MIN_MINUTES} to ${MAX_MINUTES} minutes` }, 400);
  if (!Array.isArray(problems) || !problems.length || problems.length > MAX_PROBLEMS || new Set(problems).size !== problems.length) return c.json({ error: `Pick 1 to ${MAX_PROBLEMS} different problems` }, 400);
  const db = c.env.DB;
  const group = (await loadGroups(db, clock())).find((g) => g.id === groupId);
  if (!group) return c.json({ error: 'Group not found' }, 404);
  const { results } = await db.prepare(`SELECT problem_id AS problemId, name FROM problems WHERE platform = 'cf' AND problem_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(problems)).all<{ problemId: string; name: string }>();
  const names = new Map(results.map((p) => [p.problemId, p.name]));
  if (problems.some((id) => !names.has(id))) return c.json({ error: 'A problem is not one we know' }, 400);
  const externalId = `d${startAt}-${group.id}`;
  if (await db.prepare(`SELECT 1 AS found FROM contests WHERE platform = 'cf' AND external_id = ?`).bind(externalId).first()) return c.json({ error: 'That virtual is already scheduled' }, 409);
  const name = `Club contest · ${group.name}`;
  const set = problems.map((problemId, i) => ({ index: String.fromCharCode(65 + i), name: names.get(problemId), problemId }));
  const [created] = await adminWrite(c, { area: 'contests', action: 'scheduled designed club virtual', target: name, after: { startAt, minutes, counts: !!counts, problems } }, [
    db
      .prepare(`INSERT INTO contests (platform, external_id, name, url, start_at, end_at, counts, kind) VALUES ('cf', ?, ?, 'https://codeforces.com/problemset', ?, ?, ?, 'virtual') RETURNING id`)
      .bind(externalId, name, startAt, startAt! + minutes! * 60, counts ? 1 : 0),
    db.prepare(`INSERT INTO virtual_contests (contest_id, cf_contest_id, problems) VALUES ((SELECT id FROM contests WHERE platform = 'cf' AND external_id = ?), 0, ?)`).bind(externalId, JSON.stringify(set)),
  ]);
  return c.json({ id: (created.results[0] as { id: number }).id });
});
