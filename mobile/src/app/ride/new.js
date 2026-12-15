import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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

import { bookingStep } from '../../lib/rideUi';
import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { ErrorNote, Txt } from '../../components/ui';
import PriceField from '../../components/PriceField';
import { createRide, getAreas } from '../../lib/api';
import { describePoint, searchPlaces } from '../../lib/geocode';
import { useAuth } from '../../lib/auth';
import { COLORS, ELEVATION, FUWWAH, RADIUS, SPACE, VEHICLES } from '../../lib/constants';
import { matchesArabic, money } from '../../lib/format';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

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
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0, source: 'none' });
  // Destination picking: search by name, or tap the map and drag the pin.
  const [searchTarget, setSearchTarget] = useState(null);
  const searchOpen = searchTarget !== null;
  const openSearch = (target) => {
    setQuery('');
    setGeoResults([]);
    setSearchError('');
    setSearchTarget(target);
  };
  const [query, setQuery] = useState('');
  const [geoResults, setGeoResults] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [naming, setNaming] = useState(false);
  // A destination that came from a tap stays put: refitting the camera under the
  // person's finger moves the pin away from where he pressed and makes the pin
  // impossible to drag.
  const [dropPinned, setDropPinned] = useState(false);
  const [searchError, setSearchError] = useState('');

  useEffect(() => {
    getAreas()
      .then((rows) => {
        setAreas(rows || []);
      })
      .catch(() => setError('المناطق مش متاحة حاليًا. استخدم موقعك أو ابحث باسم الشارع.'));
  }, []);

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
      setDropPinned(false);
      setPickup({
        id: 'me',
        name: 'موقعي الحالي',
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        zone: 1,
      });
    } catch (caught) {
      setError('مش قادرين نحدد موقعك. اختار مكان الركوب بالاسم.');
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
    setError('');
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
    setGeoResults([]);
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
    setError('');
    if (searchTarget === 'pickup') {
      setPickup(place);
      setDropPinned(false);
    } else {
      setDrop(place);
      setDropPinned(false);
    }
    setSearchTarget(null);
    setQuery('');
    setGeoResults([]);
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

    setRouteInfo({ points: [], distanceM: 0, durationS: 0, source: 'none' });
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
  }, [routeInfo.points.length, routeInfo.distanceM, routeInfo.durationS, routeInfo.source, nearest]);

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
      setError('تعذّر إرسال الطلب. راجع اتصالك وشوف مشاويرك قبل ما تحاول تاني.');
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

  const callEmergency = () => {
    Alert.alert('زر الطوارئ', 'هنفتح لوحة الاتصال على رقم الطوارئ 123.', [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'اتصل', style: 'destructive', onPress: () => Linking.openURL('tel:123').catch(() => {}) },
    ]);
  };

  const serviceRows = VEHICLES.map((item) => ({
    key: item.id,
    label: item.id === 'tuktuk' ? 'توك توك عادي' : item.label,
    hint: item.hint,
    icon: item.id === 'tuktuk' ? 'car-sport' : 'car',
    onPress: () => setVehicle(item.id),
    selected: vehicle === item.id,
  }));

  const mapHeight = Math.max(180, Math.min(260, Math.round(winH * 0.28)));
  const step = bookingStep(pickup, drop);
  const actionLabel = {
    pickup: 'اختار مكان الركوب',
    destination: 'اختار مكان الوصول',
    same: 'غيّر مكان الوصول',
    ready: `راجع طلب ${activeVehicle.label}`,
  }[step];

  const reviewOrder = () => {
    if (step !== 'ready') {
      openSearch(step === 'pickup' ? 'pickup' : 'destination');
      return;
    }
    const fare = Number(suggested) > 0
      ? `سعرك المقترح ${money(Number(suggested))}. لو سواق قبله المشوار هيتأكد.`
      : 'استنى عروض السواقين واختار السعر اللي يناسبك.';
    Alert.alert(
      `تأكيد طلب ${activeVehicle.label}`,
      `من ${pickup.name}\nإلى ${drop.name}\n\n${fare}\nالدفع كاش بعد الوصول.`,
      [{ text: 'تعديل', style: 'cancel' }, { text: 'ابعت الطلب', onPress: submit }],
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heading}>
          <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="رجوع">
            <Icon name="chevron-forward" size={20} color={COLORS.ink} />
          </Pressable>
          <Txt variant="title" style={{ flex: 1 }}>مشوار جديد</Txt>
        </View>

        <View style={styles.tripCard}>
          <View style={styles.tripRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => openSearch('pickup')}
              disabled={locating}
              style={[styles.tripRow, { flex: 1 }]}
            >
              <View style={styles.dotPickup} />
              <View style={{ flex: 1 }}>
                <Txt variant="meta" color={COLORS.muted}>هتركب منين؟</Txt>
                <Txt variant="bodyStrong">{pickup?.name || 'اختار مكان الركوب'}</Txt>
              </View>
              <Icon name="chevron-back" size={16} color={COLORS.muted} />
            </Pressable>
            <Pressable
              onPress={useMyLocation}
              disabled={locating}
              style={styles.distanceChip}
              accessibilityRole="button"
              accessibilityLabel="استخدم موقعي الحالي للركوب"
            >
              {locating ? <ActivityIndicator color={COLORS.orange} /> : <Icon name="navigate" size={16} color={COLORS.orange} />}
              <Txt variant="meta" color={COLORS.orange}>موقعي</Txt>
            </Pressable>
          </View>
          <View style={styles.tripDivider} />
          <Pressable onPress={() => openSearch('destination')} style={styles.tripRow} accessibilityRole="button">
            <View style={styles.dotDrop} />
            <View style={{ flex: 1 }}>
              <Txt variant="meta" color={COLORS.muted}>رايح فين؟</Txt>
              <Txt variant="bodyStrong">{naming && drop ? 'بنجيب اسم المكان…' : drop?.name || 'اختار مكان الوصول'}</Txt>
            </View>
            <Icon name="chevron-back" size={16} color={COLORS.muted} />
          </Pressable>
          {tripLine || step === 'same' ? (
            <View style={styles.tripSummary}>
              <Txt variant="meta" color={step === 'same' ? COLORS.orange : COLORS.muted} style={{ flex: 1 }}>
                {step === 'same' ? 'مكان الركوب والوصول واحد. اختار مكان مختلف.' : tripLine}
              </Txt>
            </View>
          ) : null}
        </View>

        <Txt variant="meta" color={COLORS.muted}>
          {drop ? 'لتغيير الوصول، حرّك الدبوس أو اضغط على مكان تاني' : 'ممكن كمان تحدد مكان الوصول بضغطة على الخريطة'}
        </Txt>
        <LiveMap
          height={mapHeight}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          fit={dropPinned ? [] : [pickup, drop].filter((point) => point?.lat && point?.lng)}
          fitSignature={`${pickup?.lat},${pickup?.lng}|${drop?.lat},${drop?.lng}`}
          center={pickup?.lat ? pickup : FUWWAH}
          zoom={qaZoom}
          interactive
          onTap={setDropFromMap}
          draggableMarker="drop"
          onMarkerDrag={setDropFromMap}
        />

        <Txt variant="subheading">اختار وسيلة الركوب</Txt>
        {serviceRows.map((row) => (
          <Pressable
            key={row.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: row.selected }}
            onPress={row.onPress}
            style={[styles.serviceRow, row.selected && styles.serviceRowActive]}
          >
            <View style={[styles.radio, row.selected && styles.radioActive]}>
              {row.selected ? <Icon name="checkmark" size={13} color={COLORS.onPrimary} /> : null}
            </View>

            <View style={styles.serviceIcon}>
              <Icon name={row.icon} size={20} color={COLORS.orangeDeep} />
            </View>

            <View style={{ flex: 1 }}>
              <Txt size={14} weight="bold">
                {row.label}
              </Txt>
              <Txt variant="meta" color={COLORS.muted}>
                {row.hint}
              </Txt>
            </View>
          </Pressable>
        ))}

        {/* The platform sets no fare. The rider may name his own number here and
            the driver answers it with his, which is what keeps this an
            advertising platform and not a transport operator. */}
        <PriceField
          label="اقترح سعر (اختياري)"
          value={suggested}
          onChangeText={setSuggested}
          placeholder="0"
          hint="سيبها فاضية عشان تستقبل عروض السواقين. الدفع كاش للسواق بعد المشوار."
        />

        <View style={styles.actions}>
          <Pressable onPress={shareTrip} style={styles.action} accessibilityRole="button">
            <Icon name="share-social-outline" size={17} color={COLORS.muted} />
            <Txt variant="meta" color={COLORS.ink}>
              شارك المشوار
            </Txt>
          </Pressable>
          <Pressable onPress={callEmergency} style={styles.action} accessibilityRole="button">
            <Icon name="shield-checkmark-outline" size={17} color={COLORS.muted} />
            <Txt variant="meta" color={COLORS.ink}>
              زر الطوارئ
            </Txt>
          </Pressable>
        </View>

      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + SPACE.sm }]}>
        {error ? (
          <View style={{ marginBottom: SPACE.sm }}>
            <ErrorNote message={error} />
          </View>
        ) : null}

        <Pressable
          onPress={reviewOrder}
          disabled={busy || locating}
          accessibilityState={{ disabled: busy || locating, busy: busy || locating }}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={({ pressed }) => [styles.orderBtn, (busy || pressed) && { opacity: 0.85 }]}
        >
          {busy || locating ? (
            <ActivityIndicator color={COLORS.onPrimary} />
          ) : (
            <>
              <Icon name="car-sport" size={19} color={COLORS.onPrimary} />
              <Txt variant="button" align="center" color={COLORS.onPrimary} style={{ flexShrink: 1 }}>
                {actionLabel}
              </Txt>
            </>
          )}
        </Pressable>
      </View>

      <Modal visible={searchOpen} animationType="slide" onRequestClose={() => setSearchTarget(null)}>
        <View style={[styles.searchSheet, { paddingTop: insets.top + SPACE.md, paddingBottom: insets.bottom + SPACE.md }]}>
          <Txt variant="subheading" style={{ marginBottom: SPACE.sm }}>
            {searchTarget === 'pickup' ? 'اختار مكان الركوب' : 'اختار مكان الوصول'}
          </Txt>
          <View style={styles.searchHead}>
            <Pressable onPress={() => setSearchTarget(null)} style={styles.searchClose} accessibilityRole="button" accessibilityLabel="قفل البحث">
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

          {searchBusy ? <ActivityIndicator color={COLORS.orange} style={{ marginTop: SPACE.md }} /> : null}

          <FlatList
            data={[...localMatches.map((area) => ({ ...area, source: 'area' })), ...geoResults]}
            keyExtractor={(item, index) => `${item.source || 'area'}-${item.id}-${index}`}
            keyboardShouldPersistTaps="handled"
            style={{ marginTop: SPACE.sm }}
            ListEmptyComponent={searchBusy ? null :
              <View style={{ marginTop: SPACE.md }}>
                <Txt variant="caption" color={COLORS.muted} style={{ textAlign: 'right' }}>
                  {query.trim().length < 2
                    ? 'اكتب حرفين على الأقل من اسم المكان'
                    : 'مفيش نتايج بالاسم ده. جرّب اسم شارع أو منطقة قريبة.'}
                </Txt>
                {searchError ? (
                  <Txt variant="meta" color={COLORS.orangeDeep} style={{ textAlign: 'right', marginTop: 4 }}>
                    تعذّر البحث على الخريطة. راجع اتصالك وحاول تاني.
                  </Txt>
                ) : null}
              </View>
            }
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button" onPress={() => pickPlace(item)} style={styles.searchRow}>
                <View style={styles.searchPin}>
                  <Icon
                    name={item.source === 'geo' ? 'location-outline' : 'business-outline'}
                    size={16}
                    color={COLORS.orange}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt size={14} weight="semi" numberOfLines={1}>
                    {item.name}
                  </Txt>
                  <Txt variant="meta" color={COLORS.muted}>
                    {item.source === 'geo' ? 'من الخريطة' : 'منطقة في الخدمة'}
                  </Txt>
                </View>
              </Pressable>
            )}
          />

          {searchTarget === 'destination' ? (
            <Pressable onPress={() => setSearchTarget(null)} style={styles.searchMapBtn} accessibilityRole="button">
              <Icon name="map-outline" size={15} color={COLORS.ink} />
              <Txt variant="caption" color={COLORS.ink}>
                اختار من الخريطة بالدبوس
              </Txt>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              style={styles.searchMapBtn}
              onPress={() => { setSearchTarget(null); useMyLocation(); }}
            >
              <Txt variant="bodyStrong" color={COLORS.orange}>استخدم موقعي الحالي</Txt>
            </Pressable>
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },

  back: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...ELEV,
  },

  tripCard: {
    borderWidth: 1,
    borderColor: COLORS.line,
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

  content: { paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, gap: SPACE.md },
  heading: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  footer: {
    paddingTop: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  searchSheet: { flex: 1, backgroundColor: COLORS.bg, paddingHorizontal: SPACE.lg },
  searchHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  searchClose: {
    width: 46,
    height: 46,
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

  distanceChip: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.orangeSoft,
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

  actions: { flexDirection: 'row', gap: SPACE.sm, marginBottom: SPACE.sm },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: 'transparent',
  },

  orderBtn: {
    minHeight: 54,
    padding: SPACE.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
  },
});
