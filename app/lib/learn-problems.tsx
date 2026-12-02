import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { JUDGES } from 'shared/judges';
import { LADDERS, type LearnTopics } from 'shared/learn';
import { theme } from '../theme';
import { api } from './api';
import { Stars, type TopicProblem } from './learn-cards';
import { Pill, RatingChip, SelectPill, Skeleton, Toggle, common } from './ui';

type Item = TopicProblem & { topics: string[]; essential: number; assignment: number; club: number };
type Page = { total: number; pageSize: number; items: Item[] };
type Picks = { ladder: number; min: number; max: number; essentialsLeft: number; inAssignment: number };
export type Filters = { q: string; ladder: string; min: string; max: string; topic: string; status: string; source: string; stars: string; essential: string; assignment: string; nobody: string; sort: string; seed: string };

const START: Filters = { q: '', ladder: '', min: '', max: '', topic: '', status: 'all', source: '', stars: '', essential: '', assignment: '', nobody: '', sort: 'foryou', seed: '' };
const RANGES = Array.from({ length: 11 }, (_, i) => `${800 + i * 200}-${1000 + i * 200}`);
const SOURCES = ['cf', 'atcoder', 'cc', 'leetcode', 'cses', 'spoj', 'uva', 'usaco'] as const;
const SORTS: [string, string][] = [['foryou', 'For you'], ['importance', 'Most important'], ['rating', 'Rating low→high'], ['ratingdesc', 'Rating high→low'], ['club', 'Most solved in club'], ['newest', 'Newest'], ['shuffle', 'Shuffle']];
// A quick pick only sets filters; the club favourites are the problems with the most club solves (one ORDER BY).
const picked = (id: string, p: Picks): Partial<Filters> => ({
  foryou: { ladder: String(p.ladder), min: String(p.min), max: String(p.max), status: 'unsolved', sort: 'foryou' },
  essentials: { ladder: String(p.ladder), essential: '1', status: 'unsolved', sort: 'foryou' },
  assignment: { assignment: '1', sort: 'foryou' },
  favourites: { sort: 'club' },
  nobody: { nobody: '1', sort: 'importance' },
})[id] ?? {};

// `header` (title and tabs) scrolls with the list; `initial` is the filter set My plan's "Practise →" opens with.
export function Problems({ content, header, initial }: { content: LearnTopics | null; header: ReactNode; initial: Partial<Filters> | null }) {
  const [picks, setPicks] = useState<Picks | null>(null);
  const [picksFailed, setPicksFailed] = useState(false);
  const [filters, setFilters] = useState<Filters | null>(initial ? { ...START, ...initial } : null);
  const [pick, setPick] = useState(initial ? '' : 'foryou');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [hideRatings, setHideRatings] = useState(false);
  const [flipped, setFlipped] = useState<Record<string, number>>({});
  const request = useRef(0);
  const loading = useRef(false);
  const f = filters ?? START;
  const titles = new Map(content?.topics.map((t) => [t.id, t.title]));
  const set = (patch: Partial<Filters>) => { setFilters({ ...f, ...patch }); setPick(''); };

  const load = (page: number, now: Filters) => {
    const current = ++request.current;
    loading.current = true;
    const params = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(now)) if (value && !(key === 'status' && value === 'all')) params.set(key, value);
    return api<Page>(`/learn/problems?${params}`)
      .then((result) => {
        if (current !== request.current) return;
        setItems((list) => (page === 0 ? result.items : [...list, ...result.items]));
        setTotal(result.total);
        setError('');
      })
      .catch((err: Error) => current === request.current && setError(err.message))
      .finally(() => { if (current === request.current) loading.current = false; });
  };
  useEffect(() => {
    api<Picks>('/learn/picks').then(setPicks).catch(() => setPicksFailed(true));
  }, []);
  // The For you pick waits for the member's range.
  useEffect(() => {
    if (picks && !filters) setFilters({ ...START, ...picked('foryou', picks) });
    else if (picksFailed && !filters) setFilters(START);
  }, [picks, picksFailed]);
  // Typing waits a moment so each keystroke isn't a query.
  useEffect(() => {
    if (!filters) return;
    const timer = setTimeout(() => load(0, filters), filters.q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [filters]);

  const quick = (id: string, label: string, count?: number) => (
    <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: pick === id }} style={[styles.quick, pick === id && styles.quickOn]} onPress={() => picks && (setFilters({ ...START, ...picked(id, picks) }), setPick(id))}>
      <Text style={[styles.quickText, pick === id && { color: theme.ink }]}>{label}{count !== undefined ? ` ${count}` : ''}</Text>
    </Pressable>
  );
  const range = f.min || f.max ? `${f.min || 800}-${f.max || 3000}` : '';
  const ratingOptions: [string, string][] = (range && !RANGES.includes(range) ? [range, ...RANGES] : RANGES).map((r) => [r, r.replace('-', '–')]);
  const filtered = f.q || f.ladder || range || f.topic || f.status !== 'all' || f.source || f.stars || f.essential || f.assignment || f.nobody;
  const saved = (p: Item) => flipped[`${p.platform}:${p.problemId}`] ?? p.saved;
  const save = (p: Item) => {
    const now = saved(p);
    api(`/me/bookmarks/${p.platform}/${encodeURIComponent(p.problemId)}`, now ? 'DELETE' : 'PUT').then(() => setFlipped((m) => ({ ...m, [`${p.platform}:${p.problemId}`]: now ? 0 : 1 }))).catch(console.warn);
  };

  const top = (
    <View style={styles.top}>
      {header}
      <Text style={common.muted}>Every problem on one Codeforces-style rating scale.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.wrap}>
        {quick('foryou', picks ? `For you ${picks.min}–${picks.max}` : 'For you')}
        {quick('essentials', 'Essentials left', picks?.essentialsLeft)}
        {quick('assignment', 'In my assignment', picks?.inAssignment)}
        {quick('favourites', 'Club favourites')}
        {quick('nobody', 'Not tried by anyone')}
      </ScrollView>
      <TextInput accessibilityLabel="Search problems" placeholder="Search name, ID or topic" placeholderTextColor={theme.faint} value={f.q} onChangeText={(q) => set({ q })} autoCapitalize="none" autoCorrect={false} style={common.input} />
      <View style={[styles.wrap, styles.wrapLines]}>
        <SelectPill label="Ladder" value={f.ladder} empty="" options={LADDERS.map((l) => [String(l.n), l.code])} onChange={(ladder) => set({ ladder })} />
        <SelectPill label="Rating" value={range} empty="" options={ratingOptions} onChange={(r) => { const [min, max] = r.split('-'); set({ min: min ?? '', max: max ?? '' }); }} />
        <SelectPill label="Topic" value={f.topic} empty="" options={(content?.topics ?? []).map((t) => [t.id, t.title])} onChange={(topic) => set({ topic })} />
        <SelectPill label="Status" value={f.status} empty="all" options={[['unsolved', 'Unsolved'], ['solved', 'Solved']]} onChange={(status) => set({ status })} />
        <SelectPill label="Judge" value={f.source} empty="" options={SOURCES.map((s) => [s, JUDGES[s].name])} onChange={(source) => set({ source })} />
        <SelectPill label="Stars" value={f.stars} empty="" options={[1, 2, 3, 4].map((n) => [String(n), '★'.repeat(n)])} onChange={(stars) => set({ stars })} />
      </View>
      <View style={common.between}>
        <Text style={common.muted}><Text style={styles.count}>{total}</Text> match{filtered ? ' · ' : ''}{filtered ? <Text style={common.link} onPress={() => { setFilters({ ...START, sort: f.sort, seed: f.seed }); setPick(''); }}>Clear all</Text> : null}</Text>
        <View style={common.row}>
          <Text style={common.small}>Hide ratings</Text>
          <Toggle on={hideRatings} label="Hide ratings" onChange={setHideRatings} />
        </View>
      </View>
      <View style={[styles.wrap, styles.wrapLines]}>
        <SelectPill label="Sort" value={f.sort} options={SORTS} onChange={(sort) => set({ sort, seed: sort === 'shuffle' ? String(1 + Math.floor(Math.random() * 1_000_000)) : '' })} />
      </View>
      {error ? <Text style={common.error}>{error}</Text> : null}
    </View>
  );

  return (
    <FlatList
      data={items}
      keyExtractor={(p) => `${p.platform}:${p.problemId}`}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.page}
      ListHeaderComponent={top}
      ListEmptyComponent={error ? undefined : !filters || loading.current ? <Skeleton rows={5} /> : <Text style={common.muted}>No problems match these filters.</Text>}
      onEndReached={() => filters && !loading.current && items.length < total && load(Math.floor(items.length / 30), f)}
      onEndReachedThreshold={0.5}
      renderItem={({ item }) => {
        const judge = JUDGES[item.platform as keyof typeof JUDGES];
        const mark = saved(item);
        return (
          <View style={styles.card}>
            <Pressable accessibilityRole="link" style={[styles.main, item.solved ? styles.solved : null]} onPress={() => Linking.openURL(item.url)}>
              <View style={[styles.circle, item.solved ? styles.circleOn : null]}>{item.solved ? <Text style={styles.tick}>✓</Text> : null}</View>
              <View style={styles.grow}>
                <Text style={[common.bold, item.solved ? styles.struck : null]} numberOfLines={2}>{item.name}</Text>
                {item.essential > 0 || item.assignment > 0 ? (
                  <View style={styles.wrapLines}>
                    {item.essential > 0 ? <Pill tone="sun" label="ESSENTIAL" /> : null}
                    {item.assignment > 0 ? <Pill tone="violet" label="IN ASSIGNMENT" /> : null}
                  </View>
                ) : null}
                <View style={common.row}>
                  <Text style={[styles.judge, { color: judge?.colour }]}>{judge?.code ?? item.platform}</Text>
                  <Text style={[common.small, common.mono, styles.grow]} numberOfLines={1}>{item.problemId}</Text>
                </View>
                {item.topics.length ? <Text style={common.small} numberOfLines={1}>{item.topics.slice(0, 2).map((id) => titles.get(id) ?? id).join(' · ')}{item.topics.length > 2 ? ` +${item.topics.length - 2}` : ''}</Text> : null}
                <View style={common.row}>
                  <Stars n={item.stars} />
                  <Text style={common.small}>{item.club ? `${item.club} solved` : 'Nobody yet'}</Text>
                </View>
              </View>
              {hideRatings || item.estRating === null ? <Pill tone="muted" label="?" /> : <RatingChip value={item.estRating} estimated={item.confidence !== 'official'} />}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={mark ? 'Remove bookmark' : 'Bookmark'} style={styles.save} onPress={() => save(item)}>
              <Text style={[styles.mark, { color: mark ? theme.lime : theme.muted }]}>{mark ? '★' : '☆'}</Text>
            </Pressable>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  page: { padding: theme.gutter, paddingTop: 56, gap: 10 },
  top: { gap: 12, marginBottom: 2 },
  wrap: { gap: 8 },
  wrapLines: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quick: { minHeight: 40, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  quickOn: { borderColor: theme.lime, backgroundColor: theme.lime },
  quickText: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 13 },
  count: { color: theme.text, fontFamily: theme.font.monoBold },
  card: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingRight: 4 },
  solved: { opacity: 0.6 },
  grow: { flex: 1, gap: 4 },
  circle: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: theme.line },
  circleOn: { borderColor: theme.lime, backgroundColor: theme.lime },
  tick: { color: theme.ink, fontFamily: theme.font.bold, fontSize: 12 },
  struck: { textDecorationLine: 'line-through' },
  judge: { fontFamily: theme.font.monoBold, fontSize: 12 },
  save: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center' },
  mark: { fontFamily: theme.font.bold, fontSize: 20 },
});
