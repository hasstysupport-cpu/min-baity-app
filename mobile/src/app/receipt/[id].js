// فاتورة المشوار — one ride, on one page, in the words a person uses.
//
// The history list says a ride happened; this says what it cost, who drove it,
// where it went and when, and it can be handed to someone else as text. A rider
// who shares a tuk-tuk with a neighbour, or who is owed the fare by his work,
// needs something to show, not a screen he has to screenshot.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import { getRide } from '../../lib/api';
import { COLORS, RADIUS, RIDE_STATUS_LABEL, SPACE, vehicleLabel } from '../../lib/constants';
import { formatDateTime, money, shortId } from '../../lib/format';

function Row({ label, value, strong }) {
  return (
    <View style={styles.row}>
      <Txt variant="caption" color={COLORS.muted}>
        {label}
      </Txt>
      <Txt variant={strong ? 'bodyStrong' : 'body'} numberOfLines={2} style={{ flex: 1, textAlign: 'left' }}>
        {value}
      </Txt>
    </View>
  );
}

export default function ReceiptScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [ride, setRide] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const row = await getRide(id);
      setRide(row || null);
      if (!row) setError('المشوار ده مش موجود');
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const fare = ride?.final_price ?? ride?.offered_price ?? 0;
  const driver = ride?.providers || null;
  const when = ride?.created_at ? formatDateTime(ride.created_at) : '';
  const status = RIDE_STATUS_LABEL[ride?.status] || ride?.status || '';

  // The same facts, as a line of text he can send to whoever is paying.
  const share = async () => {
    if (!ride) return;
    const lines = [
      `فاتورة مشوار — فلاش`,
      `${when}`,
      `من ${ride.pickup_text || 'الاستلام'} إلى ${ride.drop_text || 'الوصول'}`,
      `الأجرة: ${money(fare)} — كاش للسواق`,
      driver?.name ? `السواق: ${driver.name}${driver.plate ? ` — نمرة ${driver.plate}` : ''}` : '',
      `رقم المشوار: ${shortId(ride.id)}`,
    ].filter(Boolean);
    try {
      await Share.share({ message: lines.join('\n') });
    } catch {
      // Sharing is a convenience; a cancelled share sheet is not an error.
    }
  };

  // The same trip again, in one tap: the two ends and the fare the last one was
  // agreed at travel to the request screen, which stays the only place a ride is
  // ordered from. A morning ride and the ride home are the same two places every
  // day, and typing them again each time is the slowest thing in the app.
  const canRepeat = Boolean(ride?.pickup_lat && ride?.pickup_lng && ride?.drop_lat && ride?.drop_lng);
  const repeatRide = () => {
    if (!canRepeat) return;
    const query = [
      `fromLat=${ride.pickup_lat}`,
      `fromLng=${ride.pickup_lng}`,
      `fromText=${encodeURIComponent(ride.pickup_text || '')}`,
      `toLat=${ride.drop_lat}`,
      `toLng=${ride.drop_lng}`,
      `toText=${encodeURIComponent(ride.drop_text || '')}`,
      `vehicle=${encodeURIComponent(ride.vehicle || 'tuktuk')}`,
      `price=${encodeURIComponent(String(fare || ''))}`,
    ].join('&');
    router.push(`/ride/new?${query}`);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + SPACE.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="رجوع">
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt variant="subheading">فاتورة المشوار</Txt>
          <Txt variant="caption" color={COLORS.muted}>
            {status}
          </Txt>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, gap: SPACE.md, paddingBottom: insets.bottom + SPACE.xl }}>
          <View style={[styles.card, styles.fareCard]}>
            <Txt variant="caption" color={COLORS.muted}>
              الأجرة المتفق عليها
            </Txt>
            <Txt variant="display" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
              {money(fare)}
            </Txt>
            <Txt variant="micro" color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
              الدفع كاش للسواق. فلاش بتوصل الراكب بالسواق وبتتفقوا على السعر بينكم.
            </Txt>
          </View>

          <View style={styles.card}>
            <Row label="الانطلاق" value={ride?.pickup_text || 'الاستلام'} strong />
            <Row label="الوصول" value={ride?.drop_text || 'الوصول'} strong />
            <Row label="الوقت" value={when} />
            <Row label="رقم المشوار" value={shortId(ride?.id)} />
          </View>

          {driver ? (
            <View style={styles.card}>
              <Row label="السواق" value={driver.name || 'سواق'} strong />
              <Row label="النمرة" value={driver.plate || 'مش مسجلة'} />
              <Row label="العربية" value={vehicleLabel(driver.vehicle_type)} />
              {driver.phone ? <Row label="تليفونه" value={driver.phone} /> : null}
            </View>
          ) : null}

          <Pressable onPress={share} style={styles.shareBtn} accessibilityRole="button" accessibilityLabel="ابعت الفاتورة">
            <Icon name="share-social-outline" size={17} color={COLORS.onPrimary} />
            <Txt variant="bodyStrong" color={COLORS.onPrimary}>
              ابعت الفاتورة
            </Txt>
          </Pressable>

          {canRepeat ? (
            <Pressable
              onPress={repeatRide}
              style={styles.repeatBtn}
              accessibilityRole="button"
              accessibilityLabel="اطلب نفس المشوار تاني"
              testID="receipt-repeat"
            >
              <Icon name="navigate-outline" size={17} color={COLORS.primary} />
              <Txt variant="bodyStrong" color={COLORS.primary}>
                اطلب نفس المشوار تاني
              </Txt>
            </Pressable>
          ) : null}

          <ErrorNote message={error} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.lg,
    gap: SPACE.sm,
  },
  fareCard: { alignItems: 'flex-end' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md },
  repeatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 13,
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
  },
});
