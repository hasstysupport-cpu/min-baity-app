import { StyleSheet, View } from 'react-native';

import { COLORS, ORDER_STEPS, SPACE } from '../lib/constants';
import { Txt } from './ui';

// Horizontal progress rail for an order. `status` is one of the order statuses.
export default function Steps({ status }) {
  if (status === 'cancelled') {
    return (
      <View style={styles.cancelled}>
        <Txt size={13} color={COLORS.danger} weight="semi">
          الطلب اتلغى
        </Txt>
      </View>
    );
  }

  const activeIndex = Math.max(
    0,
    ORDER_STEPS.findIndex((step) => step.status === status),
  );

  return (
    <View>
      <View style={styles.rail}>
        {ORDER_STEPS.map((step, index) => {
          const done = index <= activeIndex;
          return (
            <View key={step.status} style={styles.segment}>
              <View style={[styles.dot, done && styles.dotDone]}>
                <Txt size={11} color={done ? COLORS.onPrimary : COLORS.faint} weight="semi">
                  {index + 1}
                </Txt>
              </View>
              {index < ORDER_STEPS.length - 1 ? (
                <View style={[styles.line, index < activeIndex && styles.lineDone]} />
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={styles.labels}>
        {ORDER_STEPS.map((step, index) => (
          <Txt
            key={step.status}
            size={11}
            align="center"
            color={index <= activeIndex ? COLORS.ink : COLORS.faint}
            weight={index === activeIndex ? 'semi' : 'regular'}
            style={{ flex: 1 }}
          >
            {step.label}
          </Txt>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { flexDirection: 'row', alignItems: 'center' },
  segment: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotDone: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  line: { flex: 1, height: 2, backgroundColor: COLORS.line, marginHorizontal: 4 },
  lineDone: { backgroundColor: COLORS.accent },
  labels: { flexDirection: 'row', marginTop: SPACE.sm },
  cancelled: { paddingVertical: SPACE.sm },
});
