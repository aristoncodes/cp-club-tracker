import { describe, expect, it } from 'vitest';
import type { LearnTopic } from './learn';
import { benchmarkFor, buildWeek, freeDay, gapColour, gapRows, median, nextTarget, pickProblems, previousRank, readyTopics, strongest, type Candidate, type WeekInput } from './plan';

const cand = (id: string, rating: number, essential = false): Candidate => ({ platform: 'cf', problemId: id, rating, essential });
const topic = (id: string, category: string, ladder: number, seq: number, needs: string[] = []): LearnTopic => ({ id, title: id, category, ladder, seq, stars: 3, tag: '', minRating: 0, needs });

describe('targets', () => {
  it('is the next rank above the rating', () => {
    expect(nextTarget(null)).toBe(1200);
    expect(nextTarget(1199)).toBe(1200);
    expect(nextTarget(1200)).toBe(1400);
    expect(nextTarget(1850)).toBe(1900);
    expect(nextTarget(3500)).toBe(3000);
    expect(previousRank(1600)).toBe(1400);
    expect(previousRank(1200)).toBe(800);
  });
});

describe('median', () => {
  it('handles empty, odd and even lists', () => {
    expect(median([])).toBe(0);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 10])).toBe(2.5);
  });
});

describe('benchmarks and gaps', () => {
  const members: Record<string, number>[] = [{ dp: 10, gr: 4 }, { dp: 20 }, { dp: 30, gr: 2 }, { dp: 40, gr: 8 }, { dp: 50, gr: 6 }];
  it('takes the median over members, a missing category counting 0', () => {
    expect(benchmarkFor(members, ['dp', 'gr'], 1600, 5)).toEqual({ values: { dp: 30, gr: 4 }, members: 5, fallback: false });
  });
  it('uses the fixed table with fewer members than the minimum', () => {
    expect(benchmarkFor(members.slice(0, 4), ['dp', 'gr'], 1600, 5)).toEqual({ values: { dp: 15, gr: 15 }, members: 4, fallback: true });
  });
  it('colours by percent: pink under 40, sun under 70, lime otherwise', () => {
    expect([gapColour(39.9, 40, 70), gapColour(40, 40, 70), gapColour(69.9, 40, 70), gapColour(70, 40, 70), gapColour(150, 40, 70)]).toEqual(['pink', 'sun', 'sun', 'lime', 'lime']);
  });
  it('orders by the largest gap and names the strongest', () => {
    const rows = gapRows(['a', 'b', 'c', 'd'], { a: 10, b: 2, c: 20, d: 0 }, { a: 10, b: 10, c: 10, d: 10 }, 40, 70);
    expect(rows.map((r) => [r.category, r.colour, r.toGo])).toEqual([['d', 'pink', 10], ['b', 'pink', 8], ['a', 'lime', 0], ['c', 'lime', 0]]);
    expect(strongest(rows).map((r) => r.category)).toEqual(['c', 'a', 'b']);
  });
});

describe('readyTopics', () => {
  const topics = [topic('a', 'x', 1, 1), topic('b', 'x', 1, 2, ['a']), topic('c', 'x', 1, 3, ['nothing']), topic('d', 'y', 5, 1), topic('e', 'y', 2, 1, ['a'])];
  it('needs essential problems, unfinished, prerequisites done, and a ladder within the target', () => {
    const progress = { a: [1, 3], b: [0, 2], c: [0, 1], d: [0, 4], e: [0, 2] } as Record<string, [number, number]>;
    expect(readyTopics(topics, progress, 1600).map((t) => t.id)).toEqual(['a', 'c']);
    progress.a = [3, 3];
    expect(readyTopics(topics, progress, 1600).map((t) => t.id)).toEqual(['b', 'c', 'e']);
    expect(readyTopics(topics, progress, 2100).map((t) => t.id)).toEqual(['b', 'c', 'e', 'd']);
  });
});

describe('pickProblems', () => {
  it('prefers the window, essential first, and shows easiest to hardest', () => {
    const list = [cand('a', 1500), cand('b', 1100, true), cand('c', 1300, true), cand('d', 1250), cand('e', 1700, true)];
    expect(pickProblems(list, 3, 1200, 1450, new Set()).map((c) => c.problemId)).toEqual(['d', 'c', 'a']);
    expect(pickProblems(list, 2, 1200, 1450, new Set(['cf:c'])).map((c) => c.problemId)).toEqual(['d', 'a']);
  });
});

describe('buildWeek', () => {
  const pool = (prefix: string, base: number) => Array.from({ length: 12 }, (_, i) => cand(`${prefix}${i}`, base + i * 20, i % 4 === 0));
  const input: WeekInput = {
    fromDay: 0,
    perDay: 3,
    restDay: 6,
    low: 1100,
    high: 1350,
    gapCategories: ['dp', 'gr'],
    topics: [
      { id: 'dp1', category: 'dp', candidates: pool('d', 1100) },
      { id: 'dp2', category: 'dp', candidates: pool('e', 1100) },
      { id: 'gr1', category: 'gr', candidates: pool('g', 1100) },
    ],
    warmups: [cand('w1', 900), cand('w2', 950)],
    contestDays: [],
    assignments: [],
  };
  const days = (items: ReturnType<typeof buildWeek>) => [...new Set(items.map((i) => i.day))];

  it('gives each day one topic, rotating gap categories, with a rest day empty', () => {
    const items = buildWeek(input);
    expect(days(items)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(items.filter((i) => i.day === 0).map((i) => i.topicId)).toEqual(['dp1', 'dp1', 'dp1']);
    expect(items.find((i) => i.day === 1)?.topicId).toBe('gr1');
    expect(items.find((i) => i.day === 2)?.topicId).toBe('dp2');
    const ratings = items.filter((i) => i.day === 0).map((i) => 1100 + Number(i.problemId.slice(1)) * 20);
    expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
    expect(new Set(items.map((i) => `${i.platform}:${i.problemId}`)).size).toBe(items.length);
  });
  it('is deterministic', () => {
    expect(buildWeek(input)).toEqual(buildWeek(input));
  });
  it('plans a light day on a contest day, even a rest day, and leaves earlier days empty', () => {
    const items = buildWeek({ ...input, fromDay: 2, contestDays: [3, 6] });
    expect(days(items)).toEqual([2, 3, 4, 5, 6]);
    expect(items.filter((i) => i.day === 3)).toEqual([{ day: 3, position: 0, platform: 'cf', problemId: 'w1', topicId: null, kind: 'warmup' }]);
    expect(items.find((i) => i.day === 6)?.problemId).toBe('w2');
  });
  it('uses an assignment\'s remaining problems on days up to its deadline', () => {
    const items = buildWeek({ ...input, assignments: [{ dueDay: 1, problems: ['p1', 'p2', 'p3', 'p4'].map((problemId) => ({ platform: 'cf', problemId })) }] });
    expect(items.filter((i) => i.day === 0).map((i) => [i.problemId, i.kind])).toEqual([['p1', 'assignment'], ['p2', 'assignment'], ['p3', 'assignment']]);
    expect(items.filter((i) => i.day === 1).map((i) => i.problemId)).toEqual(['p4']);
    expect(items.find((i) => i.day === 2)?.kind).toBe('gap');
  });
  it('skips a category with nothing to practise', () => {
    const items = buildWeek({ ...input, topics: [input.topics[2]], gapCategories: ['dp', 'gr'] });
    expect(new Set(items.map((i) => i.topicId))).toEqual(new Set(['gr1']));
  });
});

describe('freeDay', () => {
  it('is the first empty non-rest day, else the start day', () => {
    expect(freeDay(1, 6, [1, 2])).toBe(3);
    expect(freeDay(4, 5, [4, 6])).toBe(4);
    expect(freeDay(5, 5, [6])).toBe(5);
  });
});
