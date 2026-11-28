import { divisionFor, practiceActive, PRACTICE_WINDOW_DAYS } from 'shared/divisions';

const DAY = 86400;

// A member's solves in the window, counted only up to the Active threshold: that is all the tag needs, so a row reads at most `cap` index entries.
export const recentSolves = (now: number, userColumn: string, cap: number) =>
  `(SELECT COUNT(*) FROM (SELECT 1 FROM solves WHERE user_id = ${userColumn} AND solved_at >= ${now - PRACTICE_WINDOW_DAYS * DAY} LIMIT ${Math.max(1, Math.floor(cap))}))`;

// What a list row shows next to a name: the division, and the Active / Inactive tag.
export const standing = (row: { cfRating: number | null; divisionOverride: number | null; recent: number | null }, threshold: number) => ({
  division: divisionFor(row.cfRating, row.divisionOverride),
  practiceActive: practiceActive(row.recent ?? 0, threshold),
});
