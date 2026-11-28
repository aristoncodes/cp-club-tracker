import { describe, expect, it } from 'vitest';
import { bonusExtras, cfScaleRating, problemRp, solvePoints } from './scoring';

describe('bonusExtras', () => {
  it('adds half the normal points for a 1.5x bonus, to one decimal', () => {
    expect(bonusExtras(39.2, { potd: 1.5, assignment: null })).toEqual({ potd: 19.6, assignment: 0 });
    expect(bonusExtras(13.7, { potd: null, assignment: 1.5 })).toEqual({ potd: 0, assignment: 6.9 });
  });

  it('gives nothing extra at 1x or without a bonus', () => {
    expect(bonusExtras(20, { potd: 1, assignment: null })).toEqual({ potd: 0, assignment: 0 });
    expect(bonusExtras(20, { potd: null, assignment: null })).toEqual({ potd: 0, assignment: 0 });
  });

  it('applies only the biggest when a solve qualifies for both, and a tie goes to the problem of the day', () => {
    expect(bonusExtras(20, { potd: 1.5, assignment: 2 })).toEqual({ potd: 0, assignment: 20 });
    expect(bonusExtras(20, { potd: 1.5, assignment: 1.25 })).toEqual({ potd: 10, assignment: 0 });
    expect(bonusExtras(20, { potd: 1.5, assignment: 1.5 })).toEqual({ potd: 10, assignment: 0 });
    expect(bonusExtras(20, { potd: 1, assignment: 1.5 })).toEqual({ potd: 0, assignment: 10 });
  });
});

describe('solvePoints', () => {
  it('matches the worked examples for a 1200 user', () => {
    expect(solvePoints(800, 1200, false)).toBe(3.2);
    expect(solvePoints(1200, 1200, false)).toBe(14.4);
    expect(solvePoints(1400, 1200, false)).toBe(29.4);
  });

  it('clamps the multiplier at 0.5 and 2', () => {
    expect(solvePoints(800, 2400, false)).toBe(3.2);
    expect(solvePoints(2400, 1200, false)).toBe(115.2);
  });

  it('gives 1.5x for a live solve', () => {
    expect(solvePoints(1200, 1200, true)).toBe(21.6);
  });

  it('counts an unrated user as 1200', () => {
    expect(solvePoints(1400, null, false)).toBe(29.4);
  });
});

describe('problemRp', () => {
  it('uses the cf rating, or 1200 if unrated', () => {
    expect(problemRp('cf', 1700)).toBe(1700);
    expect(problemRp('cf', null)).toBe(1200);
  });

  it('subtracts 200 on cc, or 1200 if missing', () => {
    expect(problemRp('cc', 1700)).toBe(1500);
    expect(problemRp('cc', null)).toBe(1200);
  });

  it('adds 400 on atcoder, floored at 800, or 1200 if missing', () => {
    expect(problemRp('atcoder', 1000)).toBe(1400);
    expect(problemRp('atcoder', -500)).toBe(800);
    expect(problemRp('atcoder', null)).toBe(1200);
  });

  it('maps leetcode difficulty names, or 1200 if missing', () => {
    expect(problemRp('leetcode', 'Easy')).toBe(1000);
    expect(problemRp('leetcode', 'Medium')).toBe(1300);
    expect(problemRp('leetcode', 'Hard')).toBe(1600);
    expect(problemRp('leetcode', null)).toBe(1200);
  });
});

describe('problemRp on daily judges', () => {
  it('scores a rated problem like a cf problem of that rating', () => {
    for (const p of ['cses', 'spoj', 'vjudge', 'uva'] as const) expect(problemRp(p, 1500)).toBe(1500);
  });

  it('gives an unrated problem 0 points', () => {
    expect(problemRp('cses', null)).toBe(0);
    expect(solvePoints(problemRp('spoj', null), 1200, false)).toBe(0);
  });

  it('uses the CP Ladder estimate when there is no official rating, and the official rating wins', () => {
    expect(problemRp('uva', null, 1300)).toBe(1300);
    expect(problemRp('uva', 1500, 1300)).toBe(1500);
  });

  it('leaves live platforms unchanged by an estimate', () => {
    expect(problemRp('cf', null, 1500)).toBe(1200);
  });

  it('reads other judges\' user ratings on the Codeforces scale, never below 0, and skips judges without ratings', () => {
    expect(cfScaleRating('cf', 1400)).toBe(1400);
    expect(cfScaleRating('cc', 1800)).toBe(1600);
    expect(cfScaleRating('atcoder', 800)).toBe(1200);
    expect(cfScaleRating('leetcode', 1900)).toBe(1600);
    expect(cfScaleRating('leetcode', 100)).toBe(0);
    expect(cfScaleRating('spoj', 100)).toBeNull();
  });
});
