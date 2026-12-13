// Place search and reverse lookup for the order screen.
//
// Photon is a free OpenStreetMap geocoder with no key and no account, which is
// what this app can use without shipping a secret in the bundle. Every request
// is biased to the Fuwwah service area so a bare name like "أبو دراز" comes back
// as the village next door and not one in another governorate.

const PHOTON = 'https://photon.komoot.io';
// Open-Meteo's geocoder is the fallback: it is keyless, tolerant of any client,
// and returns Arabic names. It only knows towns, which is why Photon stays first.
const OPEN_METEO = 'https://geocoding-api.open-meteo.com/v1/search';
const BIAS = { lat: 31.2049, lng: 30.5487 };
// React Native's networking sends okhttp's own User-Agent, and Photon answers
// that one with 403. Naming the client fixes it, and it is the polite thing to
// send to a free service anyway.
const HEADERS = { Accept: 'application/json', 'User-Agent': 'FlashRides/1.0 (+https://flash-eg.app)' };
// The service runs in Fuwwah. A destination further than this is not a tuk-tuk
// trip, and a name search for a town name comes back from all over the world
// without it: "Fuwwah" alone returned places in Yemen first.
const MAX_KM = 80;

function kmFromBias(lat, lng) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat - BIAS.lat);
  const dLng = toRad(lng - BIAS.lng);
  const x = dLng * Math.cos(toRad((lat + BIAS.lat) / 2));
  return Math.sqrt(dLat * dLat + x * x) * 6371;
}

// Nearest first, and nothing outside the service radius.
function usable(places) {
  return places
    .filter((place) => Number.isFinite(place.lat) && Number.isFinite(place.lng))
    .map((place) => ({ ...place, km: kmFromBias(place.lat, place.lng) }))
    .filter((place) => place.km <= MAX_KM)
    .sort((a, b) => a.km - b.km);
}

function timedFetch(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(url, { signal: controller.signal, headers: HEADERS })
    .finally(() => clearTimeout(timer));
}

function labelOf(feature, { preferStreet = false } = {}) {
  const p = (feature && feature.properties) || {};
  const order = preferStreet
    ? [p.name, p.street, p.district, p.city || p.county, p.state]
    : [p.name, p.district, p.city || p.county, p.state];
  const parts = [];
  for (const value of order) {
    if (value && !parts.includes(value)) parts.push(value);
  }
  return parts.slice(0, 3).join(' · ');
}

async function readJson(url) {
  const response = await timedFetch(url, 9000);
  if (!response.ok) throw new Error(`geocoder ${response.status}`);
  return response.json();
}

// Free-text search. Returns places shaped like the app's own areas, so the rest
// of the screen does not care whether a place came from the database or the map.
export async function searchPlaces(query, { limit = 6 } = {}) {
  const text = String(query || '').trim();
  if (text.length < 2) return [];
  // No lang parameter: Photon only supports default/de/en/fr and answers 400 to
  // anything else. Its default returns the local names, which in Egypt is the
  // Arabic name we want anyway.
  const url =
    `${PHOTON}/api?q=${encodeURIComponent(text)}&limit=${limit}` +
    `&lat=${BIAS.lat}&lon=${BIAS.lng}`;
  let rows = [];
  try {
    const body = await readJson(url);
    rows = (body.features || [])
      .filter((feature) => feature && feature.geometry && Array.isArray(feature.geometry.coordinates))
      .map((feature) => ({
        id: `geo-${feature.properties?.osm_id ?? `${feature.geometry.coordinates.join(',')}`}`,
        name: labelOf(feature, { preferStreet: true }) || 'نقطة على الخريطة',
        lat: feature.geometry.coordinates[1],
        lng: feature.geometry.coordinates[0],
        source: 'geo',
      }));
  } catch (caught) {
    if (!usable(await fallbackSearch(text, limit)).length) throw caught;
  }
  const local = usable(rows);
  if (local.length) return local;
  return usable(await fallbackSearch(text, limit));
}

async function fallbackSearch(text, limit) {
  const url = `${OPEN_METEO}?name=${encodeURIComponent(text)}&count=${limit}&language=ar&format=json`;
  const body = await readJson(url);
  return (body.results || []).map((row) => ({
    id: `om-${row.id ?? `${row.latitude},${row.longitude}`}`,
    name: [row.name, row.admin1, row.country].filter(Boolean).join(' · '),
    lat: row.latitude,
    lng: row.longitude,
    source: 'geo',
  }));
}

// The name of a point the rider tapped or dragged the pin to.
export async function describePoint(lat, lng) {
  const url = `${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=1`;
  const body = await readJson(url);
  const feature = (body.features || [])[0];
  if (!feature) return null;
  const name = labelOf(feature, { preferStreet: true });
  return name ? { name, lat, lng } : null;
}
