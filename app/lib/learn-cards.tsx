import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { JUDGES } from 'shared/judges';
import { LADDERS, ladderSummary, ratingLabel, type Confidence, type LearnTopics, type TopicProgress, type TopicState } from 'shared/learn';
import { theme } from '../theme';
import { api } from './api';
import { common, ErrorLine, ProgressBar, Skeleton, Toggle } from './ui';

export type LaddersData = { rating: number | null; ladder: number; progress: TopicProgress };
export type TopicProblem = { platform: string; problemId: string; name: string; url: string; estRating: number | null; confidence: Confidence | null; stars: number; solved: number; saved: number };

// Topics, prerequisites and resources are static files on the website; the API passes them through.
export function useLearn() {
  const [content, setContent] = useState<LearnTopics | null>(null);
  const [mine, setMine] = useState<LaddersData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<LearnTopics>('/learn/content/topics').then(setContent).catch((err: Error) => setError(err.message));
    api<LaddersData>('/learn/ladders').then(setMine).catch((err: Error) => setError(err.message));
  }, []);
  useEffect(load, [load]);
  return { content, mine, error, reload: load };
}

const MARKS: Record<TopicState, { mark: string; color: string }> = {
  done: { mark: '✓', color: theme.lime },
  now: { mark: '◐', color: theme.violetSoft },
  todo: { mark: '○', color: theme.muted },
};
export const Mark = ({ state }: { state: TopicState }) => <Text style={[styles.mark, { color: MARKS[state].color }]}>{MARKS[state].mark}</Text>;

export const Stars = ({ n }: { n: number }) => (
  <Text style={{ color: theme.sun }} accessibilityLabel={`${n} of 4 stars`}>{'★'.repeat(n)}<Text style={{ color: theme.card3 }}>{'☆'.repeat(Math.max(0, 4 - n))}</Text></Text>
);

export function LadderCode({ n }: { n: number }) {
  return <Text style={[styles.code, { color: LADDERS[n].colour }]}>{LADDERS[n].code}</Text>;
}

export const openTopic = (id: string) => router.push({ pathname: '/topic/[id]', params: { id } });

// Home card.
export function LadderCard() {
  const { content, mine } = useLearn();
  if (!content || !mine) return null;
  const summary = ladderSummary(content.topics, mine.progress, mine.ladder);
  if (!summary.topics[1]) return null;
  return (
    <View style={common.card}>
      <Text style={common.label}>YOUR LADDER</Text>
      <Pressable accessibilityRole="button" style={common.row} onPress={() => router.push({ pathname: '/learn', params: { ladder: String(mine.ladder) } })}>
        <LadderCode n={mine.ladder} />
        <Text style={common.bold}>{LADDERS[mine.ladder].name}</Text>
      </Pressable>
      <Text style={common.muted}>Must-know topics <Text style={common.mono}>{summary.mustKnow[0]}/{summary.mustKnow[1]}</Text></Text>
      <ProgressBar percent={summary.mustKnow[1] ? (summary.mustKnow[0] / summary.mustKnow[1]) * 100 : 0} />
      {summary.next ? <Pressable accessibilityRole="link" onPress={() => openTopic(summary.next!.id)}><Text style={common.link}>Continue: {summary.next.title} →</Text></Pressable> : null}
    </View>
  );
}

export function ProblemRow({ problem }: { problem: TopicProblem }) {
  const [saved, setSaved] = useState(!!problem.saved);
  const judge = JUDGES[problem.platform as keyof typeof JUDGES];
  const toggle = () =>
    api(`/me/bookmarks/${problem.platform}/${encodeURIComponent(problem.problemId)}`, saved ? 'DELETE' : 'PUT').then(() => setSaved(!saved)).catch(console.warn);
  return (
    <View style={styles.problem}>
      <Pressable accessibilityRole="link" style={[common.row, styles.grow]} onPress={() => Linking.openURL(problem.url)}>
        <Text style={[styles.mark, { color: problem.solved ? theme.lime : theme.muted }]}>{problem.solved ? '✓' : '○'}</Text>
        <View style={styles.grow}>
          <Text style={common.bold} numberOfLines={1}>{problem.name}</Text>
          <Text style={common.small}><Text style={{ color: judge?.colour }}>{judge?.code ?? problem.platform}</Text> · <Stars n={problem.stars} /></Text>
        </View>
        <Text style={styles.rating}>{ratingLabel(problem.estRating, problem.confidence)}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={saved ? 'Remove bookmark' : 'Bookmark'} style={styles.save} onPress={toggle}>
        <Text style={[styles.mark, { color: saved ? theme.lime : theme.muted }]}>{saved ? '★' : '☆'}</Text>
      </Pressable>
    </View>
  );
}

// Practice › Saved.
export function SavedPanel() {
  const [saved, setSaved] = useState<TopicProblem[] | null>(null);
  const [hideSolved, setHideSolved] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api<TopicProblem[]>('/me/bookmarks').then(setSaved).catch((err: Error) => setError(err.message));
  }, []);
  useFocusEffect(load);
  if (!saved) return error ? <ErrorLine message={error} onRetry={load} /> : <Skeleton rows={3} />;
  return (
    <View style={common.card}>
      <Text style={common.muted}>Problems you bookmarked from Learn, to come back to.</Text>
      <View style={common.between}>
        <Text style={common.text}>{saved.length} saved · {saved.filter((p) => p.solved).length} solved</Text>
        <View style={common.row}><Text style={common.bold}>Hide solved</Text><Toggle on={hideSolved} label="Hide solved" onChange={setHideSolved} /></View>
      </View>
      {saved.filter((p) => !hideSolved || !p.solved).map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={p} />)}
      {!saved.length ? <Text style={common.muted}>Nothing saved yet. Bookmark a problem in Learn and it shows up here.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { width: 20, textAlign: 'center', fontFamily: theme.font.bold, fontSize: 15 },
  code: { fontFamily: theme.font.monoBold, fontSize: 14 },
  problem: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  grow: { flex: 1 },
  rating: { color: theme.text, fontFamily: theme.font.monoBold, fontSize: 13 },
  save: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
