// One icon set for the whole app: Ionicons, which ships inside
// @expo/vector-icons with its font files bundled, so nothing is fetched at
// runtime and the icons look the same offline.
//
// The database stores a slug per category (cart, flame, wrench...). Those slugs
// are mapped here once, so the catalogue can change without touching the app.

import { Ionicons } from '@expo/vector-icons';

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
  brush: 'brush-outline',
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

export default function Icon({ name, size = 18, color = '#6b7280', style }) {
  return <Ionicons name={name} size={size} color={color} style={style} />;
}
