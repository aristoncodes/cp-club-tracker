import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { JUDGES } from 'shared/judges';
import { LADDERS, ladderSummary, ratingLabel, topicState, type Confidence, type LearnTopic, type LearnTopics, type Resource, type TopicProgress, type TopicState } from 'shared/learn';
import { api } from '../api';
import { Avatar, Button, Card, ErrorText, Eyebrow, ProgressBar, Skeleton, Toggle, useLoad } from '../ui';

export type LaddersData = { rating: number | null; ladder: number; progress: TopicProgress };
export type TopicProblem = { platform: string; problemId: string; name: string; url: string; estRating: number | null; confidence: Confidence | null; stars: number; solved: number; saved: number };
type TopicData = { assignment: { id: number; title: string } | null; problems: TopicProblem[]; finishers: { count: number; people: { id: number; name: string; username: string | null }[] } };

const SHOWN = 30;
const MISSING = 'Learn content has not been imported yet. It arrives with the next weekly import.';

// The static files change at most weekly, so each loads once per visit.
const loaded: Record<string, Promise<unknown>> = {};
export function staticJson<T>(file: string): Promise<T> {
  loaded[file] ??= fetch(`/learn/${file}.json`).then((r) => {
    if (!r.ok) throw new Error(MISSING);
    return r.json();
  });
  loaded[file].catch(() => delete loaded[file]);
  return loaded[file] as Promise<T>;
}

export function useLearn() {
  const content = useLoad(() => staticJson<LearnTopics>('topics'), []);
  const mine = useLoad(() => api<LaddersData>('/learn/ladders'), []);
  return { content: content.data, mine: mine.data, error: content.error || mine.error, reload: () => { content.reload(); mine.reload(); } };
}

export const Stars = ({ n }: { n: number }) => (
  <span aria-label={`${n} of 4 stars`} className="text-sun">{'★'.repeat(n)}<span className="text-[#33333F]">{'☆'.repeat(Math.max(0, 4 - n))}</span></span>
);

const MARKS: Record<TopicState, { mark: string; cls: string; label: string }> = {
  done: { mark: '✓', cls: 'text-lime', label: 'Done' },
  now: { mark: '◐', cls: 'text-violet-soft', label: 'In progress' },
  todo: { mark: '○', cls: 'text-muted', label: 'Not started' },
};
export const Mark = ({ state }: { state: TopicState }) => <span role="img" aria-label={MARKS[state].label} className={`w-5 shrink-0 text-center font-bold ${MARKS[state].cls}`}>{MARKS[state].mark}</span>;

export function JudgeChip({ platform }: { platform: string }) {
  const judge = JUDGES[platform as keyof typeof JUDGES];
  return <span className="handle text-xs" style={{ color: judge?.colour }}>{judge?.code ?? platform}</span>;
}

export function LadderCode({ n }: { n: number }) {
  return <span className="handle font-bold" style={{ color: LADDERS[n].colour }}>{LADDERS[n].code}</span>;
}

const Count = ({ label, value }: { label: string; value: [number, number] }) => (
  <div>
    <p className="label">{label}</p>
    <p className="num text-[28px] tracking-[-0.03em]">{value[0]}<span className="text-muted">/{value[1]}</span></p>
  </div>
);

// Home sidebar card.
export function LadderCard() {
  const { content, mine } = useLearn();
  if (!content || !mine) return null;
  const summary = ladderSummary(content.topics, mine.progress, mine.ladder);
  if (!summary.topics[1]) return null;
  return (
    <Card className="flex flex-col gap-3">
      <Eyebrow>YOUR LADDER</Eyebrow>
      <Link to={`/learn/ladder/${mine.ladder}`} className="flex items-baseline gap-2"><LadderCode n={mine.ladder} /><span className="font-bold">{LADDERS[mine.ladder].name}</span></Link>
      <p className="text-muted">Must-know topics <span className="num text-text">{summary.mustKnow[0]}/{summary.mustKnow[1]}</span></p>
      <ProgressBar percent={summary.mustKnow[1] ? (summary.mustKnow[0] / summary.mustKnow[1]) * 100 : 0} color="bg-lime" />
      {summary.next && <Link className="font-bold text-lime" to={`/learn/topic/${summary.next.id}`}>Continue: {summary.next.title} →</Link>}
    </Card>
  );
}

function TopicRow({ topic, progress, category }: { topic: LearnTopic; progress: TopicProgress; category: string }) {
  const p = progress[topic.id];
  return (
    <Link to={`/learn/topic/${topic.id}`} className="flex min-h-12 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0 hover:bg-card-2">
      <Mark state={topicState(p)} />
      <span className="min-w-0 flex-1"><span className="block truncate font-bold">{topic.title}</span><span className="text-xs text-muted">{category}</span></span>
      <Stars n={topic.stars} />
      <span className="num w-12 text-right text-muted">{p ? `${p[0]}/${p[1]}` : '—'}</span>
    </Link>
  );
}

export function Ladders() {
  const { n } = useParams();
  const { content, mine, error, reload } = useLearn();
  const [mustOnly, setMustOnly] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  if (error) return <ErrorText onRetry={reload}>{error}</ErrorText>;
  if (!content || !mine) return <Skeleton />;
  const ladder = n === undefined ? mine.ladder : Math.min(6, Math.max(0, Number(n) || 0));
  const info = LADDERS[ladder];
  const summary = ladderSummary(content.topics, mine.progress, ladder);
  const categories = new Map(content.categories.map((c) => [c.id, c.title]));
  const topics = content.topics
    .filter((t) => t.ladder === ladder && (!mustOnly || t.stars >= 4) && (!hideDone || topicState(mine.progress[t.id]) !== 'done'));
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Seven ladders from Newbie to Master. Pick a topic, read, then practise.</p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <nav aria-label="Ladders" className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
          {LADDERS.map((l) => {
            const s = ladderSummary(content.topics, mine.progress, l.n);
            const done = s.topics[1] > 0 && s.topics[0] === s.topics[1];
            return (
              <Link key={l.n} to={`/learn/ladder/${l.n}`} aria-current={l.n === ladder ? 'page' : undefined} className={`flex min-h-14 shrink-0 items-center gap-3 rounded-2xl border px-4 py-2 ${l.n === ladder ? 'border-lime bg-card' : 'border-line bg-card'} ${l.n === mine.ladder ? 'ring-1 ring-violet' : ''}`}>
                <LadderCode n={l.n} />
                <span className="min-w-0 flex-1"><span className="block truncate font-bold">{l.name}</span><span className="text-xs text-muted">{l.target ? `to ${l.target}` : l.n === 0 ? 'start here' : '2100+'}</span></span>
                <span className="num text-sm text-muted">{done ? '✓ done' : `${s.topics[0]}/${s.topics[1]}`}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold"><LadderCode n={ladder} /> {info.name}</h2>
              {ladder === mine.ladder && <span className="text-muted">{info.target ? `Target rating ${info.target} · ` : ''}{mine.rating ? `you're at ${mine.rating}` : 'no Codeforces rating yet'}</span>}
            </div>
            <div className="flex flex-wrap gap-6">
              <Count label="Must-know topics" value={summary.mustKnow} />
              <Count label="All topics" value={summary.topics} />
              <Count label="Essential problems" value={summary.essential} />
            </div>
            {summary.next && <Link to={`/learn/topic/${summary.next.id}`} className="w-fit"><Button>Continue: {summary.next.title}</Button></Link>}
          </Card>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <div className="flex items-center gap-3"><Toggle on={mustOnly} label="Must-know only" onChange={setMustOnly} /><span className="font-bold">Must-know only</span></div>
            <div className="flex items-center gap-3"><Toggle on={hideDone} label="Hide done" onChange={setHideDone} /><span className="font-bold">Hide done</span></div>
          </div>
          <div className="overflow-hidden rounded-[20px] border border-line bg-card">
            {topics.length ? topics.map((t) => <TopicRow key={t.id} topic={t} progress={mine.progress} category={categories.get(t.category) ?? t.category} />) : <p className="p-5 text-muted">Nothing to show with these filters.</p>}
          </div>
          <p className="text-xs text-muted">Topics, problems and resources from CP Ladder, with USACO Guide (CC BY-NC-SA 4.0), CP-Algorithms and the YouKn0wWho topic list.</p>
        </div>
      </div>
    </div>
  );
}

function TopicLink({ topic, progress }: { topic: LearnTopic; progress: TopicProgress }) {
  return <Link to={`/learn/topic/${topic.id}`} className="flex items-center gap-2 py-1 hover:text-lime"><Mark state={topicState(progress[topic.id])} /><span className="truncate">{topic.title}</span></Link>;
}

const tag = (r: Resource) => (r.kind === 'book' ? 'Book' : r.stars >= 4 ? 'Start here' : r.kind[0].toUpperCase() + r.kind.slice(1));
const tile = (source: string) => source.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();

// One problem line, shared by topics and Saved.
export function ProblemRow({ problem, onSave }: { problem: TopicProblem; onSave: () => void }) {
  return (
    <div className="flex min-h-12 items-center border-b border-line last:border-b-0 hover:bg-card-2">
      <a href={problem.url} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2">
        <span role="img" aria-label={problem.solved ? 'Solved' : 'Not solved'} className={`w-5 text-center font-bold ${problem.solved ? 'text-lime' : 'text-muted'}`}>{problem.solved ? '✓' : '○'}</span>
        <span className="min-w-0 flex-1 truncate font-bold">{problem.name}</span>
        <JudgeChip platform={problem.platform} />
        <span className="hidden sm:block"><Stars n={problem.stars} /></span>
        <span className="num w-14 text-right">{ratingLabel(problem.estRating, problem.confidence)}</span>
      </a>
      <button aria-label={problem.saved ? 'Remove bookmark' : 'Bookmark'} aria-pressed={!!problem.saved} onClick={onSave} className={`size-11 shrink-0 cursor-pointer text-lg ${problem.saved ? 'text-lime' : 'text-muted'}`}>{problem.saved ? '★' : '☆'}</button>
    </div>
  );
}

export async function toggleSave(p: TopicProblem): Promise<void> {
  await api(`/me/bookmarks/${p.platform}/${encodeURIComponent(p.problemId)}`, p.saved ? 'DELETE' : 'PUT');
}

// Keeps a list of problems in state so a bookmark flips at once.
export function useSaving() {
  const [flipped, setFlipped] = useState<Record<string, number>>({});
  const key = (p: TopicProblem) => `${p.platform}:${p.problemId}`;
  return {
    view: (p: TopicProblem): TopicProblem => ({ ...p, saved: flipped[key(p)] ?? p.saved }),
    save: (p: TopicProblem) => toggleSave({ ...p, saved: flipped[key(p)] ?? p.saved }).then(() => setFlipped((f) => ({ ...f, [key(p)]: 1 - (f[key(p)] ?? p.saved) }))).catch(() => undefined),
  };
}

export function TopicProblems({ problems }: { problems: TopicProblem[] }) {
  const [shown, setShown] = useState(SHOWN);
  const saving = useSaving();
  return (
    <div className="overflow-hidden rounded-[20px] border border-line bg-card">
      {problems.slice(0, shown).map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={saving.view(p)} onSave={() => saving.save(p)} />)}
      {problems.length > shown && <button className="min-h-11 w-full cursor-pointer font-bold text-lime" onClick={() => setShown(shown + SHOWN)}>Show {SHOWN} more</button>}
    </div>
  );
}

export function Topic() {
  const { slug = '' } = useParams();
  const { content, mine, error, reload } = useLearn();
  const resources = useLoad(() => staticJson<Record<string, Resource[]>>('resources'), []);
  const data = useLoad(() => api<TopicData>(`/learn/topic/${slug}`), [slug]);
  const navigate = useNavigate();
  const [planError, setPlanError] = useState('');
  const addToPlan = () => api('/learn/plan/topic', 'POST', { topicId: slug }).then(() => navigate('/learn/plan')).catch((e: Error) => setPlanError(e.message));
  if (error) return <ErrorText onRetry={reload}>{error}</ErrorText>;
  if (!content || !mine) return <Skeleton />;
  const topic = content.topics.find((t) => t.id === slug);
  if (!topic) return <ErrorText>That topic does not exist.</ErrorText>;
  const byId = new Map(content.topics.map((t) => [t.id, t]));
  const needs = topic.needs.map((id) => byId.get(id)!);
  const unlocks = content.topics.filter((t) => t.needs.includes(topic.id));
  const category = content.categories.find((c) => c.id === topic.category)?.title ?? topic.category;
  const list = resources.data?.[topic.id] ?? [];
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted"><Link to="/learn" className="hover:text-text">Learn</Link> / <Link to={`/learn/ladder/${topic.ladder}`} className="hover:text-text">{LADDERS[topic.ladder].code}</Link> / {category}</p>
      <h1 className="display text-[36px] leading-none tracking-[-0.035em] sm:text-[48px]">{topic.title}</h1>
      <div className="flex flex-wrap gap-2">
        <Eyebrow>{'★'.repeat(topic.stars)}{topic.stars >= 4 ? ' Must-know' : ''}</Eyebrow>
        <Eyebrow>Learn at {topic.minRating || LADDERS[topic.ladder].target || 'any rating'}</Eyebrow>
        {data.data?.assignment && <Link to="/practice" className="inline-block rounded-full bg-lime-tint px-3 py-1 text-xs font-bold text-lime">In your coach's assignment</Link>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">1 · Read</h2>
            {resources.error ? <ErrorText onRetry={resources.reload}>{resources.error}</ErrorText> : list.length === 0 ? <Card><p className="text-muted">No reading listed for this topic.</p></Card> : (
              <div className="overflow-hidden rounded-[20px] border border-line bg-card">
                {list.map((r) => (
                  <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0 hover:bg-card-2">
                    <span className="handle flex size-9 shrink-0 items-center justify-center rounded-lg bg-card-2 text-xs">{tile(r.source)}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate font-bold">{r.title}</span><span className="text-xs text-muted">{r.source}{r.note && ` · ${r.note}`}</span></span>
                    <span className="text-xs font-bold text-violet-soft">{tag(r)}</span>
                  </a>
                ))}
              </div>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">2 · Practise</h2>
            {data.error && <ErrorText onRetry={data.reload}>{data.error}</ErrorText>}
            {!data.data && !data.error && <Skeleton />}
            {data.data && (data.data.problems.length ? <TopicProblems problems={data.data.problems} /> : <Card><p className="text-muted">No problems for this topic yet.</p></Card>)}
            <p className="text-xs text-muted">1900 = official · ~1700 = estimated</p>
          </section>
        </div>
        <aside className="flex flex-col gap-3">
          <Card>
            <p className="label">Learn first</p>
            {needs.length ? needs.map((t) => <TopicLink key={t.id} topic={t} progress={mine.progress} />) : <p className="text-muted">Nothing. Start here.</p>}
          </Card>
          <Card>
            <p className="label">Unlocks next</p>
            {unlocks.length ? unlocks.map((t) => <TopicLink key={t.id} topic={t} progress={mine.progress} />) : <p className="text-muted">Nothing further.</p>}
            <button onClick={addToPlan} className="mt-2 cursor-pointer font-bold text-lime">Add to my plan →</button>
            {planError && <p className="text-sm text-pink">{planError}</p>}
          </Card>
          <Card>
            <p className="label">In the club</p>
            {!data.data && !data.error && <Skeleton rows={1} />}
            {data.data && (data.data.finishers.count ? (
              <>
                <div className="flex -space-x-2">{data.data.finishers.people.map((p) => <Link key={p.id} to={`/u/${p.username ?? p.id}`}><Avatar userId={p.id} name={p.name} size={32} /></Link>)}</div>
                <p className="mt-2 text-muted">{data.data.finishers.count} {data.data.finishers.count === 1 ? 'member has' : 'members have'} finished this topic</p>
              </>
            ) : <p className="text-muted">Nobody has finished this yet. Be the first.</p>)}
          </Card>
        </aside>
      </div>
    </div>
  );
}
