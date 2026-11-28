import { JUDGES } from './judges';
import { SETTING_DEFAULTS } from './settings';
import type { Platform } from './types';

export const CHALLENGE_TARGET = 50;
export const CHALLENGE_MIN_RATING = 1400;

const DEFAULT_RATING = 1200;
const LEETCODE_RP: Record<string, number> = { Easy: 1000, Medium: 1300, Hard: 1600 };

// Daily judges score like a cf problem of the official rating, else the CP Ladder estimate, else 0.
export function problemRp(platform: Platform, difficulty: number | string | null, estimate?: number | null): number {
  if (JUDGES[platform].sync === 'daily') return typeof difficulty === 'number' ? difficulty : (estimate ?? 0);
  if (platform === 'leetcode') return LEETCODE_RP[String(difficulty)] ?? DEFAULT_RATING;
  if (typeof difficulty !== 'number') return DEFAULT_RATING;
  if (platform === 'cc') return difficulty - 200;
  if (platform === 'atcoder') return Math.max(difficulty + 400, 800);
  return difficulty;
}

// A rough way to read other judges' user ratings on the Codeforces scale. Display only; scoring uses the CF rating.
// CodeChef and AtCoder use the same offsets as their problems; LeetCode's contest rating runs about 300 above Codeforces at the same level.
const USER_OFFSET: Partial<Record<Platform, number>> = { cc: -200, atcoder: 400, leetcode: -300 };

export const cfScaleRating = (platform: Platform, rating: number): number | null =>
  platform === 'cf' ? rating : platform in USER_OFFSET ? Math.max(rating + USER_OFFSET[platform]!, 0) : null;

// Every bonus is an extra on top of a solve's normal points: normal x (multiplier - 1), to 1 decimal. When a solve qualifies for several, only the biggest applies and the rest are 0 (a tie goes to the problem of the day). A multiplier is null when the solve doesn't qualify.
export function bonusExtras(normal: number, multipliers: { potd: number | null; assignment: number | null }): { potd: number; assignment: number } {
  const extra = (multiplier: number | null) => (multiplier === null ? 0 : Math.round(normal * (multiplier - 1) * 10) / 10);
  const potd = extra(multipliers.potd);
  const assignment = extra(multipliers.assignment);
  return assignment > potd ? { potd: 0, assignment } : { potd, assignment: 0 };
}

export function solvePoints(rp: number, userRating: number | null, live: boolean, liveMultiplier: number = SETTING_DEFAULTS.live_multiplier): number {
  const m = Math.min(Math.max(1 + (rp - (userRating ?? DEFAULT_RATING)) / 400, 0.5), 2);
  const points = 10 * (rp / 1000) ** 2 * m * (live ? liveMultiplier : 1);
  return Math.round(points * 10) / 10;
}
