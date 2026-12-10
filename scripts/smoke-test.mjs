#!/usr/bin/env node
// End-to-end smoke test against the real backend.
//
//   node scripts/bots.mjs      (in one terminal)
//   node scripts/smoke-test.mjs (in another)
//
// It signs in as the demo customer, asks for a ride, accepts the first offer the
// bots send, places a food order and waits for the bots to walk it to delivered.
// Prints PASS/FAIL per step and exits non-zero if anything fails.

import { createClient } from '@supabase/supabase-js';

import { loadEnv, requireEnv } from './shared/env.mjs';
import { die, sleep } from './shared/supabase.mjs';

const CUSTOMER_PHONE = '01000000001';
const CUSTOMER_PASSWORD = 'Demo@1234';

const results = [];

function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

async function waitFor(label, fn, timeoutMs, intervalMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(intervalMs);
  }
  return null;
}

async function main() {
  console.log('');
  console.log('==========================================');
  console.log('  من بيتي — smoke test');
  console.log('==========================================');
  console.log('');

  loadEnv();
  requireEnv(['SUPABASE_URL', 'SUPABASE_ANON_KEY']);

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // --- sign in -----------------------------------------------------------
  const email = `${CUSTOMER_PHONE}@minbaity.app`;
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password: CUSTOMER_PASSWORD,
  });

  if (authError) {
    record('sign in as the demo customer', false, authError.message);
    console.log('');
    console.log('  If this says "Email not confirmed", turn off email confirmation in');
    console.log('  Supabase -> Authentication -> Sign In / Providers -> Email.');
    console.log('  If it says "Invalid login credentials", run node scripts/seed.mjs first.');
    console.log('');
    process.exit(1);
  }

  record('sign in as the demo customer', true, authData.user.id.slice(0, 8));

  const { data: areas, error: areaError } = await supabase
    .from('areas')
    .select('id, name, lat, lng, zone')
    .eq('active', true)
    .limit(5);

  if (areaError || !areas || areas.length < 2) {
    record('read areas', false, areaError?.message || 'need at least two seeded areas');
    process.exit(1);
  }
  record('read areas', true, `${areas.length} areas`);

  // --- ride --------------------------------------------------------------
  const pickup = areas[0];
  const drop = areas[1];

  const { data: ride, error: rideError } = await supabase
    .from('rides')
    .insert({
      customer_id: authData.user.id,
      vehicle: 'tuktuk',
      pickup_lat: pickup.lat,
      pickup_lng: pickup.lng,
      pickup_text: pickup.name,
      drop_lat: drop.lat,
      drop_lng: drop.lng,
      drop_text: drop.name,
      offered_price: 25,
      status: 'requested',
    })
    .select()
    .single();

  if (rideError) {
    record('create a ride', false, rideError.message);
    process.exit(1);
  }
  record('create a ride', true, ride.id.slice(0, 8));

  console.log('  ... waiting for the bots to send offers (up to 25s)');
  const offers = await waitFor(
    'offers',
    async () => {
      const { data } = await supabase.from('ride_offers').select('id, price, eta_min, driver_id').eq('ride_id', ride.id);
      return data && data.length > 0 ? data : null;
    },
    25000,
  );

  record('bots sent ride offers', Boolean(offers), offers ? `${offers.length} offer(s)` : 'none within 25s');

  if (offers && offers.length > 0) {
    const chosen = offers[0];
    const { error: acceptError } = await supabase
      .from('rides')
      .update({ status: 'accepted', driver_id: chosen.driver_id, final_price: chosen.price })
      .eq('id', ride.id)
      .eq('status', 'requested');

    record('accept the first offer', !acceptError, acceptError?.message || `${chosen.price} ج`);

    if (!acceptError) {
      console.log('  ... waiting for the driver to move (up to 30s)');
      const moved = await waitFor(
        'movement',
        async () => {
          const { data } = await supabase
            .from('driver_locations')
            .select('lat, lng, updated_at')
            .eq('driver_id', chosen.driver_id)
            .maybeSingle();
          const { data: current } = await supabase
            .from('rides')
            .select('status')
            .eq('id', ride.id)
            .maybeSingle();
          if (current && ['arriving', 'started', 'completed'].includes(current.status)) return current.status;
          return null;
        },
        40000,
      );
      record('the bot driver started moving the ride', Boolean(moved), moved || 'status did not advance in 40s');
    }
  }

  // --- order -------------------------------------------------------------
  const { data: provider, error: providerError } = await supabase
    .from('providers')
    .select('id, name, delivery_fee, min_order, listings(id, title, price)')
    .eq('type', 'restaurant')
    .eq('status', 'approved')
    .limit(1)
    .maybeSingle();

  if (providerError || !provider || !provider.listings?.length) {
    record('find a seeded restaurant', false, providerError?.message || 'no restaurant with listings');
    process.exit(1);
  }
  record('find a seeded restaurant', true, provider.name);

  const items = provider.listings.slice(0, 2);
  const subtotal = items.reduce((sum, item) => sum + Number(item.price), 0);
  const deliveryFee = Number(provider.delivery_fee || 0);

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .insert({
      customer_id: authData.user.id,
      provider_id: provider.id,
      status: 'placed',
      subtotal,
      delivery_fee: deliveryFee,
      total: subtotal + deliveryFee,
      area_id: pickup.id,
      address_note: 'أمام مسجد فوه الكبير',
      payment: 'cash',
    })
    .select()
    .single();

  if (orderError) {
    record('create an order', false, orderError.message);
    process.exit(1);
  }

  const { error: itemsError } = await supabase.from('order_items').insert(
    items.map((item) => ({
      order_id: order.id,
      listing_id: item.id,
      title: item.title,
      price: item.price,
      qty: 1,
    })),
  );

  record('create an order with items', !itemsError, itemsError?.message || `${order.id.slice(0, 8)} — ${subtotal + deliveryFee} ج`);

  console.log('  ... waiting for the order to reach delivered (up to 90s)');
  let lastStatus = null;
  const delivered = await waitFor(
    'delivered',
    async () => {
      const { data } = await supabase.from('orders').select('status').eq('id', order.id).maybeSingle();
      if (data && data.status !== lastStatus) {
        lastStatus = data.status;
        console.log('      order status: ' + lastStatus);
      }
      return data?.status === 'delivered' ? data : null;
    },
    90000,
    2000,
  );

  record('the bots walked the order to delivered', Boolean(delivered), delivered ? 'delivered' : `stuck at ${lastStatus}`);

  // --- summary -----------------------------------------------------------
  const failed = results.filter((row) => !row.ok);
  console.log('');
  console.log('==========================================');
  if (failed.length === 0) {
    console.log('  PASS — ' + results.length + '/' + results.length + ' checks');
    console.log('==========================================');
    console.log('');
    process.exit(0);
  }
  console.log('  FAIL — ' + failed.length + ' of ' + results.length + ' checks failed');
  failed.forEach((row) => console.log('    - ' + row.name + (row.detail ? ': ' + row.detail : '')));
  console.log('==========================================');
  console.log('');
  console.log('  If offers never arrived, is node scripts/bots.mjs running?');
  console.log('');
  process.exit(1);
}

main().catch((error) => die('smoke test crashed', error));
