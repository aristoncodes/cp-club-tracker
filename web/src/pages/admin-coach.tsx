import { useState } from 'react';
import type { GroupKind } from 'shared/groups';
import { api } from '../api';
import { ErrorText, Skeleton, useLoad } from '../ui';
import { AButton, ATable, Chip, fieldClass, PageHeader, useAct } from './admin-ui';

type Group = { id: number; name: string; kind: GroupKind; updates: string; members: number; handles: string[]; memberIds?: number[] };
type Person = { id: number; name: string };

const KIND = { all: ['Built-in', 'plain'], year: ['Year', 'info'], ladder: ['Ladder', 'admin'], custom: ['Custom', 'ok'] } as const;

function GroupForm({ editing, people, onDone }: { editing: Group | null; people: Person[]; onDone: () => void }) {
  const [name, setName] = useState(editing?.name ?? '');
  const [ids, setIds] = useState<number[]>(editing?.memberIds ?? []);
  const [pasted, setPasted] = useState(editing?.handles.join('\n') ?? '');
  const [search, setSearch] = useState('');
  const act = useAct(onDone);
  const byId = new Map(people.map((p) => [p.id, p]));
  const handles = pasted.split(/[\s,]+/).filter(Boolean);
  const matches = search.trim() ? people.filter((p) => !ids.includes(p.id) && p.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 6) : [];
  const total = ids.length + handles.length;
  const body = { name, memberIds: ids, handles };

  return (
    <aside className="flex w-full flex-col gap-3 rounded-[20px] border border-line bg-card p-5 lg:w-[360px] lg:shrink-0" aria-label="Custom group">
      <p className="font-bold">{editing ? `Edit ${editing.name}` : 'New custom group'}</p>
      <input className={fieldClass} placeholder="Group name" aria-label="Group name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-card-2 py-1 pr-1 pl-3 text-xs font-bold">
            {byId.get(id)?.name ?? id}
            <button aria-label={`Remove ${byId.get(id)?.name ?? id}`} onClick={() => setIds(ids.filter((x) => x !== id))} className="flex size-6 cursor-pointer items-center justify-center text-muted hover:text-text">×</button>
          </span>
        ))}
      </div>
      <input className={fieldClass} placeholder="Add a member" aria-label="Add a member" value={search} onChange={(e) => setSearch(e.target.value)} />
      {matches.map((p) => (
        <button key={p.id} onClick={() => { setIds([...ids, p.id]); setSearch(''); }} className="min-h-9 cursor-pointer rounded-xl px-3 text-left font-semibold hover:bg-card-2">{p.name}</button>
      ))}
      <label className="flex flex-col gap-1">
        <span className="label">Or paste Codeforces handles, one per line</span>
        <textarea className={`${fieldClass} h-24 py-2 font-mono text-sm`} value={pasted} onChange={(e) => setPasted(e.target.value)} />
      </label>
      <p className="text-xs text-muted">Handles that aren't club members count only for the contest designer's "already solved" check.</p>
      {act.error && <ErrorText>{act.error}</ErrorText>}
      <div className="flex gap-2">
        <AButton disabled={act.busy || !name.trim() || total === 0} onClick={() => act.run(() => (editing ? api(`/admin/coach/groups/${editing.id}`, 'PATCH', body) : api('/admin/coach/groups', 'POST', body)))}>
          Save group · {total} {total === 1 ? 'person' : 'people'}
        </AButton>
        {editing && <AButton variant="secondary" onClick={onDone}>Cancel</AButton>}
      </div>
    </aside>
  );
}

export function Groups() {
  const { data, error, reload } = useLoad(() => api<{ groups: Group[]; people: Person[] }>('/admin/coach/groups'), []);
  const [editing, setEditing] = useState<Group | null>(null);
  const [formKey, setFormKey] = useState(0);
  const done = () => { setEditing(null); setFormKey(formKey + 1); reload(); };

  return (
    <>
      <PageHeader title="Groups" line="Who an assignment or contest is for. Year and ladder groups keep themselves up to date." />
      {error && <ErrorText onRetry={reload}>{error}</ErrorText>}
      {!data && !error && <Skeleton />}
      {data && (
        <div className="flex flex-col items-start gap-5 lg:flex-row">
          <div className="w-full min-w-0 flex-1">
            <ATable>
              <table className="w-full text-left">
                <thead>
                  <tr className="label border-b border-line"><th className="p-3">Group</th><th className="p-3">Kind</th><th className="p-3 text-right">Members</th><th className="p-3">Updates</th><th className="p-3" /></tr>
                </thead>
                <tbody>
                  {data.groups.map((group) => (
                    <tr key={group.id} className="border-b border-line last:border-0">
                      <td className="p-3 font-bold">{group.name}</td>
                      <td className="p-3"><Chip tone={KIND[group.kind][1]}>{KIND[group.kind][0]}</Chip></td>
                      <td className="num p-3 text-right">{group.members}{group.handles.length > 0 && <span className="text-muted"> +{group.handles.length}</span>}</td>
                      <td className="p-3 text-muted">{group.updates}</td>
                      <td className="p-3 text-right">{group.kind === 'custom' && <AButton variant="secondary" small onClick={() => { setEditing(group); setFormKey(formKey + 1); }}>Edit</AButton>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ATable>
          </div>
          <GroupForm key={formKey} editing={editing} people={data.people} onDone={done} />
        </div>
      )}
    </>
  );
}
