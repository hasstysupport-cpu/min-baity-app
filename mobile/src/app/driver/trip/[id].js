// The trip screen for the driver: what he is doing now, the road route, the
// customer, and the one button that moves the ride to its next state.
//
// The order of the screen is the order of the driver's job: the step he is on
// and the button that finishes it, then the route, then who he is picking up.
// The button used to sit at the bottom of a scroll, under four cards, which is
// the one place a driver on a scooter cannot reach it.
//
// The statuses are the ones the rides table already allows, and the driver may
// only touch a ride assigned to his own provider row, which the database checks.

import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../../components/Button';
import Icon from '../../../components/Icon';
import LiveMap from '../../../components/LiveMap';
// QA-native fixture only: seeds the driver's own position where the emulator
// delivers no continuous location updates.
import { FIXTURE_SELF_POINT } from '../../../lib/fixtureSelfPoint';
import { ErrorNote, Txt } from '../../../components/ui';
import { useDialog } from '../../../components/DialogProvider';
import {
  answerRideErrand,
  answerRideStop,
  getMyDriverProvider,
  getRide,
  getLastRideMessageFrom,
  getRideCustomerName,
  getRideCustomerContact,
  pingRide,
  putDriverLocation,
  setRideStatus,
} from '../../../lib/api';
import { useAuth } from '../../../lib/auth';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../../../lib/constants';
import { fetchRoute, formatDistance, formatDuration } from '../../../lib/route';
import { alertNow } from '../../../lib/alerts';
import { DEMO_MODE, placeCall } from '../../../lib/demo';
import { realtimeChannel, supabase } from '../../../lib/supabase';

const NEXT = {
  accepted: { label: 'وصلت للعميل', to: 'arriving', hint: 'اضغط لما تكون عند العميل' },
  arriving: { label: 'بدأت المشوار', to: 'started', hint: 'اضغط لما العميل يركب' },
  started: { label: 'خلصت المشوار', to: 'completed', hint: 'اضغط لما توصل' },
};

// Blue while he is on his way to the customer, red once the customer is in the
// car. The same two colours the customer sees on his own screen.
const APPROACH_BLUE = '#2F7DF6';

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
  const { height: windowHeight } = useWindowDimensions();
  const { user } = useAuth();
  const { show: showDialog } = useDialog();

  const [ride, setRide] = useState(null);
  const [provider, setProvider] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0 });
  // His own road to the customer, until the customer is in the car.
  const [approach, setApproach] = useState({ points: [], distanceM: 0, durationS: 0 });
  const [myPoint, setMyPoint] = useState(FIXTURE_SELF_POINT);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errandBusy, setErrandBusy] = useState(false);
  const [stopBusy, setStopBusy] = useState(false);
  // An errand the customer adds while the driver is already on his way. It used
  // to reach him only by opening this screen again, so it could sit unseen for
  // the whole trip; now it lands here by itself and raises the phone.
  const [errandAlert, setErrandAlert] = useState(null);
  // The customer's last line, so a message he sends while the driver is riding
  // does not sit unseen in a thread nobody opened.
  const [customerWords, setCustomerWords] = useState('');
  const seenErrandRef = useRef(null);
  const scrollRef = useRef(null);
  // Mount the map once the screen has finished sliding in. A WebView created
  // mid transition can end up with a drawing surface the phone never shows.
  const [mapMounted, setMapMounted] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setMapMounted(true), 450);
    return () => clearTimeout(timer);
  }, []);

  const watchRef = useRef(null);

  const watchErrand = useCallback((row) => {
    const text = row?.errand_text || '';
    const pending = Boolean(text) && (!row?.errand_status || row.errand_status === 'pending');
    const first = seenErrandRef.current === null;
    if (first) {
      // He opened the screen with the errand already on it: show the card, but
      // do not buzz him for something he is looking at.
      seenErrandRef.current = text;
      if (pending) setErrandAlert({ text, fee: row.errand_fee });
      return;
    }
    if (!pending) {
      seenErrandRef.current = text;
      setErrandAlert(null);
      return;
    }
    if (text === seenErrandRef.current) return;
    seenErrandRef.current = text;
    setErrandAlert({ text, fee: row.errand_fee });
    alertNow({
      title: 'العميل طالب منك حاجة في السكة',
      body: `${text} · وتاخد عليها ${row.errand_fee || 0} ج.م`,
    });
    if (scrollRef.current) scrollRef.current.scrollTo({ y: 0, animated: true });
  }, []);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row || null);
      watchErrand(row);
      if (row?.id) {
        // The number the database allows him to see for his own ride. It used
        // to be replaced by «رقمه مش ظاهر لحسابك» on this screen, which told
        // the driver he could not reach the man waiting for him.
        const contact = await getRideCustomerContact(row.id).catch(() => null);
        if (contact) {
          setCustomer({ full_name: contact.full_name, phone: contact.phone });
        } else {
          const name = await getRideCustomerName(row.id).catch(() => null);
          setCustomer(name ? { full_name: name } : null);
        }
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

  // What the customer last said, while he is in this ride with this driver.
  useEffect(() => {
    if (!id || !ride?.status || !['accepted', 'arriving', 'started'].includes(ride.status)) {
      return undefined;
    }
    let alive = true;
    const read = () => {
      getLastRideMessageFrom(id, 'customer')
        .then((row) => {
          if (alive) setCustomerWords(row?.body || '');
        })
        .catch(() => {});
    };
    read();
    const timer = setInterval(read, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id, ride?.status]);

  // The errand arrives while this screen is open. Realtime is the path that
  // matters; the slower poll is there for a dropped socket.
  useEffect(() => {
    if (!id) return undefined;
    const channel = realtimeChannel(`driver-trip-${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rides', filter: `id=eq.${id}` }, () => {
        load();
      })
      .subscribe();
    const timer = setInterval(load, 20000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [id, load]);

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
          setMyPoint({ lat: next.coords.latitude, lng: next.coords.longitude, heading: next.coords.heading ?? null });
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

  // On the way to the customer the line runs from him to the pickup, in blue.
  const headingToCustomer = ride?.status === 'accepted';
  useEffect(() => {
    if (!headingToCustomer || !myPoint || !ride?.pickup_lat) {
      setApproach({ points: [], distanceM: 0, durationS: 0 });
      return undefined;
    }
    let cancelled = false;
    let retry = null;
    // The same rule as the rider's screen: a route that came back empty is
    // asked for again on a short timer, not only when the phone moves. A
    // driver parked at the pickup with the router down kept the map empty.
    const ask = () => {
      fetchRoute(
        { lat: myPoint.lat, lng: myPoint.lng },
        { lat: ride.pickup_lat, lng: ride.pickup_lng },
      )
        .then((result) => {
          if (cancelled) return;
          setApproach(result);
          if (result.points.length < 2) retry = setTimeout(ask, 4000);
        })
        .catch(() => {
          if (!cancelled) retry = setTimeout(ask, 4000);
        });
    };
    ask();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, [headingToCustomer, myPoint, ride?.pickup_lat, ride?.pickup_lng]);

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

  const pingCustomer = async () => {
    try {
      await pingRide(ride.id, 'driver');
      await load();
    } catch (caught) {
      setError(caught.message);
    }
  };

  // The customer asked for something on the way. A yes or a no, and the
  // customer's screen says which.
  // The stop the customer added while he is already moving. Accepting moves his
  // route, so the answer is his, and the money is settled between them in the
  // thread: this card never asks him for a price.
  const answerStop = async (accept) => {
    setStopBusy(true);
    setError('');
    try {
      await answerRideStop({ rideId: ride.id, accept });
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setStopBusy(false);
    }
  };

  const answerErrand = async (accept) => {
    setErrandBusy(true);
    setError('');
    try {
      await answerRideErrand({ rideId: ride.id, accept });
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setErrandBusy(false);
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
        // He lands on his home with the ride behind him and nothing said about
        // it. The fare travels with him so the home can say what he just
        // finished instead of only adding to a number.
        router.replace({
          pathname: '/driver',
          params: { finished: ride.id, fare: String(ride.final_price ?? ride.offered_price ?? '') },
        });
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

  // Same dead end as the rider's ride screen had: a black screen with one grey
  // line and no way back to his list. The driver gets his header and his list.
  if (!ride) {
    return (
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Pressable
            onPress={() => router.replace('/driver')}
            style={styles.back}
            accessibilityRole="button"
            accessibilityLabel="رجوع"
          >
            <Icon name="chevron-forward" size={20} color={COLORS.ink} />
          </Pressable>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt variant="title" numberOfLines={1}>
              المشوار
            </Txt>
            <Txt variant="meta" color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={1}>
              مش لاقيين المشوار ده
            </Txt>
          </View>
        </View>
        <View style={[styles.center, { flex: 1, padding: SPACE.xl, gap: SPACE.md }]}>
          <Icon name="receipt-outline" size={34} color={COLORS.muted} />
          <Txt variant="body" color={COLORS.muted} style={{ textAlign: 'center' }}>
            المشوار مش موجود. يمكن اتلغى أو خلص من جهاز تاني.
          </Txt>
          <Button label="رجوع لمشاويري" onPress={() => router.replace('/driver')} style={{ alignSelf: 'stretch' }} />
        </View>
      </View>
    );
  }

  // The map takes the room the cards left empty above the action bar. On a
  // phone in a scooter mount the map and the step he is on are what he looks at,
  // and a band of empty screen between them bought him nothing.
  // The map is the screen and the sheet over it is the trip, the way it is on
  // the rider's screen. The bar he taps stays inside the sheet at its foot, so
  // it is never a scroll away from his thumb.
  // Tall enough that the trip, the step he is on and the row with the rider's
  // number all sit above the action bar at rest, with no row cut in half.
  const sheetHeight = Math.round(windowHeight * (windowHeight < 700 ? 0.74 : 0.64));

  const markers = [
    { id: 'pickup', lat: ride.pickup_lat, lng: ride.pickup_lng, type: 'pickup', label: ride.pickup_text || 'الاستلام' },
    { id: 'drop', lat: ride.drop_lat, lng: ride.drop_lng, type: 'drop', label: ride.drop_text || 'الوصول' },
  ];
  if (myPoint) {
    markers.push({ id: 'me', lat: myPoint.lat, lng: myPoint.lng, heading: myPoint.heading ?? null, type: 'driver', label: 'موقعك' });
  }

  const pingedByCustomer =
    ride.customer_pinged_at && Date.now() - new Date(ride.customer_pinged_at).getTime() < 3 * 60 * 1000;
  const step = NEXT[ride.status];
  const stepIndex = STEPS.findIndex((item) => item.key === ride.status);
  const currentLabel = STEPS[Math.max(0, stepIndex)]?.label || 'المشوار';

  // Blue to the customer, red for the trip itself. While he is on his way the
  // line is his road to the customer or nothing: the trip route used to fall
  // through into the blue slot, so his own way to the destination was painted
  // as the approach. The customer's screen was fixed for the same thing; this
  // one still did it.
  const approachShown = headingToCustomer && approach.points.length > 1;
  const shownRoute = headingToCustomer ? (approachShown ? approach.points : []) : routeInfo.points;
  const shownInfo = approachShown ? approach : routeInfo;
  const fitMarkers = headingToCustomer ? markers.filter((marker) => marker.id !== 'drop') : markers;

  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        {mapMounted ? (
          <LiveMap
            height={windowHeight}
            markers={markers}
            route={shownRoute}
            routeColor={headingToCustomer ? APPROACH_BLUE : '#E8232B'}
            routeEnds={false}
            fit={fitMarkers}
            interactive={false}
            center={{ lat: ride.pickup_lat, lng: ride.pickup_lng }}
            zoom={15}
            padding={{ top: 110, bottom: sheetHeight + 30, left: 16, right: 16 }}
            style={styles.mapFill}
          />
        ) : null}
      </View>

      <Pressable
        onPress={() => router.replace('/driver')}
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
        {/* One line on a 320 screen: the title and the distance. The hint under
            it is the thing that pushed the rider row under the action bar. */}
        <View style={styles.sheetHead}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: SPACE.sm }}>
            <Txt variant="title" numberOfLines={1}>
              {currentLabel}
            </Txt>
            {shownInfo.points.length > 1 ? (
              <Txt variant="caption" color={COLORS.muted} numberOfLines={1}>
                {formatDistance(shownInfo.distanceM)}
              </Txt>
            ) : null}
          </View>
          {windowHeight >= 700 ? (
            <Txt variant="meta" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
              {step ? step.hint : 'المشوار خلص'}
            </Txt>
          ) : null}
        </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        // The action bar is fixed under this list, so the list ends above it
        // with room to spare: the last row can always be scrolled clear instead
        // of sitting half under the red button.
        contentContainerStyle={{ padding: SPACE.lg, paddingBottom: 150, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {/* the stop the customer added: his route moves, so he is the one who says yes */}
        {ride?.stop_status === 'asked' ? (
          <View style={[styles.card, styles.errandAlertCard]} testID="stop-alert">
            <View style={styles.errandAlertHead}>
              <Icon name="navigate" size={16} color={COLORS.orange} />
              <Txt variant="bodyStrong" color={COLORS.orange} style={{ flex: 1, marginRight: 6 }}>
                الراكب زوّد محطة
              </Txt>
            </View>
            <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
              {ride.stop_text}
            </Txt>
            {ride.stop_extra_minutes || ride.stop_extra_km ? (
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                الطريق هيطول {ride.stop_extra_minutes ? `${ride.stop_extra_minutes} دقيقة` : ''}
                {ride.stop_extra_minutes && ride.stop_extra_km ? ' · ' : ''}
                {ride.stop_extra_km ? `${ride.stop_extra_km} كم` : ''}
              </Txt>
            ) : null}
            <Txt variant="caption" color={COLORS.accent} style={{ marginTop: 2 }}>
              السعر بتتفق عليه مع الراكب في الشات
            </Txt>
            <View style={styles.errandButtons}>
              <Pressable
                onPress={() => answerStop(true)}
                disabled={stopBusy}
                style={({ pressed }) => [styles.errandYes, (stopBusy || pressed) && { opacity: 0.85 }]}
                accessibilityRole="button"
                testID="stop-accept"
              >
                <Txt variant="button" color={COLORS.onPrimary}>
                  {stopBusy ? '...' : 'أوافق وأعدّي عليها'}
                </Txt>
              </Pressable>
              <Pressable
                onPress={() => answerStop(false)}
                disabled={stopBusy}
                style={({ pressed }) => [styles.errandNo, (stopBusy || pressed) && { opacity: 0.85 }]}
                accessibilityRole="button"
                testID="stop-decline"
              >
                <Txt variant="button" color={COLORS.ink}>
                  مش هقدر أعدّي عليها
                </Txt>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* the errand that just landed, at the top where he cannot miss it */}
        {errandAlert ? (
          <View style={[styles.card, styles.errandAlertCard]} testID="errand-alert">
            <View style={styles.errandAlertHead}>
              <Icon name="megaphone" size={16} color={COLORS.orange} />
              <Txt variant="bodyStrong" color={COLORS.orange} style={{ flex: 1, marginRight: 6 }}>
                العميل طلب منك حاجة في السكة
              </Txt>
            </View>
            <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
              {errandAlert.text}
            </Txt>
            <Txt variant="caption" color={COLORS.accent} style={{ marginTop: 2 }}>
              وتاخد عليها {errandAlert.fee} ج.م توصيل
            </Txt>
            <View style={styles.errandButtons}>
              <Pressable
                onPress={() => answerErrand(true)}
                disabled={errandBusy}
                style={({ pressed }) => [styles.errandYes, (errandBusy || pressed) && { opacity: 0.85 }]}
                accessibilityRole="button"
                accessibilityLabel="هجيبه معايا"
                testID="errand-alert-accept"
              >
                <Txt variant="button" color={COLORS.onPrimary}>
                  {errandBusy ? '...' : 'هجيبه معايا'}
                </Txt>
              </Pressable>
              <Pressable
                onPress={() => answerErrand(false)}
                disabled={errandBusy}
                style={({ pressed }) => [styles.errandNo, (errandBusy || pressed) && { opacity: 0.85 }]}
                accessibilityRole="button"
                accessibilityLabel="مش هقدر"
                testID="errand-alert-decline"
              >
                <Txt variant="button" color={COLORS.ink}>
                  مش هقدر
                </Txt>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* steps: the rail connects the dots, and the step he is on is the only
            one in the amber */}
        <View style={styles.steps}>
          {STEPS.map((item, index) => {
            const done = index < stepIndex;
            const current = index === stepIndex;
            return (
              <View key={item.key} style={styles.step}>
                {index > 0 ? (
                  <View style={[styles.stepRail, (done || current) && styles.stepRailOn]} />
                ) : null}
                <View style={[styles.stepDot, done && styles.stepDotDone, current && styles.stepDotCurrent]} />
                <Txt
                  variant="caption"
                  align="center"
                  numberOfLines={1}
                  color={current ? COLORS.orange : done ? COLORS.ink : COLORS.faint}
                  style={{ marginTop: 5 }}
                >
                  {item.label}
                </Txt>
              </View>
            );
          })}
        </View>

        {/* Two rows on a tall phone, one line on a short one: on a 320 screen
            the second row was the thing sitting under the action bar. */}
        {windowHeight < 700 ? (
          <View style={styles.card}>
            <Txt variant="micro" color={COLORS.muted}>
              المشوار
            </Txt>
            <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: 2 }}>
              {ride.pickup_text || 'الاستلام'} ← {ride.drop_text || 'الوصول'}
            </Txt>
          </View>
        ) : (
          <View style={styles.card}>
            <Txt variant="caption" color={COLORS.muted}>
              من
            </Txt>
            <Txt variant="bodyStrong" style={{ marginTop: 2 }}>
              {ride.pickup_text || 'الاستلام'}
            </Txt>
            <View style={styles.divider} />
            <Txt variant="caption" color={COLORS.muted}>
              إلى
            </Txt>
            <Txt variant="bodyStrong" style={{ marginTop: 2 }}>
              {ride.drop_text || 'الوصول'}
            </Txt>
          </View>
        )}

        <View style={[styles.card, styles.rowCard]}>
          <View style={styles.avatar}>
            <Txt variant="heading" color={COLORS.orange}>
              {(customer?.full_name || 'ع').slice(0, 1)}
            </Txt>
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt variant="bodyStrong">{customer?.full_name || 'العميل'}</Txt>
            <Txt variant="caption" color={customer?.phone ? COLORS.orange : COLORS.muted} style={{ marginTop: 2 }}>
              {customer?.phone || 'رقمه مش ظاهر لحسابك'}
            </Txt>
          </View>
          {/* Same two buttons as the rider's screen, and the same problem: a
              bell and a speech bubble with no words under them. */}
          <View style={[styles.iconAction, { marginLeft: SPACE.xs }]}>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/chat/[rideId]',
                  params: {
                    rideId: ride.id,
                    role: 'driver',
                    title: customer?.full_name || 'العميل',
                  },
                })
              }
              style={styles.callBtn}
              accessibilityRole="button"
              accessibilityLabel="كلّم العميل"
            >
              <Icon name="chatbubble-outline" size={17} color={COLORS.ink} />
            </Pressable>
            {windowHeight >= 700 ? (
              <Txt variant="micro" color={COLORS.muted} style={{ marginTop: 3 }}>
                رسالة
              </Txt>
            ) : null}
          </View>
          <View style={styles.iconAction}>
            <Pressable
              onPress={pingCustomer}
              style={styles.callBtn}
              accessibilityRole="button"
              accessibilityLabel="نبّه العميل"
            >
              <Icon name="notifications-outline" size={17} color={COLORS.ink} />
            </Pressable>
            {windowHeight >= 700 ? (
              <Txt variant="micro" color={COLORS.muted} style={{ marginTop: 3 }}>
                نبّه
              </Txt>
            ) : null}
          </View>
        </View>

        {customerWords ? (
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/chat/[rideId]',
                params: { rideId: ride.id, role: 'driver', title: customer?.full_name || 'العميل' },
              })
            }
            style={[styles.card, styles.customerSaidCard]}
            testID="customer-said"
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs }}>
              <Icon name="chatbubble-outline" size={15} color={COLORS.orange} />
              <Txt variant="caption" color={COLORS.muted} style={{ flex: 1 }}>
                العميل بيقول
              </Txt>
            </View>
            <Txt variant="body" numberOfLines={2} style={{ marginTop: SPACE.xs }}>
              {customerWords}
            </Txt>
          </Pressable>
        ) : null}

        {/* A problem during the ride belongs to this ride: the report goes to
            support with the ride number attached, the same way the customer's
            does, so neither side has to describe which trip it was. */}
        <Pressable
          onPress={() =>
            router.push({ pathname: '/support', params: { rideId: ride.id, role: 'driver' } })
          }
          style={styles.supportLink}
          testID="trip-support"
        >
          <Icon name="help-circle-outline" size={16} color={COLORS.muted} />
          <Txt variant="caption" color={COLORS.muted} style={{ marginLeft: 6 }}>
            في مشكلة؟ كلمنا
          </Txt>
        </Pressable>

        {ride.errand_text ? (
          <View style={[styles.card, styles.errandCard]} testID="driver-errand">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.xs }}>
              <Icon name="bag-handle-outline" size={16} color={COLORS.orange} />
              <Txt variant="bodyStrong">العميل طالب منك حاجة</Txt>
            </View>
            <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
              {ride.errand_text}
            </Txt>
            <Txt variant="caption" color={COLORS.accent} style={{ marginTop: 2 }}>
              وتاخد عليها {ride.errand_fee} ج.م توصيل
            </Txt>

            {ride.errand_status === 'pending' || !ride.errand_status ? (
              <View style={styles.errandButtons}>
                <Pressable
                  onPress={() => answerErrand(true)}
                  disabled={errandBusy}
                  style={({ pressed }) => [
                    styles.errandYes,
                    (errandBusy || pressed) && { opacity: 0.85 },
                  ]}
                  testID="errand-accept"
                >
                  <Txt variant="button" color={COLORS.onPrimary}>
                    {errandBusy ? '...' : 'هجيبه معايا'}
                  </Txt>
                </Pressable>
                <Pressable
                  onPress={() => answerErrand(false)}
                  disabled={errandBusy}
                  style={({ pressed }) => [
                    styles.errandNo,
                    (errandBusy || pressed) && { opacity: 0.85 },
                  ]}
                  testID="errand-decline"
                >
                  <Txt variant="button" color={COLORS.ink}>
                    مش هقدر
                  </Txt>
                </Pressable>
              </View>
            ) : (
              <View style={styles.errandAnswer} testID="errand-answer">
                <Icon
                  name={ride.errand_status === 'accepted' ? 'checkmark-circle' : 'close-circle-outline'}
                  size={16}
                  color={ride.errand_status === 'accepted' ? COLORS.ok : COLORS.danger}
                />
                <Txt
                  variant="caption"
                  color={ride.errand_status === 'accepted' ? COLORS.ok : COLORS.danger}
                >
                  {ride.errand_status === 'accepted'
                    ? 'وافقت على الطلب، العميل عارف'
                    : 'اعتذرت، العميل عارف إنك مش هتقدر'}
                </Txt>
              </View>
            )}
          </View>
        ) : null}

        {pingedByCustomer ? (
          <View style={[styles.card, styles.pingCard]}>
            <Icon name="megaphone" size={15} color={COLORS.orange} />
            <Txt variant="caption" color={COLORS.ink} style={{ flex: 1, marginRight: 6 }}>
              العميل بيستناك
            </Txt>
          </View>
        ) : null}

        <View style={[styles.card, styles.rowCard]}>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt variant="caption" color={COLORS.muted}>
              المشوار
            </Txt>
            <Txt variant="bodyStrong" style={{ marginTop: 2 }}>
              {Number(ride.final_price) > 0 ? `${Number(ride.final_price)} ج.م` : 'لسه ما اتحددتش'}
            </Txt>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Txt variant="caption" color={COLORS.muted}>
              الحالة
            </Txt>
            <Txt variant="bodyStrong" color={COLORS.ok} style={{ marginTop: 2 }}>
              {currentLabel}
            </Txt>
          </View>
        </View>

        <ErrorNote message={error} />
      </ScrollView>

      {/* The next step of the trip, in a bar that stays on the screen. This is
          the button the whole screen exists for. */}
      {step ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
          <Pressable
            onPress={advance}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={step.label}
            style={({ pressed }) => [styles.primaryBtn, (busy || pressed) && { opacity: 0.85 }]}
          >
            {busy ? (
              <ActivityIndicator color={COLORS.onPrimary} />
            ) : (
              <Txt variant="button" color={COLORS.onPrimary}>
                {step.label}
              </Txt>
            )}
          </Pressable>
          {customer?.phone ? (
            <Pressable
              onPress={() => placeCall(customer.phone, showDialog)}
              style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityLabel="كلم الراكب"
            >
              <Icon name="call" size={16} color={COLORS.ink} />
              <Txt variant="bodyStrong" color={COLORS.ink}>
                كلم الراكب
              </Txt>
            </Pressable>
          ) : null}
          <Txt variant="caption" color={COLORS.faint} align="center" style={{ marginTop: SPACE.xs }}>
            {step.hint}
          </Txt>
        </View>
      ) : null}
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
  sheetHead: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.xs, alignItems: 'flex-end' },
  secondaryBtn: {
    marginTop: SPACE.sm,
    minHeight: 46,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  errandCard: { padding: SPACE.md, alignItems: 'flex-end', borderColor: COLORS.orange },
  errandAlertCard: { padding: SPACE.md, alignItems: 'flex-end', borderColor: COLORS.orange, borderWidth: 2 },
  supportLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  customerSaidCard: { padding: SPACE.md, borderColor: COLORS.orange, borderWidth: 1 },
  errandAlertHead: { flexDirection: 'row', alignItems: 'center', gap: 6, width: '100%' },
  errandButtons: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.sm, width: '100%' },
  errandYes: { flex: 1, backgroundColor: COLORS.accent, borderRadius: RADIUS.md, paddingVertical: 11, alignItems: 'center' },
  errandNo: { flex: 1, backgroundColor: COLORS.raised, borderWidth: 1, borderColor: COLORS.line, borderRadius: RADIUS.md, paddingVertical: 11, alignItems: 'center' },
  errandAnswer: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, marginTop: SPACE.sm },
  map: { borderRadius: 0, borderWidth: 0 },
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.sm,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapCard: {
    marginHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  routePill: {
    position: 'absolute',
    bottom: SPACE.sm,
    alignSelf: 'center',
    backgroundColor: COLORS.scrim,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
  },
  steps: { flexDirection: 'row', marginBottom: SPACE.lg },
  step: { alignItems: 'center', flex: 1, justifyContent: 'flex-start' },
  stepRail: {
    position: 'absolute',
    top: 4,
    right: '50%',
    width: '100%',
    height: 2,
    backgroundColor: COLORS.line,
  },
  stepRailOn: { backgroundColor: COLORS.orange },
  stepDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.line,
  },
  stepDotDone: { backgroundColor: COLORS.ink },
  stepDotCurrent: { backgroundColor: COLORS.orange, width: 14, height: 14, borderRadius: 7, marginTop: -2 },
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
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pingCard: { flexDirection: 'row', alignItems: 'center', borderColor: COLORS.warnBorder },
  iconAction: { alignItems: 'center' },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    borderTopWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  primaryBtn: {
    minHeight: 54,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
