// Ordering the same trip again.
//
// A ride's two ends and the fare it was agreed at live on the ride row, and the
// request screen is the only place a ride is ordered from. This turns one into
// the link the other expects, so the history row, the receipt and anything else
// that offers "again" all build the same link and cannot drift apart.
//
// Nothing here is trusted beyond shape: a ride without coordinates returns null
// and the caller shows no button at all.
export function repeatRideHref(ride) {
  if (!ride) return null;
  const fromLat = Number(ride.pickup_lat);
  const fromLng = Number(ride.pickup_lng);
  const toLat = Number(ride.drop_lat);
  const toLng = Number(ride.drop_lng);
  if (![fromLat, fromLng, toLat, toLng].every((value) => Number.isFinite(value) && value !== 0)) return null;
  const fare = Number(ride.final_price ?? ride.offered_price ?? 0);
  const query = [
    `fromLat=${fromLat}`,
    `fromLng=${fromLng}`,
    `fromText=${encodeURIComponent(ride.pickup_text || '')}`,
    `toLat=${toLat}`,
    `toLng=${toLng}`,
    `toText=${encodeURIComponent(ride.drop_text || '')}`,
    `vehicle=${encodeURIComponent(ride.vehicle || 'tuktuk')}`,
    `price=${encodeURIComponent(fare > 0 ? String(fare) : '')}`,
  ].join('&');
  return `/ride/new?${query}`;
}
