// The tuk-tuk order screen, built to his approved design.
//
// Shape: the map fills the screen, the trip card floats over it (pickup and
// drop, each one taps into the area picker), the nearest real driver card sits
// under it, and the bottom sheet carries the service choice, the price, the
// safety row and the orange order button.
//
// Every number on this screen comes from the app: the route line and its
// distance and time from fetchRoute, the driver card from the live
// driver_locations rows, the price from the vehicle the rider picked. Nothing
// here is a decoration standing in for data.

import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { ErrorNote, Txt } from '../../components/ui';
import PriceField from '../../components/PriceField';
import {
  createRide,
  getAreas,
  getMyAddresses,
  saveMyAddress,
} from '../../lib/api';
import { describePoint, searchPlaces } from '../../lib/geocode';
import { useAuth } from '../../lib/auth';
import { useDialog } from '../../components/DialogProvider';
import { DEMO_MODE, placeCall } from '../../lib/demo';
import { COLORS, ELEVATION, FUWWAH, RADIUS, SPACE, VEHICLES } from '../../lib/constants';
import { matchesArabic, money } from '../../lib/format';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

// The floating cards over the map take the design system's second elevation,
// the same one the home screen's map card uses. A hand-written shadow here had
// a blue-grey colour that does not exist in the palette and did nothing on the
// black page.
const ELEV = ELEVATION.e2;

// Flat distance between two points, in metres. Good enough to say how far the
// nearest captain is without another network call.
function metresBetween(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat = toRad((a.lat + b.lat) / 2);
  const x = dLng * Math.cos(lat);
  return Math.sqrt(dLat * dLat + x * x) * R;
}

export default function NewRideScreen() {
  const { show: showDialog } = useDialog();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const { user } = useAuth();
  const params = useLocalSearchParams();

  const [areas, setAreas] = useState([]);
  const [vehicle, setVehicle] = useState(
    VEHICLES.some((v) => v.id === params.vehicle) ? params.vehicle : 'tuktuk',
  );
  const [pickup, setPickup] = useState(null);
  const [drop, setDrop] = useState(null);
  // The rider's own suggestion, if he wants to name one. Empty means he leaves
  // it to the drivers to say their number first.
  const [suggested, setSuggested] = useState('');
  const [error, setError] = useState('');
  // The error note sits under the list, so it takes room from the list: the
  // price box was left sliced in half when it appeared. The list scrolls to its
  // end whenever a message shows, and keeps room for it.
  const sheetScroll = useRef(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0, source: 'none' });
  // Destination picking: search by name, or tap the map and drag the pin.
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [geoResults, setGeoResults] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  // A destination that came from a tap stays put: refitting the camera under the
  // person's finger moves the pin away from where he pressed and makes the pin
  // impossible to drag.
  const [dropPinned, setDropPinned] = useState(false);
  const [searchError, setSearchError] = useState('');
  // His own places, so a morning ride does not start with typing his street.
  const [places, setPlaces] = useState([]);
  const [savingPlace, setSavingPlace] = useState('');

  // A ride ordered again from its receipt. The two ends, the vehicle and the
  // fare the last one was agreed at arrive as link params: the receipt owns the
  // finished trip, this screen owns the order, and neither copies the other.
  // Nothing here is trusted beyond shape — a coordinate that is not a number is
  // dropped and the screen behaves exactly as it does on a cold open.
  const repeat = useMemo(() => {
    const fromLat = Number(params?.fromLat);
    const fromLng = Number(params?.fromLng);
    const toLat = Number(params?.toLat);
    const toLng = Number(params?.toLng);
    if (![fromLat, fromLng, toLat, toLng].every((value) => Number.isFinite(value) && value !== 0)) return null;
    return {
      pickup: { id: 'again', name: String(params?.fromText || 'مكان الاستلام'), lat: fromLat, lng: fromLng, zone: 1 },
      drop: { id: 'again', name: String(params?.toText || 'الوصول'), lat: toLat, lng: toLng },
      price: Number(params?.price) > 0 ? String(Number(params?.price)) : '',
    };
  }, [params?.fromLat, params?.fromLng, params?.fromText, params?.toLat, params?.toLng, params?.toText, params?.price]);

  useEffect(() => {
    if (!repeat) return;
    setPickup(repeat.pickup);
    setDrop(repeat.drop);
    setDropPinned(false);
    if (repeat.price) setSuggested(repeat.price);
  }, [repeat]);

  useEffect(() => {
    getMyAddresses()
      .then((rows) => setPlaces(rows || []))
      .catch(() => setPlaces([]));
  }, []);

  useEffect(() => {
    getAreas()
      .then((rows) => {
        setAreas(rows || []);
        // A ride repeated from a receipt already has its pickup; the first area
        // in the list must not overwrite it.
        if (rows?.length > 0 && !repeat) setPickup(rows[0]);
      })
      .catch((caught) => setError(caught.message));
  }, [repeat]);

  const useMyLocation = async () => {
    setError('');
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError('من غير إذن الموقع، اختار منطقتك من القائمة');
        return;
      }

      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPickup({
        id: 'me',
        name: 'موقعي الحالي',
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        zone: 1,
      });
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب موقعك، اختار المنطقة من القائمة');
    } finally {
      setLocating(false);
    }
  };

  // A tap on the map, or a drag of the destination pin, sets the destination and
  // then asks the map what that place is called, so the trip card reads like a
  // place and not like coordinates.
  const setDropFromMap = async (point) => {
    if (!point || typeof point.lat !== 'number' || typeof point.lng !== 'number') return;
    const chosen = { id: 'map', name: 'نقطة على الخريطة', lat: point.lat, lng: point.lng };
    setDrop(chosen);
    setDropPinned(true);
    setNaming(true);
    try {
      const described = await describePoint(point.lat, point.lng);
      if (described?.name) {
        setDrop((current) =>
          current && current.lat === chosen.lat && current.lng === chosen.lng
            ? { ...current, name: described.name }
            : current,
        );
      }
    } catch {
      // The point still works without a name; the neutral label stays.
    } finally {
      setNaming(false);
    }
  };

  // Type-ahead: the app's own areas first, then the map's places.
  useEffect(() => {
    const text = query.trim();
    if (!searchOpen || text.length < 2) {
      setGeoResults([]);
      setSearchBusy(false);
      setSearchError('');
      return undefined;
    }
    setSearchError('');
    let cancelled = false;
    setSearchBusy(true);
    const timer = setTimeout(() => {
      searchPlaces(text)
        .then((rows) => {
          if (!cancelled) setGeoResults(rows);
        })
        .catch((caught) => {
          if (cancelled) return;
          setGeoResults([]);
          setSearchError(String((caught && caught.message) || caught || 'search failed'));
        })
        .finally(() => {
          if (!cancelled) setSearchBusy(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, searchOpen]);

  const localMatches = useMemo(() => {
    const text = query.trim();
    if (!text) return areas;
    return areas.filter((area) => matchesArabic(area.name, text));
  }, [areas, query]);

  const pickPlace = (place) => {
    setDrop(place);
    setDropPinned(false);
    setSearchOpen(false);
    setQuery('');
    setGeoResults([]);
  };

  const rememberPlace = async (label) => {
    if (!drop) return;
    setSavingPlace(label);
    setError('');
    try {
      await saveMyAddress({
        label,
        lat: drop.lat,
        lng: drop.lng,
        text: drop.name || drop.address || 'مكان محفوظ',
      });
      const rows = await getMyAddresses();
      setPlaces(rows || []);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setSavingPlace('');
    }
  };

  const usePlace = (place) => {
    setDrop({ name: place.address_text, lat: place.lat, lng: place.lng });
    setDropPinned(true);
  };

  const { markers: driverMarkers } = useNearbyDrivers();

  // The map's own closest zoom, reachable only by a link that carries it. The
  // QA walk needs to photograph the street names at that zoom, and a walk can
  // only tap and swipe, never pinch. Nothing in the app builds this link and no
  // screen points at it, so an ordinary run never lands on it; the value is
  // clamped to the map's own range, so the worst a stray link can do is zoom.
  const qaZoom = useMemo(() => {
    const raw = Number(params?.zoom);
    if (!Number.isFinite(raw) || raw <= 0) return 15;
    return Math.min(18, Math.max(11, raw));
  }, [params?.zoom]);

  const markers = useMemo(() => {
    const list = [...driverMarkers];
    if (pickup?.lat) list.push({ id: 'pickup', lat: pickup.lat, lng: pickup.lng, type: 'pickup', label: 'الاستلام' });
    if (drop?.lat) list.push({ id: 'drop', lat: drop.lat, lng: drop.lng, type: 'drop', label: 'الوصول' });
    return list;
  }, [driverMarkers, pickup, drop]);

  // Recompute the driving line whenever the pickup or the drop changes, so the
  // map always shows the road route for the trip being ordered.
  useEffect(() => {
    let cancelled = false;

    if (!pickup?.lat || !pickup?.lng || !drop?.lat || !drop?.lng) {
      setRouteInfo({ points: [], distanceM: 0, durationS: 0, source: 'none' });
      return () => {
        cancelled = true;
      };
    }

    fetchRoute(pickup, drop).then((result) => {
      if (!cancelled) setRouteInfo(result);
    });

    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, drop?.lat, drop?.lng]);

  // The card under the trip shows a real captain from driver_locations, with
  // the real distance from the pickup. No row, no card.
  const nearest = useMemo(() => {
    if (!pickup?.lat) return null;
    let best = null;
    for (const marker of driverMarkers) {
      const metres = metresBetween(pickup, marker);
      if (!best || metres < best.metres) best = { marker, metres };
    }
    return best && best.metres < 4000 ? best : null;
  }, [driverMarkers, pickup]);

  const activeVehicle = VEHICLES.find((item) => item.id === vehicle) || VEHICLES[0];

  // The line under the two places: how far, how long, and where the nearest
  // captain is. It is the same line the home screen opens with, because it is
  // the same question ("when") and it belongs next to the two places, not at
  // the bottom of the sheet.
  const tripLine = useMemo(() => {
    const parts = [];
    if (routeInfo.points.length > 1) {
      parts.push(formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS));
    } else if (routeInfo.source === 'same-place') {
      // Picking the same area for both ends used to leave this line empty: the
      // router has no road to draw, so say why instead of saying nothing.
      parts.push('الانطلاق والوصول نفس المكان');
    }
    if (nearest) parts.push(`أقرب سواق على ${Math.round(nearest.metres)} م`);
    return parts.filter(Boolean).join(' · ');
  }, [routeInfo.points.length, routeInfo.distanceM, routeInfo.durationS, nearest]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => sheetScroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(t);
  }, [error]);

  const submit = async () => {
    setError('');

    if (!user?.id) {
      setError('لازم تسجل دخول الأول');
      return;
    }
    if (!pickup?.lat || !drop?.lat) {
      setError('اختار مكان الاستلام والوصول');
      return;
    }

    setBusy(true);
    try {
      const ride = await createRide({
        customerId: user.id,
        vehicle,
        pickup: { lat: pickup.lat, lng: pickup.lng, text: pickup.name },
        drop: { lat: drop.lat, lng: drop.lng, text: drop.name },
        suggestedPrice: Number(suggested) || 0,
      });
      router.replace(`/ride/${ride.id}`);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نطلب المشوار دلوقتي');
    } finally {
      setBusy(false);
    }
  };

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

  const serviceRows = VEHICLES.map((item) => ({
    key: item.id,
    label: item.id === 'tuktuk' ? 'توك توك عادي' : item.label,
    hint: item.hint,
    icon: item.id === 'tuktuk' ? 'car-sport' : 'car',
    onPress: () => setVehicle(item.id),
    selected: vehicle === item.id,
  }));

  // A cheap phone is 320x568, not 390x844. At 48% the trip card's own rows ran
  // past the map and the sheet sliced the hint under them, so a short screen
  // gives the map a little more room.
  // A cheap phone is 320x568, not 390x844. Everything below is sized so the
  // same four steps hold on both without a sliced card or a button under the
  // fold.
  const shortScreen = winH < 640;

  // The order is four questions, asked one at a time. The sheet carries only
  // the question being answered and the answers already given; the button says
  // what it will do, and the last one is the only one that sends anything.
  //   1 الوجهة  2 الخدمة  3 السعر  4 المراجعة (هنا بس بيتبعت الطلب)
  const [step, setStep] = useState(1);
  const [picking, setPicking] = useState(null); // 'pickup' | 'drop' while the map is the input
  const [pickupSheet, setPickupSheet] = useState(false);
  const [searchMode, setSearchMode] = useState('drop'); // which end the search is for

  const canPlace = Boolean(pickup?.lat && drop?.lat);
  const stepNames = ['الوجهة', 'الخدمة', 'السعر', 'المراجعة'];

  const openSearch = (mode) => {
    setSearchMode(mode);
    setSearchOpen(true);
    setPicking(null);
  };

  // A tap on the map answers whichever end is being asked for. The destination
  // is the default, so a first-time rider who just taps the map gets a
  // destination, not a silent pickup change.
  const handleMapTap = (point) => {
    if (!point) return;
    if (picking === 'pickup') {
      const chosen = { id: 'map', name: 'نقطة على الخريطة', lat: point.lat, lng: point.lng, zone: 1 };
      setPickup(chosen);
      setPicking(null);
      describePoint(point.lat, point.lng)
        .then((described) => {
          if (described?.name) {
            setPickup((current) =>
              current && current.lat === chosen.lat && current.lng === chosen.lng
                ? { ...current, name: described.name }
                : current,
            );
          }
        })
        .catch(() => {});
      return;
    }
    setDropFromMap(point);
  };

  // The pickup, when the phone will not say where he is: he names it or he
  // points at it. «موقعي الحالي» is offered, never assumed, and a refused
  // permission leaves the three ways out on screen instead of a dead row.
  const [pickError, setPickError] = useState('');
  const useMyLocationForPickup = async () => {
    setPickError('');
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setPickError('من غير إذن الموقع، اكتب مكانك أو دوس على الخريطة.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPickup({
        id: 'me',
        name: 'موقعي الحالي',
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        zone: 1,
      });
      setPickupSheet(false);
    } catch (caught) {
      setPickError(caught.message || 'مش عارفين نجيب موقعك، اكتب مكانك أو دوس على الخريطة.');
    } finally {
      setLocating(false);
    }
  };

  const primaryLabel = (() => {
    if (step === 1) return drop?.lat ? 'التالي: الخدمة' : 'حدد وجهتك';
    if (step === 2) return 'التالي: السعر';
    if (step === 3) return 'راجع طلبك';
    return `اطلب ${activeVehicle.id === 'tuktuk' ? 'توك توك' : activeVehicle.label}`;
  })();

  const primaryAction = () => {
    setError('');
    if (step === 1) {
      if (!drop?.lat) return openSearch('drop');
      return setStep(2);
    }
    if (step === 2) return setStep(3);
    if (step === 3) return setStep(4);
    return submit();
  };

  const skipPrice = () => {
    setSuggested('');
    setStep(4);
  };

  const goBackStep = () => {
    setError('');
    if (step > 1) setStep(step - 1);
    else router.back();
  };

  const recapVehicle = activeVehicle.id === 'tuktuk' ? 'توك توك عادي' : activeVehicle.label;

  return (
    <View style={styles.root}>
      {/* The map is the screen; the live drivers stay on it at every step. */}
      <View style={StyleSheet.absoluteFill}>
        <LiveMap
          height={winH}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          fit={drop?.lat && !dropPinned ? [...driverMarkers, ...(pickup?.lat ? [pickup] : []), drop] : []}
          center={pickup?.lat ? { lat: pickup.lat, lng: pickup.lng } : FUWWAH}
          zoom={qaZoom}
          padding={{ top: 130, bottom: Math.round(winH * (shortScreen ? 0.56 : 0.52)), left: 12, right: 12 }}
          interactive
          onTap={handleMapTap}
          draggableMarker="drop"
          onMarkerDrag={setDropFromMap}
        />
      </View>

      <Pressable
        onPress={goBackStep}
        style={[styles.roundBtn, { top: insets.top + SPACE.sm, left: SPACE.md }]}
        accessibilityRole="button"
        accessibilityLabel={step > 1 ? 'الخطوة اللي قبل' : 'رجوع'}
      >
        <Icon name="chevron-forward" size={20} color={COLORS.ink} />
      </Pressable>

      {/* The emergency button stays one tap away on every step, out of the way
          of the question the sheet is asking. */}
      <Pressable
        onPress={callEmergency}
        style={[styles.roundBtn, styles.shieldBtn, { top: insets.top + SPACE.sm, right: SPACE.md }]}
        accessibilityRole="button"
        accessibilityLabel="زر الطوارئ"
      >
        <Icon name="shield-checkmark-outline" size={18} color={COLORS.accent} />
      </Pressable>

      {picking ? (
        <View style={[styles.mapBanner, { top: insets.top + 56 }]}>
          <Icon name="locate-outline" size={13} color={COLORS.accent} />
          <Txt variant="micro" color={COLORS.ink}>
            {picking === 'pickup' ? 'دوس على الخريطة تحدد مكان الاستلام' : 'دوس على الخريطة تحدد وجهتك'}
          </Txt>
        </View>
      ) : null}

      <View style={[styles.sheet, { paddingBottom: insets.bottom + SPACE.md, maxHeight: Math.round(winH * (shortScreen ? 0.74 : 0.62)) }]}>
        <View style={styles.grabber} />

        <View style={styles.steps}>
          {stepNames.map((name, index) => {
            const n = index + 1;
            const done = n < step || (n === 1 && canPlace && step === 1);
            return (
              <React.Fragment key={name}>
                {index ? <Txt size={11} color={COLORS.faint}>·</Txt> : null}
                <Txt
                  size={11}
                  weight={n === step ? 'semi' : 'regular'}
                  color={n === step ? COLORS.accent : done ? COLORS.ok : COLORS.faint}
                >
                  {name}
                  {done && n !== step ? ' ✓' : ''}
                </Txt>
              </React.Fragment>
            );
          })}
        </View>

        <ScrollView
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingBottom: 2 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
        {step === 1 ? (
          <>
            <Txt size={22} weight="bold">
              رايح فين؟
            </Txt>
            <Txt size={13} color={COLORS.muted} style={{ marginTop: 4 }}>
              اكتب المكان، أو دوس على الخريطة.
            </Txt>

            <View style={styles.card}>
              <Pressable onPress={() => setPickupSheet(true)} style={styles.row} accessibilityRole="button">
                <View style={styles.dotAmber} />
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={11} color={COLORS.muted}>الاستلام</Txt>
                  <Txt size={15} weight="semi" numberOfLines={1}>
                    {pickup?.name || 'اختار مكان الاستلام'}
                  </Txt>
                </View>
                <Txt size={12} weight="semi" color={COLORS.accent}>تغيير</Txt>
              </Pressable>

              <Pressable
                onPress={() => openSearch('drop')}
                style={[styles.row, styles.rowLast, !drop?.lat && styles.rowActive]}
                accessibilityRole="button"
              >
                <View style={drop?.lat ? styles.dotGreen : styles.dotHollow} />
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={11} color={COLORS.muted}>الوجهة</Txt>
                  <Txt
                    size={15}
                    weight="semi"
                    numberOfLines={1}
                    color={drop?.lat ? COLORS.ink : COLORS.faint}
                  >
                    {naming && drop ? 'بنجيب اسم المكان…' : drop?.name || 'اكتب المكان أو دوس على الخريطة'}
                  </Txt>
                </View>
                {drop?.lat ? (
                  <Txt size={12} weight="semi" color={COLORS.accent}>تغيير</Txt>
                ) : (
                  <Icon name="chevron-back" size={15} color={COLORS.muted} />
                )}
              </Pressable>
            </View>

            {/* On the small phone this row was being pushed under the button
                and never seen, so the two services are chosen on their own
                step there instead of a shortcut nobody could reach. */}
            {places.length && !shortScreen ? (
              <View style={styles.placesRow}>
                {places.map((place) => (
                  <Pressable
                    key={place.id}
                    onPress={() => usePlace(place)}
                    style={styles.placeChip}
                    accessibilityRole="button"
                    accessibilityLabel={`روح ${place.label}`}
                  >
                    <Icon name="star-outline" size={12} color={COLORS.accent} />
                    <Txt variant="micro" color={COLORS.ink}>{place.label}</Txt>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Txt size={22} weight="bold">اختار الخدمة</Txt>
            <Txt size={13} color={COLORS.muted} style={{ marginTop: 4 }}>
              وجهتك اتحددت. فضل حاجة واحدة: الخدمة.
            </Txt>

            <View style={styles.tripCard}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt size={13} color={COLORS.muted}>من {pickup?.name || 'الاستلام'}</Txt>
                  <Txt size={16} weight="bold" numberOfLines={1} style={{ marginTop: 2 }}>
                    إلى {drop?.name || 'الوجهة'}
                  </Txt>
                </View>
                <Pressable onPress={() => setStep(1)} accessibilityRole="button">
                  <Txt size={12} weight="semi" color={COLORS.accent}>تغيير</Txt>
                </Pressable>
              </View>
              <Txt size={12} color={COLORS.muted} style={{ marginTop: 6 }}>
                {tripLine || 'بنحسب المسافة والوقت…'}
              </Txt>
            </View>

            <View style={styles.svcRow}>
              {serviceRows.map((row) => (
                <Pressable
                  key={row.key}
                  onPress={row.onPress}
                  style={[styles.svcCard, row.selected && styles.svcCardOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: row.selected }}
                  accessibilityLabel={row.label}
                >
                  <View style={[styles.svcIcon, row.selected && styles.svcIconOn]}>
                    <Icon name={row.icon} size={18} color={row.selected ? COLORS.orangeDeep : COLORS.accent} />
                  </View>
                  <Txt size={14} weight="bold" style={{ marginTop: 6 }}>{row.label}</Txt>
                  <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>{row.hint}</Txt>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <Txt size={22} weight="bold">عايز تقترح سعر؟</Txt>
            <Txt size={13} color={COLORS.muted} style={{ marginTop: 4 }}>
              اختياري. لو سيبته، السواق هو اللي يقول سعره.
            </Txt>
            <View style={{ marginTop: SPACE.md }}>
              <PriceField
                label="سعرك اللي تقترحه (ج.م)"
                value={suggested}
                onChangeText={setSuggested}
                placeholder="مثال: 15"
                hint="السواق بيرد بسعره، وإنت اللي تختار توافق ولا لأ. الدفع كاش بره التطبيق."
              />
            </View>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <Txt size={shortScreen ? 20 : 22} weight="bold">كل حاجة جاهزة</Txt>
            {shortScreen ? null : (
              <Txt size={13} color={COLORS.muted} style={{ marginTop: 4 }}>
                راجع المشوار مرة، وبعدها اطلب.
              </Txt>
            )}
            <View style={styles.recap}>
              <View style={styles.recapRow}>
                <Txt size={13} color={COLORS.muted}>من</Txt>
                <Txt size={14} weight="semi" numberOfLines={1} style={{ flex: 1, textAlign: 'left' }}>
                  {pickup?.name || 'الاستلام'}
                </Txt>
              </View>
              <View style={styles.recapRow}>
                <Txt size={13} color={COLORS.muted}>إلى</Txt>
                <Txt size={14} weight="semi" numberOfLines={1} style={{ flex: 1, textAlign: 'left' }}>
                  {drop?.name || 'الوجهة'}
                </Txt>
              </View>
              <View style={styles.recapRow}>
                <Txt size={13} color={COLORS.muted}>الخدمة</Txt>
                <Txt size={14} weight="semi">{recapVehicle}</Txt>
              </View>
              <View style={styles.recapRow}>
                <Txt size={13} color={COLORS.muted}>سعرك</Txt>
                <Txt size={14} weight="semi" color={Number(suggested) > 0 ? COLORS.accent : COLORS.ink}>
                  {Number(suggested) > 0 ? money(Number(suggested)) : 'سيبه للسواق'}
                </Txt>
              </View>
              <View style={[styles.recapRow, { borderBottomWidth: 0 }]}>
                <Txt size={13} color={COLORS.muted}>الدفع</Txt>
                <Txt size={14} weight="semi">كاش للسواق</Txt>
              </View>
            </View>
            <Pressable onPress={() => setStep(2)} accessibilityRole="button" style={{ alignSelf: 'center', marginTop: SPACE.sm }}>
              <Txt size={12} weight="semi" color={COLORS.accent}>عدّل الطلب</Txt>
            </Pressable>
          </>
        ) : null}

        {error ? (
          <View style={{ marginTop: SPACE.sm }}>
            <ErrorNote message={error} />
          </View>
        ) : null}

        </ScrollView>

        <Pressable
          onPress={primaryAction}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={primaryLabel}
          style={({ pressed }) => [styles.orderBtn, { marginTop: SPACE.md }, (busy || pressed) && { opacity: 0.85 }]}
        >
          {busy ? (
            <ActivityIndicator color={COLORS.onPrimary} />
          ) : (
            <>
              <Icon
                name={step === 1 ? 'search' : step === 4 ? 'car-sport' : 'arrow-back'}
                size={18}
                color={COLORS.onPrimary}
              />
              <Txt variant="button" color={COLORS.onPrimary}>
                {primaryLabel}
                {step === 4 && Number(suggested) > 0 ? ` · ${money(Number(suggested))}` : ''}
              </Txt>
            </>
          )}
        </Pressable>

        {step === 2 || step === 3 ? (
          <Pressable onPress={skipPrice} accessibilityRole="button" style={styles.underBtn}>
            <Txt size={12} color={COLORS.muted}>سيبه للسواق يحدد السعر</Txt>
          </Pressable>
        ) : (
          <View style={styles.underBtn}>
            <Txt size={11} color={COLORS.faint} style={{ textAlign: 'center' }}>
              {step === 1
                ? 'أول حاجة الوجهة. بعدها الخدمة، والسعر لو حبيت.'
                : shortScreen
                  ? 'أول سواق يقبل بيجيلك.'
                  : 'أول سواق يقبل بيجيلك. زر الطوارئ فوق على الشمال في أي وقت.'}
            </Txt>
          </View>
        )}
      </View>

      {/* Where he starts from, when the phone will not say: name it, or point
          at it on the map. */}
      <Modal visible={pickupSheet} animationType="slide" transparent onRequestClose={() => setPickupSheet(false)}>
        <View style={styles.pickBackdrop}>
          <View style={[styles.pickSheet, { paddingBottom: insets.bottom + SPACE.lg }]}>
            <View style={styles.pickHead}>
              <Txt variant="heading">مكان الاستلام</Txt>
              <Pressable onPress={() => setPickupSheet(false)} hitSlop={12} accessibilityRole="button">
                <Icon name="close" size={18} color={COLORS.muted} />
              </Pressable>
            </View>

            <Pressable
              onPress={useMyLocationForPickup}
              style={styles.pickRow}
              accessibilityRole="button"
              accessibilityLabel="استخدم موقعي الحالي"
            >
              <Icon name="navigate" size={17} color={COLORS.accent} />
              <Txt size={14} weight="semi" style={{ flex: 1, textAlign: 'right' }}>موقعي الحالي</Txt>
              {locating ? <ActivityIndicator size="small" color={COLORS.accent} /> : null}
            </Pressable>

            {/* The search opens over this sheet, so the sheet has to close
                first: otherwise picking a place from the search drops the
                rider back onto the pickup sheet he had already answered. */}
            <Pressable
              onPress={() => {
                setPickupSheet(false);
                openSearch('pickup');
              }}
              style={styles.pickRow}
              accessibilityRole="button"
            >
              <Icon name="search" size={17} color={COLORS.accent} />
              <Txt size={14} weight="semi" style={{ flex: 1, textAlign: 'right' }}>اكتب مكان الاستلام</Txt>
            </Pressable>

            <Pressable
              onPress={() => {
                setPickupSheet(false);
                setPicking('pickup');
              }}
              style={styles.pickRow}
              accessibilityRole="button"
            >
              <Icon name="map-outline" size={17} color={COLORS.accent} />
              <Txt size={14} weight="semi" style={{ flex: 1, textAlign: 'right' }}>دوس على الخريطة</Txt>
            </Pressable>

            {pickError ? (
              <View style={{ marginTop: SPACE.sm }}>
                <ErrorNote message={pickError} />
              </View>
            ) : null}

            <View style={{ height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.sm }} />
            <ScrollView style={{ maxHeight: shortScreen ? 150 : 230 }}>
              {areas.map((area) => (
                <Pressable
                  key={area.id}
                  onPress={() => {
                    setPickup(area);
                    setPickupSheet(false);
                  }}
                  style={styles.pickRow}
                  accessibilityRole="button"
                >
                  <Icon name="business-outline" size={16} color={COLORS.muted} />
                  <Txt size={14} style={{ flex: 1, textAlign: 'right' }}>{area.name}</Txt>
                  {pickup?.id === area.id ? <Icon name="checkmark" size={15} color={COLORS.ok} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={searchOpen} animationType="slide" onRequestClose={() => setSearchOpen(false)}>
        <View style={[styles.searchSheet, { paddingTop: insets.top + SPACE.md }]}>
          <View style={styles.searchHead}>
            <Pressable onPress={() => setSearchOpen(false)} style={styles.searchClose} accessibilityLabel="قفل البحث">
              <Icon name="close" size={18} color={COLORS.ink} />
            </Pressable>
            <TextInput
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder={searchMode === 'pickup' ? 'اكتب مكان الاستلام أو الشارع' : 'اكتب اسم المكان أو الشارع'}
              placeholderTextColor={COLORS.faint}
              style={styles.searchInput}
              accessibilityLabel="بحث عن مكان"
            />
          </View>

          {searchBusy ? <ActivityIndicator color={COLORS.accent} style={{ marginTop: SPACE.md }} /> : null}

          <FlatList
            data={[...localMatches.map((area) => ({ ...area, source: 'area' })), ...geoResults]}
            keyExtractor={(item, index) => `${item.source || 'area'}-${item.id}-${index}`}
            keyboardShouldPersistTaps="handled"
            style={{ marginTop: SPACE.sm }}
            ListEmptyComponent={
              <View style={{ marginTop: SPACE.md }}>
                <Txt variant="caption" color={COLORS.muted} style={{ textAlign: 'right' }}>
                  {query.trim().length < 2
                    ? 'اكتب حرفين على الأقل، أو دوس على الخريطة وحدد المكان بالدبوس'
                    : 'مفيش نتايج بالاسم ده، جرّب اسم تاني أو دوس على الخريطة'}
                </Txt>
                {searchError ? (
                  <Txt variant="micro" color={COLORS.orangeDeep} style={{ textAlign: 'right', marginTop: 4 }}>
                    {`البحث مش رادّ: ${searchError}`}
                  </Txt>
                ) : null}
              </View>
            }
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  if (searchMode === 'pickup') {
                    setPickup({ ...item, id: item.id || 'picked', zone: 1 });
                    setSearchOpen(false);
                    setQuery('');
                    setGeoResults([]);
                    return;
                  }
                  pickPlace(item);
                }}
                style={styles.searchRow}
              >
                <View style={styles.searchPin}>
                  <Icon
                    name={item.source === 'geo' ? 'location-outline' : 'business-outline'}
                    size={16}
                    color={COLORS.accent}
                  />
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={14} weight="semi" numberOfLines={1}>
                    {item.name}
                  </Txt>
                  <Txt size={11} color={COLORS.muted} numberOfLines={1}>
                    {item.source === 'geo' ? 'من الخريطة' : 'منطقة في الخدمة'}
                  </Txt>
                </View>
              </Pressable>
            )}
          />

          <Pressable
            onPress={() => {
              setSearchOpen(false);
              setPicking(searchMode);
            }}
            style={styles.searchMapBtn}
            accessibilityRole="button"
          >
            <Icon name="map-outline" size={15} color={COLORS.ink} />
            <Txt variant="caption" color={COLORS.ink}>
              اختار من الخريطة بالدبوس
            </Txt>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },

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
    ...ELEV,
  },
  shieldBtn: { borderColor: COLORS.warnBorder },

  mapBanner: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.line,
    ...ELEV,
  },

  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    ...ELEV,
  },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.line,
    marginBottom: SPACE.sm,
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginBottom: SPACE.sm,
  },

  card: {
    marginTop: SPACE.md,
    backgroundColor: COLORS.raised,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  rowLast: { borderBottomWidth: 0 },
  rowActive: { borderWidth: 1.5, borderColor: COLORS.accent, borderRadius: 14, backgroundColor: COLORS.accentSoft },
  dotAmber: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.accent },
  dotGreen: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.ok },
  dotHollow: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: COLORS.faint },

  placesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm, justifyContent: 'flex-end' },
  placeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACE.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.card,
  },

  tripCard: {
    marginTop: SPACE.md,
    backgroundColor: COLORS.raised,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.md,
  },
  svcRow: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.md },
  svcCard: {
    flex: 1,
    backgroundColor: COLORS.raised,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.line,
    padding: SPACE.md,
    alignItems: 'flex-end',
  },
  svcCardOn: { borderColor: COLORS.accent, backgroundColor: COLORS.accentSoft },
  svcIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  svcIconOn: { backgroundColor: COLORS.accent },

  recap: {
    marginTop: SPACE.md,
    backgroundColor: COLORS.raised,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.md,
  },
  recapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACE.sm,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },

  orderBtn: {
    height: 54,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
  },
  underBtn: { alignSelf: 'center', marginTop: SPACE.sm, paddingVertical: 4 },

  pickBackdrop: { flex: 1, backgroundColor: COLORS.scrim, justifyContent: 'flex-end' },
  pickSheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
  },
  pickHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACE.sm,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },

  searchSheet: { flex: 1, backgroundColor: COLORS.bg, paddingHorizontal: SPACE.lg },
  searchHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  searchClose: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingHorizontal: SPACE.md,
    paddingVertical: 10,
    color: COLORS.ink,
    textAlign: 'right',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  searchPin: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
  },
});
