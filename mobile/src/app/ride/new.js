import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import AreaPicker from '../../components/AreaPicker';
import Button from '../../components/Button';
import LiveMap from '../../components/LiveMap';
import Screen from '../../components/Screen';
import { Card, ErrorNote, Row, Txt } from '../../components/ui';
import { createRide, getAreas } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FUWWAH, RADIUS, SPACE, VEHICLES } from '../../lib/constants';
import { money } from '../../lib/format';
import { useNearbyDrivers } from '../../lib/useNearbyDrivers';
import { fetchRoute, formatDistance, formatDuration } from '../../lib/route';

export default function NewRideScreen() {
  const router = useRouter();
  const { user } = useAuth();
  // The home action cards deep-link here with the vehicle already chosen.
  const params = useLocalSearchParams();

  const [areas, setAreas] = useState([]);
  const [vehicle, setVehicle] = useState(VEHICLES.some((v) => v.id === params.vehicle) ? params.vehicle : 'tuktuk');
  const [pickup, setPickup] = useState(null);
  const [drop, setDrop] = useState(null);
  const [price, setPrice] = useState(20);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAreas()
      .then((rows) => {
        setAreas(rows || []);
        if (rows?.length > 0) setPickup(rows[0]);
      })
      .catch((caught) => setError(caught.message));
  }, []);

  useEffect(() => {
    const chosen = VEHICLES.find((item) => item.id === vehicle);
    setPrice(chosen ? chosen.base + 5 : 20);
  }, [vehicle]);

  const useMyLocation = async () => {
    setError('');
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError('من غير إذن الموقع، اختار منطقتك من القائمة');
        return;
      }

      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setPickup({
        id: 'me',
        name: 'موقعي الحالي',
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        zone: 1,
      });
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب موقعك، اختار المنطقة من القائمة');
    } finally {
      setLocating(false);
    }
  };

  // Nearby captains ride along with the trip markers, so the customer sees who
  // is around before sending the request.
  const { markers: driverMarkers } = useNearbyDrivers();

  const markers = useMemo(() => {
    const list = [...driverMarkers];
    if (pickup?.lat) list.push({ id: 'pickup', lat: pickup.lat, lng: pickup.lng, type: 'pickup', label: 'الاستلام' });
    if (drop?.lat) list.push({ id: 'drop', lat: drop.lat, lng: drop.lng, type: 'drop', label: 'الوصول' });
    return list;
  }, [driverMarkers, pickup, drop]);

  const [routeInfo, setRouteInfo] = useState({ points: [], distanceM: 0, durationS: 0, source: 'none' });

  // Recompute the driving line whenever the pickup or the drop changes, so the
  // map always shows the road route for the trip being ordered.
  useEffect(() => {
    let cancelled = false;

    if (!pickup?.lat || !pickup?.lng || !drop?.lat || !drop?.lng) {
      setRouteInfo({ points: [], distanceM: 0, durationS: 0, source: 'none' });
      return () => {
        cancelled = true;
      };
    }

    fetchRoute(pickup, drop).then((result) => {
      if (!cancelled) setRouteInfo(result);
    });

    return () => {
      cancelled = true;
    };
  }, [pickup?.lat, pickup?.lng, drop?.lat, drop?.lng]);

  const submit = async () => {
    setError('');

    if (!user?.id) {
      setError('لازم تسجل دخول الأول');
      return;
    }
    if (!pickup?.lat || !drop?.lat) {
      setError('اختار مكان الاستلام والوصول');
      return;
    }

    setBusy(true);
    try {
      const ride = await createRide({
        customerId: user.id,
        vehicle,
        pickup: { lat: pickup.lat, lng: pickup.lng, text: pickup.name },
        drop: { lat: drop.lat, lng: drop.lng, text: drop.name },
        offeredPrice: price,
      });
      router.replace(`/ride/${ride.id}`);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نطلب المشوار دلوقتي');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="مشوار جديد"
      subtitle="قولنا رايح فين وعايز تدفع كام"
      back
      footer={<Button label="اطلب المشوار" onPress={submit} loading={busy} />}
    >
      <Txt size={13} weight="semi" color={COLORS.muted} style={{ marginBottom: SPACE.sm }}>
        تركب إيه؟
      </Txt>
      <Row style={{ gap: SPACE.sm, marginBottom: SPACE.lg }}>
        {VEHICLES.map((item) => {
          const active = vehicle === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setVehicle(item.id)}
              style={{
                flex: 1,
                padding: SPACE.md,
                borderRadius: RADIUS.md,
                borderWidth: 1,
                borderColor: active ? COLORS.accent : COLORS.line,
                backgroundColor: active ? COLORS.accentSoft : COLORS.card,
              }}
            >
              <Txt size={15} weight="semi" color={active ? COLORS.accent : COLORS.ink}>
                {item.label}
              </Txt>
              <Txt size={12} color={COLORS.muted} style={{ marginTop: 2 }}>
                {item.hint}
              </Txt>
            </Pressable>
          );
        })}
      </Row>

      <AreaPicker label="من فين؟" areas={areas} value={pickup} onChange={setPickup} />
      <Button
        label={locating ? 'بندور على موقعك...' : 'استخدم موقعي الحالي'}
        variant="outline"
        size="sm"
        onPress={useMyLocation}
        loading={locating}
        style={{ marginBottom: SPACE.lg }}
      />

      <AreaPicker label="رايح فين؟" areas={areas} value={drop} onChange={setDrop} placeholder="اختار الوصول" />

      <LiveMap
        height={210}
        markers={markers}
        route={routeInfo.points}
        fit={driverMarkers}
        center={pickup?.lat ? { lat: pickup.lat, lng: pickup.lng } : FUWWAH}
        zoom={14}
        onTap={(point) => setDrop({ id: 'tap', name: 'نقطة على الخريطة', lat: point.lat, lng: point.lng, zone: 2 })}
      />
      <Row style={{ justifyContent: 'space-between', marginTop: SPACE.sm }}>
        <Txt size={11} color={COLORS.faint}>
          تقدر تدوس على الخريطة تحدد الوصول
        </Txt>
        {routeInfo.points.length > 1 ? (
          <Txt size={11} weight="semi" color={COLORS.accent}>
            {[formatDistance(routeInfo.distanceM), formatDuration(routeInfo.durationS)].filter(Boolean).join(' · ')}
          </Txt>
        ) : null}
      </Row>

      <Card style={{ marginTop: SPACE.lg }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={14} weight="semi">
            السعر اللي انت عارضه
          </Txt>
          <Txt size={18} weight="bold" color={COLORS.accent}>
            {money(price)}
          </Txt>
        </Row>

        <Row style={{ gap: SPACE.sm, marginTop: SPACE.md, justifyContent: 'space-between' }}>
          <Pressable
            onPress={() => setPrice((current) => Math.max(5, current - 5))}
            style={styles.stepper}
          >
            <Txt size={20} weight="bold">
              −
            </Txt>
          </Pressable>
          <Txt size={12} color={COLORS.muted} align="center" style={{ flex: 1 }}>
            السواقين بيعرضوا حوالين السعر ده، وتقدر تختار الأنسب
          </Txt>
          <Pressable onPress={() => setPrice((current) => current + 5)} style={styles.stepper}>
            <Txt size={20} weight="bold">
              +
            </Txt>
          </Pressable>
        </Row>
      </Card>

      <View style={{ marginTop: SPACE.md }}>
        <ErrorNote message={error} />
      </View>
    </Screen>
  );
}

const styles = {
  stepper: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
};
