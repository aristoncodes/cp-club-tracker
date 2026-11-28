import type { Context } from 'hono';
import { groupMembers, type GroupKind } from 'shared/groups';
import type { AppEnv } from './auth';

export type GroupRow = { id: number; name: string; kind: GroupKind; rule: string | null; memberIds: number[]; handles: string[] };

// Every group with its members worked out now: rule groups from today's year and rating, custom groups from their picks.
export async function loadGroups(db: D1Database, now: number): Promise<GroupRow[]> {
  const [groups, users, picked, handles] = await db.batch<Record<string, any>>([
    db.prepare('SELECT id, name, kind, rule FROM groups ORDER BY id'),
    db.prepare(`SELECT id, batch_year AS batchYear, kind, cf_rating AS cfRating FROM users WHERE active = 1 AND name != ''`),
    db.prepare('SELECT group_id AS groupId, user_id AS userId FROM group_members'),
    db.prepare('SELECT group_id AS groupId, cf_handle AS handle FROM group_handles ORDER BY cf_handle'),
  ]);
  const active = new Set<number>(users.results.map((u) => u.id));
  return groups.results.map((g) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    rule: g.rule,
    memberIds: groupMembers(g as GroupRow, users.results as any, now, picked.results.filter((p) => p.groupId === g.id && active.has(p.userId)).map((p) => p.userId)),
    handles: handles.results.filter((h) => h.groupId === g.id).map((h) => h.handle),
  }));
}

// The one rule for what a coach may see in Members and Attendance: members of any group that is the target of a non-hidden assignment. Admins see everyone (null).
// The assignments table arrives with migration 0028 (task 69). Until it exists nothing is targeted, so a coach sees no members; task 69 deletes the table check.
export async function coachScope(c: Context<AppEnv>): Promise<Set<number> | null> {
  if (c.get('user').role === 'admin') return null;
  const db = c.env.DB;
  const table = await db.prepare(`SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'assignments'`).first();
  if (!table) return new Set();
  const { results } = await db.prepare('SELECT DISTINCT group_id AS id FROM assignments WHERE hidden = 0').all<{ id: number }>();
  const targeted = new Set(results.map((r) => r.id));
  const groups = await loadGroups(db, Math.floor(Date.now() / 1000));
  return new Set(groups.filter((g) => targeted.has(g.id)).flatMap((g) => g.memberIds));
}
