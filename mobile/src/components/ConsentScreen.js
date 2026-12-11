import { useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Button from './Button';
import Icon from './Icon';
import { Txt } from './ui';
import { APP, COLORS, RADIUS, SPACE } from '../lib/constants';
import { LEGAL_URLS } from '../lib/legal';

const LOGO = require('../../assets/images/logo.png');

const POINTS = [
  {
    icon: 'location-outline',
    title: 'بنستخدم موقعك علشان المشوار',
    body: 'وقت ما تطلب مشوار وطول ما هو شغال بس. مش بنتابعك في أي وقت تاني.',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'رقمك مش بيظهر للطرف التاني',
    body: 'السواق يشوف اسمك، وإنت تشوف اسمه. التواصل من جوه التطبيق.',
  },
  {
    icon: 'information-circle-outline',
    title: 'إحنا وسيط، مش شركة نقل',
    body: 'فلاش مؤسسة فردية مملوكة لصاحبها، مش تابعة لشركة تانية. بنوصّل الراكب بالسواق، والسعر بيتفقوا عليه بينهم، وبيتدفع كاش على الأرض، ومش بنمسك فلوس.',
  },
  {
    icon: 'people-outline',
    title: 'المشروع علشان يشغّل شباب المدينة',
    body: 'الفكرة إن السواق والحرفي والمدرّس يلاقوا شغل من غير مكتب ولا وسيط تقليدي.',
  },
];

function DocLink({ label, url }) {
  return (
    <Pressable
      onPress={() => Linking.openURL(url).catch(() => {})}
      accessibilityRole="link"
      style={({ pressed }) => [styles.docLink, pressed && { opacity: 0.7 }]}
    >
      <Txt variant="micro" color={COLORS.orange}>
        {label}
      </Txt>
      <Icon name="chevron-back" size={13} color={COLORS.faint} />
    </Pressable>
  );
}

// First launch only, before sign-in. Nothing else in the app renders until the
// person has seen the two documents and tapped the button.
export default function ConsentScreen({ onAccept }) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);

  return (
    <View style={[styles.root, { paddingTop: insets.top + SPACE.md, paddingBottom: insets.bottom + SPACE.md }]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Image source={LOGO} style={styles.logo} resizeMode="contain" />

        <Txt variant="title" align="center" style={{ marginTop: SPACE.lg }}>
          قبل ما تبدأ
        </Txt>
        <Txt variant="meta" color={COLORS.muted} align="center" style={{ marginTop: SPACE.xs }}>
          {APP.tagline_ar}
        </Txt>

        <View style={styles.card}>
          {POINTS.map((point, index) => (
            <View key={point.title} style={[styles.point, index > 0 && styles.pointBorder]}>
              <View style={styles.pointIcon}>
                <Icon name={point.icon} size={17} color={COLORS.orange} />
              </View>
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Txt variant="bodyStrong">{point.title}</Txt>
                <Txt variant="caption" color={COLORS.muted} style={{ marginTop: 3 }}>
                  {point.body}
                </Txt>
              </View>
            </View>
          ))}
        </View>

        <View style={[styles.card, styles.docCard]}>
          <Txt variant="caption" color={COLORS.muted}>
            باستخدامك التطبيق إنت موافق على:
          </Txt>
          <View style={styles.docRow}>
            <DocLink label="سياسة الخصوصية" url={LEGAL_URLS.privacy} />
            <Txt variant="caption" color={COLORS.faint}>
              ·
            </Txt>
            <DocLink label="شروط الاستخدام" url={LEGAL_URLS.terms} />
          </View>
        </View>
      </ScrollView>

      {/* The one action on the screen, under a hairline so it reads as the end
          of the page rather than as one more card in the scroll. */}
      <View style={styles.footer}>
        <Button
          label="أوافق وأكمل"
          size="lg"
          loading={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await onAccept();
            } finally {
              setBusy(false);
            }
          }}
        />
        <Txt variant="caption" color={COLORS.faint} align="center" style={{ marginTop: SPACE.sm }}>
          تقدر ترجع تقرا الصفحتين في أي وقت من حسابي
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md },
  logo: { width: 148, height: 62, alignSelf: 'center', marginTop: SPACE.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.md,
    marginTop: SPACE.lg,
  },
  point: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.sm, paddingVertical: SPACE.sm },
  pointBorder: { borderTopWidth: 1, borderTopColor: COLORS.line },
  pointIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.orangeSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  docCard: { paddingVertical: SPACE.md },
  docRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: SPACE.sm, marginTop: SPACE.sm },
  docLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
