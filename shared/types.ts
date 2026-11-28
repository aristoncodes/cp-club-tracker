export type Platform = 'cf' | 'cc' | 'atcoder' | 'leetcode' | 'cses' | 'spoj' | 'vjudge' | 'uva';
export type ContestPlatform = 'cf' | 'cc';
export type Period = 'day' | 'week' | 'month';

export type IngestContest = {
  platform: ContestPlatform;
  externalId: string;
  altExternalId?: string;
  name: string;
  url: string;
  startAt: number;
  endAt: number;
  counts: boolean;
};

export type IngestRating = { platform: Platform; handle: string; rating: number };

export type IngestSolve = {
  platform: Platform;
  handle: string;
  problemId: string;
  name?: string;
  rating?: number | string;
  tags?: string[];
  url?: string;
  solvedAt: number;
  live: boolean;
  fingerprint?: string;
  // Set by daily judges. `via` is the platform of the handle when the problem is on another judge (a VJudge solve of a SPOJ problem).
  found?: 'daily';
  via?: Platform;
};

// One CP Ladder assignment as the sync job reads it. `manual`: a judge or link we can't check, ticked off by logging the problem.
export type IngestAssignment = {
  externalId: string;
  title: string;
  problems: { platform: string; problemId: string; name: string; url: string; estRating: number | null; confidence: 'official' | 'high' | 'medium' | 'low' | null; manual: boolean }[];
};

// What sync-cpladder posts: the assignments it read, or the error that stopped it.
export type AssignmentSync = { startedAt: number; assignments?: IngestAssignment[]; error?: string };

export type HealthReport = {
  cfHandles: number;
  oldestCfSync: number | null;
  platforms: { platform: string; approvedHandles: number; lastRun: number | null; lastSolve: number | null }[];
  latestContests: { platform: string; startAt: number }[];
  stuckContests: string[];
  brokenHandles: string[];
  pushErrors: string[];
  potdPicks: number;
  cronMissed: number;
  pushBacklog: number;
};
