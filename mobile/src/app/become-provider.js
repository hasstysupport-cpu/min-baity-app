import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import AreaPicker from '../components/AreaPicker';
import Button from '../components/Button';
import Field from '../components/Field';
import Screen from '../components/Screen';
import { Card, ErrorNote, Row, Txt } from '../components/ui';
import { createProviderApplication, getAreas, getCategories } from '../lib/api';
import { useAuth } from '../lib/auth';
import { COLORS, RADIUS, SPACE } from '../lib/constants';

const TYPES = [
  { key: 'shop', label: 'محل', categoryKind: 'shop' },
  { key: 'restaurant', label: 'مطعم', categoryKind: 'restaurant' },
  { key: 'craftsman', label: 'حرفي', categoryKind: 'craft' },
  { key: 'teacher', label: 'مدرس', categoryKind: 'subject' },
];

export default function BecomeProviderScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [type, setType] = useState('shop');
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [phone, setPhone] = useState('');
  const [areas, setAreas] = useState([]);
  const [area, setArea] = useState(null);
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAreas()
      .then((rows) => {
        setAreas(rows || []);
        if (rows?.length > 0) setArea(rows[0]);
      })
      .catch(() => setAreas([]));
  }, []);

  useEffect(() => {
    const selected = TYPES.find((item) => item.key === type);
    getCategories(selected?.categoryKind || 'shop')
      .then((rows) => {
        setCategories(rows || []);
        setCategoryId(rows?.[0]?.id || '');
      })
      .catch(() => setCategories([]));
  }, [type]);

  const submit = async () => {
    setError('');
    setNote('');

    if (!user?.id) {
      setError('لازم تسجل دخول الأول');
      return;
    }
    if (name.trim().length < 3) {
      setError('اكتب اسم المكان أو اسمك كمقدم خدمة');
      return;
    }
    if (!area) {
      setError('اختار المنطقة');
      return;
    }

    setBusy(true);
    try {
      await createProviderApplication({
        ownerId: user.id,
        type,
        name: name.trim(),
        bio: bio.trim() || null,
        phone: phone.trim() || null,
        areaId: area.id,
        categoryId: categoryId || null,
      });

      setNote('وصلنا طلبك. الإدارة بتراجع الطلبات وبتوافق في خلال يوم.');
      setTimeout(() => router.replace('/panel'), 1200);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نبعت الطلب');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="سجّل كمقدم خدمة"
      subtitle="محل، مطعم، حرفي، مدرس، أو سواق"
      back
      footer={<Button label="ابعت الطلب" onPress={submit} loading={busy} />}
    >
      <Txt size={13} weight="semi" color={COLORS.muted} style={{ marginBottom: SPACE.sm }}>
        نوع النشاط
      </Txt>

      <Row style={{ gap: SPACE.sm, flexWrap: 'wrap', marginBottom: SPACE.lg }}>
        {TYPES.map((item) => {
          const active = type === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => setType(item.key)}
              style={{
                paddingHorizontal: SPACE.lg,
                paddingVertical: SPACE.sm,
                borderRadius: RADIUS.pill,
                backgroundColor: active ? COLORS.accent : COLORS.card,
                borderWidth: 1,
                borderColor: active ? COLORS.accent : COLORS.line,
              }}
            >
              <Txt size={13} weight="semi" color={active ? '#FFFFFF' : COLORS.ink}>
                {item.label}
              </Txt>
            </Pressable>
          );
        })}
      </Row>

      <Field label="الاسم" value={name} onChangeText={setName} placeholder="اسم المكان أو اسمك" />
      <Field
        label="نبذة"
        value={bio}
        onChangeText={setBio}
        placeholder="اكتب حاجة قصيرة عن شغلك"
        multiline
      />
      <Field
        label="رقم للتواصل"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        placeholder="01xxxxxxxxx"
        maxLength={11}
      />

      <AreaPicker label="المنطقة" areas={areas} value={area} onChange={setArea} />

      {categories.length > 0 ? (
        <>
          <Txt size={13} weight="semi" color={COLORS.muted} style={{ marginBottom: SPACE.sm }}>
            التصنيف
          </Txt>
          <Row style={{ gap: SPACE.sm, flexWrap: 'wrap', marginBottom: SPACE.md }}>
            {categories.map((category) => {
              const active = categoryId === category.id;
              return (
                <Pressable
                  key={category.id}
                  onPress={() => setCategoryId(category.id)}
                  style={{
                    paddingHorizontal: SPACE.md,
                    paddingVertical: 6,
                    borderRadius: RADIUS.pill,
                    backgroundColor: active ? COLORS.accentSoft : COLORS.card,
                    borderWidth: 1,
                    borderColor: active ? COLORS.accent : COLORS.line,
                  }}
                >
                  <Txt size={12} weight="semi" color={active ? COLORS.accent : COLORS.muted}>
                    {category.name}
                  </Txt>
                </Pressable>
              );
            })}
          </Row>
        </>
      ) : null}

      <Card>
        <Txt size={13} color={COLORS.muted}>
          كل طلب جديد بيبدأ «قيد المراجعة». الإدارة هي اللي بتوافق عليه، وبعدها تقدر تضيف منتجاتك
          وتستقبل طلبات.
        </Txt>
      </Card>

      <View style={{ marginTop: SPACE.md }}>
        <ErrorNote message={error} />
      </View>

      {note ? (
        <Txt size={13} color={COLORS.ok} style={{ marginTop: SPACE.md }}>
          {note}
        </Txt>
      ) : null}
    </Screen>
  );
}
