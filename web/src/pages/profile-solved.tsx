import { useState } from 'react';
import { foundText, JUDGES, judgeName, type Found } from 'shared/judges';
import { istDate } from 'shared/time';
import { api, download } from '../api';
import { Button, ErrorText, inputClass, RatingChip, useLoad } from '../ui';

export type SolvedRow = {
  judge: string;
  code: string | null;
  name: string;
  url: string | null;
  rating: number | null;
  topics: string[];
  solvedAt: number;
  points: number;
  found: Found;
  loggedId: number | null;
  solutionUrl: string | null;
};
type Solved = { own: boolean; counts: Record<string, number>; total: number; page: number; pageSize: number; topics: string[]; rows: SolvedRow[] };

const COUNTERS = ['cf', 'cc', 'leetcode', 'cses', 'spoj', 'atcoder', 'vjudge', 'uva', 'logged'] as const;
const RATING_BANDS = [['', 'Any rating'], ['-1199', 'Under 1200'], ['1200-1399', '1200–1399'], ['1400-1599', '1400–1599'], ['1600-1899', '1600–1899'], ['1900-', '1900+']];
const SORTS = [['new', 'Newest'], ['old', 'Oldest'], ['high', 'Rating high'], ['low', 'Rating low']];
const NOTE =
  "Codeforces, CodeChef, LeetCode and AtCoder sync within minutes. CSES, SPOJ, VJudge and UVa sync once a day, and their dates show when the sync first saw the problem, because those sites don't publish solve times. Problems you log yourself are kept in your record but don't give points. Anyone in the club can see this list.";

export const counterLabel = (id: string) => (id === 'logged' ? 'Logged by you' : judgeName(id));

export function ProfileSolved({ id }: { id: string }) {
  const [filter, setFilter] = useState({ platform: '', q: '', rating: '', topic: '', sort: 'new', page: 1 });
  const search = new URLSearchParams(Object.entries(filter).map(([k, v]) => [k, String(v)]).filter(([, v]) => v && v !== '1'));
  const { data, error } = useLoad(() => api<Solved>(`/users/${id}/solved?${search}`), [id, search.toString()]);
  const set = (change: Partial<typeof filter>) => setFilter({ ...filter, page: 1, ...change });
  const [failed, setFailed] = useState('');

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return null;
  const { counts, own } = data;
  const first = (data.page - 1) * data.pageSize + 1;
  const empty = data.counts.all === 0;

  return (
    <div className="flex flex-col gap-4">
      {own && (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => download(`/me/solved.csv?${search}`, 'problems-solved.csv').catch((err: Error) => setFailed(err.message))}>Download CSV</Button>
        </div>
      )}
      {failed && <ErrorText>{failed}</ErrorText>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2">
        {['', ...COUNTERS].map((platform) => {
          const judge = platform in JUDGES ? JUDGES[platform as keyof typeof JUDGES] : null;
          return (
            <button
              key={platform}
              aria-pressed={filter.platform === platform}
              onClick={() => set({ platform })}
              className={`cursor-pointer rounded-2xl border p-3 text-left ${filter.platform === platform ? 'border-lime bg-lime-tint' : 'border-line bg-card'}`}
            >
              <span className="block text-xs font-bold text-muted">{platform ? counterLabel(platform) : 'All judges'}</span>
              <span className="num block text-[24px]">{platform ? (counts[platform] ?? 0) : counts.all}</span>
              {judge && judge.sync !== 'none' && <span className="text-[11px] text-muted">{judge.sync}</span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <input className={`${inputClass} min-w-60 flex-1`} value={filter.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search by name or code, e.g. 1201C or Factory" aria-label="Search" />
        <select className={`${inputClass} w-auto`} value={filter.rating} onChange={(e) => set({ rating: e.target.value })} aria-label="Rating">
          {RATING_BANDS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select className={`${inputClass} w-auto`} value={filter.topic} onChange={(e) => set({ topic: e.target.value })} aria-label="Topic">
          <option value="">Any topic</option>
          {data.topics.map((topic) => <option key={topic}>{topic}</option>)}
        </select>
        <select className={`${inputClass} w-auto`} value={filter.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort">
          {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {data.rows.length === 0 ? (
        <p className="rounded-2xl border border-line bg-card p-6 text-center text-muted">
          {empty ? (own ? 'Nothing here yet. Link a handle in Settings, or log a problem.' : 'Nothing here yet.') : 'No problems match these filters.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-separate border-spacing-y-1.5 text-left">
            <thead className="text-xs text-muted">
              <tr>{['Problem', 'Judge', 'Rating', 'Topics', 'Solved', 'Points'].map((h) => <th key={h} className="px-3 font-bold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={`${row.judge}-${row.code}-${row.loggedId ?? ''}-${row.name}`} className="bg-ink">
                  <td className="rounded-l-2xl px-3 py-2.5">
                    {row.url ? <a href={row.url} target="_blank" rel="noreferrer" className="font-bold hover:underline">{row.name}</a> : <span className="font-bold">{row.name}</span>}
                    {row.code && <span className="handle block text-xs text-muted">{row.code}</span>}
                  </td>
                  <td className="px-3"><span className="handle rounded-full bg-card-2 px-2 py-0.5 text-xs" style={{ color: JUDGES[row.judge as keyof typeof JUDGES]?.colour }}>{JUDGES[row.judge as keyof typeof JUDGES]?.code ?? judgeName(row.judge)}</span></td>
                  <td className="px-3">{row.rating ? <RatingChip value={row.rating} /> : <span className="text-muted">—</span>}</td>
                  <td className="max-w-[200px] px-3 text-xs text-muted">{row.topics.join(', ')}</td>
                  <td className="px-3 whitespace-nowrap">
                    {istDate(row.solvedAt)}
                    <span className="block text-[11px] text-muted">{foundText(row.found, row.judge, own)}</span>
                  </td>
                  <td className={`num rounded-r-2xl px-3 ${row.points ? 'text-lime' : 'text-muted'}`}>{row.points ? `+${row.points}` : 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <span>
          {data.total ? `Showing ${first}–${first + data.rows.length - 1} of ${data.total}` : 'Showing 0'} · a problem solved on two judges counts once
        </span>
        <span className="flex gap-2">
          <Button variant="secondary" disabled={filter.page <= 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Newer</Button>
          <Button variant="secondary" disabled={first + data.rows.length > data.total} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Older</Button>
        </span>
      </div>
      <p className="text-xs text-muted">{NOTE}</p>
    </div>
  );
}
