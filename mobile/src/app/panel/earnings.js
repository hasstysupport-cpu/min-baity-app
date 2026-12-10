import { useCallback, useEffect, useState } from 'react';

import Screen from '../../components/Screen';
import { Card, Divider, Empty, ErrorNote, Row, SkeletonList, Txt } from '../../components/ui';
import { getEarnings, getMyProvider } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, SPACE } from '../../lib/constants';
import { formatDate, money } from '../../lib/format';

export default function EarningsScreen() {
  const { user } = useAuth();

  const [provider, setProvider] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const row = await getMyProvider(user.id);
      setProvider(row || null);
      if (row) {
        const rows = await getEarnings(row.id);
        setOrders(rows || []);
      }
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب الأرباح');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const total = orders.reduce((sum, order) => sum + Number(order.total || 0), 0);
  const today = orders
    .filter((order) => new Date(order.created_at).toDateString() === new Date().toDateString())
    .reduce((sum, order) => sum + Number(order.total || 0), 0);

  return (
    <Screen title="الأرباح" subtitle={provider?.name || ''} back>
      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {loading ? (
        <SkeletonList rows={2} height={90} />
      ) : (
        <>
          <Card>
            <Txt size={13} color={COLORS.muted}>
              إجمالي الطلبات المسلّمة
            </Txt>
            <Txt size={26} weight="bold" color={COLORS.accent} style={{ marginTop: SPACE.xs }}>
              {money(total)}
            </Txt>

            <Divider />

            <Row style={{ justifyContent: 'space-between' }}>
              <Txt size={13} color={COLORS.muted}>
                النهاردة
              </Txt>
              <Txt size={13} weight="semi">
                {money(today)}
              </Txt>
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: SPACE.sm }}>
              <Txt size={13} color={COLORS.muted}>
                عدد الطلبات
              </Txt>
              <Txt size={13} weight="semi">
                {orders.length}
              </Txt>
            </Row>
          </Card>

          <Txt size={13} color={COLORS.faint} style={{ marginTop: SPACE.md }}>
            الرقم ده إجمالي الطلبات قبل عمولة المنصة. النسخة التجريبية بتسجل الطلبات المسلّمة بس.
          </Txt>

          <Row style={{ marginTop: SPACE.xl, marginBottom: SPACE.sm, justifyContent: 'space-between' }}>
            <Txt size={15} weight="bold">
              آخر الطلبات
            </Txt>
          </Row>

          {orders.length === 0 ? (
            <Empty title="مفيش طلبات مسلّمة لسه" />
          ) : (
            orders.slice(0, 20).map((order, index) => (
              <Row
                key={`${order.created_at}-${index}`}
                style={{ justifyContent: 'space-between', paddingVertical: SPACE.md }}
              >
                <Txt size={12} color={COLORS.muted}>
                  {formatDate(order.created_at)}
                </Txt>
                <Txt size={14} weight="semi">
                  {money(order.total)}
                </Txt>
              </Row>
            ))
          )}
        </>
      )}
    </Screen>
  );
}
