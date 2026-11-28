import { describe, expect, it } from 'vitest';
import type { HealthReport } from 'shared/types';
import { readFileSync } from 'node:fs';
import { healthProblems, parseRowsWritten, rowsWrittenProblem } from './lib';

const NOW = 1_800_000_000;
const HOUR = 3600;
const DAY = 86400;

const healthy: HealthReport = {
  cfHandles: 3,
  oldestCfSync: NOW - 60,
  platforms: [{ platform: 'cf', approvedHandles: 10, lastRun: NOW - 60, lastSolve: NOW - DAY }],
  latestContests: [
    { platform: 'cf', startAt: NOW + DAY },
    { platform: 'cc', startAt: NOW + DAY },
  ],
  stuckContests: [],
  brokenHandles: [],
  pushErrors: [],
  potdPicks: 5,
  cronMissed: 0,
  pushBacklog: 0,
};
const runs = {
  'sync-solves': [{ createdAt: NOW - 300, conclusion: 'success' }],
  'sync-contests': [{ createdAt: NOW - HOUR, conclusion: 'success' }],
  participation: [],
  backfill: [],
};

describe('healthProblems', () => {
  it('is quiet when everything is fine', () => {
    expect(healthProblems(healthy, runs, NOW)).toEqual([]);
  });

  it('reports a Codeforces fetch that stopped', () => {
    expect(healthProblems({ ...healthy, oldestCfSync: NOW - 2 * HOUR }, runs, NOW)[0]).toContain('Codeforces fetch');
    expect(healthProblems({ ...healthy, cfHandles: 0, oldestCfSync: null }, runs, NOW)).toEqual([]);
  });

  it('reports a platform with no solves only once enough students use it', () => {
    const quiet = [{ platform: 'cc', approvedHandles: 5, lastRun: NOW - 60, lastSolve: NOW - 15 * DAY }];
    expect(healthProblems({ ...healthy, platforms: quiet }, runs, NOW)[0]).toContain('cc');
    expect(healthProblems({ ...healthy, platforms: [{ ...quiet[0], approvedHandles: 4 }] }, runs, NOW)).toEqual([]);
  });

  it('reports missing upcoming contests, stuck attendance and broken handles', () => {
    const report = { ...healthy, latestContests: [{ platform: 'cf', startAt: NOW - DAY }], stuckContests: ['Round 1'], brokenHandles: ['cf:gone'] };
    const problems = healthProblems(report, runs, NOW).join('\n');
    expect(problems).toContain('cf has no upcoming');
    expect(problems).toContain('cc has no upcoming');
    expect(problems).toContain('Round 1');
    expect(problems).toContain('cf:gone');
  });

  it('reports a lane not run in 10 minutes only when it has members', () => {
    const lane = (lastRun: number | null, approvedHandles = 3) => [{ platform: 'leetcode', approvedHandles, lastRun, lastSolve: NOW - DAY }];
    expect(healthProblems({ ...healthy, platforms: lane(NOW - 600) }, runs, NOW)).toEqual([]);
    expect(healthProblems({ ...healthy, platforms: lane(NOW - 601) }, runs, NOW)[0]).toContain('leetcode members');
    expect(healthProblems({ ...healthy, platforms: lane(null) }, runs, NOW)[0]).toContain('leetcode members');
    expect(healthProblems({ ...healthy, platforms: lane(null, 0) }, runs, NOW)).toEqual([]);
  });

  it('gives a daily judge a day and two hours before its lane counts as unsynced', () => {
    const lane = (lastRun: number) => [{ platform: 'spoj', approvedHandles: 3, lastRun, lastSolve: NOW - DAY }];
    expect(healthProblems({ ...healthy, platforms: lane(NOW - 26 * HOUR) }, runs, NOW)).toEqual([]);
    expect(healthProblems({ ...healthy, platforms: lane(NOW - 26 * HOUR - 1) }, runs, NOW)[0]).toContain('spoj members have not been synced in over 26 h');
  });

  it('reports cron runs that never finished and a push backlog over 50', () => {
    expect(healthProblems({ ...healthy, cronMissed: 1 }, runs, NOW)[0]).toContain('never finished');
    expect(healthProblems({ ...healthy, pushBacklog: 50 }, runs, NOW)).toEqual([]);
    expect(healthProblems({ ...healthy, pushBacklog: 51 }, runs, NOW)[0]).toContain('51 push');
  });

  it("reads yesterday's D1 writes from the analytics answer and flags over 70,000", () => {
    const fixture = JSON.parse(readFileSync(new URL('./fixtures/cf-d1-analytics.json', import.meta.url), 'utf8'));
    expect(parseRowsWritten(fixture)).toBe(70_000);
    expect(rowsWrittenProblem(70_000)).toEqual([]);
    expect(rowsWrittenProblem(70_001)[0]).toContain('70001');
    expect(parseRowsWritten({ data: { viewer: { accounts: [{ d1AnalyticsAdaptiveGroups: [] }] } } })).toBe(0);
    expect(() => parseRowsWritten({ data: null, errors: [{ message: 'denied' }] })).toThrow('denied');
  });

  it('reports failing push notifications', () => {
    expect(healthProblems({ ...healthy, pushErrors: ['InvalidCredentials'] }, runs, NOW)[0]).toContain('InvalidCredentials');
  });

  it('reports stale and failing jobs, ignoring cancelled runs', () => {
    const late = { ...runs, 'sync-solves': [{ createdAt: NOW - HOUR, conclusion: 'success' }] };
    expect(healthProblems(healthy, late, NOW)[0]).toContain('sync-solves has not run');
    const failing = { ...runs, 'sync-solves': [{ createdAt: NOW - 300, conclusion: 'failure' }, { createdAt: NOW - 600, conclusion: 'cancelled' }, { createdAt: NOW - 900, conclusion: 'failure' }] };
    expect(healthProblems(healthy, failing, NOW)[0]).toContain('sync-solves is failing');
    const recovered = { ...runs, participation: [{ createdAt: NOW - 2 * DAY, conclusion: 'failure' }] };
    expect(healthProblems(healthy, recovered, NOW)).toEqual([]);
  });

  it('reports a day with no problem of the day', () => {
    expect(healthProblems({ ...healthy, potdPicks: 0 }, runs, NOW)).toContain('No problem of the day was picked today');
  });
});
