// المشاوير — the customer's ride history. Rides only: no food orders here.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import { Empty, ErrorNote, Txt } from '../../components/ui';
import { getMyRides } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, RIDE_STATUS_LABEL, SPACE } from '../../lib/constants';
import { formatDateTime, money } from '../../lib/format';

// One colour per state, so a ride reads at a glance. The words come from the
// shared labels, the same ones the home screen and the ride screen use.
const TONE = {
  requested: COLORS.warn,
  accepted: COLORS.orange,
  arriving: COLORS.orange,
  started: COLORS.ok,
  completed: COLORS.ok,
  cancelled: COLORS.danger,
};

export default function MyRides() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { openDrawer } = useDrawer();
  const { profile } = useAuth();
  const [rides, setRides] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!profile?.id) return;
    setError('');
    try {
      const rows = await getMyRides(profile.id);
      setRides(rows || []);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable
          onPress={openDrawer}
          hitSlop={10}
          style={styles.menu}
          accessibilityLabel="القائمة"
          testID="open-drawer"
        >
          <Icon name="menu" size={20} color={COLORS.ink} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt size={20} weight="bold">
            مشاويري
          </Txt>
          <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
            كل مشوار طلبته وحالته
          </Txt>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: SPACE.lg, paddingBottom: SPACE.xxl + insets.bottom }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={COLORS.accent}
          />
        }
      >
        {error ? <ErrorNote message={error} onRetry={load} /> : null}

        {loading ? (
          <ActivityIndicator color={COLORS.orange} style={{ marginTop: SPACE.xl }} />
        ) : rides.length === 0 ? (
          <Empty title="لسه مفيش مشاوير" hint="أول مشوار هيظهر هنا" />
        ) : (
          <View style={{ gap: SPACE.sm }}>
            {rides.map((ride) => {
              const tone = TONE[ride.status] || TONE.requested;
              const label = RIDE_STATUS_LABEL[ride.status] || RIDE_STATUS_LABEL.requested;
              return (
                <Pressable
                  key={ride.id}
                  onPress={() => router.push(`/ride/${ride.id}`)}
                  style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
                >
                  <View style={styles.top}>
                    <View style={[styles.statusPill, { backgroundColor: COLORS.raised }]}>
                      <View style={[styles.dot, { backgroundColor: tone }]} />
                      <Txt size={11} weight="semi" color={tone}>
                        {label}
                      </Txt>
                    </View>
                    <Txt size={15} weight="bold" color={COLORS.ink}>
                      {ride.final_price ? money(ride.final_price) : 'بالاتفاق'}
                    </Txt>
                  </View>

                  <View style={styles.line}>
                    <Icon name="ellipse" size={9} color={COLORS.orange} />
                    <Txt size={13} weight="semi" numberOfLines={1} style={{ flex: 1 }}>
                      {ride.pickup_text || 'الاستلام'}
                    </Txt>
                  </View>
                  <View style={styles.line}>
                    <Icon name="location" size={12} color={COLORS.accent} />
                    <Txt size={13} numberOfLines={1} style={{ flex: 1 }} color={COLORS.muted}>
                      {ride.drop_text || 'الوصول'}
                    </Txt>
                  </View>

                  <Txt size={11} color={COLORS.faint} style={{ marginTop: SPACE.sm }}>
                    {formatDateTime(ride.created_at)}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.sm,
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
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: SPACE.sm },
});
