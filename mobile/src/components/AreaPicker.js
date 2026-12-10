import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';
import { matchesArabic } from '../lib/format';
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
        <Txt size={13} weight="semi" color={COLORS.muted} style={{ marginBottom: 6 }}>
          {label}
        </Txt>
      ) : null}

      {renderTrigger ? (
        renderTrigger({ open: () => setOpen(true), value, placeholder })
      ) : (
        <Pressable onPress={() => setOpen(true)} style={styles.trigger}>
          <Txt size={15} color={value ? COLORS.ink : COLORS.faint} numberOfLines={1} style={{ flex: 1 }}>
            {value?.name || placeholder}
          </Txt>
          <Txt size={16} color={COLORS.faint}>
            ▾
          </Txt>
        </Pressable>
      )}

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + SPACE.lg }]}>
            <View style={styles.sheetHeader}>
              <Txt size={17} weight="bold">
                {label || 'اختار المنطقة'}
              </Txt>
              <Pressable onPress={() => setOpen(false)} hitSlop={12}>
                <Txt size={15} color={COLORS.accent} weight="semi">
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
                  <Txt size={13} color={COLORS.muted} align="center">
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
                    <Txt size={15} weight={selected ? 'semi' : 'regular'} style={{ flex: 1 }}>
                      {item.name}
                    </Txt>
                    <Txt size={12} color={COLORS.muted}>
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
  backdrop: { flex: 1, backgroundColor: 'rgba(20,20,20,0.35)', justifyContent: 'flex-end' },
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
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.sm,
  },
});
