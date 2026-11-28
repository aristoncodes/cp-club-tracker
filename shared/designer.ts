// Contest designer presets: a rating range per slot, easiest first. Slot letters are A, B, C...
export const PRESETS: Record<string, [number, number][]> = {
  'Div. 4': [[800, 800], [800, 900], [900, 1100], [1100, 1300], [1300, 1500], [1500, 1700]],
  'Div. 3': [[800, 1000], [900, 1100], [1100, 1400], [1400, 1700], [1700, 1900], [1900, 2200]],
  'Div. 2': [[800, 1000], [1000, 1300], [1300, 1600], [1600, 1900], [1900, 2200], [2200, 2500]],
  'Div. 1': [[1600, 1900], [1900, 2200], [2200, 2500], [2500, 2800], [2800, 3100]],
};

// "Already solved by": the most group members who may have solved a problem.
export const SOLVED_BY = [0, 1, 3];

// The levels to try for a slot: the chosen one, then each looser one.
export const solvedByFrom = (chosen: number): number[] => SOLVED_BY.filter((level) => level >= chosen);
