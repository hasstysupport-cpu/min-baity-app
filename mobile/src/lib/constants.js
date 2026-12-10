// The one place the app name lives. Change it here and it changes everywhere.
export const APP = {
  name_ar: 'فلاش',
  name_en: 'Flash',
  slug: 'min-baity',
  tagline_ar: 'مشاوير فوه في لمح البصر',
};

export const CURRENCY = 'ج';

export const COLORS = {
  // His Flash palette, sampled from the two brand files he sent: the red of the
  // mark, the amber of the route line, and black. Every screen reads these
  // tokens, so the whole app is dark from one place.
  bg: '#0A0A0B',
  card: '#16161A',
  raised: '#1F1F24',
  ink: '#F7F7F8',
  muted: '#A3A3AB',
  faint: '#6E6E78',
  line: '#26262C',
  accent: '#D92129',
  accentSoft: '#2A1214',
  danger: '#FF6B6B',
  dangerSoft: '#33161A',
  warn: '#FDBD03',
  warnSoft: '#2C2410',
  ok: '#3DD68C',
  okSoft: '#12291E',
  // The amber of the route line: every action that is not the red primary.
  orange: '#FDBD03',
  orangeDeep: '#FFC53D',
  orangeSoft: '#2C2410',
  tealDeep: '#B0131A',
  tealSoft: '#2A1214',
  // Map plate, so the tiles sit on the same black as everything else.
  mapBg: '#101013',
  glow: 'rgba(217,33,41,0.28)',
};

export const RADIUS = { sm: 10, md: 14, lg: 20, pill: 999 };
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

// One family for the whole app: Cairo, the face his approved screens are drawn
// in. Bundled in assets/fonts and loaded in app/_layout.js before the first
// paint. Every text style asks for a weight by name, so nothing falls back to a
// system face.
export const FONTS = {
  regular: 'Cairo-Regular',
  medium: 'Cairo-Medium',
  semi: 'Cairo-SemiBold',
  bold: 'Cairo-Bold',
};

// Fuwwah centre, verified against OpenStreetMap (Nominatim, town "فوه").
export const FUWWAH = { lat: 31.2049412, lng: 30.5487811 };

export const DEFAULT_ZOOM = 14;

// Delivery fee by area zone. Zone 1 is the town centre.
export const DELIVERY_FEES = { 1: 8, 2: 12, 3: 18 };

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

export const RIDE_STATUS_LABEL = {
  requested: 'بندور على كابتن',
  accepted: 'الكابتن جاي',
  arriving: 'الكابتن وصل',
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

export const phoneToEmail = (phone) => `${phone}@minbaity.app`;
