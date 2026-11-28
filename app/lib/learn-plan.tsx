import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { ratingLabel, type Confidence, type LearnTopics } from 'shared/learn';
import { DAY_NAMES, PER_DAY, previousRank, rankName, RANKS, readyTopics, type GapRow, type PlanKind } from 'shared/plan';
import { ratingColor } from 'shared/rating-color';
import { theme } from '../theme';
import { api } from './api';
import type { LaddersData } from './learn-cards';
import type { Filters } from './learn-problems';
import { Button, Pill, ProgressBar, SelectPill, common } from './ui';

type Item = { day: number; platform: string; problemId: string; name: string | null; url: string | null; estRating: number | null; confidence: Confidence | null; topicId: string | null; kind: PlanKind; carried: number; done: number };
type Day = {
  day: number;
  startAt: number;
  items: Item[];
  assignment: { title: string; dueAt: number } | null;
  contests: { id: number; name: string; startAt: number; goal: string | null }[];
};
type PlanData = {
  rating: number | null;
  peak: number | null;
  weekStart: number;
  today: number;
  plan: { perDay: number; restDay: number; builtAt: number } | null;
  target: number;
  perDay: number;
  restDay: number;
  days: Day[];
  ring: { done: number; planned: number; onTrack: boolean; last: { planned: number; done: number } | null };
  gaps: { rows: GapRow[]; minMembers: number; members: number; fallback: boolean; strongest: string[] };
};
type Choice = { perDay: number; restDay: number; target: number };

const FULL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const IST = 19800;
const GAP_COLOUR = { pink: theme.pink, sun: theme.sun, lime: theme.lime };
const TAGS = {
  gap: { label: 'GAP', tone: 'pink' },
  contest: { label: 'CONTEST', tone: 'violet' },
  due: { label: 'DUE', tone: 'lime' },
  rest: { label: 'CATCH-UP', tone: 'muted' },
} as const;

const shortDate = (ts: number) => new Date((ts + IST) * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const clock = (ts: number) => new Date((ts + IST) * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

function Ring({ done, planned }: { done: number; planned: number }) {
  const radius = 32;
  const length = 2 * Math.PI * radius;
  return (
    <View style={styles.ring} accessibilityLabel={`${done} of ${planned} done this week`}>
      <Svg width={76} height={76} viewBox="0 0 76 76">
        <Circle cx={38} cy={38} r={radius} fill="none" stroke={theme.card2} strokeWidth={7} />
        <Circle cx={38} cy={38} r={radius} fill="none" stroke={theme.lime} strokeWidth={7} strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - (planned ? done / planned : 0))} rotation={-90} origin="38, 38" />
      </Svg>
      <Text style={styles.ringText}>{done}/{planned}</Text>
    </View>
  );
}

function TargetCard({ data }: { data: PlanData }) {
  const low = previousRank(data.target);
  const rating = data.rating ?? low;
  const percent = Math.max(0, Math.min(100, ((rating - low) / (data.target - low)) * 100));
  const { ring } = data;
  return (
    <View style={common.card}>
      <Text style={[styles.target, { color: ratingColor(data.target) }]}>Target: {rankName(data.target)} {data.target}</Text>
      <Text style={[common.muted, common.mono]}>{data.rating === null ? 'no rating yet' : `+${Math.max(0, data.target - data.rating)} to go`}{data.peak !== null ? ` · peak ${data.peak}` : ''}</Text>
      <View style={styles.trackBox}>
        <ProgressBar percent={percent} />
        <View style={[styles.marker, { left: `${percent}%` }]} />
        <Text style={styles.flag}>⚑</Text>
      </View>
      <View style={common.between}><Text style={common.small}>{low}</Text><Text style={common.small}>{data.rating ?? ''}</Text><Text style={common.small}>{data.target}</Text></View>
      <View style={common.row}>
        <Ring done={ring.done} planned={ring.planned} />
        <View>
          <Text style={common.label}>THIS WEEK</Text>
          <Text style={[common.bold, { color: ring.onTrack ? theme.lime : theme.sun }]}>{ring.onTrack ? 'On track' : 'Behind'}</Text>
          {ring.last ? <Text style={common.small}>Last week {ring.last.done}/{ring.last.planned}</Text> : null}
        </View>
      </View>
    </View>
  );
}

function PlanPill({ item }: { item: Item }) {
  return (
    <Pressable accessibilityRole="link" style={[styles.pill, item.done ? styles.pillDone : null]} onPress={() => item.url && Linking.openURL(item.url)}>
      <View style={[styles.box, item.done ? styles.boxDone : null]}>{item.done ? <Text style={styles.tick}>✓</Text> : null}</View>
      <Text style={[common.bold, styles.pillName, item.done ? styles.done : null]} numberOfLines={1}>{item.name ?? item.problemId}</Text>
      {item.estRating !== null ? <Text style={[styles.pillRating, { color: ratingColor(item.estRating) }]}>{ratingLabel(item.estRating, item.confidence)}</Text> : null}
    </Pressable>
  );
}

function DayCard({ day, data, topicTitle }: { day: Day; data: PlanData; topicTitle: (id: string) => string }) {
  const today = day.day === data.today;
  const past = day.day < data.today;
  const contest = day.contests[0];
  const due = day.items.some((i) => i.kind === 'assignment');
  const tag = contest ? TAGS.contest : due ? TAGS.due : day.items.some((i) => i.kind === 'gap') ? TAGS.gap : day.day === data.restDay ? TAGS.rest : null;
  const gapTopic = day.items.find((i) => i.kind === 'gap' && i.topicId)?.topicId;
  const title = contest ? `Light day · ${contest.name}` : due ? `Due: ${day.assignment?.title ?? 'assignment'}` : gapTopic ? topicTitle(gapTopic) : day.day === data.restDay ? 'Rest day' : 'Nothing planned';
  const carried = day.items.filter((i) => i.carried > 0);
  const note = contest
    ? `${clock(contest.startAt)} IST${contest.goal ? ` · upsolve goal: up to ${contest.goal}` : ''} · 1 warm-up`
    : due && day.assignment ? `Due ${shortDate(day.assignment.dueAt - 1)} · counts for your plan too`
    : day.day === data.restDay ? 'Catch-up only. Nothing new today.'
    : day.items.length ? `${day.items.length} ${day.items.length === 1 ? 'problem' : 'problems'}, easiest first` : '';
  const first = day.items.find((i) => !i.done);
  return (
    <View style={[styles.day, today && styles.today, past && styles.past]}>
      <View style={[styles.tile, today && { backgroundColor: theme.violet }]}>
        <Text style={[styles.tileDay, today && { color: theme.white }]}>{DAY_NAMES[day.day].toUpperCase()}</Text>
        <Text style={[styles.tileDate, today && { color: theme.white }]}>{new Date((day.startAt + IST) * 1000).getUTCDate()}</Text>
      </View>
      <View style={styles.grow}>
        <View style={common.between}>
          <Text style={[common.bold, styles.grow]}>{title}</Text>
          {past && day.items.length > 0 ? <Text style={[common.muted, common.mono]}>{day.items.filter((i) => i.done).length}/{day.items.length}</Text> : null}
        </View>
        <View style={styles.tags}>
          {tag ? <Pill tone={tag.tone} label={tag.label} /> : null}
          {carried.length > 0 ? <Pill tone="sun" label={`+${carried.length} from ${DAY_NAMES[carried[0].carried - 1]}`} /> : null}
        </View>
        {note ? <Text style={common.small}>{note}</Text> : null}
        {day.items.map((i) => <PlanPill key={`${i.platform}:${i.problemId}`} item={i} />)}
        {today && first?.url ? <Button title={`Start ${first.name ?? first.problemId}`} onPress={() => Linking.openURL(first.url!)} /> : null}
      </View>
    </View>
  );
}

function Settings({ data, busy, onRebuild }: { data: PlanData; busy: boolean; onRebuild: (choice: Choice) => void }) {
  const [perDay, setPerDay] = useState(data.perDay);
  const [restDay, setRestDay] = useState(data.restDay);
  const [target, setTarget] = useState(data.target);
  return (
    <View style={common.card}>
      <Text style={common.heading}>Your plan</Text>
      <Text style={common.label}>PROBLEMS A DAY</Text>
      <View style={common.row}>
        {Array.from({ length: PER_DAY.max - PER_DAY.min + 1 }, (_, i) => PER_DAY.min + i).map((n) => (
          <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: n === perDay }} style={[styles.count, n === perDay && styles.countOn]} onPress={() => setPerDay(n)}>
            <Text style={[styles.countText, n === perDay && { color: theme.ink }]}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.tags}>
        <SelectPill label="Rest day" value={String(restDay)} options={FULL_DAYS.map((d, i) => [String(i), d])} onChange={(v) => setRestDay(Number(v))} />
        <SelectPill label="Target" value={String(target)} options={RANKS.map((r) => [String(r.rating), `${r.name} ${r.rating}`])} onChange={(v) => setTarget(Number(v))} />
      </View>
      <Button variant="secondary" title="Rebuild this week's plan" disabled={busy} onPress={() => onRebuild({ perDay, restDay, target })} />
    </View>
  );
}

// "Practise →" hands the Learn tab a filter set for the Problems view.
export function MyPlan({ content, mine, onPractise }: { content: LearnTopics | null; mine: LaddersData | null; onPractise: (filters: Partial<Filters>) => void }) {
  const [data, setData] = useState<PlanData | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const built = useRef(false);
  const rebuild = (choice: Choice | null) => {
    setBusy(true);
    return api('/learn/plan/build', 'POST', choice ?? {})
      .then(() => api<PlanData>('/learn/plan').then(setData))
      .catch((e: Error) => setProblem(e.message))
      .finally(() => setBusy(false));
  };
  // The screen only reads; a week with no plan is built once, on this first visit.
  useFocusEffect(useCallback(() => {
    api<PlanData>('/learn/plan')
      .then((plan) => {
        if (plan.plan || built.current) return setData(plan);
        built.current = true;
        return rebuild(null);
      })
      .catch((e: Error) => setProblem(e.message));
  }, []));
  if (!data || !content || !mine) return problem ? <Text style={common.error}>{problem}</Text> : null;
  const categories = new Map(content.categories.map((c) => [c.id, c.title]));
  const topicById = new Map(content.topics.map((t) => [t.id, t]));
  const topicTitle = (id: string) => {
    const t = topicById.get(id);
    return t ? `${categories.get(t.category) ?? t.category}: ${t.title}` : id;
  };
  const ready = readyTopics(content.topics, mine.progress, data.target);
  const practise = (category: string) => {
    const topic = ready.find((t) => t.category === category) ?? content.topics.find((t) => t.category === category && mine.progress[t.id]);
    onPractise({ min: String(data.target - 300), max: String(data.target), status: 'unsolved', topic: topic?.id ?? '' });
  };
  const { gaps } = data;
  return (
    <>
      <Text style={common.muted}>What stands between you and your next rank, turned into this week's work.</Text>
      {problem ? <Text style={common.error}>{problem}</Text> : null}
      <TargetCard data={data} />
      <Text style={common.heading}>Week of {shortDate(data.weekStart)}</Text>
      <Text style={common.small}>One topic a day from your biggest gaps. Problems tick off when you solve them.</Text>
      {data.days.map((day) => <DayCard key={day.day} day={day} data={data} topicTitle={topicTitle} />)}
      <View style={common.card}>
        <Text style={common.heading}>Biggest gaps to {rankName(data.target)}</Text>
        {gaps.rows.map((g) => (
          <View key={g.category} style={styles.gap}>
            <View style={common.between}><Text style={common.bold}>{categories.get(g.category) ?? g.category}</Text><Text style={[common.muted, common.mono]}>{g.you}/{g.benchmark}</Text></View>
            <ProgressBar percent={g.percent} color={GAP_COLOUR[g.colour]} />
            <View style={common.between}>
              <Text style={[styles.toGo, { color: GAP_COLOUR[g.colour] }]}>{g.toGo} to go</Text>
              <Pressable accessibilityRole="link" hitSlop={8} onPress={() => practise(g.category)}><Text style={common.link}>Practise →</Text></Pressable>
            </View>
          </View>
        ))}
        <Text style={common.small}>
          {gaps.fallback ? `Fewer than ${gaps.minMembers} members have reached ${data.target} yet, so the targets come from CP Ladder's must-know topics.` : `Median of ${gaps.members} members at the moment they reached ${data.target}.`}
          {gaps.strongest.length > 0 ? ` Strongest: ${gaps.strongest.map((id) => categories.get(id) ?? id).join(', ')}.` : ''}
        </Text>
      </View>
      <Settings key={`${data.plan?.builtAt}`} data={data} busy={busy} onRebuild={rebuild} />
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, gap: 6 },
  ring: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center' },
  ringText: { position: 'absolute', color: theme.text, fontFamily: theme.font.monoBold, fontSize: 16 },
  target: { fontFamily: theme.font.display, fontSize: 20 },
  trackBox: { justifyContent: 'center', marginTop: 14 },
  marker: { position: 'absolute', width: 20, height: 20, marginLeft: -10, borderRadius: 10, borderWidth: 3, borderColor: theme.lime, backgroundColor: theme.ink },
  flag: { position: 'absolute', right: 0, top: -22, color: theme.sun, fontSize: 18 },
  day: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  today: { borderWidth: 2, borderColor: theme.violet, backgroundColor: '#1B1630' },
  past: { opacity: 0.75 },
  tile: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card2 },
  tileDay: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 10 },
  tileDate: { color: theme.text, fontFamily: theme.font.monoBold, fontSize: 17 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card2 },
  pillDone: { borderColor: theme.limeTint, backgroundColor: theme.limeTint },
  pillName: { flex: 1 },
  pillRating: { fontFamily: theme.font.monoBold, fontSize: 12 },
  box: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center', borderRadius: 4, borderWidth: 1, borderColor: theme.muted },
  boxDone: { borderColor: theme.lime, backgroundColor: theme.lime },
  tick: { color: theme.ink, fontFamily: theme.font.bold, fontSize: 10 },
  done: { color: theme.muted, textDecorationLine: 'line-through' },
  gap: { gap: 6 },
  toGo: { fontFamily: theme.font.monoBold, fontSize: 13 },
  count: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card2 },
  countOn: { borderColor: theme.white, backgroundColor: theme.white },
  countText: { color: theme.muted, fontFamily: theme.font.monoBold, fontSize: 15 },
});
