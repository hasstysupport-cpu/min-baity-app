// The driver as a customer sees him: his face, his tuktuk, his number, his
// average and what people said after riding with him. Reachable by tapping his
// card on the ride screen.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import { driverPhotoUrl, getDriverProfile, getDriverRatings, getDriverTrips, getWeekTopDrivers } from '../../lib/api';
import { COLORS, RADIUS, SPACE, vehicleLabel } from '../../lib/constants';
import { useDialog } from '../../components/DialogProvider';
import { placeCall } from '../../lib/demo';
import { isTopDriver } from '../../lib/badges';
import { displayPlate } from '../../lib/plate';

// How long the trip took, when the row carries its own clock. Rows that
// finished before the timestamps existed say nothing rather than a guess.
function tripMinutes(trip) {
  if (!trip.started_at || !trip.finished_at) return '';
  const ms = new Date(trip.finished_at).getTime() - new Date(trip.started_at).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const minutes = Math.max(1, Math.round(ms / 60000));
  return minutes < 11 ? `${minutes} دقايق` : `${minutes} دقيقة`;
}

function shortDay(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const same = date.toDateString() === today.toDateString();
  if (same) return 'النهاردة';
  const yesterday = new Date(today.getTime() - 86400000);
  if (date.toDateString() === yesterday.toDateString()) return 'امبارح';
  return `${date.getDate()}/${date.getMonth() + 1}`;
}

function Stars({ value, size = 16 }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name="star" size={size} color={n <= Math.round(value) ? COLORS.accent : COLORS.faint} />
      ))}
    </View>
  );
}

export default function DriverPage() {
  const { show: showDialog } = useDialog();
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [driver, setDriver] = useState(null);
  const [ratings, setRatings] = useState([]);
  const [trips, setTrips] = useState([]);
  const [weekDriver, setWeekDriver] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const profile = await getDriverProfile(id);
      // Ratings are stored against the driver's user id, not the provider row's
      // id, so both go to the query.
      const [rows, finished, week] = await Promise.all([
        getDriverRatings([profile?.owner_id, id]).catch(() => []),
        getDriverTrips(id, 4).catch(() => []),
        getWeekTopDrivers(3).catch(() => []),
      ]);
      setDriver(profile);
      setRatings(rows || []);
      setTrips(finished || []);
      setWeekDriver(Boolean(profile && (week || []).some((row) => row.id === profile.id)));
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <Txt variant="heading">السواق</Txt>
        <View style={{ width: 22 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : !driver ? (
        <View style={[styles.center, { flex: 1, padding: SPACE.xl, gap: SPACE.md }]}>
          <Icon name="person-remove-outline" size={34} color={COLORS.muted} />
          <Txt variant="body" color={COLORS.muted} style={{ textAlign: 'center' }}>
            {error || 'مش لاقيين السواق ده'}
          </Txt>
          <Button label="روح للرئيسية" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch' }} />
          <Button
            label="رجوع"
            variant="secondary"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={{ alignSelf: 'stretch' }}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: insets.bottom + SPACE.xl }}>
          <View style={[styles.card, styles.who]}>
            {driver.photoUrl ? (
              <Image source={{ uri: driver.photoUrl }} style={styles.face} />
            ) : (
              <View style={[styles.face, styles.faceEmpty]}>
                <Icon name="person" size={26} color={COLORS.muted} />
              </View>
            )}
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt variant="subheading">{driver.name || 'سواق'}</Txt>
              {isTopDriver({ rating: driver.rating, ratingCount: driver.rating_count }) ? (
                <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                  سواق مميز
                </Txt>
              ) : null}
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                {vehicleLabel(driver.vehicle_type)}
                {driver.plate ? ` · نمرة ${displayPlate(driver.plate)}` : ''}
              </Txt>
              <View style={{ marginTop: SPACE.xs, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }}>
                <Stars value={driver.rating || 0} />
                <Txt variant="caption" color={COLORS.muted}>
                  {driver.rating ? `${Number(driver.rating).toFixed(1)} من 5` : 'لسه من غير تقييم'}
                  {driver.rating_count ? ` · ${driver.rating_count} تقييم` : ''}
                </Txt>
              </View>
            </View>
          </View>

          {weekDriver ? (
            <View style={styles.weekBanner} testID="week-driver-banner">
              <Icon name="ribbon" size={18} color={COLORS.accent} />
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt variant="bodyStrong" color={COLORS.accent}>سواق الأسبوع</Txt>
                <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
                  اختاره الركاب الأسبوع اللي فات
                </Txt>
              </View>
            </View>
          ) : null}

          <View style={styles.statsRow}>
            <View style={[styles.card, styles.stat]}>
              <Txt variant="title" color={COLORS.accent}>{driver.trips || 0}</Txt>
              <Txt variant="caption" color={COLORS.muted}>مشوار خلصه</Txt>
            </View>
            <View style={[styles.card, styles.stat]}>
              <Txt variant="title" color={COLORS.accent}>
                {driver.rating ? Number(driver.rating).toFixed(1) : '—'}
              </Txt>
              <Txt variant="caption" color={COLORS.muted}>تقييمه</Txt>
            </View>
          </View>

          {driver.phone ? (
            <Pressable
              onPress={() => placeCall(driver.phone, showDialog)}
              style={({ pressed }) => [styles.callRow, pressed && { opacity: 0.9 }]}
              accessibilityRole="button"
            >
              <Icon name="call" size={18} color={COLORS.onAccent} />
              <Txt variant="button" color={COLORS.onAccent} style={{ marginRight: SPACE.sm }}>
                اتصل بالسواق · {driver.phone}
              </Txt>
            </Pressable>
          ) : null}

          {true ? (
            <View style={[styles.card, { padding: SPACE.sm, marginTop: SPACE.md }]}>
              <Image
                source={
                  driver.vehiclePhotoUrl
                    ? { uri: driver.vehiclePhotoUrl }
                    : driver.vehicle_type === 'car'
                      ? require('../../../assets/vehicles/car-sil-512.png')
                      : require('../../../assets/vehicles/tuktuk-sil-512.png')
                }
                style={styles.vehicle}
                resizeMode="contain"
              />
              <Txt variant="caption" color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
                {vehicleLabel(driver.vehicle_type)}
                {driver.plate ? ` · نمرة ${displayPlate(driver.plate)}` : ''}
              </Txt>
            </View>
          ) : null}

          {trips.length ? (
            <>
              <Txt variant="subheading" style={{ marginTop: SPACE.lg, marginBottom: SPACE.sm }}>
                آخر مشاويره
              </Txt>
              <View style={styles.card}>
                {trips.map((trip, index) => {
                  const route = `${trip.pickup_text || 'من غير عنوان'} ← ${trip.drop_text || 'من غير عنوان'}`;
                  const minutes = tripMinutes(trip);
                  const price = trip.price || trip.final_price || trip.offered_price;
                  return (
                    <View key={trip.id} style={[styles.tripRow, index > 0 && styles.tripRowLine]}>
                      <View style={{ flex: 1, alignItems: 'flex-end' }}>
                        <Txt variant="body" style={{ textAlign: 'right' }} numberOfLines={1}>{route}</Txt>
                        <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 3 }}>
                          {shortDay(trip.created_at)}
                          {minutes ? ` · ${minutes}` : ''}
                          {price ? ` · ${price} ج.م` : ''}
                        </Txt>
                      </View>
                    </View>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={styles.sectionHead}>
            <Txt variant="subheading">اللي الركاب قالوه</Txt>
            {ratings.length ? (
              <Pressable onPress={() => router.push(`/driver/reviews/${id}`)} hitSlop={10} testID="all-reviews">
                <Txt variant="caption" color={COLORS.accent}>شوف الكل</Txt>
              </Pressable>
            ) : null}
          </View>
          {ratings.length === 0 ? (
            <View style={[styles.card, { padding: SPACE.md }]}>
              <Txt variant="caption" color={COLORS.muted}>
                لسه محدش قيّمه. أول مشوار يخلص هيتكتب هنا.
              </Txt>
            </View>
          ) : (
            ratings.map((row) => (
              <View key={row.id} style={[styles.card, { padding: SPACE.md, marginBottom: SPACE.sm }]}>
                <Stars value={row.stars} size={14} />
                {row.comment ? (
                  <Txt variant="caption" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
                    {row.comment}
                  </Txt>
                ) : null}
              </View>
            ))
          )}

          <ErrorNote message={error} />
        </ScrollView>
      )}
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
    paddingBottom: SPACE.sm,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: COLORS.line },
  who: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.md },
  face: { width: 64, height: 64, borderRadius: RADIUS.pill, backgroundColor: COLORS.surfaceRaised },
  faceEmpty: { alignItems: 'center', justifyContent: 'center' },
  statsRow: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.md },
  stat: { flex: 1, padding: SPACE.md, alignItems: 'flex-end' },
  callRow: {
    marginTop: SPACE.md,
    backgroundColor: COLORS.orange,
    borderRadius: RADIUS.md,
    paddingVertical: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vehicle: { width: '100%', height: 160, borderRadius: RADIUS.md },

  weekBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
  },
  tripRow: { padding: SPACE.md },
  tripRowLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.lg,
    marginBottom: SPACE.sm,
  },
});
