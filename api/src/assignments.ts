import type { Settings } from 'shared/settings';
import { formatIST, periodStart } from 'shared/time';
import type { AssignmentSync, IngestAssignment } from 'shared/types';
import type { Bindings } from './auth';
import { loadGroups } from './coach';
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
