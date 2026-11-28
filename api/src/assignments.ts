import { Hono } from 'hono';
import { judgeName } from 'shared/judges';
import type { Settings } from 'shared/settings';
import { formatIST, istDateStart, periodStart } from 'shared/time';
import type { AssignmentSync, IngestAssignment } from 'shared/types';
import { adminWrite } from './admin-write';
import type { AppEnv, Bindings } from './auth';
import { loadGroups } from './coach';
import { dispatchWorkflow } from './cron';
import { pushUsers } from './push';
import { getSettings } from './settings';

const DAY = 86400;
const HOUR = 3600;

// The last day of the deadline counts in full, so due_at is the IST midnight that ends it.
const defaultDue = (now: number, settings: Settings) => (settings.assignment_default_due ? periodStart('day', now) + (settings.assignment_default_days + 1) * DAY : null);
const dueText = (dueAt: number | null) => (dueAt === null ? '' : `, due ${formatIST(dueAt - 1).split(' · ')[0]}`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type Existing = { id: number; externalId: string; title: string; hidden: number; sentAt: number | null };
type ExistingProblem = { assignmentId: number; key: string; position: number; manual: number };
export type AssignmentSummary = { new: number; changed: number; unchanged: number; gone: number; problems: number; added: number };

const key = (p: { platform: string; problemId: string }) => `${p.platform}:${p.problemId}`;

// The coach's CP Ladder username: a text row in `settings` (see 0028).
export const cpladderOwner = async (db: D1Database) => (await db.prepare(`SELECT value FROM settings WHERE key = 'cpladder_owner'`).first<{ value: string }>())?.value ?? '';

// Writes only what changed. A new assignment lands on All members and flagged; its push waits for the cron (sendNewAssignmentPushes), so the group can still be fixed.
export async function ingestAssignments(env: Bindings, body: AssignmentSync, now: number): Promise<AssignmentSummary | null> {
  const db = env.DB;
  const record = (ok: number, summary: AssignmentSummary | null, error: string | null) =>
    db.prepare('INSERT INTO cpladder_syncs (started_at, finished_at, ok, summary, error) VALUES (?, ?, ?, ?, ?)').bind(body.startedAt, now, ok, summary && JSON.stringify(summary), error);
  if (body.error !== undefined || !body.assignments) {
    await record(0, null, body.error ?? 'No assignments were sent').run();
    return null;
  }
  const settings = await getSettings(db, now);
  const [existing, existingProblems] = await db.batch<Existing | ExistingProblem>([
    db.prepare(`SELECT id, external_id AS externalId, title, hidden, sent_at AS sentAt FROM assignments WHERE source = 'cpladder'`),
    db.prepare(`SELECT assignment_id AS assignmentId, platform || ':' || problem_id AS key, position, manual FROM assignment_problems`),
  ]);
  const known = new Map((existing.results as Existing[]).map((a) => [a.externalId, a]));
  const summary: AssignmentSummary = { new: 0, changed: 0, unchanged: 0, gone: 0, problems: 0, added: 0 };
  const statements: D1PreparedStatement[] = [];
  const addedPushes: { id: number; added: number }[] = [];

  const upsertProblems = db.prepare(
    `INSERT INTO problems (platform, problem_id, name, url, est_rating, confidence)
     SELECT json_extract(value, '$.platform'), json_extract(value, '$.problemId'), json_extract(value, '$.name'), json_extract(value, '$.url'), json_extract(value, '$.estRating'), json_extract(value, '$.confidence')
     FROM json_each(?) WHERE true
     ON CONFLICT (platform, problem_id) DO UPDATE SET name = COALESCE(name, excluded.name), url = COALESCE(url, excluded.url),
       est_rating = COALESCE(est_rating, excluded.est_rating), confidence = COALESCE(confidence, excluded.confidence)
     WHERE name IS NULL OR url IS NULL OR est_rating IS NULL`,
  );
  const upsertLinks = db.prepare(
    `INSERT INTO assignment_problems (assignment_id, platform, problem_id, position, manual, added_at)
     SELECT (SELECT id FROM assignments WHERE source = 'cpladder' AND external_id = ?1), json_extract(value, '$.platform'), json_extract(value, '$.problemId'), CAST(key AS INTEGER), json_extract(value, '$.manual'), ?2
     FROM json_each(?3) WHERE true
     ON CONFLICT (assignment_id, platform, problem_id) DO UPDATE SET position = excluded.position, manual = excluded.manual
     WHERE position IS NOT excluded.position OR manual IS NOT excluded.manual`,
  );
  const problemsJson = (a: IngestAssignment) => JSON.stringify(a.problems);

  for (const a of body.assignments) {
    summary.problems += a.problems.length;
    const before = known.get(a.externalId);
    if (!before) {
      summary.new += 1;
      statements.push(
        db
          .prepare(`INSERT INTO assignments (external_id, title, group_id, due_at, bonus, arrived_at, flagged) VALUES (?, ?, (SELECT id FROM groups WHERE kind = 'all'), ?, ?, ?, 'group')`)
          .bind(a.externalId, a.title, defaultDue(now, settings), settings.assignment_bonus, now),
        upsertProblems.bind(problemsJson(a)),
        upsertLinks.bind(a.externalId, now, problemsJson(a)),
      );
      continue;
    }
    const mine = (existingProblems.results as ExistingProblem[]).filter((p) => p.assignmentId === before.id);
    const incoming = new Set(a.problems.map(key));
    const added = a.problems.filter((p) => !mine.some((m) => m.key === key(p)));
    const removed = mine.filter((m) => !incoming.has(m.key));
    const moved = a.problems.some((p, i) => mine.some((m) => m.key === key(p) && (m.position !== i || m.manual !== (p.manual ? 1 : 0))));
    if (before.title === a.title && !before.hidden && !added.length && !removed.length && !moved) {
      summary.unchanged += 1;
      continue;
    }
    summary.changed += 1;
    summary.added += added.length;
    statements.push(db.prepare('UPDATE assignments SET title = ?, hidden = 0 WHERE id = ?').bind(a.title, before.id));
    if (removed.length) statements.push(db.prepare(`DELETE FROM assignment_problems WHERE assignment_id = ? AND platform || ':' || problem_id IN (SELECT value FROM json_each(?))`).bind(before.id, JSON.stringify(removed.map((m) => m.key))));
    if (added.length || moved) statements.push(upsertProblems.bind(problemsJson(a)), upsertLinks.bind(a.externalId, now, problemsJson(a)));
    if (added.length && before.sentAt !== null) addedPushes.push({ id: before.id, added: added.length });
  }
  const seen = new Set(body.assignments.map((a) => a.externalId));
  const gone = [...known.values()].filter((a) => !seen.has(a.externalId) && !a.hidden);
  summary.gone = gone.length;
  if (gone.length) statements.push(db.prepare('UPDATE assignments SET hidden = 1 WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone.map((a) => a.id))));
  await db.batch([...statements, record(1, summary, null)]);

  if (addedPushes.length && settings.assignment_push) {
    const groups = await loadGroups(db, now);
    const { results } = await db.prepare('SELECT id, title, group_id AS groupId FROM assignments WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(addedPushes.map((p) => p.id))).all<{ id: number; title: string; groupId: number }>();
    for (const push of addedPushes) {
      const assignment = results.find((r) => r.id === push.id);
      const members = groups.find((g) => g.id === assignment?.groupId)?.memberIds ?? [];
      await pushUsers(env, `assignment_added_${push.id}`, members.map((userId) => ({ userId, title: plural(push.added, 'new problem'), body: `in ${assignment?.title}`, data: { path: '/practice' } })), { preference: 'notify_assignments' });
    }
  }
  return summary;
}

// Pushes each new assignment once, `assignment_push_delay_minutes` after it arrived, to the group as it is then.
export async function sendNewAssignmentPushes(env: Bindings, now: number, settings: Settings): Promise<void> {
  const { results } = await env.DB.prepare(
    `UPDATE assignments SET sent_at = ?1 WHERE sent_at IS NULL AND hidden = 0 AND arrived_at + ?2 * 60 <= ?1
     RETURNING id, title, group_id AS groupId, due_at AS dueAt, (SELECT COUNT(*) FROM assignment_problems WHERE assignment_id = assignments.id) AS problems`,
  )
    .bind(now, settings.assignment_push_delay_minutes)
    .all<{ id: number; title: string; groupId: number; dueAt: number | null; problems: number }>();
  if (!results.length || !settings.assignment_push) return;
  const groups = await loadGroups(env.DB, now);
  for (const a of results) {
    const members = groups.find((g) => g.id === a.groupId)?.memberIds ?? [];
    await pushUsers(env, `assignment_new_${a.id}`, members.map((userId) => ({ userId, title: 'New from your coach', body: `${a.title} · ${plural(a.problems, 'problem')}${dueText(a.dueAt)}`, data: { path: '/practice' } })), { preference: 'notify_assignments' });
  }
}

// The sync time, then every hour until the cut-off (IST minutes of the day).
export function isSyncMinute(now: number, settings: Settings): boolean {
  const minute = Math.floor((now - periodStart('day', now)) / 60);
  return minute >= settings.assignment_sync_minute && minute <= settings.assignment_sync_until_minute && (minute - settings.assignment_sync_minute) % (HOUR / 60) === 0;
}

// A sync minute with no successful sync yet today: the daily run, or its hourly retry.
export async function assignmentSyncDue(db: D1Database, now: number, settings: Settings): Promise<boolean> {
  if (!isSyncMinute(now, settings)) return false;
  return !(await db.prepare('SELECT 1 FROM cpladder_syncs WHERE ok = 1 AND finished_at >= ?').bind(periodStart('day', now)).first());
}

// What counts as done: a synced solve of the problem, or for a `manual` problem a logged row (by id, or by the link when the judge gave none). Never stored.
const DONE = `
  SELECT ap.assignment_id AS assignmentId, s.user_id AS userId, ap.platform || ':' || ap.problem_id AS key, s.assignment_bonus AS bonus, s.solved_at AS at
  FROM assignment_problems ap JOIN solves s ON s.platform = ap.platform AND s.problem_id = ap.problem_id
  WHERE ap.assignment_id IN (SELECT value FROM json_each(?1))
  UNION
  SELECT ap.assignment_id, l.user_id, ap.platform || ':' || ap.problem_id, 0, l.created_at
  FROM assignment_problems ap LEFT JOIN problems p ON p.platform = ap.platform AND p.problem_id = ap.problem_id
  JOIN logged_problems l ON (l.platform = ap.platform AND l.problem_id = ap.problem_id) OR (p.url IS NOT NULL AND l.url = p.url)
  WHERE ap.manual = 1 AND ap.assignment_id IN (SELECT value FROM json_each(?1))`;

type DoneCount = { assignmentId: number; userId: number; done: number };

// How many problems each member has done, per assignment.
export async function doneCounts(db: D1Database, assignmentIds: number[]): Promise<DoneCount[]> {
  const { results } = await db.prepare(`SELECT assignmentId, userId, COUNT(DISTINCT key) AS done FROM (${DONE}) GROUP BY assignmentId, userId`).bind(JSON.stringify(assignmentIds)).all<DoneCount>();
  return results;
}

const finishedCount = (counts: DoneCount[], assignmentId: number, members: number[], total: number) =>
  total === 0 ? 0 : counts.filter((r) => r.assignmentId === assignmentId && r.done >= total && members.includes(r.userId)).length;

const clock = () => Math.floor(Date.now() / 1000);

// The next time the cron will dispatch the job: today's sync time or an hourly retry while today has no successful sync, otherwise tomorrow.
function nextSyncAt(now: number, settings: Settings, syncedToday: boolean): number {
  const day = periodStart('day', now);
  const first = day + settings.assignment_sync_minute * 60;
  if (syncedToday) return first + DAY;
  for (let at = first; at <= day + settings.assignment_sync_until_minute * 60; at += HOUR) if (at > now) return at;
  return first + DAY;
}

const SWITCHES = { push: 'assignment_push', reminders: 'assignment_reminders', defaultDue: 'assignment_default_due', home: 'assignment_home' } as const;

type PatchBody = { groupId?: number; dueDate?: string | null; bonus?: number };

export const coachAssignmentRoutes = new Hono<AppEnv>();

// Only Needs a look items count: assignments still waiting for a group.
coachAssignmentRoutes.get('/count', async (c) => c.json({ assignments: (await c.env.DB.prepare('SELECT COUNT(*) AS n FROM assignments WHERE hidden = 0 AND flagged IS NOT NULL').first<{ n: number }>())?.n ?? 0 }));

coachAssignmentRoutes.get('/', async (c) => {
  const db = c.env.DB;
  const now = clock();
  const settings = await getSettings(db, now);
  const day = periodStart('day', now);
  const [list, pushed, run, manual, ranNow] = await db.batch<Record<string, any>>([
    db
      .prepare(
        `SELECT a.id, a.title, a.group_id AS groupId, a.due_at AS dueAt, a.bonus, a.arrived_at AS arrivedAt, a.flagged, a.sent_at AS sentAt,
           (SELECT COUNT(*) FROM assignment_problems WHERE assignment_id = a.id) AS problems,
           (SELECT COUNT(*) FROM assignment_problems WHERE assignment_id = a.id AND added_at >= ?1 AND added_at > a.arrived_at) AS added,
           (SELECT group_concat(DISTINCT platform) FROM assignment_problems WHERE assignment_id = a.id) AS platforms
         FROM assignments a WHERE a.hidden = 0 ORDER BY a.arrived_at DESC, a.id DESC`,
      )
      .bind(day),
    db.prepare(`SELECT type, COUNT(*) AS n FROM push_log WHERE type LIKE 'assignment_new_%' GROUP BY type`),
    db.prepare('SELECT finished_at AS at, ok, summary, error, (SELECT MAX(finished_at) FROM cpladder_syncs WHERE ok = 1) AS lastOk FROM cpladder_syncs ORDER BY id DESC LIMIT 1'),
    db.prepare(
      `SELECT a.id, a.title, COALESCE(p.name, ap.problem_id) AS name FROM assignment_problems ap JOIN assignments a ON a.id = ap.assignment_id
       LEFT JOIN problems p ON p.platform = ap.platform AND p.problem_id = ap.problem_id WHERE ap.manual = 1 AND a.hidden = 0 ORDER BY a.id, ap.position`,
    ),
    db.prepare(`SELECT MAX(at) AS at FROM audit_log WHERE action = 'ran assignment sync'`),
  ]);
  const groups = await loadGroups(db, now);
  const counts = await doneCounts(db, list.results.map((a) => a.id));
  const last = run.results[0];
  return c.json({
    now,
    sync: {
      run: last ? { at: last.at, ok: !!last.ok, summary: last.summary ? JSON.parse(last.summary) : null, error: last.error } : null,
      nextAt: nextSyncAt(now, settings, (last?.lastOk ?? 0) >= day),
      cooldownUntil: (ranNow.results[0]?.at ?? 0) + settings.assignment_sync_cooldown_minutes * 60,
    },
    switches: Object.fromEntries(Object.entries(SWITCHES).map(([name, key]) => [name, !!settings[key]])),
    groups: groups.map((g) => ({ id: g.id, name: g.name, members: g.memberIds.length })),
    assignments: list.results.map((a) => {
      const members = groups.find((g) => g.id === a.groupId)?.memberIds ?? [];
      return {
        id: a.id,
        title: a.title,
        groupId: a.groupId,
        dueAt: a.dueAt,
        bonus: a.bonus,
        problems: a.problems,
        judges: String(a.platforms ?? '').split(',').filter(Boolean).map(judgeName),
        tag: a.arrivedAt >= day ? 'new' : a.added > 0 ? 'added' : 'live',
        added: a.added,
        flagged: !!a.flagged,
        sentAt: a.sentAt,
        pushedTo: pushed.results.find((p) => p.type === `assignment_new_${a.id}`)?.n ?? 0,
        finished: finishedCount(counts, a.id, members, a.problems),
        members: members.length,
      };
    }),
    manual: [...new Set(manual.results.map((r) => r.id))].map((id) => {
      const rows = manual.results.filter((r) => r.id === id);
      return { id, title: rows[0].title, problems: rows.map((r) => r.name) };
    }),
  });
});

coachAssignmentRoutes.patch('/:id', async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const row = await db.prepare('SELECT title, group_id AS groupId, due_at AS dueAt, bonus FROM assignments WHERE id = ? AND hidden = 0').bind(id).first<{ title: string; groupId: number; dueAt: number | null; bonus: number }>();
  if (!row) return c.json({ error: 'Assignment not found' }, 404);
  const body = await c.req.json<PatchBody>();
  const groupId = body.groupId ?? row.groupId;
  if (!Number.isInteger(groupId) || !(await db.prepare('SELECT 1 FROM groups WHERE id = ?').bind(groupId).first())) return c.json({ error: 'Pick a group' }, 400);
  const bonus = body.bonus ?? row.bonus;
  if (!Number.isInteger(bonus) || bonus < 0) return c.json({ error: 'The bonus must be a whole number, 0 or more' }, 400);
  let dueAt = row.dueAt;
  if (body.dueDate === null) dueAt = null;
  else if (body.dueDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) || Number.isNaN(istDateStart(body.dueDate))) return c.json({ error: 'Pick a valid deadline' }, 400);
    dueAt = istDateStart(body.dueDate) + DAY;
  }
  await adminWrite(c, { area: 'members', action: 'edited assignment', target: row.title, before: { groupId: row.groupId, dueAt: row.dueAt, bonus: row.bonus }, after: { groupId, dueAt, bonus } }, [
    db.prepare('UPDATE assignments SET group_id = ?, due_at = ?, bonus = ?, flagged = NULL WHERE id = ?').bind(groupId, dueAt, bonus, id),
  ]);
  return c.json({ ok: true });
});

// The four "when a new one arrives" switches change at once; only Rules changes wait for the next day.
coachAssignmentRoutes.put('/switches', async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const db = c.env.DB;
  const settings = await getSettings(db, clock());
  const names = Object.keys(SWITCHES) as (keyof typeof SWITCHES)[];
  if (!names.every((name) => typeof body[name] === 'boolean')) return c.json({ error: 'Send all four switches' }, 400);
  const changed = names.filter((name) => settings[SWITCHES[name]] !== Number(body[name]));
  if (!changed.length) return c.json({ ok: true });
  const save = db.prepare('UPDATE settings SET value = ?, pending_value = NULL, pending_from = NULL, updated_by = ?, updated_at = unixepoch() WHERE key = ?');
  await adminWrite(
    c,
    changed.map((name) => ({ area: 'rules' as const, action: 'changed rule', target: SWITCHES[name], before: settings[SWITCHES[name]], after: Number(body[name]) })),
    changed.map((name) => save.bind(Number(body[name]), c.get('user').id, SWITCHES[name])),
  );
  return c.json({ ok: true });
});

// The last request is in the audit log, so the cooldown needs no column of its own.
coachAssignmentRoutes.post('/sync', async (c) => {
  const now = clock();
  const settings = await getSettings(c.env.DB, now);
  const last = await c.env.DB.prepare(`SELECT MAX(at) AS at FROM audit_log WHERE action = 'ran assignment sync'`).first<{ at: number | null }>();
  const wait = (last?.at ?? 0) + settings.assignment_sync_cooldown_minutes * 60 - now;
  if (wait > 0) return c.json({ error: `A sync was just started. Try again in ${Math.ceil(wait / 60)} min.` }, 429);
  await adminWrite(c, { area: 'communicate', action: 'ran assignment sync' }, []);
  try {
    await dispatchWorkflow(c.env, 'sync-cpladder.yml');
  } catch {
    return c.json({ error: 'The sync could not be started. Try again in a few minutes.' }, 502);
  }
  return c.json({ ok: true });
});
