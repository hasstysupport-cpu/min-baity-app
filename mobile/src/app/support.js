// الدعم والبلاغات — one screen both sides of a ride reach: the rider when
// something went wrong on the way, the driver when a customer or a payment did.
//
// The ride id travels with the report when there is one, so the office opens it
// with the trip in front of it instead of writing back to ask which trip.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../components/Icon';
import { ErrorNote, Txt } from '../components/ui';
import { getMySupportReports, submitSupportReport } from '../lib/api';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { useReloadOnFocus } from '../lib/useReloadOnFocus';

const CATEGORIES = [
  { id: 'ride', label: 'مشكلة في المشوار' },
  { id: 'driver', label: 'مشكلة مع السواق' },
  { id: 'payment', label: 'فلوس أو حساب' },
  { id: 'account', label: 'حسابي' },
  { id: 'suggestion', label: 'اقتراح' },
];

// What the office's status means, in the person's own words. A ticket with no
// explanation is worse than no ticket, so the screen always says where it is.
const STATUS = {
  open: { label: 'وصلنا', tone: COLORS.warn },
  fixing: { label: 'بنشتغل عليه', tone: COLORS.orange },
  closed: { label: 'اتحل', tone: COLORS.ok },
};

function shortDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${date.getDate()}/${date.getMonth() + 1}`;
}

export default function Support() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { rideId, role } = useLocalSearchParams();

  const [category, setCategory] = useState('ride');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [tickets, setTickets] = useState([]);

  // His earlier reports, so a ticket he sent yesterday is not lost the moment he
  // closes the screen. Read straight from the table he wrote to.
  const loadTickets = useCallback(async () => {
    try {
      const rows = await getMySupportReports(10);
      setTickets(rows || []);
    } catch {
      setTickets([]);
    }
  }, []);

  useReloadOnFocus(loadTickets);

  const send = async () => {
    setError('');
    setBusy(true);
    try {
      await submitSupportReport({ rideId, category, message, role: role || 'customer' });
      setSent(true);
      setMessage('');
      await loadTickets();
    } catch (caught) {
      setError(caught.message || 'مش عارفين نبعت البلاغ دلوقتي، جرّب تاني');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt size={19} weight="bold">
            الدعم والبلاغات
          </Txt>
          <Txt size={12} color={COLORS.muted}>
            اكتب اللي حصل وهنرجعلك على رقمك
          </Txt>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: SPACE.xxl + insets.bottom, gap: SPACE.md }}>
        {error ? <ErrorNote message={error} /> : null}

        {sent ? (
          <View style={styles.card} testID="support-sent">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
              <Icon name="checkmark-circle" size={22} color={COLORS.ok} />
              <Txt size={15} weight="bold" color={COLORS.ok}>
                وصلنا بلاغك
              </Txt>
            </View>
            <Txt size={12} color={COLORS.muted} style={{ marginTop: SPACE.sm, lineHeight: 20 }}>
              البلاغ اتبعت مع رقم المشوار، وهنكلمك على رقمك لو محتاجين تفاصيل.
            </Txt>
            <Pressable onPress={() => router.back()} style={[styles.primary, { marginTop: SPACE.md }]}>
              <Txt size={14} weight="bold" color={COLORS.onPrimary}>
                تمام، ارجع
              </Txt>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Txt size={13} weight="semi">
                نوع المشكلة
              </Txt>
              <View style={styles.chips}>
                {CATEGORIES.map((item) => {
                  const active = category === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => setCategory(item.id)}
                      style={[styles.chip, active && styles.chipActive]}
                      testID={`support-${item.id}`}
                    >
                      <Txt size={12} weight={active ? 'bold' : 'regular'} color={active ? COLORS.onPrimary : COLORS.ink}>
                        {item.label}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.card}>
              <Txt size={13} weight="semi">
                التفاصيل
              </Txt>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="مثال: السواق طلب فلوس زيادة على الأجرة"
                placeholderTextColor={COLORS.faint}
                multiline
                style={styles.input}
                textAlign="right"
                testID="support-message"
              />
              {rideId ? (
                <Txt size={11} color={COLORS.faint} style={{ marginTop: SPACE.xs }}>
                  البلاغ هيتبعت مع رقم المشوار
                </Txt>
              ) : null}
            </View>

            <Pressable onPress={send} disabled={busy} style={[styles.primary, busy && { opacity: 0.6 }]} testID="support-send">
              <Txt size={14} weight="bold" color={COLORS.onPrimary}>
                {busy ? 'بنبعت...' : 'ابعت البلاغ'}
              </Txt>
            </Pressable>
          </>
        )}

        {tickets.length ? (
          <View style={styles.card} testID="support-tickets">
            <Txt size={13} weight="semi">
              بلاغاتي
            </Txt>
            {tickets.map((ticket) => {
              const state = STATUS[ticket.status] || STATUS.open;
              const kind = CATEGORIES.find((item) => item.id === ticket.category);
              return (
                <Pressable
                  key={ticket.id}
                  style={styles.ticket}
                  onPress={() => router.push(`/support/${ticket.id}`)}
                  accessibilityRole="button"
                  testID={`support-ticket-${ticket.status}`}
                >
                  <View style={styles.ticketHead}>
                    <View style={[styles.statusPill, { borderColor: state.tone }]}>
                      <Txt size={10} weight="semi" color={state.tone}>
                        {state.label}
                      </Txt>
                    </View>
                    <Txt size={12} weight="semi" style={{ flex: 1, textAlign: 'right' }}>
                      {kind ? kind.label : 'بلاغ'}
                    </Txt>
                    <Txt size={10} color={COLORS.faint}>
                      {shortDate(ticket.created_at)}
                    </Txt>
                  </View>
                  <Txt size={12} color={COLORS.muted} numberOfLines={2} style={{ marginTop: 4, textAlign: 'right' }}>
                    {ticket.message}
                  </Txt>
                  {ticket.status_note ? (
                    <Txt size={11} color={state.tone} style={{ marginTop: 4, textAlign: 'right' }}>
                      {ticket.status_note}
                    </Txt>
                  ) : null}
                  <Txt size={11} color={COLORS.accent} style={{ marginTop: 6, textAlign: 'right' }}>
                    شوف الرد
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.lg, padding: SPACE.lg, borderWidth: 1, borderColor: COLORS.line },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.line },
  chipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  input: { marginTop: SPACE.sm, minHeight: 96, borderRadius: RADIUS.md, backgroundColor: COLORS.raised, color: COLORS.ink, padding: SPACE.md, textAlignVertical: 'top' },
  primary: { backgroundColor: COLORS.accent, borderRadius: RADIUS.md, paddingVertical: 14, alignItems: 'center' },
  ticket: { marginTop: SPACE.md, borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: SPACE.sm },
  ticketHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  statusPill: { borderWidth: 1, borderRadius: RADIUS.pill, paddingHorizontal: 8, paddingVertical: 2 },
});
