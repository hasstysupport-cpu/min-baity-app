import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import { Card, ErrorNote, Loading, Row, Txt } from '../../components/ui';
import { getListing } from '../../lib/api';
import { useCart } from '../../lib/cart';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';
import Photo from '../../components/Photo';

export default function ListingScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { cart, add, count } = useCart();

  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [qty, setQty] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const row = await getListing(id);
      if (!row) throw new Error('الحاجة دي مش موجودة');
      setListing(row);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نفتح الصفحة');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const addToCart = () => {
    const provider = listing.providers;

    const doAdd = () => {
      add(provider, listing, qty);
      router.push('/cart');
    };

    if (cart.providerId && cart.providerId !== provider.id) {
      Alert.alert(
        'تغيير المحل؟',
        `سلتك فيها حاجات من ${cart.providerName}. لو ضفت من ${provider.name} هنفضي السلة القديمة.`,
        [
          { text: 'لا', style: 'cancel' },
          { text: 'افضي وضيف', style: 'destructive', onPress: doAdd },
        ],
      );
      return;
    }

    doAdd();
  };

  if (loading) {
    return (
      <Screen title="الحاجة" back>
        <Loading />
      </Screen>
    );
  }

  if (error || !listing) {
    return (
      <Screen title="الحاجة" back>
        <ErrorNote message={error || 'مش موجودة'} onRetry={load} />
      </Screen>
    );
  }

  return (
    <Screen
      title={listing.title}
      subtitle={listing.providers?.name || ''}
      back
      footer={
        <Button
          label={listing.available ? `ضيف للسلة — ${money(listing.price * qty)}` : 'خلص دلوقتي'}
          onPress={addToCart}
          disabled={!listing.available}
        />
      }
    >
      <Photo
        uri={listing.image_url}
        style={{ width: '100%', height: 200, borderRadius: RADIUS.md, marginBottom: SPACE.md }}
        icon="restaurant-outline"
        iconSize={38}
      />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={18} weight="bold" style={{ flex: 1 }}>
            {listing.title}
          </Txt>
          <Txt size={18} weight="bold" color={COLORS.accent}>
            {money(listing.price)}
          </Txt>
        </Row>

        {listing.description ? (
          <Txt size={14} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
            {listing.description}
          </Txt>
        ) : null}

        <Row style={{ justifyContent: 'space-between', marginTop: SPACE.lg }}>
          <Txt size={14} weight="semi">
            الكمية
          </Txt>
          <Row style={{ gap: SPACE.md }}>
            <Pressable onPress={() => setQty((current) => Math.max(1, current - 1))} style={styles.stepper}>
              <Txt size={20} weight="bold">
                −
              </Txt>
            </Pressable>
            <Txt size={17} weight="semi" style={{ minWidth: 24, textAlign: 'center' }}>
              {qty}
            </Txt>
            <Pressable onPress={() => setQty((current) => Math.min(20, current + 1))} style={styles.stepper}>
              <Txt size={20} weight="bold">
                +
              </Txt>
            </Pressable>
          </Row>
        </Row>
      </Card>

      {count > 0 ? (
        <Pressable onPress={() => router.push('/cart')} style={{ marginTop: SPACE.lg }}>
          <Txt size={13} color={COLORS.accent} weight="semi" align="center">
            السلة فيها {count} حاجة — افتحها
          </Txt>
        </Pressable>
      ) : null}
    </Screen>
  );
}

const styles = {
  stepper: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
};
