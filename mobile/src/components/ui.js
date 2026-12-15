import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS, FONTS, RADIUS, SPACE, TYPE } from '../lib/constants';
import Icon from './Icon';

// The one text component. `variant` names a step of the type scale
// (design/tokens.json); `size` stays for the call sites that were written
// against a raw number, so the scale can be adopted a screen at a time instead
// of in one sweep that would move every screen at once.
export function Txt({
  children,
  variant,
  size = 14,
  weight,
  color = COLORS.ink,
  align = 'right',
  style,
  numberOfLines,
}) {
  const step = variant ? TYPE[variant] : null;
  const face = step
    ? { fontFamily: FONTS[weight] || step.fontFamily, fontSize: step.fontSize, lineHeight: step.lineHeight }
    : { fontFamily: FONTS[weight] || FONTS.regular, fontSize: size };

  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ ...face, color, textAlign: align, writingDirection: 'rtl' }, style]}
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

// A section title with an optional link at the end of the same line. One shape
// for "مشاويرك · الكل" everywhere, so the eye finds the same thing in the same
// place on every screen that has a list.
export function SectionHead({ title, action, onAction, style }) {
  return (
    <View style={[styles.sectionHead, style]}>
      <Txt variant="subheading">{title}</Txt>
      {action ? (
        onAction ? (
          <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
            <Txt variant="meta" color={COLORS.orange}>
              {action}
            </Txt>
          </Pressable>
        ) : (
          <Txt variant="meta" color={COLORS.muted}>
            {action}
          </Txt>
        )
      ) : null}
    </View>
  );
}

// One dot and one word for a state. The colour carries the state, the word
// spells it out, and both come from the caller so the same state cannot be two
// colours on two screens.
export function StatusPill({ label, color = COLORS.muted }) {
  return (
    <View style={styles.statusPill}>
      <View style={[styles.statusDot, { backgroundColor: color }]} />
      <Txt variant="meta" color={color}>
        {label}
      </Txt>
    </View>
  );
}

export function Chip({ label, tone = 'neutral', icon }) {
  const tones = {
    neutral: { bg: COLORS.raised, fg: COLORS.muted },
    accent: { bg: COLORS.accentSoft, fg: COLORS.accent },
    ok: { bg: COLORS.okSoft, fg: COLORS.ok },
    warn: { bg: COLORS.warnSoft, fg: COLORS.warn },
    danger: { bg: COLORS.dangerSoft, fg: COLORS.danger },
  };
  const { bg, fg } = tones[tone] || tones.neutral;
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      {icon ? <Icon name={icon} size={12} color={fg} /> : null}
      <Txt variant="meta" color={fg}>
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
    <View style={styles.errorNote} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Txt variant="meta" color={COLORS.danger} style={{ flex: 1 }}>
        {message}
      </Txt>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8}>
          <Txt variant="meta" weight="semi" color={COLORS.danger}>
            جرّب تاني
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Empty({ title, hint, action }) {
  return (
    <View style={styles.empty}>
      <Txt variant="subheading" align="center">
        {title}
      </Txt>
      {hint ? (
        <Txt variant="meta" color={COLORS.muted} align="center" style={{ marginTop: SPACE.xs }}>
          {hint}
        </Txt>
      ) : null}
      {action ? <View style={{ marginTop: SPACE.lg }}>{action}</View> : null}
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
      <Txt variant="meta" color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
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
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACE.md,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: SPACE.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.raised,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 28,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  errorNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    marginBottom: SPACE.md,
  },
  empty: { paddingVertical: SPACE.xxl, paddingHorizontal: SPACE.lg, alignItems: 'center' },
  skeleton: { backgroundColor: COLORS.raised, borderRadius: RADIUS.sm },
  loading: { paddingVertical: SPACE.xl, alignItems: 'center' },
});
