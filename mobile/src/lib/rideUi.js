export function normalizeDigits(text) {
  return text.replace(/[٠-٩۰-۹]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10));
}

export function activeRideFor(rides) {
  return rides.find(({ status }) => ['accepted', 'arriving', 'started'].includes(status))
    || rides.find(({ status }) => status === 'requested');
}

export function bookingStep(pickup, drop) {
  if (!pickup?.lat || !pickup.lng) return 'pickup';
  if (!drop?.lat || !drop.lng) return 'destination';
  if (pickup.lat === drop.lat && pickup.lng === drop.lng) return 'same';
  return 'ready';
}
