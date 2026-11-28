import type { Bindings } from './auth';
import { sendWebPush } from './web-push';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_BATCH_SIZE = 100;
// Worker budget limits (subrequests and CPU per cron run), not club rules.
const EXPO_BATCHES = 3;
const WEB_PER_RUN = 15;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY = 60;

type PushPayload = { title?: string; body: string; data?: Record<string, unknown>; categoryId?: string };
type QueueRow = { id: number; kind: 'expo' | 'web'; token: string; payload: string; attempts: number };
type PushTicket = { status: string; message?: string; details?: { error?: string } };

// DeviceNotRegistered only means an old phone; anything else means nobody is getting pushes, so the health check reports it.
export function ticketErrors(tickets: PushTicket[]): string[] {
  const errors = tickets.filter((t) => t.status === 'error' && t.details?.error !== 'DeviceNotRegistered');
  return [...new Set(errors.map((t) => t.details?.error ?? t.message ?? 'Unknown push error'))];
}

export function planDrain(rows: QueueRow[]): { expoBatches: QueueRow[][]; web: QueueRow[] } {
  const expo = rows.filter((r) => r.kind === 'expo').slice(0, EXPO_BATCHES * EXPO_BATCH_SIZE);
  const expoBatches = Array.from({ length: Math.ceil(expo.length / EXPO_BATCH_SIZE) }, (_, i) => expo.slice(i * EXPO_BATCH_SIZE, (i + 1) * EXPO_BATCH_SIZE));
  return { expoBatches, web: rows.filter((r) => r.kind === 'web').slice(0, WEB_PER_RUN) };
}

// `attempts` counts this failure.
export const afterFailure = (attempts: number): 'retry' | 'drop' => (attempts >= MAX_ATTEMPTS ? 'drop' : 'retry');

export type PushPreference = 'notify_hour' | 'notify_rsvp' | 'notify_result' | 'notify_streak' | 'notify_meals' | 'notify_practice' | 'notify_rival' | 'notify_badges' | 'notify_recap' | 'notify_assignments';
export type UserPush = PushPayload & { userId: number };
type PushOptions = { preference?: PushPreference; notBefore?: number; webNotBefore?: number };

// Queues each message for all of a member's devices; drainPushQueue sends them. push_log drops a second push of the same type in the same minute.
export async function pushUsers(env: Bindings, type: string, messages: UserPush[], opts: PushOptions = {}): Promise<void> {
  if (!messages.length) return;
  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  const log = db.prepare('INSERT OR IGNORE INTO push_log (user_id, type, minute) VALUES (?, ?, ?) RETURNING user_id');
  const logged = await db.batch<{ user_id: number }>(messages.map((m) => log.bind(m.userId, type, Math.floor(now / 60))));
  const fresh = logged.flatMap((result) => result.results.map((row) => row.user_id));
  const { results } = await db
    .prepare(
      `SELECT p.token, p.kind, p.user_id AS userId FROM push_tokens p JOIN users u ON u.id = p.user_id
       WHERE u.active = 1 ${opts.preference ? `AND u.${opts.preference} = 1` : ''} AND p.user_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(fresh))
    .all<{ token: string; kind: string; userId: number }>();
  const enqueue = db.prepare('INSERT INTO push_queue (user_id, kind, token, payload, not_before) VALUES (?, ?, ?, ?, ?)');
  const rows = results.flatMap(({ token, kind, userId }) => {
    const message = messages.find((m) => m.userId === userId);
    if (!message) return [];
    const { userId: _, ...payload } = message;
    const notBefore = kind === 'web' ? (opts.webNotBefore ?? opts.notBefore ?? now) : (opts.notBefore ?? now);
    return [enqueue.bind(userId, kind, token, JSON.stringify(payload), notBefore)];
  });
  if (rows.length) await db.batch(rows);
}

async function sendExpoBatch(env: Bindings, batch: QueueRow[]): Promise<PushTicket[]> {
  const body = batch.map((r) => ({ to: r.token, ...(JSON.parse(r.payload) as PushPayload), channelId: 'contests', priority: 'high' }));
  const response = await fetch(env.EXPO_PUSH_URL ?? EXPO_PUSH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Expo push returned ${response.status}: ${await response.text()}`);
  return (await response.json<{ data: PushTicket[] }>()).data;
}

// Called once a minute. Sends what is due within the run's subrequest budget, then settles every row in one D1 batch.
// Returns how many outbound requests it made, so the Codeforces queue can use the rest of the run's budget.
export async function drainPushQueue(env: Bindings): Promise<number> {
  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  const due = (kind: string, limit: number) =>
    db.prepare('SELECT id, kind, token, payload, attempts FROM push_queue WHERE kind = ? AND not_before <= ? ORDER BY not_before, id LIMIT ?').bind(kind, now, limit);
  const [expoDue, webDue] = await db.batch<QueueRow>([due('expo', EXPO_BATCHES * EXPO_BATCH_SIZE), due('web', WEB_PER_RUN)]);
  const { expoBatches, web } = planDrain([...expoDue.results, ...webDue.results]);

  const finished: number[] = [];
  const retry: number[] = [];
  const deadTokens: string[] = [];
  const errors = new Set<string>();
  const failed = (row: QueueRow, err: unknown) => {
    if (afterFailure(row.attempts + 1) === 'retry') return retry.push(row.id);
    finished.push(row.id);
    errors.add(`Push dropped after ${MAX_ATTEMPTS} tries: ${err instanceof Error ? err.message : String(err)}`);
  };

  for (const batch of expoBatches) {
    try {
      const tickets = await sendExpoBatch(env, batch);
      ticketErrors(tickets).forEach((e) => errors.add(e));
      batch.forEach((row, i) => {
        finished.push(row.id);
        if (tickets[i]?.details?.error === 'DeviceNotRegistered') deadTokens.push(row.token);
      });
    } catch (err) {
      batch.forEach((row) => failed(row, err));
    }
  }
  for (const row of web) {
    const { title, body, data } = JSON.parse(row.payload) as PushPayload;
    try {
      if (await sendWebPush(env, row.token, JSON.stringify({ title, body, data: data ?? {} }))) deadTokens.push(row.token);
      finished.push(row.id);
    } catch (err) {
      failed(row, err);
    }
  }

  const ids = (list: number[]) => JSON.stringify(list);
  const statements: D1PreparedStatement[] = [];
  if (finished.length) statements.push(db.prepare('DELETE FROM push_queue WHERE id IN (SELECT value FROM json_each(?))').bind(ids(finished)));
  if (retry.length) statements.push(db.prepare('UPDATE push_queue SET attempts = attempts + 1, not_before = ? WHERE id IN (SELECT value FROM json_each(?))').bind(now + RETRY_DELAY, ids(retry)));
  if (deadTokens.length) statements.push(db.prepare('DELETE FROM push_tokens WHERE token IN (SELECT value FROM json_each(?))').bind(JSON.stringify(deadTokens)));
  for (const error of errors) statements.push(db.prepare('INSERT INTO push_errors (at, error) VALUES (?, ?)').bind(now, error));
  if (statements.length) await db.batch(statements);
  return expoBatches.length + web.length;
}
