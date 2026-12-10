// Design tokens for the app.
//
// The scale is the one the delivery apps people already use settle on, which is
// why it feels familiar: a 4-based spacing ramp, a small type scale where the
// section title is the loudest thing on a screen, photo-forward cards with a
// 16:9 image and a 16 radius, and one accent colour reserved for actions only.
// Uber Eats, Talabat and Careem all hold to the same shape.

import { Platform } from 'react-native';

import { FONTS } from './constants';

export const TYPE = {
  display: { fontFamily: FONTS.bold, fontSize: 26, lineHeight: 34 },
  section: { fontFamily: FONTS.bold, fontSize: 19, lineHeight: 26 },
  title: { fontFamily: FONTS.semi, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21 },
  meta: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 17 },
  caption: { fontFamily: FONTS.regular, fontSize: 11, lineHeight: 15 },
  price: { fontFamily: FONTS.bold, fontSize: 15, lineHeight: 20 },
  button: { fontFamily: FONTS.semi, fontSize: 15, lineHeight: 20 },
};

export const RADII = { xs: 8, sm: 12, md: 16, lg: 20, pill: 999 };

export const GAP = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };

// One soft shadow for cards that float above the page (the cart bar, the map
// card), and nothing for cards that sit in the flow. Mixing the two is what
// makes an app look hand-made.
export const ELEV = Platform.select({
  android: { elevation: 3 },
  default: { shadowColor: '#1F2328', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
});

export const ELEV_HIGH = Platform.select({
  android: { elevation: 8 },
  default: { shadowColor: '#1F2328', shadowOpacity: 0.14, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
});

// Card image ratios: 16:9 for a wide card, 4:3 for a square-ish one.
export const HERO_CARD = { width: 258, imageRatio: 16 / 9 };
