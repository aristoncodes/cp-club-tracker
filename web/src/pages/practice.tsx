import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GOAL_RATINGS, GOAL_TARGETS } from 'shared/goal';
import { dueLine, nextProblem, syncedLine } from 'shared/assignments';
import { JUDGES, judgeName } from 'shared/judges';
import { divisionLabel } from 'shared/divisions';
import { ratingColor } from 'shared/rating-color';
import { formatIST } from 'shared/time';
import { problemLetter } from 'shared/upsolve';
import { api } from '../api';
import { Avatar, Button, Card, ErrorText, ProgressBar, RatingChip, Skeleton, Toggle, useDialog, useLoad, useMe } from '../ui';
import { ProblemRow, useSaving, type TopicProblem } from './learn';

export type Potd =
  | { problem: null; reason: 'needsHandle' | 'notPicked' }
  | {
      division: number;
      currentDivision: number;
      solvedBefore: number[];
      problem: { platform: string; problemId: string; name: string; rating: number; url: string; tags: string[] | null };
      revealed: boolean;
      multiplied: number;
      solvedAt: number | null;
      solvedCount: number;
      divisionCount: number;
      nextAt: number;
      multiplier: number;
      multiplierRevealed: number;
      streak: number;
      strip: { label: string; state: 'done' | 'today' | 'other' }[];
      members: { userId: number; name: string; username: string | null; solvedAt: number | null }[];
    };
export type Upsolve = { contestId: number; contestName: string; endAt: number; problemId: string; name: string | null; rating: number | null; url: string | null; done: number; added: number };
export type UpsolveContest = {
  contestId: number;
  name: string;
  endAt: number;
  goal: number;
  goalLabel: string;
  solved: number;
  status: 'hit' | 'missed' | 'cleared';
  past: { problemId: string; name: string; rating: number | null; url: string | null; label: string }[];
};
export type UpsolveGoals = {
  next: { contestId: number; name: string; startAt: number; type: string; locked: boolean; labels: string[]; goal: number | null; defaultGoal: number } | null;
  contests: UpsolveContest[];
  record: { contestId: number; name: string; hit: boolean }[];
  suggestion: { type: string; from: string; to: string; goal: number } | null;
  defaults: { type: string; label: string; options: string[]; goal: number | null; suggested: number }[];
};
export type Goal = { goal: { target: number; minRating: number } | null; done: number; locked: boolean; suggestions: Record<string, number> };

function timeLeft(until: number): string {
  const left = Math.max(0, until - Math.floor(Date.now() / 1000));
  return `${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m`;
}

function RevealConfirm({ multiplier, error, onKeep, onReveal }: { multiplier: number; error: string; onKeep: () => void; onReveal: () => void }) {
  const box = useDialog(onKeep);
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="Reveal tags" className="flex flex-col gap-2 rounded-2xl bg-ink p-4 text-text">
      <p className="font-bold">Reveal tags? You'll get normal points instead of {multiplier}×.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onKeep}>Keep hidden</Button>
        <Button variant="secondary" onClick={onReveal}>Reveal</Button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

export function PotdCard({ data, onChange, large }: { data: Potd; onChange: () => void; large?: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  if (!data.problem) {
    return (
      <Card>
        <p className="label">Problem of the day</p>
        <p className="text-muted">{data.reason === 'needsHandle' ? 'Your problem appears once your Codeforces handle is approved.' : 'Today\'s problem is on its way.'}</p>
      </Card>
    );
  }
  const { problem, currentDivision } = data;

  async function reveal() {
    setError('');
    try {
      await api('/practice/potd/reveal', 'POST', { division: currentDivision });
      setConfirming(false);
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="relative flex flex-col gap-3 overflow-hidden rounded-[22px] bg-lime p-6 text-ink">
      <p className="text-xs font-extrabold tracking-wider uppercase">Problem of the day · {divisionLabel(data.currentDivision)}</p>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className={`display min-w-0 ${large ? 'text-[36px]' : 'text-[30px]'} leading-tight`}>{problem.name}</h2>
        <span className="num rounded-full bg-ink px-3 py-1 text-sm" style={{ color: ratingColor(problem.rating) }}>{problem.rating}</span>
      </div>
      <p className="font-bold">
        {data.solvedBefore.length > 0 && !data.solvedAt ? <>Solved! Next: {divisionLabel(data.currentDivision)} problem unlocked · </> : null}
        {data.solvedAt ? <>Solved · streak <span className="num">{data.streak}</span> · </> : null}
        Solved by <span className="num">{data.solvedCount}</span> of <span className="num">{data.divisionCount}</span> in your division ·{' '}
        {data.revealed ? <>normal points · tags revealed</> : <><span className="num">{data.multiplied}×</span> points</>}
      </p>
      {problem.tags ? (
        <div className="flex flex-wrap gap-1.5">{problem.tags.map((tag) => <span key={tag} className="rounded-full bg-[rgba(14,14,20,.12)] px-3 py-1 text-xs font-bold">{tag}</span>)}</div>
      ) : !confirming ? (
        <button onClick={() => setConfirming(true)} className="min-h-11 cursor-pointer self-start rounded-full border-2 border-dashed border-ink px-4 text-xs font-bold">Reveal tags · {data.multiplier}× → {data.multiplierRevealed}×</button>
      ) : (
        <RevealConfirm multiplier={data.multiplier} error={error} onKeep={() => setConfirming(false)} onReveal={reveal} />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <a href={problem.url} target="_blank" rel="noreferrer" className="lift inline-flex h-11 items-center rounded-full bg-ink px-5 font-extrabold text-lime">{large ? `Open on ${judgeName(problem.platform)}` : 'Solve it'}</a>
        {large && <span className="text-xs font-bold">next in <span className="num">{timeLeft(data.nextAt)}</span></span>}
      </div>
      {large && (
        <div className="grid max-w-[320px] grid-cols-7 gap-1.5">
          {data.strip.map((day, index) => (
            <span key={index} aria-label={day.state === 'done' ? `${day.label}: solved` : day.state === 'today' ? 'Today' : day.label} className={`flex aspect-square items-center justify-center rounded-[10px] font-bold ${day.state === 'done' ? 'bg-ink text-lime' : day.state === 'today' ? 'border-2 border-dashed border-ink' : 'bg-[rgba(14,14,20,.12)]'}`}>
              {day.state === 'done' ? '✓' : ''}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

const RING_SIZE = 72;
const RING_STROKE = 8;

export function GoalRing({ done, target, size = RING_SIZE }: { done: number; target: number; size?: number }) {
  const radius = (size - RING_STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const share = target ? Math.min(1, done / target) : 0;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg aria-hidden width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={RING_STROKE} className="stroke-card-2" />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={RING_STROKE} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - share)} className="stroke-lime" />
      </svg>
      <span className="num absolute text-sm">{target ? `${done}/${target}` : '—'}</span>
    </span>
  );
}

function GoalCard({ data, onChange }: { data: Goal; onChange: () => void }) {
  const [target, setTarget] = useState(data.goal?.target ?? 5);
  const [minRating, setMinRating] = useState(data.goal?.minRating ?? 1200);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!data.goal) setTarget(data.suggestions[minRating] ?? 5);
  }, [minRating, data]);
  const chip = (active: boolean) => `num min-h-11 flex-1 cursor-pointer rounded-full border-2 px-2 ${active ? 'border-lime bg-lime text-ink' : 'border-line text-muted'}`;

  async function save() {
    setError('');
    try {
      await api('/practice/goal', 'PUT', { target, minRating });
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const left = data.goal ? Math.max(0, data.goal.target - data.done) : 0;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="display text-lg">Weekly goal</h2>
      {data.goal ? (
        <div className="flex items-center gap-3">
          <GoalRing done={data.done} target={data.goal.target} />
          <p><span className="num">{data.goal.target}</span> at <span className="num">{data.goal.minRating}+</span> · {left ? <><span className="num">{left}</span> to go</> : 'done!'}</p>
        </div>
      ) : (
        <p className="text-muted">{data.locked ? 'Goals lock on Thursday. Set a new one on Monday.' : 'Pick a goal for this week.'}</p>
      )}
      {!data.locked && (
        <>
          <div>
            <p className="label mb-1">Problems</p>
            <div className="flex gap-1.5">{GOAL_TARGETS.map((value) => <button key={value} aria-pressed={target === value} className={chip(target === value)} onClick={() => setTarget(value)}>{value}</button>)}</div>
          </div>
          <div>
            <p className="label mb-1">Rated at least</p>
            <div className="flex gap-1.5">{GOAL_RATINGS.map((value) => <button key={value} aria-pressed={minRating === value} className={chip(minRating === value)} onClick={() => setMinRating(value)}>{value}</button>)}</div>
          </div>
          <p className="text-xs text-muted">Based on your last 4 weeks, try <span className="num text-text">{data.suggestions[minRating]}</span>. You can change it until Wednesday.</p>
          <Button onClick={save}>Save</Button>
          {error && <ErrorText>{error}</ErrorText>}
        </>
      )}
    </Card>
  );
}

export type AssignmentProblem = { platform: string; problemId: string; name: string; url: string | null; rating: number | string | null; manual: boolean; done: boolean; bonusEarned: number };
export type MemberAssignment = { id: number; title: string; group: string; dueAt: number | null; bonus: number; done: number; total: number; finished: number; members: number; problems: AssignmentProblem[] };
export type MemberAssignments = { syncedAt: number | null; home: boolean; open: MemberAssignment[]; past: { id: number; title: string; dueAt: number | null; done: number; total: number }[] };

const rowAction = 'lift inline-flex h-10 shrink-0 items-center rounded-full border-2 border-line px-4 font-bold';

// The nearest open assignment with problems left, for Home. Null when the coach switched it off or everything is done.
export const upNext = (data: MemberAssignments | null): MemberAssignment | null => (data?.home ? (data.open.find((a) => a.done < a.total) ?? null) : null);

export function UpNextCard({ assignment }: { assignment: MemberAssignment }) {
  const next = nextProblem(assignment.problems);
  return (
    <Link to="/practice" className="flex flex-col gap-3 rounded-[22px] bg-violet p-6 text-white">
      <span className="w-fit rounded-full bg-white px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#5B21B6] uppercase">Up next · from your coach</span>
      <h2 className="display text-[30px] leading-tight">{assignment.title}</h2>
      <p className="text-sm text-violet-pale">{assignment.total} problems · {dueLine(assignment.dueAt, Math.floor(Date.now() / 1000))}{assignment.bonus > 1 ? ` · ${assignment.bonus}× points before the deadline` : ''}</p>
      <div className="flex items-center gap-3"><div className="flex-1"><ProgressBar percent={(assignment.done / Math.max(1, assignment.total)) * 100} color="bg-lime" /></div><span className="num font-bold">{assignment.done}/{assignment.total}</span></div>
      {next && <p className="text-sm">Next: <b>{next.name}</b> · See all {assignment.total} →</p>}
    </Link>
  );
}

function AssignmentProblemRow({ problem, bonus }: { problem: AssignmentProblem; bonus: number }) {
  return (
    <div className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg font-extrabold ${problem.done ? 'bg-lime text-ink' : 'bg-card-2 text-muted'}`} role="img" aria-label={problem.done ? 'Done' : 'Not done'}>{problem.done ? '✓' : (JUDGES[problem.platform as keyof typeof JUDGES]?.tile ?? '·')}</span>
      <div className="min-w-0 flex-1">
        <p className={`truncate font-bold ${problem.done ? 'text-muted line-through' : ''}`}>{problem.name}</p>
        <p className="text-xs text-muted">{judgeName(problem.platform)}</p>
      </div>
      {typeof problem.rating === 'number' && <RatingChip value={problem.rating} />}
      {bonus > 1 && <span className={`num text-sm ${problem.bonusEarned ? 'text-lime' : 'text-muted'}`}>{problem.bonusEarned ? `+${problem.bonusEarned}` : `${bonus}×`}</span>}
      {problem.done ? <span className="shrink-0 font-bold text-lime">Done</span> : problem.manual ? <Link to="/profile/solved" className={rowAction}>Log it</Link> : problem.url ? <a href={problem.url} target="_blank" rel="noreferrer" className={rowAction}>Solve</a> : null}
    </div>
  );
}

export function Assignments() {
  const { data, error, reload } = useLoad(() => api<MemberAssignments>('/practice/assignments'), []);
  const [picked, setPicked] = useState<number | null>(null);
  if (error) return <ErrorText onRetry={reload}>{error}</ErrorText>;
  if (!data) return <Skeleton />;
  const now = Math.floor(Date.now() / 1000);
  const current = data.open.find((a) => a.id === picked) ?? data.open[0];
  const others = data.open.filter((a) => a !== current);
  if (!current && !data.past.length) return <Card><p className="text-muted">No assignments right now. Your coach adds them on CP Ladder.</p></Card>;
  return (
    <div className="grid items-start gap-5 min-[900px]:grid-cols-[1fr_300px]">
      <div className="flex min-w-0 flex-col gap-4">
        {current ? (
          <>
            <section className="flex flex-col gap-3 rounded-[22px] bg-violet p-6 text-white">
              <p className="text-xs font-extrabold tracking-wider text-violet-pale">{dueLine(current.dueAt, now)}</p>
              <p className="text-sm text-violet-pale">From your coach on <b className="text-white">CP Ladder</b> · for <b className="text-white">{current.group}</b></p>
              <h2 className="display text-[30px] leading-tight">{current.title}</h2>
              <div className="flex items-center gap-3"><div className="flex-1"><ProgressBar percent={(current.done / Math.max(1, current.total)) * 100} color="bg-lime" /></div><span className="num font-bold">{current.done}/{current.total}</span></div>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-violet-pale">
                {current.bonus > 1 && <span>{current.bonus}× points before the deadline</span>}
                <span>{current.finished} of {current.members} members finished</span>
                <span>{syncedLine(data.syncedAt, now)}</span>
              </p>
            </section>
            <div className="overflow-hidden rounded-[20px] border border-line bg-card">
              {current.problems.map((p) => <AssignmentProblemRow key={`${p.platform}:${p.problemId}`} problem={p} bonus={current.bonus} />)}
              {!current.problems.length && <p className="p-5 text-muted">No problems in this assignment yet.</p>}
            </div>
          </>
        ) : (
          <Card><p className="text-muted">No assignments right now. Your coach adds them on CP Ladder.</p></Card>
        )}
      </div>
      <aside className="flex flex-col gap-3">
        {others.length > 0 && (
          <Card className="flex flex-col gap-2">
            <h2 className="display text-lg">Also due</h2>
            {others.map((a) => (
              <button key={a.id} onClick={() => setPicked(a.id)} className="flex cursor-pointer flex-col gap-1 rounded-xl p-2 text-left hover:bg-card-2">
                <span className="font-bold">{a.title}</span>
                <span className="text-xs text-muted">{dueLine(a.dueAt, now)}</span>
                <span className="flex items-center gap-2"><span className="flex-1"><ProgressBar percent={(a.done / Math.max(1, a.total)) * 100} color="bg-lime" height={6} /></span><span className="num text-xs">{a.done}/{a.total}</span></span>
              </button>
            ))}
          </Card>
        )}
        {data.past.length > 0 && (
          <Card className="flex flex-col gap-2">
            <h2 className="display text-lg">Past assignments</h2>
            {data.past.map((a) => (
              <p key={a.id} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate">{a.title}</span><span className={`num shrink-0 ${a.done >= a.total ? 'text-lime' : 'text-sun'}`}>{a.done >= a.total ? '✓ ' : ''}{a.done}/{a.total}</span></p>
            ))}
          </Card>
        )}
      </aside>
    </div>
  );
}

export function Daily() {
  const { me } = useMe();
  const potd = useLoad(() => api<Potd>('/practice/potd'), []);
  const goal = useLoad(() => api<Goal>('/practice/goal'), []);
  const profile = useLoad(() => api<{ weakTags: { tag: string }[] }>(`/users/${me.user.id}`), [me.user.id]);
  const error = potd.error || goal.error;

  return (
    <div className="flex flex-col gap-4">
      {error && <ErrorText>{error}</ErrorText>}
      <div className="grid items-start gap-4 min-[900px]:grid-cols-[1fr_320px]">
        {potd.data ? <PotdCard data={potd.data} onChange={potd.reload} large /> : !error && <Skeleton />}
        <aside className="flex flex-col gap-3">
          {potd.data?.problem && (
            <Card className="flex flex-col gap-3">
              <h2 className="display text-lg">Your division today</h2>
              {potd.data.members.map((member) => (
                <Link key={member.userId} to={`/u/${member.userId}`} className="flex items-center gap-2">
                  <Avatar userId={member.userId} name={member.name} size={32} />
                  <span className="handle min-w-0 flex-1 truncate text-xs">@{member.username ?? member.name}</span>
                  {member.solvedAt ? <span className="text-xs font-bold text-lime">solved · {formatIST(member.solvedAt).split(' · ')[1]}</span> : <span className="text-xs text-muted">not yet</span>}
                </Link>
              ))}
            </Card>
          )}
          {goal.data && <GoalCard key={String(goal.data.goal?.target)} data={goal.data} onChange={goal.reload} />}
          {profile.data && profile.data.weakTags.length > 0 && (
            <Card className="flex flex-col gap-2">
              <h2 className="display text-lg">Train a weak topic</h2>
              <div className="flex flex-wrap gap-1.5">
                {profile.data.weakTags.map(({ tag }) => (
                  <a key={tag} href={`https://codeforces.com/problemset?tags=${encodeURIComponent(tag)}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center rounded-full border-2 border-line px-4 font-bold">{tag}</a>
                ))}
              </div>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}

const STATUS: Record<UpsolveContest['status'], { text: (c: UpsolveContest) => string; className: string }> = {
  hit: { text: () => 'Goal hit', className: 'bg-lime-tint text-lime' },
  cleared: { text: () => 'Queue cleared', className: 'bg-card-2 text-muted' },
  missed: { text: (c) => `Goal missed · ${c.solved} of ${c.goal}`, className: 'bg-pink-tint text-pink-text' },
};

function GoalPicker({ next, onChange }: { next: NonNullable<UpsolveGoals['next']>; onChange: () => void }) {
  const [error, setError] = useState('');
  const chosen = next.goal ?? next.defaultGoal;
  async function pick(goal: number) {
    setError('');
    try {
      await api(`/contests/${next.contestId}/upsolve-goal`, 'PUT', { goal });
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  if (next.locked) return <span className="w-fit rounded-full bg-violet-deep px-4 py-2 font-bold">Goal: up to {next.labels[chosen - 1] ?? chosen} · locked</span>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold">Solve up to</span>
        <div role="group" aria-label="Goal for this contest" className="flex flex-wrap gap-1 rounded-full bg-violet-deep p-1">
          {next.labels.map((label, i) => (
            <button key={label} aria-pressed={chosen === i + 1} onClick={() => pick(i + 1)} className={`num size-10 cursor-pointer rounded-full ${chosen === i + 1 ? 'bg-lime text-ink' : 'text-violet-pale'}`}>{label}</button>
          ))}
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

function PastRow({ problem, contestId, onChange }: { problem: UpsolveContest['past'][number]; contestId: number; onChange: () => void }) {
  const [error, setError] = useState('');
  async function add() {
    setError('');
    try {
      await api(`/practice/upsolves/${contestId}/${problem.problemId}/add`, 'POST');
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <div className="flex items-center gap-3 rounded-[14px] border-2 border-dashed border-line px-3 py-2 text-muted">
      <span className="num flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-card-2 text-xs">{problem.label}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">{problem.name}</p>
        <p className="text-xs">{error || 'Past your goal'}</p>
      </div>
      {problem.rating ? <RatingChip value={problem.rating} /> : null}
      <button onClick={add} className="min-h-11 cursor-pointer rounded-full border-2 border-lime-line px-3 font-bold text-lime">+ Add</button>
    </div>
  );
}

function ContestSection({ contest, items, onChange }: { contest: UpsolveContest | undefined; items: Upsolve[]; onChange: () => void }) {
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="display truncate text-lg">{contest?.name ?? items[0].contestName}</p>
          {contest && <p className="text-xs text-muted">Goal: up to {contest.goalLabel} · solved {contest.solved} in the contest</p>}
        </div>
        {contest && <span className={`rounded-full px-3 py-1 text-xs font-bold ${STATUS[contest.status].className}`}>{STATUS[contest.status].text(contest)}</span>}
      </div>
      {items.map((item) => (
        <div key={item.problemId} className={`flex items-center gap-3 ${item.done ? 'opacity-65' : ''}`}>
          <span className={`num flex size-8 shrink-0 items-center justify-center rounded-[10px] text-xs ${item.done ? 'bg-lime text-ink' : 'bg-pink-tint text-pink-text'}`}>{item.done ? '✓' : problemLetter(item.problemId)}</span>
          <div className="min-w-0 flex-1">
            <p className={`truncate font-bold ${item.done ? 'line-through' : ''}`}>{item.name ?? item.problemId}</p>
            <p className="text-xs text-muted">{item.done ? 'Solved' : item.added ? 'Added by you · not solved yet' : 'Inside your goal · not solved yet'}</p>
          </div>
          {item.rating ? <RatingChip value={item.rating} /> : null}
          {item.url && <a href={item.url} target="_blank" rel="noreferrer" className="font-bold text-lime hover:underline">Open</a>}
        </div>
      ))}
      {contest?.past.map((problem) => <PastRow key={problem.problemId} problem={problem} contestId={contest.contestId} onChange={onChange} />)}
    </Card>
  );
}

function DefaultGoals({ defaults, onChange }: { defaults: UpsolveGoals['defaults']; onChange: () => void }) {
  const [error, setError] = useState('');
  async function save(type: string, goal: number) {
    setError('');
    try {
      await api('/me/upsolve-goals', 'PUT', { type, goal });
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="display text-lg">Your default goals</h2>
      {defaults.map((row) => (
        <label key={row.type} className="flex flex-col gap-1">
          <span className="flex items-center justify-between gap-2">
            <span className="font-bold">{row.label}</span>
            <select value={row.goal ?? row.suggested} onChange={(e) => save(row.type, Number(e.target.value))} className="min-h-11 rounded-[12px] border-2 border-line bg-card-2 px-3">
              {row.options.map((label, i) => <option key={label} value={i + 1}>{row.type === 'starters' ? `${label} problems` : `Up to ${label}`}</option>)}
            </select>
          </span>
          {row.goal === null && <span className="text-xs text-muted">Suggested from your rating</span>}
        </label>
      ))}
      {error && <ErrorText>{error}</ErrorText>}
    </Card>
  );
}

function GoalsHit({ data }: { data: UpsolveGoals }) {
  const hits = data.record.filter((r) => r.hit).length;
  const chronological = [...data.record].reverse();
  return (
    <Card className="flex flex-col gap-3 bg-lime-tint">
      <h2 className="display text-lg">Goals hit</h2>
      {data.record.length ? (
        <>
          <p className="num text-[32px] tracking-[-0.03em]">{hits} of {data.record.length}</p>
          <div role="img" aria-label={chronological.map((r) => `${r.name}: ${r.hit ? 'hit' : 'missed'}`).join('. ')} className="flex gap-1">
            {chronological.map((r) => <span key={r.contestId} className={`h-6 flex-1 rounded-[4px] ${r.hit ? 'bg-lime' : 'bg-[#5A2A3F]'}`} />)}
          </div>
          {data.suggestion && <p className="text-sm">You hit "up to {data.suggestion.from}" in 3 of your last 4 {data.suggestion.type} rounds. Ready to try up to {data.suggestion.to}?</p>}
        </>
      ) : (
        <p className="text-muted">Your record starts after your next counted round.</p>
      )}
    </Card>
  );
}

export function Upsolves() {
  const goals = useLoad(() => api<UpsolveGoals>('/me/upsolve-goals'), []);
  const upsolves = useLoad(() => api<Upsolve[]>('/practice/upsolves'), []);
  const reload = () => {
    goals.reload();
    upsolves.reload();
  };
  const rows = upsolves.data ?? [];
  const known = goals.data?.contests ?? [];
  const ids = [...new Set([...known.map((c) => c.contestId), ...rows.map((r) => r.contestId)])];
  const sections = ids.filter((id) => rows.some((r) => r.contestId === id) || known.find((c) => c.contestId === id)?.past.length);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Set your goal for each contest. Whatever you miss inside it waits here.</p>
      {(goals.error || upsolves.error) && <ErrorText onRetry={() => { goals.reload(); upsolves.reload(); }}>{goals.error || upsolves.error}</ErrorText>}
      <div className="grid items-start gap-4 min-[900px]:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          {goals.data?.next && (
            <Card className="flex flex-col gap-3 bg-violet text-white">
              <p className="label text-violet-pale">NEXT CONTEST · {formatIST(goals.data.next.startAt).toUpperCase()}</p>
              <h2 className="display text-xl">{goals.data.next.name}</h2>
              <p className="text-violet-pale">Your {goals.data.next.type} default is up to {goals.data.next.labels[goals.data.next.defaultGoal - 1]}. Change it for this round only; it locks when the contest starts.</p>
              <GoalPicker key={`${goals.data.next.contestId}-${goals.data.next.goal}`} next={goals.data.next} onChange={goals.reload} />
            </Card>
          )}
          {sections.map((id) => <ContestSection key={id} contest={known.find((c) => c.contestId === id)} items={rows.filter((r) => r.contestId === id)} onChange={reload} />)}
          {!goals.data && !upsolves.data && !goals.error && !upsolves.error && <Skeleton />}
          {goals.data && upsolves.data && sections.length === 0 && <p className="text-muted">No upsolves. Set a goal for the next contest above.</p>}
        </div>
        <aside className="flex flex-col gap-3">
          {goals.data && <DefaultGoals defaults={goals.data.defaults} onChange={goals.reload} />}
          {goals.data && <GoalsHit data={goals.data} />}
          <Card className="flex flex-col gap-1">
            <h2 className="display text-lg">How it works</h2>
            <p className="text-sm text-muted">Pick how far you want to get in a contest. After it, the problems inside your goal that you didn't solve wait here, and you can add the ones past it. Nobody sees your goal but you.</p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

export function Saved() {
  const { data, error, reload } = useLoad(() => api<TopicProblem[]>('/me/bookmarks'), []);
  const [hideSolved, setHideSolved] = useState(false);
  const saving = useSaving();
  if (error) return <ErrorText onRetry={reload}>{error}</ErrorText>;
  if (!data) return <Skeleton />;
  const solved = data.filter((p) => p.solved).length;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Problems you bookmarked from Learn, to come back to.</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted"><span className="num text-text">{data.length}</span> saved · <span className="num text-text">{solved}</span> solved</p>
        <div className="flex items-center gap-3"><span className="font-bold">Hide solved</span><Toggle on={hideSolved} label="Hide solved" onChange={setHideSolved} /></div>
      </div>
      <div className="overflow-hidden rounded-[20px] border border-line bg-card">
        {data.filter((p) => !hideSolved || !p.solved).map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={saving.view(p)} onSave={() => saving.save(p)} />)}
        {!data.length && <p className="p-5 text-muted">Nothing saved yet. Bookmark a problem in Learn and it shows up here.</p>}
      </div>
    </div>
  );
}
