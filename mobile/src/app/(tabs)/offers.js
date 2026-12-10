import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import Icon from '../../components/Icon';
import PromoCarousel from '../../components/PromoCarousel';
import Screen from '../../components/Screen';
import { Card, Txt } from '../../components/ui';
import { getPromos } from '../../lib/api';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { BANNERS, OFFERS } from '../../lib/promos';
import { toBanner } from '../../lib/promoRoute';

// The offers tab. The banners on top are the same ones on the home screen so
// the campaign the user just tapped is still there, then every offer as a card.
export default function OffersScreen() {
  const router = useRouter();
  const [banners, setBanners] = useState(BANNERS);

  useEffect(() => {
    getPromos()
      .then((rows) => {
        if (rows && rows.length) setBanners(rows.map(toBanner));
      })
      .catch(() => {});
  }, []);

  return (
    <Screen title="العروض" subtitle="كل عروض فوه في مكان واحد">
      <PromoCarousel items={banners} height={160} />

      <View style={{ gap: SPACE.md }}>
        {OFFERS.map((offer) => (
          <Pressable key={offer.id} onPress={() => router.push(offer.href)}>
            {({ pressed }) => (
              <Card
                style={{
                  padding: SPACE.md,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: SPACE.md,
                  opacity: pressed ? 0.9 : 1,
                }}
              >
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: RADIUS.md,
                    backgroundColor: offer.tone,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={offer.icon} size={22} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt size={15} weight="bold">
                    {offer.title}
                  </Txt>
                  <Txt size={12} color={COLORS.muted} style={{ marginTop: 3 }}>
                    {offer.body}
                  </Txt>
                </View>
                <Icon name="chevron-back" size={16} color={COLORS.faint} />
              </Card>
            )}
          </Pressable>
        ))}
      </View>

      <Txt size={11} color={COLORS.faint} style={{ marginTop: SPACE.lg, textAlign: 'center' }}>
        العروض دي تجريبية للعرض على المستثمرين، مفيش خصم بيتطبق على الحساب لسه
      </Txt>
    </Screen>
  );
}
