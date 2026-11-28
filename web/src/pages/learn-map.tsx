import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LADDERS, topicState, type LearnTopic } from 'shared/learn';
import { Card, ErrorText } from '../ui';
import { LadderCode, Mark, useLearn } from './learn';

const LEGEND = [['✓', 'Done', 'text-lime'], ['◐', 'In progress', 'text-violet-soft'], ['○', 'Not started', 'text-muted']] as const;

export function LearnMap() {
  const { content, mine, error } = useLearn();
  const [params] = useSearchParams();
  const [selectedId, setSelectedId] = useState(params.get('topic') ?? '');
  const [category, setCategory] = useState('');
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!content || !mine) return null;
  const byId = new Map(content.topics.map((t) => [t.id, t]));
  const selected = byId.get(selectedId);
  const needs = selected?.needs.map((id) => byId.get(id)!) ?? [];
  const leadsTo = selected ? content.topics.filter((t) => t.needs.includes(selected.id)) : [];
  const chip = (id: string, label: string) => (
    <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)} className={`min-h-11 cursor-pointer rounded-full border px-4 font-bold ${category === id ? 'border-lime bg-lime text-ink' : 'border-line bg-card text-muted hover:text-text'}`}>{label}</button>
  );
  const list = (topics: LearnTopic[]) => topics.map((t) => (
    <button key={t.id} onClick={() => setSelectedId(t.id)} className="flex w-full cursor-pointer items-center gap-2 py-1 text-left hover:text-lime"><Mark state={topicState(mine.progress[t.id])} /><span className="truncate">{t.title}</span></button>
  ));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">Which topic needs which. Left to right is the order to learn them.</p>
      <div className="flex flex-wrap gap-2">{chip('', 'All')}{content.categories.map((c) => chip(c.id, c.title))}</div>
      <div className="flex flex-wrap gap-4 text-sm text-muted">
        {LEGEND.map(([mark, label, color]) => <span key={label}><span className={`font-bold ${color}`}>{mark}</span> {label}</span>)}
        <span><span className="font-bold text-lime">▣</span> Selected</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <div className="flex gap-3 overflow-x-auto pb-2">
          {LADDERS.map((ladder) => (
            <div key={ladder.n} className="flex w-56 shrink-0 flex-col gap-2">
              <div className="rounded-2xl border border-line bg-card px-3 py-2" style={{ borderTopColor: ladder.colour, borderTopWidth: 3 }}><LadderCode n={ladder.n} /> <span className="text-xs text-muted">{ladder.name}</span></div>
              {content.topics.filter((t) => t.ladder === ladder.n && (!category || t.category === category)).map((t) => (
                <button key={t.id} aria-pressed={t.id === selectedId} onClick={() => setSelectedId(t.id)} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border bg-card px-3 text-left ${t.id === selectedId ? 'border-lime' : 'border-line'}`}>
                  <Mark state={topicState(mine.progress[t.id])} />
                  <span className="truncate text-sm font-bold">{t.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
        <Card className="flex h-fit flex-col gap-3">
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
