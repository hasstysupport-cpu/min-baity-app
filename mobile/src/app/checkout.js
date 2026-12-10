import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import AreaPicker from '../components/AreaPicker';
import Button from '../components/Button';
import Field from '../components/Field';
import Screen from '../components/Screen';
import { Card, Divider, ErrorNote, Row, Txt } from '../components/ui';
import { createOrder, getAreas } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useCart } from '../lib/cart';
import { COLORS, DELIVERY_FEES, SPACE } from '../lib/constants';
import { money } from '../lib/format';

export default function CheckoutScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { cart, subtotal, clear, isEmpty } = useCart();

  const [areas, setAreas] = useState([]);
  const [area, setArea] = useState(null);
  const [landmark, setLandmark] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAreas()
      .then((rows) => {
        setAreas(rows || []);
        if (rows?.length > 0) setArea(rows[0]);
      })
      .catch((caught) => setError(caught.message));
  }, []);

  const deliveryFee = useMemo(() => {
    if (!area) return 0;
    return DELIVERY_FEES[area.zone] ?? DELIVERY_FEES[2];
  }, [area]);

  const total = subtotal + deliveryFee;

  const placeOrder = async () => {
    setError('');

    if (!user?.id) {
      setError('لازم تسجل دخول الأول');
      return;
    }
    if (isEmpty) {
      setError('السلة فاضية');
      return;
    }
    if (!area) {
      setError('اختار المنطقة');
      return;
    }
    if (landmark.trim().length < 5) {
      setError('اكتب علامة قريبة من البيت علشان الدليفري يوصلك');
      return;
    }

    setBusy(true);
    try {
      const order = await createOrder({
        customerId: user.id,
        providerId: cart.providerId,
        items: cart.items,
        areaId: area.id,
        addressNote: landmark.trim(),
        deliveryFee,
      });

      clear();
      router.replace(`/order/${order.id}`);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نكمل الطلب');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="إتمام الطلب"
      subtitle={cart.providerName}
      back
      footer={<Button label={`أكّد الطلب — ${money(total)}`} onPress={placeOrder} loading={busy} />}
    >
      <AreaPicker label="التوصيل على منطقة إيه؟" areas={areas} value={area} onChange={setArea} />

      <Field
        label="علامة مميزة"
        value={landmark}
        onChangeText={setLandmark}
        placeholder="مثال: جنب مسجد فوه الكبير، الدور التاني"
        multiline
        hint="الدليفري بيتصل بيك قبل الوصول"
      />

      <Card>
        <Txt size={15} weight="semi" style={{ marginBottom: SPACE.md }}>
          الطلب
        </Txt>

        {cart.items.map((item) => (
          <Row key={item.listingId} style={{ justifyContent: 'space-between', marginBottom: SPACE.sm }}>
            <Txt size={13} color={COLORS.muted} style={{ flex: 1 }} numberOfLines={1}>
              {item.qty} × {item.title}
            </Txt>
            <Txt size={13} color={COLORS.muted}>
              {money(item.price * item.qty)}
            </Txt>
          </Row>
        ))}

        <Divider />

        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={13} color={COLORS.muted}>
            المجموع
          </Txt>
          <Txt size={13} color={COLORS.muted}>
            {money(subtotal)}
          </Txt>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: SPACE.sm }}>
          <Txt size={13} color={COLORS.muted}>
            التوصيل ({area ? `منطقة ${area.zone}` : '—'})
          </Txt>
          <Txt size={13} color={COLORS.muted}>
            {money(deliveryFee)}
          </Txt>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
          <Txt size={15} weight="bold">
            الإجمالي
          </Txt>
          <Txt size={15} weight="bold" color={COLORS.accent}>
            {money(total)}
          </Txt>
        </Row>
      </Card>

      <Card style={{ marginTop: SPACE.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={14} weight="semi">
            الدفع
          </Txt>
          <Txt size={14} color={COLORS.muted}>
            كاش عند الاستلام
          </Txt>
        </Row>
      </Card>

      <View style={{ marginTop: SPACE.md }}>
        <ErrorNote message={error} />
      </View>
    </Screen>
  );
}
