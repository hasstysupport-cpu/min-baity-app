// The trip screen for the driver: the road route, the customer, and the three
// buttons that move the ride from accepted to arriving to started to completed.
//
// The statuses are the ones the rides table already allows, and the driver may
// only touch a ride assigned to his own provider row, which the database checks.

import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../../components/Icon';
import LiveMap from '../../../components/LiveMap';
import { ErrorNote, Txt } from '../../../components/ui';
import {
  getMyDriverProvider,
  getRide,
  getRideCustomerName,
  pingRide,
  putDriverLocation,
  setRideStatus,
} from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../../lib/constants';
import { fetchRoute, formatDistance, formatDuration } from '../../../lib/route';

const { height: windowHeight } = Dimensions.get('window');

const NEXT = {
  accepted: { label: 'وصلت للعميل', to: 'arriving', hint: 'اضغط لما تكون عند العميل' },
  arriving: { label: 'بدأت المشوار', to: 'started', hint: 'اضغط لما العميل يركب' },
  started: { label: 'خلصت المشوار', to: 'completed', hint: 'اضغط لما توصل' },
};

const STEPS = [
  { key: 'accepted', label: 'استلمت' },
  { key: 'arriving', label: 'عند العميل' },
  { key: 'started', label: 'في المشوار' },
  { key: 'completed', label: 'خلص' },
];

export default function DriverTrip() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [ride, setRide] = useState(null);
  const [provider, setProvider] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0 });
  const [myPoint, setMyPoint] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Mount the map once the screen has finished sliding in. A WebView created
  // mid transition can end up with a drawing surface the phone never shows.
  const [mapMounted, setMapMounted] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setMapMounted(true), 450);
    return () => clearTimeout(timer);
  }, []);

  const watchRef = useRef(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row || null);
      if (row?.id) {
        const name = await getRideCustomerName(row.id).catch(() => null);
        setCustomer(name ? { full_name: name } : null);
      }
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!user?.id) return undefined;
    getMyDriverProvider(user.id)
      .then((row) => setProvider(row || null))
      .catch(() => setProvider(null));
    return undefined;
  }, [user?.id]);

  // Keep the customer's map honest while the trip is running.
  useEffect(() => {
    let alive = true;
    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted' || !provider?.id) return;
      watchRef.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 20 },
        (next) => {
          if (!alive) return;
          setMyPoint({ lat: next.coords.latitude, lng: next.coords.longitude });
          putDriverLocation(provider.id, {
            lat: next.coords.latitude,
            lng: next.coords.longitude,
            heading: next.coords.heading,
            online: true,
          }).catch(() => {});
        },
      );
    })();
    return () => {
      alive = false;
      if (watchRef.current) watchRef.current.remove();
    };
  }, [provider?.id]);

  // The route for this trip: pickup to drop, on the roads.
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

  const pingCustomer = async () => {
    try {
      await pingRide(ride.id, 'driver');
      await load();
    } catch (caught) {
      setError(caught.message);
    }
  };

  const advance = async () => {
    const step = NEXT[ride?.status];
    if (!step) return;
    setBusy(true);
    setError('');
    try {
      await setRideStatus(ride.id, step.to);
      if (step.to === 'completed') {
        router.replace('/driver');
        return;
      }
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

  // Same card height rule as the customer's ride screen, so both screens open
  // on the same size map instead of two different ones.
  const mapHeight = Math.max(300, Math.round(windowHeight * 0.44));

  const markers = [
    { id: 'pickup', lat: ride.pickup_lat, lng: ride.pickup_lng, type: 'pickup', label: ride.pickup_text || 'الاستلام' },
    { id: 'drop', lat: ride.drop_lat, lng: ride.drop_lng, type: 'drop', label: ride.drop_text || 'الوصول' },
  ];
  if (myPoint) {
    markers.push({ id: 'me', lat: myPoint.lat, lng: myPoint.lng, type: 'driver', label: 'موقعك' });
  }

  const pingedByCustomer =
    ride.customer_pinged_at && Date.now() - new Date(ride.customer_pinged_at).getTime() < 3 * 60 * 1000;
  const step = NEXT[ride.status];
  const stepIndex = STEPS.findIndex((item) => item.key === ride.status);

  return (
    <View style={styles.root}>
      {/* The map runs under the status bar, so the bar sits on its own black
          strip the way it does on the customer's ride screen. */}
      <View style={{ height: mapHeight + insets.top, backgroundColor: COLORS.bg }}>
        <View style={{ marginTop: insets.top, flex: 1 }}>
          {!mapMounted ? <View style={{ flex: 1, backgroundColor: '#F6F6F4' }} /> : null}
          {mapMounted ? (
          <LiveMap
            height={mapHeight}
            markers={markers}
            route={routeInfo.points}
            routeEnds={false}
            fit={markers}
            interactive={false}
            // A raster map on this screen on purpose: the phone this demo runs
            // on would not show the vector map's canvas here, and the driver
            // needs the route and the two points whether or not it does.
            raster
            center={{ lat: ride.pickup_lat, lng: ride.pickup_lng }}
            zoom={15}
            // Same as the customer's ride screen: the map is full bleed here, so
            // it drops the rounded, bordered card. On Android a WebView clipped
            // by a rounded, overflowing parent can come up without ever
            // compositing, which is why this map painted nothing while the ride
            // screen's map was fine.
            style={styles.map}
          />
          ) : null}
        </View>
        <Pressable onPress={() => router.replace('/driver')} style={[styles.back, { top: insets.top + SPACE.sm }]}>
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
        {/* steps */}
        <View style={styles.steps}>
          {STEPS.map((item, index) => {
            const done = index <= stepIndex;
            return (
              <View key={item.key} style={styles.step}>
                <View style={[styles.stepDot, done && styles.stepDotOn]} />
                <Txt size={10} color={done ? COLORS.ink : COLORS.faint} style={{ marginTop: 5 }}>
                  {item.label}
                </Txt>
              </View>
            );
          })}
        </View>

        <View style={styles.card}>
          <Txt size={12} color={COLORS.muted}>
            من
          </Txt>
          <Txt size={15} weight="semi" style={{ marginTop: 2 }}>
            {ride.pickup_text || 'الاستلام'}
          </Txt>
          <View style={styles.divider} />
          <Txt size={12} color={COLORS.muted}>
            إلى
          </Txt>
          <Txt size={15} weight="semi" style={{ marginTop: 2 }}>
            {ride.drop_text || 'الوصول'}
          </Txt>
        </View>

        <View style={[styles.card, styles.rowCard]}>
          <View style={styles.avatar}>
            <Txt size={18} weight="bold" color={COLORS.orange}>
              {(customer?.full_name || 'ع').slice(0, 1)}
            </Txt>
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={14} weight="semi">
              {customer?.full_name || 'العميل'}
            </Txt>
            <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
              رقمه مش ظاهر لحسابك
            </Txt>
          </View>
          <Pressable onPress={pingCustomer} style={styles.callBtn}>
            <Icon name="notifications-outline" size={17} color={COLORS.ink} />
          </Pressable>
        </View>

        {pingedByCustomer ? (
          <View style={[styles.card, styles.pingCard]}>
            <Icon name="megaphone" size={15} color={COLORS.orange} />
            <Txt size={12} weight="semi" color={COLORS.ink} style={{ flex: 1, marginRight: 6 }}>
              العميل بيستناك
            </Txt>
          </View>
        ) : null}

        <View style={[styles.card, styles.rowCard]}>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={12} color={COLORS.muted}>
              المشوار
            </Txt>
            <Txt size={13} weight="semi" style={{ marginTop: 2 }}>
              {ride.final_price} ج.م
            </Txt>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Txt size={12} color={COLORS.muted}>
              الحالة
            </Txt>
            <Txt size={13} weight="semi" color={COLORS.ok} style={{ marginTop: 2 }}>
              {STEPS[Math.max(0, stepIndex)].label}
            </Txt>
          </View>
        </View>

        <ErrorNote message={error} />

        {step ? (
          <>
            <Pressable
              onPress={advance}
              disabled={busy}
              style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Txt size={16} weight="bold" color="#FFFFFF">
                  {step.label}
                </Txt>
              )}
            </Pressable>
            <Txt size={11} color={COLORS.faint} align="center" style={{ marginTop: SPACE.sm }}>
              {step.hint}
            </Txt>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  map: { borderRadius: 0, borderWidth: 0 },
  root: { flex: 1, backgroundColor: COLORS.bg },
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
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  divider: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.sm },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pingCard: { flexDirection: 'row', alignItems: 'center', borderColor: 'rgba(253,189,3,0.45)' },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    marginTop: SPACE.md,
    height: 54,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
