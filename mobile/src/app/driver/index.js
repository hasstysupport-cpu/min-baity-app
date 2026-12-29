// The driver's home: online or offline, the requests coming in, the trip he is
// on, and what he made today.
//
// Everything here reads real rows. Going online writes his own driver_locations
// row, which is the same table the customer's map and the bots read, so the
// captain appears on the customer's home card the moment he flips the switch.

import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { useDialog } from '../../components/DialogProvider';
import { ErrorNote, SectionHead, Txt } from '../../components/ui';
import {
  acceptRideAsDriver,
  getDriverLocation,
  getMyOffers,
  sendDriverOffer,
  getDriverActiveRide,
  getDriverCompletedToday,
  getMyDriverProvider,
  getOpenRides,
  putDriverLocation,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../lib/constants';
import { realtimeChannel, supabase } from '../../lib/supabase';
import { alertNow, askToBeAlerted } from '../../lib/alerts';
import { haversineKm, shortId } from '../../lib/format';
import { DEMO_MODE, placeCall } from '../../lib/demo';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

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
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const { height: windowHeight } = useWindowDimensions();
  const { show: showDialog } = useDialog();
  const { markers: nearbyDriverMarkers } = useNearbyDrivers();
  // Which of the incoming requests has the sheet. The rest wait behind a row:
  // a driver riding wants one decision under his thumb, not a list to compare.
  const [expandedId, setExpandedId] = useState(null);

  const [provider, setProvider] = useState(null);
  const [online, setOnline] = useState(false);
  const [myPoint, setMyPoint] = useState(null);
  const [openRides, setOpenRides] = useState([]);
  const [activeRide, setActiveRide] = useState(null);
  const [today, setToday] = useState({ count: 0, total: 0 });
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  // My own offers, keyed by ride: the driver names a price and waits for the
  // customer's answer, and can raise or lower it until they agree.
  const [myOffers, setMyOffers] = useState({});
  const [drafts, setDrafts] = useState({});
  // An errand the customer adds mid-trip. On his home screen it used to be
  // invisible until he opened the trip, so the request could sit unanswered.
  const [errandAlert, setErrandAlert] = useState(null);
  const seenErrandRef = useRef(null);
  // The trip he just finished. The trip screen hands the fare over on the way
  // back, so finishing a ride is not silent.
  const [finished, setFinished] = useState(() =>
    params?.finished ? { fare: params.fare || '' } : null,
  );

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
      const errandText = active?.errand_text || '';
      const errandPending =
        Boolean(errandText) && (!active?.errand_status || active.errand_status === 'pending');
      const firstLook = seenErrandRef.current === null;
      if (firstLook) {
        seenErrandRef.current = errandText;
        if (errandPending) setErrandAlert({ text: errandText, fee: active.errand_fee, rideId: active.id });
      } else if (!errandPending) {
        seenErrandRef.current = errandText;
        setErrandAlert(null);
      } else if (errandText !== seenErrandRef.current) {
        seenErrandRef.current = errandText;
        setErrandAlert({ text: errandText, fee: active.errand_fee, rideId: active.id });
        alertNow({
          title: 'العميل طالب منك حاجة في السكة',
          body: `${errandText} · وتاخد عليها ${active.errand_fee || 0} ج.م`,
        });
      }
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

  // A driver who closed the app while online comes back online: the row on the
  // server is what the customers see, so the switch has to agree with it instead
  // of telling him he is closed while he is still being offered rides.
  useEffect(() => {
    let alive = true;
    if (!provider?.id || provider?.status !== 'approved') return undefined;
    getDriverLocation(provider.id)
      .then(async (row) => {
        if (!alive || !row?.is_online) return;
        setMyPoint({ lat: row.lat, lng: row.lng });
        setOnline(true);
        watchRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 20 },
          (next) => {
            setMyPoint({ lat: next.coords.latitude, lng: next.coords.longitude });
            publish(next.coords);
          },
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [provider?.id, provider?.status, publish]);

  const startOnline = useCallback(async () => {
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
  }, [publish]);

  // The tap is answered at once: the button goes into its pending state before
  // the first thing that can block, so the driver sees that something happened.
  const goOnline = useCallback(async () => {
    if (!provider?.id) return;
    if (provider.status !== 'approved') {
      setError('حسابك لسه مستني تفعيل الإدارة، وبعدها تقدر تفتح الاستقبال');
      return;
    }
    setError('');
    setConnecting(true);
    try {
      await startOnline();
      // One ask, the first time he opens reception: this is the screen where he
      // says he is available for requests.
      askToBeAlerted().catch(() => {});
    } finally {
      setConnecting(false);
    }
  }, [provider?.id, provider?.status, startOnline]);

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
      await sendDriverOffer(ride.id, provider.id, value);
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyId(null);
    }
  };

  const anchor = myPoint || FUWWAH;

  // The same shield the rider has, on the screen he is on when a request lands.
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

  // Tall enough that the whole decision is on the screen: the offer, both
  // buttons, and the row that swaps in the other request. On the short phone
  // the sheet takes more of the screen for the same reason.
  const sheetHeight = Math.round(windowHeight * (windowHeight < 700 ? 0.74 : 0.66));
  const mapMarkers = [
    ...(myPoint?.lat
      ? [{ id: 'me', lat: myPoint.lat, lng: myPoint.lng, heading: myPoint.heading ?? null, type: 'driver', label: 'موقعك' }]
      : []),
    ...nearbyDriverMarkers.filter((marker) => marker.id !== 'me'),
  ];
  // The request he is deciding on. One card, the rest behind a row.
  const shownRide = openRides.find((ride) => ride.id === expandedId) || openRides[0] || null;
  const foldedRides = openRides.filter((ride) => ride.id !== (shownRide && shownRide.id));
  const shownMetres = shownRide
    ? haversineKm(anchor, { lat: shownRide.pickup_lat, lng: shownRide.pickup_lng }) * 1000
    : null;
  const shownSuggested = shownRide ? Number(shownRide.offered_price) || 0 : 0;
  const shownMine = shownRide ? myOffers[shownRide.id] : null;

  return (
    <View style={styles.root}>
      {/* The map is the screen, the way it is on the order and ride screens: he
          can see where the rider is standing before he decides anything. */}
      <View style={StyleSheet.absoluteFill}>
        <LiveMap
          height={windowHeight}
          markers={mapMarkers}
          center={myPoint?.lat ? { lat: myPoint.lat, lng: myPoint.lng } : FUWWAH}
          zoom={15}
          interactive={false}
          padding={{ top: 110, bottom: sheetHeight + 30, left: 16, right: 16 }}
          style={styles.mapFill}
        />
      </View>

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
        <ScrollView contentContainerStyle={{ paddingBottom: SPACE.md }} showsVerticalScrollIndicator={false}>
          <View style={styles.headRow}>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={12} color={COLORS.muted}>
                وضع السواق
              </Txt>
              <Txt size={17} weight="bold" style={{ marginTop: 1 }} numberOfLines={1}>
                {provider.name}
              </Txt>
            </View>
            <Pressable
              onPress={() => (online ? goOffline() : goOnline())}
              disabled={!approved || connecting}
              style={[styles.statePill, online && styles.statePillOn, (!approved || connecting) && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel={online ? 'اقفل الاستقبال' : 'افتح الاستقبال'}
            >
              <View style={[styles.statusDot, { backgroundColor: online ? COLORS.ok : COLORS.faint }]} />
              <Txt variant="caption" color={online ? COLORS.ok : COLORS.muted} numberOfLines={1}>
                {connecting ? 'بنجهّز موقعك...' : online ? 'اقفل الاستقبال' : 'افتح الاستقبال'}
              </Txt>
            </Pressable>
          </View>

          <Txt
            variant="caption"
            color={COLORS.muted}
            style={{ marginHorizontal: SPACE.lg, marginTop: SPACE.xs, textAlign: 'right' }}
            numberOfLines={1}
          >
            {!approved
              ? 'الإدارة بتفعّل حسابك، وبعدها تفتح الاستقبال من هنا'
              : online
                ? myPoint
                  ? 'موقعك بيتبعت للعملاء وأقرب السواقين'
                  : 'بنجهّز موقعك'
                : 'افتح الاستقبال علشان توصلك الطلبات'}
          </Txt>

          {error ? (
            <View style={{ paddingHorizontal: SPACE.lg, marginTop: SPACE.sm }}>
              <ErrorNote message={error} onRetry={load} />
            </View>
          ) : null}

          {/* an errand that just landed while he is on a trip */}
          {errandAlert ? (
            <Pressable
              onPress={() => router.push(`/driver/trip/${errandAlert.rideId}`)}
              style={[styles.card, styles.errandAlertCard, { marginHorizontal: SPACE.lg, marginTop: SPACE.sm }]}
              testID="home-errand-alert"
            >
              <View style={styles.errandAlertHead}>
                <Icon name="megaphone" size={16} color={COLORS.orange} />
                <Txt variant="bodyStrong" color={COLORS.orange} style={{ flex: 1, marginRight: 6 }}>
                  العميل طالب منك حاجة في السكة
                </Txt>
              </View>
              <Txt variant="body" color={COLORS.ink} numberOfLines={2} style={{ marginTop: SPACE.xs }}>
                {errandAlert.text}
              </Txt>
              <Txt variant="caption" color={COLORS.accent} style={{ marginTop: 2 }}>
                وتاخد عليها {errandAlert.fee} ج.م توصيل — افتح المشوار ورد
              </Txt>
            </Pressable>
          ) : null}

          {/* the trip he is on */}
          {activeRide && ['accepted', 'arriving', 'started'].includes(activeRide.status) ? (
            <Pressable
              onPress={() => router.push(`/driver/trip/${activeRide.id}`)}
              style={[styles.card, styles.activeCard, { marginHorizontal: SPACE.lg, marginTop: SPACE.sm }]}
            >
              <View style={styles.activeHead}>
                <View style={styles.liveDot} />
                <Txt variant="micro" color={COLORS.ok}>
                  {TRIP_LABEL[activeRide.status] || 'مشوار شغال'}
                </Txt>
                <View style={{ flex: 1 }} />
                <Icon name="chevron-forward" size={16} color={COLORS.ink} />
              </View>
              <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: SPACE.sm }}>
                {activeRide.pickup_text || 'الاستلام'} ← {activeRide.drop_text || 'الوصول'}
              </Txt>
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 3 }}>
                {/* A ride with no price yet must not print a bare «ج.م» with no
                    number in front of it: say it is not set. */}
                {Number(activeRide.final_price) > 0
                  ? `${Number(activeRide.final_price)} ج.م`
                  : 'الأجرة لسه ما اتحددتش'}
              </Txt>
            </Pressable>
          ) : null}

          {/* the ride he just finished, said out loud */}
          {finished ? (
            <Pressable
              onPress={() => setFinished(null)}
              style={[styles.card, styles.finishedCard, { marginHorizontal: SPACE.lg, marginTop: SPACE.sm }]}
              testID="ride-finished"
            >
              <View style={styles.errandAlertHead}>
                <Icon name="checkmark-circle" size={16} color={COLORS.ok} />
                <Txt variant="bodyStrong" color={COLORS.ok} style={{ flex: 1, marginRight: 6 }}>
                  خلصت المشوار
                </Txt>
                <Txt variant="caption" color={COLORS.muted}>
                  اقفل
                </Txt>
              </View>
              <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
                {finished.fare ? `+${finished.fare} ج.م على أرباحك النهاردة` : 'المشوار اتقفل'}
              </Txt>
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                العميل هيقيّمك، والتقييم بيوصل على صفحتك على طول
              </Txt>
            </Pressable>
          ) : null}

          {/* the request under his thumb */}
          <View style={styles.sectionRow}>
            <Txt variant="subheading">طلبات جديدة</Txt>
            {openRides.length ? (
              <View style={styles.countPill}>
                <Txt variant="micro" color={COLORS.orange}>
                  {openRides.length} طلب
                </Txt>
              </View>
            ) : null}
          </View>

          {shownRide ? (
            <View style={[styles.requestCard, { marginHorizontal: SPACE.lg }]}>
              <Pressable
                onPress={() => router.push(`/driver/request/${shownRide.id}`)}
                accessibilityLabel={`افتح الطلب ${shortId(shownRide.id)}`}
                style={{ alignItems: 'flex-end' }}
              >
                <Txt variant="title" numberOfLines={1} style={{ textAlign: 'right' }}>
                  {shownRide.pickup_text || 'الاستلام'} ← {shownRide.drop_text || 'الوصول'}
                </Txt>
                <Txt variant="meta" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                  {[distanceText(shownMetres), `#${shortId(shownRide.id)}`].filter(Boolean).join(' • ')}
                </Txt>
              </Pressable>

              <View style={styles.offerCard}>
                <View style={styles.offerTop}>
                  <View style={{ alignItems: 'flex-start' }}>
                    <Txt variant="micro" color={COLORS.muted}>
                      الزبون عارض
                    </Txt>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, marginTop: 2 }}>
                      <Txt variant="price" color={COLORS.orange}>
                        {shownSuggested || '—'}
                      </Txt>
                      <Txt variant="caption" color={COLORS.muted} style={{ paddingBottom: 2 }}>
                        ج.م
                      </Txt>
                    </View>
                  </View>
                  <View style={styles.chips}>
                    {shownMetres != null ? (
                      <View style={styles.chip}>
                        <Txt variant="micro" color={COLORS.muted}>
                          {distanceText(shownMetres)}
                        </Txt>
                      </View>
                    ) : null}
                    <View style={styles.chip}>
                      <Txt variant="micro" color={COLORS.muted}>
                        كاش
                      </Txt>
                    </View>
                  </View>
                </View>

                <Button
                  label="اقبل سعره"
                  size="md"
                  onPress={() => accept(shownRide)}
                  disabled={!shownSuggested || busyId === shownRide.id}
                  style={{ marginTop: SPACE.sm }}
                />
                <Button
                  label={shownMine ? 'عدّل سعرك' : 'ابعت سعرك'}
                  variant="secondary"
                  size="md"
                  onPress={() => router.push(`/driver/request/${shownRide.id}`)}
                  disabled={busyId === shownRide.id}
                  style={{ marginTop: SPACE.sm }}
                />
                {shownMine ? (
                  <Txt variant="caption" color={COLORS.orange} style={{ marginTop: SPACE.xs, textAlign: 'right' }}>
                    عرضك الحالي {shownMine} ج.م — مستني رد الزبون
                  </Txt>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={[styles.card, { marginHorizontal: SPACE.lg }]}>
              <Txt variant="bodyStrong">مفيش طلبات دلوقتي</Txt>
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 4 }}>
                {online ? 'أول ما طلب ييجي هيظهر هنا على طول' : 'افتح الاستقبال علشان توصلك الطلبات'}
              </Txt>
            </View>
          )}

          {/* the ones behind the row, one tap each */}
          {foldedRides.map((ride) => (
            <Pressable
              key={ride.id}
              onPress={() => setExpandedId(ride.id)}
              style={[styles.foldedRow, { marginHorizontal: SPACE.lg }]}
              accessibilityLabel={`اعرض الطلب ${shortId(ride.id)}`}
            >
              <Icon name="chevron-forward" size={14} color={COLORS.muted} />
              <Txt variant="caption" color={COLORS.muted} numberOfLines={1} style={{ flex: 1, textAlign: 'right' }}>
                الطلب التاني ({ride.pickup_text || 'الاستلام'} ← {ride.drop_text || 'الوصول'})
              </Txt>
            </Pressable>
          ))}

          {/* today. Two numbers, and each one says what it is. */}
          <View style={styles.earningsRow}>
            <View style={[styles.card, styles.earnCard]}>
              <Txt variant="micro" color={COLORS.muted}>
                مشاوير خلصتها النهاردة
              </Txt>
              <Txt variant="title" style={{ marginTop: SPACE.xs }}>
                {today.count}
              </Txt>
            </View>
            <View style={[styles.card, styles.earnCard]}>
              <Txt variant="micro" color={COLORS.muted}>
                أرباحك النهاردة
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: SPACE.xs }}>
                <Txt variant="price" color={COLORS.orange}>
                  {Math.round(today.total)}
                </Txt>
                <Txt variant="caption" color={COLORS.muted} style={{ paddingBottom: 3 }}>
                  ج.م
                </Txt>
              </View>
            </View>
          </View>
        </ScrollView>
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
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.xs,
  },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.md,
    height: 32,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  statePillOn: { borderColor: COLORS.okBorder, backgroundColor: COLORS.okSoft },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.md,
    marginBottom: SPACE.sm,
  },
  countPill: {
    paddingHorizontal: SPACE.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.orange,
    backgroundColor: COLORS.orangeSoft,
  },
  requestCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.lg,
    padding: SPACE.md,
  },
  offerCard: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.raised,
  },
  offerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: SPACE.sm },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' },
  chip: {
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  foldedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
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
    marginHorizontal: SPACE.lg,
  },
  onlineCardOn: {
    borderColor: COLORS.okBorder,
    backgroundColor: COLORS.okSoft,
  },
  onlineHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  earningsRow: {
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.md,
  },
  finishedCard: { borderColor: COLORS.ok },
  errandAlertCard: { borderColor: COLORS.orange, borderWidth: 2 },
  errandAlertHead: { flexDirection: 'row', alignItems: 'center', gap: 6, width: '100%' },
  earnCard: { flex: 1, alignItems: 'flex-end' },
  activeCard: {
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.md,
    borderColor: COLORS.okBorder,
  },
  activeHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.ok },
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
    minWidth: 0,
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
    flexShrink: 0,
    paddingHorizontal: SPACE.lg,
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
