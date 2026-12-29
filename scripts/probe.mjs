// Answers one question about the project's schema over REST, with the same
// account the walks use. Prints what it found; writes nothing except, when a
// candidate kind is accepted, the one dish the app needs to have.
const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
// The walk opens the shop while signed in as this driver account.
const EMAIL = '01098765432@minbaity.app';
const PASSWORD = 'flash123';

const post = async (path, body, headers = {}) => {
  const res = await fetch(`${URL}${path}`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.text() };
};

const main = async () => {
  if (!URL || !KEY) throw new Error('missing supabase env');
  console.log('url', URL);
  const signIn = await post('/auth/v1/token?grant_type=password', { email: EMAIL, password: PASSWORD });
  if (signIn.status !== 200) throw new Error(`sign in ${signIn.status}: ${signIn.body.slice(0, 300)}`);
  const token = JSON.parse(signIn.body).access_token;
  const H = { Authorization: `Bearer ${token}` };
  const get = async (path) => {
    const res = await fetch(`${URL}${path}`, { headers: { apikey: KEY, ...H } });
    return { status: res.status, body: await res.text() };
  };

  const providers = await get('/rest/v1/providers?select=id,name,type,owner_id&type=eq.restaurant');
  console.log('restaurants:', providers.status, providers.body.slice(0, 400));
  const shop = (JSON.parse(providers.body || '[]'))[0];
  if (!shop) throw new Error('no restaurant provider on this account');

  const listings = await get(`/rest/v1/listings?select=id,title,price,kind&provider_id=eq.${shop.id}`);
  console.log('listings now:', listings.status, listings.body.slice(0, 400));

  const candidates = ['food', 'dish', 'item', 'main', 'meal', 'snack', 'drink', 'dessert', 'extra', 'product'];
  const accepted = [];
  for (const kind of candidates) {
    const out = await post('/rest/v1/listings', {
      provider_id: shop.id, title: 'probe', price: 1, kind, available: true,
    }, { ...H, Prefer: 'return=representation' });
    const ok = out.status < 300;
    console.log(`kind ${kind}: ${out.status} ${ok ? 'ACCEPTED' : out.body.slice(0, 160)}`);
    if (ok) {
      accepted.push(kind);
      const row = JSON.parse(out.body)[0];
      await fetch(`${URL}/rest/v1/listings?id=eq.${row.id}`, {
        method: 'DELETE', headers: { apikey: KEY, ...H },
      });
    }
  }
  console.log('accepted kinds:', accepted.join(', ') || 'none');
};

main().catch((error) => { console.error(error.message); process.exit(1); });
