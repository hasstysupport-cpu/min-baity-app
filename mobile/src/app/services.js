import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import ProviderCard from '../components/ProviderCard';
import Screen from '../components/Screen';
import { Empty, ErrorNote, Row, SkeletonList, Txt } from '../components/ui';
import { getCategories, getProviders } from '../lib/api';
import { COLORS, FONTS, RADIUS, SPACE, STAGES } from '../lib/constants';
import { matchesArabic } from '../lib/format';
import Icon from '../components/Icon';

export default function ServicesScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();

  const type = params.type === 'teacher' ? 'teacher' : 'craftsman';
  const isTeacher = type === 'teacher';

  const [providers, setProviders] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoryId, setCategoryId] = useState('');
  const [stage, setStage] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await getProviders({ type });
      setProviders(rows || []);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب القائمة');
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => {
    load();
    getCategories(isTeacher ? 'subject' : 'craft')
      .then((rows) => setCategories(rows || []))
      .catch(() => setCategories([]));
  }, [load, isTeacher]);

  const visible = useMemo(() => {
    return providers.filter((provider) => {
      if (categoryId && provider.category_id !== categoryId) return false;
      if (stage && isTeacher && !(provider.stages || []).includes(stage)) return false;
      if (query && !matchesArabic(provider.name, query) && !matchesArabic((provider.subjects || []).join(' '), query)) {
        return false;
      }
      return true;
    });
  }, [providers, categoryId, stage, query, isTeacher]);

  return (
    <Screen
      title={isTeacher ? 'مدرسين' : 'حرفيين'}
      subtitle={isTeacher ? 'حصص خصوصية ومجموعات صغيرة' : 'سباك، كهربائي، نجار وأكتر'}
      back
    >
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
          placeholder={isTeacher ? 'اسم المدرس أو المادة' : 'اسم الحرفي أو المهنة'}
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

      <Row style={{ gap: SPACE.sm, flexWrap: 'wrap', marginBottom: SPACE.sm }}>
        <Pressable
          onPress={() => setCategoryId('')}
          style={{
            paddingHorizontal: SPACE.md,
            paddingVertical: 6,
            borderRadius: RADIUS.pill,
            backgroundColor: categoryId ? COLORS.card : COLORS.accent,
            borderWidth: 1,
            borderColor: categoryId ? COLORS.line : COLORS.accent,
          }}
        >
          <Txt size={12} weight="semi" color={categoryId ? COLORS.ink : '#FFFFFF'}>
            الكل
          </Txt>
        </Pressable>

        {categories.map((category) => {
          const active = categoryId === category.id;
          return (
            <Pressable
              key={category.id}
              onPress={() => setCategoryId(active ? '' : category.id)}
              style={{
                paddingHorizontal: SPACE.md,
                paddingVertical: 6,
                borderRadius: RADIUS.pill,
                backgroundColor: active ? COLORS.accent : COLORS.card,
                borderWidth: 1,
                borderColor: active ? COLORS.accent : COLORS.line,
              }}
            >
              <Txt size={12} weight="semi" color={active ? '#FFFFFF' : COLORS.ink}>
                {category.name}
              </Txt>
            </Pressable>
          );
        })}
      </Row>

      {isTeacher ? (
        <Row style={{ gap: SPACE.sm, flexWrap: 'wrap', marginBottom: SPACE.md }}>
          {STAGES.map((item) => {
            const active = stage === item;
            return (
              <Pressable
                key={item}
                onPress={() => setStage(active ? '' : item)}
                style={{
                  paddingHorizontal: SPACE.md,
                  paddingVertical: 6,
                  borderRadius: RADIUS.pill,
                  backgroundColor: active ? COLORS.accentSoft : COLORS.card,
                  borderWidth: 1,
                  borderColor: active ? COLORS.accent : COLORS.line,
                }}
              >
                <Txt size={12} weight="semi" color={active ? COLORS.accent : COLORS.muted}>
                  {item}
                </Txt>
              </Pressable>
            );
          })}
        </Row>
      ) : null}

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {loading ? (
        <SkeletonList rows={4} height={90} />
      ) : visible.length === 0 ? (
        <Empty title="مفيش نتائج" hint="جرّب تغيّر الفلتر أو الكلمة" />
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
