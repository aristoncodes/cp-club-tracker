export type Confidence = 'official' | 'high' | 'medium' | 'low';

export type Ladder = { n: number; code: string; name: string; target: number | null; colour: string };

export const LADDERS: Ladder[] = [
  { n: 0, code: 'L0', name: 'Foundations', target: null, colour: '#9A9AAE' },
  { n: 1, code: 'L1', name: 'Newbie to Pupil', target: 1200, colour: '#B4B4C2' },
  { n: 2, code: 'L2', name: 'Pupil to Specialist', target: 1400, colour: '#4ADE80' },
  { n: 3, code: 'L3', name: 'Specialist to Expert', target: 1600, colour: '#22D3EE' },
  { n: 4, code: 'L4', name: 'Expert to Candidate Master', target: 1900, colour: '#60A5FA' },
  { n: 5, code: 'L5', name: 'Candidate Master to Master', target: 2100, colour: '#C084FC' },
  { n: 6, code: 'L6', name: 'Master and beyond', target: null, colour: '#FBBF24' },
];

// The first ladder whose target is above your rating; no Codeforces rating starts at the foundations.
export function ladderFor(rating: number | null): number {
  if (rating === null) return 0;
  return LADDERS.find((l) => l.target !== null && rating < l.target)?.n ?? 6;
}

export type LearnTopic = {
  id: string;
  title: string;
  category: string;
  ladder: number;
  seq: number;
  stars: number;
  tag: string;
  minRating: number;
  needs: string[];
};
export type LearnTopics = { categories: { id: string; title: string }[]; topics: LearnTopic[] };
export type Resource = { kind: string; source: string; title: string; url: string; note: string; starred: boolean; stars: number };

// Per topic: essential problems solved and in total. Topics with no essential problems are left out.
export type TopicProgress = Record<string, [solved: number, total: number]>;

export type TopicState = 'done' | 'now' | 'todo';

export function topicState(progress: [number, number] | undefined): TopicState {
  if (!progress || !progress[1]) return 'todo';
  if (progress[0] >= progress[1]) return 'done';
  return progress[0] > 0 ? 'now' : 'todo';
}

export const MUST_KNOW_STARS = 4;

export type LadderSummary = {
  mustKnow: [done: number, total: number];
  topics: [done: number, total: number];
  essential: [solved: number, total: number];
  next: LearnTopic | null;
};

// "Continue" is the first topic in study order that isn't done, must-know topics first.
export function ladderSummary(topics: LearnTopic[], progress: TopicProgress, ladder: number): LadderSummary {
  const mine = topics.filter((t) => t.ladder === ladder && progress[t.id]).sort((a, b) => a.seq - b.seq);
  const done = (list: LearnTopic[]): [number, number] => [list.filter((t) => topicState(progress[t.id]) === 'done').length, list.length];
  const must = mine.filter((t) => t.stars >= MUST_KNOW_STARS);
  const open = (list: LearnTopic[]) => list.find((t) => topicState(progress[t.id]) !== 'done') ?? null;
  return {
    mustKnow: done(must),
    topics: done(mine),
    essential: [mine.reduce((n, t) => n + progress[t.id][0], 0), mine.reduce((n, t) => n + progress[t.id][1], 0)],
    next: open(must) ?? open(mine),
  };
}

// An official rating shows as is; an estimate gets a "~".
export function ratingLabel(rating: number | null, confidence: Confidence | null): string {
  if (rating === null) return '';
  return confidence === 'official' ? String(rating) : `~${rating}`;
}

// "For you" on Problems: the member's ladder, the rating range it covers, and the rating to sit closest to. Unrated members are on L1.
export function forYou(rating: number | null): { ladder: number; min: number; max: number; anchor: number } {
  const ladder = rating === null ? 1 : ladderFor(rating);
  const min = LADDERS[ladder - 1]?.target ?? 800;
  const max = (LADDERS[ladder].target ?? 2900) + 100;
  return { ladder, min, max, anchor: rating ?? Math.round((min + max) / 2) };
}
