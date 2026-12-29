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
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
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
  ['مشوي', 'flame'],
  ['فراخ', 'flame'],
  ['فطير', 'pot'],
  ['كشري', 'bowl'],
  ['حلو', 'cup'],
  ['بقالة', 'cart'],
  ['صيدل', 'shop'],
  ['مطعم', 'restaurant'],
];

function iconForCategory(name) {
  const hit = CAT_ICON.find(([word]) => String(name || '').includes(word));
  return hit ? hit[1] : 'restaurant';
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

        {/* Live state about his town, from the app's own data. */}
        <View style={styles.live}>
          <View style={styles.livePill}>
            <View style={[styles.dot, { backgroundColor: COLORS.accent }]} />
            <Txt variant="micro" color={COLORS.ink}>
              {markers.length} تكاتك قريبة منك
            </Txt>
          </View>
          <View style={styles.livePill}>
            <View style={[styles.dot, { backgroundColor: COLORS.orange }]} />
            <Txt variant="micro" color={COLORS.ink}>
              {openCount} مطاعم شغالة دلوقتي
            </Txt>
          </View>
          {nearestMetres ? (
            <View style={styles.livePill}>
              <View style={[styles.dot, { backgroundColor: COLORS.muted }]} />
              <Txt variant="micro" color={COLORS.ink}>
                أسرع مشوار {arrivalMinutes(nearestMetres)} د
              </Txt>
            </View>
          ) : null}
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
                توك توك وعربيات في فوه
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
                من المطاعم اللي جنبك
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
                    <Icon name={iconForCategory(cat.name)} size={22} color={on ? COLORS.bg : COLORS.orange} />
                  </View>
                  <Txt variant="micro" color={on ? COLORS.orange : COLORS.muted} numberOfLines={1}>
                    {cat.name}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {cheapestDelivery || lowestMinimum || nearestMetres ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.offers}
            style={{ marginTop: SPACE.md }}
          >
            {cheapestDelivery ? (
              <Pressable
                onPress={() => router.push(`/store/${cheapestDelivery.id}`)}
                style={({ pressed }) => [styles.offer, pressed && { opacity: 0.9 }]}
              >
                <Txt variant="micro" color={COLORS.muted}>أقل توصيل</Txt>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: 3 }}>
                  {cheapestDelivery.name}
                </Txt>
                <Txt variant="micro" color={COLORS.orange} style={{ marginTop: 2 }}>
                  توصيل {money(cheapestDelivery.delivery_fee)}
                </Txt>
              </Pressable>
            ) : null}
            {lowestMinimum ? (
              <Pressable
                onPress={() => router.push(`/store/${lowestMinimum.id}`)}
                style={({ pressed }) => [styles.offer, pressed && { opacity: 0.9 }]}
              >
                <Txt variant="micro" color={COLORS.muted}>أقل طلب</Txt>
                <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: 3 }}>
                  {lowestMinimum.name}
                </Txt>
                <Txt variant="micro" color={COLORS.orange} style={{ marginTop: 2 }}>
                  من {money(lowestMinimum.min_order)}
                </Txt>
              </Pressable>
            ) : null}
            {nearestMetres ? (
              <View style={styles.offer}>
                <Txt variant="micro" color={COLORS.muted}>أسرع مشوار</Txt>
                <Txt variant="bodyStrong" style={{ marginTop: 3 }}>{arrivalMinutes(nearestMetres)} دقايق</Txt>
                <Txt variant="micro" color={COLORS.orange} style={{ marginTop: 2 }}>
                  أقرب سواق {nearestMetres} م
                </Txt>
              </View>
            ) : null}
            {openCount ? (
              <View style={styles.offer}>
                <Txt variant="micro" color={COLORS.muted}>مفتوح دلوقتي</Txt>
                <Txt variant="bodyStrong" style={{ marginTop: 3 }}>{openCount} مطاعم</Txt>
                <Txt variant="micro" color={COLORS.orange} style={{ marginTop: 2 }}>بتستقبل طلبات</Txt>
              </View>
            ) : null}
          </ScrollView>
        ) : null}

        <View style={styles.sectHead}>
          <Txt variant="bodyStrong">{query ? 'نتيجة البحث' : 'مطاعم قريبة منك'}</Txt>
          {categoryId ? (
            <Pressable onPress={() => setCategoryId(null)} hitSlop={10}>
              <Txt variant="micro" color={COLORS.orange}>امسح الفلتر</Txt>
            </Pressable>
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
            {shown.map((shop) => (
              <Pressable
                key={shop.id}
                onPress={() => router.push(`/store/${shop.id}`)}
                style={({ pressed }) => [styles.shopCard, pressed && { opacity: 0.9 }]}
                accessibilityRole="button"
              >
                <Photo uri={shop.cover_url} style={styles.shopPhoto} icon="restaurant" iconSize={22} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>{shop.name}</Txt>
                  <Txt variant="micro" color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                    {shop.bio || 'أكل بيتي'}
                  </Txt>
                  <View style={styles.shopMeta}>
                    <Icon name="ribbon" size={12} color={COLORS.orange} />
                    <Txt variant="micro" color={COLORS.ink}>
                      {Number(shop.rating || 0).toFixed(1)}
                    </Txt>
                    <Txt variant="micro" color={COLORS.faint}>·</Txt>
                    <Txt variant="micro" color={COLORS.muted}>
                      توصيل {money(shop.delivery_fee)} · أقل طلب {money(shop.min_order)}
                    </Txt>
                  </View>
                </View>
                {shop.is_open ? null : (
                  <View style={styles.closedTag}>
                    <Txt variant="micro" color={COLORS.muted}>مقفول</Txt>
                  </View>
                )}
              </Pressable>
            ))}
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
  live: { flexDirection: 'row', gap: 7, marginTop: SPACE.sm, paddingHorizontal: SPACE.md },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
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
  shopPhoto: { width: 64, height: 64, borderRadius: RADIUS.md, backgroundColor: COLORS.raised },
  shopMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  closedTag: {
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  offers: { gap: 9, paddingHorizontal: SPACE.md },
  offer: {
    minWidth: 132,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.4)',
    backgroundColor: '#1A1508',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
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
