// الكابتن — the courier's own screen: what he is carrying, what he can pick up,
// and the three numbers he says at the door.
//
// The customer hands him the order total. The shop's share goes back to the
// shop at the door. What stays with him is the delivery fee, and nothing else:
// Flash never takes or moves the money.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { Empty, ErrorNote, Txt } from '../../components/ui';
import {
  deliverOrder,
  getCourierEarnings,
  getCourierLiveOrder,
  getMyCourier,
  getReadyOrders,
  setCourierOnline,
  takeOrder,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';

function orderNo(id) {
  const digits = String(id ?? '').replace(/\D/g, '');
  return digits ? String(Number(digits.slice(-4)) || 0) : '—';
}

function AmberButton({ label, onPress, busy, ghost, style, testID }) {
  return (
    <Pressable
      onPress={busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => [
        styles.amberBtn,
        ghost ? styles.ghost : styles.solid,
        style,
        pressed ? { opacity: 0.82 } : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={ghost ? COLORS.orange : COLORS.bg} />
      ) : (
        <Txt size={14} weight="bold" align="center" color={ghost ? COLORS.orange : COLORS.bg}>{label}</Txt>
      )}
    </Pressable>
  );
}

// The same three numbers the shop sees, from the courier's side.
function CashBlock({ subtotal, fee }) {
  return (
    <View style={styles.cash}>
      <View style={styles.cashRow}>
        <Txt size={12.5} color="#D8C48C" weight="medium">هتحصّل من العميل</Txt>
        <Txt size={13.5} weight="bold" color={COLORS.orange}>{money(Number(subtotal) + Number(fee))}</Txt>
      </View>
      <View style={[styles.cashRow, styles.cashLine]}>
        <Txt size={12.5} color="#D8C48C" weight="medium">تسلّم للمحل</Txt>
        <Txt size={13.5} weight="bold">{money(subtotal)}</Txt>
      </View>
      <View style={[styles.cashRow, styles.cashLine]}>
        <Txt size={13} weight="bold" color={COLORS.ink}>يفضل لك</Txt>
        <Txt size={14.5} weight="bold" color={COLORS.orange}>{money(fee)}</Txt>
      </View>
    </View>
  );
}

export default function CourierHome() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [courier, setCourier] = useState(null);
  const [live, setLive] = useState(null);
  const [ready, setReady] = useState([]);
  const [earnings, setEarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const me = await getMyCourier(user.id);
      setCourier(me);
      if (me?.id) {
        const [liveRows, readyRows, paid] = await Promise.all([
          getCourierLiveOrder(me.id),
          getReadyOrders(),
          getCourierEarnings(me.id),
        ]);
        setLive(liveRows?.[0] || null);
        setReady(readyRows || []);
        setEarnings(paid || []);
      }
    } catch (e) {
      setError(e?.message || 'مش قادرين نفتح حساب الكابتن');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => { load(); }, [load]);

  const today = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const rows = earnings.filter((o) => o.delivered_at && new Date(o.delivered_at) >= start);
    return { count: rows.length, cash: rows.reduce((s, o) => s + Number(o.delivery_fee || 0), 0) };
  }, [earnings]);

  async function toggleOnline() {
    if (!courier?.id) return;
    setBusy('online');
    try {
      await setCourierOnline(courier.id, !courier.is_online);
      await load();
    } catch (e) {
      setError(e?.message || 'الحالة ما اتغيّرتش');
    } finally {
      setBusy('');
    }
  }

  async function take(id) {
    setBusy(id);
    try {
      await takeOrder(id, courier.id);
      await load();
    } catch (e) {
      setError(e?.message || 'الطلب ما اتاخدش');
    } finally {
      setBusy('');
    }
  }

  async function deliver(id) {
    setBusy(id);
    try {
      await deliverOrder(id);
      await load();
    } catch (e) {
      setError(e?.message || 'التسليم ما اتسجلش');
    } finally {
      setBusy('');
    }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.orange} /></View>;

  if (!courier) {
    return (
      <View style={styles.center}>
        <Empty
          title="انت مش كابتن لسه"
          hint="افتح حساب كابتن الأول، وبعدها الطلبات الجاهزة هتظهر لك هنا."
          action={
            // A button meant for a row grows to fill a column, and in the empty
            // state it drew as a full-height amber column. Pin its size here.
            <AmberButton
              label="افتح حساب كابتن"
              testID="courier-signup-cta"
              style={{ flex: 0, flexGrow: 0, minHeight: 46, paddingHorizontal: 22, alignSelf: 'center' }}
              onPress={() => {
                // The walk proved the press lands and nothing happens; this
                // line is how the next run tells a dead press from a refused
                // navigation.
                console.log('[courier] tap open signup');
                try {
                  router.push('/courier/signup');
                  console.log('[courier] push returned');
                } catch (e) {
                  console.log('[courier] push threw', e && e.message);
                }
              }}
            />
          }
        />
      </View>
    );
  }

  const delivering = live && live.status === 'picked_up';

  return (
    <View style={styles.screen}>
    <ScrollView
      contentContainerStyle={{ padding: SPACE.md, paddingBottom: insets.bottom + (delivering ? 96 : 28) }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={COLORS.orange} />}
    >
      <View style={styles.top}>
        <View style={{ flex: 1 }}>
          <Txt size={18} weight="bold">{courier.name}</Txt>
          <Txt size={11.5} color={COLORS.muted} style={{ marginTop: 4 }}>
            {courier.is_online ? 'متاح للطلبات' : 'مقفول دلوقتي'}
          </Txt>
        </View>
        <Pressable
          onPress={toggleOnline}
          style={[styles.onlineBtn, courier.is_online ? styles.onlineOn : null]}
          accessibilityRole="switch"
          accessibilityState={{ checked: !!courier.is_online }}
        >
          <Txt size={12} weight="bold" color={courier.is_online ? COLORS.bg : COLORS.muted}>
            {courier.is_online ? 'شغال' : 'قافل'}
          </Txt>
        </Pressable>
      </View>

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {live ? (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Txt size={13} weight="bold" color={COLORS.orange}>طلب {orderNo(live.id)}</Txt>
            <Txt size={11} color={COLORS.muted}>
              {live.status === 'ready' ? 'جاهز عند المحل' : 'معاك، في الطريق'}
            </Txt>
          </View>
          <View style={styles.hr} />
          {(live.order_items || []).map((it, i) => (
            <View key={`${it.title}-${i}`} style={styles.itemRow}>
              <Txt size={13} weight="medium" style={{ flex: 1 }} numberOfLines={2}>
                {it.title} <Txt size={12} color="#C6B58A">× {it.qty}</Txt>
              </Txt>
              <Txt size={12.5} weight="bold">{money(Number(it.price) * Number(it.qty))}</Txt>
            </View>
          ))}
          <CashBlock subtotal={live.subtotal} fee={live.delivery_fee} />
          {live.providers?.name ? (
            <View style={styles.dest}>
              <Icon name="shop" size={15} color={COLORS.orange} />
              <Txt size={12} color={COLORS.muted} style={{ flex: 1 }}>
                من {live.providers.name}{live.providers.phone ? ` · ${live.providers.phone}` : ''}
              </Txt>
            </View>
          ) : null}
          {live.address_note ? (
            <View style={styles.dest}>
              <Icon name="location" size={15} color={COLORS.orange} />
              <Txt size={12} color={COLORS.muted} style={{ flex: 1 }} numberOfLines={2}>{live.address_note}</Txt>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.today}>
        <View>
          <Txt size={11} color={COLORS.muted}>النهارده</Txt>
          <Txt size={14} weight="bold" style={{ marginTop: 4 }}>{today.count} طلبات</Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt size={11} color={COLORS.muted}>يفضل لك</Txt>
          <Txt size={14} weight="bold" color={COLORS.orange} style={{ marginTop: 4 }}>{money(today.cash)}</Txt>
        </View>
      </View>

      <View style={styles.sectHead}><Txt size={13} weight="bold">طلبات جاهزة تستلمها</Txt></View>
      {ready.length === 0 ? (
        <Txt size={12} color={COLORS.muted} style={{ marginTop: 6 }}>
          {courier.is_online ? 'مفيش طلبات جاهزة دلوقتي.' : 'خليك شغال عشان توصلك الطلبات.'}
        </Txt>
      ) : (
        <View style={styles.listCard}>
          {ready.map((o, i) => (
            <View key={o.id} style={[styles.listRow, i ? styles.listLine : null]}>
              <View style={{ flex: 1 }}>
                <Txt size={13} weight="bold">طلب {orderNo(o.id)}</Txt>
                <Txt size={11} color={COLORS.muted} style={{ marginTop: 3 }} numberOfLines={1}>
                  {o.providers?.name ? `${o.providers.name} · ` : ''}{o.address_note || ''}
                </Txt>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Txt size={12.5} weight="bold" color={COLORS.orange}>يفضل لك {money(o.delivery_fee)}</Txt>
                <Pressable onPress={() => take(o.id)} style={styles.takeBtn} accessibilityRole="button">
                  <Txt size={12} weight="bold" color={COLORS.bg}>استلم</Txt>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
      {delivering ? (
        <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
          <AmberButton label="سلّمت للعميل" busy={busy === live.id} onPress={() => deliver(live.id)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center', padding: SPACE.md },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  onlineBtn: {
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  onlineOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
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
  cash: {
    marginTop: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: 'rgba(253,189,3,0.4)',
    backgroundColor: 'rgba(253,189,3,0.07)',
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  cashRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cashLine: { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: 'rgba(253,189,3,0.22)' },
  dest: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 9 },
  actions: { flexDirection: 'row', gap: 9, marginTop: 14 },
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
  solid: { backgroundColor: COLORS.orange },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(253,189,3,0.45)' },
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
  listCard: { marginTop: 8, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.card, paddingHorizontal: 13 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  listLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
  takeBtn: { backgroundColor: COLORS.orange, borderRadius: RADIUS.pill, paddingHorizontal: 14, paddingVertical: 7 },
});
