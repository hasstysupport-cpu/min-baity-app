import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';
import { matchesArabic } from '../lib/format';
import Icon from './Icon';
import { Txt } from './ui';

// Picker for the seeded Fuwwah areas. Filters with Arabic normalisation so
// "ابو دراز" matches "أبو دراز".
export default function AreaPicker({
  label,
  areas,
  value,
  onChange,
  placeholder = 'اختار المنطقة',
  // A caller that draws its own row (the trip card on the ride screen) passes
  // this and gets the tap handler plus the sheet, without a second trigger.
  renderTrigger,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const insets = useSafeAreaInsets();

  const filtered = useMemo(() => {
    if (!query.trim()) return areas;
    return areas.filter((area) => matchesArabic(area.name, query));
  }, [areas, query]);

  return (
    <View style={renderTrigger ? null : { marginBottom: SPACE.md }}>
      {label && !renderTrigger ? (
        <Txt variant="meta" weight="semi" color={COLORS.muted} style={{ marginBottom: 6 }}>
          {label}
        </Txt>
      ) : null}

      {renderTrigger ? (
        renderTrigger({ open: () => setOpen(true), value, placeholder })
      ) : (
        <Pressable
          onPress={() => setOpen(true)}
          style={styles.trigger}
          accessibilityRole="button"
          accessibilityLabel={label || placeholder}
        >
          <Txt variant="body" color={value ? COLORS.ink : COLORS.faint} numberOfLines={1} style={{ flex: 1 }}>
            {value?.name || placeholder}
          </Txt>
          <Icon name="chevron-down" size={16} color={COLORS.faint} />
        </Pressable>
      )}

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + SPACE.lg }]}>
            <View style={styles.sheetHeader}>
              <Txt variant="heading">{label || 'اختار المنطقة'}</Txt>
              <Pressable onPress={() => setOpen(false)} hitSlop={12} accessibilityRole="button">
                <Txt variant="bodyStrong" color={COLORS.accent}>
                  قفل
                </Txt>
              </Pressable>
            </View>

            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="دوّر على المنطقة"
              placeholderTextColor={COLORS.faint}
              style={styles.search}
            />

            <FlatList
              data={filtered}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 380 }}
              ListEmptyComponent={
                <View style={{ padding: SPACE.lg }}>
                  <Txt variant="meta" color={COLORS.muted} align="center">
                    مفيش منطقة بالاسم ده
                  </Txt>
                </View>
              }
              renderItem={({ item }) => {
                const selected = value?.id === item.id;
                return (
                  <Pressable
                    onPress={() => {
                      onChange(item);
                      setOpen(false);
                      setQuery('');
                    }}
                    style={[styles.row, selected && { backgroundColor: COLORS.accentSoft }]}
                  >
                    {/* The chosen area keeps a tick, not only a tinted row:
                        a tint is easy to miss on a phone held in the sun. */}
                    {selected ? <Icon name="checkmark" size={16} color={COLORS.accent} /> : null}
                    <Txt variant="body" color={COLORS.ink} style={{ flex: 1 }} numberOfLines={1}>
                      {item.name}
                    </Txt>
                    <Txt variant="caption" color={COLORS.muted}>
                      منطقة {item.zone}
                    </Txt>
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  backdrop: { flex: 1, backgroundColor: COLORS.overlaySoft, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.lg,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  search: {
    marginTop: SPACE.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    minHeight: 46,
    paddingHorizontal: SPACE.md,
    fontFamily: FONTS.regular,
    fontSize: 15,
    textAlign: 'right',
    writingDirection: 'rtl',
    color: COLORS.ink,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 48,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.sm,
  },
});
