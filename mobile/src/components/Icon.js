// One icon set for the whole app: Lucide, the set he picked from the sample
// sheet. Same family in the orders app and the admin (lucide-react), so the
// three surfaces cannot grow three drawing styles.
//
// The screens were written against the old Ionicons names. Rather than sweep
// every call site, the old names are mapped here once; a screen asks for a
// name, this file decides which Lucide glyph draws it. Stroke width follows the
// size: thinner at 24 and up, a touch heavier at 14-16 so small icons stay legible.
//
// Icon sizes come from the tokens (ICON.xs 12, sm 16, md 20, lg 24, xl 32).

import { COLORS, ICON } from '../lib/constants';

import {
  ArrowLeft,
  Bell,
  Bike,
  Briefcase,
  Building2,
  Calculator,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Coffee,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleX,
  Clock,
  CreditCard,
  FileText,
  Beef,
  ChefHat,
  Cookie,
  CupSoda,
  Drumstick,
  Egg,
  Flame,
  FlaskConical,
  Globe,
  Hammer,
  Heart,
  Home,
  Info,
  LifeBuoy,
  Locate,
  LogOut,
  Map,
  MapPin,
  Megaphone,
  Menu,
  MessagesSquare,
  Navigation,
  Package,
  Pencil,
  PersonStanding,
  Phone,
  Plus,
  Receipt,
  School,
  Search,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBasket,
  ShoppingCart,
  Snowflake,
  Star,
  Store,
  Tag,
  Trash2,
  TriangleAlert,
  User,
  UserMinus,
  Soup,
  UtensilsCrossed,
  Wrench,
  Zap,
} from 'lucide-react-native';

// Old name -> Lucide component. Keep this the only place a name is decided.
const MAP = {
  search: Search,
  add: Plus,
  remove: Pencil,
  close: CircleX,

  'chevron-back': ChevronLeft,
  'chevron-forward': ChevronRight,
  'chevron-down': ChevronDown,
  // The rides screens point the way into a screen with this one. In an RTL app
  // "onward" is to the left, which is what ArrowLeft draws.
  'arrow-back': ArrowLeft,

  'bell': Bell,
  'bell-outline': Bell,
  'notifications-outline': Bell,
  'megaphone': Megaphone,

  home: Home,
  'home-outline': Home,
  receipt: Receipt,
  'receipt-outline': Receipt,
  person: User,
  'person-outline': User,
  'people-outline': PersonStanding,
  account: User,

  'cart-outline': ShoppingCart,
  'basket-outline': ShoppingBasket,
  'storefront-outline': Store,
  'fast-food-outline': UtensilsCrossed,
  'restaurant-outline': UtensilsCrossed,
  'cafe-outline': Coffee,

  'construct-outline': Wrench,

  // Favourites and the drawer
  heart: Heart,
  'heart-outline': Heart,
  menu: Menu,
  'menu-outline': Menu,
  send: Send,
  'send-outline': Send,
  'chat-outline': MessagesSquare,
  'chatbubbles-outline': MessagesSquare,
  'chatbubble-outline': MessagesSquare,
  'log-out-outline': LogOut,
  'headset-outline': LifeBuoy,
  // The support link on a running ride asks for this one; without it the row
  // drew a bare circle.
  'help-circle-outline': LifeBuoy,
  'build-outline': Wrench,
  'hammer-outline': Hammer,
  'settings-outline': Settings,
  'snow-outline': Snowflake,
  'flask-outline': FlaskConical,
  'calculator-outline': Calculator,
  'globe-outline': Globe,
  'school-outline': School,
  'book-outline': FileText,
  'text-outline': FileText,

  // Rides
  flash: Zap,
  'flash-outline': Zap,
  'car-outline': Car,
  'car-sport': Car,
  'car-sport-outline': Car,
  'bicycle': Bike,
  'bicycle-outline': Bike,
  'navigate': Navigation,
  'navigate-outline': Navigation,
  'viewport': Map,
  'map-outline': Map,
  locate: Locate,
  'locate-outline': Locate,
  location: MapPin,
  'location-outline': MapPin,
  'location-sharp': MapPin,
  ellipse: Circle,

  'pricetag': Tag,
  'pricetag-outline': Tag,
  'flame': Flame,
  'flame-outline': Flame,
  // One glyph per kind of food: a grill, a chicken, a breakfast plate, a bowl,
  // a sweet and a drink. Before this, three categories all drew the crossed
  // knife and fork, which read as the same category three times.
  beef: Beef,
  drumstick: Drumstick,
  egg: Egg,
  soup: Soup,
  cookie: Cookie,
  'cup-soda': CupSoda,
  'chef-hat': ChefHat,
  'star': Star,
  'star-outline': Star,
  // The best-driver badge on the captain card.
  ribbon: Star,
  'checkmark': Check,
  'checkmark-circle': CheckCircle2,
  'close-circle-outline': CircleX,
  'information-circle-outline': Info,
  'shield-checkmark': ShieldCheck,
  'shield-checkmark-outline': ShieldCheck,
  'warning-outline': TriangleAlert,
  'alert-outline': TriangleAlert,
  'person-remove-outline': UserMinus,
  'trash-outline': Trash2,
  'camera-outline': Camera,
  'cash-outline': CreditCard,
  'call': Phone,
  'phone-portrait-outline': Phone,
  'document-text-outline': FileText,
  'time-outline': Clock,
  // The arrival estimate on a ride, and the time a request was made.
  clock: Clock,
  'cube-outline': Package,
  'briefcase-outline': Briefcase,
  'business-outline': Building2,
  'shirt-outline': Package,
  'share-social-outline': Share2,
};

export const CATEGORY_ICONS = {
  cart: 'cart-outline',
  shirt: 'shirt-outline',
  phone: 'phone-portrait-outline',
  home: 'home-outline',
  flame: 'flame-outline',
  bowl: 'restaurant-outline',
  pot: 'restaurant-outline',
  cup: 'cafe-outline',
  wrench: 'build-outline',
  bolt: 'flash-outline',
  hammer: 'hammer-outline',
  gear: 'settings-outline',
  snow: 'snow-outline',
  brush: 'hammer-outline',
  sum: 'calculator-outline',
  book: 'book-outline',
  abc: 'text-outline',
  flask: 'flask-outline',
  globe: 'globe-outline',
};

export const TYPE_ICONS = {
  restaurant: 'restaurant-outline',
  shop: 'cart-outline',
  craftsman: 'construct-outline',
  teacher: 'school-outline',
  driver: 'car-outline',
};

export function categoryIcon(slug) {
  return CATEGORY_ICONS[slug] || 'pricetag-outline';
}

export function typeIcon(type) {
  return TYPE_ICONS[type] || 'cube-outline';
}

// Lucide is a stroke set: 1.9 at the sizes we use, lighter at 24 and above so a
// large icon does not read as a heavy blob.
function strokeFor(size) {
  if (size >= 28) return 1.6;
  if (size >= 24) return 1.75;
  if (size >= 18) return 1.9;
  return 2;
}

// A dot is the one glyph that has to be solid: an outlined circle at 9px reads
// as a ring, not as the pickup point on a trip.
const SOLID = new Set(['ellipse', 'star']);

export default function Icon({ name, size = ICON.md, color = COLORS.textMuted, style, strokeWidth }) {
  const Glyph = MAP[name] || Circle;
  return (
    <Glyph
      size={size}
      color={color}
      fill={SOLID.has(name) ? color : 'none'}
      strokeWidth={strokeWidth ?? strokeFor(size)}
      style={style}
    />
  );
}
