// المنيو — what the shop sells, in the order the customer sees it. Amber, like
// everything the shop and the order touch.
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Photo from '../../components/Photo';
import { Empty, ErrorNote, Txt } from '../../components/ui';
import { getMyShopProvider, getProviderListings } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';

export default function ShopMenu() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [provider, setProvider] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const shop = await getMyShopProvider(user.id);
      setProvider(shop);
      if (shop?.id) setItems((await getProviderListings(shop.id)) || []);
    } catch (e) {
      setError(e?.message || 'مش قادرين نجيب المنيو');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  // The editor saves and comes back here, so the list has to be read again when
  // the screen is back in front. Without this the shop adds a dish and the menu
  // still says «0 صنف» until he pulls it down.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.orange} /></View>;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: SPACE.md, paddingBottom: insets.bottom + 28 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={COLORS.orange} />}
    >
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Txt size={18} weight="bold">المنيو</Txt>
          <Txt size={11.5} color={COLORS.muted} style={{ marginTop: 4 }}>
            {items.length} صنف · اللي بيشوفه العميل هو اللي مكتوب هنا
          </Txt>
        </View>
        <Pressable onPress={() => router.push('/shop/item')} style={styles.addBtn} accessibilityRole="button">
          <Txt size={13} weight="bold" color={COLORS.bg}>+ صنف</Txt>
        </Pressable>
      </View>

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {items.length === 0 ? (
        <Empty title="المنيو فاضي" hint="ضيف أول صنف، بصورة وسعر، والعملاء هيشوفوه زي ما هو." />
      ) : (
        <View style={styles.card}>
          {items.map((it, i) => (
            <Pressable
              key={it.id}
              onPress={() => router.push(`/shop/item?id=${it.id}`)}
              style={({ pressed }) => [styles.row, i ? styles.line : null, pressed ? { opacity: 0.8 } : null]}
              accessibilityRole="button"
            >
              <Photo uri={it.image_url} style={styles.thumb} icon="bowl" iconSize={20} />
              <View style={{ flex: 1 }}>
                <Txt size={14} weight="bold" numberOfLines={1}>{it.title}</Txt>
                <Txt size={11} color={COLORS.muted} style={{ marginTop: 3 }} numberOfLines={1}>
                  {it.available === false ? 'مش متاح دلوقتي' : 'متاح'}
                  {it.description ? ` · ${it.description}` : ''}
                </Txt>
              </View>
              <Txt size={13.5} weight="bold" color={COLORS.orange}>{money(it.price)}</Txt>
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
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  addBtn: {
    backgroundColor: COLORS.orange,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  card: {
    marginTop: 12,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 13,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  line: { borderTopWidth: 1, borderTopColor: COLORS.line },
  thumb: { width: 46, height: 46, borderRadius: RADIUS.sm, backgroundColor: COLORS.raised },
});
