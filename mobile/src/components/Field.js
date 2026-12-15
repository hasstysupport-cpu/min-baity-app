import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';
import { normalizeDigits } from '../lib/rideUi';
import { Txt } from './ui';

// One field, one shape. The label sits above the box in the muted ink so the
// box itself is the only bright thing in a form, the border lights up while the
// person is typing, and the hint or the error takes the line under the box,
// never both, so a form never jumps by a row when a message appears.
export default function Field({
  label,
  labelAction,
  hint,
  error,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  secureTextEntry = false,
  multiline = false,
  autoCapitalize = 'none',
  maxLength,
  style,
  editable = true,
}) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={[{ marginBottom: SPACE.lg }, style]}>
      {label || labelAction ? (
        <View style={styles.labelRow}>
          {label ? (
            <Txt variant="meta" weight="semi" color={COLORS.muted}>
              {label}
            </Txt>
          ) : null}
          {labelAction}
        </View>
      ) : null}
      <TextInput
        value={value}
        accessibilityLabel={label || placeholder}
        accessibilityHint={error || hint}
        onChangeText={['phone-pad', 'number-pad', 'numeric'].includes(keyboardType)
          ? (text) => onChangeText?.(normalizeDigits(text))
          : onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor={COLORS.faint}
        keyboardType={keyboardType}
        secureTextEntry={secureTextEntry}
        multiline={multiline}
        autoCapitalize={autoCapitalize}
        maxLength={maxLength}
        editable={editable}
        style={[
          styles.input,
          multiline && styles.multiline,
          error ? { borderColor: COLORS.danger } : focused ? { borderColor: COLORS.orange } : null,
          !editable && { backgroundColor: COLORS.bg },
        ]}
      />
      {error ? (
        <Txt variant="caption" color={COLORS.danger} style={{ marginTop: SPACE.xs }}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="meta" color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The label and the one helper that belongs to this field sit on the same
  // line: the label at the reading edge, the helper at the other one.
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACE.xs,
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.md,
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: COLORS.ink,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  multiline: { minHeight: 140, textAlignVertical: 'top' },
});
