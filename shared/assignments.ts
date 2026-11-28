import { formatIST, istDay } from './time';

// "DUE IN 2 DAYS · SUN, 16 NOV". due_at is the IST midnight that ends the last day, so the date shown is the day before it.
export function dueLine(dueAt: number | null, now: number): string {
  if (dueAt === null) return 'NO DEADLINE';
  const days = istDay(dueAt - 1) - istDay(now);
  const when = days <= 0 ? 'DUE TODAY' : days === 1 ? 'DUE TOMORROW' : `DUE IN ${days} DAYS`;
  return `${when} · ${formatIST(dueAt - 1).split(' · ')[0].toUpperCase()}`;
}

// "Synced from CP Ladder today, 6:02 AM"
export function syncedLine(at: number | null, now: number): string {
  if (at === null) return 'Not synced from CP Ladder yet';
  const [date, time] = formatIST(at).split(' · ');
  return `Synced from CP Ladder ${istDay(at) === istDay(now) ? 'today' : date}, ${time}`;
}

// The next problem still to do, for the Up next card; null when everything is done.
export const nextProblem = <T extends { done: boolean }>(problems: T[]): T | null => problems.find((p) => !p.done) ?? null;
