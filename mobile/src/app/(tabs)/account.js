import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import { Txt } from '../../components/ui';
import { getMyDriverProvider } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { APP, COLORS, RADIUS, SPACE } from '../../lib/constants';
import { LEGAL_URLS } from '../../lib/legal';

const LOGO = require('../../../assets/images/logo.png');

function LinkRow({ icon, label, hint, onPress, tone }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
      <View style={[styles.rowIcon, tone === 'accent' && { backgroundColor: COLORS.accentSoft }]}>
        <Icon name={icon} size={17} color={tone === 'accent' ? COLORS.accent : COLORS.orange} />
      </View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Txt size={14} weight="semi">
          {label}
        </Txt>
        {hint ? (
          <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
            {hint}
          </Txt>
        ) : null}
      </View>
      <Txt size={16} color={COLORS.faint}>
        ‹
      </Txt>
    </Pressable>
  );
}

export default function AccountScreen() {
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

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Image source={LOGO} style={styles.logo} resizeMode="contain" />
        <Pressable
          onPress={openDrawer}
          hitSlop={10}
          style={styles.menu}
          accessibilityLabel="القائمة"
          testID="open-drawer"
        >
          <Icon name="menu" size={20} color={COLORS.ink} />
        </Pressable>
      </View>

      <View style={{ paddingHorizontal: SPACE.lg }}>
        <View style={styles.card}>
          <View style={styles.avatar}>
            <Txt size={22} weight="bold" color={COLORS.orange}>
              {(profile?.full_name || '؟').slice(0, 1)}
            </Txt>
          </View>
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={17} weight="bold">
              {profile?.full_name || 'مستخدم'}
            </Txt>
            <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
              {profile?.phone || user?.email || ''}
            </Txt>
          </View>
        </View>

        <View style={[styles.card, { paddingVertical: SPACE.xs, marginTop: SPACE.md }]}>
          <LinkRow icon="person-outline" label="بياناتي" hint="الاسم ورقم الموبايل" onPress={() => router.push('/profile-edit')} />
          <View style={styles.divider} />
          <LinkRow icon="car-outline" label="مشاويري" hint="كل مشوار وحالته" onPress={() => router.push('/orders')} />
        </View>

        <View style={[styles.card, { paddingVertical: SPACE.xs, marginTop: SPACE.md }]}>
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

        <View style={[styles.card, { paddingVertical: SPACE.xs, marginTop: SPACE.md }]}>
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
        </View>

        <View style={[styles.card, { paddingVertical: SPACE.xs, marginTop: SPACE.md }]}>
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
            onPress={() => router.push('/account/delete?mode=account')}
          />
        </View>

        <Pressable
          onPress={async () => {
            await signOut();
            router.replace('/login');
          }}
          style={styles.signOut}
        >
          <Txt size={14} weight="semi" color={COLORS.danger}>
            تسجيل خروج
          </Txt>
        </Pressable>

        <Txt size={11} color={COLORS.faint} align="center" style={{ marginTop: SPACE.xl }}>
          {APP.name_en} — نسخة تجريبية للمستثمرين
        </Txt>
      </View>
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
    borderRadius: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: { width: 64, height: 44 },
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
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingVertical: SPACE.md,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: 1, backgroundColor: COLORS.line },
  signOut: { marginTop: SPACE.xl, alignItems: 'center' },
});
