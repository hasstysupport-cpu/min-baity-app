import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, TextInput, View, ScrollView } from 'react-native';

import LiveMap from '../../components/LiveMap';
import PromoCarousel from '../../components/PromoCarousel';
import { ActionCard, ActionRow } from '../../components/ActionCard';
import ProviderCard from '../../components/ProviderCard';
import Screen from '../../components/Screen';
import { Card, Empty, ErrorNote, Row, SkeletonList, Txt } from '../../components/ui';
import { getNearbyDrivers, getPromos, getProviders } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FONTS, FUWWAH, RADIUS, SPACE } from '../../lib/constants';
import { BANNERS } from '../../lib/promos';
import { toBanner } from '../../lib/promoRoute';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';
import { supabase } from '../../lib/supabase';
import Icon from '../../components/Icon';

// His launcher artwork, small, in the corner of the header.
const APP_MARK = require('../../../assets/images/app-mark.png');

export default function HomeScreen() {
  const [tappedDriver, setTappedDriver] = useState(null);
  const router = useRouter();
  const { profile } = useAuth();

  const [providers, setProviders] = useState([]);
  const [banners, setBanners] = useState(BANNERS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const providerRows = await getProviders();
      setProviders(providerRows || []);

      // Banners come from the admin panel. If the table is empty or the read
      // fails, the seeded demo banners stay on screen instead of a blank strip.
      const promoRows = await getPromos().catch(() => []);
      if (promoRows && promoRows.length) setBanners(promoRows.map(toBanner));
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب البيانات دلوقتي');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const { markers } = useNearbyDrivers();


  const topProviders = providers.slice(0, 10);

  const tiles = [
    { label: 'مواصلات', icon: 'car-outline', onPress: () => router.push('/ride/new') },
    { label: 'أكل', icon: 'fast-food-outline', onPress: () => router.push('/search?type=restaurant') },
    { label: 'محلات', icon: 'cart-outline', onPress: () => router.push('/search?type=shop') },
    { label: 'حرفيين', icon: 'construct-outline', onPress: () => router.push('/services?type=craftsman') },
    { label: 'مدرسين', icon: 'school-outline', onPress: () => router.push('/services?type=teacher') },
  ];

  return (
    <Screen
      leading={<Image source={APP_MARK} style={styles.mark} resizeMode="contain" />}
      title={`أهلاً${profile?.full_name ? ' ' + profile.full_name.split(' ')[0] : ''}`}
      subtitle="فوه بين إيديك"
      scroll
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        load();
      }}
    >
      {/* The banners sit at the very top, the way a telecom app leads with its
          current campaign, then the three big actions, then the rest. */}
      <PromoCarousel items={banners} />

      <View style={styles.searchBar}>
        <Icon name="search-outline" size={16} color={COLORS.faint} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="بتدور على إيه؟"
          placeholderTextColor={COLORS.faint}
          returnKeyType="search"
          onSubmitEditing={() =>
            router.push(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : '/search')
          }
          style={styles.searchInput}
        />
      </View>

      <ActionCard
        wide
        title="اطلب توك توك"
        subtitle="مشوارك في دقيقتين، أرخص من التاكسي"
        icon="car-sport-outline"
        tone={COLORS.warn}
        href="/ride/new?vehicle=tuktuk"
      />
      <ActionRow>
        <ActionCard
          title="اطلب مشوارك"
          subtitle="عربية توصلك"
          icon="car-outline"
          tone={COLORS.accent}
          href="/ride/new?vehicle=car"
        />
        <ActionCard
          title="اطلب ديليفري"
          subtitle="أكل من أي مطعم"
          icon="fast-food-outline"
          tone={COLORS.ink}
          href="/search?type=restaurant"
        />
      </ActionRow>

      <View style={styles.tiles}>
        {tiles.map((tile) => (
          <Pressable
            key={tile.label}
            onPress={tile.onPress}
            style={({ pressed }) => [styles.tile, pressed && { opacity: 0.85 }]}
          >
            <Icon name={tile.icon} size={24} color={COLORS.accent} />
            <Txt size={12} weight="semi" align="center" style={{ marginTop: 6 }}>
              {tile.label}
            </Txt>
          </Pressable>
        ))}
      </View>

      <Card style={{ padding: SPACE.md, marginTop: SPACE.lg }}>
        <Row style={{ justifyContent: 'space-between', marginBottom: SPACE.sm }}>
          <Txt size={14} weight="semi">
            سواقين قريبين منك
          </Txt>
          <Txt size={12} color={COLORS.muted}>
            {markers.length} متاح
          </Txt>
        </Row>
        <LiveMap
          height={190}
          markers={markers}
          fit={markers}
          center={FUWWAH}
          zoom={14}
          interactive={false}
          onMarkerTap={(marker) => setTappedDriver(marker)}
        />
        {tappedDriver ? (
          <Txt size={11} weight="semi" color={COLORS.accent} style={{ marginTop: SPACE.xs }}>
            {tappedDriver.label}
          </Txt>
        ) : null}
        <Txt size={11} color={COLORS.faint} style={{ marginTop: SPACE.sm }}>
          الحركة دي حقيقية على الخريطة، السواقين بيانات تجريبية
        </Txt>
      </Card>

      <Row style={{ justifyContent: 'space-between', marginTop: SPACE.xl, marginBottom: SPACE.md }}>
        <Txt size={16} weight="bold">
          الأقرب والأعلى تقييم
        </Txt>
        <Pressable onPress={() => router.push('/search')}>
          <Txt size={13} color={COLORS.accent} weight="semi">
            الكل
          </Txt>
        </Pressable>
      </Row>

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {loading ? (
        <SkeletonList rows={4} height={90} />
      ) : topProviders.length === 0 ? (
        <Empty
          title="مفيش مقدمين خدمة لسه"
          hint="شغّل node scripts/seed.mjs علشان تملأ البيانات التجريبية"
        />
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: SPACE.md, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xs }}
          style={{ marginHorizontal: -SPACE.xs }}
        >
          {topProviders.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              variant="hero"
              onPress={() => router.push(`/provider/${provider.id}`)}
            />
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  mark: { width: 42, height: 41 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    minHeight: 50,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 15,
    color: COLORS.ink,
    textAlign: 'right',
    writingDirection: 'rtl',
    paddingVertical: SPACE.sm,
  },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.lg },
  tile: {
    width: '31.5%',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    paddingVertical: SPACE.lg,
    alignItems: 'center',
  },
});
