// حساب المحل — the shop opens its own account on its own phone: its name, its
// number, what it cooks. Same shape as the courier's sign-up, amber because it
// is the orders side. No approval queue here: he saves and the shop screen has
// something real to work with.
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import { ErrorNote, Txt } from '../../components/ui';
import { createProviderApplication } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';

const KINDS = [
  { key: 'home', label: 'أكل بيتي' },
  { key: 'koshary', label: 'كشري' },
  { key: 'grill', label: 'مشويات' },
  { key: 'feteer', label: 'فطير' },
  { key: 'sweets', label: 'حلويات' },
  { key: 'juice', label: 'عصائر' },
];

export default function ShopSignup() {
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [kind, setKind] = useState('home');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!user?.id) return;
    if (name.trim().length < 2) { setError('اكتب اسم المحل'); return; }
    setSaving(true);
    setError('');
    try {
      await createProviderApplication({
        ownerId: user.id,
        type: 'restaurant',
        name: name.trim(),
        bio: (KINDS.find((k) => k.key === kind) || KINDS[0]).label,
        phone: phone.trim() || null,
      });
      router.replace('/shop');
    } catch (e) {
      setError(e?.message || 'المحل ما اتفتحش');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: SPACE.md, paddingTop: insets.top + SPACE.md, paddingBottom: insets.bottom + 28 }}
      keyboardShouldPersistTaps="handled"
    >
      <Txt size={19} weight="bold">افتح حساب محل</Txt>
      <Txt size={12} color={COLORS.muted} style={{ marginTop: 6, lineHeight: 19 }}>
        الطلبات اللي جاية من العملاء هتوصل هنا. الفلوس كاش في إيدك عند التسليم، والتوصيل للكابتن.
      </Txt>

      {error ? <ErrorNote message={error} /> : null}

      <Txt size={11} color={COLORS.muted} style={styles.label}>اسم المحل</Txt>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="اسم المحل زي ما العميل يشوفه"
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

      <Txt size={11} color={COLORS.muted} style={styles.label}>بتعمل إيه</Txt>
      <View style={styles.kinds}>
        {KINDS.map((k) => {
          const on = kind === k.key;
          return (
            <Pressable
              key={k.key}
              onPress={() => setKind(k.key)}
              style={[styles.kchip, on ? styles.kchipOn : null]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Txt size={12.5} weight="bold" color={on ? COLORS.bg : COLORS.ink}>{k.label}</Txt>
            </Pressable>
          );
        })}
      </View>

      <View style={{ marginTop: 18 }}>
        <Button
          label="افتح المحل"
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
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kchip: {
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  kchipOn: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
});
