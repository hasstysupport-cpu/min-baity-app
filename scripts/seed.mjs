#!/usr/bin/env node
import { readFileSync } from 'node:fs';
// Seeds the من بيتي demo. Idempotent: run it as many times as you like.
//
//   node scripts/seed.mjs --dry-run    geocode the areas only, no database
//   node scripts/seed.mjs              full seed (needs scripts/.env)
//
// Every row this script writes is fake demo data and is flagged is_bot = true.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { adminClient, die, sleep } from './shared/supabase.mjs';
import { loadEnv, requireEnv, repoRoot } from './shared/env.mjs';
import { resolveArea, offsetFrom, FUWWAH } from './shared/geo.mjs';
import {
  AREAS,
  BOT_CUSTOMERS,
  CRAFTSMEN,
  DEMO_ACCOUNTS,
  DRIVERS,
  RATING_PATTERNS,
  RESTAURANTS,
  REVIEW_COMMENTS,
  EXTRA_ITEMS,
  SHOPS,
  TEACHERS,
} from './data/catalog.mjs';

const DRY_RUN = process.argv.includes('--dry-run');
const CACHE_FILE = join(repoRoot, 'scripts', '.seed-cache.json');
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

// Real photos resolved by scripts/photos.mjs, keyed by provider name and by
// "provider|title" for catalogue items. Any slot without a photo keeps the
// deterministic placeholder, and the app draws its icon when a URL fails.
const PHOTOS = (() => {
  try {
    return JSON.parse(readFileSync(new URL('./data/photos.json', import.meta.url), 'utf8')).slots || {};
  } catch {
    return {};
  }
})();

const image = (seed) => `https://picsum.photos/seed/${seed}/400/300`;
const photo = (key) => PHOTOS[key]?.url || null;
const photoCount = () => Object.keys(PHOTOS).length;

function phoneFor(index) {
  return '010' + String(30000000 + index).slice(-8);
}

// ---------------------------------------------------------------------------
// areas
// ---------------------------------------------------------------------------

async function geocodeAreas() {
  console.log('');
  console.log('بندور على إحداثيات المناطق في فوه...');
  console.log('Geocoding ' + AREAS.length + ' areas around Fuwwah (1 request/second)...');
  console.log('');

  const resolved = [];

  for (let i = 0; i < AREAS.length; i += 1) {
    const area = AREAS[i];
    const point = await resolveArea(area.name, i);
    resolved.push({
      name: area.name,
      zone: area.zone,
      parent: area.parent,
      lat: point.lat,
      lng: point.lng,
      source: point.source,
      label: point.label || null,
    });
    console.log(
      '  ' +
        String(i + 1).padStart(2, ' ') +
        '. ' +
        area.name.padEnd(16, ' ') +
        ' ' +
        point.lat.toFixed(6) +
        ', ' +
        point.lng.toFixed(6) +
        '  [' +
        point.source +
        ']',
    );
  }

  const nominatimCount = resolved.filter((row) => row.source === 'nominatim').length;
  console.log('');
  console.log(
    `  ${nominatimCount} resolved by Nominatim, ${resolved.length - nominatimCount} placed by offset from the Fuwwah centre.`,
  );

  return resolved;
}

// ---------------------------------------------------------------------------
// users
// ---------------------------------------------------------------------------

async function findUserByEmail(supabase, email) {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data?.users || [];
    const match = users.find((user) => (user.email || '').toLowerCase() === email.toLowerCase());
    if (match) return match.id;
    if (users.length < 200) return null;
  }
  return null;
}

async function ensureUser(supabase, { phone, password, fullName, isBot }) {
  const email = `${phone}@minbaity.app`;

  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { phone, full_name: fullName },
  });

  let userId = null;

  if (!error && data?.user?.id) {
    userId = data.user.id;
  } else if (error && /already|exists|registered/i.test(error.message || '')) {
    userId = await findUserByEmail(supabase, email);
  } else if (error) {
    die(`could not create the account ${phone}`, error);
  }

  if (!userId) die(`could not resolve the account ${phone}`);

  const { error: profileError } = await supabase
    .from('profiles')
    .update({ full_name: fullName, phone, is_bot: Boolean(isBot) })
    .eq('id', userId);

  if (profileError) die(`could not update the profile for ${phone}`, profileError);

  await sleep(120);
  return userId;
}

// ---------------------------------------------------------------------------
// catalogue helpers
// ---------------------------------------------------------------------------

async function upsertArea(supabase, area) {
  const { data: existing, error: selectError } = await supabase
    .from('areas')
    .select('id')
    .eq('name', area.name)
    .maybeSingle();

  if (selectError) die(`could not read the area ${area.name}`, selectError);

  const row = {
    name: area.name,
    parent: area.parent,
    zone: area.zone,
    lat: area.lat,
    lng: area.lng,
    active: true,
  };

  if (existing) {
    const { error } = await supabase.from('areas').update(row).eq('id', existing.id);
    if (error) die(`could not update the area ${area.name}`, error);
    return existing.id;
  }

  const { data, error } = await supabase.from('areas').insert(row).select('id').single();
  if (error) die(`could not insert the area ${area.name}`, error);
  return data.id;
}

async function loadCategoryMap(supabase) {
  const { data, error } = await supabase.from('categories').select('id, kind, name');
  if (error) die('could not read categories (did you run supabase/schema.sql?)', error);

  const map = new Map();
  for (const row of data || []) map.set(`${row.kind}|${row.name}`, row.id);
  return map;
}

async function upsertProvider(supabase, def) {
  const { data: existing, error: selectError } = await supabase
    .from('providers')
    .select('id')
    .eq('name', def.name)
    .eq('type', def.type)
    .eq('is_bot', true)
    .maybeSingle();

  if (selectError) die(`could not read the provider ${def.name}`, selectError);

  const row = {
    type: def.type,
    name: def.name,
    bio: def.bio || null,
    category_id: def.categoryId || null,
    area_id: def.areaId || null,
    phone: def.phone || null,
    cover_url: photo(`cover:${def.name}`),
    status: 'approved',
    is_open: true,
    delivery_fee: def.deliveryFee ?? 0,
    min_order: def.minOrder ?? 0,
    vehicle_type: def.vehicleType || null,
    subjects: def.subjects || null,
    stages: def.stages || null,
    base_price: def.basePrice ?? null,
    subscription_until: new Date(Date.now() + YEAR_MS).toISOString(),
    is_bot: true,
  };

  if (existing) {
    const { error } = await supabase.from('providers').update(row).eq('id', existing.id);
    if (error) die(`could not update the provider ${def.name}`, error);
    return existing.id;
  }

  const { data, error } = await supabase.from('providers').insert(row).select('id').single();
  if (error) die(`could not insert the provider ${def.name}`, error);
  return data.id;
}

async function replaceListings(supabase, providerId, items, kind, imageSeed, providerName) {
  const { error: deleteError } = await supabase
    .from('listings')
    .delete()
    .eq('provider_id', providerId);

  if (deleteError) die('could not clear old listings', deleteError);

  if (!items || items.length === 0) return 0;

  // The extra catalogue items are written by hand next to the originals, so a
  // title can appear twice for one provider. Keep the first one.
  const seen = new Set();
  const unique = items.filter((item) => {
    const title = String(item[0]).trim();
    if (seen.has(title)) return false;
    seen.add(title);
    return true;
  });

  const rows = unique.map((item, index) => ({
    provider_id: providerId,
    kind,
    title: item[0],
    price: item[1],
    description: item[2] || null,
    image_url: photo(`item:${providerName}|${String(item[0])}`),
    available: true,
    sort: index,
  }));

  const { error } = await supabase.from('listings').insert(rows);
  if (error) die('could not insert listings', error);

  return rows.length;
}

async function replaceReviews(supabase, providerId, target, customerIds) {
  const pattern = RATING_PATTERNS[target] || RATING_PATTERNS[4.5];
  // Nine reviews per provider instead of five: a catalogue where every provider
  // has exactly five reviews reads as generated. Cycling the pattern keeps the
  // average on the same target, and each review still comes from a different
  // customer because there are now 47 bot customers.
  const REVIEWS_PER_PROVIDER = 9;
  const ratings = Array.from({ length: REVIEWS_PER_PROVIDER }, (_, i) => pattern[i % pattern.length]);

  const { error: deleteError } = await supabase
    .from('reviews')
    .delete()
    .eq('provider_id', providerId)
    .in('customer_id', customerIds);

  if (deleteError) die('could not clear old reviews', deleteError);

  const rows = ratings.map((rating, index) => ({
    customer_id: customerIds[index % customerIds.length],
    provider_id: providerId,
    rating,
    comment: REVIEW_COMMENTS[(index + providerId.charCodeAt(0)) % REVIEW_COMMENTS.length],
  }));

  const { error } = await supabase.from('reviews').insert(rows);
  if (error) die('could not insert reviews', error);

  return rows.length;
}

async function upsertDriverLocation(supabase, driverId, point) {
  const { error } = await supabase.from('driver_locations').upsert(
    {
      driver_id: driverId,
      lat: point.lat,
      lng: point.lng,
      heading: (point.lat * 1000) % 360,
      is_online: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'driver_id' },
  );

  if (error) die('could not place a driver on the map', error);
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main() {
  console.log('');
  console.log('==========================================');
  console.log('  من بيتي — seed');
  console.log('==========================================');

  const resolvedAreas = await geocodeAreas();

  const cache = {
    generatedAt: new Date().toISOString(),
    fuwwah: FUWWAH,
    areas: resolvedAreas,
  };
  writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2) + '\n', 'utf8');
  console.log('');
  console.log('  cache written to scripts/.seed-cache.json');

  if (DRY_RUN) {
    console.log('');
    console.log('--dry-run: nothing was written to the database.');
    console.log('');
    return;
  }

  loadEnv();
  requireEnv(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  const supabase = adminClient();

  // --- areas -------------------------------------------------------------
  const areaIds = new Map();
  for (const area of resolvedAreas) {
    areaIds.set(area.name, await upsertArea(supabase, area));
  }
  console.log('  areas: ' + areaIds.size);

  // --- categories --------------------------------------------------------
  const categories = await loadCategoryMap(supabase);

  const needCategory = async (kind, name) => {
    const key = `${kind}|${name}`;
    if (categories.has(key)) return categories.get(key);

    const { data, error } = await supabase
      .from('categories')
      .insert({ kind, name, sort: 99 })
      .select('id')
      .single();

    if (error) die(`could not create the category ${name}`, error);
    categories.set(key, data.id);
    return data.id;
  };

  // --- accounts ----------------------------------------------------------
  console.log('');
  console.log('  accounts...');

  const adminId = await ensureUser(supabase, {
    ...DEMO_ACCOUNTS.admin,
    isBot: false,
  });

  const { error: adminRoleError } = await supabase
    .from('profiles')
    .update({ role: 'admin' })
    .eq('id', adminId);
  if (adminRoleError) die('could not make the demo admin an admin', adminRoleError);

  const customerId = await ensureUser(supabase, {
    ...DEMO_ACCOUNTS.customer,
    isBot: false,
  });

  const shopOwnerId = await ensureUser(supabase, {
    ...DEMO_ACCOUNTS.shopOwner,
    isBot: false,
  });

  const driverOwnerId = await ensureUser(supabase, {
    ...DEMO_ACCOUNTS.driver,
    isBot: false,
  });

  const { error: driverRoleError } = await supabase
    .from('profiles')
    .update({ role: 'driver' })
    .eq('id', driverOwnerId);
  if (driverRoleError) die('could not make the demo driver a driver', driverRoleError);

  const botCustomerIds = [];
  for (const customer of BOT_CUSTOMERS) {
    botCustomerIds.push(
      await ensureUser(supabase, {
        phone: customer.phone,
        password: 'Bot@1234',
        fullName: customer.fullName,
        isBot: true,
      }),
    );
  }

  console.log('  4 demo accounts + ' + botCustomerIds.length + ' bot customers');
  console.log('  ' + photoCount() + ' real photos resolved for this catalogue');

  // --- shops -------------------------------------------------------------
  console.log('');
  console.log('  shops...');

  let listingCount = 0;
  let reviewCount = 0;
  let providerCount = 0;

  for (let i = 0; i < SHOPS.length; i += 1) {
    const shop = SHOPS[i];
    const categoryId = await needCategory('shop', shop.category);

    const providerId = await upsertProvider(supabase, {
      type: 'shop',
      name: shop.name,
      bio: shop.bio,
      categoryId,
      areaId: areaIds.get(shop.area),
      phone: phoneFor(i),
      imageSeed: `minbaity-shop-${i + 1}`,
      deliveryFee: shop.deliveryFee,
      minOrder: shop.minOrder,
    });

    listingCount += await replaceListings(
      supabase,
      providerId,
      [...shop.items, ...(EXTRA_ITEMS[shop.name] || [])],
      'product',
      `minbaity-shop-${i + 1}`,
      shop.name,
    );
    reviewCount += await replaceReviews(supabase, providerId, shop.rating, botCustomerIds);
    providerCount += 1;

    if (i === 0) {
      const { error } = await supabase
        .from('providers')
        .update({ owner_id: shopOwnerId })
        .eq('id', providerId);
      if (error) die('could not attach the demo shop to the shop owner account', error);
    }
  }
  console.log('  ' + SHOPS.length + ' shops');

  // --- restaurants -------------------------------------------------------
  console.log('  restaurants...');

  for (let i = 0; i < RESTAURANTS.length; i += 1) {
    const restaurant = RESTAURANTS[i];
    const categoryId = await needCategory('restaurant', restaurant.category);

    const providerId = await upsertProvider(supabase, {
      type: 'restaurant',
      name: restaurant.name,
      bio: restaurant.bio,
      categoryId,
      areaId: areaIds.get(restaurant.area),
      phone: phoneFor(SHOPS.length + i),
      imageSeed: `minbaity-food-${i + 1}`,
      deliveryFee: restaurant.deliveryFee,
      minOrder: restaurant.minOrder,
    });

    listingCount += await replaceListings(
      supabase,
      providerId,
      [...restaurant.items, ...(EXTRA_ITEMS[restaurant.name] || [])],
      'meal',
      `minbaity-food-${i + 1}`,
      restaurant.name,
    );
    reviewCount += await replaceReviews(supabase, providerId, restaurant.rating, botCustomerIds);
    providerCount += 1;
  }
  console.log('  ' + RESTAURANTS.length + ' restaurants');

  // --- craftsmen ---------------------------------------------------------
  console.log('  craftsmen...');

  for (let i = 0; i < CRAFTSMEN.length; i += 1) {
    const craftsman = CRAFTSMEN[i];
    const categoryId = await needCategory('craft', craftsman.category);

    const providerId = await upsertProvider(supabase, {
      type: 'craftsman',
      name: craftsman.name,
      bio: craftsman.bio,
      categoryId,
      areaId: areaIds.get(craftsman.area),
      phone: phoneFor(SHOPS.length + RESTAURANTS.length + i),
      imageSeed: `minbaity-craft-${i + 1}`,
      basePrice: craftsman.basePrice,
    });

    listingCount += await replaceListings(
      supabase,
      providerId,
      [
        [`زيارة معاينة — ${craftsman.category}`, craftsman.basePrice, 'السعر يبدأ من'],
        ...(EXTRA_ITEMS[craftsman.category] || []),
      ],
      'service',
      `minbaity-craft-${i + 1}`,
      craftsman.name,
    );
    reviewCount += await replaceReviews(supabase, providerId, craftsman.rating, botCustomerIds);
    providerCount += 1;
  }
  console.log('  ' + CRAFTSMEN.length + ' craftsmen');

  // --- teachers ----------------------------------------------------------
  console.log('  teachers...');

  for (let i = 0; i < TEACHERS.length; i += 1) {
    const teacher = TEACHERS[i];
    const categoryId = await needCategory('subject', teacher.subject);

    const providerId = await upsertProvider(supabase, {
      type: 'teacher',
      name: teacher.name,
      bio: teacher.bio,
      categoryId,
      areaId: areaIds.get(teacher.area),
      phone: phoneFor(SHOPS.length + RESTAURANTS.length + CRAFTSMEN.length + i),
      imageSeed: `minbaity-teacher-${i + 1}`,
      basePrice: teacher.basePrice,
      subjects: [teacher.subject],
      stages: teacher.stages,
    });

    listingCount += await replaceListings(
      supabase,
      providerId,
      [
        [`حصة ${teacher.subject}`, teacher.basePrice, teacher.stages.join(' — ')],
        ...(EXTRA_ITEMS[teacher.subject] || []),
      ],
      'lesson',
      `minbaity-teacher-${i + 1}`,
      teacher.name,
    );
    reviewCount += await replaceReviews(supabase, providerId, teacher.rating, botCustomerIds);
    providerCount += 1;
  }
  console.log('  ' + TEACHERS.length + ' teachers');

  // --- drivers -----------------------------------------------------------
  console.log('  drivers...');

  const driverAreaPoints = [];

  for (let i = 0; i < DRIVERS.length; i += 1) {
    const driver = DRIVERS[i];
    const area = resolvedAreas.find((row) => row.name === driver.area);

    const providerId = await upsertProvider(supabase, {
      type: 'driver',
      name: driver.name,
      bio: driver.vehicle === 'tuktuk' ? 'توك توك، مشاوير داخل فوه.' : 'عربية ملاكي، مشاوير داخل وخارج فوه.',
      areaId: areaIds.get(driver.area),
      phone: phoneFor(40 + i),
      imageSeed: `minbaity-driver-${i + 1}`,
      vehicleType: driver.vehicle,
      basePrice: driver.vehicle === 'tuktuk' ? 15 : 25,
    });

    const point = offsetFrom({ lat: area.lat, lng: area.lng }, i + 3);
    await upsertDriverLocation(supabase, providerId, point);
    driverAreaPoints.push({ name: driver.name, ...point });

    reviewCount += await replaceReviews(supabase, providerId, driver.rating, botCustomerIds);
    providerCount += 1;
  }
  console.log('  ' + DRIVERS.length + ' drivers on the map');

  // The demo driver account owns a provider row of its own, approved and not a
  // bot, so the app can find it and the rides policies can check it.
  const { data: existingDemoDriver } = await supabase
    .from('providers')
    .select('id')
    .eq('owner_id', driverOwnerId)
    .eq('type', 'driver')
    .maybeSingle();

  if (!existingDemoDriver) {
    const { error: demoDriverError } = await supabase.from('providers').insert({
      owner_id: driverOwnerId,
      type: 'driver',
      name: DEMO_ACCOUNTS.driver.fullName,
      bio: 'توك توك، مشاوير داخل فوه.',
      area_id: areaIds.get('مدينة فوه') ?? null,
      phone: DEMO_ACCOUNTS.driver.phone,
      status: 'approved',
      vehicle_type: 'tuktuk',
      base_price: 15,
      rating: 5,
      is_open: true,
      is_bot: false,
    });
    if (demoDriverError) die('could not create the demo driver', demoDriverError);
  }

  // --- bot heartbeat -----------------------------------------------------
  const { error: botError } = await supabase.from('bot_status').upsert(
    {
      id: 1,
      heartbeat: new Date().toISOString(),
      info: { script: 'seed', providers: providerCount, listings: listingCount, reviews: reviewCount },
    },
    { onConflict: 'id' },
  );
  if (botError) die('could not write the bot heartbeat', botError);

  // --- summary -----------------------------------------------------------
  console.log('');
  console.log('  ' + providerCount + ' providers, ' + listingCount + ' listings, ' + reviewCount + ' reviews');
  console.log('');
  console.log('==========================================');
  console.log('  حسابات التجربة / Demo accounts');
  console.log('==========================================');
  console.log('  مشرف (admin)      ' + DEMO_ACCOUNTS.admin.phone + '  ' + DEMO_ACCOUNTS.admin.password);
  console.log('  عميل (customer)   ' + DEMO_ACCOUNTS.customer.phone + '  ' + DEMO_ACCOUNTS.customer.password);
  console.log('  صاحب متجر (shop)  ' + DEMO_ACCOUNTS.shopOwner.phone + '  ' + DEMO_ACCOUNTS.shopOwner.password);
  console.log('');
  console.log('  Login with the phone number and the password above.');
  console.log('  Next: node scripts/bots.mjs   (only while you are demoing)');
  console.log('');
}

main().catch((error) => die('seed failed', error));
