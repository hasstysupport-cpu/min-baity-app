// نسخة الأماكن على الجهاز، علشان البحث والعرض يشتغلوا من غير نت.
//
// SQLite (expo-sqlite) مش AsyncStorage: البحث المحلي استعلام، مش تحميل كل
// الأماكن في الذاكرة ولف عليها. الأعمدة المطبَّعة (name_norm…) بتتكتب وقت
// التخزين، علشان البحث المحلي يطابق بحث السيرفر بنفس قواعد التطبيع.

import * as SQLite from 'expo-sqlite';

import { normalizeArabic } from './places';

const DB_NAME = 'flash-places.db';
const SYNC_KEY = 'places_synced_at';

let handle = null;

async function db() {
  if (handle) return handle;
  const opened = await SQLite.openDatabaseAsync(DB_NAME);
  await opened.execAsync(`
    create table if not exists places (
      id text primary key not null,
      name text,
      name_ar text,
      name_en text,
      category text not null,
      lat real not null,
      lng real not null,
      source text,
      name_norm text,
      name_ar_norm text,
      name_en_norm text
    );
    create index if not exists places_category_idx on places (category);
    create index if not exists places_lat_lng_idx on places (lat, lng);
    create table if not exists meta (key text primary key not null, value text);
  `);
  handle = opened;
  return handle;
}

const rowToPlace = (row) => ({
  id: row.id,
  name: row.name,
  name_ar: row.name_ar,
  name_en: row.name_en,
  category: row.category,
  lat: row.lat,
  lng: row.lng,
  source: row.source,
  is_active: true,
});

export async function replaceCache(places) {
  const conn = await db();
  await conn.withTransactionAsync(async () => {
    await conn.execAsync('delete from places;');
    const statement = await conn.prepareAsync(
      `insert or replace into places (id, name, name_ar, name_en, category, lat, lng, source, name_norm, name_ar_norm, name_en_norm)
       values ($id, $name, $name_ar, $name_en, $category, $lat, $lng, $source, $name_norm, $name_ar_norm, $name_en_norm)`,
    );
    try {
      for (const place of places) {
        await statement.executeAsync({
          $id: String(place.id),
          $name: place.name || null,
          $name_ar: place.name_ar || null,
          $name_en: place.name_en || null,
          $category: place.category || 'other',
          $lat: Number(place.lat),
          $lng: Number(place.lng),
          $source: place.source || 'osm',
          $name_norm: normalizeArabic(place.name),
          $name_ar_norm: normalizeArabic(place.name_ar),
          $name_en_norm: normalizeArabic(place.name_en),
        });
      }
    } finally {
      await statement.finalizeAsync();
    }
    await conn.runAsync('insert or replace into meta (key, value) values (?, ?)', [
      SYNC_KEY,
      String(Date.now()),
    ]);
  });
  return places.length;
}

export async function cacheCount() {
  const conn = await db();
  const row = await conn.getFirstAsync('select count(*) as n from places');
  return row?.n || 0;
}

export async function lastSyncedAt() {
  const conn = await db();
  const row = await conn.getFirstAsync('select value from meta where key = ?', [SYNC_KEY]);
  return row?.value ? Number(row.value) : null;
}

export async function searchCache({ q = '', category = null, limit = 25 } = {}) {
  const conn = await db();
  const needle = normalizeArabic(q);
  const like = `%${needle}%`;
  const prefix = `${needle}%`;
  const rows = await conn.getAllAsync(
    `select * from places
     where ($category is null or category = $category)
       and ($needle = '' or name_norm like $like or name_ar_norm like $like or name_en_norm like $like)
     order by
       case
         when $needle = '' then 3
         when name_ar_norm = $needle then 0
         when name_ar_norm like $prefix then 1
         when name_norm like $prefix then 2
         else 3
       end,
       length(coalesce(name_ar, name, '')),
       name_ar
     limit $limit`,
    {
      $category: category || null,
      $needle: needle,
      $like: like,
      $prefix: prefix,
      $limit: limit,
    },
  );
  return rows.map(rowToPlace);
}

export async function cacheInBox(box, { category = null, limit = 400 } = {}) {
  if (!box) return [];
  const conn = await db();
  const rows = await conn.getAllAsync(
    `select * from places
     where lat >= $south and lat <= $north and lng >= $west and lng <= $east
       and ($category is null or category = $category)
     order by name_ar
     limit $limit`,
    {
      $south: box.south,
      $north: box.north,
      $west: box.west,
      $east: box.east,
      $category: category || null,
      $limit: limit,
    },
  );
  return rows.map(rowToPlace);
}

export async function clearCache() {
  const conn = await db();
  await conn.execAsync('delete from places; delete from meta;');
}
