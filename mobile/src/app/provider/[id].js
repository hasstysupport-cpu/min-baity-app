// The restaurant page, built to his approved design.
//
// Shape: the cover photo runs edge to edge behind the round back and share
// buttons, the cream sheet rises over it with the name, the meta line and the
// order rules, then one wide card per dish with its photo, its description, its
// price and the teal add button, and the cart bar sits on top of everything.
//
// The same file serves restaurants, shops, craftsmen and teachers: a service
// provider has no cart, so the footer becomes the booking button it always was.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import Icon, { typeIcon } from '../../components/Icon';
import Photo from '../../components/Photo';
import Screen from '../../components/Screen';
import { Card, Empty, ErrorNote, SkeletonList, Stars, Txt } from '../../components/ui';
import { getProvider } from '../../lib/api';
import { useCart } from '../../lib/cart';
import { COLORS, PROVIDER_TYPE_LABEL, RADIUS, SPACE } from '../../lib/constants';
import { formatDate, money } from '../../lib/format';

const ELEV = {
  elevation: 8,
  shadowColor: '#1F2328',
  shadowOpacity: 0.14,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 8 },
};

export default function ProviderScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { cart, add, count, subtotal } = useCart();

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

  // Only the cart that belongs to this provider shows on this page, so the bar
  // can never claim a total that came from somewhere else.
  const mine = cart.providerId === provider.id;
  const barCount = mine ? count : 0;
  const barTotal = mine ? subtotal : 0;

  const quantityOf = (listingId) => {
    if (!mine) return 0;
    const row = cart.items.find((item) => item.listingId === listingId);
    return row ? row.qty : 0;
  };

  // Plain values, not hooks: this runs after the loading and error returns
  // above, and a hook down here would change the hook count between renders
  // and crash the screen with "Rendered more hooks than during the previous
  // render" the moment the data lands. That is exactly how it died on the
  // emulator before this line was moved.
  const metaParts = [];
  if (Number(provider.rating) > 0) {
    metaParts.push(`${Number(provider.rating).toFixed(1)} (${Number(provider.rating_count || 0)} تقييم)`);
  }
  if (Number(provider.delivery_fee) > 0) metaParts.push(`توصيل ${money(provider.delivery_fee)}`);
  const meta = metaParts.join(' · ');

  const shareProvider = async () => {
    try {
      await Share.share({
        message: `${provider.name} على من بيتي${provider.areas?.name ? ' · ' + provider.areas.name : ''}`,
      });
    } catch {
      // Sharing was dismissed; nothing to report.
    }
  };

  const coverHeight = Math.round(Math.min(width, 520) * 0.72);

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: isService ? SPACE.xxl : 120 }}
      >
        <View style={{ height: coverHeight }}>
          <Photo
            uri={provider.cover_url}
            style={{ width: '100%', height: '100%' }}
            icon={typeIcon(provider.type)}
            iconSize={44}
          />

          <Pressable
            onPress={() => router.back()}
            style={[styles.circle, { top: insets.top + SPACE.sm, right: SPACE.md }]}
            accessibilityLabel="رجوع"
          >
            <Icon name="chevron-forward" size={20} color={COLORS.ink} />
          </Pressable>

          <Pressable
            onPress={shareProvider}
            style={[styles.circle, { top: insets.top + SPACE.sm, left: SPACE.md }]}
            accessibilityLabel="شارك"
          >
            <Icon name="share-social-outline" size={19} color={COLORS.ink} />
          </Pressable>

          <View style={styles.openBadge}>
            <View
              style={[
                styles.openDot,
                { backgroundColor: provider.is_open ? COLORS.ok : COLORS.danger },
              ]}
            />
            <Txt size={11} weight="semi" color={COLORS.ink}>
              {provider.is_open ? 'مفتوح دلوقتي' : 'مقفول دلوقتي'}
            </Txt>
          </View>
        </View>

        {/* cream sheet */}
        <View style={styles.sheet}>
          <Txt size={22} weight="bold" numberOfLines={2}>
            {provider.name}
          </Txt>

          <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
            {[PROVIDER_TYPE_LABEL[provider.type] || provider.type, provider.areas?.name]
              .filter(Boolean)
              .join(' · ')}
          </Txt>

          {meta ? (
            <View style={styles.metaRow}>
              <Icon name="star" size={12} color={COLORS.orange} />
              <Txt size={12} color={COLORS.ink} weight="semi">
                {meta}
              </Txt>
            </View>
          ) : null}

          {provider.bio ? (
            <Txt size={12} color={COLORS.muted} style={{ marginTop: SPACE.sm }} numberOfLines={3}>
              {provider.bio}
            </Txt>
          ) : null}

          <View style={styles.ruleRow}>
            {Number(provider.min_order) > 0 ? (
              <View style={styles.rule}>
                <Txt size={11} weight="semi" color={COLORS.ink}>
                  أقل طلب {money(provider.min_order)}
                </Txt>
              </View>
            ) : null}
            {Number(provider.delivery_fee) > 0 ? (
              <View style={styles.rule}>
                <Txt size={11} weight="semi" color={COLORS.ink}>
                  توصيل {money(provider.delivery_fee)}
                </Txt>
              </View>
            ) : null}
            {Number(provider.base_price) > 0 ? (
              <View style={styles.rule}>
                <Txt size={11} weight="semi" color={COLORS.ink}>
                  يبدأ من {money(provider.base_price)}
                </Txt>
              </View>
            ) : null}
          </View>

          {provider.subjects?.length ? (
            <Txt size={12} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
              بيدرّس: {provider.subjects.join(' · ')}
              {provider.stages?.length ? ` (${provider.stages.join(' · ')})` : ''}
            </Txt>
          ) : null}
        </View>

        {isService ? null : (
          <View style={{ paddingHorizontal: SPACE.lg, paddingTop: SPACE.md }}>
            <Txt size={16} weight="bold" style={{ marginBottom: SPACE.md }}>
              {provider.type === 'restaurant' ? 'الأكل' : 'المنتجات'}
            </Txt>

            {listings.length === 0 ? (
              <Empty title="مفيش حاجات معروضة دلوقتي" />
            ) : (
              listings.map((listing) => {
                const qty = quantityOf(listing.id);
                return (
                  <Pressable
                    key={listing.id}
                    onPress={() => router.push(`/listing/${listing.id}`)}
                    style={[styles.dish, !listing.available && { opacity: 0.55 }]}
                  >
                    <Photo
                      uri={listing.image_url}
                      style={styles.dishPhoto}
                      icon={typeIcon(provider.type)}
                      iconSize={24}
                    />

                    <View style={{ flex: 1, paddingStart: SPACE.sm }}>
                      <Txt size={14} weight="bold" numberOfLines={1}>
                        {listing.title}
                      </Txt>
                      {listing.description ? (
                        <Txt size={11} color={COLORS.muted} numberOfLines={2} style={{ marginTop: 2 }}>
                          {listing.description}
                        </Txt>
                      ) : null}

                      <View style={styles.dishFoot}>
                        <Txt size={14} weight="bold" color={COLORS.ink}>
                          {money(listing.price)}
                        </Txt>

                        {listing.available ? (
                          <Pressable
                            onPress={() => add(provider, listing)}
                            style={styles.plus}
                            accessibilityLabel={`أضف ${listing.title}`}
                          >
                            {qty > 0 ? (
                              <Txt size={12} weight="bold" color="#FFFFFF">
                                {qty}
                              </Txt>
                            ) : (
                              <Icon name="add" size={18} color="#FFFFFF" />
                            )}
                          </Pressable>
                        ) : (
                          <Txt size={11} color={COLORS.danger} weight="semi">
                            خلص
                          </Txt>
                        )}
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        )}

        <View style={{ paddingHorizontal: SPACE.lg, paddingTop: SPACE.lg }}>
          <Txt size={16} weight="bold" style={{ marginBottom: SPACE.md }}>
            آراء الناس
          </Txt>

          {reviews.length === 0 ? (
            <Empty title="مفيش تقييمات لسه" hint="كن أول واحد يقيّم" />
          ) : (
            reviews.map((review) => (
              <Card key={review.id} style={{ marginBottom: SPACE.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Stars value={review.rating} />
                  <Txt size={11} color={COLORS.faint}>
                    {formatDate(review.created_at)}
                  </Txt>
                </View>
                {review.comment ? (
                  <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
                    {review.comment}
                  </Txt>
                ) : null}
              </Card>
            ))
          )}
        </View>
      </ScrollView>

      {isService ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + SPACE.sm }]}>
          <Button
            label={provider.type === 'teacher' ? 'احجز حصة' : 'اطلب خدمة'}
            onPress={() => router.push(`/service/${provider.id}`)}
          />
        </View>
      ) : barCount > 0 ? (
        <View style={[styles.cartBar, { paddingBottom: insets.bottom + SPACE.sm }]}>
          <Pressable onPress={() => router.push('/cart')} style={styles.cartBtn}>
            <Txt size={14} weight="bold" color="#FFFFFF">
              أضف للسلة
            </Txt>
          </Pressable>

          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={16} weight="bold">
              {money(barTotal)}
            </Txt>
            <Txt size={10} color={COLORS.muted}>
              {Number(provider.delivery_fee) > 0 ? `+ توصيل ${money(provider.delivery_fee)}` : 'من غير توصيل'}
            </Txt>
          </View>

          <View style={styles.countChip}>
            <Txt size={13} weight="bold" color={COLORS.accent}>
              {barCount}
            </Txt>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },

  circle: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...ELEV,
  },
  openBadge: {
    position: 'absolute',
    bottom: 26,
    right: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
  },
  openDot: { width: 7, height: 7, borderRadius: 4 },

  sheet: {
    marginTop: -22,
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: SPACE.sm },
  ruleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.xs, marginTop: SPACE.md },
  rule: {
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    backgroundColor: COLORS.bg,
  },

  dish: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.sm,
    marginBottom: SPACE.sm,
    ...ELEV,
  },
  dishPhoto: { width: 92, height: 92, borderRadius: 14 },
  dishFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.sm,
  },
  plus: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },

  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  cartBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  cartBtn: {
    flex: 1.2,
    height: 52,
    borderRadius: 16,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countChip: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
