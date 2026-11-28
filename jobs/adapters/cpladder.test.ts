import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import problems from '../fixtures/cpladder-problems.json';
import { parseAssignment, parseAssignmentList, parseProblems, parseResources, parseTopics } from './cpladder';

const page = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');

describe('cpladder problems', () => {
  const parsed = parseProblems(problems);
  const find = (platform: string) => parsed.find((p) => p.platform === platform);

  it('uses our own problem ids so solves join, and drops repeats', () => {
    expect(parsed).toHaveLength(problems.length - 1);
    expect(parsed[0]).toMatchObject({ platform: 'cf', problemId: '669E', name: 'Little Artem and Time Machine', estRating: 1900, confidence: 'medium', ladder: 3 });
    expect(find('atcoder')?.problemId).toMatch(/^[a-z]+\d+_[a-z]$/);
    expect(find('leetcode')?.problemId).toMatch(/^[a-z0-9-]+$/);
    expect(find('cses')?.problemId).toMatch(/^\d+$/);
  });

  it('keeps CP Ladder ids for what we cannot place, and judges we do not sync', () => {
    expect(parsed.find((p) => p.problemId.startsWith('edu'))?.platform).toBe('cf');
    expect(find('usaco')).toBeDefined();
  });

  it('marks an official Codeforces rating and the confidence of an estimate', () => {
    expect(parsed.filter((p) => p.confidence === 'official').length).toBeGreaterThan(0);
    expect(parsed.every((p) => ['official', 'low', 'medium', 'high'].includes(p.confidence))).toBe(true);
    expect(find('cc')?.url.startsWith('https://')).toBe(true);
  });

  it('marks as essential the problems at a topic\'s highest star level', () => {
    const rows = [
      { id: 'cf-1A', t: 'A', u: 'https://codeforces.com/problemset/problem/1/A', s: 'cf', r: 800, rs: 'cf', tp: ['x', 'y'], ts: [4, 2], st: 4, ld: [1], rc: 'h' },
      { id: 'cf-2A', t: 'B', u: 'https://codeforces.com/problemset/problem/2/A', s: 'cf', r: 900, rs: 'cf', tp: ['x', 'y'], ts: [3, 2], st: 3, ld: [2, 3], rc: 'h' },
    ];
    const [a, b] = parseProblems(rows);
    expect(a.topics).toEqual([{ id: 'x', essential: 1 }, { id: 'y', essential: 1 }]);
    expect(b.topics).toEqual([{ id: 'x', essential: 0 }, { id: 'y', essential: 1 }]);
    expect(b.ladder).toBe(2);
  });

  it('fails loudly when the shape changes', () => {
    expect(() => parseProblems({ problems: [] })).toThrow();
    expect(() => parseProblems([{ id: 'cf-1A', t: 'A' }])).toThrow(/unexpected shape/);
  });
});

describe('cpladder pages', () => {
  const content = parseTopics(page('cpladder-topics.html'), page('cpladder-prerequisites.html'));

  it('reads topics in study order with what each one needs', () => {
    expect(content.topics.map((t) => t.id).slice(0, 3)).toEqual(['programming', 'intro_to_cpp', 'variables_and_data_types']);
    expect(content.topics.find((t) => t.id === 'loops')).toMatchObject({ title: 'Loops', ladder: 0, stars: 4, needs: ['conditional_statements'] });
    expect(content.topics.find((t) => t.id === 'binary_search')?.needs.length).toBeGreaterThan(0);
    expect(content.categories.find((c) => c.id === 'basics')).toEqual({ id: 'basics', title: 'Basics' });
  });

  it('reads resources', () => {
    const resources = parseResources(page('cpladder-topic.html'));
    expect(resources).toHaveLength(13);
    expect(resources[0]).toEqual({ kind: 'article', source: 'USACO Guide', title: 'Binary Search', url: 'https://usaco.guide/silver/binary-search?lang=cpp', note: '', starred: true, stars: 4 });
  });

  it('fails loudly on a page without its data', () => {
    expect(() => parseTopics('<html></html>', page('cpladder-prerequisites.html'))).toThrow(/no page data/);
    expect(() => parseResources(page('cpladder-topics.html'))).toThrow(/no "resources"/);
  });
});

describe('cpladder assignments', () => {
  const list = JSON.parse(page('cpladder-assignments.json'));
  const detail = JSON.parse(page('cpladder-assignment-detail.json'));

  it("lists only the coach's public assignments", () => {
    expect(parseAssignmentList(list, 'anshul_johri')).toHaveLength(5);
    expect(parseAssignmentList(list, 'someone_else')).toEqual([]);
    expect(parseAssignmentList(list, 'Anshul_Johri')[0]).toEqual({ id: '61a92138-b301-449d-aafe-e1a5a3fb7233', title: 'Dynamic Programming (Div 2)' });
    expect(() => parseAssignmentList({ public: 'x' }, 'a')).toThrow();
  });

  it('maps problems to our ids and marks what we cannot check as manual', () => {
    const a = parseAssignment(detail);
    expect(a.problems).toHaveLength(35);
    expect(a.problems[0]).toMatchObject({ platform: 'atcoder', problemId: 'dp_a', name: 'Frog 1', estRating: 900, confidence: 'medium', manual: false });
    expect(a.problems[1]).toMatchObject({ platform: 'cses', problemId: '1643', manual: false });
    expect(a.problems.filter((p) => p.platform === 'cf').every((p) => /^\d+[A-Z]\d?$/.test(p.problemId))).toBe(true);
    const usaco = { assignment: { id: 'x', title: 'T' }, problems: [{ id: 'usaco-1', t: 'Haybales', u: 'http://usaco.org/index.php?cpid=1', s: 'usaco', r: 900, rs: 'ag', rc: 'l' }] };
    expect(parseAssignment(usaco).problems[0]).toMatchObject({ platform: 'usaco', problemId: 'usaco-1', manual: true, url: 'https://usaco.org/index.php?cpid=1' });
    expect(() => parseAssignment({ assignment: {}, problems: [] })).toThrow();
  });
});
