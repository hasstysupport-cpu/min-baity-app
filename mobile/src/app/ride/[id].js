// The customer's live ride screen: the road route, the captain once he takes the
// ride, and the status as it moves. Rides only, on the Flash palette.
//
// The customer no longer picks between offers: the first driver to accept gets
// the ride, and this screen watches the row until the trip is done.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { ErrorNote, Txt } from '../../components/ui';
import { cancelRide, getDriverLocation, getRide, pingRide } from '../../lib/api';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../lib/constants';
import { DEMO_LINE } from '../../lib/legal';
import { realtimeChannel, supabase } from '../../lib/supabase';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';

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

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row || null);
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

  return (
    <View style={styles.root}>
      <View style={{ height: 340 }}>
        <LiveMap
          height={340}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          fit={markers}
          center={captainPoint || { lat: ride.pickup_lat, lng: ride.pickup_lng }}
          zoom={15}
          interactive={false}
        />
        <Pressable onPress={() => router.replace('/')} style={[styles.back, { top: insets.top + SPACE.sm }]}>
          <Icon name="chevron-forward" size={20} color={COLORS.ink} />
        </Pressable>

        {routeInfo.points.length > 1 ? (
          <View style={styles.routePill}>
            <Txt size={11} weight="semi" color={COLORS.ink}>
              {[formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
          </View>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: SPACE.xxl }}>
        <View style={styles.demoLine}>
          <Icon name="information-circle-outline" size={13} color={COLORS.warn} />
          <Txt size={11} color={COLORS.warn} style={{ flex: 1, marginRight: 6 }}>
            {DEMO_LINE}
          </Txt>
        </View>

        <View style={styles.steps}>
          {STEPS.map((item, index) => (
            <View key={item.key} style={styles.step}>
              <View style={[styles.stepDot, index <= stepIndex && styles.stepDotOn]} />
              <Txt size={9} color={index <= stepIndex ? COLORS.ink : COLORS.faint} align="center" style={{ marginTop: 5 }}>
                {item.label}
              </Txt>
            </View>
          ))}
        </View>

        {ride.status === 'requested' ? (
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
              <ActivityIndicator color={COLORS.orange} size="small" />
              <Txt size={15} weight="semi">
                بنبعت طلبك للسواقين
              </Txt>
            </View>
            <Txt size={12} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
              أول سواق يقبل المشوار هيظهر هنا باسمه ونوع عربيته
            </Txt>
          </View>
        ) : ride.driver_id ? (
          <View style={[styles.card, styles.captainCard]}>
            <View style={styles.avatar}>
              <Icon name="car-sport" size={20} color={COLORS.orange} />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={15} weight="semi">
                {ride.providers?.name || 'السواق'}
              </Txt>
              <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
                {ride.providers?.vehicle_type === 'car' ? 'عربية' : 'توك توك'} · رقمه مش ظاهر
              </Txt>
            </View>
            <Pressable onPress={pingCaptain} style={styles.callBtn}>
              <Icon name="notifications-outline" size={17} color={COLORS.ink} />
            </Pressable>
          </View>
        ) : null}

        {pingedByDriver ? (
          <View style={[styles.card, styles.pingCard]}>
            <Icon name="megaphone" size={15} color={COLORS.orange} />
            <Txt size={12} weight="semi" color={COLORS.ink} style={{ flex: 1, marginRight: 6 }}>
              السواق وصل ومستنيك
            </Txt>
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.line}>
            <Icon name="ellipse" size={9} color={COLORS.orange} />
            <Txt size={14} weight="semi" style={{ flex: 1 }}>
              {ride.pickup_text || 'الاستلام'}
            </Txt>
          </View>
          <View style={styles.divider} />
          <View style={styles.line}>
            <Icon name="location" size={13} color={COLORS.accent} />
            <Txt size={14} weight="semi" style={{ flex: 1 }}>
              {ride.drop_text || 'الوصول'}
            </Txt>
          </View>
          <View style={styles.divider} />
          <View style={[styles.line, { justifyContent: 'space-between' }]}>
            <Txt size={12} color={COLORS.muted}>
              الأجرة
            </Txt>
            <Txt size={16} weight="bold" color={COLORS.ink}>
              {ride.final_price || ride.offered_price} ج.م
            </Txt>
          </View>
        </View>

        <ErrorNote message={error} />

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
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  demoLine: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warnSoft,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.25)',
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    marginBottom: SPACE.md,
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  back: {
    position: 'absolute',
    right: SPACE.md,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(22,22,26,0.92)',
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routePill: {
    position: 'absolute',
    bottom: SPACE.md,
    alignSelf: 'center',
    backgroundColor: 'rgba(22,22,26,0.94)',
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
  },
  steps: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: SPACE.lg },
  step: { alignItems: 'center', flex: 1 },
  stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.line },
  stepDotOn: { backgroundColor: COLORS.orange },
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
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  divider: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.sm },
  ghostBtn: {
    marginTop: SPACE.md,
    height: 50,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    marginTop: SPACE.md,
    height: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
