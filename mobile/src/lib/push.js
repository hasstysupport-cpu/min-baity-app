import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

let configured = false;

function configureHandler() {
  if (configured) return;
  configured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// Registers the device for Expo push. Silently does nothing when push is not
// available: Expo Go on Android (SDK 53+) cannot receive remote push, a denied
// permission is fine, and a simulator has no push at all. The app must keep
// working in all of those cases.
export async function registerForPush(userId) {
  if (!userId) return null;

  configureHandler();

  try {
    if (!Device.isDevice) {
      console.log('[push] simulator: skipping remote push');
      return null;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'التنبيهات',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#0F766E',
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const asked = await Notifications.requestPermissionsAsync();
      status = asked.status;
    }

    if (status !== 'granted') {
      console.log('[push] permission denied: continuing without push');
      return null;
    }

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ||
      Constants?.easConfig?.projectId ||
      null;

    if (!projectId) {
      console.log('[push] no EAS projectId yet (run npx eas init): skipping push');
      return null;
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResponse?.data;
    if (!token) return null;

    const { error } = await supabase
      .from('push_tokens')
      .upsert(
        {
          user_id: userId,
          token,
          platform: Platform.OS === 'ios' ? 'ios' : 'android',
        },
        { onConflict: 'token' },
      );

    if (error) {
      console.log('[push] could not save the token:', error.message);
      return null;
    }

    console.log('[push] registered');
    return token;
  } catch (error) {
    // Expo Go on Android throws here. That is expected and must stay silent.
    console.log('[push] unavailable:', error.message);
    return null;
  }
}
