// المطاعم — every shop the app knows about, with the search that narrows it.
// The home shows the first few; this is the full list behind «أكل وطلبات».
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../components/Icon';
import Photo from '../components/Photo';
import { Empty, ErrorNote, Txt } from '../components/ui';
import { getProviders } from '../lib/api';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { money } from '../lib/format';
import { useReloadOnFocus } from '../lib/useReloadOnFocus';

export default function Shops() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [shops, setShops] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setShops((await getProviders({ type: 'restaurant' })) || []);
    } catch (e) {
      setError(e?.message || 'مش قادرين نجيب المطاعم');
    } finally {
      setLoading(false);
    }
  }, []);

  useReloadOnFocus(load);

  const shown = useMemo(() => {
    const q = query.trim();
    if (!q) return shops;
    return shops.filter((s) => `${s.name || ''} ${s.bio || ''}`.includes(q));
  }, [shops, query]);

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.orange} /></View>;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: SPACE.md, paddingBottom: insets.bottom + 28 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={COLORS.orange} />}
    >
      <Txt size={18} weight="bold">أكل وطلبات</Txt>
      <Txt size={11.5} color={COLORS.muted} style={{ marginTop: 4 }}>
        {shops.length} مطعم في فوه · {shops.filter((s) => s.is_open).length} شغالين دلوقتي
      </Txt>

      <View style={styles.searchBar}>
        <Icon name="search" size={18} color={COLORS.faint} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="دوّر على مطعم أو أكلة"
          placeholderTextColor={COLORS.faint}
          style={styles.searchInput}
          textAlign="right"
        />
      </View>

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {shown.length === 0 ? (
        <Empty title="مفيش مطاعم" hint={query ? 'مفيش حاجة بالاسم ده. جرّب كلمة تانية.' : 'لسه مفيش مطاعم مسجّلة.'} />
      ) : (
        <View style={{ gap: SPACE.sm, marginTop: SPACE.md }}>
          {shown.map((shop) => (
            <Pressable
              key={shop.id}
              onPress={() => router.push(`/store/${shop.id}`)}
              style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
              accessibilityRole="button"
            >
              <Photo uri={shop.cover_url} style={styles.photo} icon="restaurant" iconSize={22} />
              <View style={{ flex: 1 }}>
                <Txt size={14} weight="bold" numberOfLines={1}>{shop.name}</Txt>
                <Txt size={11} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                  {shop.bio || 'أكل بيتي'}
                </Txt>
                <View style={styles.meta}>
                  <Icon name="ribbon" size={12} color={COLORS.orange} />
                  <Txt size={11} color={COLORS.ink}>{Number(shop.rating || 0).toFixed(1)}</Txt>
                  <Txt size={11} color={COLORS.faint}>·</Txt>
                  <Txt size={11} color={COLORS.muted}>
                    توصيل {money(shop.delivery_fee)} · أقل طلب {money(shop.min_order)}
                  </Txt>
                </View>
              </View>
              {shop.is_open ? null : (
                <View style={styles.closed}><Txt size={10} color={COLORS.muted}>مقفول</Txt></View>
              )}
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: SPACE.md,
    height: 46,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 13,
  },
  searchInput: { flex: 1, color: COLORS.ink, fontSize: 14, paddingVertical: 0 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: 9,
  },
  photo: { width: 64, height: 64, borderRadius: RADIUS.md, backgroundColor: COLORS.raised },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  closed: { borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 8, paddingVertical: 4 },
});
