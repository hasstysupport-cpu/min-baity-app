// Which of the orders app's tables already exist in this project, read with the
// app's own public key and a real signed-in customer.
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
if (!token) { say('sign-in failed', JSON.stringify(auth).slice(0, 200)); process.exit(0); }
const tables = ['promos', 'complaints', 'notifications', 'favourites', 'addresses', 'support_tickets', 'support_messages', 'support_reports', 'order_messages', 'plans', 'app_settings'];
for (const t of tables) {
  const r = await fetch(`${URL}/rest/v1/${t}?select=*&limit=1`, {
    headers: { apikey: KEY, Authorization: `Bearer ${token}` },
  });
  let note = '';
  if (r.status !== 200) {
    const body = await r.text();
    try { note = JSON.parse(body).message || ''; } catch { note = body.slice(0, 80); }
  }
  say(t, r.status, note);
}
