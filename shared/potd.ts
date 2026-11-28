import { DIVISIONS, type Division } from './divisions';
import { SETTING_DEFAULTS } from './settings';

// One problem a day per division, drawn from the CP Ladder problems (their difficulty estimate, both ends included) on judges whose solves we sync, so a solve can be checked.
export const POTD_RANGES: Record<Division, { min: number; max: number }> = {
  4: { min: 1000, max: 1300 },
  3: { min: 1300, max: 1500 },
  2: { min: 1500, max: 1800 },
  1: { min: 1900, max: 2300 },
};
export const POTD_PLATFORMS = ['cf', 'atcoder'];
export const POTD_REPEAT_DAYS = 90;

// The multiplier a problem-of-the-day solve earns: 1.5x normally, 1x (nothing extra) if the tags were revealed first.
export const potdMultiplier = (revealedBeforeSolve: boolean, multiplier: number = SETTING_DEFAULTS.potd_multiplier, revealed: number = SETTING_DEFAULTS.potd_multiplier_revealed) => (revealedBeforeSolve ? revealed : multiplier);

// The divisions a member works through on a day: their own, then each one up to Div 1.
export const potdChain = (own: Division): Division[] => DIVISIONS.filter((division) => division <= own);

// A solve of division j's problem counts when j is the member's own division, or when they already solved j + 1's problem that day in the chain (the chain goes up, so numbers fall).
export const potdChainBonus = (problemDivision: Division, ownDivision: Division, chainDivisionsToday: Division[]) =>
  problemDivision === ownDivision || chainDivisionsToday.includes((problemDivision + 1) as Division);
