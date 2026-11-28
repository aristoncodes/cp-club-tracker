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
