// شاشة أماكن فوه.
//
// خريطة فوق، وبحث وفلتر فئات تحتها، وقايمة/كارت تفاصيل في الآخر.
//
// الأماكن بتتحمّل بطريقتين:
//   * من غير بحث ولا فئة: الأماكن اللي جوه اللي المستخدم شايفه (bounding box)،
//     وبتتحدّث وهو بيحرّك الخريطة.
//   * مع بحث أو فئة: نتيجة search_places من السيرفر.
// لو النت قطع، الاتنين بيرجعوا للنسخة المحلية على الجهاز (SQLite)، والشاشة
// بتقول إن اللي معروض نسخة محفوظة مش نتيجة جديدة.

import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import Field from '../components/Field';
import Icon from '../components/Icon';
import PlacesMap from '../components/PlacesMap';
import Screen from '../components/Screen';
import { Card, ErrorNote, Row, Txt } from '../components/ui';
import { COLORS, FUWWAH, RADIUS, SPACE } from '../lib/constants';
import { PLACE_CATEGORIES, categoryOf, distanceKm, formatDistance, placeName, placeSubtitle } from '../lib/places';
import { fetchAllPlaces, fetchPlacesInBox, searchPlaces } from '../lib/places';
import { cacheCount, cacheInBox, lastSyncedAt, replaceCache, searchCache } from '../lib/placesCache';

const SYNC_EVERY_MS = 12 * 60 * 60 * 1000;

export default function PlacesScreen() {
  const router = useRouter();
  // لينك بيوصل لبحث جاهز: flashorders://places?q=صيدلية&cat=health
  // نفس الشاشة، بس الفلتر جاي من اللينك — مفيد في المشاركة وفي مشوار التصوير.
  const params = useLocalSearchParams();
  const initialQuery = typeof params.q === 'string' ? params.q : '';
  const initialCategory =
    typeof params.cat === 'string' && PLACE_CATEGORIES.some((row) => row.key === params.cat) ? params.cat : null;

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory);

  // اللينك بيغيّر البحث وهو على نفس الشاشة: الـ useState بياخد القيمة الأولى بس،
  // فلازم نسمع الـ params. من غير ده اللينك بيفتح الشاشة زي ما هي.
  useEffect(() => {
    if (typeof params.q === 'string') setQuery(params.q);
    if (typeof params.cat === 'string') {
      setCategory(PLACE_CATEGORIES.some((row) => row.key === params.cat) ? params.cat : null);
    }
  }, [params.q, params.cat]);
  const [results, setResults] = useState([]);
  const [inView, setInView] = useState([]);
  const [bounds, setBounds] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [focus, setFocus] = useState(null);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [fromCache, setFromCache] = useState(false);
  const [cached, setCached] = useState(0);

  const searchTimer = useRef(null);
  const boundsTimer = useRef(null);

  const searching = Boolean(query.trim() || category);

  // النسخة المحلية: بتتحدّث مرة كل نص يوم، ولو فشلت (مفيش نت مثلًا) بنكمل
  // باللي عندنا بدل ما الشاشة تفضل فاضية.
  const syncCache = useCallback(async () => {
    try {
      const [count, syncedAt] = await Promise.all([cacheCount(), lastSyncedAt()]);
      setCached(count);
      const stale = !syncedAt || Date.now() - syncedAt > SYNC_EVERY_MS;
      if (!stale) return;
      const places = await fetchAllPlaces();
      if (places.length) {
        await replaceCache(places);
        setCached(places.length);
      }
    } catch {
      // الأوفلاين مش حرج: الشاشة هتشتغل من السيرفر، والنسخة المحلية هتفضل قديمة.
    }
  }, []);

  useEffect(() => {
    syncCache();
  }, [syncCache]);

  // البحث: تأخير قصير علشان ما نبعتش طلب لكل حرف.
  useEffect(() => {
    if (!searching) {
      setResults([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      try {
        const rows = await searchPlaces({ q: query.trim(), category, limit: 40 });
        setResults(rows);
        setFromCache(false);
        setError('');
      } catch (failure) {
        try {
          const rows = await searchCache({ q: query.trim(), category, limit: 40 });
          setResults(rows);
          setFromCache(true);
          setError('');
        } catch {
          setError(failure?.message || 'مش عارفين نوصل للأماكن دلوقتي.');
        }
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [query, category, searching]);

  // اللي على الشاشة: بيتحدّث لما المستخدم يزوّم أو يحرّك الخريطة.
  const handleRegionChange = useCallback(
    (box) => {
      setBounds(box);
      if (searching) return;
      if (boundsTimer.current) clearTimeout(boundsTimer.current);
      boundsTimer.current = setTimeout(async () => {
        try {
          const rows = await fetchPlacesInBox(box, { category });
          setInView(rows);
          setFromCache(false);
        } catch {
          try {
            const rows = await cacheInBox(box, { category });
            setInView(rows);
            setFromCache(true);
          } catch {
            setInView([]);
          }
        }
      }, 500);
    },
    [category, searching],
  );

  const shown = searching ? results : inView;
  const selected = useMemo(
    () => shown.find((place) => String(place.id) === String(selectedId)) || null,
    [shown, selectedId],
  );

  const pick = (place) => {
    setSelectedId(String(place.id));
    setFocus({ lat: Number(place.lat), lng: Number(place.lng), zoom: 16, at: Date.now() });
  };

  const locateMe = async () => {
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setError('من غير إذن الموقع مش هنعرف نوّديك لمكانك. تقدر تدوّر باسم المكان.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const point = { lat: position.coords.latitude, lng: position.coords.longitude };
      setMe(point);
      setError('');
      setFocus({ ...point, zoom: 15.5, at: Date.now() });
    } catch {
      setError('مش عارفين نقرا موقعك دلوقتي.');
    } finally {
      setLocating(false);
    }
  };

  const distance = selected ? distanceKm(me, selected) : null;

  return (
    <Screen
      title="أماكن فوه"
      subtitle="مطاعم وصيدليات ومدارس ومساجد ومحلات، من OpenStreetMap"
      back
      scroll={false}
      contentStyle={{ flex: 1 }}
      right={
        <Pressable onPress={() => router.push('/places-offline')} hitSlop={10} style={styles.headerButton}>
          <Icon name="settings-outline" size={20} color={COLORS.muted} />
        </Pressable>
      }
    >
      <Field
        value={query}
        onChangeText={setQuery}
        placeholder="دوّر على مكان… مسجد، صيدلية، مدرسة"
        style={{ marginBottom: SPACE.sm }}
      />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, maxHeight: 44 }}
        contentContainerStyle={[styles.chips, { alignItems: 'center' }]}
      >
        <Pressable onPress={() => setCategory(null)} style={[styles.chip, !category && styles.chipOn]}>
          <Txt size={12} weight="semi" color={!category ? COLORS.onAccent : COLORS.muted}>
            الكل
          </Txt>
        </Pressable>
        {PLACE_CATEGORIES.map((row) => {
          const on = category === row.key;
          return (
            <Pressable
              key={row.key}
              onPress={() => setCategory(on ? null : row.key)}
              style={[styles.chip, on && { backgroundColor: row.color, borderColor: row.color }]}
            >
              <View style={[styles.dot, { backgroundColor: on ? COLORS.onAccent : row.color }]} />
              <Txt size={12} weight="semi" color={on ? COLORS.onAccent : COLORS.muted}>
                {row.label}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.mapWrap}>
        <PlacesMap
          places={shown}
          selectedId={selectedId}
          onSelect={(id) => {
            const place = shown.find((row) => String(row.id) === String(id));
            if (place) pick(place);
          }}
          onRegionChange={handleRegionChange}
          focus={focus}
          fit={searching}
          initialCenter={FUWWAH}
        />

        <Pressable style={styles.locateButton} onPress={locateMe} disabled={locating}>
          <Icon name="locate" size={18} color={COLORS.ink} />
        </Pressable>

        <View style={styles.mapNote} pointerEvents="none">
          <Txt size={11} color={COLORS.muted}>
            {fromCache ? 'نسخة محفوظة على الجهاز' : `${shown.length} مكان`}
          </Txt>
        </View>
      </View>

      {error ? (
        <View style={{ marginTop: SPACE.sm }}>
          <ErrorNote message={error} />
        </View>
      ) : null}

      {selected ? (
        <Card style={styles.details}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row gap={SPACE.sm} style={{ flex: 1 }}>
              <View style={[styles.badge, { backgroundColor: categoryOf(selected.category).color }]}>
                <Txt size={13} weight="bold" color={COLORS.onAccent}>
                  {categoryOf(selected.category).glyph}
                </Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt size={15} weight="bold" numberOfLines={1}>
                  {placeName(selected)}
                </Txt>
                <Txt size={12} color={COLORS.muted} numberOfLines={1}>
                  {placeSubtitle(selected)}
                </Txt>
              </View>
            </Row>
            <Pressable onPress={() => setSelectedId(null)} hitSlop={10}>
              <Icon name="close" size={18} color={COLORS.faint} />
            </Pressable>
          </Row>
          <Row style={{ marginTop: SPACE.sm, justifyContent: 'space-between' }}>
            <Txt size={12} color={COLORS.muted}>
              {distance === null ? 'شغّل موقعي علشان أعرف المسافة' : `على بعد ${formatDistance(distance)} منك`}
            </Txt>
            <Txt size={11} color={COLORS.faint}>
              {Number(selected.lat).toFixed(5)}, {Number(selected.lng).toFixed(5)}
            </Txt>
          </Row>
        </Card>
      ) : (
        <View style={styles.list}>
          <Row style={{ justifyContent: 'space-between', marginBottom: SPACE.xs }}>
            <Txt size={12} color={COLORS.muted}>
              {searching ? `نتيجة البحث: ${shown.length}` : `في اللي شايفه: ${shown.length}`}
            </Txt>
            {loading ? (
              <Txt size={11} color={COLORS.faint}>
                بندوّر…
              </Txt>
            ) : null}
            {!searching && cached ? (
              <Txt size={11} color={COLORS.faint}>
                {cached} مكان محفوظ أوفلاين
              </Txt>
            ) : null}
          </Row>
          <FlatList
            data={shown}
            keyExtractor={(row) => String(row.id)}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Txt size={12} color={COLORS.muted} style={{ paddingVertical: SPACE.md }} align="center">
                {loading ? 'بندوّر على أماكن قريبة…' : 'مفيش أماكن هنا. جرّب تدوّر باسم المكان.'}
              </Txt>
            }
            renderItem={({ item }) => (
              <Pressable onPress={() => pick(item)} style={styles.row}>
                <View style={[styles.dot, { backgroundColor: categoryOf(item.category).color }]} />
                <View style={{ flex: 1 }}>
                  <Txt size={13} weight="semi" numberOfLines={1}>
                    {placeName(item)}
                  </Txt>
                  <Txt size={11} color={COLORS.muted} numberOfLines={1}>
                    {placeSubtitle(item)}
                  </Txt>
                </View>
                {me ? (
                  <Txt size={11} color={COLORS.faint}>
                    {formatDistance(distanceKm(me, item))}
                  </Txt>
                ) : null}
              </Pressable>
            )}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: SPACE.xs, paddingBottom: SPACE.sm, paddingHorizontal: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  chipOn: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  dot: { width: 8, height: 8, borderRadius: 4 },
  mapWrap: { flex: 1, borderRadius: RADIUS.md, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.line },
  locateButton: {
    position: 'absolute',
    top: SPACE.sm,
    left: SPACE.sm,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  mapNote: {
    position: 'absolute',
    top: SPACE.sm,
    right: SPACE.sm,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: SPACE.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
  },
  details: { marginTop: SPACE.sm },
  badge: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  list: { height: 190, marginTop: SPACE.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingVertical: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
});
