import { useState } from 'react';
import { formatIST } from 'shared/time';
import { api } from '../api';
import { Card, ErrorText, useLoad } from '../ui';
import { AButton, AToggle, fieldClass, PageHeader, unixToIstDate, useAct } from './admin-ui';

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
        <label className="flex flex-col gap-1"><span className="label">Bonus</span><input type="number" min={0} className={`${fieldClass} w-24`} value={bonus} onChange={(e) => setBonus(Number(e.target.value))} /></label>
        <AButton disabled={act.busy || !changed || !Number.isInteger(bonus) || bonus < 0} onClick={() => act.run(() => api(`/admin/coach/assignments/${item.id}`, 'PATCH', { groupId, dueDate: due || null, bonus }))}>Save</AButton>
      </div>
      {act.error && <ErrorText>{act.error}</ErrorText>}
      <div className="flex items-center justify-between gap-3">
        <p className="num text-sm"><span className="text-lime">{item.finished}</span> of {item.members} finished</p>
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
      {error && <ErrorText>{error}</ErrorText>}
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
