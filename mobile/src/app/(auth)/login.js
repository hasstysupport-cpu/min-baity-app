import { Link } from 'expo-router';
import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import Button from '../../components/Button';
import Field from '../../components/Field';
import { ErrorNote, Txt } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { APP, COLORS, EGYPT_PHONE, MIN_PASSWORD, RADIUS, SPACE } from '../../lib/constants';
import { isConfigured } from '../../lib/supabase';

// His street illustration, cut out of the checkerboard plate and bundled, so the
// first screen works with no connection.
const SCENE = require('../../../assets/images/login-scene.png');
// His own logo, background removed, bundled at 480px so it stays small.
const LOGO = require('../../../assets/images/logo.png');

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');

    if (!EGYPT_PHONE.test(phone.trim())) {
      setError('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError('الباسورد لازم 6 حروف أو أكتر');
      return;
    }

    setBusy(true);
    try {
      await signIn(phone.trim(), password);
    } catch (caught) {
      const message = String(caught?.message || '');
      if (message.toLowerCase().includes('invalid login')) {
        setError('الرقم أو الباسورد غلط. لو لسه مسجلتش، اعمل حساب جديد');
      } else if (message.toLowerCase().includes('not confirmed')) {
        setError('الحساب محتاج تأكيد. اقفل تأكيد الإيميل من إعدادات Supabase');
      } else {
        setError(message || 'مش عارفين ندخلك دلوقتي، جرّب تاني');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.bg}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* keyboardShouldPersistTaps: without it the first tap on دخول only closes
            the keyboard, so the button looks dead on the very first screen anyone
            sees. keyboardDismissMode lets a drag put the keyboard away. */}
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.brand}>
            <Image source={LOGO} style={{ width: 150, height: 154 }} resizeMode="contain" />
            <Txt size={15} align="center" color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
              {APP.tagline_ar}
            </Txt>
          </View>

          {/* His street scene, full bleed, sitting on the road the card rests on. */}
          <Image source={SCENE} style={styles.scene} resizeMode="contain" />

          <View style={styles.card}>
            {!isConfigured ? (
              <View style={{ marginBottom: SPACE.md }}>
                <ErrorNote message="محتاجين إعدادات Supabase. انسخ mobile/.env.example لـ mobile/.env وحط المفاتيح، وبعدها شغّل npx expo start --clear" />
              </View>
            ) : null}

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
              placeholder="••••••"
              secureTextEntry
            />

            <ErrorNote message={error} />

            <Button
              label="دخول"
              onPress={submit}
              loading={busy}
              disabled={!isConfigured}
              style={{ marginTop: SPACE.sm }}
            />

            <View style={{ marginTop: SPACE.lg, alignItems: 'center', gap: SPACE.md }}>
              <Link href="/register" asChild>
                <Txt size={14} weight="semi" color={COLORS.accent}>
                  معندكش حساب؟ سجّل
                </Txt>
              </Link>
              <Link href="/forgot" asChild>
                <Txt size={13} color={COLORS.muted}>
                  نسيت الباسورد؟
                </Txt>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: COLORS.bg },
  scroll: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingTop: SPACE.xxl,
    paddingBottom: SPACE.xxl,
  },
  brand: { alignItems: 'center', paddingHorizontal: SPACE.xl },
  scene: { width: '100%', aspectRatio: 840 / 430, marginTop: SPACE.lg },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACE.lg,
    marginHorizontal: SPACE.xl,
    marginTop: -SPACE.md,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
