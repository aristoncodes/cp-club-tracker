import { useEffect, useState, type ReactNode } from 'react';
import { JUDGES } from 'shared/judges';
import { LADDERS } from 'shared/learn';
import { api } from '../api';
import { Button, ErrorText, Toggle } from '../ui';
import { ProblemRow, useLearn, useSaving, type TopicProblem } from './learn';

type Item = TopicProblem & { club: number; topics: string[] };
type Page = { total: number; pageSize: number; items: Item[] };
type Filters = { q: string; ladder: string; min: string; max: string; topic: string; status: string; source: string; stars: string; sort: string; seed: string };

const START: Filters = { q: '', ladder: '', min: '', max: '', topic: '', status: 'all', source: '', stars: '', sort: 'importance', seed: '' };
const RATINGS = Array.from({ length: 12 }, (_, i) => 800 + i * 200);
const SOURCES = ['cf', 'atcoder', 'cc', 'leetcode', 'cses', 'spoj', 'uva', 'usaco'] as const;
const SORTS = [['importance', 'Importance'], ['rating', 'Rating'], ['newest', 'Newest']];

export function Problems() {
  const { content } = useLearn();
  const [filters, setFilters] = useState(START);
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(30);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState(false);
  const [hideRatings, setHideRatings] = useState(false);
  const saving = useSaving();
  const titles = new Map(content?.topics.map((t) => [t.id, t.title]));
  const topicLabel = (ids: string[]) => ids.length ? `${ids.slice(0, 2).map((id) => titles.get(id)).join(', ')}${ids.length > 2 ? ` +${ids.length - 2}` : ''}` : undefined;
  const set = (patch: Partial<Filters>) => setFilters({ ...filters, ...patch });

  const load = (page: number) => {
    const params = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(filters)) if (value && !(key === 'status' && value === 'all')) params.set(key, value);
    return api<Page>(`/learn/problems?${params}`)
      .then((result) => {
        setItems((current) => (page === 0 ? result.items : [...current, ...result.items]));
        setTotal(result.total);
        setPageSize(result.pageSize);
        setError('');
      })
      .catch((err: Error) => setError(err.message));
  };
  // Typing waits a moment so each keystroke isn't a query.
  useEffect(() => {
    const timer = setTimeout(() => load(0), filters.q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [filters]);

  const field = 'h-9 w-full rounded-xl border border-line bg-card px-3 text-sm text-text outline-none focus:border-lime';
  const labelled = (label: string, children: ReactNode) => <label className="flex flex-col gap-1"><span className="label">{label}</span>{children}</label>;
  const select = (label: string, key: keyof Filters, options: [string, string][], any = 'Any') => labelled(label, (
    <select value={filters[key]} onChange={(e) => set({ [key]: e.target.value })} className={field}>
      <option value="">{any}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  ));
  const ratings = RATINGS.map((r): [string, string] => [String(r), String(r)]);
  const filtered = JSON.stringify({ ...filters, sort: '', seed: '' }) !== JSON.stringify({ ...START, sort: '', seed: '' });
  const active = [filters.q, filters.ladder, filters.min, filters.max, filters.topic, filters.source, filters.stars, filters.status === 'all' ? '' : filters.status].filter(Boolean).length;
  const search = (cls: string) => <input aria-label="Search problems" placeholder="Search problems" value={filters.q} onChange={(e) => set({ q: e.target.value })} className={`${field} ${cls}`} />;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Every problem on one Codeforces-style rating scale.</p>
      <div className="grid gap-4 lg:grid-cols-[272px_minmax(0,1fr)] lg:items-start">
        <aside className="flex flex-col gap-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto lg:rounded-[20px] lg:border lg:border-line lg:bg-card lg:p-4">
          <div className="flex items-center gap-2 lg:hidden">
            {search('flex-1')}
            <Button variant="secondary" aria-expanded={panel} onClick={() => setPanel(!panel)}>Filters{active ? ` (${active})` : ''}</Button>
          </div>
          <div className={`${panel ? 'flex' : 'hidden'} flex-col gap-3 rounded-[20px] border border-line bg-card p-4 lg:flex lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0`}>
            <div className="flex items-center justify-between"><h2 className="font-bold">Filters</h2>{filtered && <button className="cursor-pointer text-sm font-bold text-lime" onClick={() => setFilters({ ...START, sort: filters.sort, seed: filters.seed })}>Clear</button>}</div>
            <div className="hidden lg:block">{search('')}</div>
            {select('Ladder', 'ladder', LADDERS.map((l) => [String(l.n), `${l.code} ${l.name}`]))}
            <div className="grid grid-cols-2 gap-2">{select('Min rating', 'min', ratings, 'Any')}{select('Max rating', 'max', ratings, 'Any')}</div>
            {select('Topic', 'topic', (content?.topics ?? []).map((t) => [t.id, t.title]))}
            {labelled('Status', (
              <select value={filters.status} onChange={(e) => set({ status: e.target.value })} className={field}>
                <option value="all">All</option>
                <option value="unsolved">Unsolved</option>
                <option value="solved">Solved</option>
              </select>
            ))}
            {select('Source', 'source', SOURCES.map((s) => [s, JUDGES[s].name]))}
            {select('Stars', 'stars', [1, 2, 3, 4].map((n) => [String(n), '★'.repeat(n)]))}
          </div>
        </aside>
        <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted"><span className="num text-text">{total}</span> problems</p>
        <div className="flex flex-wrap items-center gap-3">
          <Toggle on={hideRatings} label="Hide ratings" onChange={setHideRatings} />
          <select aria-label="Sort" value={filters.sort === 'shuffle' ? '' : filters.sort} onChange={(e) => set({ sort: e.target.value, seed: '' })} className={`${field} w-auto`}>
            {filters.sort === 'shuffle' && <option value="">Shuffled</option>}
            {SORTS.map(([value, text]) => <option key={value} value={value}>Sort: {text}</option>)}
          </select>
          <Button variant="secondary" onClick={() => set({ sort: 'shuffle', seed: String(1 + Math.floor(Math.random() * 1_000_000)) })}>Shuffle</Button>
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="overflow-hidden rounded-[20px] border border-line bg-card">
        {items.map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={saving.view(p)} onSave={() => saving.save(p)} hideRating={hideRatings} topic={topicLabel(p.topics)} club={p.club} />)}
        {!items.length && !error && <p className="p-5 text-muted">No problems match these filters.</p>}
        {items.length < total && <button className="min-h-11 w-full cursor-pointer font-bold text-lime" onClick={() => load(Math.floor(items.length / pageSize))}>Show {pageSize} more</button>}
      </div>
      <p className="text-xs text-muted">1900 = official · ~1700 = estimated. Problems and ratings from CP Ladder.</p>
        </div>
      </div>
    </div>
  );
}
