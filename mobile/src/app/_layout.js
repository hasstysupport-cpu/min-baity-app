import { useFonts } from 'expo-font';
import { Stack, useGlobalSearchParams, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import ConsentScreen from '../components/ConsentScreen';
import { DialogProvider } from '../components/DialogProvider';
import NewRequestBanner from '../components/NewRequestBanner';
import { Txt } from '../components/ui';
import { AuthProvider, useAuth } from '../lib/auth';
import { readConsent, saveConsent } from '../lib/consent';
import { COLORS, SPACE } from '../lib/constants';
import { setupRtl } from '../lib/rtl';

SplashScreen.preventAutoHideAsync().catch(() => {});

const LOGO = require('../../assets/images/logo.png');

function RootNavigator({ rtlNeedsRestart }) {
  const insets = useSafeAreaInsets();
  const { session, profile, loading, isDriver } = useAuth();
  const segments = useSegments();
  const { role: requestedRole } = useGlobalSearchParams();
  const router = useRouter();

  // null until the device has been read, then true/false.
  const [consented, setConsented] = useState(null);

  useEffect(() => {
    let alive = true;
    readConsent().then((value) => {
      if (alive) setConsented(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (loading || !consented) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inDriver = segments[0] === 'driver';

    if (!session && !inAuthGroup) {
      router.replace('/login');
      return;
    }

    if (session && inAuthGroup) {
      const startingApplication = segments[1] === 'register' && requestedRole === 'driver';
      router.replace(startingApplication ? '/driver/register' : profile?.role === 'driver' ? '/driver' : '/');
      return;
    }

    // A driver account lives on the driver screen, a customer on the tabs. The
    // sign-up and the account screen are the exception: a customer has to be
    // able to apply, and to read the answer, without being a driver yet.
    const driverArea = segments[1];
    const driverOnly = inDriver && (driverArea === undefined || driverArea === 'trip');
    if (session && profile && !inAuthGroup) {
      // The screens both sides share. A driver opening the support form or the
      // ride chat was sent straight home by this guard, so «كلّمنا» and the
      // chat button did nothing on his phone. The ride screen stays out: that
      // one belongs to the customer.
      // The courier screen and the shop screen belong here too. A driver who
      // also delivers was bounced back to the driver home the moment he opened
      // them, so the courier side could not be reached on his phone at all.
      const sharedWithDrivers = ['support', 'chat', 'profile-edit', 'courier', 'shop'];
      const onSharedScreen = sharedWithDrivers.includes(segments[0]);
      if (profile.role === 'driver' && !inDriver && !onSharedScreen) router.replace('/driver');
      // An approved driver row counts, not only the role: a customer who was
      // approved as a driver keeps role 'customer', and this line used to send
      // him straight back to the customer home when he tapped "open driver mode".
      if (!isDriver && driverOnly) router.replace('/');
    }
  }, [session, profile, isDriver, loading, consented, segments, requestedRole, router]);

  // The half second between the splash and the first screen shows the mark
  // rather than the word "لحظة" alone: it is the first thing a new user sees,
  // and the splash it replaces is the same logo on the same black.
  if (consented === null || loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg }}>
        <Image source={LOGO} style={{ width: 160, height: 92 }} resizeMode="contain" />
        <Txt variant="meta" color={COLORS.muted} style={{ marginTop: SPACE.lg }}>
          لحظة...
        </Txt>
      </View>
    );
  }

  // Nothing else renders on a fresh install until the two documents have been
  // shown and accepted. Asked once per device, before any account exists.
  if (!consented) {
    return (
      <ConsentScreen
        onAccept={async () => {
          await saveConsent();
          setConsented(true);
        }}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {__DEV__ && rtlNeedsRestart && segments[0] !== '(auth)' ? (
        <View
          style={{
            backgroundColor: COLORS.warnSoft,
            paddingHorizontal: SPACE.lg,
            paddingTop: insets.top + SPACE.xs,
            paddingBottom: SPACE.sm,
          }}
        >
          <Txt variant="caption" color={COLORS.warn}>
            اقفل التطبيق وافتحه تاني علشان الاتجاه العربي يظبط خالص
          </Txt>
        </View>
      ) : null}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: COLORS.bg },
          animation: 'slide_from_left',
        }}
      />
      {/* A request that lands while the driver is on another screen. It sits
          over the app, above the router, so it does not depend on which screen
          is open and cannot be missed behind one. */}
      <NewRequestBanner />
    </View>
  );
}

export default function RootLayout() {
  // Rubik, five real weight files, the face he picked from the sample sheet and
  // the one the orders app uses, so the first paint is already in the right
  // face and nothing is fetched at runtime.
  // IBM Plex Sans Arabic, the family he picked. Every weight the app uses is
  // loaded here, and the names match FONTS in lib/tokens.js exactly.
  const [fontsLoaded, fontError] = useFonts({
    'IBMPlexSansArabic-Regular': require('../../assets/fonts/IBMPlexSansArabic-Regular.ttf'),
    'IBMPlexSansArabic-Medium': require('../../assets/fonts/IBMPlexSansArabic-Medium.ttf'),
    'IBMPlexSansArabic-SemiBold': require('../../assets/fonts/IBMPlexSansArabic-SemiBold.ttf'),
    'IBMPlexSansArabic-Bold': require('../../assets/fonts/IBMPlexSansArabic-Bold.ttf'),
  });
  const [rtlNeedsRestart, setRtlNeedsRestart] = useState(false);

  useEffect(() => {
    setupRtl().then((result) => {
      if (result?.needsRestart) setRtlNeedsRestart(true);
    });
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <DialogProvider>
          <StatusBar style="light" />
          <RootNavigator rtlNeedsRestart={rtlNeedsRestart} />
        </DialogProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
