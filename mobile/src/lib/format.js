import { CURRENCY } from './constants';

export function money(value) {
  const number = Number(value || 0);
  const rounded = Math.round(number * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `${text} ${CURRENCY}`;
}

// Folds the Arabic spelling variants people actually type: hamza forms, ta
// marbuta, alef maqsura, tatweel and diacritics. Used by the area picker and
// the search fields so "ابو دراز" finds "أبو دراز".
export function normalizeArabic(input) {
  if (!input) return '';
  return String(input)
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function matchesArabic(haystack, needle) {
  const query = normalizeArabic(needle);
  if (!query) return true;
  return normalizeArabic(haystack).includes(query);
}

const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function pad(value) {
  return String(value).padStart(2, '0');
}

export function formatTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return `${date.getDate()} ${AR_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatDateTime(iso) {
  if (!iso) return '';
  return `${formatDate(iso)} — ${formatTime(iso)}`;
}

export function minutesAgo(iso) {
  if (!iso) return '';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'دلوقتي';
  if (minutes < 60) return `من ${minutes} دقيقة`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `من ${hours} ساعة`;
  return `من ${Math.round(hours / 24)} يوم`;
}

export function haversineKm(a, b) {
  if (!a || !b) return null;
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function shortId(id) {
  return typeof id === 'string' ? id.slice(0, 8) : '';
}
