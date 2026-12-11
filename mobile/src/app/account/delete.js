// Two ways out, both of them real deletions on the database rather than a
// screen that only hides rows:
//
//   data    — the personal data and the history go, the account stays usable
//   account — everything goes, including the login, and the phone number is
//             free to register again
//
// A trip in progress blocks both, and the database says so rather than the app
// pretending it worked.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import { deleteMyAccount, deleteMyData } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';

const COPY = {
  data: {
    title: 'حذف بياناتي',
    lead: 'بيمسح بياناتك الشخصية وسجلك، ويفضل حسابك شغال تقدر تستخدمه عادي.',
    goes: [
      'اسمك ورقم موبايلك من البروفايل، وصورتك.',
      'سجل مشاويرك وطلباتك وطلبات الخدمات اللي بعتها.',
      'تقييماتك، وإشعارات الموبايل، وآخر موقع اتسجل ليك.',
      'لو انت سواق: عروضك على المشاوير وسجل موقعك، ورقمك من صفحة السواق.',
    ],
    stays: 'بيفضل: مشاويرك السابقة في صورة من غير اسم ولا رقم ولا ربط بحسابك، لأنها السجل اللي بيتحاكم عليه لو حصل خلاف. وحسابك نفسه بيفضل.',
    confirm: 'أيوه، امسح بياناتي',
  },
  account: {
    title: 'حذف حسابي',
    lead: 'بيمسح كل حاجة: بياناتك وسجلك والحساب نفسه. مش هتقدر تدخل تاني بنفس الرقم إلا لو عملت حساب جديد من الأول.',
    goes: [
      'كل اللي في «حذف بياناتي» وزيادة.',
      'الحساب نفسه، فمش هتقدر تسجل دخول تاني بيه.',
      'لو انت سواق: صفحتك كسواق وكل حاجة متعلقة بيها.',
    ],
    stays: 'بيفضل: مشاويرك السابقة في صورة من غير اسم ولا رقم ولا ربط بحسابك، للسجل بس. ورقم موبايلك بيرجع فاضي، تقدر تعمل بيه حساب جديد وقت ما تحب.',
    confirm: 'أيوه، امسح حسابي خلاص',
  },
};

export default function DeleteScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { mode } = useLocalSearchParams();
  const { signOut } = useAuth();
  const which = mode === 'account' ? 'account' : 'data';
  const copy = COPY[which];

  const [step, setStep] = useState('read');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      if (which === 'account') await deleteMyAccount();
      else await deleteMyData();
      // The account route takes the login with it, so there is nothing left to
      // stay signed in to.
      await signOut();
      router.replace('/login');
    } catch (caught) {
      const message = String(caught?.message || '');
      if (message.includes('active_trip')) {
        setError('انت في مشوار دلوقتي. خلّص المشوار الأول وبعدين ارجع هنا.');
      } else if (message.includes('not signed in')) {
        setError('لازم تكون مسجل دخول.');
      } else if (message.includes('function') || message.includes('does not exist')) {
        setError('الخدمة دي لسه مش مفعّلة على السيرفر. كلّم الدعم.');
      } else {
        setError(message || 'مش عارفين ننفذ الطلب دلوقتي، جرب تاني.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + SPACE.md }]}>
      <View style={styles.head}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityLabel="رجوع">
          <Icon name="chevron-forward" size={20} color={COLORS.ink} />
        </Pressable>
        <Txt variant="title">{copy.title}</Txt>
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + SPACE.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <Txt variant="body" color={COLORS.muted}>
            {copy.lead}
          </Txt>
        </View>

        <View style={styles.card}>
          <Txt variant="bodyStrong">اللي بيتحذف</Txt>
          {copy.goes.map((line) => (
            <View key={line} style={styles.row}>
              <Txt variant="caption" color={COLORS.muted} style={{ flex: 1 }}>
                {line}
              </Txt>
              <Icon name="close-circle-outline" size={15} color={COLORS.danger} />
            </View>
          ))}
        </View>

        <View style={[styles.card, styles.staysCard]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="information-circle-outline" size={16} color={COLORS.warn} />
            <Txt variant="caption" weight="semi" color={COLORS.warn}>
              اللي بيفضل
            </Txt>
          </View>
          <Txt variant="caption" color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
            {copy.stays}
          </Txt>
        </View>

        {error ? <ErrorNote message={error} /> : null}

        {/* The first press only opens the confirm step, so it wears the neutral
            outline. The red appears once, on the button that actually deletes. */}
        {step === 'read' ? (
          <Pressable
            onPress={() => setStep('confirm')}
            style={({ pressed }) => [styles.outline, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Txt variant="button" color={COLORS.ink}>
              متأكد إنك عايز تكمل
            </Txt>
          </Pressable>
        ) : (
          <>
            <View style={[styles.card, styles.confirmCard]}>
              <Txt variant="meta" weight="semi" color={COLORS.danger}>
                الخطوة دي مفيش رجوع فيها. اضغط الزرار الأحمر لو متأكد.
              </Txt>
            </View>
            <Pressable
              onPress={run}
              disabled={busy}
              style={({ pressed }) => [styles.danger, (busy || pressed) && { opacity: 0.85 }]}
              accessibilityRole="button"
            >
              {busy ? (
                <ActivityIndicator color={COLORS.onPrimary} />
              ) : (
                <Txt variant="button" color={COLORS.onPrimary}>
                  {copy.confirm}
                </Txt>
              )}
            </Pressable>
            <Pressable onPress={() => setStep('read')} disabled={busy} style={styles.ghost}>
              <Txt variant="bodyStrong" color={COLORS.ink}>
                لا، رجعني
              </Txt>
            </Pressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.raised,
  },
  body: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.xxl, gap: SPACE.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.md,
    gap: SPACE.sm,
  },
  staysCard: { borderColor: COLORS.warnBorder, backgroundColor: COLORS.warnSoft },
  confirmCard: { borderColor: COLORS.dangerBorder, backgroundColor: COLORS.dangerSoft },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  outline: {
    minHeight: 52,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  danger: {
    minHeight: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghost: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
