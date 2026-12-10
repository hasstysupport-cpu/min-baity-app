// Resolve a real photo for every card in the demo catalogue.
//
// Source: Wikimedia Commons. Unsplash and Pexels both need an API key for
// programmatic search (an account we are not creating), Unsplash answers a
// niche query like "koshary" with paid iStock results, and Pexels refuses
// scripted requests. Commons takes no key, allows hotlinking, and carries real
// photographs of Egyptian food and local trades.
//
// For every slot the script asks Commons for the query, keeps only bitmap files
// that are big enough for a card, prefers a result whose file name actually
// mentions the thing, then requests the chosen thumbnail to confirm it comes
// back as an image. Slots with no honest match are left out, so the app falls
// back to its icon instead of showing a wrong picture.

import { writeFileSync, readFileSync, existsSync } from 'node:fs';

import {
  CRAFTSMEN,
  DRIVERS,
  EXTRA_ITEMS,
  RESTAURANTS,
  SHOPS,
  TEACHERS,
} from './data/catalog.mjs';
import { COVER_RULES, QUERY_RULES, TYPE_COVER, queryFor } from './data/photo-queries.mjs';

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'min-baity-demo/1.0 (seed script for a Fuwwah demo app)';
const OUT = new URL('./data/photos.json', import.meta.url);

// Words that show up in Commons file names for photos of the wrong thing: a
// band that played at the restaurant, the market the shop sits in, a model or a
// painting of the object. A file named with any of these is never accepted.
const DISQUALIFY = [
  'band', 'concert', 'festival', 'musician', 'guitar', 'orchestra', 'singer',
  'camel', 'truck', 'lorry', 'toy', 'model', 'museum', 'portrait', 'statue',
  'painting', 'drawing', 'engraving', 'lithograph', 'poster', 'logo', 'diagram',
  'stamp', 'banknote', 'map of', 'night', 'protest', 'crowd', 'wedding',
  'cartoon', 'clipart', 'illustration', 'signboard', 'billboard', 'wreck',
];

const PROVIDERS = [
  ...SHOPS.map((row) => ({ ...row, type: 'shop' })),
  ...RESTAURANTS.map((row) => ({ ...row, type: 'restaurant' })),
  ...CRAFTSMEN.map((row) => ({ ...row, type: 'craftsman' })),
  ...TEACHERS.map((row) => ({ ...row, type: 'teacher' })),
  ...DRIVERS.map((row) => ({ ...row, type: 'driver' })),
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function coverQuery(provider) {
  return (
    queryFor(provider.name, COVER_RULES) ||
    queryFor(provider.category || '', COVER_RULES) ||
    queryFor(provider.subject || '', COVER_RULES) ||
    TYPE_COVER[provider.type]
  );
}

function buildSlots() {
  const slots = [];
  for (const provider of PROVIDERS) {
    slots.push({ key: `cover:${provider.name}`, query: coverQuery(provider) });
    const items = provider.items || [];
    // The seed appends extra catalogue items keyed by the provider name for
    // shops and restaurants, but by trade or subject for craftsmen and teachers.
    const extra = EXTRA_ITEMS[provider.name] || EXTRA_ITEMS[provider.category] || EXTRA_ITEMS[provider.subject] || [];
    for (const item of [...items, ...extra]) {
      const title = String(item[0]);
      slots.push({
        key: `item:${provider.name}|${title}`,
        query: queryFor(title) || queryFor(provider.category || '') || (provider.type === 'shop' ? 'grocery product' : 'food plate'),
      });
    }
  }
  // The seed dedupes repeated titles per provider, so mirror that here.
  const seen = new Set();
  return slots.filter((slot) => (seen.has(slot.key) ? false : (seen.add(slot.key), true)));
}

function tokens(query) {
  return String(query)
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 3);
}

function relevance(title, query) {
  const lower = title.toLowerCase();
  const words = tokens(query);
  if (words.length === 0) return 0;
  return words.filter((word) => lower.includes(word)).length / words.length;
}

// Commons throttles anonymous clients hard, so one request at a time with a
// gap, and a patient backoff when it answers 429 instead of giving up.
async function getJson(url, attempt = 0) {
  const response = await fetch(url, { headers: { 'User-Agent': UA } });
  if (response.status === 429 && attempt < 4) {
    const wait = 8000 * (attempt + 1);
    console.log(`    throttled, waiting ${wait / 1000}s`);
    await sleep(wait);
    return getJson(url, attempt + 1);
  }
  if (!response.ok) throw new Error(`commons ${response.status}`);
  return response.json();
}

async function searchCommons(query) {
  const url =
    `${API}?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=10` +
    `&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}` +
    '&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800';
  const data = await getJson(url);
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .map((page) => {
      const info = page.imageinfo?.[0];
      if (!info) return null;
      return {
        title: String(page.title || '').replace(/^File:/, ''),
        mime: info.mime,
        width: info.width,
        height: info.height,
        url: String(info.thumburl || info.url || '').split('?')[0],
      };
    })
    .filter(Boolean)
    .filter((row) => ['image/jpeg', 'image/png', 'image/webp'].includes(row.mime))
    .filter((row) => row.width >= 600 && row.height >= 400)
    .filter((row) => {
      const ratio = row.width / row.height;
      return ratio >= 0.65 && ratio <= 1.9;
    })
    .filter((row) => {
      const lower = row.title.toLowerCase();
      return !DISQUALIFY.some((word) => lower.includes(word));
    })
    .map((row) => ({ ...row, score: relevance(row.title, query) }))
    .filter((row) => row.score >= 0.5)
    .sort((a, b) => b.score - a.score);
}

async function verify(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': UA, Range: 'bytes=0-2047' },
  });
  const type = response.headers.get('content-type') || '';
  return {
    ok: (response.status === 200 || response.status === 206) && type.startsWith('image/'),
    status: response.status,
    type,
  };
}

function reviewRejected() {
  try {
    const review = JSON.parse(readFileSync(new URL('./data/photos-review.json', import.meta.url), 'utf8'));
    return {
      keys: new Set([...(review.rejected || []), ...(review.unsure || [])].map((row) => row.key)),
      urls: new Set(review.rejectedUrls || []),
    };
  } catch {
    return { keys: new Set(), urls: new Set() };
  }
}

// Re-request every stored URL and drop the ones that no longer answer with an
// image, so a slot that failed under load is refilled instead of shipped.
async function recheck(existing) {
  let dropped = 0;
  for (const [key, row] of Object.entries(existing.slots)) {
    const check = await verify(row.url);
    await sleep(400);
    if (!check.ok) {
      delete existing.slots[key];
      dropped += 1;
      console.log(`  dropped ${key} (${check.status} ${check.type})`);
    }
  }
  writeFileSync(OUT, `${JSON.stringify(existing, null, 2)}\n`);
  console.log(`recheck: ${dropped} dropped`);
}

async function main() {
  const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { slots: {} };

  if (process.argv.includes('--recheck')) {
    await recheck(existing);
    return;
  }

  const rejected = reviewRejected();
  // A slot the eye rejected is cleared, and its photo is remembered so the same
  // search result is never picked again: re-running the query returns it.
  for (const [key, row] of Object.entries(existing.slots)) {
    if (rejected.keys.has(key) || rejected.urls.has(row.url)) delete existing.slots[key];
  }
  const slots = buildSlots();
  const usedUrls = new Set(Object.values(existing.slots).map((row) => row.url));
  const byQuery = new Map();
  let resolved = 0;
  let weak = 0;
  const missing = [];

  console.log(`${slots.length} slots, ${existing.slots && Object.keys(existing.slots).length} already resolved`);

  for (const slot of slots) {
    if (existing.slots[slot.key]) continue;

    let candidates = byQuery.get(slot.query);
    if (!candidates) {
      candidates = await searchCommons(slot.query);
      byQuery.set(slot.query, candidates);
      await sleep(1300);
    }

    const pick = candidates.find((row) => !usedUrls.has(row.url) && !rejected.urls.has(row.url)) || null;
    if (!pick || pick.score === 0) {
      missing.push(slot);
      continue;
    }

    const check = await verify(pick.url);
    await sleep(300);
    if (!check.ok) {
      missing.push({ ...slot, reason: `verify ${check.status} ${check.type}` });
      continue;
    }

    existing.slots[slot.key] = {
      url: pick.url,
      query: slot.query,
      title: pick.title,
      width: pick.width,
      height: pick.height,
      score: pick.score,
    };
    usedUrls.add(pick.url);
    resolved += 1;
    if (pick.score < 1) weak += 1;
    if (resolved % 10 === 0) {
      writeFileSync(OUT, `${JSON.stringify(existing, null, 2)}\n`);
      console.log(`  ${resolved} resolved, ${missing.length} without a match`);
    }
  }

  writeFileSync(OUT, `${JSON.stringify(existing, null, 2)}\n`);
  const total = Object.keys(existing.slots).length;
  console.log('');
  console.log(`resolved ${total} of ${slots.length} slots (${weak} partial name matches this run)`);
  if (missing.length > 0) {
    console.log(`${missing.length} slots have no honest photo and will use the icon fallback:`);
    for (const slot of missing.slice(0, 40)) console.log(`  ${slot.key} -> "${slot.query}"`);
  }
}

main().catch((error) => {
  console.error('photo resolve failed:', error.message);
  process.exit(1);
});
