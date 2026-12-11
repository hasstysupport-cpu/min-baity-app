// The side drawer: everything that is not a tab. It slides in from the edge and
// closes on the way out, and it carries the profile, the trips, the driver mode,
// the two documents and sign-out.
//
// Same shape as the orders app's drawer, so the two apps open the same way and
// the same things are in the same order.

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getMyDriverProvider } from '../lib/api';
import { useAuth } from '../lib/auth';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { LEGAL_URLS } from '../lib/legal';
import Icon from './Icon';
import { Txt } from './ui';

export default function AppDrawer({ open, onClose, items: givenItems }) {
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
      { label: 'بياناتي', icon: 'person-outline', path: '/profile-edit' },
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

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.panel, { paddingTop: insets.top + SPACE.lg, paddingBottom: insets.bottom + SPACE.lg }]}
          onPress={() => {}}
        >
          <View style={styles.who}>
            <View style={styles.avatar}>
              <Txt size={18} weight="bold" color={COLORS.onAccent}>
                {(profile?.full_name || 'ف').slice(0, 1)}
              </Txt>
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={15} weight="bold" numberOfLines={1}>
                {profile?.full_name || 'أهلاً'}
              </Txt>
              <Txt size={11} color={COLORS.muted} style={{ writingDirection: 'ltr' }}>
                {profile?.phone || ''}
              </Txt>
            </View>
          </View>

          <View style={styles.rule} />

          {items.map((item) => (
            <Pressable key={item.path} onPress={() => go(item.path)} style={styles.item}>
              <Icon name={item.icon} size={18} color={COLORS.orange} />
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt size={14} weight="semi">
                  {item.label}
                </Txt>
                {item.hint ? (
                  <Txt size={10.5} color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={1}>
                    {item.hint}
                  </Txt>
                ) : null}
              </View>
              <Icon name="chevron-back" size={15} color={COLORS.faint} />
            </Pressable>
          ))}

          <View style={styles.rule} />

          <Pressable
            onPress={() => {
              onClose();
              Linking.openURL(LEGAL_URLS.privacy).catch(() => {});
            }}
            style={styles.item}
          >
            <Icon name="shield-checkmark-outline" size={18} color={COLORS.muted} />
            <Txt size={14} weight="semi" style={{ flex: 1 }}>
              سياسة الخصوصية
            </Txt>
            <Icon name="chevron-back" size={15} color={COLORS.faint} />
          </Pressable>
          <Pressable
            onPress={() => {
              onClose();
              Linking.openURL(LEGAL_URLS.terms).catch(() => {});
            }}
            style={styles.item}
          >
            <Icon name="document-text-outline" size={18} color={COLORS.muted} />
            <Txt size={14} weight="semi" style={{ flex: 1 }}>
              شروط الاستخدام
            </Txt>
            <Icon name="chevron-back" size={15} color={COLORS.faint} />
          </Pressable>

          <View style={styles.rule} />

          <Pressable
            onPress={async () => {
              onClose();
              await signOut();
              router.replace('/login');
            }}
            style={styles.item}
            testID="drawer-signout"
          >
            <Icon name="log-out-outline" size={18} color={COLORS.danger} />
            <Txt size={14} weight="semi" color={COLORS.danger} style={{ flex: 1 }}>
              تسجيل خروج
            </Txt>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', flexDirection: 'row' },
  panel: {
    width: '82%',
    maxWidth: 340,
    backgroundColor: COLORS.bg,
    borderTopRightRadius: RADIUS.lg,
    borderBottomRightRadius: RADIUS.lg,
    paddingHorizontal: SPACE.lg,
    gap: SPACE.xs,
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, marginBottom: SPACE.sm },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 999,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rule: { height: 1, backgroundColor: COLORS.line, marginVertical: SPACE.sm },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingVertical: 12,
  },
});
