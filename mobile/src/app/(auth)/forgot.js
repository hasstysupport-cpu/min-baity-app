import { Link } from 'expo-router';
import { Linking, View } from 'react-native';

import Button from '../../components/Button';
import Screen from '../../components/Screen';
import { Card, Txt } from '../../components/ui';
import { COLORS, SPACE } from '../../lib/constants';

const SUPPORT_PHONE = '01000000000';

export default function ForgotScreen() {
  return (
    <Screen title="نسيت الباسورد" back>
      <Card>
        <Txt size={15} weight="semi">
          بنرجع الباسورد بالدعم
        </Txt>
        <Txt size={14} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
          مفيش رسايل SMS في النسخة التجريبية. كلّم الدعم على الرقم اللي تحت، وهما هيسألوك على رقمك
          واسمك وهيعملوا لك باسورد جديد.
        </Txt>
      </Card>

      <View style={{ marginTop: SPACE.lg }}>
        <Button label={`اتصل بالدعم ${SUPPORT_PHONE}`} onPress={() => Linking.openURL(`tel:${SUPPORT_PHONE}`)} />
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
