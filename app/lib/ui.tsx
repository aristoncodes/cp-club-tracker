import { Feather } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { divisionLabel, PRACTICE_LABELS, type PracticeStatus } from 'shared/divisions';
import { HANDLE_HELP } from 'shared/judges';
import type { Platform } from 'shared/types';
import { ratingColor } from 'shared/rating-color';
import { REASONS } from 'shared/reasons';
import { formatIST } from 'shared/time';
import { theme } from '../theme';
import type { Contest } from './api';

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'onViolet' | 'danger' | 'warning' | 'white';
  disabled?: boolean;
  flex?: boolean;
};

const BUTTON_STYLES = {
  primary: { fill: theme.lime, text: theme.ink, outline: undefined },
  warning: { fill: theme.sun, text: theme.ink, outline: undefined },
  white: { fill: theme.white, text: theme.ink, outline: undefined },
  secondary: { fill: undefined, text: theme.text, outline: theme.line },
  onViolet: { fill: undefined, text: theme.white, outline: theme.violetSoft },
  danger: { fill: undefined, text: theme.pink, outline: theme.pink },
};

export function Button({ title, onPress, variant = 'primary', disabled, flex }: ButtonProps) {
  const look = BUTTON_STYLES[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, flex && styles.flex, look.fill ? { backgroundColor: look.fill } : { borderWidth: 2, borderColor: look.outline }, disabled && styles.disabled]}
    >
      <Text style={[styles.buttonText, { color: look.text }]}>{title}</Text>
    </Pressable>
  );
}

export function Rating({ value, children }: { value: number | null; children?: ReactNode }) {
  return <Text style={[styles.rating, { color: ratingColor(value ?? 0) }]}>{children ?? value ?? '—'}</Text>;
}

export function RatingChip({ value, estimated }: { value: number; estimated?: boolean }) {
  return <View style={styles.chip}><Rating value={value}>{estimated ? `~${value}` : value}</Rating></View>;
}

const AVATAR_COLORS = [theme.lime, theme.pink, theme.sun, theme.sky, theme.lilac, theme.orange];

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.[0] ?? '?'}${parts.length > 1 ? parts[parts.length - 1][0] : ''}`.toUpperCase();
}

export function Avatar({ userId, name, size = 38 }: { userId: number; name: string; size?: number }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: AVATAR_COLORS[userId % AVATAR_COLORS.length] }]}>
      <Text style={[styles.avatarText, { fontSize: size * 0.34 }]}>{initials(name)}</Text>
    </View>
  );
}

export function AvatarButton({ userId, name }: { userId: number; name: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => router.push('/profile')}>
      <Avatar userId={userId} name={name} size={44} />
    </Pressable>
  );
}

export function SectionTabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sectionScroll} contentContainerStyle={styles.sectionTrack} accessibilityRole="tablist">
      {tabs.map((tab) => (
        <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: value === tab.id }} style={[styles.sectionTab, value === tab.id && styles.sectionTabOn]} onPress={() => onChange(tab.id)}>
          <Text style={[styles.sectionText, value === tab.id && styles.sectionTextOn]}>{tab.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function StreakPill({ streak }: { streak: number }) {
  return (
    <View style={styles.streak} accessibilityLabel={`Solve streak: ${streak} days`}>
      <Feather name="zap" size={15} color={theme.ink} />
      <Text style={styles.streakText}>{streak}</Text>
    </View>
  );
}

export function BellButton({ unread }: { unread: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={unread ? `Announcements, ${unread} unread` : 'Announcements'} style={styles.bell} onPress={() => router.push('/announcements')}>
      <Feather name="bell" size={20} color={theme.text} />
      {unread > 0 ? <View style={styles.bellDot} /> : null}
    </Pressable>
  );
}

export function openLink(link: string): void {
  if (link.startsWith('/')) router.push(link as Href);
  else Linking.openURL(link);
}

export function ProgressBar({ percent, color = theme.lime }: { percent: number; color?: string }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { backgroundColor: color, width: `${Math.max(0, Math.min(100, percent))}%` }]} />
    </View>
  );
}

export function ScreenHeader({ title, centred, right }: { title: string; centred?: boolean; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={styles.headerButton}>
        <Feather name="chevron-left" size={26} color={theme.text} />
      </Pressable>
      <Text style={[centred ? styles.headerCentred : styles.headerTitle]} numberOfLines={1}>{title}</Text>
      <View style={styles.headerButton}>{right}</View>
    </View>
  );
}

const PILLS = {
  lime: { backgroundColor: theme.limeTint, color: theme.lime },
  sun: { backgroundColor: theme.sunTint, color: theme.sunText },
  pink: { backgroundColor: theme.pinkTint, color: theme.pinkText },
  violet: { backgroundColor: theme.violetTint, color: theme.violetSoft },
  muted: { backgroundColor: theme.card2, color: theme.muted },
};

export function Pill({ tone, label }: { tone: keyof typeof PILLS; label: string }) {
  const { backgroundColor, color } = PILLS[tone];
  return <View style={[styles.pill, { backgroundColor }]}><Text style={[styles.pillText, { color }]}>{label}</Text></View>;
}

// A pill that opens a bottom sheet of choices. With `empty`, the sheet starts with "Any" and a chosen value lights the pill.
export function SelectPill({ label, value, options, empty, onChange }: { label: string; value: string; options: [string, string][]; empty?: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const active = empty !== undefined && value !== empty;
  const current = options.find(([v]) => v === value)?.[1];
  return (
    <>
      <Pressable accessibilityRole="button" style={[styles.select, active && styles.selectOn]} onPress={() => setOpen(true)}>
        <Text style={[styles.selectText, active && { color: theme.lime }]} numberOfLines={1}>{current ? `${label}: ${current}` : label}</Text>
      </Pressable>
      <Modal transparent animationType="slide" visible={open} onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent}>
          <Text style={common.heading}>{label}</Text>
          {(empty === undefined ? options : [[empty, 'Any'] as [string, string], ...options]).map(([v, text]) => (
            <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: v === value }} style={styles.option} onPress={() => { onChange(v); setOpen(false); }}>
              <Text style={[common.text, v === value && { color: theme.lime, fontFamily: theme.font.bold }]}>{text}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Modal>
    </>
  );
}

const PRACTICE_TONES = { not_member: 'muted', active: 'lime', inactive: 'pink' } as const;

export function StandingTags({ division, practice }: { division: number; practice: PracticeStatus }) {
  return (
    <>
      <Pill tone="muted" label={divisionLabel(division)} />
      <Pill tone={PRACTICE_TONES[practice]} label={PRACTICE_LABELS[practice]} />
    </>
  );
}

export function ErrorLine({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={{ gap: 8, alignItems: 'flex-start' }}>
      <Text style={[common.error, { color: theme.pinkText }]}>{message}</Text>
      {onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: 8 }}>
      {Array.from({ length: rows }, (_, i) => <View key={i} style={styles.skeletonRow} />)}
    </View>
  );
}

export function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
      hitSlop={8}
      onPress={() => onChange(!on)}
      style={[styles.toggle, { backgroundColor: on ? theme.lime : theme.line, alignItems: on ? 'flex-end' : 'flex-start' }]}
    >
      <View style={[styles.knob, { backgroundColor: on ? theme.ink : theme.muted }]} />
    </Pressable>
  );
}

const PLATFORM_COLORS: Record<string, string> = { cf: theme.cfBlue, cc: theme.orange, atcoder: theme.text, leetcode: theme.sun, cses: '#C4B5FD', spoj: '#4ADE80', vjudge: '#FF8FBF', uva: '#7DD3FC' };
export const PLATFORM_NAMES: Record<string, string> = { cf: 'Codeforces', cc: 'CodeChef', leetcode: 'LeetCode', atcoder: 'AtCoder', cses: 'CSES', spoj: 'SPOJ', vjudge: 'VJudge', uva: 'UVa' };
export const platformColor = (platform: string) => PLATFORM_COLORS[platform] ?? theme.text;

export function HandleHelp({ platform }: { platform: Platform }) {
  const [open, setOpen] = useState(false);
  const { howTo, verify } = HANDLE_HELP[platform];
  return (
    <View style={{ gap: 4 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8} onPress={() => setOpen(!open)}>
        <Text style={common.link}>{open ? 'Hide' : 'How do I find it?'}</Text>
      </Pressable>
      {open ? (
        <>
          {howTo.map((step, i) => <Text key={step} style={common.small}>{i + 1}. {step}</Text>)}
          <Text style={common.small}><Text style={common.bold}>Verification:</Text> {verify}</Text>
        </>
      ) : null}
    </View>
  );
}

const RSVP_PILLS: Record<string, ReactNode> = {
  yes: <Pill tone="lime" label="Going" />,
  no: <Pill tone="pink" label="Can't make it" />,
};

export function ContestRow({ contest }: { contest: Contest }) {
  const [date, time] = formatIST(contest.startAt).split(' · ');
  const [weekday, day] = date.split(', ');
  return (
    <Pressable style={styles.contestRow} onPress={() => (contest.kind === 'virtual' ? router.push({ pathname: '/virtual/[id]', params: { id: String(contest.id) } }) : Linking.openURL(contest.url))}>
      <View style={[styles.dateTile, contest.kind === 'virtual' && { backgroundColor: theme.violet }]}>
        <Text style={[styles.dateWeekday, contest.kind === 'virtual' && { color: theme.violetPale }]}>{weekday.toUpperCase()}</Text>
        <Text style={[styles.dateDay, contest.kind === 'virtual' && { color: theme.white }]}>{day.split(' ')[0]}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={styles.contestName} numberOfLines={1}>{contest.name}</Text>
        <Text style={common.small}><Text style={{ color: contest.kind === 'virtual' ? theme.violetSoft : platformColor(contest.platform) }}>{contest.kind === 'virtual' ? 'CLUB VIRTUAL' : PLATFORM_NAMES[contest.platform]}</Text> · {time}</Text>
      </View>
      {contest.mandatory ? <Pill tone="sun" label="★ Must attend" /> : null}
      {contest.canRsvp === 0 ? null : RSVP_PILLS[contest.rsvp ?? ''] ?? <Pill tone="muted" label="Not answered" />}
    </Pressable>
  );
}

export function CellMark({ status, reasonType }: { status: string | null; reasonType: string | null }) {
  if (!status) return <View style={[styles.cell, { backgroundColor: theme.card2 }]} />;
  if (status === 'present') return <View style={[styles.cell, { backgroundColor: theme.lime }]}><Text style={styles.cellText}>✓</Text></View>;
  if (status === 'excused') return <View style={[styles.cell, { backgroundColor: '#13263A' }]}><Text style={[styles.cellText, { color: '#7DD3FC' }]}>X</Text></View>;
  if (!reasonType) return <View style={[styles.cell, styles.cellPending]}><Text style={[styles.cellText, { color: theme.sun }]}>?</Text></View>;
  return <View style={[styles.cell, { backgroundColor: theme.pink }]}><Text style={styles.cellText}>{REASONS.find((r) => r.id === reasonType)?.letter ?? 'O'}</Text></View>;
}

export const common = StyleSheet.create({
  title: { color: theme.text, fontFamily: theme.font.display, fontSize: 30, letterSpacing: -0.9 },
  heading: { color: theme.text, fontFamily: theme.font.display, fontSize: 18, letterSpacing: -0.3 },
  label: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 11, letterSpacing: 0.8 },
  text: { color: theme.text, fontFamily: theme.font.regular, fontSize: 14 },
  bold: { color: theme.text, fontFamily: theme.font.bold, fontSize: 14 },
  muted: { color: theme.muted, fontFamily: theme.font.regular, fontSize: 14 },
  small: { color: theme.muted, fontFamily: theme.font.regular, fontSize: 12 },
  error: { color: theme.pink, fontFamily: theme.font.regular, fontSize: 14 },
  link: { color: theme.lime, fontFamily: theme.font.bold, fontSize: 13 },
  card: { gap: 10, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  input: { height: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card, color: theme.text, fontFamily: theme.font.regular, fontSize: 16 },
  mono: { fontFamily: theme.font.monoBold },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});

const styles = StyleSheet.create({
  skeletonRow: { height: 56, borderRadius: 16, backgroundColor: theme.card2 },
  rating: { fontFamily: theme.font.monoBold, fontSize: 13 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: theme.card2 },
  button: { height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  flex: { flex: 1 },
  disabled: { opacity: 0.5 },
  buttonText: { fontFamily: theme.font.bold, fontSize: 15 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: theme.ink, fontFamily: theme.font.bold },
  sectionScroll: { flexGrow: 0 },
  sectionTrack: { gap: 4, padding: 4, borderRadius: 999, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  sectionTab: { minHeight: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', borderRadius: 999 },
  sectionTabOn: { backgroundColor: theme.lime },
  sectionText: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 14 },
  sectionTextOn: { color: theme.ink },
  streak: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 38, paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.sun },
  streakText: { color: theme.ink, fontFamily: theme.font.monoHeavy, fontSize: 14 },
  bell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card },
  bellDot: { position: 'absolute', top: 9, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: theme.pink },
  track: { height: 10, borderRadius: 999, backgroundColor: theme.card2, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, color: theme.text, fontFamily: theme.font.display, fontSize: 24, letterSpacing: -0.6 },
  headerCentred: { flex: 1, textAlign: 'center', color: theme.text, fontFamily: theme.font.bold, fontSize: 16 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontFamily: theme.font.bold, fontSize: 11 },
  select: { minHeight: 40, maxWidth: '100%', paddingHorizontal: 14, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: theme.line, backgroundColor: theme.card2 },
  selectOn: { borderColor: theme.limeLine, backgroundColor: theme.limeTint },
  selectText: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { flexGrow: 0, maxHeight: '70%', borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: theme.card },
  sheetContent: { padding: theme.gutter, paddingBottom: 28 },
  option: { minHeight: 48, justifyContent: 'center' },
  toggle: { width: 52, height: 30, padding: 3, borderRadius: 15 },
  knob: { width: 24, height: 24, borderRadius: 12 },
  contestRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 },
  dateTile: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card2 },
  dateWeekday: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 9 },
  dateDay: { color: theme.text, fontFamily: theme.font.monoHeavy, fontSize: 15 },
  contestName: { color: theme.text, fontFamily: theme.font.bold, fontSize: 14 },
  cell: { width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  cellPending: { borderWidth: 2, borderStyle: 'dashed', borderColor: theme.sun },
  cellText: { color: theme.ink, fontFamily: theme.font.monoHeavy, fontSize: 12 },
});
