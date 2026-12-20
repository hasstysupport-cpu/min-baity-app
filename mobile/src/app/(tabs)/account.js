import { useRouter } from 'expo-router';
import { useDialog } from '../../components/DialogProvider';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import { SectionHead, Txt } from '../../components/ui';
import { getMyDriverProvider } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { APP, COLORS, RADIUS, SPACE } from '../../lib/constants';
import { LEGAL_URLS } from '../../lib/legal';

const LOGO = require('../../../assets/images/logo.png');

// One row shape for the whole screen: icon, label, the line under it that says
// what it does, and the chevron. The icon is grey except on the one row that is
// about work, which is the only row in the amber.
function LinkRow({ icon, label, hint, onPress, tone = 'neutral', testID }) {
  const color = tone === 'accent' ? COLORS.orange : tone === 'danger' ? COLORS.danger : COLORS.muted;
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: COLORS.raised }]}
    >
      <View style={[styles.rowIcon, tone === 'accent' && { backgroundColor: COLORS.accentSoft }]}>
        <Icon name={icon} size={17} color={color} />
      </View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Txt variant="bodyStrong" color={tone === 'danger' ? COLORS.danger : COLORS.ink}>
          {label}
        </Txt>
        {hint ? (
          <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
            {hint}
          </Txt>
        ) : null}
      </View>
      <Icon name="chevron-back" size={16} color={COLORS.faint} />
    </Pressable>
  );
}

export default function AccountScreen() {
  const { show: showDialog } = useDialog();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile, signOut } = useAuth();
  const { openDrawer } = useDrawer();
  const [driver, setDriver] = useState(null);

  const loadDriver = useCallback(async () => {
    if (!user?.id) return;
    try {
      const row = await getMyDriverProvider(user.id);
      setDriver(row || null);
    } catch {
      setDriver(null);
    }
  }, [user?.id]);

  useEffect(() => {
    loadDriver();
  }, [loadDriver]);

  const confirmSignOut = () => {
    showDialog({
      title: 'تسجيل خروج',
      body: 'هترجع لشاشة الدخول، وتقدر تدخل تاني بنفس الرقم.',
      confirmLabel: 'خلاص، خرجني',
      cancelLabel: 'لا، خليك',
      tone: 'danger',
      onConfirm: async () => {
        await signOut();
        router.replace('/login');
      },
    });
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Image source={LOGO} style={styles.logo} resizeMode="contain" />
        <Pressable
          onPress={openDrawer}
          hitSlop={10}
          style={styles.menu}
          accessibilityRole="button"
          accessibilityLabel="القائمة"
          testID="open-drawer"
        >
          <Icon name="menu" size={20} color={COLORS.ink} />
        </Pressable>
      </View>

      {/* The page scrolls: with the driver row, the two documents and the two
          delete rows this list is taller than a small phone, and it used to be
          a plain View with the last row cut off. */}
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: SPACE.lg, paddingBottom: insets.bottom + SPACE.xl }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <View style={styles.avatar}>
            <Txt variant="title" color={COLORS.orange}>
              {(profile?.full_name || '؟').slice(0, 1)}
            </Txt>
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt variant="heading">{profile?.full_name || 'مستخدم'}</Txt>
            <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
              {profile?.phone || user?.email || ''}
            </Txt>
          </View>
        </View>

        <SectionHead title="حسابي" style={styles.sectionHead} />
        <View style={[styles.card, styles.list]}>
          <LinkRow
            icon="person-outline"
            label="بياناتي"
            hint="الاسم ورقم الموبايل"
            onPress={() => router.push('/profile-edit')}
          />
          <View style={styles.divider} />
          <LinkRow
            icon="car-outline"
            label="مشاويري"
            hint="كل مشوار وحالته"
            onPress={() => router.push('/orders')}
          />
          <View style={styles.divider} />
          {/* Support used to be reachable only from a ride that is running, so a
              rider with a complaint about a finished trip had nowhere to go. */}
          <LinkRow
            icon="headset-outline"
            label="الدعم والبلاغات"
            hint="قول لنا اللي حصل وهنرجعلك"
            onPress={() => router.push('/support')}
          />
        </View>

        <SectionHead title="الشغل" style={styles.sectionHead} />
        <View style={[styles.card, styles.list]}>
          {driver ? (
            <LinkRow
              icon="flash"
              label="وضع السواق"
              hint={driver.status === 'approved' ? 'شغال، استلم مشاوير' : 'حسابك مستني تفعيل'}
              tone="accent"
              onPress={() => router.push('/driver/account')}
            />
          ) : (
            <LinkRow
              icon="flash"
              label="سجّل كسواق"
              hint="بياناتك وصورك، وبعد المراجعة تستلم مشاوير"
              tone="accent"
              onPress={() => router.push('/driver/register')}
            />
          )}
        </View>

        <SectionHead title="الخصوصية والبيانات" style={styles.sectionHead} />
        <View style={[styles.card, styles.list]}>
          <LinkRow
            icon="shield-checkmark-outline"
            label="سياسة الخصوصية"
            hint="بناخد إيه من بياناتك وليه"
            onPress={() => Linking.openURL(LEGAL_URLS.privacy).catch(() => {})}
          />
          <View style={styles.divider} />
          <LinkRow
            icon="document-text-outline"
            label="شروط الاستخدام"
            hint="إيه اللي متفق عليه بينا"
            onPress={() => Linking.openURL(LEGAL_URLS.terms).catch(() => {})}
          />
          <View style={styles.divider} />
          <LinkRow
            icon="trash-outline"
            label="حذف بياناتي"
            hint="بيمسح بياناتك وسجلك، وحسابك بيفضل شغال"
            onPress={() => router.push('/account/delete?mode=data')}
          />
          <View style={styles.divider} />
          <LinkRow
            icon="person-remove-outline"
            label="حذف حسابي"
            hint="بيمسح كل حاجة، الحساب نفسه كمان"
            tone="danger"
            onPress={() => router.push('/account/delete?mode=account')}
          />
        </View>

        {/* Sign-out is its own row at the end of the list, in the same shape as
            everything else. It was a bare line of red text under the cards,
            which is where nobody looks for the way out. */}
        <View style={[styles.card, styles.list, styles.signOutCard]}>
          <LinkRow icon="log-out-outline" label="تسجيل خروج" tone="danger" onPress={confirmSignOut} />
        </View>

        <Txt variant="caption" color={COLORS.faint} align="center" style={{ marginTop: SPACE.xl }}>
          {APP.name_en} — نسخة تجريبية للمستثمرين
        </Txt>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  menu: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: 64, height: 44 },
  sectionHead: { marginTop: SPACE.xl, marginBottom: SPACE.sm },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  list: { flexDirection: 'column', alignItems: 'stretch', gap: 0, paddingVertical: SPACE.xs },
  signOutCard: { marginTop: SPACE.xl },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 56,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.sm,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: 1, backgroundColor: COLORS.line },
});
