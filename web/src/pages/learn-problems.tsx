import { useEffect, useState } from 'react';
import { JUDGES } from 'shared/judges';
import { LADDERS } from 'shared/learn';
import { ratingColor } from 'shared/rating-color';
import { api } from '../api';
import { Avatar, Button, ErrorText, RatingChip, useLoad } from '../ui';
import { JudgeChip, Stars, useLearn, useSaving, type TopicProblem } from './learn';

type Item = TopicProblem & { topics: string[]; essential: number; assignment: number; club: number; solvers: { id: number; name: string }[] };
type Page = { total: number; pageSize: number; items: Item[] };
type Picks = { ladder: number; min: number; max: number; essentialsLeft: number; inAssignment: number; total: number; judges: number };
type Filters = { q: string; ladder: string; min: string; max: string; topic: string; status: string; source: string; stars: string; essential: string; assignment: string; nobody: string; sort: string; seed: string };

const START: Filters = { q: '', ladder: '', min: '', max: '', topic: '', status: 'all', source: '', stars: '', essential: '', assignment: '', nobody: '', sort: 'foryou', seed: '' };
const RANGES = Array.from({ length: 11 }, (_, i) => `${800 + i * 200}-${1000 + i * 200}`);
const SOURCES = ['cf', 'atcoder', 'cc', 'leetcode', 'cses', 'spoj', 'uva', 'usaco'] as const;
const SORTS = [['foryou', 'For you'], ['importance', 'Most important'], ['rating', 'Rating low→high'], ['ratingdesc', 'Rating high→low'], ['club', 'Most solved in club'], ['newest', 'Newest']];
const SORT_LABELS = Object.fromEntries(SORTS);
// A quick pick only sets filters; the club favourites are the problems with the most club solves (one ORDER BY).
const picked = (id: string, p: Picks): Partial<Filters> => ({
  foryou: { ladder: String(p.ladder), min: String(p.min), max: String(p.max), status: 'unsolved', sort: 'foryou' },
  essentials: { ladder: String(p.ladder), essential: '1', status: 'unsolved', sort: 'foryou' },
  assignment: { assignment: '1', sort: 'foryou' },
  favourites: { sort: 'club' },
  nobody: { nobody: '1', sort: 'importance' },
})[id] ?? {};

export function Problems() {
  const { content } = useLearn();
  const { data: picks, error: picksError } = useLoad(() => api<Picks>('/learn/picks'), []);
  // A link with filters in its query string (My plan's "Practise →") opens on those; otherwise the first view is the For you pick.
  const [linked] = useState(() => {
    const query = new URLSearchParams(window.location.search);
    const set = Object.fromEntries(Object.keys(START).flatMap((key) => (query.get(key) ? [[key, query.get(key)]] : [])));
    return Object.keys(set).length ? { ...START, ...set } : null;
  });
  const [filters, setFilters] = useState<Filters | null>(linked);
  const [pick, setPick] = useState(linked ? '' : 'foryou');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(30);
  const [error, setError] = useState('');
  const [hideRatings, setHideRatings] = useState(false);
  const saving = useSaving();
  const f = filters ?? START;
  const titles = new Map(content?.topics.map((t) => [t.id, t.title]));
  const set = (patch: Partial<Filters>) => { setFilters({ ...f, ...patch }); setPick(''); };

  const load = (page: number, now: Filters) => {
    const params = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(now)) if (value && !(key === 'status' && value === 'all')) params.set(key, value);
    return api<Page>(`/learn/problems?${params}`)
      .then((result) => {
        setItems((current) => (page === 0 ? result.items : [...current, ...result.items]));
        setTotal(result.total);
        setPageSize(result.pageSize);
        setError('');
      })
      .catch((err: Error) => setError(err.message));
  };
  // The For you pick waits for the member's range.
  useEffect(() => {
    if (picks && !filters) setFilters({ ...START, ...picked('foryou', picks) });
    else if (picksError && !filters) setFilters(START);
  }, [picks, picksError]);
  // Typing waits a moment so each keystroke isn't a query.
  useEffect(() => {
    if (!filters) return;
    const timer = setTimeout(() => load(0, filters), filters.q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [filters]);

  const pill = (label: string, key: keyof Filters, options: [string, string][], empty = '') => (
    <select aria-label={label} value={f[key]} onChange={(e) => set({ [key]: e.target.value })} className={`h-9 max-w-full cursor-pointer rounded-full border px-3 text-sm font-bold outline-none ${f[key] !== empty ? 'border-lime-line bg-lime-tint text-lime' : 'border-line bg-card-2 text-muted'}`}>
      <option value={empty}>{label}: Any</option>
      {options.map(([value, text]) => <option key={value} value={value}>{label}: {text}</option>)}
    </select>
  );
  const range = f.min || f.max ? `${f.min || 800}-${f.max || 3000}` : '';
  const ratingOptions: [string, string][] = (range && !RANGES.includes(range) ? [range, ...RANGES] : RANGES).map((r) => [r, r.replace('-', '–')]);
  const summary = [
    f.q && `“${f.q}”`,
    f.ladder && LADDERS[Number(f.ladder)]?.code,
    range && range.replace('-', '–'),
    f.topic && titles.get(f.topic),
    f.status !== 'all' && f.status,
    f.source && JUDGES[f.source as keyof typeof JUDGES]?.name,
    f.stars && '★'.repeat(Number(f.stars)),
    f.essential && 'essential',
    f.assignment && 'in my assignment',
    f.nobody && 'nobody solved',
  ].filter(Boolean);
  const chip = (id: string, label: string, count?: number) => (
    <button key={id} aria-pressed={pick === id} onClick={() => picks && (setFilters({ ...START, ...picked(id, picks) }), setPick(id))} className={`min-h-9 cursor-pointer rounded-full border px-4 text-sm font-bold ${pick === id ? 'border-lime bg-lime text-ink' : 'border-line bg-card text-muted hover:text-text'}`}>
      {label}{count !== undefined && <span className="num ml-1.5">{count}</span>}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">{picks ? <><span className="num text-text">{picks.total}</span> problems from <span className="num text-text">{picks.judges}</span> judges on one Codeforces-style scale.</> : 'Every problem on one Codeforces-style rating scale.'}</p>
      <div className="flex flex-wrap gap-2">
        {chip('foryou', 'For you')}
        {picks && <span className="num -ml-1 self-center text-sm text-muted">{picks.min}–{picks.max}</span>}
        {chip('essentials', 'Essentials left', picks?.essentialsLeft)}
        {chip('assignment', 'In my assignment', picks?.inAssignment)}
        {chip('favourites', 'Club favourites')}
        {chip('nobody', 'Not tried by anyone')}
      </div>
      <div className="rounded-[20px] border border-line bg-card">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <input aria-label="Search problems" placeholder="Search name, ID or topic" value={f.q} onChange={(e) => set({ q: e.target.value })} className="h-9 w-full rounded-full border border-line bg-card-2 px-4 text-sm text-text outline-none focus:border-lime sm:w-64" />
          {pill('Ladder', 'ladder', LADDERS.map((l) => [String(l.n), l.code]))}
          <select aria-label="Rating" value={range} onChange={(e) => { const [min, max] = e.target.value.split('-'); set({ min: min ?? '', max: max ?? '' }); }} className={`h-9 cursor-pointer rounded-full border px-3 text-sm font-bold outline-none ${range ? 'border-lime-line bg-lime-tint text-lime' : 'border-line bg-card-2 text-muted'}`}>
            <option value="">Rating: Any</option>
            {ratingOptions.map(([value, text]) => <option key={value} value={value}>Rating: {text}</option>)}
          </select>
          {pill('Topic', 'topic', (content?.topics ?? []).map((t) => [t.id, t.title]))}
          {pill('Status', 'status', [['unsolved', 'Unsolved'], ['solved', 'Solved']], 'all')}
          {pill('Judge', 'source', SOURCES.map((s) => [s, JUDGES[s].name]))}
          {pill('Stars', 'stars', [1, 2, 3, 4].map((n) => [String(n), '★'.repeat(n)]))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
          <p className="min-w-0 text-muted">
            <span className="num text-text">{total}</span> match{summary.length > 0 && <> · {summary.join(' · ')}</>}
            {summary.length > 0 && <button className="ml-2 cursor-pointer font-bold text-lime" onClick={() => { setFilters({ ...START, sort: f.sort, seed: f.seed }); setPick(''); }}>Clear all</button>}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button aria-pressed={hideRatings} onClick={() => setHideRatings(!hideRatings)} className="flex cursor-pointer items-center gap-2 font-bold text-muted">
              <span className={`relative h-5 w-9 rounded-full ${hideRatings ? 'bg-lime' : 'bg-line'}`}><span className={`absolute top-0.5 size-4 rounded-full ${hideRatings ? 'left-[18px] bg-ink' : 'left-0.5 bg-muted'}`} /></span>
              Hide ratings
            </button>
            <label className="flex items-center gap-2 text-muted">
              <span className="label">Sort</span>
              <select value={f.sort} onChange={(e) => set({ sort: e.target.value, seed: '' })} className="h-9 cursor-pointer rounded-full border border-line bg-card-2 px-3 text-sm font-bold text-text outline-none">
                {f.sort === 'shuffle' && <option value="shuffle">Shuffled</option>}
                {SORTS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
            <button onClick={() => set({ sort: 'shuffle', seed: String(1 + Math.floor(Math.random() * 1_000_000)) })} className="h-9 cursor-pointer rounded-full border border-line px-4 text-sm font-bold text-text hover:border-muted">Shuffle</button>
          </div>
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="overflow-hidden rounded-[20px] border border-line bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left">
            <thead>
              <tr className="border-b border-line">
                {['', 'Problem', 'Topics', 'Importance', 'Solved in club', 'Rating', 'Save'].map((h) => <th key={h || 'status'} scope="col" className="label px-3 py-3 font-bold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const p = saving.view(item);
                return (
                  <tr key={`${p.platform}:${p.problemId}`} className="border-b border-line last:border-b-0 hover:bg-card-2">
                    <td className={`w-12 px-3 py-3 ${p.solved ? 'opacity-60' : ''}`}>
                      <span role="img" aria-label={p.solved ? 'Solved' : 'Not tried'} className={`flex size-[22px] items-center justify-center rounded-full border text-xs font-bold ${p.solved ? 'border-lime bg-lime text-ink' : 'border-line'}`}>{p.solved ? '✓' : ''}</span>
                    </td>
                    <td className={`px-3 py-3 ${p.solved ? 'opacity-60' : ''}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <a href={p.url} target="_blank" rel="noreferrer" className={`font-bold hover:text-lime ${p.solved ? 'line-through' : ''}`}>{p.name}</a>
                        {item.essential > 0 && <span className="rounded-full bg-sun-tint px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-sun-text">ESSENTIAL</span>}
                        {item.assignment > 0 && <span className="rounded-full bg-violet-tint px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-violet-soft">IN ASSIGNMENT</span>}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2"><JudgeChip platform={p.platform} /><span className="num text-xs text-muted">{p.problemId}</span></div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {item.topics.slice(0, 2).map((id) => <span key={id} className="rounded-full bg-card-2 px-2 py-0.5 text-xs text-muted">{titles.get(id) ?? id}</span>)}
                        {item.topics.length > 2 && <span className="num text-xs text-muted">+{item.topics.length - 2}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap"><Stars n={p.stars} /></td>
                    <td className="px-3 py-3">
                      {item.club ? (
                        <div className="flex items-center gap-2">
                          <span className="flex -space-x-2">{item.solvers.map((s) => <span key={s.id} className="rounded-full ring-2 ring-card"><Avatar userId={s.id} name={s.name} size={24} /></span>)}</span>
                          <span className="num text-xs text-muted">{item.club} solved</span>
                        </div>
                      ) : <span className="text-xs text-muted">Nobody yet</span>}
                    </td>
                    <td className="px-3 py-3">
                      {hideRatings || p.estRating === null
                        ? <span className="num inline-block rounded-full bg-card-2 px-2 py-0.5 text-xs text-muted">?</span>
                        : <RatingChip value={p.estRating} estimated={p.confidence !== 'official'} />}
                    </td>
                    <td className="w-14 px-1 py-1">
                      <button aria-label={p.saved ? 'Remove bookmark' : 'Bookmark'} aria-pressed={!!p.saved} onClick={() => saving.save(item)} className={`flex size-11 cursor-pointer items-center justify-center ${p.saved ? 'text-lime' : 'text-muted'}`}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill={p.saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!items.length && !error && filters && <p className="p-5 text-muted">No problems match these filters.</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted">
          <p>Showing <span className="num text-text">{items.length ? `1–${items.length}` : 0}</span> of <span className="num text-text">{total}</span> · <span className="num" style={{ color: ratingColor(1500) }}>1500</span> official · <span className="num" style={{ color: ratingColor(1500) }}>~1500</span> estimated</p>
          {items.length < total && <Button variant="secondary" className="h-9" onClick={() => load(Math.floor(items.length / pageSize), f)}>Show {pageSize} more</Button>}
        </div>
      </div>
    </div>
  );
}
