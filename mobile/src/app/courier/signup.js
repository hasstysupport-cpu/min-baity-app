// حساب كابتن — the courier signs himself up on his own phone: his name, his
// number, what he rides. No documents here, no approval queue: he is online the
// moment he saves.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import { ErrorNote, Txt } from '../../components/ui';
import { createCourier } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';

const VEHICLES = [
  { key: 'motorcycle', label: 'موتوسيكل' },
  { key: 'tuktuk', label: 'توك توك' },
  { key: 'car', label: 'عربية' },
  { key: 'bicycle', label: 'عجلة' },
];

export default function CourierSignup() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicle, setVehicle] = useState('motorcycle');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    console.log('[courier] signup screen mounted');
  }, []);

  async function save() {
    if (!user?.id) return;
    if (name.trim().length < 2) { setError('اكتب اسمك'); return; }
    setSaving(true);
    setError('');
    try {
      await createCourier({ ownerId: user.id, name: name.trim(), phone: phone.trim() || null, vehicle });
      router.replace('/courier');
    } catch (e) {
      setError(e?.message || 'الحساب ما اتعملش');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: SPACE.md, paddingBottom: insets.bottom + 28 }}
      keyboardShouldPersistTaps="handled"
    >
      <Txt size={19} weight="bold">ابقى كابتن</Txt>
      <Txt size={12} color={COLORS.muted} style={{ marginTop: 6, lineHeight: 19 }}>
        بتستلم الطلبات الجاهزة من المحلات وتوصّلها للعميل. بتاخد توصيلك كاش في إيدك، والفلوس اللي بتخص المحل بتسلّمها له.
      </Txt>

      {error ? <ErrorNote message={error} /> : null}

      <Txt size={11} color={COLORS.muted} style={styles.label}>الاسم</Txt>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="اسمك زي ما العميل يشوفه"
        placeholderTextColor={COLORS.faint}
        style={styles.input}
        textAlign="right"
      />

      <Txt size={11} color={COLORS.muted} style={styles.label}>الموبايل</Txt>
      <TextInput
        value={phone}
        onChangeText={setPhone}
        placeholder="01xxxxxxxxx"
        placeholderTextColor={COLORS.faint}
        keyboardType="phone-pad"
        style={styles.input}
        textAlign="right"
      />

      <Txt size={11} color={COLORS.muted} style={styles.label}>بتروح بإيه</Txt>
      <View style={styles.vehicles}>
        {VEHICLES.map((v) => {
          const on = vehicle === v.key;
          return (
            <Pressable
              key={v.key}
              onPress={() => setVehicle(v.key)}
              style={[styles.vchip, on ? styles.vchipOn : null]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Txt size={12.5} weight="bold" color={on ? COLORS.bg : COLORS.ink}>{v.label}</Txt>
            </Pressable>
          );
        })}
      </View>

      <View style={{ marginTop: 18 }}>
        <Button
          label="افتح الحساب"
          onPress={save}
          loading={saving}
          style={{ backgroundColor: COLORS.orange, borderColor: COLORS.orange }}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  label: { marginTop: 14, marginBottom: 5 },
  input: {
    minHeight: 48,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    color: COLORS.ink,
    paddingHorizontal: 13,
    fontSize: 14,
  },
  vehicles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  vchip: {
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  vchipOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
});
