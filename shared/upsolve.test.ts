import { describe, expect, it } from 'vitest';
import { contestType, defaultKey, goalFor, goalLabels, goalHit, sortByIndex, suggestRaise, upsolveItems, upsolveReminderDue, upsolveTarget, type ContestType } from './upsolve';

const cases: [ContestType, number, number | null, number][] = [
  ['div4', 8, 1400, 8], ['div4', 8, 1399, 7], ['div4', 8, 1300, 7], ['div4', 8, 1299, 6], ['div4', 8, 1200, 6], ['div4', 8, 1199, 5],
  ['div3', 8, 1600, 8], ['div3', 8, 1599, 7], ['div3', 8, 1400, 7], ['div3', 8, 1399, 6], ['div3', 8, 1200, 6], ['div3', 8, 1199, 5],
  ['div2', 7, 2100, 7], ['div2', 7, 2099, 6], ['div2', 7, 1900, 6], ['div2', 7, 1899, 5], ['div2', 7, 1600, 5], ['div2', 7, 1599, 4], ['div2', 7, 1400, 4], ['div2', 7, 1399, 3],
  ['educational', 7, 2100, 7], ['educational', 7, 2099, 6], ['educational', 7, 1899, 5], ['educational', 7, 1599, 4], ['educational', 7, 1399, 3],
  ['div1+2', 9, 2100, 7], ['div1+2', 9, 2099, 6], ['div1+2', 9, 1899, 5], ['div1+2', 9, 1599, 4], ['div1+2', 9, 1399, 3], ['div1+2', 9, 1199, 2],
  ['global', 9, 2100, 7], ['global', 9, 1900, 6], ['global', 9, 1600, 5], ['global', 9, 1400, 4], ['global', 9, 1200, 3], ['global', 9, 1199, 2],
];

describe('upsolveTarget', () => {
  it.each(cases)('%s with %i problems at %s gives %i', (type, n, rating, expected) => {
    expect(upsolveTarget(type, n, rating)).toBe(expected);
  });

  it('counts an unrated member as under 1200', () => {
    expect(upsolveTarget('div4', 8, null)).toBe(5);
    expect(upsolveTarget('div2', 7, null)).toBe(3);
    expect(upsolveTarget('global', 9, null)).toBe(2);
  });

  it('uses division rank on Starters', () => {
    expect(upsolveTarget('starters', 7, 1500, 20)).toBe(7);
    expect(upsolveTarget('starters', 7, 1500, 21)).toBe(5);
    expect(upsolveTarget('starters', 7, null)).toBe(5);
  });

  it('never goes below 2 or above n', () => {
    expect(upsolveTarget('div2', 5, 1000)).toBe(2);
    expect(upsolveTarget('div4', 3, 1000)).toBe(2);
    expect(upsolveTarget('global', 5, 2500)).toBe(5);
    expect(upsolveTarget('starters', 1, 1500, 10)).toBe(1);
  });
});

describe('contestType', () => {
  it.each([
    ['Codeforces Round 1000 (Div. 4)', 'div4'],
    ['Codeforces Round 1000 (Div. 3)', 'div3'],
    ['Codeforces Round 1000 (Div. 2)', 'div2'],
    ['Educational Codeforces Round 196 (Rated for Div. 2)', 'educational'],
    ['Codeforces Round 1000 (Div. 1 + Div. 2)', 'div1+2'],
    ['Codeforces Global Round 30', 'global'],
    ['Starters 263', 'starters'],
    ['Kotlin Heroes 12', null],
  ])('reads %s', (name, expected) => {
    expect(contestType(name)).toBe(expected);
  });
});

const problem = (index: string) => ({ problemId: `2000${index}`, name: `Problem ${index}` });

describe('upsolveItems', () => {
  const round = ['F', 'A', 'D2', 'B', 'D1', 'C', 'E'].map(problem);

  it('orders from A and counts sub-problems separately', () => {
    expect(sortByIndex(round).map((p) => p.problemId)).toEqual(['2000A', '2000B', '2000C', '2000D1', '2000D2', '2000E', '2000F']);
    expect(upsolveItems(round, 6, []).map((p) => p.problemId)).toEqual(['2000A', '2000B', '2000C', '2000D1', '2000D2', '2000E']);
  });

  it('leaves out what was solved in the contest', () => {
    expect(upsolveItems(round, 4, ['Problem A', 'Problem C']).map((p) => p.problemId)).toEqual(['2000B', '2000D1']);
  });

  it('gives the same list to someone who skipped the contest', () => {
    expect(upsolveItems(round, 4, [])).toHaveLength(4);
  });
});

describe('goalFor', () => {
  it('uses the contest goal, then the default, then the fallback table', () => {
    expect(goalFor('div2', 7, 1400, 5, 3)).toBe(5);
    expect(goalFor('div2', 7, 1400, undefined, 3)).toBe(3);
    expect(goalFor('div2', 7, 1400)).toBe(4);
  });

  it('clamps to 1 and the number of problems', () => {
    expect(goalFor('div2', 6, 1400, 9)).toBe(6);
    expect(goalFor('div2', 6, 1400, 0)).toBe(1);
    expect(goalFor('div4', 8, 1400, undefined, -2)).toBe(1);
  });

  it('gives a top Starters finisher every problem', () => {
    expect(goalFor('starters', 7, null, undefined, undefined, 15)).toBe(7);
    expect(goalFor('starters', 7, null, undefined, undefined, 40)).toBe(5);
  });
});

describe('goalLabels', () => {
  it('uses the real problem letters in page order, sub-problems apart', () => {
    expect(goalLabels('div2', ['2000C', '2000A', '2000D2', '2000B', '2000D1'])).toEqual(['A', 'B', 'C', 'D1', 'D2']);
  });

  it('falls back to a typical round', () => {
    expect(goalLabels('div4')).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(goalLabels('starters')).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('shares one default between Div. 1 + 2 and Global', () => {
    expect(defaultKey('global')).toBe('div1+2');
    expect(defaultKey('div2')).toBe('div2');
  });
});

describe('goalHit', () => {
  it('hits when every problem inside the goal was solved in the contest', () => {
    expect(goalHit(4, 4)).toBe(true);
    expect(goalHit(4, 3)).toBe(false);
    expect(goalHit(4, 0)).toBe(false);
  });
});

describe('suggestRaise', () => {
  const result = (goal: number, solvedInContest: number) => ({ goal, solvedInContest });

  it('suggests one more when 3 of the last 4 were hit and the goal is below n', () => {
    expect(suggestRaise([result(3, 3), result(3, 1), result(3, 3), result(3, 3)], 6)).toBe(4);
  });

  it('stays quiet with fewer than 3 hits, fewer than 4 contests or a goal at n', () => {
    expect(suggestRaise([result(3, 3), result(3, 1), result(3, 1), result(3, 3)], 6)).toBeNull();
    expect(suggestRaise([result(3, 3), result(3, 3), result(3, 3)], 6)).toBeNull();
    expect(suggestRaise([result(6, 6), result(6, 6), result(6, 6), result(6, 6)], 6)).toBeNull();
  });

  it('only looks at the newest 4', () => {
    expect(suggestRaise([result(3, 0), result(3, 0), result(3, 3), result(3, 3), result(3, 3), result(3, 3)], 6)).toBeNull();
  });
});

describe('upsolveReminderDue', () => {
  const END = 1_000_000;
  const DAY = 86400;
  it('fires at 2 and 6 days only', () => {
    expect(upsolveReminderDue(END, 0, END + 2 * DAY - 1)).toBe(false);
    expect(upsolveReminderDue(END, 0, END + 2 * DAY)).toBe(true);
    expect(upsolveReminderDue(END, 1, END + 6 * DAY - 1)).toBe(false);
    expect(upsolveReminderDue(END, 1, END + 6 * DAY)).toBe(true);
    expect(upsolveReminderDue(END, 2, END + 60 * DAY)).toBe(false);
  });
});
