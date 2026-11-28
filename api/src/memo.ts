// Answers that are the same for every member and expensive to work out (the leaderboard, the Problems list, the problem totals) are kept for a short time by the isolate that worked them out,
// so a burst of visits reads the database once. A warm isolate is not guaranteed, so this only ever saves reads: nothing depends on it. Writes that change an answer call `forgetAll`.
const KEPT = 60;
const kept = new Map<string, { at: number; value: unknown }>();

export async function remember<T>(key: string, seconds: number, now: number, produce: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && hit.at <= now && hit.at > now - seconds) return hit.value as T;
  const value = await produce();
  if (kept.size >= KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: now, value });
  return value;
}

export const forgetAll = () => kept.clear();
