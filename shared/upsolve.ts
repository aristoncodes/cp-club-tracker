export type ContestType = 'div4' | 'div3' | 'div2' | 'educational' | 'div1+2' | 'global' | 'starters';

export function contestType(name: string): ContestType | null {
  if (name.startsWith('Starters')) return 'starters';
  if (name.includes('Global Round')) return 'global';
  if (name.includes('Div. 1 + Div. 2')) return 'div1+2';
  if (name.includes('Educational')) return 'educational';
  if (name.includes('Div. 4')) return 'div4';
  if (name.includes('Div. 3')) return 'div3';
  if (name.includes('Div. 2')) return 'div2';
  return null;
}

// The types the club tracks, in the order the defaults editor lists them. Global rounds share Div. 1 + 2's default.
export const TRACKED_TYPES: { type: ContestType; label: string }[] = [
  { type: 'div1+2', label: 'Div. 1 + 2 / Global' },
  { type: 'div2', label: 'Div. 2' },
  { type: 'div3', label: 'Div. 3' },
  { type: 'div4', label: 'Div. 4' },
  { type: 'educational', label: 'Educational' },
  { type: 'starters', label: 'CodeChef Starters' },
];

export const defaultKey = (type: ContestType): ContestType => (type === 'global' ? 'div1+2' : type);

const TYPICAL_PROBLEMS: Record<ContestType, number> = { div4: 8, div3: 8, div2: 7, educational: 7, 'div1+2': 9, global: 9, starters: 7 };

const MIN_TARGET = 2;
const TOP_DIVISION_PERCENT = 20;

// [lowest rating, problems left out of n]; the first row a rating reaches applies.
const BELOW_N: Partial<Record<ContestType, readonly (readonly [number, number])[]>> = {
  div4: [[1400, 0], [1300, 1], [1200, 2], [0, 3]],
  div3: [[1600, 0], [1400, 1], [1200, 2], [0, 3]],
  div2: [[2100, 0], [1900, 1], [1600, 2], [1400, 3], [0, 4]],
  educational: [[2100, 0], [1900, 1], [1600, 2], [1400, 3], [0, 4]],
};
const FIRST_K: readonly (readonly [number, number])[] = [[2100, 7], [1900, 6], [1600, 5], [1400, 4], [1200, 3], [0, 2]];

export function upsolveTarget(type: ContestType, n: number, rating: number | null, divisionPercentile?: number): number {
  const r = rating ?? 0;
  const reached = (rows: readonly (readonly [number, number])[]) => rows.find(([from]) => r >= from)![1];
  let target: number;
  if (type === 'starters') target = (divisionPercentile ?? 100) <= TOP_DIVISION_PERCENT ? n : n - 2;
  else if (type === 'div1+2' || type === 'global') target = reached(FIRST_K);
  else target = n - reached(BELOW_N[type]!);
  return Math.min(n, Math.max(MIN_TARGET, target));
}

export const problemLetter = (problemId: string) => problemId.replace(/^\d+/, '');

export function sortByIndex<T extends { problemId: string }>(problems: T[]): T[] {
  return [...problems].sort((a, b) => problemLetter(a.problemId).localeCompare(problemLetter(b.problemId), 'en', { numeric: true }));
}

export function goalFor(type: ContestType, n: number, rating: number | null, contestGoal?: number, defaultGoal?: number, divisionPercentile?: number): number {
  return Math.min(n, Math.max(1, contestGoal ?? defaultGoal ?? upsolveTarget(type, n, rating, divisionPercentile)));
}

// Picker labels in contest page order: the real problem letters when the list is known, else A.. (1.. for Starters) for a typical round.
export function goalLabels(type: ContestType, problemIds: string[] = []): string[] {
  if (problemIds.length) return sortByIndex(problemIds.map((problemId) => ({ problemId }))).map((p) => problemLetter(p.problemId));
  return Array.from({ length: TYPICAL_PROBLEMS[type] }, (_, i) => (type === 'starters' ? String(i + 1) : String.fromCharCode(65 + i)));
}

export const goalHit = (goal: number, solvedInContest: number) => solvedInContest >= goal;

const RECORD_CONTESTS = 4;
const RECORD_HITS = 3;

// Results are one type's, newest first. Returns the goal one higher, or null when no raise is due.
export function suggestRaise(results: { goal: number; solvedInContest: number }[], n: number): number | null {
  const recent = results.slice(0, RECORD_CONTESTS);
  const hits = recent.filter((r) => goalHit(r.goal, r.solvedInContest)).length;
  return recent.length === RECORD_CONTESTS && hits >= RECORD_HITS && recent[0].goal < n ? recent[0].goal + 1 : null;
}

export function upsolveItems<T extends { problemId: string; name: string }>(problems: T[], goal: number, solvedNames: string[]): T[] {
  const solved = new Set(solvedNames);
  return sortByIndex(problems).slice(0, goal).filter((problem) => !solved.has(problem.name));
}

const DAY = 86400;
const REMINDER_DAYS = [2, 6];

export const upsolveReminderDue = (endAt: number, pushesSent: number, now: number) => pushesSent < REMINDER_DAYS.length && now >= endAt + REMINDER_DAYS[pushesSent] * DAY;
