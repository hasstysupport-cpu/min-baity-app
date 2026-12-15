// Reaching the driver when something lands while he is working.
//
// A new request shows up on his home screen by itself, live. An errand the
// customer adds mid-trip had no such path: it only existed inside the trip
// screen, so a driver looking at the road never saw it and the errand sat
// unanswered. This is the one place that raises the phone: a system
// notification when the phone allows it, and a vibration either way. A denied
// permission or a build without notifications still gets the buzz and the card
// on the screen.

import * as Notifications from 'expo-notifications';
import { Platform, Vibration } from 'react-native';

const CHANNEL = 'requests';

let channelReady = false;
let handlerReady = false;

function setHandlerOnce() {
  if (handlerReady) return;
  handlerReady = true;
  try {
    // Without this the notification is silent while the app is in front, which
    // is exactly when a driver is looking at his trip screen.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // no notifications in this build; the vibration below is the alert
  }
}

export async function ensureAlertChannel() {
  setHandlerOnce();
  if (Platform.OS !== 'android' || channelReady) return;
  channelReady = true;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'طلبات ومشاوير',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 300, 200, 300],
      lightColor: '#0F766E',
      sound: 'default',
    });
  } catch {
    // keep going: the banner and the vibration are the parts that always work
  }
}

// Asked once, when the driver opens his reception. A no is respected and the
// app keeps working.
export async function askToBeAlerted() {
  try {
    await ensureAlertChannel();
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') return true;
    if (existing.canAskAgain === false) return false;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.status === 'granted';
  } catch {
    return false;
  }
}

// The alert itself: buzz now, and a notification on the lock screen if the
// phone lets one through. Returns whether the notification went out, so a
// caller can say so honestly instead of assuming.
export async function alertNow({ title, body }) {
  try {
    Vibration.vibrate([0, 300, 200, 300]);
  } catch {
    // a device with no vibrator still gets the notification
  }
  try {
    await ensureAlertChannel();
    const permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted') return false;
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}
