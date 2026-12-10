import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import Screen from '../../components/Screen';
import { Card, Divider, Row, Txt } from '../../components/ui';
import { getMyProvider } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { APP, COLORS, SPACE } from '../../lib/constants';

function LinkRow({ label, hint, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
      <Row style={{ justifyContent: 'space-between', paddingVertical: SPACE.md }}>
        <View style={{ flex: 1 }}>
          <Txt size={15} weight="semi">
            {label}
          </Txt>
          {hint ? (
            <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
              {hint}
            </Txt>
          ) : null}
        </View>
        <Txt size={18} color={COLORS.faint}>
          ‹
        </Txt>
      </Row>
    </Pressable>
  );
}

export default function AccountScreen() {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const [provider, setProvider] = useState(null);

  const loadProvider = useCallback(async () => {
    if (!user?.id) return;
    try {
      const row = await getMyProvider(user.id);
      setProvider(row || null);
    } catch {
      setProvider(null);
    }
  }, [user?.id]);

  useEffect(() => {
    loadProvider();
  }, [loadProvider]);

  return (
    <Screen title="حسابي" subtitle={APP.name_ar}>
      <Card>
        <Row style={{ gap: SPACE.md }}>
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: COLORS.accentSoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Txt size={22} color={COLORS.accent} weight="bold">
              {(profile?.full_name || '؟').slice(0, 1)}
            </Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt size={17} weight="bold">
              {profile?.full_name || 'مستخدم'}
            </Txt>
            <Txt size={13} color={COLORS.muted} style={{ marginTop: 2 }}>
              {profile?.phone || user?.email || ''}
            </Txt>
          </View>
        </Row>
      </Card>

      <Card style={{ marginTop: SPACE.lg, paddingVertical: SPACE.xs }}>
        <LinkRow label="بياناتي" hint="الاسم ورقم الموبايل" onPress={() => router.push('/profile-edit')} />
        <Divider style={{ marginVertical: 0 }} />
        <LinkRow label="طلباتي" hint="طلبات ومشاوير وخدمات" onPress={() => router.push('/orders')} />
        <Divider style={{ marginVertical: 0 }} />
        <LinkRow label="السلة" hint="اللي محفوظ للطلب" onPress={() => router.push('/cart')} />
      </Card>

      <Card style={{ marginTop: SPACE.lg, paddingVertical: SPACE.xs }}>
        {provider ? (
          provider.status === 'approved' ? (
            <LinkRow
              label="وضع مقدم الخدمة"
              hint={`${provider.name} — شغال`}
              onPress={() => router.push('/panel')}
            />
          ) : (
            <LinkRow
              label="طلبك كمقدم خدمة"
              hint={provider.status === 'pending' ? 'مستني موافقة الإدارة' : 'موقوف مؤقتًا'}
              onPress={() => router.push('/panel')}
            />
          )
        ) : (
          <LinkRow
            label="سجّل كمقدم خدمة"
            hint="محل، مطعم، حرفي، مدرس، أو سواق"
            onPress={() => router.push('/become-provider')}
          />
        )}
      </Card>

      <Pressable
        onPress={async () => {
          await signOut();
          router.replace('/login');
        }}
        style={{ marginTop: SPACE.xl, alignItems: 'center' }}
      >
        <Txt size={14} weight="semi" color={COLORS.danger}>
          تسجيل خروج
        </Txt>
      </Pressable>

      <Txt size={11} color={COLORS.faint} align="center" style={{ marginTop: SPACE.xl }}>
        {APP.name_en} — نسخة تجريبية للمستثمرين
      </Txt>
    </Screen>
  );
}
