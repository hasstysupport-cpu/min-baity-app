// One incoming request, opened on its own screen.
//
// The list row is a summary. A driver deciding whether to take a job needs the
// same map the customer is looking at: both pins and the drawn road route, how
// far he is from the pickup, how long the trip is, and who he is going to pick
// up. The price controls stay here, so the row no longer has to be both a card
// and a set of buttons.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../../components/Button';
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
  sendDriverOffer,
} from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../../lib/constants';
import { useDialog } from '../../../components/DialogProvider';
import { DEMO_MODE, placeCall } from '../../../lib/demo';
import { haversineKm } from '../../../lib/format';
import { useNearbyDrivers } from '../../../lib/useNearbyDrivers';
import { fetchRoute, formatDistance, formatDuration } from '../../../lib/route';

export default function DriverRequestScreen() {
  const { show: showDialog } = useDialog();
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { height: windowHeight } = useWindowDimensions();
  const { markers: nearbyDriverMarkers } = useNearbyDrivers();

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
      if (row?.offered_price) setPrice(String(row.offered_price));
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

  const callEmergency = () => {
    if (DEMO_MODE) {
      showDialog({
        title: 'زر الطوارئ',
        body: 'زر الطوارئ مش شغال في النسخة التجريبية. لو في خطر حقيقي اتصل بالطوارئ من تليفونك.',
        confirmLabel: 'تمام',
        icon: 'shield-checkmark-outline',
      });
      return;
    }
    showDialog({
      title: 'زر الطوارئ',
      body: 'هنفتح لوحة الاتصال على رقم الطوارئ 123.',
      confirmLabel: 'اتصل بالطوارئ',
      cancelLabel: 'إلغاء',
      tone: 'danger',
      icon: 'shield-checkmark-outline',
      onConfirm: () => placeCall('123'),
    });
  };

  const accept = async () => {
    if (!provider?.id || !ride) return;
    setBusy(true);
    setError('');
    try {
      const accepted = await acceptRideAsDriver(ride.id, provider.id, Number(price) || ride.offered_price);
      if (!accepted) {
        setError('حد تاني سبقك على المشوار ده');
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
      await sendDriverOffer(ride.id, provider.id, value);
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

  const sheetHeight = Math.round(windowHeight * (windowHeight < 700 ? 0.68 : 0.6));
  const tripLine = routeInfo.source === 'same-place'
    ? 'نفس المكان'
    : [formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)].filter(Boolean).join(' • ');
  const drawMarkers = [...markers, ...nearbyDriverMarkers.filter((marker) => marker.id !== 'me')];

  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        <LiveMap
          height={windowHeight}
          markers={drawMarkers}
          route={routeInfo.points}
          routeEnds={false}
          fit={markers}
          center={{ lat: ride?.pickup_lat || FUWWAH.lat, lng: ride?.pickup_lng || FUWWAH.lng }}
          zoom={15}
          interactive={false}
          padding={{ top: 110, bottom: sheetHeight + 30, left: 16, right: 16 }}
          style={styles.mapFill}
        />
      </View>

      <Pressable
        onPress={() => router.back()}
        style={[styles.roundBtn, { top: insets.top + SPACE.sm, left: SPACE.md }]}
        accessibilityRole="button"
        accessibilityLabel="رجوع"
      >
        <Icon name="chevron-forward" size={20} color={COLORS.ink} />
      </Pressable>

      <Pressable
        onPress={callEmergency}
        style={[styles.roundBtn, styles.shieldBtn, { top: insets.top + SPACE.sm, right: SPACE.md }]}
        accessibilityRole="button"
        accessibilityLabel="زر الطوارئ"
      >
        <Icon name="shield-checkmark-outline" size={18} color={COLORS.accent} />
      </Pressable>

      <View style={[styles.sheet, { height: sheetHeight }]}>
        <View style={styles.grabber} />

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={COLORS.accent} />
          </View>
        ) : !ride ? (
          <View style={{ padding: SPACE.lg }}>
            <ErrorNote message="الطلب ده مش موجود" />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: SPACE.lg, paddingBottom: insets.bottom + SPACE.lg }}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.sheetHead}>
              <Txt variant="title" numberOfLines={1}>
                طلب جديد
              </Txt>
              <Txt variant="meta" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                {[ride.pickup_text || 'الاستلام', ride.drop_text || 'الوصول', tripLine].filter(Boolean).join(' • ')}
              </Txt>
            </View>

            {error ? (
              <View style={{ marginBottom: SPACE.sm }}>
                <ErrorNote message={error} onRetry={load} />
              </View>
            ) : null}

            {/* What he answers with, where his thumb already is. */}
            <View style={styles.offerCard}>
              <View style={styles.offerTop}>
                <View style={{ alignItems: 'flex-start' }}>
                  <Txt variant="micro" color={COLORS.muted}>
                    الزبون عارض
                  </Txt>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, marginTop: 2 }}>
                    <Txt variant="price" color={COLORS.orange}>
                      {Number(ride.offered_price) > 0 ? ride.offered_price : '—'}
                    </Txt>
                    <Txt variant="caption" color={COLORS.muted} style={{ paddingBottom: 2 }}>
                      ج.م
                    </Txt>
                  </View>
                </View>
                <View style={styles.chips}>
                  <View style={styles.chip}>
                    <Txt variant="micro" color={COLORS.muted}>
                      {toPickupM == null ? 'المسافة مش معروفة' : `${formatDistance(toPickupM)} منك`}
                    </Txt>
                  </View>
                  <View style={styles.chip}>
                    <Txt variant="micro" color={COLORS.muted}>
                      {tripLine || 'المشوار'}
                    </Txt>
                  </View>
                  <View style={styles.chip}>
                    <Txt variant="micro" color={COLORS.muted}>
                      كاش
                    </Txt>
                  </View>
                </View>
              </View>

              {Number(ride.offered_price) > 0 ? (
                <Button
                  label="اقبل سعره"
                  size="md"
                  onPress={accept}
                  disabled={busy}
                  style={{ marginTop: SPACE.sm }}
                />
              ) : null}

              <View style={{ marginTop: SPACE.sm, gap: SPACE.sm }}>
                <PriceField
                  label="سعرك انت (ج.م)"
                  value={price}
                  onChangeText={setPrice}
                  current={Number(ride.offered_price) || null}
                  hint="اكتب السعر اللي يرضيك، والزبون يرد عليك في المحادثة."
                />
                <Button
                  label="ابعت سعرك"
                  variant="secondary"
                  size="md"
                  onPress={offer}
                  disabled={busy}
                />
              </View>
            </View>

            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
                <View style={styles.avatar}>
                  <Txt variant="heading" color={COLORS.orange}>
                    {(customer.name || 'ز').slice(0, 1)}
                  </Txt>
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>
                    {customer.name}
                  </Txt>
                  {customer.phone ? (
                    <Txt variant="caption" color={COLORS.muted} style={{ writingDirection: 'ltr' }}>
                      {customer.phone}
                    </Txt>
                  ) : null}
                </View>
                {customer.phone ? (
                  <Pressable
                    onPress={() => placeCall(customer.phone, showDialog)}
                    style={styles.callBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`اتصل بالزبون ${customer.phone}`}
                  >
                    <Icon name="call" size={18} color={COLORS.accent} />
                  </Pressable>
                ) : null}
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
              <View style={styles.divider} />
              <View style={styles.row}>
                <Txt variant="caption" color={COLORS.muted}>
                  الوصول
                </Txt>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1, textAlign: 'left' }}>
                  {ride.drop_text || '—'}
                </Txt>
              </View>
            </View>

            <Txt variant="caption" color={COLORS.faint} align="center" style={{ marginTop: SPACE.sm }}>
              لو قبلت، الراكب بيشوف صورتك ونمرتك ورقمك.
            </Txt>
          </ScrollView>
        )}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  mapFill: { borderRadius: 0, borderWidth: 0 },
  roundBtn: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldBtn: { borderColor: COLORS.warnBorder },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.line,
    marginBottom: SPACE.sm,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderColor: COLORS.line,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: SPACE.sm,
  },
  sheetHead: { paddingBottom: SPACE.sm, alignItems: 'flex-end' },
  offerCard: {
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.raised,
    marginBottom: SPACE.sm,
  },
  offerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACE.sm },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1 },
  chip: {
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.sm },
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  back: { padding: 4 },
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
    marginBottom: SPACE.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.md },
  callRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: SPACE.sm },
  primaryBtn: {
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
