import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import Screen from '../../components/Screen';
import { Card, Chip, Empty, ErrorNote, Row, SkeletonList, Txt } from '../../components/ui';
import { getMyOrders, getMyRequests, getMyRides } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  COLORS,
  ORDER_STATUS_LABEL,
  RADIUS,
  REQUEST_STATUS_LABEL,
  RIDE_STATUS_LABEL,
  SPACE,
} from '../../lib/constants';
import { formatDateTime, money } from '../../lib/format';

const TABS = [
  { key: 'orders', label: 'طلبات' },
  { key: 'rides', label: 'مشاوير' },
  { key: 'requests', label: 'خدمات' },
];

const STATUS_TONE = {
  placed: 'neutral',
  accepted: 'accent',
  preparing: 'warn',
  on_the_way: 'warn',
  delivered: 'ok',
  cancelled: 'danger',
  requested: 'neutral',
  arriving: 'warn',
  started: 'accent',
  completed: 'ok',
  sent: 'neutral',
  in_progress: 'warn',
  done: 'ok',
};

export default function OrdersScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [tab, setTab] = useState('orders');
  const [orders, setOrders] = useState([]);
  const [rides, setRides] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const [orderRows, rideRows, requestRows] = await Promise.all([
        getMyOrders(user.id),
        getMyRides(user.id),
        getMyRequests(user.id),
      ]);
      setOrders(orderRows || []);
      setRides(rideRows || []);
      setRequests(requestRows || []);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب طلباتك');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Screen
      title="طلباتي"
      subtitle="كل اللي طلبته في مكان واحد"
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        load();
      }}
    >
      <Row style={{ gap: SPACE.sm, marginBottom: SPACE.lg }}>
        {TABS.map((item) => {
          const active = tab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setTab(item.key)}
              style={{
                paddingHorizontal: SPACE.lg,
                paddingVertical: SPACE.sm,
                borderRadius: RADIUS.pill,
                backgroundColor: active ? COLORS.accent : COLORS.card,
                borderWidth: 1,
                borderColor: active ? COLORS.accent : COLORS.line,
              }}
            >
              <Txt size={13} weight="semi" color={active ? '#FFFFFF' : COLORS.ink}>
                {item.label}
              </Txt>
            </Pressable>
          );
        })}
      </Row>

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {loading ? (
        <SkeletonList rows={3} height={84} />
      ) : tab === 'orders' ? (
        orders.length === 0 ? (
          <Empty title="مفيش طلبات لسه" hint="اطلب أكل أو حاجة من محل، وهتلاقيها هنا" />
        ) : (
          orders.map((order) => (
            <Pressable key={order.id} onPress={() => router.push(`/order/${order.id}`)}>
              <Card style={{ marginBottom: SPACE.sm }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Txt size={15} weight="semi">
                    {order.providers?.name || 'طلب'}
                  </Txt>
                  <Chip label={ORDER_STATUS_LABEL[order.status] || order.status} tone={STATUS_TONE[order.status]} />
                </Row>
                <Row style={{ justifyContent: 'space-between', marginTop: SPACE.sm }}>
                  <Txt size={12} color={COLORS.muted}>
                    {formatDateTime(order.created_at)}
                  </Txt>
                  <Txt size={14} weight="semi">
                    {money(order.total)}
                  </Txt>
                </Row>
              </Card>
            </Pressable>
          ))
        )
      ) : tab === 'rides' ? (
        rides.length === 0 ? (
          <Empty title="مفيش مشاوير لسه" hint="اطلب توك توك أو عربية من الرئيسية" />
        ) : (
          rides.map((ride) => (
            <Pressable key={ride.id} onPress={() => router.push(`/ride/${ride.id}`)}>
              <Card style={{ marginBottom: SPACE.sm }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Txt size={14} weight="semi" numberOfLines={1} style={{ flex: 1 }}>
                    {ride.pickup_text || 'من مكاني'} ← {ride.drop_text || 'المكان اللي اخترته'}
                  </Txt>
                  <Chip label={RIDE_STATUS_LABEL[ride.status] || ride.status} tone={STATUS_TONE[ride.status]} />
                </Row>
                <Row style={{ justifyContent: 'space-between', marginTop: SPACE.sm }}>
                  <Txt size={12} color={COLORS.muted}>
                    {formatDateTime(ride.created_at)}
                  </Txt>
                  <Txt size={14} weight="semi">
                    {money(ride.final_price || ride.offered_price)}
                  </Txt>
                </Row>
              </Card>
            </Pressable>
          ))
        )
      ) : requests.length === 0 ? (
        <Empty title="مفيش طلبات خدمة" hint="اطلب حرفي أو درس من صفحة الخدمات" />
      ) : (
        requests.map((request) => (
          <Card key={request.id} style={{ marginBottom: SPACE.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt size={14} weight="semi">
                {request.providers?.name || 'طلب خدمة'}
              </Txt>
              <Chip
                label={REQUEST_STATUS_LABEL[request.status] || request.status}
                tone={STATUS_TONE[request.status]}
              />
            </Row>
            <Txt size={13} color={COLORS.muted} numberOfLines={2} style={{ marginTop: SPACE.sm }}>
              {request.description}
            </Txt>
          </Card>
        ))
      )}
    </Screen>
  );
}
