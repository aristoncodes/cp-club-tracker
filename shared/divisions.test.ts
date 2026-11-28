import { describe, expect, it } from 'vitest';
import { divisionFor, practiceActive } from './divisions';

describe('divisions', () => {
  it.each([[null, 4], [0, 4], [1199, 4], [1200, 3], [1399, 3], [1400, 2], [1899, 2], [1900, 1], [3500, 1]])('puts rating %s in Div %i', (rating, division) => {
    expect(divisionFor(rating)).toBe(division);
  });

  it('keeps a division set by hand until it is cleared', () => {
    expect(divisionFor(2000, 4)).toBe(4);
    expect(divisionFor(null, 1)).toBe(1);
    expect(divisionFor(2000, null)).toBe(1);
  });

  it('is active from 30 solves in 30 days, or the threshold given', () => {
    expect(practiceActive(29)).toBe(false);
    expect(practiceActive(30)).toBe(true);
    expect(practiceActive(5, 5)).toBe(true);
    expect(practiceActive(0, 1)).toBe(false);
  });
});
