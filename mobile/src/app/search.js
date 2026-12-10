import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import AreaPicker from '../components/AreaPicker';
import ProviderCard from '../components/ProviderCard';
import Screen from '../components/Screen';
import { Empty, ErrorNote, Row, SkeletonList, Txt } from '../components/ui';
import { getAreas, getProviders } from '../lib/api';
import { COLORS, FONTS, RADIUS, SPACE } from '../lib/constants';
import { matchesArabic } from '../lib/format';
import Icon from '../components/Icon';

const TYPES = [
  { key: '', label: 'الكل' },
  { key: 'restaurant', label: 'أكل' },
  { key: 'shop', label: 'محلات' },
  { key: 'craftsman', label: 'حرفيين' },
  { key: 'teacher', label: 'مدرسين' },
];

export default function SearchScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();

  const [type, setType] = useState(params.type || '');
  const [categoryId] = useState(params.category || '');
  const [query, setQuery] = useState(params.q || '');
  const [area, setArea] = useState(null);
  const [areas, setAreas] = useState([]);
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    getAreas()
      .then((rows) => setAreas(rows || []))
      .catch(() => setAreas([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await getProviders({ type: type || undefined, areaId: area?.id, categoryId: categoryId || undefined });
      setProviders(rows || []);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب النتائج');
    } finally {
      setLoading(false);
    }
  }, [type, area?.id, categoryId]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(
    () => providers.filter((provider) => matchesArabic(provider.name, query)),
    [providers, query],
  );

  return (
    <Screen title="بتدور على إيه؟" back>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: SPACE.sm,
          backgroundColor: COLORS.card,
          borderWidth: 1,
          borderColor: COLORS.line,
          borderRadius: RADIUS.md,
          paddingHorizontal: SPACE.md,
          minHeight: 50,
          marginBottom: SPACE.md,
        }}
      >
        <Icon name="search-outline" size={16} color={COLORS.faint} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="اسم المحل أو الأكل"
          placeholderTextColor={COLORS.faint}
          style={{
            flex: 1,
            fontFamily: FONTS.regular,
            fontSize: 15,
            color: COLORS.ink,
            textAlign: 'right',
            writingDirection: 'rtl',
          }}
        />
      </View>

      <Row style={{ gap: SPACE.sm, marginBottom: SPACE.md, flexWrap: 'wrap' }}>
        {TYPES.map((item) => {
          const active = type === item.key;
          return (
            <Pressable
              key={item.key || 'all'}
              onPress={() => setType(item.key)}
              style={{
                paddingHorizontal: SPACE.lg,
                paddingVertical: SPACE.sm,
                borderRadius: RADIUS.pill,
                backgroundColor: active ? COLORS.accent : COLORS.card,
                borderWidth: 1,
                borderColor: active ? COLORS.accent : COLORS.line,
              }}
            >
              <Txt size={13} weight="semi" color={active ? '#FFFFFF' : COLORS.ink}>
                {item.label}
              </Txt>
            </Pressable>
          );
        })}
      </Row>

      <AreaPicker label="المنطقة" areas={areas} value={area} onChange={setArea} placeholder="كل المناطق" />

      {area ? (
        <Pressable onPress={() => setArea(null)} style={{ marginBottom: SPACE.md }}>
          <Txt size={12} color={COLORS.accent}>
            امسح فلتر المنطقة
          </Txt>
        </Pressable>
      ) : null}

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {loading ? (
        <SkeletonList rows={4} height={90} />
      ) : visible.length === 0 ? (
        <Empty title="مفيش نتائج" hint="جرّب كلمة تانية أو غيّر النوع" />
      ) : (
        visible.map((provider) => (
          <ProviderCard
            key={provider.id}
            provider={provider}
            onPress={() => router.push(`/provider/${provider.id}`)}
          />
        ))
      )}
    </Screen>
  );
}
