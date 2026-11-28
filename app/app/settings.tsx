import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { isTracked, MEMBER_CHOICES, memberChoice, memberFromChoice } from 'shared/batch';
import { api, clearSession, type Me } from '../lib/api';
import { Button, common, Pill, platformColor, PLATFORM_NAMES, ScreenHeader, Toggle } from '../lib/ui';
import { theme } from '../theme';

// The last four are daily judges: read once a day, and approved by a coordinator.
const PLATFORMS: { id: string; required: boolean; code: string; hint?: string }[] = [
  { id: 'cf', required: true, code: 'CF' },
  { id: 'cc', required: true, code: 'CC' },
  { id: 'leetcode', required: false, code: 'LC' },
  { id: 'atcoder', required: false, code: 'AC' },
  { id: 'cses', required: false, code: 'CS', hint: 'the digits in cses.fi/user/316452 · synced once a day' },
  { id: 'spoj', required: false, code: 'SP', hint: 'synced once a day' },
  { id: 'vjudge', required: false, code: 'VJ', hint: 'adds UVa, LightOJ and others you solved there' },
  { id: 'uva', required: false, code: 'UV', hint: 'your uHunt username · synced once a day' },
];
const SWITCHES = [
  { key: 'notifyHour', title: '1 hour before', detail: 'A reminder before each counted contest.' },
  { key: 'notifyRsvp', title: '5 min RSVP', detail: 'Tell us if you are giving it.' },
  { key: 'notifyResult', title: 'After contest', detail: 'Your attendance result.' },
  { key: 'notifyStreak', title: 'Streak about to break', detail: "At 9 PM, if you haven't solved today." },
  { key: 'notifyMeals', title: 'Meal-time nudges', detail: 'At 9 AM, 1 PM, 5 PM and 9 PM.' },
  { key: 'notifyPractice', title: 'Practice reminders', detail: 'Problem of the day and upsolves.' },
  { key: 'notifyRival', title: 'Rival alerts', detail: 'When your rival passes you.' },
  { key: 'notifyBadges', title: 'Badges', detail: 'When you earn a new badge.' },
  { key: 'notifyAssignments', title: 'Assignments', detail: 'New assignments, added problems and deadline reminders.' },
  { key: 'notifyRecap', title: 'Weekly recap', detail: 'Your week, on Sunday at 9 PM.' },
] as const;

const formatLeft = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function useSecondsLeft(deadline?: number | null): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return deadline ? Math.max(0, deadline - now) : 0;
}

function HandleRow({ platform, me, onChange }: { platform: (typeof PLATFORMS)[number]; me: Me; onChange: () => void }) {
  const linked = me.handles.find((h) => h.platform === platform.id);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(linked?.handle ?? '');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const needsVerify = linked && !linked.approved && linked.status !== 'rejected' && (platform.id === 'cf' || platform.id === 'cc');
  const left = useSecondsLeft(linked?.verifyDeadline);
  const verdict = platform.id === 'cf' ? 'Compilation Error' : 'Wrong Answer';

  async function start() {
    setError('');
    try {
      await api(`/me/handles/${platform.id}/verify/start`, 'POST');
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start.');
    }
  }

  async function verify() {
    setError('');
    setChecking(true);
    try {
      const { result } = await api<{ result: string }>(`/me/handles/${platform.id}/verify`, 'POST');
      // CodeChef is read by a background job, so wait up to two minutes for it to finish.
      let done = result === 'verified';
      for (let i = 0; i < 12 && !done; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10_000));
        done = Boolean((await api<Me>('/me')).handles.find((h) => h.platform === platform.id)?.approved);
      }
      if (!done) setError(`No ${verdict} on ${linked?.verifyProblem} in time. Submit one, or start again for a new problem.`);
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify.');
    }
    setChecking(false);
  }

  async function save() {
    setError('');
    try {
      await api(`/me/handles/${platform.id}`, 'PUT', { handle: value });
      setEditing(false);
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    }
  }

  return (
    <View style={styles.handle}>
      <View style={common.row}>
        <View style={[styles.platformTile, { backgroundColor: platformColor(platform.id) }]}><Text style={styles.platformCode}>{platform.code}</Text></View>
        <View style={styles.flex}>
          <Text style={common.bold}>{PLATFORM_NAMES[platform.id]}</Text>
          <Text style={common.small}>{linked ? `@${linked.handle}` : platform.required && (platform.id !== 'cc' || isTracked(me.user.kind, me.user.batchYear, Date.now() / 1000)) ? 'Required' : `Optional${platform.hint ? ` · ${platform.hint}` : ''}`}</Text>
        </View>
        {linked ? <Pill tone={linked.status === 'rejected' ? 'pink' : linked.approved ? 'lime' : 'sun'} label={linked.status === 'rejected' ? 'Rejected — contact an admin' : linked.approved ? 'Verified' : platform.hint ? 'Waiting for approval' : 'Not verified'} /> : null}
        {!editing ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${linked ? 'Edit' : 'Link'} ${PLATFORM_NAMES[platform.id]}`} hitSlop={12} onPress={() => setEditing(true)}>
            <Text style={common.link}>{linked ? 'Edit' : 'Link'}</Text>
          </Pressable>
        ) : null}
      </View>
      {editing ? (
        <View style={common.row}>
          <TextInput style={[common.input, styles.flex, common.mono]} value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false} accessibilityLabel={`${PLATFORM_NAMES[platform.id]} handle`} />
          <Button title="Save" disabled={!value.trim()} onPress={save} />
        </View>
      ) : null}
      {needsVerify && !editing ? (
        <View style={styles.verify}>
          {linked.verifyProblem ? (
            <Text style={styles.verifyText}>
              Submit any code that gives a <Text style={common.bold}>{verdict}</Text> on{' '}
              <Text style={[common.bold, styles.underline]} onPress={() => linked.verifyProblemUrl && Linking.openURL(linked.verifyProblemUrl)}>{linked.verifyProblemName ?? linked.verifyProblem}</Text>{' '}
              from @{linked.handle}, then tap Verify.{' '}
              {left > 0 ? <Text style={common.bold}>{formatLeft(left)} left</Text> : "Time's up. If you submitted in time, tap Verify; otherwise get a new problem."}
            </Text>
          ) : (
            <Text style={styles.verifyText}>Prove this account is yours: we'll give you a {PLATFORM_NAMES[platform.id]} problem to submit a {verdict} on within a few minutes.</Text>
          )}
          <View style={common.row}>
            <Button title={linked.verifyProblem ? 'New problem' : 'Start verification'} variant="secondary" flex disabled={checking} onPress={start} />
            {linked.verifyProblem ? <Button title={checking ? 'Checking…' : 'Verify'} flex disabled={checking} onPress={verify} /> : null}
          </View>
        </View>
      ) : null}
      {error ? <Text style={common.error}>{error}</Text> : null}
    </View>
  );
}

function DeleteAccount({ me, onChange }: { me: Me; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  return (
    <View style={styles.block}>
      <Text style={common.label}>DELETE ACCOUNT</Text>
      {me.deletionRequestedAt ? (
        <Text style={common.small}>You asked for your account to be deleted. A coordinator will delete it soon, along with all your data.</Text>
      ) : (
        <>
          <Text style={common.small}>A coordinator deletes your account and everything in it: handles, solves, attendance, badges and duels. This can't be undone.</Text>
          {open ? (
            <>
              <TextInput style={[common.input, styles.reason]} value={reason} onChangeText={setReason} placeholder="Why do you want to delete it?" placeholderTextColor={theme.muted} maxLength={500} multiline accessibilityLabel="Why do you want to delete your account?" />
              {error ? <Text style={common.error}>{error}</Text> : null}
              <View style={common.row}>
                <Button title="Cancel" variant="secondary" flex onPress={() => setOpen(false)} />
                <Button title="Send request" variant="danger" flex disabled={!reason.trim()} onPress={async () => {
                  setError('');
                  try {
                    await api('/me/delete-request', 'POST', { reason });
                    onChange();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not send.');
                  }
                }} />
              </View>
            </>
          ) : (
            <Button title="Delete my account" variant="danger" onPress={() => setOpen(true)} />
          )}
        </>
      )}
    </View>
  );
}

function UsernameRow({ me, onChange }: { me: Me; onChange: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(me.user.username ?? '');
  const [check, setCheck] = useState<{ available: boolean; error?: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!editing || value === me.user.username) return setCheck(null);
    const timer = setTimeout(() => {
      api<{ available: boolean; error?: string }>(`/auth/username-available?u=${encodeURIComponent(value)}`).then(setCheck).catch(() => setCheck(null));
    }, 300);
    return () => clearTimeout(timer);
  }, [value, editing, me.user.username]);

  if (!editing) {
    return (
      <View style={styles.block}>
        <Text style={common.label}>USERNAME</Text>
        <View style={common.between}>
          <Text style={styles.username}>@{me.user.username}</Text>
          {me.user.usernameChangesLeft > 0
            ? <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setEditing(true)}><Text style={common.link}>Change (1 left)</Text></Pressable>
            : <Pill tone="muted" label="Locked" />}
        </View>
        {me.user.usernameChangesLeft < 1 ? <Text style={common.small}>You've used your one change. Ask a coordinator if you really need another.</Text> : null}
      </View>
    );
  }
  return (
    <View style={styles.block}>
      <Text style={common.label}>USERNAME</Text>
      <TextInput style={[common.input, common.mono]} value={value} onChangeText={(v) => setValue(v.trim().toLowerCase())} autoCapitalize="none" autoCorrect={false} accessibilityLabel="New username" />
      {check?.available ? <Text style={common.link}>✓ available</Text> : null}
      {check && !check.available ? <Text style={[common.small, { color: theme.pink }]}>{check.error ?? 'taken'}</Text> : null}
      <Text style={styles.warning}>You can only change your username once. After this it's locked for good.</Text>
      {error ? <Text style={common.error}>{error}</Text> : null}
      <View style={common.row}>
        <Button title="Cancel" variant="secondary" flex onPress={() => { setEditing(false); setValue(me.user.username ?? ''); }} />
        <Button title="Use this name for good" variant="warning" flex disabled={!check?.available} onPress={async () => {
          setError('');
          try {
            await api('/me/username', 'PATCH', { username: value });
            setEditing(false);
            onChange();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save.');
          }
        }} />
      </View>
    </View>
  );
}

export default function Settings() {
  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState('');
  const [year, setYear] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const data = await api<Me>('/me');
    setMe(data);
    setName(data.user.name);
    setYear(memberChoice(data.user.kind, data.user.batchYear, Date.now() / 1000));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch((err: Error) => setError(err.message));
    }, [load]),
  );

  if (!me) return error ? <Text style={[common.error, styles.page]}>{error}</Text> : null;

  async function run(work: () => Promise<void>) {
    setError('');
    setMessage('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.');
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Settings" />

      <Text style={common.label}>CODING HANDLES</Text>
      <View style={common.card}>
        {PLATFORMS.map((platform) => <HandleRow key={platform.id} platform={platform} me={me} onChange={load} />)}
      </View>

      <Text style={common.label}>NOTIFICATIONS</Text>
      <View style={common.card}>
        {SWITCHES.map(({ key, title, detail }) => (
          <View key={key} style={common.between}>
            <View style={styles.flex}>
              <Text style={common.bold}>{title}</Text>
              <Text style={common.small}>{detail}</Text>
            </View>
            <Toggle label={title} on={!!me.user[key]} onChange={(on) => run(async () => {
              setMe({ ...me, user: { ...me.user, [key]: on ? 1 : 0 } });
              await api('/me/notifications', 'PATCH', { [key]: on });
            })} />
          </View>
        ))}
      </View>

      <Text style={common.label}>ABOUT YOU</Text>
      <View style={common.card}>
        <UsernameRow me={me} onChange={load} />
        <View style={styles.block}>
          <Text style={common.label}>NAME</Text>
          <TextInput style={common.input} value={name} onChangeText={setName} autoComplete="name" />
        </View>
        <View style={styles.block}>
          <Text style={common.label}>YEAR</Text>
          <View style={styles.years}>
            {MEMBER_CHOICES.map((option) => (
              <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ selected: year === option.value }} onPress={() => setYear(option.value)} style={[styles.year, year === option.value && styles.yearOn]}>
                <Text style={[styles.yearText, year === option.value && styles.yearTextOn]}>{option.label.replace(' year', '')}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {message ? <Text style={common.link}>{message}</Text> : null}
        <Button title="Save" disabled={!name.trim() || !year} onPress={() => run(async () => {
          await api('/me', 'PUT', { name, ...memberFromChoice(year, Date.now() / 1000) });
          setMessage('Saved.');
          await load();
        })} />
      </View>

      {error ? <Text style={common.error}>{error}</Text> : null}
      <Button title="Sign out" variant="danger" onPress={async () => { await clearSession(); router.replace('/login'); }} />
      <DeleteAccount me={me} onChange={load} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: theme.gutter, paddingTop: 48, gap: 12 },
  flex: { flex: 1 },
  block: { gap: 6 },
  handle: { gap: 8, minHeight: 44 },
  platformTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  platformCode: { color: theme.ink, fontFamily: theme.font.monoBold, fontSize: 13 },
  username: { color: theme.lime, fontFamily: theme.font.monoBold, fontSize: 18 },
  warning: { padding: 12, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: theme.sunLine, backgroundColor: theme.sunTint, color: theme.sunText, fontFamily: theme.font.regular, fontSize: 13 },
  verify: { gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.sunLine, backgroundColor: theme.sunTint },
  underline: { textDecorationLine: 'underline' },
  reason: { height: 96, paddingTop: 12, textAlignVertical: 'top' },
  verifyText: { color: theme.sunText, fontFamily: theme.font.regular, fontSize: 13 },
  years: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  year: { flexBasis: '30%', flexGrow: 1, height: 48, borderRadius: 14, borderWidth: 1, borderColor: theme.line, alignItems: 'center', justifyContent: 'center' },
  yearOn: { backgroundColor: theme.lime, borderColor: theme.lime },
  yearText: { color: theme.text, fontFamily: theme.font.bold, fontSize: 14 },
  yearTextOn: { color: theme.ink },
});
