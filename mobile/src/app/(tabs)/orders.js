// المشاوير — the customer's ride history. Rides only: no food orders here.
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import { useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import { Empty, ErrorNote, StatusPill, Txt } from '../../components/ui';
import { getMyRides } from '../../lib/api';
import { repeatRideHref } from '../../lib/repeat';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, RIDE_STATUS_LABEL, SPACE } from '../../lib/constants';
import { formatDateTime, money, shortId } from '../../lib/format';
import { useReloadOnFocus } from '../../lib/useReloadOnFocus';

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

// Three filters over the list that is already on the phone: a running ride, a
// finished one, a cancelled one. With twenty trips the list is a scroll hunt
// without them, and the running ride is what a person opens this screen for.
const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'live', label: 'جارية', match: ['requested', 'accepted', 'arriving', 'started'] },
  { key: 'done', label: 'خلصت', match: ['completed'] },
  { key: 'cancelled', label: 'اتلغت', match: ['cancelled'] },
];

export default function MyRides() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { openDrawer } = useDrawer();
  const { profile } = useAuth();
  const [rides, setRides] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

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

  useReloadOnFocus(load);

  const shown = useMemo(() => {
    const active = FILTERS.find((item) => item.key === filter);
    if (!active?.match) return rides;
    return rides.filter((ride) => active.match.includes(ride.status));
  }, [rides, filter]);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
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
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt variant="title">مشاويري</Txt>
          <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
            {rides.length ? `${rides.length} مشوار` : 'كل مشوار طلبته وحالته'}
          </Txt>
        </View>
      </View>

      {/* The filters sit above the list, never over it: they take a row of their
          own so the first card is not pushed under them. */}
      {!loading && rides.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
          style={styles.filterBar}
        >
          {FILTERS.map((item) => {
            const active = item.key === filter;
            return (
              <Pressable
                key={item.key}
                onPress={() => setFilter(item.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.filter, active && styles.filterActive]}
              >
                <Txt variant="micro" color={active ? COLORS.ink : COLORS.muted}>
                  {item.label}
                </Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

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
        ) : shown.length === 0 ? (
          <Empty
            title={rides.length ? 'مفيش مشاوير في الفلتر ده' : 'لسه مفيش مشاوير'}
            hint={rides.length ? 'غيّر الفلتر تشوف الباقي' : 'أول مشوار هيظهر هنا'}
            action={
              rides.length ? null : (
                <Button
                  label="اطلب مشوار"
                  size="lg"
                  onPress={() => router.push('/ride/new?vehicle=tuktuk')}
                />
              )
            }
          />
        ) : (
          <View style={{ gap: SPACE.sm }}>
            {shown.map((ride) => {
              const tone = TONE[ride.status] || TONE.requested;
              const label = RIDE_STATUS_LABEL[ride.status] || RIDE_STATUS_LABEL.requested;
              return (
                <Pressable
                  key={ride.id}
                  onPress={() => router.push(`/ride/${ride.id}`)}
                  style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
                >
                  <View style={styles.top}>
                    <StatusPill label={label} color={tone} />
                    {/* The fare is the loudest number on the card, and the ride
                        number under it is what a person quotes when they call
                        about this trip. */}
                    <View style={{ alignItems: 'flex-end' }}>
                      <Txt variant="price">
                        {ride.final_price ? money(ride.final_price) : 'بالاتفاق'}
                      </Txt>
                      <Txt variant="caption" color={COLORS.faint} style={{ writingDirection: 'ltr' }}>
                        #{shortId(ride.id)}
                      </Txt>
                    </View>
                  </View>

                  <View style={styles.line}>
                    <Icon name="ellipse" size={9} color={COLORS.orange} />
                    <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                      {ride.pickup_text || 'الاستلام'}
                    </Txt>
                  </View>
                  <View style={styles.line}>
                    <Icon name="location" size={12} color={COLORS.accent} />
                    <Txt variant="body" color={COLORS.muted} numberOfLines={1} style={{ flex: 1 }}>
                      {ride.drop_text || 'الوصول'}
                    </Txt>
                  </View>

                  <View style={styles.foot}>
                    <Txt variant="caption" color={COLORS.faint}>
                      {formatDateTime(ride.created_at)}
                    </Txt>
                    {/* A finished ride has a page of its own: what it cost, who
                        drove it, and a line he can send to whoever pays. */}
                    <View style={styles.links}>
                      {ride.status === 'completed' ? (
                        <Pressable
                          onPress={() => router.push(`/receipt/${ride.id}`)}
                          hitSlop={8}
                          style={styles.receiptLink}
                          accessibilityRole="button"
                          accessibilityLabel="افتح فاتورة المشوار"
                        >
                          <Icon name="receipt-outline" size={14} color={COLORS.accent} />
                          <Txt variant="caption" color={COLORS.accent}>
                            الفاتورة
                          </Txt>
                        </Pressable>
                      ) : null}
                      {/* The same trip again, from the list: the row is where a
                          person looks for a ride he took before, and opening the
                          receipt first is one tap too many for a daily commute. */}
                      {repeatRideHref(ride) ? (
                        <Pressable
                          onPress={() => router.push(repeatRideHref(ride))}
                          hitSlop={8}
                          style={styles.receiptLink}
                          accessibilityRole="button"
                          accessibilityLabel="اطلب نفس المشوار تاني"
                        >
                          <Icon name="navigate-outline" size={13} color={COLORS.accent} />
                          <Txt variant="caption" color={COLORS.accent}>
                            اطلب تاني
                          </Txt>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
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
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.sm,
  },
  links: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  receiptLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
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
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBar: { flexGrow: 0 },
  filters: { gap: SPACE.sm, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm },
  filter: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  filterActive: { borderColor: COLORS.borderStrong, backgroundColor: COLORS.raised },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: SPACE.sm },
});
