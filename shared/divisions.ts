import { SETTING_DEFAULTS } from './settings';

export type Division = 1 | 2 | 3 | 4;

// Lowest first, which is the order a member works up through the day's problems.
export const DIVISIONS: Division[] = [4, 3, 2, 1];

// A member's division from their current Codeforces rating; the lowest rating that reaches each, highest first.
export const DIVISION_CUTOFFS: { division: Division; min: number }[] = [
  { division: 1, min: 1900 },
  { division: 2, min: 1400 },
  { division: 3, min: 1200 },
  { division: 4, min: 0 },
];

export const PRACTICE_WINDOW_DAYS = 30;

export const isDivision = (value: unknown): value is Division => value === 1 || value === 2 || value === 3 || value === 4;

// A division an admin set by hand stays until cleared (null); unrated counts as under 1200.
export const divisionFor = (rating: number | null, override: number | null = null): Division =>
  isDivision(override) ? override : DIVISION_CUTOFFS.find((cutoff) => (rating ?? 0) >= cutoff.min)!.division;

export const divisionLabel = (division: number) => `Div ${division}`;

export type PracticeStatus = 'not_member' | 'active' | 'inactive';

// The practice tag: only an admin-chosen member can be Active (at least `threshold` distinct solves in the last 30 days) or Inactive. Not users.active, which means an enabled account.
export const practiceStatus = (member: boolean, solvesLast30Days: number, threshold: number = SETTING_DEFAULTS.inactive_solves_30d): PracticeStatus =>
  !member ? 'not_member' : solvesLast30Days >= threshold ? 'active' : 'inactive';

export const PRACTICE_LABELS: Record<PracticeStatus, string> = { not_member: 'Not a member yet', active: 'Active member', inactive: 'Inactive member' };
