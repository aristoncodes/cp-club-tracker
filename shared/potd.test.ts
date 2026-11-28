import { describe, expect, it } from 'vitest';
import { DIVISIONS } from './divisions';
import { POTD_PLATFORMS, POTD_RANGES, potdChain, potdChainBonus, potdMultiplier } from './potd';

describe('problem of the day', () => {
  it('earns 1.5x points normally and 1x if the tags were revealed first', () => {
    expect(potdMultiplier(false)).toBe(1.5);
    expect(potdMultiplier(true)).toBe(1);
    expect(potdMultiplier(false, 2, 1.2)).toBe(2);
    expect(potdMultiplier(true, 2, 1.2)).toBe(1.2);
  });

  it('draws from the club ranges on judges whose solves we sync', () => {
    expect(POTD_RANGES).toEqual({ 4: { min: 1000, max: 1300 }, 3: { min: 1300, max: 1500 }, 2: { min: 1500, max: 1800 }, 1: { min: 1900, max: 2300 } });
    expect(DIVISIONS.every((division) => POTD_RANGES[division].min < POTD_RANGES[division].max)).toBe(true);
    expect(POTD_PLATFORMS).toEqual(['cf', 'atcoder']);
  });

  it('chains from a division up to Div 1', () => {
    expect(potdChain(4)).toEqual([4, 3, 2, 1]);
    expect(potdChain(2)).toEqual([2, 1]);
    expect(potdChain(1)).toEqual([1]);
  });

  it('counts the own division, then each step up only after the one before it', () => {
    expect(potdChainBonus(3, 3, [])).toBe(true);
    expect(potdChainBonus(2, 3, [])).toBe(false);
    expect(potdChainBonus(2, 3, [3])).toBe(true);
    expect(potdChainBonus(1, 3, [3])).toBe(false);
    expect(potdChainBonus(1, 3, [3, 2])).toBe(true);
    expect(potdChainBonus(4, 3, [3])).toBe(false);
  });
});
