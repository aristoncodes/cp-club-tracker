import { useState } from 'react';
import { Link } from 'react-router-dom';
import { RSVP_REASONS } from 'shared/reasons';
import { solvePoints } from 'shared/scoring';
import { formatIST, IST_OFFSET, weekStrip } from 'shared/time';
import { api, type Announcement, type Contest, type Rival } from '../api';
import type { DuelHub } from 'shared/duel';
import { InviteCard } from './duels';
import { LadderCard } from './learn';
import { GoalRing, UpNextCard, upNext, type Goal, type MemberAssignments, type Potd, type Upsolve } from './practice';
import { Avatar, Banner, Button, Card, ErrorText, inputClass, PinnedAnnouncement, platformLabel, ProgressBar, RatingChip, useLoad, useMe } from '../ui';

type Standing = { userId: number; name: string; username: string | null; rank: number; points: number; solves: number; cfRating: number | null };
type Profile = { heatmap: { day: number; count: number }[]; today: number };

const HINT_RATING = 1500;
const DOTS = ['bg-lime', 'bg-pink', 'bg-sun', 'bg-sky'];
const round = (points: number) => Math.round(points * 10) / 10;

function greeting(): string {
  const hour = new Date(Date.now() + IST_OFFSET * 1000).getUTCHours();
  if (hour < 12) return 'Morning';
  return hour < 17 ? 'Afternoon' : 'Evening';
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <div className="w-[72px] rounded-[14px] bg-violet-deep p-2 text-center">
      <div className="num text-2xl text-white">{String(value).padStart(2, '0')}</div>
      <div className="text-[10px] font-bold tracking-wider text-violet-soft uppercase">{label}</div>
    </div>
  );
}

function NextContest({ contest, onChange }: { contest: Contest; onChange: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const [reasonType, setReasonType] = useState('');
  const [reasonText, setReasonText] = useState('');
  const [error, setError] = useState('');
  const left = Math.max(0, contest.startAt - Math.floor(Date.now() / 1000));
  const hours = Math.round(((contest.endAt - contest.startAt) / 3600) * 10) / 10;

  async function send(body: Record<string, unknown>) {
    setError('');
    try {
      await api(`/contests/${contest.id}/rsvp`, 'POST', body);
      setChoosing(false);
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-[22px] bg-violet p-6 text-white">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <span className="rounded-full bg-white px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#5B21B6] uppercase">{contest.kind === 'virtual' ? 'Club virtual' : platformLabel(contest.platform)}</span>
          <h2 className="display mt-3 text-[30px] leading-tight"><a href={contest.url} target="_blank" rel="noreferrer" className="hover:underline">{contest.name}</a></h2>
          <p className="text-sm text-violet-pale">{formatIST(contest.startAt)} · <span className="num">{hours}</span> h · <span className="num">{contest.goingCount}</span> of <span className="num">{contest.participantCount}</span> going</p>
        </div>
        <div className="flex gap-2">
          <Tile value={Math.floor(left / 86400)} label="Days" />
          <Tile value={Math.floor((left % 86400) / 3600)} label="Hrs" />
          <Tile value={Math.floor((left % 3600) / 60)} label="Min" />
        </div>
      </div>
      {contest.canRsvp !== 0 && contest.rsvp === 'yes' && !choosing && (
        <div className="flex items-center justify-between rounded-full bg-lime px-5 py-2 font-extrabold text-ink">
          <span>You're in. Good luck!</span>
          <button className="min-h-8 cursor-pointer font-bold underline" onClick={() => setChoosing(true)}>Change</button>
        </div>
      )}
      {contest.canRsvp !== 0 && !contest.rsvp && !choosing && (
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => send({ going: true })}>I'm in</Button>
          <Button variant="onViolet" className="flex-1" onClick={() => setChoosing(true)}>Can't make it</Button>
        </div>
      )}
      {contest.canRsvp !== 0 && contest.rsvp === 'no' && !choosing && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-violet-pale">You can't make this one.</span>
          <Button onClick={() => send({ going: true })}>Actually, I'm in</Button>
        </div>
      )}
      {choosing && (
        <div className="flex flex-col gap-2">
          <p className="font-bold">What's stopping you?</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup">
            {RSVP_REASONS.map((reason) => (
              <button
                key={reason.id}
                role="radio"
                aria-checked={reasonType === reason.id}
                onClick={() => setReasonType(reason.id)}
                className={`min-h-11 cursor-pointer rounded-full border-2 px-4 font-bold ${reasonType === reason.id ? 'border-lime bg-lime text-ink' : 'border-violet-soft text-white'}`}
              >
                {reason.label}
              </button>
            ))}
          </div>
          {reasonType === 'other' && <input className={inputClass} placeholder="Tell us a little more" aria-label="Reason details" value={reasonText} onChange={(e) => setReasonText(e.target.value)} />}
          <div className="flex gap-2">
            <Button className="flex-1" disabled={!reasonType || (reasonType === 'other' && !reasonText.trim())} onClick={() => send({ going: false, reasonType, reasonText })}>Send</Button>
            <Button variant="onViolet" className="flex-1" onClick={() => send({ going: true })}>Actually, I'm in</Button>
          </div>
        </div>
      )}
      {error && <p className="rounded-2xl bg-ink px-3 py-2"><ErrorText>{error}</ErrorText></p>}
      <span aria-hidden className="flex">
        {DOTS.map((dot) => <i key={dot} className={`-ml-1 size-4 rounded-full border-2 border-violet first:ml-0 ${dot}`} />)}
      </span>
    </section>
  );
}

function RivalCard({ data }: { data: Extract<Rival, { me: unknown }> }) {
  const lead = round(data.me.points - data.them.points);
  const first = data.rival.name.split(' ')[0];
  const rows = [['Points', data.me.points, data.them.points], ['Solves', data.me.solves, data.them.solves], ['Contests', data.me.contests, data.them.contests], ['Duels', data.me.duels, data.them.duels]] as const;
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="display text-lg">You vs your rival</h2>
        {lead === 0 ? <span className="text-xs font-bold text-muted">Level</span> : lead > 0 ? <span className="text-xs font-bold text-lime">You lead by <span className="num">{Math.abs(lead)}</span></span> : <span className="text-xs font-bold text-pink">{first} leads by <span className="num">{Math.abs(lead)}</span></span>}
      </div>
      <Link to={`/u/${data.rival.id}`} className="flex items-center justify-center gap-3">
        <span className="handle text-xs text-muted">You</span>
        <span className="display text-muted">VS</span>
        <Avatar userId={data.rival.id} name={data.rival.name} size={36} />
        <span className="handle min-w-0 truncate text-xs">@{data.rival.username ?? first}</span>
      </Link>
      {rows.map(([label, mine, theirs]) => (
        <div key={label} className="grid grid-cols-3 items-center text-center">
          <span className={`num ${mine >= theirs ? 'text-lime' : 'text-muted'}`}>{round(mine)}</span>
          <span className="text-xs text-muted">{label}</span>
          <span className={`num ${theirs > mine ? 'text-pink-text' : 'text-muted'}`}>{round(theirs)}</span>
        </div>
      ))}
    </Card>
  );
}

function Row({ mark, markClass, title, detail, children }: { mark: React.ReactNode; markClass: string; title: React.ReactNode; detail: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-ink p-3">
      <span className={`num flex size-8 shrink-0 items-center justify-center rounded-[10px] font-extrabold ${markClass}`}>{mark}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">{title}</p>
        <p className="truncate text-xs text-muted">{detail}</p>
      </div>
      {children}
    </div>
  );
}

const rowAction = 'lift inline-flex h-10 shrink-0 items-center rounded-full border-2 border-line px-4 font-bold';

export function Home() {
  const { me } = useMe();
  const now = Date.now() / 1000;
  const contests = useLoad(() => api<Contest[]>('/contests/upcoming'), []);
  const board = useLoad(() => api<Standing[]>('/leaderboard?period=week'), []);
  const profile = useLoad(() => api<Profile>(`/users/${me.user.id}`), [me.user.id]);
  const inbox = useLoad(() => api<{ pinned: Announcement | null }>('/announcements'), []);
  const potd = useLoad(() => api<Potd>('/practice/potd'), []);
  const rival = useLoad(() => api<Rival>('/me/rival'), []);
  const duels = useLoad(() => api<DuelHub>('/duels'), []);
  const upsolves = useLoad(() => api<Upsolve[]>('/practice/upsolves'), []);
  const goal = useLoad(() => api<Goal>('/practice/goal'), []);
  const assignments = useLoad(() => api<MemberAssignments>('/practice/assignments'), []);

  const rows = board.data ?? [];
  const index = rows.findIndex((row) => row.userId === me.user.id);
  const mine = rows[index];
  const above = rows[index - 1];
  const strip = profile.data ? weekStrip(profile.data.heatmap, profile.data.today) : [];
  const solvedToday = strip.length > 0 && strip.every((day) => day.state !== 'today');
  const next = contests.data?.[0];
  const upsolvesLeft = upsolves.data?.filter((row) => !row.done) ?? [];
  const problem = potd.data && 'division' in potd.data ? potd.data : null;
  const waiting = me.handles.some((h) => !h.approved);
  const assignment = upNext(assignments.data);
  const showContest = !assignment && next && next.canRsvp !== 0 && !next.rsvp;
  const loads = [contests, potd, upsolves];
  const loading = loads.some((load) => !load.data && !load.error);
  const failed = loads.find((load) => load.error);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-muted">{formatIST(now).split(' · ')[0]}</p>
        <h1 className="display text-[40px] leading-tight tracking-[-0.035em] sm:text-5xl">{greeting()}, {me.user.name.split(' ')[0]}.</h1>
        <p className="text-muted">
          {mine ? <><span className="num text-lime">#{mine.rank}</span> this week</> : 'Not on the board yet this week'}
          {' · '}
          {me.streak ? <><span className="num text-sun">{me.streak}</span>-day streak{solvedToday ? '' : ', solve one today to keep it'}</> : 'no streak yet, solve one today to start it'}
        </p>
      </div>
      {me.pendingReasons.length > 0 && (
        <Banner title={`You missed ${me.pendingReasons[0].name}`} helper="Tell the coordinators why so it isn't left blank." action="Add reason" to={`/reason/${me.pendingReasons[0].id}`} />
      )}
      {inbox.data?.pinned && <PinnedAnnouncement item={inbox.data.pinned} />}
      <div className="grid items-start gap-5 min-[900px]:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          {assignment && <UpNextCard assignment={assignment} />}
          {showContest && <NextContest contest={next} onChange={contests.reload} />}
          <Card className="flex flex-col gap-2">
            <h2 className="display mb-1 text-lg">Today</h2>
            {failed ? <ErrorText onRetry={() => loads.forEach((load) => load.error && load.reload())}>{failed.error}</ErrorText> : loading && <div className="h-14 rounded-[14px] bg-card-2" />}
            {problem && (
              <Row mark={problem.solvedAt ? '✓' : 'P'} markClass={problem.solvedAt ? 'bg-lime text-ink' : 'bg-card-2 text-muted'} title={<span className={problem.solvedAt ? 'text-muted line-through' : ''}>{problem.problem.name}</span>} detail="Problem of the day">
                <RatingChip value={problem.problem.rating} />
                {problem.solvedAt ? <span className="shrink-0 font-bold text-lime">Done</span> : <a href={problem.problem.url} target="_blank" rel="noreferrer" className={rowAction}>Solve</a>}
              </Row>
            )}
            {upsolvesLeft.length > 0 && (
              <Row mark={upsolvesLeft.length} markClass="bg-pink text-ink" title={`${upsolvesLeft.length === 1 ? 'Upsolve' : 'Upsolves'} left`} detail={upsolvesLeft[0].contestName}>
                <Link to="/practice/upsolves" className={rowAction}>Open</Link>
              </Row>
            )}
            {next && !showContest && (
              <Row mark="C" markClass="bg-violet text-white" title={next.name} detail={formatIST(next.startAt)}>
                <Link to="/compete" className={rowAction}>{next.rsvp === 'yes' ? 'Going' : next.rsvp === 'no' ? "Can't make it" : 'Open'}</Link>
              </Row>
            )}
            {!loading && !failed && !problem && upsolvesLeft.length === 0 && (!next || showContest) && <p className="text-muted">Nothing due today.</p>}
          </Card>
          <Card className="flex flex-col gap-3">
            <h2 className="display text-lg">This week</h2>
            <div className="grid grid-cols-3 gap-3">
              {([['Points', round(mine?.points ?? 0), 'text-lime'], ['Solves', mine?.solves ?? 0, ''], ['Streak', me.streak, 'text-sun']] as const).map(([label, value, color]) => (
                <div key={label}>
                  <p className="label">{label}</p>
                  <p className={`num text-[32px] tracking-[-0.03em] ${color}`}>{value}</p>
                </div>
              ))}
            </div>
            <Link to="/leaderboard" className="flex flex-col gap-2">
              <p className="text-muted">
                {!mine
                  ? 'One solve this week gets you on the board.'
                  : above
                    ? <><span className="num text-text">{round(above.points - mine.points)}</span> pts behind <span className="handle text-text">@{above.username ?? above.name.split(' ')[0]}</span> for <span className="num text-text">#{above.rank}</span> →</>
                    : "You're at the top this week. Nobody's ahead of you."}
              </p>
              {mine && above && <ProgressBar percent={(mine.points / above.points) * 100} color="bg-lime" />}
              {mine && above && <span className="num w-fit rounded-full bg-card-2 px-3 py-1 text-xs text-muted">One {HINT_RATING} problem ≈ +{solvePoints(HINT_RATING, mine.cfRating, false)}</span>}
            </Link>
          </Card>
        </div>
        <aside className="flex flex-col gap-3">
          {waiting && (
            <Banner
              title="Waiting for approval"
              helper={me.user.role === 'admin' ? 'Approve your handles under Admin. Solves score from then on.' : 'A coordinator checks each handle. Solves score from then on.'}
              action="See handles"
              to="/settings"
            />
          )}
          {goal.data?.goal && (
            <Link to="/practice/daily">
              <Card className="flex items-center gap-3">
                <GoalRing done={goal.data.done} target={goal.data.goal.target} />
                <p><span className="label">Weekly goal</span><br /><span className="num">{goal.data.goal.target}</span> at <span className="num">{goal.data.goal.minRating}+</span></p>
              </Card>
            </Link>
          )}
          <LadderCard />
          {rival.data && 'me' in rival.data && <RivalCard data={rival.data} />}
          {duels.data?.invites.map((duel) => <InviteCard key={duel.id} duel={duel} myId={me.user.id} now={duels.data!.now} onChange={duels.reload} />)}
        </aside>
      </div>
    </div>
  );
}
