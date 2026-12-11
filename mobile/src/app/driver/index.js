// The driver's home: online or offline, the requests coming in, the trip he is
// on, and what he made today.
//
// Everything here reads real rows. Going online writes his own driver_locations
// row, which is the same table the customer's map and the bots read, so the
// captain appears on the customer's home card the moment he flips the switch.

import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import {
  acceptRideAsDriver,
  getMyOffers,
  sendRideOffer,
  getDriverActiveRide,
  getDriverCompletedToday,
  getMyDriverProvider,
  getOpenRides,
  putDriverLocation,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../lib/constants';
import { realtimeChannel, supabase } from '../../lib/supabase';
import { haversineKm } from '../../lib/format';

const LOGO = require('../../../assets/images/logo.png');

const TRIP_LABEL = {
  accepted: 'جاي للعميل',
  arriving: 'واصل عند العميل',
  started: 'في المشوار',
};

function distanceText(metres) {
  if (metres === null || metres === undefined) return '';
  if (metres < 1000) return `${Math.round(metres)} متر منك`;
  return `${(metres / 1000).toFixed(1)} كم منك`;
}

export default function DriverHome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();

  const [provider, setProvider] = useState(null);
  const [online, setOnline] = useState(false);
  const [myPoint, setMyPoint] = useState(null);
  const [openRides, setOpenRides] = useState([]);
  const [activeRide, setActiveRide] = useState(null);
  const [today, setToday] = useState({ count: 0, total: 0 });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  // My own offers, keyed by ride: the driver names a price and waits for the
  // customer's answer, and can raise or lower it until they agree.
  const [myOffers, setMyOffers] = useState({});
  const [drafts, setDrafts] = useState({});

  const approved = provider?.status === 'approved';

  const watchRef = useRef(null);

  // --- the driver row behind this account --------------------------------
  useEffect(() => {
    let alive = true;
    if (!user?.id) return undefined;

    getMyDriverProvider(user.id)
      .then((row) => {
        if (alive) setProvider(row || null);
      })
      .catch((caught) => {
        if (alive) setError(caught.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [user?.id]);

  const startOfToday = useCallback(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now.toISOString();
  }, []);

  const load = useCallback(async () => {
    if (!provider?.id) return;
    try {
      const [rides, active, done, mine] = await Promise.all([
        getOpenRides(),
        getDriverActiveRide(provider.id),
        getDriverCompletedToday(provider.id, startOfToday()),
        getMyOffers(provider.id),
      ]);
      setMyOffers(
        Object.fromEntries((mine || []).map((row) => [row.ride_id, Number(row.price)])),
      );
      setOpenRides((rides || []).filter((ride) => ride.customer_id !== user?.id));
      setActiveRide(active || null);
      setToday({
        count: (done || []).length,
        total: (done || []).reduce(
          (sum, ride) => sum + Number(ride.final_price || 0),
          0,
        ),
      });
    } catch (caught) {
      setError(caught.message);
    }
  }, [provider?.id, startOfToday, user?.id]);

  useEffect(() => {
    load();
    // Realtime is the path that matters: a request lands on this screen the
    // moment the customer sends it. The slower poll is only there in case the
    // socket drops on a bad connection.
    const channel = realtimeChannel('driver-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => {
        load();
      })
      .subscribe();
    const timer = setInterval(load, 30000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  // --- publishing his position while he is online ------------------------
  const publish = useCallback(
    async (coords) => {
      if (!provider?.id) return;
      try {
        await putDriverLocation(provider.id, {
          lat: coords.latitude,
          lng: coords.longitude,
          heading: coords.heading,
          online: true,
        });
      } catch {
        // A dropped publish is not worth a red banner; the next tick retries.
      }
    },
    [provider?.id],
  );

  const goOnline = useCallback(async () => {
    if (!provider?.id) return;
    if (provider.status !== 'approved') {
      setError('حسابك لسه مستني تفعيل الإدارة، وبعدها تقدر تفتح الاستقبال');
      return;
    }
    setError('');
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      setError('من غير إذن الموقع مش هنقدر نوصلك بالطلبات');
      return;
    }
    // A fix that never lands used to leave the switch dead with no message at
    // all. Take the last known position when the device has one, and give the
    // live fix a deadline so a dead GPS provider cannot hang the switch.
    let position = null;
    try {
      position = await Location.getLastKnownPositionAsync();
    } catch {
      position = null;
    }
    if (!position) {
      try {
        // High accuracy is what actually asks Android for a GPS fix. The
        // balanced request goes to the fused provider, which on a device with
        // no network location returns nothing at all, so the switch sat there
        // until it timed out.
        position = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('location timeout')), 15000)),
        ]);
      } catch {
        setError('مش لاقي موقعك دلوقتي. اتأكد إن الموقع مفتوح في الموبايل وجرب تاني');
        return;
      }
    }
    const point = { lat: position.coords.latitude, lng: position.coords.longitude };
    setMyPoint(point);
    await publish(position.coords);

    watchRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 20 },
      (next) => {
        setMyPoint({ lat: next.coords.latitude, lng: next.coords.longitude });
        publish(next.coords);
      },
    );
    setOnline(true);
  }, [provider?.id, publish]);

  const goOffline = useCallback(async () => {
    if (watchRef.current) {
      watchRef.current.remove();
      watchRef.current = null;
    }
    setOnline(false);
    if (provider?.id && myPoint) {
      try {
        await putDriverLocation(provider.id, { ...myPoint, online: false });
      } catch {
        // nothing to show the driver about this
      }
    }
  }, [myPoint, provider?.id]);

  useEffect(
    () => () => {
      if (watchRef.current) watchRef.current.remove();
    },
    [],
  );

  // Taking the customer's own number. Nothing is added to it here.
  const accept = async (ride) => {
    if (!provider?.id) return;
    setBusyId(ride.id);
    setError('');
    try {
      const accepted = await acceptRideAsDriver(ride.id, provider.id, ride.offered_price);
      if (!accepted) {
        setError('حد تاني سبقك على المشوار ده');
        await load();
        return;
      }
      router.push(`/driver/trip/${ride.id}`);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyId(null);
    }
  };

  // Naming my own price, or replacing the one I already sent. The customer
  // accepts it or answers with a different number.
  const offer = async (ride) => {
    if (!provider?.id) return;
    const value = Number(drafts[ride.id]);
    if (!value || value <= 0) {
      setError('اكتب السعر اللي عايزه الأول');
      return;
    }
    setBusyId(ride.id);
    setError('');
    try {
      await sendRideOffer(ride.id, provider.id, value);
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyId(null);
    }
  };

  const anchor = myPoint || FUWWAH;

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={COLORS.orange} />
      </View>
    );
  }

  if (!provider) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + SPACE.xl }]}>
        <View style={{ paddingHorizontal: SPACE.lg }}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={[styles.card, { marginTop: SPACE.lg }]}>
            <Txt size={16} weight="bold">
              الحساب ده مش حساب سواق
            </Txt>
            <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
              سجّل من جديد كسواق، أو كلّمنا نفعّل حسابك.
            </Txt>
          </View>
          <Pressable onPress={() => router.replace('/login')} style={styles.ghostBtn}>
            <Txt size={14} weight="semi" color={COLORS.ink}>
              رجوع لتسجيل الدخول
            </Txt>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: SPACE.xxl }} showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={12} color={COLORS.muted}>
              وضع السواق
            </Txt>
            <Txt size={17} weight="bold" style={{ marginTop: 1 }}>
              {provider.name}
            </Txt>
          </View>
        </View>

        {/* online switch */}
        <View style={[styles.card, styles.onlineCard, online && styles.onlineCardOn]}>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={16} weight="bold" color={online ? COLORS.ink : COLORS.muted}>
              {!approved ? 'حسابك مستني تفعيل' : online ? 'شغال، جاهز للمشاوير' : 'قافل دلوقتي'}
            </Txt>
            <Txt size={11} color={COLORS.muted} style={{ marginTop: 3 }}>
              {online
                ? myPoint
                  ? `موقعك بيتبعت للسواقين والعملاء`
                  : 'بنجهّز موقعك'
                : 'افتح الاستقبال علشان توصلك الطلبات'}
            </Txt>
          </View>
          <View style={[styles.statusDot, { backgroundColor: online ? COLORS.ok : COLORS.faint }]} />
          <Switch
            disabled={!approved}
            value={online}
            onValueChange={(next) => (next ? goOnline() : goOffline())}
            trackColor={{ false: COLORS.raised, true: 'rgba(61,214,140,0.45)' }}
            thumbColor={online ? COLORS.ok : '#8A8A93'}
          />
        </View>

        {error ? (
          <View style={{ paddingHorizontal: SPACE.lg, marginTop: SPACE.md }}>
            <ErrorNote message={error} onRetry={load} />
          </View>
        ) : null}

        {/* today */}
        <View style={styles.earningsRow}>
          <View style={[styles.card, styles.earnCard]}>
            <Txt size={11} color={COLORS.muted}>
              مشاوير النهاردة
            </Txt>
            <Txt size={24} weight="bold" style={{ marginTop: 4 }}>
              {today.count}
            </Txt>
          </View>
          <View style={[styles.card, styles.earnCard]}>
            <Txt size={11} color={COLORS.muted}>
              دخل النهاردة
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: 4 }}>
              <Txt size={24} weight="bold" color={COLORS.orange}>
                {Math.round(today.total)}
              </Txt>
              <Txt size={12} color={COLORS.muted} style={{ paddingBottom: 3 }}>
                ج.م
              </Txt>
            </View>
          </View>
        </View>

        {/* the trip he is on */}
        {activeRide ? (
          <Pressable
            onPress={() => router.push(`/driver/trip/${activeRide.id}`)}
            style={[styles.card, styles.activeCard]}
          >
            <View style={styles.activeHead}>
              <View style={styles.liveDot} />
              <Txt size={12} weight="semi" color={COLORS.ok}>
                {TRIP_LABEL[activeRide.status] || 'مشوار شغال'}
              </Txt>
              <View style={{ flex: 1 }} />
              <Icon name="arrow-back" size={16} color={COLORS.ink} />
            </View>
            <Txt size={15} weight="bold" numberOfLines={1} style={{ marginTop: SPACE.sm }}>
              {activeRide.pickup_text || 'الاستلام'} ← {activeRide.drop_text || 'الوصول'}
            </Txt>
            <Txt size={12} color={COLORS.muted} style={{ marginTop: 3 }}>
              {activeRide.final_price} ج.م
            </Txt>
          </Pressable>
        ) : null}

        {/* incoming */}
        <View style={styles.sectionHead}>
          <Txt size={16} weight="bold">
            طلبات جديدة
          </Txt>
          <Txt size={12} color={COLORS.muted}>
            {openRides.length ? `${openRides.length} طلب` : ''}
          </Txt>
        </View>

        {openRides.length === 0 ? (
          <View style={[styles.card, { marginHorizontal: SPACE.lg }]}>
            <Txt size={14} weight="semi">
              مفيش طلبات دلوقتي
            </Txt>
            <Txt size={12} color={COLORS.muted} style={{ marginTop: 4 }}>
              {online ? 'سيب الشاشة مفتوحة، الطلبات بتيجي لوحدها' : 'افتح الاستقبال علشان توصلك الطلبات'}
            </Txt>
          </View>
        ) : (
          <View style={{ gap: SPACE.sm, paddingHorizontal: SPACE.lg }}>
            {openRides.map((ride) => {
              const metres = haversineKm(anchor, { lat: ride.pickup_lat, lng: ride.pickup_lng }) * 1000;
              const suggested = Number(ride.offered_price) || 0;
              const mine = myOffers[ride.id];
              return (
                <View key={ride.id} style={styles.card}>
                  <View style={styles.requestTop}>
                    <View style={{ flex: 1, alignItems: 'flex-end' }}>
                      <Txt size={14} weight="semi" numberOfLines={1}>
                        {ride.pickup_text || 'الاستلام'}
                      </Txt>
                      <Txt size={12} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                        ← {ride.drop_text || 'الوصول'}
                      </Txt>
                    </View>
                  </View>

                  <View style={styles.requestMeta}>
                    <Icon name="navigate" size={12} color={COLORS.orange} />
                    <Txt size={11} color={COLORS.muted}>
                      {distanceText(metres)}
                    </Txt>
                  </View>

                  {/* The customer's own number, when he named one. It is his,
                      not a fare the app worked out. */}
                  {suggested > 0 ? (
                    <View style={styles.suggestedRow}>
                      <Pressable
                        onPress={() => accept(ride)}
                        disabled={busyId === ride.id}
                        style={[styles.acceptSmall, busyId === ride.id && { opacity: 0.6 }]}
                        accessibilityLabel="اقبل سعر الزبون"
                      >
                        <Txt size={12} weight="bold" color="#FFFFFF">
                          اقبل سعره
                        </Txt>
                      </Pressable>
                      <Txt size={12} color={COLORS.muted} style={{ flex: 1 }} align="right">
                        الزبون عارض
                      </Txt>
                      <Txt size={16} weight="bold" color={COLORS.ink}>
                        {suggested}
                      </Txt>
                      <Txt size={10} color={COLORS.muted} style={{ marginRight: 3 }}>
                        ج.م
                      </Txt>
                    </View>
                  ) : null}

                  <View style={styles.offerRow}>
                    <Pressable
                      onPress={() => offer(ride)}
                      disabled={busyId === ride.id}
                      style={[styles.acceptBtn, { flex: 0, paddingHorizontal: SPACE.lg }, busyId === ride.id && { opacity: 0.6 }]}
                      accessibilityLabel="ابعت سعرك"
                    >
                      {busyId === ride.id ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Txt size={13} weight="bold" color="#FFFFFF">
                          {mine ? 'عدّل سعرك' : 'ابعت سعرك'}
                        </Txt>
                      )}
                    </Pressable>
                    <TextInput
                      value={drafts[ride.id] ?? (mine ? String(mine) : '')}
                      onChangeText={(text) =>
                        setDrafts((current) => ({
                          ...current,
                          [ride.id]: text.replace(/[^0-9]/g, '').slice(0, 4),
                        }))
                      }
                      keyboardType="number-pad"
                      placeholder="سعرك"
                      placeholderTextColor={COLORS.faint}
                      style={styles.offerInput}
                      accessibilityLabel="سعرك"
                    />
                  </View>

                  {mine ? (
                    <Txt size={11} color={COLORS.orange} style={{ marginTop: SPACE.xs }} align="right">
                      عرضك الحالي {mine} ج.م — مستني رد الزبون
                    </Txt>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  logo: { width: 64, height: 44 },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  onlineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    marginHorizontal: SPACE.lg,
  },
  onlineCardOn: {
    borderColor: 'rgba(61,214,140,0.45)',
    backgroundColor: '#12211A',
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  earningsRow: {
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.md,
  },
  earnCard: { flex: 1, alignItems: 'flex-end' },
  activeCard: {
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.md,
    borderColor: 'rgba(61,214,140,0.4)',
  },
  activeHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.ok },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.xl,
    marginBottom: SPACE.md,
  },
  requestTop: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  farePill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    backgroundColor: COLORS.orangeSoft,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
  },
  requestMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACE.sm },
  suggestedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    gap: 6,
  },
  acceptSmall: {
    paddingHorizontal: SPACE.md,
    height: 32,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.sm,
  },
  offerInput: {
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
  acceptBtn: {
    marginTop: SPACE.md,
    height: 44,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostBtn: {
    marginTop: SPACE.lg,
    height: 48,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
