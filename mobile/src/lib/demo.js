// The trial build.
//
// This app goes to testers as an APK pointed at a demo project, and two things
// in it reach the outside world in a way a demo must not. The driver's identity
// papers go into storage and cannot be taken back by the person who sent them,
// and every phone button places a real call — including a hard-coded 123, which
// in Egypt is the police emergency line.
//
// One build-time flag turns both off without removing the screens: the buttons
// stay where they are, say why they do nothing, and nothing leaves the phone.
// A real build drops the flag and everything works.
import { Alert, Linking } from 'react-native';

export const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === '1';

export const DEMO_CALL_NOTE = 'النسخة التجريبية مش بتتصل بأرقام حقيقية';
export const DEMO_DOCS_NOTE =
  'رفع الأوراق متوقف في النسخة التجريبية. مفيش مستندات حقيقية بتتخزن على السيرفر.';

// Every phone button in the app goes through here, so the trial build cannot
// place a call from a screen somebody forgot to gate.
export function placeCall(phone) {
  if (DEMO_MODE) {
    Alert.alert('النسخة التجريبية', DEMO_CALL_NOTE);
    return;
  }
  if (!phone) return;
  Linking.openURL(`tel:${phone}`).catch(() => {});
}
