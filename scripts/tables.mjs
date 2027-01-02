const URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const say = (...a) => console.log('[tables]', ...a);
const res = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: '01000000671@minbaity.app', password: 'Demo@1234' }),
});
const auth = await res.json();
const token = auth.access_token;
if (!token) { say('sign-in failed'); process.exit(0); }
const checks = [
  ['notifications', 'id,kind,title,read_at'],
  ['notifications', 'ride_id'],
  ['receipts', 'id,pdf_path'],
  ['promo_codes', 'code,kind,value'],
  ['complaints', 'screen'],
  ['favourites', 'provider_id,listing_id'],
  ['addresses', 'line1,lat,lng,is_default'],
];
for (const [t, cols] of checks) {
  const r = await fetch(`${URL}/rest/v1/${t}?select=${encodeURIComponent(cols)}&limit=1`, {
    headers: { apikey: KEY, Authorization: `Bearer ${token}` },
  });
  let note = '';
  if (r.status !== 200) {
    const body = await r.text();
    try { note = JSON.parse(body).message || ''; } catch { note = body.slice(0, 80); }
  }
  say(`${t}(${cols})`, r.status, note);
}
