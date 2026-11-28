import { useEffect, useState } from 'react';
import { JUDGES } from 'shared/judges';
import { LADDERS } from 'shared/learn';
import { api } from '../api';
import { Button, Card, ErrorText, inputClass, Toggle } from '../ui';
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
  const [hideRatings, setHideRatings] = useState(false);
  const saving = useSaving();
  const titles = new Map(content?.topics.map((t) => [t.id, t.title]));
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

  const select = (label: string, key: keyof Filters, options: [string, string][]) => (
    <select aria-label={label} value={filters[key]} onChange={(e) => set({ [key]: e.target.value })} className={`${inputClass} w-auto min-w-28`}>
      <option value="">{label}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
  const filtered = JSON.stringify({ ...filters, sort: '', seed: '' }) !== JSON.stringify({ ...START, sort: '', seed: '' });

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Every problem on one Codeforces-style rating scale.</p>
      <Card className="flex flex-wrap items-center gap-2">
        <input aria-label="Search problems" placeholder="Search problems" value={filters.q} onChange={(e) => set({ q: e.target.value })} className={`${inputClass} w-full sm:w-60`} />
        {select('Ladder', 'ladder', LADDERS.map((l) => [String(l.n), `${l.code} ${l.name}`]))}
        {select('Min rating', 'min', RATINGS.map((r) => [String(r), String(r)]))}
        {select('Max rating', 'max', RATINGS.map((r) => [String(r), String(r)]))}
        {select('Topic', 'topic', (content?.topics ?? []).map((t) => [t.id, t.title]))}
        <select aria-label="Status" value={filters.status} onChange={(e) => set({ status: e.target.value })} className={`${inputClass} w-auto min-w-28`}>
          <option value="all">All</option>
          <option value="unsolved">Unsolved</option>
          <option value="solved">Solved</option>
        </select>
        {select('Source', 'source', SOURCES.map((s) => [s, JUDGES[s].name]))}
        {select('Stars', 'stars', [1, 2, 3, 4].map((n) => [String(n), '★'.repeat(n)]))}
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted"><span className="num text-text">{total}</span> problems{filtered && <button className="ml-3 cursor-pointer font-bold text-lime" onClick={() => setFilters({ ...START, sort: filters.sort, seed: filters.seed })}>Clear filters</button>}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Toggle on={hideRatings} label="Hide ratings" onChange={setHideRatings} />
          <select aria-label="Sort" value={filters.sort === 'shuffle' ? '' : filters.sort} onChange={(e) => set({ sort: e.target.value, seed: '' })} className={`${inputClass} w-auto`}>
            {filters.sort === 'shuffle' && <option value="">Shuffled</option>}
            {SORTS.map(([value, text]) => <option key={value} value={value}>Sort: {text}</option>)}
          </select>
          <Button variant="secondary" onClick={() => set({ sort: 'shuffle', seed: String(1 + Math.floor(Math.random() * 1_000_000)) })}>Shuffle</Button>
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="overflow-hidden rounded-[20px] border border-line bg-card">
        {items.map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={saving.view(p)} onSave={() => saving.save(p)} hideRating={hideRatings} topic={titles.get(p.topics[0])} club={p.club} />)}
        {!items.length && !error && <p className="p-5 text-muted">No problems match these filters.</p>}
        {items.length < total && <button className="min-h-11 w-full cursor-pointer font-bold text-lime" onClick={() => load(Math.floor(items.length / pageSize))}>Show {pageSize} more</button>}
      </div>
      <p className="text-xs text-muted">1900 = official · ~1700 = estimated. Problems and ratings from CP Ladder.</p>
    </div>
  );
}
