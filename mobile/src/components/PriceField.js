// One price field, used everywhere a person types a number for a ride.
//
// It is deliberately large and labelled: the number a rider or a driver names is
// the one thing on the screen they must not misread, so the field carries its
// own label, the currency, and the current offer beside it instead of being a
// small input with a placeholder.

import { View, TextInput, StyleSheet } from 'react-native';

import { normalizeDigits } from '../lib/rideUi';
import { Txt } from './ui';
import { COLORS, RADIUS, SPACE } from '../lib/constants';

export default function PriceField({
  label = 'سعرك (ج.م)',
  value,
  onChangeText,
  placeholder = '0',
  hint,
  current,
  editable = true,
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Txt variant="bodyStrong">{label}</Txt>
        {current ? (
          <Txt variant="caption" color={COLORS.orange}>
            العرض الحالي {current} ج.م
          </Txt>
        ) : null}
      </View>
      <View style={[styles.field, !editable && { opacity: 0.6 }]}>
        <TextInput
          value={value}
          // The field arrives carrying the other side's number, and a driver who
          // taps it and types used to insert his price into the middle of that
          // number: tapping 15 and typing 18 produced 1185, and the rider then
          // agreed to 1185. Tapping now selects the whole value, so what the
          // driver types is what he gets.
          selectTextOnFocus
          onChangeText={(text) => onChangeText?.(normalizeDigits(text).replace(/[^0-9]/g, '').slice(0, 4))}
          keyboardType="number-pad"
          placeholder={placeholder}
          placeholderTextColor={COLORS.faint}
          editable={editable}
          style={styles.input}
          accessibilityLabel={label}
        />
        <Txt variant="bodyStrong" color={COLORS.muted} style={styles.currency}>
          ج.م
        </Txt>
      </View>
      {hint ? (
        <Txt variant="meta" color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: SPACE.sm,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
  },
  input: {
    flex: 1,
    color: COLORS.ink,
    fontSize: 26,
    fontWeight: '700',
    paddingVertical: SPACE.sm,
    textAlign: 'center',
  },
  currency: { fontSize: 15 },
});
