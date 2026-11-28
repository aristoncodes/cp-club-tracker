import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('daily judges job', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads one site at a time, 1 second apart, and posts solves as found daily', async () => {
    process.env.API_URL = 'https://api.test';
    const calls: { at: number; method: string; url: string; body?: unknown }[] = [];
    const handles: Record<string, string[]> = { spoj: ['ex_spoj'], vjudge: ['ex_vj', 'gone'], uva: [] };
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({ at: Date.now(), method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined });
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
      if (url.includes('/ingest/handles')) return json(handles[new URL(url).searchParams.get('platform')!]);
      if (url.includes('/ingest/')) return json({ ok: true });
      if (url.includes('spoj.com')) return new Response(fixture('spoj-user.html'));
      if (url.endsWith('/gone')) return new Response('', { status: 404 });
      return new Response(fixture('vjudge-solve-detail.json'));
    });
    await import('./daily-judges');

    const external = calls.filter((c) => !c.url.startsWith('https://api.test'));
    expect(external.map((c) => new URL(c.url).host)).toEqual(['www.spoj.com', 'vjudge.net', 'vjudge.net']);
    expect(external[2].at - external[1].at).toBeGreaterThanOrEqual(990);

    const posted = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/solves')).flatMap((c) => c.body as { platform: string; found: string }[]);
    expect(posted.filter((s) => s.platform === 'spoj')).toHaveLength(4);
    expect(posted.filter((s) => s.platform === 'vjudge')).toHaveLength(7);
    expect(posted.every((s) => s.found === 'daily')).toBe(true);
    expect(calls.filter((c) => c.url.endsWith('/broken')).map((c) => c.body)).toEqual([{ platform: 'vjudge', handle: 'gone' }]);
    expect(calls.filter((c) => c.url.endsWith('/synced')).map((c) => (c.body as { platform: string }).platform)).toEqual(['spoj', 'vjudge', 'uva']);
  }, 15_000);
});
