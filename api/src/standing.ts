import { divisionFor, practiceActive, PRACTICE_WINDOW_DAYS } from 'shared/divisions';

const DAY = 86400;

// Joined once into a list query as `w`: every member's distinct solves in the window from one GROUP BY, never a count per row.
export const recentSolvesJoin = (now: number, userColumn: string) =>
  `LEFT JOIN (SELECT user_id, COUNT(*) AS n FROM solves WHERE solved_at >= ${now - PRACTICE_WINDOW_DAYS * DAY} GROUP BY user_id) w ON w.user_id = ${userColumn}`;

// What a list row shows next to a name: the division, and the Active / Inactive tag.
export const standing = (row: { cfRating: number | null; divisionOverride: number | null; recent: number | null }, threshold: number) => ({
  division: divisionFor(row.cfRating, row.divisionOverride),
  practiceActive: practiceActive(row.recent ?? 0, threshold),
});
