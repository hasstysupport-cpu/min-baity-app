// What the demo project actually holds, read through the app's own public key
// and a real signed-in user, so the answer is the one the phone gets.
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const PHONE = process.env.PROBE_PHONE || '01000000671';
const PASSWORD = process.env.PROBE_PASSWORD || 'Demo@1234';

const say = (...a) => console.log('[probe]', ...a);

async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${URL}${path}`, {
    method,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${token || KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* keep the raw text */ }
  return { status: res.status, json, text: text.slice(0, 1200) };
}

if (!URL || !KEY) { say('no credentials in this job'); process.exit(0); }
say('project', URL);

const auth = await call('/auth/v1/token?grant_type=password', {
  method: 'POST',
  body: { email: `${PHONE}@minbaity.app`, password: PASSWORD },
});
say('sign-in', auth.status, auth.json?.user?.id || auth.text.slice(0, 200));
const token = auth.json?.access_token;
if (!token) process.exit(0);

const all = await call('/rest/v1/providers?select=*&limit=100', { token });
say('providers status', all.status);
if (all.status === 200) {
  const rows = all.json || [];
  say('providers count', rows.length);
  const byType = {};
  for (const r of rows) byType[`${r.type}/${r.status}`] = (byType[`${r.type}/${r.status}`] || 0) + 1;
  say('by type/status', JSON.stringify(byType));
  const restaurants = rows.filter((r) => r.type === 'restaurant');
  say('restaurants', JSON.stringify(restaurants.map((r) => ({
    name: r.name, status: r.status, is_open: r.is_open, is_bot: r.is_bot,
    lat: r.lat ?? null, lng: r.lng ?? null, prep: r.prep_minutes ?? null,
    fee: r.delivery_fee, min: r.min_order, rating: r.rating,
  }))));
  say('restaurant columns present', JSON.stringify(Object.keys(restaurants[0] || {})));
} else {
  say('providers error', all.text);
}

// The exact list the app asks for, so a missing column shows up as a 400 here.
const appSelect = 'id, name, type, bio, cover_url, rating, rating_count, area_id, delivery_fee, min_order, base_price, vehicle_type, subjects, stages, is_open, category_id, lat, lng, address_text, prep_minutes, prep_minutes_max';
const appQuery = await call(`/rest/v1/providers?select=${encodeURIComponent(appSelect)}&status=eq.approved&type=eq.restaurant&order=rating.desc&limit=60`, { token });
say('app select status', appQuery.status, appQuery.status === 200 ? `rows=${(appQuery.json || []).length}` : appQuery.text);

const cats = await call('/rest/v1/categories?select=id,kind,name&kind=eq.restaurant', { token });
say('categories', cats.status, Array.isArray(cats.json) ? cats.json.length : cats.text.slice(0, 200));
