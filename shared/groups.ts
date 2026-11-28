import { studyYearOf, type MemberKind } from './batch';

export type GroupKind = 'all' | 'year' | 'ladder' | 'custom';
// Stored as JSON in groups.rule: a year of study, a current CF rating range (either end optional), or unrated.
export type GroupRule = { year?: number; min?: number; max?: number; unrated?: boolean };
export type GroupUser = { id: number; batchYear: number | null; kind: MemberKind; cfRating: number | null };

export const GROUP_UPDATES: Record<GroupKind, string> = {
  all: 'Everyone active',
  year: 'Moves up every 1 August',
  ladder: "Follows each member's rating",
  custom: 'You edit it',
};

// The one place a group's members are worked out. Year and ladder groups are read from the rule each time, so a member who moves up a year or crosses a rating is in the right group with nobody editing it. A custom group is its picked members.
export function groupMembers(group: { kind: GroupKind; rule: string | null }, users: GroupUser[], now: number, picked: number[] = []): number[] {
  if (group.kind === 'custom') return picked;
  if (group.kind === 'all') return users.map((u) => u.id);
  const rule = JSON.parse(group.rule ?? '{}') as GroupRule;
  return users
    .filter((u) => {
      if (u.kind !== 'student') return false;
      if (group.kind === 'year') return u.batchYear !== null && studyYearOf(u.batchYear, now) === rule.year;
      if (rule.unrated) return u.cfRating === null;
      return u.cfRating !== null && u.cfRating >= (rule.min ?? 0) && u.cfRating <= (rule.max ?? Infinity);
    })
    .map((u) => u.id);
}
