// The side drawer: everything that is not a tab. It slides in from the edge and
// closes on the way out, and it carries the profile, the trips, the driver mode,
// the two documents and sign-out.
//
// Same shape as the orders app's drawer, so the two apps open the same way and
// the same things are in the same order.

import { useRouter } from 'expo-router';
import { useDialog } from './DialogProvider';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getMyDriverProvider } from '../lib/api';
import { useAuth } from '../lib/auth';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { LEGAL_URLS } from '../lib/legal';
import Icon from './Icon';
import { Txt } from './ui';

// One row shape for every entry: icon, label, an optional second line, and the
// chevron that says the row opens something.
function DrawerItem({ icon, label, hint, onPress, tone = 'neutral', testID }) {
  const color = tone === 'accent' ? COLORS.orange : tone === 'danger' ? COLORS.danger : COLORS.muted;
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.item, pressed && { backgroundColor: COLORS.card }]}
    >
      <Icon name={icon} size={18} color={color} />
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Txt variant="bodyStrong" color={tone === 'danger' ? COLORS.danger : COLORS.ink}>
          {label}
        </Txt>
        {hint ? (
          <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={1}>
            {hint}
          </Txt>
        ) : null}
      </View>
      <Icon name="chevron-back" size={16} color={COLORS.faint} />
    </Pressable>
  );
}

export default function AppDrawer({ open, onClose, items: givenItems }) {
  const { show: showDialog } = useDialog();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile, signOut } = useAuth();
  const [driver, setDriver] = useState(null);

  // Which driver entry to show: the dashboard for an approved driver, the
  // sign-up for everyone else. Read when the drawer opens, so a driver who has
  // just been approved does not have to restart the app.
  useEffect(() => {
    let alive = true;
    if (!open || !user?.id) return () => { alive = false; };
    getMyDriverProvider(user.id)
      .then((row) => {
        if (alive) setDriver(row || null);
      })
      .catch(() => {
        if (alive) setDriver(null);
      });
    return () => {
      alive = false;
    };
  }, [open, user?.id]);

  // The back key has to close the drawer and stop there. Without this the
  // navigator underneath also handled it, so closing the drawer with back moved
  // the app to whichever tab it had been on before — which is exactly what the
  // device walk caught.
  useEffect(() => {
    if (!open) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [open, onClose]);

  // The modal used to fade in; keep that, drawn here instead.
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!open) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [open, fade]);

  const go = useCallback(
    (path) => {
      onClose();
      router.push(path);
    },
    [onClose, router],
  );

  const items =
    givenItems ||
    [
      { label: 'تعديل بياناتي', icon: 'person-outline', path: '/profile-edit' },
      { label: 'مشاويري', icon: 'car-outline', path: '/orders' },
      driver
        ? {
            label: 'حساب السواق',
            icon: 'flash',
            path: '/driver/account',
            hint: driver.status === 'approved' ? 'شغال، استلم مشاوير' : 'حسابك مستني تفعيل',
          }
        : { label: 'سجّل كسواق', icon: 'flash', path: '/driver/register', hint: 'استقبل مشاوير واكسب' },
    ];

  // Signing out is the one row here that cannot be undone with a tap, so it asks
  // first. The confirm does not change what sign-out does.
  const confirmSignOut = () => {
    showDialog({
      title: 'تسجيل خروج',
      body: 'هترجع لشاشة الدخول، وتقدر تدخل تاني بنفس الرقم.',
      confirmLabel: 'خلاص، خرجني',
      cancelLabel: 'لا، خليك',
      tone: 'danger',
      onConfirm: async () => {
        onClose();
        await signOut();
        router.replace('/login');
      },
    });
  };

  // Mounted only while open: a hidden drawer left in the tree still shows up in
  // the screen reader and in every accessibility dump of the screen behind it.
  if (!open) return null;

  return (
    <Animated.View style={[styles.overlay, { opacity: fade }]} pointerEvents="auto">
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="اقفل القائمة">
        <Pressable
          style={[styles.panel, { paddingTop: insets.top + SPACE.lg, paddingBottom: insets.bottom + SPACE.md }]}
          onPress={() => {}}
        >
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: SPACE.sm }}>
            <View style={styles.who}>
              <View style={styles.avatar}>
                <Txt variant="heading" color={COLORS.onAccent}>
                  {(profile?.full_name || 'ف').slice(0, 1)}
                </Txt>
              </View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt variant="subheading" numberOfLines={1}>
                  {profile?.full_name || 'أهلاً'}
                </Txt>
                <Txt variant="caption" color={COLORS.muted} style={{ writingDirection: 'ltr' }}>
                  {profile?.phone || ''}
                </Txt>
              </View>
            </View>

            <View style={styles.rule} />

            {items.map((item) => (
              <DrawerItem
                key={item.path}
                icon={item.icon}
                label={item.label}
                hint={item.hint}
                tone={item.icon === 'flash' ? 'accent' : 'neutral'}
                onPress={() => go(item.path)}
              />
            ))}

            <View style={styles.rule} />

            <DrawerItem
              icon="shield-checkmark-outline"
              label="سياسة الخصوصية"
              onPress={() => {
                onClose();
                Linking.openURL(LEGAL_URLS.privacy).catch(() => {});
              }}
            />
            <DrawerItem
              icon="document-text-outline"
              label="شروط الاستخدام"
              onPress={() => {
                onClose();
                Linking.openURL(LEGAL_URLS.terms).catch(() => {});
              }}
            />

            <View style={styles.rule} />

            <DrawerItem
              icon="log-out-outline"
              label="تسجيل خروج"
              tone="danger"
              onPress={confirmSignOut}
              testID="drawer-signout"
            />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // An overlay inside the tree rather than a native modal window: the modal
  // dismissed itself on the back key and the navigator underneath handled the
  // same press, so closing the drawer also moved the app to another tab. Drawn
  // here, the back key reaches one handler and stops.
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, elevation: 50 },
  backdrop: { flex: 1, backgroundColor: COLORS.overlay, flexDirection: 'row' },
  panel: {
    width: '82%',
    maxWidth: 340,
    backgroundColor: COLORS.bg,
    borderTopRightRadius: RADIUS.lg,
    borderBottomRightRadius: RADIUS.lg,
    paddingHorizontal: SPACE.md,
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginBottom: SPACE.sm, paddingHorizontal: SPACE.sm },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rule: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.sm },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 48,
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.sm,
  },
});
