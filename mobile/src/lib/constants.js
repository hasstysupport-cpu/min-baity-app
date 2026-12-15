// The one place the app name lives. Change it here and it changes everywhere.
export const APP = {
  name_ar: 'فلاش',
  name_en: 'Flash',
  slug: 'min-baity',
  tagline_ar: 'مشاوير فوه في لمح البصر',
};

export const CURRENCY = 'ج';

import {
  COLORS as TOKENS,
  FONTS as TOKEN_FONTS,
  RADIUS as TOKEN_RADIUS,
  SPACE as TOKEN_SPACE,
} from './tokens';

export { TYPE, ELEVATION, ICON, BUTTON } from './tokens';

// The palette comes from design/tokens.json, generated from his logo
// (red #B0131A, amber #FDBD03, black #000000). The names below are the ones the
// rides screens already use, pointed at the token roles so a change happens
// once. Same file, same values as the orders app, so the two apps are one brand.
export const COLORS = {
  bg: TOKENS.background,
  card: TOKENS.surface,
  raised: TOKENS.surfaceRaised,
  surfaceRaised: TOKENS.surfaceRaised,
  primary: TOKENS.primary,
  ink: TOKENS.text,
  muted: TOKENS.textMuted,
  faint: TOKENS.textMuted,
  line: TOKENS.border,
  accent: TOKENS.primary,
  accentSoft: TOKENS.primarySoft,
  danger: TOKENS.danger,
  dangerSoft: TOKENS.dangerSoft,
  warn: TOKENS.warning,
  warnSoft: TOKENS.warningSoft,
  ok: TOKENS.success,
  okSoft: TOKENS.successSoft,
  // The amber of the route line: every action that is not the red primary.
  orange: TOKENS.accent,
  orangeDeep: TOKENS.accentPressed,
  orangeSoft: TOKENS.accentSoft,
  tealDeep: TOKENS.primaryPressed,
  tealSoft: TOKENS.primarySoft,
  // Map plate, so the tiles sit on the same black as everything else.
  mapBg: TOKENS.surfaceSunken,
  glow: TOKENS.glow,
  onAccent: TOKENS.onAccent,
  onPrimary: TOKENS.onPrimary,
  scrim: TOKENS.scrim,
  scrimStrong: TOKENS.scrimStrong,
  overlaySoft: TOKENS.overlaySoft,
  mapCanvas: TOKENS.mapCanvas,
  okBorder: TOKENS.successBorder,
  warnBorder: TOKENS.warningBorder,
  dangerBorder: TOKENS.dangerBorder,
};

// Rubik, five real weight files. One face for Arabic and Latin, so numbers and
// Latin names stay in the same family. Loaded in app/_layout.js before the
// first paint.
export const FONTS = TOKEN_FONTS;

export const RADIUS = TOKEN_RADIUS;
export const SPACE = TOKEN_SPACE;

// Fuwwah centre, verified against OpenStreetMap (Nominatim, town "فوه").
export const FUWWAH = { lat: 31.2049412, lng: 30.5487811 };

export const DEFAULT_ZOOM = 14;

// Delivery fee by area zone. Zone 1 is the town centre.
export const DELIVERY_FEES = { 1: 8, 2: 12, 3: 18 };

// The two vehicles the app actually runs. The fare is agreed between the rider
// and the driver; `base` is only the number the rider sees as a starting point.
export const VEHICLES = [
  { id: 'tuktuk', label: 'توك توك', hint: 'أرخص للمشاوير القصيرة', base: 15 },
  { id: 'car', label: 'عربية', hint: 'أريح للمشاوير الطويلة', base: 25 },
];

export const CATEGORY_TILES = [
  { key: 'ride', label: 'مواصلات', icon: 'car-outline', href: '/ride/new' },
  { key: 'car', label: 'عربية', icon: 'car-sport-outline', href: '/ride/new?vehicle=car' },
];

export const ORDER_STEPS = [
  { status: 'placed', label: 'تم الطلب' },
  { status: 'accepted', label: 'اتقبل' },
  { status: 'preparing', label: 'بيتجهز' },
  { status: 'on_the_way', label: 'في الطريق' },
  { status: 'delivered', label: 'وصل' },
];

export const ORDER_STATUS_LABEL = {
  placed: 'تم الطلب',
  accepted: 'اتقبل',
  preparing: 'بيتجهز',
  on_the_way: 'في الطريق',
  delivered: 'وصل',
  cancelled: 'اتلغى',
};

// One word for the person driving: سواق. Not كابتن in one screen and سواق in
// the next, which is how the app read before.
export const RIDE_STATUS_LABEL = {
  requested: 'بندور على سواق',
  accepted: 'السواق جاي',
  arriving: 'السواق وصل',
  started: 'المشوار بدأ',
  completed: 'خلص',
  cancelled: 'اتلغى',
};

export const REQUEST_STATUS_LABEL = {
  sent: 'اتبعت',
  accepted: 'اتقبل',
  in_progress: 'شغال',
  done: 'خلص',
  cancelled: 'اتلغى',
};

export const PROVIDER_TYPE_LABEL = {
  shop: 'محل',
  restaurant: 'مطعم',
  craftsman: 'حرفي',
  teacher: 'مدرس',
  driver: 'سواق',
};

export const STAGES = ['ابتدائي', 'إعدادي', 'ثانوي'];

export const EGYPT_PHONE = /^01[0125]\d{8}$/;
export const MIN_PASSWORD = 6;

// The two things a driver can sign up with, in his words. Both screens read
// this list, so his wording is a one-line change and never two places.
export const VEHICLE_TYPES = [
  { id: 'tuktuk', label: 'توك توك', icon: 'car-sport' },
  { id: 'car', label: 'توك توك عربية', icon: 'car' },
];

export const vehicleLabel = (id) =>
  (VEHICLE_TYPES.find((choice) => choice.id === id) || VEHICLE_TYPES[0]).label;

export const phoneToEmail = (phone) => `${phone}@minbaity.app`;
