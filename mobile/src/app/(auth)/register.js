import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import Button from '../../components/Button';
import Field from '../../components/Field';
import { ErrorNote, Txt } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { COLORS, EGYPT_PHONE, MIN_PASSWORD, SPACE } from '../../lib/constants';

export default function RegisterScreen() {
  const { signUp } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams();
  const asDriver = params.role === 'driver';

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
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
    if (password.length < MIN_PASSWORD) {
      setError('الباسورد لازم 6 حروف أو أكتر');
      return;
    }
    if (password !== confirm) {
      setError('الباسورد مش متطابق');
      return;
    }

    setBusy(true);
    try {
      const result = await signUp(phone.trim(), password, fullName.trim());

      if (result?.session) {
        // A driver account needs two more rows before the app can use it: the
        // driver role on the profile, and a provider row of type driver that the
        // ride policies check. It starts pending until an admin approves it.
        if (asDriver) {
          await supabase.from('profiles').update({ role: 'driver' }).eq('id', result.session.user.id);
          await supabase.from('providers').insert({
            owner_id: result.session.user.id,
            type: 'driver',
            name: fullName.trim(),
            phone: phone.trim(),
            status: 'pending',
            vehicle_type: 'tuktuk',
            base_price: 15,
            is_bot: false,
          });
          // No self-approval. A driver stays pending until an admin reviews the
          // four documents; this used to call approve_my_driver_profile() right
          // after creating the row, which skipped the panel's review entirely.
          router.replace('/driver/account');
          return;
        }
        router.replace('/');
        return;
      }

      setNote('الحساب اتعمل. لو مطلوب تأكيد إيميل، اقفل الخيار من إعدادات Supabase وبعدها سجّل دخول');
    } catch (caught) {
      const message = String(caught?.message || '');
      const low = message.toLowerCase();
      if (low.includes('already')) {
        setError('الرقم ده مسجل قبل كده. سجّل دخول بدل ما تعمل حساب جديد');
      } else if (low.includes('password')) {
        setError('الباسورد ضعيف. خليه 6 حروف أو أكتر');
      } else if (low.includes('fetch') || low.includes('network') || low.includes('نت')) {
        setError('مفيش نت دلوقتي. اتأكد من الاتصال وجرّب تاني');
      } else {
        setError('مش عارفين نعمل الحساب دلوقتي، جرّب تاني');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ padding: SPACE.xl, paddingTop: SPACE.xxl }}>
        <Txt size={26} weight="bold">
          {asDriver ? 'حساب سواق جديد' : 'حساب جديد'}
        </Txt>
        <Txt size={14} color={COLORS.muted} style={{ marginTop: SPACE.xs, marginBottom: SPACE.xl }}>
          {asDriver ? 'سجّل وابعت طلب التفعيل، وبعدها تستقبل المشاوير' : 'رقمك هو حسابك، من غير إيميل'}
        </Txt>

        <Field label="الاسم" value={fullName} onChangeText={setFullName} placeholder="اسمك زي ما تحب" />
        <Field
          label="رقم الموبايل"
          value={phone}
          onChangeText={setPhone}
          placeholder="01xxxxxxxxx"
          keyboardType="phone-pad"
          maxLength={11}
        />
        <Field
          label="الباسورد"
          value={password}
          onChangeText={setPassword}
          placeholder="6 حروف على الأقل"
          secureTextEntry
        />
        <Field
          label="تأكيد الباسورد"
          value={confirm}
          onChangeText={setConfirm}
          placeholder="اكتبه تاني"
          secureTextEntry
        />

        <ErrorNote message={error} />

        {note ? (
          <View style={{ marginTop: SPACE.md }}>
            <Txt size={13} color={COLORS.ok}>
              {note}
            </Txt>
          </View>
        ) : null}

        <Button label="سجّل" onPress={submit} loading={busy} style={{ marginTop: SPACE.md }} />

        <View style={{ marginTop: SPACE.lg, alignItems: 'center' }}>
          <Link href="/login" asChild>
            <Txt size={14} weight="semi" color={COLORS.accent}>
              عندك حساب؟ ادخل
            </Txt>
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
