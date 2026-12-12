import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import Button from '../../components/Button';
import Field from '../../components/Field';
import { ErrorNote, Txt } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { APP, COLORS, EGYPT_PHONE, MIN_PASSWORD, RADIUS, SPACE } from '../../lib/constants';
import { isConfigured } from '../../lib/supabase';

// His Flash lockup, on the black it was drawn on. No plate, no tint.
const LOGO = require('../../../assets/images/logo.png');

const ROLES = [
  { key: 'customer', label: 'عميل', hint: 'اطلب مشوار' },
  { key: 'driver', label: 'سواق', hint: 'استلم مشاوير' },
];

export default function LoginScreen() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [role, setRole] = useState('customer');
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
      // The account's own role decides the screen; this only points the way in.
      router.replace(role === 'driver' ? '/driver' : '/');
    } catch (caught) {
      const message = String(caught?.message || '');
      if (message.toLowerCase().includes('invalid login')) {
        setError('الرقم أو الباسورد غلط. لو لسه مسجلتش، اعمل حساب جديد');
      } else if (message.toLowerCase().includes('not confirmed')) {
        setError('الحساب محتاج تأكيد. اقفل تأكيد الإيميل من إعدادات Supabase');
      } else {
        setError(
          message.toLowerCase().includes('fetch')
            ? 'مفيش نت دلوقتي. اتأكد من الاتصال وجرّب تاني'
            : 'مش عارفين ندخلك دلوقتي، جرّب تاني',
        );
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
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.brand}>
            <Image source={LOGO} style={styles.logo} resizeMode="contain" />
            <Txt variant="body" align="center" color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
              {APP.tagline_ar}
            </Txt>
          </View>

          <View style={styles.card}>
            {!isConfigured ? (
              <View style={{ marginBottom: SPACE.md }}>
                <ErrorNote message="محتاجين إعدادات Supabase. انسخ mobile/.env.example لـ mobile/.env وحط المفاتيح، وبعدها شغّل npx expo start --clear" />
              </View>
            ) : null}

            <Txt variant="meta" color={COLORS.muted} style={{ marginBottom: SPACE.sm }}>
              داخل كإيه؟
            </Txt>

            {/* Two choices, one selected. The selected one is a lit surface, not
                a filled red block: the red is spent on «دخول» alone, so the
                screen has one obvious thing to press. */}
            <View style={styles.roles}>
              {ROLES.map((item) => {
                const active = role === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setRole(item.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    style={[styles.role, active && styles.roleActive]}
                  >
                    <Txt variant="bodyStrong" color={active ? COLORS.ink : COLORS.muted}>
                      {item.label}
                    </Txt>
                    <Txt variant="caption" color={active ? COLORS.orange : COLORS.faint}>
                      {item.hint}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>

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
              labelAction={
                <Link href="/forgot" asChild>
                  <Pressable hitSlop={10} accessibilityRole="link">
                    <Txt variant="micro" color={COLORS.orange}>
                      نسيت الباسورد؟
                    </Txt>
                  </Pressable>
                </Link>
              }
              value={password}
              onChangeText={setPassword}
              placeholder="••••••"
              secureTextEntry
            />

            <ErrorNote message={error} />

            <Button
              label="دخول"
              size="lg"
              onPress={submit}
              loading={busy}
              disabled={!isConfigured}
            />

            <View style={styles.secondary}>
              <Link href={`/register?role=${role}`} asChild>
                <Pressable hitSlop={8} accessibilityRole="link">
                  <Txt variant="bodyStrong" color={COLORS.orange}>
                    معندكش حساب؟ سجّل
                  </Txt>
                </Pressable>
              </Link>
            </View>
          </View>

          <Txt variant="caption" color={COLORS.faint} align="center" style={{ marginTop: SPACE.xl }}>
            {APP.name_en} — نسخة تجريبية للمستثمرين
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: COLORS.bg },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingTop: SPACE.xl,
    paddingBottom: SPACE.xl,
  },
  brand: { alignItems: 'center', paddingHorizontal: SPACE.xl },
  logo: { width: 200, height: 112 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.lg,
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.lg,
  },
  roles: { flexDirection: 'row', gap: SPACE.sm, marginBottom: SPACE.lg },
  role: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.bg,
    gap: 2,
  },
  roleActive: {
    backgroundColor: COLORS.raised,
    borderColor: COLORS.orange,
  },
  secondary: { marginTop: SPACE.lg, alignItems: 'center' },
});
