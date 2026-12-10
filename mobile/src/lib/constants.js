// The one place the app name lives. Change it here and it changes everywhere.
export const APP = {
  name_ar: 'من بيتي',
  name_en: 'Min Beity',
  slug: 'min-baity',
  tagline_ar: 'كل حاجة في فوه، من البيت للبيت',
};

export const CURRENCY = 'ج';

export const COLORS = {
  bg: '#FBF8F4',
  card: '#FFFFFF',
  ink: '#1F2328',
  muted: '#6B7280',
  faint: '#9CA3AF',
  line: '#EDE7DF',
  accent: '#0F766E',
  accentSoft: '#E4F1EF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  warn: '#B45309',
  warnSoft: '#FDF3E7',
  ok: '#067647',
  okSoft: '#E7F5EC',
  // The second half of his logo: the amber that carries every action button in
  // the approved screens.
  orange: '#F7941D',
  orangeDeep: '#E07C0B',
  orangeSoft: '#FDF0DC',
  tealDeep: '#0B4F4A',
  tealSoft: '#E6F4F1',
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
  { key: 'food', label: 'أكل', icon: 'fast-food-outline', href: '/search?type=restaurant' },
  { key: 'shop', label: 'محلات', icon: 'cart-outline', href: '/search?type=shop' },
  { key: 'craft', label: 'حرفيين', icon: 'construct-outline', href: '/services?type=craftsman' },
  { key: 'teacher', label: 'مدرسين', icon: 'school-outline', href: '/services?type=teacher' },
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
