import { LADDERS, topicState, type LearnTopic, type TopicProgress } from './learn';

export const RANKS = [
  { rating: 1200, name: 'Pupil' },
  { rating: 1400, name: 'Specialist' },
  { rating: 1600, name: 'Expert' },
  { rating: 1900, name: 'Candidate Master' },
  { rating: 2100, name: 'Master' },
  { rating: 2300, name: 'International Master' },
  { rating: 2400, name: 'Grandmaster' },
  { rating: 2600, name: 'International Grandmaster' },
  { rating: 3000, name: 'Legendary Grandmaster' },
];

export const PER_DAY = { min: 2, max: 5 };
export const TRACK_FLOOR = 800;
export const WEEK_DAYS = 7;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const GAPS_SHOWN = 5;
const STRONGEST_SHOWN = 3;

// The first rank above the rating; an unrated member aims at the first rank, and the top rank stays the top.
export const nextTarget = (rating: number | null): number => (RANKS.find((r) => r.rating > (rating ?? 0)) ?? RANKS[RANKS.length - 1]).rating;
export const rankName = (target: number): string => RANKS.find((r) => r.rating === target)?.name ?? '';
export const previousRank = (target: number): number => RANKS[RANKS.findIndex((r) => r.rating === target) - 1]?.rating ?? TRACK_FLOOR;

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Used while fewer club members than the minimum have reached the target: a fixed count per category and target,
// from the must-know topics of the target's ladder in CP Ladder's data.
const FALLBACK_BENCHMARK: Record<number, number> = { 1200: 6, 1400: 10, 1600: 15, 1900: 22, 2100: 30, 2300: 36, 2400: 40, 2600: 46, 3000: 56 };
export const fallbackBenchmark = (target: number): number => FALLBACK_BENCHMARK[target] ?? FALLBACK_BENCHMARK[3000];

export type Benchmark = { values: Record<string, number>; members: number; fallback: boolean };

// One record of per-category counts per member who reached the target (a missing category is 0).
export function benchmarkFor(memberCounts: Record<string, number>[], categories: string[], target: number, minMembers: number): Benchmark {
  const fallback = memberCounts.length < minMembers;
  const values: Record<string, number> = {};
  for (const category of categories) values[category] = fallback ? fallbackBenchmark(target) : Math.max(1, Math.ceil(median(memberCounts.map((m) => m[category] ?? 0))));
  return { values, members: memberCounts.length, fallback };
}

export type GapColour = 'pink' | 'sun' | 'lime';
export type GapRow = { category: string; you: number; benchmark: number; percent: number; colour: GapColour; toGo: number };

export const gapColour = (percent: number, pinkBelow: number, sunBelow: number): GapColour => (percent < pinkBelow ? 'pink' : percent < sunBelow ? 'sun' : 'lime');

// Every category, the biggest gap (lowest you / benchmark) first.
export function gapRows(categories: string[], you: Record<string, number>, benchmark: Record<string, number>, pinkBelow: number, sunBelow: number): GapRow[] {
  return categories
    .map((category) => {
      const mine = you[category] ?? 0;
      const goal = benchmark[category];
      const percent = (mine / goal) * 100;
      return { category, you: mine, benchmark: goal, percent, colour: gapColour(percent, pinkBelow, sunBelow), toGo: Math.max(0, goal - mine) };
    })
    .sort((a, b) => a.percent - b.percent || a.category.localeCompare(b.category));
}

export const biggestGaps = (rows: GapRow[]): GapRow[] => rows.slice(0, GAPS_SHOWN);
export const strongest = (rows: GapRow[]): GapRow[] => rows.slice(-STRONGEST_SHOWN).reverse();

// The ladder a target belongs to: the first whose target is at or above it.
const ladderCap = (target: number): number => LADDERS.find((l) => l.target !== null && target <= l.target)?.n ?? 6;

// Topics a member can start now: on a ladder up to the target's, with essential problems, not done, and every prerequisite done.
// A prerequisite with no essential problems has nothing to finish, so it counts as done. In study order.
export function readyTopics(topics: LearnTopic[], progress: TopicProgress, target: number): LearnTopic[] {
  const cap = ladderCap(target);
  const finished = (id: string) => !progress[id] || topicState(progress[id]) === 'done';
  return topics
    .filter((t) => t.ladder <= cap && progress[t.id] && topicState(progress[t.id]) !== 'done' && t.needs.every(finished))
    .sort((a, b) => a.ladder - b.ladder || a.seq - b.seq);
}

export type Candidate = { platform: string; problemId: string; rating: number; essential: boolean };
export type PlanKind = 'gap' | 'warmup' | 'assignment';
export type PlanItem = { day: number; position: number; platform: string; problemId: string; topicId: string | null; kind: PlanKind };
export type WeekInput = {
  fromDay: number;
  perDay: number;
  restDay: number;
  low: number;
  high: number;
  gapCategories: string[];
  topics: { id: string; category: string; candidates: Candidate[] }[];
  warmups: Candidate[];
  contestDays: number[];
  assignments: { dueDay: number; problems: { platform: string; problemId: string }[] }[];
};

const keyOf = (p: { platform: string; problemId: string }) => `${p.platform}:${p.problemId}`;

// n unsolved problems: inside the rating window first (essential ones first), then the nearest outside it; shown from easiest to hardest.
export function pickProblems(candidates: Candidate[], n: number, low: number, high: number, used: Set<string>): Candidate[] {
  const inside = (c: Candidate) => c.rating >= low && c.rating <= high;
  const distance = (c: Candidate) => (c.rating < low ? low - c.rating : c.rating - high);
  const chosen = candidates
    .filter((c) => !used.has(keyOf(c)))
    .sort((a, b) => Number(inside(b)) - Number(inside(a)) || (inside(a) ? Number(b.essential) - Number(a.essential) || a.rating - b.rating : distance(a) - distance(b)))
    .slice(0, n);
  return chosen.sort((a, b) => a.rating - b.rating);
}

// Days run 0 (Monday) to 6 (Sunday) and are filled from `fromDay`. A counted-contest day gets one warm-up, a rest day nothing,
// a day up to an assignment's deadline that assignment's remaining problems, and every other day one ready topic from the next gap category in turn.
export function buildWeek(input: WeekInput): PlanItem[] {
  const used = new Set<string>();
  const usedTopics = new Set<string>();
  const items: PlanItem[] = [];
  let slot = 0;
  const add = (day: number, problems: { platform: string; problemId: string }[], topicId: string | null, kind: PlanKind) => {
    problems.forEach((p, position) => {
      used.add(keyOf(p));
      items.push({ day, position, platform: p.platform, problemId: p.problemId, topicId, kind });
    });
  };
  for (let day = input.fromDay; day < WEEK_DAYS; day += 1) {
    if (input.contestDays.includes(day)) {
      add(day, input.warmups.filter((w) => !used.has(keyOf(w))).slice(0, 1), null, 'warmup');
      continue;
    }
    if (day === input.restDay) continue;
    const due = input.assignments.filter((a) => a.dueDay >= day).flatMap((a) => a.problems).filter((p) => !used.has(keyOf(p)));
    if (due.length) {
      add(day, [...new Map(due.map((p) => [keyOf(p), p])).values()].slice(0, input.perDay), null, 'assignment');
      continue;
    }
    for (let turn = 0; turn < input.gapCategories.length; turn += 1) {
      const category = input.gapCategories[(slot + turn) % input.gapCategories.length];
      const options = input.topics.filter((t) => t.category === category && t.candidates.some((c) => !used.has(keyOf(c))));
      const topic = options.find((t) => !usedTopics.has(t.id)) ?? options[0];
      if (!topic) continue;
      usedTopics.add(topic.id);
      add(day, pickProblems(topic.candidates, input.perDay, input.low, input.high, used), topic.id, 'gap');
      slot += turn + 1;
      break;
    }
  }
  return items;
}

// The first day from `fromDay` with nothing planned that isn't the rest day; `fromDay` itself if there is none.
export function freeDay(fromDay: number, restDay: number, busyDays: number[]): number {
  for (let day = fromDay; day < WEEK_DAYS; day += 1) if (day !== restDay && !busyDays.includes(day)) return day;
  return fromDay;
}
