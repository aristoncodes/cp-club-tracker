import { JUDGES } from 'shared/judges';
import type { HealthReport, Platform } from 'shared/types';

const USER_AGENT = 'cp-club-tracker/1.0 (college competitive programming club attendance tracker)';
const FETCH_TIMEOUT_MS = 30_000;
const lastCall = new Map<string, number>();

export async function politeFetch(url: string, gapMs = 1000, init: RequestInit = {}): Promise<Response> {
  const host = new URL(url).host;
  const wait = (lastCall.get(host) ?? 0) + gapMs - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall.set(host, Date.now());
  const send = () => fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT, ...init.headers } });
  // A dropped or hung connection (ECONNRESET, ETIMEDOUT, no answer in FETCH_TIMEOUT_MS) is retried once after another gap; HTTP error statuses are left to the caller.
  try {
    return await send();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, gapMs));
    lastCall.set(host, Date.now());
    return send();
  }
}

function ingestUrl(path: string): string {
  return `${process.env.API_URL}/api/ingest${path}`;
}

const secretHeader = () => ({ 'X-Ingest-Secret': process.env.INGEST_SECRET ?? '' });

export async function postIngest<T = void>(path: string, body: unknown): Promise<T> {
  const response = await fetch(ingestUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...secretHeader() },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Ingest ${path} returned ${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

export async function getIngest<T>(path: string): Promise<T> {
  const response = await fetch(ingestUrl(path), { headers: secretHeader() });
  if (!response.ok) throw new Error(`Ingest ${path} returned ${response.status}`);
  return response.json() as Promise<T>;
}

export async function getHandles(platform: string, due = false): Promise<string[]> {
  const response = await fetch(ingestUrl(`/handles?platform=${platform}${due ? '&due=1' : ''}`), { headers: secretHeader() });
  if (!response.ok) throw new Error(`Handles for ${platform} returned ${response.status}`);
  return response.json() as Promise<string[]>;
}

export async function getHistoryMissing(): Promise<string[]> {
  const response = await fetch(ingestUrl('/history-missing'), { headers: secretHeader() });
  if (!response.ok) throw new Error(`History list returned ${response.status}`);
  return response.json() as Promise<string[]>;
}

export async function getHealth(): Promise<HealthReport> {
  const response = await fetch(ingestUrl('/health'), { headers: secretHeader() });
  if (!response.ok) throw new Error(`Health returned ${response.status}`);
  return response.json() as Promise<HealthReport>;
}

export type WorkflowRun = { createdAt: number; conclusion: string | null };

const HOUR = 3600;
const DAY = 24 * HOUR;
const CF_FETCH_LIMIT = 30 * 60;
const OTHER_LANE_LIMIT = 10 * 60;
const DAILY_LANE_LIMIT = 26 * HOUR;
const PUSH_BACKLOG_LIMIT = 50;
export const D1_WRITES_LIMIT = 70_000;
const SOLVE_SILENCE_LIMIT = 14 * DAY;
const SOLVE_SILENCE_MIN_HANDLES = 5;
const JOB_LIMITS: Record<string, number> = { 'sync-solves': 30 * 60, 'sync-contests': 13 * HOUR, 'sync-problemset': 26 * HOUR, 'daily-judges': 26 * HOUR };

function workflowProblems(name: string, runs: WorkflowRun[], now: number): string[] {
  const limit = JOB_LIMITS[name];
  const problems: string[] = [];
  if (limit && (!runs[0] || now - runs[0].createdAt > limit)) problems.push(`${name} has not run in over ${Math.round(limit / 60)} min`);
  const finished = runs.filter((run) => run.conclusion && run.conclusion !== 'cancelled' && now - run.createdAt < DAY);
  const failures = finished.filter((run) => run.conclusion !== 'success').length;
  if (failures && failures * 2 >= finished.length) problems.push(`${name} is failing: ${failures} of its last ${finished.length} runs`);
  return problems;
}

export function healthProblems(report: HealthReport, runs: Record<string, WorkflowRun[]>, now: number): string[] {
  const problems: string[] = [];
  if (report.cfHandles && now - (report.oldestCfSync ?? 0) > CF_FETCH_LIMIT) problems.push('Codeforces fetch has not reached every handle in over 30 min');
  for (const { platform, approvedHandles, lastSolve } of report.platforms) {
    if (approvedHandles >= SOLVE_SILENCE_MIN_HANDLES && now - (lastSolve ?? 0) > SOLVE_SILENCE_LIMIT) problems.push(`No ${platform} solves in over 14 days`);
  }
  for (const platform of ['cf', 'cc']) {
    const latest = report.latestContests.find((contest) => contest.platform === platform);
    if (!latest || latest.startAt < now) problems.push(`${platform} has no upcoming contests imported`);
  }
  if (report.stuckContests.length) problems.push(`Attendance not finished for: ${report.stuckContests.join(', ')}`);
  if (report.pushErrors.length) problems.push(`Push notifications are failing: ${report.pushErrors.join(', ')}`);
  // Codeforces has its own pass check above; the other lanes run every 5 minutes, so two missed runs is a problem. Daily judges run once a day.
  for (const { platform, approvedHandles, lastRun } of report.platforms) {
    const daily = JUDGES[platform as Platform]?.sync === 'daily';
    if (platform !== 'cf' && approvedHandles && now - (lastRun ?? 0) > (daily ? DAILY_LANE_LIMIT : OTHER_LANE_LIMIT)) problems.push(`${platform} members have not been synced in over ${daily ? '26 h' : '10 min'}`);
  }
  if (report.cronMissed) problems.push(`${report.cronMissed} cron runs in the last day never finished (likely cut off for CPU)`);
  if (report.pushBacklog > PUSH_BACKLOG_LIMIT) problems.push(`${report.pushBacklog} push messages have waited over 5 min`);
  if (report.potdPicks === 0) problems.push('No problem of the day was picked today');
  if (report.brokenHandles.length) problems.push(`Broken handles: ${report.brokenHandles.join(', ')}`);
  for (const [name, list] of Object.entries(runs)) problems.push(...workflowProblems(name, list, now));
  return problems;
}

// The Cloudflare GraphQL answer for d1AnalyticsAdaptiveGroups: groups holding the day's summed writes, or none on a day with no queries.
export function parseRowsWritten(response: unknown): number {
  const body = response as { errors?: { message: string }[] | null; data?: { viewer?: { accounts?: { d1AnalyticsAdaptiveGroups?: { sum: { rowsWritten: number } }[] }[] } } };
  if (body.errors?.length) throw new Error(`Cloudflare analytics: ${body.errors[0].message}`);
  const groups = body.data?.viewer?.accounts?.[0]?.d1AnalyticsAdaptiveGroups;
  if (!groups) throw new Error('Cloudflare analytics returned no account');
  return groups.reduce((total, group) => total + group.sum.rowsWritten, 0);
}

export const rowsWrittenProblem = (rows: number): string[] => (rows > D1_WRITES_LIMIT ? [`${rows} D1 rows written yesterday (limit ${D1_WRITES_LIMIT})`] : []);
