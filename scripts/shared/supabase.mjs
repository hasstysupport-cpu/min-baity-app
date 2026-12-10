// Service-role Supabase client for the offline scripts (seed, bots, smoke test).
// The service role key bypasses RLS, so this file must never be imported by the
// mobile app or the admin browser bundle.

import { createClient } from '@supabase/supabase-js';
import { loadEnv, requireEnv } from './env.mjs';

let cached = null;

export function adminClient() {
  if (cached) return cached;

  loadEnv();
  requireEnv(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);

  cached = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return cached;
}

export function anonClient() {
  loadEnv();
  requireEnv(['SUPABASE_URL', 'SUPABASE_ANON_KEY']);

  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function die(message, error) {
  console.error('');
  console.error('✗ ' + message);
  if (error) {
    console.error('  ' + (error.message || String(error)));
    if (error.details) console.error('  ' + error.details);
    if (error.hint) console.error('  hint: ' + error.hint);
    if (error.code) console.error('  code: ' + error.code);
  }
  console.error('');
  process.exit(1);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
