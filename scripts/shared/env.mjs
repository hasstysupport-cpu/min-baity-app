// Reads a .env file into process.env without any dependency.
// Looks for scripts/.env first, then a .env at the repo root. Existing
// environment variables always win, so `SUPABASE_URL=... node scripts/seed.mjs`
// keeps working.

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = join(here, '..', '..');

export function loadEnv() {
  const files = [join(repoRoot, 'scripts', '.env'), join(repoRoot, '.env')];
  const loaded = [];

  for (const file of files) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 1) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
    loaded.push(file);
  }

  return loaded;
}

export function requireEnv(names) {
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error('');
    console.error('ناقص إعدادات: ' + missing.join(', '));
    console.error('Missing environment variables: ' + missing.join(', '));
    console.error('');
    console.error('Copy scripts/.env.example to scripts/.env and fill it in:');
    console.error('  cp scripts/.env.example scripts/.env');
    console.error('You need the Supabase project URL and the service_role key');
    console.error('(Supabase dashboard -> Project Settings -> API).');
    console.error('');
    process.exit(1);
  }
}
