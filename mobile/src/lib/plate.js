// One plate, one spelling.
//
// A driver may type «٤٨٢١ د ف» on an Arabic keyboard or «4821 د ف» on a Latin
// one, and both are the same plate. The field keeps whatever letters he types,
// turns either digit form into the Western one, and the app stores and shows
// that one form on every screen: the review, his account card, and the page a
// rider opens. Nothing a plate can carry is dropped silently; only the spacing
// and the digit form are settled here.
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_INDIC = '۰۱۲۳۴۵۶۷۸۹';
const WESTERN = '0123456789';

export const PLATE_MAX = 12;

export function toWesternDigits(value) {
  let out = '';
  for (const ch of String(value || '')) {
    const arabic = ARABIC_INDIC.indexOf(ch);
    const extended = EXTENDED_INDIC.indexOf(ch);
    if (arabic >= 0) out += WESTERN[arabic];
    else if (extended >= 0) out += WESTERN[extended];
    else out += ch;
  }
  return out;
}

// What the field holds while he types: digits in one form, single spaces, and
// every letter he wrote kept as it is.
export function normalizePlate(value) {
  const western = toWesternDigits(value).replace(/[\u0000-\u001F\u007F]/g, '');
  return western.replace(/\s+/g, ' ').slice(0, PLATE_MAX);
}

// What the screen shows. An old row may still carry Arabic digits, so the same
// rule runs on the way out and the plate reads the same everywhere.
export function displayPlate(value) {
  const clean = normalizePlate(value).trim();
  return clean;
}

export function plateIsUsable(value) {
  const clean = displayPlate(value);
  // At least three characters and at least one digit: a plate with no number on
  // it is not a plate.
  return clean.length >= 3 && /[0-9]/.test(clean);
}
