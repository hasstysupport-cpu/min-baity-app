// Plays the driver's phone while the customer's screen is open.
//
// One emulator holds one signed-in account, so the walk cannot show the rider
// and the driver at the same time. This script stands in for the driver's
// device: it asks a real router for the road between where the driver is and
// the pickup, then writes the same driver_locations row his app writes, once
// every few seconds, walking the line. The customer's screen is untouched by
// it - it reads the table the app reads.
//
// If the router cannot answer, the walk still runs: the positions fall back to
// a straight line between the two ends, which is what a driver cutting across
// would look like on the map.

const SB_URL = process.env.SB_URL;
const SB_KEY = process.env.SB_KEY;
const SB_TOKEN = process.env.SB_TOKEN;
const DRIVER_ID = process.env.DRIVER_ID;
const FROM = { lat: Number(process.env.FROM_LAT), lng: Number(process.env.FROM_LNG) };
const TO = { lat: Number(process.env.TO_LAT), lng: Number(process.env.TO_LNG) };
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 3000);
const DURATION_MS = Number(process.env.DURATION_MS || 60000);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function roadRoute() {
  const url =
    'https://router.project-osrm.org/route/v1/driving/' +
    `${FROM.lng},${FROM.lat};${TO.lng},${TO.lat}?overview=full&geometries=geojson`;
  try {
    const response = await fetch(url);
    const data = await response.json();
    const coordinates = data?.routes?.[0]?.geometry?.coordinates || [];
    if (coordinates.length < 2) return null;
    return coordinates.map(([lng, lat]) => ({ lat, lng }));
  } catch {
    return null;
  }
}

function metres(a, b) {
  const R = 6371000;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const lat = rad((a.lat + b.lat) / 2);
  const x = dLng * Math.cos(lat);
  return Math.sqrt(dLat * dLat + x * x) * R;
}

function bearing(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (value) => (value * 180) / Math.PI;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// A point a given fraction of the way along the line, measured in metres.
function along(line, fraction) {
  if (line.length < 2) return { ...FROM, heading: bearing(FROM, TO) };
  const lengths = [];
  let total = 0;
  for (let i = 1; i < line.length; i += 1) {
    const step = metres(line[i - 1], line[i]);
    lengths.push(step);
    total += step;
  }
  let target = total * Math.min(1, Math.max(0, fraction));
  for (let i = 1; i < line.length; i += 1) {
    const step = lengths[i - 1];
    if (target <= step || i === line.length - 1) {
      const t = step > 0 ? target / step : 0;
      const a = line[i - 1];
      const b = line[i];
      return {
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
        heading: bearing(a, b),
      };
    }
    target -= step;
  }
  return { ...TO, heading: bearing(line[line.length - 2], line[line.length - 1]) };
}

async function publish(point) {
  const response = await fetch(`${SB_URL}/rest/v1/driver_locations?driver_id=eq.${DRIVER_ID}`, {
    method: 'PATCH',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_TOKEN}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({
      lat: point.lat,
      lng: point.lng,
      heading: Math.round(point.heading),
      is_online: true,
      updated_at: new Date().toISOString(),
    }),
  });
  return response.status;
}

async function main() {
  const line = (await roadRoute()) || [FROM, TO];
  const steps = Math.max(4, Math.round(DURATION_MS / INTERVAL_MS));
  for (let i = 0; i <= steps; i += 1) {
    const point = along(line, i / steps);
    const status = await publish(point);
    console.log(`[publish-driver] ${i}/${steps} ${point.lat.toFixed(5)},${point.lng.toFixed(5)} -> ${status}`);
    if (i < steps) await sleep(INTERVAL_MS);
  }
}

main().catch((error) => {
  console.error('[publish-driver] failed', error.message);
  process.exitCode = 1;
});
