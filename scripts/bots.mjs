#!/usr/bin/env node
// Bot process for the من بيتي demo. Long running, service role key.
//
//   node scripts/bots.mjs
//
// What it does while it runs:
//   * answers new ride requests with 2-3 offers from the nearest bot drivers
//   * drives the accepted driver to the pickup, then to the destination, pushing
//     a notification at every stage
//   * walks new orders through placed -> accepted -> preparing -> on_the_way ->
//     delivered, pushing at every stage
//   * accepts new service requests after a few seconds
//   * jitters idle drivers around Fuwwah so the map looks alive
//   * writes a heartbeat to bot_status every 15 s (the admin demo page reads it)
//
// Realtime budget: only drivers on an active ride move every 2 s. Idle drivers
// move every 10 s. Nothing else subscribes to Realtime.
//
// Run it only while you are demoing. Ctrl+C stops it.

import { adminClient, die, sleep } from './shared/supabase.mjs';
import { FUWWAH, haversineMeters, offsetFrom, osrmRoute, straightLine } from './shared/geo.mjs';
import { pushToUsers } from './shared/push.mjs';

const TICK_MS = 1000;
const OFFER_DELAY_MIN_MS = 2000;
const OFFER_DELAY_MAX_MS = 5000;
const ORDER_STAGE_DELAY_MS = {
  placed: 3000,
  accepted: 8000,
  preparing: 10000,
  on_the_way: 15000,
};
const SERVICE_ACCEPT_DELAY_MS = 4000;
const IDLE_JITTER_MS = 10000;
const HEARTBEAT_MS = 15000;
const MOVING_TICK_MS = 2000;
const ARRIVING_RADIUS_M = 50;
const START_DELAY_MS = 5000;
const LOOKBACK_MS = 10 * 60 * 1000;
const ROUTE_STEPS = 12;

const supabase = adminClient();

const offerQueue = new Map(); // rideId -> dueAt
const rideJobs = new Map(); // rideId -> job state
const orderQueue = new Map(); // orderId -> { stage, dueAt }
const requestQueue = new Map(); // requestId -> dueAt
const busyDrivers = new Set();
const handledRides = new Set();

let lastHeartbeat = 0;
let lastJitter = 0;
let stopping = false;

const now = () => Date.now();
const stamp = () => new Date().toLocaleTimeString('en-GB');
const log = (...args) => console.log(`[${stamp()}]`, ...args);

function resample(points, count) {
  if (!Array.isArray(points) || points.length === 0) return [];
  if (points.length === 1) return [{ ...points[0] }, { ...points[0] }];
  if (points.length <= count) return points.map((point) => ({ ...point }));

  const out = [];
  for (let i = 0; i < count; i += 1) {
    const t = (i / (count - 1)) * (points.length - 1);
    const low = Math.floor(t);
    const high = Math.min(low + 1, points.length - 1);
    const frac = t - low;
    out.push({
      lat: points[low].lat + (points[high].lat - points[low].lat) * frac,
      lng: points[low].lng + (points[high].lng - points[low].lng) * frac,
    });
  }
  return out;
}

async function setHeartbeat(extra = {}) {
  const { error } = await supabase.from('bot_status').upsert(
    {
      id: 1,
      heartbeat: new Date().toISOString(),
      info: {
        script: 'bots',
        rides: rideJobs.size,
        orders: orderQueue.size,
        requests: requestQueue.size,
        busyDrivers: busyDrivers.size,
        ...extra,
      },
    },
    { onConflict: 'id' },
  );
  if (error) log('heartbeat failed:', error.message);
}

async function notify(userIds, title, body, data = {}) {
  try {
    const result = await pushToUsers(supabase, userIds, { title, body, data });
    if (result.sent > 0) log(`push -> ${result.sent} device(s): ${title}`);
    if (result.deadTokens.length > 0) log(`pruned ${result.deadTokens.length} dead push token(s)`);
  } catch (error) {
    log('push failed:', error.message);
  }
}

// ---------------------------------------------------------------------------
// rides
// ---------------------------------------------------------------------------

// The bot drivers fill the map and serve the bot customers, but a ride created
// by a real person belongs to the real driver account. Without this, the bots
// answered every request within seconds and the human driver never saw one.
let botCustomerIds = null;

async function loadBotCustomers() {
  const { data, error } = await supabase.from('profiles').select('id').eq('is_bot', true).limit(2000);
  if (error) {
    log('could not read the bot customers:', error.message);
    return;
  }
  botCustomerIds = new Set((data || []).map((row) => row.id));
}

// A request nobody took is dead after fifteen minutes. Without this sweep the
// table fills with old requests that would show up as fake jobs on a driver's
// screen.
async function expireStaleRequests() {
  const cutoff = new Date(now() - 15 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('rides')
    .update({ status: 'cancelled' })
    .eq('status', 'requested')
    .lt('created_at', cutoff)
    .select('id');
  if (error) {
    log('could not expire stale requests:', error.message);
    return;
  }
  if ((data || []).length > 0) log(`expired ${data.length} stale request(s)`);
}

async function findNewRides() {
  if (!botCustomerIds) await loadBotCustomers();
  const since = new Date(now() - LOOKBACK_MS).toISOString();

  const { data, error } = await supabase
    .from('rides')
    .select('id, customer_id, vehicle, pickup_lat, pickup_lng, drop_lat, drop_lng, offered_price, status, driver_id, created_at')
    .eq('status', 'requested')
    .gte('created_at', since)
    .order('created_at', { ascending: true })
    .limit(20);

  if (error) {
    log('could not read rides:', error.message);
    return;
  }

  for (const ride of data || []) {
    // Every request gets answers, including the ones a real person sends from
    // his own phone: the price is a conversation between the rider and the
    // drivers, so a demo ride with no offers would be a dead screen.
    if (!offerQueue.has(ride.id) && !handledRides.has(ride.id)) {
      const delay = OFFER_DELAY_MIN_MS + Math.random() * (OFFER_DELAY_MAX_MS - OFFER_DELAY_MIN_MS);
      offerQueue.set(ride.id, now() + delay);
      log(`ride ${ride.id.slice(0, 8)}: offers in ${(delay / 1000).toFixed(1)}s`);
    }
  }
}

async function makeOffers(rideId) {
  offerQueue.delete(rideId);

  const { data: ride, error: rideError } = await supabase
    .from('rides')
    .select('id, customer_id, vehicle, pickup_lat, pickup_lng, drop_lat, drop_lng, offered_price, status')
    .eq('id', rideId)
    .maybeSingle();

  if (rideError) {
    log('could not read the ride:', rideError.message);
    return;
  }
  if (!ride || ride.status !== 'requested') return;

  const { data: drivers, error: driverError } = await supabase
    .from('driver_locations')
    .select('driver_id, lat, lng, is_online, providers!inner(id, name, vehicle_type, is_bot, status)')
    .eq('is_online', true);

  if (driverError) {
    log('could not read driver locations:', driverError.message);
    return;
  }

  const pickup = { lat: ride.pickup_lat, lng: ride.pickup_lng };

  const candidates = (drivers || [])
    .filter((row) => row.providers?.is_bot && row.providers?.status === 'approved')
    .filter((row) => (row.providers.vehicle_type || 'car') === ride.vehicle)
    .filter((row) => !busyDrivers.has(row.driver_id))
    .map((row) => ({
      driverId: row.driver_id,
      name: row.providers.name,
      distance: haversineMeters(pickup, { lat: row.lat, lng: row.lng }),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 2 + Math.floor(Math.random() * 2));

  if (candidates.length === 0) {
    log(`ride ${rideId.slice(0, 8)}: no free ${ride.vehicle} driver nearby`);
    return;
  }

  // Each bot driver names his own number: his own opening rate for the vehicle
  // plus what the pickup costs him to reach, with his own variation on top. The
  // platform is not setting a fare here, it is standing in for the driver.
  const tripMetres = haversineMeters(pickup, { lat: ride.drop_lat, lng: ride.drop_lng });
  const offers = candidates.map((candidate) => {
    const ownRate = ride.vehicle === 'tuktuk' ? 8 : 12; // the driver's opening rate
    const perKm = ride.vehicle === 'tuktuk' ? 3 : 5; // what he charges per km
    const swing = 0.9 + Math.random() * 0.25; // his own mood, not a platform band
    const eta = Math.max(1, Math.round(candidate.distance / 250));
    const price = Math.max(5, Math.round((ownRate + (tripMetres / 1000) * perKm) * swing));
    return {
      ride_id: rideId,
      driver_id: candidate.driverId,
      price,
      eta_min: eta,
    };
  });

  const { error } = await supabase
    .from('ride_offers')
    .upsert(offers, { onConflict: 'ride_id,driver_id' });

  if (error) {
    log('could not write offers:', error.message);
    return;
  }

  log(`ride ${rideId.slice(0, 8)}: ${offers.length} offer(s) sent`);

  await notify(
    [ride.customer_id],
    'وصلتك عروض',
    offers.length === 1
      ? 'وصل عرض واحد على مشوارك'
      : `وصلوا ${offers.length} عروض على مشوارك، اختار الأنسب`,
    { rideId, type: 'ride_offers' },
  );
}

async function trackAcceptedRides() {
  const { data, error } = await supabase
    .from('rides')
    .select('id, customer_id, driver_id, status, pickup_lat, pickup_lng, drop_lat, drop_lng, final_price')
    .in('status', ['accepted', 'arriving', 'started'])
    .not('driver_id', 'is', null)
    .limit(20);

  if (error) {
    log('could not read active rides:', error.message);
    return;
  }

  for (const ride of data || []) {
    if (!rideJobs.has(ride.id)) {
      rideJobs.set(ride.id, {
        phase: 'to_pickup',
        ride,
        route: null,
        step: 0,
        nextMoveAt: 0,
        startedAt: now(),
      });
      busyDrivers.add(ride.driver_id);
      log(`ride ${ride.id.slice(0, 8)}: driver assigned, heading to pickup`);
      await onRideAccepted(ride);
    } else {
      const job = rideJobs.get(ride.id);
      job.ride = ride;
      if (ride.status === 'arriving' && job.phase === 'to_pickup') job.phase = 'waiting_start';
    }
  }
}

async function onRideAccepted(ride) {
  const { data: driver } = await supabase
    .from('providers')
    .select('name')
    .eq('id', ride.driver_id)
    .maybeSingle();

  await notify(
    [ride.customer_id],
    'الكابتن في الطريق',
    `${driver?.name || 'الكابتن'} قبل مشوارك وجاي يستلمك`,
    { rideId: ride.id, type: 'ride_accepted' },
  );
}

async function moveRides() {
  for (const [rideId, job] of rideJobs) {
    try {
      if (now() < job.nextMoveAt) continue;

      const ride = job.ride;

      if (ride.status === 'cancelled' || ride.status === 'completed') {
        busyDrivers.delete(ride.driver_id);
        rideJobs.delete(rideId);
        handledRides.add(rideId);
        continue;
      }

      if (job.phase === 'waiting_start') {
        if (!job.startAt) job.startAt = now() + START_DELAY_MS;
        if (now() >= job.startAt) {
          const { error } = await supabase
            .from('rides')
            .update({ status: 'started' })
            .eq('id', rideId)
            .eq('status', 'arriving');
          if (error) log('could not start the ride:', error.message);
          job.phase = 'to_drop';
          job.route = null;
          job.step = 0;
          job.nextMoveAt = 0;
          await notify([ride.customer_id], 'المشوار بدأ', 'بالسلامة، إحنا في الطريق', {
            rideId,
            type: 'ride_started',
          });
          log(`ride ${rideId.slice(0, 8)}: started`);
        }
        continue;
      }

      const target =
        job.phase === 'to_pickup'
          ? { lat: ride.pickup_lat, lng: ride.pickup_lng }
          : { lat: ride.drop_lat, lng: ride.drop_lng };

      const { data: location } = await supabase
        .from('driver_locations')
        .select('lat, lng')
        .eq('driver_id', ride.driver_id)
        .maybeSingle();

      const current = location
        ? { lat: location.lat, lng: location.lng }
        : offsetFrom(FUWWAH, 1);

      if (!job.route) {
        const raw = await osrmRoute(current, target);
        job.route = resample(raw.length > 1 ? raw : straightLine(current, target, 16), ROUTE_STEPS);
        job.step = 0;
        log(
          `ride ${rideId.slice(0, 8)}: route to ${job.phase === 'to_pickup' ? 'pickup' : 'destination'} ready (${job.route.length} points)`,
        );
      }

      const nextPoint = job.route[Math.min(job.step, job.route.length - 1)];

      await supabase.from('driver_locations').upsert(
        {
          driver_id: ride.driver_id,
          lat: nextPoint.lat,
          lng: nextPoint.lng,
          heading: (Math.atan2(target.lng - nextPoint.lng, target.lat - nextPoint.lat) * 180) / Math.PI,
          is_online: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'driver_id' },
      );

      job.step += 1;
      job.nextMoveAt = now() + MOVING_TICK_MS;

      const remaining = haversineMeters(nextPoint, target);
      const atEnd = job.step >= job.route.length;

      if (job.phase === 'to_pickup' && (remaining < ARRIVING_RADIUS_M || atEnd)) {
        const { error } = await supabase
          .from('rides')
          .update({ status: 'arriving' })
          .eq('id', rideId)
          .eq('status', 'accepted');
        if (!error) {
          job.phase = 'waiting_start';
          job.startAt = null;
          await notify([ride.customer_id], 'الكابتن وصل', 'الكابتن مستنيك في مكان الاستلام', {
            rideId,
            type: 'ride_arriving',
          });
          log(`ride ${rideId.slice(0, 8)}: arriving`);
        }
      }

      if (job.phase === 'to_drop' && (remaining < ARRIVING_RADIUS_M || atEnd)) {
        const { error } = await supabase
          .from('rides')
          .update({ status: 'completed' })
          .eq('id', rideId)
          .eq('status', 'started');
        if (!error) {
          await notify([ride.customer_id], 'وصلت بالسلامة', 'قيّم الكابتن بعد المشوار', {
            rideId,
            type: 'ride_completed',
          });
          log(`ride ${rideId.slice(0, 8)}: completed`);
          busyDrivers.delete(ride.driver_id);
          rideJobs.delete(rideId);
          handledRides.add(rideId);
        }
      }
    } catch (error) {
      log('ride loop error:', error.message);
    }
  }
}

// ---------------------------------------------------------------------------
// orders
// ---------------------------------------------------------------------------

const ORDER_NEXT = {
  placed: 'accepted',
  accepted: 'preparing',
  preparing: 'on_the_way',
  on_the_way: 'delivered',
};

const ORDER_COPY = {
  accepted: ['طلبك اتقبل', 'المتجر بدأ يجهز طلبك'],
  preparing: ['طلبك بيتجهز', 'كله تمام، بنجهز الطلب'],
  on_the_way: ['طلبك في الطريق', 'الدليفري استلم الطلب وجاي'],
  delivered: ['طلبك وصل', 'بالهنا والشفا، قيّم تجربتك'],
};

async function trackOrders() {
  const { data, error } = await supabase
    .from('orders')
    .select('id, customer_id, status, provider_id')
    .in('status', ['placed', 'accepted', 'preparing', 'on_the_way'])
    .limit(30);

  if (error) {
    log('could not read orders:', error.message);
    return;
  }

  for (const order of data || []) {
    const existing = orderQueue.get(order.id);

    if (!existing) {
      const delay = ORDER_STAGE_DELAY_MS[order.status] ?? 3000;
      orderQueue.set(order.id, { status: order.status, dueAt: now() + delay, customerId: order.customer_id });
      continue;
    }

    if (existing.status !== order.status) {
      existing.status = order.status;
      existing.dueAt = now() + (ORDER_STAGE_DELAY_MS[order.status] ?? 3000);
    }
  }
}

async function advanceOrders() {
  for (const [orderId, job] of orderQueue) {
    if (now() < job.dueAt) continue;

    const next = ORDER_NEXT[job.status];
    if (!next) {
      orderQueue.delete(orderId);
      continue;
    }

    const { error } = await supabase
      .from('orders')
      .update({ status: next })
      .eq('id', orderId)
      .eq('status', job.status);

    if (error) {
      log('could not advance the order:', error.message);
      job.dueAt = now() + 5000;
      continue;
    }

    job.status = next;
    job.dueAt = now() + (ORDER_STAGE_DELAY_MS[next] ?? 5000);

    const [title, body] = ORDER_COPY[next];
    log(`order ${orderId.slice(0, 8)}: -> ${next}`);
    await notify([job.customerId], title, body, { orderId, type: 'order_' + next });

    if (next === 'delivered') orderQueue.delete(orderId);
  }
}

// ---------------------------------------------------------------------------
// service requests
// ---------------------------------------------------------------------------

async function trackRequests() {
  const { data, error } = await supabase
    .from('service_requests')
    .select('id, customer_id, status, provider_id')
    .eq('status', 'sent')
    .limit(30);

  if (error) {
    log('could not read service requests:', error.message);
    return;
  }

  for (const request of data || []) {
    if (requestQueue.has(request.id)) continue;
    requestQueue.set(request.id, {
      dueAt: now() + SERVICE_ACCEPT_DELAY_MS,
      customerId: request.customer_id,
    });
    log(`request ${request.id.slice(0, 8)}: will be accepted in ${SERVICE_ACCEPT_DELAY_MS / 1000}s`);
  }
}

async function acceptRequests() {
  for (const [requestId, job] of requestQueue) {
    if (now() < job.dueAt) continue;

    const { error } = await supabase
      .from('service_requests')
      .update({ status: 'accepted' })
      .eq('id', requestId)
      .eq('status', 'sent');

    requestQueue.delete(requestId);

    if (error) {
      log('could not accept the request:', error.message);
      continue;
    }

    log(`request ${requestId.slice(0, 8)}: accepted`);
    await notify([job.customerId], 'طلبك اتقبل', 'مقدم الخدمة هيتواصل معاك', {
      requestId,
      type: 'request_accepted',
    });
  }
}

// ---------------------------------------------------------------------------
// idle drivers
// ---------------------------------------------------------------------------

async function jitterIdleDrivers() {
  const { data, error } = await supabase
    .from('driver_locations')
    .select('driver_id, lat, lng, is_online, providers!inner(is_bot)')
    .eq('is_online', true);

  if (error) {
    log('could not read driver locations:', error.message);
    return;
  }

  for (const row of data || []) {
    if (!row.providers?.is_bot) continue;
    if (busyDrivers.has(row.driver_id)) continue;

    const drift = 0.0006;
    const point = {
      lat: row.lat + (Math.random() - 0.5) * drift,
      lng: row.lng + (Math.random() - 0.5) * drift,
    };

    const { error: upsertError } = await supabase.from('driver_locations').upsert(
      {
        driver_id: row.driver_id,
        lat: point.lat,
        lng: point.lng,
        heading: Math.random() * 360,
        is_online: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'driver_id' },
    );

    if (upsertError) log('could not move an idle driver:', upsertError.message);
  }
}

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------

async function main() {
  log('bots started. Ctrl+C to stop.');

  await setHeartbeat({ startedAt: new Date().toISOString() });

  while (!stopping) {
    const started = now();

    try {
      await expireStaleRequests();
      await findNewRides();

      for (const [rideId, dueAt] of offerQueue) {
        if (now() >= dueAt) await makeOffers(rideId);
      }

      await trackAcceptedRides();
      await moveRides();
      await trackOrders();
      await advanceOrders();
      await trackRequests();
      await acceptRequests();

      if (now() - lastJitter > IDLE_JITTER_MS) {
        lastJitter = now();
        await jitterIdleDrivers();
      }

      if (now() - lastHeartbeat > HEARTBEAT_MS) {
        lastHeartbeat = now();
        await setHeartbeat();
      }
    } catch (error) {
      log('loop error (continuing):', error.message);
    }

    const spent = now() - started;
    await sleep(Math.max(250, TICK_MS - spent));
  }

  log('bots stopped.');
  process.exit(0);
}

process.on('SIGINT', () => {
  stopping = true;
  log('stopping...');
});

process.on('SIGTERM', () => {
  stopping = true;
});

process.on('unhandledRejection', (reason) => {
  log('unhandled rejection (ignored):', reason?.message || String(reason));
});

main().catch((error) => die('bots failed to start', error));
