import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import Button from '../components/Button';
import Screen from '../components/Screen';
import { Card, Empty, Row, Txt } from '../components/ui';
import { useCart } from '../lib/cart';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { money } from '../lib/format';

export default function CartScreen() {
  const router = useRouter();
  const { cart, setQty, remove, clear, subtotal, total, isEmpty, belowMinimum, count } = useCart();

  if (isEmpty) {
    return (
      <Screen title="السلة" back>
        <Empty
          title="السلة فاضية"
          hint="اختار أكل أو حاجة من محل وهتلاقيها هنا"
          action={<Button label="اتفرج على المحلات" variant="secondary" onPress={() => router.push('/search')} />}
        />
      </Screen>
    );
  }

  return (
    <Screen
      title="السلة"
      subtitle={`${cart.providerName} · ${count} حاجة`}
      back
      footer={
        <View>
          {belowMinimum ? (
            <Txt size={12} color={COLORS.warn} style={{ marginBottom: SPACE.sm }}>
              أقل طلب من {cart.providerName} هو {money(cart.minOrder)}
            </Txt>
          ) : null}
          <Button
            label={`كمّل الطلب — ${money(total)}`}
            onPress={() => router.push('/checkout')}
            disabled={belowMinimum}
          />
        </View>
      }
    >
      {cart.items.map((item) => (
        <Card key={item.listingId} style={{ marginBottom: SPACE.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt size={14} weight="semi" style={{ flex: 1 }} numberOfLines={2}>
              {item.title}
            </Txt>
            <Pressable onPress={() => remove(item.listingId)} hitSlop={10}>
              <Txt size={12} color={COLORS.danger}>
                امسح
              </Txt>
            </Pressable>
          </Row>

          <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
            <Row style={{ gap: SPACE.md }}>
              <Pressable onPress={() => setQty(item.listingId, item.qty - 1)} style={styles.stepper}>
                <Txt size={18} weight="bold">
                  −
                </Txt>
              </Pressable>
              <Txt size={15} weight="semi" style={{ minWidth: 20, textAlign: 'center' }}>
                {item.qty}
              </Txt>
              <Pressable onPress={() => setQty(item.listingId, item.qty + 1)} style={styles.stepper}>
                <Txt size={18} weight="bold">
                  +
                </Txt>
              </Pressable>
            </Row>
            <Txt size={15} weight="semi" color={COLORS.accent}>
              {money(item.price * item.qty)}
            </Txt>
          </Row>
        </Card>
      ))}

      <Card style={{ marginTop: SPACE.md }}>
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
            التوصيل
          </Txt>
          <Txt size={13} color={COLORS.muted}>
            {money(cart.deliveryFee)}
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

      <Pressable onPress={clear} style={{ marginTop: SPACE.lg, alignItems: 'center' }}>
        <Txt size={13} color={COLORS.danger}>
          فضّي السلة
        </Txt>
      </Pressable>
    </Screen>
  );
}

const styles = {
  stepper: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
};
