import { useRouter } from 'expo-router';
import { useState } from 'react';

import Button from '../components/Button';
import Field from '../components/Field';
import Screen from '../components/Screen';
import { Card, ErrorNote, Txt } from '../components/ui';
import { useAuth } from '../lib/auth';
import { COLORS, EGYPT_PHONE, SPACE } from '../lib/constants';
import { supabase } from '../lib/supabase';

export default function ProfileEditScreen() {
  const router = useRouter();
  const { user, profile, refreshProfile } = useAuth();

  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setError('');
    setNote('');

    if (fullName.trim().length < 3) {
      setError('اكتب اسمك بالكامل');
      return;
    }
    if (!EGYPT_PHONE.test(phone.trim())) {
      setError('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    setBusy(true);
    try {
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ full_name: fullName.trim(), phone: phone.trim() })
        .eq('id', user.id);

      if (updateError) throw updateError;

      await refreshProfile();
      setNote('اتحفظ');
      router.back();
    } catch (caught) {
      if (String(caught?.message || '').includes('duplicate')) {
        setError('الرقم ده مستخدم في حساب تاني');
      } else {
        setError(caught.message || 'مش عارفين نحفظ');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="بياناتي"
      subtitle="الاسم ده اللي السواق يشوفه"
      back
      footer={<Button label="احفظ" size="lg" onPress={save} loading={busy} />}
    >
      <Card>
        <Field label="الاسم" value={fullName} onChangeText={setFullName} placeholder="اسمك" />
        <Field
          label="رقم الموبايل"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          maxLength={11}
        />
        <Txt variant="caption" color={COLORS.faint}>
          رقم الدخول مش بيتغير من هنا. لو محتاج تغيّره كلّم الدعم.
        </Txt>
      </Card>

      <ErrorNote message={error} />

      {note ? (
        <Txt variant="meta" color={COLORS.ok} style={{ marginTop: SPACE.md }}>
          {note}
        </Txt>
      ) : null}
    </Screen>
  );
}
