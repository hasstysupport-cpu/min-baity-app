import { Pressable, StyleSheet, View } from 'react-native';

import { COLORS, PROVIDER_TYPE_LABEL, RADIUS, SPACE } from '../lib/constants';
import { HERO_CARD, TYPE } from '../lib/theme';
import { money } from '../lib/format';
import { Chip, Row, Stars, Txt } from './ui';
import Icon, { typeIcon } from './Icon';
import Photo from './Photo';

// Two shapes of the same card. `hero` is the photo-forward card used in the
// home carousel (image on top, 16:9, name and meta under it); `row` is the
// compact row used in search results. Both come straight from the delivery apps
// people already use.
export default function ProviderCard({ provider, onPress, distanceKm, variant = 'row' }) {
  if (variant === 'hero') {
    const meta = [
      PROVIDER_TYPE_LABEL[provider.type] || provider.type,
      provider.areas?.name,
      distanceKm != null ? `${distanceKm.toFixed(1)} كم` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.hero, pressed && { opacity: 0.92, transform: [{ scale: 0.99 }] }]}
      >
        <Photo
          uri={provider.cover_url}
          style={styles.heroImage}
          icon={typeIcon(provider.type)}
          iconSize={30}
        />
        {provider.is_open === false ? (
          <View style={styles.heroBadge}>
            <Chip label="مقفول" tone="warn" />
          </View>
        ) : null}
        <View style={styles.heroBody}>
          <Txt size={15} weight="bold" numberOfLines={1} style={TYPE.title}>
            {provider.name}
          </Txt>
          <Txt size={12} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
            {meta}
          </Txt>
          <Row style={{ marginTop: SPACE.xs, justifyContent: 'space-between' }}>
            <Stars value={provider.rating} count={provider.rating_count} />
            {Number(provider.delivery_fee) > 0 ? (
              <Txt size={11} color={COLORS.muted}>
                توصيل {money(provider.delivery_fee)}
              </Txt>
            ) : null}
          </Row>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}>
      <Photo uri={provider.cover_url} style={styles.image} icon={typeIcon(provider.type)} iconSize={26} />
      <View style={styles.body}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={15} weight="semi" numberOfLines={1} style={{ flex: 1 }}>
            {provider.name}
          </Txt>
          {provider.is_open === false ? <Chip label="مقفول" tone="warn" /> : null}
        </Row>

        <Txt size={12} color={COLORS.muted} numberOfLines={1} style={{ marginTop: 2 }}>
          {PROVIDER_TYPE_LABEL[provider.type] || provider.type}
          {provider.areas?.name ? ` · ${provider.areas.name}` : ''}
          {distanceKm != null ? ` · ${distanceKm.toFixed(1)} كم` : ''}
        </Txt>

        <Row style={{ marginTop: SPACE.sm, justifyContent: 'space-between' }}>
          <Stars value={provider.rating} count={provider.rating_count} />
          {Number(provider.delivery_fee) > 0 ? (
            <Txt size={12} color={COLORS.muted}>
              توصيل {money(provider.delivery_fee)}
            </Txt>
          ) : null}
        </Row>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: {
    width: HERO_CARD.width,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    aspectRatio: HERO_CARD.imageRatio,
    backgroundColor: COLORS.bg,
  },
  heroBadge: { position: 'absolute', top: SPACE.sm, left: SPACE.sm },
  heroBody: { padding: SPACE.md },
  card: {
    flexDirection: 'row',
    gap: SPACE.md,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.sm,
    marginBottom: SPACE.sm,
  },
  image: { width: 78, height: 78, borderRadius: RADIUS.sm, backgroundColor: COLORS.bg },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, justifyContent: 'center' },
});
