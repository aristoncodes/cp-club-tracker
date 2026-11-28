import { describe, expect, it } from 'vitest';
import { divisionFor, practiceStatus } from './divisions';

describe('divisions', () => {
  it.each([[null, 4], [0, 4], [1199, 4], [1200, 3], [1399, 3], [1400, 2], [1899, 2], [1900, 1], [3500, 1]])('puts rating %s in Div %i', (rating, division) => {
    expect(divisionFor(rating)).toBe(division);
  });

  it('keeps a division set by hand until it is cleared', () => {
    expect(divisionFor(2000, 4)).toBe(4);
    expect(divisionFor(null, 1)).toBe(1);
    expect(divisionFor(2000, null)).toBe(1);
  });

  it('tags a non-member as not a member, whatever they solved, and a member by the threshold given', () => {
    expect(practiceStatus(false, 500)).toBe('not_member');
    expect(practiceStatus(true, 29)).toBe('inactive');
    expect(practiceStatus(true, 30)).toBe('active');
    expect(practiceStatus(true, 5, 5)).toBe('active');
    expect(practiceStatus(true, 0, 1)).toBe('inactive');
  });
});
