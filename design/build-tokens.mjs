// One source, one consumer here: the rides app. Run `node design/build-tokens.mjs`
// after editing tokens.json and it rewrites the React Native token module, so no
// screen can hold a colour or a size that the design system does not have.
//
// The same tokens.json is the source the orders app and the admin panel use, so
// the three surfaces cannot drift apart.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const tokens = JSON.parse(readFileSync(new URL('./tokens.json', import.meta.url), 'utf8'));
const { color, font, type, space, radius, elevation, icon, button } = tokens;

// --- React Native ---------------------------------------------------------
const rnLines = [];
rnLines.push('// GENERATED from design/tokens.json by design/build-tokens.mjs. Do not edit by hand.');
rnLines.push('');
rnLines.push(`export const COLORS = ${JSON.stringify(color, null, 2)};`);
rnLines.push('');
rnLines.push(`export const FONTS = ${JSON.stringify(font.rnNames, null, 2)};`);
rnLines.push('');
rnLines.push('export const TYPE = {');
for (const [name, value] of Object.entries(type)) {
  rnLines.push(
    `  ${name}: { fontFamily: FONTS[${JSON.stringify(value.weight)}], fontSize: ${value.size}, lineHeight: ${value.lineHeight}, letterSpacing: ${value.letterSpacing} },`,
  );
}
rnLines.push('};');
rnLines.push('');
rnLines.push(`export const SPACE = ${JSON.stringify(space, null, 2)};`);
rnLines.push('');
rnLines.push(`export const RADIUS = ${JSON.stringify(radius, null, 2)};`);
rnLines.push('');
rnLines.push(`export const ELEVATION = ${JSON.stringify(elevation, null, 2)};`);
rnLines.push('');
rnLines.push(`export const ICON = ${JSON.stringify(icon, null, 2)};`);
rnLines.push('');
rnLines.push(`export const BUTTON = ${JSON.stringify(button, null, 2)};`);
rnLines.push('');
rnLines.push('// The names the screens were written against, kept so a rename here never');
rnLines.push('// needs a sweep through every file.');
rnLines.push('export const ALIASES = {');
rnLines.push('  bg: COLORS.background,');
rnLines.push('  card: COLORS.surface,');
rnLines.push('  raised: COLORS.surfaceRaised,');
rnLines.push('  ink: COLORS.text,');
rnLines.push('  muted: COLORS.textMuted,');
rnLines.push('  faint: COLORS.textFaint,');
rnLines.push('  line: COLORS.border,');
rnLines.push('  accentHex: COLORS.accent,');
rnLines.push('};');
rnLines.push('');
writeFileSync(new URL('../mobile/src/lib/tokens.js', import.meta.url), `${rnLines.join('\n')}`);

// --- Admin (CSS custom properties), when the panel lives beside the app ----
const adminPath = new URL('../admin/app/tokens.css', import.meta.url);
if (existsSync(new URL('../admin/app/', import.meta.url))) {
  const css = [];
  css.push('/* GENERATED from design/tokens.json by design/build-tokens.mjs. Do not edit by hand. */');
  css.push(':root {');
  for (const [name, value] of Object.entries(color)) {
    css.push(`  --flash-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${value};`);
  }
  for (const [name, value] of Object.entries(space)) css.push(`  --flash-space-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(radius)) css.push(`  --flash-radius-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(icon)) css.push(`  --flash-icon-${name}: ${value}px;`);
  for (const [name, value] of Object.entries(button)) {
    css.push(`  --flash-button-${name}-height: ${value.height}px;`);
    css.push(`  --flash-button-${name}-radius: ${value.radius}px;`);
    css.push(`  --flash-button-${name}-padding-x: ${value.paddingX}px;`);
  }
  css.push('  --flash-font-family: "Rubik", system-ui, sans-serif;');
  for (const [name, value] of Object.entries(type)) {
    const weight = { regular: 400, medium: 500, semi: 600, bold: 700, extra: 800 }[value.weight];
    css.push(`  --flash-type-${name}-size: ${value.size}px;`);
    css.push(`  --flash-type-${name}-line: ${value.lineHeight}px;`);
    css.push(`  --flash-type-${name}-weight: ${weight};`);
  }
  css.push('}');
  css.push('');
  for (const [name, value] of Object.entries(elevation)) {
    const { shadowColor, shadowOpacity, shadowRadius, shadowOffset } = value;
    const alpha = Math.round(shadowOpacity * 255).toString(16).padStart(2, '0');
    css.push(`--flash-${name}: 0 ${shadowOffset.height}px ${shadowRadius}px ${shadowColor}${alpha};`);
  }
  css.push('');
  for (const [name, file] of Object.entries(font.files)) {
    const weight = { regular: 400, medium: 500, semi: 600, bold: 700, extra: 800 }[name];
    css.push('@font-face {');
    css.push('  font-family: "Rubik";');
    css.push(`  font-weight: ${weight};`);
    css.push('  font-style: normal;');
    css.push(`  src: url("/fonts/${file}") format("truetype");`);
    css.push('  font-display: swap;');
    css.push('}');
  }
  writeFileSync(adminPath, `${css.join('\n')}\n`);
  console.log('wrote mobile/src/lib/tokens.js and admin/app/tokens.css');
} else {
  console.log('wrote mobile/src/lib/tokens.js (no admin/ beside this app, so no CSS output)');
}
console.log(`colours: ${Object.keys(color).length}, type steps: ${Object.keys(type).length}`);
