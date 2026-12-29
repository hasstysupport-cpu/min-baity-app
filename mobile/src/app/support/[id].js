// One report, and the thread under it: what the person wrote, what the office
// answered, and a box to answer back. The status is the office's to move; the
// words here are theirs and his, nothing else.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import { getMySupportReports, getSupportThread, replyToSupportReport } from '../../lib/api';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { useReloadOnFocus } from '../../lib/useReloadOnFocus';

const STATUS = {
  open: { label: 'وصلنا', tone: COLORS.warn },
  fixing: { label: 'بنشتغل عليه', tone: COLORS.orange },
  closed: { label: 'اتحل', tone: COLORS.ok },
};

const CATEGORIES = {
  ride: 'مشكلة في المشوار',
  driver: 'مشكلة مع السواق',
  payment: 'فلوس أو حساب',
  account: 'حسابي',
  suggestion: 'اقتراح',
};

function when(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${date.getDate()}/${date.getMonth() + 1} · ${time}`;
}

export default function SupportThread() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [report, setReport] = useState(null);
  const [replies, setReplies] = useState([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [mine, thread] = await Promise.all([
        getMySupportReports(30).catch(() => []),
        getSupportThread(id).catch(() => []),
      ]);
      setReport((mine || []).find((row) => row.id === id) || null);
      setReplies(thread || []);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useReloadOnFocus(load);

  const send = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    setError('');
    try {
      await replyToSupportReport({ reportId: id, body: draft });
      setDraft('');
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusy(false);
    }
  };

  const state = report ? STATUS[report.status] || STATUS.open : STATUS.open;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/support'))} hitSlop={12}>
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <Txt variant="heading">بلاغك</Txt>
        {report ? (
          <View style={[styles.pill, { borderColor: state.tone }]}>
            <Txt variant="caption" color={state.tone}>{state.label}</Txt>
          </View>
        ) : (
          <View style={{ width: 22 }} />
        )}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: insets.bottom + 120 }}>
          {report ? (
            <>
              <Txt variant="caption" color={COLORS.muted}>
                {CATEGORIES[report.category] || 'بلاغ'}
                {report.ride_id ? ' · مربوط بالمشوار' : ''}
              </Txt>
              <View style={[styles.bubble, styles.mine]}>
                <Txt variant="body">{report.message}</Txt>
                <Txt variant="caption" color={COLORS.faint} style={{ marginTop: 4 }}>{when(report.created_at)}</Txt>
              </View>
              {report.status_note ? (
                <Txt variant="caption" color={state.tone} style={{ marginTop: SPACE.sm, textAlign: 'right' }}>
                  {report.status_note}
                </Txt>
              ) : null}
            </>
          ) : (
            <Txt variant="caption" color={COLORS.muted}>البلاغ ده مش موجود.</Txt>
          )}

          {replies.map((row) => {
            const office = row.author_role === 'office';
            return (
              <View key={row.id} style={[styles.bubble, office ? styles.theirs : styles.mine]}>
                <Txt variant="body">{row.body}</Txt>
                <Txt variant="caption" color={COLORS.faint} style={{ marginTop: 4 }}>
                  {when(row.created_at)}{office ? ' · المكتب' : ''}
                </Txt>
              </View>
            );
          })}

          <ErrorNote message={error} />
        </ScrollView>
      )}

      <View style={[styles.composer, { paddingBottom: insets.bottom + SPACE.sm }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="اكتب ردك للمكتب"
          placeholderTextColor={COLORS.faint}
          style={styles.input}
          textAlign="right"
          testID="reply-text"
        />
        <Pressable
          onPress={send}
          disabled={busy}
          style={({ pressed }) => [styles.send, (busy || pressed) && { opacity: 0.85 }]}
          accessibilityRole="button"
          testID="reply-send"
        >
          <Txt variant="button" color={COLORS.onPrimary}>{busy ? '...' : 'ابعت'}</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.sm,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { borderWidth: 1, borderRadius: RADIUS.pill, paddingHorizontal: 10, paddingVertical: 3 },
  bubble: { marginTop: SPACE.sm, padding: SPACE.md, borderRadius: RADIUS.lg, borderWidth: 1 },
  mine: { backgroundColor: COLORS.card, borderColor: COLORS.line, alignItems: 'flex-end' },
  theirs: { backgroundColor: COLORS.raised, borderColor: COLORS.line, alignItems: 'flex-start' },
  composer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  input: {
    flex: 1,
    height: 46,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACE.md,
    color: COLORS.ink,
  },
  send: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.lg,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
