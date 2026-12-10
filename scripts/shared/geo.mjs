// Geography helpers: Fuwwah centre, distance, Nominatim geocoding with the
// required 1 request/second politeness, and OSRM routing with a straight-line
// fallback.
//
// OpenStreetMap's Nominatim usage policy asks for an identifying User-Agent and
// at most one request per second. Both are enforced here.
//
// Geocoding is bounded to a box around Fuwwah and the result must land within
// NEARBY_LIMIT_M of the town centre. Without those two guards Nominatim happily
// returns "السالمية" in Giza or "سنديون" in Qalyubia, which would put demo
// providers 100 km off the map.

export const FUWWAH = { lat: 31.2049412, lng: 30.5487811 };

// left,bottom,right,top — roughly 40 km around Fuwwah.
export const FUWWAH_VIEWBOX = '30.35,31.05,30.75,31.35';

export const NEARBY_LIMIT_M = 20000;

const USER_AGENT = 'min-baity-demo/1.0 (seed script for a Fuwwah demo app)';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const OSRM = 'https://router.project-osrm.org/route/v1/driving';

let lastNominatimCall = 0;

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// A small deterministic offset so fallback coordinates stay near Fuwwah and do
// not all sit on the same point.
export function offsetFrom(centre, index) {
  const angle = (index * 137.508 * Math.PI) / 180;
  const radiusDeg = 0.008 + (index % 5) * 0.006;
  return {
    lat: Number((centre.lat + Math.sin(angle) * radiusDeg).toFixed(6)),
    lng: Number((centre.lng + Math.cos(angle) * radiusDeg * 1.15).toFixed(6)),
  };
}

// Resolves an area name to coordinates near Fuwwah.
// Returns { lat, lng, source: 'nominatim' | 'offset', label? }.
export async function resolveArea(name, index) {
  const fallback = { ...offsetFrom(FUWWAH, index), source: 'offset' };

  const sinceLast = Date.now() - lastNominatimCall;
  if (sinceLast < 1100) await sleep(1100 - sinceLast);
  lastNominatimCall = Date.now();

  const url =
    NOMINATIM +
    '?format=jsonv2&limit=1&accept-language=ar&bounded=1&viewbox=' +
    FUWWAH_VIEWBOX +
    '&q=' +
    encodeURIComponent(`${name}, كفر الشيخ, مصر`);

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return fallback;

    const results = await response.json();
    if (!Array.isArray(results) || results.length === 0) return fallback;

    const point = { lat: Number(results[0].lat), lng: Number(results[0].lon) };
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return fallback;
    if (haversineMeters(FUWWAH, point) > NEARBY_LIMIT_M) return fallback;

    return { ...point, source: 'nominatim', label: results[0].display_name };
  } catch {
    return fallback;
  }
}

// Returns a driving route as [{lat,lng}, ...]. Falls back to a straight line
// interpolated into 24 points when OSRM is unreachable or returns nothing.
export async function osrmRoute(from, to) {
  const url = `${OSRM}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;

  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const data = await response.json();
      const coords = data?.routes?.[0]?.geometry?.coordinates;
      if (Array.isArray(coords) && coords.length > 1) {
        return coords.map(([lng, lat]) => ({ lat, lng }));
      }
    }
  } catch {
    // fall through to the straight line
  }

  return straightLine(from, to, 24);
}

export function straightLine(from, to, points = 24) {
  const out = [];
  for (let i = 0; i < points; i += 1) {
    const t = i / (points - 1);
    out.push({
      lat: from.lat + (to.lat - from.lat) * t,
      lng: from.lng + (to.lng - from.lng) * t,
    });
  }
  return out;
}
