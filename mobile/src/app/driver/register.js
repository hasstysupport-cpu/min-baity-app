// التسجيل كسواق — the whole application in one screen, because a driver on a
// phone in Fuwwah should not have to guess how many steps are left: his details,
// his vehicle, his four pictures, and the terms, then he sends it and waits.
//
// Until an admin approves him the account exists but the dashboard stays shut:
// going online and taking a ride both need status = 'approved', and the database
// refuses to let him set that himself.

import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import { submitDriverApplication } from '../../lib/api';
import { DEMO_DOCS_NOTE, DEMO_MODE } from '../../lib/demo';
import { useDialog } from '../../components/DialogProvider';
import { useAuth } from '../../lib/auth';
import { COLORS, EGYPT_PHONE, RADIUS, SPACE, VEHICLE_TYPES } from '../../lib/constants';

// His two vehicles, named in his words, from the one list both screens read.
const VEHICLE_CHOICES = VEHICLE_TYPES;

const PHOTOS = [
  { key: 'idCardUri', kind: 'id_card', label: 'بطاقتك', hint: 'وش البطاقة واضح، الأرقام تبان' },
  { key: 'selfieUri', kind: 'selfie', label: 'صورة سيلفي', hint: 'وشك واضح، من غير شمس ورا' },
  { key: 'vehicleUri', kind: 'vehicle', label: 'صورة التوك توك', hint: 'التوك توك والنمر باينين في الصورة' },
  { key: 'papersUri', kind: 'papers', label: 'أوراق العربية', hint: 'رخصة التوك توك أو أوراقه، والأرقام تبان' },
];

export default function DriverRegister() {
  const { show: showDialog } = useDialog();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile, refreshProfile } = useAuth();

  const [fullName, setFullName] = useState(profile?.full_name || user?.user_metadata?.full_name || '');
  const [phone, setPhone] = useState(profile?.phone || user?.user_metadata?.phone || '');
  const [vehicle, setVehicle] = useState('tuktuk');
  const [plate, setPlate] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [photos, setPhotos] = useState({
    idCardUri: null,
    selfieUri: null,
    vehicleUri: null,
    papersUri: null,
  });
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (key) => {
    setError('');
    if (DEMO_MODE) {
      showDialog({ title: 'النسخة التجريبية', body: DEMO_DOCS_NOTE, confirmLabel: 'تمام' });
      return;
    }
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('محتاجين إذن الصور علشان ترفع البطاقة وصورة العربية');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.6,
    });
    if (!result.canceled && result.assets?.[0]?.uri) {
      setPhotos((current) => ({ ...current, [key]: result.assets[0].uri }));
    }
  };

  const submit = async () => {
    setError('');
    if (!user?.id) return setError('لازم تسجل دخول الأول');
    if (fullName.trim().length < 5) return setError('اكتب اسمك بالكامل زي البطاقة');
    if (!EGYPT_PHONE.test(phone.trim())) return setError('رقم الموبايل لازم يبدأ ب 01 ويكون 11 رقم');
    if (plate.trim().length < 3) return setError('اكتب نمرة التوك توك');
    if (!photos.idCardUri) return setError('ارفع صورة بطاقتك');
    if (!photos.selfieUri) return setError('ارفع صورة سيلفي');
    if (!photos.vehicleUri) return setError('ارفع صورة التوك توك');
    if (!photos.papersUri) return setError('ارفع صورة أوراق التوك توك');
    // The national ID number is the one thing the panel cannot get from the
    // pictures: it is stored encrypted, and only this call can write it.
    if (!/^\d{14}$/.test(idNumber.trim())) return setError('الرقم القومي ١٤ رقم');
    if (!terms) return setError('لازم توافق على الشروط');

    setBusy(true);
    try {
      await submitDriverApplication({
        userId: user.id,
        fullName: fullName.trim(),
        phone: phone.trim(),
        vehicle,
        plate: plate.trim(),
        idNumber: idNumber.trim(),
        idCardUri: photos.idCardUri,
        selfieUri: photos.selfieUri,
        vehicleUri: photos.vehicleUri,
        papersUri: photos.papersUri,
      });
      await refreshProfile?.();
      router.replace('/driver/account');
    } catch (caught) {
      setError(caught.message || 'مش عارفين نبعت الطلب دلوقتي، جرّب تاني');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt size={19} weight="bold">
            سجّل كسواق
          </Txt>
          <Txt size={12} color={COLORS.muted}>
            بنراجع بياناتك وصورك، وبعدها تستلم مشاوير
          </Txt>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACE.lg, paddingBottom: SPACE.xxl + insets.bottom, gap: SPACE.md }}>
        <View style={styles.card}>
          <Txt size={13} weight="semi" style={{ marginBottom: SPACE.sm }}>
            بياناتك
          </Txt>
          <Txt size={11} color={COLORS.muted}>
            الاسم زي البطاقة
          </Txt>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="محمد أحمد علي"
            placeholderTextColor={COLORS.faint}
            style={styles.input}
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
          />
        </View>

        <View style={styles.card}>
          <Txt size={13} weight="semi" style={{ marginBottom: SPACE.sm }}>
            عربيتك
          </Txt>
          <View style={styles.vehicles}>
            {VEHICLE_CHOICES.map((choice) => {
              const active = vehicle === choice.id;
              return (
                <Pressable
                  key={choice.id}
                  onPress={() => setVehicle(choice.id)}
                  style={[styles.vehicle, active && styles.vehicleActive]}
                >
                  <Icon name={choice.icon} size={17} color={active ? COLORS.onAccent : COLORS.orange} />
                  <Txt size={12} weight="semi" color={active ? COLORS.onAccent : COLORS.ink}>
                    {choice.label}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
          <Txt size={11} color={COLORS.muted} style={{ marginTop: SPACE.md }}>
            نمرة العربية
          </Txt>
          <TextInput
            value={plate}
            onChangeText={setPlate}
            placeholder="مثال: ٣٢٤٥ ر"
            placeholderTextColor={COLORS.faint}
            style={styles.input}
          />
          <Txt size={11} color={COLORS.muted} style={{ marginTop: SPACE.md }}>
            الرقم القومي
          </Txt>
          <TextInput
            value={idNumber}
            onChangeText={setIdNumber}
            placeholder="١٤ رقم زي البطاقة"
            placeholderTextColor={COLORS.faint}
            keyboardType="number-pad"
            maxLength={14}
            style={styles.input}
          />
          <Txt size={10} color={COLORS.faint} style={{ marginTop: 4 }}>
            بيتشفر ومحدش بيشوفه غير الإدارة وقت المراجعة
          </Txt>
        </View>

        <View style={styles.card}>
          <Txt size={13} weight="semi" style={{ marginBottom: SPACE.sm }}>
            صورك
          </Txt>
          {PHOTOS.map((photo) => {
            const uri = photos[photo.key];
            return (
              <Pressable
                key={photo.key}
                onPress={() => pick(photo.key)}
                style={[styles.photoRow, uri && styles.photoRowDone]}
                testID={`pick-${photo.kind}`}
              >
                {uri ? (
                  <Image source={{ uri }} style={styles.thumb} />
                ) : (
                  <View style={styles.thumbEmpty}>
                    <Icon name="camera-outline" size={18} color={COLORS.orange} />
                  </View>
                )}
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Txt size={13} weight="semi">
                    {photo.label}
                  </Txt>
                  <Txt size={11} color={COLORS.muted} style={{ marginTop: 2 }} numberOfLines={2}>
                    {uri ? 'اترفعت، اضغط لو عايز تغيرها' : photo.hint}
                  </Txt>
                </View>
                <Icon name={uri ? 'checkmark-circle' : 'chevron-back'} size={16} color={uri ? COLORS.ok : COLORS.faint} />
              </Pressable>
            );
          })}
          <Txt size={10.5} color={COLORS.faint} style={{ marginTop: SPACE.sm }}>
            الصور بتتشوف من الإدارة بس، ومحدش بيشوفها غيرهم.
          </Txt>
        </View>

        <Pressable onPress={() => setTerms((value) => !value)} style={styles.terms} testID="accept-terms">
          <View style={[styles.check, terms && styles.checkOn]}>
            {terms ? <Icon name="checkmark" size={13} color={COLORS.onPrimary} /> : null}
          </View>
          <Txt size={12} color={COLORS.ink} style={{ flex: 1, lineHeight: 20 }}>
            أوافق على شروط الاستخدام وسياسة الخصوصية، وإن فلاش منصة وسيطة بيني وبين الراكب والسعر بيتفق عليه بيننا والدفع كاش.
          </Txt>
        </Pressable>

        {error ? <ErrorNote message={error} /> : null}

        <Pressable onPress={submit} disabled={busy} style={[styles.submit, busy && { opacity: 0.7 }]} testID="submit-driver">
          {busy ? (
            <ActivityIndicator color={COLORS.onPrimary} />
          ) : (
            <Txt size={15} weight="bold" color={COLORS.onPrimary}>
              ابعت الطلب
            </Txt>
          )}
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
  input: {
    marginTop: 6,
    height: 46,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
    color: COLORS.ink,
    paddingHorizontal: SPACE.md,
    fontFamily: 'Rubik-Regular',
    fontSize: 14,
    textAlign: 'right',
  },
  vehicles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  vehicle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACE.md,
    height: 38,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.raised,
  },
  vehicleActive: { backgroundColor: COLORS.orange, borderColor: COLORS.orange },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingVertical: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  photoRowDone: {},
  thumb: { width: 44, height: 44, borderRadius: 10 },
  thumbEmpty: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  terms: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm, paddingHorizontal: SPACE.xs },
  check: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkOn: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  submit: {
    height: 52,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
