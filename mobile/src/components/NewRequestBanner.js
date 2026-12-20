// A request that lands while the driver is looking at something else.
//
// The requests list lives on the driver's home screen. A driver on his account
// screen, in a chat, or reading his documents had no way of knowing a customer
// had just asked for a ride: the list was refreshing behind a screen he was not
// on, and the request went to whichever captain happened to be looking. He loses
// the fare and the rider waits for nothing.
//
// This is a strip, not a screen: it appears over whatever he is reading, names
// the trip and the offered price, and one tap opens the request. It only fires
// for a driver who is approved and online — the same two conditions that put him
// in front of customers — and it stays out of the way on the two screens that
// already show the request (his home and a request page).

import { useRouter, useSegments } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from './Icon';
import { Txt } from './ui';
import { getDriverLocation, getRide } from '../lib/api';
import { useAuth } from '../lib/auth';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { money } from '../lib/format';
import { realtimeChannel, supabase } from '../lib/supabase';

const VISIBLE_MS = 60000;

export default function NewRequestBanner() {
  const { driver } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [ride, setRide] = useState(null);
  const hideRef = useRef(null);
  const shownIdRef = useRef(null);

  const approved = driver?.status === 'approved';
  // The two screens that already show the request do not need a strip over them:
  // the driver home (the list) and a request page. Read from the router's own
  // segments, the way the root layout reads where it is.
  const inDriverArea = segments[0] === 'driver';
  const covered = inDriverArea && (segments[1] === undefined || segments[1] === 'request');

  useEffect(() => {
    if (!approved || !driver?.id) return undefined;
    const channel = realtimeChannel('driver-new-request')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rides' }, async (payload) => {
        const row = payload?.new;
        if (!row || row.status !== 'requested') return;
        // A driver who is not on the map is not being offered rides; a strip for
        // one he cannot take would be noise.
        const place = await getDriverLocation(driver.id).catch(() => null);
        if (!place?.is_online) return;
        const full = await getRide(row.id).catch(() => null);
        if (!full || full.status !== 'requested') return;
        shownIdRef.current = full.id;
        setRide(full);
      })
      // The request he is being shown can leave 'requested' while the strip is
      // up — the rider cancels, or another captain takes it. A strip for a ride
      // that is gone sends him to a dead page, so it goes with it.
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rides' }, (payload) => {
        const row = payload?.new;
        if (!row || !shownIdRef.current || row.id !== shownIdRef.current) return;
        if (row.status !== 'requested') {
          shownIdRef.current = null;
          setRide(null);
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [approved, driver?.id]);

  useEffect(() => {
    if (!ride) return undefined;
    hideRef.current = setTimeout(() => setRide(null), VISIBLE_MS);
    return () => {
      if (hideRef.current) clearTimeout(hideRef.current);
    };
  }, [ride]);

  if (!ride || !approved || covered) return null;

  const open = () => {
    const id = ride.id;
    shownIdRef.current = null;
    setRide(null);
    router.push(`/driver/request/${id}`);
  };

  return (
    <Pressable
      onPress={open}
      style={[styles.strip, { marginTop: insets.top + SPACE.xs }]}
      accessibilityRole="button"
      accessibilityLabel="مشوار جديد"
      testID="new-request-banner"
    >
      <View style={styles.icon}>
        <Icon name="car-sport-outline" size={18} color={COLORS.onPrimary} />
      </View>
      <View style={{ flex: 1, alignItems: 'flex-end' }}>
        <Txt variant="bodyStrong" color={COLORS.onPrimary}>
          مشوار جديد — دوس تشوفه
        </Txt>
        <Txt variant="caption" color={COLORS.onPrimary} numberOfLines={1} style={{ marginTop: 2 }}>
          من {ride.pickup_text || 'مكان الاستلام'} إلى {ride.drop_text || 'الوصول'}
          {Number(ride.offered_price) > 0 ? ` · ${money(ride.offered_price)}` : ''}
        </Txt>
      </View>
      <Pressable onPress={() => setRide(null)} hitSlop={12} accessibilityLabel="اقفل التنبيه">
        <Icon name="close-circle-outline" size={20} color={COLORS.onPrimary} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A card that floats over the screen, not a bar welded to the top edge: a bar
  // there reads as the screen's own header gone wrong, because it covers the
  // title of whatever he was reading.
  strip: {
    position: 'absolute',
    top: 0,
    left: SPACE.sm,
    right: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.lg,
    zIndex: 50,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
});
