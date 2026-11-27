import * as cheerio from 'cheerio';
import type { IngestSolve } from 'shared/types';
import { politeFetch } from '../lib';

// Codes in the "List of solved classical problems" table, uppercased. SPOJ gives no solve times.
export function parseSolved(html: string): string[] {
  const $ = cheerio.load(html);
  const heading = $('h4').filter((_, el) => /solved classical problems/i.test($(el).text())).first();
  const codes = heading.nextAll('table').first().find('td a').map((_, el) => $(el).text().trim().toUpperCase());
  return [...new Set(codes.get().filter(Boolean))];
}

// Null when SPOJ has no such user (a broken handle). The caller passes the time of the run that first saw each problem.
export async function fetchSolves(handle: string, seenAt: number): Promise<IngestSolve[] | null> {
  const response = await politeFetch(`https://www.spoj.com/users/${encodeURIComponent(handle)}/`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`SPOJ returned ${response.status}`);
  return parseSolved(await response.text()).map((code) => ({
    platform: 'spoj' as const,
    handle,
    problemId: code,
    url: `https://www.spoj.com/problems/${code}/`,
    solvedAt: seenAt,
    live: false,
  }));
}
