// Answers that are the same for every member and expensive to work out are kept twice: by the isolate that worked them out, and in D1's `cache` table,
// where every isolate finds them for one row read. A kept answer is good while it was made after `since` (now − seconds, a fixed time such as the last 04:00 IST,
// or 0 for "until a write clears it"). Writes that change an answer call `forgetAll`, which empties both; another isolate trusts its own copy for at most
// ISOLATE_SECONDS before looking at the table again, so a clear reaches it within that time. Values go through JSON, so keep them to plain objects and arrays.
// Keys starting with `problem` depend only on `problems` and `problem_topics`, so they are cleared only by the writes that pass `problems`.
const KEPT = 100;
const ISOLATE_SECONDS = 60;
const kept = new Map<string, { at: number; checked: number; value: unknown }>();

export async function remember<T>(db: D1Database, key: string, since: number, now: number, produce: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && hit.at > since && hit.at <= now && now - hit.checked < ISOLATE_SECONDS) return hit.value as T;
  const row = await db.prepare('SELECT at, value FROM cache WHERE key = ?').bind(key).first<{ at: number; value: string }>();
  const fresh = row !== null && row.at > since && row.at <= now;
  const value = fresh ? (JSON.parse(row.value) as T) : await produce();
  if (!fresh) await db.prepare('INSERT INTO cache (key, at, value) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET at = ?2, value = ?3').bind(key, now, JSON.stringify(value)).run();
  kept.delete(key);
  if (kept.size >= KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: fresh ? row.at : now, checked: now, value });
  return value;
}

export async function forgetAll(db: D1Database, problems = false): Promise<void> {
  for (const key of [...kept.keys()]) if (problems || !key.startsWith('problem')) kept.delete(key);
  await db.prepare(problems ? 'DELETE FROM cache' : `DELETE FROM cache WHERE key NOT LIKE 'problem%'`).run();
}
