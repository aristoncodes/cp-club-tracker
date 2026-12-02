import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LADDERS, ladderSummary, topicState } from 'shared/learn';
import { LadderCode, Mark, openTopic, Stars, useLearn } from '../../lib/learn-cards';
import { MyPlan } from '../../lib/learn-plan';
import { Problems, type Filters } from '../../lib/learn-problems';
import { Button, common, ErrorLine, SectionTabs, Skeleton, Toggle } from '../../lib/ui';
import { theme } from '../../theme';

type Tab = 'ladders' | 'problems' | 'plan';
const TABS: { id: Tab; label: string }[] = [{ id: 'ladders', label: 'Ladders' }, { id: 'problems', label: 'Problems' }, { id: 'plan', label: 'My plan' }];

export default function Learn() {
  const params = useLocalSearchParams<{ ladder?: string; view?: string }>();
  const { content, mine, error, reload } = useLearn();
  const [picked, setPicked] = useState<number | null>(params.ladder ? Number(params.ladder) : null);
  const [view, setView] = useState<Tab>(params.view === 'plan' ? 'plan' : 'ladders');
  const [practise, setPractise] = useState<Partial<Filters> | null>(null);
  const [mustOnly, setMustOnly] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  useEffect(() => {
    if (params.ladder) { setPicked(Number(params.ladder)); setView('ladders'); }
  }, [params.ladder]);
  useEffect(() => {
    if (params.view === 'plan') setView('plan');
  }, [params.view]);

  const ladder = picked ?? mine?.ladder ?? 0;
  const summary = content && mine ? ladderSummary(content.topics, mine.progress, ladder) : null;
  const categories = new Map(content?.categories.map((c) => [c.id, c.title]));
  const topics = content?.topics.filter((t) => t.ladder === ladder && (!mustOnly || t.stars >= 4) && (!hideDone || topicState(mine?.progress[t.id]) !== 'done')) ?? [];

  const header = (
    <>
      <Text style={common.title}>Learn</Text>
      <SectionTabs tabs={TABS} value={view} onChange={(id) => { setPractise(null); setView(id); }} />
    </>
  );
  if (view === 'problems') return <Problems key={JSON.stringify(practise)} content={content} header={header} initial={practise} />;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {header}
      {view === 'plan' ? <MyPlan content={content} mine={mine} onPractise={(filters) => { setPractise(filters); setView('problems'); }} /> : <>
      <Text style={common.muted}>Seven ladders from Newbie to Master. Pick a topic, read, then practise.</Text>
      {error ? <ErrorLine message={error} onRetry={reload} /> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {LADDERS.map((l) => (
          <Pressable key={l.n} accessibilityRole="button" accessibilityState={{ selected: l.n === ladder }} style={[styles.chip, l.n === ladder && styles.chipOn]} onPress={() => setPicked(l.n)}>
            <LadderCode n={l.n} />
            {l.n === mine?.ladder ? <Text style={common.small}>you</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
      {summary ? (
        <View style={common.card}>
          <Text style={common.heading}>{LADDERS[ladder].code} · {LADDERS[ladder].name}</Text>
          {ladder === mine?.ladder ? <Text style={common.muted}>{LADDERS[ladder].target ? `Target rating ${LADDERS[ladder].target} · ` : ''}{mine.rating ? `you're at ${mine.rating}` : 'no Codeforces rating yet'}</Text> : null}
          <View style={common.between}>
            {([['Must-know', summary.mustKnow], ['Topics', summary.topics], ['Essential', summary.essential]] as const).map(([label, [done, total]]) => (
              <View key={label}>
                <Text style={common.label}>{label.toUpperCase()}</Text>
                <Text style={styles.count}>{done}<Text style={common.muted}>/{total}</Text></Text>
              </View>
            ))}
          </View>
          {summary.next ? <Button title={`Continue: ${summary.next.title}`} onPress={() => openTopic(summary.next!.id)} /> : null}
        </View>
      ) : error ? null : <Skeleton rows={1} />}
      <View style={common.between}><Text style={common.bold}>Must-know only</Text><Toggle on={mustOnly} label="Must-know only" onChange={setMustOnly} /></View>
      <View style={common.between}><Text style={common.bold}>Hide done</Text><Toggle on={hideDone} label="Hide done" onChange={setHideDone} /></View>
      {mine ? (
        <View style={common.card}>
          {topics.length ? topics.map((t) => (
            <Pressable key={t.id} accessibilityRole="link" style={styles.topic} onPress={() => openTopic(t.id)}>
              <Mark state={topicState(mine.progress[t.id])} />
              <View style={styles.grow}>
                <Text style={common.bold} numberOfLines={1}>{t.title}</Text>
                <Text style={common.small}>{categories.get(t.category)} · <Stars n={t.stars} /></Text>
              </View>
              <Text style={common.small}>{mine.progress[t.id] ? `${mine.progress[t.id][0]}/${mine.progress[t.id][1]}` : '—'}</Text>
            </Pressable>
          )) : <Text style={common.muted}>Nothing to show with these filters.</Text>}
        </View>
      ) : error ? null : <Skeleton rows={4} />}
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: theme.gutter, paddingTop: 56, gap: 12 },
  chips: { gap: 8 },
  chip: { minHeight: 44, minWidth: 56, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  chipOn: { borderColor: theme.lime },
  count: { color: theme.text, fontFamily: theme.font.monoBold, fontSize: 22 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 },
  grow: { flex: 1 },
});
