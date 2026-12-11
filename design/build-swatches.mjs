// Renders design/swatches.html from design/tokens.json, so the swatch page can
// never show a colour the code does not have. Open it in a browser, or render
// it to a PNG with headless Chrome.

import { readFileSync, writeFileSync } from 'node:fs';

const tokens = JSON.parse(readFileSync(new URL('./tokens.json', import.meta.url), 'utf8'));
const { color, type, space, radius, elevation, icon, button, font } = tokens;

const weightOf = { regular: 400, medium: 500, semi: 600, bold: 700, extra: 800 };

const colorCards = Object.entries(color)
  .map(
    ([name, value]) => `
      <div class="swatch">
        <div class="chip" style="background:${value}"></div>
        <div class="swatchText">
          <span class="swatchName">${name}</span>
          <span class="swatchHex" dir="ltr">${value}</span>
        </div>
      </div>`,
  )
  .join('');

const typeRows = Object.entries(type)
  .map(
    ([name, value]) => `
      <div class="typeRow">
        <span class="typeLabel">${name} · ${value.size}/${value.lineHeight} · ${value.weight}</span>
        <span style="font-family:Rubik;font-weight:${weightOf[value.weight]};font-size:${value.size}px;line-height:${value.lineHeight}px">
          فلاش — مشوار في فوه في لمح البصر · 1234
        </span>
      </div>`,
  )
  .join('');

const spaceRows = Object.entries(space)
  .map(([name, value]) => `<div class="spaceRow"><span>${name} · ${value}</span><div class="spaceBar" style="width:${value * 6}px"></div></div>`)
  .join('');

const radiusRows = Object.entries(radius)
  .filter(([name]) => name !== 'pill')
  .map(([name, value]) => `<div class="radiusBox" style="border-radius:${value}px">${name} · ${value}</div>`)
  .join('');

const elevationRows = Object.entries(elevation)
  .map(([name, value]) => {
    const shadow = `0 ${value.shadowOffset.height}px ${value.shadowRadius}px rgba(0,0,0,${value.shadowOpacity})`;
    return `<div class="elevBox" style="box-shadow:${shadow}">${name}</div>`;
  })
  .join('');

const buttonRows = Object.entries(button)
  .map(
    ([name, value]) => `<div class="btn" style="height:${value.height}px;border-radius:${value.radius}px;padding:0 ${value.paddingX}px">
        ${name} · ${value.height}px
      </div>`,
  )
  .join('');

const iconRows = Object.entries(icon)
  .map(([name, value]) => `<div class="iconBox"><div class="iconDot" style="width:${value}px;height:${value}px"></div><span>${name} · ${value}</span></div>`)
  .join('');

const faces = Object.entries(font.files)
  .map(([name, file]) => `@font-face{font-family:Rubik;font-weight:${weightOf[name]};src:url("../mobile/assets/fonts/${file}") format("truetype");}`)
  .join('\n');

const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>Flash design tokens</title>
<style>
${faces}
*{box-sizing:border-box;margin:0;padding:0}
body{background:${color.background};color:${color.text};font-family:Rubik,system-ui,sans-serif;padding:40px;line-height:1.5}
h1{font-size:28px;font-weight:700;margin-bottom:4px}
h2{font-size:18px;font-weight:600;margin:36px 0 14px;color:${color.accent}}
p.lead{color:${color.textMuted};font-size:14px;margin-bottom:8px}
.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}
.swatch{background:${color.surface};border:1px solid ${color.border};border-radius:${radius.md}px;overflow:hidden}
.chip{height:56px;border-bottom:1px solid ${color.border}}
.swatchText{display:flex;flex-direction:column;padding:8px 10px;gap:2px}
.swatchName{font-size:12px;font-weight:600}
.swatchHex{font-size:11px;color:${color.textMuted};font-family:ui-monospace,monospace}
.typeRow{display:flex;flex-direction:column;gap:6px;background:${color.surface};border:1px solid ${color.border};border-radius:${radius.md}px;padding:14px 16px;margin-bottom:10px}
.typeLabel{font-size:11px;color:${color.textMuted};font-family:ui-monospace,monospace;direction:ltr;text-align:left}
.spaceRow{display:flex;align-items:center;gap:14px;margin-bottom:8px;font-size:12px;color:${color.textMuted}}
.spaceBar{height:12px;border-radius:4px;background:${color.accent}}
.radiusRow,.elevRow,.btnRow,.iconRow{display:flex;gap:14px;flex-wrap:wrap}
.radiusBox{width:120px;height:76px;background:${color.surface};border:1px solid ${color.border};display:flex;align-items:center;justify-content:center;font-size:12px;color:${color.textMuted}}
.elevBox{width:120px;height:76px;background:${color.surfaceRaised};border-radius:${radius.md}px;display:flex;align-items:center;justify-content:center;font-size:12px;color:${color.textMuted}}
.btn{background:${color.primary};color:${color.onPrimary};display:flex;align-items:center;font-size:15px;font-weight:700}
.btn.accent{background:${color.accent};color:${color.onAccent}}
.iconBox{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:11px;color:${color.textMuted}}
.iconDot{background:${color.accent};border-radius:4px}
</style>
</head>
<body>
  <h1>نظام تصميم فلاش</h1>
  <p class="lead">مولَّد من design/tokens.json — الأحمر والبرتقالي مسحوبين من شعار فلاش (${tokens.meta.sampled.red} و ${tokens.meta.sampled.amber}). الخط: Rubik.</p>

  <h2>الألوان بأدوارها</h2>
  <div class="grid">${colorCards}</div>

  <h2>الخط ومقاساته</h2>
  ${typeRows}

  <h2>المسافات</h2>
  ${spaceRows}

  <h2>الاستدارة</h2>
  <div class="radiusRow">${radiusRows}</div>

  <h2>الظل</h2>
  <div class="elevRow">${elevationRows}</div>

  <h2>الأزرار</h2>
  <div class="btnRow">${buttonRows}</div>

  <h2>مقاسات الأيقونات</h2>
  <div class="iconRow">${iconRows}</div>
</body>
</html>
`;

writeFileSync(new URL('./swatches.html', import.meta.url), html);
console.log('wrote design/swatches.html');
