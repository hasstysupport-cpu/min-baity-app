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
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Pressable,
  Share,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AreaPicker from '../../components/AreaPicker';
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

  const shareTrip = async () => {
    const from = pickup?.name || 'مكان الاستلام';
    const to = drop?.name || 'مكان الوصول';
    try {
      await Share.share({
        message: `أنا في مشوار بـ فلاش: من ${from} إلى ${to}.`,
      });
    } catch (caught) {
      setError(caught.message || 'مش عارفين نشارك المشوار');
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
  const shortScreen = winH < 640;
  // On a 320x568 phone the order sheet is the screen: the map only has to show
  // the pickup and the drivers around it. At 56% the sheet was so short that the
  // service cards were sliced by the fixed action row before a person could read
  // which one was chosen; at 46% the trip card itself was taller than the map and
  // its last row was cut off. 52% holds the card whole and still leaves the sheet
  // room for the first service card.
  const mapHeight = Math.round(winH * (shortScreen ? 0.52 : 0.48));

  return (
    <View style={styles.root}>
      <View style={{ height: mapHeight }}>
        <LiveMap
          height={mapHeight}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          // Wide while the destination is still open, so the real area names are
          // readable; once there is a destination the map fits both ends.
          fit={drop?.lat && !dropPinned ? [...driverMarkers, ...(pickup?.lat ? [pickup] : []), drop] : []}
          center={pickup?.lat ? { lat: pickup.lat, lng: pickup.lng } : FUWWAH}
          // Close in from the start: at the old city-wide zoom the basemap had
          // almost no names to show, so the map read as empty. A tap keeps this
          // zoom, so a dropped pin still stays under the finger that placed it.
          zoom={qaZoom}
          // The trip card sits over the top of the map and the driver card over
          // the bottom left, so the camera centres on the strip between them.
          padding={{ top: 120, bottom: 70, left: 12, right: 12 }}
          interactive
          onTap={setDropFromMap}
          draggableMarker="drop"
          onMarkerDrag={setDropFromMap}
        />

        <Pressable
          onPress={() => router.back()}
          style={[styles.back, { top: insets.top + SPACE.sm }]}
          accessibilityLabel="رجوع"
        >
          <Icon name="chevron-forward" size={20} color={COLORS.ink} />
        </Pressable>

        {/* trip card */}
        <View style={[styles.tripCard, { top: insets.top + SPACE.sm }]}>
          <AreaPicker
            areas={areas}
            value={pickup}
            onChange={setPickup}
            label="الانطلاق من"
            renderTrigger={({ open }) => (
              <Pressable onPress={open} style={styles.tripRow}>
                <View style={styles.dotPickup} />
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={11} color={COLORS.muted}>
                    الانطلاق من
                  </Txt>
                  <Txt size={14} weight="semi" numberOfLines={1}>
                    {pickup?.name || 'اختار مكان الاستلام'}
                  </Txt>
                </View>
              </Pressable>
            )}
          />

          <View style={styles.tripDivider} />

          <Pressable onPress={() => setSearchOpen(true)} style={styles.tripRow} accessibilityRole="button">
            <View style={styles.dotDrop} />
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={11} color={COLORS.muted}>
                رايح فين؟
              </Txt>
              <Txt size={14} weight="semi" numberOfLines={1} color={drop ? COLORS.ink : COLORS.faint}>
                {naming && drop ? 'بنجيب اسم المكان…' : drop?.name || 'اكتب المكان أو دوس على الخريطة'}
              </Txt>
            </View>
            <Icon name="chevron-back" size={15} color={COLORS.muted} />
          </Pressable>

          <View style={styles.tripSummary}>
            <Icon name="clock" size={12} color={COLORS.muted} />
            <Txt variant="caption" color={COLORS.muted} style={{ flex: 1 }} numberOfLines={1}>
              {tripLine || 'اختار مكان الوصول ونقولك المسافة والوقت'}
            </Txt>
          </View>

          {/* His own places, one tap each, and a way to keep the one he just
              picked. Without this every ride starts with typing an address. */}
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
                <Txt variant="micro" color={COLORS.ink}>
                  {place.label}
                </Txt>
              </Pressable>
            ))}
            {!drop?.lat ? (
              <View style={styles.inlineHint}>
                <Icon name="locate-outline" size={12} color={COLORS.muted} />
                <Txt variant="micro" color={COLORS.muted}>
                  دوس على الخريطة تحدد وجهتك، أو اسحب الدبوس
                </Txt>
              </View>
            ) : null}
            {drop?.lat
              ? ['البيت', 'الشغل']
                  .filter((label) => !places.some((place) => place.label === label))
                  .map((label) => (
                    <Pressable
                      key={label}
                      onPress={() => rememberPlace(label)}
                      disabled={savingPlace === label}
                      style={styles.saveChip}
                      accessibilityRole="button"
                      accessibilityLabel={`احفظ المكان ك${label}`}
                    >
                      <Txt variant="micro" color={COLORS.muted}>
                        {savingPlace === label ? 'بنحفظ…' : `احفظ ${label}`}
                      </Txt>
                    </Pressable>
                  ))
              : null}
          </View>
        </View>


        {/* nearest real captain. On a short screen the floating card is what
            the sheet slices, and the line in the trip card already names him. */}
        {nearest && !shortScreen ? (
          <View style={styles.driverCard}>
            <View style={styles.driverIcon}>
              <Icon name="car-sport" size={20} color={COLORS.accent} />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={13} weight="bold" numberOfLines={1}>
                {nearest.marker.label}
              </Txt>
              <Txt size={11} color={COLORS.muted}>
                على {Math.round(nearest.metres)} متر منك
              </Txt>
            </View>
          </View>
        ) : null}
      </View>

      {/* bottom sheet */}
      <View style={[styles.sheet, { paddingBottom: insets.bottom + SPACE.md }]}>
        <View style={styles.grabber} />

        <ScrollView
          ref={sheetScroll}
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          // The share and emergency row is fixed under the list, so on a short
          // screen the last service row was sliced by it. The list scrolls clear
          // of the footer instead.
          contentContainerStyle={{ paddingBottom: (shortScreen ? 84 : SPACE.sm) + (error ? 64 : 0) }}
        >
          {/* What happens after he taps, in the order it happens. A first-time
              rider does not know whether the price is fixed, who answers, or how
              he pays, and the answer is the same every time. */}
          <View style={styles.howItWorks}>
            <Icon name="information-circle-outline" size={16} color={COLORS.orange} />
            <Txt variant="caption" color={COLORS.muted} style={{ flex: 1, lineHeight: 20 }}>
              طلبك بيوصل للسواقين القريبين منك، وأول واحد يقبل بيجيلك. السعر بتتفقوا عليه، والدفع كاش للسواق.
            </Txt>
          </View>

          <View style={styles.sheetHead}>
            <Txt variant="subheading">اختار الخدمة اللي تناسبك</Txt>

            <Pressable
              onPress={useMyLocation}
              style={styles.distanceChip}
              accessibilityRole="button"
              accessibilityLabel="استخدم موقعي الحالي"
            >
              {locating ? (
                <ActivityIndicator size="small" color={COLORS.accent} />
              ) : (
                <Icon name="navigate" size={12} color={COLORS.accent} />
              )}
              <Txt variant="micro" color={COLORS.accent}>
                موقعي
              </Txt>
            </Pressable>
          </View>

        {serviceRows.map((row) => (
          <Pressable
            key={row.key}
            onPress={row.onPress}
            style={[styles.serviceRow, row.selected && styles.serviceRowActive]}
          >
            <View style={[styles.radio, row.selected && styles.radioActive]}>
              {row.selected ? <Icon name="checkmark" size={13} color={COLORS.onPrimary} /> : null}
            </View>

            <View style={styles.serviceIcon}>
              <Icon name={row.icon} size={20} color={COLORS.orangeDeep} />
            </View>

            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={14} weight="bold">
                {row.label}
              </Txt>
              <Txt size={11} color={COLORS.muted} numberOfLines={1}>
                {row.hint}
              </Txt>
            </View>


          </Pressable>
        ))}

        {/* The platform sets no fare. The rider may name his own number here and
            the driver answers it with his, which is what keeps this an
            advertising platform and not a transport operator. */}
        <PriceField
          // The field is optional, and a bare «0» in it read as a fare of zero:
          // the first thing a new rider saw in the price box was a number he
          // never chose. The label now says optional and the placeholder is a
          // sample, not a value.
          label="سعرك اللي تقترحه (ج.م) · اختياري"
          value={suggested}
          onChangeText={setSuggested}
          placeholder="مثال: 15"
          hint="لو حبيت اقترح سعر، والسواق يرد بسعره. مش لازم، تقدر تسيبها له. الدفع كاش بره التطبيق."
        />
        </ScrollView>

        <View style={styles.actions}>
          <Pressable onPress={shareTrip} style={styles.action} accessibilityRole="button">
            <Icon name="share-social-outline" size={17} color={COLORS.muted} />
            <Txt variant="micro" color={COLORS.ink}>
              شارك المشوار
            </Txt>
          </Pressable>
          <Pressable onPress={callEmergency} style={styles.action} accessibilityRole="button">
            <Icon name="shield-checkmark-outline" size={17} color={COLORS.muted} />
            <Txt variant="micro" color={COLORS.ink}>
              زر الطوارئ
            </Txt>
          </Pressable>
        </View>

        {error ? (
          <View style={{ marginBottom: SPACE.sm }}>
            <ErrorNote message={error} />
          </View>
        ) : null}

        <Pressable
          onPress={submit}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`اطلب ${activeVehicle.label}`}
          style={({ pressed }) => [styles.orderBtn, (busy || pressed) && { opacity: 0.85 }]}
        >
          {busy ? (
            <ActivityIndicator color={COLORS.onPrimary} />
          ) : (
            <>
              <Icon name="car-sport" size={19} color={COLORS.onPrimary} />
              <Txt variant="button" color={COLORS.onPrimary}>
                اطلب {activeVehicle.label}
                {Number(suggested) > 0 ? ` · ${money(Number(suggested))}` : ''}
              </Txt>
            </>
          )}
        </Pressable>
      </View>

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
              placeholder="اكتب اسم المكان أو الشارع"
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
              <Pressable onPress={() => pickPlace(item)} style={styles.searchRow}>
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

          <Pressable onPress={() => setSearchOpen(false)} style={styles.searchMapBtn} accessibilityRole="button">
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

  back: {
    position: 'absolute',
    left: SPACE.md,
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    // A surface the same colour as the map is not a button: over the basemap the
    // arrow read as a stray mark. The hairline gives it an edge.
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    ...ELEV,
  },

  tripCard: {
    position: 'absolute',
    right: SPACE.md,
    left: 64,
    backgroundColor: COLORS.card,
    borderRadius: 20,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    ...ELEV,
  },
  tripRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingVertical: 7 },
  dotPickup: { width: 11, height: 11, borderRadius: 6, backgroundColor: COLORS.accent },
  dotDrop: { width: 11, height: 11, borderRadius: 3, backgroundColor: COLORS.orange },
  tripDivider: { height: 1, backgroundColor: COLORS.line, marginStart: 22 },
  inlineHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACE.sm },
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
  saveChip: {
    paddingHorizontal: SPACE.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  tripSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: SPACE.xs,
    paddingBottom: SPACE.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    marginTop: SPACE.xs,
  },

  mapHint: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    ...ELEV,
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

  driverCard: {
    position: 'absolute',
    bottom: 26,
    right: SPACE.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.sm,
    minWidth: 190,
    ...ELEV,
  },
  driverIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  sheet: {
    flex: 1,
    marginTop: -20,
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
  howItWorks: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE.xs,
    backgroundColor: COLORS.raised,
    borderRadius: RADIUS.sm,
    padding: SPACE.sm,
    marginBottom: SPACE.sm,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACE.sm,
  },
  distanceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.tealSoft,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
  },

  serviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    borderWidth: 1.5,
    borderColor: COLORS.line,
    borderRadius: 18,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 8,
    marginBottom: 6,
    backgroundColor: COLORS.card,
  },
  serviceRowActive: { borderColor: COLORS.accent, backgroundColor: COLORS.tealSoft },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  serviceIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  priceInput: {
    width: 92,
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
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    marginTop: 2,
    marginBottom: SPACE.sm,
  },
  step: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  actions: { flexDirection: 'row', gap: SPACE.sm, marginBottom: SPACE.sm },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: 'transparent',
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
});
