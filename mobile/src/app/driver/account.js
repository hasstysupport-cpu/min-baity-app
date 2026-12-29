// حساب السواق — what he opens the app for: his state with the admin, his
// documents and which one came back, what he made today, and his rides.
//
// The state is read from the providers row and the documents from
// driver_documents, so nothing here is a copy the app has to keep in step.

import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { Empty, ErrorNote, Txt } from '../../components/ui';
import {
  getDriverEarnings,
  getDriverRideRatings,
  getDriverRides,
  getMyDriverDocuments,
  getMyDriverProvider,
  getWeekTopDrivers,
  reuploadDriverDocument,
  setDriverPublicPhoto,
  signedDriverPhoto,
} from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE, vehicleLabel } from '../../lib/constants';
import { DEMO_DOCS_NOTE, DEMO_MODE, DEMO_PHOTO_NOTE } from '../../lib/demo';
import { useDialog } from '../../components/DialogProvider';
import { formatDate, formatTime, money } from '../../lib/format';
import { displayPlate } from '../../lib/plate';
import { useReloadOnFocus } from '../../lib/useReloadOnFocus';

const DOC_LABEL = { id_card: 'بطاقتك', selfie: 'صورة السيلفي', vehicle: 'صورة العربية', papers: 'أوراق العربية' };
// The four the office asks for, in the order he should send them. Listed even
// when missing, so the screen says what is still owed.
const REQUIRED_DOCS = ['id_card', 'selfie', 'vehicle', 'papers'];

// The vehicle is stored by id and named by the one list the sign-up reads, so
// the choice he made at sign-up is spelled the same way on his own screen.

// How his history reads: a finished ride, one he is on, one that fell through.
const RIDE_STATE = {
  requested: 'بندور على سواق',
  accepted: 'قبلها',
  arriving: 'جاي',
  started: 'في المشوار',
  completed: 'خلص',
  cancelled: 'اتلغى',
};

const STATE = {
  pending: { title: 'مستني التفعيل', hint: 'هتوصلك رسالة، وبعدها تفتح الاستقبال وتستلم طلبات', tone: COLORS.warn, icon: 'time-outline' },
  approved: { title: 'حسابك متفعّل', hint: 'تقدر تفتح وضع السواق وتستلم مشاوير دلوقتي', tone: COLORS.ok, icon: 'shield-checkmark' },
  rejected: { title: 'محتاجين صور أو بيانات تانية', hint: 'شوف تحت الصورة اللي اترجعت وارفعها تاني', tone: COLORS.danger, icon: 'warning-outline' },
};

export default function DriverAccount() {
  const { show: showDialog } = useDialog();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile, signOut } = useAuth();

  const [provider, setProvider] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [earnings, setEarnings] = useState({ todayTotal: 0, todayCount: 0, totalTotal: 0, totalCount: 0 });
  const [rides, setRides] = useState([]);
  // ride id -> the rating he got on it, so his history says how each one went
  const [rideRatings, setRideRatings] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKind, setBusyKind] = useState(null);
  // The two shots the customer sees on the ride screen, signed for this reader.
  const [publicPhotos, setPublicPhotos] = useState({ photo: null, tuktuk: null });
  // Where he stands in the week's rating, if he is in it.
  const [weekPlace, setWeekPlace] = useState(0);

  const load = useCallback(async () => {
    // No session is not a reason to spin forever: the screen has a real state
    // for "you have not applied yet", and a stale sign-out should land on it.
    if (!user?.id) {
      setProvider(null);
      setLoading(false);
      return;
    }
    setError('');
    try {
      const row = await getMyDriverProvider(user.id);
      setProvider(row || null);
      if (row?.id) {
        getWeekTopDrivers(3)
          .then((top) => {
            const index = (top || []).findIndex((item) => item.id === row.id);
            setWeekPlace(index >= 0 ? index + 1 : 0);
          })
          .catch(() => setWeekPlace(0));
      }
      const [ownPhoto, ownTuktuk] = await Promise.all([
        signedDriverPhoto(row?.photo_path).catch(() => null),
        signedDriverPhoto(row?.vehicle_photo_path).catch(() => null),
      ]);
      setPublicPhotos({ photo: ownPhoto, tuktuk: ownTuktuk });
      if (row?.id) {
        const [docs, money_, rides_, ratings_] = await Promise.all([
          getMyDriverDocuments(row.id).catch(() => []),
          getDriverEarnings(row.id).catch(() => ({ todayTotal: 0, todayCount: 0, totalTotal: 0, totalCount: 0 })),
          getDriverRides(row.id).catch(() => []),
          getDriverRideRatings(row.id).catch(() => ({})),
        ]);
        setDocuments(docs || []);
        setEarnings(money_);
        setRides(rides_ || []);
        setRideRatings(ratings_ || {});
      }
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useReloadOnFocus(load);

  const reupload = async (kind) => {
    if (!provider?.id || busyKind) return;
    setError('');
    if (DEMO_MODE) {
      // An inline note sat at the top of a long screen and was never on the page
      // where he tapped, so he pressed the button and nothing happened at all.
      showDialog({ title: 'النسخة التجريبية', body: DEMO_DOCS_NOTE, confirmLabel: 'تمام' });
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('محتاجين إذن الصور علشان ترفع الصورة تاني');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;

    setBusyKind(kind);
    try {
      await reuploadDriverDocument({ userId: user.id, providerId: provider.id, kind, uri: result.assets[0].uri });
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyKind(null);
    }
  };

  // Changing either picture the customer sees. Same picker as the documents, but
  // this one writes the public copy the ride screen reads.
  const changePublicPhoto = async (kind) => {
    if (!provider?.id || busyKind) return;
    setError('');
    if (DEMO_MODE) {
      // These two go to a public bucket in the demo project, and the driver
      // cannot delete his own upload there any more than he can delete his ID
      // card: the same reason the papers are gated.
      showDialog({ title: 'النسخة التجريبية', body: DEMO_PHOTO_NOTE, confirmLabel: 'تمام' });
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('محتاجين إذن الصور علشان ترفع صورتك وصورة التوك توك');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6,
    });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    setBusyKind(kind);
    try {
      const saved = await setDriverPublicPhoto({
        userId: user.id,
        providerId: provider.id,
        kind,
        uri: result.assets[0].uri,
      });
      setPublicPhotos((current) => ({ ...current, [kind]: saved.url }));
    } catch (caught) {
      setError(caught.message);
    } finally {
      setBusyKind(null);
    }
  };

  const state = STATE[provider?.status] || STATE.pending;

  if (loading) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={COLORS.orange} />
      </View>
    );
  }

  // No application yet: the account screen is the way in, not a dead end.
  if (!provider || (provider.status === 'pending' && !provider.submitted_at && documents.length === 0)) {
    return (
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Icon name="chevron-forward" size={22} color={COLORS.ink} />
          </Pressable>
          <Txt size={19} weight="bold" style={{ flex: 1, textAlign: 'right' }}>
            حساب السواق
          </Txt>
        </View>
        <View style={{ padding: SPACE.lg }}>
          <Empty title="لسه مسجلتش كسواق" hint="سجّل بياناتك وصورك وهنراجعهم ونفعّل حسابك" />
          <Pressable onPress={() => router.push('/driver/register')} style={styles.primary}>
            <Txt size={15} weight="bold" color={COLORS.onPrimary}>
              سجّل كسواق
            </Txt>
          </Pressable>
        </View>
      </View>
    );
  }

  // Which card comes first follows what he needs: a driver still waiting on the
  // admin needs to know where he stands before he looks at his own pictures, and
  // an approved driver opening the app wants the two pictures and the way into
  // his shift. Same two cards, the order his state asks for.
  const photosCard = (
    provider?.id ? (
          <View style={styles.card} testID="driver-public-photos">
            <Txt size={13} weight="semi">
              صورك والتوك توك
            </Txt>
            <Txt size={11} color={COLORS.muted} style={{ marginTop: 2, lineHeight: 18 }}>
              دي اللي الراكب بيشوفها أول ما تقبل مشوارك، مع اسمك ونمرتك ورقمك
            </Txt>
            <View style={styles.publicRow}>
              {[
                { kind: 'photo', label: 'صورتك', uri: publicPhotos.photo, icon: 'person-outline' },
                { kind: 'tuktuk', label: 'صورة التوك توك', uri: publicPhotos.tuktuk, icon: 'car-sport-outline' },
              ].map((item) => (
                <View key={item.kind} style={styles.publicTile} testID={`public-${item.kind}`}>
                  {item.uri ? (
                    <Image source={{ uri: item.uri }} style={styles.publicImg} />
                  ) : (
                    <View style={[styles.publicImg, styles.publicEmpty]}>
                      <Icon name={item.icon} size={22} color={COLORS.faint} />
                    </View>
                  )}
                  <Txt size={11} color={COLORS.muted} style={{ marginTop: 6 }}>
                    {item.label}
                  </Txt>
                  <Pressable
                    onPress={() => changePublicPhoto(item.kind)}
                    style={styles.publicBtn}
                    testID={`change-${item.kind}`}
                  >
                    {busyKind === item.kind ? (
                      <ActivityIndicator size="small" color={COLORS.orange} />
                    ) : (
                      <Txt size={11} weight="semi" color={COLORS.orange}>
                        {item.uri ? 'تغيير' : 'ارفع صورة'}
                      </Txt>
                    )}
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        ) : null
  );

  const stateCard = (
    <View style={[styles.stateCard, { borderColor: state.tone }]}>
          <View style={styles.stateTop}>
            <View style={[styles.stateIcon, { backgroundColor: COLORS.raised }]}>
              <Icon name={state.icon} size={20} color={state.tone} />
            </View>
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              <Txt size={16} weight="bold" color={state.tone}>
                {state.title}
              </Txt>
              <Txt size={12} color={COLORS.muted} style={{ marginTop: 3, lineHeight: 19 }}>
                {state.hint}
              </Txt>
            </View>
          </View>
          {/* what the customers said about him, from the trigger on ride_ratings */}
          <View style={styles.ratingLine} testID="driver-own-rating">
            <View style={styles.ratingStars}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Icon
                  key={n}
                  name="star"
                  size={14}
                  color={n <= Math.round(Number(provider.rating) || 0) ? COLORS.accent : COLORS.faint}
                />
              ))}
            </View>
            <Txt size={12} weight="semi" color={COLORS.ink}>
              {provider.rating_count
                ? `${Number(provider.rating || 0).toFixed(1)} · ${provider.rating_count} تقييم`
                : 'سواق جديد، لسه من غير تقييم'}
            </Txt>
          </View>
          {/* The recognition, when it is his week. */}
          {weekPlace ? (
            <View style={styles.awardBanner} testID="driver-week-award">
              <Icon name="star" size={16} color={COLORS.onAccent} />
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt size={13} weight="bold" color={COLORS.onAccent}>
                  {weekPlace === 1 ? 'إنت سواق الأسبوع' : `إنت رقم ${weekPlace} في سواقين الأسبوع`}
                </Txt>
                <Txt size={11} color={COLORS.onAccent} style={{ marginTop: 2 }}>
                  أعلى تقييمات آخر 7 أيام في فوه
                </Txt>
              </View>
            </View>
          ) : null}
          <View style={styles.stateMeta}>
            <Txt size={11} color={COLORS.faint}>
              {vehicleLabel(provider.vehicle_type)} · {displayPlate(provider.plate) || 'من غير نمرة'}
            </Txt>
            {provider.submitted_at ? (
              <Txt size={11} color={COLORS.faint}>
                اتبعت {formatDate(provider.submitted_at)}
              </Txt>
            ) : null}
          </View>
          {provider.status === 'approved' ? (
            <Pressable onPress={() => router.push('/driver')} style={[styles.primary, { marginTop: SPACE.md }]} testID="open-driver-mode">
              <Txt size={14} weight="bold" color={COLORS.onPrimary}>
                افتح وضع السواق
              </Txt>
            </Pressable>
          ) : null}
        </View>
  );

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <Txt size={19} weight="bold" style={{ flex: 1, textAlign: 'right' }}>
          حساب السواق
        </Txt>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: SPACE.xxl + insets.bottom, gap: SPACE.md }}>
        {error ? <ErrorNote message={error} onRetry={load} /> : null}

        {provider.status === 'approved' ? photosCard : stateCard}
        {provider.status === 'approved' ? stateCard : photosCard}
        {/* What the rider reads about him, and the one door back into the flow
            when something on it is wrong. The four rows are the same four
            answers he gave at sign-up, in the same order. */}
        <View style={styles.card} testID="driver-profile-data">
          <Txt size={13} weight="semi">
            بياناتك
          </Txt>
          {[
            { label: 'الاسم', value: provider.full_name || provider.name || '—' },
            { label: 'نمرة التوك توك', value: displayPlate(provider.plate) || 'من غير نمرة' },
            { label: 'نوع العربية', value: vehicleLabel(provider.vehicle_type) },
            { label: 'الرقم اللي الراكب بيشوفه', value: provider.phone || '—', ltr: true },
          ].map((row, index) => (
            <View key={row.label} style={[styles.dataRow, index > 0 && styles.dataRowLine]}>
              <Pressable
                onPress={() => router.push('/driver/register?edit=1')}
                hitSlop={10}
                testID={`edit-${index}`}
              >
                <Txt size={13} weight="semi" color={COLORS.orange}>
                  عدّل
                </Txt>
              </Pressable>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt size={11} color={COLORS.muted}>
                  {row.label}
                </Txt>
                <Txt
                  size={15}
                  weight="semi"
                  style={{ marginTop: 2, writingDirection: row.ltr ? 'ltr' : 'rtl' }}
                >
                  {row.value}
                </Txt>
              </View>
            </View>
          ))}
          {/* The state card above already says whether he is live, so this card
              carries only the answers themselves and one way back in while he
              is still waiting. */}
          {provider.status !== 'approved' ? (
            <Pressable
              onPress={() => router.push('/driver/register?edit=1')}
              style={[styles.primary, { marginTop: SPACE.md, backgroundColor: COLORS.raised, borderWidth: 1, borderColor: COLORS.line }]}
              testID="edit-my-data"
            >
              <Txt size={14} weight="bold" color={COLORS.ink}>
                عدّل بياناتك
              </Txt>
            </Pressable>
          ) : null}
          <Txt size={10.5} color={COLORS.faint} style={{ marginTop: SPACE.sm, lineHeight: 16 }}>
            تغيير صورتك أو نمرتك بيرجعها للمراجعة تاني.
          </Txt>
        </View>

        {/* 2. the money, which is why he opens the app */}
        <View style={styles.card}>
          <Txt size={13} weight="semi" style={{ marginBottom: SPACE.sm }}>
            أرباحك
          </Txt>
          <View style={styles.moneyRow}>
            <View style={styles.moneyBox}>
              <Txt size={22} weight="bold" color={COLORS.ink}>
                {money(earnings.todayTotal)}
              </Txt>
              <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
                النهاردة · {earnings.todayCount} مشوار
              </Txt>
            </View>
            <View style={styles.moneyDivider} />
            <View style={styles.moneyBox}>
              <Txt size={22} weight="bold" color={COLORS.ink}>
                {money(earnings.totalTotal)}
              </Txt>
              <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
                من الأول · {earnings.totalCount} مشوار
              </Txt>
            </View>
          </View>
        </View>

        {/* 3. the documents, each with its own state.
            The four papers the office asks for are always listed, each on its
            own line. "مفيش صور مرفوعة" under a heading that said صورك left a
            driver looking at the two photos of himself right above it and
            thinking the app had lost them; a missing paper now says it is
            missing and offers the upload. */}
        <View style={styles.card}>
          <Txt size={13} weight="semi" style={{ marginBottom: SPACE.sm }}>
            أوراقك
          </Txt>
          {REQUIRED_DOCS.map((kind) => {
            const doc = documents.find((row) => row.kind === kind) || null;
            if (!doc) {
              return (
                <View key={kind} style={styles.docRow} testID={`doc-${kind}`}>
                  <View style={[styles.docBadge, { borderColor: COLORS.line }]}>
                    <Icon name="document-text-outline" size={15} color={COLORS.muted} />
                  </View>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Txt size={13} weight="semi">
                      {DOC_LABEL[kind] || kind}
                    </Txt>
                    <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
                      مش مرفوعة
                    </Txt>
                  </View>
                  <Pressable
                    onPress={() => reupload(kind)}
                    style={styles.reupload}
                    accessibilityRole="button"
                    accessibilityLabel={`ارفع ${DOC_LABEL[kind] || kind}`}
                  >
                    <Txt size={11} weight="semi" color={COLORS.orange}>
                      {busyKind === kind ? 'بترفع…' : 'ارفعها'}
                    </Txt>
                  </Pressable>
                </View>
              );
            }
            const rejected = doc.status === 'rejected';
            const tone = rejected ? COLORS.danger : doc.status === 'approved' ? COLORS.ok : COLORS.warn;
            return (
              <View key={doc.id} style={styles.docRow} testID={`doc-${doc.kind}`}>
                <View style={[styles.docBadge, { borderColor: tone }]}>
                  <Icon
                    name={rejected ? 'close-circle-outline' : doc.status === 'approved' ? 'checkmark-circle' : 'time-outline'}
                    size={15}
                    color={tone}
                  />
                </View>
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={13} weight="semi">
                    {DOC_LABEL[doc.kind] || doc.kind}
                  </Txt>
                  <Txt size={11} color={rejected ? COLORS.danger : COLORS.muted} style={{ marginTop: 2 }} numberOfLines={2}>
                    {rejected
                      ? doc.reject_reason || 'الصورة مش واضحة، ارفعها تاني'
                      : doc.status === 'approved'
                        ? 'مقبولة'
                        : 'تحت المراجعة'}
                  </Txt>
                </View>
                {rejected || doc.status === 'pending' ? (
                  <Pressable
                    onPress={() => reupload(doc.kind)}
                    style={styles.reupload}
                    testID={`reupload-${doc.kind}`}
                  >
                    {busyKind === doc.kind ? (
                      <ActivityIndicator size="small" color={COLORS.orange} />
                    ) : (
                      <Txt size={11} weight="semi" color={COLORS.orange}>
                        ارفع تاني
                      </Txt>
                    )}
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>

        <Pressable
          onPress={() => router.push({ pathname: '/support', params: { role: 'driver' } })}
          style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm }]}
          testID="driver-support"
        >
          <Icon name="help-circle-outline" size={18} color={COLORS.muted} />
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <Txt size={13} weight="semi">
              الدعم والبلاغات
            </Txt>
            <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }}>
              لو حصلت مشكلة في مشوار أو مع راكب
            </Txt>
          </View>
        </Pressable>

        {/* 4. his rides */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Txt size={13} weight="semi">
              مشاويرك
            </Txt>
            <Txt size={11} color={COLORS.faint}>
              {rides.length} مشوار
            </Txt>
          </View>
          {rides.length === 0 ? (
            <Txt size={12} color={COLORS.muted}>
              لسه مفيش مشاوير
            </Txt>
          ) : (
            rides.slice(0, 12).map((ride) => {
              const rated = rideRatings[ride.id];
              return (
                <View key={ride.id} style={styles.rideRow}>
                  <Txt size={12} weight="semi" color={COLORS.ink}>
                    {money(ride.final_price || ride.offered_price || 0)}
                  </Txt>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Txt size={12} numberOfLines={1}>
                      {ride.pickup_text || 'الاستلام'} ← {ride.drop_text || 'الوصول'}
                    </Txt>
                    <Txt size={10.5} color={COLORS.faint} style={{ marginTop: 2 }}>
                      {formatDate(ride.created_at)} · {formatTime(ride.created_at)} · {RIDE_STATE[ride.status] || ride.status}
                    </Txt>
                  </View>
                  {rated ? (
                    <View style={styles.rideStars} testID="ride-stars">
                      <Txt size={11} weight="semi" color={COLORS.ink}>
                        {rated.stars}
                      </Txt>
                      <Icon name="star" size={11} color={COLORS.accent} />
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </View>

        <Pressable
          onPress={async () => {
            await signOut();
            router.replace('/login');
          }}
          style={styles.signOut}
        >
          <Txt size={14} weight="semi" color={COLORS.danger}>
            تسجيل خروج
          </Txt>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.sm,
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACE.sm },
  dataRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACE.md },
  dataRowLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
  dataOk: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.sm },
  stateCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACE.md,
  },
  stateTop: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  stateIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  ratingLine: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: SPACE.sm },
  awardBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingVertical: 8,
    paddingHorizontal: SPACE.md,
    marginTop: SPACE.sm,
  },
  ratingStars: { flexDirection: 'row', gap: 2 },
  rideStars: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  stateMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  moneyRow: { flexDirection: 'row', alignItems: 'center' },
  moneyBox: { flex: 1, alignItems: 'flex-end' },
  moneyDivider: { width: 1, height: 40, backgroundColor: COLORS.line, marginHorizontal: SPACE.md },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingVertical: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  docBadge: { width: 32, height: 32, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  reupload: {
    paddingHorizontal: SPACE.sm,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.orange,
  },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingVertical: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  primary: {
    height: 48,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOut: { alignItems: 'center', marginTop: SPACE.md, paddingVertical: SPACE.md },

  publicRow: { flexDirection: 'row', gap: SPACE.md, marginTop: SPACE.md },
  publicTile: { flex: 1, alignItems: 'center' },
  publicImg: { width: '100%', height: 96, borderRadius: RADIUS.md, backgroundColor: COLORS.bg },
  publicEmpty: { alignItems: 'center', justifyContent: 'center' },
  publicBtn: { marginTop: 6, paddingVertical: 4, paddingHorizontal: 10, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.orange },
});
