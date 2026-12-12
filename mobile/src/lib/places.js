// أماكن فوه: القراءة من Supabase، وتطبيع الحروف العربية، والمسافات.
//
// الجدول places بيتغذّى من OpenStreetMap بسكريبت scripts/seed-places.ts أو من
// لوحة الإدارة، وكل حاجة هنا قراءة. مفيش أي استدعاء لجوجل: لا Maps ولا Places،
// والخرايط من OpenFreeMap وOSM.

import { supabase } from './supabase';

export const PLACES_TABLE = 'places';

export const PLACE_COLUMNS =
  'id, osm_type, osm_id, name, name_ar, name_en, category, lat, lng, source, is_active';

// الفئات التسعة اللي الجدول بيقبلها (check constraint في الـ migration).
// اللون والحرف بيظهروا على الخريطة: نقطة بلون الفئة وجواها حرفها، والحرف ده هو
// اللي بيفرّق الفئات على الخريطة من غير ما نحمّل صور لكل فئة.
export const PLACE_CATEGORIES = [
  { key: 'food', label: 'أكل', color: '#F97316', glyph: 'أ', icon: 'restaurant-outline' },
  { key: 'health', label: 'صحة', color: '#22C55E', glyph: 'ص', icon: 'medkit-outline' },
  { key: 'education', label: 'تعليم', color: '#3B82F6', glyph: 'ت', icon: 'school-outline' },
  { key: 'worship', label: 'عبادة', color: '#A855F7', glyph: 'ع', icon: 'moon-outline' },
  { key: 'shopping', label: 'تسوق', color: '#EAB308', glyph: 'س', icon: 'cart-outline' },
  { key: 'services', label: 'خدمات', color: '#14B8A6', glyph: 'خ', icon: 'business-outline' },
  { key: 'transport', label: 'مواصلات', color: '#64748B', glyph: 'م', icon: 'bus-outline' },
  { key: 'leisure', label: 'ترفيه', color: '#EC4899', glyph: 'ر', icon: 'leaf-outline' },
  { key: 'other', label: 'أخرى', color: '#94A3B8', glyph: '•', icon: 'location-outline' },
];

const CATEGORY_BY_KEY = Object.fromEntries(PLACE_CATEGORIES.map((row) => [row.key, row]));

export function categoryOf(key) {
  return CATEGORY_BY_KEY[key] || CATEGORY_BY_KEY.other;
}

export function placeName(place) {
  return place?.name_ar || place?.name || place?.name_en || 'مكان على الخريطة';
}

export function placeSubtitle(place) {
  const other = place?.name_en && place.name_en !== placeName(place) ? place.name_en : place?.name;
  const label = categoryOf(place?.category).label;
  return other && other !== placeName(place) ? `${label} · ${other}` : label;
}

// نفس تطبيع دالة arabic_normalize في supabase/migrations/2026-12-12-places.sql:
// أ إ آ ٱ ← ا، ى ← ي، ة ← ه، وشيل التشكيل والتطويل. لازم يفضلوا متطابقين،
// علشان البحث المحلي (أوفلاين) يرجع نفس نتيجة البحث على السيرفر.
export function normalizeArabic(value) {
  return String(value || '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ًٌٍَُِّْٰـ]/g, '')
    .toLowerCase();
}

export function distanceKm(from, to) {
  if (!from?.lat || !from?.lng || !to?.lat || !to?.lng) return null;
  const R = 6371;
  const dLat = ((to.lat - from.lat) * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function formatDistance(km) {
  if (km === null || km === undefined) return '';
  if (km < 1) return `${Math.round(km * 1000)} متر`;
  return `${km.toFixed(1)} كم`;
}

// البحث على السيرفر: دالة search_places بتبحث في name وname_ar وname_en بعد
// التطبيع، وبتاخد فئة اختيارية.
export async function searchPlaces({ q = '', category = null, limit = 25 } = {}) {
  const { data, error } = await supabase.rpc('search_places', {
    q: q || null,
    cat: category || null,
    lim: limit,
  });
  if (error) throw new Error(error.message);
  return data || [];
}

// الأماكن اللي جوه اللي المستخدم شايفه على الشاشة، مش المدينة كلها في طلب واحد.
export async function fetchPlacesInBox(box, { category = null, limit = 400 } = {}) {
  if (!box) return [];
  let query = supabase
    .from(PLACES_TABLE)
    .select(PLACE_COLUMNS)
    .eq('is_active', true)
    .gte('lat', box.south)
    .lte('lat', box.north)
    .gte('lng', box.west)
    .lte('lng', box.east)
    .order('name_ar', { ascending: true })
    .limit(limit);

  if (category) query = query.eq('category', category);

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

// نسخة كاملة للأوفلاين: بتتصفح بصفحات، لأن PostgREST بيرجّع 1000 صف في الطلب.
export async function fetchAllPlaces({ pageSize = 1000, onProgress } = {}) {
  const rows = [];
  for (let from = 0; from < 20000; from += pageSize) {
    const { data, error } = await supabase
      .from(PLACES_TABLE)
      .select(PLACE_COLUMNS)
      .eq('is_active', true)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = data || [];
    rows.push(...page);
    onProgress?.(rows.length);
    if (page.length < pageSize) break;
  }
  return rows;
}
