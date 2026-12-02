import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { JUDGES, judgeName, type Found } from 'shared/judges';
import { formatIST, istDate } from 'shared/time';
import { theme } from '../theme';
import { api, type Me } from '../lib/api';
import { LogSheet, type LoggedRow } from '../lib/log-sheet';
import { common, ErrorLine, openLink, RatingChip, ScreenHeader, Skeleton } from '../lib/ui';

type Row = LoggedRow & { code: string | null; points: number; found: Found };
type Solved = { own: boolean; counts: Record<string, number>; total: number; page: number; pageSize: number; rows: Row[] };

const CHIPS = ['cf', 'cc', 'leetcode', 'cses', 'spoj', 'atcoder', 'vjudge', 'uva', 'logged'];
const chipLabel = (id: string) => (id === 'logged' ? 'Logged' : judgeName(id));

export default function SolvedScreen() {
  const { user } = useLocalSearchParams<{ user?: string }>();
  const [id, setId] = useState<string | null>(user ?? null);
  const [filter, setFilter] = useState({ platform: '', q: '' });
  const [pages, setPages] = useState<Solved[]>([]);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState<Row | 'new' | null>(null);

  // Loads page 1 for the filter, or the next page appended to what is shown.
  const load = useCallback(
    (page: number) => {
      const who = id ?? api<Me>('/me').then((me) => String(me.user.id));
      Promise.resolve(who)
        .then((resolved) => {
          setId(resolved);
          const search = new URLSearchParams({ ...(filter.platform && { platform: filter.platform }), ...(filter.q && { q: filter.q }), page: String(page) });
          return api<Solved>(`/users/${resolved}/solved?${search}`);
        })
        .then((data) => { setError(''); setPages((current) => (page === 1 ? [data] : [...current, data])); })
        .catch((err: Error) => setError(err.message));
    },
    [id, filter],
  );
  useFocusEffect(useCallback(() => load(1), [load]));

  const first = pages[0];
  const rows = pages.flatMap((p) => p.rows);
  const last = pages[pages.length - 1];
  const judges = first ? Object.keys(first.counts).filter((k) => k !== 'all' && k !== 'logged' && k in JUDGES).length : 0;
  const today = istDate(Date.now() / 1000);
  const yesterday = istDate(Date.now() / 1000 - 86400);
  const day = (ts: number) => (istDate(ts) === today ? 'Today' : istDate(ts) === yesterday ? 'Yesterday' : istDate(ts));
  const manage = (row: Row) =>
    Alert.alert(row.name, undefined, [
      { text: 'Edit', onPress: () => setSheet(row) },
      { text: 'Delete', style: 'destructive', onPress: () => Alert.alert('Remove from your record?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => api(`/me/logged/${row.loggedId}`, 'DELETE').then(() => load(1)).catch((err: Error) => setError(err.message)) }]) },
      { text: 'Cancel', style: 'cancel' },
    ]);

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <ScreenHeader
        title="Problems solved"
        right={first?.own ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Log a problem" hitSlop={8} onPress={() => setSheet('new')}>
            <Feather name="plus" size={24} color={theme.lime} />
          </Pressable>
        ) : undefined}
      />
      {error ? <ErrorLine message={error} onRetry={() => load(1)} /> : null}
      {first ? <Text style={common.muted}>{first.counts.all} problems across {judges} {judges === 1 ? 'judge' : 'judges'}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {['', ...CHIPS].map((platform) => (
          <Pressable key={platform} accessibilityRole="button" accessibilityState={{ selected: filter.platform === platform }} onPress={() => setFilter({ ...filter, platform })} style={[styles.chip, filter.platform === platform && styles.chipOn]}>
            <Text style={[styles.chipText, filter.platform === platform && styles.chipTextOn]}>{platform ? chipLabel(platform) : 'All'} {first ? (first.counts[platform || 'all'] ?? 0) : ''}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <TextInput style={common.input} value={filter.q} onChangeText={(q) => setFilter({ ...filter, q })} placeholder="Search by name or code" placeholderTextColor={theme.faint} autoCapitalize="none" autoCorrect={false} />
      {!first && !error ? <Skeleton rows={5} /> : null}
      {first && rows.length === 0 ? <Text style={common.muted}>{first.counts.all ? 'No problems match.' : first.own ? 'Nothing here yet. Link a handle in Settings, or log a problem.' : 'Nothing here yet.'}</Text> : null}
      {rows.map((row, index) => (
        <View key={`${row.judge}-${row.code}-${row.loggedId ?? ''}-${row.name}`}>
          {index === 0 || day(rows[index - 1].solvedAt) !== day(row.solvedAt) ? <Text style={styles.day}>{day(row.solvedAt)}</Text> : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => (first.own && row.loggedId ? manage(row) : row.url && openLink(row.url))}
            style={styles.row}
          >
            <View style={[styles.tile, { backgroundColor: JUDGES[row.judge as keyof typeof JUDGES]?.colour ?? theme.card2 }]}>
              <Text style={styles.tileText}>{JUDGES[row.judge as keyof typeof JUDGES]?.tile ?? judgeName(row.judge).slice(0, 2).toUpperCase()}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={common.bold} numberOfLines={1}>{row.name}</Text>
              <Text style={common.small} numberOfLines={1}>{[row.code, row.found === 'logged' ? null : formatIST(row.solvedAt).split(' · ')[1], row.points ? `+${row.points}` : '0'].filter(Boolean).join(' · ')}</Text>
            </View>
            {row.rating ? <RatingChip value={row.rating} estimated={row.estimated} /> : null}
          </Pressable>
        </View>
      ))}
      {last && last.page * last.pageSize < last.total ? (
        <Pressable accessibilityRole="button" onPress={() => load(last.page + 1)} style={styles.more}><Text style={common.link}>Show more</Text></Pressable>
      ) : null}
      {sheet ? <LogSheet row={sheet === 'new' ? null : sheet} onClose={() => setSheet(null)} onSaved={() => (setSheet(null), load(1))} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: theme.gutter, paddingTop: 48, gap: 12 },
  flex: { flex: 1 },
  chips: { gap: 6 },
  chip: { minHeight: 40, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: theme.card2 },
  chipOn: { backgroundColor: theme.lime },
  chipText: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 13 },
  chipTextOn: { color: theme.ink },
  day: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 12, marginTop: 8, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 },
  tile: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tileText: { color: theme.ink, fontFamily: theme.font.monoHeavy, fontSize: 12 },
  more: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
});
