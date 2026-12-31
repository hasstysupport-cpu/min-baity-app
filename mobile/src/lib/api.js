// Every database read and write the app does. Screens stay presentational and
// this file stays the only place that knows table names.
//
// Each helper throws an Error with a readable message on failure so screens can
// put it straight into their error state.

import { supabase } from './supabase';
import { haversineKm } from './format';
import { DELIVERY_FEES } from './constants';

// The database answers in English, and its words used to land on the screen as
// they came: "Failed to fetch", "JWT expired", a Postgres constraint name. What
// a person reads here has to be Arabic and has to say what to do next, so the
// technical line goes to the console and a plain sentence goes to the screen.
function friendlyError(caught) {
  const raw = String(caught?.message || caught || '');
  const low = raw.toLowerCase();
  console.warn('[api]', raw);
  if (
    low.includes('failed to fetch') ||
    low.includes('network request failed') ||
    low.includes('fetch failed') ||
    low.includes('networkerror') ||
    low.includes('timeout')
  ) {
    return 'مفيش نت دلوقتي. اتأكد من الاتصال وجرّب تاني';
  }
  if (low.includes('jwt') || low.includes('token') || low.includes('session')) {
    return 'جلستك خلصت. سجّل دخول تاني';
  }
  if (low.includes('duplicate key')) return 'الطلب ده اتسجل قبل كده';
  if (low.includes('row-level security') || low.includes('permission denied') || low.includes('policy')) {
    return 'مش مسموح لك بالإجراء ده';
  }
  // A constraint or a column the database wants is never the person's typing.
  // Telling him to "check what you wrote" sends him hunting for a mistake he
  // did not make, so a database-side refusal says it is on us and the cause
  // stays in the console. Screens keep the field checks, and those name the
  // field ("اكتب اسم المحل", "الصنف محتاج اسم").
  return 'مش عارفين نخلّص الطلب ده دلوقتي، جرّب تاني بعد شوية';
}

async function run(query) {
  let result;
  try {
    result = await query;
  } catch (thrown) {
    throw new Error(friendlyError(thrown));
  }
  const { data, error } = result;
  if (error) throw new Error(friendlyError(error));
  return data;
}

// --- lookups ---------------------------------------------------------------

export function getAreas() {
  return run(supabase.from('areas').select('id, name, zone, lat, lng').eq('active', true).order('zone').order('name'));
}

export function getCategories(kind) {
  return run(supabase.from('categories').select('id, kind, name, icon, sort').eq('kind', kind).order('sort'));
}

// The columns the shop card has always drawn.
const PROVIDER_COLS = 'id, name, type, bio, cover_url, rating, rating_count, area_id, delivery_fee, min_order, base_price, vehicle_type, subjects, stages, is_open, category_id';

// The distance and the kitchen's time, which only exist once the migration
// 2026-12-31-provider-position-prep.sql has run on the project. Asking for a
// column that is not there is a 400 that empties the whole list, so the list is
// asked for twice: with these, and, if that fails, without them.
const PROVIDER_COLS_WITH_POSITION = `${PROVIDER_COLS}, lat, lng, address_text, prep_minutes, prep_minutes_max`;

function providersQuery(cols, { type, areaId, categoryId, search } = {}) {
  let query = supabase
    .from('providers')
    .select(cols)
    .eq('status', 'approved')
    .order('rating', { ascending: false })
    .limit(60);

  if (type) query = query.eq('type', type);
  if (areaId) query = query.eq('area_id', areaId);
  if (categoryId) query = query.eq('category_id', categoryId);
  if (search) query = query.ilike('name', `%${search}%`);

  return query;
}

export async function getProviders(options = {}) {
  try {
    return await run(providersQuery(PROVIDER_COLS_WITH_POSITION, options));
  } catch (error) {
    // The database has not had the position migration yet. A list without a
    // distance is still a working list; an empty one is not.
    return run(providersQuery(PROVIDER_COLS, options));
  }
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
      .select('driver_id, lat, lng, heading, is_online, providers!inner(name, vehicle_type, status, rating, rating_count)')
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

export async function getRide(id) {
  const row = await run(
    supabase
      .from('rides')
      .select('*,providers(name, owner_id, vehicle_type, plate, phone, photo_path, vehicle_photo_path, rating, rating_count)')
      .eq('id', id)
      .maybeSingle(),
  );
  if (row?.providers) row.providers = await withSignedProviderPhotos(row.providers);
  return row;
}

// --- the errand on the way -------------------------------------------------

export async function setRideErrand({ rideId, text, fee }) {
  const { error } = await supabase
    .from('rides')
    .update({ errand_text: text || null, errand_fee: Number(fee) || 0 })
    .eq('id', rideId);
  if (error) throw new Error(error.message);
}

// The driver's answer to the errand. The database only lets the driver of that
// ride write it, and only while the request is still pending.
export async function answerRideErrand({ rideId, accept }) {
  const { error } = await supabase
    .from('rides')
    .update({ errand_status: accept ? 'accepted' : 'declined' })
    .eq('id', rideId);
  if (error) throw new Error(error.message);
  return accept ? 'accepted' : 'declined';
}

// --- the thread on one ride ------------------------------------------------

export function getRideMessages(rideId) {
  return run(
    supabase
      .from('ride_messages')
      .select('*')
      .eq('ride_id', rideId)
      .order('created_at'),
  );
}

// --- the rider's own places ------------------------------------------------
// The table is the orders app's `addresses`: a label, a point and a line of
// text, one row per person per label. A rider who asks for a tuk-tuk every
// morning should not retype his street every morning.
export function getMyAddresses() {
  return run(
    supabase
      .from('addresses')
      .select('id, label, lat, lng, address_text, is_default')
      .order('created_at'),
  );
}

export async function saveMyAddress({ label, lat, lng, text }) {
  const { data } = await supabase.auth.getSession();
  const userId = data?.session?.user?.id;
  if (!userId) throw new Error('لازم تسجل دخول الأول');
  const name = String(label || '').trim();
  const address = String(text || '').trim();
  if (!name || !address) throw new Error('اكتب اسم المكان وعنوانه الأول');
  // One row per label: saving over «البيت» replaces it instead of piling up.
  await run(supabase.from('addresses').delete().eq('user_id', userId).eq('label', name));
  return run(
    supabase
      .from('addresses')
      .insert({ user_id: userId, label: name, lat, lng, address_text: address })
      .select()
      .maybeSingle(),
  );
}

// The last thing the other side said on this ride. The chat screen is one tap
// away, but a message nobody notices is the same as a message never sent: both
// ride screens show this line so the thread announces itself.
export function getLastRideMessageFrom(rideId, role, senderId) {
  // senderId matters once more than one driver has written on the ride: without
  // it the screen showed the last line from any driver under the accepted one's
  // name, so a rider who agreed 18 read «20» on the next screen.
  let query = supabase
    .from('ride_messages')
    .select('id, body, sender_role, sender_id, created_at')
    .eq('ride_id', rideId)
    .eq('sender_role', role);
  if (senderId) query = query.eq('sender_id', senderId);
  return run(query.order('created_at', { ascending: false }).limit(1))
    .then((rows) => (Array.isArray(rows) && rows[0]) || null);
}

// A price said in the thread. The driver names it; the rider answers it with
// answerRideOffer, which is also what writes the stop's price when he agrees.
export async function sendRideOffer({ rideId, role, price }) {
  const { data } = await supabase.auth.getSession();
  const senderId = data?.session?.user?.id;
  if (!senderId) throw new Error('لازم تسجل دخول الأول');
  const amount = Number(price);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('اكتب السعر الأول');
  if (role !== 'driver') throw new Error('السعر بيتقال من السواق');
  const { error } = await supabase.from('ride_messages').insert({
    ride_id: rideId,
    sender_id: senderId,
    sender_role: role,
    body: `${amount} ج.م زيادة على المشوار`,
    offer_price: amount,
    offer_state: 'open',
  });
  if (error) throw new Error(error.message);
  return true;
}

export async function sendRideMessage({ rideId, role, body }) {
  const { data } = await supabase.auth.getSession();
  const senderId = data?.session?.user?.id;
  if (!senderId) throw new Error('لازم تسجل دخول الأول');
  const text = String(body || '').trim();
  if (!text) return null;
  const { error } = await supabase
    .from('ride_messages')
    .insert({ ride_id: rideId, sender_id: senderId, sender_role: role, body: text });
  if (error) throw new Error(error.message);
  return true;
}

// --- ratings ---------------------------------------------------------------

export function getMyRatingForRide(rideId) {
  return run(
    supabase
      .from('ride_ratings')
      .select('id, stars, comment, created_at')
      .eq('ride_id', rideId)
      .maybeSingle(),
  );
}

// One place for "something went wrong": the rider and the driver both write here,
// and the ride id travels with the report so the office opens it with the trip
// in front of it instead of asking which trip the person means.
export async function submitSupportReport({ rideId, category, message, role }) {
  const { data } = await supabase.auth.getSession();
  const userId = data?.session?.user?.id;
  if (!userId) throw new Error('لازم تسجل دخول الأول');
  const text = String(message || '').trim();
  if (!category) throw new Error('اختار نوع المشكلة الأول');
  if (text.length < 10) throw new Error('اكتب المشكلة في سطرين علشان نفهمها');
  const { error } = await supabase.from('support_reports').insert({
    user_id: userId,
    ride_id: rideId || null,
    role: role || 'customer',
    category,
    message: text,
  });
  if (error) throw new Error(error.message);
  return true;
}

// His own tickets, newest first, with the status the office put on each.
export function getMySupportReports(limit = 10) {
  return run(
    supabase
      .from('support_reports')
      .select('id, created_at, ride_id, role, category, message, status, status_note, updated_at')
      .order('created_at', { ascending: false })
      .limit(limit),
  );
}

// The thread under one report: what the office said, and what the person said
// back, in the order it happened.
export function getSupportThread(reportId) {
  return run(
    supabase
      .from('support_report_replies')
      .select('id, created_at, author_role, body')
      .eq('report_id', reportId)
      .order('created_at', { ascending: true }),
  );
}

export async function replyToSupportReport({ reportId, body }) {
  const text = String(body || '').trim();
  if (!text) throw new Error('اكتب ردك الأول');
  const { error } = await supabase
    .from('support_report_replies')
    .insert({ report_id: reportId, author_role: 'user', body: text });
  if (error) throw new Error(error.message);
  return true;
}

export async function rateRide({ rideId, driverId, stars, comment }) {
  const { data } = await supabase.auth.getSession();
  const customerId = data?.session?.user?.id;
  if (!customerId) throw new Error('لازم تسجل دخول الأول');
  const { error } = await supabase
    .from('ride_ratings')
    .insert({ ride_id: rideId, customer_id: customerId, driver_id: driverId, stars, comment: comment || null });
  if (error) {
    if (String(error.message || '').includes('duplicate')) throw new Error('إنت قيّمت المشوار ده قبل كده');
    throw new Error(error.message);
  }
}

// The driver as a customer is allowed to see him: his face, his tuktuk, his
// number, his average, and how many trips he has finished.
export async function getDriverProfile(driverId) {
  const raw = await run(
    supabase
      .from('providers')
      .select('id, owner_id, name, full_name, phone, plate, vehicle_type, photo_path, vehicle_photo_path, rating, rating_count, bio')
      .eq('id', driverId)
      .maybeSingle(),
  );
  if (!raw) return null;
  const provider = await withSignedProviderPhotos(raw);
  const { count } = await supabase
    .from('rides')
    .select('id', { count: 'exact', head: true })
    .eq('driver_id', driverId)
    .eq('status', 'completed');
  return { ...provider, trips: count || 0 };
}

// The best drivers of the last seven days, from the ratings themselves.
export function getWeekTopDrivers(limit = 3) {
  return run(supabase.rpc('week_top_drivers', { lim: limit, days: 7 }));
}

// His last finished trips, for the page a rider opens from the ride. The row is
// read whole rather than by column list, so a project without the started_at /
// finished_at migration still answers and the rows simply carry no duration.
// A stop on the way: the rider names the place, the driver answers, and the
// price for it is said in the thread rather than typed by the rider.
export function askRideStop({ rideId, place, extraMinutes, extraKm }) {
  return run(
    supabase.rpc('ask_ride_stop', {
      target_ride: rideId,
      place,
      extra_minutes: extraMinutes ?? null,
      extra_km: extraKm ?? null,
    }),
  );
}

export function answerRideStop({ rideId, accept }) {
  return run(supabase.rpc('answer_ride_stop', { target_ride: rideId, accept }));
}

export function answerRideOffer({ messageId, accept }) {
  return run(supabase.rpc('answer_ride_offer', { message_id: messageId, accept }));
}

export async function getDriverTrips(driverId, limit = 4) {
  // The function is the way in: it answers for a rider looking at a driver's
  // page without opening the rides table to him. Until the project has taken
  // the 2026-12-29 migration the function is missing, and the plain read is the
  // fallback, which the existing policies may or may not allow.
  try {
    const rows = await run(supabase.rpc('driver_recent_trips', { driver_id: driverId, lim: limit }));
    return rows || [];
  } catch (caught) {
    const rows = await run(
      supabase
        .from('rides')
        .select('*')
        .eq('driver_id', driverId)
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(limit),
    ).catch(() => []);
    return (rows || []).map((row) => ({ ...row, price: row.final_price || row.offered_price }));
  }
}

// A rating is written against the driver's user id (ride.driver_id), while the
// driver page is opened by the provider row's id. Reading with the provider id
// alone matched nothing, so the page showed «5.0 · 7 تقييم» and an empty list
// underneath, and «شوف الكل» never appeared. Both ids are tried.
export function getDriverRatings(driverId, limit = 10) {
  const ids = Array.isArray(driverId) ? driverId.filter(Boolean) : [driverId].filter(Boolean);
  return run(
    supabase
      .from('ride_ratings')
      .select('id, stars, comment, created_at')
      .in('driver_id', ids.length ? ids : [driverId])
      .order('created_at', { ascending: false })
      .limit(limit),
  );
}

export function getRideOffers(rideId) {
  return run(
    supabase
      .from('ride_offers')
      .select('id, price, eta_min, driver_id, created_at, providers(name, rating, rating_count, vehicle_type, plate, photo_path, vehicle_photo_path, owner_id)')
      .eq('ride_id', rideId)
      .order('price'),
  );
}

export function getMyRides(customerId) {
  return run(
    supabase
      .from('rides')
      // The two ends come with the row: the list offers "اطلب تاني", which needs
      // the coordinates, and asking for them here costs four numbers a row.
      .select('id, status, final_price, offered_price, created_at, pickup_text, drop_text, pickup_lat, pickup_lng, drop_lat, drop_lng, vehicle')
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

// How many drivers are online and close enough to see this request. The request
// is not assigned to anyone: every online driver within range sees it in his
// own list and the first to take it wins, so the rider is shown that number
// instead of a single name.
export async function getNearbyOnlineDriversCount(lat, lng, radiusKm = 8) {
  if (!lat || !lng) return 0;
  const rows = await run(
    supabase.from('driver_locations').select('driver_id, lat, lng').eq('is_online', true),
  );
  return (rows || []).filter(
    (row) => row.lat && row.lng && haversineKm({ lat, lng }, { lat: row.lat, lng: row.lng }) <= radiusKm,
  ).length;
}

export function getDriverLocation(driverId) {
  return run(
    supabase
      .from('driver_locations')
      .select('lat, lng, heading, updated_at, is_online')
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

// The owner's shop row. A driver account also owns a provider row, and the
// shop screen used to pick that one up and draw the driver's own name as if it
// were a shop. Only a shop's own kind counts here.
export function getMyShopProvider(ownerId) {
  return run(
    supabase
      .from('providers')
      .select('id, name, type, status, rating, rating_count, is_open, bio, phone, area_id, category_id, cover_url, delivery_fee, min_order, base_price')
      .eq('owner_id', ownerId)
      .eq('type', 'restaurant')
      .order('created_at')
      .limit(1)
      .maybeSingle(),
  );
}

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

// --- couriers --------------------------------------------------------------

// The courier is his own row, tied to his login. Everything below reads or
// writes the tables added by 2026-12-30-couriers.sql.
export function getMyCourier(ownerId) {
  return run(
    supabase
      .from('couriers')
      .select('id, name, phone, vehicle, is_online, photo_path')
      .eq('owner_id', ownerId)
      .maybeSingle(),
  );
}

export function createCourier({ ownerId, name, phone, vehicle }) {
  return run(
    supabase
      .from('couriers')
      .insert({ owner_id: ownerId, name, phone, vehicle })
      .select()
      .single(),
  );
}

export function setCourierOnline(id, isOnline) {
  return run(supabase.from('couriers').update({ is_online: isOnline }).eq('id', id).select().maybeSingle());
}

// What a courier can pick up: ready at the shop and nobody carrying it yet.
export function getReadyOrders() {
  return run(
    supabase
      .from('orders')
      .select('id, status, subtotal, delivery_fee, total, address_note, created_at, providers(name, phone)')
      .is('courier_id', null)
      .eq('status', 'ready')
      .order('created_at', { ascending: false })
      .limit(20),
  );
}

// The one he is carrying, if any.
export function getCourierLiveOrder(courierId) {
  return run(
    supabase
      .from('orders')
      .select('id, status, subtotal, delivery_fee, total, address_note, created_at, providers(name, phone), order_items(title, qty, price)')
      .eq('courier_id', courierId)
      .in('status', ['ready', 'picked_up'])
      .order('created_at', { ascending: false })
      .limit(1),
  );
}

export function takeOrder(orderId, courierId) {
  return run(
    supabase
      .from('orders')
      .update({ courier_id: courierId, status: 'picked_up', picked_up_at: new Date().toISOString() })
      .eq('id', orderId)
      .select()
      .maybeSingle(),
  );
}

export function deliverOrder(orderId) {
  return run(
    supabase
      .from('orders')
      .update({ status: 'delivered', delivered_at: new Date().toISOString() })
      .eq('id', orderId)
      .select()
      .maybeSingle(),
  );
}

// What he keeps: the delivery fee on every order he closed. The items were
// never his money, so they are not in this sum.
export function getCourierEarnings(courierId) {
  return run(
    supabase
      .from('orders')
      .select('delivery_fee, delivered_at')
      .eq('courier_id', courierId)
      .eq('status', 'delivered')
      .order('delivered_at', { ascending: false })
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

// --- driver verification ---------------------------------------------------

// Identity documents never go to the public images bucket. They go to the
// private one, one folder per account, and the app keeps the path rather than a
// URL: a URL to a private object would expire, and a public one would be a copy
// of his ID card on the open internet.
const IDENTITY_BUCKET = 'identity';
const PUBLIC_DRIVER_BUCKET = 'driver-public';

// The two pictures a customer is allowed to see live in a small public bucket of
// their own; the identity card never leaves the private one.
async function uploadPublicPhoto(userId, uri, kind) {
  const extension = (uri.split('.').pop() || 'jpg').split('?')[0].slice(0, 4);
  const path = `${userId}/driver/${kind}-${Date.now()}.${extension}`;
  const response = await fetch(uri);
  const buffer = await response.arrayBuffer();
  const { error } = await supabase.storage
    .from(PUBLIC_DRIVER_BUCKET)
    .upload(path, buffer, { contentType: 'image/jpeg', upsert: true });
  if (error) throw new Error(error.message);
  return path;
}

// The driver-public bucket is private: a public URL now answers 404. Every
// reader signs the two photos with the signed-in session instead. Signed URLs
// are cached for the life of the process, well inside their hour.
const signedPhotoCache = new Map();

export async function signedDriverPhoto(path) {
  if (!path) return null;
  // A local file (the QA fixture transport keeps the picked picture itself) and
  // a full URL are already readable; only a bucket path needs signing.
  if (/^(https?|file|content|data|blob):/i.test(path)) return path;
  const cached = signedPhotoCache.get(path);
  if (cached && cached.expires > Date.now() + 5 * 60 * 1000) return cached.url;
  const { data, error } = await supabase.storage
    .from(PUBLIC_DRIVER_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return null;
  signedPhotoCache.set(path, { url: data.signedUrl, expires: Date.now() + 60 * 60 * 1000 });
  return data.signedUrl;
}

// What the screens read: the signed URLs hung on the row itself.
export function driverPhotoUrl(row, key = 'photoUrl') {
  return row?.[key] || null;
}

async function withSignedProviderPhotos(providers) {
  if (!providers) return providers;
  const [photoUrl, vehiclePhotoUrl] = await Promise.all([
    signedDriverPhoto(providers.photo_path),
    signedDriverPhoto(providers.vehicle_photo_path),
  ]);
  return { ...providers, photoUrl, vehiclePhotoUrl };
}

async function uploadIdentityPhoto(userId, uri, kind) {
  const extension = (uri.split('.').pop() || 'jpg').split('?')[0].slice(0, 4);
  const path = `${userId}/driver/${kind}-${Date.now()}.${extension}`;
  const response = await fetch(uri);
  const buffer = await response.arrayBuffer();
  const { error } = await supabase.storage
    .from(IDENTITY_BUCKET)
    .upload(path, buffer, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export function getMyDriverDocuments(providerId) {
  return run(
    supabase
      .from('driver_documents')
      .select('id, kind, path, status, reject_reason, uploaded_at, reviewed_at')
      .eq('provider_id', providerId),
  );
}

// The whole application in one call: the three pictures up first, then the
// provider row, then one document row per picture. The account goes back to
// 'pending' on every submit, so a re-upload puts it in the queue again.
export async function submitDriverApplication({
  userId,
  fullName,
  phone,
  vehicle,
  plate,
  idNumber,
  idCardUri,
  selfieUri,
  vehicleUri,
  papersUri,
}) {
  const now = new Date().toISOString();
  const [idCardPath, selfiePath, vehiclePath, papersPath] = await Promise.all([
    uploadIdentityPhoto(userId, idCardUri, 'id-card'),
    uploadIdentityPhoto(userId, selfieUri, 'selfie'),
    uploadIdentityPhoto(userId, vehicleUri, 'vehicle'),
    uploadIdentityPhoto(userId, papersUri, 'papers'),
  ]);
  // The same two pictures again, in the bucket the customer reads from.
  const [photoPath, vehiclePhotoPath] = await Promise.all([
    uploadPublicPhoto(userId, selfieUri, 'photo'),
    uploadPublicPhoto(userId, vehicleUri, 'tuktuk'),
  ]);

  const { data: existing } = await supabase
    .from('providers')
    .select('id')
    .eq('owner_id', userId)
    .eq('type', 'driver')
    .maybeSingle();

  const row = {
    owner_id: userId,
    type: 'driver',
    name: fullName,
    full_name: fullName,
    phone: phone || null,
    vehicle_type: vehicle,
    plate: plate || null,
    photo_path: photoPath,
    vehicle_photo_path: vehiclePhotoPath,
    status: 'pending',
    submitted_at: now,
    terms_accepted_at: now,
    is_open: false,
  };

  let providerId = existing?.id;
  if (providerId) {
    const { error } = await supabase.from('providers').update(row).eq('id', providerId);
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await supabase.from('providers').insert(row).select('id').single();
    if (error) throw new Error(error.message);
    providerId = data.id;
  }

  const { error: docsError } = await supabase.from('driver_documents').upsert(
    [
      { provider_id: providerId, kind: 'id_card', path: idCardPath, status: 'pending', reject_reason: null, uploaded_at: now },
      { provider_id: providerId, kind: 'selfie', path: selfiePath, status: 'pending', reject_reason: null, uploaded_at: now },
      { provider_id: providerId, kind: 'vehicle', path: vehiclePath, status: 'pending', reject_reason: null, uploaded_at: now },
      { provider_id: providerId, kind: 'papers', path: papersPath, status: 'pending', reject_reason: null, uploaded_at: now },
    ],
    { onConflict: 'provider_id,kind' },
  );
  if (docsError) throw new Error(docsError.message);

  // The panel's contract: the four paths and the national ID number go through
  // one call, which encrypts the number and refuses anyone else's application.
  // Without it the admin sees the paths and never the number.
  const { error: submitError } = await supabase.rpc('driver_submit_documents', {
    p_provider_id: providerId,
    p_id_number: String(idNumber || '').trim() || null,
    p_selfie_path: selfiePath,
    p_vehicle_photo_path: vehiclePath,
    p_id_card_path: idCardPath,
    p_vehicle_papers_path: papersPath,
  });
  if (submitError) throw new Error(submitError.message);

  return providerId;
}

// His own application, changed from his profile: the plate, the type, his name,
// or a picture he decided to replace. Only what he actually changed is uploaded
// again, so an edit costs one picture at most, and the account goes back to the
// admin queue because whatever he changed is something the admin approved.
export async function updateDriverApplication({
  userId,
  providerId,
  fullName,
  phone,
  vehicle,
  plate,
  idNumber,
  selfieUri,
  vehicleUri,
  idCardUri,
  papersUri,
}) {
  if (!userId) throw new Error('لازم تسجل دخول الأول');
  if (!providerId) throw new Error('لسه مفيش ملف سواق، ابعت الطلب الأول');
  const now = new Date().toISOString();

  const slots = [
    { kind: 'selfie', uri: selfieUri, column: 'p_selfie_path' },
    { kind: 'vehicle', uri: vehicleUri, column: 'p_vehicle_photo_path' },
    { kind: 'id_card', uri: idCardUri, column: 'p_id_card_path' },
    { kind: 'papers', uri: papersUri, column: 'p_vehicle_papers_path' },
  ];

  const params = {
    p_provider_id: providerId,
    p_id_number: String(idNumber || '').trim() || null,
    p_selfie_path: null,
    p_vehicle_photo_path: null,
    p_id_card_path: null,
    p_vehicle_papers_path: null,
  };

  for (const slot of slots) {
    if (!slot.uri) continue;
    const path = await uploadIdentityPhoto(userId, slot.uri, slot.kind.replace('_', '-'));
    const { error: docError } = await supabase
      .from('driver_documents')
      .update({ path, status: 'pending', reject_reason: null, uploaded_at: now, reviewed_at: null })
      .eq('provider_id', providerId)
      .eq('kind', slot.kind);
    if (docError) throw new Error(docError.message);
    params[slot.column] = path;
  }

  // The two the customer looks at are the same shots in the public bucket. They
  // are not part of the admin's call: that one only takes the four papers.
  const publicPhotoPath = selfieUri ? await uploadPublicPhoto(userId, selfieUri, 'photo') : null;
  const publicVehiclePath = vehicleUri ? await uploadPublicPhoto(userId, vehicleUri, 'tuktuk') : null;

  const { error: submitError } = await supabase.rpc('driver_submit_documents', params);
  if (submitError) throw new Error(submitError.message);

  const row = {
    name: fullName,
    full_name: fullName,
    phone: phone || null,
    vehicle_type: vehicle,
    plate: plate || null,
    status: 'pending',
    reject_reason: null,
    submitted_at: now,
    is_open: false,
  };
  if (publicPhotoPath) row.photo_path = publicPhotoPath;
  if (publicVehiclePath) row.vehicle_photo_path = publicVehiclePath;

  const { error: providerError } = await supabase.from('providers').update(row).eq('id', providerId);
  if (providerError) throw new Error(providerError.message);

  return true;
}

// One picture replaced, on its own: the other two stay exactly as they were.
export async function reuploadDriverDocument({ userId, providerId, kind, uri }) {
  const now = new Date().toISOString();
  const path = await uploadIdentityPhoto(userId, uri, kind.replace('_', '-'));

  const { error } = await supabase
    .from('driver_documents')
    .update({ path, status: 'pending', reject_reason: null, uploaded_at: now, reviewed_at: null })
    .eq('provider_id', providerId)
    .eq('kind', kind);
  if (error) throw new Error(error.message);

  // The panel reads the four paths off the providers row, so a replaced picture
  // has to go through the same call as a first submission or the admin keeps
  // looking at the old one.
  const slot = {
    id_card: 'p_id_card_path',
    selfie: 'p_selfie_path',
    vehicle: 'p_vehicle_photo_path',
    papers: 'p_vehicle_papers_path',
  }[kind];
  if (slot) {
    const { error: submitError } = await supabase.rpc('driver_submit_documents', {
      p_provider_id: providerId,
      p_id_number: null,
      p_selfie_path: null,
      p_vehicle_photo_path: null,
      p_id_card_path: null,
      p_vehicle_papers_path: null,
      [slot]: path,
    });
    if (submitError) throw new Error(submitError.message);
  }

  // Back in the queue, with the admin's old note cleared.
  const { error: providerError } = await supabase
    .from('providers')
    .update({ status: 'pending', reject_reason: null, submitted_at: now })
    .eq('id', providerId);
  if (providerError) throw new Error(providerError.message);

  return true;
}

// The two pictures the customer is meant to see when the ride is accepted: his
// own face and his own tuk-tuk. They go to the public driver bucket and every
// reader gets a signed link, so the driver's own screen and the customer's ride
// screen show the same shot instead of a drawing of a tuk-tuk.
export async function setDriverPublicPhoto({ userId, providerId, kind, uri }) {
  if (!userId) throw new Error('لازم تسجل دخول الأول');
  if (!providerId) throw new Error('لسه مفيش ملف سواق، ابعت الطلب الأول');
  if (kind !== 'photo' && kind !== 'tuktuk') throw new Error('نوع الصورة مش معروف');
  const column = kind === 'photo' ? 'photo_path' : 'vehicle_photo_path';
  // The QA fixture transport has no storage bucket, so the picked file is kept
  // as it is; the real backend uploads it and stores the bucket path.
  const path = supabase.storage?.from ? await uploadPublicPhoto(userId, uri, kind) : uri;
  const { error } = await supabase.from('providers').update({ [column]: path }).eq('id', providerId);
  if (error) throw new Error(error.message);
  return { path, url: await signedDriverPhoto(path) };
}

// The driver's own rides, newest first, and what he made on each.
export function getDriverRides(providerId) {
  return run(
    supabase
      .from('rides')
      .select('id, pickup_text, drop_text, status, final_price, offered_price, created_at, vehicle')
      .eq('driver_id', providerId)
      .order('created_at', { ascending: false })
      .limit(50),
  );
}

// The stars he got, by ride, for his own history. One query for the list he is
// already showing rather than a round trip per row.
export async function getDriverRideRatings(providerId) {
  const rows = await run(
    supabase
      .from('ride_ratings')
      .select('ride_id, stars, comment, created_at')
      .eq('driver_id', providerId)
      .order('created_at', { ascending: false })
      .limit(200),
  );
  const byRide = {};
  for (const row of rows || []) byRide[row.ride_id] = row;
  return byRide;
}

// Today's money and the lifetime total, from the rides themselves: no counter
// the app has to keep in step.
export async function getDriverEarnings(providerId) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const rows = await run(
    supabase
      .from('rides')
      .select('id, final_price, offered_price, created_at')
      .eq('driver_id', providerId)
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(500),
  );

  const list = rows || [];
  const amount = (ride) => Number(ride.final_price || ride.offered_price || 0);
  const today = list.filter((ride) => new Date(ride.created_at) >= startOfDay);
  return {
    todayTotal: today.reduce((sum, ride) => sum + amount(ride), 0),
    todayCount: today.length,
    totalTotal: list.reduce((sum, ride) => sum + amount(ride), 0),
    totalCount: list.length,
  };
}

export function getMyDriverProvider(userId) {
  return run(
    supabase
      .from('providers')
      // plate and submitted_at are what the driver's own account screen shows;
      // without them the screen said 'من غير نمرة' on a row that had one.
      // rating and rating_count are kept by the trigger on ride_ratings; his own
      // page reads them here instead of keeping a copy in the app.
      .select('id, owner_id, name, full_name, type, status, vehicle_type, plate, phone, submitted_at, is_bot, photo_path, vehicle_photo_path, rating, rating_count')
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
      // The errand columns are here because the driver home has to show an
      // errand the customer adds mid-trip. Without them the home could not see
      // one at all, and the request sat there until he opened the trip.
      .select('*')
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
export async function sendDriverOffer(rideId, driverId, price, etaMin = 5) {
  const row = { ride_id: rideId, driver_id: driverId, price: Number(price), eta_min: etaMin };

  // The demo driver can have written an offer on this driver's row before he
  // named his own price. The number on the row has to be the driver's, because
  // the rider reads it as his: try the upsert, and when the row does not come
  // back holding his number, replace the row outright rather than leave the
  // demo's figure under his name.
  let saved = null;
  try {
    saved = await run(
      supabase
        .from('ride_offers')
        .upsert(row, { onConflict: 'ride_id,driver_id' })
        .select()
        .maybeSingle(),
    );
  } catch {
    saved = null;
  }
  if (saved && Number(saved.price) === Number(price)) return saved;

  try {
    await run(
      supabase.from('ride_offers').delete().eq('ride_id', rideId).eq('driver_id', driverId),
    );
  } catch {
    // If the row cannot be removed either, the insert below says so loudly
    // instead of the driver's price disappearing without a word.
  }
  return run(supabase.from('ride_offers').insert(row).select().maybeSingle());
}

export function getMyOffers(driverId) {
  return run(supabase.from('ride_offers').select('ride_id, price').eq('driver_id', driverId));
}

// A driver taking the rider's own suggested number. The platform adds nothing
// to it and keeps none of it.
// One ride at a time. Without this a driver could accept a second request
// while he was still on his way to the first, and his home screen only ever
// shows one active trip, so the other one disappeared from his view.
export async function acceptRideAsDriver(rideId, providerId, price) {
  const active = await run(
    supabase
      .from('rides')
      .select('id, status')
      .eq('driver_id', providerId)
      .in('status', ['accepted', 'arriving', 'started'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (active && active.id && active.id !== rideId) {
    throw new Error('عندك مشوار شغال دلوقتي، خلصه الأول وبعدين استقبل طلب جديد');
  }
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

// The trip's own clock, stamped as it moves: when it started, when it ended.
//
// The first attempt carries the times. If the project has not taken the
// 2026-12-29 migration yet, that update is refused for an unknown column, and
// the second attempt writes the status alone: a driver must always be able to
// finish a trip, whatever the database has been told about its columns.
export async function setRideStatus(rideId, status) {
  const patch = { status };
  if (status === 'started') patch.started_at = new Date().toISOString();
  if (status === 'completed') patch.finished_at = new Date().toISOString();
  try {
    return await run(supabase.from('rides').update(patch).eq('id', rideId).select().maybeSingle());
  } catch (caught) {
    if (!patch.started_at && !patch.finished_at) throw caught;
    return run(supabase.from('rides').update({ status }).eq('id', rideId).select().maybeSingle());
  }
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

// The customer's name and number for a ride the driver may see: the database
// decides who may see it (an open request, or his own ride) and returns nothing
// else. The screen never reads a profile row directly.
export async function getRideCustomerContact(rideId) {
  const rows = await run(supabase.rpc('ride_customer_contact', { p_ride_id: rideId }));
  return Array.isArray(rows) ? rows[0] || null : rows || null;
}

export function getRideCustomerName(rideId) {
  return run(supabase.rpc('ride_counterpart_name', { p_ride_id: rideId }));
}
