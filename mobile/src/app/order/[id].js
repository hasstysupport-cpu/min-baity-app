import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import Steps from '../../components/Steps';
import { Card, Chip, Divider, ErrorNote, Loading, Row, Txt } from '../../components/ui';
import { getOrder } from '../../lib/api';
import { COLORS, ORDER_STATUS_LABEL, SPACE } from '../../lib/constants';
import { formatDateTime, money } from '../../lib/format';
import { realtimeChannel, supabase } from '../../lib/supabase';

export default function OrderScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const row = await getOrder(id);
      if (!row) throw new Error('الطلب مش موجود');
      setOrder(row);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب الطلب');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: the bots move the order forward and the screen follows along.
  useEffect(() => {
    if (!id) return undefined;

    const channel = realtimeChannel(`order-${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${id}` },
        (payload) => setOrder((current) => ({ ...current, ...payload.new })),
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id]);

  if (loading) {
    return (
      <Screen title="طلبك" back>
        <Loading />
      </Screen>
    );
  }

  if (error || !order) {
    return (
      <Screen title="طلبك" back>
        <ErrorNote message={error || 'مش موجود'} onRetry={load} />
      </Screen>
    );
  }

  const items = order.order_items || [];

  return (
    <Screen
      title={order.providers?.name || 'طلبك'}
      subtitle={ORDER_STATUS_LABEL[order.status] || order.status}
      back
      footer={
        order.status === 'delivered' ? (
          <Button label="قيّم التجربة" onPress={() => router.push(`/provider/${order.provider_id}`)} />
        ) : order.providers?.phone ? (
          <Button
            label="اتصل بالمحل"
            variant="outline"
            onPress={() => Linking.openURL(`tel:${order.providers.phone}`)}
          />
        ) : null
      }
    >
      <Card>
        <Steps status={order.status} />
      </Card>

      <Card style={{ marginTop: SPACE.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={14} weight="semi">
            الطلب
          </Txt>
          <Chip label={ORDER_STATUS_LABEL[order.status] || order.status} tone={order.status === 'delivered' ? 'ok' : 'accent'} />
        </Row>

        <Divider />

        {items.map((item, index) => (
          <Row key={`${item.title}-${index}`} style={{ justifyContent: 'space-between', marginBottom: SPACE.sm }}>
            <Txt size={13} color={COLORS.muted} style={{ flex: 1 }} numberOfLines={1}>
              {item.qty} × {item.title}
            </Txt>
            <Txt size={13} color={COLORS.muted}>
              {money(Number(item.price) * item.qty)}
            </Txt>
          </Row>
        ))}

        <Divider />

        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={13} color={COLORS.muted}>
            التوصيل
          </Txt>
          <Txt size={13} color={COLORS.muted}>
            {money(order.delivery_fee)}
          </Txt>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: SPACE.sm }}>
          <Txt size={15} weight="bold">
            الإجمالي
          </Txt>
          <Txt size={15} weight="bold" color={COLORS.accent}>
            {money(order.total)}
          </Txt>
        </Row>
      </Card>

      <Card style={{ marginTop: SPACE.md }}>
        <Txt size={13} color={COLORS.muted}>
          التوصيل على: {order.areas?.name || 'المنطقة'}
        </Txt>
        {order.address_note ? (
          <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
            {order.address_note}
          </Txt>
        ) : null}
        <Txt size={12} color={COLORS.faint} style={{ marginTop: SPACE.md }}>
          {formatDateTime(order.created_at)}
        </Txt>
      </Card>

      {order.status !== 'delivered' && order.status !== 'cancelled' ? (
        <View style={{ marginTop: SPACE.md }}>
          <Txt size={12} color={COLORS.faint} align="center">
            الشاشة بتتحدث لوحدها مع كل خطوة
          </Txt>
        </View>
      ) : null}
    </Screen>
  );
}
