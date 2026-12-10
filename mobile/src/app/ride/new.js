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
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  Share,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AreaPicker from '../../components/AreaPicker';
import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { ErrorNote, Txt } from '../../components/ui';
import { createRide, getAreas } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FONTS, FUWWAH, RADIUS, SPACE, VEHICLES } from '../../lib/constants';
import { money } from '../../lib/format';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

const ELEV = {
  elevation: 8,
  shadowColor: '#1F2328',
  shadowOpacity: 0.12,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 8 },
};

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
  const [price, setPrice] = useState(VEHICLES[0].base);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0, source: 'none' });

  useEffect(() => {
    getAreas()
      .then((rows) => {
        setAreas(rows || []);
        if (rows?.length > 0) setPickup(rows[0]);
      })
      .catch((caught) => setError(caught.message));
  }, []);

  useEffect(() => {
    const chosen = VEHICLES.find((item) => item.id === vehicle);
    setPrice(chosen ? chosen.base : VEHICLES[0].base);
  }, [vehicle]);

  const useMyLocation = async () => {
    setError('');
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError('من غير إذن الموقع، اختار منطقتك من القائمة');
        return;
      }

      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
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

  const { markers: driverMarkers } = useNearbyDrivers();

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
        offeredPrice: price,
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
        message: `أنا في مشوار بـ من بيتي: من ${from} إلى ${to}. السعر ${money(price)}.`,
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
    price: item.base,
    icon: item.id === 'tuktuk' ? 'car-sport' : 'car',
    onPress: () => setVehicle(item.id),
    selected: vehicle === item.id,
  }));

  serviceRows.push({
    key: 'delivery',
    label: 'توصيل طلب',
    hint: 'اطلب من أي مطعم في فوه',
    price: null,
    icon: 'basket',
    onPress: () => router.push('/search?type=restaurant'),
    selected: false,
  });

  const mapHeight = Math.round(winH * 0.48);

  return (
    <View style={styles.root}>
      <View style={{ height: mapHeight }}>
        <LiveMap
          height={mapHeight}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          fit={[...driverMarkers, ...(pickup?.lat ? [pickup] : []), ...(drop?.lat ? [drop] : [])]}
          center={pickup?.lat ? { lat: pickup.lat, lng: pickup.lng } : FUWWAH}
          zoom={15}
          interactive={false}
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

          <AreaPicker
            areas={areas}
            value={drop}
            onChange={setDrop}
            label="رايح فين؟"
            placeholder="اختار الوصول"
            renderTrigger={({ open }) => (
              <Pressable onPress={open} style={styles.tripRow}>
                <View style={styles.dotDrop} />
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={11} color={COLORS.muted}>
                    رايح فين؟
                  </Txt>
                  <Txt size={14} weight="semi" numberOfLines={1} color={drop ? COLORS.ink : COLORS.faint}>
                    {drop?.name || 'اختار مكان الوصول'}
                  </Txt>
                </View>
              </Pressable>
            )}
          />
        </View>

        {/* nearest real captain */}
        {nearest ? (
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
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: SPACE.sm }}
        >
          <View style={styles.sheetHead}>
          <Txt size={16} weight="bold">
            اختار الخدمة اللي تناسبك
          </Txt>

          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Pressable onPress={useMyLocation} style={styles.distanceChip}>
              {locating ? (
                <ActivityIndicator size="small" color={COLORS.accent} />
              ) : (
                <Icon name="navigate" size={12} color={COLORS.accent} />
              )}
              <Txt size={11} weight="semi" color={COLORS.accent}>
                موقعي
              </Txt>
            </Pressable>

            <View style={styles.distanceChip}>
              <Txt size={11} weight="semi" color={COLORS.accent}>
                {routeInfo.points.length > 1
                  ? [formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)]
                      .filter(Boolean)
                      .join(' · ')
                  : 'اختار الوصول'}
              </Txt>
            </View>
          </View>
        </View>

        {serviceRows.map((row) => (
          <Pressable
            key={row.key}
            onPress={row.onPress}
            style={[styles.serviceRow, row.selected && styles.serviceRowActive]}
          >
            <View style={[styles.radio, row.selected && styles.radioActive]}>
              {row.selected ? <Icon name="checkmark" size={13} color="#FFFFFF" /> : null}
            </View>

            <View style={[styles.serviceIcon, { backgroundColor: COLORS.orangeSoft }]}>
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

            {row.price ? (
              <View style={{ alignItems: 'center', minWidth: 44 }}>
                <Txt size={16} weight="bold" color={COLORS.ink}>
                  {row.price}
                </Txt>
                <Txt size={10} color={COLORS.muted}>
                  ج.م
                </Txt>
              </View>
            ) : null}
          </Pressable>
        ))}

        <View style={styles.priceRow}>
          <View style={{ flexDirection: 'row', gap: SPACE.sm }}>
            <Pressable onPress={() => setPrice((current) => Math.max(5, current - 5))} style={styles.step}>
              <Icon name="remove" size={16} color={COLORS.ink} />
            </Pressable>
            <Pressable onPress={() => setPrice((current) => current + 5)} style={styles.step}>
              <Icon name="add" size={16} color={COLORS.ink} />
            </Pressable>
          </View>
          <Txt size={11} color={COLORS.muted} style={{ flex: 1 }} align="right" numberOfLines={2}>
            السعر اللي انت عارضه — السواقين بيقبلوه أو يفاوضوك
          </Txt>
        </View>
        </ScrollView>

        <View style={styles.actions}>
          <Pressable onPress={shareTrip} style={styles.action}>
            <Icon name="share-social-outline" size={17} color={COLORS.accent} />
            <Txt size={11} weight="semi" color={COLORS.ink}>
              شارك المشوار
            </Txt>
          </Pressable>
          <Pressable onPress={callEmergency} style={styles.action}>
            <Icon name="shield-checkmark-outline" size={17} color={COLORS.accent} />
            <Txt size={11} weight="semi" color={COLORS.ink}>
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
          style={[styles.orderBtn, busy && { opacity: 0.7 }]}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Icon name="car-sport" size={19} color="#FFFFFF" />
              <Txt size={15} weight="bold" color="#FFFFFF">
                اطلب {activeVehicle.label} · {money(price)}
              </Txt>
            </>
          )}
        </Pressable>
      </View>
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
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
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
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },

  orderBtn: {
    height: 54,
    borderRadius: 16,
    backgroundColor: COLORS.orange,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.sm,
  },
});
