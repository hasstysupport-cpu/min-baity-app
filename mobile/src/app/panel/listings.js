import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import { Card, Empty, ErrorNote, Row, SkeletonList, Txt } from '../../components/ui';
import { deleteListing, getMyProvider, getProviderListings, upsertListing } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';
import Icon from '../../components/Icon';

export default function ListingsScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [provider, setProvider] = useState(null);
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const row = await getMyProvider(user.id);
      setProvider(row || null);
      if (row) {
        const rows = await getProviderListings(row.id);
        setListings(rows || []);
      }
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب المنتجات');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <Screen title="منتجاتي" back>
        <SkeletonList rows={3} height={80} />
      </Screen>
    );
  }

  if (!provider) {
    return (
      <Screen title="منتجاتي" back>
        <Empty title="مفيش نشاط مرتبط بحسابك" hint="سجّل كمقدم خدمة الأول" />
      </Screen>
    );
  }

  return (
    <Screen
      title="منتجاتي"
      subtitle={`${listings.length} حاجة معروضة`}
      back
      footer={<Button label="ضيف حاجة جديدة" onPress={() => router.push('/panel/listing')} />}
    >
      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {listings.length === 0 ? (
        <Empty title="مفيش حاجات لسه" hint="ضيف أول منتج أو وجبة" />
      ) : (
        listings.map((listing) => (
          <Card key={listing.id} style={{ marginBottom: SPACE.sm }}>
            <Row style={{ gap: SPACE.md }}>
              {listing.image_url ? (
                <Image
                  source={{ uri: listing.image_url }}
                  style={{ width: 64, height: 64, borderRadius: RADIUS.sm }}
                />
              ) : (
                <View
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: RADIUS.sm,
                    backgroundColor: COLORS.bg,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="cube-outline" size={18} />
                </View>
              )}

              <View style={{ flex: 1 }}>
                <Txt size={14} weight="semi" numberOfLines={2}>
                  {listing.title}
                </Txt>
                <Txt size={13} color={COLORS.accent} style={{ marginTop: 2 }}>
                  {money(listing.price)}
                </Txt>
              </View>
            </Row>

            <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
              <Pressable
                onPress={async () => {
                  await upsertListing({ id: listing.id, available: !listing.available });
                  load();
                }}
              >
                <Txt size={12} color={listing.available ? COLORS.ok : COLORS.faint} weight="semi">
                  {listing.available ? 'متاح — اقفله' : 'مش متاح — افتحه'}
                </Txt>
              </Pressable>

              <Row style={{ gap: SPACE.lg }}>
                <Pressable onPress={() => router.push(`/panel/listing?id=${listing.id}`)}>
                  <Txt size={12} color={COLORS.accent} weight="semi">
                    تعديل
                  </Txt>
                </Pressable>
                <Pressable
                  onPress={async () => {
                    await deleteListing(listing.id);
                    load();
                  }}
                >
                  <Txt size={12} color={COLORS.danger} weight="semi">
                    امسح
                  </Txt>
                </Pressable>
              </Row>
            </Row>
          </Card>
        ))
      )}
    </Screen>
  );
}
