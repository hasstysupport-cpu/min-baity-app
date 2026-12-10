// Supabase client for the Expo app.
//
// The anon key is the only key here: everything sensitive is protected by the
// row level security policies in supabase/schema.sql. The service role key is
// never part of the mobile bundle.

import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && anonKey);

if (!isConfigured) {
  console.warn(
    '[supabase] EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY are missing. ' +
      'Copy mobile/.env.example to mobile/.env and restart with: npx expo start --clear',
  );
}

// A placeholder client keeps the app booting (and shows the setup screen) when
// the env file has not been filled in yet, instead of crashing on import.
export const supabase = createClient(
  url || 'https://placeholder.supabase.co',
  anonKey || 'placeholder-anon-key',
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);

// Realtime channels are keyed by topic, and supabase-js hands back the SAME
// channel object for a topic that is already in use. Adding a callback to a
// channel that has already been subscribed throws, which crashed the app the
// moment the ride screen opened while the home screen still held its own
// subscription to the same topic. Every subscription therefore gets a topic of
// its own.
let channelSeq = 0;

export function realtimeChannel(topic) {
  channelSeq += 1;
  return supabase.channel(`${topic}-${channelSeq}`);
}

// Refresh the session only while the app is in the foreground.
AppState.addEventListener('change', (state) => {
  if (!isConfigured) return;
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
