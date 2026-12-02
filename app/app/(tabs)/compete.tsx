import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { contestResult, type ContestOutcome } from 'shared/reasons';
import { formatIST } from 'shared/time';
import { api, refresh, type Contest } from '../../lib/api';
import { DuelsPanel } from '../../lib/duels-panel';
import { CellMark, common, ErrorLine, ContestRow, SectionTabs, Skeleton } from '../../lib/ui';
import { theme } from '../../theme';

type PastContest = ContestOutcome & { id: number; name: string; url: string; startAt: number; note: string | null; source: string; claimedAt: number | null };
type Virtual = Contest & { endAt: number; startedCount: number };
type Section = 'contests' | 'duels' | 'virtuals';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'contests', label: 'Contests' },
  { id: 'duels', label: 'Duels' },
  { id: 'virtuals', label: 'Virtuals' },
];

export default function Compete() {
  const params = useLocalSearchParams<{ section?: Section }>();
  const [section, setSection] = useState<Section>(params.section ?? 'contests');
  useEffect(() => {
    if (params.section) setSection(params.section);
  }, [params.section]);
  const [upcoming, setUpcoming] = useState<Contest[]>([]);
  const [past, setPast] = useState<PastContest[]>([]);
  const [virtuals, setVirtuals] = useState<Virtual[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    setRefreshing(true);
    try {
      const [next, previous, clubVirtuals] = await Promise.all([api<Contest[]>('/contests/upcoming'), api<PastContest[]>('/contests/past'), api<Virtual[]>('/virtuals')]);
      setVirtuals(clubVirtuals);
      setUpcoming(next);
      setPast(previous);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load contests.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <View style={styles.page}>
      <Text style={common.title}>Compete</Text>
      <SectionTabs tabs={SECTIONS} value={section} onChange={setSection} />
      {section === 'duels' ? <DuelsPanel /> : (
        <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh(load)} tintColor={theme.lime} />}>
          {error ? <ErrorLine message={error} onRetry={() => refresh(load)} /> : null}
          {section === 'contests' ? (
            <>
              <View style={common.card}>
                <Text style={common.heading}>Coming up</Text>
                {upcoming.length === 0 && !refreshing ? <Text style={common.muted}>No contests coming up yet. Check back soon.</Text> : null}
                {upcoming.length === 0 && refreshing ? <Skeleton rows={2} /> : null}
                {upcoming.map((contest) => <ContestRow key={contest.id} contest={contest} />)}
              </View>
              <View style={common.card}>
                <Text style={common.heading}>Past contests</Text>
                {past.length === 0 && !refreshing ? <Text style={common.muted}>Your results show up here after your first contest.</Text> : null}
                {past.length === 0 && refreshing ? <Skeleton rows={2} /> : null}
                {past.map((contest) => (
                  <Pressable key={contest.id} style={styles.row} onPress={() => Linking.openURL(contest.url)}>
                    <CellMark status={contest.status} reasonType={contest.reasonType} />
                    <View style={styles.main}>
                      <Text style={common.bold} numberOfLines={1}>{contest.name}</Text>
                      <Text style={common.small}>{formatIST(contest.startAt).split(' · ')[0]} · {contestResult(contest)}</Text>
                      {contest.note ? <Text style={common.small}>Note from a coordinator: {contest.note}</Text> : null}
                      {contest.claimedAt && !contest.status ? <Text style={common.small}>Waiting for a coordinator</Text> : null}
                    </View>
                    {contest.source === 'other' && !contest.claimedAt && contest.status !== 'present' ? (
                      <Pressable accessibilityRole="button" style={styles.inButton} onPress={() => api(`/contests/${contest.id}/took-part`, 'POST').then(load).catch((err) => setError(err.message))}>
                        <Text style={styles.inText}>I took part</Text>
                      </Pressable>
                    ) : null}
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <View style={common.card}>
              <Text style={common.heading}>Club virtuals</Text>
              {virtuals.length === 0 && !refreshing ? <Text style={common.muted}>No club virtuals yet. Coordinators schedule them here.</Text> : null}
              {virtuals.length === 0 && refreshing ? <Skeleton rows={2} /> : null}
              {virtuals.map((item) => (
                <Pressable key={item.id} accessibilityRole="button" style={styles.row} onPress={() => router.push({ pathname: '/virtual/[id]', params: { id: String(item.id) } })}>
                  <View style={styles.main}>
                    <Text style={common.bold} numberOfLines={1}>{item.name}</Text>
                    <Text style={common.small}>{formatIST(item.startAt)} · {item.goingCount} going · {item.startedCount} took part</Text>
                  </View>
                  {item.endAt > Date.now() / 1000 && item.startAt > Date.now() / 1000 && item.rsvp !== 'yes' ? (
                    <Pressable accessibilityRole="button" style={styles.inButton} onPress={() => api(`/contests/${item.id}/rsvp`, 'POST', { going: true }).then(load).catch((err) => setError(err.message))}>
                      <Text style={styles.inText}>I'm in</Text>
                    </Pressable>
                  ) : null}
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: 56, paddingHorizontal: theme.gutter, gap: 14 },
  scroll: { gap: 14, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  main: { flex: 1 },
  inButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: theme.lime },
  inText: { color: theme.ink, fontFamily: theme.font.bold, fontSize: 13 },
});
