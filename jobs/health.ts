import { readFileSync } from 'node:fs';
import { getHealth, healthProblems, parseRowsWritten, rowsWrittenProblem, type WorkflowRun } from './lib';

const DAY = 86400;
const ANALYTICS_QUERY = `query ($account: String!, $database: String!, $day: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    d1AnalyticsAdaptiveGroups(limit: 10, filter: { databaseId: $database, date_geq: $day, date_leq: $day }) { sum { rowsWritten } }
  } }
}`;

// Yesterday (UTC, as Cloudflare dates are) from the Cloudflare analytics API. Skipped when its secrets are not set.
async function yesterdaysWrites(now: number): Promise<string[]> {
  const { CF_API_TOKEN: token, CF_ACCOUNT_ID: account } = process.env;
  if (!token || !account) {
    console.log('Skipping the D1 writes check: CF_API_TOKEN or CF_ACCOUNT_ID is not set');
    return [];
  }
  const database = /database_id\s*=\s*"([^"]+)"/.exec(readFileSync(new URL('../api/wrangler.toml', import.meta.url), 'utf8'))?.[1];
  const day = new Date((now - DAY) * 1000).toISOString().slice(0, 10);
  const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ query: ANALYTICS_QUERY, variables: { account, database, day } }),
  });
  if (!response.ok) throw new Error(`Cloudflare analytics returned ${response.status}`);
  return rowsWrittenProblem(parseRowsWritten(await response.json()));
}

async function recentRuns(workflow: string): Promise<WorkflowRun[]> {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/${workflow}.yml/runs?per_page=10`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'User-Agent': 'cp-club-tracker' },
  });
  if (!response.ok) throw new Error(`GitHub runs for ${workflow} returned ${response.status}`);
  const { workflow_runs: runs } = (await response.json()) as { workflow_runs: { created_at: string; conclusion: string | null }[] };
  return runs.map((run) => ({ createdAt: Date.parse(run.created_at) / 1000, conclusion: run.conclusion }));
}

const workflows = ['sync-solves', 'sync-contests', 'sync-problemset', 'participation', 'backfill', 'daily-judges'] as const;
const runs = Object.fromEntries(await Promise.all(workflows.map(async (w) => [w, await recentRuns(w)])));
const now = Math.floor(Date.now() / 1000);
const problems = [...healthProblems(await getHealth(), runs, now), ...(await yesterdaysWrites(now))];

if (problems.length) {
  for (const problem of problems) console.error(`PROBLEM: ${problem}`);
  process.exitCode = 1;
} else {
  console.log('All healthy');
}
