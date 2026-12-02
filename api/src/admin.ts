import { Hono, type Context } from 'hono';
import { divisionLabel, isDivision } from 'shared/divisions';
import { JUDGES } from 'shared/judges';
import type { Platform } from 'shared/types';
import { normalizeUsername, usernameError } from './accounts';
import { adminWrite } from './admin-write';
import { WELCOME, welcomeInsert } from './announcements';
import type { AppEnv } from './auth';
import { dispatchWorkflow } from './cron';
import { atRiskCount } from './admin-jobs';
import { pushUsers } from './push';
import { getSettings } from './settings';
import { recentSolves, standing } from './standing';

const DAY = 86400;

export const adminRoutes = new Hono<AppEnv>();

const FULL_NAME = `COALESCE(NULLIF(u.username, ''), u.name)`;
const isOwner = (env: AppEnv['Bindings'], email: string) => env.ADMIN_EMAILS.toLowerCase().split(',').includes(email.toLowerCase());
const AUDIT_PAGE = 50;

adminRoutes.get('/badges', async (c) => {
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const settings = await getSettings(db, now);
  const [handles, reasons, flags, risk] = await db.batch<{ n: number }>([
    db.prepare(`SELECT COUNT(*) AS n FROM handles h JOIN users u ON u.id = h.user_id WHERE h.status = 'waiting' AND u.active = 1`),
    db
      .prepare(`SELECT COUNT(*) AS n FROM attendance a JOIN contests c ON c.id = a.contest_id JOIN users u ON u.id = a.user_id WHERE a.status = 'absent' AND a.reason_type IS NULL AND c.counts = 1 AND u.active = 1 AND c.end_at <= ?`)
      .bind(now - settings.reason_inbox_days * DAY),
    db.prepare(`SELECT COUNT(*) AS n FROM fairness_flags WHERE status = 'open'`),
    atRiskCount(db, now, settings.exam_grace_days),
  ]);
  const waiting = handles.results[0].n;
  const openFlags = flags.results[0].n;
  return c.json({ inbox: waiting + reasons.results[0].n + openFlags, handles: waiting, atRisk: risk.results[0].n, fairness: openFlags });
});

adminRoutes.get('/students', async (c) => {
  const db = c.env.DB;
  const now = Math.floor(Date.now() / 1000);
  const settings = await getSettings(db, now);
  const [users, handles] = await db.batch<{ cfRating: number | null; divisionOverride: number | null; clubMember: number; recent: number | null }>([
    db.prepare(`SELECT u.id, u.email, u.name, u.username, u.batch_year AS batchYear, u.kind, u.role, u.active, u.cf_rating AS cfRating, u.division_override AS divisionOverride, u.club_member AS clubMember, ${recentSolves(now, 'u.id', settings.inactive_solves_30d)} AS recent FROM users u ORDER BY u.name`),
    db.prepare(
      `SELECT h.user_id AS userId, h.platform, h.handle, h.status, h.broken,
              (SELECT COUNT(*) FROM solves s WHERE s.user_id = h.user_id AND s.platform = h.platform) AS solved
       FROM handles h ORDER BY h.platform`,
    ),
  ]);
  return c.json({ users: users.results.map((user) => ({ ...user, ...standing(user, settings.inactive_solves_30d) })), handles: handles.results });
});

// A division set by hand stays until cleared with null; the audit row keeps what it was.
adminRoutes.patch('/students/:id/division', async (c) => {
  const { division } = await c.req.json<{ division?: number | null }>();
  if (division !== null && !isDivision(division)) return c.json({ error: 'division must be 1, 2, 3, 4 or null' }, 400);
  const id = Number(c.req.param('id'));
  const user = await c.env.DB.prepare('SELECT email, division_override AS divisionOverride FROM users WHERE id = ?').bind(id).first<{ email: string; divisionOverride: number | null }>();
  if (!user) return c.json({ error: 'User not found' }, 404);
  if (user.divisionOverride === division) return c.json({ ok: true });
  await adminWrite(c, { area: 'members', action: division === null ? 'set division to Auto' : `set division to ${divisionLabel(division)}`, target: user.email, before: user.divisionOverride, after: division }, [
    c.env.DB.prepare('UPDATE users SET division_override = ? WHERE id = ?').bind(division, id),
  ]);
  return c.json({ ok: true });
});

// Who counts as a club member for the practice tag only; it changes nothing else. Can be undone. Becoming a member puts a welcome in their bell and pushes it.
adminRoutes.patch('/students/:id/member', async (c) => {
  const { member } = await c.req.json<{ member?: boolean }>();
  if (typeof member !== 'boolean') return c.json({ error: 'member must be true or false' }, 400);
  const id = Number(c.req.param('id'));
  const user = await c.env.DB.prepare('SELECT email, club_member AS clubMember FROM users WHERE id = ?').bind(id).first<{ email: string; clubMember: number }>();
  if (!user) return c.json({ error: 'User not found' }, 404);
  if (user.clubMember === Number(member)) return c.json({ ok: true });
  await adminWrite(c, { area: 'members', action: member ? 'made a club member' : 'removed as a club member', target: user.email, before: user.clubMember, after: Number(member) }, [
    c.env.DB.prepare('UPDATE users SET club_member = ? WHERE id = ?').bind(Number(member), id),
    ...(member ? [welcomeInsert(c.env.DB, id, c.get('user').id)] : []),
  ]);
  if (member) await pushUsers(c.env, 'membership', [{ userId: id, title: WELCOME.title, body: WELCOME.body, data: { path: WELCOME.link } }]);
  return c.json({ ok: true });
});

const HANDLE_STATUSES = ['waiting', 'approved', 'rejected'];

function setHandleStatus(c: Context<AppEnv>, userId: number, platform: string, status: string): D1PreparedStatement {
  return c.env.DB.prepare(
    `UPDATE handles SET
       status = ?1,
       approved_at = CASE WHEN ?1 = 'approved' THEN COALESCE(approved_at, unixepoch()) ELSE NULL END,
       last_seen_submission = CASE WHEN ?1 = 'approved' AND approved_at IS NULL THEN NULL ELSE last_seen_submission END,
       reviewed_by = ?2, reviewed_at = unixepoch()
     WHERE user_id = ?3 AND platform = ?4`,
  ).bind(status, c.get('user').id, userId, platform);
}

function backfill(c: Context<AppEnv>, platform: string, handle: string): void {
  c.executionCtx.waitUntil(dispatchWorkflow(c.env, 'backfill.yml', { platform, handle }).catch((err) => console.error('Backfill dispatch failed:', err)));
}

adminRoutes.patch('/handles/:userId/:platform', async (c) => {
  const { status } = await c.req.json<{ status?: string }>();
  if (!status || !HANDLE_STATUSES.includes(status)) return c.json({ error: 'status must be waiting, approved or rejected' }, 400);
  const userId = Number(c.req.param('userId'));
  const platform = c.req.param('platform');
  const handle = await c.env.DB.prepare('SELECT handle, status FROM handles WHERE user_id = ? AND platform = ?').bind(userId, platform).first<{ handle: string; status: string }>();
  if (!handle) return c.json({ error: 'Handle not found' }, 404);
  if (handle.status === status) return c.json({ ok: true });
  await adminWrite(c, { area: 'handles', action: `set handle to ${status}`, target: `${platform}:${handle.handle}`, before: handle.status, after: status }, [setHandleStatus(c, userId, platform, status)]);
  if (status === 'approved' && JUDGES[platform as Platform].sync === 'live') backfill(c, platform, handle.handle);
  return c.json({ ok: true });
});

// Deleting removes everything that is theirs, duels included. Admins and former admins keep history others rely on, so they are deactivated instead.
adminRoutes.delete('/users/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const target = await db.prepare('SELECT email, name, role FROM users WHERE id = ?').bind(id).first<{ email: string; name: string; role: string }>();
  if (!target) return c.json({ error: 'User not found' }, 404);
  if (target.role === 'admin') return c.json({ error: 'Remove their admin role first' }, 400);
  const own = ['attendance', 'handles', 'push_tokens', 'solves', 'push_log', 'upsolves', 'cf_history', 'potd_reveals', 'goals', 'badges', 'virtual_results', 'admin_notes', 'at_risk', 'fairness_flags', 'nudges', 'point_adjustments', 'session_checkins', 'deletion_requests', 'group_members', 'announcements', 'daily_points'];
  try {
    await adminWrite(c, { area: 'members', action: 'delete account', target: target.email, before: target.name }, [
      ...own.map((table) => db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(id)),
      db.prepare('DELETE FROM duels WHERE ?1 IN (challenger_id, opponent_id)').bind(id),
      db.prepare('UPDATE member_of_month SET user_id = CASE WHEN user_id = ?1 THEN NULL ELSE user_id END, auto_user_id = CASE WHEN auto_user_id = ?1 THEN NULL ELSE auto_user_id END WHERE ?1 IN (user_id, auto_user_id)').bind(id),
      db.prepare('UPDATE groups SET created_by = NULL WHERE created_by = ?').bind(id),
      db.prepare('UPDATE users SET rival_id = NULL WHERE rival_id = ?').bind(id),
      db.prepare('DELETE FROM users WHERE id = ?').bind(id),
    ]);
  } catch (err) {
    if (err instanceof Error && err.message.includes('FOREIGN KEY')) return c.json({ error: 'They have admin history others rely on. Deactivate them instead.' }, 409);
    throw err;
  }
  return c.json({ ok: true });
});

adminRoutes.post('/deletion-requests/:userId/dismiss', async (c) => {
  const userId = Number(c.req.param('userId'));
  const row = await c.env.DB.prepare('SELECT u.email, d.reason FROM deletion_requests d JOIN users u ON u.id = d.user_id WHERE d.user_id = ?').bind(userId).first<{ email: string; reason: string }>();
  if (!row) return c.json({ ok: true });
  await adminWrite(c, { area: 'members', action: 'dismiss deletion request', target: row.email, before: row.reason }, [c.env.DB.prepare('DELETE FROM deletion_requests WHERE user_id = ?').bind(userId)]);
  return c.json({ ok: true });
});

adminRoutes.patch('/users/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const db = c.env.DB;
  const me = c.get('user');
  const body = await c.req.json<{ role?: string; active?: boolean; username?: string }>();
  const { role, active } = body;
  if (role !== undefined && role !== 'student' && role !== 'coach' && role !== 'admin') return c.json({ error: 'Invalid role' }, 400);
  const target = await db.prepare('SELECT id, email, username, role, active FROM users WHERE id = ?').bind(id).first<{ id: number; email: string; username: string | null; role: string; active: number }>();
  if (!target) return c.json({ error: 'User not found' }, 404);
  if (id === me.id && (role !== undefined || active === false)) return c.json({ error: "You can't change your own access" }, 400);
  if (role !== undefined && role !== 'admin' && target.role === 'admin') {
    if (isOwner(c.env, target.email)) return c.json({ error: 'This admin is set in ADMIN_EMAILS, so signing in would make them an admin again' }, 400);
    const admins = await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1`).first<{ n: number }>();
    if ((admins?.n ?? 0) <= 1) return c.json({ error: "You can't remove the last admin" }, 400);
  }
  const username = body.username === undefined ? null : normalizeUsername(body.username);
  const invalid = username === null ? null : usernameError(username);
  if (invalid) return c.json({ error: invalid }, 400);
  const before = { role: target.role, active: target.active, username: target.username };
  const after = { role: role ?? target.role, active: active === undefined ? target.active : active ? 1 : 0, username: username ?? target.username };
  const area = role !== undefined ? 'admins' : 'members';
  const action = role !== undefined ? (role === 'student' ? `removed ${target.role}` : `made ${role}`) : active === false ? 'deactivated' : active === true ? 'reactivated' : 'changed username';
  try {
    await adminWrite(c, { area, action, target: target.email, before, after }, [
      db
        .prepare(`UPDATE users SET role = ?, active = ?, username = ?, deactivated_at = CASE WHEN ? = 0 THEN COALESCE(deactivated_at, unixepoch()) END WHERE id = ?`)
        .bind(after.role, after.active, after.username, after.active, id),
    ]);
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE')) return c.json({ error: 'That name is taken' }, 409);
    throw err;
  }
  if (role === 'admin') await pushUsers(c.env, 'admin', [{ userId: id, title: "You're an admin", body: 'You can now run the club from the website.', data: { url: `${c.env.WEB_ORIGIN}/admin` } }]);
  return c.json({ ok: true });
});

adminRoutes.get('/admins', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT id, name, username, email FROM users WHERE role = 'admin' ORDER BY name`).all<{ id: number; name: string; username: string | null; email: string }>();
  return c.json(results.map((row) => ({ ...row, owner: isOwner(c.env, row.email) })));
});

adminRoutes.post('/admins', async (c) => {
  const { email } = await c.req.json<{ email?: string }>();
  if (!email?.includes('@')) return c.json({ error: 'A valid email is required' }, 400);
  const db = c.env.DB;
  const target = await db.prepare('SELECT id, email, role FROM users WHERE email = ?').bind(email.trim().toLowerCase()).first<{ id: number; email: string; role: string }>();
  if (!target) return c.json({ error: 'No account with this email' }, 404);
  if (target.role === 'admin') return c.json({ ok: true });
  await adminWrite(c, { area: 'admins', action: 'made admin', target: target.email, before: 'student', after: 'admin' }, [db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).bind(target.id)]);
  await pushUsers(c.env, 'admin', [{ userId: target.id, title: "You're an admin", body: 'You can now run the club from the website.', data: { url: `${c.env.WEB_ORIGIN}/admin` } }]);
  return c.json({ ok: true });
});

adminRoutes.get('/audit', async (c) => {
  const area = c.req.query('area') || null;
  const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER;
  const { results } = await c.env.DB.prepare(
    `SELECT l.id, l.area, l.action, l.target, l.before, l.after, l.at, ${FULL_NAME} AS admin
     FROM audit_log l JOIN users u ON u.id = l.admin_id
     WHERE l.id < ?1 AND (?2 IS NULL OR l.area = ?2) ORDER BY l.id DESC LIMIT ${AUDIT_PAGE}`,
  )
    .bind(before, area)
    .all();
  return c.json({ items: results, pageSize: AUDIT_PAGE });
});
