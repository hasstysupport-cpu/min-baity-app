import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import AreaPicker from '../../components/AreaPicker';
import Button from '../../components/Button';
import Field from '../../components/Field';
import Screen from '../../components/Screen';
import { Card, Divider, ErrorNote, Loading, Row, Stars, Txt } from '../../components/ui';
import { createServiceRequest, getAreas, getProvider } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';

export default function ServiceScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useAuth();

  const [data, setData] = useState(null);
  const [areas, setAreas] = useState([]);
  const [area, setArea] = useState(null);
  const [description, setDescription] = useState('');
  const [preferredTime, setPreferredTime] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;

    Promise.all([getProvider(id), getAreas()])
      .then(([providerData, areaRows]) => {
        if (!alive) return;
        setData(providerData);
        setAreas(areaRows || []);
        if (areaRows?.length > 0) setArea(areaRows[0]);
      })
      .catch((caught) => alive && setError(caught.message || 'مش عارفين نفتح الصفحة'))
      .finally(() => alive && setLoading(false));

    return () => {
      alive = false;
    };
  }, [id]);

  const submit = async () => {
    setError('');

    if (!user?.id) {
      setError('لازم تسجل دخول الأول');
      return;
    }
    if (description.trim().length < 10) {
      setError('اكتب تفاصيل أكتر علشان المقدم يعرف يجهز');
      return;
    }
    if (!area) {
      setError('اختار المنطقة');
      return;
    }

    setBusy(true);
    try {
      await createServiceRequest({
        customerId: user.id,
        providerId: id,
        kind: data.provider.type === 'teacher' ? 'lesson' : 'service',
        description: description.trim(),
        preferredTime: preferredTime.trim() || null,
        areaId: area.id,
      });
      router.replace('/requests');
    } catch (caught) {
      setError(caught.message || 'مش عارفين نبعت الطلب');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Screen title="بنجهّز الصفحة" back>
        <Loading />
      </Screen>
    );
  }

  if (error && !data) {
    return (
      <Screen title="الخدمة" back>
        <ErrorNote message={error} />
      </Screen>
    );
  }

  const { provider } = data;
  const isTeacher = provider.type === 'teacher';

  return (
    <Screen
      title={provider.name}
      subtitle={isTeacher ? 'حجز حصة' : 'طلب خدمة'}
      back
      footer={<Button label={isTeacher ? 'ابعت طلب الحصة' : 'ابعت الطلب'} onPress={submit} loading={busy} />}
    >
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Stars value={provider.rating} count={provider.rating_count} size={14} />
          {Number(provider.base_price) > 0 ? (
            <Txt size={13} color={COLORS.muted}>
              يبدأ من {money(provider.base_price)}
            </Txt>
          ) : null}
        </Row>

        {provider.bio ? (
          <Txt size={14} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
            {provider.bio}
          </Txt>
        ) : null}

        <Divider />

        <Txt size={13} color={COLORS.muted}>
          بيشتغل في: {provider.areas?.name || 'فوه'}
        </Txt>
        {provider.subjects?.length ? (
          <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
            {provider.subjects.join(' · ')}
            {provider.stages?.length ? ` — ${provider.stages.join(' · ')}` : ''}
          </Txt>
        ) : null}
      </Card>

      <View style={{ marginTop: SPACE.lg }}>
        <Field
          label={isTeacher ? 'المادة والمستوى' : 'المشكلة أو الشغل المطلوب'}
          value={description}
          onChangeText={setDescription}
          placeholder={
            isTeacher
              ? 'مثال: رياضيات تانية ثانوي، محتاج مراجعة على التفاضل'
              : 'مثال: حنفية الحمام بتنقط ومحتاج تغيير الخلاط'
          }
          multiline
        />

        <Field
          label="ميعاد مناسب"
          value={preferredTime}
          onChangeText={setPreferredTime}
          placeholder="مثال: بكرة بعد العصر"
        />

        <AreaPicker label="المنطقة" areas={areas} value={area} onChange={setArea} />

        <ErrorNote message={error} />
      </View>
    </Screen>
  );
}
