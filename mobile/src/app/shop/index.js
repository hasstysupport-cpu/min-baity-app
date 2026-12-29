// حساب المحل — the shop's own screen: the order in front of him, then the
// orders he finished today. Amber is the colour of everything the shop and the
// order touch, so nothing here uses the ride red.
//
// The money is said as three numbers and no more: what the items come to, that
// the delivery belongs to the customer and the captain, and what the captain
// hands him in cash at the door. Flash never takes or moves his money.
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import Icon from '../../components/Icon';
import { Empty, ErrorNote, StatusPill, Txt } from '../../components/ui';
import { getMyShopProvider, getProviderOrders, setOrderStatus } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FONTS, RADIUS, SPACE } from '../../lib/constants';
import { formatDateTime, money } from '../../lib/format';
import { useReloadOnFocus } from '../../lib/useReloadOnFocus';

// The states a shop drives, in the words on the card. Anything else on the row
// (delivered, cancelled) is history and shows as it is.
const LIVE = ['placed', 'accepted', 'preparing', 'ready'];
const LABEL = {
  placed: 'طلب جديد',
  accepted: 'اتقبل',
  preparing: 'بنحضّر',
  ready: 'جاهز للكابتن',
  picked_up: 'مع الكابتن',
  delivered: 'اتسلّم',
  cancelled: 'اتلغى',
};

// A number the shop says out loud: «طلب 482». One form everywhere, no hash.
function orderNo(id) {
  const digits = String(id ?? '').replace(/\D/g, '');
  return digits ? String(Number(digits.slice(-4)) || 0) : '—';
}

function AmberButton({ label, onPress, busy, tone = 'solid' }) {
  const solid = tone === 'solid';
  return (
    <Pressable
      onPress={busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy }}
      style={({ pressed }) => [
        styles.amberBtn,
        solid ? styles.amberSolid : styles.amberGhost,
        pressed ? { opacity: 0.82 } : null,
        busy ? { opacity: 0.6 } : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={solid ? COLORS.bg : COLORS.orange} />
      ) : (
        <Txt size={14} weight="bold" align="center" color={solid ? COLORS.bg : COLORS.orange}>
          {label}
        </Txt>
      )}
    </Pressable>
  );
}

// The three numbers, from the shop's side. It is owed the items and only the
// items; the delivery is the customer's, and the cash arrives from the captain.
function MoneySplit({ subtotal, fee }) {
  return (
    <View style={styles.split}>
      <View style={styles.splitRow}>
        <Txt size={12.5} color="#D8C48C" weight="medium">حساب الأصناف</Txt>
        <Txt size={13} weight="bold" color={COLORS.orange}>{money(subtotal)}</Txt>
      </View>
      <View style={[styles.splitRow, styles.splitLine]}>
        <Txt size={12.5} color="#D8C48C" weight="medium">التوصيل</Txt>
        <Txt size={11.5} color={COLORS.muted}>{money(fee)} على العميل، مش من حقك</Txt>
      </View>
      <View style={[styles.splitRow, styles.splitLine]}>
        <Txt size={13} weight="bold" color={COLORS.ink}>الكابتن بيسلّمك</Txt>
        <Txt size={14} weight="bold" color={COLORS.orange}>{money(subtotal)} كاش</Txt>
      </View>
    </View>
  );
}

// The order's two buttons live in the screen's fixed bottom bar, not in the
// card: the card scrolls under it, so a small phone never cuts a button off.
function orderActions(order, onStatus, busy) {
  if (!order) return null;
  if (order.status === 'placed') {
    return (
      <>
        <AmberButton label="اقبل الطلب" busy={busy} onPress={() => onStatus(order.id, 'accepted')} />
        <AmberButton label="ارفض" tone="ghost" busy={busy} onPress={() => onStatus(order.id, 'cancelled')} />
      </>
    );
  }
  if (['accepted', 'preparing'].includes(order.status)) {
    return <AmberButton label="جاهز للكابتن" busy={busy} onPress={() => onStatus(order.id, 'ready')} />;
  }
  if (order.status === 'ready') {
    return (
      <View style={styles.waiting}>
        <Txt size={12} color={COLORS.orange} weight="medium" align="center">
          مستني الكابتن يستلم من المحل
        </Txt>
      </View>
    );
  }
  return null;
}

function OrderCard({ order }) {
  const items = order.order_items || [];
  const live = order.status === 'placed';

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Txt size={13} weight="bold" color={COLORS.orange}>
          {live ? `طلب جديد · ${orderNo(order.id)}` : `طلب ${orderNo(order.id)} · ${LABEL[order.status] || ''}`}
        </Txt>
        <Txt size={11} color={COLORS.muted}>{formatDateTime(order.created_at)}</Txt>
      </View>
      <View style={styles.hr} />

      {items.map((it, i) => (
        <View key={`${it.title}-${i}`} style={styles.itemRow}>
          <Txt size={13} weight="medium" numberOfLines={2} style={{ flex: 1 }}>
            {it.title} <Txt size={12} color="#C6B58A">× {it.qty}</Txt>
          </Txt>
          <Txt size={12.5} weight="bold">{money(Number(it.price) * Number(it.qty))}</Txt>
        </View>
      ))}

      <MoneySplit subtotal={order.subtotal} fee={order.delivery_fee} />

      {order.address_note ? (
        <View style={styles.dest}>
          <Icon name="location" size={15} color={COLORS.orange} />
          <Txt size={12} color={COLORS.muted} style={{ flex: 1 }} numberOfLines={2}>
            {order.areas?.name ? `${order.areas.name} · ` : ''}{order.address_note}
          </Txt>
        </View>
      ) : null}

      <View style={styles.dest}>
        <Icon name="receipt" size={15} color={COLORS.orange} />
        <Txt size={12} color={COLORS.muted} style={{ flex: 1 }}>
          كابتن يوصّل · الدفع كاش عند التسليم
        </Txt>
      </View>

    </View>
  );
}

export default function ShopOrders() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [provider, setProvider] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const shop = await getMyShopProvider(user.id);
      setProvider(shop);
      if (shop?.id) setOrders((await getProviderOrders(shop.id)) || []);
    } catch (e) {
      setError(e?.message || 'مش قادرين نجيب الطلبات');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useReloadOnFocus(load);

  const { liveOrder, history, today } = useMemo(() => {
    const list = orders || [];
    const live = list.find((o) => LIVE.includes(o.status)) || null;
    const rest = list.filter((o) => o.id !== live?.id);
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const todayList = rest.filter((o) => o.status === 'delivered' && new Date(o.created_at) >= start);
    return {
      liveOrder: live,
      history: rest,
      today: { count: todayList.length, cash: todayList.reduce((s, o) => s + Number(o.subtotal || 0), 0) },
    };
  }, [orders]);

  async function changeStatus(id, status) {
    setBusyId(id);
    try {
      await setOrderStatus(id, status);
      await load();
    } catch (e) {
      setError(e?.message || 'الطلب ما اتغيّرش');
    } finally {
      setBusyId('');
    }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.orange} /></View>;
  if (!provider) {
    // A dead end is still a screen he has to get out of: keep the back chevron.
    return (
      <View style={styles.screen}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12}>
            <Icon name="chevron-forward" size={22} color={COLORS.ink} />
          </Pressable>
          <Txt variant="heading">المحل</Txt>
          <View style={{ width: 22 }} />
        </View>
        <View style={styles.center}>
          <Empty
            title="مفيش محل على الحساب ده"
            hint="الحساب ده مش مربوط بمحل. افتح حساب المحل الأول."
            action={
              <AmberButton label="افتح حساب المحل" onPress={() => router.push('/shop/signup')} />
            }
          />
        </View>
      </View>
    );
  }

  const actions = orderActions(liveOrder, changeStatus, busyId === (liveOrder && liveOrder.id));

  return (
    <View style={styles.screen}>
    <ScrollView
      contentContainerStyle={{ padding: SPACE.md, paddingTop: insets.top + SPACE.md, paddingBottom: insets.bottom + (actions ? 112 : 28) }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={COLORS.orange} />}
    >
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Txt size={19} weight="bold">{provider.name}</Txt>
          <Txt size={11.5} color={COLORS.muted} style={{ marginTop: 4 }}>
            {provider.areas?.name ? `${provider.areas.name} · ` : ''}{provider.is_open ? 'شغال دلوقتي' : 'مقفول'}
          </Txt>
        </View>
        <StatusPill label={provider.is_open ? 'فاتح' : 'مقفول'} color={provider.is_open ? COLORS.orange : COLORS.muted} />
      </View>
      {/* The menu is the shop's own thing and had no way in: it hung off the
          route only. One line, always there, amber like the rest of the shop. */}
      <Pressable
        onPress={() => router.push('/shop/menu')}
        style={styles.menuRow}
        accessibilityRole="button"
        accessibilityLabel="المنيو"
      >
        <Txt size={13} weight="bold" color={COLORS.orange}>المنيو</Txt>
        <Txt size={11.5} color={COLORS.muted}>الأصناف اللي العميل بيشوفها والأسعار</Txt>
      </Pressable>
      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {liveOrder ? (
        <OrderCard order={liveOrder} />
      ) : (
        <View style={[styles.card, { alignItems: 'center', paddingVertical: 22 }]}>
          <Txt size={13} color={COLORS.muted}>مفيش طلب جديد دلوقتي</Txt>
        </View>
      )}

      <View style={styles.today}>
        <View>
          <Txt size={11} color={COLORS.muted}>النهارده</Txt>
          <Txt size={14} weight="bold" style={{ marginTop: 4 }}>{today.count} طلبات</Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt size={11} color={COLORS.muted}>كاش اتسلّم لك</Txt>
          <Txt size={14} weight="bold" color={COLORS.orange} style={{ marginTop: 4 }}>{money(today.cash)}</Txt>
        </View>
      </View>

      <View style={styles.sectHead}>
        <Txt size={13} weight="bold">طلبات فاتت</Txt>
      </View>
      {history.length === 0 ? (
        <Txt size={12} color={COLORS.muted} style={{ marginTop: 6 }}>لسه مفيش طلبات فاتت.</Txt>
      ) : (
        <View style={styles.histCard}>
          {history.map((o, i) => (
            <View key={o.id} style={[styles.histRow, i ? styles.histLine : null]}>
              <View style={{ flex: 1 }}>
                <Txt size={13} weight="bold">طلب {orderNo(o.id)}</Txt>
                <Txt size={11} color={COLORS.muted} style={{ marginTop: 3 }}>
                  {LABEL[o.status] || o.status} · {formatDateTime(o.created_at)}
                </Txt>
              </View>
              <Txt size={13} weight="bold" color={COLORS.orange}>{money(o.subtotal)}</Txt>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
      {actions ? (
        <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.actions}>{actions}</View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.sm,
  },
  center: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.35)',
    backgroundColor: '#15120A',
  },
  card: {
    marginTop: 12,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: 'rgba(253,189,3,0.55)',
    backgroundColor: '#191306',
    padding: 14,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hr: { height: 1, backgroundColor: 'rgba(253,189,3,0.22)', marginVertical: 10 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  split: {
    marginTop: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.4)',
    backgroundColor: 'rgba(253,189,3,0.07)',
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  splitRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  splitLine: { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: 'rgba(253,189,3,0.22)' },
  dest: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 9 },
  actions: { flexDirection: 'row', gap: 9 },
  foot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  amberBtn: { flex: 1, minHeight: 46, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  amberSolid: { backgroundColor: COLORS.orange },
  amberGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(253,189,3,0.45)' },
  waiting: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  today: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  sectHead: { marginTop: 16 },
  histCard: { marginTop: 8, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.card, paddingHorizontal: 13 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  histLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
});
