// المشاوير — the customer's ride history. Rides only: no food orders here.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import Icon from '../../components/Icon';
import { Empty, ErrorNote, Txt } from '../../components/ui';
import { getMyRides } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { formatDateTime } from '../../lib/format';

const STATUS = {
  requested: { label: 'بندور على سواق', color: COLORS.warn },
  accepted: { label: 'السواق جاي', color: COLORS.orange },
  arriving: { label: 'السواق وصل', color: COLORS.orange },
  started: { label: 'في المشوار', color: COLORS.ok },
  completed: { label: 'خلص', color: COLORS.ok },
  cancelled: { label: 'ملغي', color: COLORS.danger },
};

export default function MyRides() {
  const router = useRouter();
  const { profile } = useAuth();
  const [rides, setRides] = useState([]);
  const [loading, setLoading] = useState(true);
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
    }
  }, [profile?.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Txt size={20} weight="bold">
          مشاويري
        </Txt>
        <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
          كل مشوار طلبته وحالته
        </Txt>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: SPACE.xxl }}>
        {error ? <ErrorNote message={error} onRetry={load} /> : null}

        {loading ? (
          <ActivityIndicator color={COLORS.orange} style={{ marginTop: SPACE.xl }} />
        ) : rides.length === 0 ? (
          <Empty title="لسه مفيش مشاوير" hint="أول مشوار هيظهر هنا" />
        ) : (
          <View style={{ gap: SPACE.sm }}>
            {rides.map((ride) => {
              const tone = STATUS[ride.status] || STATUS.requested;
              return (
                <Pressable
                  key={ride.id}
                  onPress={() => router.push(`/ride/${ride.id}`)}
                  style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
                >
                  <View style={styles.top}>
                    <View style={[styles.statusPill, { backgroundColor: COLORS.raised }]}>
                      <View style={[styles.dot, { backgroundColor: tone.color }]} />
                      <Txt size={11} weight="semi" color={tone.color}>
                        {tone.label}
                      </Txt>
                    </View>
                    <Txt size={15} weight="bold" color={COLORS.ink}>
                      {ride.final_price ? `${ride.final_price} ج.م` : 'بالاتفاق'}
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
  header: { paddingHorizontal: SPACE.lg, paddingTop: SPACE.xxl, paddingBottom: SPACE.sm },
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
