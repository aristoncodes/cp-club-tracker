import type { IngestSolve } from 'shared/types';
import { politeFetch } from '../lib';

const BASE = 'https://uhunt.onlinejudge.org/api';
const ACCEPTED = 90;

// uHunt's `/api/p` lists every problem as [pid, number, title, ...]. One request covers all handles; `/api/p/id/<pid>` would need one per solved problem.
export type Problems = Map<number, { number: number; title: string }>;
type Sub = [id: number, pid: number, verdict: number, runtime: number, time: number, ...rest: number[]];

async function fetchJson<T>(path: string): Promise<T> {
  const response = await politeFetch(`${BASE}${path}`);
  if (!response.ok) throw new Error(`uHunt ${path} returned ${response.status}`);
  return response.json() as Promise<T>;
}

export const parseProblems = (raw: [number, number, string][]): Problems => new Map(raw.map(([pid, number, title]) => [pid, { number, title }]));

// First accepted submission per problem, with the problem number UVa shows as the id.
export function parseSubs(handle: string, raw: { subs: Sub[] }, problems: Problems): IngestSolve[] {
  const first = new Map<number, number>();
  for (const [, pid, verdict, , time] of raw.subs) {
    if (verdict === ACCEPTED && time < (first.get(pid) ?? Infinity)) first.set(pid, time);
  }
  return [...first].flatMap(([pid, solvedAt]) => {
    const problem = problems.get(pid);
    if (!problem) return [];
    return [{
      platform: 'uva' as const,
      handle,
      problemId: String(problem.number),
      name: problem.title,
      url: `https://onlinejudge.org/external/${Math.floor(problem.number / 100)}/${problem.number}.pdf`,
      solvedAt,
      live: false,
    }];
  });
}

export async function fetchProblems(): Promise<Problems> {
  return parseProblems(await fetchJson('/p'));
}

// Null when uHunt has no such user (uname2uid answers 0).
export async function fetchSolves(handle: string, problems: Problems): Promise<IngestSolve[] | null> {
  const uid = await fetchJson<number>(`/uname2uid/${encodeURIComponent(handle)}`);
  if (!uid) return null;
  return parseSubs(handle, await fetchJson(`/subs-user/${uid}`), problems);
}
