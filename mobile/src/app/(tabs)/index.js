import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import { Empty, ErrorNote, SectionHead, StatusPill, Txt } from '../../components/ui';
import { getMyRides, getWeekTopDrivers } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, ELEVATION, FUWWAH, RADIUS, RIDE_STATUS_LABEL, SPACE } from '../../lib/constants';
import { formatTime, money } from '../../lib/format';
import { activeRideFor } from '../../lib/rideUi';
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

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { openDrawer } = useDrawer();

  const [rides, setRides] = useState([]);
  const [tappedDriver, setTappedDriver] = useState(null);
  // Who drove best this week, from the ratings of the last seven days.
  const [weekTop, setWeekTop] = useState([]);

  const { markers, status } = useNearbyDrivers();
  const [ridesStatus, setRidesStatus] = useState('loading');
  const [retry, setRetry] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!profile?.id) return;
    let active = true;
    setRidesStatus('loading');
    getMyRides(profile.id)
      .then((rows) => {
        if (!active) return;
        setRides(rows || []);
        setRidesStatus('ready');
      })
      .catch(() => {
        if (active) setRidesStatus('failed');
      });
    return () => { active = false; };
  }, [profile?.id, retry]));

  useEffect(() => {
    getWeekTopDrivers(3)
      .then((rows) => setWeekTop(rows || []))
      .catch(() => setWeekTop([]));
  }, []);

  const name = profile?.full_name ? profile.full_name.split(' ')[0] : 'يا فندم';

  const current = activeRideFor(rides);
  const history = rides.filter((ride) => ride.id !== current?.id).slice(0, 4);
  const availabilityLine = markers.length
    ? `سواقين ظاهرين على الخريطة · ${markers.length}`
    : { loading: 'بنحدّث الخريطة…', failed: 'تعذّر تحديث مواقع السواقين', ready: 'مفيش سواقين ظاهرين دلوقتي' }[status];

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: SPACE.xxl }}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={{ flex: 1 }}>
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

        {current ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/ride/${current.id}`)}
            style={({ pressed }) => [styles.resume, pressed && { opacity: 0.85 }]}
          >
            <View style={{ flex: 1 }}>
              <Txt variant="meta" color={COLORS.orange}>{RIDE_STATUS_LABEL[current.status]}</Txt>
              <Txt variant="bodyStrong">{current.pickup_text} ← {current.drop_text}</Txt>
              <Txt variant="meta">{current.status === 'requested' ? 'تابع الطلب وشوف العروض' : 'تابع مشوارك'}</Txt>
            </View>
            <Icon name="arrow-back" size={20} color={COLORS.orange} />
          </Pressable>
        ) : null}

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
            {current ? 'اطلب مشوار تاني' : 'رايح فين النهاردة؟'}
          </Txt>
          <Icon name="search" size={18} color={COLORS.faint} />
        </Pressable>

        <View style={styles.availability}>
          <View style={[styles.liveDot, !markers.length && { backgroundColor: COLORS.faint }]} />
          <Txt variant="meta" color={COLORS.muted} style={{ flex: 1 }}>
            {availabilityLine}
          </Txt>
          <Txt variant="meta" color={COLORS.orange}>
            فوه
          </Txt>
        </View>

        {/* map hero */}
        <View style={styles.mapCard}>
          <LiveMap
            height={226}
            markers={markers}
            fit={markers}
            center={FUWWAH}
            zoom={14.8}
            interactive={false}
            style={styles.map}
            onMarkerTap={(marker) => setTappedDriver(marker)}
          />

          <View style={styles.fareCard}>
            <View style={styles.fareIcon}>
              <Icon name="flash" size={20} color={COLORS.orange} />
            </View>

            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">توك توك</Txt>
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                {tappedDriver?.label ? tappedDriver.label : 'اتفق على السعر وادفع كاش'}
              </Txt>
            </View>

            <Pressable
              onPress={() => router.push('/ride/new?vehicle=tuktuk')}
              style={({ pressed }) => [styles.orderBtn, pressed && { opacity: 0.9 }]}
              accessibilityRole="button"
              accessibilityLabel="اطلب توك توك"
            >
              <Txt variant="button" color={COLORS.onPrimary}>
                اطلب
              </Txt>
              <Icon name="arrow-back" size={15} color={COLORS.onPrimary} />
            </Pressable>
          </View>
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
              <Icon name="star" size={15} color={COLORS.onPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt variant="meta" color={COLORS.muted}>
                سواق الأسبوع
              </Txt>
              <Txt variant="bodyStrong" numberOfLines={1}>
                {weekTop[0].name}
              </Txt>
            </View>
            <Txt variant="caption" color={COLORS.orange}>
              {Number(weekTop[0].average).toFixed(1)} نجمة · {weekTop[0].ratings} تقييم
            </Txt>
          </Pressable>
        ) : null}

        {/* last trips */}
        <View style={styles.section}>
          <SectionHead
            title="مشاوير سابقة"
            action={rides.length ? 'كل المشاوير' : undefined}
            onAction={rides.length ? () => router.push('/orders') : undefined}
          />

          {ridesStatus === 'loading' ? (
            <Txt color={COLORS.muted}>بنحمّل مشاويرك…</Txt>
          ) : ridesStatus === 'failed' ? (
            <ErrorNote message="مش قادرين نحمّل المشاوير" onRetry={() => setRetry((n) => n + 1)} />
          ) : history.length === 0 ? (
            <Empty title="لسه مفيش مشاوير سابقة" hint="لما تخلص مشوار هتلاقي تفاصيله هنا" />
          ) : (
            <View style={{ gap: SPACE.sm }}>
              {history.map((ride) => {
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
                    <View style={{ flex: 1 }}>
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
          )}
        </View>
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
  resume: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    marginHorizontal: SPACE.lg,
    padding: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.orange,
    backgroundColor: COLORS.card,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.md,
    minHeight: 56,
    paddingVertical: SPACE.sm,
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
    width: 46,
    height: 46,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.orange,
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
    ...ELEVATION.e3,
  },
  map: { borderRadius: 0, borderWidth: 0 },
  fareCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0 },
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
    minHeight: 46,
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
