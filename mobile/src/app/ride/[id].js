import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import Button from '../../components/Button';
import LiveMap from '../../components/LiveMap';
import Screen from '../../components/Screen';
import { Card, Chip, ErrorNote, Loading, Row, Txt } from '../../components/ui';
import { acceptRideOffer, cancelRide, getDriverLocation, getRide, getRideOffers } from '../../lib/api';
import { COLORS, FUWWAH, RADIUS, RIDE_STATUS_LABEL, SPACE } from '../../lib/constants';
import { money } from '../../lib/format';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';
import { realtimeChannel, supabase } from '../../lib/supabase';

export default function RideScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();

  const [ride, setRide] = useState(null);
  const [offers, setOffers] = useState([]);
  const [driverPoint, setDriverPoint] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const driverIdRef = useRef(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const row = await getRide(id);
      setRide(row);
      driverIdRef.current = row?.driver_id || null;

      if (row?.status === 'requested') {
        const offerRows = await getRideOffers(id);
        setOffers(offerRows || []);
      }

      if (row?.driver_id) {
        const location = await getDriverLocation(row.driver_id);
        if (location) setDriverPoint({ lat: location.lat, lng: location.lng });
      }
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب المشوار');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime: the ride row, its offers, and the driver's position.
  useEffect(() => {
    if (!id) return undefined;

    const channel = realtimeChannel(`ride-${id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'rides', filter: `id=eq.${id}` },
        (payload) => {
          setRide((current) => ({ ...current, ...payload.new }));
          if (payload.new?.driver_id) driverIdRef.current = payload.new.driver_id;
        },
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'ride_offers', filter: `ride_id=eq.${id}` },
        () => {
          getRideOffers(id)
            .then((rows) => setOffers(rows || []))
            .catch(() => {});
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'driver_locations' },
        (payload) => {
          if (!driverIdRef.current) return;
          if (payload.new?.driver_id !== driverIdRef.current) return;
          setDriverPoint({ lat: payload.new.lat, lng: payload.new.lng });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id]);

  const accept = async (offer) => {
    setBusy(true);
    setError('');
    try {
      const updated = await acceptRideOffer(id, offer);
      if (!updated) {
        setError('العرض ده مش متاح خلاص، جرّب عرض تاني');
        await load();
      } else {
        setRide((current) => ({ ...current, ...updated }));
      }
    } catch (caught) {
      setError(caught.message || 'مش عارفين نقبل العرض');
    } finally {
      setBusy(false);
    }
  };

  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0, source: 'none' });

  // The road route for this ride. It only depends on the two ends of the trip,
  // so it is fetched once per pickup/drop pair and reused while the captain
  // moves along it.
  useEffect(() => {
    let cancelled = false;
    const from = ride?.pickup_lat ? { lat: ride.pickup_lat, lng: ride.pickup_lng } : null;
    const to = ride?.drop_lat ? { lat: ride.drop_lat, lng: ride.drop_lng } : null;

    if (!from || !to) {
      setRouteInfo({ points: [], distanceM: 0, durationS: 0, source: 'none' });
      return () => {
        cancelled = true;
      };
    }

    fetchRoute(from, to).then((result) => {
      if (!cancelled) setRouteInfo(result);
    });

    return () => {
      cancelled = true;
    };
  }, [ride?.pickup_lat, ride?.pickup_lng, ride?.drop_lat, ride?.drop_lng]);

  const markers = [];
  if (ride?.pickup_lat) {
    markers.push({ id: 'pickup', lat: ride.pickup_lat, lng: ride.pickup_lng, type: 'pickup', label: ride.pickup_text || 'الاستلام' });
  }
  if (ride?.drop_lat) {
    markers.push({ id: 'drop', lat: ride.drop_lat, lng: ride.drop_lng, type: 'drop', label: ride.drop_text || 'الوصول' });
  }
  if (driverPoint) {
    markers.push({ id: 'driver', lat: driverPoint.lat, lng: driverPoint.lng, type: 'driver', label: ride?.providers?.name || 'الكابتن' });
  }

  if (loading) {
    return (
      <Screen title="المشوار" back>
        <Loading label="بندور على مشوارك" />
      </Screen>
    );
  }

  if (!ride) {
    return (
      <Screen title="المشوار" back>
        <ErrorNote message={error || 'المشوار مش موجود'} onRetry={load} />
      </Screen>
    );
  }

  const statusLabel = RIDE_STATUS_LABEL[ride.status] || ride.status;
  const showOffers = ride.status === 'requested';

  return (
    <Screen
      title={statusLabel}
      subtitle={`${ride.pickup_text || 'مكان الاستلام'} ← ${ride.drop_text || 'الوصول'}`}
      back
      footer={
        ride.status === 'requested' ? (
          <Button
            label="إلغاء المشوار"
            variant="danger"
            onPress={async () => {
              await cancelRide(id);
              router.back();
            }}
          />
        ) : ride.status === 'completed' ? (
          <Button label="قيّم الكابتن" onPress={() => router.push(`/provider/${ride.driver_id}`)} />
        ) : ride.providers?.phone ? (
          <Button label={`اتصل بـ ${ride.providers.name}`} onPress={() => Linking.openURL(`tel:${ride.providers.phone}`)} />
        ) : null
      }
    >
      <Card style={{ padding: SPACE.md }}>
        <LiveMap
          height={250}
          markers={markers}
          route={routeInfo.points}
          routeEnds={false}
          center={
            driverPoint
              ? { lat: driverPoint.lat, lng: driverPoint.lng }
              : ride.pickup_lat
                ? { lat: ride.pickup_lat, lng: ride.pickup_lng }
                : FUWWAH
          }
          zoom={15}
          interactive={false}
        />
        <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
          <Row gap={SPACE.xs}>
            <Chip label={statusLabel} tone={ride.status === 'completed' ? 'ok' : 'accent'} />
            {routeInfo.points.length > 1 ? (
              <Chip
                label={[formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)].filter(Boolean).join(' · ')}
                tone="neutral"
              />
            ) : null}
          </Row>
          <Txt size={16} weight="bold" color={COLORS.accent}>
            {money(ride.final_price || ride.offered_price)}
          </Txt>
        </Row>
      </Card>

      {ride.providers ? (
        <Card style={{ marginTop: SPACE.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <Txt size={15} weight="semi">
                {ride.providers.name}
              </Txt>
              <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
                {ride.providers.vehicle_type === 'tuktuk' ? 'توك توك' : 'عربية'}
              </Txt>
            </View>
            <Txt size={12} color={COLORS.muted}>
              {statusLabel}
            </Txt>
          </Row>
        </Card>
      ) : null}

      {error ? (
        <View style={{ marginTop: SPACE.md }}>
          <ErrorNote message={error} />
        </View>
      ) : null}

      {showOffers ? (
        <View style={{ marginTop: SPACE.lg }}>
          <Txt size={16} weight="bold" style={{ marginBottom: SPACE.sm }}>
            العروض اللي وصلت
          </Txt>

          {offers.length === 0 ? (
            <Card>
              <Row style={{ gap: SPACE.sm }}>
                <Txt size={16}>⏳</Txt>
                <Txt size={13} color={COLORS.muted} style={{ flex: 1 }}>
                  بنبعت طلبك للسواقين القريبين، العروض بتوصل في ثواني
                </Txt>
              </Row>
            </Card>
          ) : (
            offers.map((offer) => (
              <Card key={offer.id} style={{ marginBottom: SPACE.sm }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Txt size={15} weight="semi">
                      {offer.providers?.name || 'سواق'}
                    </Txt>
                    <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
                      يوصلك في {offer.eta_min} دقيقة
                      {offer.providers?.rating ? ` · تقييم ${Number(offer.providers.rating).toFixed(1)}` : ''}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-start' }}>
                    <Txt size={16} weight="bold" color={COLORS.accent}>
                      {money(offer.price)}
                    </Txt>
                  </View>
                </Row>
                <Button
                  label="اقبل العرض"
                  size="sm"
                  onPress={() => accept(offer)}
                  loading={busy}
                  style={{ marginTop: SPACE.md }}
                />
              </Card>
            ))
          )}
        </View>
      ) : null}
    </Screen>
  );
}
