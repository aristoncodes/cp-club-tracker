import { readFileSync } from 'node:fs';
import { normaliseProblemLink } from 'shared/judges';
import { describe, expect, it } from 'vitest';
import uvaProblems from '../fixtures/uva-problems.json';
import uvaSubs from '../fixtures/uva-subs.json';
import { parseSolved } from './spoj';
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
