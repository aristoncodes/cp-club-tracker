import type { Confidence, LearnTopic, LearnTopics, Resource } from 'shared/learn';
import { JUDGES, normaliseProblemLink } from 'shared/judges';
import type { IngestAssignment } from 'shared/types';
import { politeFetch } from '../lib';

// CP Ladder (https://cpladder.vercel.app) is a Next.js site. Problems are public JSON; topics, prerequisites and resources are read from the
// page data it embeds as `self.__next_f.push(...)` chunks. That format can change with any of its deploys, so every parser throws when
// the shape is off instead of returning less.
const BASE = 'https://cpladder.vercel.app';

export type LearnProblem = {
  platform: string;
  problemId: string;
  name: string;
  url: string;
  estRating: number;
  confidence: Confidence;
  stars: number;
  ladder: number;
  topics: { id: string; essential: 0 | 1 }[];
};

type RawProblem = { id: string; t: string; u: string; s: string; r: number; rs: string; rc: string; tp: string[]; ts: number[]; st: number; ld: number[]; k?: string };

const PLATFORMS: Record<string, string> = { cf: 'cf', ac: 'atcoder', cc: 'cc', lc: 'leetcode', cses: 'cses', spoj: 'spoj' };
const CONFIDENCE: Record<string, Confidence> = { l: 'low', m: 'medium', h: 'high' };

// Our id formats come from normaliseProblemLink so solves join. Anything it can't place keeps CP Ladder's own key and is Learn-only.
function ourId(raw: Pick<RawProblem, 'id' | 'u' | 's' | 'k'>): { platform: string; problemId: string; placed: boolean } {
  const link = normaliseProblemLink(raw.u);
  const platform = PLATFORMS[raw.s];
  if (platform && link?.platform === platform && link.problemId) return { platform, problemId: link.problemId, placed: true };
  if (!platform && link?.platform && link.problemId) return { platform: link.platform, problemId: link.problemId, placed: true };
  return { platform: platform ?? link?.judge ?? raw.s, problemId: raw.k ?? raw.id, placed: false };
}

// A topic's essential problems are those at its highest star level (4 stars where it has any), so every topic with problems has some.
export function parseProblems(rows: unknown): LearnProblem[] {
  if (!Array.isArray(rows)) throw new Error('CP Ladder problems.json is not a list');
  const raw = rows as RawProblem[];
  for (const p of raw) {
    const ok = typeof p.t === 'string' && typeof p.u === 'string' && Number.isInteger(p.r) && Number.isInteger(p.st) && Array.isArray(p.ld) && p.ld.length > 0 && Array.isArray(p.tp) && p.tp.length === p.ts?.length && (p.rs === 'cf' || p.rc in CONFIDENCE);
    if (!ok) throw new Error(`CP Ladder problem ${p.id} has an unexpected shape`);
  }
  const top = new Map<string, number>();
  for (const p of raw) p.tp.forEach((topic, i) => top.set(topic, Math.max(top.get(topic) ?? 0, p.ts[i])));
  const seen = new Set<string>();
  const problems: LearnProblem[] = [];
  for (const p of raw) {
    const { platform, problemId } = ourId(p);
    const key = `${platform}:${problemId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    problems.push({
      platform,
      problemId,
      name: p.t.trim(),
      url: p.u.replace(/^http:/, 'https:'),
      estRating: p.r,
      confidence: p.rs === 'cf' ? 'official' : CONFIDENCE[p.rc],
      stars: p.st,
      ladder: Math.min(...p.ld),
      topics: p.tp.map((id, i) => ({ id, essential: p.ts[i] === top.get(id) ? 1 : 0 })),
    });
  }
  return problems;
}

export function rscText(html: string): string {
  const chunk = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let text = '';
  for (const m of html.matchAll(chunk)) text += JSON.parse(`"${m[1]}"`) as string;
  if (!text) throw new Error('CP Ladder page has no page data');
  return text;
}

// The JSON value that follows `"key":` in the page data.
function valueAfter(text: string, key: string, open: '{' | '['): unknown {
  const at = text.indexOf(`"${key}":${open}`);
  if (at < 0) throw new Error(`CP Ladder page data has no "${key}"`);
  const start = at + key.length + 3;
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === open) depth += 1;
    else if (ch === close && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error(`CP Ladder "${key}" is cut off`);
}

type RawTopic = { id: string; title: string; category: string; minRating: number; stars: number; ladder: number; seq: number; tag: string };
type RawRequirement = { id: string; r: string[] };

// /topics holds every topic; /prerequisites holds what each one needs and the category names.
export function parseTopics(topicsHtml: string, prerequisitesHtml: string): LearnTopics {
  const rawTopics = Object.values(valueAfter(rscText(topicsHtml), 'topics', '{') as Record<string, RawTopic>);
  const prerequisites = rscText(prerequisitesHtml);
  const needs = new Map((valueAfter(prerequisites, 'topics', '[') as RawRequirement[]).map((t) => [t.id, t.r]));
  const categories = valueAfter(prerequisites, 'categories', '[') as { id: string; title: string }[];
  const ids = new Set(rawTopics.map((t) => t.id));
  const topics: LearnTopic[] = rawTopics.map((t) => {
    const r = needs.get(t.id);
    if (!r || typeof t.title !== 'string' || !Number.isInteger(t.ladder) || !Number.isInteger(t.seq) || !Number.isInteger(t.stars)) throw new Error(`CP Ladder topic ${t.id} has an unexpected shape`);
    const missing = r.find((id) => !ids.has(id));
    if (missing) throw new Error(`CP Ladder topic ${t.id} needs unknown topic ${missing}`);
    return { id: t.id, title: t.title, category: t.category, ladder: t.ladder, seq: t.seq, stars: t.stars, tag: t.tag, minRating: t.minRating, needs: r };
  });
  if (!categories.every((c) => c.id && c.title) || !topics.every((t) => categories.some((c) => c.id === t.category))) throw new Error('CP Ladder categories do not match its topics');
  return { categories, topics: topics.sort((a, b) => a.ladder - b.ladder || a.seq - b.seq) };
}

export function parseResources(topicHtml: string): Resource[] {
  const list = valueAfter(rscText(topicHtml), 'resources', '[') as Resource[];
  return list.map((r) => {
    if (typeof r.title !== 'string' || typeof r.url !== 'string') throw new Error('CP Ladder resource has an unexpected shape');
    return { kind: r.kind, source: r.source, title: r.title, url: r.url, note: r.note, starred: r.starred, stars: r.stars };
  });
}

type RawAssignmentProblem = { id: string; t: string; u: string; s: string; r: number; rs: string; rc: string; k?: string };

// The ids and titles of the coach's public assignments; other owners' are left out.
export function parseAssignmentList(json: unknown, owner: string): { id: string; title: string }[] {
  const list = (json as { public?: unknown } | null)?.public;
  if (!Array.isArray(list)) throw new Error('CP Ladder assignments are not a list');
  for (const a of list) if (typeof a?.id !== 'string' || typeof a.title !== 'string' || typeof a.owner !== 'string') throw new Error('A CP Ladder assignment has an unexpected shape');
  return list.filter((a) => a.owner.toLowerCase() === owner.toLowerCase()).map((a) => ({ id: a.id, title: a.title.trim() }));
}

// A problem is `manual` when its judge is one we never read, or its link doesn't give an id our solves can join to.
export function parseAssignment(json: unknown): IngestAssignment {
  const body = json as { assignment?: { id?: unknown; title?: unknown }; problems?: unknown } | null;
  if (typeof body?.assignment?.id !== 'string' || typeof body.assignment.title !== 'string' || !Array.isArray(body.problems)) throw new Error('A CP Ladder assignment has an unexpected shape');
  const seen = new Set<string>();
  const problems = (body.problems as RawAssignmentProblem[]).flatMap((p) => {
    if (typeof p.t !== 'string' || typeof p.u !== 'string' || typeof p.id !== 'string' || typeof p.s !== 'string') throw new Error(`CP Ladder assignment problem ${p.id} has an unexpected shape`);
    const { platform, problemId, placed } = ourId(p);
    if (seen.has(`${platform}:${problemId}`)) return [];
    seen.add(`${platform}:${problemId}`);
    const sync = JUDGES[platform as keyof typeof JUDGES]?.sync ?? 'none';
    return [{ platform, problemId, name: p.t.trim(), url: p.u.replace(/^http:/, 'https:'), estRating: Number.isInteger(p.r) ? p.r : null, confidence: p.rs === 'cf' ? ('official' as const) : (CONFIDENCE[p.rc] ?? null), manual: !placed || sync === 'none' }];
  });
  return { externalId: body.assignment.id, title: body.assignment.title.trim(), problems };
}

async function get(path: string): Promise<Response> {
  const response = await politeFetch(`${BASE}${path}`, 1000);
  if (!response.ok) throw new Error(`CP Ladder ${path} returned ${response.status}`);
  return response;
}

export const fetchProblems = async (): Promise<unknown> => (await get('/data/problems.json')).json();
export const fetchPage = async (path: string): Promise<string> => (await get(path)).text();
export const fetchAssignmentList = async (): Promise<unknown> => (await get('/api/assignments')).json();
export const fetchAssignment = async (id: string): Promise<unknown> => (await get(`/api/assignments/${id}`)).json();
