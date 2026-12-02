import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ratingLabel, type Confidence } from 'shared/learn';
import { DAY_NAMES, PER_DAY, previousRank, rankName, RANKS, readyTopics, type GapRow, type PlanKind } from 'shared/plan';
import { ratingColor } from 'shared/rating-color';
import { api } from '../api';
import { Button, Card, ErrorText, Skeleton, useLoad } from '../ui';
import { useLearn } from './learn';

type Item = { day: number; platform: string; problemId: string; name: string | null; url: string | null; estRating: number | null; confidence: Confidence | null; topicId: string | null; kind: PlanKind; carried: number; done: number };
type Day = {
  day: number;
  startAt: number;
  items: Item[];
  assignment: { title: string; dueAt: number } | null;
  contests: { id: number; name: string; startAt: number; goal: string | null }[];
};
type PlanData = {
  rating: number | null;
  peak: number | null;
  weekStart: number;
  today: number;
  plan: { perDay: number; restDay: number; builtAt: number } | null;
  target: number;
  perDay: number;
  restDay: number;
  days: Day[];
  ring: { done: number; planned: number; onTrack: boolean; last: { planned: number; done: number } | null };
  gaps: { rows: GapRow[]; minMembers: number; members: number; fallback: boolean; strongest: string[] };
};

const FULL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const IST = 19800;
const GAP_TEXT = { pink: 'text-pink', sun: 'text-sun', lime: 'text-lime' };
const GAP_BAR = { pink: 'bg-pink', sun: 'bg-sun', lime: 'bg-lime' };
const TAGS = {
  gap: { label: 'GAP', cls: 'bg-pink-tint text-pink-text' },
  contest: { label: 'CONTEST', cls: 'bg-violet-tint text-violet-soft' },
  due: { label: 'DUE', cls: 'bg-lime-tint text-lime' },
  rest: { label: 'CATCH-UP', cls: 'bg-card-2 text-muted' },
};

const shortDate = (ts: number) => new Date((ts + IST) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const clock = (ts: number) => new Date((ts + IST) * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

function Ring({ done, planned }: { done: number; planned: number }) {
  const radius = 32;
  const length = 2 * Math.PI * radius;
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`${done} of ${planned} done this week`}>
      <circle cx="38" cy="38" r={radius} fill="none" stroke="var(--card-2)" strokeWidth="7" />
      <circle cx="38" cy="38" r={radius} fill="none" stroke="var(--lime)" strokeWidth="7" strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - (planned ? done / planned : 0))} transform="rotate(-90 38 38)" />
      <text x="38" y="43" textAnchor="middle" className="num fill-text" fontSize="16" fontWeight="700">{done}/{planned}</text>
    </svg>
  );
}

function TargetCard({ data }: { data: PlanData }) {
  const low = previousRank(data.target);
  const rating = data.rating ?? low;
  const percent = Math.max(0, Math.min(100, ((rating - low) / (data.target - low)) * 100));
  const band = (i: number) => ratingColor(low + (i * (data.target - low)) / 3);
  const { ring } = data;
  return (
    <Card className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <p className="text-xl font-bold" style={{ color: ratingColor(data.target) }}>Target: {rankName(data.target)} {data.target}</p>
        <p className="num text-muted">{data.rating === null ? 'no rating yet' : `+${Math.max(0, data.target - data.rating)} to go`}{data.peak !== null && ` · peak ${data.peak}`}</p>
        <div className="relative mt-5 h-3 rounded-full" style={{ background: `linear-gradient(90deg, ${band(0)}33 0 33.3%, ${band(1)}33 33.3% 66.6%, ${band(2)}33 66.6% 100%)` }}>
          <div className="h-full rounded-full bg-lime" style={{ width: `${percent}%` }} />
          <span aria-hidden className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-lime bg-ink" style={{ left: `${percent}%` }} />
          <span aria-hidden className="absolute -top-4 right-0 text-lg leading-none text-sun">⚑</span>
        </div>
        <div className="num mt-2 flex justify-between text-xs text-muted"><span>{low}</span><span>{data.rating ?? ''}</span><span>{data.target}</span></div>
      </div>
      <div className="flex items-center gap-4">
        <Ring done={ring.done} planned={ring.planned} />
        <div>
          <p className="label">This week</p>
          <p className={`font-bold ${ring.onTrack ? 'text-lime' : 'text-sun'}`}>{ring.onTrack ? 'On track' : 'Behind'}</p>
          {ring.last && <p className="num text-xs text-muted">Last week {ring.last.done}/{ring.last.planned}</p>}
        </div>
      </div>
    </Card>
  );
}

function Pill({ item }: { item: Item }) {
  return (
    <a href={item.url ?? undefined} target="_blank" rel="noreferrer" className={`flex min-h-9 items-center gap-2 rounded-full px-3 py-1 text-sm ${item.done ? 'bg-lime-tint' : 'border border-line bg-card-2'}`}>
      <span role="img" aria-label={item.done ? 'Done' : 'Not done'} className={`flex size-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${item.done ? 'border-lime bg-lime text-ink' : 'border-muted'}`}>{item.done ? '✓' : ''}</span>
      <span className={`min-w-0 truncate font-bold ${item.done ? 'text-muted line-through' : ''}`}>{item.name ?? item.problemId}</span>
      {item.estRating !== null && <span className="num shrink-0" style={{ color: ratingColor(item.estRating) }}>{ratingLabel(item.estRating, item.confidence)}</span>}
    </a>
  );
}

function DayCard({ day, data, topicTitle }: { day: Day; data: PlanData; topicTitle: (id: string) => string }) {
  const today = day.day === data.today;
  const past = day.day < data.today;
  const contest = day.contests[0];
  const due = day.items.some((i) => i.kind === 'assignment');
  const tag = contest ? TAGS.contest : due ? TAGS.due : day.items.some((i) => i.kind === 'gap') ? TAGS.gap : day.day === data.restDay ? TAGS.rest : null;
  const gapTopic = day.items.find((i) => i.kind === 'gap' && i.topicId)?.topicId;
  const title = contest ? `Light day · ${contest.name}` : due ? `Due: ${day.assignment?.title ?? 'assignment'}` : gapTopic ? topicTitle(gapTopic) : day.day === data.restDay ? 'Rest day' : 'Nothing planned';
  const carried = day.items.filter((i) => i.carried > 0);
  const note = contest
    ? `${clock(contest.startAt)} IST${contest.goal ? ` · upsolve goal: up to ${contest.goal}` : ''} · 1 warm-up`
    : due && day.assignment ? `Due ${shortDate(day.assignment.dueAt - 1)} · counts for your plan too`
    : day.day === data.restDay ? 'Catch-up only. Nothing new today.'
    : day.items.length ? `${day.items.length} ${day.items.length === 1 ? 'problem' : 'problems'}, easiest first` : '';
  const first = day.items.find((i) => !i.done);
  const done = day.items.filter((i) => i.done).length;
  return (
    <article className={`flex gap-3 rounded-[20px] border p-4 sm:gap-4 ${today ? 'border-2 border-violet bg-[#1B1630]' : 'border-line bg-card'} ${past ? 'opacity-75' : ''}`}>
      <div className={`flex size-14 shrink-0 flex-col items-center justify-center rounded-2xl ${today ? 'bg-violet text-white' : 'bg-card-2'}`}>
        <span className="label !text-inherit">{DAY_NAMES[day.day]}</span>
        <span className="num text-lg">{new Date((day.startAt + IST) * 1000).getUTCDate()}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 font-bold">{title}</h3>
          {tag && <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tracking-wide ${tag.cls}`}>{tag.label}</span>}
          {carried.length > 0 && <span className="rounded-full bg-sun-tint px-2 py-0.5 text-[11px] font-bold text-sun-text">+{carried.length} from {DAY_NAMES[carried[0].carried - 1]}</span>}
          {past && day.items.length > 0 && <span className="num ml-auto text-sm text-muted">{done}/{day.items.length}</span>}
        </div>
        {note && <p className="text-sm text-muted">{note}</p>}
        {day.items.length > 0 && <div className="flex flex-wrap gap-2">{day.items.map((i) => <Pill key={`${i.platform}:${i.problemId}`} item={i} />)}</div>}
        {today && first && <a href={first.url ?? undefined} target="_blank" rel="noreferrer" className="w-fit"><Button className="max-w-full truncate">Start {first.name ?? first.problemId}</Button></a>}
      </div>
    </article>
  );
}

function Settings({ data, onRebuild, busy }: { data: PlanData; onRebuild: (choice: { perDay: number; restDay: number; target: number }) => void; busy: boolean }) {
  const [perDay, setPerDay] = useState(data.perDay);
  const [restDay, setRestDay] = useState(data.restDay);
  const [target, setTarget] = useState(data.target);
  const select = 'min-h-9 rounded-xl border border-line bg-card-2 px-3 text-sm';
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-bold">Your plan</h2>
      <div>
        <p className="label">Problems a day</p>
        <div className="mt-1 flex gap-2">
          {Array.from({ length: PER_DAY.max - PER_DAY.min + 1 }, (_, i) => PER_DAY.min + i).map((n) => (
            <button key={n} aria-pressed={n === perDay} onClick={() => setPerDay(n)} className={`num size-9 cursor-pointer rounded-full font-bold ${n === perDay ? 'bg-white text-ink' : 'border border-line bg-card-2 text-muted'}`}>{n}</button>
          ))}
        </div>
      </div>
      <label className="flex flex-col gap-1"><span className="label">Rest day</span>
        <select value={restDay} onChange={(e) => setRestDay(Number(e.target.value))} className={select}>{FULL_DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1"><span className="label">Target</span>
        <select value={target} onChange={(e) => setTarget(Number(e.target.value))} className={select}>{RANKS.map((r) => <option key={r.rating} value={r.rating}>{r.name} {r.rating}</option>)}</select>
      </label>
      <Button variant="secondary" disabled={busy} onClick={() => onRebuild({ perDay, restDay, target })}>Rebuild this week's plan</Button>
    </Card>
  );
}

export function LearnPlan() {
  const { content, mine, error, reload } = useLearn();
  const plan = useLoad(() => api<PlanData>('/learn/plan'), []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const built = useRef(false);
  const rebuild = (choice: { perDay: number; restDay: number; target: number } | null) => {
    setBusy(true);
    api('/learn/plan/build', 'POST', choice ?? {})
      .then(() => plan.reload())
      .catch((e: Error) => setProblem(e.message))
      .finally(() => setBusy(false));
  };
  // The page only reads; a week with no plan is built once, on this first visit.
  useEffect(() => {
    if (plan.data && !plan.data.plan && !built.current) {
      built.current = true;
      rebuild(null);
    }
  }, [plan.data]);
  if (error || plan.error) return <ErrorText onRetry={() => { reload(); plan.reload(); }}>{error || plan.error}</ErrorText>;
  const data = plan.data;
  if (!content || !mine || !data) return <Skeleton />;
  const categories = new Map(content.categories.map((c) => [c.id, c.title]));
  const topicById = new Map(content.topics.map((t) => [t.id, t]));
  const topicTitle = (id: string) => {
    const t = topicById.get(id);
    return t ? `${categories.get(t.category) ?? t.category}: ${t.title}` : id;
  };
  const ready = readyTopics(content.topics, mine.progress, data.target);
  const practise = (category: string) => {
    const topic = ready.find((t) => t.category === category) ?? content.topics.find((t) => t.category === category && mine.progress[t.id]);
    const params = new URLSearchParams({ min: String(data.target - 300), max: String(data.target), status: 'unsolved' });
    if (topic) params.set('topic', topic.id);
    return `/learn/problems?${params}`;
  };
  const { gaps } = data;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">What stands between you and your next rank, turned into this week's work.</p>
      {problem && <ErrorText>{problem}</ErrorText>}
      <TargetCard data={data} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <section className="flex min-w-0 flex-col gap-3">
          <div>
            <h2 className="text-lg font-bold">Week of {shortDate(data.weekStart)}</h2>
            <p className="text-sm text-muted">One topic a day from your biggest gaps. Problems tick off when you solve them.</p>
          </div>
          {data.days.map((day) => <DayCard key={day.day} day={day} data={data} topicTitle={topicTitle} />)}
        </section>
        <aside className="flex flex-col gap-4">
          <Card className="flex flex-col gap-4">
            <h2 className="text-lg font-bold">Biggest gaps to {rankName(data.target)}</h2>
            {gaps.rows.map((g) => (
              <div key={g.category} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2"><span className="font-bold">{categories.get(g.category) ?? g.category}</span><span className="num text-sm text-muted">{g.you}/{g.benchmark}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-card-2"><div className={`h-full rounded-full ${GAP_BAR[g.colour]}`} style={{ width: `${Math.min(100, g.percent)}%` }} /></div>
                <div className="flex justify-between text-sm">
                  <span className={`num font-bold ${GAP_TEXT[g.colour]}`}>{g.toGo} to go</span>
                  <Link to={practise(g.category)} className="font-bold text-lime">Practise →</Link>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted">
              {gaps.fallback ? `Fewer than ${gaps.minMembers} members have reached ${data.target} yet, so the targets come from CP Ladder's must-know topics.` : `Median of ${gaps.members} members at the moment they reached ${data.target}.`}
              {gaps.strongest.length > 0 && ` Strongest: ${gaps.strongest.map((id) => categories.get(id) ?? id).join(', ')}.`}
            </p>
          </Card>
          <Settings key={`${data.plan?.builtAt}`} data={data} busy={busy} onRebuild={rebuild} />
        </aside>
      </div>
    </div>
  );
}
