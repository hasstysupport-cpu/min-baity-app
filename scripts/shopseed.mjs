// Put the five demo restaurants into the demo project, through the app's own
// public key and a real signed-in account, so the home screen has something to
// draw. The rows are demo rows owned by a bot account, exactly like the demo
// drivers the walks already create rides with.
//
// Nothing here touches a policy. If the project refuses, the refusal is printed
// and nothing is written.
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const say = (...a) => console.log('[shops]', ...a);

async function call(path, { token, method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${URL}${path}`, {
    method,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${token || KEY}`,
      'Content-Type': 'application/json',
      Prefer: prefer || 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* raw */ }
  return { status: res.status, json, text: text.slice(0, 600) };
}

async function signIn(phone, password) {
  const r = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: `${phone}@minbaity.app`, password },
  });
  say('sign-in', phone, r.status, r.json?.user?.id || r.text.slice(0, 160));
  return r.json?.access_token || null;
}

if (!URL || !KEY) { say('no credentials'); process.exit(0); }

// The project only holds the customer demo account, so the rows are created by
// the account that exists. A refusal is printed, never worked around.
const customer = await signIn('01000000671', 'Demo@1234');
const token = customer;
if (!token) process.exit(0);

const cats = await call('/rest/v1/categories?select=id,name,kind&kind=eq.restaurant', { token });
const areas = await call('/rest/v1/areas?select=id,name&active=is.true', { token });
say('categories', cats.status, JSON.stringify((cats.json || []).map((c) => `${c.id}:${c.name}`)));
say('areas', areas.status, JSON.stringify((areas.json || []).map((a) => `${a.id}:${a.name}`)));
const catId = (name) => (cats.json || []).find((c) => c.name === name)?.id || null;
const areaId = (name) => (areas.json || []).find((a) => a.name === name)?.id || null;

const PHOTOS = {
  'كشري التحرير': 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e9/Egyptian_food_Koshary.jpg/960px-Egyptian_food_Koshary.jpg',
  'مشويات البركة': 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/84/Grilled_meat_in_local_restaurant.jpg/960px-Grilled_meat_in_local_restaurant.jpg',
  'مأكولات الشرق': 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c9/Grilled_meat_collection_in_buffet.jpg/960px-Grilled_meat_collection_in_buffet.jpg',
  'فول وطعمية الصفا': 'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/df/HK_Arena_Sunday_AsiaWorld_Expo_Restaurant_Food_Table_a.jpg/960px-HK_Arena_Sunday_AsiaWorld_Expo_Restaurant_Food_Table_a.jpg',
  'عصائر الشفاء': 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/Juice_Shop_%2822062293098%29.jpg/960px-Juice_Shop_%2822062293098%29.jpg',
};

const rows = [
  { name: 'كشري التحرير', cat: 'كشري', area: 'مدينة فوه', rating: 4.3, count: 234, fee: 8, min: 30, bio: 'كشري بخلطة بيتي ودايما سخن.' },
  { name: 'مشويات البركة', cat: 'مشويات', area: 'مدينة فوه', rating: 4.8, count: 189, fee: 10, min: 60, bio: 'مشويات على الفحم، الفراخ بتتقطع طازة.' },
  { name: 'مأكولات الشرق', cat: 'مشويات', area: 'منشية الأشراف', rating: 4.4, count: 96, fee: 10, min: 50, bio: 'أكل بيتي على الطريقة الشرقية.' },
  { name: 'فول وطعمية الصفا', cat: 'فول وطعمية', area: 'قبريط', rating: 4.5, count: 180, fee: 6, min: 25, bio: 'فطار مصري من الصبح لحد الضهر.' },
  { name: 'عصائر الشفاء', cat: 'مشروبات', area: 'الفتوح', rating: 4.6, count: 88, fee: 7, min: 20, bio: 'عصائر طبيعية من غير سكر مضاف.' },
];

const existing = await call('/rest/v1/providers?select=id,name,type,status&type=eq.restaurant', { token });
say('restaurants before', existing.status, JSON.stringify(existing.json || existing.text));

for (const row of rows) {
  const payload = {
    type: 'restaurant',
    name: row.name,
    bio: row.bio,
    status: 'approved',
    is_open: true,
    is_bot: true,
    rating: row.rating,
    rating_count: row.count,
    delivery_fee: row.fee,
    min_order: row.min,
    cover_url: PHOTOS[row.name],
    category_id: catId(row.cat),
    area_id: areaId(row.area),
    subscription_until: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
  };
  const res = await call('/rest/v1/providers', { token, method: 'POST', body: payload, prefer: 'return=representation' });
  say('insert', row.name, res.status, res.status < 300 ? (res.json?.[0]?.id || 'ok') : res.text);
}

const after = await call('/rest/v1/providers?select=id,name,type,status,rating,delivery_fee,min_order&type=eq.restaurant', { token });
say('restaurants after', after.status, JSON.stringify(after.json || after.text));
