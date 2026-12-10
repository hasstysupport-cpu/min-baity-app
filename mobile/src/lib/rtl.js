// Forces the app into right-to-left layout.
//
// React Native only applies RTL at startup, so changing the flag needs a
// reload. In Expo Go `Updates.reloadAsync` is not available; there we set the
// flag once, persist a marker and tell the caller a manual restart is needed.
// Everything in this app is also laid out with explicit text alignment, so the
// screens stay readable even before that restart happens.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { I18nManager } from 'react-native';

const KEY = 'minbaity.rtl';

let reloadAttempted = false;

export async function setupRtl() {
  try {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(true);

    const already = await AsyncStorage.getItem(KEY);
    if (already === '1') return { needsRestart: false };

    await AsyncStorage.setItem(KEY, '1');

    if (I18nManager.isRTL) return { needsRestart: false };

    if (!reloadAttempted) {
      reloadAttempted = true;
      try {
        const Updates = require('expo-updates');
        if (Updates?.isEnabled && Updates.reloadAsync) {
          await Updates.reloadAsync();
          return { needsRestart: false };
        }
      } catch {
        // expo-updates is not installed in Expo Go; fall through.
      }
    }

    return { needsRestart: true };
  } catch {
    return { needsRestart: false };
  }
}
