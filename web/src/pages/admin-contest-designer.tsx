import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PRESETS, SOLVED_BY } from 'shared/designer';
import type { LearnTopics } from 'shared/learn';
import { api } from '../api';
import { ErrorText, Skeleton, useLoad } from '../ui';
import { AButton, AToggle, ATable, fieldClass, istInputToUnix, PageHeader, Segmented, useAct } from './admin-ui';
import { staticJson } from './learn';

type Choice = { topic: string | null; locked: string | null };
type Slot = { index: string; min: number; max: number; locked: boolean; loosened: boolean; problem: { problemId: string; name: string; rating: number | null; url: string; solvedBy: number } | null };
type Design = { members: number; slots: Slot[] };

export function ContestDesigner() {
  const groups = useLoad(() => api<{ groups: { id: number; name: string; members: number }[] }>('/admin/coach/groups'), []);
  const topics = useLoad(() => staticJson<LearnTopics>('topics'), []);
  const [preset, setPreset] = useState('Div. 2');
  const [groupId, setGroupId] = useState(0);
  const [solvedBy, setSolvedBy] = useState(0);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [design, setDesign] = useState<Design | null>(null);
  const [start, setStart] = useState('');
  const [minutes, setMinutes] = useState(120);
  const [counts, setCounts] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const act = useAct();
  const group = groupId || groups.data?.groups[0]?.id || 0;
  const chosen = design?.slots.filter((s) => s.problem) ?? [];

  const pick = (next: { preset?: string; solvedBy?: number; group?: number; choices?: Choice[] }) => {
    const body = { preset: next.preset ?? preset, groupId: next.group ?? group, solvedBy: next.solvedBy ?? solvedBy, slots: next.choices ?? choices };
    setScheduled(false);
    act.run(async () => setDesign(await api<Design>('/admin/coach/contest-designer/pick', 'POST', body)));
  };
  // A new preset, group or level starts over with nothing locked.
  const restart = (patch: { preset?: string; solvedBy?: number; group?: number }) => {
    if (patch.preset !== undefined) setPreset(patch.preset);
    if (patch.solvedBy !== undefined) setSolvedBy(patch.solvedBy);
    if (patch.group !== undefined) setGroupId(patch.group);
    setChoices([]);
    pick({ ...patch, choices: [] });
  };
  const choiceAt = (i: number): Choice => choices[i] ?? { topic: null, locked: null };
  const change = (i: number, patch: Partial<Choice>) => design && setChoices(design.slots.map((_, k) => (k === i ? { ...choiceAt(k), ...patch } : choiceAt(k))));

  useEffect(() => {
    if (group && !design) pick({ group });
  }, [group]);

  return (
    <>
      <PageHeader title="Contest designer" line="A fair contest for a group in under a minute. Lock what you like, shuffle the rest." />
      {(groups.error || topics.error) && <ErrorText onRetry={() => { groups.reload(); topics.reload(); }}>{groups.error || topics.error}</ErrorText>}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Preset" value={preset} onChange={(id) => restart({ preset: id })} tabs={Object.keys(PRESETS).map((id) => ({ id, label: id }))} />
        <label className="flex items-center gap-2">
          <span className="label">For</span>
          <select className={`${fieldClass} w-auto`} aria-label="For group" value={group} onChange={(e) => restart({ group: Number(e.target.value) })}>
            {groups.data?.groups.map((g) => <option key={g.id} value={g.id}>{g.name} · {g.members}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-2">
          <span className="label">Already solved by</span>
          <Segmented label="Already solved by" value={solvedBy} onChange={(id) => restart({ solvedBy: id })} tabs={SOLVED_BY.map((id) => ({ id, label: id === 0 ? 'Nobody' : `Up to ${id}` }))} />
        </div>
        <AButton variant="secondary" disabled={act.busy} onClick={() => pick({})}>Shuffle unlocked</AButton>
      </div>
      {act.error && <ErrorText>{act.error}</ErrorText>}
      {!design && !act.error && !groups.error && <Skeleton rows={4} />}
      {design && (
        <ATable>
          <table className="w-full text-left">
            <tbody>
              {design.slots.map((slot, i) => (
                <tr key={slot.index} className="border-b border-line last:border-0">
                  <td className="display p-3 text-xl">{slot.index}</td>
                  <td className="num p-3 whitespace-nowrap text-muted">{slot.min === slot.max ? slot.min : `${slot.min}–${slot.max}`}</td>
                  <td className="p-3">
                    <select
                      className={`${fieldClass} h-9 w-44`}
                      aria-label={`Topic for ${slot.index}`}
                      value={choiceAt(i).topic ?? ''}
                      onChange={(e) => {
                        const next = design.slots.map((_, k) => (k === i ? { ...choiceAt(k), topic: e.target.value || null, locked: null } : choiceAt(k)));
                        setChoices(next);
                        pick({ choices: next });
                      }}
                    >
                      <option value="">Any topic</option>
                      {topics.data?.topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                    </select>
                  </td>
                  <td className="p-3">
                    {slot.problem ? <a className="font-bold hover:underline" href={slot.problem.url} target="_blank" rel="noreferrer">{slot.problem.name}</a> : <span className="text-muted">No problem matches</span>}
                    {slot.loosened && <p className="text-xs text-sun">Nothing fit, so this one was solved by {slot.problem!.solvedBy}</p>}
                  </td>
                  <td className="num p-3 text-muted">{slot.problem?.rating}</td>
                  <td className="p-3">
                    {slot.problem && (
                      <button aria-pressed={!!choiceAt(i).locked} onClick={() => change(i, { locked: choiceAt(i).locked ? null : slot.problem!.problemId })} className={`min-h-8 cursor-pointer rounded-full px-3 text-xs font-bold ${choiceAt(i).locked ? 'bg-lime text-ink' : 'border border-line'}`}>
                        {choiceAt(i).locked ? 'Locked' : 'Lock'}
                      </button>
                    )}
                  </td>
                  <td className="num p-3 text-right text-muted">{slot.problem && `✓ ${slot.problem.solvedBy} of ${design.members} solved`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ATable>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="label">Start (IST)</span>
          <input className={fieldClass} type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Minutes</span>
          <input className={`${fieldClass} num w-24`} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(Number(e.target.value.replace(/\D/g, '')))} />
        </label>
        <div className="flex items-center gap-2 pb-2">
          <AToggle on={counts} label="Counts for attendance" onChange={setCounts} />
          <span className="font-bold">Counts for attendance</span>
        </div>
        <AButton
          disabled={act.busy || !start || chosen.length === 0}
          onClick={() => act.run(async () => {
            await api('/admin/coach/contest-designer/schedule', 'POST', { groupId: group, startAt: istInputToUnix(start), minutes, counts, problems: chosen.map((s) => s.problem!.problemId) });
            setScheduled(true);
          })}
        >
          Schedule as club virtual
        </AButton>
      </div>
      {scheduled && <p className="rounded-2xl border border-lime-line bg-lime-tint p-3 font-bold text-lime">Scheduled. It shows in <Link className="underline" to="/compete/virtuals">Compete › Virtuals</Link>.</p>}
    </>
  );
}
