import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';
import { Txt } from './ui';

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
  const variants = {
    primary: { bg: COLORS.accent, fg: '#FFFFFF', border: COLORS.accent },
    secondary: { bg: COLORS.accentSoft, fg: COLORS.accent, border: COLORS.accentSoft },
    outline: { bg: 'transparent', fg: COLORS.ink, border: COLORS.line },
    danger: { bg: COLORS.dangerSoft, fg: COLORS.danger, border: COLORS.dangerSoft },
  };

  const { bg, fg, border } = variants[variant] || variants.primary;
  const isDisabled = disabled || loading;

  return (
    <Pressable
      onPress={isDisabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.base,
        size === 'sm' ? styles.sm : styles.md,
        { backgroundColor: bg, borderColor: border, opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <Txt size={size === 'sm' ? 14 : 16}>{icon}</Txt> : null}
          <Txt
            size={size === 'sm' ? 13 : 15}
            weight="semi"
            align="center"
            style={{ color: fg, fontFamily: FONTS.semi }}
          >
            {label}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  md: { minHeight: 52, paddingHorizontal: SPACE.lg },
  sm: { minHeight: 38, paddingHorizontal: SPACE.md },
  content: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
});
