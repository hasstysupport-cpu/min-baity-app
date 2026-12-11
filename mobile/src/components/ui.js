import Icon from './Icon';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';

export function Txt({ children, size = 14, weight = 'regular', color = COLORS.ink, align = 'right', style, numberOfLines }) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        { fontFamily: FONTS[weight] || FONTS.regular, fontSize: size, color, textAlign: align, writingDirection: 'rtl' },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Row({ children, style, gap = SPACE.sm }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Divider({ style }) {
  return <View style={[styles.divider, style]} />;
}

export function Chip({ label, tone = 'neutral' }) {
  const tones = {
    neutral: { bg: COLORS.bg, fg: COLORS.muted },
    accent: { bg: COLORS.accentSoft, fg: COLORS.accent },
    ok: { bg: COLORS.okSoft, fg: COLORS.ok },
    warn: { bg: COLORS.warnSoft, fg: COLORS.warn },
    danger: { bg: COLORS.dangerSoft, fg: COLORS.danger },
  };
  const { bg, fg } = tones[tone] || tones.neutral;
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <Txt size={12} weight="semi" color={fg}>
        {label}
      </Txt>
    </View>
  );
}

// One filled star and the number, with the review count beside it. Five icons
// drawn at this size could not say 4.9 honestly: they either rounded it to five
// full stars or showed outlines that read as no rating at all.
export function Stars({ value = 0, count, size = 13 }) {
  const rating = Number(value || 0);
  return (
    <Row gap={4}>
      <Icon name="star" size={size} color={COLORS.warn} />
      <Txt size={size} weight="semi" color={COLORS.ink}>
        {rating.toFixed(1)}
      </Txt>
      {typeof count === 'number' ? (
        <Txt size={size} color={COLORS.muted}>
          ({count} مراجعة)
        </Txt>
      ) : null}
    </Row>
  );
}

export function ErrorNote({ message, onRetry }) {
  if (!message) return null;
  return (
    <Card style={{ backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerSoft }}>
      <Txt size={13} color={COLORS.danger}>
        {message}
      </Txt>
      {onRetry ? (
        <Pressable onPress={onRetry} style={{ marginTop: SPACE.sm }}>
          <Txt size={13} weight="semi" color={COLORS.danger}>
            جرّب تاني
          </Txt>
        </Pressable>
      ) : null}
    </Card>
  );
}

export function Empty({ title, hint, action }) {
  return (
    <View style={styles.empty}>
      <Txt size={15} weight="semi" align="center">
        {title}
      </Txt>
      {hint ? (
        <Txt size={13} color={COLORS.muted} align="center" style={{ marginTop: 6 }}>
          {hint}
        </Txt>
      ) : null}
      {action ? <View style={{ marginTop: SPACE.md }}>{action}</View> : null}
    </View>
  );
}

export function Skeleton({ height = 16, width = '100%', style }) {
  return <View style={[styles.skeleton, { height, width }, style]} />;
}

export function SkeletonList({ rows = 3, height = 64 }) {
  return (
    <View style={{ gap: SPACE.sm }}>
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} height={height} />
      ))}
    </View>
  );
}

export function Loading({ label = 'بنجهّز...' }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={COLORS.accent} />
      <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.lg,
  },
  divider: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.md },
  chip: { paddingHorizontal: SPACE.md, paddingVertical: 4, borderRadius: RADIUS.pill, alignSelf: 'flex-start' },
  empty: { paddingVertical: SPACE.xxl, paddingHorizontal: SPACE.lg, alignItems: 'center' },
  skeleton: { backgroundColor: COLORS.raised, borderRadius: RADIUS.sm },
  loading: { paddingVertical: SPACE.xl, alignItems: 'center' },
});
