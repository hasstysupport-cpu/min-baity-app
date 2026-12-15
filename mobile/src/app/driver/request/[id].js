// One incoming request, opened on its own screen.
//
// The list row is a summary. A driver deciding whether to take a job needs the
// same map the customer is looking at: both pins and the drawn road route, how
// far he is from the pickup, how long the trip is, and who he is going to pick
// up. The price controls stay here, so the row no longer has to be both a card
// and a set of buttons.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../../components/Icon';
import LiveMap from '../../../components/LiveMap';
import { ErrorNote, Txt } from '../../../components/ui';
import PriceField from '../../../components/PriceField';
import {
  acceptRideAsDriver,
  getDriverLocation,
  getMyDriverProvider,
  getRide,
  getRideCustomerContact,
  sendRideMessage,
  sendRideOffer,
} from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../../lib/constants';
import { haversineKm } from '../../../lib/format';
import { fetchRoute, formatDistance, formatDuration } from '../../../lib/route';

export default function DriverRequestScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [ride, setRide] = useState(null);
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [provider, setProvider] = useState(null);
  const [myPoint, setMyPoint] = useState(null);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0, source: 'none' });
  const [price, setPrice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row || null);
      setPrice('');
      if (user?.id) {
        const mine = await getMyDriverProvider(user.id).catch(() => null);
        setProvider(mine || null);
        if (mine?.id) {
          const point = await getDriverLocation(mine.id).catch(() => null);
          setMyPoint(point || null);
        }
      }
      // Who he is picking up: one call, the customer's name and number, for a
      // ride the database agrees this driver may see (an open request, or his
      // own). Reading the profile row directly only ever came back empty,
      // because the profiles table belongs to the customer alone.
      const contact = await getRideCustomerContact(id).catch(() => null);
      setCustomer({ name: contact?.full_name || 'الزبون', phone: contact?.phone || '' });
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [id, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  // The same road route the customer's screen draws, from the same helper.
  useEffect(() => {
    if (!ride?.pickup_lat || !ride?.drop_lat) return undefined;
    let cancelled = false;
    fetchRoute(
      { lat: ride.pickup_lat, lng: ride.pickup_lng },
      { lat: ride.drop_lat, lng: ride.drop_lng },
    ).then((result) => {
      if (!cancelled) setRouteInfo(result);
    });
    return () => {
      cancelled = true;
    };
  }, [ride?.pickup_lat, ride?.pickup_lng, ride?.drop_lat, ride?.drop_lng]);

  const markers = useMemo(() => {
    if (!ride) return [];
    const list = [
      { id: 'pickup', lat: ride.pickup_lat, lng: ride.pickup_lng, type: 'pickup', label: ride.pickup_text || 'الاستلام' },
      { id: 'drop', lat: ride.drop_lat, lng: ride.drop_lng, type: 'drop', label: ride.drop_text || 'الوصول' },
    ];
    if (myPoint?.lat) {
      list.push({ id: 'me', lat: myPoint.lat, lng: myPoint.lng, type: 'driver', label: 'مكانك' });
    }
    return list;
  }, [ride, myPoint]);

  const toPickupM = useMemo(() => {
    if (!myPoint?.lat || !ride?.pickup_lat) return null;
    return haversineKm(
      { lat: myPoint.lat, lng: myPoint.lng },
      { lat: ride.pickup_lat, lng: ride.pickup_lng },
    ) * 1000;
  }, [myPoint, ride?.pickup_lat, ride?.pickup_lng]);

  const accept = async () => {
    if (!provider?.id || !ride) return;
    setBusy(true);
    setError('');
    try {
      const accepted = await acceptRideAsDriver(ride, provider.id);
      if (!accepted) {
        setError('الطلب اتغيّر أو مبقاش متاح. راجع التفاصيل تاني.');
        await load();
        return;
      }
      router.replace(`/driver/trip/${ride.id}`);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusy(false);
    }
  };

  const offer = async () => {
    if (!provider?.id || !ride) return;
    const value = Number(price);
    if (!value || value <= 0) {
      setError('اكتب السعر اللي عايزه الأول');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await sendRideOffer(ride.id, provider.id, value);
      // His own line in his own thread. Without it the rider opened a chat with
      // a driver who had named a price and found an empty page, and the only
      // words in the conversation belonged to the demo driver.
      await sendRideMessage({
        rideId: ride.id,
        role: 'driver',
        body: `أنا أوديك بـ ${value} جنيه يا باشا.`,
      }).catch(() => {});
      router.back();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusy(false);
    }
  };

  const mapHeight = 208;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityLabel="رجوع">
          <Icon name="arrow-back" size={20} color={COLORS.ink} />
        </Pressable>
        <Txt variant="title">طلب جديد</Txt>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : ride && ride.status !== 'requested' ? (
        <View style={{ padding: SPACE.lg }}>
          <Txt variant="bodyStrong">الطلب ده مبقاش متاح</Txt>
          <Pressable accessibilityRole="button" style={[styles.primaryBtn, { marginTop: SPACE.md }]} onPress={() => router.back()}>
            <Txt variant="button" color={COLORS.onPrimary}>ارجع للطلبات</Txt>
          </Pressable>
        </View>
      ) : !ride ? (
        <View style={{ padding: SPACE.lg }}>
          <ErrorNote message={error || "الطلب ده مش موجود"} onRetry={load} />
        </View>
      ) : (
        <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xl }}>
          <LiveMap
            height={mapHeight}
            markers={markers}
            route={routeInfo.points}
            routeEnds={false}
            fit={markers}
            center={{ lat: ride.pickup_lat, lng: ride.pickup_lng }}
            zoom={15}
            interactive={false}
          />
          {routeInfo.points.length > 1 || routeInfo.source === 'same-place' ? (
            <View style={styles.routePill}>
              <Txt variant="meta" color={COLORS.muted}>
                {routeInfo.source === 'same-place'
                  ? 'الانطلاق والوصول نفس المكان'
                  : [formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)]
                      .filter(Boolean)
                      .join(' · ')}
              </Txt>
            </View>
          ) : null}

          <View style={{ paddingHorizontal: SPACE.lg, gap: SPACE.md, marginTop: SPACE.md }}>
            {error ? <ErrorNote message={error} onRetry={load} /> : null}

            <View style={styles.card}>
              <Txt variant="meta" color={COLORS.muted}>
                الزبون
              </Txt>
              <Txt variant="bodyStrong" style={{ marginTop: 4 }}>
                {customer.name}
              </Txt>
              {customer.phone ? (
                <Pressable
                  onPress={() => Linking.openURL(`tel:${customer.phone}`)}
                  style={styles.callRow}
                  accessibilityLabel={`اتصل بالزبون ${customer.phone}`}
                >
                  <Icon name="call" size={14} color={COLORS.accent} />
                  <Txt variant="caption" color={COLORS.accent} style={{ writingDirection: 'ltr' }}>
                    {customer.phone}
                  </Txt>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.card}>
              <View style={styles.row}>
                <Txt variant="caption" color={COLORS.muted}>
                  المسافة لمكان الاستلام
                </Txt>
                <Txt variant="bodyStrong">{toPickupM == null ? '—' : formatDistance(toPickupM)}</Txt>
              </View>
              <View style={[styles.row, { marginTop: SPACE.sm }]}>
                <Txt variant="caption" color={COLORS.muted}>
                  طول المشوار
                </Txt>
                <Txt variant="bodyStrong">
                  {routeInfo.points.length > 1
                    ? formatDistance(routeInfo.distanceM)
                    : routeInfo.source === 'same-place'
                      ? 'نفس المكان'
                      : '—'}
                </Txt>
              </View>
              <View style={[styles.row, { marginTop: SPACE.sm }]}>
                <Txt variant="caption" color={COLORS.muted}>
                  الوقت المتوقع
                </Txt>
                <Txt variant="bodyStrong">
                  {routeInfo.points.length > 1
                    ? formatDuration(routeInfo.durationS)
                    : routeInfo.source === 'same-place'
                      ? 'أقل من دقيقة'
                      : '—'}
                </Txt>
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.row}>
                <Txt variant="caption" color={COLORS.muted}>
                  الاستلام
                </Txt>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, textAlign: 'left' }}>
                  {ride.pickup_text || '—'}
                </Txt>
              </View>
              <View style={[styles.row, { marginTop: SPACE.sm }]}>
                <Txt variant="caption" color={COLORS.muted}>
                  الوصول
                </Txt>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, textAlign: 'left' }}>
                  {ride.drop_text || '—'}
                </Txt>
              </View>
            </View>

            <View style={styles.card}>
              {Number(ride.offered_price) > 0 ? (
                <>
                  <Txt variant="meta" color={COLORS.muted}>
                    الزبون عارض
                  </Txt>
                  <View style={[styles.row, { marginTop: 6 }]}>
                    <Txt variant="price" color={COLORS.orange}>
                      {ride.offered_price} ج.م
                    </Txt>
                    <Pressable
                      onPress={accept}
                      disabled={busy}
                      style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
                      accessibilityRole="button" accessibilityLabel={`اقبل سعر العميل ${ride.offered_price} جنيه`}
                    >
                      <Txt variant="bodyStrong" color={COLORS.onPrimary}>
                        اقبل سعر العميل
                      </Txt>
                    </Pressable>
                  </View>
                </>
              ) : null}

              <View style={{ marginTop: Number(ride.offered_price) > 0 ? SPACE.md : 0, gap: SPACE.sm }}>
                <PriceField
                  label="عرضك (ج.م)"
                  value={price}
                  onChangeText={setPrice}
                  current={Number(ride.offered_price) || null}
                  hint="إرسال العرض مش بيأكد المشوار. استنى موافقة العميل."
                />
                <Pressable
                  onPress={offer}
                  disabled={busy}
                  style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
                  accessibilityLabel="ابعت سعرك"
                >
                  <Txt variant="bodyStrong" color={COLORS.onPrimary}>
                    ابعت سعرك
                  </Txt>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  back: { padding: 13 },
  routePill: {
    position: 'absolute',
    top: 268,
    right: SPACE.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.md,
    paddingVertical: 4,
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md },
  callRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: SPACE.sm },
  primaryBtn: {
    minHeight: 46,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    color: COLORS.ink,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    textAlign: 'center',
    fontSize: 16,
  },
});
