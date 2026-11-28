import { Feather } from '@expo/vector-icons';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { RSVP_REASONS } from 'shared/reasons';
import { solvePoints } from 'shared/scoring';
import { formatIST, IST_OFFSET, istDay, weekStrip } from 'shared/time';
import { ApiError, api, clearSession, getSession, type Announcement, type Me, type Goal, type Potd, type Rival, type Upsolve } from '../../lib/api';
import { type MemberAssignments, UpNextCard, upNext } from '../../lib/assignments-panel';
import { Celebration } from '../../lib/badge-tile';
import { GoalRing } from '../../lib/practice-cards';
import { LadderCard } from '../../lib/learn-cards';
import { registerPushToken } from '../../lib/push';
import { AvatarButton, BellButton, Button, common, openLink, RatingChip, StreakPill } from '../../lib/ui';
import { theme } from '../../theme';

type Contest = { id: number; platform: string; name: string; kind?: string; canRsvp?: number; startAt: number; rsvp: string | null; goingCount: number; participantCount: number };
type Destination = 'login' | 'signup' | null;
type LiveRival = Extract<Rival, { me: unknown }>;
type Standing = { userId: number; name: string; username: string | null; rank: number; points: number; solves: number; cfRating: number | null };
type Profile = { heatmap: { day: number; count: number }[]; today: number };

const PLATFORM_LABELS: Record<string, string> = { cf: 'Codeforces', cc: 'CodeChef' };
const HINT_RATING = 1500;

function greeting(): string {
  const hour = new Date(Date.now() + IST_OFFSET * 1000).getUTCHours();
  if (hour < 12) return 'Morning';
  return hour < 17 ? 'Afternoon' : 'Evening';
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.tileValue}>{String(value).padStart(2, '0')}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

function NextContest({ contest, onChange }: { contest: Contest; onChange: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const [reasonType, setReasonType] = useState('');
  const [reasonText, setReasonText] = useState('');
  const [error, setError] = useState('');
  const left = Math.max(0, contest.startAt - Math.floor(Date.now() / 1000));
  const [date, time] = formatIST(contest.startAt).split(' · ');

  async function send(body: Record<string, unknown>) {
    setError('');
    try {
      await api(`/contests/${contest.id}/rsvp`, 'POST', body);
      setChoosing(false);
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
    }
  }

  return (
    <View style={styles.contest}>
      <View style={styles.between}>
        <Text style={styles.platform}>{contest.kind === 'virtual' ? 'CLUB VIRTUAL' : (PLATFORM_LABELS[contest.platform] ?? contest.platform).toUpperCase()}</Text>
        <Text style={styles.contestTime}>{date.split(',')[0]} · {time}</Text>
      </View>
      <Text style={styles.contestName}>{contest.name}</Text>
      <View style={styles.tiles}>
        <Tile value={Math.floor(left / 86400)} label="DAYS" />
        <Tile value={Math.floor((left % 86400) / 3600)} label="HRS" />
        <Tile value={Math.floor((left % 3600) / 60)} label="MIN" />
      </View>
      {contest.canRsvp !== 0 && contest.rsvp === 'yes' && !choosing ? (
        <View style={styles.inStrip}>
          <Text style={styles.inText}>You're in. Good luck!</Text>
          <Pressable accessibilityRole="button" onPress={() => setChoosing(true)} hitSlop={12}><Text style={styles.change}>Change</Text></Pressable>
        </View>
      ) : null}
      {contest.canRsvp !== 0 && !contest.rsvp && !choosing ? (
        <View style={styles.row}>
          <Button title="I'm in" flex onPress={() => send({ going: true })} />
          <Button title="Can't" flex variant="onViolet" onPress={() => setChoosing(true)} />
        </View>
      ) : null}
      {contest.canRsvp !== 0 && contest.rsvp === 'no' && !choosing ? (
        <View style={styles.answered}>
          <Text style={styles.contestTime}>You can't make this one.</Text>
          <Button title="Actually, I'm in" onPress={() => send({ going: true })} />
        </View>
      ) : null}
      {choosing ? (
        <View style={styles.choose}>
          <Text style={styles.chooseTitle}>What's stopping you?</Text>
          <View style={styles.chips}>
            {RSVP_REASONS.map((reason) => {
              const selected = reason.id === reasonType;
              return (
                <Pressable
                  key={reason.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setReasonType(reason.id)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{reason.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {reasonType === 'other' ? (
            <TextInput style={styles.input} value={reasonText} onChangeText={setReasonText} placeholder="Tell us a little more" placeholderTextColor={theme.muted} />
          ) : null}
          <View style={styles.row}>
            <Button title="Send" flex disabled={!reasonType || (reasonType === 'other' && !reasonText.trim())} onPress={() => send({ going: false, reasonType, reasonText })} />
            <Button title="I'm in" flex variant="onViolet" onPress={() => send({ going: true })} />
          </View>
        </View>
      ) : null}
      {error ? <Text style={styles.contestError}>{error}</Text> : null}
      <Text style={styles.going}><Text style={styles.goingNumber}>{contest.goingCount}</Text> of {contest.participantCount} are going</Text>
    </View>
  );
}

function RivalCard({ data }: { data: LiveRival }) {
  const lead = Math.round((data.me.points - data.them.points) * 10) / 10;
  const first = data.rival.name.split(' ')[0];
  const rows = [['Points', data.me.points, data.them.points], ['Solves', data.me.solves, data.them.solves], ['Contests', data.me.contests, data.them.contests], ['Duels', data.me.duels, data.them.duels]] as const;
  return (
    <Pressable accessibilityRole="button" style={styles.card} onPress={() => router.push({ pathname: '/user/[id]', params: { id: String(data.rival.id) } })}>
      <View style={styles.between}>
        <Text style={styles.cardTitle}>You vs @{data.rival.username ?? first}</Text>
        <Text style={[styles.rivalLead, { color: lead >= 0 ? theme.lime : theme.pink }]}>{lead === 0 ? 'Level' : lead > 0 ? `You lead by ${lead}` : `${first} leads by ${-lead}`}</Text>
      </View>
      {rows.map(([label, mine, theirs]) => (
        <View key={label} style={styles.rivalRow}>
          <Text style={[styles.rivalValue, { color: mine >= theirs ? theme.lime : theme.muted }]}>{Math.round(mine * 10) / 10}</Text>
          <Text style={styles.statLabel}>{label}</Text>
          <Text style={[styles.rivalValue, { color: theirs > mine ? theme.pinkText : theme.muted }]}>{Math.round(theirs * 10) / 10}</Text>
        </View>
      ))}
    </Pressable>
  );
}

export default function Home() {
  const [me, setMe] = useState<Me | null>(null);
  const [contests, setContests] = useState<Contest[]>([]);
  const [weekRows, setWeekRows] = useState<Standing[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pinned, setPinned] = useState<Announcement | null>(null);
  const [potd, setPotd] = useState<Potd | null>(null);
  const [upsolves, setUpsolves] = useState<Upsolve[]>([]);
  const [rival, setRival] = useState<Rival | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [assignments, setAssignments] = useState<MemberAssignments | null>(null);
  const [destination, setDestination] = useState<Destination>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    if (!(await getSession())) return setDestination('login');
    try {
      const meData = await api<Me>('/me');
      if (meData.user.onboardingStep !== 'done') return setDestination('signup');
      registerPushToken().catch(console.warn);
      const [upcoming, week, userProfile, inbox, nextPotd, nextUpsolves, nextRival, nextGoal, nextAssignments] = await Promise.all([
        api<Contest[]>('/contests/upcoming'),
        api<Standing[]>('/leaderboard?period=week'),
        api<Profile>(`/users/${meData.user.id}`),
        api<{ pinned: Announcement | null }>('/announcements'),
        api<Potd>('/practice/potd'),
        api<Upsolve[]>('/practice/upsolves'),
        api<Rival>('/me/rival'),
        api<Goal>('/practice/goal'),
        api<MemberAssignments>('/practice/assignments'),
      ]);
      setRival(nextRival);
      setGoal(nextGoal);
      setAssignments(nextAssignments);
      setPinned(inbox.pinned);
      setPotd(nextPotd);
      setUpsolves(nextUpsolves);
      setMe(meData);
      setContests(upcoming);
      setWeekRows(week);
      setProfile(userProfile);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await clearSession();
        return setDestination('login');
      }
      setError(err instanceof Error ? err.message : 'Could not load. Please try again.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (destination) return <Redirect href={`/${destination}`} />;

  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.error}>{error}</Text>
        <Button title="Try again" variant="secondary" onPress={load} />
      </View>
    );
  }

  if (!me) return null;

  const myIndex = weekRows.findIndex((row) => row.userId === me.user.id);
  const mine = weekRows[myIndex];
  const above = weekRows[myIndex - 1];
  const today = profile?.today ?? istDay(Date.now() / 1000);
  const solvedToday = weekStrip(profile?.heatmap ?? [], today).every((day) => day.state !== 'today');
  const upsolvesLeft = upsolves.filter((row) => !row.done);
  const next = contests[0];
  const assignment = upNext(assignments);
  const showContest = !assignment && next && next.canRsvp !== 0 && !next.rsvp;
  const problem = potd && 'division' in potd ? potd : null;
  const waiting = me.handles.some((h) => !h.approved);

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {me.newBadges[0] ? <Celebration id={me.newBadges[0]} onDone={() => api('/badges/seen', 'POST').finally(load)} /> : null}
      <View style={styles.between}>
        <View style={styles.row}>
          <BellButton unread={me.unreadAnnouncements} />
          <StreakPill streak={me.streak} />
        </View>
        <AvatarButton userId={me.user.id} name={me.user.name} />
      </View>
      <View>
        <Text style={styles.muted}>{formatIST(Date.now() / 1000).split(' · ')[0]}</Text>
        <Text style={styles.greeting} numberOfLines={1}>{greeting()}, {me.user.name.split(' ')[0]}.</Text>
        <Text style={styles.muted}>
          {mine ? `#${mine.rank} this week` : 'Not on the board yet this week'} · {me.streak ? `${me.streak}-day streak${solvedToday ? '' : ', solve one today to keep it'}` : 'no streak yet, solve one today to start it'}
        </Text>
      </View>
      {me.pendingReasons[0] ? (
        <Pressable accessibilityRole="button" style={styles.banner} onPress={() => router.push({ pathname: '/reason', params: { contestId: String(me.pendingReasons[0].id) } })}>
          <View style={styles.bannerTile}><Text style={styles.bannerMark}>!</Text></View>
          <Text style={styles.bannerText}><Text style={styles.bannerBold}>You missed {me.pendingReasons[0].name}.</Text> Tap to add a reason.</Text>
          <Feather name="chevron-right" size={20} color={theme.sunText} />
        </Pressable>
      ) : null}
      {pinned ? (
        <Pressable accessibilityRole={pinned.link ? 'link' : undefined} disabled={!pinned.link} style={styles.pinned} onPress={() => pinned.link && openLink(pinned.link)}>
          <Feather name="map-pin" size={16} color={theme.violetSoft} />
          <View style={styles.flexOne}>
            <Text style={styles.pinnedTitle} numberOfLines={1}>{pinned.title}</Text>
            <Text style={styles.pinnedBody} numberOfLines={1}>{pinned.body}</Text>
          </View>
        </Pressable>
      ) : null}
      {assignment ? <UpNextCard assignment={assignment} /> : null}
      {showContest ? <NextContest contest={next} onChange={load} /> : null}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Today</Text>
        {problem ? (
          <Pressable accessibilityRole="link" style={styles.todayRow} onPress={() => openLink(problem.problem.url)}>
            <View style={[styles.todayMark, problem.solvedAt ? styles.markDone : styles.markIdle]}><Text style={[styles.todayMarkText, !problem.solvedAt && { color: theme.muted }]}>{problem.solvedAt ? '✓' : 'P'}</Text></View>
            <View style={styles.flexOne}>
              <Text style={[styles.todayTitle, problem.solvedAt ? styles.struck : null]} numberOfLines={1}>{problem.problem.name}</Text>
              <Text style={styles.statLabel}>Problem of the day</Text>
            </View>
            <RatingChip value={problem.problem.rating} />
          </Pressable>
        ) : null}
        {upsolvesLeft.length ? (
          <Pressable accessibilityRole="button" style={styles.todayRow} onPress={() => router.push({ pathname: '/practice', params: { section: 'upsolves' } })}>
            <View style={[styles.todayMark, { backgroundColor: theme.pink }]}><Text style={styles.todayMarkText}>{upsolvesLeft.length}</Text></View>
            <View style={styles.flexOne}>
              <Text style={styles.todayTitle}>{upsolvesLeft.length === 1 ? 'Upsolve' : 'Upsolves'} left</Text>
              <Text style={styles.statLabel} numberOfLines={1}>{upsolvesLeft[0].contestName}</Text>
            </View>
            <Feather name="chevron-right" size={20} color={theme.muted} />
          </Pressable>
        ) : null}
        {next && !showContest ? (
          <Pressable accessibilityRole="button" style={styles.todayRow} onPress={() => router.push('/compete')}>
            <View style={[styles.todayMark, { backgroundColor: theme.violet }]}><Text style={[styles.todayMarkText, { color: theme.white }]}>C</Text></View>
            <View style={styles.flexOne}>
              <Text style={styles.todayTitle} numberOfLines={1}>{next.name}</Text>
              <Text style={styles.statLabel}>{formatIST(next.startAt)} · {next.rsvp === 'yes' ? 'Going' : next.rsvp === 'no' ? "Can't make it" : 'Open'}</Text>
            </View>
            <Feather name="chevron-right" size={20} color={theme.muted} />
          </Pressable>
        ) : null}
        {!problem && !upsolvesLeft.length && !next ? <Text style={styles.muted}>Nothing due today.</Text> : null}
      </View>
      <Pressable style={styles.card} accessibilityRole="button" onPress={() => router.push('/leaderboard')}>
        <Text style={styles.cardTitle}>This week</Text>
        <View style={styles.row}>
          {([['Points', Math.round((mine?.points ?? 0) * 10) / 10, theme.lime], ['Solves', mine?.solves ?? 0, theme.text], ['Streak', me.streak, theme.sun]] as const).map(([label, value, color]) => (
            <View key={label} style={styles.flexOne}>
              <Text style={styles.statLabel}>{label}</Text>
              <Text style={[styles.bigStat, { color }]}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.muted}>
          {!mine
            ? 'One solve this week gets you on the board.'
            : above
              ? `${Math.round((above.points - mine.points) * 10) / 10} pts behind @${above.username ?? above.name.split(' ')[0]} for #${above.rank}. One ${HINT_RATING} problem is worth about ${solvePoints(HINT_RATING, mine.cfRating, false)}.`
              : "You're at the top this week. Nobody's ahead of you."}
        </Text>
      </Pressable>
      {goal?.goal ? (
        <Pressable accessibilityRole="button" style={common.card} onPress={() => router.push({ pathname: '/practice', params: { section: 'daily' } })}>
          <View style={common.row}>
            <GoalRing done={goal.done} target={goal.goal.target} />
            <View>
              <Text style={common.label}>WEEKLY GOAL</Text>
              <Text style={common.text}>{goal.goal.target} at {goal.goal.minRating}+</Text>
            </View>
          </View>
        </Pressable>
      ) : null}
      <LadderCard />
      {rival && 'me' in rival ? <RivalCard data={rival} /> : null}
      {waiting ? (
        <Pressable accessibilityRole="button" style={styles.banner} onPress={() => router.push('/settings')}>
          <View style={styles.bannerTile}><Text style={styles.bannerMark}>!</Text></View>
          <Text style={styles.bannerText}><Text style={styles.bannerBold}>Waiting for approval.</Text> A coordinator checks each handle.</Text>
          <Feather name="chevron-right" size={20} color={theme.sunText} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: theme.gutter, paddingTop: 56, gap: 14 },
  centered: { flex: 1, justifyContent: 'center', padding: theme.gutter, gap: 16 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flexOne: { flex: 1 },
  greeting: { color: theme.text, fontFamily: theme.font.display, fontSize: 28, letterSpacing: -0.8 },
  muted: { color: theme.muted, fontFamily: theme.font.regular, fontSize: 13 },
  error: { color: theme.pink, fontFamily: theme.font.regular, fontSize: 14 },
  rivalLead: { fontFamily: theme.font.bold, fontSize: 12 },
  rivalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rivalValue: { width: 72, textAlign: 'center', fontFamily: theme.font.monoHeavy, fontSize: 15 },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, padding: 12, borderRadius: 14, backgroundColor: theme.ink },
  todayMark: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  markDone: { backgroundColor: theme.lime },
  markIdle: { backgroundColor: theme.card2 },
  todayMarkText: { color: theme.ink, fontFamily: theme.font.monoHeavy, fontSize: 15 },
  todayTitle: { color: theme.text, fontFamily: theme.font.bold, fontSize: 14 },
  struck: { color: theme.muted, textDecorationLine: 'line-through' },
  pinned: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: theme.violetTint },
  pinnedTitle: { color: theme.text, fontFamily: theme.font.bold, fontSize: 14 },
  pinnedBody: { color: theme.violetSoft, fontFamily: theme.font.regular, fontSize: 12 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 44, borderRadius: 16, borderWidth: 1, borderColor: theme.sunLine, backgroundColor: theme.sunTint },
  bannerTile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.sun },
  bannerMark: { color: theme.ink, fontFamily: theme.font.display, fontSize: 18 },
  bannerText: { flex: 1, color: theme.sunText, fontFamily: theme.font.regular, fontSize: 14 },
  bannerBold: { fontFamily: theme.font.bold },
  contest: { gap: 12, padding: 18, borderRadius: 22, backgroundColor: theme.violet },
  platform: { overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: theme.white, color: theme.violetText, fontFamily: theme.font.bold, fontSize: 11, letterSpacing: 0.8 },
  contestTime: { color: theme.violetPale, fontFamily: theme.font.semibold, fontSize: 13 },
  contestName: { color: theme.white, fontFamily: theme.font.display, fontSize: 22, letterSpacing: -0.4 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, alignItems: 'center', padding: 10, borderRadius: 14, backgroundColor: theme.violetDeep },
  tileValue: { color: theme.white, fontFamily: theme.font.monoHeavy, fontSize: 24 },
  tileLabel: { color: theme.violetSoft, fontFamily: theme.font.bold, fontSize: 10, letterSpacing: 0.8 },
  inStrip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 18, borderRadius: 999, backgroundColor: theme.lime },
  inText: { color: theme.ink, fontFamily: theme.font.bold, fontSize: 14 },
  change: { color: theme.ink, fontFamily: theme.font.bold, fontSize: 14, textDecorationLine: 'underline' },
  answered: { gap: 8 },
  choose: { gap: 10 },
  chooseTitle: { color: theme.white, fontFamily: theme.font.bold, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 2, borderColor: theme.violetSoft },
  chipSelected: { backgroundColor: theme.lime, borderColor: theme.lime },
  chipText: { color: theme.white, fontFamily: theme.font.bold, fontSize: 13 },
  chipTextSelected: { color: theme.ink },
  input: { height: 48, paddingHorizontal: 14, borderRadius: 16, backgroundColor: theme.card, color: theme.text, fontFamily: theme.font.regular, fontSize: 14 },
  contestError: { padding: 10, borderRadius: 12, overflow: 'hidden', backgroundColor: theme.ink, color: theme.pink, fontFamily: theme.font.regular, fontSize: 13 },
  going: { color: theme.violetPale, fontFamily: theme.font.regular, fontSize: 13 },
  goingNumber: { color: theme.white, fontFamily: theme.font.monoHeavy },
  card: { gap: 10, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  statLabel: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 12 },
  bigStat: { color: theme.text, fontFamily: theme.font.monoHeavy, fontSize: 32, letterSpacing: -1 },
  cardTitle: { color: theme.text, fontFamily: theme.font.display, fontSize: 18, letterSpacing: -0.3 },
});
