// The home screen, built to his approved design.
//
// Shape, top to bottom: a greeting header with the town and his mark, a search
// pill with the amber sparkle, the filter chips, the map card that carries the
// live tuk-tuk route and the price card, the service tiles with their prices,
// then the rail of nearest restaurants. Everything reads from the same data the
// app already used, so no flow changed to get this look.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import LiveMap from '../../components/LiveMap';
import Photo from '../../components/Photo';
import { Empty, ErrorNote, SkeletonList, Txt } from '../../components/ui';
import { getProviders } from '../../lib/api';
import { haversineKm } from '../../lib/format';
import { fetchRoute } from '../../lib/route';
import { useAuth } from '../../lib/auth';
import { useCart } from '../../lib/cart';
import { COLORS, FONTS, FUWWAH, RADIUS, SPACE, VEHICLES } from '../../lib/constants';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';

const APP_MARK = require('../../../assets/images/app-mark.png');

const ELEV = {
  elevation: 6,
  shadowColor: '#1F2328',
  shadowOpacity: 0.1,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 6 },
};

const FILTERS = [
  { key: 'all', label: 'الكل', href: '/search' },
  { key: 'restaurant', label: 'أكل', href: '/search?type=restaurant' },
  { key: 'shop', label: 'ماركت', href: '/search?type=shop' },
  { key: 'craftsman', label: 'حرفيين', href: '/services?type=craftsman' },
  { key: 'teacher', label: 'مدرسين', href: '/services?type=teacher' },
];

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { count } = useCart();

  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [tappedDriver, setTappedDriver] = useState(null);
  const [homeRoute, setHomeRoute] = useState([]);

  const { markers } = useNearbyDrivers();

  const load = useCallback(async () => {
    setError('');
    try {
      const rows = await getProviders();
      setProviders(rows || []);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب البيانات دلوقتي');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'صباح الخير';
    if (hour < 17) return 'مساء الخير';
    return 'مساء الخير';
  }, []);

  const name = profile?.full_name ? profile.full_name.split(' ')[0] : 'يا فندم';

  const restaurants = useMemo(
    () =>
      providers
        .filter((row) => row.type === 'restaurant')
        .slice()
        .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
        .slice(0, 8),
    [providers],
  );

  // One fare source for the whole app: the vehicle table. The card and the
  // ride screen read the same number, so they cannot drift apart.
  const tuktukBase = (VEHICLES.find((item) => item.id === 'tuktuk') || VEHICLES[0]).base;
  const nearest = markers.length;

  // The card says how far the closest captain actually is. No row, no number.
  const nearestMetres = useMemo(() => {
    if (!markers.length) return null;
    const metres = markers.map((marker) => haversineKm(FUWWAH, marker) * 1000);
    return Math.round(Math.min(...metres));
  }, [markers]);

  // The captain the card is talking about, picked the same way the distance is,
  // so the line on the map starts where the number says it starts.
  const nearestDriver = useMemo(() => {
    if (!markers.length) return null;
    let best = null;
    for (const marker of markers) {
      const km = haversineKm(FUWWAH, marker);
      if (!best || km < best.km) best = { marker, km };
    }
    return best ? best.marker : null;
  }, [markers]);

  // A real road route from that captain to the town centre, the same routing the
  // ride screen uses. The start is rounded to about a hundred metres so a
  // captain creeping along does not hammer the routing server on every tick; if
  // routing fails there is no line, because a straight hop across the blocks
  // reads as a broken map.
  const routeFrom = useMemo(
    () =>
      nearestDriver && typeof nearestDriver.lat === 'number'
        ? {
            lat: Number(nearestDriver.lat.toFixed(3)),
            lng: Number(nearestDriver.lng.toFixed(3)),
          }
        : null,
    [nearestDriver?.lat, nearestDriver?.lng],
  );

  useEffect(() => {
    if (!routeFrom) {
      setHomeRoute([]);
      return undefined;
    }
    let cancelled = false;
    fetchRoute(routeFrom, { lat: FUWWAH.lat, lng: FUWWAH.lng }).then((result) => {
      if (!cancelled) setHomeRoute(result.points);
    });
    return () => {
      cancelled = true;
    };
  }, [routeFrom?.lat, routeFrom?.lng]);

  // Tile prices come from the providers themselves, not from typing a number
  // into the design: the cheapest delivery fee per type, and the cheapest
  // starting price for the craftsmen.
  const tileNotes = useMemo(() => {
    const cheapestFee = (type) => {
      const fees = providers
        .filter((row) => row.type === type && Number(row.delivery_fee) > 0)
        .map((row) => Number(row.delivery_fee));
      return fees.length ? Math.min(...fees) : null;
    };
    const cheapestStart = () => {
      const prices = providers
        .filter((row) => row.type === 'craftsman' && Number(row.base_price) > 0)
        .map((row) => Number(row.base_price));
      return prices.length ? Math.min(...prices) : null;
    };

    const restaurantFee = cheapestFee('restaurant');
    const shopFee = cheapestFee('shop');
    const craftStart = cheapestStart();

    return {
      tuktuk: `من ${tuktukBase} ج.م`,
      restaurant: restaurantFee ? `توصيل ${restaurantFee}` : '',
      shop: shopFee ? `توصيل ${shopFee}` : '',
      craftsman: craftStart ? `من ${craftStart} ج.م` : '',
    };
  }, [providers, tuktukBase]);

  // "Cheapest" is a real fact from the data, not decoration: the card that
  // carries the badge is the one with the lowest minimum order on screen.
  const cheapestId = useMemo(() => {
    let best = null;
    for (const row of restaurants) {
      if (best === null || Number(row.min_order || 0) < Number(best.min_order || 0)) best = row;
    }
    return best ? best.id : null;
  }, [restaurants]);

  const tiles = [
    {
      label: 'توك توك',
      note: tileNotes.tuktuk,
      icon: 'car-sport-outline',
      tint: COLORS.orangeSoft,
      ink: COLORS.orangeDeep,
      href: '/ride/new?vehicle=tuktuk',
    },
    {
      label: 'أكل',
      note: tileNotes.restaurant,
      icon: 'fast-food-outline',
      tint: COLORS.orangeSoft,
      ink: COLORS.orangeDeep,
      href: '/search?type=restaurant',
    },
    {
      label: 'ماركت',
      note: tileNotes.shop,
      icon: 'basket-outline',
      tint: COLORS.tealSoft,
      ink: COLORS.accent,
      href: '/search?type=shop',
    },
    {
      label: 'حرفيين',
      note: tileNotes.craftsman,
      icon: 'construct-outline',
      tint: COLORS.tealSoft,
      ink: COLORS.accent,
      href: '/services?type=craftsman',
    },
  ];

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: SPACE.xxl }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* header */}
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Image source={APP_MARK} style={styles.mark} resizeMode="contain" />

          <View style={{ flex: 1, alignItems: 'center' }}>
            <Txt size={12} color={COLORS.muted}>
              {greeting}، {name}
            </Txt>
            <Pressable
              onPress={() => router.push('/search')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}
            >
              <Icon name="chevron-down" size={14} color={COLORS.ink} />
              <Txt size={17} weight="bold">
                فوه · كفر الشيخ
              </Txt>
            </Pressable>
          </View>

          <Pressable
            onPress={() => router.push('/offers')}
            style={styles.bell}
            accessibilityLabel="التنبيهات"
          >
            <Icon name="notifications-outline" size={20} color={COLORS.ink} />
            <View style={styles.bellDot} />
          </Pressable>
        </View>

        {/* search */}
        <View style={styles.searchWrap}>
          <View style={styles.searchBar}>
            <View style={styles.sparkle}>
              <Icon name="sparkles" size={17} color="#FFFFFF" />
            </View>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="بتدور على إيه النهاردة؟"
              placeholderTextColor={COLORS.faint}
              returnKeyType="search"
              onSubmitEditing={() =>
                router.push(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : '/search')
              }
              style={styles.searchInput}
            />
            <Icon name="search-outline" size={18} color={COLORS.muted} />
          </View>
        </View>

        {/* chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          {FILTERS.map((item) => {
            const active = filter === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => {
                  setFilter(item.key);
                  if (item.key !== 'all') router.push(item.href);
                }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Txt size={13} weight="semi" color={active ? '#FFFFFF' : COLORS.ink}>
                  {item.label}
                </Txt>
                {item.key === 'restaurant' ? (
                  <View style={styles.chipBadge}>
                    <Txt size={10} weight="bold" color={COLORS.orangeDeep}>
                      {restaurants.length || 0}
                    </Txt>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>

        {/* map card */}
        <View style={styles.mapCard}>
          <LiveMap
            height={296}
            markers={markers}
            route={homeRoute}
            fit={[...markers, { id: 'home-origin', ...FUWWAH }]}
            center={FUWWAH}
            zoom={14}
            interactive={false}
            onMarkerTap={(marker) => setTappedDriver(marker)}
          />

          <View style={styles.mapTopRight}>
            <View style={styles.liveDot} />
            <Txt size={12} weight="semi" color={COLORS.ink}>
              {nearest > 0 ? `${nearest} توك توك قريب منك` : 'بندور على سواقين قريبين منك'}
            </Txt>
          </View>

          <View style={styles.mapTopLeft}>
            <Icon name="shield-checkmark" size={13} color={COLORS.accent} />
            <Txt size={11} weight="semi" color={COLORS.accent}>
              أمان
            </Txt>
          </View>

          <Pressable
            onPress={() => router.push('/ride/new?vehicle=tuktuk')}
            style={styles.priceCard}
          >
            <View style={styles.priceIcon}>
              <Icon name="car-sport" size={22} color={COLORS.orangeDeep} />
            </View>

            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={14} weight="bold">
                توك توك
              </Txt>
              <Txt size={11} color={COLORS.muted} style={{ marginTop: 1 }} numberOfLines={1}>
                {tappedDriver?.label
                  ? tappedDriver.label
                  : nearestMetres
                    ? `أقرب سواق على ${nearestMetres} متر`
                    : 'مفيش سواق متاح دلوقتي'}
              </Txt>
            </View>

            <View style={{ alignItems: 'center', marginHorizontal: SPACE.sm }}>
              <Txt size={17} weight="bold" color={COLORS.ink}>
                {tuktukBase}
              </Txt>
              <Txt size={10} color={COLORS.muted}>
                ج.م
              </Txt>
            </View>

            <View style={styles.orderBtn}>
              <Txt size={13} weight="bold" color="#FFFFFF">
                اطلب
              </Txt>
            </View>
          </Pressable>
        </View>

        {/* services */}
        <View style={styles.sectionHead}>
          <Txt size={16} weight="bold">
            اختار خدمتك
          </Txt>
          <Pressable onPress={() => router.push('/search')}>
            <Txt size={13} weight="semi" color={COLORS.accent}>
              كل الخدمات
            </Txt>
          </Pressable>
        </View>

        <View style={styles.tiles}>
          {tiles.map((tile) => (
            <Pressable
              key={tile.label}
              onPress={() => router.push(tile.href)}
              style={({ pressed }) => [styles.tile, pressed && { opacity: 0.9 }]}
            >
              <View style={[styles.tileIcon, { backgroundColor: tile.tint }]}>
                <Icon name={tile.icon} size={22} color={tile.ink} />
              </View>
              <Txt size={12} weight="semi" align="center" style={{ marginTop: 6 }}>
                {tile.label}
              </Txt>
              {tile.note ? (
                <View style={styles.tileNote}>
                  <Txt size={10} weight="semi" color={COLORS.orangeDeep}>
                    {tile.note}
                  </Txt>
                </View>
              ) : null}
            </Pressable>
          ))}
        </View>

        {/* restaurants */}
        <View style={styles.sectionHead}>
          <View>
            <Txt size={16} weight="bold">
              الأقرب ليك
            </Txt>
            <Txt size={11} color={COLORS.muted} style={{ marginTop: 1 }}>
              أكل من بيتي من فوه
            </Txt>
          </View>
          <Pressable onPress={() => router.push('/search?type=restaurant')}>
            <Txt size={13} weight="semi" color={COLORS.accent}>
              شوف الكل
            </Txt>
          </Pressable>
        </View>

        {error ? <ErrorNote message={error} onRetry={load} /> : null}

        {loading ? (
          <View style={{ paddingHorizontal: SPACE.lg }}>
            <SkeletonList rows={2} height={150} />
          </View>
        ) : restaurants.length === 0 ? (
          <Empty title="مفيش مطاعم لسه" hint="شغّل node scripts/seed.mjs علشان تملأ البيانات التجريبية" />
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.rail}
          >
            {restaurants.map((row) => (
              <Pressable
                key={row.id}
                onPress={() => router.push(`/provider/${row.id}`)}
                style={({ pressed }) => [styles.restCard, pressed && { opacity: 0.94 }]}
              >
                <View>
                  <Photo
                    uri={row.cover_url}
                    style={styles.restImage}
                    icon="restaurant-outline"
                    iconSize={26}
                  />
                  {row.id === cheapestId ? (
                    <View style={styles.cheapest}>
                      <Txt size={10} weight="bold" color="#FFFFFF">
                        الأرخص
                      </Txt>
                    </View>
                  ) : null}
                  <View style={styles.heart}>
                    <Icon name="heart" size={13} color="#FFFFFF" />
                  </View>
                </View>

                <View style={{ padding: SPACE.sm }}>
                  <Txt size={13} weight="bold" numberOfLines={1}>
                    {row.name}
                  </Txt>
                  <View style={styles.metaRow}>
                    <Icon name="star" size={11} color={COLORS.orange} />
                    <Txt size={11} color={COLORS.muted}>
                      {Number(row.rating || 0).toFixed(1)} ·{' '}
                      {Number(row.delivery_fee || 0) > 0
                        ? `توصيل ${Number(row.delivery_fee)} ج`
                        : 'توصيل مجاني'}
                    </Txt>
                  </View>
                  <Txt size={12} weight="bold" color={COLORS.orangeDeep} style={{ marginTop: 2 }}>
                    من {Math.max(1, Math.round(Number(row.min_order || 0)))} ج.م
                  </Txt>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        )}

        <View style={{ height: 96 }} />
      </ScrollView>

      {/* The cart is the one thing that has to stay reachable from anywhere. */}
      {count > 0 ? (
        <Pressable
          onPress={() => router.push('/cart')}
          style={[styles.cartBar, { bottom: insets.bottom + 68 }]}
        >
          <View style={styles.cartCount}>
            <Txt size={12} weight="bold" color={COLORS.accent}>
              {count}
            </Txt>
          </View>
          <Txt size={14} weight="bold" color="#FFFFFF" style={{ flex: 1 }}>
            السلة — كمّل الطلب
          </Txt>
          <Icon name="bag-handle" size={18} color="#FFFFFF" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
    gap: SPACE.md,
  },
  mark: { width: 44, height: 43, borderRadius: 14 },
  bell: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  bellDot: {
    position: 'absolute',
    top: 11,
    right: 12,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.orange,
  },

  searchWrap: { paddingHorizontal: SPACE.lg },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.pill,
    paddingStart: SPACE.xs,
    paddingEnd: SPACE.md,
    minHeight: 54,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  sparkle: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.ink,
    textAlign: 'right',
    writingDirection: 'rtl',
    paddingVertical: SPACE.sm,
  },

  chips: {
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    flexDirection: 'row',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.md,
    height: 38,
  },
  chipActive: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  chipBadge: {
    backgroundColor: COLORS.orangeSoft,
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },

  mapCard: {
    marginHorizontal: SPACE.lg,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: COLORS.card,
    ...ELEV,
  },
  mapTopRight: {
    position: 'absolute',
    top: SPACE.md,
    right: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.md,
    paddingVertical: 7,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.ok },
  mapTopLeft: {
    position: 'absolute',
    top: SPACE.md,
    left: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
  },
  priceCard: {
    position: 'absolute',
    left: SPACE.sm,
    right: SPACE.sm,
    bottom: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    paddingHorizontal: SPACE.sm,
    paddingVertical: SPACE.sm,
  },
  priceIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderBtn: {
    backgroundColor: COLORS.orange,
    borderRadius: 12,
    paddingHorizontal: SPACE.md,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.xl,
    marginBottom: SPACE.md,
  },

  tiles: {
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
  },
  tile: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingVertical: SPACE.md,
    alignItems: 'center',
  },
  tileIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileNote: {
    marginTop: 4,
    backgroundColor: COLORS.orangeSoft,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },

  rail: { gap: SPACE.md, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.xs },
  restCard: {
    width: 196,
    backgroundColor: COLORS.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: 'hidden',
  },
  restImage: { width: '100%', height: 108 },
  discount: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: COLORS.orange,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  cheapest: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: COLORS.orange,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  heart: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },

  cartBar: {
    position: 'absolute',
    left: SPACE.lg,
    right: SPACE.lg,
    height: 54,
    borderRadius: 16,
    backgroundColor: COLORS.tealDeep,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    ...ELEV,
  },
  cartCount: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
