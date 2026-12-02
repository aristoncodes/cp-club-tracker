import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LADDERS, topicState, type Resource } from 'shared/learn';
import { DAY_NAMES } from 'shared/plan';
import { api } from '../../lib/api';
import { Mark, openTopic, ProblemRow, Stars, useLearn, type TopicProblem } from '../../lib/learn-cards';
import { Avatar, common, ErrorLine, ScreenHeader, Skeleton } from '../../lib/ui';
import { theme } from '../../theme';

type TopicData = { assignment: { id: number; title: string } | null; problems: TopicProblem[]; finishers: { count: number; people: { id: number; name: string; username: string | null }[] } };

const SHOWN = 30;
const tag = (r: Resource) => (r.kind === 'book' ? 'Book' : r.stars >= 4 ? 'Start here' : r.kind[0].toUpperCase() + r.kind.slice(1));

export default function Topic() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { content, mine, error } = useLearn();
  const [resources, setResources] = useState<Resource[]>([]);
  const [data, setData] = useState<TopicData | null>(null);
  const [shown, setShown] = useState(SHOWN);
  const [failed, setFailed] = useState('');
  const [planned, setPlanned] = useState('');

  useEffect(() => {
    api<Record<string, Resource[]>>('/learn/content/resources').then((all) => setResources(all[id] ?? [])).catch((err: Error) => setFailed(err.message));
    api<TopicData>(`/learn/topic/${id}`).then(setData).catch((err: Error) => setFailed(err.message));
  }, [id]);

  const addToPlan = () => api<{ day: number }>('/learn/plan/topic', 'POST', { topicId: id }).then(({ day }) => setPlanned(`Added to ${DAY_NAMES[day]}.`)).catch((err: Error) => setPlanned(err.message));

  const topic = content?.topics.find((t) => t.id === id);
  const needs = topic ? content!.topics.filter((t) => topic.needs.includes(t.id)) : [];
  const unlocks = topic ? content!.topics.filter((t) => t.needs.includes(topic.id)) : [];
  const links = (list: typeof needs) => list.map((t) => (
    <Pressable key={t.id} accessibilityRole="link" style={common.row} onPress={() => openTopic(t.id)}>
      <Mark state={topicState(mine?.progress[t.id])} />
      <Text style={common.text}>{t.title}</Text>
    </Pressable>
  ));

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <ScreenHeader title="Topic" centred />
      {error || failed ? <ErrorLine message={error || failed} /> : null}
      {topic ? (
        <>
          <Text style={common.title}>{topic.title}</Text>
          <Text style={common.muted}><Stars n={topic.stars} />{topic.stars >= 4 ? ' Must-know' : ''} · {LADDERS[topic.ladder].code} · learn at {topic.minRating || LADDERS[topic.ladder].target || 'any rating'}</Text>
          {data?.assignment ? <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/practice', params: { section: 'assignments' } })}><Text style={common.link}>In your coach's assignment</Text></Pressable> : null}
          <View style={common.card}>
            <Text style={common.heading}>1 · Read</Text>
            {resources.length ? resources.map((r) => (
              <Pressable key={r.url} accessibilityRole="link" style={styles.resource} onPress={() => Linking.openURL(r.url)}>
                <View style={styles.grow}>
                  <Text style={common.bold} numberOfLines={2}>{r.title}</Text>
                  <Text style={common.small}>{r.source}{r.note ? ` · ${r.note}` : ''}</Text>
                </View>
                <Text style={styles.tag}>{tag(r)}</Text>
              </Pressable>
            )) : <Text style={common.muted}>No reading listed for this topic.</Text>}
          </View>
          <View style={common.card}>
            <Text style={common.heading}>2 · Practise</Text>
            {data?.problems.slice(0, shown).map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={p} />)}
            {data && !data.problems.length ? <Text style={common.muted}>No problems for this topic yet.</Text> : null}
            {data && data.problems.length > shown ? <Pressable accessibilityRole="button" onPress={() => setShown(shown + SHOWN)}><Text style={common.link}>Show {SHOWN} more</Text></Pressable> : null}
            <Text style={common.small}>1900 = official · ~1700 = estimated</Text>
          </View>
          <View style={common.card}>
            <Text style={common.label}>LEARN FIRST</Text>
            {needs.length ? links(needs) : <Text style={common.muted}>Nothing. Start here.</Text>}
            <Text style={common.label}>UNLOCKS NEXT</Text>
            {unlocks.length ? links(unlocks) : <Text style={common.muted}>Nothing further.</Text>}
            <Pressable accessibilityRole="button" hitSlop={8} onPress={addToPlan}><Text style={common.link}>Add to my plan →</Text></Pressable>
            {planned ? (
              <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/learn', params: { view: 'plan' } })}><Text style={common.small}>{planned}{planned.startsWith('Added') ? ' See my plan' : ''}</Text></Pressable>
            ) : null}
          </View>
          {data ? (
            <View style={common.card}>
              <Text style={common.label}>IN THE CLUB</Text>
              {data.finishers.count ? (
                <>
                  <View style={common.row}>{data.finishers.people.map((p) => <Avatar key={p.id} userId={p.id} name={p.name} size={32} />)}</View>
                  <Text style={common.muted}>{data.finishers.count} {data.finishers.count === 1 ? 'member has' : 'members have'} finished this topic</Text>
                </>
              ) : <Text style={common.muted}>Nobody has finished this yet. Be the first.</Text>}
            </View>
          ) : null}
        </>
      ) : null}
      {!content && !error && !failed ? <Skeleton rows={4} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: theme.gutter, paddingTop: 48, gap: 12 },
  resource: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 },
  grow: { flex: 1 },
  tag: { color: theme.violetSoft, fontFamily: theme.font.bold, fontSize: 11 },
});
