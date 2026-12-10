import { StyleSheet, TextInput, View } from 'react-native';

import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';
import { Txt } from './ui';

export default function Field({
  label,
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
  return (
    <View style={[{ marginBottom: SPACE.md }, style]}>
      {label ? (
        <Txt size={13} weight="semi" color={COLORS.muted} style={{ marginBottom: 6 }}>
          {label}
        </Txt>
      ) : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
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
          error ? { borderColor: COLORS.danger } : null,
          !editable && { backgroundColor: COLORS.bg },
        ]}
      />
      {error ? (
        <Txt size={12} color={COLORS.danger} style={{ marginTop: 4 }}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt size={12} color={COLORS.faint} style={{ marginTop: 4 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
  multiline: { minHeight: 96, textAlignVertical: 'top' },
});
