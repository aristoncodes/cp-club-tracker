import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { judgeName, LOGGED_JUDGES, normaliseProblemLink } from 'shared/judges';
import { istDate } from 'shared/time';
import { theme } from '../theme';
import { api } from './api';
import { Button, common } from './ui';

export type LoggedRow = { loggedId: number; judge: string; name: string; url: string | null; solvedAt: number; rating: number | null; estimated: boolean; topics: string[]; solutionUrl: string | null };

// The Log a problem bottom sheet; with `row` it edits that logged problem.
export function LogSheet({ row, onClose, onSaved }: { row: LoggedRow | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    url: row?.url ?? '',
    judge: row && row.judge in LOGGED_JUDGES ? row.judge : 'usaco',
    name: row?.name ?? '',
    date: istDate(row?.solvedAt ?? Date.now() / 1000),
    rating: row?.rating ? String(row.rating) : '',
    topics: row?.topics.join(', ') ?? '',
    solutionUrl: row?.solutionUrl ?? '',
  });
  const [error, setError] = useState('');
  const link = form.url.trim() ? normaliseProblemLink(form.url) : null;
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change });
  const save = () => {
    const body: Record<string, unknown> = { url: form.url, judge: form.judge, name: form.name, date: form.date, solutionUrl: form.solutionUrl };
    const topics = form.topics.split(',').map((t) => t.trim()).filter(Boolean);
    // Left empty on a new problem, rating and topics are filled in from the problems we know.
    if (row || form.rating) body.rating = form.rating ? Number(form.rating) : null;
    if (row || topics.length) body.topics = topics;
    (row ? api(`/me/logged/${row.loggedId}`, 'PATCH', body) : api('/me/logged', 'POST', body)).then(onSaved).catch((err: Error) => setError(err.message));
  };
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior="padding">
        <ScrollView style={styles.sheet} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={common.heading}>{row ? 'Edit problem' : 'Log a problem'}</Text>
          <Text style={common.small}>For problems on sites we don't sync. They stay in your record and don't give points.</Text>
          <Text style={common.label}>PROBLEM LINK</Text>
          <TextInput style={common.input} value={form.url} onChangeText={(url) => set({ url })} placeholder="Paste the problem link" placeholderTextColor={theme.faint} autoCapitalize="none" autoCorrect={false} />
          {link ? <Text style={styles.chip}>{judgeName(link.judge)}{link.problemId ? ` · ${link.problemId}` : ''}</Text> : null}
          {link ? null : (
            <>
              <Text style={common.label}>JUDGE</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.judges}>
                {Object.entries(LOGGED_JUDGES).map(([value, name]) => (
                  <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: form.judge === value }} onPress={() => set({ judge: value })} style={[styles.judge, form.judge === value && styles.judgeOn]}>
                    <Text style={[styles.judgeText, form.judge === value && styles.judgeTextOn]}>{name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          )}
          {link?.problemId ? null : (
            <>
              <Text style={common.label}>PROBLEM NAME</Text>
              <TextInput style={common.input} value={form.name} onChangeText={(name) => set({ name })} />
            </>
          )}
          <Text style={common.label}>DATE SOLVED (YYYY-MM-DD)</Text>
          <TextInput style={[common.input, common.mono]} value={form.date} onChangeText={(date) => set({ date })} autoCapitalize="none" autoCorrect={false} />
          <Text style={common.label}>RATING (OPTIONAL)</Text>
          <TextInput style={common.input} value={form.rating} onChangeText={(rating) => set({ rating: rating.replace(/\D/g, '') })} keyboardType="number-pad" />
          {row?.estimated && form.rating === String(row.rating) ? <Text style={common.small}>from CP Ladder</Text> : null}
          <Text style={common.label}>TOPICS, SEPARATED BY COMMAS (OPTIONAL)</Text>
          <TextInput style={common.input} value={form.topics} onChangeText={(topics) => set({ topics })} />
          <Text style={common.label}>SOLUTION LINK (OPTIONAL)</Text>
          <TextInput style={common.input} value={form.solutionUrl} onChangeText={(solutionUrl) => set({ solutionUrl })} autoCapitalize="none" autoCorrect={false} />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Button title="Save" onPress={save} />
          <Button title="Cancel" variant="secondary" onPress={onClose} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { maxHeight: 620, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: theme.card },
  content: { gap: 8, padding: theme.gutter, paddingBottom: 28 },
  chip: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: theme.limeTint, color: theme.lime, fontFamily: theme.font.bold, fontSize: 13 },
  judges: { gap: 6 },
  judge: { minHeight: 40, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: theme.card2 },
  judgeOn: { backgroundColor: theme.lime },
  judgeText: { color: theme.muted, fontFamily: theme.font.bold, fontSize: 13 },
  judgeTextOn: { color: theme.ink },
  error: { color: theme.pinkText, fontFamily: theme.font.regular, fontSize: 14 },
});
