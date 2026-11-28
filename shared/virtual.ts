import type { CfSubmission } from './cf';

const START_WINDOW = 900;
const WRONG_PENALTY = 20;
const IGNORED = ['COMPILATION_ERROR', 'TESTING', 'SKIPPED'];

export type VirtualCell = { solvedAt?: number; wrong: number };
export type VirtualResults = { seen: number[]; cells: Record<string, VirtualCell> };

export function virtualStart(submissions: CfSubmission[], cfContestId: number, clubStart: number): number | null {
  const start = submissions.find((s) => s.contestId === cfContestId && s.author.participantType === 'VIRTUAL' && s.author.startTimeSeconds !== undefined && s.author.startTimeSeconds >= clubStart && s.author.startTimeSeconds <= clubStart + START_WINDOW);
  return start?.author.startTimeSeconds ?? null;
}

// Reads are only the latest 10 submissions, so results build up across reads, and `seen` stops one being counted twice.
// `fresh` is already limited to this virtual's submissions; `indexOf` names the cell each one belongs to.
function record(previous: VirtualResults, fresh: CfSubmission[], startedAt: number, indexOf: (s: CfSubmission) => string): VirtualResults {
  const next: VirtualResults = { seen: [...previous.seen], cells: { ...previous.cells } };
  for (const submission of fresh.filter((s) => s.verdict && !IGNORED.includes(s.verdict) && !previous.seen.includes(s.id)).sort((a, b) => a.creationTimeSeconds - b.creationTimeSeconds)) {
    next.seen.push(submission.id);
    const index = indexOf(submission);
    const cell = next.cells[index] ?? { wrong: 0 };
    if (cell.solvedAt !== undefined) continue;
    next.cells[index] = submission.verdict === 'OK' ? { ...cell, solvedAt: submission.creationTimeSeconds - startedAt } : { ...cell, wrong: cell.wrong + 1 };
  }
  return next;
}

export function applySubmissions(previous: VirtualResults, submissions: CfSubmission[], cfContestId: number, startedAt: number): VirtualResults {
  return record(previous, submissions.filter((s) => s.contestId === cfContestId && s.author.participantType === 'VIRTUAL' && s.author.startTimeSeconds === startedAt), startedAt, (s) => s.problem.index);
}

// A designed set is a list of problems from different rounds, so nobody takes a Codeforces virtual. Everyone's clock is the club start.
// A member counts if their first submission to a set problem comes within the start window; a cell is named by the slot letter.
export type DesignedProblem = { index: string; problemId: string };

const inSet = (s: CfSubmission, problems: DesignedProblem[]) => problems.find((p) => p.problemId === `${s.problem.contestId}${s.problem.index}`);

export function designedStart(submissions: CfSubmission[], problems: DesignedProblem[], clubStart: number): number | null {
  return submissions.some((s) => inSet(s, problems) && s.creationTimeSeconds >= clubStart && s.creationTimeSeconds <= clubStart + START_WINDOW) ? clubStart : null;
}

export function applyDesigned(previous: VirtualResults, submissions: CfSubmission[], problems: DesignedProblem[], clubStart: number, clubEnd: number): VirtualResults {
  return record(previous, submissions.filter((s) => inSet(s, problems) && s.creationTimeSeconds >= clubStart && s.creationTimeSeconds <= clubEnd), clubStart, (s) => inSet(s, problems)!.index);
}

export function virtualScore(cells: Record<string, VirtualCell>): { solved: number; penalty: number } {
  const solved = Object.values(cells).filter((cell) => cell.solvedAt !== undefined);
  return {
    solved: solved.length,
    penalty: solved.reduce((sum, cell) => sum + Math.floor(cell.solvedAt! / 60) + WRONG_PENALTY * cell.wrong, 0),
  };
}

export function rankVirtual<T extends { cells: Record<string, VirtualCell> }>(rows: T[]): (T & { solved: number; penalty: number; rank: number })[] {
  const scored = rows.map((row) => ({ ...row, ...virtualScore(row.cells) })).sort((a, b) => b.solved - a.solved || a.penalty - b.penalty);
  return scored.map((row) => ({ ...row, rank: scored.findIndex((other) => other.solved === row.solved && other.penalty === row.penalty) + 1 }));
}
