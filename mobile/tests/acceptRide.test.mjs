import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Load the actual query builder with an in-memory transport, without an Expo runtime.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const stubs = {
      './supabase': 'export const supabase = {}',
      './format': 'export const haversineKm = null',
      './constants': 'export const DELIVERY_FEES = {}',
    };
    if (Object.hasOwn(stubs, specifier)) {
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]) };
    }
    return next(specifier, context);
  },
});
const { acceptRideAsDriver } = await import('../src/lib/api.js');
const { supabase } = await import('./supabase');
hooks.deregister();

test('accept uses the displayed customer fare even with a different driver draft', async () => {
  const filters = {};
  let update;
  supabase.from = () => ({
    select() { return this; },
    eq(key, value) { filters[key] = value; return this; },
    in() { return this; },
    order() { return this; },
    limit() { return this; },
    update(values) { update = values; return this; },
    maybeSingle() { return { data: null }; },
  });
  await acceptRideAsDriver({ id: 'ride', offered_price: 50 }, 'driver', 80);
  assert.equal(update.final_price, 50);
  assert.equal(filters.offered_price, 50);
  assert.equal(filters.status, 'requested');
  assert.equal(filters.id, 'ride');
  await assert.rejects(acceptRideAsDriver({ id: 'ride', offered_price: 0 }, 'driver'));
});
