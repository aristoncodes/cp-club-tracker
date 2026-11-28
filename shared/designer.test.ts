import { describe, expect, it } from 'vitest';
import { PRESETS, solvedByFrom } from './designer';

describe('designer presets', () => {
  it('every range is valid and slots never get easier', () => {
    for (const ranges of Object.values(PRESETS)) {
      ranges.forEach(([min, max], i) => {
        expect(min).toBeLessThanOrEqual(max);
        if (i) expect(min).toBeGreaterThanOrEqual(ranges[i - 1][0]);
      });
    }
    expect(Object.keys(PRESETS)).toEqual(['Div. 4', 'Div. 3', 'Div. 2', 'Div. 1']);
  });

  it('loosens step by step from the chosen level', () => {
    expect(solvedByFrom(0)).toEqual([0, 1, 3]);
    expect(solvedByFrom(1)).toEqual([1, 3]);
    expect(solvedByFrom(3)).toEqual([3]);
  });
});
