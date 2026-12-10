// Road routes for the ride screens.
//
// The map draws whatever polyline it is given, so the only thing that matters
// here is asking OSRM for the driving line between two points and falling back
// to a straight line when the public demo server is slow, rate limited or
// offline. Results are cached by rounded coordinates, so re-rendering the same
// pickup/drop pair never hits the network twice.

const OSRM = 'https://router.project-osrm.org/route/v1/driving';

const cache = new Map();
const MAX_CACHE = 60;

function straightLine(from, to) {
  return [
    { lat: from.lat, lng: from.lng },
    { lat: to.lat, lng: to.lng },
  ];
}

function keyFor(from, to) {
  return `${from.lat.toFixed(5)},${from.lng.toFixed(5)}>${to.lat.toFixed(5)},${to.lng.toFixed(5)}`;
}

// Returns { points, distanceM, durationS, source } where source is
// 'osrm' or 'straight'.
export async function fetchRoute(from, to, { timeoutMs = 7000 } = {}) {
  if (!from?.lat || !from?.lng || !to?.lat || !to?.lng) {
    return { points: [], distanceM: 0, durationS: 0, source: 'none' };
  }

  const key = keyFor(from, to);
  const cached = cache.get(key);
  if (cached) return cached;

  const url = `${OSRM}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`OSRM ${response.status}`);
    const data = await response.json();
    const route = data?.routes?.[0];
    const coordinates = route?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) throw new Error('OSRM: no geometry');

    const result = {
      // GeoJSON is [lng, lat]; the map wants {lat, lng}.
      points: coordinates.map(([lng, lat]) => ({ lat, lng })),
      distanceM: Number(route.distance) || 0,
      durationS: Number(route.duration) || 0,
      source: 'osrm',
    };
    if (cache.size >= MAX_CACHE) cache.clear();
    cache.set(key, result);
    return result;
  } catch {
    return { points: straightLine(from, to), distanceM: 0, durationS: 0, source: 'straight' };
  } finally {
    clearTimeout(timer);
  }
}

export function formatDistance(meters) {
  if (!meters) return '';
  if (meters < 1000) return `${Math.round(meters)} م`;
  return `${(meters / 1000).toFixed(1)} كم`;
}

export function formatDuration(seconds) {
  if (!seconds) return '';
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} دقيقة`;
}
