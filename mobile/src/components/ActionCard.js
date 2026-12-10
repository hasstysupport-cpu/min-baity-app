import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { Txt } from './ui';
import Icon from './Icon';

// The big home action cards: one wide primary card for the headline action and
// two half-width cards under it. Colour carries the meaning, the icon does the
// drawing, so the whole thing ships as code and costs nothing in the APK.
export function ActionCard({ title, subtitle, icon, tone = COLORS.accent, href, wide = false, onPress }) {
  const router = useRouter();
  const go = onPress || (() => href && router.push(href));

  return (
    <Pressable
      onPress={go}
      style={({ pressed }) => [
        styles.card,
        wide ? styles.wide : styles.half,
        { backgroundColor: tone },
        pressed && { opacity: 0.92 },
      ]}
    >
      <Icon name={icon} size={wide ? 78 : 54} color="rgba(255,255,255,0.17)" style={styles.art} />
      <View style={{ flex: 1, justifyContent: 'space-between' }}>
        <View style={styles.iconChip}>
          <Icon name={icon} size={wide ? 20 : 17} color="#FFFFFF" />
        </View>
        <View>
          <Txt size={wide ? 19 : 15} weight="bold" color="#FFFFFF">
            {title}
          </Txt>
          <Txt size={wide ? 13 : 11} color="rgba(255,255,255,0.85)" style={{ marginTop: 3 }}>
            {subtitle}
          </Txt>
        </View>
      </View>
      <View style={styles.chevron}>
        <Icon name="chevron-back" size={14} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

export function ActionRow({ children }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.lg,
    padding: SPACE.lg,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  wide: { minHeight: 118 },
  half: { minHeight: 118, flex: 1 },
  row: { flexDirection: 'row', gap: SPACE.md, marginTop: SPACE.md },
  art: { position: 'absolute', left: -10, bottom: -12 },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevron: {
    position: 'absolute',
    left: SPACE.md,
    top: SPACE.md,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
