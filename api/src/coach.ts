import { Hono, type Context } from 'hono';
import { GROUP_UPDATES, groupMembers, type GroupKind } from 'shared/groups';
import { adminWrite } from './admin-write';
import type { AppEnv } from './auth';
import { remember } from './memo';

const NAME_MAX = 60;
const CF_HANDLE = /^[A-Za-z0-9_.-]{3,24}$/;
const clock = () => Math.floor(Date.now() / 1000);

export type GroupRow = { id: number; name: string; kind: GroupKind; rule: string | null; memberIds: number[]; handles: string[] };

// The rows behind the groups are the same for everyone and read on every Problems and Practice visit, so they are kept (memo.ts). Coach and admin edits and the
// rating jobs clear them; a member's own profile change (year, kind) shows within GROUP_ROWS_SECONDS.
const GROUP_ROWS_SECONDS = 600;

// Every group with its members worked out now: rule groups from today's year and rating, custom groups from their picks.
export async function loadGroups(db: D1Database, now: number): Promise<GroupRow[]> {
  const [groups, users, picked, handles] = await remember(db, 'groups', now - GROUP_ROWS_SECONDS, now, async () =>
    (
      await db.batch<Record<string, any>>([
        db.prepare('SELECT id, name, kind, rule FROM groups ORDER BY id'),
        db.prepare(`SELECT id, batch_year AS batchYear, kind, cf_rating AS cfRating FROM users WHERE active = 1 AND name != ''`),
        db.prepare('SELECT group_id AS groupId, user_id AS userId FROM group_members'),
        db.prepare('SELECT group_id AS groupId, cf_handle AS handle FROM group_handles ORDER BY cf_handle'),
      ])
    ).map((result) => result.results),
  );
  const active = new Set<number>(users.map((u) => u.id));
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    rule: g.rule,
    memberIds: groupMembers(g as GroupRow, users as any, now, picked.filter((p) => p.groupId === g.id && active.has(p.userId)).map((p) => p.userId)),
    handles: handles.filter((h) => h.groupId === g.id).map((h) => h.handle),
  }));
}

// The one rule for what a coach may see in Members and Attendance: members of any group that is the target of a non-hidden assignment. Admins see everyone (null).
export async function coachScope(c: Context<AppEnv>): Promise<Set<number> | null> {
  if (c.get('user').role === 'admin') return null;
  const db = c.env.DB;
  const { results } = await db.prepare('SELECT DISTINCT group_id AS id FROM assignments WHERE hidden = 0').all<{ id: number }>();
  const targeted = new Set(results.map((r) => r.id));
  const groups = await loadGroups(db, Math.floor(Date.now() / 1000));
  return new Set(groups.filter((g) => targeted.has(g.id)).flatMap((g) => g.memberIds));
}

type GroupBody = { name?: string; memberIds?: number[]; handles?: string[] };

export const coachRoutes = new Hono<AppEnv>();

coachRoutes.get('/groups', async (c) => {
  const db = c.env.DB;
  const [groups, people] = await Promise.all([
    loadGroups(db, clock()),
    db.prepare(`SELECT id, COALESCE(NULLIF(username, ''), name) AS name FROM users WHERE active = 1 AND name != '' ORDER BY name`).all(),
  ]);
  return c.json({
    people: people.results,
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      kind: g.kind,
      updates: GROUP_UPDATES[g.kind],
      members: g.memberIds.length,
      handles: g.handles,
      ...(g.kind === 'custom' ? { memberIds: g.memberIds } : {}),
    })),
  });
});

// Picked members plus pasted Codeforces handles. A handle that belongs to a member makes them a member; the rest are kept as handles for the contest designer's "already solved" check.
async function pickPeople(db: D1Database, body: GroupBody, keep?: GroupRow): Promise<{ error: string } | { memberIds: number[]; handles: string[] }> {
  const ids = body.memberIds ?? keep?.memberIds ?? [];
  const pasted = [...new Set((body.handles ?? keep?.handles ?? []).map((h) => String(h).trim()).filter(Boolean))];
  if (!ids.every(Number.isInteger)) return { error: 'Invalid members' };
  const bad = pasted.find((h) => !CF_HANDLE.test(h));
  if (bad) return { error: `"${bad}" is not a Codeforces handle` };
  const [members, owners] = await db.batch<{ id: number; handle?: string }>([
    db.prepare(`SELECT id FROM users WHERE active = 1 AND name != '' AND id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)),
    db
      .prepare(`SELECT h.user_id AS id, lower(h.handle) AS handle FROM handles h JOIN users u ON u.id = h.user_id WHERE h.platform = 'cf' AND u.active = 1 AND lower(h.handle) IN (SELECT lower(value) FROM json_each(?))`)
      .bind(JSON.stringify(pasted)),
  ]);
  const owned = new Set(owners.results.map((r) => r.handle));
  const memberIds = [...new Set([...members.results.map((r) => r.id), ...owners.results.map((r) => r.id)])];
  const handles = pasted.filter((h) => !owned.has(h.toLowerCase()));
  if (memberIds.length + handles.length === 0) return { error: 'Add at least one member or handle' };
  return { memberIds, handles };
}

// 'new' is the group inserted just before in the same batch.
function fillGroup(db: D1Database, group: number | 'new', memberIds: number[], handles: string[]): D1PreparedStatement[] {
  const id = group === 'new' ? '(SELECT MAX(id) FROM groups)' : group;
  return [
    db.prepare(`INSERT INTO group_members (group_id, user_id) SELECT ${id}, value FROM json_each(?)`).bind(JSON.stringify(memberIds)),
    db.prepare(`INSERT INTO group_handles (group_id, cf_handle) SELECT ${id}, value FROM json_each(?)`).bind(JSON.stringify(handles)),
  ];
}

const nameError = (name: string | undefined) => (!name?.trim() || name.trim().length > NAME_MAX ? `A name of up to ${NAME_MAX} characters is required` : null);

coachRoutes.post('/groups', async (c) => {
  const body = await c.req.json<GroupBody>();
  const invalid = nameError(body.name);
  if (invalid) return c.json({ error: invalid }, 400);
  const db = c.env.DB;
  const people = await pickPeople(db, body);
  if ('error' in people) return c.json({ error: people.error }, 400);
  const name = body.name!.trim();
  await adminWrite(c, { area: 'members', action: 'created group', target: name, after: people }, [
    db.prepare(`INSERT INTO groups (name, kind, created_by) VALUES (?, 'custom', ?)`).bind(name, c.get('user').id),
    ...fillGroup(db, 'new', people.memberIds, people.handles),
  ]);
  return c.json({ ok: true });
});

coachRoutes.patch('/groups/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const group = (await loadGroups(db, clock())).find((g) => g.id === id);
  if (!group) return c.json({ error: 'Group not found' }, 404);
  if (group.kind !== 'custom') return c.json({ error: 'Built-in groups update themselves' }, 400);
  const body = await c.req.json<GroupBody>();
  const invalid = body.name === undefined ? null : nameError(body.name);
  if (invalid) return c.json({ error: invalid }, 400);
  const people = await pickPeople(db, body, group);
  if ('error' in people) return c.json({ error: people.error }, 400);
  const name = body.name?.trim() ?? group.name;
  await adminWrite(c, { area: 'members', action: 'edited group', target: name, before: { name: group.name, memberIds: group.memberIds, handles: group.handles }, after: { name, ...people } }, [
    db.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, id),
    db.prepare('DELETE FROM group_members WHERE group_id = ?').bind(id),
    db.prepare('DELETE FROM group_handles WHERE group_id = ?').bind(id),
    ...fillGroup(db, id, people.memberIds, people.handles),
  ]);
  return c.json({ ok: true });
});
