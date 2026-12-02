import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { problemLetter } from 'shared/upsolve';
import { formatIST } from 'shared/time';
import { theme } from '../theme';
import { api, type Upsolve, type UpsolveContest, type UpsolveGoals } from './api';
import { Button, common, ErrorLine, RatingChip, Skeleton } from './ui';

const STATUS = {
  hit: { text: () => 'Goal hit', background: theme.limeTint, color: theme.lime },
  cleared: { text: () => 'Queue cleared', background: theme.card2, color: theme.muted },
  missed: { text: (c: UpsolveContest) => `Goal missed · ${c.solved} of ${c.goal}`, background: theme.pinkTint, color: theme.pinkText },
};

function Chips({ labels, chosen, onPick, label }: { labels: string[]; chosen: number; onPick: (goal: number) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.track}>
      {labels.map((text, i) => (
        <Pressable key={text} accessibilityRole="radio" accessibilityState={{ selected: chosen === i + 1 }} onPress={() => onPick(i + 1)} style={[styles.chip, chosen === i + 1 && styles.chipOn]}>
          <Text style={[styles.chipText, chosen === i + 1 && styles.chipTextOn]}>{text}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function UpsolvesPanel() {
  const [goals, setGoals] = useState<UpsolveGoals | null>(null);
  const [rows, setRows] = useState<Upsolve[]>([]);
  const [sheet, setSheet] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextGoals, nextRows] = await Promise.all([api<UpsolveGoals>('/me/upsolve-goals'), api<Upsolve[]>('/practice/upsolves')]);
      setGoals(nextGoals);
      setRows(nextRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load upsolves.');
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function send(path: string, method: 'PUT' | 'POST', body?: unknown) {
    setError('');
    try {
      await api(path, method, body);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  if (!goals) return error ? <ErrorLine message={error} onRetry={load} /> : <Skeleton rows={3} />;
  const { next, contests, record, defaults } = goals;
  const ids = [...new Set([...contests.map((c) => c.contestId), ...rows.map((r) => r.contestId)])];
  const sections = ids.filter((id) => rows.some((r) => r.contestId === id) || contests.find((c) => c.contestId === id)?.past.length);
  const hits = record.filter((r) => r.hit).length;

  return (
    <>
      <Text style={common.muted}>Set your goal for each contest. Whatever you miss inside it waits here.</Text>
      {error ? <Text style={common.error}>{error}</Text> : null}
      {next ? (
        <View style={[common.card, styles.next]}>
          <Text style={styles.nextLabel}>NEXT CONTEST · {formatIST(next.startAt).toUpperCase()}</Text>
          <Text style={common.heading}>{next.name}</Text>
          <Text style={styles.nextText}>Your {next.type} default is up to {next.labels[next.defaultGoal - 1]}. Change it for this round only; it locks when the contest starts.</Text>
          {next.locked ? (
            <Text style={styles.locked}>Goal: up to {next.labels[(next.goal ?? next.defaultGoal) - 1]} · locked</Text>
          ) : (
            <>
              <Text style={styles.nextLabel}>SOLVE UP TO</Text>
              <Chips labels={next.labels} chosen={next.goal ?? next.defaultGoal} onPick={(goal) => send(`/contests/${next.contestId}/upsolve-goal`, 'PUT', { goal })} label="Goal for this contest" />
            </>
          )}
        </View>
      ) : null}
      {sections.length === 0 ? <Text style={common.muted}>No upsolves. Set a goal for the next contest above.</Text> : null}
      {sections.map((id) => {
        const contest = contests.find((c) => c.contestId === id);
        const items = rows.filter((r) => r.contestId === id);
        const status = contest && STATUS[contest.status];
        return (
          <View key={id} style={common.card}>
            <View style={common.between}>
              <Text style={[common.heading, styles.grow]} numberOfLines={1}>{contest?.name ?? items[0].contestName}</Text>
              {status && contest ? <Text style={[styles.badge, { backgroundColor: status.background, color: status.color }]}>{status.text(contest)}</Text> : null}
            </View>
            {contest ? <Text style={common.small}>Goal: up to {contest.goalLabel} · solved {contest.solved} in the contest</Text> : null}
            {items.map((item) => (
              <Pressable key={item.problemId} accessibilityRole="link" disabled={!item.url} onPress={() => item.url && Linking.openURL(item.url)} style={[styles.item, item.done ? styles.done : null]}>
                <View style={[styles.letter, item.done ? styles.letterDone : null]}><Text style={[styles.letterText, item.done ? styles.chipTextOn : null]}>{item.done ? '✓' : problemLetter(item.problemId)}</Text></View>
                <View style={styles.grow}>
                  <Text style={[common.bold, item.done ? styles.struck : null]} numberOfLines={1}>{item.name ?? item.problemId}</Text>
                  <Text style={common.small}>{item.done ? 'Solved' : item.added ? 'Added by you · not solved yet' : 'Inside your goal · not solved yet'}</Text>
                </View>
                {item.rating ? <RatingChip value={item.rating} /> : null}
                <Text style={common.link}>Open</Text>
              </Pressable>
            ))}
            {contest?.past.map((problem) => (
              <View key={problem.problemId} style={[styles.item, styles.past]}>
                <View style={styles.letter}><Text style={styles.letterText}>{problem.label}</Text></View>
                <View style={styles.grow}>
                  <Text style={common.muted} numberOfLines={1}>{problem.name}</Text>
                  <Text style={common.small}>Past your goal</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => send(`/practice/upsolves/${contest.contestId}/${problem.problemId}/add`, 'POST')} style={styles.add}>
                  <Text style={common.link}>+ Add</Text>
                </Pressable>
              </View>
            ))}
          </View>
        );
      })}
      <Pressable accessibilityRole="button" onPress={() => setSheet(true)} style={styles.hitRow}>
        <View style={styles.grow}>
          <Text style={styles.hitText}>{record.length ? `Goals hit ${hits} of ${record.length}` : 'Goals hit'} · set your defaults ›</Text>
          {goals.suggestion ? <Text style={common.small}>You hit "up to {goals.suggestion.from}" in 3 of your last 4 {goals.suggestion.type} rounds. Ready to try up to {goals.suggestion.to}?</Text> : null}
        </View>
      </Pressable>
      <Modal transparent animationType="slide" onRequestClose={() => setSheet(false)} visible={sheet}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={common.heading}>Your default goals</Text>
            <ScrollView contentContainerStyle={styles.sheetBody}>
              {defaults.map((row) => (
                <View key={row.type} style={styles.defaultRow}>
                  <Text style={common.bold}>{row.label}</Text>
                  <Chips labels={row.options} chosen={row.goal ?? row.suggested} onPick={(goal) => send('/me/upsolve-goals', 'PUT', { type: row.type, goal })} label={`Default goal for ${row.label}`} />
                  {row.goal === null ? <Text style={common.small}>Suggested from your rating</Text> : null}
                </View>
              ))}
            </ScrollView>
            <Button title="Done" onPress={() => setSheet(false)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  next: { backgroundColor: theme.violet, borderColor: theme.violet },
  nextLabel: { color: theme.violetPale, fontFamily: theme.font.bold, fontSize: 11, letterSpacing: 0.8 },
  nextText: { color: theme.violetPale, fontFamily: theme.font.regular, fontSize: 14 },
  locked: { alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: theme.violetDeep, color: theme.text, fontFamily: theme.font.bold },
  track: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: 999, backgroundColor: theme.violetDeep, alignSelf: 'flex-start' },
  chip: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: theme.lime },
  chipText: { color: theme.violetPale, fontFamily: theme.font.monoHeavy, fontSize: 13 },
  chipTextOn: { color: theme.ink },
  grow: { flex: 1 },
  badge: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, fontFamily: theme.font.bold, fontSize: 11 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  done: { opacity: 0.65 },
  past: { paddingHorizontal: 8, borderRadius: 14, borderWidth: 2, borderStyle: 'dashed', borderColor: theme.line },
  add: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, borderWidth: 2, borderColor: theme.limeLine },
  letter: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card2 },
  letterDone: { backgroundColor: theme.lime },
  letterText: { color: theme.text, fontFamily: theme.font.monoHeavy, fontSize: 12 },
  struck: { textDecorationLine: 'line-through' },
  hitRow: { minHeight: 56, justifyContent: 'center', padding: 16, borderRadius: 20, backgroundColor: theme.limeTint },
  hitText: { color: theme.lime, fontFamily: theme.font.bold, fontSize: 15 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { maxHeight: '85%', gap: 12, padding: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: theme.card },
  sheetBody: { gap: 16 },
  defaultRow: { gap: 6 },
});
