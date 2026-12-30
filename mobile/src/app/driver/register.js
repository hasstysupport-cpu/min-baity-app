// التسجيل كسواق — one screen per decision, six of them, then the review.
//
// The whole application used to be one long scroll: his details, his vehicle,
// four pictures and the terms stacked on one page, with a single button at the
// bottom that said nothing about what came next. A driver on a phone in Fuwwah
// could not tell how much was left. Now each screen asks one question, the
// button names the next step, and the review is where he sees everything before
// anything is sent.
//
// Until an admin approves him the account exists but the dashboard stays shut:
// going online and taking a ride both need status = 'approved', and the database
// refuses to let him set that himself.

import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import {
  getMyDriverProvider,
  signedDriverPhoto,
  submitDriverApplication,
  updateDriverApplication,
} from '../../lib/api';
import { DEMO_DOCS_NOTE, DEMO_MODE } from '../../lib/demo';
import { useDialog } from '../../components/DialogProvider';
import { useAuth } from '../../lib/auth';
import { COLORS, EGYPT_PHONE, FONTS, RADIUS, SPACE, VEHICLE_TYPES } from '../../lib/constants';
import { VEHICLE_ART } from '../../lib/vehicleImages';
import { displayPlate, normalizePlate, plateIsUsable } from '../../lib/plate';

// His two vehicles, named in his words, from the one list both screens read.
const VEHICLE_CHOICES = VEHICLE_TYPES;

// The six questions, in the order he answers them. `cta` names the step after,
// so the button on every screen says where it goes instead of «التالي».
const STEPS = [
  {
    key: 'selfie',
    title: 'صورة لوشك',
    sub: 'الراكب بيشوف الصورة دي لما يقبل مشوارك، فلازم وشك يبان.',
    cta: 'التالي: صورة التوك توك',
    note: 'الصورة بتوصل للراكب بس، ومش بتظهر لحد تاني.',
    empty: 'لسه مفيش صورة',
  },
  {
    key: 'vehicle',
    title: 'صورة التوك توك',
    sub: 'صوّره من قدام، والنمرة تبان في الصورة.',
    cta: 'التالي: بياناتك',
    note: 'لو النمرة مش باينة، الإدارة هترفض الصورة وترجعها لك.',
    empty: 'لسه مفيش صورة للتوك توك',
  },
  {
    key: 'details',
    title: 'اسمك ونمرتك',
    sub: 'الاسم اللي الراكب هيشوفه، والنمرة اللي على التوك توك.',
    cta: 'التالي: نوع العربية',
    note: 'زي ما هي مكتوبة على العربية بالظبط.',
  },
  {
    key: 'type',
    title: 'عربيتك إيه؟',
    sub: 'الراكب بيشوف النوع ده جنب اسمك، والسعر بيختلف على حسب النوع.',
    cta: 'التالي: بطاقتك',
    note: 'تقدر تغيّر النوع بعدين من صفحتك، بس الإدارة بتراجعه تاني.',
  },
  {
    key: 'idCard',
    title: 'بطاقتك',
    sub: 'وش البطاقة واضح والأرقام تبان، ورقمك القومي.',
    cta: 'التالي: ورق العربية',
    note: 'البطاقة بتتشوف من الإدارة بس، ومحدش بيشوفها غيرهم.',
    empty: 'لسه مفيش صورة للبطاقة',
  },
  {
    key: 'papers',
    title: 'ورق العربية',
    sub: 'رخصة التوك توك أو أوراقه، والأرقام تبان.',
    cta: 'التالي: راجع بياناتك',
    note: 'الأوراق بتتشوف من الإدارة بس، ومحدش بيشوفها غيرهم.',
    empty: 'لسه مفيش صورة للأوراق',
  },
];

const REVIEW = 6;

// The pictures the review lists, in the order they were taken.
const REVIEW_PHOTOS = [
  { key: 'selfie', label: 'صورتك' },
  { key: 'vehicle', label: 'التوك توك' },
  { key: 'idCard', label: 'بطاقتك' },
  { key: 'papers', label: 'ورق العربية' },
];

const emptySlot = () => ({ uri: null, saved: false });

export default function DriverRegister() {
  const { show: showDialog } = useDialog();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { edit } = useLocalSearchParams();
  const { user, profile, refreshProfile } = useAuth();
  const editing = edit === '1';

  const [step, setStep] = useState(0);
  const [providerId, setProviderId] = useState(null);
  const [loading, setLoading] = useState(editing);

  const [fullName, setFullName] = useState(profile?.full_name || user?.user_metadata?.full_name || '');
  const [phone, setPhone] = useState(profile?.phone || user?.user_metadata?.phone || '');
  const [vehicle, setVehicle] = useState('tuktuk');
  const [plate, setPlate] = useState('');
  const [idNumber, setIdNumber] = useState('');
  // Each slot holds either a picture he just took (`uri`) or one already on
  // file from a first application (`saved`), so editing never asks him to
  // photograph his ID card again just to change his plate.
  const [photos, setPhotos] = useState({
    selfie: emptySlot(),
    vehicle: emptySlot(),
    idCard: emptySlot(),
    papers: emptySlot(),
  });
  const [plateSeen, setPlateSeen] = useState(false);
  const [terms, setTerms] = useState(false);
  // Set when he jumped back from the review to change one answer: the button
  // then returns him to the review instead of walking the rest of the flow.
  const [backToReview, setBackToReview] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sheetRef = useRef(null);

  // Editing: his row and his four pictures are already there, so the flow opens
  // filled in and only what he changes is uploaded again.
  useEffect(() => {
    if (!editing) return;
    // A spinner with no way off it is a dead end: if there is no session yet,
    // say so and let him leave instead of waiting on a screen that never fills.
    if (!user?.id) {
      setError('محتاجين تسجل دخول علشان تعدّل بياناتك');
      setLoading(false);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const row = await getMyDriverProvider(user.id);
        if (!alive || !row) return;
        setProviderId(row.id);
        setFullName(row.full_name || row.name || '');
        setPhone(row.phone || '');
        setVehicle(row.vehicle_type || 'tuktuk');
        setPlate(row.plate || '');
        const [selfie, tuktuk] = await Promise.all([
          signedDriverPhoto(row.photo_path).catch(() => null),
          signedDriverPhoto(row.vehicle_photo_path).catch(() => null),
        ]);
        if (!alive) return;
        setPhotos({
          selfie: selfie ? { uri: selfie, saved: true } : emptySlot(),
          vehicle: tuktuk ? { uri: tuktuk, saved: true } : emptySlot(),
          idCard: { uri: null, saved: true },
          papers: { uri: null, saved: true },
        });
      } catch (caught) {
        if (alive) setError(caught.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [editing, user?.id]);

  const current = STEPS[step];
  const atReview = step === REVIEW;

  const takePhoto = async (key, from) => {
    setError('');
    const permission =
      from === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError(
        from === 'camera'
          ? 'محتاجين إذن الكاميرا علشان تصوّر'
          : 'محتاجين إذن الصور علشان تختار صورة',
      );
      return;
    }
    let result;
    try {
      result =
        from === 'camera'
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.6,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.6,
            });
    } catch {
      // A phone with no camera, or one the system refuses to hand over: say so
      // on the screen instead of leaving him on a button that does nothing.
      setError(
        from === 'camera'
          ? 'الكاميرا مش متاحة على الجهاز ده، اختار صورة من المعرض'
          : 'مش عارفين نفتح المعرض، جرّب تاني',
      );
      return;
    }
    if (result.canceled || !result.assets?.[0]?.uri) return;
    const uri = result.assets[0].uri;
    setPhotos((rows) => ({ ...rows, [key]: { uri, saved: false } }));
    // A new picture of the tuk-tuk means the old «النمرة باينة» answer no longer
    // applies: he has to look at this one and say so himself.
    if (key === 'vehicle') setPlateSeen(false);
  };

  const validate = () => {
    if (current?.key === 'selfie' || current?.key === 'vehicle' || current?.key === 'idCard' || current?.key === 'papers') {
      if (!photos[current.key].uri && !photos[current.key].saved) {
        return current.key === 'vehicle' ? 'صوّر التوك توك الأول' : `ارفع ${current.title}`;
      }
      // Only a picture he just took needs his word about the plate. A picture
      // already on file was confirmed when he sent it, and asking again on every
      // edit is a question with the same answer as last time.
      if (current.key === 'vehicle' && !plateSeen && !photos.vehicle.saved) {
        return 'أكد إن النمرة باينة في الصورة';
      }
      if (current.key === 'idCard' && !editing && !/^\d{14}$/.test(idNumber.trim())) return 'الرقم القومي ١٤ رقم';
      if (current.key === 'idCard' && editing && idNumber.trim() && !/^\d{14}$/.test(idNumber.trim())) {
        return 'الرقم القومي ١٤ رقم';
      }
      return '';
    }
    if (current?.key === 'details') {
      if (fullName.trim().length < 5) return 'اكتب اسمك بالكامل زي البطاقة';
      if (!plateIsUsable(plate)) return 'اكتب نمرة التوك توك';
      return '';
    }
    return '';
  };

  const next = () => {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    if (backToReview) {
      setBackToReview(false);
      setStep(REVIEW);
      return;
    }
    setStep((value) => Math.min(value + 1, REVIEW));
  };

  const back = () => {
    setError('');
    if (backToReview) {
      setBackToReview(false);
      setStep(REVIEW);
      return;
    }
    if (step > 0) setStep((value) => value - 1);
    else router.back();
  };

  const submit = async () => {
    setError('');
    if (!user?.id) return setError('لازم تسجل دخول الأول');
    if (fullName.trim().length < 5) return setError('اكتب اسمك بالكامل زي البطاقة');
    if (!EGYPT_PHONE.test(phone.trim())) return setError('رقم الموبايل لازم يبدأ ب 01 ويكون 11 رقم');
    if (!plateIsUsable(plate)) return setError('اكتب نمرة التوك توك');
    if (!editing) {
      if (!photos.selfie.uri) return setError('ارفع صورتك');
      if (!photos.vehicle.uri) return setError('ارفع صورة التوك توك');
      if (!photos.idCard.uri) return setError('ارفع صورة بطاقتك');
      if (!photos.papers.uri) return setError('ارفع صورة أوراق التوك توك');
      if (!/^\d{14}$/.test(idNumber.trim())) return setError('الرقم القومي ١٤ رقم');
    }
    if (!terms) {
      setError('لازم توافق على الشروط');
      // On a 320 phone the terms sit below the fold and the send button is
      // pinned, so a man can tap send and see only a red line. Bring the line he
      // has to tick into view instead of leaving him to find it.
      sheetRef.current?.scrollToEnd({ animated: true });
      return;
    }

    // The trial build cannot store a driver's papers or pictures anywhere, and
    // cannot take them back once stored. The flow still walks end to end, and
    // the send says why it stops.
    if (DEMO_MODE) {
      showDialog({ title: 'النسخة التجريبية', body: DEMO_DOCS_NOTE, confirmLabel: 'تمام' });
      return;
    }

    setBusy(true);
    try {
      if (editing && providerId) {
        await updateDriverApplication({
          userId: user.id,
          providerId,
          fullName: fullName.trim(),
          phone: phone.trim(),
          vehicle,
          plate: displayPlate(plate),
          idNumber: idNumber.trim(),
          selfieUri: photos.selfie.saved ? null : photos.selfie.uri,
          vehicleUri: photos.vehicle.saved ? null : photos.vehicle.uri,
          idCardUri: photos.idCard.saved ? null : photos.idCard.uri,
          papersUri: photos.papers.saved ? null : photos.papers.uri,
        });
      } else {
        await submitDriverApplication({
          userId: user.id,
          fullName: fullName.trim(),
          phone: phone.trim(),
          vehicle,
          plate: displayPlate(plate),
          idNumber: idNumber.trim(),
          idCardUri: photos.idCard.uri,
          selfieUri: photos.selfie.uri,
          vehicleUri: photos.vehicle.uri,
          papersUri: photos.papers.uri,
        });
      }
      await refreshProfile?.();
      router.replace('/driver/account');
    } catch (caught) {
      setError(caught.message || 'مش عارفين نبعت الطلب دلوقتي، جرّب تاني');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
          <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="رجوع">
            <Icon name="chevron-forward" size={22} color={COLORS.ink} />
          </Pressable>
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.md }}>
          <ActivityIndicator color={COLORS.orange} />
          {error ? <ErrorNote message={error} /> : null}
        </View>
      </View>
    );
  }

  const title = atReview ? 'كل حاجة جاهزة' : current.title;
  const sub = atReview ? 'شوف الصور والبيانات مرة، وبعدها ابعتهم للتأكيد.' : current.sub;
  const cta = atReview ? 'ابعت بياناتك للتأكيد' : backToReview ? 'رجوع للمراجعة' : current.cta;
  const note = atReview
    ? 'الإدارة بتراجع الصور والنمرة، وبتوصلك رسالة أول ما تتفعّل.'
    : current.note;

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={back} hitSlop={12} accessibilityLabel="رجوع">
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt size={12} color={COLORS.muted}>
            {atReview ? (editing ? 'تعديل بياناتك' : 'راجع') : `${step + 1} من ${STEPS.length}`}
          </Txt>
          <Txt size={19} weight="bold" style={{ marginTop: 2 }}>
            {title}
          </Txt>
          <Txt size={12} color={COLORS.muted} style={{ marginTop: 4, lineHeight: 19, textAlign: 'right' }}>
            {sub}
          </Txt>
        </View>
      </View>

      <ScrollView
        ref={sheetRef}
        contentContainerStyle={{ padding: SPACE.lg, gap: SPACE.md }}
        keyboardShouldPersistTaps="handled"
        testID={`signup-step-${atReview ? 'review' : current.key}`}
      >
        {atReview ? (
          <>
            <View style={styles.photoGrid}>
              {REVIEW_PHOTOS.map((item, index) => {
                const slot = photos[item.key];
                return (
                  <Pressable
                    key={item.key}
                    style={styles.photoTile}
                    onPress={() => {
                      setBackToReview(true);
                      setStep(index);
                    }}
                    testID={`edit-photo-${item.key}`}
                  >
                    {slot.uri ? (
                      <Image source={{ uri: slot.uri }} style={styles.photoTileImg} resizeMode="cover" />
                    ) : (
                      <View style={[styles.photoTileImg, styles.photoTileSaved]}>
                        <Icon name="checkmark-circle" size={20} color={COLORS.ok} />
                        <Txt size={10} color={COLORS.muted} style={{ marginTop: 4 }}>
                          مرفوعة
                        </Txt>
                      </View>
                    )}
                    <Txt size={10.5} color={COLORS.muted} style={styles.photoTileLabel}>
                      {item.label}
                    </Txt>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.card}>
              {[
                { label: 'الاسم', value: fullName, to: 2 },
                { label: 'نمرة التوك توك', value: displayPlate(plate), to: 2 },
                { label: 'نوع العربية', value: VEHICLE_CHOICES.find((c) => c.id === vehicle)?.label || '', to: 3 },
              ].map((row, index) => (
                <View key={row.label} style={[styles.row, index > 0 && styles.rowLine]}>
                  <Pressable
                    onPress={() => {
                      setBackToReview(true);
                      setStep(row.to);
                    }}
                    hitSlop={10}
                    testID={`edit-${row.label}`}
                  >
                    <Txt size={13} weight="semi" color={COLORS.orange}>
                      عدّل
                    </Txt>
                  </Pressable>
                  <View style={{ flex: 1, alignItems: 'flex-end' }}>
                    <Txt size={11} color={COLORS.muted}>
                      {row.label}
                    </Txt>
                    <Txt size={15} weight="semi" style={{ marginTop: 2 }}>
                      {row.value}
                    </Txt>
                  </View>
                </View>
              ))}
            </View>

            <Pressable onPress={() => setTerms((value) => !value)} style={styles.terms} testID="accept-terms">
              <View style={[styles.check, terms && styles.checkOn]}>
                {terms ? <Icon name="checkmark" size={13} color={COLORS.onPrimary} /> : null}
              </View>
              <Txt size={12} color={COLORS.ink} style={{ flex: 1, lineHeight: 20 }}>
                أوافق على شروط الاستخدام وسياسة الخصوصية، وإن فلاش منصة وسيطة بيني وبين الراكب والسعر بيتفق عليه بيننا والدفع كاش.
              </Txt>
            </Pressable>
          </>
        ) : (
          <StepBody
            step={current.key}
            photos={photos}
            plateSeen={plateSeen}
            setPlateSeen={setPlateSeen}
            takePhoto={takePhoto}
            fullName={fullName}
            setFullName={setFullName}
            phone={phone}
            setPhone={setPhone}
            plate={plate}
            setPlate={setPlate}
            idNumber={idNumber}
            setIdNumber={setIdNumber}
            vehicle={vehicle}
            setVehicle={setVehicle}
            editing={editing}
          />
        )}
      </ScrollView>

      <View style={[styles.bar, { paddingBottom: insets.bottom + SPACE.sm }]}>
        {error ? <ErrorNote message={error} /> : null}
        <Pressable
          onPress={atReview ? submit : next}
          disabled={busy}
          style={[styles.submit, busy && { opacity: 0.7 }]}
          testID={atReview ? 'submit-driver' : `next-${current.key}`}
        >
          {busy ? (
            <ActivityIndicator color={COLORS.onPrimary} />
          ) : (
            <Txt size={15} weight="bold" color={COLORS.onPrimary} numberOfLines={1}>
              {cta}
            </Txt>
          )}
        </Pressable>
        {note ? (
          <Txt size={10.5} color={COLORS.faint} align="center" style={{ marginTop: 6, lineHeight: 16 }}>
            {note}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

// One question per screen. The photo steps share one body because they are the
// same question four times: show a picture, or take one.
function StepBody({
  step,
  photos,
  plateSeen,
  setPlateSeen,
  takePhoto,
  fullName,
  setFullName,
  phone,
  setPhone,
  plate,
  setPlate,
  idNumber,
  setIdNumber,
  vehicle,
  setVehicle,
  editing,
}) {
  const isPhoto = ['selfie', 'vehicle', 'idCard', 'papers'].includes(step);

  if (isPhoto) {
    const slot = photos[step];
    const spec = STEPS.find((item) => item.key === step);
    return (
      <>
        <View style={[styles.photoBox, !slot.uri && styles.photoBoxEmpty]}>
          {slot.uri ? (
            <Image source={{ uri: slot.uri }} style={styles.photoImg} resizeMode="cover" />
          ) : (
            <View style={styles.photoEmptyInner}>
              <Icon name="person-outline" size={46} color={COLORS.faint} />
              <Txt size={12} color={COLORS.muted} style={{ marginTop: 8 }}>
                {slot.saved ? 'مرفوعة، اضغط لو عايز تغيرها' : spec.empty}
              </Txt>
            </View>
          )}
        </View>

        <View style={styles.pickRow}>
          <Pressable onPress={() => takePhoto(step, 'camera')} style={styles.pick} testID={`camera-${step}`}>
            <Icon name="camera-outline" size={17} color={COLORS.ink} />
            <Txt size={13} weight="semi">
              افتح الكاميرا
            </Txt>
          </Pressable>
          <Pressable onPress={() => takePhoto(step, 'gallery')} style={styles.pick} testID={`pick-${step}`}>
            <Icon name="images-outline" size={17} color={COLORS.ink} />
            <Txt size={13} weight="semi">
              {slot.uri ? 'غيّر الصورة' : 'اختار من المعرض'}
            </Txt>
          </Pressable>
        </View>

        {step === 'vehicle' ? (
          <Pressable
            onPress={() => setPlateSeen((value) => !value)}
            style={[styles.confirm, plateSeen && styles.confirmOn]}
            testID="plate-seen"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: plateSeen }}
          >
            <View style={[styles.check, plateSeen && styles.checkOn]}>
              {plateSeen ? <Icon name="checkmark" size={13} color={COLORS.onPrimary} /> : null}
            </View>
            <Txt size={12.5} color={plateSeen ? COLORS.ok : COLORS.ink} style={{ flex: 1 }}>
              أنا متأكد النمرة باينة
            </Txt>
          </Pressable>
        ) : null}

        {step === 'idCard' ? (
          <View style={styles.card}>
            <Txt size={11} color={COLORS.muted}>
              الرقم القومي
            </Txt>
            <TextInput
              value={idNumber}
              onChangeText={setIdNumber}
              placeholder={editing ? 'سيبه فاضي لو مش عايز تغيّره' : '١٤ رقم زي البطاقة'}
              placeholderTextColor={COLORS.faint}
              keyboardType="number-pad"
              maxLength={14}
              style={styles.input}
              testID="id-number"
            />
            <Txt size={10} color={COLORS.faint} style={{ marginTop: 6 }}>
              بيتشفر ومحدش بيشوفه غير الإدارة وقت المراجعة
            </Txt>
          </View>
        ) : null}
      </>
    );
  }

  if (step === 'details') {
    return (
      <>
        <View style={styles.card}>
          <Txt size={11} color={COLORS.muted}>
            الاسم
          </Txt>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="محمد أحمد علي"
            placeholderTextColor={COLORS.faint}
            style={styles.input}
            testID="full-name"
          />
          <Txt size={11} color={COLORS.muted} style={{ marginTop: SPACE.md }}>
            رقم الموبايل
          </Txt>
          <TextInput
            value={phone}
            onChangeText={setPhone}
            placeholder="01xxxxxxxxx"
            placeholderTextColor={COLORS.faint}
            keyboardType="phone-pad"
            style={styles.input}
            testID="phone"
          />
        </View>

        <View style={styles.card}>
          <Txt size={11} color={COLORS.muted}>
            نمرة التوك توك
          </Txt>
          <TextInput
            value={plate}
            onChangeText={(text) => setPlate(normalizePlate(text))}
            placeholder="مثال: 4821 د ف"
            placeholderTextColor={COLORS.faint}
            style={styles.input}
            testID="plate"
          />
          <Txt size={10} color={COLORS.faint} style={{ marginTop: 6 }}>
            زي ما هي مكتوبة على العربية بالظبط
          </Txt>
        </View>
      </>
    );
  }

  if (step === 'type') {
    return (
      <View style={styles.vehicles}>
        {VEHICLE_CHOICES.map((choice) => {
          const active = vehicle === choice.id;
          return (
            <Pressable
              key={choice.id}
              onPress={() => setVehicle(choice.id)}
              style={[styles.vehicleCard, active && styles.vehicleCardActive]}
              testID={`vehicle-${choice.id}`}
            >
              <Image
                source={VEHICLE_ART[choice.id]}
                style={styles.vehicleArt}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
              <Txt size={15} weight="bold" color={active ? COLORS.ink : COLORS.ink} style={{ marginTop: 8 }}>
                {choice.label}
              </Txt>
              <Txt size={11} color={COLORS.muted} style={{ marginTop: 3, textAlign: 'center' }}>
                {choice.id === 'tuktuk' ? 'التلات عجلات العادي' : 'الي بعربية مقفولة'}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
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
  input: {
    marginTop: 6,
    height: 46,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    color: COLORS.ink,
    paddingHorizontal: SPACE.md,
    fontFamily: FONTS.regular,
    fontSize: 14,
    textAlign: 'right',
  },
  photoBox: {
    height: 190,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBoxEmpty: { borderStyle: 'dashed', borderColor: COLORS.line },
  photoImg: { width: '100%', height: '100%' },
  photoEmptyInner: { alignItems: 'center', justifyContent: 'center' },
  pickRow: { flexDirection: 'row', gap: SPACE.sm },
  pick: {
    flex: 1,
    height: 46,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    padding: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  confirmOn: { borderColor: COLORS.ok },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  photoTile: { width: '48%', borderRadius: RADIUS.md, overflow: 'hidden' },
  photoTileImg: {
    width: '100%',
    height: 96,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.raised,
  },
  photoTileSaved: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.line },
  photoTileLabel: { marginTop: 5 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACE.md },
  rowLine: { borderTopWidth: 1, borderTopColor: COLORS.line },
  vehicles: { flexDirection: 'row', gap: SPACE.md },
  vehicleCard: {
    flex: 1,
    paddingVertical: SPACE.lg,
    paddingHorizontal: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    alignItems: 'center',
  },
  vehicleCardActive: { borderColor: COLORS.orange, backgroundColor: COLORS.orangeSoft },
  // The vehicle is drawn, not an icon glyph: at 56 px the three-wheeler's
  // canopy and single front wheel read apart from the car at a glance.
  vehicleArt: { width: 56, height: 56 },
  terms: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm, paddingHorizontal: SPACE.xs },
  check: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  bar: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    gap: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.bg,
  },
  submit: {
    height: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
