// Road routes for the home card and the ride screens.
//
// The map draws whatever polyline it is given, so the only thing that matters
// here is asking a real router for the driving line between two points. Two
// public OSRM servers are tried in order; if both fail the result carries no
// points at all and the map draws no line, because a straight line across town
// reads as a broken route. Results are cached by rounded coordinates, so
// re-rendering the same pickup/drop pair never hits the network twice.

const OSRM_ENDPOINTS = [
  'https://router.project-osrm.org/route/v1/driving',
  // FOSSGIS runs the same OSRM software for OpenStreetMap.de; it is the backup
  // for when the demo server is rate limited or down.
  'https://routing.openstreetmap.de/routed-car/route/v1/driving',
];

const cache = new Map();
const MAX_CACHE = 60;

// Under this, the two ends are the same place: the router has nothing to draw
// and reports zero, which used to reach the screens as an empty line and an
// empty number. The screens say «نفس المكان» instead.
const SAME_PLACE_M = 15;

function metresBetween(a, b) {
  const R = 6371000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const lat = rad((a.lat + b.lat) / 2);
  const x = dLng * Math.cos(lat);
  return Math.sqrt(dLat * dLat + x * x) * R;
}

const samePlace = { points: [], distanceM: 0, durationS: 0, source: 'same-place' };

function keyFor(from, to) {
  return `${from.lat.toFixed(5)},${from.lng.toFixed(5)}>${to.lat.toFixed(5)},${to.lng.toFixed(5)}`;
}

async function ask(endpoint, from, to, timeoutMs) {
  const url = `${endpoint}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('مش لاقيين الطريق دلوقتي، بنحاول تاني');
    const data = await response.json();
    const route = data?.routes?.[0];
    const coordinates = route?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) throw new Error('مش لاقيين الطريق دلوقتي، بنحاول تاني');
    // A router asked for a trip that starts where it ends answers with a zero
    // length line. That is not a route, it is the same place.
    if (!(Number(route.distance) >= 1)) return { ...samePlace };

    return {
      // GeoJSON is [lng, lat]; the map wants {lat, lng}.
      points: coordinates.map(([lng, lat]) => ({ lat, lng })),
      distanceM: Number(route.distance) || 0,
      durationS: Number(route.duration) || 0,
      source: 'osrm',
    };
  } finally {
    clearTimeout(timer);
  }
}

// Returns { points, distanceM, durationS, source } where source is 'osrm' or
// 'none'. An empty points array means no line is drawn.
export async function fetchRoute(from, to, { timeoutMs = 7000 } = {}) {
  if (!from?.lat || !from?.lng || !to?.lat || !to?.lng) {
    return { points: [], distanceM: 0, durationS: 0, source: 'none' };
  }

  if (metresBetween(from, to) < SAME_PLACE_M) return { ...samePlace };

  const key = keyFor(from, to);
  const cached = cache.get(key);
  if (cached) return cached;

  for (const endpoint of OSRM_ENDPOINTS) {
    try {
      const result = await ask(endpoint, from, to, timeoutMs);
      if (cache.size >= MAX_CACHE) cache.clear();
      cache.set(key, result);
      return result;
    } catch {
      // Try the next router. The empty result is deliberately not cached, so a
      // later render can still get a real line once the server is back.
    }
  }

  return { points: [], distanceM: 0, durationS: 0, source: 'none' };
}

export function formatDistance(meters) {
  if (!meters) return '';
  if (meters < 1000) return `${Math.round(meters)} م`;
  return `${(meters / 1000).toFixed(1)} كم`;
}

// Arabic counts the way people say them: one minute is «دقيقة», two are
// «دقيقتين», three to ten are «دقايق», and above that the plain «دقيقة». The
// screen used to say «1 دقيقة» and «5 دقيقة» on every driver card, which reads
// as a machine talking.
export function minutesWord(minutes) {
  const count = Math.max(1, Math.round(minutes));
  // «دقيقة» on its own read as a missing number next to a distance: the driver
  // saw «234 م · دقيقة» with nothing before the word.
  if (count === 1) return 'دقيقة واحدة';
  if (count === 2) return 'دقيقتين';
  if (count <= 10) return `${count} دقايق`;
  return `${count} دقيقة`;
}

export function formatDuration(seconds) {
  if (!seconds) return '';
  return minutesWord(seconds / 60);
}
