// The customer's live ride screen: the road route, the captain once he takes the
// ride, and the status as it moves. Rides only, on the Flash palette.
//
// The price is agreed between the two people on the ride: the customer may
// suggest his own number, drivers answer with theirs, and either side accepts.
// The platform never puts a fare of its own on this screen.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { ErrorNote, Txt } from '../../components/ui';
import {
  acceptRideOffer,
  cancelRide,
  getDriverLocation,
  getRide,
  getRideOffers,
  pingRide,
  suggestRidePrice,
} from '../../lib/api';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../lib/constants';
import { DEMO_LINE } from '../../lib/legal';
import { realtimeChannel, supabase } from '../../lib/supabase';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';

const { height: windowHeight } = Dimensions.get('window');

const STEPS = [
  { key: 'requested', label: 'بندور على سواق' },
  { key: 'accepted', label: 'السواق جاي' },
  { key: 'arriving', label: 'السواق وصل' },
  { key: 'started', label: 'في المشوار' },
  { key: 'completed', label: 'خلص' },
];

export default function RideScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [ride, setRide] = useState(null);
  const [captainPoint, setCaptainPoint] = useState(null);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [offers, setOffers] = useState([]);
  const [suggestDraft, setSuggestDraft] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row || null);
      if (row?.status === 'requested') setSuggestDraft(Number(row.offered_price) > 0 ? String(row.offered_price) : '');
      if (row?.driver_id) {
        const location = await getDriverLocation(row.driver_id).catch(() => null);
        setCaptainPoint(location ? { lat: location.lat, lng: location.lng } : null);
      } else {
        setCaptainPoint(null);
      }
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
    // The captain accepting shows up here in under a second; the poll is only a
    // fallback for a dropped socket.
    const channel = realtimeChannel(`ride-${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'rides', filter: `id=eq.${id}` },
        () => load(),
      )
      .subscribe();
    const timer = setInterval(load, 20000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [load, id]);

  // While the ride is open, the drivers' answers come in. Three seconds is
  // enough for a demo and costs one small query.
  useEffect(() => {
    if (!id || ride?.status !== 'requested') {
      setOffers([]);
      return undefined;
    }
    let alive = true;
    const tick = () => {
      getRideOffers(id)
        .then((rows) => {
          if (alive) setOffers(rows || []);
        })
        .catch(() => {});
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id, ride?.status]);

  const saveSuggestion = async () => {
    setError('');
    try {
      await suggestRidePrice(id, Number(suggestDraft) || 0);
      await load();
    } catch (caught) {
      setError(caught.message);
    }
  };

  const takeOffer = async (offer) => {
    setBusy(true);
    setError('');
    try {
      const updated = await acceptRideOffer(id, offer);
      if (!updated) setError('العرض ده مش متاح دلوقتي');
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusy(false);
    }
  };

  // The trip's own road route: pickup to drop.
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

  const pingCaptain = async () => {
    try {
      await pingRide(ride.id, 'customer');
      await load();
    } catch (caught) {
      setError(caught.message);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await cancelRide(ride.id);
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={COLORS.orange} />
      </View>
    );
  }

  if (!ride) {
    return (
      <View style={[styles.root, styles.center]}>
        <Txt size={14} color={COLORS.muted}>
          المشوار مش موجود
        </Txt>
      </View>
    );
  }

  const markers = [
    { id: 'pickup', lat: ride.pickup_lat, lng: ride.pickup_lng, type: 'pickup', label: ride.pickup_text || 'الاستلام' },
    { id: 'drop', lat: ride.drop_lat, lng: ride.drop_lng, type: 'drop', label: ride.drop_text || 'الوصول' },
  ];
  if (captainPoint) {
    markers.push({
      id: 'driver',
      lat: captainPoint.lat,
      lng: captainPoint.lng,
      type: 'driver',
      label: ride.providers?.name || 'السواق',
    });
  }

  const pingedByDriver =
    ride.driver_pinged_at && Date.now() - new Date(ride.driver_pinged_at).getTime() < 3 * 60 * 1000;
  const stepIndex = STEPS.findIndex((item) => item.key === ride.status);
  const active = ['requested', 'accepted', 'arriving', 'started'].includes(ride.status);

  // The map is the top of the screen and the sheet owns everything below it, so
  // the screen is full at every status instead of leaving black space.
  const mapHeight = Math.max(300, Math.round(windowHeight * 0.44));
  const statusLabel =
    ride.status === 'cancelled'
      ? 'المشوار اتلغى'
      : STEPS[Math.max(0, stepIndex)]?.label || 'المشوار';
  const statusLine = {
    requested: 'بندور على أقرب سواق ليك',
    accepted: 'السواق قبل المشوار وهو في السكة عليك',
    arriving: 'السواق مستنيك في نقطة الاستلام',
    started: 'إنت في المشوار دلوقتي',
    completed: 'وصلت بالسلامة',
    cancelled: 'المشوار اتلغى',
  }[ride.status] || '';

  return (
    <View style={styles.root}>
      <View style={{ height: mapHeight + insets.top, backgroundColor: COLORS.bg }}>
        <View style={{ marginTop: insets.top, flex: 1 }}>
        <LiveMap
          height={mapHeight}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          fit={markers}
          center={captainPoint || { lat: ride.pickup_lat, lng: ride.pickup_lng }}
          zoom={15}
          interactive={false}
          style={styles.map}
        />
        <Pressable onPress={() => router.replace('/')} style={[styles.back, { top: insets.top + SPACE.sm }]}>
          <Icon name="chevron-forward" size={20} color={COLORS.ink} />
        </Pressable>

        </View>

        {routeInfo.points.length > 1 ? (
          <View style={styles.routePill}>
            <Icon name="navigate" size={12} color={COLORS.ink} />
            <Txt size={12} weight="semi" color={COLORS.ink}>
              {[formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
          </View>
        ) : null}
      </View>

      <View style={styles.sheet}>
        <View style={styles.grabber} />

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.statusBlock}>
            <Txt size={22} weight="bold">
              {statusLabel}
            </Txt>
            <Txt size={12} color={COLORS.muted} style={{ marginTop: 3 }}>
              {statusLine}
            </Txt>
          </View>

          <View style={styles.progress}>
            {STEPS.map((item, index) => (
              <View
                key={item.key}
                style={[
                  styles.segment,
                  index < stepIndex && styles.segmentDone,
                  index === stepIndex && styles.segmentActive,
                ]}
              />
            ))}
          </View>

          {ride.status === 'requested' ? (
            <>
              <View style={styles.card}>
                <Txt size={14} weight="semi" align="right">
                  سعر تقترحه
                </Txt>
                <View style={styles.suggestRow}>
                  <Pressable onPress={saveSuggestion} style={styles.suggestBtn}>
                    <Txt size={12} weight="bold" color="#FFFFFF">
                      حدّث
                    </Txt>
                  </Pressable>
                  <TextInput
                    value={suggestDraft}
                    onChangeText={(text) => setSuggestDraft(text.replace(/[^0-9]/g, '').slice(0, 4))}
                    onSubmitEditing={saveSuggestion}
                    keyboardType="number-pad"
                    placeholder="من غير سعر"
                    placeholderTextColor={COLORS.faint}
                    style={styles.suggestInput}
                    accessibilityLabel="سعر تقترحه"
                  />
                </View>
                <Txt size={11} color={COLORS.muted} style={{ marginTop: SPACE.sm }} align="right">
                  السواق بيرد بسعره، وانت تقبل اللي يعجبك. الدفع كاش بره التطبيق.
                </Txt>
              </View>

              {offers.length > 0 ? (
                <View style={styles.card}>
                  <Txt size={14} weight="semi" align="right">
                    عروض السواقين
                  </Txt>
                  {offers.map((offer) => (
                    <View key={offer.id} style={styles.offerRow}>
                      <Pressable
                        onPress={() => takeOffer(offer)}
                        disabled={busy}
                        style={[styles.offerBtn, busy && { opacity: 0.6 }]}
                        accessibilityLabel={`اقبل عرض ${offer.providers?.name || ''}`}
                      >
                        <Txt size={12} weight="bold" color="#FFFFFF">
                          قبول
                        </Txt>
                      </Pressable>
                      <View style={{ flex: 1, alignItems: 'flex-end', marginRight: SPACE.sm }}>
                        <Txt size={13} weight="semi" numberOfLines={1}>
                          {offer.providers?.name || 'سواق'}
                        </Txt>
                        <Txt size={10} color={COLORS.muted}>
                          {offer.providers?.vehicle_type === 'car' ? 'عربية' : 'توك توك'}
                          {offer.eta_min ? ` · ${offer.eta_min} دقيقة` : ''}
                        </Txt>
                      </View>
                      <Txt size={17} weight="bold" color={COLORS.ink}>
                        {offer.price}
                      </Txt>
                      <Txt size={10} color={COLORS.muted} style={{ marginRight: 3 }}>
                        ج.م
                      </Txt>
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
                    <ActivityIndicator color={COLORS.accent} size="small" />
                    <Txt size={15} weight="semi">
                      بنبعت طلبك للسواقين
                    </Txt>
                  </View>
                  <Txt size={12} color={COLORS.muted} style={{ marginTop: SPACE.sm }} align="right">
                    أول ما سواق يبعت سعره هتلاقيه هنا، تقبله أو تسيبه
                  </Txt>
                </View>
              )}
            </>
          ) : ride.driver_id ? (
            <View style={[styles.card, styles.captainCard]}>
              <View style={styles.avatar}>
                <Icon name="car-sport" size={20} color={COLORS.accent} />
              </View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt size={15} weight="semi">
                  {ride.providers?.name || 'السواق'}
                </Txt>
                <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
                  {ride.providers?.vehicle_type === 'car' ? 'عربية' : 'توك توك'} · رقمه مش ظاهر
                </Txt>
              </View>
              <Pressable onPress={pingCaptain} style={styles.callBtn} accessibilityLabel="نبّه السواق">
                <Icon name="notifications-outline" size={17} color={COLORS.ink} />
              </Pressable>
            </View>
          ) : null}

          {pingedByDriver ? (
            <View style={[styles.card, styles.pingCard]}>
              <Icon name="megaphone" size={15} color={COLORS.warn} />
              <Txt size={12} weight="semi" color={COLORS.ink} style={{ flex: 1, marginRight: 6 }}>
                السواق وصل ومستنيك
              </Txt>
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.line}>
              <View style={styles.dotPickup} />
              <Txt size={14} weight="semi" style={{ flex: 1 }} numberOfLines={1}>
                {ride.pickup_text || 'الاستلام'}
              </Txt>
            </View>
            <View style={styles.routeRail} />
            <View style={styles.line}>
              <View style={styles.dotDrop} />
              <Txt size={14} weight="semi" style={{ flex: 1 }} numberOfLines={1}>
                {ride.drop_text || 'الوصول'}
              </Txt>
            </View>
            <View style={styles.divider} />
            <View style={[styles.line, { justifyContent: 'space-between' }]}>
              <Txt size={12} color={COLORS.muted}>
                {ride.final_price ? 'الأجرة المتفق عليها' : 'الأجرة'}
              </Txt>
              <Txt size={18} weight="bold" color={COLORS.ink}>
                {ride.final_price ? `${ride.final_price} ج.م` : 'لسه مش متفقين'}
              </Txt>
            </View>
          </View>

          <View style={styles.demoLine}>
            <Icon name="information-circle-outline" size={13} color={COLORS.warn} />
            <Txt size={11} color={COLORS.warn} style={{ flex: 1, marginRight: 6 }}>
              {DEMO_LINE}
            </Txt>
          </View>

          <ErrorNote message={error} />
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
          {active && ride.status === 'requested' ? (
            <Pressable
              onPress={cancel}
              disabled={busy}
              style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.85 }]}
            >
              <Txt size={14} weight="semi" color={COLORS.danger}>
                إلغاء المشوار
              </Txt>
            </Pressable>
          ) : null}

          {!active ? (
            <Pressable onPress={() => router.replace('/')} style={styles.primaryBtn}>
              <Txt size={15} weight="bold" color="#FFFFFF">
                مشوار جديد
              </Txt>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  map: { borderRadius: 0, borderWidth: 0 },
  back: {
    position: 'absolute',
    right: SPACE.md,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderWidth: 1,
    borderColor: 'rgba(10,10,11,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  routePill: {
    position: 'absolute',
    // clear of the sheet, which overlaps the bottom of the map by 16
    bottom: 40,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(22,22,26,0.94)',
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
  },
  sheet: {
    flex: 1,
    marginTop: -SPACE.lg,
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: COLORS.line,
    paddingTop: SPACE.sm,
  },
  grabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.line,
    marginBottom: SPACE.md,
  },
  statusBlock: { alignItems: 'flex-end' },
  progress: { flexDirection: 'row', gap: 5, marginTop: SPACE.md, marginBottom: SPACE.lg },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: COLORS.line },
  segmentDone: { backgroundColor: 'rgba(217,33,41,0.45)' },
  segmentActive: { backgroundColor: COLORS.accent },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: SPACE.sm },
  suggestInput: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    color: COLORS.ink,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
  },
  suggestBtn: {
    paddingHorizontal: SPACE.md,
    height: 40,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  offerBtn: {
    paddingHorizontal: SPACE.md,
    height: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    marginBottom: SPACE.sm,
  },
  captainCard: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  pingCard: { flexDirection: 'row', alignItems: 'center', borderColor: 'rgba(253,189,3,0.45)' },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  dotPickup: { width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.orange, marginHorizontal: 2 },
  dotDrop: { width: 9, height: 9, borderRadius: 2, backgroundColor: COLORS.accent, marginHorizontal: 2 },
  routeRail: { width: 1, height: 14, backgroundColor: COLORS.line, marginRight: 6, marginVertical: 2 },
  divider: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.md },
  demoLine: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warnSoft,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 7,
    marginTop: SPACE.xs,
  },
  footer: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderColor: COLORS.line,
  },
  ghostBtn: {
    height: 50,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    height: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
