import { describe, expect, it } from 'vitest';
import { groupMembers, type GroupUser } from './groups';

const ist = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / 1000 - 19800;
const JULY_31 = ist(2027, 7, 31);
const AUG_1 = ist(2027, 8, 1);

const year2 = { kind: 'year' as const, rule: '{"year":2}' };
const year3 = { kind: 'year' as const, rule: '{"year":3}' };
const l2 = { kind: 'ladder' as const, rule: '{"min":1200,"max":1399}' };
const l3 = { kind: 'ladder' as const, rule: '{"min":1400,"max":1599}' };
const l0 = { kind: 'ladder' as const, rule: '{"unrated":true}' };
const l6 = { kind: 'ladder' as const, rule: '{"min":2100}' };

const member = (id: number, batchYear: number | null, cfRating: number | null, kind: GroupUser['kind'] = 'student'): GroupUser => ({ id, batchYear, kind, cfRating });

describe('groupMembers', () => {
  it('moves a member up a year on 1 August without anyone editing a group', () => {
    const users = [member(1, 2025, 1300)];
    expect(groupMembers(year2, users, JULY_31)).toEqual([1]);
    expect(groupMembers(year3, users, JULY_31)).toEqual([]);
    expect(groupMembers(year2, users, AUG_1)).toEqual([]);
    expect(groupMembers(year3, users, AUG_1)).toEqual([1]);
  });

  it('moves a member to the next ladder the day their rating crosses it', () => {
    expect(groupMembers(l2, [member(1, 2025, 1399)], AUG_1)).toEqual([1]);
    expect(groupMembers(l2, [member(1, 2025, 1400)], AUG_1)).toEqual([]);
    expect(groupMembers(l3, [member(1, 2025, 1400)], AUG_1)).toEqual([1]);
  });

  it('puts unrated members on L0 and open-ended ratings on the top ladder', () => {
    expect(groupMembers(l0, [member(1, 2025, null), member(2, 2025, 800)], AUG_1)).toEqual([1]);
    expect(groupMembers(l6, [member(1, 2025, 2100), member(2, 2025, 3000), member(3, 2025, 2099)], AUG_1)).toEqual([1, 2]);
  });

  it('leaves coaches and alumni out of year and ladder groups but not out of All members', () => {
    const users = [member(1, null, null, 'coach'), member(2, null, 1500, 'alumni'), member(3, 2025, 1500)];
    expect(groupMembers({ kind: 'all', rule: null }, users, AUG_1)).toEqual([1, 2, 3]);
    expect(groupMembers(l3, users, AUG_1)).toEqual([3]);
    expect(groupMembers(l0, users, AUG_1)).toEqual([]);
  });

  it('gives a custom group exactly its picked members', () => {
    expect(groupMembers({ kind: 'custom', rule: null }, [member(1, 2025, 1500)], AUG_1, [7, 8])).toEqual([7, 8]);
  });
});
