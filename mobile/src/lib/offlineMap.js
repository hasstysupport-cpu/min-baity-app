// تحميل خريطة فوه على الجهاز، علشان تفتح من غير نت.
//
// التحميل بيمشي بـ OfflineManager من MapLibre Native: بياخد نمط الخريطة (style)
// ومربع حوالين المدينة ومدى التكبير، وبيحمّل الـ tiles مرة واحدة ويخزنها على
// الجهاز. الشاشة بتقرأ الحالة من هنا، والحالة محفوظة في AsyncStorage علشان تفضل
// موجودة بعد ما التطبيق يتقفل.
//
// شروط الاستخدام: OpenFreeMap خدمة مجانية لخرايط OSM، والتخزين الأوفلاين مسموح
// في حدودها، بس المنطقة لازم تفضل صغيرة. المربع هنا حوالي 11×10 كم حوالين فوه
// (نصف درجة عرض 0.05 ≈ 5.5 كم)، وده أقصى حاجة معقولة للمدينة وقريتها.
//
// ملاحظة مهمة: الموديول ده native، فمحتاج development build (EAS) — مش شغال
// على Expo Go. لو الموديول مش موجود في البناء، الدوال بترجع خطأ بالعربي بدل ما
// التطبيق يقع.

import AsyncStorage from '@react-native-async-storage/async-storage';

import { FUWWAH } from './constants';

export const PLACES_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

// [west, south, east, north] — مربع حوالين فوه، مش المدينة كلها ولا الدلتا.
export const FUWWAH_BOUNDS = [30.4988, 31.1549, 30.5988, 31.2549];
export const PACK_NAME = 'fuwwah';
export const MIN_ZOOM = 10;
export const MAX_ZOOM = 16;

const STORAGE_KEY = 'flash.places.offline.v1';

function lib() {
  try {
    // eslint-disable-next-line global-require
    return require('@maplibre/maplibre-react-native');
  } catch (error) {
    return null;
  }
}

export function offlineSupported() {
  return Boolean(lib()?.OfflineManager);
}

function offlineManager() {
  const manager = lib()?.OfflineManager;
  if (!manager) {
    throw new Error('تحميل الخريطة أوفلاين محتاج نسخة development build من التطبيق، مش Expo Go.');
  }
  return manager;
}

export async function readOfflineState() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function saveOfflineState(state) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // الحالة على الجهاز مش حرجة: أسوأ حاجة إن الزر يبان من غير تقدّم.
  }
  return state;
}

// الحالة الحقيقية من MapLibre نفسها، مش من الذاكرة: التطبيق ممكن يتقفل في نص
// التحميل، والمستخدم لازم يشوف اللي حصل فعلًا.
export async function syncOfflineState() {
  const manager = offlineManager();
  const packs = await manager.getPacks();
  const pack = packs.find((row) => row?.metadata?.name === PACK_NAME) || null;

  if (!pack) {
    return saveOfflineState({ status: 'absent', percentage: 0, bytes: 0, updated_at: Date.now() });
  }

  const status = await pack.status();
  return saveOfflineState({
    status: status.state,
    percentage: Math.round((status.percentage || 0) * 100) / 100,
    bytes: status.completedResourceSize || 0,
    required: status.requiredResourceCount || 0,
    completed: status.completedResourceCount || 0,
    id: pack.id,
    updated_at: Date.now(),
  });
}

// التحميل. بيرجّع الحالة النهائية، وبيبلّغ كل شوية عن التقدّم علشان الشريط
// يتحرك من غير ما الشاشة تسأل كل ثانية.
export async function downloadOfflineMap({ onProgress } = {}) {
  const manager = offlineManager();

  const existing = (await manager.getPacks()).find((row) => row?.metadata?.name === PACK_NAME);
  if (existing) {
    const status = await existing.status();
    if (status.state === 'complete') return syncOfflineState();
    await existing.resume();
    return syncOfflineState();
  }

  let lastSave = 0;
  const pack = await manager.createPack(
    {
      mapStyle: PLACES_STYLE,
      bounds: FUWWAH_BOUNDS,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      metadata: { name: PACK_NAME, city: 'فوه', center: FUWWAH },
    },
    (offlinePack, status) => {
      const percentage = Math.round((status.percentage || 0) * 100) / 100;
      onProgress?.({
        status: status.state,
        percentage,
        bytes: status.completedResourceSize || 0,
        required: status.requiredResourceCount || 0,
        completed: status.completedResourceCount || 0,
      });
      const now = Date.now();
      if (now - lastSave > 2000) {
        lastSave = now;
        saveOfflineState({
          status: status.state,
          percentage,
          bytes: status.completedResourceSize || 0,
          required: status.requiredResourceCount || 0,
          completed: status.completedResourceCount || 0,
          id: offlinePack?.id,
          updated_at: now,
        });
      }
    },
    (offlinePack, error) => {
      onProgress?.({ status: 'failed', percentage: 0, error: error?.message || 'فشل التحميل' });
    },
  );

  const status = await pack.status();
  return saveOfflineState({
    status: status.state,
    percentage: Math.round((status.percentage || 0) * 100) / 100,
    bytes: status.completedResourceSize || 0,
    required: status.requiredResourceCount || 0,
    completed: status.completedResourceCount || 0,
    id: pack.id,
    updated_at: Date.now(),
  });
}

export async function removeOfflineMap() {
  const manager = offlineManager();
  const packs = await manager.getPacks();
  for (const pack of packs) {
    if (pack?.metadata?.name === PACK_NAME) await manager.deletePack(pack.id);
  }
  return saveOfflineState({ status: 'absent', percentage: 0, bytes: 0, updated_at: Date.now() });
}

export function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} كيلوبايت`;
  return `${(value / (1024 * 1024)).toFixed(1)} ميجابايت`;
}
