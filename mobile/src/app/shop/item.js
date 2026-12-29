// صنف واحد — the dish as the shop writes it: a photo, a name, a price, and
// whether it is on sale right now. Saving writes to the same listing row the
// customer's menu reads, so what he types is what they see.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

import Button from '../../components/Button';
import Photo from '../../components/Photo';
import { ErrorNote, Txt } from '../../components/ui';
import { deleteListing, getMyShopProvider, getProviderListings, upsertListing, uploadImage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';

export default function ShopItem() {
  const { id } = useLocalSearchParams();
  const { user } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [provider, setProvider] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // `listings.kind` is NOT NULL in his project and it is checked against a list
  // of its own: the project accepts «meal» and «product» and refuses the rest
  // (asked it directly, 29 Dec). The editor never sent the column at all, so
  // saving a dish was refused and the shop was told his data was wrong. A dish
  // is a meal; an existing row keeps whatever kind it already has.
  const [form, setForm] = useState({ title: '', price: '', description: '', image_url: '', available: true, kind: 'meal' });

  const load = useCallback(async () => {
    if (!user?.id) return;
    try {
      const shop = await getMyShopProvider(user.id);
      setProvider(shop);
      if (id && shop?.id) {
        const rows = (await getProviderListings(shop.id)) || [];
        const row = rows.find((r) => String(r.id) === String(id));
        if (row) {
          setForm({
            title: row.title || '',
            price: row.price != null ? String(row.price) : '',
            description: row.description || '',
            image_url: row.image_url || '',
            available: row.available !== false,
            kind: row.kind || 'meal',
          });
        }
      }
    } catch (e) {
      setError(e?.message || 'مش قادرين نفتح الصنف');
    } finally {
      setLoading(false);
    }
  }, [id, user?.id]);

  useEffect(() => { load(); }, [load]);

  async function pickPhoto() {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (res.canceled || !res.assets?.[0]?.uri) return;
      setSaving(true);
      const url = await uploadImage(user.id, res.assets[0].uri, 'listings');
      if (url) setForm((f) => ({ ...f, image_url: url }));
    } catch (e) {
      setError(e?.message || 'الصورة ما اترفعتش');
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (!provider?.id) return;
    if (!form.title.trim()) { setError('الصنف محتاج اسم'); return; }
    setSaving(true);
    setError('');
    try {
      const payload = {
        provider_id: provider.id,
        title: form.title.trim(),
        price: Number(form.price) || 0,
        description: form.description.trim(),
        image_url: form.image_url || null,
        available: form.available,
        kind: form.kind || 'meal',
      };
      if (id) payload.id = id;
      await upsertListing(payload);
      router.back();
    } catch (e) {
      setError(e?.message || 'الصنف ما اتحفظش');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!id) return;
    setSaving(true);
    try {
      await deleteListing(id);
      router.back();
    } catch (e) {
      setError(e?.message || 'الصنف ما اتمسحش');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.orange} /></View>;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ padding: SPACE.md, paddingBottom: insets.bottom + 28 }}
      keyboardShouldPersistTaps="handled"
    >
      <Txt size={18} weight="bold">{id ? 'تعديل صنف' : 'صنف جديد'}</Txt>
      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      <Pressable onPress={pickPhoto} style={styles.photo} accessibilityRole="button" accessibilityLabel="صورة الصنف">
        <Photo uri={form.image_url} style={styles.photoImg} icon="bowl" iconSize={30} />
        <View style={styles.chg}><Txt size={11} color={COLORS.ink}>{form.image_url ? 'غيّر الصورة' : 'حط صورة'}</Txt></View>
      </Pressable>

      <Txt size={11} color={COLORS.muted} style={styles.label}>اسم الصنف</Txt>
      <TextInput
        value={form.title}
        onChangeText={(t) => setForm((f) => ({ ...f, title: t }))}
        placeholder="ساندوتش فلافل"
        placeholderTextColor={COLORS.faint}
        style={styles.input}
        textAlign="right"
      />

      <Txt size={11} color={COLORS.muted} style={styles.label}>السعر</Txt>
      <TextInput
        value={form.price}
        onChangeText={(t) => setForm((f) => ({ ...f, price: t.replace(/[^\d.]/g, '') }))}
        placeholder="25"
        placeholderTextColor={COLORS.faint}
        keyboardType="decimal-pad"
        style={[styles.input, { color: COLORS.orange, fontWeight: '800' }]}
        textAlign="right"
      />

      <Txt size={11} color={COLORS.muted} style={styles.label}>وصف قصير (اختياري)</Txt>
      <TextInput
        value={form.description}
        onChangeText={(t) => setForm((f) => ({ ...f, description: t }))}
        placeholder="3 إضافات"
        placeholderTextColor={COLORS.faint}
        style={styles.input}
        textAlign="right"
      />

      <Pressable
        onPress={() => setForm((f) => ({ ...f, available: !f.available }))}
        style={styles.toggleRow}
        accessibilityRole="switch"
        accessibilityState={{ checked: form.available }}
      >
        <View style={{ flex: 1 }}>
          <Txt size={13} weight="bold">متاح للطلب</Txt>
          <Txt size={11} color={COLORS.muted} style={{ marginTop: 3 }}>
            لو قفلته، الصنف بيفضل في المنيو ومحدش يقدر يطلبه
          </Txt>
        </View>
        <View style={[styles.switch, form.available ? null : styles.switchOff]}>
          <View style={styles.knob} />
        </View>
      </Pressable>

      <View style={{ marginTop: 16 }}>
        <Button label="احفظ الصنف" onPress={save} loading={saving} style={{ backgroundColor: COLORS.orange, borderColor: COLORS.orange }} />
      </View>
      {id ? (
        <Pressable onPress={remove} style={{ marginTop: 12, alignItems: 'center' }} accessibilityRole="button">
          <Txt size={12} color={COLORS.danger}>امسح الصنف</Txt>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' },
  photo: { marginTop: 12, borderRadius: RADIUS.lg, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.line },
  photoImg: { width: '100%', height: 170, backgroundColor: COLORS.card },
  chg: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(10,10,12,0.78)',
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  label: { marginTop: 12, marginBottom: 5 },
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
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    padding: 13,
  },
  switch: { width: 44, height: 26, borderRadius: 999, backgroundColor: COLORS.orange, padding: 3, alignItems: 'flex-end' },
  switchOff: { backgroundColor: COLORS.raised, alignItems: 'flex-start' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#0A0A0C' },
});
