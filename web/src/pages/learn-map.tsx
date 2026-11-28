import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LADDERS, topicState, type LearnTopic } from 'shared/learn';
import { Card, ErrorText } from '../ui';
import { Mark, Stars, useLearn } from './learn';

const LEGEND = [['✓', 'Done', 'text-lime'], ['◐', 'In progress', 'text-violet-soft'], ['○', 'Not started', 'text-muted']] as const;

export function LearnMap() {
  const { content, mine, error } = useLearn();
  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState(params.get('topic') ?? '');
  const [category, setCategory] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!content || !mine) return null;
  const byId = new Map(content.topics.map((t) => [t.id, t]));
  const selected = byId.get(selectedId);
  const ladder = picked ?? selected?.ladder ?? mine.ladder ?? 0;
  const needs = selected?.needs.map((id) => byId.get(id)!) ?? [];
  const leadsTo = selected ? content.topics.filter((t) => t.needs.includes(selected.id)) : [];
  const related = new Set([...needs, ...leadsTo].map((t) => t.id));
  const chip = (id: string, label: string) => (
    <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)} className={`min-h-8 cursor-pointer rounded-full border px-3 text-sm font-bold ${category === id ? 'border-lime bg-lime text-ink' : 'border-line bg-card text-muted hover:text-text'}`}>{label}</button>
  );
  const list = (topics: LearnTopic[]) => topics.map((t) => (
    <button key={t.id} onClick={() => { setSelectedId(t.id); setPicked(t.ladder); }} className="flex w-full cursor-pointer items-start gap-2 py-1 text-left hover:text-lime"><Mark state={topicState(mine.progress[t.id])} /><span>{t.title}</span></button>
  ));
  const inLadder = content.topics.filter((t) => t.ladder === ladder && (!category || t.category === category)).sort((a, b) => a.seq - b.seq);
  const groups = content.categories.map((c) => ({ ...c, topics: inLadder.filter((t) => t.category === c.id) })).filter((g) => g.topics.length);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Which topic needs which. Pick a ladder; topics run in the order to learn them.</p>
      <div className="flex max-w-full gap-1 self-start overflow-x-auto rounded-full border border-line bg-card p-1">
        {LADDERS.map((l) => (
          <button key={l.n} aria-pressed={l.n === ladder} onClick={() => setPicked(l.n)} className={`flex min-h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full px-3 text-sm font-bold ${l.n === ladder ? 'bg-card-2 text-text' : 'text-muted hover:text-text'}`} style={l.n === ladder ? { boxShadow: `inset 0 -3px 0 ${l.colour}` } : undefined}>
            <span className="handle" style={{ color: l.colour }}>{l.code}</span><span className="hidden sm:inline">{l.name}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">{chip('', 'All')}{content.categories.map((c) => chip(c.id, c.title))}</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {LEGEND.map(([mark, label, color]) => <span key={label}><span className={`font-bold ${color}`}>{mark}</span> {label}</span>)}
        <span><span className="font-bold text-lime">▣</span> Selected</span>
        <span><span className="font-bold text-violet-soft">▢</span> Needs / leads to</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <p className="text-sm text-muted">{LADDERS[ladder].code} {LADDERS[ladder].name}</p>
          {groups.map((g) => (
            <section key={g.id} className="flex flex-col gap-2">
              <h2 className="label">{g.title}</h2>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {g.topics.map((t) => (
                  <button key={t.id} aria-pressed={t.id === selectedId} onClick={() => setSelectedId(t.id)} className={`flex min-h-12 cursor-pointer items-start gap-2 rounded-2xl border bg-card px-3 py-2 text-left ${t.id === selectedId ? 'border-lime' : related.has(t.id) ? 'border-violet-soft' : 'border-line'}`}>
                    <Mark state={topicState(mine.progress[t.id])} />
                    <span className="min-w-0 flex-1 text-sm font-bold">{t.title}</span>
                    <span className="shrink-0 text-xs"><Stars n={t.stars} /></span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {!groups.length && <p className="text-muted">No topics here for this category.</p>}
        </div>
        <Card className="flex h-fit flex-col gap-3 lg:sticky lg:top-4">
          {selected ? (
            <>
              <h2 className="text-lg font-bold">{selected.title}</h2>
              <div><p className="label">Needs</p>{needs.length ? list(needs) : <p className="text-muted">Nothing. Start here.</p>}</div>
              <div><p className="label">Leads to</p>{leadsTo.length ? list(leadsTo) : <p className="text-muted">Nothing further.</p>}</div>
              <Link to={`/learn/topic/${selected.id}`} className="font-bold text-lime">Open topic →</Link>
            </>
          ) : <p className="text-muted">Select a topic to see what it needs and what it leads to.</p>}
        </Card>
      </div>
    </div>
  );
}
