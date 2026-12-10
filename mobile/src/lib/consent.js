import AsyncStorage from '@react-native-async-storage/async-storage';

// One key, bumped only if the wording of the consent changes in a way that
// needs asking again. Stored on the device, so it survives a sign-out.
export const CONSENT_KEY = 'flash.consent.v1';

export async function readConsent() {
  try {
    return (await AsyncStorage.getItem(CONSENT_KEY)) === 'yes';
  } catch {
    return false;
  }
}

export async function saveConsent() {
  try {
    await AsyncStorage.setItem(CONSENT_KEY, 'yes');
    return true;
  } catch {
    return false;
  }
}
