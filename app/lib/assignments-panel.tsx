import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { dueLine, nextProblem, syncedLine } from 'shared/assignments';
import { JUDGES, judgeName } from 'shared/judges';
import { theme } from '../theme';
import { api } from './api';
import { common, ErrorLine, openLink, ProgressBar, RatingChip, Skeleton } from './ui';

export type AssignmentProblem = { platform: string; problemId: string; name: string; url: string | null; rating: number | string | null; manual: boolean; done: boolean; bonusEarned: number };
export type MemberAssignment = { id: number; title: string; group: string; dueAt: number | null; bonus: number; done: number; total: number; finished: number; members: number; problems: AssignmentProblem[] };
export type MemberAssignments = { syncedAt: number | null; home: boolean; open: MemberAssignment[]; past: { id: number; title: string; dueAt: number | null; done: number; total: number }[] };

// The nearest open assignment with problems left, for Home. Null when the coach switched it off or everything is done.
export const upNext = (data: MemberAssignments | null): MemberAssignment | null => (data?.home ? (data.open.find((a) => a.done < a.total) ?? null) : null);

export function UpNextCard({ assignment }: { assignment: MemberAssignment }) {
  const router = useRouter();
  const next = nextProblem(assignment.problems);
  return (
    <Pressable accessibilityRole="button" style={styles.violet} onPress={() => router.push({ pathname: '/practice', params: { section: 'assignments' } })}>
      <Text style={styles.eyebrow}>UP NEXT · FROM YOUR COACH</Text>
      <Text style={styles.title}>{assignment.title}</Text>
      <Text style={styles.line}>{assignment.total} problems{assignment.bonus > 1 ? ` · ${assignment.bonus}× points before the deadline` : ''}</Text>
      <Text style={styles.eyebrow}>{dueLine(assignment.dueAt, Math.floor(Date.now() / 1000))}</Text>
      <View style={common.row}>
        <View style={styles.flex}><ProgressBar percent={(assignment.done / Math.max(1, assignment.total)) * 100} /></View>
        <Text style={styles.count}>{assignment.done}/{assignment.total}</Text>
      </View>
      {next ? <Text style={styles.line} numberOfLines={1}>Next: {next.name} · See all {assignment.total}</Text> : null}
    </Pressable>
  );
}

function ProblemRow({ problem, bonus }: { problem: AssignmentProblem; bonus: number }) {
  const router = useRouter();
  return (
    <View style={styles.row}>
      <View style={[styles.mark, problem.done && styles.markDone]}><Text style={[styles.markText, problem.done && { color: theme.ink }]}>{problem.done ? '✓' : (JUDGES[problem.platform as keyof typeof JUDGES]?.tile ?? '·')}</Text></View>
      <View style={styles.flex}>
        <Text style={[common.bold, problem.done && styles.struck]} numberOfLines={1}>{problem.name}</Text>
        <Text style={common.small}>{judgeName(problem.platform)}</Text>
      </View>
      {typeof problem.rating === 'number' ? <RatingChip value={problem.rating} /> : null}
      {bonus > 1 ? <Text style={[styles.bonus, problem.bonusEarned > 0 && { color: theme.lime }]}>{problem.bonusEarned ? `+${problem.bonusEarned}` : `${bonus}×`}</Text> : null}
      {problem.done ? (
        <Text style={styles.done}>Done</Text>
      ) : problem.manual ? (
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => router.push('/solved')}><Text style={common.bold}>Log it</Text></Pressable>
      ) : problem.url ? (
        <Pressable accessibilityRole="link" style={styles.action} onPress={() => openLink(problem.url!)}><Text style={common.bold}>Solve</Text></Pressable>
      ) : null}
    </View>
  );
}

export function AssignmentsPanel() {
  const [data, setData] = useState<MemberAssignments | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState('');
  useFocusEffect(
    useCallback(() => {
      api<MemberAssignments>('/practice/assignments').then(setData).catch((err: Error) => setError(err.message));
    }, []),
  );
  if (error) return <ErrorLine message={error} />;
  if (!data) return <Skeleton rows={3} />;
  const now = Math.floor(Date.now() / 1000);
  const current = data.open.find((a) => a.id === picked) ?? data.open[0];
  const others = data.open.filter((a) => a !== current);
  if (!current && !data.past.length) return <View style={common.card}><Text style={common.muted}>No assignments right now. Your coach adds them on CP Ladder.</Text></View>;
  return (
    <>
      {current ? (
        <>
          <View style={styles.violet}>
            <Text style={styles.eyebrow}>{dueLine(current.dueAt, now)}</Text>
            <Text style={styles.line}>From your coach on CP Ladder · for {current.group}</Text>
            <Text style={styles.title}>{current.title}</Text>
            <View style={common.row}>
              <View style={styles.flex}><ProgressBar percent={(current.done / Math.max(1, current.total)) * 100} /></View>
              <Text style={styles.count}>{current.done}/{current.total}</Text>
            </View>
            {current.bonus > 1 ? <Text style={styles.line}>{current.bonus}× points before the deadline</Text> : null}
            <Text style={styles.line}>{current.finished} of {current.members} members finished</Text>
            <Text style={styles.line}>{syncedLine(data.syncedAt, now)}</Text>
          </View>
          <View style={common.card}>
            {current.problems.map((p) => <ProblemRow key={`${p.platform}:${p.problemId}`} problem={p} bonus={current.bonus} />)}
            {!current.problems.length ? <Text style={common.muted}>No problems in this assignment yet.</Text> : null}
          </View>
        </>
      ) : (
        <View style={common.card}><Text style={common.muted}>No assignments right now. Your coach adds them on CP Ladder.</Text></View>
      )}
      {others.length ? (
        <View style={common.card}>
          <Text style={common.heading}>Also due</Text>
          {others.map((a) => (
            <Pressable key={a.id} accessibilityRole="button" style={styles.other} onPress={() => setPicked(a.id)}>
              <Text style={common.bold}>{a.title}</Text>
              <Text style={common.small}>{dueLine(a.dueAt, now)} · {a.done}/{a.total}</Text>
              <ProgressBar percent={(a.done / Math.max(1, a.total)) * 100} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {data.past.length ? (
        <View style={common.card}>
          <Text style={common.heading}>Past assignments</Text>
          {data.past.map((a) => (
            <View key={a.id} style={common.between}>
              <Text style={[common.text, styles.flex]} numberOfLines={1}>{a.title}</Text>
              <Text style={[styles.pastCount, { color: a.done >= a.total ? theme.lime : theme.sun }]}>{a.done >= a.total ? '✓ ' : ''}{a.done}/{a.total}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  violet: { gap: 8, padding: 18, borderRadius: 22, backgroundColor: theme.violet },
  eyebrow: { color: theme.violetPale, fontFamily: theme.font.bold, fontSize: 11, letterSpacing: 0.8 },
  title: { color: theme.white, fontFamily: theme.font.display, fontSize: 24, letterSpacing: -0.5 },
  line: { color: theme.violetPale, fontFamily: theme.font.regular, fontSize: 13 },
  count: { color: theme.white, fontFamily: theme.font.monoBold, fontSize: 14 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  mark: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card2 },
  markDone: { backgroundColor: theme.lime },
  markText: { color: theme.muted, fontFamily: theme.font.monoHeavy, fontSize: 12 },
  struck: { color: theme.muted, textDecorationLine: 'line-through' },
  bonus: { color: theme.muted, fontFamily: theme.font.monoBold, fontSize: 13 },
  done: { color: theme.lime, fontFamily: theme.font.bold, fontSize: 14 },
  action: { minHeight: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 2, borderColor: theme.line },
  other: { gap: 6, paddingVertical: 6 },
  pastCount: { fontFamily: theme.font.monoBold, fontSize: 14 },
});
