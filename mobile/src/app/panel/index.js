import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import { Card, Chip, Empty, ErrorNote, Row, SkeletonList, Txt } from '../../components/ui';
import {
  getMyProvider,
  getProviderOrders,
  getProviderRequests,
  setOrderStatus,
  setRequestStatus,
  updateMyProvider,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  COLORS,
  ORDER_STATUS_LABEL,
  RADIUS,
  REQUEST_STATUS_LABEL,
  SPACE,
} from '../../lib/constants';
import { formatDateTime, money } from '../../lib/format';
import { realtimeChannel, supabase } from '../../lib/supabase';

const ORDER_ACTIONS = {
  placed: { label: 'اقبل الطلب', next: 'accepted' },
  accepted: { label: 'ابدأ التجهيز', next: 'preparing' },
  preparing: { label: 'سلّم للدليفري', next: 'on_the_way' },
  on_the_way: { label: 'تم التسليم', next: 'delivered' },
};

const REQUEST_ACTIONS = {
  sent: { label: 'اقبل', next: 'accepted' },
  accepted: { label: 'ابدأ الشغل', next: 'in_progress' },
  in_progress: { label: 'خلص', next: 'done' },
};

export default function PanelScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [provider, setProvider] = useState(null);
  const [orders, setOrders] = useState([]);
  const [requests, setRequests] = useState([]);
  const [tab, setTab] = useState('orders');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const row = await getMyProvider(user.id);
      setProvider(row || null);

      if (row && row.status === 'approved') {
        const [orderRows, requestRows] = await Promise.all([
          getProviderOrders(row.id),
          getProviderRequests(row.id),
        ]);
        setOrders(orderRows || []);
        setRequests(requestRows || []);
      }
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب بيانات المحل');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!provider || provider.status !== 'approved') return undefined;

    const channel = realtimeChannel(`panel-${provider.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `provider_id=eq.${provider.id}` },
        () => load(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'service_requests',
          filter: `provider_id=eq.${provider.id}`,
        },
        () => load(),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [provider?.id, provider?.status, load]);

  if (loading) {
    return (
      <Screen title="وضع مقدم الخدمة" back>
        <SkeletonList rows={3} height={90} />
      </Screen>
    );
  }

  if (!provider) {
    return (
      <Screen title="وضع مقدم الخدمة" back>
        <Empty
          title="مفيش نشاط مرتبط بحسابك"
          hint="سجّل كمقدم خدمة الأول"
          action={<Button label="سجّل كمقدم خدمة" onPress={() => router.push('/become-provider')} />}
        />
      </Screen>
    );
  }

  if (provider.status !== 'approved') {
    return (
      <Screen title={provider.name} back>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt size={15} weight="semi">
              {provider.name}
            </Txt>
            <Chip label={provider.status === 'pending' ? 'قيد المراجعة' : 'موقوف'} tone="warn" />
          </Row>
          <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.md }}>
            {provider.status === 'pending'
              ? 'طلبك وصل للإدارة. أول ما يتم الموافقة هتقدر تضيف منتجاتك وتستقبل طلبات.'
              : 'الحساب موقوف مؤقتًا. كلّم الإدارة علشان تعرف السبب.'}
          </Txt>
        </Card>
      </Screen>
    );
  }

  const pendingOrders = orders.filter((order) => ORDER_ACTIONS[order.status]);
  const pendingRequests = requests.filter((request) => REQUEST_ACTIONS[request.status]);

  return (
    <Screen title={provider.name} subtitle="وضع مقدم الخدمة" back>
      <Row style={{ gap: SPACE.sm, marginBottom: SPACE.md }}>
        <Button
          label={provider.is_open ? 'المحل مفتوح' : 'المحل مقفول'}
          size="sm"
          variant={provider.is_open ? 'secondary' : 'outline'}
          onPress={async () => {
            await updateMyProvider(provider.id, { is_open: !provider.is_open });
            load();
          }}
        />
        <Button label="منتجاتي" size="sm" variant="outline" onPress={() => router.push('/panel/listings')} />
        <Button label="الأرباح" size="sm" variant="outline" onPress={() => router.push('/panel/earnings')} />
      </Row>

      <Row style={{ gap: SPACE.sm, marginBottom: SPACE.md }}>
        {[
          { key: 'orders', label: `طلبات (${pendingOrders.length})` },
          { key: 'requests', label: `خدمات (${pendingRequests.length})` },
        ].map((item) => {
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

      {tab === 'orders' ? (
        orders.length === 0 ? (
          <Empty title="مفيش طلبات لسه" hint="الطلبات الجديدة هتظهر هنا أول ما توصل" />
        ) : (
          orders.map((order) => {
            const action = ORDER_ACTIONS[order.status];
            return (
              <Card key={order.id} style={{ marginBottom: SPACE.sm }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Txt size={14} weight="semi">
                    {money(order.total)}
                  </Txt>
                  <Chip label={ORDER_STATUS_LABEL[order.status] || order.status} tone="accent" />
                </Row>

                <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
                  {(order.order_items || []).map((item) => `${item.qty} × ${item.title}`).join(' · ')}
                </Txt>

                <Txt size={12} color={COLORS.faint} style={{ marginTop: SPACE.sm }}>
                  {order.areas?.name || ''} {order.address_note ? `— ${order.address_note}` : ''}
                </Txt>

                <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
                  <Txt size={11} color={COLORS.faint}>
                    {formatDateTime(order.created_at)}
                  </Txt>
                  {action ? (
                    <Button
                      label={action.label}
                      size="sm"
                      loading={busyId === order.id}
                      onPress={async () => {
                        setBusyId(order.id);
                        try {
                          await setOrderStatus(order.id, action.next);
                          await load();
                        } finally {
                          setBusyId('');
                        }
                      }}
                    />
                  ) : null}
                </Row>
              </Card>
            );
          })
        )
      ) : requests.length === 0 ? (
        <Empty title="مفيش طلبات خدمة" hint="طلبات الحرفيين والمدرسين هتظهر هنا" />
      ) : (
        requests.map((request) => {
          const action = REQUEST_ACTIONS[request.status];
          return (
            <Card key={request.id} style={{ marginBottom: SPACE.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt size={14} weight="semi">
                  {request.kind === 'lesson' ? 'حصة' : 'خدمة'}
                </Txt>
                <Chip
                  label={REQUEST_STATUS_LABEL[request.status] || request.status}
                  tone="accent"
                />
              </Row>

              <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
                {request.description}
              </Txt>

              <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
                <Txt size={11} color={COLORS.faint}>
                  {request.preferred_time || formatDateTime(request.created_at)}
                </Txt>
                {action ? (
                  <Button
                    label={action.label}
                    size="sm"
                    loading={busyId === request.id}
                    onPress={async () => {
                      setBusyId(request.id);
                      try {
                        await setRequestStatus(request.id, action.next);
                        await load();
                      } finally {
                        setBusyId('');
                      }
                    }}
                  />
                ) : null}
              </Row>
            </Card>
          );
        })
      )}

      <View style={{ height: SPACE.xl }} />
    </Screen>
  );
}
