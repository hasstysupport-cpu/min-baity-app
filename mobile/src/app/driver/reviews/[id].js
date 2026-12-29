// Every rating a driver has, not only the three the page shows. The same rows,
// the same order, so «شوف الكل» never disagrees with the page behind it.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../../components/Icon';
import { ErrorNote, Txt } from '../../../components/ui';
import { getDriverProfile, getDriverRatings } from '../../../lib/api';
import { COLORS, RADIUS, SPACE } from '../../../lib/constants';

function Stars({ value, size = 14 }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name="star" size={size} color={n <= Math.round(value) ? COLORS.accent : COLORS.faint} />
      ))}
    </View>
  );
}

function day(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${date.getDate()}/${date.getMonth() + 1}`;
}

export default function DriverReviews() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [name, setName] = useState('');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [profile, ratings] = await Promise.all([
        getDriverProfile(id).catch(() => null),
        getDriverRatings(id, 50),
      ]);
      setName(profile?.name || '');
      setRows(ratings || []);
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
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={12}>
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <Txt variant="heading">تقييمات {name || 'السواق'}</Txt>
        <View style={{ width: 22 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: insets.bottom + SPACE.xl }}>
          {rows.length === 0 ? (
            <View style={[styles.card, { padding: SPACE.md }]}>
              <Txt variant="caption" color={COLORS.muted}>
                لسه محدش قيّمه. أول مشوار يخلص هيتكتب هنا.
              </Txt>
            </View>
          ) : (
            rows.map((row) => (
              <View key={row.id} style={[styles.card, { padding: SPACE.md, marginBottom: SPACE.sm }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Stars value={row.stars} />
                  <Txt variant="caption" color={COLORS.faint}>{day(row.created_at)}</Txt>
                </View>
                {row.comment ? (
                  <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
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
});
