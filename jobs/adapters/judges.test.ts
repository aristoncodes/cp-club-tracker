import { readFileSync } from 'node:fs';
import { normaliseProblemLink } from 'shared/judges';
import { describe, expect, it } from 'vitest';
import uvaProblems from '../fixtures/uva-problems.json';
import uvaSubs from '../fixtures/uva-subs.json';
import vjudgeDetail from '../fixtures/vjudge-solve-detail.json';
import { parseSolved } from './spoj';
import { parseSolved as parseVjudge } from './vjudge';
import { parseProblems, parseSubs } from './uva';

const spojUser = readFileSync(new URL('../fixtures/spoj-user.html', import.meta.url), 'utf8');

describe('spoj', () => {
  it('reads the solved classical list, uppercased, without repeats or the todo list', () => {
    expect(parseSolved(spojUser)).toEqual(['TEST', 'PRIME1', 'FCTRL', 'ONP']);
  });

  it('reads nothing from a page without the list', () => {
    expect(parseSolved('<html><body>404</body></html>')).toEqual([]);
  });
});

describe('uva', () => {
  const solves = parseSubs('example', uvaSubs as never, parseProblems(uvaProblems as [number, number, string][]));

  it('keeps the first accepted submission per problem with its real time', () => {
    expect(solves.map((s) => [s.problemId, s.solvedAt])).toEqual([['100', 1700000500], ['102', 1700002000]]);
    expect(solves[0]).toMatchObject({ platform: 'uva', handle: 'example', name: 'The 3n + 1 problem', live: false });
  });

  it('uses the id normaliseProblemLink produces for the problem link', () => {
    for (const s of solves) expect(normaliseProblemLink(s.url!)).toMatchObject({ platform: 'uva', problemId: s.problemId });
  });
});

describe('vjudge', () => {
  it('keeps problems on judges we do not track as vjudge, under <OJ>-<id>', () => {
    const solves = parseVjudge('example', vjudgeDetail, 1700000000);
    expect(solves.map((s) => [s.platform, s.problemId, s.via])).toEqual([
      ['vjudge', 'SGU-519', undefined],
      ['vjudge', 'SGU-538', undefined],
      ['vjudge', 'URAL-1010', undefined],
      ['vjudge', 'URAL-1020', undefined],
      ['vjudge', 'URAL-1025', undefined],
      ['vjudge', 'URAL-1052', undefined],
      ['vjudge', 'URAL-1044', undefined],
    ]);
  });

  it('stores a mapped problem on its real judge, with the handle still VJudge', () => {
    const mapped = parseVjudge('example', { acRecords: { SPOJ: ['PRIME1', 'PRIME1'], UVA: ['100'], Codeforces: ['1A'], HDU: ['1000'] } }, 5);
    expect(mapped.map((s) => [s.platform, s.problemId, s.via])).toEqual([
      ['spoj', 'PRIME1', 'vjudge'],
      ['uva', '100', 'vjudge'],
      ['cf', '1A', 'vjudge'],
      ['vjudge', 'HDU-1000', undefined],
    ]);
    expect(mapped[0]).toMatchObject({ handle: 'example', solvedAt: 5, live: false });
  });
});
