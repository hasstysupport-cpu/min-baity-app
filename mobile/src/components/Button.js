import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { BUTTON, COLORS, ICON, SPACE } from '../lib/constants';
import Icon from './Icon';
import { Txt } from './ui';

// One button, four weights, and only the first one is filled.
//
// The app has one action colour (the red of the logo) and it is spent on the
// single thing a screen is for. Everything else is a surface or an outline, so
// two actions side by side can never read as two primaries.
const VARIANTS = {
  primary: { bg: COLORS.accent, fg: COLORS.onPrimary, border: COLORS.accent },
  secondary: { bg: COLORS.raised, fg: COLORS.ink, border: COLORS.line },
  outline: { bg: 'transparent', fg: COLORS.ink, border: COLORS.line },
  ghost: { bg: 'transparent', fg: COLORS.orange, border: 'transparent' },
  danger: { bg: COLORS.dangerSoft, fg: COLORS.danger, border: COLORS.dangerBorder },
};

export default function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  style,
}) {
  const { bg, fg, border } = VARIANTS[variant] || VARIANTS.primary;
  const box = BUTTON[size] || BUTTON.md;
  const isDisabled = disabled || loading;

  return (
    <Pressable
      onPress={isDisabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: bg, borderColor: border, minHeight: Math.max(46, box.height), paddingVertical: SPACE.sm, borderRadius: box.radius, paddingHorizontal: box.paddingX },
        isDisabled ? styles.disabled : pressed ? styles.pressed : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <Icon name={icon} size={size === 'sm' ? ICON.sm : ICON.md} color={fg} /> : null}
          <Txt variant={size === 'sm' ? 'meta' : 'button'} align="center" style={{ color: fg, flexShrink: 1 }}>
            {label}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.5 },
});
