// المطعم — the shop as the customer sees it: the menu, the dish, the cart, and
// the order itself. Amber is the colour of everything the order touches.
//
// The order goes in with the items and the delivery fee, and the shop sees it on
// its own screen with the three numbers from its side. Payment is cash at the
// door, which is the only way this app takes money.
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import Photo from '../../components/Photo';
import { Empty, ErrorNote, Txt } from '../../components/ui';
import { createOrder, getProvider, getProviderListings } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';
import { useReloadOnFocus } from '../../lib/useReloadOnFocus';

export default function Store() {
  const { id } = useLocalSearchParams();
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [shop, setShop] = useState(null);
  const [items, setItems] = useState([]);
  const [cart, setCart] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkout, setCheckout] = useState(false);
  const [note, setNote] = useState('');
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError('');
    try {
      const [provider, listings] = await Promise.all([getProvider(id), getProviderListings(id)]);
      setShop(provider);
      setItems((listings || []).filter((l) => l.available !== false));
    } catch (e) {
      setError(e?.message || 'مش قادرين نفتح المطعم');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useReloadOnFocus(load);

  const lines = useMemo(
    () => Object.entries(cart)
      .map(([listingId, qty]) => {
        const item = items.find((i) => String(i.id) === String(listingId));
        return item ? { ...item, listingId, qty } : null;
      })
      .filter(Boolean),
    [cart, items],
  );

  const subtotal = useMemo(() => lines.reduce((s, l) => s + Number(l.price) * l.qty, 0), [lines]);
  const fee = Number(shop?.delivery_fee || 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const belowMinimum = Number(shop?.min_order || 0) > 0 && subtotal < Number(shop.min_order);

  function bump(listingId, delta) {
    setCart((c) => {
      const next = { ...c };
      const q = (next[listingId] || 0) + delta;
      if (q <= 0) delete next[listingId];
      else next[listingId] = q;
      return next;
    });
  }

  async function placeOrder() {
    if (!user?.id || !shop?.id || !lines.length) return;
    setPlacing(true);
    setError('');
    try {
      const order = await createOrder({
        customerId: user.id,
        providerId: shop.id,
        items: lines.map((l) => ({ listingId: l.listingId, title: l.title, price: l.price, qty: l.qty })),
        areaId: shop.area_id,
        addressNote: note.trim(),
        deliveryFee: fee,
      });
      setPlaced(order);
      setCart({});
      setCheckout(false);
    } catch (e) {
      setError(e?.message || 'الطلب ما اتعملش');
    } finally {
      setPlacing(false);
    }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.orange} /></View>;
  if (!shop) {
    return <View style={styles.center}><Empty title="المطعم مش موجود" hint="جرّب ترجع للقائمة وتختار مطعم تاني." /></View>;
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + (count ? 150 : 40) }}>
        <View style={styles.hero}>
          <Photo uri={shop.cover_url} style={styles.cover} icon="restaurant" iconSize={30} />
          <View style={styles.heroText}>
            <Txt size={20} weight="bold">{shop.name}</Txt>
            <Txt size={11.5} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 3 }}>
              {shop.bio || 'أكل بيتي'} · {shop.is_open ? 'شغال دلوقتي' : 'مقفول'}
            </Txt>
            <View style={styles.metaRow}>
              <Icon name="ribbon" size={12} color={COLORS.orange} />
              <Txt size={11} color={COLORS.ink}>{Number(shop.rating || 0).toFixed(1)}</Txt>
              <Txt size={11} color={COLORS.faint}>·</Txt>
              <Txt size={11} color={COLORS.muted}>
                توصيل {money(fee)} · أقل طلب {money(shop.min_order)}
              </Txt>
            </View>
          </View>
        </View>

        {error ? <ErrorNote message={error} onRetry={load} /> : null}

        <View style={styles.sectHead}><Txt size={13} weight="bold">المنيو</Txt></View>
        {items.length === 0 ? (
          <Txt size={12} color={COLORS.muted} style={{ paddingHorizontal: SPACE.md }}>
            المطعم لسه محطّش أصنافه.
          </Txt>
        ) : (
          <View style={styles.menuCard}>
            {items.map((it, i) => {
              const q = cart[it.id] || 0;
              return (
                <View key={it.id} style={[styles.menuRow, i ? styles.menuLine : null]}>
                  <Photo uri={it.image_url} style={styles.thumb} icon="bowl" iconSize={18} />
                  <View style={{ flex: 1 }}>
                    <Txt size={14} weight="bold" numberOfLines={1}>{it.title}</Txt>
                    {it.description ? (
                      <Txt size={11} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
                        {it.description}
                      </Txt>
                    ) : null}
                    <Txt size={12.5} weight="bold" color={COLORS.orange} style={{ marginTop: 3 }}>
                      {money(it.price)}
                    </Txt>
                  </View>
                  {q ? (
                    <View style={styles.stepper}>
                      <Pressable onPress={() => bump(it.id, -1)} hitSlop={8} style={styles.stepBtn}>
                        <Txt size={15} weight="bold" color={COLORS.orange}>−</Txt>
                      </Pressable>
                      <Txt size={13} weight="bold">{q}</Txt>
                      <Pressable onPress={() => bump(it.id, 1)} hitSlop={8} style={styles.stepBtn}>
                        <Txt size={15} weight="bold" color={COLORS.orange}>+</Txt>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable onPress={() => bump(it.id, 1)} style={styles.addBtn} accessibilityRole="button">
                      <Txt size={12.5} weight="bold" color={COLORS.bg}>+</Txt>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {count ? (
        <View style={[styles.cartBar, { paddingBottom: insets.bottom + 10 }]}>
          <View style={{ flex: 1 }}>
            <Txt size={12} color={COLORS.muted}>{count} صنف · توصيل {money(fee)}</Txt>
            <Txt size={16} weight="bold" color={COLORS.orange} style={{ marginTop: 2 }}>
              {money(subtotal + fee)}
            </Txt>
          </View>
          <Pressable
            onPress={() => setCheckout(true)}
            style={({ pressed }) => [styles.checkoutBtn, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
          >
            <Txt size={14} weight="bold" color={COLORS.bg}>كمّل الطلب</Txt>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={checkout} animationType="slide" transparent onRequestClose={() => setCheckout(false)}>
        <View style={styles.sheetWrap}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
            <Txt size={16} weight="bold">الطلب</Txt>
            <View style={{ marginTop: 10 }}>
              {lines.map((l) => (
                <View key={l.listingId} style={styles.lineRow}>
                  <Txt size={13} style={{ flex: 1 }} numberOfLines={1}>{l.title} × {l.qty}</Txt>
                  <Txt size={13} weight="bold">{money(Number(l.price) * l.qty)}</Txt>
                </View>
              ))}
            </View>
            <View style={styles.money}>
              <View style={styles.moneyRow}>
                <Txt size={12.5} color={COLORS.muted}>الأصناف</Txt>
                <Txt size={13} weight="bold">{money(subtotal)}</Txt>
              </View>
              <View style={[styles.moneyRow, styles.moneyLine]}>
                <Txt size={12.5} color={COLORS.muted}>التوصيل</Txt>
                <Txt size={13} weight="bold">{money(fee)}</Txt>
              </View>
              <View style={[styles.moneyRow, styles.moneyLine]}>
                <Txt size={13} weight="bold">تدفع كاش عند التسليم</Txt>
                <Txt size={15} weight="bold" color={COLORS.orange}>{money(subtotal + fee)}</Txt>
              </View>
            </View>

            <Txt size={11} color={COLORS.muted} style={{ marginTop: 12 }}>العنوان أو علامة توصّل</Txt>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="شارع الجيش، عمارة 12، الدور التاني"
              placeholderTextColor={COLORS.faint}
              style={styles.input}
              textAlign="right"
            />

            {belowMinimum ? (
              <Txt size={11.5} color={COLORS.danger} style={{ marginTop: 10 }}>
                أقل طلب من المطعم {money(shop.min_order)}. كمّل الأصناف الأول.
              </Txt>
            ) : null}
            {placed ? (
              <Txt size={12} color={COLORS.ok} style={{ marginTop: 10 }}>
                الطلب راح للمطعم. هيتواصل معاك الكابتن.
              </Txt>
            ) : null}

            <Pressable
              onPress={placeOrder}
              disabled={placing || belowMinimum || !note.trim()}
              style={({ pressed }) => [
                styles.placeBtn,
                (placing || belowMinimum || !note.trim()) ? { opacity: 0.5 } : null,
                pressed ? { opacity: 0.85 } : null,
              ]}
              accessibilityRole="button"
            >
              {placing ? <ActivityIndicator color={COLORS.bg} /> : (
                <Txt size={14} weight="bold" color={COLORS.bg}>ابعت الطلب · كاش {money(subtotal + fee)}</Txt>
              )}
            </Pressable>
            <Pressable onPress={() => setCheckout(false)} style={{ marginTop: 10, alignItems: 'center' }}>
              <Txt size={12} color={COLORS.muted}>لسه بفكر</Txt>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center', padding: SPACE.md },
  hero: { paddingHorizontal: SPACE.md, paddingTop: SPACE.sm },
  cover: { width: '100%', height: 150, borderRadius: RADIUS.lg, backgroundColor: COLORS.card },
  heroText: { marginTop: 10 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 5 },
  sectHead: { marginTop: SPACE.lg, marginBottom: SPACE.sm, paddingHorizontal: SPACE.md },
  menuCard: {
    marginHorizontal: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 13,
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11 },
  menuLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
  thumb: { width: 50, height: 50, borderRadius: RADIUS.sm, backgroundColor: COLORS.raised },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  stepBtn: { width: 20, alignItems: 'center' },
  cartBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#16120A',
    borderTopWidth: 1,
    borderTopColor: 'rgba(253,189,3,0.35)',
    paddingHorizontal: SPACE.md,
    paddingTop: 12,
  },
  checkoutBtn: {
    backgroundColor: COLORS.orange,
    borderRadius: RADIUS.md,
    paddingHorizontal: 20,
    paddingVertical: 13,
  },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.md,
  },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  money: {
    marginTop: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.35)',
    backgroundColor: 'rgba(253,189,3,0.06)',
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  moneyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  moneyLine: { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: 'rgba(253,189,3,0.2)' },
  input: {
    marginTop: 5,
    minHeight: 46,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    color: COLORS.ink,
    paddingHorizontal: 13,
    fontSize: 13.5,
  },
  placeBtn: {
    marginTop: 14,
    minHeight: 50,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
