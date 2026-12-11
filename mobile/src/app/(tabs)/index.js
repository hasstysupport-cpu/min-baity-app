// The home screen of the rides app, on the Flash palette.
//
// Shape: the mark and the greeting, then the map as the hero with the real road
// route from the nearest captain, the fare card sitting on it, then the last few
// trips. Nothing on this screen is invented: the captain count and distance come
// from driver_locations, the route from OSRM, the fare from the vehicle table.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { Empty, Txt } from '../../components/ui';
import { getMyRides } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FUWWAH, RADIUS, RIDE_STATUS_LABEL, SPACE, VEHICLES } from '../../lib/constants';
import { formatTime, haversineKm, money } from '../../lib/format';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

const LOGO = require('../../../assets/images/logo.png');

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { openDrawer } = useDrawer();

  const [rides, setRides] = useState([]);
  const [tappedDriver, setTappedDriver] = useState(null);

  const { markers } = useNearbyDrivers();

  const loadRides = useCallback(async () => {
    if (!profile?.id) return;
    try {
      const rows = await getMyRides(profile.id);
      setRides((rows || []).slice(0, 4));
    } catch {
      setRides([]);
    }
  }, [profile?.id]);

  useEffect(() => {
    loadRides();
  }, [loadRides]);

  const name = profile?.full_name ? profile.full_name.split(' ')[0] : 'يا فندم';

  const nearestMetres = useMemo(() => {
    if (!markers.length) return null;
    return Math.round(Math.min(...markers.map((marker) => haversineKm(FUWWAH, marker) * 1000)));
  }, [markers]);

  const nearestDriver = useMemo(() => {
    if (!markers.length) return null;
    let best = null;
    for (const marker of markers) {
      const km = haversineKm(FUWWAH, marker);
      if (!best || km < best.km) best = { marker, km };
    }
    return best ? best.marker : null;
  }, [markers]);

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: SPACE.xxl }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={12} color={COLORS.muted}>
              أهلاً {name}
            </Txt>
            <Txt size={17} weight="bold" style={{ marginTop: 1 }}>
              من فوه لكل حتة
            </Txt>
          </View>
          <View style={styles.townPill}>
            <Icon name="location-sharp" size={12} color={COLORS.orange} />
            <Txt size={11} weight="semi" color={COLORS.ink}>
              فوه
            </Txt>
          </View>
          {/* The drawer, the same trigger as the orders app: the account's own
              initial, in the accent colour, at the end of the header. */}
          <Pressable
            onPress={openDrawer}
            style={styles.avatar}
            accessibilityLabel="القائمة"
            testID="open-drawer"
          >
            <Txt size={13} weight="bold" color={COLORS.onAccent}>
              {(profile?.full_name || 'ف').slice(0, 1)}
            </Txt>
          </Pressable>
        </View>

        {/* The one thing this screen is for, in the same shape as a search bar:
            one tap and the ride screen is open. */}
        <Pressable
          onPress={() => router.push('/ride/new?vehicle=tuktuk')}
          style={({ pressed }) => [styles.searchBar, pressed && { opacity: 0.9 }]}
          accessibilityLabel="اطلب مشوار"
        >
          <View style={styles.searchIcon}>
            <Icon name="flash" size={17} color={COLORS.onPrimary} />
          </View>
          <Txt size={14} color={COLORS.muted} style={{ flex: 1 }} align="right">
            رايح فين النهاردة؟
          </Txt>
          <Icon name="search" size={18} color={COLORS.faint} />
        </Pressable>

        {/* The two vehicles the app actually has, as chips. */}
        <View style={styles.chips}>
          {VEHICLES.map((vehicle) => (
            <Pressable
              key={vehicle.id}
              onPress={() => router.push(`/ride/new?vehicle=${vehicle.id}`)}
              style={({ pressed }) => [styles.chip, pressed && { opacity: 0.85 }]}
            >
              <Icon name={vehicle.id === 'tuktuk' ? 'car-sport' : 'car'} size={15} color={COLORS.orange} />
              <Txt size={12} weight="semi" color={COLORS.ink}>
                {vehicle.label}
              </Txt>
            </Pressable>
          ))}
        </View>

        {/* map hero */}
        <View style={styles.mapCard}>
          <LiveMap
            height={392}
            markers={markers}
            fit={markers}
            center={FUWWAH}
            zoom={14.8}
            interactive={false}
            style={styles.map}
            onMarkerTap={(marker) => setTappedDriver(marker)}
          />

          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Txt size={12} weight="semi" color={COLORS.ink}>
              {markers.length ? `${markers.length} عربية قريبة منك` : 'بندور على عربيات قريبة'}
            </Txt>
          </View>

          <View style={styles.safePill}>
            <Icon name="shield-checkmark" size={13} color={COLORS.ok} />
            <Txt size={11} weight="semi" color={COLORS.ok}>
              مشوار مضمون
            </Txt>
          </View>

          <View style={styles.fareCard}>
            <View style={styles.fareIcon}>
              <Icon name="flash" size={22} color={COLORS.orange} />
            </View>

            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={15} weight="bold">
                توك توك
              </Txt>
              <Txt size={11} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                {tappedDriver?.label
                  ? tappedDriver.label
                  : nearestMetres
                    ? `أقرب سواق · ${nearestMetres} م`
                    : 'مفيش سواق متاح دلوقتي'}
              </Txt>
            </View>

            {/* No fare on the card: the price is what the driver and the rider
                agree between them. */}
            <View style={{ alignItems: 'center', marginHorizontal: SPACE.sm }}>
              <Icon name="chatbubbles-outline" size={17} color={COLORS.muted} />
              <Txt size={9} color={COLORS.muted} style={{ marginTop: 2 }}>
                سعر بالاتفاق
              </Txt>
            </View>

            <Pressable
              onPress={() => router.push('/ride/new?vehicle=tuktuk')}
              style={({ pressed }) => [styles.orderBtn, pressed && { opacity: 0.9 }]}
            >
              <Txt size={14} weight="bold" color={COLORS.onPrimary}>
                اطلب
              </Txt>
              <Icon name="arrow-back" size={15} color={COLORS.onPrimary} />
            </Pressable>
          </View>
        </View>

        {/* last trips */}
        <View style={styles.sectionHead}>
          <Txt size={16} weight="bold">
            مشاويرك
          </Txt>
          <Pressable onPress={() => router.push('/orders')}>
            <Txt size={13} weight="semi" color={COLORS.orange}>
              الكل
            </Txt>
          </Pressable>
        </View>

        {rides.length === 0 ? (
          <Empty title="لسه مفيش مشاوير" hint="اطلب أول مشوار من الخريطة فوق" />
        ) : (
          <View style={{ gap: SPACE.sm }}>
            {rides.map((ride) => (
              <Pressable
                key={ride.id}
                onPress={() => router.push(`/ride/${ride.id}`)}
                style={({ pressed }) => [styles.rideRow, pressed && { opacity: 0.85 }]}
              >
                <View style={styles.rideIcon}>
                  <Icon name="car-sport" size={18} color={COLORS.orange} />
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={13} weight="semi" numberOfLines={1}>
                    {ride.pickup_text || 'الاستلام'} ← {ride.drop_text || 'الوصول'}
                  </Txt>
                  <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
                    {formatTime(ride.created_at)} · {(RIDE_STATUS_LABEL[ride.status] || RIDE_STATUS_LABEL.requested)}
                  </Txt>
                </View>
                {ride.final_price ? (
                  <Txt size={13} weight="bold" color={COLORS.ink}>
                    {money(ride.final_price)}
                  </Txt>
                ) : null}
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>

      {/* The page scrolls under the status bar, so the top is faded to the page
          colour instead of letting map pills collide with the clock. Bands, not
          a gradient, so no new dependency. */}
      <View pointerEvents="none" style={[styles.scrim, { height: insets.top }]}>
        {[1, 0.78, 0.52, 0.28, 0.1].map((opacity, index) => (
          <View key={opacity} style={{ flex: 1, backgroundColor: COLORS.bg, opacity }} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.md,
    height: 52,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  searchIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: {
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.md,
    height: 36,
    borderRadius: RADIUS.pill || 18,
    backgroundColor: COLORS.raised,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  logo: { width: 64, height: 44 },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  townPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.raised,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  mapCard: {
    marginHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    shadowColor: '#000000',
    shadowOpacity: 0.5,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
  map: { borderRadius: 0, borderWidth: 0 },
  livePill: {
    position: 'absolute',
    top: SPACE.md,
    right: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(22,22,26,0.92)',
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.ok },
  safePill: {
    position: 'absolute',
    top: SPACE.md,
    left: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(22,22,26,0.92)',
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  fareCard: {
    position: 'absolute',
    left: SPACE.md,
    right: SPACE.md,
    bottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(22,22,26,0.96)',
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    // Rubik sits taller than its nominal size, so the price and its ج need
    // more room than the button's height gives them.
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.sm,
    gap: SPACE.sm,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  fareIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accent,
    paddingHorizontal: SPACE.lg,
    height: 42,
    borderRadius: RADIUS.sm,
    shadowColor: COLORS.accent,
    shadowOpacity: 0.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.xl,
    marginBottom: SPACE.md,
  },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    marginHorizontal: SPACE.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  rideIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
