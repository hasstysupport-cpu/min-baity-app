// The home screen of the rides app, on the Flash palette.
//
// Shape: the mark and the greeting, the one row that starts a ride, the map as
// the hero with the real road route from the nearest captain, the car card
// sitting on it, then the last few trips.
//
// Nothing on this screen is invented: the captain count and distance come from
// driver_locations, the route from OSRM, and the fare is what the rider and the
// driver agree between them.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { SectionHead, StatusPill, Txt } from '../../components/ui';
import { getMyRides, getWeekTopDrivers } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, ELEVATION, FUWWAH, RADIUS, RIDE_STATUS_LABEL, SPACE } from '../../lib/constants';
import { formatTime, haversineKm, money } from '../../lib/format';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

const LOGO = require('../../../assets/images/logo.png');

// One colour per ride state, the same map the trips screen uses, so a ride that
// is running is green on both screens instead of green here and amber there.
const TONE = {
  requested: COLORS.warn,
  accepted: COLORS.orange,
  arriving: COLORS.orange,
  started: COLORS.ok,
  completed: COLORS.ok,
  cancelled: COLORS.danger,
};

// A tuk-tuk in town covers about 300 m a minute between turnings, and the
// captain needs a minute to get moving. This is the answer to "when", never a
// number the app prices a ride with.
function arrivalMinutes(metres) {
  return Math.max(1, Math.round(metres / 300) + 1);
}

function minutesWord(count) {
  if (count === 1) return 'دقيقة';
  if (count === 2) return 'دقيقتين';
  if (count <= 10) return `${count} دقايق`;
  return `${count} دقيقة`;
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { openDrawer } = useDrawer();

  const [rides, setRides] = useState([]);
  const [tappedDriver, setTappedDriver] = useState(null);
  // Who drove best this week, from the ratings of the last seven days.
  const [weekTop, setWeekTop] = useState([]);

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

  useEffect(() => {
    getWeekTopDrivers(3)
      .then((rows) => setWeekTop(rows || []))
      .catch(() => setWeekTop([]));
  }, []);

  const name = profile?.full_name ? profile.full_name.split(' ')[0] : 'يا فندم';

  const nearestMetres = useMemo(() => {
    if (!markers.length) return null;
    return Math.round(Math.min(...markers.map((marker) => haversineKm(FUWWAH, marker) * 1000)));
  }, [markers]);

  // The one line under the search row: is there a car, how far, and when would
  // it be here. It replaces a pill on the map and a caption on the card that
  // both said half of this.
  const availabilityLine = useMemo(() => {
    if (!nearestMetres) return 'بندور على سواقين قريبين منك';
    return `أقرب سواق على ${nearestMetres} م · يوصل في حوالي ${minutesWord(arrivalMinutes(nearestMetres))}`;
  }, [nearestMetres]);

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: SPACE.xxl }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt variant="meta" color={COLORS.muted}>
              أهلاً {name}
            </Txt>
            <Txt variant="subheading" style={{ marginTop: 1 }}>
              من فوه لكل حتة
            </Txt>
          </View>
          {/* The drawer, the same trigger as the orders app: the account's own
              initial, in the accent colour, at the end of the header. */}
          <Pressable
            onPress={openDrawer}
            style={styles.avatar}
            accessibilityRole="button"
            accessibilityLabel="القائمة"
            testID="open-drawer"
          >
            <Txt variant="bodyStrong" color={COLORS.onAccent}>
              {(profile?.full_name || 'ف').slice(0, 1)}
            </Txt>
          </Pressable>
        </View>

        {/* The one thing this screen is for: one tap and the ride screen is
            open. It reads as a search field because that is the job it does. */}
        <Pressable
          onPress={() => router.push('/ride/new?vehicle=tuktuk')}
          style={({ pressed }) => [styles.searchBar, pressed && { opacity: 0.9 }]}
          accessibilityRole="button"
          accessibilityLabel="اطلب مشوار"
        >
          <View style={styles.searchIcon}>
            <Icon name="flash" size={17} color={COLORS.onPrimary} />
          </View>
          <Txt variant="bodyStrong" color={COLORS.ink} style={{ flex: 1 }}>
            رايح فين النهاردة؟
          </Txt>
          <Icon name="search" size={18} color={COLORS.faint} />
        </Pressable>

        {/* What the app wants from him, in three steps, for somebody who has
            never seen it. The ordering card used to live at the bottom of the
            map, off-screen on a first open; it is now the first thing under the
            search bar, with the button that actually orders. */}
        <View style={styles.steps}>
          <View style={styles.stepItem}>
            <View style={styles.stepNum}>
              <Txt variant="micro" weight="bold" color={COLORS.onPrimary}>
                ١
              </Txt>
            </View>
            <Txt variant="micro" color={COLORS.muted}>
              حدد مكانك
            </Txt>
          </View>
          <View style={styles.stepLine} />
          <View style={styles.stepItem}>
            <View style={styles.stepNum}>
              <Txt variant="micro" weight="bold" color={COLORS.onPrimary}>
                ٢
              </Txt>
            </View>
            <Txt variant="micro" color={COLORS.muted}>
              حدد وجهتك
            </Txt>
          </View>
          <View style={styles.stepLine} />
          <View style={styles.stepItem}>
            <View style={styles.stepNum}>
              <Txt variant="micro" weight="bold" color={COLORS.onPrimary}>
                ٣
              </Txt>
            </View>
            <Txt variant="micro" color={COLORS.muted}>
              اتفق على السعر
            </Txt>
          </View>
        </View>

        <View style={styles.orderCard}>
          <View style={styles.fareIcon}>
            <Icon name="flash" size={20} color={COLORS.orange} />
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt variant="bodyStrong">توك توك</Txt>
            <Txt variant="caption" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
              سعر بالاتفاق · الدفع كاش للسواق
            </Txt>
          </View>
          <Pressable
            onPress={() => router.push('/ride/new?vehicle=tuktuk')}
            style={({ pressed }) => [styles.orderBtnWide, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel="اطلب توك توك"
            testID="home-order"
          >
            <Txt variant="button" color={COLORS.onPrimary}>
              اطلب توك توك
            </Txt>
            <Icon name="arrow-back" size={15} color={COLORS.onPrimary} />
          </Pressable>
        </View>

        <View style={styles.availability}>
          <Txt variant="micro" color={COLORS.muted} style={{ flex: 1 }}>
            {availabilityLine}
          </Txt>
          <Txt variant="micro" color={COLORS.orange}>
            منطقة الخدمة: فوه
          </Txt>
        </View>

        {/* The town says out loud who drove best this week. One line, and it
            opens the driver's page. */}
        {weekTop.length ? (
          <Pressable
            onPress={() => router.push(`/driver/${weekTop[0].id}`)}
            style={({ pressed }) => [styles.award, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel="سواق الأسبوع"
            testID="week-top-driver"
          >
            <View style={styles.awardStar}>
              <Icon name="star" size={15} color={COLORS.onAccent} />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt variant="micro" color={COLORS.muted}>
                أعلى سواق تقييماً في فوه الأسبوع ده
              </Txt>
              <Txt variant="bodyStrong" numberOfLines={1}>
                {weekTop[0].name}
              </Txt>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt variant="caption" color={COLORS.accent}>
                {Number(weekTop[0].average).toFixed(1)} نجمة · {weekTop[0].ratings} تقييم
              </Txt>
              <Txt variant="micro" color={COLORS.muted} style={{ marginTop: 2 }}>
                شوف صفحته
              </Txt>
            </View>
          </Pressable>
        ) : null}

        {/* map hero */}
        <View style={styles.mapCard}>
          <LiveMap
            height={300}
            markers={markers}
            fit={markers}
            center={FUWWAH}
            zoom={14.8}
            interactive={false}
            style={styles.map}
            onMarkerTap={(marker) => setTappedDriver(marker)}
          />

          {tappedDriver?.label ? (
            <View style={styles.mapCaption}>
              <Icon name="car-sport" size={14} color={COLORS.orange} />
              <Txt variant="caption" color={COLORS.ink} numberOfLines={1}>
                {tappedDriver.label}
              </Txt>
            </View>
          ) : null}
        </View>

        {/* Last trips, only once there are some. An empty «مشاويرك» block was
            the last thing on the first screen a new person sees, and it landed
            half under the tab bar: a section cut through its own words reads as
            a broken screen, and the block said nothing anyway. The tab bar and
            the drawer already lead to the empty history. */}
        {rides.length ? (
        <View style={styles.section}>
          <SectionHead
            title="مشاويرك"
            action="كل المشاوير"
            onAction={() => router.push('/orders')}
          />

          <View style={{ gap: SPACE.sm }}>
              {rides.map((ride) => {
                const tone = TONE[ride.status] || TONE.requested;
                return (
                  <Pressable
                    key={ride.id}
                    onPress={() => router.push(`/ride/${ride.id}`)}
                    style={({ pressed }) => [styles.rideRow, pressed && { opacity: 0.85 }]}
                  >
                    <View style={styles.rideIcon}>
                      <Icon name="car-sport" size={18} color={COLORS.orange} />
                    </View>
                    <View style={{ flex: 1, alignItems: 'flex-end' }}>
                      <Txt variant="bodyStrong" numberOfLines={1}>
                        {ride.pickup_text || 'الاستلام'} ← {ride.drop_text || 'الوصول'}
                      </Txt>
                      <View style={styles.rideMeta}>
                        <Txt variant="caption" color={COLORS.muted}>
                          {formatTime(ride.created_at)}
                        </Txt>
                        <StatusPill
                          label={RIDE_STATUS_LABEL[ride.status] || RIDE_STATUS_LABEL.requested}
                          color={tone}
                        />
                      </View>
                    </View>
                    {ride.final_price ? (
                      <Txt variant="bodyStrong">{money(ride.final_price)}</Txt>
                    ) : null}
                  </Pressable>
                );
              })}
          </View>
        </View>
        ) : null}
      </ScrollView>

      {/* The page scrolls under the status bar, so the top is faded to the page
          colour instead of letting the map collide with the clock. Bands, not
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
  availability: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
    marginBottom: SPACE.md,
  },
  award: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
    paddingVertical: 9,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  awardStar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.ok },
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
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.xs,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
  },
  stepItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepNum: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLine: { flex: 1, height: 1, backgroundColor: COLORS.line, marginHorizontal: 2 },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.md,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
  },
  orderBtnWide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    height: 42,
  },
  mapCaption: {
    position: 'absolute',
    bottom: SPACE.sm,
    left: SPACE.sm,
    right: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
  },
  mapCard: {
    marginHorizontal: SPACE.lg,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    ...ELEVATION.e3,
  },
  map: { borderRadius: 0, borderWidth: 0 },
  fareCard: {
    position: 'absolute',
    left: SPACE.md,
    right: SPACE.md,
    bottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.scrimStrong,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    paddingVertical: SPACE.sm,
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
    width: 38,
    height: 38,
    borderRadius: RADIUS.sm,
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
  },
  section: { paddingHorizontal: SPACE.lg, marginTop: SPACE.xl },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  rideMeta: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: 4 },
  rideIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
