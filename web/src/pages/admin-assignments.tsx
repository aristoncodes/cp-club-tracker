import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatIST } from 'shared/time';
import { api } from '../api';
import { Card, ErrorText, Skeleton, useLoad } from '../ui';
import { AButton, AToggle, ATable, fieldClass, Modal, PageHeader, unixToIstDate, useAct } from './admin-ui';

const CPLADDER = 'https://cpladder.vercel.app/assignments';

export type CoachAssignment = {
  id: number;
  title: string;
  groupId: number;
  dueAt: number | null;
  bonus: number;
  problems: number;
  judges: string[];
  tag: 'new' | 'added' | 'live';
  added: number;
  flagged: boolean;
  pushedTo: number;
  sentAt: number | null;
  finished: number;
  members: number;
};
type Summary = { new: number; changed: number; unchanged: number; gone: number; problems: number; added: number };
type Switches = { push: boolean; reminders: boolean; defaultDue: boolean; home: boolean };
type CoachAssignments = {
  now: number;
  sync: { run: { at: number; ok: boolean; summary: Summary | null; error: string | null } | null; nextAt: number; cooldownUntil: number };
  switches: Switches;
  groups: { id: number; name: string; members: number }[];
  assignments: CoachAssignment[];
  manual: { id: number; title: string; problems: string[] }[];
};

const SWITCHES: { key: keyof Switches; label: string }[] = [
  { key: 'push', label: 'Push members right away' },
  { key: 'reminders', label: 'Send deadline reminders' },
  { key: 'defaultDue', label: 'Give it a 7-day deadline' },
  { key: 'home', label: 'Show it on Home' },
];

const TAGS = { new: ['NEW TODAY', 'bg-lime-tint text-lime'], added: ['', 'bg-info-tint text-info'], live: ['LIVE', 'bg-card-2 text-muted'] } as const;

function SyncStrip({ data, onSynced }: { data: CoachAssignments['sync'] & { now: number }; onSynced: () => void }) {
  const act = useAct(onSynced);
  const waiting = data.cooldownUntil > data.now;
  const { run } = data;
  const summary = run?.summary;
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded-[20px] border px-4 py-3 ${run && !run.ok ? 'border-pink bg-pink-tint' : 'border-line bg-card'}`}>
      <div className="min-w-0 text-sm">
        {!run && <p className="text-muted">No sync has run yet. Next: {formatIST(data.nextAt)}.</p>}
        {run?.ok && summary && (
          <p>
            <span className="font-bold">Synced {formatIST(run.at)}</span> · <span className="num">{summary.new}</span> new · <span className="num">{summary.changed}</span> changed · <span className="num">{summary.unchanged}</span> unchanged · <span className="num">{summary.problems}</span> problems
            <span className="text-muted"> · Next: {formatIST(data.nextAt)}</span>
          </p>
        )}
        {run && !run.ok && (
          <p>
            <span className="font-bold text-pink-text">Sync failed {formatIST(run.at)}:</span> {run.error} <span className="text-muted">Retrying {formatIST(data.nextAt)}.</span>
          </p>
        )}
        {act.error && <ErrorText>{act.error}</ErrorText>}
      </div>
      <AButton variant="secondary" disabled={act.busy || waiting} onClick={() => act.run(() => api('/admin/coach/assignments/sync', 'POST'))}>
        {waiting ? `Synced ${Math.max(1, Math.round((data.now - (data.cooldownUntil - 600)) / 60))} min ago` : '↻ Sync now'}
      </AButton>
    </div>
  );
}

function AssignmentCard({ item, groups, onSaved }: { item: CoachAssignment; groups: CoachAssignments['groups']; onSaved: () => void }) {
  const [groupId, setGroupId] = useState(item.groupId);
  const [due, setDue] = useState(item.dueAt === null ? '' : unixToIstDate(item.dueAt - 1));
  const [bonus, setBonus] = useState(item.bonus);
  const act = useAct(onSaved);
  const original = item.dueAt === null ? '' : unixToIstDate(item.dueAt - 1);
  const changed = groupId !== item.groupId || due !== original || bonus !== item.bonus;
  const [tagText, tagClass] = TAGS[item.tag];
  const meta = [`${item.problems} problems`, item.judges.join(', '), item.sentAt ? `pushed to ${item.pushedTo} members at ${formatIST(item.sentAt).split(' · ')[1]}` : 'not pushed yet'].filter(Boolean).join(' · ');

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="display text-xl">{item.title}</h2>
        <span className={`rounded-full px-2.5 py-[3px] text-[11px] font-extrabold ${tagClass}`}>{item.tag === 'added' ? `${item.added} PROBLEM${item.added === 1 ? '' : 'S'} ADDED` : tagText}</span>
      </div>
      <p className="text-sm text-muted">{meta}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[160px] flex-1 flex-col gap-1"><span className="label">Group</span>
          <select className={fieldClass} value={groupId} onChange={(e) => setGroupId(Number(e.target.value))}>{groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.members})</option>)}</select>
        </label>
        <label className="flex flex-col gap-1"><span className="label">Due</span><input type="date" className={`${fieldClass} w-auto`} value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <label className="flex flex-col gap-1"><span className="label">Bonus ×</span><input type="number" min={1} step={0.1} className={`${fieldClass} w-24`} value={bonus} onChange={(e) => setBonus(Number(e.target.value))} /></label>
        <AButton disabled={act.busy || !changed || !(bonus >= 1)} onClick={() => act.run(() => api(`/admin/coach/assignments/${item.id}`, 'PATCH', { groupId, dueDate: due || null, bonus }))}>Save</AButton>
      </div>
      {act.error && <ErrorText>{act.error}</ErrorText>}
      <div className="flex items-center justify-between gap-3">
        <p className="num text-sm"><span className="text-lime">{item.finished}</span> of {item.members} finished</p>
        <Link to={`/admin/coach/assignments/${item.id}`} className="font-bold text-lime hover:underline">Progress →</Link>
      </div>
    </Card>
  );
}

function NeedsALook({ data, onSaved }: { data: CoachAssignments; onSaved: () => void }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const act = useAct(onSaved);
  const waiting = data.assignments.filter((a) => a.flagged);
  if (!waiting.length && !data.manual.length) return null;
  return (
    <section className="flex flex-col gap-3 rounded-[20px] bg-sun-tint p-5" aria-label="Needs a look">
      <h2 className="display text-xl text-sun">Needs a look</h2>
      {waiting.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-3">
          <p className="min-w-[200px] flex-1"><span className="font-bold">{a.title}</span> is still on All members.</p>
          <select className={`${fieldClass} w-auto`} aria-label={`Group for ${a.title}`} value={picked[a.id] ?? a.groupId} onChange={(e) => setPicked({ ...picked, [a.id]: Number(e.target.value) })}>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <button disabled={act.busy} onClick={() => act.run(() => api(`/admin/coach/assignments/${a.id}`, 'PATCH', { groupId: picked[a.id] ?? a.groupId }))} className="lift min-h-10 cursor-pointer rounded-full bg-sun px-4 font-extrabold text-ink disabled:opacity-50">Pick a group</button>
        </div>
      ))}
      {data.manual.map((a) => (
        <p key={a.id}><span className="font-bold">{a.title}</span>: {a.problems.length} {a.problems.length === 1 ? 'problem' : 'problems'} can't be checked automatically ({a.problems.slice(0, 3).join(', ')}{a.problems.length > 3 ? '…' : ''}). Members tick them off by logging them.</p>
      ))}
      {act.error && <ErrorText>{act.error}</ErrorText>}
    </section>
  );
}

function ArrivalSwitches({ switches, onSaved }: { switches: Switches; onSaved: () => void }) {
  const act = useAct(onSaved);
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="display text-xl">When a new one arrives</h2>
      {SWITCHES.map(({ key, label }) => (
        <div key={key} className="flex items-center justify-between gap-3"><span className="font-bold">{label}</span><AToggle label={label} on={switches[key]} disabled={act.busy} onChange={(on) => act.run(() => api('/admin/coach/assignments/switches', 'PUT', { ...switches, [key]: on }))} /></div>
      ))}
      {act.error && <ErrorText>{act.error}</ErrorText>}
    </Card>
  );
}

export function CoachAssignments() {
  const { data, error, reload } = useLoad(() => api<CoachAssignments>('/admin/coach/assignments'), []);
  const link = <a href={CPLADDER} target="_blank" rel="noreferrer" className="lift inline-flex min-h-10 items-center rounded-full bg-lime px-4 font-extrabold text-ink">New on CP Ladder ↗</a>;
  return (
    <>
      <PageHeader title="Assignments" line="Your coach sets them on CP Ladder. OOPS.Grind copies them here every morning and handles the reminders." action={link} />
      {error && <ErrorText onRetry={reload}>{error}</ErrorText>}
      {!data && !error && <Skeleton />}
      {data && (
        <div className="flex flex-col gap-4">
          <SyncStrip data={{ ...data.sync, now: data.now }} onSynced={reload} />
          <NeedsALook data={data} onSaved={reload} />
          {!data.assignments.length && (
            <Card className="flex flex-col items-start gap-3"><p className="text-muted">No assignments on CP Ladder yet.</p>{link}</Card>
          )}
          {data.assignments.map((a) => <AssignmentCard key={`${a.id}:${a.groupId}:${a.dueAt}:${a.bonus}`} item={a} groups={data.groups} onSaved={reload} />)}
          <ArrivalSwitches switches={data.switches} onSaved={reload} />
        </div>
      )}
    </>
  );
}

type Progress = {
  id: number;
  title: string;
  group: string;
  dueAt: number | null;
  bonus: number;
  syncedAt: number | null;
  counts: { finished: number; halfway: number; notStarted: number };
  problems: { platform: string; problemId: string; name: string; url: string | null; manual: number; solvedBy: number }[];
  people: { userId: number; name: string; username: string | null; solved: boolean[]; done: number }[];
  stuck: { problemId: string; name: string; solvedBy: number }[];
  nudge: { count: number; preview: { title: string; body: string }; canNudge: boolean; lastNudgeAt: number | null };
};

function ExtendDeadline({ id, dueAt, onDone }: { id: number; dueAt: number | null; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(dueAt === null ? '' : unixToIstDate(dueAt - 1));
  const act = useAct(() => { setOpen(false); onDone(); });
  if (!open) return <AButton variant="secondary" onClick={() => setOpen(true)}>Extend deadline</AButton>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input type="date" aria-label="New deadline" className={`${fieldClass} w-auto`} value={date} onChange={(e) => setDate(e.target.value)} />
      <AButton disabled={act.busy || !date} onClick={() => act.run(() => api(`/admin/coach/assignments/${id}`, 'PATCH', { dueDate: date }))}>Save</AButton>
      <AButton variant="secondary" onClick={() => setOpen(false)}>Cancel</AButton>
      {act.error && <ErrorText>{act.error}</ErrorText>}
    </span>
  );
}

function NudgeButton({ id, nudge, onDone }: { id: number; nudge: Progress['nudge']; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const act = useAct(() => { setOpen(false); onDone(); });
  return (
    <>
      <AButton disabled={!nudge.canNudge} onClick={() => setOpen(true)}>{nudge.count === 0 ? 'Everyone has started' : nudge.canNudge ? `Nudge ${nudge.count} not started` : 'Nudged today'}</AButton>
      {open && (
        <Modal title={`Nudge ${nudge.count} not started`} onClose={() => setOpen(false)}>
          <p className="text-muted">Members who haven't solved anything in this assignment get this push. You can nudge once a day.</p>
          <div className="rounded-2xl bg-card-2 p-4"><p className="font-bold">{nudge.preview.title}</p><p className="text-muted">{nudge.preview.body}</p></div>
          {act.error && <ErrorText>{act.error}</ErrorText>}
          <div className="flex gap-2">
            <AButton disabled={act.busy} onClick={() => act.run(() => api(`/admin/coach/assignments/${id}/nudge`, 'POST'))}>Send nudge</AButton>
            <AButton variant="secondary" onClick={() => setOpen(false)}>Cancel</AButton>
          </div>
        </Modal>
      )}
    </>
  );
}

export function CoachProgress() {
  const { id } = useParams();
  const { data, error, reload } = useLoad(() => api<Progress>(`/admin/coach/assignments/${id}`), [id]);
  if (error) return <><Link to="/admin/coach/assignments" className="font-bold text-lime hover:underline">← Assignments</Link><ErrorText onRetry={reload}>{error}</ErrorText></>;
  if (!data) return <Skeleton />;
  const synced = data.syncedAt ? `, synced ${formatIST(data.syncedAt).split(' · ')[1]}` : '';
  return (
    <>
      <Link to="/admin/coach/assignments" className="font-bold text-lime hover:underline">← Assignments</Link>
      <PageHeader title={data.title} line={`${data.group} · ${data.dueAt === null ? 'no deadline' : `due ${formatIST(data.dueAt - 1).split(' · ')[0]}`} · from CP Ladder${synced}`} action={<div className="flex flex-wrap items-center gap-2"><ExtendDeadline key={data.dueAt} id={data.id} dueAt={data.dueAt} onDone={reload} /><NudgeButton id={data.id} nudge={data.nudge} onDone={reload} /></div>} />
      <div className="grid grid-cols-3 gap-3">
        {([['Finished', data.counts.finished, 'text-lime'], ['Halfway', data.counts.halfway, 'text-sun'], ['Not started', data.counts.notStarted, 'text-pink-text']] as const).map(([label, value, color]) => (
          <Card key={label}><p className="label">{label}</p><p className={`num text-[32px] ${color}`}>{value}</p></Card>
        ))}
      </div>
      {data.stuck.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="display text-lg">The group is stuck on</h2>
          {data.stuck.map((p) => <p key={p.problemId} className="flex justify-between gap-3"><span className="font-bold">{p.name}</span><span className="num text-muted">{p.solvedBy} of {data.people.length} solved</span></p>)}
        </Card>
      )}
      <ATable>
        <table className="w-full text-left">
          <thead>
            <tr className="label border-b border-line">
              <th className="p-3">Member</th>
              {data.problems.map((p, i) => <th key={p.problemId} title={p.name} className="num p-1 text-center">{i + 1}</th>)}
              <th className="p-3 text-right">Done</th>
            </tr>
          </thead>
          <tbody>
            {data.people.map((person) => (
              <tr key={person.userId} className="border-b border-line last:border-0">
                <td className="p-3 font-bold">{person.name}</td>
                {person.solved.map((done, i) => <td key={i} className="p-1 text-center"><span role="img" aria-label={done ? 'Solved' : 'Not solved'} className={`inline-flex size-6 items-center justify-center rounded-md text-xs font-extrabold ${done ? 'bg-lime text-ink' : 'bg-card-2'}`}>{done ? '✓' : ''}</span></td>)}
                <td className="num p-3 text-right">{person.done}/{data.problems.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ATable>
      <p className="text-xs text-muted">Columns are the problems in order; hover a number for its name. A manual problem counts once the member logs it.</p>
    </>
  );
}
