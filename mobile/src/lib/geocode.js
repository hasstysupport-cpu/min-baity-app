// Place search and reverse lookup for the order screen.
//
// Photon is a free OpenStreetMap geocoder with no key and no account, which is
// what this app can use without shipping a secret in the bundle. Every request
// is biased to the Fuwwah service area so a bare name like "أبو دراز" comes back
// as the village next door and not one in another governorate.

const PHOTON = 'https://photon.komoot.io';
const BIAS = { lat: 31.2049, lng: 30.5487 };

function timedFetch(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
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
  const body = await readJson(url);
  return (body.features || [])
    .filter((feature) => feature && feature.geometry && Array.isArray(feature.geometry.coordinates))
    .map((feature) => ({
      id: `geo-${feature.properties?.osm_id ?? `${feature.geometry.coordinates.join(',')}`}`,
      name: labelOf(feature, { preferStreet: true }) || 'نقطة على الخريطة',
      lat: feature.geometry.coordinates[1],
      lng: feature.geometry.coordinates[0],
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
