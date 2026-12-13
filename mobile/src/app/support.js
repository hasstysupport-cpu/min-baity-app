// الدعم والبلاغات — one screen both sides of a ride reach: the rider when
// something went wrong on the way, the driver when a customer or a payment did.
//
// The ride id travels with the report when there is one, so the office opens it
// with the trip in front of it instead of writing back to ask which trip.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../components/Icon';
import { ErrorNote, Txt } from '../components/ui';
import { submitSupportReport } from '../lib/api';
import { COLORS, RADIUS, SPACE } from '../lib/constants';

const CATEGORIES = [
  { id: 'ride', label: 'مشكلة في المشوار' },
  { id: 'driver', label: 'مشكلة مع السواق' },
  { id: 'payment', label: 'فلوس أو حساب' },
  { id: 'account', label: 'حسابي' },
  { id: 'suggestion', label: 'اقتراح' },
];

export default function Support() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { rideId, role } = useLocalSearchParams();

  const [category, setCategory] = useState('ride');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    setError('');
    setBusy(true);
    try {
      await submitSupportReport({ rideId, category, message, role: role || 'customer' });
      setSent(true);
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
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  input: { marginTop: SPACE.sm, minHeight: 96, borderRadius: RADIUS.md, backgroundColor: COLORS.raised, color: COLORS.ink, padding: SPACE.md, textAlignVertical: 'top' },
  primary: { backgroundColor: COLORS.primary, borderRadius: RADIUS.md, paddingVertical: 14, alignItems: 'center' },
});
