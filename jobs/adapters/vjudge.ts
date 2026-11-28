import { mapVjudge } from 'shared/judges';
import type { IngestSolve } from 'shared/types';
import { politeFetch } from '../lib';

type SolveDetail = { acRecords: Record<string, string[]> };

// A problem VJudge can map to its real judge is stored there (so it counts once with a solve on that judge); the rest are kept as `vjudge` with `<OJ>-<id>`. VJudge gives no solve times.
export function parseSolved(handle: string, detail: SolveDetail, seenAt: number): IngestSolve[] {
  return Object.entries(detail.acRecords).flatMap(([oj, ids]) =>
    [...new Set(ids)].map((id): IngestSolve => {
      const mapped = mapVjudge(oj, id);
      return {
        platform: mapped?.platform ?? 'vjudge',
        handle,
        problemId: mapped?.problemId ?? `${oj}-${id}`,
        solvedAt: seenAt,
        live: false,
        ...(mapped && { via: 'vjudge' }),
      };
    }),
  );
}

// Null when VJudge has no such user (404). The caller passes the time of the run that first saw each problem.
export async function fetchSolves(handle: string, seenAt: number): Promise<IngestSolve[] | null> {
  const response = await politeFetch(`https://vjudge.net/user/solveDetail/${encodeURIComponent(handle)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`VJudge returned ${response.status}`);
  return parseSolved(handle, (await response.json()) as SolveDetail, seenAt);
}
