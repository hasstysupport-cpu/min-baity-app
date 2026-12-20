import { Link } from 'expo-router';
import { View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import { Card, Txt } from '../../components/ui';
import { useDialog } from '../../components/DialogProvider';
import { DEMO_MODE, placeCall } from '../../lib/demo';
import { COLORS, SPACE } from '../../lib/constants';

const SUPPORT_PHONE = '01000000000';

export default function ForgotScreen() {
  // The support call is a phone button like every other one, and the trial build
  // must not place a real call: this one was going straight to the dialer.
  const { show: showDialog } = useDialog();
  return (
    <Screen title="نسيت الباسورد" back>
      <Card>
        <Txt size={15} weight="semi">
          بنرجع الباسورد بالدعم
        </Txt>
        <Txt size={14} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
          {DEMO_MODE
            ? 'مفيش رسايل SMS في النسخة التجريبية. كلّم الدعم على الرقم اللي تحت، وهما هيسألوك على رقمك واسمك وهيعملوا لك باسورد جديد.'
            : 'هنبعتلك كود على رقمك تعمل بيه باسورد جديد. لو الرقم اتغير، كلّم الدعم على الرقم اللي تحت.'}
        </Txt>
      </Card>

      <View style={{ marginTop: SPACE.lg }}>
        <Button label={`اتصل بالدعم ${SUPPORT_PHONE}`} onPress={() => placeCall(SUPPORT_PHONE, showDialog)} />
      </View>

      <View style={{ marginTop: SPACE.lg, alignItems: 'center' }}>
        <Link href="/login" asChild>
          <Txt size={14} weight="semi" color={COLORS.accent}>
            رجوع لتسجيل الدخول
          </Txt>
        </Link>
      </View>
    </Screen>
  );
}
