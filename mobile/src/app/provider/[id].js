import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import { Card, Divider, Empty, ErrorNote, Row, SkeletonList, Stars, Txt } from '../../components/ui';
import { getProvider } from '../../lib/api';
import { COLORS, PROVIDER_TYPE_LABEL, RADIUS, SPACE } from '../../lib/constants';
import { formatDate, money } from '../../lib/format';
import Icon, { typeIcon } from '../../components/Icon';
import Photo from '../../components/Photo';

export default function ProviderScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getProvider(id);
      setData(result);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نفتح الصفحة');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <Screen title="بنجهّز الصفحة" back>
        <SkeletonList rows={4} height={90} />
      </Screen>
    );
  }

  if (error || !data) {
    return (
      <Screen title="المقدم" back>
        <ErrorNote message={error || 'الصفحة مش موجودة'} onRetry={load} />
      </Screen>
    );
  }

  const { provider, listings, reviews } = data;
  const isService = provider.type === 'craftsman' || provider.type === 'teacher';

  return (
    <Screen
      title={provider.name}
      subtitle={`${PROVIDER_TYPE_LABEL[provider.type] || provider.type}${provider.areas?.name ? ' · ' + provider.areas.name : ''}`}
      back
      footer={
        isService ? (
          <Button
            label={provider.type === 'teacher' ? 'احجز حصة' : 'اطلب خدمة'}
            onPress={() => router.push(`/service/${provider.id}`)}
          />
        ) : null
      }
    >
      <Photo
        uri={provider.cover_url}
        style={{ width: '100%', height: 160, borderRadius: RADIUS.md, marginBottom: SPACE.md }}
        icon={typeIcon(provider.type)}
        iconSize={34}
      />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Stars value={provider.rating} count={provider.rating_count} size={14} />
          <Txt size={12} color={provider.is_open ? COLORS.ok : COLORS.danger} weight="semi">
            {provider.is_open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'}
          </Txt>
        </Row>

        {provider.bio ? (
          <Txt size={14} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
            {provider.bio}
          </Txt>
        ) : null}

        <Divider />

        <Row style={{ justifyContent: 'space-between' }}>
          {Number(provider.delivery_fee) > 0 ? (
            <Txt size={13} color={COLORS.muted}>
              التوصيل {money(provider.delivery_fee)}
            </Txt>
          ) : (
            <Txt size={13} color={COLORS.muted}>
              خدمة في المكان
            </Txt>
          )}
          {Number(provider.min_order) > 0 ? (
            <Txt size={13} color={COLORS.muted}>
              أقل طلب {money(provider.min_order)}
            </Txt>
          ) : null}
          {Number(provider.base_price) > 0 ? (
            <Txt size={13} color={COLORS.muted}>
              يبدأ من {money(provider.base_price)}
            </Txt>
          ) : null}
        </Row>

        {provider.subjects?.length ? (
          <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
            بيدرّس: {provider.subjects.join(' · ')}
            {provider.stages?.length ? ` (${provider.stages.join(' · ')})` : ''}
          </Txt>
        ) : null}
      </Card>

      {isService ? null : (
        <View style={{ marginTop: SPACE.lg }}>
          <Txt size={16} weight="bold" style={{ marginBottom: SPACE.md }}>
            {provider.type === 'restaurant' ? 'الأكل' : 'المنتجات'}
          </Txt>

          {listings.length === 0 ? (
            <Empty title="مفيش حاجات معروضة دلوقتي" />
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm }}>
              {listings.map((listing) => (
                <Pressable
                  key={listing.id}
                  onPress={() => router.push(`/listing/${listing.id}`)}
                  style={{
                    width: '48%',
                    backgroundColor: COLORS.card,
                    borderWidth: 1,
                    borderColor: COLORS.line,
                    borderRadius: RADIUS.md,
                    overflow: 'hidden',
                    opacity: listing.available ? 1 : 0.5,
                  }}
                >
                  <Photo
                    uri={listing.image_url}
                    style={{ width: '100%', height: 96 }}
                    icon={typeIcon(provider.type)}
                    iconSize={26}
                  />
                  <View style={{ padding: SPACE.sm }}>
                    <Txt size={13} weight="semi" numberOfLines={2}>
                      {listing.title}
                    </Txt>
                    <Row style={{ justifyContent: 'space-between', marginTop: SPACE.xs }}>
                      <Txt size={13} weight="semi" color={COLORS.accent}>
                        {money(listing.price)}
                      </Txt>
                      {!listing.available ? (
                        <Txt size={11} color={COLORS.danger}>
                          خلص
                        </Txt>
                      ) : null}
                    </Row>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}

      <View style={{ marginTop: SPACE.lg }}>
        <Txt size={16} weight="bold" style={{ marginBottom: SPACE.md }}>
          آراء الناس
        </Txt>

        {reviews.length === 0 ? (
          <Empty title="مفيش تقييمات لسه" hint="كن أول واحد يقيّم" />
        ) : (
          reviews.map((review) => (
            <Card key={review.id} style={{ marginBottom: SPACE.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Stars value={review.rating} />
                <Txt size={11} color={COLORS.faint}>
                  {formatDate(review.created_at)}
                </Txt>
              </Row>
              {review.comment ? (
                <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
                  {review.comment}
                </Txt>
              ) : null}
            </Card>
          ))
        )}
      </View>
    </Screen>
  );
}
