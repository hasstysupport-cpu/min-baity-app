import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Txt } from '../components/ui';
import { AuthProvider, useAuth } from '../lib/auth';
import { CartProvider } from '../lib/cart';
import { COLORS, SPACE } from '../lib/constants';
import { setupRtl } from '../lib/rtl';

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootNavigator({ rtlNeedsRestart }) {
  const insets = useSafeAreaInsets();
  const { session, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!session && !inAuthGroup) {
      router.replace('/login');
      return;
    }

    if (session && inAuthGroup) {
      router.replace('/');
    }
  }, [session, loading, segments, router]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg }}>
        <Txt size={15} color={COLORS.muted}>
          لحظة...
        </Txt>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {rtlNeedsRestart && segments[0] !== '(auth)' ? (
        <View
          style={{
            backgroundColor: COLORS.warnSoft,
            paddingHorizontal: SPACE.lg,
            paddingTop: insets.top + SPACE.xs,
            paddingBottom: SPACE.sm,
          }}
        >
          <Txt size={12} color={COLORS.warn}>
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
    </View>
  );
}

export default function RootLayout() {
  // IBM Plex Sans Arabic ships inside the app as four real weights, so the
  // first paint is already in the right face and nothing is fetched at runtime.
  const [fontsLoaded, fontError] = useFonts({
    // These keys ARE the family names React Native looks up, so they must match
    // the FONTS map in lib/constants.js character for character. They were
    // written with underscores here while every style asked for hyphens, so the
    // lookup missed and every screen fell back to the device font.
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
        <CartProvider>
          <StatusBar style="dark" />
          <RootNavigator rtlNeedsRestart={rtlNeedsRestart} />
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
