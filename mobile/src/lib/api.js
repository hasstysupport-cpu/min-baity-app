// Every database read and write the app does. Screens stay presentational and
// this file stays the only place that knows table names.
//
// Each helper throws an Error with a readable message on failure so screens can
// put it straight into their error state.

import { supabase } from './supabase';
import { DELIVERY_FEES } from './constants';

async function run(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

// --- lookups ---------------------------------------------------------------

export function getAreas() {
  return run(supabase.from('areas').select('id, name, zone, lat, lng').eq('active', true).order('zone').order('name'));
}

export function getCategories(kind) {
  return run(supabase.from('categories').select('id, kind, name, icon, sort').eq('kind', kind).order('sort'));
}

export function getProviders({ type, areaId, categoryId, search } = {}) {
  let query = supabase
    .from('providers')
    .select('id, name, type, bio, cover_url, rating, rating_count, area_id, delivery_fee, min_order, base_price, vehicle_type, subjects, stages, is_open, category_id')
    .eq('status', 'approved')
    .order('rating', { ascending: false })
    .limit(60);

  if (type) query = query.eq('type', type);
  if (areaId) query = query.eq('area_id', areaId);
  if (categoryId) query = query.eq('category_id', categoryId);
  if (search) query = query.ilike('name', `%${search}%`);

  return run(query);
}

export async function getProvider(id) {
  const provider = await run(
    supabase
      .from('providers')
      .select('id, owner_id, name, type, bio, cover_url, rating, rating_count, area_id, phone, delivery_fee, min_order, base_price, vehicle_type, subjects, stages, is_open, status, category_id, areas(name)')
      .eq('id', id)
      .maybeSingle(),
  );

  if (!provider) throw new Error('المقدم مش موجود');

  const [listings, reviews] = await Promise.all([
    run(
      supabase
        .from('listings')
        .select('id, title, description, price, image_url, available, kind')
        .eq('provider_id', id)
        .order('sort'),
    ),
    run(
      supabase
        .from('reviews')
        .select('id, rating, comment, created_at')
        .eq('provider_id', id)
        .order('created_at', { ascending: false })
        .limit(6),
    ),
  ]);

  return { provider, listings, reviews };
}

export function getListing(id) {
  return run(
    supabase
      .from('listings')
      .select('id, provider_id, title, description, price, image_url, available, kind, providers(id, name, type, delivery_fee, min_order, is_open)')
      .eq('id', id)
      .maybeSingle(),
  );
}

export function getNearbyDrivers() {
  return run(
    supabase
      .from('driver_locations')
      .select('driver_id, lat, lng, heading, is_online, providers!inner(name, vehicle_type, status)')
      .eq('is_online', true)
      .limit(40),
  );
}

// --- orders ----------------------------------------------------------------

export async function createOrder({ customerId, providerId, items, areaId, addressNote, deliveryFee }) {
  const subtotal = items.reduce((sum, item) => sum + Number(item.price) * item.qty, 0);
  const fee = Number(deliveryFee ?? 0);

  const order = await run(
    supabase
      .from('orders')
      .insert({
        customer_id: customerId,
        provider_id: providerId,
        status: 'placed',
        subtotal,
        delivery_fee: fee,
        total: subtotal + fee,
        area_id: areaId,
        address_note: addressNote,
        payment: 'cash',
      })
      .select()
      .single(),
  );

  await run(
    supabase.from('order_items').insert(
      items.map((item) => ({
        order_id: order.id,
        listing_id: item.listingId,
        title: item.title,
        price: item.price,
        qty: item.qty,
      })),
    ),
  );

  return order;
}

export function getOrder(id) {
  return run(
    supabase
      .from('orders')
      .select('id, status, subtotal, delivery_fee, total, address_note, created_at, provider_id, area_id, providers(name, phone), order_items(title, price, qty), areas(name)')
      .eq('id', id)
      .maybeSingle(),
  );
}

export function getMyOrders(customerId) {
  return run(
    supabase
      .from('orders')
      .select('id, status, total, created_at, providers(name)')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false })
      .limit(30),
  );
}

export function cancelOrder(id) {
  return run(supabase.from('orders').update({ status: 'cancelled' }).eq('id', id).select().maybeSingle());
}

export function deliveryFeeForZone(zone) {
  return DELIVERY_FEES[zone] ?? DELIVERY_FEES[2];
}

// --- rides -----------------------------------------------------------------

// The rider may suggest a price of his own when he sends the request. It is his
// number, not the platform's: nothing here computes or defaults a fare.
export async function createRide({ customerId, vehicle, pickup, drop, suggestedPrice }) {
  return run(
    supabase
      .from('rides')
      .insert({
        customer_id: customerId,
        vehicle,
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        pickup_text: pickup.text || null,
        drop_lat: drop.lat,
        drop_lng: drop.lng,
        drop_text: drop.text || null,
        offered_price: Number(suggestedPrice) > 0 ? Number(suggestedPrice) : 0,
        status: 'requested',
      })
      .select()
      .single(),
  );
}

export function getRide(id) {
  return run(
    supabase
      .from('rides')
      .select('id, status, vehicle, pickup_lat, pickup_lng, pickup_text, drop_lat, drop_lng, drop_text, offered_price, final_price, driver_id, created_at, driver_pinged_at, customer_pinged_at, providers(name, vehicle_type)')
      .eq('id', id)
      .maybeSingle(),
  );
}

export function getRideOffers(rideId) {
  return run(
    supabase
      .from('ride_offers')
      .select('id, price, eta_min, driver_id, created_at, providers(name, rating, vehicle_type)')
      .eq('ride_id', rideId)
      .order('price'),
  );
}

export function getMyRides(customerId) {
  return run(
    supabase
      .from('rides')
      .select('id, status, final_price, offered_price, created_at, pickup_text, drop_text')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false })
      .limit(30),
  );
}

export function acceptRideOffer(rideId, offer) {
  return run(
    supabase
      .from('rides')
      .update({ status: 'accepted', driver_id: offer.driver_id, final_price: offer.price })
      .eq('id', rideId)
      .eq('status', 'requested')
      .select()
      .maybeSingle(),
  );
}

// The two sides of a ride never see each other's number. This is the ping that
// replaces the call: a timestamp on the ride the other screen polls.
export function pingRide(rideId, side) {
  const field = side === 'driver' ? 'driver_pinged_at' : 'customer_pinged_at';
  return run(
    supabase
      .from('rides')
      .update({ [field]: new Date().toISOString() })
      .eq('id', rideId)
      .select()
      .maybeSingle(),
  );
}

export function cancelRide(id) {
  return run(supabase.from('rides').update({ status: 'cancelled' }).eq('id', id).select().maybeSingle());
}

export function getDriverLocation(driverId) {
  return run(
    supabase
      .from('driver_locations')
      .select('lat, lng, heading, updated_at')
      .eq('driver_id', driverId)
      .maybeSingle(),
  );
}

// --- service requests ------------------------------------------------------

export function createServiceRequest({ customerId, providerId, kind, description, preferredTime, areaId }) {
  return run(
    supabase
      .from('service_requests')
      .insert({
        customer_id: customerId,
        provider_id: providerId,
        kind,
        description,
        preferred_time: preferredTime,
        area_id: areaId,
        status: 'sent',
      })
      .select()
      .single(),
  );
}

export function getMyRequests(customerId) {
  return run(
    supabase
      .from('service_requests')
      .select('id, kind, description, preferred_time, status, created_at, providers(name, type)')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false })
      .limit(30),
  );
}

// --- reviews ---------------------------------------------------------------

export function addReview({ customerId, providerId, rating, comment }) {
  return run(
    supabase
      .from('reviews')
      .upsert(
        { customer_id: customerId, provider_id: providerId, rating, comment },
        { onConflict: 'customer_id,provider_id' },
      )
      .select()
      .maybeSingle(),
  );
}

// --- provider mode ---------------------------------------------------------

export function getMyProvider(ownerId) {
  return run(
    supabase
      .from('providers')
      .select('id, name, type, status, rating, rating_count, is_open, bio, phone, area_id, category_id, cover_url, delivery_fee, min_order, base_price')
      .eq('owner_id', ownerId)
      .order('created_at')
      .limit(1)
      .maybeSingle(),
  );
}

export function createProviderApplication({ ownerId, type, name, bio, phone, areaId, categoryId }) {
  return run(
    supabase
      .from('providers')
      .insert({
        owner_id: ownerId,
        type,
        name,
        bio,
        phone,
        area_id: areaId,
        category_id: categoryId,
        status: 'pending',
      })
      .select()
      .single(),
  );
}

export function updateMyProvider(id, patch) {
  return run(supabase.from('providers').update(patch).eq('id', id).select().maybeSingle());
}

export function getProviderOrders(providerId) {
  return run(
    supabase
      .from('orders')
      .select('id, status, total, address_note, created_at, order_items(title, qty, price), areas(name)')
      .eq('provider_id', providerId)
      .order('created_at', { ascending: false })
      .limit(40),
  );
}

export function setOrderStatus(id, status) {
  return run(supabase.from('orders').update({ status }).eq('id', id).select().maybeSingle());
}

export function getProviderRequests(providerId) {
  return run(
    supabase
      .from('service_requests')
      .select('id, kind, description, preferred_time, status, created_at, areas(name)')
      .eq('provider_id', providerId)
      .order('created_at', { ascending: false })
      .limit(40),
  );
}

export function setRequestStatus(id, status) {
  return run(supabase.from('service_requests').update({ status }).eq('id', id).select().maybeSingle());
}

export function getProviderListings(providerId) {
  return run(
    supabase
      .from('listings')
      .select('id, title, description, price, image_url, available, kind, sort')
      .eq('provider_id', providerId)
      .order('sort'),
  );
}

export function upsertListing(listing) {
  if (listing.id) {
    const { id, ...patch } = listing;
    return run(supabase.from('listings').update(patch).eq('id', id).select().maybeSingle());
  }
  return run(supabase.from('listings').insert(listing).select().maybeSingle());
}

export function deleteListing(id) {
  return run(supabase.from('listings').delete().eq('id', id).select().maybeSingle());
}

export function getEarnings(providerId) {
  return run(
    supabase
      .from('orders')
      .select('total, status, created_at')
      .eq('provider_id', providerId)
      .eq('status', 'delivered')
      .order('created_at', { ascending: false })
      .limit(100),
  );
}

// --- storage ---------------------------------------------------------------

export async function uploadImage(userId, uri, folder = 'listings') {
  const extension = (uri.split('.').pop() || 'jpg').split('?')[0].slice(0, 4);
  const path = `${userId}/${folder}/${Date.now()}.${extension}`;

  const response = await fetch(uri);
  const buffer = await response.arrayBuffer();

  const { error } = await supabase.storage
    .from('images')
    .upload(path, buffer, { contentType: 'image/jpeg', upsert: false });

  if (error) throw new Error(error.message);

  const { data } = supabase.storage.from('images').getPublicUrl(path);
  return data.publicUrl;
}

// --- home banners and offers ----------------------------------------------

// Row level security already hides inactive banners and ones outside their
// date window, so the app just asks for the list in order.
export function getPromos() {
  return run(
    supabase
      .from('promos')
      .select('id, title, subtitle, kicker, image_url, icon, bg_color, target_type, target_id, target_path, sort')
      .order('sort'),
  );
}

// --- driver side -----------------------------------------------------------

export function getMyDriverProvider(userId) {
  return run(
    supabase
      .from('providers')
      .select('id, owner_id, name, type, status, vehicle_type, phone, is_bot')
      .eq('owner_id', userId)
      .eq('type', 'driver')
      .maybeSingle(),
  );
}

// Every ride still waiting for a driver. The rides policy lets any signed-in
// driver read these, which is how a request reaches the driver's screen.
// A request that is still waiting and still alive. Fifteen minutes is the whole
// life of a tuk-tuk request in a town this size; anything older is a dead row
// from a closed app, and showing it would be a fake job on the driver's screen.
const REQUEST_WINDOW_MIN = 15;

export function getOpenRides() {
  const since = new Date(Date.now() - REQUEST_WINDOW_MIN * 60 * 1000).toISOString();
  return run(
    supabase
      .from('rides')
      .select('id, customer_id, vehicle, pickup_lat, pickup_lng, pickup_text, drop_lat, drop_lng, drop_text, offered_price, created_at')
      .eq('status', 'requested')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(20),
  );
}

export function getDriverActiveRide(providerId) {
  return run(
    supabase
      .from('rides')
      .select('id, status, vehicle, pickup_lat, pickup_lng, pickup_text, drop_lat, drop_lng, drop_text, offered_price, final_price, customer_id, created_at')
      .eq('driver_id', providerId)
      .in('status', ['accepted', 'arriving', 'started'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
}

export function getDriverCompletedToday(providerId, sinceIso) {
  return run(
    supabase
      .from('rides')
      .select('id, final_price, offered_price, created_at')
      .eq('driver_id', providerId)
      .eq('status', 'completed')
      .gte('created_at', sinceIso)
      .limit(100),
  );
}

// The rider changes his own suggested price while the ride is still open, which
// is one half of the negotiation.
export function suggestRidePrice(rideId, price) {
  return run(
    supabase
      .from('rides')
      .update({ offered_price: Number(price) > 0 ? Number(price) : 0 })
      .eq('id', rideId)
      .eq('status', 'requested')
      .select()
      .maybeSingle(),
  );
}

// The other half: a driver names his own number, or replaces an earlier one.
export function sendRideOffer(rideId, driverId, price, etaMin = 5) {
  return run(
    supabase
      .from('ride_offers')
      .upsert(
        { ride_id: rideId, driver_id: driverId, price: Number(price), eta_min: etaMin },
        { onConflict: 'ride_id,driver_id' },
      )
      .select()
      .maybeSingle(),
  );
}

export function getMyOffers(driverId) {
  return run(supabase.from('ride_offers').select('ride_id, price').eq('driver_id', driverId));
}

// A driver taking the rider's own suggested number. The platform adds nothing
// to it and keeps none of it.
export function acceptRideAsDriver(rideId, providerId, price) {
  return run(
    supabase
      .from('rides')
      .update({ status: 'accepted', driver_id: providerId, final_price: price })
      .eq('id', rideId)
      .eq('status', 'requested')
      .select()
      .maybeSingle(),
  );
}

// --- deleting what we hold -------------------------------------------------
// Both run on the database, in one call, so a half deleted account cannot be
// left behind by a dropped connection.

export function deleteMyData() {
  return run(supabase.rpc('delete_my_data'));
}

export function deleteMyAccount() {
  return run(supabase.rpc('delete_my_account'));
}

export function setRideStatus(rideId, status) {
  return run(supabase.from('rides').update({ status }).eq('id', rideId).select().maybeSingle());
}

export function putDriverLocation(providerId, { lat, lng, heading, online }) {
  return run(
    supabase.from('driver_locations').upsert(
      {
        driver_id: providerId,
        lat,
        lng,
        heading: heading ?? null,
        is_online: online !== false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'driver_id' },
    ),
  );
}

// The driver may see the customer's name and nothing else. The row itself stays
// closed by RLS, so the name comes back through a security-definer function that
// only answers for a ride assigned to the caller's own provider row.
// Demo convenience: a driver who signs up is approved straight away, so nobody
// has to sit in the admin panel during the demo. It only ever touches the
// caller's own driver row. Drop this call and the provider stays pending.
export function approveMyDriverProfile() {
  return run(supabase.rpc('approve_my_driver_profile'));
}

export function getRideCustomerName(rideId) {
  return run(supabase.rpc('ride_counterpart_name', { p_ride_id: rideId }));
}
