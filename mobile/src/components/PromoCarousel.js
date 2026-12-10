import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ImageBackground, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { Txt } from './ui';
import Icon from './Icon';

// Big swipeable promo banners with dots under them, the way a telecom app does
// its home screen. One banner per screen width, snapped, and the dot follows
// the scroll instead of a timer so it never moves under the user's thumb.
//
// A banner either has a photo uploaded from the admin panel or, when it has
// none, the flat colour and icon design drawn here.
export default function PromoCarousel({ items = [], height = 150 }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const cardWidth = width - SPACE.xl * 2;
  const step = cardWidth + SPACE.md;
  const [index, setIndex] = useState(0);
  const ref = useRef(null);

  const onScroll = (event) => {
    const offset = Math.abs(event.nativeEvent.contentOffset.x);
    const next = Math.round(offset / step);
    if (next !== index) setIndex(next);
  };

  const body = (item) => (
    <>
      {item.image_url ? (
        <View style={styles.photoScrim} />
      ) : (
        <Icon name={item.icon} size={height * 0.82} color="rgba(255,255,255,0.16)" style={styles.art} />
      )}
      {item.kicker ? (
        <View style={styles.kicker}>
          <Txt size={11} weight="semi" color="#FFFFFF">
            {item.kicker}
          </Txt>
        </View>
      ) : (
        <View />
      )}
      <View>
        <Txt size={21} weight="bold" color="#FFFFFF">
          {item.title}
        </Txt>
        {item.subtitle ? (
          <Txt size={13} color="rgba(255,255,255,0.88)" style={{ marginTop: 4 }}>
            {item.subtitle}
          </Txt>
        ) : null}
      </View>
    </>
  );

  return (
    <View style={{ marginBottom: SPACE.lg }}>
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        decelerationRate="fast"
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ gap: SPACE.md }}
      >
        {items.map((item) => {
          const press = () => item.href && router.push(item.href);
          const style = [styles.banner, { width: cardWidth, height, backgroundColor: item.bg }];

          if (item.image_url) {
            return (
              <Pressable key={item.id} onPress={press} style={({ pressed }) => [pressed && { opacity: 0.92 }]}>
                <ImageBackground source={{ uri: item.image_url }} style={style} imageStyle={styles.image} resizeMode="cover">
                  {body(item)}
                </ImageBackground>
              </Pressable>
            );
          }

          return (
            <Pressable key={item.id} onPress={press} style={({ pressed }) => [style, pressed && { opacity: 0.92 }]}>
              {body(item)}
            </Pressable>
          );
        })}
      </ScrollView>

      {items.length > 1 ? (
        <View style={styles.dots}>
          {items.map((item, i) => (
            <View key={item.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: RADIUS.lg,
    padding: SPACE.lg,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  image: { borderRadius: RADIUS.lg },
  photoScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(8,32,30,0.42)' },
  art: { position: 'absolute', left: -18, bottom: -16, transform: [{ rotate: '-8deg' }] },
  kicker: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: SPACE.sm },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.line },
  dotActive: { width: 18, backgroundColor: COLORS.accent },
});
