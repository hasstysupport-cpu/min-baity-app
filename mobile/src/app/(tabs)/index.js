// The home screen: the way into the two things the app does, and the shops
// around him under it.
//
// Shape: the greeting and the address, a search over the shops, the live strip
// (how many captains are near, how many shops are open, the fastest ride), the
// two service tiles, the categories row, the shops themselves, and one thin
// row for what he did last. Nothing on it is invented: the captain count comes
// from driver_locations, the shops and their fees from providers, the rides and
// orders from his own history.
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon, { categoryIcon } from '../../components/Icon';
import Photo from '../../components/Photo';
import { Txt } from '../../components/ui';
import { getCategories, getMyOrders, getMyRides, getProviders } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FUWWAH, RADIUS, RIDE_STATUS_LABEL, SPACE } from '../../lib/constants';
import { formatTime, haversineKm, money } from '../../lib/format';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';
import { useReloadOnFocus } from '../../lib/useReloadOnFocus';

const RIDE_TONE = {
  requested: COLORS.warn,
  accepted: COLORS.orange,
  arriving: COLORS.orange,
  started: COLORS.ok,
  completed: COLORS.ok,
  cancelled: COLORS.danger,
};

// The categories row reads at a glance only if the icon means something, so the
// name picks the icon and anything new falls back to a plate.
const CAT_ICON = [
  ['مشوي', 'beef'],
  ['فراخ', 'drumstick'],
  ['دجاج', 'drumstick'],
  ['فول', 'egg'],
  ['فطير', 'egg'],
  ['كشري', 'soup'],
  ['حلو', 'cookie'],
  ['مشروب', 'cup-soda'],
  ['عصير', 'cup-soda'],
  ['بقالة', 'cart'],
  ['صيدل', 'cart'],
  ['مطعم', 'chef-hat'],
];

// A category row carries its own icon slug; the name is the fallback. Either way
// it goes through categoryIcon(), because the icon set knows the Ionicons names
// and a bare slug drew a ring. The name wins, because one slug ('flame') was
// worn by every category that had no better idea.
function iconForCategory(name, slug) {
  const hit = CAT_ICON.find(([word]) => String(name || '').includes(word));
  if (hit) return hit[1];
  if (slug) return categoryIcon(slug);
  return 'chef-hat';
}

function arrivalMinutes(metres) {
  return Math.max(1, Math.round(metres / 300) + 1);
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { openDrawer } = useDrawer();

  const [shops, setShops] = useState([]);
  const [categories, setCategories] = useState([]);
  const [rides, setRides] = useState([]);
  const [orders, setOrders] = useState([]);
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  // 320 is the size a tester holds, and the card has to keep three tidy lines
  // on it: the photo and the review count give way there, never a line.
  const { width } = useWindowDimensions();
  const wide = width >= 360;
  const photoSize = wide ? 92 : 76;

  const { markers } = useNearbyDrivers();

  const load = useCallback(async () => {
    const [shopRows, catRows] = await Promise.all([
      getProviders({ type: 'restaurant' }).catch(() => []),
      getCategories('restaurant').catch(() => []),
    ]);
    setShops(shopRows || []);
    setCategories(catRows || []);
    if (profile?.id) {
      const [rideRows, orderRows] = await Promise.all([
        getMyRides(profile.id).catch(() => []),
        getMyOrders(profile.id).catch(() => []),
      ]);
      setRides((rideRows || []).slice(0, 1));
      setOrders((orderRows || []).slice(0, 1));
    }
  }, [profile?.id]);

  useReloadOnFocus(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const nearestMetres = useMemo(() => {
    if (!markers.length) return null;
    return Math.round(Math.min(...markers.map((m) => haversineKm(FUWWAH, m) * 1000)));
  }, [markers]);

  const openCount = useMemo(() => shops.filter((s) => s.is_open).length, [shops]);

  // What he searched for narrows the list on the phone; the category chip
  // narrows the query the database runs.
  const shown = useMemo(() => {
    const q = query.trim();
    const inCategory = categoryId ? shops.filter((s) => s.category_id === categoryId) : shops;
    const list = q ? inCategory.filter((s) => `${s.name || ''} ${s.bio || ''}`.includes(q)) : inCategory;
    return list.slice(0, 12);
  }, [shops, query, categoryId]);

  // Three facts, taken from the shops themselves: the cheapest delivery, the
  // lowest minimum, and how soon a captain could be at his door. Nothing here
  // is a discount nobody gave.
  const cheapestDelivery = useMemo(() => {
    const open = shops.filter((s) => s.is_open && s.delivery_fee != null);
    if (!open.length) return null;
    return open.reduce((best, s) => (Number(s.delivery_fee) < Number(best.delivery_fee) ? s : best));
  }, [shops]);

  const lowestMinimum = useMemo(() => {
    const open = shops.filter((s) => s.is_open && s.min_order != null);
    if (!open.length) return null;
    return open.reduce((best, s) => (Number(s.min_order) < Number(best.min_order) ? s : best));
  }, [shops]);

  // A shop's offer is only ever a fact the shop itself put in its row: no
  // delivery fee, the cheapest delivery in town, or the lowest minimum. Nothing
  // here is a discount nobody gave, so a shop without one gets no chip at all.
  const offerFor = useCallback(
    (shop) => {
      if (!shop?.is_open) return null;
      if (Number(shop.delivery_fee) === 0) return 'توصيل مجاني';
      if (cheapestDelivery && shop.id === cheapestDelivery.id && Number(shop.delivery_fee) > 0) {
        return `توصيل ${money(shop.delivery_fee)}`;
      }
      if (lowestMinimum && shop.id === lowestMinimum.id) return 'أقل طلب';
      return null;
    },
    [cheapestDelivery, lowestMinimum],
  );

  // The strip on top: one card per shop that has something to say, in the
  // order a person cares about it. A shop appears once.
  const offers = useMemo(() => {
    const out = [];
    const seen = new Set();
    const add = (shop, label) => {
      if (!shop || seen.has(shop.id)) return;
      seen.add(shop.id);
      out.push({ shop, label });
    };
    const free = shops.find((s) => s.is_open && Number(s.delivery_fee) === 0);
    add(free, 'توصيل مجاني');
    if (cheapestDelivery && Number(cheapestDelivery.delivery_fee) > 0) {
      add(cheapestDelivery, `توصيل ${money(cheapestDelivery.delivery_fee)} بس`);
    }
    if (lowestMinimum) add(lowestMinimum, `أقل طلب ${money(lowestMinimum.min_order)}`);
    return out.slice(0, 4);
  }, [shops, cheapestDelivery, lowestMinimum]);

  const name = profile?.full_name ? profile.full_name.split(' ')[0] : 'يا فندم';
  const lastRide = rides[0];
  const lastOrder = orders[0];

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: SPACE.xxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.orange} />}
      >
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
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
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <View style={styles.addrRow}>
              <Icon name="location" size={14} color={COLORS.orange} />
              <Txt variant="bodyStrong">فوه · شارع الجيش</Txt>
            </View>
            <Txt variant="meta" color={COLORS.muted} style={{ marginTop: 2 }}>
              أهلاً {name} · التوصيل على العنوان ده
            </Txt>
          </View>
        </View>

        {/* The search is a real field: it narrows the shops under it as he types. */}
        <View style={styles.searchBar}>
          <Icon name="search" size={18} color={COLORS.faint} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="دوّر على مطعم أو أكلة"
            placeholderTextColor={COLORS.faint}
            style={styles.searchInput}
            textAlign="right"
            returnKeyType="search"
          />
        </View>

        {/* The two ways in, side by side. */}
        <View style={styles.services}>
          <Pressable
            onPress={() => router.push('/ride/new?vehicle=tuktuk')}
            style={({ pressed }) => [styles.serviceRide, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel="مشوار"
          >
            <View style={styles.serviceIcon}>
              <Icon name="flash" size={18} color={COLORS.onPrimary} />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt variant="bodyStrong">مشوار</Txt>
              <Txt variant="micro" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                {markers.length ? `${markers.length} تكاتك قريبة` : 'توك توك فوه'}
              </Txt>
            </View>
          </Pressable>

          <Pressable
            onPress={() => router.push('/shops')}
            style={({ pressed }) => [styles.serviceOrders, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel="أكل وطلبات"
          >
            <View style={styles.serviceIconAmber}>
              <Icon name="cart" size={18} color={COLORS.bg} />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt variant="bodyStrong">أكل وطلبات</Txt>
              <Txt variant="micro" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                {openCount ? `${openCount} مطاعم شغالة` : 'مطاعم فوه'}
              </Txt>
            </View>
          </Pressable>
        </View>

        {/* The categories: real rows from his own categories table, and the row
            is cut by the screen edge on purpose so it reads as a list that
            continues rather than a short one. */}
        {categories.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cats}
            style={{ marginTop: SPACE.md }}
          >
            {categories.map((cat) => {
              const on = categoryId === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  onPress={() => setCategoryId(on ? null : cat.id)}
                  style={styles.catItem}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                >
                  <View style={[styles.catCircle, on ? styles.catCircleOn : null]}>
                    <Icon name={iconForCategory(cat.name, cat.icon)} size={22} color={on ? COLORS.bg : COLORS.orange} />
                  </View>
                  <Txt variant="micro" color={on ? COLORS.orange : COLORS.muted} numberOfLines={1}>
                    {cat.name}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {/* What the shops are giving right now, as a picture of the shop: a
            person reads a photo before a line of text. */}
        {offers.length ? (
          <View style={{ marginTop: SPACE.md }}>
            <View style={styles.sectHead}>
              <Txt variant="bodyStrong">عروض النهاردة</Txt>
              <Pressable onPress={() => router.push('/shops')} hitSlop={10} accessibilityRole="button">
                <Txt variant="micro" color={COLORS.orange}>كل العروض</Txt>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.offerRow}>
              {offers.map(({ shop, label }) => (
                <Pressable
                  key={shop.id}
                  onPress={() => router.push(`/store/${shop.id}`)}
                  style={({ pressed }) => [styles.offerCard, pressed && { opacity: 0.9 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`${shop.name} · ${label}`}
                >
                  <Photo uri={shop.cover_url} style={styles.offerPhoto} icon="restaurant" iconSize={22} />
                  <View style={styles.offerScrim} />
                  <View style={styles.offerFlame}>
                    <Icon name="flame" size={12} color={COLORS.bg} />
                  </View>
                  <View style={styles.offerText}>
                    <Txt variant="bodyStrong" numberOfLines={1}>{shop.name}</Txt>
                    <Txt variant="micro" color={COLORS.orange} numberOfLines={1} style={{ marginTop: 1 }}>
                      {label}
                    </Txt>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.sectHead}>
          <Txt variant="bodyStrong">{query ? 'نتيجة البحث' : 'مطاعم قريبة منك'}</Txt>
          {query || categoryId ? (
            <Pressable
              onPress={() => {
                setQuery('');
                setCategoryId(null);
              }}
              hitSlop={10}
              accessibilityRole="button"
            >
              <Txt variant="micro" color={COLORS.orange}>امسح الفلتر</Txt>
            </Pressable>
          ) : shops.length ? (
            <Txt variant="micro" color={COLORS.muted}>
              {openCount} شغالين من {shops.length}
            </Txt>
          ) : null}
        </View>

        {shown.length === 0 ? (
          <View style={styles.emptyShops}>
            <Txt variant="caption" color={COLORS.muted}>
              مفيش حاجة بالاسم ده. جرّب كلمة تانية.
            </Txt>
          </View>
        ) : (
          <View style={{ gap: SPACE.sm, paddingHorizontal: SPACE.md }}>
            {shown.map((shop) => {
              const chip = offerFor(shop);
              const rating = Number(shop.rating || 0).toFixed(1);
              // A distance is only drawn when the shop carries a point of its
              // own; a made-up kilometre is worse than a missing one.
              const km =
                shop.lat && shop.lng ? haversineKm(FUWWAH, { lat: shop.lat, lng: shop.lng }) : null;
              const prep =
                shop.prep_minutes && shop.prep_minutes_max
                  ? `${shop.prep_minutes}-${shop.prep_minutes_max} د`
                  : shop.prep_minutes
                    ? `${shop.prep_minutes} د`
                    : null;
              return (
                <Pressable
                  key={shop.id}
                  onPress={() => router.push(`/store/${shop.id}`)}
                  style={({ pressed }) => [styles.shopCard, pressed && { opacity: 0.9 }]}
                  accessibilityRole="button"
                  accessibilityLabel={shop.name}
                >
                  <View style={styles.shopPhotoWrap}>
                    <Photo
                      uri={shop.cover_url}
                      style={[styles.shopPhoto, { width: photoSize, height: photoSize }]}
                      icon="restaurant"
                      iconSize={22}
                    />
                    {chip ? (
                      <View style={styles.offerChip}>
                        <Txt variant="micro" color={COLORS.orange} numberOfLines={1} style={styles.offerChipText}>
                          {chip}
                        </Txt>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.shopInfo}>
                    <View style={styles.shopLine1}>
                      <Txt variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {shop.name}
                      </Txt>
                      <View style={[styles.stateBadge, shop.is_open ? styles.stateOpen : styles.stateClosed]}>
                        <Txt variant="micro" color={shop.is_open ? COLORS.ok : COLORS.muted}>
                          {shop.is_open ? 'مفتوح' : 'مقفول'}
                        </Txt>
                      </View>
                    </View>

                    <View style={styles.shopMeta}>
                      <Icon name="star" size={12} color={COLORS.orange} />
                      <Txt variant="micro" color={COLORS.ink}>{rating}</Txt>
                      {wide ? (
                        <Txt variant="micro" color={COLORS.faint}>({shop.rating_count || 0})</Txt>
                      ) : null}
                      {km != null ? (
                        <>
                          <Txt variant="micro" color={COLORS.faint}>·</Txt>
                          <Icon name="location" size={11} color={COLORS.muted} />
                          <Txt variant="micro" color={COLORS.muted}>
                            {km < 1 ? `${Math.round(km * 1000)} م` : `${km.toFixed(1)} كم`}
                          </Txt>
                        </>
                      ) : null}
                      {prep ? (
                        <>
                          <Txt variant="micro" color={COLORS.faint}>·</Txt>
                          <Icon name="clock" size={11} color={COLORS.muted} />
                          <Txt variant="micro" color={COLORS.muted}>{prep}</Txt>
                        </>
                      ) : null}
                    </View>

                    <Txt variant="micro" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                      توصيل {money(shop.delivery_fee)} · أقل طلب {money(shop.min_order)}
                    </Txt>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* One thin row for each thing he did last, not a section each. */}
        <View style={styles.chips}>
          {lastRide ? (
            <Pressable
              onPress={() => router.push(`/ride/${lastRide.id}`)}
              style={({ pressed }) => [styles.chip, pressed && { opacity: 0.85 }]}
            >
              <Icon name="car-sport" size={14} color={COLORS.orange} />
              <Txt variant="micro" color={COLORS.ink} numberOfLines={1}>
                آخر مشوار · {RIDE_STATUS_LABEL[lastRide.status] || ''} · {formatTime(lastRide.created_at)}
              </Txt>
            </Pressable>
          ) : null}
          {lastOrder ? (
            <Pressable
              onPress={() => router.push('/shops')}
              style={({ pressed }) => [styles.chip, pressed && { opacity: 0.85 }]}
            >
              <Icon name="receipt" size={14} color={COLORS.orange} />
              <Txt variant="micro" color={COLORS.ink} numberOfLines={1}>
                آخر طلب · {money(lastOrder.total)}
              </Txt>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SPACE.md,
    paddingBottom: SPACE.sm,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginHorizontal: SPACE.md,
    marginTop: SPACE.xs,
    height: 46,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 13,
  },
  searchInput: { flex: 1, color: COLORS.ink, fontSize: 14, paddingVertical: 0 },
  services: { flexDirection: 'row', gap: 9, marginTop: SPACE.md, paddingHorizontal: SPACE.md },
  serviceRide: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: RADIUS.lg,
    backgroundColor: '#3A0A0C',
    borderWidth: 1,
    borderColor: '#6B1418',
    padding: 12,
  },
  serviceOrders: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderRadius: RADIUS.lg,
    backgroundColor: '#2A2208',
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.45)',
    padding: 12,
  },
  serviceIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  serviceIconAmber: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cats: { gap: 14, paddingHorizontal: SPACE.md, paddingLeft: 2 },
  catItem: { alignItems: 'center', gap: 6, width: 58 },
  catCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  catCircleOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  sectHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.lg,
    marginBottom: SPACE.sm,
    paddingHorizontal: SPACE.md,
  },
  emptyShops: { paddingHorizontal: SPACE.md, paddingVertical: 18, alignItems: 'center' },
  shopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 9,
  },
  shopPhotoWrap: { borderRadius: RADIUS.md, overflow: 'hidden', backgroundColor: COLORS.raised },
  shopPhoto: { borderRadius: RADIUS.md, backgroundColor: COLORS.raised },
  shopInfo: { flex: 1, minWidth: 0 },
  shopLine1: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  stateBadge: { borderRadius: 7, paddingHorizontal: 6, paddingVertical: 1 },
  stateOpen: { backgroundColor: COLORS.okSoft },
  stateClosed: { backgroundColor: COLORS.raised },
  shopMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  // The offer sits on the shop's own photo, so the third line stays a single
  // line of money on every card.
  offerChip: {
    position: 'absolute',
    top: 4,
    left: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(10,10,11,0.86)',
    borderWidth: 1,
    borderColor: COLORS.orange,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  offerChipText: { fontSize: 9, lineHeight: 13 },
  offerRow: { gap: 9, paddingHorizontal: SPACE.md, paddingVertical: 2 },
  offerCard: {
    width: 164,
    height: 104,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: COLORS.raised,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.35)',
  },
  offerPhoto: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  offerScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '64%',
    backgroundColor: 'rgba(0,0,0,0.74)',
  },
  offerFlame: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerText: { position: 'absolute', left: 9, right: 9, bottom: 7, alignItems: 'flex-end' },
  chips: { flexDirection: 'row', gap: 8, marginTop: SPACE.lg, paddingHorizontal: SPACE.md, flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 11,
    paddingVertical: 7,
    maxWidth: '100%',
  },
});
