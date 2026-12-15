// The driver's home: online or offline, the requests coming in, the trip he is
// on, and what he made today.
//
// Everything here reads real rows. Going online writes his own driver_locations
// row, which is the same table the customer's map and the bots read, so the
// captain appears on the customer's home card the moment he flips the switch.

import * as Location from 'expo-location';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from '../../components/Button';
import Icon from '../../components/Icon';
import { ErrorNote, SectionHead, Txt } from '../../components/ui';
import {
  acceptRideAsDriver,
  getDriverLocation,
  getMyOffers,
  sendRideOffer,
  getDriverActiveRide,
  getDriverCompletedToday,
  getMyDriverProvider,
  getOpenRides,
  putDriverLocation,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { normalizeDigits } from '../../lib/rideUi';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';
import { realtimeChannel, supabase } from '../../lib/supabase';
import { alertNow, askToBeAlerted } from '../../lib/alerts';
import { haversineKm, shortId } from '../../lib/format';

const LOGO = require('../../../assets/images/logo.png');

const TRIP_LABEL = {
  accepted: 'في الطريق للعميل',
  arriving: 'مستني العميل يركب',
  started: 'في المشوار',
};

function distanceText(metres) {
  if (metres === null || metres === undefined) return '';
  if (metres < 1000) return `${Math.round(metres)} متر منك`;
  return `${(metres / 1000).toFixed(1)} كم منك`;
}

export default function DriverHome() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();

  const [provider, setProvider] = useState(null);
  const [online, setOnline] = useState(false);
  const [myPoint, setMyPoint] = useState(null);
  const [openRides, setOpenRides] = useState([]);
  const [activeRide, setActiveRide] = useState(null);
  const [today, setToday] = useState({ count: 0, total: 0 });
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  // My own offers, keyed by ride: the driver names a price and waits for the
  // customer's answer, and can raise or lower it until they agree.
  const [myOffers, setMyOffers] = useState({});
  const [drafts, setDrafts] = useState({});
  // An errand the customer adds mid-trip. On his home screen it used to be
  // invisible until he opened the trip, so the request could sit unanswered.
  const [errandAlert, setErrandAlert] = useState(null);
  const seenErrandRef = useRef(null);
  // The trip he just finished. The trip screen hands the fare over on the way
  // back, so finishing a ride is not silent.
  const [finished, setFinished] = useState(() =>
    params?.finished ? { fare: params.fare || '' } : null,
  );

  const approved = provider?.status === 'approved';

  const watchRef = useRef(null);

  // --- the driver row behind this account --------------------------------
  useEffect(() => {
    let alive = true;
    if (!user?.id) return undefined;

    getMyDriverProvider(user.id)
      .then((row) => {
        if (alive) setProvider(row || null);
      })
      .catch((caught) => {
        if (alive) setError(caught.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [user?.id]);

  const startOfToday = useCallback(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now.toISOString();
  }, []);

  const load = useCallback(async () => {
    if (!provider?.id) return;
    try {
      const [rides, active, done, mine] = await Promise.all([
        getOpenRides(),
        getDriverActiveRide(provider.id),
        getDriverCompletedToday(provider.id, startOfToday()),
        getMyOffers(provider.id),
      ]);
      setMyOffers(
        Object.fromEntries((mine || []).map((row) => [row.ride_id, Number(row.price)])),
      );
      setOpenRides((rides || []).filter((ride) => ride.customer_id !== user?.id));
      setActiveRide(active || null);
      const errandText = active?.errand_text || '';
      const errandPending =
        Boolean(errandText) && (!active?.errand_status || active.errand_status === 'pending');
      const firstLook = seenErrandRef.current === null;
      if (firstLook) {
        seenErrandRef.current = errandText;
        if (errandPending) setErrandAlert({ text: errandText, fee: active.errand_fee, rideId: active.id });
      } else if (!errandPending) {
        seenErrandRef.current = errandText;
        setErrandAlert(null);
      } else if (errandText !== seenErrandRef.current) {
        seenErrandRef.current = errandText;
        setErrandAlert({ text: errandText, fee: active.errand_fee, rideId: active.id });
        alertNow({
          title: 'العميل طالب منك حاجة في السكة',
          body: `${errandText} · وتاخد عليها ${active.errand_fee || 0} ج.م`,
        });
      }
      setToday({
        count: (done || []).length,
        total: (done || []).reduce(
          (sum, ride) => sum + Number(ride.final_price || 0),
          0,
        ),
      });
    } catch (caught) {
      setError(caught.message);
    }
  }, [provider?.id, startOfToday, user?.id]);

  useEffect(() => {
    load();
    // Realtime is the path that matters: a request lands on this screen the
    // moment the customer sends it. The slower poll is only there in case the
    // socket drops on a bad connection.
    const channel = realtimeChannel('driver-requests')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => {
        load();
      })
      .subscribe();
    const timer = setInterval(load, 30000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [load]);

  // --- publishing his position while he is online ------------------------
  const publish = useCallback(
    async (coords) => {
      if (!provider?.id) return;
      try {
        await putDriverLocation(provider.id, {
          lat: coords.latitude,
          lng: coords.longitude,
          heading: coords.heading,
          online: true,
        });
      } catch {
        // A dropped publish is not worth a red banner; the next tick retries.
      }
    },
    [provider?.id],
  );

  // A driver who closed the app while online comes back online: the row on the
  // server is what the customers see, so the switch has to agree with it instead
  // of telling him he is closed while he is still being offered rides.
  useEffect(() => {
    let alive = true;
    if (!provider?.id || provider?.status !== 'approved') return undefined;
    getDriverLocation(provider.id)
      .then(async (row) => {
        if (!alive || !row?.is_online) return;
        setMyPoint({ lat: row.lat, lng: row.lng });
        setOnline(true);
        watchRef.current = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 20 },
          (next) => {
            setMyPoint({ lat: next.coords.latitude, lng: next.coords.longitude });
            publish(next.coords);
          },
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [provider?.id, provider?.status, publish]);

  const startOnline = useCallback(async () => {
    setError('');
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      setError('من غير إذن الموقع مش هنقدر نوصلك بالطلبات');
      return;
    }
    // A fix that never lands used to leave the switch dead with no message at
    // all. Take the last known position when the device has one, and give the
    // live fix a deadline so a dead GPS provider cannot hang the switch.
    let position = null;
    try {
      position = await Location.getLastKnownPositionAsync();
    } catch {
      position = null;
    }
    if (!position) {
      try {
        // High accuracy is what actually asks Android for a GPS fix. The
        // balanced request goes to the fused provider, which on a device with
        // no network location returns nothing at all, so the switch sat there
        // until it timed out.
        position = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('location timeout')), 15000)),
        ]);
      } catch {
        setError('مش لاقي موقعك دلوقتي. اتأكد إن الموقع مفتوح في الموبايل وجرب تاني');
        return;
      }
    }
    const point = { lat: position.coords.latitude, lng: position.coords.longitude };
    setMyPoint(point);
    await publish(position.coords);

    watchRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 20 },
      (next) => {
        setMyPoint({ lat: next.coords.latitude, lng: next.coords.longitude });
        publish(next.coords);
      },
    );
    setOnline(true);
  }, [publish]);

  // The tap is answered at once: the button goes into its pending state before
  // the first thing that can block, so the driver sees that something happened.
  const goOnline = useCallback(async () => {
    if (!provider?.id) return;
    if (provider.status !== 'approved') {
      setError('حسابك لسه مستني تفعيل الإدارة، وبعدها تقدر تفتح الاستقبال');
      return;
    }
    setError('');
    setConnecting(true);
    try {
      await startOnline();
      // One ask, the first time he opens reception: this is the screen where he
      // says he is available for requests.
      askToBeAlerted().catch(() => {});
    } finally {
      setConnecting(false);
    }
  }, [provider?.id, provider?.status, startOnline]);

  const goOffline = useCallback(async () => {
    if (watchRef.current) {
      watchRef.current.remove();
      watchRef.current = null;
    }
    setOnline(false);
    if (provider?.id && myPoint) {
      try {
        await putDriverLocation(provider.id, { ...myPoint, online: false });
      } catch {
        // nothing to show the driver about this
      }
    }
  }, [myPoint, provider?.id]);

  useEffect(
    () => () => {
      if (watchRef.current) watchRef.current.remove();
    },
    [],
  );

  // Taking the customer's own number. Nothing is added to it here.
  const accept = async (ride) => {
    if (!provider?.id) return;
    setBusyId(ride.id);
    setError('');
    try {
      const accepted = await acceptRideAsDriver(ride, provider.id);
      if (!accepted) {
        setError('الطلب اتغيّر أو مبقاش متاح. راجع التفاصيل تاني.');
        await load();
        return;
      }
      router.push(`/driver/trip/${ride.id}`);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyId(null);
    }
  };

  // Naming my own price, or replacing the one I already sent. The customer
  // accepts it or answers with a different number.
  const offer = async (ride) => {
    if (!provider?.id) return;
    const value = Number(drafts[ride.id]);
    if (!value || value <= 0) {
      setError('اكتب السعر اللي عايزه الأول');
      return;
    }
    setBusyId(ride.id);
    setError('');
    try {
      await sendRideOffer(ride.id, provider.id, value);
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, styles.center]}>
        <ActivityIndicator color={COLORS.orange} />
      </View>
    );
  }

  if (!provider) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + SPACE.xl }]}>
        <View style={{ paddingHorizontal: SPACE.lg }}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={[styles.card, { marginTop: SPACE.lg }]}>
            <Txt size={16} weight="bold">
              الحساب ده مش حساب سواق
            </Txt>
            <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
              سجّل من جديد كسواق، أو كلّمنا نفعّل حسابك.
            </Txt>
          </View>
          <Pressable onPress={() => router.replace('/login')} style={styles.ghostBtn}>
            <Txt size={14} weight="semi" color={COLORS.ink}>
              رجوع لتسجيل الدخول
            </Txt>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: SPACE.xxl }} showsVerticalScrollIndicator={false}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Image source={LOGO} style={styles.logo} resizeMode="contain" />
          <View style={{ flex: 1 }}>
            <Txt size={12} color={COLORS.muted}>
              وضع السواق
            </Txt>
            <Txt size={17} weight="bold" style={{ marginTop: 1 }}>
              {provider.name}
            </Txt>
          </View>
        </View>

        {/* the trip he is on */}
        {activeRide && ['accepted', 'arriving', 'started'].includes(activeRide.status) ? (
          <Pressable
            onPress={() => router.push(`/driver/trip/${activeRide.id}`)}
            accessibilityRole="button"
            style={[styles.card, styles.priority, styles.activeCard]}
          >
            <View style={styles.activeHead}>
              <View style={styles.liveDot} />
              <Txt variant="meta" color={COLORS.ok}>
                كمّل المشوار · {TRIP_LABEL[activeRide.status]}
              </Txt>
              <View style={{ flex: 1 }} />
              <Icon name="arrow-back" size={16} color={COLORS.ink} />
            </View>
            <Txt variant="bodyStrong" numberOfLines={1} style={{ marginTop: SPACE.sm }}>
              {activeRide.pickup_text || 'الاستلام'} ← {activeRide.drop_text || 'الوصول'}
            </Txt>
            <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 3 }}>
              {activeRide.final_price ? `المتفق عليه ${activeRide.final_price} ج.م · كاش` : 'راجع تفاصيل السعر'}
            </Txt>
          </Pressable>
        ) : null}

        {/* the ride he just finished, said out loud */}
        {finished ? (
          <Pressable
            onPress={() => setFinished(null)}
            accessibilityRole="button"
            style={[styles.card, styles.priority, styles.finishedCard]}
            testID="ride-finished"
          >
            <View style={styles.errandAlertHead}>
              <Icon name="checkmark-circle" size={16} color={COLORS.ok} />
              <Txt variant="bodyStrong" color={COLORS.ok} style={{ flex: 1, marginRight: 6 }}>
                خلصت المشوار
              </Txt>
              <Txt variant="caption" color={COLORS.muted}>
                اقفل
              </Txt>
            </View>
            <Txt variant="body" color={COLORS.ink} style={{ marginTop: SPACE.xs }}>
              {finished.fare ? `+${finished.fare} ج.م على أرباحك النهاردة` : 'المشوار اتقفل'}
            </Txt>
            <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 2 }}>
              العميل هيقيّمك، والتقييم بيوصل على صفحتك على طول
            </Txt>
          </Pressable>
        ) : null}

        {/* an errand that just landed while he is on a trip */}
        {errandAlert ? (
          <Pressable
            onPress={() => router.push(`/driver/trip/${errandAlert.rideId}`)}
            accessibilityRole="button"
            style={[styles.card, styles.priority, styles.errandAlertCard]}
            testID="home-errand-alert"
          >
            <View style={styles.errandAlertHead}>
              <Icon name="megaphone" size={16} color={COLORS.orange} />
              <Txt variant="bodyStrong" color={COLORS.orange} style={{ flex: 1, marginRight: 6 }}>
                العميل طالب منك حاجة في السكة
              </Txt>
            </View>
            <Txt variant="body" color={COLORS.ink} numberOfLines={2} style={{ marginTop: SPACE.xs }}>
              {errandAlert.text}
            </Txt>
            <Txt variant="caption" color={COLORS.orange} style={{ marginTop: 2 }}>
              وتاخد عليها {errandAlert.fee} ج.م توصيل — افتح المشوار ورد
            </Txt>
          </Pressable>
        ) : null}

        {/* The one action on this screen, and the biggest thing on it. It used
            to be a switch in the corner of a card, which is where a driver who
            has just been approved never looks. */}
        <View style={[styles.card, styles.onlineCard, online && styles.onlineCardOn]}>
          <View style={styles.onlineHead}>
            <View style={[styles.statusDot, { backgroundColor: online ? COLORS.ok : COLORS.faint }]} />
            <Txt
              variant="subheading"
              color={online ? COLORS.ink : COLORS.muted}
              style={{ flex: 1 }}
            >
              {!approved ? 'حسابك مستني تفعيل' : online ? 'استقبال الطلبات شغّال' : 'استقبال الطلبات مقفول'}
            </Txt>
          </View>
          <Txt variant="meta" color={COLORS.muted} style={{ marginTop: SPACE.xs }}>
            {!approved
              ? 'الإدارة بتفعّل حسابك، وبعدها تفتح الاستقبال من هنا'
              : connecting
                ? 'بنجهّز موقعك، استنى ثانية'
                : online
                  ? myPoint
                    ? 'موقعك بيتبعت للعملاء وأقرب السواقين'
                    : 'بنجهّز موقعك'
                  : 'افتح الاستقبال علشان توصلك الطلبات'}
          </Txt>
          <Button
            label={connecting ? 'بنجهّز موقعك...' : online ? 'اقفل الاستقبال' : 'افتح الاستقبال'}
            variant={online ? 'secondary' : 'primary'}
            size="lg"
            onPress={() => (online ? goOffline() : goOnline())}
            disabled={!approved || connecting}
            style={{ marginTop: SPACE.md }}
          />
        </View>

        {error ? (
          <View style={{ paddingHorizontal: SPACE.lg, marginTop: SPACE.md }}>
            <ErrorNote message={error} onRetry={() => { setError(''); load(); }} />
          </View>
        ) : null}

        {/* incoming */}
        <SectionHead
          title="طلبات جديدة"
          action={openRides.length ? `${openRides.length} طلب` : undefined}
          style={{ paddingHorizontal: SPACE.lg, marginTop: SPACE.xl }}
        />

        {activeRide && openRides.length ? (
          <Txt variant="meta" color={COLORS.muted} style={{ marginHorizontal: SPACE.lg, marginBottom: SPACE.sm }}>
            خلّص مشوارك الحالي الأول عشان تقدر تقبل طلب جديد.
          </Txt>
        ) : null}
        {openRides.length === 0 ? (
          <View style={[styles.card, { marginHorizontal: SPACE.lg }]}>
            <Txt variant="bodyStrong">{!approved ? 'في انتظار التفعيل' : online ? 'مفيش طلبات جديدة دلوقتي' : 'الاستقبال مقفول'}</Txt>
            <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 4 }}>
              {!approved ? 'بعد التفعيل هتقدر تستقبل طلبات هنا' : online ? 'أول ما طلب ييجي هيظهر هنا على طول' : 'افتح الاستقبال علشان توصلك الطلبات'}
            </Txt>
          </View>
        ) : (
          <View style={{ gap: SPACE.sm, paddingHorizontal: SPACE.lg }}>
            {openRides.map((ride) => {
              const metres = myPoint ? haversineKm(myPoint, { lat: ride.pickup_lat, lng: ride.pickup_lng }) * 1000 : null;
              const suggested = Number(ride.offered_price) || 0;
              const mine = myOffers[ride.id];
              return (
                <View key={ride.id} style={styles.card}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push(`/driver/request/${ride.id}`)}
                    accessibilityLabel={`افتح الطلب ${shortId(ride.id)}`}
                  >
                    <View style={styles.requestTop}>
                      <View style={{ flex: 1 }}>
                        <Txt variant="bodyStrong" numberOfLines={2}>
                          {ride.pickup_text || 'الاستلام'}
                        </Txt>
                        <Txt variant="caption" color={COLORS.muted} numberOfLines={2} style={{ marginTop: 2 }}>
                          ← {ride.drop_text || 'الوصول'}
                        </Txt>
                        <Txt variant="caption" color={COLORS.faint} style={{ marginTop: 2, writingDirection: 'ltr' }}>
                          #{shortId(ride.id)}
                        </Txt>
                      </View>
                      <Icon name="chevron-back" size={18} color={COLORS.muted} />
                    </View>
                  </Pressable>

                  <View style={styles.requestMeta}>
                    <Icon name="navigate" size={12} color={COLORS.orange} />
                    <Txt variant="meta" color={COLORS.muted}>
                      {distanceText(metres) || 'المسافة هتظهر لما نحدد موقعك'}
                    </Txt>
                  </View>

                  {/* The customer's own number, when he named one. It is his,
                      not a fare the app worked out. */}
                  {suggested > 0 ? (
                    <View style={styles.suggestedRow}>
                      <Pressable
                        onPress={() => accept(ride)}
                        disabled={busyId === ride.id}
                        style={[styles.acceptSmall, busyId === ride.id && { opacity: 0.6 }]}
                        accessibilityRole="button" accessibilityLabel={`اقبل سعر العميل ${suggested} جنيه`}
                      >
                        <Txt variant="meta" color={COLORS.onPrimary}>
                          اقبل السعر
                        </Txt>
                      </Pressable>
                      <Txt variant="meta" color={COLORS.muted} style={{ flex: 1 }}>
                        سعر العميل
                      </Txt>
                      <Txt variant="price" color={COLORS.ink}>
                        {suggested}
                      </Txt>
                      <Txt variant="caption" color={COLORS.muted} style={{ marginRight: 3 }}>
                        ج.م
                      </Txt>
                    </View>
                  ) : null}

                  <Txt variant="meta" color={COLORS.muted} style={{ marginTop: SPACE.sm, marginBottom: 4 }}>
                    {suggested ? 'أو ابعت عرض مختلف (ج.م)' : 'اقترح سعر المشوار (ج.م)'}
                  </Txt>
                  <View style={styles.offerRow}>
                    <Pressable
                      onPress={() => offer(ride)}
                      disabled={busyId === ride.id}
                      style={[styles.acceptBtn, busyId === ride.id && { opacity: 0.6 }]}
                      accessibilityRole="button" accessibilityLabel="ابعت سعرك"
                    >
                      {busyId === ride.id ? (
                        <ActivityIndicator color={COLORS.onPrimary} />
                      ) : (
                        <Txt variant="meta" color={COLORS.onPrimary}>
                          {mine ? 'عدّل سعرك' : 'ابعت سعرك'}
                        </Txt>
                      )}
                    </Pressable>
                    <TextInput
                      value={drafts[ride.id] ?? (mine ? String(mine) : '')}
                      onChangeText={(text) =>
                        setDrafts((current) => ({
                          ...current,
                          [ride.id]: normalizeDigits(text).replace(/[^0-9]/g, '').slice(0, 4),
                        }))
                      }
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor={COLORS.faint}
                      style={styles.offerInput}
                      accessibilityLabel="سعرك انت بالجنيه"
                    />
                    <Txt variant="caption" color={COLORS.muted}>ج.م</Txt>
                  </View>

                  {mine ? (
                    <Txt variant="caption" color={COLORS.orange} style={{ marginTop: SPACE.xs }}>
                      عرضك الحالي {mine} ج.م — مستني رد الزبون
                    </Txt>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
        {/* today. Two numbers, and each one says what it is: a count of trips,
            and the money they made. The label used to leave it open whether the
            number was a count or a fare. */}
        <View style={styles.earningsRow}>
          <View style={[styles.card, styles.earnCard]}>
            <Txt variant="meta" color={COLORS.muted}>
              مشاوير خلصتها النهاردة
            </Txt>
            <Txt variant="title" style={{ marginTop: SPACE.xs }}>
              {today.count}
            </Txt>
          </View>
          <View style={[styles.card, styles.earnCard]}>
            <Txt variant="meta" color={COLORS.muted}>
              أرباحك النهاردة
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: SPACE.xs }}>
              <Txt variant="price" color={COLORS.orange}>
                {Math.round(today.total)}
              </Txt>
              <Txt variant="caption" color={COLORS.muted} style={{ paddingBottom: 3 }}>
                ج.م
              </Txt>
            </View>
          </View>
        </View>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
  },
  logo: { width: 64, height: 44 },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  onlineCard: {
    marginHorizontal: SPACE.lg,
  },
  onlineCardOn: {
    borderColor: COLORS.okBorder,
    backgroundColor: COLORS.okSoft,
  },
  onlineHead: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  earningsRow: {
    flexDirection: 'row',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    marginTop: SPACE.md,
  },
  priority: { marginHorizontal: SPACE.lg, marginBottom: SPACE.md },
  finishedCard: { borderColor: COLORS.ok },
  errandAlertCard: { borderColor: COLORS.orange, borderWidth: 2 },
  errandAlertHead: { flexDirection: 'row', alignItems: 'center', gap: 6, width: '100%' },
  earnCard: { flex: 1 },
  activeCard: {
    borderColor: COLORS.okBorder,
  },
  activeHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.ok },
  requestTop: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  farePill: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    backgroundColor: COLORS.orangeSoft,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
  },
  requestMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACE.sm },
  suggestedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    gap: 6,
  },
  acceptSmall: {
    paddingHorizontal: SPACE.md,
    minHeight: 46,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    marginTop: SPACE.sm,
  },
  offerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    color: COLORS.ink,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
  },
  acceptBtn: {
    flexShrink: 0,
    paddingHorizontal: SPACE.lg,
    minHeight: 46,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostBtn: {
    marginTop: SPACE.lg,
    height: 48,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
