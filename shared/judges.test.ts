import { describe, expect, it } from 'vitest';
import { foundText, howFound, JUDGES, judgeName, mapVjudge, normaliseProblemLink } from './judges';

describe('JUDGES', () => {
  it('syncs cf, cc, atcoder and leetcode live and the four daily judges daily', () => {
    expect([JUDGES.cf.sync, JUDGES.cc.sync, JUDGES.atcoder.sync, JUDGES.leetcode.sync]).toEqual(['live', 'live', 'live', 'live']);
    expect([JUDGES.cses.sync, JUDGES.spoj.sync, JUDGES.vjudge.sync, JUDGES.uva.sync]).toEqual(['daily', 'daily', 'daily', 'daily']);
    expect(JUDGES.usaco.sync).toBe('none');
    expect(JUDGES.logged.tile).toBe('ME');
  });
});

describe('mapVjudge', () => {
  it('maps tracked judges to our platform and id format', () => {
    expect(mapVjudge('CodeForces', '1201C')).toEqual({ platform: 'cf', problemId: '1201C' });
    expect(mapVjudge('Gym', '102000A')).toEqual({ platform: 'cf', problemId: '102000A' });
    expect(mapVjudge('CodeChef', 'FLOW001')).toEqual({ platform: 'cc', problemId: 'FLOW001' });
    expect(mapVjudge('AtCoder', 'abc300_a')).toEqual({ platform: 'atcoder', problemId: 'abc300_a' });
    expect(mapVjudge('CSES', '1068')).toEqual({ platform: 'cses', problemId: '1068' });
    expect(mapVjudge('SPOJ', 'TEST')).toEqual({ platform: 'spoj', problemId: 'TEST' });
    expect(mapVjudge('UVA', '100')).toEqual({ platform: 'uva', problemId: '100' });
  });

  it('returns null for judges we do not track', () => {
    expect(mapVjudge('HDU', '1000')).toBeNull();
    expect(mapVjudge('UVALive', '3000')).toBeNull();
  });
});

describe('normaliseProblemLink', () => {
  it('reads Codeforces problemset, contest, gym and group links as contest id + index', () => {
    const cf = { judge: 'cf', platform: 'cf', problemId: '1201C' };
    expect(normaliseProblemLink('https://codeforces.com/problemset/problem/1201/C')).toEqual(cf);
    expect(normaliseProblemLink('  http://www.codeforces.com/contest/1201/problem/C?locale=en#x ')).toEqual(cf);
    expect(normaliseProblemLink('codeforces.com/contest/1201/problem/C')).toEqual(cf);
    expect(normaliseProblemLink('https://codeforces.com/gym/102000/problem/A')).toEqual({ judge: 'cf', platform: 'cf', problemId: '102000A' });
    expect(normaliseProblemLink('https://codeforces.com/contest/1900/problem/B1')?.problemId).toBe('1900B1');
    expect(normaliseProblemLink('https://codeforces.com/group/abc123/contest/5/problem/D')?.problemId).toBe('5D');
  });

  it('reads CodeChef, AtCoder and LeetCode links in the adapters formats', () => {
    expect(normaliseProblemLink('https://www.codechef.com/problems/FLOW001')).toEqual({ judge: 'cc', platform: 'cc', problemId: 'FLOW001' });
    expect(normaliseProblemLink('https://www.codechef.com/START1/problems/ABC')?.problemId).toBe('ABC');
    expect(normaliseProblemLink('https://atcoder.jp/contests/abc300/tasks/abc300_a')).toEqual({ judge: 'atcoder', platform: 'atcoder', problemId: 'abc300_a' });
    expect(normaliseProblemLink('https://leetcode.com/problems/two-sum/description/')).toEqual({ judge: 'leetcode', platform: 'leetcode', problemId: 'two-sum' });
  });

  it('reads CSES, SPOJ and UVa links', () => {
    expect(normaliseProblemLink('https://cses.fi/problemset/task/1068')).toEqual({ judge: 'cses', platform: 'cses', problemId: '1068' });
    expect(normaliseProblemLink('https://www.spoj.com/problems/TEST/')).toEqual({ judge: 'spoj', platform: 'spoj', problemId: 'TEST' });
    expect(normaliseProblemLink('https://onlinejudge.org/external/1/100.pdf')).toEqual({ judge: 'uva', platform: 'uva', problemId: '100' });
    expect(normaliseProblemLink('https://onlinejudge.org/index.php?option=com_onlinejudge&Itemid=8&page=show_problem&problem=36')).toEqual({ judge: 'uva', platform: 'uva' });
  });

  it('maps VJudge links to the real judge when we track it, else keeps vjudge', () => {
    expect(normaliseProblemLink('https://vjudge.net/problem/CodeForces-1201C')).toEqual({ judge: 'cf', platform: 'cf', problemId: '1201C' });
    expect(normaliseProblemLink('https://vjudge.net/problem/UVA-100/origin')).toEqual({ judge: 'uva', platform: 'uva', problemId: '100' });
    expect(normaliseProblemLink('https://vjudge.net/problem/HDU-1000')).toEqual({ judge: 'vjudge', platform: 'vjudge', problemId: 'HDU-1000' });
  });

  it('returns the judge alone for USACO, Kattis, HackerRank and GeeksforGeeks', () => {
    expect(normaliseProblemLink('http://usaco.org/index.php?page=viewproblem2&cpid=1234')).toEqual({ judge: 'usaco' });
    expect(normaliseProblemLink('https://open.kattis.com/problems/hello')).toEqual({ judge: 'kattis' });
    expect(normaliseProblemLink('https://www.hackerrank.com/challenges/solve-me-first/problem')).toEqual({ judge: 'hackerrank' });
    expect(normaliseProblemLink('https://www.geeksforgeeks.org/problems/reverse-a-string/1')).toEqual({ judge: 'gfg' });
  });

  it('says how a solve was found, working it out for rows from before the column', () => {
    expect(howFound({ found: 'daily', platform: 'cf', live: 0, points: 0 })).toBe('daily');
    expect(howFound({ found: null, platform: 'cf', live: 1, points: 9 })).toBe('live');
    expect(howFound({ found: null, platform: 'spoj', live: 0, points: 0 })).toBe('daily');
    expect(howFound({ found: null, platform: 'cc', live: 0, points: 4 })).toBe('sync');
    expect(howFound({ found: null, platform: 'cc', live: 0, points: 0 })).toBe('history');
    expect(foundText('sync', 'cc', false)).toBe('CodeChef');
    expect(foundText('logged', 'usaco', true)).toBe('logged by you');
    expect(judgeName('kattis')).toBe('Kattis');
  });

  it('returns null for unknown sites, bad URLs and unrecognised paths', () => {
    expect(normaliseProblemLink('https://example.com/problems/1')).toBeNull();
    expect(normaliseProblemLink('not a url')).toBeNull();
    expect(normaliseProblemLink('https://codeforces.com/contests')).toBeNull();
    expect(normaliseProblemLink('')).toBeNull();
  });
});
