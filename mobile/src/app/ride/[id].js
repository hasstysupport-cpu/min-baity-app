// The customer's live ride screen: the status and the arrival window first, then
// the road route, then the captain once he takes the ride.
//
// The order of the screen is the order of the questions a rider has while he
// waits: what is happening, when will it happen, where is the car, and what am
// I paying. The map is a card under that, not the top of the screen.
//
// The price is agreed between the two people on the ride: the customer may
// suggest his own number, drivers answer with theirs, and either side accepts.
// The platform never puts a fare of its own on this screen.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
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
import { ErrorNote, Txt } from '../../components/ui';
import PriceField from '../../components/PriceField';
import { isTopDriver } from '../../lib/badges';
import {
  acceptRideOffer,
  cancelRide,
  driverPhotoUrl,
  getDriverLocation,
  getNearbyOnlineDriversCount,
  getRide,
  getLastRideMessageFrom,
  getRideMessages,
  getRideOffers,
  pingRide,
  getMyRatingForRide,
  setRideErrand,
  askRideStop,
  rateRide,
  suggestRidePrice,
} from '../../lib/api';
import { COLORS, FONTS, FUWWAH, RADIUS, SPACE, vehicleLabel } from '../../lib/constants';
import { useDialog } from '../../components/DialogProvider';
import { DEMO_MODE, placeCall } from '../../lib/demo';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';
import { DEMO_LINE } from '../../lib/legal';
import { haversineKm } from '../../lib/format';
import { realtimeChannel, supabase } from '../../lib/supabase';
import { fetchRoute, formatDistance, formatDuration, minutesWord } from '../../lib/route';
import { displayPlate } from '../../lib/plate';

// `short` is what fits under the rail; `label` is the full sentence the status
// block uses. Five anonymous dashes told the rider nothing about which step he
// was on.
// The two legs of a ride are two different lines. Blue is him coming to the
// customer; red is the trip itself.
const APPROACH_BLUE = '#2F7DF6';

// A driver position is only worth drawing while it is current. The row from
// the last ride can sit there for hours, and reading it told a rider «السواق
// جنبك» about a car that had already gone home.
const FRESH_LOCATION_MS = 3 * 60 * 1000;

function freshPoint(location) {
  if (!location) return null;
  const at = location.updated_at ? new Date(location.updated_at).getTime() : 0;
  if (!at || Date.now() - at > FRESH_LOCATION_MS) return null;
  return { lat: location.lat, lng: location.lng, heading: location.heading };
}

const STEPS = [
  { key: 'requested', label: 'بندور على سواق', short: 'بندور' },
  { key: 'accepted', label: 'السواق جاي', short: 'جاي' },
  { key: 'arriving', label: 'السواق وصل', short: 'وصل' },
  { key: 'started', label: 'في المشوار', short: 'المشوار' },
  { key: 'completed', label: 'خلص', short: 'خلص' },
];

// The road's own estimate when the router gave one, and a walking-pace guess
// from the distance only until then.
function minutesFrom(distance) {
  if (distance.seconds > 0) return Math.max(1, Math.round(distance.seconds / 60));
  return Math.max(1, Math.round(distance.metres / 300) + 1);
}

export default function RideScreen() {
  const { show: showDialog } = useDialog();
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  const [ride, setRide] = useState(null);
  const [nearbyCount, setNearbyCount] = useState(null);
  const [captainPoint, setCaptainPoint] = useState(null);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0 });
  // The captain's own road to the customer while he is on his way.
  const [approach, setApproach] = useState({ points: [], distanceM: 0, durationS: 0 });
  const approachFrom = useRef(null);
  const [error, setError] = useState('');
  const [rating, setRating] = useState(null);
  const [stars, setStars] = useState(0);
  const [ratingNote, setRatingNote] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [errandDraft, setErrandDraft] = useState('');
  const [errandFee, setErrandFee] = useState('5');
  const [stopDraft, setStopDraft] = useState('');
  const [stopBusy, setStopBusy] = useState(false);
  const [errandBusy, setErrandBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [offers, setOffers] = useState([]);
  const [suggestDraft, setSuggestDraft] = useState('');
  // The driver haggles in the ride chat, so his last line belongs on this
  // screen next to the price: the rider has to see who is talking and what he
  // said without hunting for a chat button that only appears after the ride is
  // accepted.
  const [driverWords, setDriverWords] = useState('');
  const [driverName, setDriverName] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row || null);
      if (row?.status === 'requested') setSuggestDraft(Number(row.offered_price) > 0 ? String(row.offered_price) : '');
      if (row?.driver_id) {
        const location = await getDriverLocation(row.driver_id).catch(() => null);
        const point = freshPoint(location);
        if (point) setCaptainPoint(point);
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

  // Where the captain actually is, every few seconds while the ride is live.
  // Twenty-second polling drew a car that stood still and then jumped; the
  // marker has to follow him along the road for the map to mean anything.
  useEffect(() => {
    if (!ride?.driver_id) return undefined;
    if (!['accepted', 'arriving', 'started'].includes(ride.status)) return undefined;
    let alive = true;
    const tick = () => {
      getDriverLocation(ride.driver_id)
        .then((location) => {
          if (!alive) return;
          const point = freshPoint(location);
          if (!point) return;
          setCaptainPoint((prev) =>
            prev && prev.lat === point.lat && prev.lng === point.lng ? prev : point,
          );
        })
        .catch(() => {});
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [ride?.driver_id, ride?.status]);

  // The driver's last line, for as long as the ride is live: a message he sends
  // while the rider is watching the map used to sit unseen in a thread nobody
  // had opened. It is polled, not pushed, because this screen is already
  // polling the car.
  useEffect(() => {
    const live = ['accepted', 'arriving', 'started'];
    if (!id || !ride?.driver_id || !live.includes(ride.status)) return undefined;
    let alive = true;
    // Only the driver of this ride. Any other driver who wrote on the request
    // before it was taken is not the man coming, and his price is not this
    // ride's price.
    const acceptedDriver = ride?.providers?.owner_id;
    if (ride?.providers?.name) setDriverName(ride.providers.name);
    const read = () => {
      getLastRideMessageFrom(id, 'driver', acceptedDriver)
        .then((row) => {
          if (alive) setDriverWords(row?.body || '');
        })
        .catch(() => {});
    };
    read();
    const timer = setInterval(read, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id, ride?.driver_id, ride?.status]);

  // While the ride is open, the drivers' answers come in. Three seconds is
  // enough for a demo and costs one small query.
  useEffect(() => {
    if (!id || ride?.status !== 'requested') {
      setOffers([]);
      return undefined;
    }
    let alive = true;
    const tick = () => {
      let offerRows = null;
      getRideOffers(id)
        .then((rows) => {
          if (!alive) return;
          offerRows = rows || [];
          setOffers(offerRows);
        })
        .catch(() => {});
      getRideMessages(id)
        .then((rows) => {
          if (!alive) return;
          // The name has to be the name of the man who wrote the line. Before
          // this, the card took the newest driver message from anyone and the
          // first name it could find in the offers, which put one driver's
          // words under another driver's name.
          const byOwner = new Map();
          (offerRows || []).forEach((row) => {
            if (row.providers?.owner_id) byOwner.set(row.providers.owner_id, row.providers.name);
          });
          const fromDriver = (rows || []).filter((row) => row.sender_role === 'driver');
          const last = fromDriver.length ? fromDriver[fromDriver.length - 1] : null;
          setDriverWords(last?.body || '');
          if (last && byOwner.has(last.sender_id)) setDriverName(byOwner.get(last.sender_id));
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

  // The approach leg: him to the customer. Redrawn only once he has moved far
  // enough for the old line to be wrong, so the map is not re-routed on every
  // position ping.
  const enRoute = ride?.status === 'accepted' || ride?.status === 'arriving';
  // Whether a road route for the approach has actually landed. It is a ref and
  // not state because the retry below has to read it without re-running the
  // effect, which would clear its own timer.
  const approachLanded = useRef(false);
  useEffect(() => {
    if (!enRoute) {
      approachFrom.current = null;
      approachLanded.current = false;
      setApproach({ points: [], distanceM: 0, durationS: 0 });
      return undefined;
    }
    if (!captainPoint || !ride?.pickup_lat) return undefined;
    let cancelled = false;
    let retry = null;
    // A rider opens this screen and the card already says how far the captain
    // is, so the line to him has to be there too. The old rule asked the router
    // once and then waited for the car to move 80 m before asking again, which
    // left the map showing the red journey line alone whenever that first ask
    // came back empty. Ask again on a short timer until a route lands; the
    // captain's own marker is on the map either way, and no line is drawn
    // until there is a real road to draw.
    const ask = () => {
      fetchRoute(
        { lat: ride.pickup_lat, lng: ride.pickup_lng },
        { lat: captainPoint.lat, lng: captainPoint.lng },
      )
        .then((result) => {
          if (cancelled) return;
          approachLanded.current = result.points.length > 1;
          setApproach(result);
          if (!approachLanded.current) retry = setTimeout(ask, 4000);
        })
        .catch(() => {
          if (!cancelled) retry = setTimeout(ask, 4000);
        });
    };
    const last = approachFrom.current;
    if (!last || haversineKm(last, captainPoint) >= 0.08) {
      approachFrom.current = captainPoint;
      ask();
    } else if (!approachLanded.current) {
      ask();
    }
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, [enRoute, captainPoint, ride?.pickup_lat, ride?.pickup_lng]);

  const pingCaptain = async () => {
    try {
      await pingRide(ride.id, 'customer');
      await load();
    } catch (caught) {
      setError(caught.message);
    }
  };

  // Cancelling is one tap away from a thumb that was only trying to scroll, so
  // it asks first. A ride cancelled by accident has to be requested again from
  // the beginning.
  const confirmCancel = () => {
    showDialog({
      title: 'تغيّر رأيك؟',
      body: 'لو ألغيت المشوار، الطلب يتقفل ومش هيوصل لسواق تاني.',
      confirmLabel: 'أيوة، الغِ المشوار',
      cancelLabel: 'رجّعني',
      tone: 'danger',
      onConfirm: () => cancel(),
    });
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

  // The request goes to every online driver nearby, not to one of them, so the
  // rider is told how many it reached and that the first to accept wins.
  useEffect(() => {
    if (ride?.status !== 'requested' || !ride?.pickup_lat) return undefined;
    let cancelled = false;
    getNearbyOnlineDriversCount(ride.pickup_lat, ride.pickup_lng)
      .then((count) => {
        if (!cancelled) setNearbyCount(count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ride?.status, ride?.pickup_lat, ride?.pickup_lng]);

  // The drivers who are online around him stay on this map at every step, the
  // same dots the order screen shows: the rider watches the map while he waits,
  // and a map that goes empty the moment he sends reads as "the app lost them".
  const { markers: nearbyDriverMarkers } = useNearbyDrivers();

  // 123 is Egypt's police emergency line. In the trial build this button must
  // never place that call, so it says so instead of opening the dialer.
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

  const markers = useMemo(() => {
    if (!ride) return [];
    const list = [
      // His own point, not a neutral "pickup" dot: both lines on this screen
      // start from him, so the map has to say where "him" is.
      { id: 'me', lat: ride.pickup_lat, lng: ride.pickup_lng, type: 'you', label: 'موقعك' },
      { id: 'drop', lat: ride.drop_lat, lng: ride.drop_lng, type: 'drop', label: ride.drop_text || 'الوصول' },
    ];
    if (captainPoint) {
      list.push({
        id: 'driver',
        lat: captainPoint.lat,
        lng: captainPoint.lng,
        type: 'driver',
        vehicle: ride.providers?.vehicle_type === 'car' ? 'car' : 'tuktuk',
        heading: captainPoint.heading,
        label: ride.providers?.name || 'السواق',
      });
    }
    return list;
  }, [ride, captainPoint]);

  // While he is coming, the line on the map is his road to the customer and it
  // is blue; once the trip starts the line is the trip itself and it is red.
  const approachShown = enRoute && approach.points.length > 1;
  // While the captain is coming the only blue line is his road to the customer.
  // Without a fresh position there is no blue line at all: the journey used to
  // fall through into the blue slot, so a rider whose captain had not pinged
  // saw his own trip drawn blue with the red line missing, and read it as the
  // tracking line. An empty slot is honest; a repainted journey is not.
  const shownRoute = approachShown ? approach.points : enRoute ? [] : routeInfo.points;
  const shownInfo = approachShown ? approach : routeInfo;
  // Both roads at once while he is coming: blue from him to the captain, red
  // from him to the destination. Once the customer is in the car the blue goes
  // and the red is the live trip.
  const journeyRoute = enRoute ? routeInfo.points : [];
  // What the map draws: his own point, the destination, the captain once he is
  // on the ride, and every other driver who is online around him. The captain's
  // own dot comes from his live position, not from the nearby list, so the same
  // car is never drawn twice.
  const drawMarkers = useMemo(() => {
    const captainId = ride?.driver_id || '';
    const others = nearbyDriverMarkers.filter((marker) => marker.id !== captainId);
    return [...markers, ...others];
  }, [markers, nearbyDriverMarkers, ride?.driver_id]);

  // A frame every hundred metres: close enough that the camera tightens as the
  // captain comes instead of sitting on one wide shot until he is on top of the
  // customer, far enough that it is not chasing every socket tick.
  const fitSignature = useMemo(() => {
    if (!enRoute || !captainPoint) return '';
    return `${Math.round(captainPoint.lat * 1000)}:${Math.round(captainPoint.lng * 1000)}`;
  }, [enRoute, captainPoint]);

  // One measurement for the whole screen: the road route when we have it, and
  // the straight line only until the first route arrives. The status row and
  // the map pill used to disagree because one measured the road and the other
  // the air: 609 م above, 1.1 كم on the card, for the same car at the same
  // second.
  const captainDistance = useMemo(() => {
    if (!captainPoint || !ride?.pickup_lat) return null;
    if (approach.points.length > 1 && approach.distanceM > 0) {
      return {
        metres: Math.round(approach.distanceM),
        seconds: Math.round(approach.durationS || 0),
      };
    }
    return {
      metres: Math.round(
        haversineKm(captainPoint, { lat: ride.pickup_lat, lng: ride.pickup_lng }) * 1000,
      ),
      seconds: 0,
    };
  }, [
    captainPoint,
    ride?.pickup_lat,
    ride?.pickup_lng,
    approach.points.length,
    approach.distanceM,
    approach.durationS,
  ]);

  // The camera while the captain is coming, set by number instead of by fitting
  // bounds: the zoom comes from the road distance between the two of them, and
  // the centre sits between them, weighted towards the rider so his own street
  // keeps more of the picture. The destination is not part of this at all.
  const rideFrame = useMemo(() => {
    if (!enRoute || !captainPoint || !ride?.pickup_lat) return null;
    const metres = captainDistance ? captainDistance.metres : null;
    const zoom = metres == null
      ? 14
      : metres > 3000
        ? 13
        : metres > 1000
          ? 14
          : metres > 300
            ? 15.3
            : 16.2;
    // Far away the two of them get equal weight so neither sits on the edge of
    // the frame; closer in the rider's own street matters more.
    const w = metres != null && metres > 3000 ? 0.5 : 0.6;
    return {
      center: {
        lat: ride.pickup_lat * w + captainPoint.lat * (1 - w),
        lng: ride.pickup_lng * w + captainPoint.lng * (1 - w),
      },
      zoom,
    };
  }, [enRoute, captainPoint, ride?.pickup_lat, ride?.pickup_lng, captainDistance]);

  // The camera while the captain is coming, the way the app he compares us to
  // does it: far away, the frame holds the two of them and the destination is
  // allowed off the edge; once he is close enough that the ride is what the
  // rider is watching, the frame becomes the ride itself and tightens as he
  // comes in. One threshold would flip the camera back and forth on a captain
  // who sits near it, so the two edges differ.
  const [nearRide, setNearRide] = useState(false);
  useEffect(() => {
    const metres = captainDistance ? captainDistance.metres : null;
    if (metres == null) return;
    if (!nearRide && metres <= 1000) setNearRide(true);
    else if (nearRide && metres > 1400) setNearRide(false);
  }, [captainDistance, nearRide]);
  const framing = enRoute && nearRide ? 'ride' : 'both';
  // The destination is only a fit input while nobody is coming: once a captain
  // exists the camera is about the two of them, and the destination route must
  // never pull it wide again, in either framing.
  const fitMarkers = useMemo(
    () => (enRoute && captainPoint ? markers.filter((marker) => marker.id !== 'drop') : markers),
    [markers, enRoute, captainPoint],
  );

  // The pill under the map: the captain's road while he is coming, and the
  // straight-line distance until the first road route lands, so it never goes
  // blank at the moment a rider is looking hardest at it.
  const pillText = approachShown
    ? [formatDistance(approach.distanceM), formatDuration(approach.durationS)]
        .filter(Boolean)
        .join(' · ')
    : enRoute && captainDistance
      ? formatDistance(captainDistance.metres)
      : !enRoute && shownInfo.points.length > 1
        ? [formatDistance(shownInfo.distanceM), formatDuration(shownInfo.durationS)]
            .filter(Boolean)
            .join(' · ')
        : '';

  // How far the captain is, in words a person reads rather than parses.
  const arrivalWords = useMemo(() => {
    if (!enRoute || !captainDistance) return '';
    if (captainDistance.metres < 100) return 'السواق جنبك';
    return `يوصل في حوالي ${minutesWord(minutesFrom(captainDistance))}`;
  }, [enRoute, captainDistance]);

  // The line under the status: the answer to "when". It comes from the car's
  // own distance while the captain is on his way, and from the road route once
  // the trip has started. Nothing here is a promise the app makes up.
  const etaLine = useMemo(() => {
    if (!ride) return '';
    if (ride.status === 'requested') return 'أول عرض من السواقين بيوصل في حوالي دقيقة';
    if (ride.status === 'accepted' || ride.status === 'arriving') {
      if (captainDistance) {
        // Under a hundred metres a number is worse than a word: "٠ م · دقيقة"
        // reads like a broken screen even when the position is right.
        if (captainDistance.metres < 100) return 'السواق جنبك';
        return `السواق على ${formatDistance(captainDistance.metres)} · يوصل في حوالي ${minutesWord(
          minutesFrom(captainDistance),
        )}`;
      }
      return 'السواق في السكة عليك';
    }
    if (ride.status === 'started') {
      return routeInfo.points.length > 1
        ? `فاضل ${[formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)]
            .filter(Boolean)
            .join(' · ')}`
        : 'إنت في المشوار دلوقتي';
    }
    return '';
  }, [ride, captainDistance, routeInfo.points.length, routeInfo.distanceM, routeInfo.durationS]);

  // The one thing the customer is asked after a ride: how was the driver. Read
  // once per ride, so a rating already given shows as given.
  useEffect(() => {
    let alive = true;
    if (!ride || ride.status !== 'completed') return undefined;
    getMyRatingForRide(ride.id)
      .then((row) => {
        if (alive) setRating(row || null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ride?.id, ride?.status]);

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={COLORS.orange} />
      </View>
    );
  }

  // A ride that cannot be loaded used to be a black screen with one grey line
  // and nothing to tap: no header, no back arrow, no way home. A rider who taps
  // an old notification, or whose ride row is gone, had to know Android's back
  // gesture to leave. The screen keeps its header and offers the way out.
  if (!ride) {
    return (
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Pressable
            onPress={() => router.replace('/')}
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
            المشوار مش موجود. يمكن اتلغى أو الرابط قديم.
          </Txt>
          <Button label="روح للرئيسية" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch' }} />
          <Button
            label="مشاويري"
            variant="secondary"
            onPress={() => router.replace('/orders')}
            style={{ alignSelf: 'stretch' }}
          />
        </View>
      </View>
    );
  }

  // Something he needs picked up on the way. The note goes to the driver and the
  // fee is added to what he earns, so it is his money, not a discount.
  const saveErrand = async () => {
    const text = errandDraft.trim();
    if (!text) return setError('اكتب السواق محتاج تجيب إيه');
    setErrandBusy(true);
    setError('');
    try {
      // No fee from the rider: the price is the driver's to say in the thread.
      await setRideErrand({ rideId: ride.id, text, fee: 0 });
      setErrandDraft('');
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setErrandBusy(false);
    }
  };

  // The stop: a place to pass by. No price here; that is said in the thread.
  const saveStop = async () => {
    const place = stopDraft.trim();
    if (!place) return setError('اكتب اسم المكان');
    setStopBusy(true);
    setError('');
    try {
      await askRideStop({ rideId: ride.id, place });
      setStopDraft('');
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setStopBusy(false);
    }
  };

  const submitRating = async () => {
    if (!stars) return setError('اختار كام نجمة الأول');
    setRatingBusy(true);
    setError('');
    try {
      await rateRide({ rideId: ride.id, driverId: ride.driver_id, stars, comment: ratingNote.trim() });
      setRating({ stars, comment: ratingNote.trim() });
      // His card on this same screen still said «سواق جديد» the moment the
      // rating went in. Reload so the line he is looking at is the one that
      // was just written.
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setRatingBusy(false);
    }
  };

  const pingedByDriver =
    ride.driver_pinged_at && Date.now() - new Date(ride.driver_pinged_at).getTime() < 3 * 60 * 1000;
  const stepIndex = STEPS.findIndex((item) => item.key === ride.status);
  const active = ['requested', 'accepted', 'arriving', 'started'].includes(ride.status);

  const statusLabel =
    ride.status === 'cancelled'
      ? 'المشوار اتلغى'
      : STEPS[Math.max(0, stepIndex)]?.label || 'المشوار';
  const statusLine = {
    requested: 'بندور على سواق قريب منك',
    accepted: 'السواق قبل المشوار وهو في السكة عليك',
    arriving: 'السواق مستنيك في نقطة الاستلام',
    started: 'إنت في المشوار دلوقتي',
    completed: 'وصلت بالسلامة',
    cancelled: 'المشوار اتلغى',
  }[ride.status] || '';

  // The map is the screen, the way it is on the order screen: the drivers stay
  // on it at every step, and the sheet over it holds the one thing the rider is
  // being told right now.
  const sheetHeight = Math.round(windowHeight * (windowHeight < 700 ? 0.66 : 0.58));

  return (
    <View style={styles.root}>
      <View style={StyleSheet.absoluteFill}>
        <LiveMap
          height={windowHeight}
          markers={drawMarkers}
          route={shownRoute}
          routeColor={enRoute ? APPROACH_BLUE : '#E8232B'}
          routeCasing={enRoute ? '#DCEBFF' : '#0A0A0C'}
          secondaryRoute={journeyRoute}
          secondaryColor="#E8232B"
          routeEnds={false}
          fit={fitMarkers}
          fitSignature={`${fitSignature}|${framing}`}
          frame={rideFrame}
          fitRide={framing === 'ride'}
          center={{ lat: ride.pickup_lat, lng: ride.pickup_lng }}
          zoom={15}
          interactive={false}
          padding={{ top: 110, bottom: sheetHeight + 30, left: 16, right: 16 }}
          style={styles.mapFill}
        />
      </View>

      <Pressable
        onPress={() => router.replace('/')}
        style={[styles.roundBtn, { top: insets.top + SPACE.sm, left: SPACE.md }]}
        accessibilityRole="button"
        accessibilityLabel="رجوع"
      >
        <Icon name="chevron-forward" size={20} color={COLORS.ink} />
      </Pressable>

      {/* The emergency button is one tap away at every step, out of the way of
          whatever the sheet is saying. */}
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
        <View style={styles.sheetHead}>
          <Txt variant="title" numberOfLines={1}>
            {statusLabel}
          </Txt>
          <Txt variant="meta" color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={1}>
            {statusLine}
          </Txt>
        </View>
        {etaLine || pillText ? (
          <View style={styles.etaRow}>
            <Icon name="clock" size={13} color={COLORS.orange} />
            <Txt variant="micro" color={COLORS.ink} style={{ flex: 1 }} numberOfLines={1}>
              {etaLine || pillText}
            </Txt>
          </View>
        ) : null}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md }}
          showsVerticalScrollIndicator={false}
        >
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
          <View style={styles.progressLabels}>
            {STEPS.map((item, index) => (
              <Txt
                key={item.key}
                variant="caption"
                align="center"
                numberOfLines={1}
                color={index === stepIndex ? COLORS.orange : index < stepIndex ? COLORS.ink : COLORS.faint}
                style={{ flex: 1 }}
              >
                {item.short}
              </Txt>
            ))}
          </View>

          {ride.status === 'requested' ? (
            <>
              <View style={styles.card}>
                <Txt variant="bodyStrong">
                  {nearbyCount == null
                    ? 'بندوّر على السواقين القريبين منك'
                    : nearbyCount > 0
                      // Arabic counts its nouns: 10 needs «سواقين», not «سواق».
                      ? `طلبك اتبعت لـ ${nearbyCount} ${nearbyCount === 1 ? 'سواق' : 'سواقين'} قريبين منك`
                      : 'مفيش سواق قريب متاح دلوقتي'}
                </Txt>
                <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 4 }}>
                  الطلب بيوصل لكل السواقين الشغالين حواليك، وأول واحد يقبل بيكسب. بعدها تتفقوا على السعر.
                </Txt>
              </View>
              {offers.length > 0 ? (
                <View style={{ gap: SPACE.sm }}>
                  <View style={styles.offersHead}>
                    <Txt variant="bodyStrong">عروض السواقين</Txt>
                    <Txt variant="caption" color={COLORS.muted}>
                      {offers.length === 1 ? 'عرض واحد' : `${offers.length} عروض — قارن واختار`}
                    </Txt>
                  </View>
                  {[...offers]
                    .sort((a, b) => {
                      const rated = Number(b.providers?.rating || 0) - Number(a.providers?.rating || 0);
                      if (rated !== 0) return rated;
                      return Number(a.price || 0) - Number(b.price || 0);
                    })
                    .map((offer) => (
                      <View key={offer.id} style={styles.offerCard}>
                        <View style={styles.offerTop}>
                          <View style={styles.offerPriceBox}>
                            <Txt variant="price" color={COLORS.orange}>
                              {offer.price}
                            </Txt>
                            <Txt variant="micro" color={COLORS.muted}>
                              ج.م
                            </Txt>
                          </View>
                          <View style={{ flex: 1, alignItems: 'flex-end' }}>
                            <Txt variant="bodyStrong" numberOfLines={1}>
                              {offer.providers?.name || 'سواق'}
                            </Txt>
                            <Txt variant="caption" color={COLORS.muted} numberOfLines={1}>
                              {vehicleLabel(offer.providers?.vehicle_type)}
                              {/* The plate is how he finds the right tuk-tuk at
                                  the curb, and it is already in the row. */}
                              {offer.providers?.plate ? ` · نمرة ${displayPlate(offer.providers.plate)}` : ''}
                              {offer.eta_min ? ` · ${minutesWord(offer.eta_min)}` : ''}
                              {offer.providers?.rating
                                ? ` · ${Number(offer.providers.rating).toFixed(1)} نجمة${
                                    offer.providers?.rating_count
                                      ? ` (${offer.providers.rating_count} تقييم)`
                                      : ''
                                  }`
                                : ' · سواق جديد'}
                            </Txt>
                          </View>
                        </View>
                        <View style={styles.offerActions}>
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/chat/[rideId]',
                                params: {
                                  rideId: id,
                                  role: 'customer',
                                  peer: offer.providers?.owner_id || '',
                                  title: offer.providers?.name || 'السواق',
                                },
                              })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`كلّم ${offer.providers?.name || 'السواق'}`}
                            style={styles.offerChatBtn}
                          >
                            <Icon name="chatbubble-outline" size={15} color={COLORS.accent} />
                            <Txt variant="caption" color={COLORS.accent}>
                              كلّم
                            </Txt>
                          </Pressable>
                          <Pressable
                            onPress={() => takeOffer(offer)}
                            disabled={busy}
                            style={[styles.offerAcceptBtn, busy && { opacity: 0.6 }]}
                            accessibilityRole="button"
                            accessibilityLabel={`اقبل عرض ${offer.providers?.name || ''} بـ ${offer.price} جنيه`}
                          >
                            <Txt variant="bodyStrong" color={COLORS.onPrimary}>
                              اقبل
                            </Txt>
                          </Pressable>
                        </View>
                      </View>
                    ))}
                </View>
              ) : (
                <View style={styles.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
                    <ActivityIndicator color={COLORS.accent} size="small" />
                    <Txt variant="bodyStrong">بنبعت طلبك للسواقين</Txt>
                  </View>
                  <Txt variant="caption" color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
                    أول ما سواق يبعت سعره هتلاقيه هنا، تقبله أو تسيبه
                  </Txt>
                </View>
              )}
              <View style={{ gap: SPACE.sm }}>
                <PriceField
                  label="سعرك اللي تقترحه (ج.م)"
                  value={suggestDraft}
                  onChangeText={setSuggestDraft}
                  current={ride.offered_price ? Number(ride.offered_price) : null}
                  hint="السواق بيرد بسعره، وانت تقبل اللي يعجبك. الدفع كاش بره التطبيق."
                />
                <Pressable onPress={saveSuggestion} style={styles.suggestBtnWide} accessibilityRole="button">
                  <Txt variant="bodyStrong" color={COLORS.onPrimary}>
                    ابعت السعر للسواق
                  </Txt>
                </Pressable>
              </View>

              {driverWords ? (
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/chat/[rideId]',
                      params: { rideId: id, role: 'customer', title: driverName || 'السواق' },
                    })
                  }
                  style={styles.card}
                  accessibilityRole="button"
                  accessibilityLabel="كلّم السواق"
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
                    <Icon name="chatbubble-outline" size={15} color={COLORS.accent} />
                    <Txt variant="bodyStrong" style={{ flex: 1 }}>
                      {driverName ? `${driverName} بيقول` : 'السواق بيقول'}
                    </Txt>
                  </View>
                  <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.sm }}>
                    {driverWords}
                  </Txt>
                  <Txt variant="caption" color={COLORS.accent} style={{ marginTop: SPACE.sm }}>
                    رد على السواق في المحادثة
                  </Txt>
                </Pressable>
              ) : null}


            </>
          ) : ride.driver_id ? (
            <Pressable
              onPress={() => router.push(`/driver/${ride.driver_id}`)}
              style={[styles.card, styles.captainCard]}
              accessibilityRole="button"
              accessibilityLabel="بيانات السواق"
            >
              {ride.providers?.photoUrl ? (
                <Image
                  source={{ uri: ride.providers.photoUrl }}
                  style={styles.captainPhoto}
                />
              ) : (
                <View style={styles.avatar}>
                  <Icon name="person" size={22} color={COLORS.muted} />
                </View>
              )}
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt variant="bodyStrong">{ride.providers?.name || 'السواق'}</Txt>
                {isTopDriver({
                  rating: ride.providers?.rating,
                  ratingCount: ride.providers?.rating_count,
                }) ? (
                  <View style={styles.topBadge} testID="top-driver-badge">
                    <Icon name="ribbon" size={12} color={COLORS.onAccent} />
                    <Txt variant="caption" color={COLORS.onAccent} style={{ marginLeft: 4 }}>
                      سواق مميز
                    </Txt>
                  </View>
                ) : null}
                {/* One line each: on a 320-wide phone the plate used to wrap and
                    leave «د ف» alone on a second line, and the rating wrapped the
                    same way. Ellipsis is the honest fallback there. */}
                <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={1}>
                  {vehicleLabel(ride.providers?.vehicle_type)}
                  {ride.providers?.plate ? ` · نمرة ${displayPlate(ride.providers.plate)}` : ''}
                </Txt>
                <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={1}>
                  {ride.providers?.rating
                    ? `${Number(ride.providers.rating).toFixed(1)} نجمة${
                        ride.providers?.rating_count ? ` · ${ride.providers.rating_count} تقييم` : ''
                      }`
                    : 'سواق جديد، لسه من غير تقييم'}
                </Txt>
                {arrivalWords ? (
                  <Txt variant="caption" color={COLORS.orange} style={{ marginTop: 2 }}>
                    {arrivalWords}
                  </Txt>
                ) : null}
                {ride.providers?.phone ? (
                  <Pressable
                    onPress={() => placeCall(ride.providers.phone, showDialog)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`اتصل بالسواق ${ride.providers.phone}`}
                  >
                    <Txt variant="caption" color={COLORS.accent} style={{ marginTop: 4 }}>
                      {ride.providers.phone}
                    </Txt>
                  </Pressable>
                ) : null}
              </View>
              {/* Two bare icons were a guessing game on the first ride: a speech
                  bubble and a bell, no words. Each one now says what it does
                  under the button, in the same small type the rest of the app
                  uses for captions. */}
              <View style={[styles.iconAction, { marginLeft: SPACE.xs }]}>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/chat/[rideId]',
                      params: {
                        rideId: ride.id,
                        role: 'customer',
                        title: ride.providers?.name || 'السواق',
                      },
                    })
                  }
                  style={styles.callBtn}
                  accessibilityRole="button"
                  accessibilityLabel="كلّم السواق"
                >
                  <Icon name="chatbubble-outline" size={17} color={COLORS.ink} />
                </Pressable>
                <Txt variant="micro" color={COLORS.muted} style={{ marginTop: 3 }}>
                  رسالة
                </Txt>
              </View>
              <View style={styles.iconAction}>
                <Pressable
                  onPress={pingCaptain}
                  style={styles.callBtn}
                  accessibilityRole="button"
                  accessibilityLabel="نبّه السواق"
                >
                  <Icon name="notifications-outline" size={17} color={COLORS.ink} />
                </Pressable>
                <Txt variant="micro" color={COLORS.muted} style={{ marginTop: 3 }}>
                  نبّه
                </Txt>
              </View>
            </Pressable>
          ) : null}

          {ride.driver_id ? (
            <View style={[styles.card, styles.vehicleCard]} testID="coming-vehicle">
              {/* The picture he took at sign-up, labelled with what it is: the
                  rider is looking for this exact vehicle at the kerb. */}
              <Txt variant="caption" color={COLORS.muted} style={styles.vehicleLabel}>
                العربية اللي جاية
              </Txt>
              <Image
                source={
                  ride.providers?.vehiclePhotoUrl
                    ? { uri: ride.providers.vehiclePhotoUrl }
                    : ride.providers?.vehicle_type === 'car'
                      ? require('../../../assets/vehicles/car-sil-512.png')
                      : require('../../../assets/vehicles/tuktuk-sil-512.png')
                }
                style={styles.vehiclePhoto}
                resizeMode={ride.providers?.vehiclePhotoUrl ? 'cover' : 'contain'}
              />
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
                {vehicleLabel(ride.providers?.vehicle_type)}
                {ride.providers?.plate ? ` · نمرة ${displayPlate(ride.providers.plate)}` : ''}
              </Txt>
            </View>
          ) : null}

          {driverWords && ['accepted', 'arriving', 'started'].includes(ride.status) ? (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/chat/[rideId]',
                  params: { rideId: ride.id, role: 'customer', title: driverName || 'السواق' },
                })
              }
              style={[styles.card, styles.driverSaidCard]}
              testID="driver-said"
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
                <Icon name="chatbubble-outline" size={15} color={COLORS.accent} />
                <Txt variant="caption" color={COLORS.muted} style={{ flex: 1 }}>
                  السواق بيقول
                </Txt>
              </View>
              <Txt variant="body" numberOfLines={2} style={{ marginTop: SPACE.xs }}>
                {driverWords}
              </Txt>
            </Pressable>
          ) : null}

          {ride.driver_id ? (
            <Pressable
              onPress={() =>
                router.push({ pathname: '/support', params: { rideId: ride.id, role: 'customer' } })
              }
              style={styles.supportLink}
              testID="ride-support"
            >
              <Icon name="help-circle-outline" size={16} color={COLORS.muted} />
              <Txt variant="caption" color={COLORS.muted} style={{ marginLeft: 6 }}>
                في مشكلة؟ كلمنا
              </Txt>
            </Pressable>
          ) : null}

          {/* While he is on the way: a stop to pass by, or something small to
              bring. The money is not typed here; the driver says his price in
              the thread and the rider answers it there. */}
          {['accepted', 'arriving', 'started'].includes(ride.status) && ride.driver_id ? (
            <View style={[styles.card, styles.errandCard]} testID="on-the-way-extras">
              <Txt variant="bodyStrong">محتاج حاجة في السكة؟</Txt>
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                محطة تعدّي عليها، أو حاجة صغيرة تجيلك. السعر بيتفق عليه في الشات.
              </Txt>

              {ride.stop_text ? (
                <View style={{ marginTop: SPACE.sm, alignItems: 'flex-end' }} testID="stop-asked">
                  <Txt variant="body" color={COLORS.ink}>
                    محطة: {ride.stop_text}
                  </Txt>
                  <View style={styles.errandStatus} testID="stop-answer-customer">
                    <Icon
                      name={
                        ride.stop_status === 'accepted'
                          ? 'checkmark-circle'
                          : ride.stop_status === 'declined'
                            ? 'close-circle-outline'
                            : 'time-outline'
                      }
                      size={14}
                      color={
                        ride.stop_status === 'accepted'
                          ? COLORS.ok
                          : ride.stop_status === 'declined'
                            ? COLORS.danger
                            : COLORS.muted
                      }
                    />
                    <Txt
                      variant="caption"
                      color={
                        ride.stop_status === 'accepted'
                          ? COLORS.ok
                          : ride.stop_status === 'declined'
                            ? COLORS.danger
                            : COLORS.muted
                      }
                    >
                      {ride.stop_status === 'accepted'
                        ? `السواق وافق وهيعدّي عليها${ride.stop_price ? ` · ${ride.stop_price} ج.م` : ''}`
                        : ride.stop_status === 'declined'
                          ? 'السواق مش هقدر يعدّي عليها، والمشوار زي ما هو'
                          : 'مستنيين رد السواق'}
                    </Txt>
                  </View>
                  {ride.stop_status === 'declined' ? (
                    <Pressable
                      onPress={() => router.push({ pathname: '/chat/[rideId]', params: { rideId: ride.id, role: 'customer', title: driverName || 'السواق' } })}
                      style={{ marginTop: SPACE.xs }}
                      testID="stop-settle-in-chat"
                    >
                      <Txt variant="caption" color={COLORS.accent}>اتفق معاه في الشات</Txt>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {!ride.stop_text && !ride.errand_text ? (
                <>
                  {/* A label, then the field, then a quiet button. The filled
                      pill used to sit on the field's own corner and read as
                      something dropped on the input; the one heavy button in
                      this card is the errand's, below. */}
                  <Txt variant="caption" color={COLORS.muted} style={styles.askLabel}>
                    محطة تعدّي عليها
                  </Txt>
                  <TextInput
                    value={stopDraft}
                    onChangeText={setStopDraft}
                    placeholder="فين المحطة؟ مثال: فرن الحاج سيد"
                    placeholderTextColor={COLORS.faint}
                    style={styles.rateInput}
                    textAlign="right"
                    testID="stop-place"
                  />
                  <Pressable
                    onPress={saveStop}
                    disabled={stopBusy}
                    style={({ pressed }) => [styles.quietBtn, (stopBusy || pressed) && { opacity: 0.7 }]}
                    accessibilityRole="button"
                    testID="stop-ask"
                  >
                    <Txt variant="button" color={COLORS.accent}>
                      {stopBusy ? 'بنبعت...' : 'زوّد المحطة'}
                    </Txt>
                  </Pressable>
                </>
              ) : null}

              {ride.errand_text ? (
                <View style={{ marginTop: SPACE.sm, alignItems: 'flex-end' }} testID="errand-asked">
                  <Txt variant="body" color={COLORS.ink}>
                    {ride.errand_text}
                  </Txt>
                  <View style={styles.errandStatus} testID="errand-answer-customer">
                    <Icon
                      name={
                        ride.errand_status === 'accepted'
                          ? 'checkmark-circle'
                          : ride.errand_status === 'declined'
                            ? 'close-circle-outline'
                            : 'time-outline'
                      }
                      size={14}
                      color={
                        ride.errand_status === 'accepted'
                          ? COLORS.ok
                          : ride.errand_status === 'declined'
                            ? COLORS.danger
                            : COLORS.muted
                      }
                    />
                    <Txt
                      variant="caption"
                      color={
                        ride.errand_status === 'accepted'
                          ? COLORS.ok
                          : ride.errand_status === 'declined'
                            ? COLORS.danger
                            : COLORS.muted
                      }
                    >
                      {ride.errand_status === 'accepted'
                        ? 'السواق وافق وهيبهولك'
                        : ride.errand_status === 'declined'
                          ? 'السواق مش هيعرف يحيبه'
                          : 'مستنيين رد السواق'}
                    </Txt>
                  </View>
                </View>
              ) : !ride.stop_text ? (
                <>
                  <Txt variant="caption" color={COLORS.muted} style={styles.askLabel}>
                    حاجة تجيبها في السكة
                  </Txt>
                  <TextInput
                    value={errandDraft}
                    onChangeText={setErrandDraft}
                    placeholder="مثال: هات معاك عيش من الفرن"
                    placeholderTextColor={COLORS.faint}
                    style={[styles.rateInput, { marginTop: SPACE.sm }]}
                    textAlign="right"
                    testID="errand-text"
                  />
                  <Pressable
                    onPress={saveErrand}
                    disabled={errandBusy}
                    style={({ pressed }) => [styles.errandBtn, { marginTop: SPACE.sm }, (errandBusy || pressed) && { opacity: 0.85 }]}
                    accessibilityRole="button"
                    testID="errand-send"
                  >
                    <Txt variant="button" color={COLORS.onPrimary}>
                      {errandBusy ? 'بنبعت...' : 'ابعته للسواق'}
                    </Txt>
                  </Pressable>
                </>
              ) : null}
            </View>
          ) : null}

          {ride.status === 'completed' ? (
            <Pressable
              onPress={() => router.push(`/receipt/${ride.id}`)}
              style={styles.supportLink}
              testID="ride-receipt"
              accessibilityRole="button"
              accessibilityLabel="فاتورة المشوار"
            >
              <Icon name="receipt-outline" size={16} color={COLORS.muted} />
              <Txt variant="caption" color={COLORS.muted} style={{ marginLeft: 6 }}>
                فاتورة المشوار
              </Txt>
            </Pressable>
          ) : null}

          {/* After the ride the customer is asked one thing: how was he. The
              average it feeds is what lifts a good driver in the list later. */}
          {ride.status === 'completed' && ride.driver_id ? (
            <View style={[styles.card, styles.rateCard]}>
              {rating ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt variant="bodyStrong">شكراً، قيّمت السواق</Txt>
                  <View style={[styles.starsRow, { marginTop: SPACE.xs }]}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Icon
                        key={n}
                        name="star"
                        size={18}
                        color={n <= (rating.stars || 0) ? COLORS.accent : COLORS.faint}
                      />
                    ))}
                  </View>
                  {rating.comment ? (
                    <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 4 }}>
                      {rating.comment}
                    </Txt>
                  ) : null}
                </View>
              ) : (
                <>
                  <Txt variant="bodyStrong">قيّم السواق</Txt>
                  <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                    تقييمك بيظهر للناس، وبيخلي السواقين المحترمين يوصلوك أسرع
                  </Txt>
                  <View style={[styles.starsRow, { marginTop: SPACE.sm }]}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Pressable
                        key={n}
                        onPress={() => setStars(n)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`${n} نجوم`}
                      >
                        <Icon
                          name="star"
                          size={28}
                          color={n <= stars ? COLORS.accent : COLORS.faint}
                        />
                      </Pressable>
                    ))}
                  </View>
                  <TextInput
                    value={ratingNote}
                    onChangeText={setRatingNote}
                    placeholder="كلمة عن السواق (اختياري)"
                    placeholderTextColor={COLORS.faint}
                    style={styles.rateInput}
                    textAlign="right"
                  />
                  <Pressable
                    onPress={submitRating}
                    disabled={ratingBusy}
                    style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
                    accessibilityRole="button"
                  >
                    <Txt variant="button" color={COLORS.onPrimary}>
                      {ratingBusy ? 'بنبعت...' : 'ابعت التقييم'}
                    </Txt>
                  </Pressable>
                </>
              )}
            </View>
          ) : null}

          {pingedByDriver ? (
            <View style={[styles.card, styles.pingCard]}>
              <Icon name="megaphone" size={15} color={COLORS.warn} />
              <Txt variant="caption" color={COLORS.ink} style={{ flex: 1, marginRight: 6 }}>
                السواق وصل ومستنيك
              </Txt>
            </View>
          ) : null}

          <View style={styles.card}>
            <View style={styles.line}>
              <View style={styles.dotPickup} />
              <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                {ride.pickup_text || 'الاستلام'}
              </Txt>
            </View>
            <View style={styles.routeRail} />
            <View style={styles.line}>
              <View style={styles.dotDrop} />
              <Txt variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                {ride.drop_text || 'الوصول'}
              </Txt>
            </View>
            <View style={styles.divider} />
            <View style={[styles.line, { justifyContent: 'space-between' }]}>
              <Txt variant="caption" color={COLORS.muted}>
                {ride.final_price ? 'الأجرة المتفق عليها' : 'الأجرة'}
              </Txt>
              <Txt
                variant={ride.final_price ? 'price' : 'bodyStrong'}
                color={ride.final_price ? COLORS.ink : COLORS.muted}
              >
                {ride.final_price ? `${ride.final_price} ج.م` : 'لسه مش متفقين'}
              </Txt>
            </View>
          </View>

          {/* The demo line is information about who runs the app, not a warning
              about the ride. It wore the amber of a warning, which made every
              ride look like something was wrong with it. */}
          <View style={styles.demoLine}>
            <Icon name="information-circle-outline" size={13} color={COLORS.muted} />
            <Txt variant="caption" color={COLORS.muted} style={{ flex: 1, marginRight: 6 }}>
              {DEMO_LINE}
            </Txt>
          </View>

          {/* A quiet link at the end of the page, not a full-width bar pinned
              where the thumb scrolls past the offer cards. */}
          {active && ride.status === 'requested' ? (
            <Pressable
              onPress={confirmCancel}
              disabled={busy}
              style={styles.cancelLink}
              accessibilityRole="button"
              accessibilityLabel="إلغاء المشوار"
            >
              <Txt variant="caption" color={COLORS.danger}>
                إلغاء المشوار
              </Txt>
            </Pressable>
          ) : null}

          <ErrorNote message={error} />
        </ScrollView>

        {/* An empty footer bar was leaving a strip of nothing under a ride that
            is already under way. It only appears when it has an action. */}
        {!active || ride.status === 'requested' ? (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, SPACE.md) }]}>
          {!active ? (
            <Pressable
              onPress={() => router.replace('/')}
              style={styles.primaryBtn}
              accessibilityRole="button"
            >
              <Txt variant="button" color={COLORS.onPrimary}>
                مشوار جديد
              </Txt>
            </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cancelLink: {
    alignItems: 'center',
    paddingVertical: SPACE.md,
  },
  errandCard: { padding: SPACE.md, alignItems: 'stretch' },
  errandStatus: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  errandFeeRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: SPACE.sm, width: '100%' },
  askLabel: { marginTop: SPACE.sm, alignSelf: 'flex-start' },
  quietBtn: {
    alignSelf: 'stretch',
    marginTop: SPACE.sm,
    minHeight: 40,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.accent,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errandBtn: {
    alignSelf: 'stretch',
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.sm,
    alignItems: 'center',
  },
  feeInput: {
    width: 64,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSunken,
    color: COLORS.ink,
    paddingVertical: SPACE.sm,
    fontFamily: FONTS.regular,
    fontSize: 14,
  },
  rateCard: { padding: SPACE.md, alignItems: 'flex-end' },
  starsRow: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'center' },
  rateInput: {
    width: '100%',
    marginTop: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceSunken,
    color: COLORS.ink,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    fontFamily: FONTS.regular,
    fontSize: 13,
  },
  captainPhoto: { width: 46, height: 46, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceRaised },
  vehicleCard: { padding: SPACE.sm, alignItems: 'flex-end' },
  vehicleLabel: { alignSelf: 'flex-end', marginBottom: SPACE.xs },
  vehiclePhoto: { width: '100%', height: 132, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceRaised },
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
  etaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACE.lg,
    marginBottom: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.raised,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  mapCard: {
    marginHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  map: { borderRadius: 0, borderWidth: 0 },
  routePill: {
    position: 'absolute',
    bottom: SPACE.sm,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.scrim,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
  },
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
  mapFill: { borderRadius: 0, borderWidth: 0 },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.line,
    marginBottom: SPACE.sm,
  },
  sheetHead: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.xs },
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
  progress: { flexDirection: 'row', gap: 5 },
  progressLabels: { flexDirection: 'row', gap: 5, marginTop: SPACE.xs, marginBottom: SPACE.lg },
  segment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: COLORS.line },
  segmentDone: { backgroundColor: COLORS.accent },
  segmentActive: { backgroundColor: COLORS.orange },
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
  offersHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.xs,
  },
  offerCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
    gap: SPACE.md,
  },
  offerTop: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  offerPriceBox: {
    minWidth: 78,
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.sm,
  },
  offerActions: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  offerChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  offerAcceptBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.sm,
  },
  offerChat: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestBtnWide: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.sm,
    paddingVertical: SPACE.md,
    alignItems: 'center',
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
    minHeight: 34,
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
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
  pingCard: { flexDirection: 'row', alignItems: 'center', borderColor: COLORS.warnBorder },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconAction: { alignItems: 'center' },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.pill,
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
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 7,
    marginTop: SPACE.xs,
    marginBottom: SPACE.md,
  },
  footer: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderColor: COLORS.line,
  },
  ghostBtn: {
    minHeight: 50,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },

  topBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.orange, paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, marginTop: 4 },
  supportLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  driverSaidCard: { padding: SPACE.md, borderColor: COLORS.accent, borderWidth: 1 },
});
