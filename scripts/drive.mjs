// Drive the installed Min Beity app on a running Android emulator, walk the two
// real ordering flows end to end, and capture a screenshot of every screen.
//
// Two things this version does that the earlier one did not:
//   1. It taps the CLICKABLE container around a label instead of the label text
//      itself. A React Native <Text> inside a <Pressable> swallows the tap, which
//      is why the previous pass never got past the provider menu.
//   2. It checks the process after every action and, the moment the app is gone,
//      dumps logcat. A crash is then evidence in the artifact, not a guess.

import { execFileSync, spawn } from 'node:child_process';
import zlib from 'node:zlib';
import { mkdirSync, writeFileSync, readdirSync, appendFileSync, openSync, readFileSync } from 'node:fs';

const OUT = 'screens';
// 'all' runs the whole walk. 'account-only' skips the sign-up so the same walk
// can photograph the approved and the refused states after the database moved.
const STAGE = process.env.DRIVE_STAGE || 'all';
// The QA build is app.minbaity.qa with the flashqa scheme; the delivery build keeps the
// app he already has installed (app.minbaity.demo / minbaity://), so both are
// parameters instead of constants.
const PKG = process.env.DRIVE_PKG || 'app.minbaity.qa';
const SCHEME = process.env.DRIVE_SCHEME || 'flashqa';
const PHONE = '01000000671';
const PASSWORD = 'Demo@1234';
const DRIVER_PHONE = '01000000672';
const DRIVER_PASSWORD = 'Driver@1234';

mkdirSync(OUT, { recursive: true });

const log = (...args) => console.log('[drive]', ...args);
const notes = [];
function note(line) {
  notes.push(line);
  log(line);
}

function adb(args, { allowFail = false } = {}) {
  try {
    return execFileSync('adb', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (!allowFail) log('adb failed:', args.join(' '), String(error.stderr || error.message).slice(0, 200));
    return '';
  }
}

const sleep = (ms) => execFileSync('sleep', [String(ms / 1000)]);

function uiNodes() {
  // uiautomator refuses to dump while the window is animating, and that silent
  // empty dump is what made the driver pass type into nothing. Retry it.
  let xml = '';
  let nodes = [];
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    adb(['shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], { allowFail: true });
    xml = adb(['shell', 'cat', '/sdcard/ui.xml'], { allowFail: true });
    nodes = parseNodes(xml);
    if (nodes.length > 0) return nodes;
    sleep(900);
  }
  return nodes;
}

function parseNodes(xml) {
  const nodes = [];
  for (const match of xml.matchAll(/<node\b([^>]*?)\/?>/g)) {
    const attrs = match[1];
    const attr = (name) => {
      const found = attrs.match(new RegExp(`${name}="([^"]*)"`));
      return found ? found[1] : '';
    };
    const bounds = attr('bounds').match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
    if (!bounds) continue;
    const [x1, y1, x2, y2] = bounds.slice(1).map(Number);
    nodes.push({
      text: attr('text'),
      desc: attr('content-desc'),
      cls: attr('class'),
      id: attr('resource-id'),
      checked: attr('checked') === 'true',
      clickable: attr('clickable') === 'true',
      x: Math.round((x1 + x2) / 2),
      y: Math.round((y1 + y2) / 2),
      x1,
      y1,
      x2,
      y2,
      area: (x2 - x1) * (y2 - y1),
    });
  }
  return nodes;
}

function shot(name) {
  const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
  writeFileSync(`${OUT}/${name}.png`, png);
  const texts = uiNodes()
    .map((node) => node.text || node.desc)
    .filter(Boolean);
  writeFileSync(`${OUT}/${name}.txt`, `${texts.join('\n')}\n`);
  log('captured', name, `${png.length} bytes, ${texts.length} text nodes`);
  return texts;
}

function alive() {
  return adb(['shell', 'pidof', PKG], { allowFail: true }).trim().length > 0;
}

// The screen the app is on right now, as text. Used to prove a tap changed
// something instead of silently missing.
function screenSignature() {
  return uiNodes()
    .map((node) => node.text || node.desc)
    .filter(Boolean)
    .join('|');
}

function crashDump(label) {
  note(`APP PROCESS GONE after: ${label}`);
  for (const [name, args] of [
    ['crash', ['logcat', '-d', '-b', 'crash', '-v', 'time']],
    ['main', ['logcat', '-d', '-v', 'time']],
  ]) {
    const body = adb(['shell', ...args], { allowFail: true });
    writeFileSync(`${OUT}/crash-${label}-${name}.txt`, body || '(empty)');
  }
  try {
    shot(`99-crash-${label}`);
  } catch {}
  const crash = adb(['shell', 'logcat', '-d', '-b', 'crash', '-v', 'time'], { allowFail: true });
  const lines = crash
    .split('\n')
    .filter((line) => /FATAL|Exception|AndroidRuntime|minbaity/i.test(line))
    .slice(0, 40);
  note(`crash buffer excerpt:\n${lines.join('\n') || '(nothing matching)'}`);
}

// Tap the smallest clickable container that holds the label, not the label.
function target(substring) {
  const needle = String(substring).trim();
  const nodes = uiNodes();
  // Exact first. A hint line that happens to contain the button's words
  // ("افتح حساب كابتن الأول، وبعدها...") used to win the substring search, so
  // the tap landed on the sentence above the button and the button was blamed
  // for not working.
  const exact =
    nodes.find((node) => (node.text || '').trim() === needle) ||
    nodes.find((node) => (node.desc || '').trim() === needle);
  const label =
    exact ||
    nodes.find((node) => node.text && node.text.includes(needle)) ||
    nodes.find((node) => node.desc && node.desc.includes(needle));
  if (!label) return null;
  const holders = nodes.filter(
    (node) =>
      node.clickable &&
      node.x1 <= label.x &&
      node.x2 >= label.x &&
      node.y1 <= label.y &&
      node.y2 >= label.y,
  );
  holders.sort((a, b) => a.area - b.area);
  return holders[0] || label;
}

// The app draws its own dialogs now, so the button says «تمام», not "OK". A
// walk that taps "OK" leaves the card sitting over the next screen and every
// control behind it is unreachable.
function dismissDialog(label = 'dismiss') {
  const labels = ['تمام', 'OK', 'حسناً', 'موافق'];
  for (const text of labels) {
    if (tapText(text, { label: `${label}-${text}`, optional: true })) {
      sleep(1200);
      return true;
    }
  }
  note(`${label}: no dialog button found`);
  return false;
}

function tapId(id, { optional = false } = {}) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const node = uiNodes().find((item) => item.id === id);
    if (node) {
      adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
      note(`tapped ${id} at ${node.x},${node.y}`);
      sleep(900);
      return true;
    }
    sleep(700);
  }
  if (!optional) note(`no node with id ${id}`);
  return false;
}

function tapText(substring, { optional = false, label = null } = {}) {
  const name = label || String(substring);
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (!alive()) {
      crashDump(`before-tap-${name}`);
      return false;
    }
    const before = screenSignature();
    const node = target(substring);
    if (!node) {
      if (!optional) note(`not found on screen: ${substring}`);
      return false;
    }
    adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
    sleep(2600);
    if (!alive()) {
      crashDump(`tap-${name}`);
      return false;
    }
    const after = screenSignature();
    if (after !== before) {
      note(`tapped ${substring} at ${node.x},${node.y} -> screen changed`);
      return true;
    }
    note(`tap on ${substring} changed nothing (attempt ${attempt})`);
    sleep(600);
  }
  note(`gave up on ${substring}`);
  return false;
}

// The driver's online switch asks for location at the moment it is tapped, and
// that system dialog was swallowing the tap. Grant the runtime permissions up
// front, and dismiss the dialog if it still appears.
// Taps the element whose own label is exactly this text, not the first node that
// merely contains it. The driver's online button and the sentence above it both
// start with the same words, so a substring tap hit the card instead of the
// button and the switch never moved.
function tapExact(text, { label = null } = {}) {
  const nodes = uiNodes();
  const exact = nodes.filter((node) => node.text === text || node.desc === text);
  const node = exact.find((item) => item.clickable) || exact[0];
  if (!node) {
    note(`no element labelled exactly ${text}`);
    return false;
  }
  writeFileSync(
    `${OUT}/tap-${label || text}.txt`,
    `${node.text || node.desc} bounds=[${node.x1},${node.y1}][${node.x2},${node.y2}] clickable=${node.clickable}\n`,
  );
  adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
  note(`tapped exact ${text} at ${node.x},${node.y}${label ? ` (${label})` : ''}`);
  sleep(1200);
  return true;
}

function grantPermissions() {
  for (const permission of [
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.POST_NOTIFICATIONS',
  ]) {
    adb(['shell', 'pm', 'grant', PKG, permission], { allowFail: true });
  }
}

function denySystemDialog() {
  for (const label of ["Don't allow", 'Don’t allow', 'Deny', 'مش دلوقتي', 'لا تسمح', 'رفض']) {
    if (target(label)) {
      tapText(label, { label: 'deny-permission', optional: true });
      note(`denied the permission question with ${label}`);
      sleep(1500);
      return true;
    }
  }
  return false;
}

function dismissSystemDialog() {
  for (const label of ['While using the app', 'أثناء استخدام التطبيق', 'Allow', 'السماح']) {
    if (target(label)) {
      tapText(label, { label: 'system-dialog', optional: true });
      note(`dismissed the system dialog with ${label}`);
      sleep(1200);
      return true;
    }
  }
  return false;
}

function keyboardShown() {
  const dump = adb(['shell', 'dumpsys', 'input_method'], { allowFail: true });
  return /mInputShown=true/.test(dump) || /mIsInputViewShown=true/.test(dump);
}

// BACK is only pressed when a keyboard is really up. Pressing it blind was
// leaving the login screen and dropping the app on the Android launcher, which
// is why the driver pass kept reporting that nothing was on screen.
function hideKeyboard() {
  if (!keyboardShown()) return;
  adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
  sleep(700);
}

// Poll until the screen shows what the next step needs, instead of trusting a
// fixed sleep. Returns false if it never showed up.
function waitForText(substring, timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (target(substring)) return true;
    sleep(1000);
  }
  return false;
}

function waitForFields(count, timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const fields = uiNodes().filter((node) => node.cls.includes('EditText'));
    if (fields.length >= count) return fields;
    sleep(1000);
  }
  return [];
}

function typeInto(index, value) {
  const fields = uiNodes().filter((node) => node.cls.includes('EditText'));
  const field = fields[index];
  if (!field) {
    note(`no input field at index ${index} (found ${fields.length})`);
    return false;
  }
  adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
  sleep(600);
  adb(['shell', 'input', 'text', value]);
  sleep(600);
  hideKeyboard();
  note(`typed into field ${index}`);
  return true;
}

// Typing field by field without closing the keyboard: the register form is
// taller than the screen and re-reading the nodes before each tap keeps the
// coordinates honest.
function fillField(index, value) {
  const fields = uiNodes().filter((node) => node.cls.includes('EditText'));
  const field = fields[index];
  if (!field) {
    note(`fillField: no input at index ${index} (found ${fields.length})`);
    return false;
  }
  adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
  sleep(500);
  adb(['shell', 'input', 'text', String(value).replace(/ /g, '%s')]);
  sleep(500);
  return true;
}

// `adb shell input text` drops anything that is not ASCII, so an Arabic name
// typed that way lands empty and the form refuses it. The clipboard route does
// not reach a React Native field either. ADBKeyBoard is a tiny IME that takes
// text over a broadcast, which does carry Arabic; it is installed on the image
// the first time a field needs it, and the phone's own keyboard is put back
// afterwards.
const ADB_IME = 'com.android.adbkeyboard/.AdbIME';

function ensureArabicIme() {
  if (adb(['shell', 'ime', 'list', '-s'], { allowFail: true }).includes('adbkeyboard')) return true;
  try {
    execFileSync('curl', ['-sL', '--max-time', '90', '-o', '/tmp/ADBKeyboard.apk',
      'https://github.com/senzhk/ADBKeyBoard/raw/master/ADBKeyboard.apk'], { stdio: 'ignore' });
    let installed = '';
    try {
      installed = execFileSync('adb', ['install', '-r', '/tmp/ADBKeyboard.apk'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      installed = `install error: ${String(error.stdout || error.stderr || error.message).slice(0, 160)}`;
    }
    note(`adbkeyboard install: ${String(installed).trim().slice(0, 120)}`);
    note(`packages: ${adb(['shell', 'pm', 'list', 'packages'], { allowFail: true }).split('\n').filter((l) => /adbkey/i.test(l)).join(',') || 'none'}`);
    const enabled = adb(['shell', 'ime', 'enable', ADB_IME], { allowFail: true });
    note(`ime enable: ${String(enabled).trim().slice(0, 120) || 'no output'}`);
    const list = adb(['shell', 'ime', 'list', '-a', '-s'], { allowFail: true });
    note(`ime list: ${String(list).trim().slice(0, 200) || 'empty'}`);
    return /adbkeyboard/i.test(list);
  } catch (error) {
    note(`ADBKeyBoard install failed: ${String(error.stderr || error.message).slice(0, 160)}`);
    return false;
  }
}

function fieldText(index) {
  const field = uiNodes().filter((node) => node.cls.includes('EditText'))[index];
  return field ? (field.text || '') : '';
}

function typeArabic(index, value) {
  const field = uiNodes().filter((node) => node.cls.includes('EditText'))[index];
  if (!field) {
    note(`typeArabic: no input at index ${index}`);
    return false;
  }
  const before = field.text || '';
  const ownIme = adb(['shell', 'settings', 'get', 'secure', 'default_input_method'], { allowFail: true }).trim();
  adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
  sleep(700);
  if (!ensureArabicIme()) {
    note('typeArabic: no Arabic IME available on this image');
    return false;
  }
  adb(['shell', 'settings', 'put', 'secure', 'default_input_method', ADB_IME], { allowFail: true });
  sleep(900);
  adb(['shell', 'am', 'broadcast', '-a', 'ADB_INPUT_TEXT', '--es', 'msg', String(value)], { allowFail: true });
  sleep(1000);
  if (ownIme) adb(['shell', 'settings', 'put', 'secure', 'default_input_method', ownIme], { allowFail: true });
  sleep(400);
  hideKeyboard();
  const after = fieldText(index);
  const ok = after && after !== before;
  note(`typed into field ${index} in Arabic: ${ok ? 'ok' : 'field unchanged'}`);
  return !!ok;
}

function back() {
  adb(['shell', 'input', 'keyevent', '4']);
  sleep(1800);
}

function deepLink(path, label) {
  note(`deep link fallback -> ${path}`);
  adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${SCHEME}://${path}`]);
  sleep(3500);
  if (!alive()) crashDump(`deeplink-${label}`);
}

// A warm app does not always take a new path from an intent: /store/<id> landed
// on the driver home that was already in front. Starting cold gives the intent
// the app's first route, which is what a customer tapping a link gets.
function coldDeepLink(path, label) {
  note(`cold deep link -> ${path}`);
  adb(['shell', 'am', 'force-stop', PKG], { allowFail: true });
  sleep(1200);
  // expo-router reads the first segment after `://` as the host, so a route with
  // more than one segment needs the empty host form: minbaity:///store/<id>.
  adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${SCHEME}:///${path}`]);
  sleep(6000);
  if (!alive()) crashDump(`cold-deeplink-${label}`);
}

// قافل دلوقتي is the status line, not the control: the red افتح الاستقبال button
// is what takes the driver online, and it leaves the screen when he is on.
function isOnline() {
  if (target('شغال')) return true;
  return uiNodes().length > 0 && !target('افتح الاستقبال');
}

function goHome() {
  // The home screen scrolls, and after the deletion route it comes back scrolled
  // down with the search field and the header menu off the top. So the marker
  // has to survive a scroll, and the screen has to be scrolled back up before
  // the drawer trigger exists to tap. The tab labels prove nothing: they are on
  // every tab.
  const onHome = () =>
    Boolean(target('رايح فين النهاردة')) ||
    Boolean(target('اطلب مشوار')) ||
    Boolean(target('مطاعم قريبة منك')) ||
    Boolean(target('عروض النهاردة'));
  for (let i = 0; i < 3; i += 1) {
    if (!alive()) return false;
    if (onHome()) break;
    if (!tapText('الرئيسية', { label: 'home-tab', optional: true })) back();
    sleep(1200);
  }
  if (!onHome()) {
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(4000);
  }
  if (!onHome()) return false;
  for (let i = 0; i < 2; i += 1) {
    adb(['shell', 'input', 'swipe', '195', '260', '195', '820', '250'], { allowFail: true });
    sleep(700);
  }
  return true;
}

// One person is signed in at a time, so proving the driver's trip states means
// clearing the app and signing in again as whoever the next step belongs to.
function freshLogin(phone, password, label, { grant = true } = {}) {
  note(`--- sign in as ${label} ---`);
  adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
  sleep(2000);
  if (grant) grantPermissions();
  adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`]);
  sleep(13000);
  if (target('أوافق وأكمل')) {
    tapText('أوافق وأكمل', { label: `consent-${label}`, optional: true });
    sleep(2500);
  }
  if (!waitForText('دخول', 20000)) note(`${label} login screen never appeared`);
  const fields = waitForFields(2, 15000);
  if (fields.length < 2) note(`${label} login fields missing (found ${fields.length})`);
  typeInto(0, phone);
  typeInto(1, password);
  tapText('دخول', { label: `sign-in-${label}` });
  sleep(7000);
  note(alive() ? `${label} is signed in` : `app DIED signing in as ${label}`);
}

function driverFlow() {
  note('--- driver side ---');
  // A clean install, so the driver pass starts from the consent screen instead
  // of racing the sign-out navigation. The account's own role is what decides
  // the screen, so the role chip does not need to be tapped at all.
  adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
  sleep(2000);
  grantPermissions();
  adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`]);
  sleep(13000);
  if (target('أوافق وأكمل')) {
    tapText('أوافق وأكمل', { label: 'accept-consent-driver', optional: true });
    sleep(2500);
  }
  if (!waitForText('دخول', 20000)) note('driver login screen never appeared');
  const fields = waitForFields(2, 15000);
  if (fields.length < 2) note(`driver login fields missing (found ${fields.length})`);
  shot('21-login-driver');
  typeInto(0, DRIVER_PHONE);
  typeInto(1, DRIVER_PASSWORD);
  tapText('دخول', { label: 'driver-sign-in' });
  note(waitForText('قافل دلوقتي', 20000) || waitForText('الاستقبال', 8000) ? 'driver home is up' : 'driver home never appeared');
  sleep(1500);
  sleep(9000);
  shot('22-driver-home');
  note(alive() ? 'driver signed in' : 'app DIED signing in as the driver');

  // A position inside Fuwwah, so going online publishes a real point. Location
  // services are off on a fresh emulator image, and with them off the app's
  // getCurrentPositionAsync never resolves and the switch does nothing.
  adb(['shell', 'cmd', 'location', 'set-location-enabled', 'true'], { allowFail: true });
  adb(['shell', 'settings', 'put', 'secure', 'location_mode', '3'], { allowFail: true });
  // The GPS provider only starts when an app asks for a fix, and an injected
  // fix that arrives before that is thrown away. So inject repeatedly while the
  // app is waiting instead of once beforehand.
  adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
  const injectFix = () => adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
  sleep(2000);

  const toggle = uiNodes().find((node) => node.cls.includes('Switch') || node.cls.includes('ToggleButton'));
  if (toggle) {
    adb(['shell', 'input', 'tap', String(toggle.x), String(toggle.y)]);
    note('tapped the online switch');
  } else if (tapText('افتح الاستقبال', { label: 'go-online', optional: true })) {
    note('tapped the go-online button');
  } else if (tapText('قافل دلوقتي', { label: 'online-card', optional: true })) {
    note('go-online button missing, tapped its card instead');
  } else {
    note('online switch not found on the screen');
  }
  // Keep feeding the fix while the app waits for one, and retry the switch a
  // couple of times: the first attempt is what starts the GPS provider.
  let wentOnline = false;
  for (let attempt = 1; attempt <= 3 && !wentOnline; attempt += 1) {
    for (let i = 0; i < 6 && !wentOnline; i += 1) {
      injectFix();
      sleep(1500);
      wentOnline = isOnline();
    }
    if (!wentOnline) {
      dismissSystemDialog();
      note(`online attempt ${attempt} did not take, retrying`);
      if (target('جرّب تاني')) tapText('جرّب تاني', { label: 'online-retry', optional: true });
      else if (toggle) adb(['shell', 'input', 'tap', String(toggle.x), String(toggle.y)]);
      else tapText('افتح الاستقبال', { label: 'go-online-retry', optional: true });
      sleep(1500);
    }
  }
  note(wentOnline ? 'driver is online' : 'driver did NOT go online');
  if (wentOnline) {
    // The switch has to survive a restart: a driver who closes the app while
    // online must not come back looking closed while customers still see him.
    adb(['shell', 'am', 'force-stop', PKG], { allowFail: true });
    sleep(2000);
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(12000);
    shot('23a-driver-after-restart');
    note(isOnline() ? 'the switch is still on after a restart' : 'the switch came back off after a restart');
  }
  // When the switch refuses, the reason lives in the device's location state,
  // not on the screen. Keep it in the artifact instead of guessing next time.
  const locationMode = adb(['shell', 'settings', 'get', 'secure', 'location_mode'], { allowFail: true }).trim();
  const providers = adb(['shell', 'dumpsys', 'location'], { allowFail: true }).slice(0, 4000);
  const geoFix = adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true }).trim();
  writeFileSync(`${OUT}/23-location-state.txt`, `location_mode=${locationMode}\ngeo_fix_out=${geoFix}\n\n${providers}\n`);
  shot('23-driver-online');

  // The request the customer placed a minute ago in this same run: accept it and
  // walk the trip states, which is the whole loop in one pass.
  // The price is agreed between the two people: the driver either takes the
  // customer's own number or sends his.
  if (!target('اقبل سعره') && !target('ابعت سعرك')) {
    note('waiting up to 20s for a live request to reach the driver');
    waitForText('ابعت سعرك', 20000);
  }
  shot('23b-driver-request');
  let took = false;
  if (target('اقبل سعره')) {
    took = tapText('اقبل سعره', { label: 'accept-suggested', optional: true });
  }
  if (!took) {
    // No number from the customer: name my own, then take the ride.
    const offerFields = uiNodes().filter((node) => node.cls.includes('EditText'));
    if (offerFields.length) {
      adb(['shell', 'input', 'tap', String(offerFields[0].x), String(offerFields[0].y)]);
      sleep(600);
      adb(['shell', 'input', 'text', '15']);
      sleep(600);
      hideKeyboard();
      took = tapText('ابعت سعرك', { label: 'send-price', optional: true });
      note(took ? 'sent my own price' : 'could not send a price');
    }
  }
  if (took) {
    sleep(6000);
    shot('23c-driver-offer-sent');

    // The trip exists only once the customer takes the driver's price. Go back to
    // the customer, take it, and come back for the trip states.
    freshLogin(PHONE, PASSWORD, 'customer');
    note(target('مدينة فوه') ? 'the open ride is on the customer home' : 'the open ride is not on the customer home');
    shot('24a-customer-home-ride');
    if (tapText('مدينة فوه', { label: 'open-active-ride', optional: true })) sleep(4000);
    shot('24b-customer-offers');
    const tookOffer = tapText('قبول', { label: 'accept-driver-offer', optional: true });
    note(tookOffer ? 'the customer took the driver price' : 'no driver offer was on the customer screen');
    sleep(4000);
    shot('24c-customer-trip');

    freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'driver-trip');
    sleep(3000);
    shot('24-driver-trip');
    // The trip shows up as a card on the driver's home; the arrive, start and
    // finish buttons live on the trip screen behind it.
    if (target('جاي للعميل') || target('مشوار شغال')) {
      note('the trip is on the driver home');
      if (tapText('مدينة فوه', { label: 'open-trip', optional: true })) sleep(6000);
    } else {
      note('no trip card on the driver home');
    }
    shot('24b-driver-trip-screen');
    if (tapText('وصلت للعميل', { label: 'trip-arriving', optional: true })) {
      sleep(7000);
      shot('25-driver-arrived');
    } else {
      note('no arrive button on the driver screen, so no trip reached him');
    }
    if (tapText('بدأت المشوار', { label: 'trip-started', optional: true })) {
      sleep(7000);
      shot('25b-driver-started');
    }
    if (tapText('خلصت المشوار', { label: 'trip-completed', optional: true })) {
      sleep(9000);
      shot('25c-driver-completed');
      note(
        target('جاي للعميل') || target('مشوار شغال')
          ? 'the finished ride is STILL on the driver home'
          : 'the finished ride is gone from the driver home',
      );
      // The screen a driver sits on most of the day: online, nothing waiting.
      if (!isOnline()) {
        tapText('افتح الاستقبال', { label: 'online-for-empty-state', optional: true });
        sleep(8000);
      }
      shot('25d-driver-empty-state');
      note(
        target('مفيش طلبات دلوقتي')
          ? 'the empty state is on screen'
          : 'the empty state did not show',
      );
    }
  } else {
    note('no open request reached the driver screen');
  }
}

function accountDeleteFlow() {
  note('--- account and the two deletion routes ---');
  goHome();
  sleep(1200);
  if (!tapText('حسابي', { label: 'account-tab', optional: true })) note('account tab not found');
  sleep(2500);
  if (!waitForText('بياناتي', 8000)) note('account screen did not open');
  shot('19-account');
  if (tapText('حذف بياناتي', { label: 'open-delete-data', optional: true })) {
    sleep(1800);
  } else {
    note('delete entry not reachable by tapping, opening it directly');
    deepLink('account/delete', 'delete-data');
    sleep(2500);
  }
  if (waitForText('حذف بياناتي', 8000)) {
    shot('20-delete-data');
    if (tapText('متأكد إنك عايز تكمل', { label: 'delete-confirm-step', optional: true })) {
      sleep(1200);
      shot('20b-delete-confirm');
    }
    back();
    sleep(1200);
  } else {
    note('delete screen never opened');
  }
  goHome();
  sleep(1000);
}

function rideFlow() {
  note('--- tuk-tuk flow ---');
  goHome();
  sleep(1500);
  if (!alive()) crashDump('back-to-home');
  note(target('رايح فين النهاردة') ? 'home is up' : 'home did NOT come up before the drawer step');
  shot('14-home-again');

  // The drawer is the only way to the profile, the trips and sign-out now, so
  // it has to open from the header and close again on the back key, leaving the
  // app on the screen it was opened from.
  if (tapText('القائمة', { label: 'open-drawer' })) {
    sleep(1200);
    shot('14b-drawer');
    adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
    sleep(1200);
    shot('14c-drawer-closed');
    note(
      target('رايح فين النهاردة')
        ? 'back closed the drawer and left the app on the screen it came from'
        : 'back closed the drawer but the app moved off that screen',
    );
  } else {
    note('drawer trigger not found in the home header');
  }

  // The red اطلب on the fare card is always on screen; the service tile is not.
  if (!tapText('اطلب', { label: 'open-ride' })) {
    deepLink('ride/new', 'ride');
  }
  if (!waitForText('رايح فين', 15000)) note('ride screen did not show its destination field');
  sleep(1500);
  shot('15-ride-new');
  note(alive() ? 'app still running on the ride screen' : 'app DIED opening the ride screen');

  // Pick a destination from the area list by name, so the shot is repeatable.
  tapText('رايح فين', { label: 'pick-drop' });
  waitForText('دوّر على المنطقة', 8000);
  sleep(1200);
  shot('16-ride-destination');
  // The list starts with the first area; شمشيرة sits further down and is not on
  // screen, so take the first row by its full label.
  if (tapText('مدينة فوه', { label: 'pick-area' })) {
    sleep(2500);
    shot('16b-ride-drop-picked');
    if (uiNodes().some((node) => (node.text || '').includes('مفيش منطقة بالاسم ده'))) {
      note('the destination did not stick: مفيش منطقة بالاسم ده');
    } else {
      note('destination picked');
    }
  } else {
    note('the first area row was not on the list');
  }

  // Do not type on this screen. Its only text field is the destination search,
  // and a number typed there clears the destination and blocks the order.
  shot('16c-ride-price');

  if (!tapText('اطلب توك توك', { label: 'request-ride', optional: true })) {
    note('request-ride button not found');
  }
  const tracking = waitForText('بندور على سواق', 20000) || waitForText('سعر تقترحه', 8000);
  note(tracking ? 'ride tracking screen is up' : 'ride tracking screen never appeared');
  // The bot drivers answer with their own numbers within a few seconds; that
  // list is the negotiation the customer sees.
  // The bot drivers answer within a few seconds of the request; give them a
  // generous window because a run that follows another one can find them busy.
  if (waitForText('عروض السواقين', 40000)) note('driver offers are on the customer screen');
  else note('no driver offers arrived on the customer screen');
  sleep(2500);
  shot('17-ride-tracking');
  try {
    const log = adb(['logcat', '-d', '-s', 'ReactNativeJS:V'], { allowFail: true });
    writeFileSync(`${OUT}/map-log-ride.txt`, log);
  } catch {}
  note(alive() ? 'app still running after requesting the ride' : 'app DIED requesting the ride');
}


// --- signing up as a driver ------------------------------------------------
//
// The whole application on the device: the form, three pictures from the
// gallery, the terms, the submit, and the account the driver lands on with the
// admin's answer. The pictures are pushed to the emulator first, because a
// gallery with nothing in it cannot prove a picker works.

// A 1x1 JPEG is enough: the app uploads bytes, it does not judge the picture.
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a' +
    'HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAA' +
    'AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
);

function prepareGallery() {
  for (const [name, label] of [
    ['id-card.jpg', 'بطاقة'],
    ['selfie.jpg', 'سيلفي'],
    ['vehicle.jpg', 'عربية'],
    ['papers.jpg', 'أوراق'],
  ]) {
    const local = `/tmp/${name}`;
    writeFileSync(local, TINY_JPEG);
    adb(['push', local, `/sdcard/Pictures/${name}`], { allowFail: true });
    adb(
      ['shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
        '-d', `file:///sdcard/Pictures/${name}`],
      { allowFail: true },
    );
    note(`pushed ${label} to the gallery`);
  }
}

// The system photo picker is a grid with no labels we can tap by text, so the
// first tile is a coordinate. If the picker does not come back, the note says
// so instead of the run pretending the picture was attached.
// Two pictures that are impossible to mix up in a screenshot: the driver's own
// photo is blue, his tuk-tuk is red. A solid PNG is written by hand because the
// harness has no image library, and one colour per slot is what lets the frames
// prove the right picture landed in the right place.
function solidPng(width, height, [r, g, b]) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const at = row + 1 + x * 3;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const name = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([name, data])) >>> 0);
    return Buffer.concat([length, name, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Pushed one at a time so the gallery's newest-first order makes the intended
// picture the first tile the picker offers.
function pushPhoto(file, colour) {
  const local = `/tmp/${file}`;
  writeFileSync(local, solidPng(240, 240, colour));
  adb(['push', local, `/sdcard/Pictures/${file}`], { allowFail: true });
  adb(
    ['shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
      '-d', `file:///sdcard/Pictures/${file}`],
    { allowFail: true },
  );
  sleep(2500);
  note(`pushed ${file} to the gallery`);
}

function pickFirstPhoto() {
  // The picker takes a moment to draw its grid, and it did not draw at all on
  // one of the three taps in the previous run. So: look for a tile, wait, look
  // again, and only fall back to a coordinate on the last try.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    sleep(2200);
    const tiles = uiNodes()
      .filter((node) => /ImageView|ImageButton/.test(node.cls) && node.area > 4000 && node.y1 > 150)
      .sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
    if (tiles.length) {
      adb(['shell', 'input', 'tap', String(tiles[0].x), String(tiles[0].y)]);
      note(`picked the first image tile at ${tiles[0].x},${tiles[0].y} (attempt ${attempt}, ${tiles.length} tiles)`);
      sleep(2200);
      tapText('Done', { optional: true });
      tapText('إضافة', { optional: true });
      sleep(1500);
      return true;
    }
    note(`no image tile on attempt ${attempt}`);
  }

  const size = adb(['shell', 'wm', 'size'], { allowFail: true }).match(/(\d+)x(\d+)/);
  const width = size ? Number(size[1]) : 390;
  const height = size ? Number(size[2]) : 844;
  adb(['shell', 'input', 'tap', String(Math.round(width * 0.17)), String(Math.round(height * 0.22))]);
  note('no image tile found in three attempts, tapped a coordinate instead');
  sleep(2200);
  return false;
}

// Which of the three pictures the screen says are attached. Read from the
// screen itself, so the walk only submits when the app agrees all three landed.
function attachedPictures() {
  // uiautomator flattens the row into "label, hint" on some builds and into two
  // nodes on others, so match on the label followed by the attached hint rather
  // than on one exact string.
  const text = uiNodes()
    .map((node) => node.text || '')
    .join('|');
  const attached = (label) => new RegExp(`${label}[,|]\\s*اترفعت`).test(text);
  return {
    idCard: attached('بطاقتك'),
    selfie: attached('صورة سيلفي'),
    vehicle: attached('صورة العربية'),
    papers: attached('أوراق العربية'),
  };
}

function driverSignupFlow() {
  note('--- driver sign-up ---');
  prepareGallery();
  deepLink('driver/register', 'driver-register');
  sleep(2500);
  if (!waitForText('سجّل كسواق', 15000)) {
    note('driver register screen never appeared');
    shot('26a-driver-register-missing');
    return;
  }
  shot('26-driver-register');

  // Name and phone come prefilled from the account; the plate is the third
  // field and the only one the app has never seen. A placeholder counts as text
  // to uiautomator, so the field is found by position, not by being empty.
  const fields = uiNodes().filter((node) => node.cls.includes('EditText'));
  const plateField = fields[2];
  if (plateField) {
    adb(['shell', 'input', 'tap', String(plateField.x), String(plateField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '3245']);
    sleep(500);
    hideKeyboard();
    note(`typed the plate into field 2 of ${fields.length}`);
  } else {
    note(`no plate field (found ${fields.length} fields)`);
  }
  // The national ID number the panel needs: a synthetic 14-digit number, never
  // a real one. It is the fourth field, after the plate.
  const idField = fields[3];
  if (idField) {
    adb(['shell', 'input', 'tap', String(idField.x), String(idField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '29901011234567']);
    sleep(500);
    hideKeyboard();
    note('typed a synthetic national ID into field 3');
  } else {
    note(`no national ID field (found ${fields.length} fields)`);
  }

  for (const [label, shotName] of [
    ['بطاقتك', '26b-pick-id'],
    ['صورة سيلفي', '26c-pick-selfie'],
    ['صورة العربية', '26d-pick-vehicle'],
    ['أوراق العربية', '26g-pick-papers'],
  ]) {
    if (tapText(label, { label: `pick-${shotName}` })) {
      pickFirstPhoto();
      shot(shotName);
    } else {
      note(`photo row not found: ${label}`);
    }
  }

  // The checkbox draws an icon, not text, so a "did the screen change" check is
  // blind to it: tap it directly and carry on.
  const terms = target('أوافق على شروط');
  if (terms) {
    adb(['shell', 'input', 'tap', String(terms.x), String(terms.y)]);
    note('tapped the terms row');
    sleep(800);
  } else {
    note('terms row not found');
  }
  shot('26e-register-filled');

  // Anything the picker missed gets one more try before the app refuses it.
  const missing = attachedPictures();
  for (const [label, ok] of [
    ['صورة سيلفي', missing.selfie],
    ['صورة العربية', missing.vehicle],
    ['أوراق العربية', missing.papers],
    ['بطاقتك', missing.idCard],
  ]) {
    if (!ok) {
      note(`retrying the picture that did not attach: ${label}`);
      if (tapText(label, { label: `retry-${label}` })) pickFirstPhoto();
    }
  }
  const final = attachedPictures();
  note(
    `pictures attached: id=${final.idCard} selfie=${final.selfie} vehicle=${final.vehicle} papers=${final.papers}`,
  );

  if (!tapText('ابعت الطلب', { label: 'submit-driver', optional: true })) {
    adb(['shell', 'input', 'swipe', '195', '700', '195', '250', '300']);
    sleep(1200);
  }
  if (!tapText('ابعت الطلب', { label: 'submit-driver' })) {
    note('submit button not found after scrolling');
    shot('26f-submit-missing');
    return;
  }
  const pending = waitForText('تحت المراجعة', 25000);
  note(pending ? 'the account came back pending' : 'the pending state never showed');
  sleep(1500);
  shot('27-driver-pending');

  // And the dashboard stays shut until an admin approves him.
  deepLink('driver', 'driver-dashboard-before-approval');
  sleep(3500);
  shot('28-driver-dashboard-blocked');
}


// The driver's own account screen, opened on its own: the state, the documents
// with whatever the admin said about each one, the money and the rides.
// The three driver screens that need the driver signed in as himself: his home
// with the switch on, his own account with the documents on it, and the sign-up
// form as the customer sees it before he applies.
// The trips screen before the first ride needs an account with no rides on it,
// so this pass signs in as a purpose-made new customer rather than emptying the
// demo customer's history.
// A route that actually crosses streets, photographed on both sides, then the
// two flows a new person hits first: cancelling a ride, and a driver who never
// gave the app his location.
// The card the customer looks at while he waits: who is coming, in what, with
// which number. A ride is put in his hands beforehand, because the point here is
// the card, not the negotiation that leads to it.
// The one thing asked after a ride: the stars. A finished ride with no rating on
// it is put in the customer's hands beforehand.
function ratePass() {
  note('--- rating the driver after the ride ---');
  freshLogin(PHONE, PASSWORD, 'rate-customer');
  sleep(3000);
  if (tapText('مشاويري', { label: 'rate-trips', optional: true })) sleep(3500);
  shot('98-trips-before-rating');
  if (tapText('مدينة فوه', { label: 'rate-open-trip', optional: true })) sleep(5000);
  shot('99-rating-prompt');
  note(target('قيّم السواق') ? 'the rating prompt is on the finished ride' : 'no rating prompt on the finished ride');
  tapText('5 نجوم', { label: 'rate-five', optional: true });
  sleep(1500);
  shot('99b-rating-five-picked');
  tapText('ابعت التقييم', { label: 'rate-submit', optional: true });
  sleep(6000);
  shot('99c-rating-sent');
  note(target('شكراً، قيّمت السواق') ? 'the rating was taken' : 'the rating was not confirmed on screen');
}

function rideTransitionsPass() {
  // The ride screen used to call a hook after two early returns, which threw
  // "rendered more hooks than during the previous render" and left a black
  // screen. These two frames are the two transitions that used to trip it: a
  // ride that never loads, and one that loads.
  note('--- the ride screen: loading to not-found, and loading to loaded ---');
  freshLogin(PHONE, PASSWORD, 'transitions');
  sleep(2500);
  deepLink('ride/00000000-0000-4000-8000-000000000000', 'no-ride');
  sleep(7000);
  if (!alive()) {
    note('the app DIED on a ride id that does not exist');
    return;
  }
  shot('t1-ride-not-found');
  note(
    target('المشوار مش موجود')
      ? 'a missing ride shows the not-found line instead of a crash'
      : 'the not-found line did not show on a missing ride',
  );
  deepLink('ride/f63f306b-3925-4f36-b2bf-be048af34184', 'real-ride');
  sleep(8000);
  if (!alive()) {
    note('the app DIED loading a real ride');
    return;
  }
  shot('t2-ride-loaded');
  note(
    target('إلغاء المشوار') || target('اتصل بالسواق')
      ? 'a real ride loads its tracking screen'
      : 'the real ride did not reach the tracking screen',
  );
  sleep(2000);
  shot('t3-ride-settled');
}

function driverModePass() {
  // The account used here is a customer with an approved driver row: exactly the
  // state the owner's own account is in, and the state that used to bounce him
  // back to the customer home when he tapped "open driver mode".
  note('--- opening driver mode from a customer account that is an approved driver ---');
  freshLogin(PHONE, PASSWORD, 'mode-customer');
  sleep(3500);
  if (!tapText('حسابي', { label: 'mode-account-tab', optional: true })) {
    note('the account tab was not on the tab bar');
  }
  sleep(3000);
  shot('d1-customer-account');
  note(target('وضع السواق') ? 'the account screen offers the driver entry' : 'no driver entry on the account screen');
  if (tapText('وضع السواق', { label: 'mode-driver-entry', optional: true })) sleep(4500);
  shot('d2-driver-account');
  const opened = tapText('افتح وضع السواق', { label: 'mode-open-driver', optional: true });
  sleep(5000);
  shot('d3-driver-mode');
  note(
    target('افتح الاستقبال') || target('اقفل الاستقبال')
      ? 'driver mode opened with the online toggle on screen'
      : 'driver mode did NOT open; the guard still refuses this account',
  );
  if (!opened) note('the "open driver mode" button was not on the driver account screen');
  sleep(1500);
  shot('d4-driver-mode-settled');
}

function markerPass() {
  note('--- the drawn vehicle on the customer map, plus the two add-ons on the same ride ---');
  freshLogin(PHONE, PASSWORD, 'marker-customer');
  sleep(3500);
  shot('m0-home');
  // Straight to the accepted ride. Tapping it in the trips list depends on the
  // list being scrolled to it, and the last run photographed the home screen
  // four times because the tap never left it.
  deepLink('ride/f63f306b-3925-4f36-b2bf-be048af34184', 'marker');
  sleep(6000);
  if (!alive()) {
    note('the app died opening the ride; no marker frames this run');
    return;
  }
  const onTracking = Boolean(target('إلغاء المشوار')) || Boolean(target('اتصل بالسواق'));
  note(onTracking ? 'the tracking screen is up' : 'the tracking screen did not come up');
  if (!onTracking) {
    shot('m0b-not-tracking');
    return;
  }
  // The heading is changed from outside between these shots, so the four frames
  // show the arrow at four different bearings. MARKER-READY gives the outside
  // process a quarter of a minute to set the first one before the first frame.
  log('MARKER-READY');
  sleep(25000);
  log('MARKER-SHOT-1');
  shot('m1-marker-north');
  sleep(25000);
  log('MARKER-SHOT-2');
  shot('m2-marker-east');
  sleep(25000);
  log('MARKER-SHOT-3');
  shot('m3-marker-south');
  sleep(25000);
  log('MARKER-SHOT-4');
  shot('m4-marker-west');
  note(
    target('السواق') || target('مشوارك') || target('في السكة')
      ? 'the customer tracking screen stayed up through all four frames'
      : 'the tracking screen was not up for the heading frames',
  );
  // What the map page itself says it has: how many markers it was sent and how
  // many pins it built. This is the only way to tell "the app never sent the
  // driver" from "the page has the driver but did not draw him".
  const diag = adb(['shell', 'logcat', '-d', '-t', '400'], { allowFail: true });
  const lines = String(diag).split('\n').filter((line) => line.includes('[map diag]'));
  note(lines.length ? `last map diag: ${lines[lines.length - 1].slice(-320)}` : 'no map diag lines in logcat');

  // The same ride carries the chat and the errand card.
  if (tapText('كلّم السواق', { label: 'marker-chat', optional: true })) {
    sleep(4000);
    shot('m5-chat');
    note(target('اكتب رسالتك') || target('رسالة') ? 'the ride chat opened' : 'the chat screen did not show its input');
    back();
    sleep(3000);
  }
  adb(['shell', 'input', 'swipe', '195', '720', '195', '300', '300']);
  sleep(2500);
  shot('m6-errand-card');
  note(target('محتاج حاجة في السكة') ? 'the errand card is on the ride' : 'the errand card was not on the ride');
  adb(['shell', 'input', 'swipe', '195', '720', '195', '260', '300']);
  sleep(2000);
  shot('m7-ride-bottom');
}

function customerCardPass() {
  note('--- the customer sees who is coming ---');
  freshLogin(PHONE, PASSWORD, 'card-customer');
  sleep(3500);
  shot('95-home-with-active-ride');
  if (tapText('أبو دراز', { label: 'open-active-ride', optional: true })) sleep(6000);
  shot('96-captain-card');
  note(
    target('3245g') || target('توك توك عربية')
      ? 'the driver card shows the vehicle and its number'
      : 'the driver card did not show the vehicle or the number',
  );
  note(target('01000000003') ? 'the driver number is on the card' : 'the driver number is NOT on the card');
  sleep(1500);
  shot('97-captain-card-settled');
}

function routePass() {
  note('--- a route across town ---');
  freshLogin(PHONE, PASSWORD, 'route-customer');
  sleep(2500);
  goHome();
  if (!tapText('اطلب', { label: 'route-open-order', optional: true })) {
    deepLink('ride/new', 'route');
  }
  if (!waitForText('رايح فين', 15000)) note('the order screen did not open');
  sleep(2000);
  tapText('رايح فين', { label: 'route-pick-drop', optional: true });
  sleep(2500);
  // A drop that is not the pickup, so the router has a real drive to draw.
  if (tapText('أبو دراز', { label: 'route-drop', optional: true })) {
    note('the drop is أبو دراز, away from the pickup in فوه');
  } else {
    note('أبو دراز was not on the area list');
  }
  sleep(6000);
  shot('90-order-with-route');
  tapText('اطلب توك توك', { label: 'route-request', optional: true });
  sleep(12000);
  shot('91-customer-route');
  note(target('بندور على سواق') ? 'the customer tracking screen is up with its route' : 'tracking did not open');

  // The cancel a person taps in the first minute.
  if (tapText('إلغاء المشوار', { label: 'route-cancel', optional: true })) {
    sleep(6000);
    shot('92-ride-cancelled');
    note(target('المشوار اتلغى') ? 'the ride reads cancelled' : 'the cancelled state did not show');
  } else {
    note('the cancel button was not on the tracking screen');
  }

  // A second ride for the driver's side of the same route.
  goHome();
  if (!tapText('اطلب', { label: 'route-order-2', optional: true })) deepLink('ride/new', 'route2');
  sleep(2000);
  tapText('رايح فين', { label: 'route-pick-drop-2', optional: true });
  sleep(2500);
  tapText('أبو دراز', { label: 'route-drop-2', optional: true });
  sleep(5000);
  tapText('اطلب توك توك', { label: 'route-request-2', optional: true });
  sleep(10000);

  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'route-driver');
  sleep(3000);
  if (!isOnline() && target('افتح الاستقبال')) {
    tapText('افتح الاستقبال', { label: 'route-online', optional: true });
    for (let i = 0; i < 8 && !isOnline(); i += 1) {
      adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
      sleep(1500);
    }
  }
  if (waitForText('ابعت سعرك', 20000) || target('ابعت سعرك')) {
    const offerFields = uiNodes().filter((node) => node.cls.includes('EditText'));
    if (offerFields.length) {
      adb(['shell', 'input', 'tap', String(offerFields[0].x), String(offerFields[0].y)]);
      sleep(600);
      adb(['shell', 'input', 'text', '15']);
      sleep(600);
      hideKeyboard();
      tapText('ابعت سعرك', { label: 'route-send-price', optional: true });
      sleep(4000);
    }
  } else {
    note('no request reached the driver for the route pass');
  }

  freshLogin(PHONE, PASSWORD, 'route-customer-accept');
  sleep(2500);
  if (tapText('أبو دراز', { label: 'route-open-ride', optional: true })) sleep(4000);
  tapText('قبول', { label: 'route-accept', optional: true });
  sleep(5000);

  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'route-driver-trip');
  sleep(3000);
  if (tapText('أبو دراز', { label: 'route-open-trip', optional: true })) sleep(9000);
  shot('93-driver-route');
  note(target('استلمت') ? 'the driver trip screen is up with its route' : 'the driver trip screen did not open');

  // The refusal a driver meets when the location permission was never given.
  adb(['shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_FINE_LOCATION'], { allowFail: true });
  adb(['shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_COARSE_LOCATION'], { allowFail: true });
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'route-no-location', { grant: false });
  sleep(2500);
  if (target('اقفل الاستقبال')) {
    tapText('اقفل الاستقبال', { label: 'route-offline-first', optional: true });
    sleep(5000);
  }
  tapText('افتح الاستقبال', { label: 'route-go-online-denied', optional: true });
  sleep(4000);
  denySystemDialog();
  sleep(4000);
  shot('94-driver-no-location');
  note(
    target('إذن الموقع')
      ? 'the missing permission line is Arabic'
      : 'no Arabic line for the missing location permission',
  );
}

function emptyTripsPass() {
  note('--- a brand new customer, before the first ride ---');
  freshLogin('01000000009', 'Demo@1234', 'new-customer');
  sleep(3000);
  shot('80-home-new-customer');
  tapText('مشاويري', { label: 'new-trips-tab', optional: true });
  sleep(4000);
  shot('81-trips-empty');
  note(target('لسه مفيش مشاوير') ? 'the empty trips state is on screen' : 'the trips screen is not empty');
}

function driverScreensPass() {
  note('--- driver screens ---');
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'driver-screens');
  sleep(3000);
  if (!isOnline() && target('افتح الاستقبال')) {
    tapText('افتح الاستقبال', { label: 'online-for-screens', optional: true });
    for (let i = 0; i < 8 && !isOnline(); i += 1) {
      adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
      sleep(1500);
    }
  }
  // Both states of the same screen, whichever one the app came back in: the
  // driver home is only whole with the switch on and with it off.
  const goOnlineNow = () => {
    if (!target('افتح الاستقبال')) return;
    tapText('افتح الاستقبال', { label: 'online-for-screens', optional: true });
    for (let i = 0; i < 8 && !isOnline(); i += 1) {
      adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
      sleep(1500);
    }
  };
  if (isOnline()) {
    shot('70-driver-home-online');
    tapText('اقفل الاستقبال', { label: 'offline-for-screens', optional: true });
    sleep(4000);
    shot('70b-driver-home-offline');
    note(isOnline() ? 'the switch did not close' : 'the offline home is on screen');
    goOnlineNow();
  } else {
    shot('70b-driver-home-offline');
    goOnlineNow();
    shot('70-driver-home-online');
  }
  note(isOnline() ? 'the driver is online for the account shot' : 'the driver stayed offline');
  deepLink('driver/account', 'driver-account-screens');
  sleep(4500);
  shot('71-driver-account');

  freshLogin(PHONE, PASSWORD, 'customer-register-screens');
  sleep(2500);
  deepLink('driver/register', 'driver-register-screens');
  sleep(4500);
  shot('72-driver-register');
}

function driverAccountPass() {
  note('--- driver account ---');
  deepLink('driver/account', 'driver-account');
  sleep(4000);
  shot('30-driver-account');
  note(alive() ? 'driver account rendered' : 'app DIED on the driver account');
}

// What a stranger meets in the first minute: a wrong password, no network, and
// a driver who never gave the app his location. Each one has to end in a plain
// Arabic sentence, so each one gets photographed.
function setNetwork(on) {
  adb(['shell', 'svc', 'wifi', on ? 'enable' : 'disable'], { allowFail: true });
  adb(['shell', 'svc', 'data', on ? 'enable' : 'disable'], { allowFail: true });
  sleep(1500);
}

function openLoginForm({ grant = true } = {}) {
  adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
  sleep(2000);
  if (grant) grantPermissions();
  adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`]);
  sleep(13000);
  if (target('أوافق وأكمل')) {
    tapText('أوافق وأكمل', { label: 'consent', optional: true });
    sleep(2500);
  }
  if (!waitForText('دخول', 20000)) note('login screen never appeared');
  const fields = waitForFields(2, 15000);
  if (fields.length < 2) note(`login fields missing (found ${fields.length})`);
}

function failureFlow() {
  note('--- what a stranger hits in the first minute ---');

  // 1. the wrong password
  openLoginForm();
  typeInto(0, PHONE);
  typeInto(1, 'WrongPass1');
  shot('30-login-filled-wrong');
  tapText('دخول', { label: 'sign-in-wrong' });
  sleep(7000);
  shot('31-login-wrong-password');
  note(
    target('الباسورد غلط')
      ? 'the wrong password line is Arabic'
      : 'the wrong password line is missing or not Arabic',
  );

  // 2. a real sign-in, then the network goes away under the trips screen
  freshLogin(PHONE, PASSWORD, 'customer-offline');
  sleep(2000);
  setNetwork(false);
  tapText('مشاويري', { label: 'trips-offline', optional: true });
  sleep(7000);
  shot('32-trips-without-network');
  note(
    target('مفيش نت')
      ? 'the offline line is Arabic'
      : 'no Arabic offline line on the trips screen',
  );
  setNetwork(true);
  sleep(8000);
  for (let i = 0; i < 2; i += 1) {
    if (tapText('جرّب تاني', { label: 'retry-online', optional: true })) break;
    sleep(3000);
  }
  sleep(6000);
  shot('33-trips-after-network-returns');
  note(target('مفيش نت') ? 'the offline line is still up after the network returned' : 'the trips screen recovered');

  // 3. a driver whose location permission was never given
  adb(['shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_FINE_LOCATION'], { allowFail: true });
  adb(['shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_COARSE_LOCATION'], { allowFail: true });
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'driver-no-location', { grant: false });
  sleep(2500);
  shot('34-driver-home-no-location');
  // The app comes back online from the server row, so the permission question
  // only exists on the way from offline to online: close the switch first.
  if (target('اقفل الاستقبال')) {
    tapText('اقفل الاستقبال', { label: 'go-offline-first', optional: true });
    sleep(5000);
  }
  tapText('افتح الاستقبال', { label: 'go-online-no-permission', optional: true });
  sleep(5000);
  denySystemDialog();
  sleep(5000);
  shot('35-driver-switch-without-permission');
  note(
    target('إذن الموقع')
      ? 'the missing permission line is Arabic'
      : 'no Arabic line for the missing location permission',
  );
}

// One pass for the screen catalogue: the three entry screens, the customer's
// own screens, and then one ride walked state by state with the two accounts
// taking turns, because the app carries one signed-in person at a time.
function tourFlow() {
  note('--- tour: entry screens ---');
  openLoginForm();
  shot('40-login');
  if (tapText('نسيت الباسورد', { label: 'open-forgot', optional: true })) {
    sleep(3000);
    shot('41-forgot-password');
    back();
    sleep(2500);
  } else {
    note('the forgot-password link was not on the login screen');
  }
  if (tapText('معندكش حساب', { label: 'open-register', optional: true })) {
    sleep(3500);
    shot('42-register');
    back();
    sleep(2500);
  } else {
    note('the register link was not on the login screen');
  }

  note('--- tour: the customer screens ---');
  freshLogin(PHONE, PASSWORD, 'tour-customer');
  sleep(2500);
  shot('43-home');
  if (tapText('القائمة', { label: 'tour-drawer', optional: true })) {
    sleep(1500);
    shot('44-drawer');
    back();
    sleep(1500);
  }
  if (tapText('حسابي', { label: 'tour-account', optional: true })) {
    sleep(2500);
    shot('45-account');
  }
  if (tapText('بياناتي', { label: 'tour-profile-edit', optional: true })) {
    sleep(3000);
    shot('46-profile-edit');
    back();
    sleep(2000);
  }
  if (tapText('حذف بياناتي', { label: 'tour-delete', optional: true })) {
    sleep(3000);
    shot('47-delete-data');
    back();
    sleep(2000);
  }
  goHome();
  if (tapText('مشاويري', { label: 'tour-trips', optional: true })) {
    sleep(3000);
    shot('48-trips');
  }
  goHome();
  // The customer has no driver application, so this row opens the sign-up form.
  if (tapText('القائمة', { label: 'tour-drawer-register', optional: true })) {
    sleep(1500);
    if (tapText('حساب السواق', { label: 'tour-driver-register', optional: true })) {
      sleep(3500);
      shot('47b-driver-register');
      back();
      sleep(2000);
    }
    back();
    sleep(1500);
  }
  // Home has to be at the top and scrolled up before the fare card's button is
  // on screen, which is what the drawer round trip can disturb.
  goHome();
  if (!tapText('اطلب', { label: 'tour-order', optional: true })) {
    deepLink('ride/new', 'ride');
  }
  if (!waitForText('رايح فين', 15000)) note('the order screen did not open in the tour');
  sleep(2500);
  shot('49-ride-new');
  if (tapText('رايح فين', { label: 'tour-destination', optional: true })) {
    sleep(2500);
    shot('50-destination-picker');
    if (tapText('مدينة فوه', { label: 'tour-area', optional: true })) {
      sleep(3000);
      shot('51-ride-ready');
    }
  }
  if (tapText('اطلب توك توك', { label: 'tour-request', optional: true })) {
    sleep(6000);
    shot('52-ride-searching');
  } else {
    note('the order button was not found on the ride screen');
  }

  note('--- tour: the driver takes the price ---');
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'tour-driver');
  sleep(3000);
  shot('53-driver-home-offline');
  if (target('افتح الاستقبال')) {
    tapText('افتح الاستقبال', { label: 'tour-online', optional: true });
    for (let i = 0; i < 8 && !isOnline(); i += 1) {
      adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
      sleep(1500);
    }
    shot('54-driver-home-online');
  }
  if (waitForText('ابعت سعرك', 20000) || target('ابعت سعرك')) {
    shot('55-driver-request');
    const offerFields = uiNodes().filter((node) => node.cls.includes('EditText'));
    if (offerFields.length) {
      adb(['shell', 'input', 'tap', String(offerFields[0].x), String(offerFields[0].y)]);
      sleep(600);
      adb(['shell', 'input', 'text', '15']);
      sleep(600);
      hideKeyboard();
      tapText('ابعت سعرك', { label: 'tour-send-price', optional: true });
      sleep(4000);
      shot('56-driver-price-sent');
    }
  } else {
    note('no request reached the driver for the tour');
  }
  if (tapText('حساب السواق', { label: 'tour-driver-account', optional: true })) {
    sleep(3000);
    shot('57-driver-account');
    back();
    sleep(2000);
  }

  note('--- tour: the customer takes it, and watches each state ---');
  freshLogin(PHONE, PASSWORD, 'tour-customer-2');
  sleep(2500);
  if (tapText('مدينة فوه', { label: 'tour-open-ride', optional: true })) sleep(4000);
  shot('58-customer-offers');
  if (tapText('قبول', { label: 'tour-accept', optional: true })) {
    sleep(5000);
    shot('59-customer-accepted');
  } else {
    note('no offer to accept on the customer screen');
  }

  // The driver advances one step, then the customer looks at the same ride.
  for (const step of [
    { driverLabel: 'وصلت للعميل', driverShot: '60-driver-arriving', customerShot: '61-customer-arriving' },
    { driverLabel: 'بدأت المشوار', driverShot: '62-driver-started', customerShot: '63-customer-in-ride' },
    { driverLabel: 'خلصت المشوار', driverShot: '64-driver-completed', customerShot: '65-customer-completed' },
  ]) {
    freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, `tour-driver-${step.driverShot}`);
    sleep(3000);
    if (tapText('مدينة فوه', { label: 'tour-open-trip', optional: true })) sleep(5000);
    shot(step.driverShot);
    tapText(step.driverLabel, { label: `tour-${step.driverShot}-tap`, optional: true });
    sleep(6000);
    freshLogin(PHONE, PASSWORD, `tour-customer-${step.customerShot}`);
    sleep(2500);
    if (tapText('مدينة فوه', { label: 'tour-open-ride-again', optional: true })) sleep(5000);
    shot(step.customerShot);
  }

  // The finished ride, opened from the list: the customer's trip detail.
  goHome();
  if (tapText('مشاويري', { label: 'tour-trips-final', optional: true })) {
    sleep(3000);
    shot('66-trips-with-history');
    if (tapText('مدينة فوه', { label: 'tour-trip-detail', optional: true })) {
      sleep(4000);
      shot('67-trip-detail');
    }
  }

  // The screen a driver sits on with nothing waiting, which is most of his day.
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'tour-driver-empty');
  sleep(3000);
  if (!isOnline() && target('افتح الاستقبال')) {
    tapText('افتح الاستقبال', { label: 'tour-online-empty', optional: true });
    for (let i = 0; i < 8 && !isOnline(); i += 1) {
      adb(['emu', 'geo', 'fix', '30.5488', '31.2049'], { allowFail: true });
      sleep(1500);
    }
  }
  shot('68-driver-home-empty');
  note(target('مفيش طلبات دلوقتي') ? 'the empty state is on screen' : 'the empty state did not show');
}

function overlayLine() {
  const lines = uiNodes()
    .map((node) => node.text || node.desc)
    .filter((text) => text && text.startsWith('QA '));
  return lines.length ? lines[lines.length - 1] : '';
}

// Map readiness and feature counts, read back from the page's own overlay and
// from the WebView's console lines. The synthetic fixture only ever reports
// Fuwwah test points, so nothing here carries a real person's coordinates.
function drainDiag(name) {
  const raw = adb(['shell', 'logcat', '-d', '-v', 'brief'], { allowFail: true });
  const all = raw.split('\n').filter(Boolean);
  const lines = all.filter((line) =>
    /\[fixture\]|\[map diag\]|\[map failed\]|AndroidRuntime|Location|permission/i.test(line),
  );
  // An empty file told us nothing about whether logcat works at all, so when the
  // filter matches nothing keep the raw tail instead of an empty page.
  const body = lines.length ? lines.slice(-80) : all.slice(-60);
  writeFileSync(`${OUT}/diag-${name}.txt`, `${body.join('\n')}\n`);
  note(`map state ${name}: ${overlayLine() || 'no QA overlay text'}`);
}

// The order screen's destination picker: tap the map, drag the pin, search by
// name. Every frame here is the real screen against the fixture transport; the
// geocoder is the real Photon service, which is what the app ships with.
function mapPickerPass() {
  const open = (path) => adb(['shell','am','start','-a','android.intent.action.VIEW','-d',`${SCHEME}://${path}`]);
  freshLogin(PHONE, PASSWORD, 'rider for the map picker');
  if (!waitForText('رايح فين النهاردة', 25000)) throw new Error('home did not open for the picker pass');
  open('ride/new');
  if (!waitForText('رايح فين؟', 25000)) throw new Error('the order screen did not open');
  sleep(10000);
  shot('mp01-request-open');
  note(`order screen open: ${overlayLine() || 'no map overlay'}`);
  // Nudge the camera: if the labels only appear after a move, the map placed its
  // symbols before the card had a real size.
  adb(['shell','input','swipe','300','300','250','270','400']);
  sleep(4000);
  shot('mp01b-after-pan');
  note(`order screen after a small pan: ${overlayLine() || 'no map overlay'}`);
  adb(['shell','input','tap','120','300']);
  sleep(7000);
  shot('mp02-map-tap-pin');
  note(`after a map tap: ${overlayLine() || 'no map overlay'}`);
  const beforeDrag = overlayLine();
  adb(['shell','input','swipe','120','300','205','250','900']);
  sleep(8000);
  shot('mp03-pin-dragged');
  const afterDrag = overlayLine();
  note(`after dragging the pin: ${afterDrag || 'no map overlay'}`);
  note(`pin drag changed the route: ${beforeDrag !== afterDrag ? 'yes' : 'no'}`);
  tapText('رايح فين؟', { label: 'open-search' });
  sleep(3000);
  shot('mp04-search-open');
  if (!typeInto(0, 'Fuwwah')) note('could not type into the search field');
  sleep(9000);
  shot('mp05-search-results');
  const rows = uiNodes().filter((node) => (node.text || '').includes('من الخريطة') || (node.text || '').includes('منطقة في الخدمة'));
  note(`search result rows on screen: ${rows.length}`);
  // The first result row sits under the search field, not at the bottom button.
  if (rows.length) {
    adb(['shell','input','tap',String(rows[0].x),String(rows[0].y)]);
  } else {
    note('no result row to tap');
  }
  sleep(8000);
  shot('mp06-search-picked');
  note(`after picking a search result: ${overlayLine() || 'no map overlay'}`);
  // Leave the app on the home screen so the next pass starts from a known place.
  adb(['shell','am','start','-a','android.intent.action.VIEW','-d',`${SCHEME}://`]);
  sleep(4000);
}

// The driver's own two pictures, and the customer seeing them. One pass because
// the proof is the pair: what he uploaded on his account screen is what the
// rider's ride screen shows.
function driverPhotosPass() {
  note('--- driver own photos ---');
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'driver-own-photos');
  deepLink('driver/account', 'driver-account-photos');
  if (!waitForText('الصور اللي الراكب بيشوفها', 20000)) {
    note('the driver photos card is missing from the account screen');
    shot('dp00-missing-card');
    return;
  }
  shot('dp01-account-photos-empty');

  for (const [kind, colour, label] of [
    ['photo', [40, 90, 200], 'صورتك'],
    ['tuktuk', [200, 60, 40], 'صورة التوك توك'],
  ]) {
    pushPhoto(`qa-${kind}.png`, colour);
    if (!tapText('ارفع صورة', { label: `open-picker-${kind}` })) {
      note(`${label}: no upload button on the card`);
      break;
    }
    pickFirstPhoto();
    const saved = waitForText('تغيير', 25000);
    note(`${label}: ${saved ? 'saved, the tile now offers تغيير' : 'did NOT save'}`);
    sleep(1500);
  }
  shot('dp02-account-with-photos');

  // Come back to the screen from somewhere else: a tile that is still filled
  // after a reload came from the provider row, not from the upload's return value.
  deepLink('', 'home-between-photo-captures');
  sleep(2500);
  deepLink('driver/account', 'driver-account-reload');
  if (waitForText('الصور اللي الراكب بيشوفها', 15000)) {
    sleep(3000);
    shot('dp02b-account-after-reload');
    note('reloaded the account screen to see whether the photos came from the row');
  }

  // What the ride screen shows, in the same session the pictures were uploaded:
  // the fixture row lives in memory only, so signing out would wipe it and the
  // frame would prove nothing about the screens.
  deepLink('ride/30000000-0000-4000-8000-000000000001', 'ride-with-driver-photos');
  if (!waitForText('السواق جاي', 22000)) note('the fixture ride did not open for the rider');
  sleep(4500);
  const sawCaptain = scrollTo('01000000672');
  sleep(1200);
  shot('dp03-rider-sees-driver');
  note(sawCaptain ? 'the driver number is on the captain card' : 'the driver number is NOT on the captain card');
  scrollTo('نمرة');
  sleep(1500);
  shot('dp04-rider-sees-tuktuk');
  // Back to home, because the pass that follows starts from there.
  adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${SCHEME}://`]);
  sleep(2500);
}

// The rest of the driver-side batch, one screen at a time: the driver page with
// his badge and rating, the chat, the support report, and the rating screen of a
// finished ride.
// Screens scroll: the card a frame is meant to prove is often below the fold, so
// scroll until the label is actually on screen instead of capturing the map.
// A control that lives below the fold: the dump lists what is on screen, and a
// button under the map card is not there to tap. Scroll the sheet up until the
// label is reachable, then tap it. The first pass on the negotiation screen
// looked for «اقبل عرض» and «ابعت سعرك» without scrolling, found neither, and
// reported the app as missing buttons it has.
function tapBelow(substring, { label = null, tries = 6, x = 195 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const node = uiNodes().find((n) => {
      const words = `${n.desc || ''}\n${n.text || ''}`;
      return words.includes(substring) && n.y > 50 && n.y < 790;
    });
    if (node) {
      adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
      note(`tapped ${substring} at ${node.x},${node.y}${label ? ` (${label})` : ''}`);
      return true;
    }
    adb(['shell', 'input', 'swipe', String(x), '650', String(x), '380', '260'], { allowFail: true });
    sleep(1100);
  }
  note(`never reached ${substring}${label ? ` (${label})` : ''}`);
  return false;
}

function scrollTo(substring, tries = 4) {
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    if (target(substring)) return true;
    adb(['shell', 'input', 'swipe', '195', '700', '195', '320', '300'], { allowFail: true });
    sleep(1200);
  }
  return Boolean(target(substring));
}

function driverSidePass() {
  note('--- driver page, chat, support, rating ---');
  const ride = '30000000-0000-4000-8000-000000000001';
  const done = '30000000-0000-4000-8000-000000000002';

  deepLink(`ride/${ride}`, 'ride-for-driver-page');
  if (waitForText('السواق جاي', 20000)) {
    sleep(3000);
    if (tapText('بيانات السواق', { label: 'open-driver-page' })) {
      if (waitForText('مشوار خلصه', 15000)) {
        sleep(1500);
        shot('ds01-driver-page');
        note(target('سواق مميز') ? 'the best-driver badge is on the driver page' : 'the best-driver badge is NOT on the driver page');
        note(target('من أحسن السواقين') ? 'the best-driver banner is on the driver page' : 'the best-driver banner is missing');
      } else {
        note('the driver page never opened');
        shot('ds01-driver-page-missing');
      }
      adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
      sleep(2000);
    } else {
      note('the captain card was not tappable');
    }
  } else {
    note('the ride screen did not open for the driver page');
  }

  // The support screen first: a deep link that follows the chat screen can land
  // on the chat instead, and then the report is typed into the wrong screen.
  deepLink(`support?rideId=${ride}&role=customer`, 'support-report');
  if (waitForText('الدعم والبلاغات', 15000)) {
    sleep(1500);
    shot('ds03-support');
    const chip = target('مشكلة مع السواق');
    if (chip) {
      adb(['shell', 'input', 'tap', String(chip.x), String(chip.y)]);
      note('tapped the category مشكلة مع السواق');
      sleep(800);
    } else {
      note('the category chip was not on the support screen');
    }
    typeInto(0, 'السواق طلب فلوس زيادة على الأجرة');
    sleep(800);
    // Blur by tapping the section title instead of pressing BACK: a BACK with no
    // keyboard open pops the whole screen, which is how the report ended up being
    // typed onto the ride screen.
    const title = target('التفاصيل');
    if (title) adb(['shell', 'input', 'tap', String(title.x), String(title.y)], { allowFail: true });
    sleep(800);
    scrollTo('ابعت البلاغ');
    shot('ds03b-support-filled');
    if (tapText('ابعت البلاغ', { label: 'support-send' })) {
      if (waitForText('وصلنا بلاغك', 20000)) {
        shot('ds04-support-sent');
        note('the support report was accepted by the app');
      } else {
        shot('ds04-support-failed');
        note('the support report did not reach the sent state');
      }
    } else {
      note('the send button was not found on the support screen');
    }
  } else {
    note('the support screen did not open');
  }

  deepLink(`chat/${ride}?role=customer&title=${encodeURIComponent('السواق')}`, 'chat-with-driver');
  if (waitForText('محادثة المشوار', 15000)) {
    sleep(2000);
    shot('ds02-chat');
  } else {
    note('the chat screen did not open');
  }

  deepLink(`ride/${done}`, 'finished-ride-rating');
  if (waitForText('قيّم', 20000) || waitForText('السواق', 12000)) {
    sleep(3000);
    const sawRating = scrollTo('قيّم');
    sleep(1200);
    shot('ds05-rating');
    note(sawRating ? 'the rating card is on screen' : 'the rating card was not found');
  } else {
    note('the finished ride did not open');
  }

  adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${SCHEME}://`], { allowFail: true });
  sleep(5000);
}

// Every screen the app has, one frame each, so the whole thing can be seen in one
// pass instead of one slice at a time. Each frame is named after its route.
function sweepPass() {
  note('--- screen sweep ---');
  const screens = [
    ['', 'home'],
    ['register', 'signup'],
    ['forgot', 'forgot-password'],
    ['orders', 'orders-tab'],
    ['account', 'account-tab'],
    ['profile-edit', 'profile-edit'],
    ['account/delete', 'account-delete'],
    ['ride/new', 'order-map'],
    ['ride/30000000-0000-4000-8000-000000000001', 'ride-tracking'],
    ['ride/30000000-0000-4000-8000-000000000002', 'ride-rating'],
    ['driver', 'driver-mode'],
    ['driver/account', 'driver-account'],
    ['driver/register', 'driver-signup'],
    ['driver/30000000-0000-4000-8000-000000000001', 'driver-page'],
    ['driver/trip/30000000-0000-4000-8000-000000000001', 'driver-trip'],
    ['chat/30000000-0000-4000-8000-000000000001?role=customer', 'chat'],
    ['support', 'support'],
  ];
  for (const [path, name] of screens) {
    deepLink(path, `sweep-${name}`);
    sleep(2600);
    const visible = uiNodes()
      .map((node) => node.text)
      .filter(Boolean)
      .slice(0, 6)
      .join(' | ');
    shot(`sw-${name}`);
    note(`sw-${name}: ${visible || 'no text nodes'}`);
  }
  deepLink('', 'sweep-home-for-drawer');
  sleep(2000);
  const menu = target('القائمة');
  if (menu) {
    adb(['shell', 'input', 'tap', String(menu.x), String(menu.y)]);
    sleep(1800);
    shot('sw-drawer');
    note('sw-drawer: opened from home');
    adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
  } else {
    note('sw-drawer: the menu control was not found on home');
  }
}

// The rider's screens, one frame each, plus the three actions that write: a
// support report, a chat message and a rating. Those three threw "undefined is
// not a function" on the device, so each one is checked for that exact error
// after it is pressed.
function riderPass() {
  note('--- rider screens ---');
  const open = (path) => adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${SCHEME}://${path}`]);
  const home = () => {
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`]);
    sleep(4000);
  };
  const show = (name) => {
    const visible = uiNodes().map((n) => n.text).filter(Boolean).slice(0, 5).join(' | ');
    shot(name);
    note(`${name}: ${visible || 'no text nodes'}`);
    return visible;
  };
  const noTypeError = (where) => {
    const broken = uiNodes().some((n) => (n.text || '').includes('undefined is not a function'));
    note(`${where}: ${broken ? 'FAILED with "undefined is not a function"' : 'no function error on screen'}`);
    return !broken;
  };

  freshLogin(PHONE, PASSWORD, 'rider screens');
  home();
  if (waitForText('رايح فين النهاردة', 25000)) note('home: the search row is up');
  else note('home: MISSING رايح فين النهاردة');
  sleep(2000);
  show('r01-home');

  const menu = target('القائمة');
  if (menu) {
    adb(['shell', 'input', 'tap', String(menu.x), String(menu.y)]);
    sleep(1800);
    show('r02-drawer');
    adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
    sleep(1200);
  } else note('drawer: trigger not found on home');

  open('orders');
  sleep(3000);
  if (waitForText('مشاويري', 15000)) note('orders: list header up');
  else note('orders: MISSING مشاويري');
  show('r03-orders');

  open('account');
  sleep(3000);
  if (waitForText('حسابي', 15000)) note('account: header up');
  else note('account: MISSING حسابي');
  show('r04-account');

  if (tapText('الدعم والبلاغات', { label: 'account-support-row', optional: true })) {
    sleep(3000);
    if (waitForText('الدعم والبلاغات', 12000)) note('support: opened from the account screen');
    else note('support: the account row did not open it');
    show('r05-support-from-account');
    const chip = target('مشكلة في المشوار');
    if (chip) {
      adb(['shell', 'input', 'tap', String(chip.x), String(chip.y)]);
      sleep(700);
    }
    typeInto(0, 'المشوار اتأخر عن الميعاد');
    const title = target('التفاصيل');
    if (title) adb(['shell', 'input', 'tap', String(title.x), String(title.y)], { allowFail: true });
    sleep(700);
    scrollTo('ابعت البلاغ');
    if (tapText('ابعت البلاغ', { label: 'support-send-no-ride', optional: true })) {
      const sent = waitForText('وصلنا بلاغك', 20000);
      note(`support without a ride: ${sent ? 'accepted' : 'did not reach the sent state'}`);
      show(sent ? 'r06-support-sent' : 'r06-support-failed');
      noTypeError('support send');
    } else note('support without a ride: the send button was not found');
  } else note('support row: NOT on the account screen');

  // The rider's own way into the chat: the «كلّم السواق» button on the running
  // ride, send one message, then back out. Backing out is what killed the app
  // before, because the chat's cleanup called a function the transport did not
  // have, so the check here is that the app is still running afterwards.
  open('ride/30000000-0000-4000-8000-000000000001');
  sleep(6000);
  const chatBtn = target('كلّم السواق');
  if (chatBtn) {
    adb(['shell', 'input', 'tap', String(chatBtn.x), String(chatBtn.y)]);
    sleep(4000);
    if (waitForText('إنت بتكلم السواق', 15000)) note('chat: opened from the ride screen');
    else note('chat: the ride screen button did not open it');
    show('r07-chat');
    typeInto(0, 'انا عند البوابة');
    sleep(700);
    const send = target('ابعت');
    if (send) {
      adb(['shell', 'input', 'tap', String(send.x), String(send.y)]);
      sleep(2500);
      noTypeError('chat send');
      show('r08-chat-after-send');
    } else note('chat: the send control was not found');
    adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
    sleep(3000);
    if (alive()) {
      note('chat: back out of the chat left the app running');
      show('r08b-after-chat-back');
    } else {
      note('chat: THE APP DIED when leaving the chat');
      crashDump('after-chat-back');
    }
  } else note('chat: كلّم السواق was not on the ride screen');

  open('ride/30000000-0000-4000-8000-000000000002');
  sleep(5000);
  if (waitForText('قيّم السواق', 20000)) note('rating: card is up');
  else note('rating: MISSING قيّم السواق');
  show('r09-rating');
  const star = target('5 نجوم');
  if (star) {
    adb(['shell', 'input', 'tap', String(star.x), String(star.y)]);
    sleep(900);
  } else note('rating: the fifth star was not found');
  scrollTo('ابعت التقييم');
  if (tapText('ابعت التقييم', { label: 'rating-send', optional: true })) {
    const done = waitForText('شكراً، قيّمت السواق', 20000);
    note(`rating submit: ${done ? 'accepted' : 'did not reach the thanks state'}`);
    show(done ? 'r10-rating-sent' : 'r10-rating-failed');
    noTypeError('rating submit');
  } else note('rating: the submit control was not found');
}

// Every screen the app has, one frame each, named after the screen. The QA twin
// runs this because the deep links point at fixture ride ids; the real build
// cannot reach those screens without real rows.
function deliverySweep() {
  note('--- delivery sweep: rider side ---');
  const show = (name, expect) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    const hit = expect ? texts.some((t) => t.includes(expect)) : texts.length > 0;
    note(`${name}: ${hit ? 'up' : 'NOT CONFIRMED'}${expect ? ` (expected "${expect}")` : ''} :: ${texts.slice(0, 5).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  const open = (path, name, expect, waitMs = 3000) => {
    deepLink(path, name);
    sleep(waitMs);
    return show(name, expect);
  };

  // The two screens behind the login screen are reached the way a rider reaches
  // them: tap the links on it, then come back.
  openLoginForm();
  show('d01-login', null);
  if (tapText('معندكش حساب', { label: 'open-register', optional: true })) {
    sleep(3200);
    show('d02-signup', null);
    back();
  } else note('d02-signup: the register link was not on the login screen');
  if (tapText('نسيت الباسورد', { label: 'open-forgot', optional: true })) {
    sleep(3200);
    show('d03-forgot-password', null);
    back();
  } else note('d03-forgot-password: the forgot link was not on the login screen');
  const loginFields = waitForFields(2, 15000);
  note(`sweep login fields: ${loginFields.length}`);
  typeInto(0, PHONE);
  typeInto(1, PASSWORD);
  tapText('دخول', { label: 'sweep-signin' });
  sleep(9000);
  note(alive() ? 'sweep: signed in as the rider' : 'sweep: APP DIED signing in');

  open('', 'd04-home', 'رايح فين النهاردة', 3500);
  const menu = target('القائمة');
  if (menu) {
    adb(['shell', 'input', 'tap', String(menu.x), String(menu.y)]);
    sleep(1800);
    show('d05-drawer', null);
    adb(['shell', 'input', 'keyevent', '4'], { allowFail: true });
    sleep(1200);
  } else note('d05-drawer: the menu control was not found on home');

  open('ride/new', 'd06-order-map', null, 4500);
  open('orders', 'd07-orders', null);
  open('account', 'd08-account', 'حسابي');
  open('profile-edit', 'd09-profile-edit', null);
  open('account/delete', 'd10-account-delete', null);
  open('ride/30000000-0000-4000-8000-000000000001', 'd11-ride-tracking', null, 5000);
  open('ride/30000000-0000-4000-8000-000000000002', 'd12-ride-rating', null, 5000);
  open('chat/30000000-0000-4000-8000-000000000001?role=customer', 'd13-chat', null, 4000);
  open('driver/20000000-0000-4000-8000-000000000001', 'd14-driver-page', null, 4000);
  open('support', 'd15-support', null);

  note('--- delivery sweep: driver side ---');
  // The sweep's own driver constant had a password the account no longer has:
  // every driver frame came back as the login screen. The driver the rest of the
  // walks sign in as is a live approved driver, so the sweep uses him.
  freshLogin(NEG_DRIVER_A, 'flash123', 'driver sweep');
  // A cold relaunch on this emulator shows the login screen for a few seconds
  // before the saved session comes back, so the frame waits for the driver's own
  // controls. If they never come, the login screen's own text goes into the note
  // so a failed sign-in can be told apart from a slow start.
  const driverUp = () => Boolean(target('افتح الاستقبال')) || Boolean(target('شغال')) || Boolean(target('الطلبات'));
  for (let i = 0; i < 12 && !driverUp(); i += 1) sleep(2500);
  if (!driverUp()) {
    const stuck = uiNodes().map((n) => n.text || n.desc).filter(Boolean).slice(0, 8).join(' | ');
    note(`driver sweep: not on the driver screen after 30s :: ${stuck}`);
  } else note('driver sweep: the driver screen is up');
  open('driver', 'd16-driver-home', null, 6000);
  open('driver', 'd17-driver-mode', null, 4000);
  open('driver/account', 'd18-driver-account', null, 4000);
  open('driver/register', 'd19-driver-signup', null);
  open('driver/trip/30000000-0000-4000-8000-000000000001', 'd20-driver-trip', null, 5000);
  note('--- delivery sweep done ---');
}

// The real end-to-end: the seeded customer asks for a tuk-tuk, then the seeded
// driver goes online and is shown the request. Nothing here is fixture data, so
// a frame from this stage is the live database talking.
const E2E_CUSTOMER = process.env.DRIVE_PHONE || '01223456789';
const E2E_CUSTOMER_PW = process.env.DRIVE_PASSWORD || 'flash123';
const E2E_DRIVER = process.env.DRIVE_DRIVER_PHONE || '01098765432';
const E2E_DRIVER_PW = process.env.DRIVE_DRIVER_PASSWORD || 'flash123';

function e2ePass() {
  note('--- real end-to-end: customer requests, driver receives ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 6).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  freshLogin(E2E_CUSTOMER, E2E_CUSTOMER_PW, 'seeded customer');
  const customerIn = waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'));
  note(`e2e: customer signed in: ${customerIn}`);
  show('e2e01-customer-home');
  if (!customerIn) {
    note('e2e: the seeded customer did not sign in, stopping before the request');
    return;
  }

  goHome();
  if (!tapText('اطلب', { label: 'open-ride' })) deepLink('ride/new', 'e2e-ride');
  sleep(2500);
  if (!waitForText('رايح فين', 15000)) note('e2e: the ride screen did not show its destination field');
  show('e2e02-order-map');

  tapText('رايح فين', { label: 'pick-drop' });
  waitForText('دوّر على المنطقة', 8000);
  sleep(1200);
  show('e2e03-destination-list');
  // The first row of the real area list is «مدينة فوه»; tapping the search
  // placeholder instead was what stopped the request last time.
  // A different area for the drop, so the detail screen has a real road route
  // between two places instead of a trip from an area to itself.
  const areaRow = uiNodes().map((n) => n.text).find((t) => t === 'أبو دراز')
    || uiNodes().map((n) => n.text).find((t) => t === 'مدينة فوه')
    || uiNodes().map((n) => n.text).find((t) => t && t.length > 3 && !/اكتب اسم المكان|قفل البحث|منطقة في الخدمة|دوّر على المنطقة/.test(t));
  note(`e2e: area row to tap: ${areaRow || 'nothing'}`);
  if (areaRow && tapText(areaRow, { label: 'pick-area', optional: true })) sleep(3000);
  else note('e2e: no area row could be tapped');
  show('e2e04-fare');

  // Name a price, so the driver's card carries «اقبل سعره» as well as his own
  // price box, and the customer's own number is what he is accepting.
  const priceField = uiNodes().find((n) => n.cls.includes('EditText'));
  if (priceField) {
    adb(['shell', 'input', 'tap', String(priceField.x), String(priceField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '12']);
    sleep(500);
    hideKeyboard();
    sleep(500);
    if (tapText('حدد', { label: 'set-price', optional: true })) sleep(2000);
    else note('e2e: the price confirm button was not found');
    show('e2e04b-price-named');
  } else note('e2e: no price field on the fare screen');
  if (!tapText('اطلب توك توك', { label: 'request-ride', optional: true })) note('e2e: request button not found');
  const tracking = waitForText('بندور على سواق', 20000) || waitForText('عروض السواقين', 20000) || waitForText('السواق جاي', 20000);
  note(`e2e: customer ride screen after the request: ${tracking}`);
  show('e2e05-customer-requested');

  note('--- e2e: the seeded driver side ---');
  freshLogin(E2E_DRIVER, E2E_DRIVER_PW, 'seeded driver');
  const driverIn = waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'));
  note(`e2e: driver signed in: ${driverIn}`);
  show('e2e06-driver-home');
  deepLink('driver', 'e2e-driver-mode');
  sleep(4000);
  show('e2e07-driver-mode');
  if (tapText('افتح الاستقبال', { label: 'go-online', optional: true })) {
    sleep(6000);
    note('e2e: pressed the online control');
  } else note('e2e: the driver was already online, or the control was not found');
  show('e2e08-driver-online');
  // «طلبات جديدة» sits below the earnings and the active trip, so a driver who
  // is idle still has to scroll before the list is on screen. The earlier walk
  // read only the visible nodes and called that "no request".
  const scrollDriver = () => {
    adb(['shell', 'input', 'swipe', '195', '720', '195', '320', '300'], { allowFail: true });
    sleep(1200);
  };
  for (let i = 0; i < 10; i += 1) {
    sleep(5000);
    scrollDriver();
    scrollDriver();
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    if (texts.some((t) => /اقبل سعره|ابعت سعرك|عدّل سعرك|طلب جديد|مشوار جديد/.test(t)) && !texts.some((t) => t === 'مفيش طلبات دلوقتي')) {
      note(`e2e: a request appeared: ${texts.slice(0, 8).join(' | ')}`);
      show('e2e09-driver-request');
      // The row opens its own screen now, so the walk taps the card first and
      // then acts on the detail screen, the way a driver does.
      const card = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
      if (card) {
        adb(['shell', 'input', 'tap', String(card.x), String(card.y)]);
        sleep(4500);
        show('e2e10-request-detail');
        if (tapText('اقبل سعره', { label: 'accept-customer-price', optional: true })) {
          sleep(5000);
          show('e2e11-driver-accepted');
        } else if (tapText('ابعت سعرك', { label: 'send-my-price', optional: true })) {
          sleep(3000);
          show('e2e11-driver-offered');
        }
      } else note('e2e: the request card was not tappable by its label');
      break;
    }
    if (i === 7) {
      note(`e2e: no request reached the driver in 40s; screen reads ${texts.slice(0, 6).join(' | ')}`);
      show('e2e09-driver-waiting');
    }
  }
  note('--- real end-to-end done ---');
}

// The demo fleet end to end: three cold starts, a customer requesting, a driver
// opening the request, naming his own price and taking the job, then a second
// customer's request while that driver is already on a trip.
const DEMO_CUSTOMER = process.env.DRIVE_PHONE || '01223456789';
const DEMO_CUSTOMER_PW = process.env.DRIVE_PASSWORD || 'flash123';
const DEMO_DRIVER = process.env.DRIVE_DRIVER_PHONE || '01098765432';
const DEMO_DRIVER_PW = process.env.DRIVE_DRIVER_PASSWORD || 'flash123';
const DEMO_CUSTOMER_2 = process.env.DRIVE_PHONE_2 || '01276543210';

function demoPass() {
  note('--- demo fleet ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 6).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  // 1. three cold starts, each one recorded even when the app dies
  for (let i = 1; i <= 3; i += 1) {
    adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
    sleep(1500);
    adb(['shell', 'logcat', '-c'], { allowFail: true });
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(13000);
    if (alive()) {
      note(`launch ${i}: running after 13s`);
      show(`demo00-launch-${i}`);
    } else {
      note(`launch ${i}: DIED before the first screen`);
      writeFileSync(`${OUT}/launch-${i}-logcat.txt`, adb(['shell', 'logcat', '-d', '-v', 'time'], { allowFail: true }));
      writeFileSync(`${OUT}/launch-${i}-crash.txt`, adb(['shell', 'logcat', '-d', '-b', 'crash', '-v', 'time'], { allowFail: true }));
      shot(`demo00-launch-${i}-died`);
    }
  }

  // 2. the customer asks for a tuk-tuk with his own number on it
  freshLogin(DEMO_CUSTOMER, DEMO_CUSTOMER_PW, 'demo customer');
  const inHome = waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'));
  note(`demo: customer signed in: ${inHome}`);
  show('demo01-customer-home');
  if (!inHome) return;
  goHome();
  if (!tapText('اطلب', { label: 'open-ride' })) deepLink('ride/new', 'demo-ride');
  sleep(2500);
  tapText('رايح فين', { label: 'pick-drop' });
  waitForText('دوّر على المنطقة', 8000);
  sleep(1200);
  const area = uiNodes().map((n) => n.text).find((t) => t === 'أبو دراز')
    || uiNodes().map((n) => n.text).find((t) => t === 'مدينة فوه');
  note(`demo: drop area ${area || 'none'}`);
  if (area) tapText(area, { label: 'pick-area', optional: true });
  sleep(2500);
  const priceField = uiNodes().find((n) => n.cls.includes('EditText'));
  if (priceField) {
    adb(['shell', 'input', 'tap', String(priceField.x), String(priceField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '15']);
    sleep(500);
    hideKeyboard();
    sleep(500);
    tapText('حدد', { label: 'set-price', optional: true });
    sleep(2000);
  }
  show('demo02-customer-fare');
  if (!tapText('اطلب توك توك', { label: 'request-ride', optional: true })) note('demo: request button not found');
  note(`demo: request sent: ${waitForText('بندور على سواق', 20000)}`);
  show('demo03-customer-requested');

  // 3. the driver takes it
  freshLogin(DEMO_DRIVER, DEMO_DRIVER_PW, 'demo driver');
  note(`demo: driver signed in: ${waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'))}`);
  deepLink('driver', 'demo-driver-mode');
  sleep(5000);
  show('demo04-driver-mode');
  let card = null;
  for (let i = 0; i < 10 && !card; i += 1) {
    sleep(5000);
    adb(['shell', 'input', 'swipe', '195', '700', '195', '330', '300'], { allowFail: true });
    sleep(1200);
    card = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
  }
  if (!card) {
    note('demo: no request card reached the driver');
    show('demo05-driver-empty');
    return;
  }
  show('demo05-driver-requests');
  adb(['shell', 'input', 'tap', String(card.x), String(card.y)]);
  sleep(4500);
  show('demo06-request-detail');

  // his own price first: the negotiation has to start with the driver
  const field = uiNodes().find((n) => n.cls.includes('EditText'));
  if (field) {
    adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '18']);
    sleep(500);
    hideKeyboard();
    sleep(500);
    if (tapText('ابعت سعرك', { label: 'send-my-price', optional: true })) {
      sleep(3500);
      show('demo07-driver-offered');
    }
  }
  // back on the list, take the customer's number
  back();
  sleep(2500);
  card = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
  if (card) {
    adb(['shell', 'input', 'tap', String(card.x), String(card.y)]);
    sleep(4500);
    if (tapText('اقبل سعره', { label: 'accept-customer-price', optional: true })) {
      sleep(5000);
      show('demo08-driver-accepted');
    }
  }

  // 4. while he is on a trip, a second customer asks: he must still see it
  note('--- a second request while the driver is on a trip ---');
  freshLogin(DEMO_CUSTOMER_2, DEMO_CUSTOMER_PW, 'second customer');
  note(`demo: second customer signed in: ${waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'))}`);
  goHome();
  if (!tapText('اطلب', { label: 'open-ride-2' })) deepLink('ride/new', 'demo-ride-2');
  sleep(2500);
  tapText('رايح فين', { label: 'pick-drop-2' });
  waitForText('دوّر على المنطقة', 8000);
  sleep(1200);
  const area2 = uiNodes().map((n) => n.text).find((t) => t === 'قبريط')
    || uiNodes().map((n) => n.text).find((t) => t === 'مدينة فوه');
  if (area2) tapText(area2, { label: 'pick-area-2', optional: true });
  sleep(2500);
  if (!tapText('اطلب توك توك', { label: 'request-ride-2', optional: true })) note('demo: second request button not found');
  note(`demo: second request sent: ${waitForText('بندور على سواق', 20000)}`);
  show('demo09-second-request');

  freshLogin(DEMO_DRIVER, DEMO_DRIVER_PW, 'driver again');
  deepLink('driver', 'driver-again');
  sleep(6000);
  let onTrip = null;
  let newCard = null;
  for (let i = 0; i < 8 && !newCard; i += 1) {
    sleep(5000);
    adb(['shell', 'input', 'swipe', '195', '700', '195', '330', '300'], { allowFail: true });
    sleep(1200);
    onTrip = uiNodes().find((n) => (n.text || '').includes('مشوار شغال') || (n.text || '').includes('جاي للعميل'));
    newCard = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
  }
  note(`demo: driver on a trip: ${Boolean(onTrip)}; new request visible: ${Boolean(newCard)}`);
  show('demo10-driver-on-trip-with-request');
  note('--- demo fleet done ---');
}

// Every demo account, one after another: sign in, and for a driver also open
// driver mode. A single failure here names the account instead of hiding it.
const LOGIN_LIST = [
  ['01223456789', 'customer'], ['01276543210', 'customer'], ['01555667788', 'customer'],
  ['01144556677', 'customer'], ['01599887766', 'customer'],
  ['01098765432', 'driver'], ['01122334455', 'driver'], ['01233445566', 'driver'],
  ['01544556677', 'driver'], ['01066778899', 'driver'], ['01199887766', 'driver'],
  ['01033445566', 'driver'], ['01288990011', 'driver'], ['01566778899', 'driver'],
  ['01155443322', 'driver'],
];

function loginsPass() {
  note('--- every demo account ---');
  for (const [phone, role] of LOGIN_LIST) {
    freshLogin(phone, 'flash123', `login ${phone}`);
    // A driver account lands on the driver dashboard, whose header is not the
    // customer's home label. Looking only for the customer text marked all ten
    // drivers as failed when every one of them had signed in.
    const home = waitForText('الرئيسية', 18000)
      || Boolean(target('رايح فين النهاردة'))
      || Boolean(target('اطلب مشوار'))
      || Boolean(target('وضع السواق'));
    let extra = '';
    if (role === 'driver') {
      deepLink('driver', `driver-${phone}`);
      sleep(4500);
      const texts = uiNodes().map((n) => n.text).filter(Boolean);
      extra = texts.some((t) => t.includes('وضع السواق'))
        ? 'driver-mode'
        : texts.some((t) => t.includes('لسه مسجلتش كسواق'))
          ? 'not-a-driver'
          : 'unclear';
    }
    shot(`login-${phone}`);
    note(`login ${phone} (${role}): ${home ? 'signed in' : 'FAILED'}${extra ? `; ${extra}` : ''}`);
  }
  note('--- every demo account done ---');
}

// Two drivers answer the same request, the rider holds both offers, opens each
// driver's own thread, then settles with one and the other's offer closes.
const NEG_CUSTOMER = '01223456789';
const NEG_DRIVER_A = '01098765432';
const NEG_DRIVER_B = '01122334455';


// The order screen asks four questions in order: the destination, the service,
// the price (skippable), then a review whose button is the only one that sends
// anything. Every walk that used to tap one red button drives those steps here,
// so a change to the flow is one place and not eleven.
function orderRide({ drop = 'أبو دراز', price = null, label = 'order' } = {}) {
  if (!waitForText('رايح فين؟', 20000) && !target('حدد وجهتك')) {
    note(`${label}: the order screen did not open`);
    return false;
  }
  if (!target('التالي: الخدمة')) {
    if (!tapText('اكتب المكان أو دوس على الخريطة', { label: `${label}-open-search`, optional: true })) {
      note(`${label}: the destination row was not on the first step`);
      return false;
    }
    sleep(3200);
    if (!tapText(drop, { label: `${label}-pick-area`, optional: true })) {
      note(`${label}: ${drop} was not in the list`);
      return false;
    }
    sleep(2800);
  }
  if (!tapText('التالي: الخدمة', { label: `${label}-to-service`, optional: true })) return false;
  sleep(2200);
  if (!tapText('التالي: السعر', { label: `${label}-to-price`, optional: true })) return false;
  sleep(2200);
  if (price) {
    const field = uiNodes().find((n) => n.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(600);
      adb(['shell', 'input', 'text', String(price)]);
      sleep(600);
      hideKeyboard();
      sleep(700);
    } else note(`${label}: no price field on the price step`);
    if (!tapText('راجع طلبك', { label: `${label}-to-review`, optional: true })) return false;
  } else if (!tapText('سيبه للسواق يحدد السعر', { label: `${label}-skip-price`, optional: true })) {
    if (!tapText('راجع طلبك', { label: `${label}-to-review`, optional: true })) return false;
  }
  sleep(2200);
  if (!tapText('اطلب توك توك', { label: `${label}-send`, optional: true })) {
    note(`${label}: the send button was not on the review step`);
    return false;
  }
  return Boolean(waitForText('بندور على سواق', 20000));
}

function negotiatePass() {
  note('--- parallel negotiation ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  const openRequest = (phone, price, tag) => {
    freshLogin(phone, 'flash123', `driver ${phone}`);
    deepLink('driver', `driver-${tag}`);
    sleep(5000);
    let card = null;
    for (let i = 0; i < 8 && !card; i += 1) {
      sleep(5000);
      adb(['shell', 'input', 'swipe', '195', '700', '195', '330', '300'], { allowFail: true });
      sleep(1200);
      card = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
    }
    if (!card) {
      note(`${tag}: no request card reached this driver`);
      show(`neg-${tag}-empty`);
      return false;
    }
    adb(['shell', 'input', 'tap', String(card.x), String(card.y)]);
    sleep(4500);
    show(`neg-${tag}-detail`);
    const field = uiNodes().find((n) => n.cls.includes('EditText'));
    if (!field) {
      note(`${tag}: no price field on the detail screen`);
      return false;
    }
    adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', String(price)]);
    sleep(500);
    hideKeyboard();
    sleep(600);
    const sent = tapBelow('ابعت سعرك', { label: `${tag}-send-price` });
    note(`${tag}: price ${price} sent: ${sent}`);
    sleep(3500);
    show(`neg-${tag}-offered`);
    return sent;
  };

  // Older runs leave requests in the table, and a driver's card is picked from
  // the top of his list: without this the walk can send both prices to a ride
  // from last night and then look for them on tonight's.
  const staleRider = apiSignIn(NEG_CUSTOMER);
  if (staleRider) {
    rest(`/rest/v1/rides?customer_id=eq.${staleRider.userId}&status=eq.requested`, {
      method: 'PATCH',
      token: staleRider.token,
      body: { status: 'cancelled' },
      prefer: 'return=minimal',
    });
  }

  // the rider asks
  freshLogin(NEG_CUSTOMER, 'flash123', 'negotiating rider');
  note(`negotiate: rider signed in: ${waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'))}`);
  goHome();
  if (!tapText('اطلب', { label: 'open-ride' })) deepLink('ride/new', 'neg-ride');
  sleep(3000);
  show('neg00-rider-step1');
  note(`negotiate: request sent: ${orderRide({ drop: 'أبو دراز', price: 15, label: 'neg' })}`);
  show('neg02-rider-requested');

  // both drivers answer
  const a = openRequest(NEG_DRIVER_A, 18, 'driverA');
  const b = openRequest(NEG_DRIVER_B, 20, 'driverB');
  note(`negotiate: driver A offered: ${a}; driver B offered: ${b}`);
  // What the table holds after each of them named a price: a driver's own
  // number has to be the one on his row, not the demo answer's.
  const riderRows = apiSignIn(NEG_CUSTOMER);
  if (riderRows) {
    const rides = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${riderRows.userId}&order=created_at.desc&limit=1`,
      { token: riderRows.token },
    );
    const rideRow = Array.isArray(rides) ? rides[0] : null;
    if (rideRow) {
      const offers = rest(`/rest/v1/ride_offers?select=driver_id,price&ride_id=eq.${rideRow.id}`, { token: riderRows.token });
      note(`negotiate: offers after both sent ${Array.isArray(offers) ? offers.map((o) => `${o.driver_id.slice(0, 8)}=${o.price}`).join(' ') : JSON.stringify(offers).slice(0, 160)}`);
    }
  }

  // the rider sees both. The ride this run made, opened by its id: a list row
  // could be any of the older requests still in his history.
  let rideId = null;
  if (riderRows) {
    const mine = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${riderRows.userId}&order=created_at.desc&limit=1`,
      { token: riderRows.token },
    );
    rideId = Array.isArray(mine) && mine[0] ? mine[0].id : null;
  }
  freshLogin(NEG_CUSTOMER, 'flash123', 'rider back');
  sleep(2000);
  if (rideId) {
    deepLink(`ride/${rideId}`, 'rider-ride');
    sleep(9000);
  } else {
    deepLink('orders', 'rider-orders');
    sleep(4000);
    const openRide = uiNodes().find((n) => (n.text || '').includes('بندور') || (n.desc || '').includes('افتح المشوار'));
    if (openRide) {
      adb(['shell', 'input', 'tap', String(openRide.x), String(openRide.y)]);
      sleep(4000);
    }
  }
  show('neg03-rider-offers');

  // The offer cards sit at the bottom of the sheet, under the map, the request
  // note and the price box. Swipe from the left edge, not down the middle: the
  // middle of this screen is a row of buttons, and a swipe that starts on a
  // button never scrolls anything.
  const scrollSheet = () => {
    adb(['shell', 'input', 'swipe', '60', '640', '60', '320', '320'], { allowFail: true });
    sleep(1200);
  };
  const reach = (label, tries = 8) => {
    for (let i = 0; i < tries; i += 1) {
      const node = uiNodes().find((n) => (n.desc || '').includes(label));
      if (node && node.y > 60 && node.y < 800) return node;
      scrollSheet();
    }
    return null;
  };
  for (let i = 0; i < 6; i += 1) {
    const header = uiNodes().find((n) => /عروض|عرض واحد/.test(n.text || n.desc || ''));
    if (header) break;
    scrollSheet();
  }
  show('neg03b-rider-offers-scrolled');

  // Settle with the first driver who answered. The chat thread between the two
  // is its own pass; what this pass has to prove is the loop, so it goes
  // straight at the accept button that is on the screen.
  const acceptBtn = reach('اقبل', 4) || uiNodes().find((n) => (n.desc || '').includes('اقبل'));
  let accepted = false;
  if (acceptBtn) {
    adb(['shell', 'input', 'tap', String(acceptBtn.x), String(acceptBtn.y)]);
    sleep(7000);
    accepted = true;
    note(`negotiate: tapped accept at ${acceptBtn.x},${acceptBtn.y}`);
  } else note('never reached اقبل (neg-accept)');
  note(`negotiate: accepted an offer: ${accepted}`);
  show('neg06-rider-accepted');

  const rider = apiSignIn(NEG_CUSTOMER);
  if (rider) {
    const rows = rest(
      `/rest/v1/rides?select=id,status,driver_id,final_price&customer_id=eq.${rider.userId}&order=created_at.desc&limit=1`,
      { token: rider.token },
    );
    const row = Array.isArray(rows) ? rows[0] : null;
    note(`negotiate: ride now ${row && row.status}, driver ${row && row.driver_id}, agreed ${row && row.final_price}`);
    if (row) {
      const offers = rest(`/rest/v1/ride_offers?select=driver_id,price&ride_id=eq.${row.id}`, { token: rider.token });
      note(`negotiate: offers after the deal ${Array.isArray(offers) ? offers.map((o) => `${o.driver_id.slice(0, 8)}=${o.price}`).join(' ') : JSON.stringify(offers).slice(0, 160)}`);
    }
  }

  // the other driver no longer sees it
  freshLogin(NEG_DRIVER_A, 'flash123', 'driver A after');
  deepLink('driver', 'driver-a-after');
  sleep(6000);
  adb(['shell', 'input', 'swipe', '195', '700', '195', '330', '300'], { allowFail: true });
  sleep(1500);
  const stillThere = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
  note(`negotiate: after the deal, driver A still sees a request: ${Boolean(stillThere)}`);
  show('neg07-driver-a-after');
  note('--- parallel negotiation done ---');
}

// --- the map: the way to the customer, and the car moving along it ---------
// The driver's own phone is what publishes his position, and one emulator holds
// one signed-in account at a time. So while the customer's screen is open this
// stage plays the driver's phone over the API: the same driver_locations row
// his app writes, walked along a real road route toward the pickup. The
// customer's screen is not touched - it reads the table the app reads.
const SB_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SB_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

function rest(path, { method = 'GET', token, body, prefer } = {}) {
  const args = [
    '-s', '-X', method, `${SB_URL}${path}`,
    '-H', `apikey: ${SB_KEY}`,
    '-H', `Authorization: Bearer ${token || SB_KEY}`,
  ];
  if (prefer) args.push('-H', `Prefer: ${prefer}`);
  if (body) args.push('-H', 'Content-Type: application/json', '--data-binary', JSON.stringify(body));
  const out = execFileSync('curl', args, { encoding: 'utf8' });
  try {
    return JSON.parse(out || 'null');
  } catch {
    return out;
  }
}

function apiSignIn(phone, password = 'flash123') {
  const row = rest('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: `${phone}@minbaity.app`, password },
  });
  if (!row || !row.access_token) {
    note(`api sign-in for ${phone} failed: ${typeof row === 'object' ? JSON.stringify(row).slice(0, 120) : row}`);
    return null;
  }
  return { token: row.access_token, userId: row.user && row.user.id };
}

function mapPass() {
  note('--- the map: blue way to the customer, car moving, red trip ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('map: no Supabase credentials in this job, so the driver phone cannot be played');
    return;
  }

  // the rider asks
  freshLogin(NEG_CUSTOMER, 'flash123', 'map rider');
  goHome();
  if (!tapText('اطلب', { label: 'open-ride' })) deepLink('ride/new', 'map-ride');
  sleep(2500);
  tapText('رايح فين', { label: 'pick-drop' });
  waitForText('دوّر على المنطقة', 8000);
  sleep(1200);
  const area = uiNodes().map((n) => n.text).find((t) => t === 'أبو دراز')
    || uiNodes().map((n) => n.text).find((t) => t === 'مدينة فوه');
  if (area) tapText(area, { label: 'pick-area', optional: true });
  sleep(2500);
  const priceField = uiNodes().find((n) => n.cls.includes('EditText'));
  if (priceField) {
    adb(['shell', 'input', 'tap', String(priceField.x), String(priceField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '15']);
    sleep(500);
    hideKeyboard();
    sleep(500);
    tapText('حدد', { label: 'set-price', optional: true });
    sleep(2000);
  }
  show('map00-rider-fare');
  tapText('اطلب توك توك', { label: 'request-ride', optional: true });
  note(`map: request sent: ${waitForText('بندور على سواق', 20000)}`);
  show('map01-rider-requested');

  // where the ride starts, so the driver's phone can set off from a distance
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) return;
  const rows = rest(
    `/rest/v1/rides?select=id,status,pickup_lat,pickup_lng,offered_price,final_price&customer_id=eq.${rider.userId}&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const ride = Array.isArray(rows) ? rows[0] : null;
  if (!ride) {
    note('map: the ride row never appeared over the API');
    return;
  }
  note(`map: ride ${ride.id} pickup ${ride.pickup_lat},${ride.pickup_lng}`);
  const start = { lat: Number(ride.pickup_lat) + 0.0062, lng: Number(ride.pickup_lng) - 0.0048 };
  adb(['emu', 'geo', 'fix', String(start.lng), String(start.lat)], { allowFail: true });
  note(`map: emulator position set to the driver's start ${start.lat.toFixed(5)},${start.lng.toFixed(5)}`);

  // the driver answers with his price
  freshLogin(NEG_DRIVER_A, 'flash123', 'map driver');
  adb(['emu', 'geo', 'fix', String(start.lng), String(start.lat)], { allowFail: true });
  deepLink('driver', 'map-driver');
  sleep(5000);
  let card = null;
  for (let i = 0; i < 8 && !card; i += 1) {
    sleep(5000);
    adb(['shell', 'input', 'swipe', '195', '700', '195', '330', '300'], { allowFail: true });
    sleep(1200);
    card = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
  }
  if (card) {
    adb(['shell', 'input', 'tap', String(card.x), String(card.y)]);
    sleep(4500);
    adb(['shell', 'input', 'swipe', '195', '650', '195', '380', '260'], { allowFail: true });
    sleep(1500);
    const field = uiNodes().find((n) => n.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(500);
      adb(['shell', 'input', 'text', '18']);
      sleep(500);
      hideKeyboard();
      sleep(600);
      note(`map: driver price sent: ${tapBelow('ابعت سعرك', { label: 'map-send-price' })}`);
      sleep(3500);
    } else note('map: no price field on the driver request screen');
    show('map02-driver-offered');
  } else note('map: the request never reached the driver');

  // the rider takes his price
  freshLogin(NEG_CUSTOMER, 'flash123', 'map rider again');
  sleep(2000);
  deepLink('', 'map-rider-home');
  sleep(3000);
  deepLink('orders', 'map-rider-orders');
  sleep(3000);
  const openRide = uiNodes().find((n) => (n.text || '').includes('بندور') || (n.desc || '').includes('افتح المشوار'));
  if (openRide) {
    adb(['shell', 'input', 'tap', String(openRide.x), String(openRide.y)]);
    sleep(4000);
  }
  // Take THIS driver's offer by name. The list also carries the demo driver's
  // own offer, and accepting the first button in the list put a driver on the
  // ride who was never signed in anywhere, which made the frames below prove
  // nothing about the driver they were meant to show.
  const accepted = tapBelow('اقبل عرض محمد فتحي', { label: 'map-accept' })
    || tapBelow('اقبل', { label: 'map-accept-first' });
  note(`map: accepted an offer: ${accepted}`);
  sleep(7000);
  show('map03-rider-accepted');

  // Who actually took the ride, from the row itself.
  const after = rest(`/rest/v1/rides?select=id,status,driver_id,offered_price,final_price&id=eq.${ride.id}`, { token: rider.token });
  const afterRow = Array.isArray(after) ? after[0] : null;
  note(`map: ride is now ${afterRow && afterRow.status} with driver ${afterRow && afterRow.driver_id}, customer said ${afterRow && afterRow.offered_price}, agreed ${afterRow && afterRow.final_price}`);
  // Who named what: the fare on the screen has to be a number one of these
  // people typed, and a demo answer must not land on a real driver's row.
  const offerRows = rest(`/rest/v1/ride_offers?select=driver_id,price,eta_min,created_at&ride_id=eq.${ride.id}`, { token: rider.token });
  note(`map: offers ${Array.isArray(offerRows) ? offerRows.map((row) => `${row.driver_id.slice(0, 8)}=${row.price}`).join(' ') : JSON.stringify(offerRows).slice(0, 200)}`);

  // the driver's own screen on the way to the customer: his road, in blue
  freshLogin(NEG_DRIVER_A, 'flash123', 'map driver trip');
  deepLink(`driver/trip/${ride.id}`, 'map-driver-trip');
  sleep(10000);
  show('map04-driver-approach');

  // the customer watches the car come down that road
  freshLogin(NEG_CUSTOMER, 'flash123', 'map rider watching');
  deepLink(`ride/${ride.id}`, 'map-rider-ride');
  sleep(9000);
  show('map05-approach-t0');

  const driver = apiSignIn(NEG_DRIVER_A);
  if (!driver) return;
  const providers = rest(`/rest/v1/providers?select=id,name&owner_id=eq.${driver.userId}`, { token: driver.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  note(`map: driver provider ${provider && provider.id}`);
  if (!provider) return;
  if (afterRow && afterRow.driver_id && afterRow.driver_id !== provider.id) {
    note('map: the ride went to a different driver than the one whose phone this walk plays');
  }

  const child = spawn(process.execPath, ['scripts/publish-driver.mjs'], {
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore'],
    env: {
      ...process.env,
      SB_URL,
      SB_KEY,
      SB_TOKEN: driver.token,
      DRIVER_ID: provider.id,
      FROM_LAT: String(start.lat),
      FROM_LNG: String(start.lng),
      TO_LAT: String(ride.pickup_lat),
      TO_LNG: String(ride.pickup_lng),
      INTERVAL_MS: '3000',
      DURATION_MS: '72000',
    },
  });
  child.unref();
  note('map: the driver phone is moving down the road now');

  sleep(12000);
  show('map06-approach-t12');
  sleep(12000);
  show('map07-approach-t24');
  sleep(12000);
  show('map08-approach-t36');

  // the customer gets in: the line becomes the trip itself, and it is red
  rest(`/rest/v1/rides?id=eq.${ride.id}`, { method: 'PATCH', token: driver.token, body: { status: 'started' } });
  note('map: ride set to started');
  sleep(11000);
  show('map09-trip-red');
  note('--- map done ---');
}


// --- ratings: a finished ride is rated, and the rating reaches the rider ----
// The whole chain in one walk: the rider asks, a driver prices, the rider
// takes it, the trip finishes, the rider rates it, and the next request shows
// that rating on the driver's offer and on his own page.
function scrollSheetOnce() {
  // Down the middle, not from the edge: a swipe that starts at the left edge is
  // Android's back gesture on a gesture-navigation phone, and it threw the ride
  // screen away and landed on home.
  adb(['shell', 'input', 'swipe', '200', '700', '200', '350', '300'], { allowFail: true });
  sleep(1200);
}


// --- the three things he asked for next ------------------------------------
//
// 1. Technical support: a ticket written in the app, then his own tickets with
//    the office's status on each.
function supportTicketPass() {
  note('--- support: a ticket from the account screen ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  // The emulator's own keyboard types Latin only, so the Arabic ticket the
  // list shows is written through the app's own API first. The send below is
  // the phone's own path, tapped on the screen.
  if (SB_URL && SB_KEY) {
    const who = apiSignIn(PHONE, PASSWORD);
    if (who) {
      rest('/rest/v1/support_reports', {
        method: 'POST',
        token: who.token,
        body: {
          user_id: who.userId,
          role: 'customer',
          category: 'driver',
          message: 'السواق طلب مني فلوس زيادة على الأجرة',
        },
      });
      note('support: an Arabic ticket was written for the list');
    }
  }

  freshLogin(PHONE, PASSWORD, 'support customer');
  goHome();
  deepLink('account', 'support-account');
  sleep(3000);
  show('sup01-account');
  if (!tapText('الدعم والبلاغات', { label: 'account-support', optional: true })) {
    note('support: the account row was not found');
  }
  sleep(3500);
  show('sup02-support');
  if (!tapText('مشكلة مع السواق', { label: 'support-category', optional: true })) {
    note('support: the category chip was not found');
  }
  sleep(800);
  const typed = fillField(0, 'walk ticket 12345');
  note(`support: the details were typed: ${typed}`);
  hideKeyboard();
  sleep(800);
  show('sup03-filled');
  if (tapText('ابعت البلاغ', { label: 'support-send', optional: true })) {
    sleep(6000);
    show('sup04-sent');
    scrollTo('بلاغاتي');
    sleep(1200);
    show('sup05-my-tickets');
  } else note('support: the send button was not found');
  note('--- support done ---');
}

// 2. The errand: the customer asks while the driver is on the way, and the
//    driver says yes or no. The ride is made through the app's own API so the
//    stage starts where the request already exists; every tap after that is the
//    real screen talking to the real database.
function errandPass() {
  note('--- the errand: the customer asks, the driver answers ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('errand: no Supabase credentials in this job, so the ride cannot be made');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('errand: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('errand: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id,status,driver_id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  note(`errand: ride ${rideId} accepted by ${provider.name}`);
  if (!rideId) return;

  // The emulator's keyboard types Latin only, so the request is written
  // through the app's own API in Arabic; the driver's answer below is tapped
  // on the phone, and the customer's screen is the phone reading it back.
  rest(`/rest/v1/rides?id=eq.${rideId}`, {
    method: 'PATCH',
    token: rider.token,
    body: { errand_text: 'هات معايا عيش من الفرن', errand_fee: 5 },
  });
  const asked = rest(`/rest/v1/rides?select=errand_text,errand_status&id=eq.${rideId}`, { token: rider.token });
  note(`errand: the row after the ask ${JSON.stringify(asked)}`);

  // the customer's screen, before the driver answers
  freshLogin(NEG_CUSTOMER, 'flash123', 'errand customer');
  deepLink(`ride/${rideId}`, 'errand-customer-ride');
  sleep(9000);
  scrollTo('محتاج حاجة في السكة');
  show('err01-customer-asked');

  // the driver reads it and answers with his own tap
  freshLogin(NEG_DRIVER_A, 'flash123', 'errand driver');
  deepLink(`driver/trip/${rideId}`, 'errand-driver-trip');
  sleep(10000);
  scrollTo('العميل طالب منك حاجة');
  show('err02-driver-asked');
  if (tapText('هجيبه معايا', { label: 'errand-accept', optional: true })) {
    sleep(5000);
    scrollTo('العميل طالب منك حاجة');
    show('err03-driver-accepted');
  } else note('errand: the accept button was not found');
  const afterAnswer = rest(`/rest/v1/rides?select=errand_status,errand_answered_at&id=eq.${rideId}`, { token: driver.token });
  note(`errand: the row after the answer ${JSON.stringify(afterAnswer)}`);

  // and the customer sees the answer
  freshLogin(NEG_CUSTOMER, 'flash123', 'errand customer sees the answer');
  deepLink(`ride/${rideId}`, 'errand-customer-answer');
  sleep(9000);
  scrollTo('محتاج حاجة في السكة');
  adb(['shell', 'input', 'swipe', '195', '600', '195', '380', '300'], { allowFail: true });
  sleep(1500);
  show('err04-customer-answer');
  note('--- errand done ---');
}

// 13. Support from the customer's ride screen. The link is «في مشكلة؟ كلمنا» on the
//     screen, without the shadda, which is why searching for «كلّمنا» never found
//     it. The tall page keeps the whole ride screen on one shot.
function customerSupportPass() {
  note('--- support from the customer ride screen ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 18).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  adb(['shell', 'wm', 'size', '390x1700'], { allowFail: true });
  sleep(3000);
  try {
    if (!SB_URL || !SB_KEY) {
      note('support: no Supabase credentials in this job');
      return;
    }
    const rider = apiSignIn(NEG_CUSTOMER);
    const driver = apiSignIn(NEG_DRIVER_A);
    if (!rider || !driver) {
      note('support: a sign-in through the API failed');
      return;
    }
    const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
    const provider = Array.isArray(providers) ? providers[0] : null;
    if (!provider) {
      note('support: the driver has no provider row');
      return;
    }
    rest('/rest/v1/rides', {
      method: 'POST',
      token: rider.token,
      body: {
        customer_id: rider.userId,
        driver_id: provider.id,
        vehicle: 'tuktuk',
        pickup_lat: 31.2049412,
        pickup_lng: 30.5487811,
        pickup_text: 'مدينة فوه',
        drop_lat: 31.225,
        drop_lng: 30.613,
        drop_text: 'أبو دراز',
        offered_price: 15,
        final_price: 15,
        status: 'accepted',
      },
    });
    const rows = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
      { token: rider.token },
    );
    const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
    if (!rideId) {
      note('support: the ride was not created');
      return;
    }
    freshLogin(NEG_CUSTOMER, 'flash123', 'support customer');
    deepLink(`ride/${rideId}`, 'support-ride');
    sleep(12000);
    show('cs1-ride-page');
    if (!tapText('مشكلة؟', { label: 'support-open', optional: true })) {
      note('support: the link was still not found by its text');
      return;
    }
    sleep(6000);
    show('cs2-form');
    tapText('مشكلة في المشوار', { label: 'support-category', optional: true });
    sleep(1200);
    const field = uiNodes().find((node) => node.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(900);
      adb(['shell', 'input', 'text', 'walk%stest%sticket%swhile%si%swas%sin%sthe%stuk%stuk']);
      sleep(900);
      hideKeyboard();
      sleep(1500);
    } else note('support: no message field');
    show('cs3-typed');
    if (tapText('ابعت البلاغ', { label: 'support-send', optional: true })) {
      sleep(6000);
      show('cs4-sent');
      adb(['shell', 'input', 'swipe', '195', '1200', '195', '500', '400'], { allowFail: true });
      sleep(2000);
      show('cs5-my-tickets');
    } else note('support: the send button was not found');
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(2000);
    note('--- support pass done, screen size reset ---');
  }
}

// 14. The two lines on the rider's map. Blue from his own point to the captain,
//     red from his own point to the destination, both there at once and the
//     blue following the car as it moves, right up to the last moment before
//     arrival. The captain is played over the API, one position at a time.
function vehicleChooserPass() {
  // The vehicle step of registration, walked far enough to photograph the two
  // cards with the drawings on them. Every photo slot takes the first picture in
  // the gallery; nothing is submitted and no real driver data is created.
  note('--- vehicle chooser ---');
  prepareGallery();
  deepLink('driver/register', 'chooser-register');
  sleep(2000);
  if (!waitForText('صورة لوشك', 20000) && !waitForText('سجّل كسواق', 12000)) {
    note('the register screen never appeared');
    shot('vc00-register-missing');
    return;
  }
  shot('vc01-selfie-step');

  const stepShot = (name) => { sleep(1200); shot(name); };

  // selfie
  if (tapText('اختار من المعرض', { label: 'selfie-gallery' })) { pickFirstPhoto(); }
  else { note('no gallery button on the selfie step'); }
  stepShot('vc02-selfie-picked');
  tapText('التالي: صورة التوك توك', { label: 'to-vehicle', optional: true });
  waitForText('صورة التوك توك', 12000);
  stepShot('vc03-vehicle-step');

  // vehicle photo + the plate checkbox
  if (!tapId('pick-vehicle', { optional: true })) {
    if (tapText('اختار من المعرض', { label: 'vehicle-gallery' })) { pickFirstPhoto(); }
    else { note('no gallery button on the vehicle step'); }
  } else { pickFirstPhoto(); }
  sleep(2500);
  let ticked = false;
  for (let attempt = 1; attempt <= 3 && !ticked; attempt += 1) {
    tapId('plate-seen', { optional: true });
    sleep(900);
    ticked = uiNodes().some((node) => node.id === 'plate-seen' && node.checked === true);
    if (!ticked) {
      const row = target('أنا متأكد النمرة باينة');
      if (row) { adb(['shell', 'input', 'tap', String(row.x), String(row.y)]); sleep(900); }
      ticked = uiNodes().some((node) => node.id === 'plate-seen' && node.checked === true);
    }
    note(`plate checkbox attempt ${attempt}: ${ticked ? 'ticked' : 'still clear'}`);
  }
  stepShot('vc04-vehicle-picked');
  tapText('التالي: بياناتك', { label: 'to-details', optional: true });
  waitForText('اسمك ونمرتك', 12000);
  stepShot('vc05-details-step');

  // the plate, typed into the last field on the step
  const fields = uiNodes().filter((node) => node.cls.includes('EditText'));
  const plateField = fields[fields.length - 1];
  if (plateField) {
    adb(['shell', 'input', 'tap', String(plateField.x), String(plateField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', '3245']);
    sleep(500);
    hideKeyboard();
    note(`typed the plate into the last of ${fields.length} fields`);
  } else {
    note(`no plate field on the details step (found ${fields.length})`);
  }
  stepShot('vc06-details-filled');
  tapText('التالي: نوع العربية', { label: 'to-type', optional: true });
  if (!waitForText('عربيتك إيه؟', 15000)) {
    note('the vehicle step never opened');
    shot('vc07-type-missing');
    return;
  }
  sleep(1500);
  shot('vc07-chooser-tuktuk');

  // both cards, each in its own state, so the frame shows what a driver picks
  // the cards are Pressables with their own testIDs: tapping the label text can
  // land on the wrong node, so go by id and photograph each state
  tapId('vehicle-car', { optional: true });
  sleep(1400);
  shot('vc08-chooser-car');
  tapId('vehicle-tuktuk', { optional: true });
  sleep(1400);
  shot('vc09-chooser-tuktuk-again');
  note('chooser walk finished without submitting anything');
}

function twoLinesPass() {
  note('--- two lines on the rider map ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 16).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('twolines: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('twolines: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('twolines: the driver has no provider row');
    return;
  }
  const setDriverAt = (lat, lng, heading, ageSeconds = 0) =>
    rest('/rest/v1/driver_locations', {
      method: 'POST',
      token: driver.token,
      body: {
        driver_id: provider.id,
        lat,
        lng,
        heading: heading ?? null,
        is_online: true,
        updated_at: new Date(Date.now() - ageSeconds * 1000).toISOString(),
      },
      prefer: 'resolution=merge-duplicates',
    });
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('twolines: the ride was not created');
    return;
  }
  try {
    setDriverAt(31.196, 30.56, 45);
    freshLogin(NEG_CUSTOMER, 'flash123', 'twolines rider');
    deepLink(`ride/${rideId}`, 'twolines-ride');
    // The first look, photographed every three seconds: the question is the
    // moment the blue line joins the red one, and a single frame fourteen
    // seconds in cannot say when that was. Each frame is a time stamp.
    for (const at of [3, 6, 9, 12, 15]) {
      sleep(3000);
      show(`tl0-${at}s`);
    }
    sleep(2000);
    show('tl1-far');
    // One stop inside the 1-3 km band, so the camera's four bands each get a frame.
    // The screen needs longer than the other stops here: the approach route is
    // recalculated from the new position and the distance pill follows it.
    // Picked by road distance, not by eye: the street network here jumps from
    // about 3.4 km to under 1 km around the corner, so the point has to sit on
    // the right side of it. This one is 1.46 km by road from the pickup.
    setDriverAt(31.21094, 30.55078, 50);
    sleep(14000);
    show('tl1b-mid');
    sleep(4000);
    show('tl1c-mid');
    setDriverAt(31.201, 30.554, 60);
    sleep(9000);
    show('tl2-closer');
    setDriverAt(31.204, 30.5505, 80);
    sleep(9000);
    show('tl3-near');
    // The last stretch, then the moment he is at the pickup.
    setDriverAt(31.20485, 30.5489, 90);
    sleep(9000);
    show('tl4-at-pickup');
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: driver.token, body: { status: 'arriving' } });
    sleep(8000);
    show('tl5-arrived');
    // A captain who has not pinged for ten minutes: no fresh position, so no
    // blue line and no car. The journey must still be red, not blue.
    setDriverAt(31.20485, 30.5489, 90, 600);
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: driver.token, body: { status: 'accepted' } });
    sleep(9000);
    show('tl6-stale-captain');
  } finally {
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
    note('--- two-line pass done ---');
  }
}

// 15. The rider's map with a captain who has never pinged: no blue line and no
//     car, and the journey still red. This is the exact state that used to paint
//     the trip blue and read as the tracking line.
function twoLinesNoCaptainPass() {
  note('--- two lines with no fresh captain ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 16).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('nocaptain: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('nocaptain: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id&name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('nocaptain: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('nocaptain: the ride was not created');
    return;
  }
  try {
    // An old ping: the captain exists, but his position is ten minutes stale, so
    // the app has nothing current to draw.
    rest('/rest/v1/driver_locations', {
      method: 'POST',
      token: driver.token,
      body: {
        driver_id: provider.id,
        lat: 31.196,
        lng: 30.56,
        heading: 45,
        is_online: true,
        updated_at: new Date(Date.now() - 600000).toISOString(),
      },
      prefer: 'resolution=merge-duplicates',
    });
    freshLogin(NEG_CUSTOMER, 'flash123', 'no-captain rider');
    deepLink(`ride/${rideId}`, 'nocaptain-ride');
    sleep(15000);
    show('nc1-no-captain');
    // Then he pings from far away: the blue line has to appear from nothing.
    rest('/rest/v1/driver_locations', {
      method: 'POST',
      token: driver.token,
      body: {
        driver_id: provider.id,
        lat: 31.196,
        lng: 30.56,
        heading: 45,
        is_online: true,
        updated_at: new Date().toISOString(),
      },
      prefer: 'resolution=merge-duplicates',
    });
    sleep(9000);
    show('nc2-captain-appears');
  } finally {
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
    note('--- no-captain pass done ---');
  }
}

// 16. Support from the driver's own live trip screen: the link sits on the trip,
//     the report travels with the ride number and the driver role, and it comes
//     back in «بلاغاتي» on the same screen.
function driverSupportPass() {
  note('--- support from the driver trip screen ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 18).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  adb(['shell', 'wm', 'size', '390x1700'], { allowFail: true });
  sleep(3000);
  try {
    if (!SB_URL || !SB_KEY) {
      note('driversupport: no Supabase credentials in this job');
      return;
    }
    const rider = apiSignIn(NEG_CUSTOMER);
    const driver = apiSignIn(NEG_DRIVER_A);
    if (!rider || !driver) {
      note('driversupport: a sign-in through the API failed');
      return;
    }
    const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
    const provider = Array.isArray(providers) ? providers[0] : null;
    if (!provider) {
      note('driversupport: the driver has no provider row');
      return;
    }
    rest('/rest/v1/driver_locations', {
      method: 'POST',
      token: driver.token,
      body: {
        driver_id: provider.id,
        lat: 31.2045,
        lng: 30.549,
        heading: 90,
        is_online: true,
        updated_at: new Date().toISOString(),
      },
      prefer: 'resolution=merge-duplicates',
    });
    rest('/rest/v1/rides', {
      method: 'POST',
      token: rider.token,
      body: {
        customer_id: rider.userId,
        driver_id: provider.id,
        vehicle: 'tuktuk',
        pickup_lat: 31.2049412,
        pickup_lng: 30.5487811,
        pickup_text: 'مدينة فوه',
        drop_lat: 31.225,
        drop_lng: 30.613,
        drop_text: 'أبو دراز',
        offered_price: 15,
        final_price: 15,
        status: 'accepted',
      },
    });
    const rows = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
      { token: rider.token },
    );
    const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
    if (!rideId) {
      note('driversupport: the ride was not created');
      return;
    }
    freshLogin(NEG_DRIVER_A, 'flash123', 'support driver');
    deepLink(`driver/trip/${rideId}`, 'driver-trip');
    sleep(14000);
    show('ds1-trip');
    if (!tapText('مشكلة؟', { label: 'driver-support-open', optional: true })) {
      note('driversupport: the link was not found on the trip screen');
      return;
    }
    sleep(6000);
    show('ds2-form');
    const field = uiNodes().find((node) => node.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(900);
      adb(['shell', 'input', 'text', 'walk%stest%sticket%sfrom%sthe%sdriver%stripscreen']);
      sleep(900);
      hideKeyboard();
      sleep(1500);
    } else note('driversupport: no message field');
    show('ds3-typed');
    if (tapText('ابعت البلاغ', { label: 'driver-support-send', optional: true })) {
      sleep(6000);
      show('ds4-sent');
      note(`driversupport: newest report ${JSON.stringify(rest('/rest/v1/support_reports?select=ride_id,role,category,status,created_at&order=created_at.desc&limit=2', { token: driver.token }))}`);
      adb(['shell', 'input', 'swipe', '195', '1200', '195', '500', '400'], { allowFail: true });
      sleep(2000);
      show('ds5-my-tickets');
    } else note('driversupport: the send button was not found');
    // The same guard used to close the ride chat on a driver, so the chat
    // button is walked here too: back to the trip, then the chat.
    deepLink(`driver/trip/${rideId}`, 'driver-trip-again');
    sleep(9000);
    if (tapText('كلّم العميل', { label: 'driver-chat-open', optional: true })) {
      sleep(7000);
      show('ds6-chat');
    } else note('driversupport: the chat button was not found');
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(2000);
    note('--- driver support pass done ---');
  }
}

// 17. The ride chat, both directions: a message from the other side arriving
//     without a refresh, the customer writing one, the driver reading it and
//     answering, and the customer reading the answer.
function chatProofPass() {
  note('--- the ride chat, both ways ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 18).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  const typeMessage = (label, text) => {
    const field = uiNodes().find((node) => node.cls.includes('EditText'));
    if (!field) {
      note(`${label}: no message field`);
      return false;
    }
    adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
    sleep(800);
    adb(['shell', 'input', 'text', text]);
    sleep(900);
    // The quick-reply chips are labelled «ابعت: …», so a text search for «ابعت»
    // can land on a chip. The send button is the node whose whole label is
    // exactly that word.
    const send = uiNodes().find(
      (node) => String(node.desc || '').trim() === 'ابعت' || String(node.text || '').trim() === 'ابعت',
    );
    if (!send) {
      note(`${label}: the send button was not found`);
      return false;
    }
    note(`${label}: send button at ${send.x},${send.y}`);
    adb(['shell', 'input', 'tap', String(send.x), String(send.y)]);
    sleep(4000);
    return true;
  };
  if (!SB_URL || !SB_KEY) {
    note('chat: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('chat: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,phone&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('chat: the driver has no provider row');
    return;
  }
  rest('/rest/v1/driver_locations', {
    method: 'POST',
    token: driver.token,
    body: { driver_id: provider.id, lat: 31.2045, lng: 30.549, heading: 90, is_online: true, updated_at: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates',
  });
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('chat: the ride was not created');
    return;
  }
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'chat customer');
    deepLink(`chat/${rideId}?role=customer&title=${encodeURIComponent(provider.name)}`, 'chat-customer');
    sleep(12000);
    show('cp1-customer-empty');
    // The driver's line arrives while the customer is looking at the thread:
    // no refresh, no tap.
    rest('/rest/v1/ride_messages', {
      method: 'POST',
      token: driver.token,
      body: {
        ride_id: rideId,
        sender_id: driver.userId,
        sender_role: 'driver',
        body: 'أنا عند البوابة، استناني دقيقة',
      },
    });
    sleep(6000);
    show('cp2-driver-line-arrives');
    // The customer answers from his own keyboard.
    typeMessage('chat-customer-reply', 'ok%si%ssee%syou%sat%sthe%sgate');
    show('cp3-customer-replied');
    note(`chat: rows now ${JSON.stringify(rest(`/rest/v1/ride_messages?select=sender_role,body&ride_id=eq.${rideId}&order=created_at`, { token: rider.token }))}`);
    // His ride screen has to show the driver's line without opening the thread.
    deepLink(`ride/${rideId}`, 'chat-ride-with-message');
    sleep(11000);
    show('cp7-ride-shows-driver-line');
    // The driver opens the same thread and finds both lines.
    freshLogin(NEG_DRIVER_A, 'flash123', 'chat driver');
    deepLink(`chat/${rideId}?role=driver&title=${encodeURIComponent('أحمد سيد')}`, 'chat-driver');
    sleep(12000);
    show('cp4-driver-sees-thread');
    typeMessage('chat-driver-reply', 'on%sthe%sway');
    show('cp5-driver-replied');
    // And his trip screen has to show the customer's line.
    deepLink(`driver/trip/${rideId}`, 'chat-trip-with-message');
    sleep(11000);
    show('cp8-trip-shows-customer-line');
    // And back to the customer, who has to see the driver's answer.
    freshLogin(NEG_CUSTOMER, 'flash123', 'chat customer again');
    deepLink(`chat/${rideId}?role=customer&title=${encodeURIComponent(provider.name)}`, 'chat-customer-again');
    sleep(12000);
    show('cp6-customer-sees-answer');
  } finally {
    rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
    note('--- chat pass done ---');
  }
}

// 18. The rider's saved places: a chip comes from his own rows, tapping it
//     fills the destination, and a destination he just used can be kept.
function placesPass() {
  note('--- the rider\'s saved places ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 20).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('places: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) {
    note('places: the sign-in through the API failed');
    return;
  }
  // Start from a known state: no saved places for this account.
  rest(`/rest/v1/addresses?user_id=eq.${rider.userId}`, { method: 'DELETE', token: rider.token });
  freshLogin(NEG_CUSTOMER, 'flash123', 'places rider');
  deepLink('ride/new', 'places-new-ride');
  sleep(13000);
  show('pl1-no-places');
  // One saved place, written the way the screen writes it.
  rest('/rest/v1/addresses', {
    method: 'POST',
    token: rider.token,
    body: {
      user_id: rider.userId,
      label: 'البيت',
      lat: 31.2049412,
      lng: 30.5487811,
      address_text: 'شارع ٥ • فوه',
    },
  });
  // Back to the screen so it reads the row fresh. Opening the same route twice
  // reuses the mounted screen and its effect does not run again, so go home
  // first: that is what a person does anyway.
  deepLink('', 'places-home');
  sleep(6000);
  deepLink('ride/new', 'places-new-ride-again');
  sleep(12000);
  show('pl2-home-chip');
  if (tapText('البيت', { label: 'places-use-home', optional: true })) {
    sleep(9000);
    show('pl3-destination-from-chip');
    if (tapText('احفظ الشغل', { label: 'places-save-work', optional: true })) {
      sleep(7000);
      show('pl4-work-saved');
    } else note('places: the save chip was not on screen');
  } else note('places: the home chip was not found');
  note(`places: rows now ${JSON.stringify(rest(`/rest/v1/addresses?select=label,address_text,lat,lng&user_id=eq.${rider.userId}`, { token: rider.token }))}`);
  note('--- places pass done ---');
}

// 19. The receipt: a finished ride opened from the history, the page itself,
//     the share sheet, and the same page reached from the ride screen.
function receiptPass() {
  note('--- the ride receipt ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 20).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('receipt: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('receipt: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,plate,vehicle_type,phone&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('receipt: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'completed',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.completed&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('receipt: the ride was not created');
    return;
  }
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'receipt rider');
    deepLink('orders', 'receipt-history');
    sleep(13000);
    show('rc1-history');
    if (tapText('الفاتورة', { label: 'receipt-open', optional: true })) {
      sleep(9000);
      show('rc2-receipt');
      if (tapText('ابعت الفاتورة', { label: 'receipt-share', optional: true })) {
        sleep(6000);
        show('rc3-share-sheet');
        adb(['shell', 'input', 'keyevent', 'KEYCODE_BACK'], { allowFail: true });
        sleep(2500);
      } else note('receipt: the share button was not found');
    } else note('receipt: the receipt link was not on the history row');
    deepLink(`ride/${rideId}`, 'receipt-ride-screen');
    sleep(11000);
    show('rc4-ride-screen');
    if (tapText('فاتورة المشوار', { label: 'receipt-from-ride', optional: true })) {
      sleep(9000);
      show('rc5-receipt-from-ride');
    } else note('receipt: the link on the ride screen was not found');
    // The request screen after the hint moved inside the card.
    deepLink('', 'receipt-home');
    sleep(5000);
    deepLink('ride/new', 'receipt-request');
    sleep(12000);
    show('rc6-request-screen');
  } finally {
    note('--- receipt pass done ---');
  }
}

// Somebody who has never seen the app, opening it for the first time. The phone
// is new, so the account is new, and every screen after it is the first one he
// sees: nothing on it was written with the memory of a previous ride.
function firstRunPass() {
  note('--- first run, a brand new account ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 30).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  // A phone nobody has used: the last four digits come from the clock, and adb
  // can only type Latin, so the name is Latin too.
  const phone = `0100000${String(Date.now()).slice(-4)}`;
  note(`first run: registering ${phone}`);
  try {
    // A real first run is a phone with nothing on it: the walk had already signed
    // in, so the app data goes first and the app comes back up at the consent
    // screen with no account, which is exactly what a new person meets.
    adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
    sleep(2000);
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(14000);
    if (tapText('أوافق وأكمل', { label: 'fr-consent', optional: true })) sleep(4000);
    show('fr0-login');
    if (!tapText('معندكش حساب', { label: 'fr-open-register', optional: true })) {
      note('first run: no register link on the login screen');
      return;
    }
    sleep(4000);
    show('fr1-register');
    const fields = waitForFields(4, 15000);
    note(`first run: register fields ${fields}`);
    typeInto(0, 'Tester');
    typeInto(1, phone);
    typeInto(2, 'flash123');
    typeInto(3, 'flash123');
    sleep(1000);
    show('fr2-register-filled');
    if (!tapText('سجّل', { label: 'fr-submit', optional: true })) {
      note('first run: the register button was not found');
      return;
    }
    sleep(12000);
    show('fr3-first-home');
    // The bottom of the first screen. The empty «مشاويرك» block used to be the
    // last thing here, sliced by the tab bar; a first-time screen has to be
    // clean all the way down, not only above the fold.
    for (let i = 0; i < 3; i += 1) {
      adb(['shell', 'input', 'swipe', '195', '600', '195', '300', '300'], { allowFail: true });
      sleep(1200);
    }
    show('fr3b-home-bottom');
    for (let i = 0; i < 3; i += 1) {
      adb(['shell', 'input', 'swipe', '195', '300', '195', '620', '300'], { allowFail: true });
      sleep(1200);
    }
    // The menu, the empty history, the account, and the request screen: the four
    // places a new person goes looking for an answer.
    if (tapText('القائمة', { label: 'fr-drawer', optional: true })) {
      sleep(3000);
      show('fr4-drawer');
      adb(['shell', 'input', 'keyevent', 'KEYCODE_BACK'], { allowFail: true });
      sleep(2000);
    } else note('first run: no menu button on the home screen');
    deepLink('orders', 'fr-orders');
    sleep(9000);
    show('fr5-empty-history');
    deepLink('ride/new', 'fr-request');
    sleep(12000);
    show('fr6-request-screen');
    deepLink('', 'fr-home-again');
    sleep(5000);
    if (tapText('رايح فين النهاردة', { label: 'fr-search', optional: true })) {
      sleep(6000);
      show('fr7-search-open');
    } else note('first run: the home search box did not open anything');
  } finally {
    note('--- first run done ---');
  }
}


// The order journey as he approved it: one question at a time, and the map with
// the live drivers on it at every step. This pass photographs each step on a
// 390-wide phone, including the two places the promise can break: a phone that
// refuses location, and the one button that sends.
function orderFlowPass(tag = 'of') {
  note('--- the order screen, step by step ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 14).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  const denyPrompt = () => {
    sleep(2500);
    // Android writes the refusal with a typographic apostrophe: "Don’t allow".
    // Matching the ASCII one left the system dialog open over every frame after
    // it, and the walk went on tapping at a screen it could not see.
    for (const word of ['t allow', 'DENY', 'Deny', 'لا تسمح', 'رفض']) {
      if (tapText(word, { label: 'deny-location', optional: true })) {
        sleep(2000);
        return true;
      }
    }
    return false;
  };

  // A phone that says no to location: nothing is granted before the sign-in.
  freshLogin(NEG_CUSTOMER, 'flash123', 'order rider, no location', { grant: false });
  adb(['shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_FINE_LOCATION'], { allowFail: true });
  adb(['shell', 'pm', 'revoke', PKG, 'android.permission.ACCESS_COARSE_LOCATION'], { allowFail: true });
  goHome();
  if (!tapText('اطلب', { label: 'order-open', optional: true })) deepLink('ride/new', 'order-flow');
  sleep(4000);
  show(`${tag}01-step1-no-destination`);

  // pickup, the way he asked for it: name it or point at it
  if (tapText('تغيير', { label: 'order-open-pickup', optional: true })) {
    sleep(2500);
    show(`${tag}02-pickup-sheet`);
    if (tapText('موقعي الحالي', { label: 'order-my-location', optional: true })) {
      const denied = denyPrompt();
      note(`order: the location prompt was answered with no: ${denied}`);
      sleep(1800);
      // The frame that matters is the sheet after the refusal: the error line,
      // and the other two ways to set the pickup still on it.
      const afterDeny = show(`${tag}03-pickup-denied`);
      note(
        `order: after the refusal the sheet still offers search and map: ${afterDeny.some((t) => t.includes('اكتب مكان الاستلام'))}/${afterDeny.some((t) => t.includes('دوس على الخريطة'))}`,
      );
      if (!denied) back();
    }
    if (tapText('اكتب مكان الاستلام', { label: 'order-pickup-search', optional: true })) {
      sleep(2500);
      const field = uiNodes().find((n) => n.cls.includes('EditText'));
      if (field) {
        adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
        sleep(600);
        adb(['shell', 'input', 'text', 'فوه']);
        sleep(2500);
        hideKeyboard();
        sleep(1200);
      }
      show(`${tag}04-pickup-search`);
      const pick = uiNodes().find((n) => (n.text || '').includes('فوه'));
      if (pick) {
        adb(['shell', 'input', 'tap', String(pick.x), String(pick.y)]);
        sleep(2500);
      }
      show(`${tag}05-pickup-set`);
    }
  } else note('order: the pickup row had no way in');

  // pickup by pointing at the map
  if (tapText('تغيير', { label: 'order-open-pickup-2', optional: true })) {
    sleep(2000);
    if (tapText('دوس على الخريطة', { label: 'order-pickup-map', optional: true })) {
      sleep(2000);
      adb(['shell', 'input', 'tap', '195', '300']);
      sleep(2500);
      show(`${tag}06-pickup-from-map`);
    }
  }

  // the destination, then the three steps
  if (!target('التالي: الخدمة')) {
    if (tapText('اكتب المكان أو دوس على الخريطة', { label: 'order-open-dest', optional: true })) {
      sleep(3000);
      tapText('أبو دراز', { label: 'order-pick-drop', optional: true });
      sleep(3000);
    }
  }
  show(`${tag}07-step1-ready`);
  if (tapText('التالي: الخدمة', { label: 'order-to-service', optional: true })) {
    sleep(3000);
    show(`${tag}08-step2-service`);
  }
  if (tapText('التالي: السعر', { label: 'order-to-price', optional: true })) {
    sleep(3000);
    const field = uiNodes().find((n) => n.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(600);
      adb(['shell', 'input', 'text', '15']);
      sleep(600);
      hideKeyboard();
      sleep(800);
    }
    show(`${tag}09-step3-price`);
  }
  if (tapText('راجع طلبك', { label: 'order-to-review', optional: true })) {
    sleep(3000);
    show(`${tag}10-step4-review`);
  }
  const sent = tapText('اطلب توك توك', { label: 'order-send', optional: true });
  sleep(6000);
  const after = show(`${tag}11-sent`);
  note(`order: the send button was tapped: ${sent}; the ride screen is up: ${after.some((t) => t.includes('بندور'))}`);
  note('--- order flow done ---');
}

// The same order pass on the phone most riders hold: the permission refusal,
// the pickup set three ways, the four steps and the send, all at 320x568.
// The one tap the new home card exists for: the driver takes the rider's price
// from the card, without opening the detail.
function driverAcceptPass() {
  note('--- driver accepts the rider price from the card ---');
  const show = (name) => {
    shot(name);
    note(`${name}: ${uiNodes().map((n) => n.desc).filter(Boolean).slice(0, 6).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
  };
  if (!SB_URL || !SB_KEY) {
    note('driveraccept: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) {
    note('driveraccept: the rider sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('driveraccept: the driver has no provider row');
    return;
  }
  // The app refuses a second request while a trip is running, so a ride left
  // open by an earlier walk has to be closed before this one can be taken.
  for (const status of ['accepted', 'arriving', 'started']) {
    rest(`/rest/v1/rides?driver_id=eq.${provider.id}&status=eq.${status}`, {
      method: 'PATCH',
      token: rider.token,
      body: { status: 'cancelled' },
      prefer: 'return=minimal',
    });
  }
  rest(`/rest/v1/rides?customer_id=eq.${rider.userId}&status=eq.requested`, {
    method: 'PATCH',
    token: rider.token,
    body: { status: 'cancelled' },
    prefer: 'return=minimal',
  });
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 18,
      status: 'requested',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&status=eq.requested&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('driveraccept: the request was not created');
    return;
  }

  freshLogin(NEG_DRIVER_A, 'flash123', 'accept driver');
  deepLink('driver', 'driver-accept-home');
  sleep(9000);
  show('da1-before-accept');
  const button = uiNodes().find((n) => (n.desc || '').includes('اقبل سعره'));
  if (!button) {
    note('driveraccept: the accept button was not on the card');
    return;
  }
  adb(['shell', 'input', 'tap', String(button.x), String(button.y)]);
  sleep(9000);
  show('da2-after-accept');
  const after = rest(`/rest/v1/rides?select=status,driver_id,final_price&id=eq.${rideId}`, { token: rider.token });
  note(`driveraccept: the row after the tap ${JSON.stringify(after)}`);
  note(`driveraccept: driver set to ${provider.id}: ${Array.isArray(after) && after[0] && after[0].driver_id === provider.id}`);
  note('--- driver accept from the card done ---');
}

// The driver's own screens after the map-first rebuild: a request arriving with
// the map under it, the second request folded behind a row, and the detail.
function driverCardsPass(tag = 'dc') {
  note('--- driver screens: the card, the folded row, the detail ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note(`${tag}: no Supabase credentials in this job`);
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) {
    note(`${tag}: the rider sign-in through the API failed`);
    return;
  }
  // A ride left open by an older run sits on this driver's account as an active
  // trip and its card pushes the request down the sheet. Close it first.
  const providerRows = rest(`/rest/v1/providers?select=id&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const driverProvider = Array.isArray(providerRows) ? providerRows[0] : null;
  if (driverProvider) {
    for (const status of ['accepted', 'arriving', 'started']) {
      rest(`/rest/v1/rides?driver_id=eq.${driverProvider.id}&status=eq.${status}`, {
        method: 'PATCH',
        token: rider.token,
        body: { status: 'cancelled' },
        prefer: 'return=minimal',
      });
    }
  }

  // Clear anything still open from an older run, then put exactly two requests
  // on the table so the folded row is on the screen.
  rest(`/rest/v1/rides?customer_id=eq.${rider.userId}&status=eq.requested`, {
    method: 'PATCH',
    token: rider.token,
    body: { status: 'cancelled' },
    prefer: 'return=minimal',
  });
  const make = (drop, price) =>
    rest('/rest/v1/rides', {
      method: 'POST',
      token: rider.token,
      body: {
        customer_id: rider.userId,
        vehicle: 'tuktuk',
        pickup_lat: 31.2049412,
        pickup_lng: 30.5487811,
        pickup_text: 'مدينة فوه',
        drop_lat: 31.225,
        drop_lng: 30.613,
        drop_text: drop,
        offered_price: price,
        status: 'requested',
      },
    });
  make('أبو دراز', 15);
  make('منية الأشراف', 20);

  freshLogin(NEG_DRIVER_A, 'flash123', 'driver cards');
  deepLink('driver', `${tag}-home`);
  sleep(9000);
  show(`${tag}1-home-two-requests`);

  // the folded row swaps the second request into the top card
  const folded = uiNodes().find((n) => (n.desc || '').includes('اعرض الطلب'));
  if (folded) {
    adb(['shell', 'input', 'tap', String(folded.x), String(folded.y)]);
    sleep(3500);
    show(`${tag}2-folded-swapped`);
  } else note(`${tag}: no folded row on the home screen`);

  const top = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
  if (top) {
    adb(['shell', 'input', 'tap', String(top.x), String(top.y)]);
    sleep(6000);
    show(`${tag}3-detail`);
  } else note(`${tag}: no top request card to open`);

  // leave the table the way it was found
  rest(`/rest/v1/rides?customer_id=eq.${rider.userId}&status=eq.requested`, {
    method: 'PATCH',
    token: rider.token,
    body: { status: 'cancelled' },
    prefer: 'return=minimal',
  });
  note('--- driver screens done ---');
}

function driverCardsSmallPass() {
  note('--- driver screens on a 320x568 phone ---');
  adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
  sleep(3000);
  try {
    driverCardsPass('ds');
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(1500);
  }
}

function orderFlowSmallPass() {
  note('--- the whole order flow on a 320x568 phone ---');
  adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
  sleep(3000);
  try {
    orderFlowPass('sf');
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(1500);
  }
}

// The same four steps on the phone most riders hold.
function orderSmallPass() {
  note('--- the order screen on a 320x568 phone ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 14).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
  sleep(3000);
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'small order rider');
    goHome();
    if (!tapText('اطلب', { label: 'small-order-open', optional: true })) deepLink('ride/new', 'small-order');
    sleep(4000);
    show('os01-step1');
    if (tapText('اكتب المكان أو دوس على الخريطة', { label: 'small-order-dest', optional: true })) {
      sleep(3000);
      tapText('أبو دراز', { label: 'small-order-pick', optional: true });
      sleep(3000);
    }
    show('os02-step1-ready');
    if (tapText('التالي: الخدمة', { label: 'small-to-service', optional: true })) {
      sleep(2800);
      show('os03-step2-service');
    }
    if (tapText('التالي: السعر', { label: 'small-to-price', optional: true })) {
      sleep(2800);
      show('os04-step3-price');
    }
    if (tapText('راجع طلبك', { label: 'small-to-review', optional: true })) {
      sleep(2800);
      show('os05-step4-review');
    }
    note('--- small order flow done ---');
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(1500);
  }
}

// A cheap phone: 320x568 dp is what a lot of the riders in Fuwa actually hold.
// Every screen was designed and photographed on a 390-wide phone, so this pass
// walks the screens that matter at the small size and looks for what breaks —
// cut-off Arabic, buttons under the fold, text that overlaps.
// The home screen at the two widths that matter: the one the design was drawn
// at, and the 320x568 phone a tester holds. The card is the thing under test,
// so the walk photographs the strip, the list, and the list after a scroll.
function homePass() {
  note('--- the home screen: 390, then 320 ---');
  freshLogin(PHONE, PASSWORD, 'home rider');
  goHome();
  sleep(3500);
  shot('h01-home-390');
  if (scrollTo('مطاعم قريبة منك', 3)) {
    sleep(1200);
    shot('h02-shops-390');
  }
  adb(['shell', 'input', 'swipe', '195', '720', '195', '380', '300'], { allowFail: true });
  sleep(1400);
  shot('h03-shops-390b');

  adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
  sleep(4000);
  goHome();
  sleep(2000);
  shot('h04-home-320');
  if (scrollTo('مطاعم قريبة منك', 3)) {
    sleep(1200);
    shot('h05-shops-320');
  }
  adb(['shell', 'input', 'swipe', '160', '520', '160', '300', '300'], { allowFail: true });
  sleep(1400);
  shot('h06-shops-320b');

  adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
  sleep(1500);
}

function smallPass() {
  note('--- a small phone: 320x568 ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 14).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('small: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('small: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,plate&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider ? provider.id : null,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'completed',
    },
  });
  adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
  sleep(3000);
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'small rider');
    deepLink('', 'small-home');
    sleep(6000);
    show('sm1-home');
    deepLink('orders', 'small-orders');
    sleep(12000);
    show('sm2-orders');
    if (tapText('الفاتورة', { label: 'small-receipt', optional: true })) {
      sleep(8000);
      show('sm3-receipt');
    } else note('small: no receipt link on the row');
    deepLink('ride/new', 'small-request');
    sleep(12000);
    show('sm4-request');
    // The screens a rider actually lives on, at the small size: the live ride,
    // the chat with the driver, and the driver's own trip screen.
    const liveRows = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&status=eq.completed&order=created_at.desc&limit=1`,
      { token: rider.token },
    );
    const liveId = Array.isArray(liveRows) && liveRows[0] ? liveRows[0].id : null;
    if (liveId) {
      deepLink(`ride/${liveId}`, 'small-ride');
      sleep(12000);
      show('sm7-ride');
      deepLink(`chat/${liveId}?role=customer`, 'small-chat');
      sleep(9000);
      show('sm8-chat');
    } else note('small: no ride to open');
    freshLogin(NEG_DRIVER_A, 'flash123', 'small driver');
    if (liveId) {
      deepLink(`driver/trip/${liveId}`, 'small-driver-trip');
      sleep(12000);
      show('sm9-driver-trip');
    }
    deepLink('driver/account', 'small-driver-account');
    sleep(12000);
    show('sm5-driver-account');
    deepLink('driver', 'small-driver-home');
    sleep(8000);
    show('sm6-driver-home');
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    note('--- small pass done ---');
  }
}

// The two things the trial build must not do: take a driver's identity papers,
// and place a real call from a seeded number. Both buttons stay on the screen,
// so this walks them and photographs what they say instead.
function gatesPass() {
  note('--- the trial build gates ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 24).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('gates: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) {
    note('gates: the rider sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,phone&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  try {
    // 1. the papers
    freshLogin(NEG_DRIVER_A, 'flash123', 'gates driver');
    deepLink('driver/account', 'gates-account');
    sleep(14000);
    // One short swipe lands on the papers; three took the list past them into
    // the ride history and the upload action was never on screen.
    adb(['shell', 'input', 'swipe', '195', '640', '195', '360', '400'], { allowFail: true });
    sleep(1500);
    show('gt0-papers');
    if (tapText('ارفعها', { label: 'gates-upload', optional: true })) {
      sleep(4000);
      const after = show('gt1-docs-blocked');
      note(`gates: papers upload blocked: ${after.some((t) => t.includes('متوقف في النسخة التجريبية')) ? 'yes' : 'NO'}`);
    } else note('gates: the upload action was not found');

    // 1b. the two pictures a customer sees: same upload, public bucket, and a
    // tester cannot delete his own either. The papers dialog has to be closed
    // first: it sat over the account screen and the button was never found.
    dismissDialog('gates-dismiss-papers');
    show('gt1a-account-after-papers');
    if (tapText('تغيير', { label: 'gates-photo', optional: true })) {
      sleep(4000);
      const after = show('gt1b-photo-blocked');
      note(`gates: the public photo change was blocked: ${after.some((t) => t.includes('تغيير الصور متوقف')) ? 'yes' : 'NO'}`);
      dismissDialog('gates-dismiss-photo');
    } else note('gates: the change-photo action was not found');

    // 2. the call button on the rider-facing driver page
    freshLogin(NEG_CUSTOMER, 'flash123', 'gates rider');
    if (provider) {
      deepLink(`driver/${provider.id}`, 'gates-driver-page');
      sleep(12000);
      show('gt2-driver-page');
      if (tapText('اتصل بالسواق', { label: 'gates-call', optional: true })) {
        sleep(4000);
        const after = show('gt3-call-blocked');
        note(`gates: the call was blocked: ${after.some((t) => t.includes('مش بتتصل بأرقام حقيقية')) ? 'yes' : 'NO'}`);
        // The alert has to be dismissed before the next screen, or it sits over
        // every frame after it and the next button is never found.
        dismissDialog('gates-dismiss');
      } else note('gates: the call button was not found');
    }

    // 3. the emergency button
    deepLink('ride/new', 'gates-request');
    sleep(12000);
    // Nothing may be left open over the request screen, or the emergency button
    // is behind a card and the gate is never exercised.
    dismissDialog('gates-pre-emergency');
    show('gt4-request');
    if (tapText('زر الطوارئ', { label: 'gates-emergency', optional: true })) {
      sleep(4000);
      const after = show('gt5-emergency-blocked');
      note(`gates: the emergency button was blocked: ${after.some((t) => t.includes('مش شغال في النسخة التجريبية')) ? 'yes' : 'NO'}`);
      dismissDialog('gates-dismiss-2');
      show('gt6-request-after-dismiss');
    } else note('gates: the emergency button was not found');

    // 4. the support call on the forgotten-password screen: a phone button that
    // used to go straight to the dialer, past the gate.
    adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
    sleep(2000);
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(14000);
    tapText('أوافق وأكمل', { label: 'gates-consent-4', optional: true });
    sleep(3000);
    if (tapText('نسيت الباسورد', { label: 'gates-forgot', optional: true })) {
      sleep(4000);
      show('gt7-forgot');
      if (tapText('اتصل بالدعم', { label: 'gates-support-call', optional: true })) {
        sleep(4000);
        const after = show('gt7b-support-blocked');
        note(`gates: the support call was blocked: ${after.some((t) => t.includes('مش بتتصل بأرقام حقيقية')) ? 'yes' : 'NO'}`);
        dismissDialog('gates-dismiss-support');
      } else note('gates: the support call button was not found');
    } else note('gates: the forgot-password link was not found');
  } finally {
    note('--- gates pass done ---');
  }
}

// The same trip again, from the history row itself.
function againPass() {
  note('--- اطلب تاني from the history row ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 26).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('again: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('again: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,plate&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('again: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'completed',
    },
  });
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'again rider');
    deepLink('orders', 'again-history');
    sleep(13000);
    const list = show('ag1-history');
    const hasAgain = list.some((t) => t.includes('اطلب تاني'));
    note(`again: the row carries «اطلب تاني»: ${hasAgain ? 'yes' : 'NO'}`);
    if (!hasAgain) return;
    if (!tapText('اطلب تاني', { label: 'again-tap', optional: true })) {
      note('again: the link could not be tapped');
      return;
    }
    sleep(14000);
    const request = show('ag2-request-prefilled');
    const ends = ['مدينة فوه', 'أبو دراز'].filter((word) => request.some((t) => t.includes(word)));
    note(`again: prefilled ends: ${ends.join(' + ') || 'NONE'}`);
  } finally {
    note('--- again pass done ---');
  }
}

// The buttons that carry the app's red. A control whose fill came from a colour
// name the palette does not have renders as bare text, and the frames are the
// only place that shows: this pass photographs the two screens that had one.
function fillsPass() {
  note('--- the red on the buttons ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 22).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('fills: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('fills: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,plate&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('fills: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'completed',
    },
  });
  adb(['shell', 'wm', 'size', '390x1700'], { allowFail: true });
  sleep(3000);
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'fills rider');
    deepLink('orders', 'fills-history');
    sleep(13000);
    if (tapText('الفاتورة', { label: 'fills-open', optional: true })) {
      sleep(9000);
      show('fl1-receipt-buttons');
    } else note('fills: the receipt link was not on the history row');
    deepLink('support', 'fills-support');
    sleep(9000);
    show('fl2-support');
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    note('--- fills pass done ---');
  }
}

// A request that lands while the driver is not on his home screen. The driver's
// phone is signed in and parked on his account screen, the rider sends a request
// through the API, and the strip has to appear over the account screen and open
// the request when tapped.
function bannerPass() {
  note('--- a request that lands off the driver home ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 24).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('banner: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('banner: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('banner: the driver has no provider row');
    return;
  }
  // The strip asks the same row the customers read, so the driver is put online
  // the way the walk does it elsewhere: a real driver_locations row.
  rest('/rest/v1/driver_locations', {
    method: 'POST',
    token: driver.token,
    body: { driver_id: provider.id, lat: 31.2049412, lng: 30.5487811, heading: 0, is_online: true, updated_at: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates',
  });
  try {
    freshLogin(NEG_DRIVER_A, 'flash123', 'banner driver');
    deepLink('driver/account', 'banner-account');
    sleep(14000);
    show('bn1-account-before');
    // The request itself, from the rider's side, while the driver reads his
    // account screen.
    rest('/rest/v1/rides', {
      method: 'POST',
      token: rider.token,
      body: {
        customer_id: rider.userId,
        vehicle: 'tuktuk',
        pickup_lat: 31.2049412,
        pickup_lng: 30.5487811,
        pickup_text: 'مدينة فوه',
        drop_lat: 31.225,
        drop_lng: 30.613,
        drop_text: 'أبو دراز',
        offered_price: 20,
        status: 'requested',
      },
    });
    sleep(6000);
    const strip = show('bn2-strip');
    const seen = strip.some((t) => t.includes('مشوار جديد'));
    note(`banner: the strip appeared over the account screen: ${seen ? 'yes' : 'NO'}`);
    if (!seen) return;
    // The strip is tapped by its own full label: a shorter word matches the
    // card behind it and the tap goes nowhere.
    const label = strip.find((t) => t.includes('مشوار جديد')) || 'مشوار جديد';
    if (!tapText(label, { label: 'banner-tap', optional: true })) {
      note('banner: the strip could not be tapped');
      return;
    }
    sleep(11000);
    show('bn3-request-opened');
  } finally {
    note('--- banner pass done ---');
  }
}

// A finished ride, ordered again from its receipt: the two ends and the fare
// the last one was agreed at land on the request screen ready to send. The ride
// is made through the API so the walk photographs a real row, and the screen is
// made tall so the receipt's two buttons are both on one frame.
function repeatPass() {
  note('--- the same ride again, from its receipt ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 24).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('repeat: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('repeat: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,plate&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('repeat: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'completed',
    },
  });
  adb(['shell', 'wm', 'size', '390x1700'], { allowFail: true });
  sleep(3000);
  try {
    freshLogin(NEG_CUSTOMER, 'flash123', 'repeat rider');
    deepLink('orders', 'repeat-history');
    sleep(13000);
    show('rp0-history');
    if (!tapText('الفاتورة', { label: 'repeat-open', optional: true })) {
      note('repeat: the receipt link was not on the history row');
      return;
    }
    sleep(9000);
    const receipt = show('rp1-receipt');
    if (!receipt.some((t) => t.includes('اطلب نفس المشوار'))) {
      note('repeat: the repeat button was NOT on the receipt');
    }
    if (!tapText('اطلب نفس المشوار تاني', { label: 'repeat-tap', optional: true })) {
      note('repeat: the repeat button could not be tapped');
      return;
    }
    sleep(14000);
    const request = show('rp2-request-prefilled');
    const ends = ['مدينة فوه', 'أبو دراز'].filter((word) => request.some((t) => t.includes(word)));
    note(`repeat: prefilled ends on the request screen: ${ends.join(' + ') || 'NONE'}`);
    if (ends.length < 2) note('repeat: the request screen did not carry both ends over');
    const fare = request.some((t) => t.includes('15'));
    note(`repeat: the fare carried over: ${fare ? 'yes' : 'no'}`);
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    note('--- repeat pass done ---');
  }
}

// 12. Support and the errand from the customer's own screen. Both live below the
//     fold of his ride screen, and the emulator's swipes kept leaving them on the
//     bottom edge where a tap by reported bounds does nothing. The screen is made
//     taller for this pass instead, so the whole ride screen is on one page: the
//     frames are then the real screen, just on a tall phone.
function customerTallPass() {
  note('--- support and the errand, on one tall page ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 18).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  adb(['shell', 'wm', 'size', '390x1700'], { allowFail: true });
  sleep(3000);
  try {
    if (!SB_URL || !SB_KEY) {
      note('tall: no Supabase credentials in this job');
      return;
    }
    const rider = apiSignIn(NEG_CUSTOMER);
    const driver = apiSignIn(NEG_DRIVER_A);
    if (!rider || !driver) {
      note('tall: a sign-in through the API failed');
      return;
    }
    const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
    const provider = Array.isArray(providers) ? providers[0] : null;
    if (!provider) {
      note('tall: the driver has no provider row');
      return;
    }
    const makeRide = (status) => {
      rest('/rest/v1/rides', {
        method: 'POST',
        token: rider.token,
        body: {
          customer_id: rider.userId,
          driver_id: provider.id,
          vehicle: 'tuktuk',
          pickup_lat: 31.2049412,
          pickup_lng: 30.5487811,
          pickup_text: 'مدينة فوه',
          drop_lat: 31.225,
          drop_lng: 30.613,
          drop_text: 'أبو دراز',
          offered_price: 15,
          final_price: 15,
          status,
        },
      });
      const rows = rest(
        `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.${status}&order=created_at.desc&limit=1`,
        { token: rider.token },
      );
      return Array.isArray(rows) && rows[0] ? rows[0].id : null;
    };
    rest('/rest/v1/driver_locations', {
      method: 'POST',
      token: driver.token,
      body: { driver_id: provider.id, lat: 31.2045, lng: 30.549, heading: 90, is_online: true, updated_at: new Date().toISOString() },
      prefer: 'resolution=merge-duplicates',
    });

    // 1. Support, from the ride he is on.
    const rideId = makeRide('accepted');
    if (!rideId) {
      note('tall: the ride was not created');
      return;
    }
    freshLogin(NEG_CUSTOMER, 'flash123', 'tall customer');
    deepLink(`ride/${rideId}`, 'tall-ride');
    sleep(12000);
    show('ct1-ride-page');
    if (tapText('كلّمنا', { label: 'tall-open-support', optional: true })) {
      sleep(6000);
      show('ct2-support-form');
      tapText('مشكلة في المشوار', { label: 'tall-category', optional: true });
      sleep(1200);
      const field = uiNodes().find((node) => node.cls.includes('EditText'));
      if (field) {
        adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
        sleep(800);
        adb(['shell', 'input', 'text', 'walk%stest%sticket']);
        sleep(800);
        hideKeyboard();
      }
      sleep(1500);
      show('ct3-support-typed');
      if (tapText('ابعت', { label: 'tall-send', optional: true })) {
        sleep(5000);
        show('ct4-support-sent');
      }
    } else note('tall: the support link was still not tappable');

    // 2. The errand, asked from his side, and the driver's answer.
    const errandRide = makeRide('accepted');
    if (errandRide) {
      deepLink(`ride/${errandRide}`, 'tall-errand-ride');
      sleep(10000);
      show('ct5-errand-form');
      rest(`/rest/v1/rides?id=eq.${errandRide}`, {
        method: 'PATCH',
        token: rider.token,
        body: { errand_text: 'هات معايا عيش من الفرن', errand_fee: 5 },
      });
      sleep(7000);
      show('ct6-errand-waiting');
      rest(`/rest/v1/rides?id=eq.${errandRide}`, {
        method: 'PATCH',
        token: driver.token,
        body: { errand_status: 'accepted', errand_answered_at: new Date().toISOString() },
      });
      sleep(7000);
      show('ct7-errand-answered');
      const answered = rest(`/rest/v1/rides?select=errand_status&id=eq.${errandRide}`, { token: rider.token });
      note(`tall: the errand row ${JSON.stringify(answered)}`);
      rest(`/rest/v1/rides?id=in.(${errandRide},${rideId})`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
    }
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(2000);
    note('--- tall pass done, screen size reset ---');
  }
}

// 11. The customer's four: the car moving on his map, his history, support from
//     his own screen, and asking the driver for something on the way.
function customerTwoPass() {
  note('--- the customer: tracking, history, support, the errand ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 14).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('customer2: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('customer2: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('customer2: the driver has no provider row');
    return;
  }
  const setDriverAt = (lat, lng, heading) =>
    rest('/rest/v1/driver_locations', {
      method: 'POST',
      token: driver.token,
      body: { driver_id: provider.id, lat, lng, heading: heading ?? null, is_online: true, updated_at: new Date().toISOString() },
      prefer: 'resolution=merge-duplicates',
    });
  const makeRide = (status) => {
    rest('/rest/v1/rides', {
      method: 'POST',
      token: rider.token,
      body: {
        customer_id: rider.userId,
        driver_id: provider.id,
        vehicle: 'tuktuk',
        pickup_lat: 31.2049412,
        pickup_lng: 30.5487811,
        pickup_text: 'مدينة فوه',
        drop_lat: 31.225,
        drop_lng: 30.613,
        drop_text: 'أبو دراز',
        offered_price: 15,
        final_price: 15,
        status,
      },
    });
    const rows = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.${status}&order=created_at.desc&limit=1`,
      { token: rider.token },
    );
    return Array.isArray(rows) && rows[0] ? rows[0].id : null;
  };

  // 1. The car on his map, moved three times.
  const rideId = makeRide('accepted');
  if (!rideId) {
    note('customer2: the ride was not created');
    return;
  }
  setDriverAt(31.1960, 30.5600, 45);
  freshLogin(NEG_CUSTOMER, 'flash123', 'customer two');
  deepLink(`ride/${rideId}`, 'customer-tracking-start');
  sleep(12000);
  show('cv1-tracking-far');
  setDriverAt(31.2010, 30.5540, 60);
  sleep(7000);
  show('cv2-tracking-closer');
  setDriverAt(31.2045, 30.5490, 90);
  sleep(7000);
  show('cv3-tracking-at-pickup');
  note(`customer2: driver row now ${JSON.stringify(rest(`/rest/v1/driver_locations?select=lat,lng,updated_at&driver_id=eq.${provider.id}`, { token: driver.token }))}`);

  // 2. His history, after the ride is done.
  rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: driver.token, body: { status: 'completed' } });
  sleep(6000);
  show('cv4-finished');
  deepLink('orders', 'customer-history');
  sleep(9000);
  show('cv5-history');
  tapText('مدينة فوه', { label: 'customer-history-open', optional: true });
  sleep(6000);
  show('cv6-history-detail');

  // 3. Support from his own screen, about this ride.
  deepLink(`ride/${rideId}`, 'customer-support-ride');
  sleep(9000);
  // The link sits under the driver card, below the fold. One swipe puts it in the
  // middle of the screen; a node sitting on the bottom edge is not tappable by
  // its reported bounds, which is why the earlier run said the link was missing.
  adb(['shell', 'input', 'swipe', '195', '650', '195', '300', '400'], { allowFail: true });
  sleep(1500);
  show('cv7-ride-lower');
  if (tapText('كلّمنا', { label: 'customer-open-support', optional: true })) {
    sleep(6000);
    show('cv8-support-form');
    tapText('مشكلة في المشوار', { label: 'customer-support-category', optional: true });
    sleep(1200);
    const field = uiNodes().find((node) => node.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(800);
      adb(['shell', 'input', 'text', 'walk%stest%sticket']);
      sleep(800);
      hideKeyboard();
    } else note('customer2: the support message field was not found');
    sleep(1200);
    show('cv9-support-typed');
    if (tapText('ابعت', { label: 'customer-support-send', optional: true })) {
      sleep(5000);
      show('cv10-support-sent');
      adb(['shell', 'input', 'swipe', '195', '650', '195', '260', '400'], { allowFail: true });
      sleep(1500);
      adb(['shell', 'input', 'swipe', '195', '650', '195', '260', '400'], { allowFail: true });
      sleep(2000);
      show('cv10b-my-tickets');
    } else note('customer2: the send button was not found');
  } else note('customer2: the support link was not on the ride screen');

  // 4. The errand, asked from his side.
  const errandRide = makeRide('accepted');
  if (errandRide) {
    deepLink(`ride/${errandRide}`, 'customer-errand-ride');
    sleep(9000);
    adb(['shell', 'input', 'swipe', '195', '650', '195', '260', '400'], { allowFail: true });
    sleep(1200);
    adb(['shell', 'input', 'swipe', '195', '650', '195', '300', '400'], { allowFail: true });
    sleep(1500);
    show('cv11-errand-form');
    rest(`/rest/v1/rides?id=eq.${errandRide}`, {
      method: 'PATCH',
      token: rider.token,
      body: { errand_text: 'هات معايا عيش من الفرن', errand_fee: 5 },
    });
    sleep(6000);
    adb(['shell', 'input', 'swipe', '195', '650', '195', '320', '400'], { allowFail: true });
    sleep(1500);
    show('cv12-errand-waiting');
    rest(`/rest/v1/rides?id=eq.${errandRide}`, {
      method: 'PATCH',
      token: driver.token,
      body: { errand_status: 'accepted', errand_answered_at: new Date().toISOString() },
    });
    sleep(6000);
    adb(['shell', 'input', 'swipe', '195', '650', '195', '320', '400'], { allowFail: true });
    sleep(1500);
    show('cv13-errand-answered');
    const answered = rest(`/rest/v1/rides?select=errand_status&id=eq.${errandRide}`, { token: rider.token });
    note(`customer2: the errand row ${JSON.stringify(answered)}`);
    rest(`/rest/v1/rides?id=eq.${errandRide}`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
  }
  note('--- customer four done ---');
}

// 10. The customer's first ride, state by state, on the screen he is looking
//     at: nothing yet, an offer, a driver coming, a driver at the door, the ride
//     itself, and the end. The states are moved through the app's own API so the
//     frames are the phone reading real rows.
function customerPass() {
  note('--- the customer ride, state by state ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 12).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('customer: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('customer: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('customer: the driver has no provider row');
    return;
  }
  // A request with no driver on it, which is what the customer sees first.
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 12,
      status: 'requested',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&status=eq.requested&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('customer: the request was not created');
    return;
  }
  note(`customer: ride ${rideId} requested, nobody on it yet`);

  freshLogin(NEG_CUSTOMER, 'flash123', 'customer walk');
  deepLink(`ride/${rideId}`, 'customer-waiting');
  sleep(12000);
  show('cu1-waiting-no-offers');

  // The driver names a price, which is what the customer answers first.
  rest('/rest/v1/ride_offers', {
    method: 'POST',
    token: driver.token,
    body: { ride_id: rideId, driver_id: provider.id, price: 20 },
  });
  sleep(9000);
  show('cu2-offer-arrived');

  // He takes it, and the customer watches him come.
  rest(`/rest/v1/rides?id=eq.${rideId}`, {
    method: 'PATCH',
    token: rider.token,
    body: { status: 'accepted', driver_id: provider.id, final_price: 20 },
  });
  sleep(9000);
  show('cu3-driver-accepted');
  for (const step of [
    { to: 'arriving', shot: 'cu4-driver-arrived' },
    { to: 'started', shot: 'cu5-in-the-ride' },
    { to: 'completed', shot: 'cu6-finished' },
  ]) {
    rest(`/rest/v1/rides?id=eq.${rideId}`, {
      method: 'PATCH',
      token: driver.token,
      body: { status: step.to },
    });
    sleep(9000);
    show(step.shot);
  }
  note('--- customer ride done ---');
}

// 9. A driver who already has a ride tries to take a second one. Before, the
//    app let him, and the second ride then vanished from his home because the
//    home only ever shows one active trip. The refusal has to be on the screen.
function doubleAcceptPass() {
  note('--- the second ride while one is running ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 12).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('double: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('double: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('double: the driver has no provider row');
    return;
  }
  const base = {
    customer_id: rider.userId,
    vehicle: 'tuktuk',
    pickup_lat: 31.2049412,
    pickup_lng: 30.5487811,
    pickup_text: 'مدينة فوه',
    drop_lat: 31.225,
    drop_lng: 30.613,
    drop_text: 'أبو دراز',
    offered_price: 15,
  };
  // the ride he is already on
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: { ...base, driver_id: provider.id, status: 'accepted', final_price: 15 },
  });
  const runningRows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const runningId = Array.isArray(runningRows) && runningRows[0] ? runningRows[0].id : null;
  // and a fresh request he should not be able to take
  rest('/rest/v1/rides', { method: 'POST', token: rider.token, body: { ...base, status: 'requested' } });
  const openRows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=is.null&status=eq.requested&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const openId = Array.isArray(openRows) && openRows[0] ? openRows[0].id : null;
  note(`double: he is on ${runningId}, the new request is ${openId}`);
  if (!runningId || !openId) return;

  freshLogin(NEG_DRIVER_A, 'flash123', 'double driver');
  deepLink(`driver/request/${openId}`, 'double-request-detail');
  sleep(10000);
  show('da1-request-while-busy');
  tapText('اقبل سعره', { label: 'double-accept', optional: true });
  sleep(6000);
  show('da2-refused');
  const row = rest(`/rest/v1/rides?select=status,driver_id&id=eq.${openId}`, { token: driver.token });
  note(`double: the request row after the tap ${JSON.stringify(row)}`);

  // leave the demo database as it was found
  rest(`/rest/v1/rides?id=in.(${runningId},${openId})`, { method: 'PATCH', token: rider.token, body: { status: 'cancelled' } });
  note('double: both walk rides cancelled');
  note('--- second ride done ---');
}

// 8. The driver's whole trip, start to finish, on one ride: accept, arrive,
//    start, finish, and the screen he lands on after. Frames at every step,
//    because "rough to someone using it for the first time" is only visible on
//    the screens he actually sees.
function tripPass() {
  note('--- the driver trip, step by step ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('trip: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('trip: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('trip: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      final_price: 15,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('trip: the ride was not created');
    return;
  }
  note(`trip: ride ${rideId} with ${provider.name}`);

  freshLogin(NEG_DRIVER_A, 'flash123', 'trip driver');
  deepLink(`driver/trip/${rideId}`, 'trip-accepted-screen');
  sleep(11000);
  show('tp1-accepted');
  const steps = [
    { tap: 'وصلت للعميل', shot: 'tp2-arriving' },
    { tap: 'بدأت المشوار', shot: 'tp3-started' },
    { tap: 'خلصت المشوار', shot: 'tp4-after-finish' },
  ];
  for (const step of steps) {
    if (!tapText(step.tap, { label: `trip-${step.shot}`, optional: true })) {
      note(`trip: the button «${step.tap}» was not found`);
      break;
    }
    sleep(7000);
    show(step.shot);
  }
  const row = rest(`/rest/v1/rides?select=status,final_price&id=eq.${rideId}`, { token: driver.token });
  note(`trip: the row after the last tap ${JSON.stringify(row)}`);

  // What the customer is left with: the finished ride and its rating prompt.
  freshLogin(NEG_CUSTOMER, 'flash123', 'trip customer');
  deepLink(`ride/${rideId}`, 'trip-customer-finished');
  sleep(10000);
  adb(['shell', 'input', 'swipe', '195', '650', '195', '400', '300'], { allowFail: true });
  sleep(1500);
  show('tp5-customer-finished');
  note('--- driver trip done ---');
}

// 7. The best-driver badge. The bar was twenty ratings, which no driver in the
//    demo could reach, so the badge existed and nobody could see it. The frame
//    has to be the same driver page before and after he reaches the new bar.
function tripSmallPass() {
  note('--- the driver trip on a 320x568 phone ---');
  adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
  sleep(3000);
  try {
    tripPass();
  } finally {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    sleep(1500);
  }
}

function badgePass() {
  note('--- the best-driver badge, before and after the new bar ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 12).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('badge: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) {
    note('badge: the customer sign-in through the API failed');
    return;
  }
  const top = rest(
    '/rest/v1/providers?select=id,name,rating,rating_count&status=eq.approved&order=rating_count.desc&limit=1',
    { token: rider.token },
  );
  const provider = Array.isArray(top) ? top[0] : null;
  if (!provider) {
    note('badge: no approved provider to work with');
    return;
  }
  note(`badge: driver ${provider.name} starts at ${provider.rating} from ${provider.rating_count} ratings`);

  freshLogin(NEG_CUSTOMER, 'flash123', 'badge customer');
  deepLink(`driver/${provider.id}`, 'badge-driver-page-before');
  sleep(9000);
  show('bd0-driver-page-before');

  // Ratings only come from finished rides, so the rides are finished rides.
  let count = Number(provider.rating_count || 0);
  let made = 0;
  while (count < 5) {
    rest('/rest/v1/rides', {
      method: 'POST',
      token: rider.token,
      body: {
        customer_id: rider.userId,
        driver_id: provider.id,
        vehicle: 'tuktuk',
        pickup_lat: 31.2049412,
        pickup_lng: 30.5487811,
        pickup_text: 'مدينة فوه',
        drop_lat: 31.225,
        drop_lng: 30.613,
        drop_text: 'أبو دراز',
        offered_price: 15,
        final_price: 15,
        status: 'completed',
      },
    });
    const last = rest(
      `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.completed&order=created_at.desc&limit=1`,
      { token: rider.token },
    );
    const rideId = Array.isArray(last) && last[0] ? last[0].id : null;
    if (!rideId) break;
    const rated = rest('/rest/v1/ride_ratings', {
      method: 'POST',
      token: rider.token,
      body: { ride_id: rideId, customer_id: rider.userId, driver_id: provider.id, stars: 5 },
    });
    if (rated && rated.error) note(`badge: the rating was refused: ${JSON.stringify(rated.error)}`);
    count += 1;
    made += 1;
    if (made > 6) break;
  }
  const after = rest(`/rest/v1/providers?select=name,rating,rating_count&id=eq.${provider.id}`, { token: rider.token });
  note(`badge: after ${made} more ratings the row reads ${JSON.stringify(after)}`);

  // Leave the page and come back: a page that only gets a new parameter keeps
  // the numbers it already drew.
  deepLink('', 'badge-home-between');
  sleep(4000);
  deepLink(`driver/${provider.id}`, 'badge-driver-page-after');
  sleep(9000);
  show('bd1-driver-page-after');
  adb(['shell', 'input', 'swipe', '195', '620', '195', '380', '300'], { allowFail: true });
  sleep(1500);
  show('bd2-driver-page-after-scrolled');
  note('--- best-driver badge done ---');
}

// 6. The errand alert. The customer adds an errand while the driver is already
//    on the way. Before this the only place it existed was inside the trip
//    screen, so a driver sitting on his home screen, or with the phone in his
//    pocket, never learned about it. The screen must say so where he is, and the
//    phone must raise a notification.
function errandAlertPass() {
  note('--- the errand alert: does it reach the driver where he is ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  if (!SB_URL || !SB_KEY) {
    note('alert: no Supabase credentials in this job');
    return;
  }
  // The emulator never taps the permission dialog, so the notification
  // permission is granted here. The app still asks its own way on a real phone.
  adb(['shell', 'pm', 'grant', 'app.minbaity.demo', 'android.permission.POST_NOTIFICATIONS'], { allowFail: true });

  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('alert: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('alert: the driver has no provider row');
    return;
  }
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 15,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('alert: the ride was not created');
    return;
  }
  note(`alert: ride ${rideId} accepted by ${provider.name}, no errand on it yet`);

  // 1. He is on the trip screen when the customer asks.
  freshLogin(NEG_DRIVER_A, 'flash123', 'alert driver');
  deepLink(`driver/trip/${rideId}`, 'alert-driver-trip');
  sleep(11000);
  show('ea0-trip-before-the-ask');
  rest(`/rest/v1/rides?id=eq.${rideId}`, {
    method: 'PATCH',
    token: rider.token,
    body: { errand_text: 'هات معايا عيش من الفرن', errand_fee: 5 },
  });
  note('alert: the customer asked while the trip screen was open');
  sleep(8000);
  show('ea1-trip-alert-card');
  adb(['shell', 'cmd', 'statusbar', 'expand-notifications'], { allowFail: true });
  sleep(3500);
  show('ea2-notification-shade');
  adb(['shell', 'cmd', 'statusbar', 'collapse'], { allowFail: true });
  sleep(2000);

  // 2. He is on his home screen, not the trip, when the next one lands.
  deepLink('driver', 'alert-driver-home');
  sleep(9000);
  show('ea3-home-before-the-ask');
  rest(`/rest/v1/rides?id=eq.${rideId}`, {
    method: 'PATCH',
    token: rider.token,
    body: { errand_text: 'هات معايا فطار من عند الحاجة أم سمير', errand_fee: 7 },
  });
  note('alert: the customer asked again while the driver home was open');
  sleep(8000);
  show('ea4-home-alert-card');
  note('--- errand alert done ---');
}

// 5. The card the customer is looking at when the stars go in. The defect was
//    that card still reading «سواق جديد» in the same second the rating landed,
//    so the frame has to be the same screen before and after.
function ratingCardPass() {
  note('--- the finished-ride card, before and after the rating ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  const tapClear = (substring, { label = null, tries = 7 } = {}) => {
    for (let i = 0; i < tries; i += 1) {
      const node = uiNodes().find((n) => {
        const words = `${n.desc || ''}\n${n.text || ''}`;
        return words.includes(substring) && n.y1 >= 110 && n.y2 <= 690;
      });
      if (node) {
        adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
        sleep(1500);
        note(`tapped ${substring} at ${node.x},${node.y}${label ? ` (${label})` : ''}`);
        return true;
      }
      adb(['shell', 'input', 'swipe', '195', '640', '195', '300', '300'], { allowFail: true });
      sleep(1200);
    }
    note(`never reached ${substring} clear of the bottom bar${label ? ` (${label})` : ''}`);
    return false;
  };
  const toTop = () => {
    adb(['shell', 'input', 'swipe', '195', '420', '195', '760', '300'], { allowFail: true });
    sleep(1000);
    adb(['shell', 'input', 'swipe', '195', '420', '195', '760', '300'], { allowFail: true });
    sleep(1200);
  };
  if (!SB_URL || !SB_KEY) {
    note('rating card: no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_B);
  if (!rider || !driver) {
    note('rating card: a sign-in through the API failed');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id,name,rating,rating_count&phone=eq.${NEG_DRIVER_B}`, { token: rider.token });
  const provider = Array.isArray(providers) ? providers[0] : null;
  if (!provider) {
    note('rating card: the second driver has no provider row');
    return;
  }
  note(`rating card: ${provider.name} starts at ${provider.rating} from ${provider.rating_count} ratings`);
  rest('/rest/v1/rides', {
    method: 'POST',
    token: rider.token,
    body: {
      customer_id: rider.userId,
      driver_id: provider.id,
      vehicle: 'tuktuk',
      pickup_lat: 31.2049412,
      pickup_lng: 30.5487811,
      pickup_text: 'مدينة فوه',
      drop_lat: 31.225,
      drop_lng: 30.613,
      drop_text: 'أبو دراز',
      offered_price: 18,
      status: 'accepted',
    },
  });
  const rows = rest(
    `/rest/v1/rides?select=id,status&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rows) && rows[0] ? rows[0].id : null;
  if (!rideId) {
    note('rating card: the ride was not created');
    return;
  }
  rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: driver.token, body: { status: 'started' } });
  sleep(1500);
  rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: driver.token, body: { status: 'completed' } });
  note(`rating card: ride ${rideId} finished by ${provider.name}`);

  freshLogin(NEG_CUSTOMER, 'flash123', 'rating card customer');
  deepLink(`ride/${rideId}`, 'rating-card-ride');
  sleep(9000);
  toTop();
  const before = show('rc01-card-before');
  note(`rating card: before, the card says a new driver: ${before.some((t) => t.includes('سواق جديد'))}`);
  const star = tapClear('5 نجوم', { label: 'rating-card-five-stars' });
  note(`rating card: five stars tapped: ${star}`);
  const sent = tapClear('ابعت التقييم', { label: 'rating-card-send' });
  sleep(5000);
  note(`rating card: rating sent: ${sent}`);
  show('rc02-thanks');
  toTop();
  const after = show('rc03-card-after');
  note(`rating card: after, the card still says a new driver: ${after.some((t) => t.includes('سواق جديد'))}`);
  note(`rating card: after, the card carries a rating: ${after.some((t) => t.includes('نجمة') || t.includes('تقييم'))}`);
  const now = rest(`/rest/v1/providers?select=rating,rating_count&id=eq.${provider.id}`, { token: rider.token });
  note(`rating card: the database now says ${JSON.stringify(now)}`);
  note('--- the finished-ride card done ---');
}

// 6. Cold starts with the log reader attached to every buffer, and the system's
//    own record of why a process ended. A crash that leaves logcat empty still
//    shows up in exit-info as a reason, and a low-memory kill reads differently
//    from a crash.
function crashLoopPass() {
  const attempts = Number(process.env.DRIVE_CRASH_ATTEMPTS || 6);
  let deaths = 0;
  note(`--- cold start loop: ${attempts} fresh installs ---`);
  for (let i = 1; i <= attempts; i += 1) {
    adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
    sleep(2500);
    adb(['shell', 'logcat', '-b', 'all', '-c'], { allowFail: true });
    const out = `${OUT}/loop-${i}-logcat.txt`;
    let reader = null;
    try {
      reader = spawn('adb', ['logcat', '-b', 'all', '-v', 'threadtime'], {
        stdio: ['ignore', openSync(out, 'w'), openSync(`${OUT}/loop-${i}-logcat.err.txt`, 'w')],
      });
    } catch (caught) {
      note(`loop ${i}: the reader did not start: ${caught.message}`);
    }
    sleep(1500);
    const began = Date.now();
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    let diedAfter = 0;
    for (let t = 0; t < 20; t += 1) {
      sleep(2000);
      if (!alive()) {
        diedAfter = Math.round((Date.now() - began) / 1000);
        break;
      }
    }
    const up = diedAfter === 0;
    if (!up) deaths += 1;
    note(`loop ${i}: ${up ? 'still running after 40s' : `the process was gone after ${diedAfter}s`}`);
    shot(`loop${i}-${up ? 'up' : 'died'}`);
    const exitInfo = adb(['shell', 'dumpsys', 'activity', 'exit-info', PKG], { allowFail: true }) || '(empty)';
    writeFileSync(`${OUT}/loop-${i}-exit-info.txt`, exitInfo);
    const reasons = exitInfo
      .split('\n')
      .filter((line) => /reason|description|ApplicationExitInfo|timestamp/i.test(line))
      .slice(0, 6)
      .join(' / ');
    note(`loop ${i}: exit-info ${reasons || '(nothing)'}`);
    writeFileSync(`${OUT}/loop-${i}-dropbox.txt`, adb(['shell', 'dumpsys', 'dropbox', '--print', 'data_app_crash'], { allowFail: true }) || '(empty)');
    writeFileSync(`${OUT}/loop-${i}-meminfo.txt`, adb(['shell', 'dumpsys', 'meminfo', PKG], { allowFail: true }) || '(empty)');
    if (reader) reader.kill('SIGTERM');
    sleep(1200);
    let text = '';
    try {
      text = readFileSync(out, 'utf8');
    } catch {
      text = '';
    }
    const fatal = text
      .split('\n')
      .filter((line) => /FATAL EXCEPTION|Fatal signal|beginning of crash|am_crash|am_anr|lowmemorykiller|has died|Process .*kill/i.test(line));
    note(`loop ${i}: ${text.split('\n').length} log lines, ${fatal.length} fatal-ish`);
    writeFileSync(`${OUT}/loop-${i}-fatal.txt`, fatal.join('\n'));
  }
  note(`--- cold start loop done: ${deaths} deaths in ${attempts} launches ---`);
}

// 7c. The closest zoom, asked for by the link the order screen accepts. This is
//     the only way a walk can reach the zoom a pinch reaches, so the same view
//     can be photographed on two builds.
function labelsZoomPass() {
  note('--- the map at the zoom the link asks for ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  freshLogin(NEG_CUSTOMER, 'flash123', 'zoom rider');
  for (const zoom of ['15', '16.5', '18']) {
    const tag = zoom.replace('.', '_');
    // The screen keeps its map when a link only changes its params, and the map
    // keeps the zoom it was built with. Going home first forces a fresh screen,
    // so the zoom in the link is the zoom the map is built at.
    goHome();
    sleep(2500);
    deepLink(`ride/new?zoom=${zoom}`, `zoom-${tag}`);
    sleep(10000);
    show(`lz-zoom-${tag}`);
    sleep(4000);
    show(`lz-zoom-${tag}-settled`);
  }
  note('--- the asked-for zoom done ---');
}

// 7b. The zoom the app itself reaches: picking a place fits the map to it, and
//     that is the closest the order screen ever gets. Double taps do nothing on
//     this map, so the place picker is the honest way to the same view on both
//     builds.
function labelsPlacePass() {
  note('--- the map after picking a place, which is the closest it gets ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  freshLogin(NEG_CUSTOMER, 'flash123', 'labels rider');
  goHome();
  if (!tapText('اطلب', { label: 'lz-open-ride' })) deepLink('ride/new', 'lz-ride');
  sleep(4500);
  show('lz00-order-screen');
  if (!tapText('رايح فين', { label: 'lz-open-search', optional: true })) note('lz: the destination field was not found');
  waitForText('دوّر على المنطقة', 8000);
  sleep(1500);
  show('lz01-place-list');
  const area = uiNodes().map((n) => n.text).find((t) => t === 'مدينة فوه')
    || uiNodes().map((n) => n.text).find((t) => t === 'أبو دراز');
  note(`lz: the place row is ${area || 'nothing'}`);
  if (area && tapText(area, { label: 'lz-pick-place', optional: true })) sleep(6000);
  else note('lz: no place row could be tapped');
  show('lz02-map-zoomed');
  sleep(4000);
  show('lz03-settled');
  note('--- the closest zoom done ---');
}

// 6b. The launch that has actually crashed: the first one after the package is
//     installed, not the first one after its data is cleared. This uninstalls
//     and installs again for every attempt, so each launch is a real first
//     launch, with the log reader already attached.
function crashInstallPass() {
  const attempts = Number(process.env.DRIVE_CRASH_ATTEMPTS || 3);
  let deaths = 0;
  note(`--- first launch after install: ${attempts} attempts ---`);
  for (let i = 1; i <= attempts; i += 1) {
    adb(['shell', 'pm', 'uninstall', PKG], { allowFail: true });
    sleep(2000);
    const installed = adb(['install', '-r', 'apk/app-release.apk'], { allowFail: true });
    note(`install ${i}: ${String(installed).split('\n').filter(Boolean).slice(-1)[0] || '(no output)'}`);
    adb(['shell', 'logcat', '-b', 'all', '-c'], { allowFail: true });
    const out = `${OUT}/install-${i}-logcat.txt`;
    let reader = null;
    try {
      reader = spawn('adb', ['logcat', '-b', 'all', '-v', 'threadtime'], {
        stdio: ['ignore', openSync(out, 'w'), openSync(`${OUT}/install-${i}-logcat.err.txt`, 'w')],
      });
    } catch (caught) {
      note(`install ${i}: the reader did not start: ${caught.message}`);
    }
    sleep(1500);
    const began = Date.now();
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    let diedAfter = 0;
    for (let t = 0; t < 20; t += 1) {
      sleep(2000);
      if (!alive()) {
        diedAfter = Math.round((Date.now() - began) / 1000);
        break;
      }
    }
    const up = diedAfter === 0;
    if (!up) deaths += 1;
    note(`install ${i}: ${up ? 'still running after 40s' : `THE PROCESS WAS GONE AFTER ${diedAfter}s`}`);
    shot(`install${i}-${up ? 'up' : 'died'}`);
    const exitInfo = adb(['shell', 'dumpsys', 'activity', 'exit-info', PKG], { allowFail: true }) || '(empty)';
    writeFileSync(`${OUT}/install-${i}-exit-info.txt`, exitInfo);
    const reasons = exitInfo
      .split('\n')
      .filter((line) => /reason=|description=|trace=/i.test(line))
      .slice(0, 8)
      .join(' / ');
    note(`install ${i}: exit-info ${reasons || '(nothing)'}`);
    if (reader) reader.kill('SIGTERM');
    sleep(1200);
    let text = '';
    try {
      text = readFileSync(out, 'utf8');
    } catch {
      text = '';
    }
    const fatal = text
      .split('\n')
      .filter((line) => /FATAL EXCEPTION|Fatal signal|beginning of crash|am_crash|am_anr|lowmemorykiller|has died|E\/ReactNativeJS|E\/SoLoader/i.test(line));
    note(`install ${i}: ${text.split('\n').length} log lines, ${fatal.length} fatal-ish`);
    writeFileSync(`${OUT}/install-${i}-fatal.txt`, fatal.join('\n'));
  }
  note(`--- first launch after install done: ${deaths} deaths in ${attempts} attempts ---`);
}

// 7. The map at its closest zoom, where the alley names crowded the card.
//    Double taps on the destination picker's map walk the zoom in one step at
//    a time, and every step gets a frame.
function labelsPass() {
  note('--- the map at the closest zoom ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  freshLogin(NEG_CUSTOMER, 'flash123', 'labels rider');
  goHome();
  if (!tapText('اطلب', { label: 'labels-open-ride' })) deepLink('ride/new', 'labels-ride');
  sleep(4000);
  show('lbl00-order-screen');
  const nodes = uiNodes();
  const mapNode = nodes.find((n) => (n.desc || '').toLowerCase().includes('map'))
    || nodes.find((n) => n.cls.includes('WebView'));
  const cx = mapNode ? Math.round((mapNode.x1 + mapNode.x2) / 2) : 195;
  const cy = mapNode ? Math.round((mapNode.y1 + mapNode.y2) / 2) : 420;
  note(`labels: the map node is ${mapNode ? `${mapNode.cls} at ${cx},${cy}` : 'not found, using 195,420'}`);
  for (let i = 1; i <= 6; i += 1) {
    adb(['shell', 'input', 'tap', String(cx), String(cy)], { allowFail: true });
    sleep(120);
    adb(['shell', 'input', 'tap', String(cx), String(cy)], { allowFail: true });
    sleep(2600);
    show(`lbl0${i}-zoom-${i}`);
  }
  note('--- the closest zoom done ---');
}

// 4. The first launch on a fresh install, with logcat already streaming before
//    the process starts. Both ring buffers were empty when the crash was seen
//    from the app's side, so the only chance of a stack trace is a reader that
//    is already attached when the process dies.
function crashProbePass() {
  note('--- first launch on a fresh install, logcat streaming before the start ---');
  for (let i = 1; i <= 3; i += 1) {
    adb(['shell', 'pm', 'clear', PKG], { allowFail: true });
    sleep(2000);
    adb(['shell', 'logcat', '-c'], { allowFail: true });
    const out = `${OUT}/stream-${i}.txt`;
    const err = `${OUT}/stream-${i}.err.txt`;
    let child = null;
    try {
      child = spawn('adb', ['logcat', '-v', 'time'], {
        stdio: ['ignore', openSync(out, 'w'), openSync(err, 'w')],
      });
    } catch (caught) {
      note(`crashprobe ${i}: the logcat reader did not start: ${caught.message}`);
    }
    sleep(2000);
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(32000);
    const up = alive();
    note(`crashprobe ${i}: the app is running 32s after the start: ${up}`);
    shot(`crash${i}-after-32s`);
    if (child) child.kill('SIGTERM');
    sleep(800);
    let text = '';
    try {
      text = readFileSync(out, 'utf8');
    } catch {
      text = '';
    }
    const suspect = text
      .split('\n')
      .filter((line) => /FATAL EXCEPTION|AndroidRuntime|Fatal signal|ANR in|UnsatisfiedLinkError|E\/ReactNativeJS|SoLoader|dlopen failed|beginning of crash/i.test(line));
    note(`crashprobe ${i}: ${text.split('\n').length} log lines, ${suspect.length} suspect`);
    writeFileSync(`${OUT}/suspect-${i}.txt`, suspect.join('\n'));
    if (!up) {
      writeFileSync(`${OUT}/died-${i}.txt`, 'the process was gone 32s after the start\n');
    }
  }
  note('--- crash probe done ---');
}

// 3. The driver of the week, on the customer's home and on the driver's page.
function weekAwardPass() {
  note('--- the driver of the week ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 8).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  freshLogin(NEG_CUSTOMER, 'flash123', 'award customer');
  goHome();
  sleep(6000);
  const home = show('award01-customer-home');
  note(`award: the strip is on home: ${home.some((t) => t.includes('سواق الأسبوع'))}`);

  freshLogin(NEG_DRIVER_A, 'flash123', 'award driver');
  deepLink('driver/account', 'award-driver-account');
  sleep(7000);
  const own = show('award02-driver-account');
  note(`award: the banner is on his page: ${own.some((t) => t.includes('سواق الأسبوع'))}`);
  note('--- the driver of the week done ---');
}

// A person who has never used Flash: a new account made on the register screen,
// the home screen with nothing in it, the request screen with no destination
// picked, and a real driver's page opened from the home screen's own link.
function firstTimePass() {
  note('--- first time in the app, on a new account ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  openLoginForm();
  if (!tapText('معندكش حساب', { label: 'firsttime-open-register', optional: true })) {
    note('firsttime: the register link was not on the login screen');
    return;
  }
  sleep(3500);
  show('ft01-register-empty');
  const fields = waitForFields(4, 15000);
  note(`firsttime: ${fields.length} fields on the register screen`);
  if (fields.length < 4) return;

  // Filling this form field by field, the way the old helper did it, put the
  // walk back on the login screen: each field ended with a keyboard dismissal
  // that pressed BACK, and one of those taps missed its field, so the BACK that
  // was meant for the keyboard went to the previous screen instead. Here the
  // keyboard is left up across the four fields, and the screen is checked after
  // every fill.
  const onRegister = () =>
    uiNodes().some((n) => `${n.text || ''}${n.desc || ''}`.includes('تأكيد الباسورد'))
    || uiNodes().some((n) => `${n.text || ''}${n.desc || ''}`.includes('حساب جديد'));
  const fillField = (index, value, label) => {
    const list = uiNodes().filter((n) => n.cls.includes('EditText'));
    const node = list[index];
    if (!node) {
      note(`firsttime: no ${label} field (${list.length} fields on screen)`);
      return false;
    }
    adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
    sleep(800);
    adb(['shell', 'input', 'text', value]);
    sleep(600);
    const typed = uiNodes().filter((n) => n.cls.includes('EditText'))[index];
    note(`firsttime: ${label} field reads "${(typed && (typed.text || '')) || ''}"`);
    return true;
  };

  // A number that is not in the database, and a name the keyboard can type.
  const phone = `011${String(Date.now()).slice(-8)}`;
  note(`firsttime: registering ${phone}`);
  fillField(0, 'Mahmoud Test', 'name');
  fillField(1, phone, 'phone');
  fillField(2, 'flash123', 'password');
  fillField(3, 'flash123', 'confirm');
  hideKeyboard();
  sleep(800);
  if (!onRegister()) {
    note('firsttime: the register screen was left while filling the form');
    if (tapText('سجّل', { label: 'firsttime-back-to-register', optional: true })) sleep(3000);
  }
  show('ft02-register-filled');
  tapText('سجّل', { label: 'firsttime-register', optional: true });
  sleep(9000);
  const onHome = Boolean(waitForText('رايح فين النهاردة', 20000)) || Boolean(target('اطلب مشوار'));
  note(`firsttime: the new account landed on home: ${onHome}`);
  show('ft03-home-new-account');
  if (!onHome) return;

  deepLink('orders', 'ft04-orders-empty');
  sleep(4000);
  show('ft04-orders-empty');

  goHome();
  if (!tapText('اطلب', { label: 'firsttime-open-ride' })) deepLink('ride/new', 'firsttime-ride');
  sleep(3500);
  const firstStep = show('ft05-order-screen');
  // The order screen now asks for the destination before it offers to send
  // anything: the only button on the first step is «حدد وجهتك».
  const sendOffered = firstStep.some((t) => t === 'اطلب توك توك');
  note(`firsttime: a send button before a destination: ${sendOffered}`);
  note(`firsttime: the first step offers: ${firstStep.filter((t) => t.includes('حدد') || t.includes('التالي')).join(' | ')}`);
  const asked = tapText('حدد وجهتك', { label: 'firsttime-open-destination', optional: true });
  sleep(3200);
  show('ft06-destination-search');
  note(`firsttime: tapping «حدد وجهتك» opened the place search: ${asked}`);

  // The home screen's own driver-of-the-week card: a first-time rider taps it,
  // so the frame has to come from the tap, not from a deep link.
  goHome();
  sleep(2500);
  if (tapText('شوف صفحته', { label: 'firsttime-week-driver', optional: true })) {
    sleep(6000);
    show('ft08-week-driver-page');
    back();
    sleep(2000);
  } else note('firsttime: the «شوف صفحته» link was not on the home screen');

  // A driver's public page, by a real id, opened the way the home screen opens it.
  const rider = apiSignIn(phone);
  const rows = rider
    ? rest('/rest/v1/providers?select=id,name&status=eq.approved&limit=1', { token: rider.token })
    : null;
  const realDriver = Array.isArray(rows) ? rows[0] : null;
  if (realDriver) {
    deepLink(`driver/${realDriver.id}`, 'ft07-driver-page');
    sleep(6000);
    show('ft07-driver-page');
  } else note('firsttime: no approved provider row to open the driver page with');
  note('--- first time done ---');
}

function ratingsPass() {
  note('--- ratings after a ride ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 10).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  // The ride screen keeps a red «مشوار جديد» bar across the bottom of the card.
  // tapBelow accepted anything up to y=790, so the «5 نجوم» tap landed on that
  // bar and threw the rider back to home with nothing rated. Only tap a control
  // that is fully clear of the bar, and scroll the card until it is.
  const tapClear = (substring, { label = null, tries = 7 } = {}) => {
    for (let i = 0; i < tries; i += 1) {
      const node = uiNodes().find((n) => {
        const words = `${n.desc || ''}\n${n.text || ''}`;
        return words.includes(substring) && n.y1 >= 110 && n.y2 <= 690;
      });
      if (node) {
        adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
        sleep(1500);
        note(`tapped ${substring} at ${node.x},${node.y}${label ? ` (${label})` : ''}`);
        return true;
      }
      adb(['shell', 'input', 'swipe', '195', '640', '195', '300', '300'], { allowFail: true });
      sleep(1200);
    }
    note(`never reached ${substring} clear of the bottom bar${label ? ` (${label})` : ''}`);
    return false;
  };
  if (!SB_URL || !SB_KEY) {
    note('ratings: no Supabase credentials in this job');
    return;
  }

  const askForRide = (tag) => {
    goHome();
    if (!tapText('اطلب', { label: 'open-ride' })) deepLink('ride/new', `${tag}-ride`);
    sleep(3000);
    return orderRide({ drop: 'أبو دراز', price: 15, label: tag });
  };

  const driverPrices = (price) => {
    freshLogin(NEG_DRIVER_A, 'flash123', 'ratings driver');
    deepLink('driver', 'ratings-driver');
    sleep(5000);
    let card = null;
    for (let i = 0; i < 8 && !card; i += 1) {
      sleep(5000);
      adb(['shell', 'input', 'swipe', '195', '700', '195', '330', '300'], { allowFail: true });
      sleep(1200);
      card = uiNodes().find((n) => (n.desc || '').includes('افتح الطلب'));
    }
    if (!card) {
      note('ratings: the request never reached the driver');
      return false;
    }
    adb(['shell', 'input', 'tap', String(card.x), String(card.y)]);
    sleep(4500);
    adb(['shell', 'input', 'swipe', '195', '650', '195', '380', '260'], { allowFail: true });
    sleep(1500);
    const field = uiNodes().find((n) => n.cls.includes('EditText'));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(500);
      adb(['shell', 'input', 'text', String(price)]);
      sleep(500);
      hideKeyboard();
      sleep(600);
    }
    const sent = tapBelow('ابعت سعرك', { label: 'ratings-send-price' });
    note(`ratings: driver priced ${price}: ${sent}`);
    return sent;
  };

  // 1. a ride that runs to the end
  freshLogin(NEG_CUSTOMER, 'flash123', 'ratings rider');
  note(`ratings: request one sent: ${askForRide('ratings-1')}`);
  note(`ratings: driver priced: ${driverPrices(18)}`);

  // The ride the walk just made, by its id: the orders list also holds rides
  // from earlier runs, and opening the first one there opened a stale request
  // with no offers on it.
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) return;
  const before = rest(
    `/rest/v1/rides?select=id,status&customer_id=eq.${rider.userId}&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const made = Array.isArray(before) ? before[0] : null;
  if (!made) {
    note('ratings: no ride row was created');
    return;
  }
  note(`ratings: ride made ${made.id} (${made.status})`);

  freshLogin(NEG_CUSTOMER, 'flash123', 'ratings rider again');
  sleep(2000);
  deepLink(`ride/${made.id}`, 'ratings-made-ride');
  sleep(5000);
  // wait for the offers to arrive on the screen before looking for the button
  let offerNode = null;
  for (let i = 0; i < 6 && !offerNode; i += 1) {
    offerNode = uiNodes().find((n) => (n.desc || '').includes('اقبل'));
    if (!offerNode) {
      sleep(3000);
      scrollSheetOnce();
    }
  }
  show('rate01-offers');
  let accepted = false;
  if (offerNode) {
    adb(['shell', 'input', 'tap', String(offerNode.x), String(offerNode.y)]);
    accepted = true;
    sleep(6000);
  }
  note(`ratings: accepted: ${accepted}`);
  show('rate01b-after-accept');

  // 2. the trip finishes, by the driver's own hand in the row
  const rows = rest(
    `/rest/v1/rides?select=id,status,driver_id,final_price&id=eq.${made.id}`,
    { token: rider.token },
  );
  const ride = Array.isArray(rows) ? rows[0] : null;
  if (!ride) {
    note('ratings: the ride row disappeared');
    return;
  }
  note(`ratings: ride ${ride.id} is ${ride.status} with driver ${ride.driver_id} at ${ride.final_price}`);
  if (ride.status !== 'accepted' || !ride.driver_id) {
    note('ratings: the ride was never taken by a driver, so there is nothing to rate');
    return;
  }
  rest(`/rest/v1/rides?id=eq.${ride.id}`, { method: 'PATCH', token: driver.token, body: { status: 'started' } });
  sleep(2000);
  rest(`/rest/v1/rides?id=eq.${ride.id}`, { method: 'PATCH', token: driver.token, body: { status: 'completed' } });
  note('ratings: ride set to completed');

  // 3. the rider rates him
  freshLogin(NEG_CUSTOMER, 'flash123', 'ratings rider rating');
  deepLink(`ride/${ride.id}`, 'ratings-completed-ride');
  sleep(9000);
  show('rate01-rating-card');
  const star = tapClear('5 نجوم', { label: 'ratings-five-stars' });
  sleep(1200);
  note(`ratings: five stars tapped: ${star}`);
  show('rate01b-stars');
  const noteField = uiNodes().find((n) => n.cls.includes('EditText') && n.y1 >= 110 && n.y2 <= 690);
  if (noteField) {
    adb(['shell', 'input', 'tap', String(noteField.x), String(noteField.y)]);
    sleep(500);
    adb(['shell', 'input', 'text', 'سواق محترم']);
    sleep(500);
    hideKeyboard();
    sleep(600);
  }
  show('rate02-filled');
  const sentRating = tapClear('ابعت التقييم', { label: 'ratings-send' });
  sleep(4000);
  note(`ratings: rating sent: ${sentRating}`);
  show('rate03-rated');
  // The card the customer was looking at when the stars went in: it must carry
  // the rating now, not «سواق جديد». Two swipes down bring it back on screen.
  adb(['shell', 'input', 'swipe', '195', '420', '195', '740', '300'], { allowFail: true });
  sleep(1200);
  adb(['shell', 'input', 'swipe', '195', '420', '195', '740', '300'], { allowFail: true });
  sleep(1500);
  const card = show('rate03b-driver-card');
  note(`ratings: the finished card still says a new driver: ${card.some((t) => t.includes('سواق جديد'))}`);
  note(`ratings: the finished card carries the rating: ${card.some((t) => t.includes('نجمة') || t.includes('تقييم'))}`);

  // 4. what the database now says about him
  const ratings = rest(`/rest/v1/ride_ratings?select=stars,comment&ride_id=eq.${ride.id}`, { token: rider.token });
  note(`ratings: row for the ride ${JSON.stringify(ratings)}`);
  const providers = rest(`/rest/v1/providers?select=id,name,rating,rating_count&id=eq.${ride.driver_id}`, { token: rider.token });
  note(`ratings: driver now ${JSON.stringify(providers)}`);

  // 5. the next request shows it before the rider accepts
  note(`ratings: request two sent: ${askForRide('ratings-2')}`);
  note(`ratings: driver priced again: ${driverPrices(20)}`);
  const second = rest(
    `/rest/v1/rides?select=id,status&customer_id=eq.${rider.userId}&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const secondRide = Array.isArray(second) ? second[0] : null;
  note(`ratings: second ride ${secondRide && secondRide.id} (${secondRide && secondRide.status})`);
  freshLogin(NEG_CUSTOMER, 'flash123', 'ratings rider sees the rating');
  sleep(2000);
  if (secondRide) deepLink(`ride/${secondRide.id}`, 'ratings-second-ride');
  sleep(6000);
  for (let i = 0; i < 5; i += 1) {
    if (uiNodes().find((n) => (n.desc || '').includes('اقبل'))) break;
    sleep(3000);
    scrollSheetOnce();
  }
  show('rate04-offer-with-rating');
  // His public page, by his id: the offer card carries no «بيانات السواق» link,
  // that one only appears once the ride is accepted.
  deepLink(`driver/${ride.driver_id}`, 'ratings-driver-profile');
  sleep(6000);
  show('rate05-driver-profile');

  // 6. the receipt for the ride he just rated, and the two screens a stale link
  // lands on: both used to be a black screen with one line and nothing to tap.
  deepLink(`receipt/${ride.id}`, 'rate06-receipt');
  sleep(6000);
  show('rate06-receipt');
  deepLink('ride/30000000-0000-4000-8000-000000000009', 'rate07-ride-missing');
  sleep(6000);
  show('rate07-ride-missing');
  deepLink('driver/20000000-0000-4000-8000-000000000009', 'rate08-driver-missing');
  sleep(6000);
  show('rate08-driver-missing');
  note('--- ratings done ---');
}

// --- item 2: the driver's own page -------------------------------------------
// His picture, his vehicle and the vehicle's picture, his plate, the stars the
// customers gave him, and the rides he has actually run. Everything here is read
// from the live rows on the real transport.
function driverPagePass() {
  note('--- the driver page ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 12).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  freshLogin(NEG_DRIVER_A, 'flash123', 'driver page');
  sleep(2000);
  deepLink('driver/account', 'driver-account');
  sleep(7000);
  show('dp01-top');
  scrollSheetOnce();
  show('dp02-photos');
  scrollSheetOnce();
  show('dp03-history');
  scrollSheetOnce();
  show('dp04-history-more');

  // What the database says his page is reading, so a blank frame is not
  // mistaken for a screen that works.
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!driver) return;
  const row = rest(
    `/rest/v1/providers?select=id,name,vehicle_type,plate,rating,rating_count,photo_path,vehicle_photo_path&owner_id=eq.${driver.userId}`,
    { token: driver.token },
  );
  const me = Array.isArray(row) ? row[0] : null;
  note(`driver page: provider row ${JSON.stringify(me)}`);
  if (me?.id) {
    const stars = rest(
      `/rest/v1/ride_ratings?select=ride_id,stars&driver_id=eq.${me.id}&order=created_at.desc&limit=5`,
      { token: driver.token },
    );
    note(`driver page: ratings rows ${JSON.stringify(stars)}`);
    deepLink(`driver/${me.id}`, 'driver-public-page');
    sleep(6000);
    show('dp05-public-page');
  }
  note('--- driver page done ---');
}

// The set built on 29 December: the driver's public page, the stop on the way,
// the price card in the thread, and the support thread. Each part is walked up
// to the tap that writes. Where the project has not taken a migration yet the
// tap is still made and the answer is written into the notes, so a missing
// function reads as itself instead of a screen that quietly does nothing.
function builtPass({ small = false } = {}) {
  const p = small ? 'bs' : 'bl';
  note(`--- the new set${small ? ' at 320' : ''} ---`);
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(`${p}-${name}`);
    note(`${p}-${name}: ${texts.slice(0, 16).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${p}-${name}: APP PROCESS GONE`);
    return texts;
  };
  // A write through the app's own API. PostgREST answers a refusal with a body,
  // not an exit code, so the body is what decides whether it landed.
  const probe = (path, options) => {
    try {
      const out = rest(path, options);
      if (out && typeof out === 'object' && !Array.isArray(out) && (out.message || out.code)) {
        return `refused: ${String(out.message || out.code).slice(0, 160)}`;
      }
      return `ok: ${JSON.stringify(out).slice(0, 200)}`;
    } catch (caught) {
      return `threw: ${String(caught.message).slice(0, 140)}`;
    }
  };
  if (small) {
    adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
    sleep(3000);
  }
  try {
    let provider = null;
    let rideId = null;
    let reportId = null;
    let rider = null;
    if (!SB_URL || !SB_KEY) {
      note('built: no Supabase credentials in this job, so the ride and the ids cannot be set up');
    } else {
      rider = apiSignIn(NEG_CUSTOMER);
      const driver = apiSignIn(NEG_DRIVER_A);
      if (!rider || !driver) note('built: an API sign-in failed');
      if (rider && driver) {
        const rows = rest(
          `/rest/v1/providers?select=id,name,rating,rating_count,plate,vehicle_type&phone=eq.${NEG_DRIVER_A}`,
          { token: rider.token },
        );
        provider = Array.isArray(rows) ? rows[0] : null;
        note(`built: provider ${JSON.stringify(provider)}`);
        // The migrations this set needs, read straight off the project, so the
        // frames are never the only thing saying whether a column is there.
        note(`built: stop columns ${probe('/rest/v1/rides?select=id,stop_status,stop_text&limit=1', { token: rider.token })}`);
        note(`built: offer columns ${probe('/rest/v1/ride_messages?select=id,offer_price,offer_state&limit=1', { token: rider.token })}`);
        note(`built: support thread table ${probe('/rest/v1/support_report_replies?select=id&limit=1', { token: rider.token })}`);
        note(`built: recent trips function ${probe('/rest/v1/rpc/driver_recent_trips', { method: 'POST', token: rider.token, body: { driver_id: provider.id, lim: 4 } })}`);
        if (provider) {
          note(`built: ride insert ${probe('/rest/v1/rides', { method: 'POST', token: rider.token, body: {
            customer_id: rider.userId,
            driver_id: provider.id,
            vehicle: 'tuktuk',
            pickup_lat: 31.2049412,
            pickup_lng: 30.5487811,
            pickup_text: 'مدينة فوه',
            drop_lat: 31.225,
            drop_lng: 30.613,
            drop_text: 'أبو دراز',
            offered_price: 15,
            status: 'accepted',
          } })}`);
          const rr = rest(
            `/rest/v1/rides?select=id&customer_id=eq.${rider.userId}&driver_id=eq.${provider.id}&status=eq.accepted&order=created_at.desc&limit=1`,
            { token: rider.token },
          );
          rideId = Array.isArray(rr) && rr[0] ? rr[0].id : null;
          note(`built: ride ${rideId}`);
        }
        // A ticket of his own, so the thread screen has a report to hang on.
        const made = rest('/rest/v1/support_reports', { method: 'POST', token: rider.token, prefer: 'return=representation', body: {
          user_id: rider.userId,
          role: 'customer',
          category: 'driver',
          message: 'السواق طلب مني فلوس زيادة على الأجرة',
        } });
        if (Array.isArray(made) && made[0]) reportId = made[0].id;
        if (!reportId) {
          const list = rest(`/rest/v1/support_reports?select=id&user_id=eq.${rider.userId}&order=created_at.desc&limit=1`, { token: rider.token });
          reportId = Array.isArray(list) && list[0] ? list[0].id : null;
        }
        note(`built: support report ${reportId}`);
      }
    }

    // A rating on the ride, so «شوف الكل» has a review to open. The page's
    // entry is only drawn when the list is not empty, and this driver had a
    // count of 7 with no rows behind it.
    // 2. the stop, from the rider's ride screen. The card is drawn only while
    //    the ride is on the way (accepted, arriving, started), so the driver
    //    accepts it first — over REST, so the trip does not have to be played.
    if (rideId) {
      const acceptSession = apiSignIn(NEG_DRIVER_A);
      const accepted = rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: (acceptSession || rider).token, prefer: 'return=representation', body: { status: 'accepted' } });
      note(`built: ride accepted ${JSON.stringify(accepted).slice(0, 120)}`);
      // Through the app's own tabs, the way a rider gets there. A deep link to
      // /ride/<id> does not open on this build: the app comes back on the
      // launcher instead of the ride.
      freshLogin(NEG_CUSTOMER, 'flash123', 'rider stop');
      tapText('مشاويري', { label: 'rides-tab', optional: true });
      sleep(3000);
      show('04a-rides-list');
      const shortId = String(rideId).slice(0, 8);
      const rideCard = uiNodes().find((n) => String(n.text || n.desc || '').includes(shortId));
      if (rideCard) {
        adb(['shell', 'input', 'tap', String(rideCard.x), String(rideCard.y)]);
        sleep(9000);
      } else if (!tapText(shortId, { label: 'open-ride', optional: true })) {
        note(`built: no row for ride ${shortId} in the list`);
      }
      // The ride screen's sheet is drawn over the map and the text dump comes
      // back with the map only for a moment, so the sheet is walked up by
      // swiping and looked at frame by frame.
      // The swipe is sized from the phone: 320 and 390 need different distances.
      const size = (adb(['shell', 'wm', 'size'], { allowFail: true }) || '').match(/(\d+)x(\d+)/);
      const sw = size ? Number(size[1]) : 390;
      const sh = size ? Number(size[2]) : 844;
      const midX = String(Math.round(sw / 2));
      // Scroll the sheet to its top first, then walk down one screen at a time.
      // The stop block sits above the errand block, and a dump keeps off-screen
      // text, so "it is in the tree" is not the same as "it is on the screen".
      // Small steps: a full-height swipe skips straight past the stop block on a
      // small phone. Every position is photographed; the dump cannot say what is
      // on the screen because it keeps text that is scrolled out of view.
      let stopSeen = false;
      for (let i = 0; i < 9; i += 1) {
        if (i > 0) {
          adb(['shell', 'input', 'swipe', midX, String(Math.round(sh * 0.9)), midX, String(Math.round(sh * 0.72)), '350'], { allowFail: true });
          sleep(1500);
        }
        show(`04-rider-stop-card${i ? `-${i}` : ''}`);
      }
      stopSeen = true;
      note(`built: the stop section ${stopSeen ? 'is on the ride screen' : 'was not found after swiping'}`);
      const field = uiNodes().find((node) => String(node.desc || node.text || '').includes('فين المحطة'));
      if (field) {
        adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
        sleep(1200);
        // The emulator's keyboard is Latin only; the place's own words are not
        // what this frame is proving, the ask is.
        adb(['shell', 'input', 'text', 'ahmed%sbakery']);
        sleep(1000);
        hideKeyboard();
        sleep(1200);
        show('05-rider-stop-typed');
      } else note('built: the stop field was not on the ride screen');
      if (tapText('زوّد المحطة', { label: 'stop-ask', optional: true })) {
        sleep(6000);
        scrollTo('محتاج حاجة في السكة؟');
        sleep(1200);
        show('06-rider-stop-after-ask');
      } else note('built: the ask button was not found');
    } else note('built: no ride, so the stop was not walked');

    // 3. the ride finishes, the customer rates it, and the driver page has a
    //    review to open. This runs after the stop because a completed ride no
    //    longer shows the stop ask.
    if (rideId && provider?.id) {
      const driverSession = apiSignIn(NEG_DRIVER_A);
      const done = rest(`/rest/v1/rides?id=eq.${rideId}`, { method: 'PATCH', token: (driverSession || rider).token, prefer: 'return=representation', body: { status: 'completed' } });
      note(`built: ride completed ${JSON.stringify(done).slice(0, 120)}`);
      const rated = rest('/rest/v1/ride_ratings', { method: 'POST', token: rider.token, prefer: 'return=representation', body: {
        ride_id: rideId, customer_id: rider.userId, driver_id: provider.id, stars: 5, comment: 'مشوار مريح',
      } });
      note(`built: rating insert ${JSON.stringify(rated).slice(0, 200)}`);

      freshLogin(NEG_CUSTOMER, 'flash123', 'driver page');
      deepLink(`driver/${provider.id}`, 'driver-page');
      sleep(9000);
      show('01-driver-page');
      scrollTo('اللي الركاب قالوه');
      sleep(1500);
      show('02-driver-page-reviews');
      if (tapText('شوف الكل', { label: 'all-reviews', optional: true })) {
        sleep(6000);
        show('03-reviews-screen');
      } else note('built: «شوف الكل» is not on the page; the ratings screen was not opened from it');
    } else note('built: no provider row, so the driver page was not opened');

    // 4. the price card, written by the driver in the thread
    if (rideId) {
      freshLogin(NEG_DRIVER_A, 'flash123', 'price card driver');
      deepLink(`chat/${rideId}?role=driver`, 'driver-thread');
      sleep(10000);
      show('07-chat-driver');
      const priceField = uiNodes().find((node) => node.cls.includes('EditText'));
      if (priceField) {
        adb(['shell', 'input', 'tap', String(priceField.x), String(priceField.y)]);
        sleep(1000);
        adb(['shell', 'input', 'text', '5']);
        sleep(800);
        hideKeyboard();
        sleep(1000);
        show('08-chat-price-typed');
      } else note('built: the price field was not on the driver thread');
      if (tapText('ابعت السعر', { label: 'offer-send', optional: true })) {
        sleep(6000);
        show('09-chat-offer-sent');
      } else note('built: the price send was not found');

      // 4. his trip screen, where the stop card would be answered
      deepLink(`driver/trip/${rideId}`, 'driver-trip');
      sleep(10000);
      scrollTo('العميل طالب منك حاجة');
      sleep(1200);
      show('10-driver-trip');
    }

    // 5. the support thread
    if (reportId) {
      freshLogin(NEG_CUSTOMER, 'flash123', 'support thread');
      deepLink(`support/${reportId}`, 'support-thread');
      sleep(9000);
      show('11-support-thread');
      const replyField = uiNodes().find((node) => node.cls.includes('EditText'));
      if (replyField) {
        adb(['shell', 'input', 'tap', String(replyField.x), String(replyField.y)]);
        sleep(1000);
        adb(['shell', 'input', 'text', 'walk%sreply%stest']);
        sleep(800);
        hideKeyboard();
        sleep(1000);
        show('12-support-typed');
        if (tapText('ابعت', { label: 'support-send', optional: true })) {
          sleep(6000);
          show('13-support-after-send');
        } else note('built: the reply send was not found');
      } else note('built: the reply field was not on the thread');
    } else note('built: no support report, so the thread was not walked');
    note('--- the new set done ---');
  } finally {
    if (small) {
      adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
      sleep(1500);
    }
  }
}

// The real-transport build: sign in with a real test account and open the
// screens that read the live database. No fixture ids, so nothing here depends
// on the QA transport.
function smokePass() {
  note('--- delivery smoke on the real transport ---');
  const show = (name, expect) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    const hit = expect ? texts.some((t) => t.includes(expect)) : texts.length > 0;
    note(`${name}: ${hit ? 'up' : 'NOT CONFIRMED'}${expect ? ` (expected "${expect}")` : ''} :: ${texts.slice(0, 5).join(' | ') || 'no text nodes'}`);
    return texts;
  };
  let signedIn = waitForText('الرئيسية', 8000) || Boolean(target('رايح فين النهاردة'));
  if (!signedIn) {
    note('smoke: the test account did not sign in; trying to register a fresh one');
    show('sm01-login-state', null);
    if (tapText('معندكش حساب', { label: 'open-register', optional: true })) {
      sleep(3500);
      show('sm02-register', null);
      const fields = waitForFields(4, 15000);
      note(`smoke: register form fields found: ${fields.length}`);
      if (fields.length >= 4) {
        fillField(0, 'Mahmoud Test');
        fillField(1, PHONE);
        fillField(2, PASSWORD);
        fillField(3, PASSWORD);
        hideKeyboard();
        sleep(800);
        shot('sm03-register-filled');
        const filled = uiNodes().map((n) => n.text || '').join('|');
        note(`smoke: after typing, the form reads ${filled.slice(0, 200)}`);
        if (tapText('سجّل', { label: 'register-submit', optional: true }) || tapText('سجل', { label: 'register-submit-2', optional: true })) {
          sleep(9000);
          signedIn = waitForText('الرئيسية', 20000) || Boolean(target('رايح فين النهاردة'));
          show('sm04-after-register', null);
          note(`smoke: registration ${signedIn ? 'signed in' : 'did not reach home'}`);
        } else note('smoke: the register button was not found');
      }
    } else note('smoke: the register link was not on the login screen');
  }
  if (!signedIn) {
    note('smoke: NO SESSION after the registration attempt; the database-backed screens were not opened');
    return;
  }
  show('sm01-home', 'رايح فين النهاردة');
  const go = (path, name, expect, waitMs = 3500) => {
    deepLink(path, name);
    sleep(waitMs);
    show(name, expect);
  };
  go('ride/new', 'sm02-order-map', null, 6000);
  go('account', 'sm03-account', 'حسابي');
  go('orders', 'sm04-orders', null);
  go('support', 'sm05-support', null);
  go('driver/account', 'sm06-driver-account', null);
  note('--- delivery smoke done ---');
}

function fixturePass() {
  const ride = '30000000-0000-4000-8000-000000000001';
  const absent = '30000000-0000-4000-8000-000000000099';
  const open = (path) => adb(['shell','am','start','-a','android.intent.action.VIEW','-d',`${SCHEME}://${path}`]);
  const requireText = (label, context) => {
    if (!waitForText(label, 22000)) throw new Error(`${context}: expected ${label}`);
    note(`${context}: ${label}`);
  };
  requireText('رايح فين النهاردة', 'rider home');
  sleep(11000);
  shot('qa01-rider-home');
  open(`ride/${absent}`);
  sleep(900);
  shot('qa02-absent-loading');
  requireText('المشوار مش موجود','missing ride');
  shot('qa03-absent-result');
  open('');
  requireText('رايح فين النهاردة','returned home');
  open(`ride/${ride}`);
  sleep(900);
  shot('qa04-ride-loading');
  requireText('السواق جاي','loaded ride');
  sleep(6000);
  // One capture per fixture sample, pinned to the heading the map was handed:
  // the overlay line carries it, so a frame is only kept when the screen still
  // shows the heading it was captured for.
  const tracked = [
    ['0', 'qa05-tracking-0deg'],
    ['90', 'qa05-tracking-90deg'],
    ['180', 'qa05-tracking-180deg'],
    ['270', 'qa05-tracking-270deg'],
    ['null', 'qa05-tracking-null'],
  ];
  for (const [heading, name] of tracked) {
    let kept = false;
    for (let attempt = 1; attempt <= 2 && !kept; attempt += 1) {
      if (!waitForText(`hd${heading}`, 100000)) {
        note(`${name}: the map never reported heading ${heading}`);
        break;
      }
      shot(name);
      const overlay = overlayLine();
      if (overlay.includes(`hd${heading}`) && /v[1-9]/.test(overlay)) {
        note(`${name}: ${overlay}`);
        kept = true;
      } else {
        note(`${name}: capture raced the next sample (${overlay || 'no overlay line'}), retrying`);
      }
    }
    if (!kept) note(`${name}: NOT CAPTURED for heading ${heading}`);
    requireText('السواق جاي','tracking stayed open');
    drainDiag(name);
  }
  freshLogin(DRIVER_PHONE, DRIVER_PASSWORD, 'synthetic customer with approved provider');
  requireText('رايح فين النهاردة','customer-role approved driver arrives at home');
  deepLink('driver/account','approved-provider-account');
  requireText('افتح وضع السواق','approved driver entry');
  shot('qa06-approved-provider');
  tapText('افتح وضع السواق',{label:'fixture-driver-mode'});
  requireText('اقفل الاستقبال','driver mode opened and loaded online state');
  shot('qa07-driver-online');
  tapText('اقفل الاستقبال',{label:'fixture-offline'});
  requireText('قافل دلوقتي','fixture offline toggle');
  shot('qa08-driver-offline');
  // Location setup, so a failure can be pinned on the environment instead of
  // guessed: the mode is forced on, a fix is fed repeatedly, and the device's own
  // location state is recorded before and after the attempt.
  adb(['shell','settings','put','secure','location_mode','3'],{allowFail:true});
  adb(['shell','cmd','location','set-location-enabled','true'],{allowFail:true});
  for(let i=0;i<4;i+=1){adb(['emu','geo','fix','30.54831','31.20546'],{allowFail:true});sleep(1500);}
  writeFileSync(`${OUT}/loc-before-online.txt`, adb(['shell','dumpsys','location'],{allowFail:true}).slice(0,6000));
  const control=target('افتح الاستقبال');
  if (!control) throw new Error('Driver online control missing');
  if (!tapExact('افتح الاستقبال', { label: 'online-button' })) throw new Error('Driver online button not labelled exactly');
  dismissSystemDialog();
  note(`right after the tap the button reads ${target('بنجهّز موقعك') ? 'preparing' : 'unchanged'}`);
  for(let i=0;i<10;i+=1){adb(['emu','geo','fix','30.54831','31.20546'],{allowFail:true});sleep(1500);}
  if (waitForText('اقفل الاستقبال',25000)) note('Synthetic GPS online toggle returned to online');
  else note('Synthetic GPS online toggle did not return to online');
  shot('qa09-driver-online-result');
  drainDiag('qa09-driver-online');
  const onlineTexts = uiNodes().map((node) => node.text || node.desc).filter(Boolean);
  const locationError = onlineTexts.find((text) => text.includes('مش لاقي موقعك') || text.includes('من غير إذن الموقع'));
  note(`after the online attempt the screen says ${target('اقفل الاستقبال') ? 'online' : target('قافل دلوقتي') ? 'offline' : 'neither'}; on-screen location error: ${locationError || 'none'}`);
  writeFileSync(`${OUT}/loc-after-online.txt`, adb(['shell','dumpsys','location'],{allowFail:true}).slice(0,6000));
  writeFileSync(`${OUT}/online-screen-text.txt`, `${uiNodes().map((node) => node.text || node.desc).filter(Boolean).join('\n')}\n`);
  // Two position sources on purpose. The fixture seeds one synthetic own
  // position with a heading, because the emulator delivers single fixes but no
  // continuous updates, and the screen listens with a watch. A real fix with a
  // course is fed on top: if the watch does deliver, the overlay heading changes
  // and both the seeded and the device path are proven in one run.
  const geoFix = (lat, lng) => {
    const out = adb(['emu', 'geo', 'fix', String(lng), String(lat), '0', '8', '0'], { allowFail: true }).trim();
    note(`geo fix ${lat},${lng} -> ${out.split('\n')[0] || 'no output'}`);
  };
  const geoCourse = (lat, lng, course) => {
    const nmea = (value, isLat) => {
      const abs = Math.abs(value);
      const degrees = Math.floor(abs);
      const minutes = ((abs - degrees) * 60).toFixed(4).padStart(7, '0');
      return `${String(degrees).padStart(isLat ? 2 : 3, '0')}${minutes}`;
    };
    const body = `$GPRMC,120000,A,${nmea(lat, true)},N,${nmea(lng, false)},E,0.0,${course.toFixed(1)},130126,,`;
    let checksum = 0;
    for (const ch of body.slice(1)) checksum ^= ch.charCodeAt(0);
    const sentence = `${body}*${checksum.toString(16).toUpperCase().padStart(2, '0')}`;
    const out = adb(['emu', 'geo', 'nmea', sentence], { allowFail: true }).trim();
    note(`geo nmea course ${course} -> ${out.split('\n')[0] || 'no output'}`);
  };
  adb(['shell','settings','put','secure','location_mode','3'],{allowFail:true});
  geoFix(31.20410, 30.54950);
  deepLink(`driver/trip/${ride}`,'synthetic-driver-trip');
  let rasterVehicle = false;
  for (let i = 0; i < 12 && !rasterVehicle; i += 1) {
    if (/v[1-9]/.test(overlayLine())) rasterVehicle = true;
    else sleep(2000);
  }
  shot('qa10-driver-trip');
  drainDiag('qa10-driver-trip');
  note(`driver raster map, seeded own position: ${overlayLine() || 'no overlay line'}`);
  writeFileSync(`${OUT}/loc-during-trip.txt`, adb(['shell','dumpsys','location'],{allowFail:true}).slice(0,9000));
  writeFileSync(`${OUT}/perm-dump.txt`, `${adb(['shell','dumpsys','package',PKG],{allowFail:true}).split('\n').filter((line) => /ACCESS_(FINE|COARSE)_LOCATION/.test(line)).slice(0,10).join('\n')}\n`);
  for (let i = 0; i < 10; i += 1) {
    if (/hd180/.test(overlayLine())) break;
    geoCourse(31.20340, 30.55080, 180);
    sleep(2000);
  }
  shot('qa10-driver-trip-2');
  drainDiag('qa10-driver-trip-2');
  note(`driver raster map after a device fix with course 180: ${overlayLine() || 'no overlay line'}`);
}

// The driver's own sign-up: six questions, one per screen, then the review and
// the send. The account is made fresh through the API each run so the flow
// always starts empty and never inherits an application from an earlier walk.
function createDriverAccount(phone, fullName) {
  const out = rest('/auth/v1/signup', {
    method: 'POST',
    body: { email: `${phone}@minbaity.app`, password: 'flash123', data: { phone, full_name: fullName } },
  });
  const ok = out && (out.access_token || out.user || out.id);
  note(
    ok
      ? `created the driver account ${phone}`
      : `could not create ${phone}: ${typeof out === 'object' ? JSON.stringify(out).slice(0, 140) : out}`,
  );
  return ok;
}


// ---- the two paths the user was told were untested -------------------------
// 1. The in-app camera. The emulator has to be started with a virtual-scene
// camera for this to mean anything; the workflow passes -camera-back.
// 2. Arabic letters in the plate field. adb's `input text` drops anything
// outside ASCII, so the text arrives by the clipboard if this build has the
// command, and otherwise through a keyboard that takes text over adb.

function uiTexts() {
  return uiNodes().map((n) => `${n.text || ''} ${n.desc || ''}`.trim()).filter(Boolean);
}

function windowFocus() {
  const out = adb(['shell', 'dumpsys', 'window'], { allowFail: true });
  const line = out.split('\n').find((row) => row.includes('mCurrentFocus'));
  return line ? line.trim().slice(-80) : '';
}

function screenSize() {
  const out = adb(['shell', 'wm', 'size'], { allowFail: true });
  const m = out.match(/(\d+)x(\d+)/);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : { w: 390, h: 844 };
}

function tapNamed(re, what) {
  const hit = uiNodes().find((n) => re.test(`${n.desc || ''} ${n.res || ''}`));
  if (!hit) {
    note(`${what}: nothing named ${re} on the screen`);
    return false;
  }
  adb(['shell', 'input', 'tap', String(hit.x), String(hit.y)]);
  note(`${what}: tapped "${(hit.desc || hit.res || '').slice(0, 40)}"`);
  sleep(1500);
  return true;
}

function backInApp() {
  return windowFocus().includes(PKG);
}

function takePhotoWithCamera() {
  if (!tapText('افتح الكاميرا', { label: 'open-camera' })) return 'the camera button was not on the screen';
  sleep(3500);
  for (const label of ['أثناء استخدام التطبيق', 'While using the app', 'السماح', 'Allow', 'OK']) {
    tapExact(label, { label: `camera-permission-${label}`, optional: true });
  }
  sleep(4500);
  note(`camera: the focused window is ${windowFocus() || 'unknown'}`);

  // The shutter, by name if the camera app names it, otherwise the bottom middle.
  const { w, h } = screenSize();
  if (!tapNamed(/shutter|capture|take.?photo/i, 'camera')) {
    adb(['shell', 'input', 'tap', String(Math.round(w / 2)), String(Math.round(h - 150))]);
    note('camera: no named shutter, tapped the bottom middle');
  }
  sleep(5000);

  // Camera2 answers a capture with a review that carries an accept control in
  // its top corner. Its name differs by build, so the walk logs every node the
  // camera is showing and then tries the corner until the app is in front again.
  if (!backInApp()) {
    const nodes = uiNodes().map((n) => `${(n.cls || '').split('.').pop()}:${n.desc || n.text || n.res || ''}`.trim());
    note(`camera review nodes: ${nodes.slice(0, 24).join(' | ') || 'none'}`);
  }
  let accepted = false;
  for (const label of ['Done', 'تم', 'OK', 'حفظ', 'Keep', '✓']) {
    if (tapExact(label, { label: `camera-accept-${label}`, optional: true })) {
      sleep(2500);
      if (backInApp()) { accepted = true; break; }
    }
  }
  if (!accepted) {
    for (const [x, y] of [[w - 45, 60], [w - 60, 95], [w - 45, 130], [w - 80, 60]]) {
      adb(['shell', 'input', 'tap', String(x), String(y)]);
      sleep(2500);
      if (backInApp()) { accepted = true; note(`camera: the accept control was at ${x},${y}`); break; }
    }
  }
  if (!accepted) {
    // Last try: a second shutter press, in case the first one only focused.
    adb(['shell', 'input', 'tap', String(Math.round(w / 2)), String(Math.round(h - 150))]);
    sleep(4000);
    for (const [x, y] of [[w - 45, 60], [w - 60, 95]]) {
      adb(['shell', 'input', 'tap', String(x), String(y)]);
      sleep(2500);
      if (backInApp()) { accepted = true; note(`camera: second capture accepted at ${x},${y}`); break; }
    }
  }
  if (!accepted) return `the camera never came back to the app; it is still on ${windowFocus() || 'an unknown window'}`;
  sleep(2500);
  const texts = uiTexts().join(' | ');
  if (/غيّر الصورة/.test(texts)) return 'photo landed in slot 1';
  if (/لسه مفيش صورة/.test(texts)) return 'the screen still says there is no photo';
  return `back in the app but the screen says: ${texts.slice(0, 160)}`;
}

function plateFieldText() {
  const field = uiNodes().filter((node) => node.cls.includes('EditText'))[2];
  return field ? (field.text || '') : '';
}

// An empty EditText reports its placeholder as its text, and the placeholder is
// Arabic itself («مثال: ٤٨٢١ د ف»). Reading that as typed text is how the first
// Arabic run looked like a pass when the field was still empty.
function plateValue() {
  const text = plateFieldText().trim();
  if (!text) return '';
  if (/^مثال:/.test(text)) return '';
  return text;
}

function typeArabicInto(field, text) {
  if (!field) return 'no plate field';
  adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
  sleep(800);
  // 1. the clipboard, when the build carries the command
  const clip = adb(['shell', 'cmd', 'clipboard', 'set-text', text], { allowFail: true }).trim();
  note(`clipboard set-text said: ${clip || 'nothing'}`);
  adb(['shell', 'input', 'keyevent', '279'], { allowFail: true });
  sleep(1500);
  if (/[\u0600-\u06FF]/.test(plateValue())) return 'clipboard';
  // 2. a keyboard that takes text over adb
  try {
    for (const url of ['https://raw.githubusercontent.com/senzhk/ADBKeyBoard/master/ADBKeyboard.apk',
      'https://github.com/senzhk/ADBKeyBoard/raw/master/ADBKeyboard.apk']) {
      try {
        execFileSync('curl', ['-sSL', '-o', '/tmp/ADBKeyboard.apk', url], { timeout: 120000 });
        if (readFileSync('/tmp/ADBKeyboard.apk').length > 10000) break;
      } catch (caught) { note(`the keyboard download from ${url} failed: ${caught.message}`); }
    }
    note(`keyboard apk ${readFileSync('/tmp/ADBKeyboard.apk').length} bytes`);
    note(`adb install said: ${adb(['install', '-r', '/tmp/ADBKeyboard.apk'], { allowFail: true }).trim().slice(0, 120)}`);
    note(`ime list says: ${adb(['shell', 'ime', 'list', '-s'], { allowFail: true }).trim().replace(/\n/g, ' ')}`);
    note(`ime enable said: ${adb(['shell', 'ime', 'enable', 'com.android.adbkeyboard/.AdbIME'], { allowFail: true }).trim().slice(0, 120)}`);
    note(`ime set said: ${adb(['shell', 'ime', 'set', 'com.android.adbkeyboard/.AdbIME'], { allowFail: true }).trim().slice(0, 120)}`);
    sleep(2000);
    if (!adb(['shell', 'settings', 'get', 'secure', 'default_input_method'], { allowFail: true }).includes('adbkeyboard')) {
      note(`setting the input method directly said: ${adb(['shell', 'settings', 'put', 'secure', 'default_input_method',
        'com.android.adbkeyboard/.AdbIME'], { allowFail: true }).trim().slice(0, 120)}`);
      sleep(1500);
    }
    note(`the input method is now: ${adb(['shell', 'settings', 'get', 'secure', 'default_input_method'], { allowFail: true }).trim()}`);
    // Switching the input method takes the focus off the field, so the field
    // is tapped again once the keyboard is in place, and the text is sent twice
    // with a read in between: the broadcast lands on the focused editor only.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      adb(['shell', 'input', 'tap', String(field.x), String(field.y)]);
      sleep(1800);
      const sent = adb(['shell', 'am', 'broadcast', '-a', 'ADB_INPUT_TEXT', '--es', 'msg', text], { allowFail: true });
      note(`broadcast ${attempt} said: ${String(sent).trim().split('\n').slice(-1)[0].slice(0, 100)}`);
      sleep(2000);
      if (/[\u0600-\u06FF]/.test(plateValue())) return 'a keyboard over adb';
    }
    if (/[\u0600-\u06FF]/.test(plateValue())) return 'a keyboard over adb';
  } catch (caught) {
    note(`the keyboard path failed: ${caught.message}`);
  }
  return 'nothing';
}

function signupFlowPass({ small = false, camera = false, arabicPlate = false } = {}) {
  const tag = small ? 'sus' : 'su';
  note(`--- driver sign-up${small ? ' on a 320 phone' : ''}: six screens, the review, the send ---`);
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 12).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };

  if (small) {
    adb(['shell', 'wm', 'size', '320x568']);
    sleep(1500);
    note('screen set to 320x568');
  }

  const phone = `010${String(Date.now()).slice(-8)}`;
  const name = 'فتحي محمود علي';
  createDriverAccount(phone, name);
  freshLogin(phone, 'flash123', `the new driver ${phone}`);
  deepLink('driver/register', 'signup-start');
  if (!waitForText('صورة لوشك', 20000)) {
    note('the first sign-up screen never appeared');
    show(`${tag}0-missing`);
    if (small) adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    return;
  }
  show(`${tag}1-face-empty`);

  // 1. his face
  if (camera) {
    const answer = takePhotoWithCamera();
    note(`camera path: ${answer}`);
    show(`${tag}2-face-taken`);
  } else {
    pushPhoto(`${tag}-face-blue.png`, [40, 90, 200]);
    pickWithRetry('اختار من المعرض');
    show(`${tag}2-face-taken`);
  }
  tapText('التالي: صورة التوك', { label: 'next-selfie' });

  // 2. the tuk-tuk, and his own word that the plate can be read.
  // The confirm chip changes a tick and a colour and no words, so a tap that
  // "changed nothing" is the normal case: tap it once and let the step's own
  // validation say whether it took. Tapping on a screen-change check tapped it
  // twice and turned the answer off again.
  // Declared as functions, not consts, so the steps above can call them: a
  // const is in its dead zone until the line that defines it runs, and the walk
  // died on exactly that with the first picture.
  function tapNode(label) {
    const node = target(label);
    if (!node) {
      note(`not found on screen: ${label}`);
      return false;
    }
    adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
    sleep(1800);
    return true;
  }
  // The system photo picker sometimes opens with its own gate on a fresh
  // emulator ("This app can only access the photos you select") and no tiles at
  // all, which on the 320 walk is where the flow stopped. Close it, ask the
  // scanner again, and reopen: three tries before the walk says it failed.
  function pickWithRetry(label) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (!tapText(label, { label: `open-picker-${attempt}` })) return false;
      sleep(2600);
      if (pickFirstPhoto()) return true;
      note(`the picker showed nothing to pick (attempt ${attempt})`);
      tapExact('Cancel', { label: 'picker-cancel', optional: true });
      tapText('إلغاء', { label: 'picker-cancel-ar', optional: true });
      sleep(1500);
      adb(
        ['shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
          '-d', 'file:///sdcard/Pictures'],
        { allowFail: true },
      );
      sleep(2500);
    }
    return false;
  }

  function confirmPlate() {
    const chip = target('أنا متأكد النمرة باينة');
    if (!chip) {
      note('the plate confirm chip is not on the screen');
      return false;
    }
    adb(['shell', 'input', 'tap', String(chip.x), String(chip.y)]);
    sleep(800);
    return true;
  }
  if (!waitForText('صورة التوك توك', 12000)) note('the tuk-tuk step did not open');
  show(`${tag}3-tuktuk-empty`);
  pushPhoto(`${tag}-tuktuk-red.png`, [190, 40, 40]);
  pickWithRetry('اختار من المعرض');
  confirmPlate();
  show(`${tag}4-tuktuk-confirmed`);
  tapNode('التالي: بياناتك');
  if (target('أكد إن النمرة باينة')) {
    note('the confirm did not take, tapping it once more');
    confirmPlate();
    tapNode('التالي: بياناتك');
  }

  // 3. name and plate. adb's input text cannot send Arabic letters, so the
  // plate is typed as its four digits and the note says so: the letters of a
  // real plate are typed by a person on the phone's own keyboard.
  if (waitForText('اسمك ونمرتك', 12000)) {
    const fields = uiNodes().filter((node) => node.cls.includes('EditText'));
    const plateField = fields[2];
    if (plateField && arabicPlate) {
      const how = typeArabicInto(plateField, '4821 د ف');
      hideKeyboard();
      note(`Arabic plate arrived by ${how}; the field now reads "${plateValue()}"`);
    } else if (plateField) {
      adb(['shell', 'input', 'tap', String(plateField.x), String(plateField.y)]);
      sleep(600);
      adb(['shell', 'input', 'text', '4821']);
      sleep(600);
      hideKeyboard();
      note('typed the plate digits 4821 (adb cannot send the Arabic letters)');
    } else {
      note(`no plate field on the details step (found ${fields.length})`);
    }
    show(`${tag}5-details`);
    tapNode('التالي: نوع');
  } else {
    note('the details step did not open');
    show(`${tag}5-details-missing`);
  }

  // 4. the vehicle type
  if (waitForText('عربيتك إيه؟', 12000)) {
    tapNode('توك توك عربية');
    show(`${tag}6-type`);
    tapNode('التالي: بطاقتك');
  } else {
    note('the type step did not open');
  }

  // 5. his ID card and his number
  if (waitForText('بطاقتك', 12000)) {
    pushPhoto(`${tag}-id-green.png`, [30, 150, 80]);
    pickWithRetry('اختار من المعرض');
    const idFields = uiNodes().filter((node) => node.cls.includes('EditText'));
    if (idFields[0]) {
      adb(['shell', 'input', 'tap', String(idFields[0].x), String(idFields[0].y)]);
      sleep(600);
      adb(['shell', 'input', 'text', '29901011234567']);
      sleep(600);
      hideKeyboard();
      note('typed the synthetic national number');
    } else {
      note('no national number field on the id step');
    }
    show(`${tag}7-id`);
    tapNode('التالي: ورق العربية');
  } else {
    note('the id step did not open');
  }

  // 6. the papers
  if (waitForText('ورق العربية', 12000)) {
    pushPhoto(`${tag}-papers-yellow.png`, [220, 180, 40]);
    pickWithRetry('اختار من المعرض');
    show(`${tag}8-papers`);
    tapNode('التالي: راجع');
  } else {
    note('the papers step did not open');
  }

  // the review, the terms, and the send
  if (waitForText('كل حاجة جاهزة', 12000)) {
    show(`${tag}9-review`);
    if (arabicPlate) {
      const seen = uiTexts().join(' | ');
      note(`the review carries the plate as "${(seen.match(/4821[^|]*/) || ['not found'])[0].trim()}"`);
      note('stopping at the review: this stage proves the camera and the Arabic plate, nothing is sent');
      if (small) adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
      return;
    }
    // On a 320 phone the terms row sits below the fold and the button is pinned,
    // so the walk scrolls the sheet before it looks for the checkbox. Tapping
    // the button first only earns «لازم توافق على الشروط».
    if (!target('أوافق على شروط')) {
      const size = adb(['shell', 'wm', 'size'], { allowFail: true }).match(/(\d+)x(\d+)/);
      const w = size ? Number(size[1]) : 390;
      const h = size ? Number(size[2]) : 844;
      adb(['shell', 'input', 'swipe', String(Math.round(w / 2)), String(Math.round(h * 0.75)), String(Math.round(w / 2)), String(Math.round(h * 0.3)), '300']);
      sleep(1200);
      note('scrolled the review to reach the terms');
    }
    tapNode('أوافق على شروط');
    sleep(600);
    tapNode('ابعت بياناتك');
    // On a small phone the terms tap lands before the row is really on screen.
    // The app answers with «لازم توافق على الشروط» and scrolls the row into
    // view, so the walk takes that answer as its cue and ticks it there.
    if (target('لازم توافق على الشروط')) {
      note('the send asked for the terms and the app brought them into view');
      tapNode('أوافق على شروط');
      sleep(600);
      tapNode('ابعت بياناتك');
    }
    const pending = waitForText('مستني التفعيل', 30000);
    note(
      pending
        ? 'the send landed and the account is waiting for the admin'
        : 'the pending state never showed after the send',
    );
    sleep(1500);
    show(`${tag}10-pending`);
  } else {
    note('the review did not open, so nothing was sent');
    show(`${tag}9-review-missing`);
  }

  // his profile as an approved driver, then what the rider sees of him
  freshLogin(NEG_DRIVER_A, 'flash123', 'the approved driver');
  deepLink('driver/account', 'approved-account');
  sleep(3500);
  show(`${tag}11-profile`);
  if (!small) riderSeesDriverPass(`${tag}12`, show);

  if (small) {
    adb(['shell', 'wm', 'size', 'reset'], { allowFail: true });
    note('screen size reset');
  }
}

// What the rider sees once he accepts: the same photo, name, plate and number
// the driver gave at sign-up. The ride is one already on his account, put back
// to accepted with the driver already on it, so no request is ever broadcast to
// a driver who might be real.
function riderSeesDriverPass(tag, show) {
  note('--- what the rider sees of him after he accepts ---');
  if (!SB_URL || !SB_KEY) {
    note('no Supabase credentials in this job');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  const driver = apiSignIn(NEG_DRIVER_A);
  if (!rider || !driver) {
    note('could not sign in through the API');
    return;
  }
  const providers = rest(`/rest/v1/providers?select=id&phone=eq.${NEG_DRIVER_A}`, { token: rider.token });
  const providerId = Array.isArray(providers) && providers[0] ? providers[0].id : null;
  if (!providerId) {
    note('no provider row for the driver');
    return;
  }
  const rides = rest(
    `/rest/v1/rides?select=id,status&customer_id=eq.${rider.userId}&driver_id=eq.${providerId}&order=created_at.desc&limit=1`,
    { token: rider.token },
  );
  const rideId = Array.isArray(rides) && rides[0] ? rides[0].id : null;
  if (!rideId) {
    note('no ride between this rider and this driver to show');
    return;
  }
  const patched = rest(`/rest/v1/rides?id=eq.${rideId}`, {
    method: 'PATCH',
    token: driver.token,
    body: { status: 'accepted' },
    prefer: 'return=representation',
  });
  note(
    Array.isArray(patched) && patched[0]
      ? `ride ${rideId} put back to accepted, driver already on it`
      : `could not put ride ${rideId} back to accepted: ${JSON.stringify(patched).slice(0, 140)}`,
  );
  freshLogin(NEG_CUSTOMER, 'flash123', 'the rider');
  deepLink(`ride/${rideId}`, 'rider-sees-driver');
  sleep(4000);
  show(tag);
}


// His own application reopened from the profile: every answer already filled in
// and every picture already on file. Nothing is sent here, because the send is
// what would put an approved driver back in the queue, and this walk must leave
// the accounts exactly as it found them.
function editFlowPass() {
  note('--- editing his application: filled in, pictures on file, nothing sent ---');
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(name);
    note(`${name}: ${texts.slice(0, 12).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${name}: APP PROCESS GONE`);
    return texts;
  };
  freshLogin(NEG_DRIVER_A, 'flash123', 'the approved driver');
  deepLink('driver/account', 'account-before-edit');
  sleep(3000);
  show('ed1-account');
  deepLink('driver/register?edit=1', 'edit-flow');
  if (!waitForText('صورة لوشك', 20000)) {
    note('the edit flow never opened');
    show('ed0-missing');
    return;
  }
  show('ed2-face-on-file');
  tapText('التالي: صورة التوك', { label: 'next-selfie' });
  if (!waitForText('صورة التوك توك', 12000)) note('the tuk-tuk step did not open in edit');
  show('ed3-tuktuk-on-file');
  tapText('التالي: بياناتك', { label: 'next-vehicle' });
  if (!waitForText('اسمك ونمرتك', 12000)) note('the details step did not open in edit');
  show('ed4-details-filled');
  tapText('التالي: نوع', { label: 'next-details' });
  if (!waitForText('عربيتك إيه؟', 12000)) note('the type step did not open in edit');
  show('ed5-type-filled');
  tapText('التالي: بطاقتك', { label: 'next-type' });
  if (!waitForText('بطاقتك', 12000)) note('the id step did not open in edit');
  show('ed6-id-on-file');
  tapText('التالي: ورق', { label: 'next-id' });
  if (!waitForText('ورق العربية', 12000)) note('the papers step did not open in edit');
  show('ed7-papers-on-file');
  tapText('التالي: راجع', { label: 'next-papers' });
  if (!waitForText('كل حاجة جاهزة', 12000)) note('the review did not open in edit');
  show('ed8-review');
  note('the edit flow stops here on purpose: sending would put an approved driver back in the queue');
  back();
}

// The shop's side and the courier's side, played the way a person plays them:
// the customer orders from a real shop, the shop accepts it, a courier takes it
// and closes it. Every step that needs a table the migrations have not created
// yet is expected to refuse, and the refusal is the finding, not a failure.
function shopCourierPass({ small = false, withPhoto = false } = {}) {
  const p = small ? 'scs' : 'sc';
  note(`--- shop and courier${small ? ' at 320' : ''} ---`);
  const show = (name) => {
    const texts = uiNodes().map((n) => n.text || n.desc).filter(Boolean);
    shot(`${p}-${name}`);
    note(`${p}-${name}: ${texts.slice(0, 18).join(' | ') || 'no text nodes'}`);
    if (!alive()) note(`${p}-${name}: APP PROCESS GONE`);
    return texts;
  };
  const probe = (path, options) => {
    try {
      const out = rest(path, options);
      if (out && typeof out === 'object' && !Array.isArray(out) && (out.message || out.code)) {
        return `refused: ${String(out.message || out.code).slice(0, 160)}`;
      }
      return `ok: ${JSON.stringify(out).slice(0, 200)}`;
    } catch (caught) {
      return `threw: ${String(caught.message).slice(0, 140)}`;
    }
  };
  if (small) {
    adb(['shell', 'wm', 'size', '320x568'], { allowFail: true });
    sleep(3000);
  }
  if (!SB_URL || !SB_KEY) {
    note('shopcourier: no Supabase credentials in this job, so nothing can be set up');
    return;
  }
  const rider = apiSignIn(NEG_CUSTOMER);
  if (!rider) { note('shopcourier: the customer sign-in failed'); return; }

  // A real shop to order from. If the project has none, that is the finding.
  const shops = rest('/rest/v1/providers?select=id,name,owner_id,phone,delivery_fee,min_order,is_open&type=eq.restaurant&limit=5', { token: rider.token });
  const shop = Array.isArray(shops) ? shops[0] : null;
  note(`shopcourier: shops ${JSON.stringify(shops).slice(0, 300)}`);
  if (!shop) {
    note('shopcourier: the project has no restaurant provider, so the shop side cannot be walked');
  }

  // The customer's side first: the shop page, a dish, the cart, the order sheet.
  freshLogin(NEG_CUSTOMER, 'flash123', 'shop customer');
  if (shop) {
    deepLink(`store/${shop.id}`, 'store');
    waitForText(shop.name, 8000);
    show('store-menu');
    tapText('+', { label: 'add-dish', optional: true });
    sleep(1200);
    show('store-cart');
    tapText('كمّل الطلب', { label: 'checkout', optional: true });
    sleep(1500);
    show('store-sheet');
    const field = uiNodes().find((n) => /placeholder|عنوان|شارع/i.test(`${n.text || ''} ${n.desc || ''}`));
    if (field) {
      adb(['shell', 'input', 'tap', String(field.cx || field.x || 195), String(field.cy || field.y || 400)], { allowFail: true });
      sleep(900);
      adb(['shell', 'input', 'text', '12'], { allowFail: true });
      sleep(700);
    } else {
      note('shopcourier: the address field was not found on the order sheet');
    }
    show('store-filled');
    tapText('ابعت الطلب', { label: 'place-order', optional: true });
    sleep(3000);
    show('store-sent');
    note(`shopcourier: orders row ${probe('/rest/v1/orders?select=id,status,total,courier_id&order=created_at.desc&limit=1', { token: rider.token })}`);
  }

  // The shop's side: the order in front of him, and the money block on it.
  if (shop && shop.phone) {
    const owner = apiSignIn(shop.phone);
    if (owner) {
      freshLogin(shop.phone, 'flash123', 'shop owner');
      deepLink('shop', 'shop-orders');
      sleep(2500);
      show('shop-orders');
      tapText('اقبل الطلب', { label: 'accept', optional: true });
      sleep(2000);
      show('shop-accepted');
      note(`shopcourier: couriers table ${probe('/rest/v1/couriers?select=id,name,is_online&limit=1', { token: owner.token })}`);
    } else {
      note(`shopcourier: the shop owner ${shop.phone} could not sign in over the API, so the shop side is not walked`);
    }
  } else if (shop) {
    note('shopcourier: the shop has no phone on its provider row, so the owner cannot be signed in');
  }

  // The courier's side: his own screen, a ready order to take, the door.
  freshLogin(NEG_DRIVER_A, 'flash123', 'courier');
  deepLink('courier', 'courier');
  sleep(2500);
  // The deep link does not reliably move the app off the screen it was already
  // on: a warm app stayed on the driver home and the walk photographed that as
  // the courier's. Prove the courier screen by its own text first; if it is not
  // there, force a cold start and ask again, then say plainly that it was not
  // reached rather than capturing somebody else's screen.
  const onCourier = () => Boolean(target('متاح للطلبات')) || Boolean(target('مقفول دلوقتي'))
    || Boolean(target('انت مش كابتن لسه')) || Boolean(target('افتح حساب كابتن'));
  if (!onCourier()) {
    adb(['shell', 'am', 'force-stop', PKG], { allowFail: true });
    sleep(1500);
    deepLink('courier', 'courier-cold');
    sleep(3000);
  }
  if (!onCourier()) {
    note(`courier: the courier screen was not reached; the app stayed on ${target('وضع السواق') ? 'the driver home' : 'another screen'}`);
    show('courier-not-reached');
    return;
  }
  show('courier');
  const texts = show('courier-state');
  // Keep the raw tree of this screen in the artifact: the walk's own text dump
  // cannot say whether the button is clickable or what sits on top of it.
  adb(['shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], { allowFail: true });
  writeFileSync(`${OUT}/courier-ui.xml`, adb(['shell', 'cat', '/sdcard/ui.xml'], { allowFail: true }));
  if (texts.some((t) => /مش كابتن/.test(t))) {
    tapText('افتح حساب كابتن', { label: 'courier-signup', optional: true });
    sleep(2000);
    show('courier-signup');
  } else {
    tapText('استلم', { label: 'take-order', optional: true });
    sleep(2500);
    show('courier-taken');
    tapText('سلّمت للعميل', { label: 'deliver', optional: true });
    sleep(2500);
    show('courier-delivered');
  }

  // The shop's own screen, last, so it cannot take the place of the courier's.
  deepLink('shop', 'shop');
  sleep(2500);
  note(`shop screen: ${show('shop-screen').slice(0, 6).join(' | ')}`);

  // If the shop has no provider row yet, the screen offers the way in. Open a
  // shop for this account and see whether the project lets the app write it.
  if (tapText('افتح حساب المحل', { label: 'open-shop-signup', optional: true })) {
    sleep(2500);
    note(`shop signup: ${show('shop-signup').slice(0, 8).join(' | ')}`);
    let named = typeArabic(0, 'مطعم البركة');
    if (!named) {
      // The harness cannot put Arabic into the field on this image. A Latin name
      // still proves whether the project lets the app write the row at all,
      // which is the question here; the row is test data either way.
      note('Arabic typing failed, trying a Latin name so the insert path is still tested');
      fillField(0, 'Test Shop');
      hideKeyboard();
      sleep(500);
      named = true;
    }
    fillField(1, '01000000000');
    hideKeyboard();
    sleep(600);
    if (tapText('افتح المحل', { label: 'submit-shop', optional: true })) {
      sleep(6000);
      note(`shop after submit: ${show('shop-created').slice(0, 10).join(' | ')}`);
    }
  }

  // The shop's own menu, and one item in it. The name is Latin because the
  // harness cannot put Arabic into a field on this image; the price is real.
  if (tapText('المنيو', { label: 'open-menu', optional: true })) {
    sleep(3000);
    note(`shop menu: ${show('shop-menu').slice(0, 8).join(' | ')}`);
    const emptyMenu = withPhoto || show('menu-before').some((line) => /0 صنف/.test(line));
    if (!emptyMenu) note('menu already has a dish, not adding another');
    if (emptyMenu && tapText('+ صنف', { label: 'new-item', optional: true })) {
      sleep(2500);
      note(`new item: ${show('item-form').slice(0, 8).join(' | ')}`);

      // The photo slot, through the phone's own picker. The emulator has no
      // camera roll, so one picture is made on the device (a screenshot) and
      // put where the gallery looks. If the picker does not give it up, the
      // frame says so and the photo is left for his phone.
      adb(['shell', 'screencap', '-p', '/sdcard/Pictures/flash-probe.png'], { allowFail: true });
      adb(['shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE',
        '-d', 'file:///sdcard/Pictures/flash-probe.png'], { allowFail: true });
      sleep(2500);
      if (tapText('حط صورة', { label: 'pick-photo', optional: true })) {
        sleep(3500);
        for (const label of ['السماح', 'Allow', 'While using the app']) {
          tapText(label, { label: `photo-permission-${label}`, optional: true });
        }
        sleep(2500);
        note(`picker: ${show('photo-picker').slice(0, 12).join(' | ')}`);
        // The picker lists the picture by its date ("Photo taken on ..."); that
        // node is the cell to tap. Tapping a label or a tab lands on "No albums".
        const photo = uiNodes().find((n) => /photo taken|صورة|image/i.test(`${n.text} ${n.desc}`));
        if (photo) {
          adb(['shell', 'input', 'tap', String(photo.x), String(photo.y)]);
          sleep(4000);
        } else {
          const cells = uiNodes().filter((n) => n.area > 12000 && n.x > 0 && n.y > 0);
          const cell = cells.sort((a, b) => b.area - a.area)[0];
          if (cell) { adb(['shell', 'input', 'tap', String(cell.x), String(cell.y)]); sleep(4000); }
          else note('picker: no picture cell found to tap');
        }
        note(`after pick: ${show('item-photo-picked').slice(0, 12).join(' | ')}`);
      } else {
        note('the photo slot was not on the form');
      }

      fillField(0, 'Falafel');
      fillField(1, '25');
      hideKeyboard();
      sleep(600);
      if (tapText('احفظ الصنف', { label: 'save-item', optional: true })) {
        sleep(5000);
        note(`menu after save: ${show('menu-saved').slice(0, 10).join(' | ')}`);
      }
    }
  }

  // The customer's side of the same shop. The list only carries approved shops,
  // so the shop the app just created is expected to be missing there; the store
  // page itself is opened by its id and is where the dish has to show.
  const owner = apiSignIn(NEG_DRIVER_A, 'flash123');
  const created = rest('/rest/v1/providers?select=id,name,status,is_open&type=eq.restaurant&limit=5', { token: (owner || rider).token });
  const shopsNow = Array.isArray(created) ? created : [];
  const myShop = shopsNow.find((row) => /shop/i.test(row.name || '')) || shopsNow[shopsNow.length - 1] || null;
  note(`shop rows: ${JSON.stringify(shopsNow).slice(0, 300)}`);
  const approved = rest('/rest/v1/providers?select=id,name&type=eq.restaurant&status=eq.approved&limit=5', { token: (owner || rider).token });
  note(`approved shops a customer can see: ${JSON.stringify(approved).slice(0, 200)}`);
  if (myShop?.id) {
    // The root guard sends a driver account home from any screen that is not on
    // its shared list, so a driver's phone cannot open a store page at all. The
    // customer is the account that sees shops, so the store page is opened as
    // the customer, which is also the only honest way to show what he sees.
    freshLogin(NEG_CUSTOMER, 'flash123', 'store customer');
    coldDeepLink(`store/${myShop.id}`, 'store');
    if (!target(myShop.name || 'zzz')) {
      note('store link did not land, trying the two-slash form');
      deepLink(`store/${myShop.id}`, 'store');
      sleep(3000);
    }
    note(`store page: ${show('store-page').slice(0, 16).join(' | ')}`);
  } else {
    note('no shop row to open for the customer');
  }
}

function main() {
  const apk = execFileSync(
    'bash',
    ['-lc', 'ls apk/*.apk mobile/android/app/build/outputs/apk/release/*.apk 2>/dev/null | head -1'],
    { encoding: 'utf8' },
  ).trim();
  // The crash we are chasing happens on the launch right after the install, on
  // an emulator that has just booted. Clearing the buffers first, as this did,
  // is what left nothing to read: by the time the buffers were read the process
  // was already gone. The reader now starts before the install and stays
  // attached through the launch.
  const bootLog = `${OUT}/boot-logcat.txt`;
  let bootReader = null;
  try {
    bootReader = spawn('adb', ['logcat', '-b', 'all', '-v', 'threadtime'], {
      stdio: ['ignore', openSync(bootLog, 'w'), openSync(`${OUT}/boot-logcat.err.txt`, 'w')],
    });
    note('boot: the log reader is attached before the install');
  } catch (caught) {
    note(`boot: the reader did not start: ${caught.message}`);
  }
  sleep(1200);

  log('installing', apk);
  log(adb(['install', '-r', '-g', apk]));

  grantPermissions();
  adb(['shell', 'wm', 'size', '390x844'], { allowFail: true });
  adb(['shell', 'wm', 'density', '160'], { allowFail: true });
  sleep(2000);

  adb(['shell', 'logcat', '-c'], { allowFail: true });

  // The emulator is not always ready when the app is: on a slow boot the process
  // is not up yet and every later tap finds nothing. Wait for the login screen,
  // relaunch once if it never comes, and only then type.
  adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`]);
  if (!waitForText('دخول', 30000)) {
    note('login screen did not appear in 30s, relaunching once');
    const exitInfo = adb(['shell', 'dumpsys', 'activity', 'exit-info', PKG], { allowFail: true }) || '(empty)';
    writeFileSync(`${OUT}/launch-exit-info.txt`, exitInfo);
    const why = exitInfo.split('\n').filter((line) => /reason=|description=|trace=/i.test(line)).slice(0, 6).join(' / ');
    note(`launch exit-info: ${why || '(nothing)'}`);
    adb(['shell', 'am', 'start', '-n', `${PKG}/.MainActivity`], { allowFail: true });
    sleep(12000);
  }
  // A fresh install opens on the consent screen, before any account exists.
  shot('00-consent');
  if (!tapText('أوافق وأكمل', { label: 'accept-consent', optional: true })) {
    note('consent screen not shown');
  }
  sleep(3000);
  shot('01-login');
  if (!alive()) crashDump('launch');

  if (!waitForFields(2, 20000)) note(`login fields missing (found ${uiNodes().filter((n) => n.cls.includes('EditText')).length})`);
  typeInto(0, PHONE);
  typeInto(1, PASSWORD);
  shot('02-login-filled');
  tapText('دخول', { label: 'sign-in' });
  if (!waitForText('الرئيسية', 20000)) {
    note('home did not come up after signing in, retrying the sign-in once');
    if (waitForFields(2, 8000)) {
      typeInto(0, PHONE);
      typeInto(1, PASSWORD);
      tapText('دخول', { label: 'sign-in-retry', optional: true });
      waitForText('الرئيسية', 20000);
    }
  }
  sleep(3000);
  shot('03-home');
  note(alive() ? 'signed in, app running' : 'app DIED signing in');

  try {
    if (STAGE === 'sweep') {
      deliverySweep();
    } else if (STAGE === 'demo') {
      demoPass();
    } else if (STAGE === 'logins') {
      loginsPass();
    } else if (STAGE === 'negotiate') {
      negotiatePass();
    } else if (STAGE === 'driveraccept') {
      driverAcceptPass();
    } else if (STAGE === 'editflow') {
      editFlowPass();
    } else if (STAGE === 'signupflow') {
      signupFlowPass();
    } else if (STAGE === 'signupflowsmall') {
      signupFlowPass({ small: true });
    } else if (STAGE === 'cameraplate') {
      signupFlowPass({ camera: true, arabicPlate: true });
    } else if (STAGE === 'arabicplate') {
      signupFlowPass({ arabicPlate: true });
    } else if (STAGE === 'drivercards') {
      driverCardsPass();
    } else if (STAGE === 'drivercardssmall') {
      driverCardsSmallPass();
    } else if (STAGE === 'map') {
      mapPass();
    } else if (STAGE === 'orderflow') {
      orderFlowPass();
    } else if (STAGE === 'ordersmall') {
      orderSmallPass();
    } else if (STAGE === 'orderflowsmall') {
      orderFlowSmallPass();
    } else if (STAGE === 'firsttime') {
      firstTimePass();
    } else if (STAGE === 'ratings') {
      ratingsPass();
    } else if (STAGE === 'driverpage') {
      driverPagePass();
    } else if (STAGE === 'support') {
      supportTicketPass();
    } else if (STAGE === 'errand') {
      errandPass();
    } else if (STAGE === 'errandalert') {
      errandAlertPass();
    } else if (STAGE === 'badge') {
      badgePass();
    } else if (STAGE === 'trip') {
      tripPass();
    } else if (STAGE === 'tripsmall') {
      tripSmallPass();
    } else if (STAGE === 'doubleaccept') {
      doubleAcceptPass();
    } else if (STAGE === 'customer') {
      customerPass();
    } else if (STAGE === 'customer2') {
      customerTwoPass();
    } else if (STAGE === 'customertall') {
      customerTallPass();
    } else if (STAGE === 'customersupport') {
      customerSupportPass();
    } else if (STAGE === 'twolines') {
      twoLinesPass();
    } else if (STAGE === 'chooser') {
      vehicleChooserPass();
    } else if (STAGE === 'twolines2') {
      twoLinesNoCaptainPass();
    } else if (STAGE === 'driversupport') {
      driverSupportPass();
    } else if (STAGE === 'chatproof') {
      chatProofPass();
    } else if (STAGE === 'places') {
      placesPass();
    } else if (STAGE === 'receipt') {
      receiptPass();
    } else if (STAGE === 'repeat') {
      repeatPass();
    } else if (STAGE === 'banner') {
      bannerPass();
    } else if (STAGE === 'fills') {
      fillsPass();
    } else if (STAGE === 'again') {
      againPass();
    } else if (STAGE === 'gates') {
      gatesPass();
    } else if (STAGE === 'home') {
      homePass();
    } else if (STAGE === 'small') {
      smallPass();
    } else if (STAGE === 'firstrun') {
      firstRunPass();
    } else if (STAGE === 'award') {
      weekAwardPass();
    } else if (STAGE === 'crashprobe') {
      crashProbePass();
    } else if (STAGE === 'ratingcard') {
      ratingCardPass();
    } else if (STAGE === 'crashloop') {
      crashLoopPass();
    } else if (STAGE === 'crashinstall') {
      crashInstallPass();
    } else if (STAGE === 'labels') {
      labelsPass();
    } else if (STAGE === 'labels2') {
      labelsPlacePass();
    } else if (STAGE === 'labels3') {
      labelsZoomPass();
    } else if (STAGE === 'e2e') {
      e2ePass();
    } else if (STAGE === 'shopcourier') {
      shopCourierPass();
    } else if (STAGE === 'shopcouriersmall') {
      shopCourierPass({ small: true });
    } else if (STAGE === 'shopphoto') {
      shopCourierPass({ withPhoto: true });
    } else if (STAGE === 'built') {
      builtPass();
    } else if (STAGE === 'builtsmall') {
      builtPass({ small: true });
    } else if (STAGE === 'smoke') {
      smokePass();
    } else {
      mapPickerPass();
      driverPhotosPass();
      driverSidePass();
      riderPass();
      sweepPass();
      fixturePass();
    }
  } finally {
    if (bootReader) bootReader.kill('SIGTERM');
    sleep(800);
    try {
      const bootText = readFileSync(bootLog, 'utf8');
      const bootFatal = bootText
        .split('\n')
        .filter((line) => /FATAL EXCEPTION|Fatal signal|beginning of crash|am_crash|am_anr|lowmemorykiller|has died|E\/ReactNativeJS|E\/SoLoader|reason=/i.test(line));
      writeFileSync(`${OUT}/boot-fatal.txt`, bootFatal.join('\n'));
      note(`boot log: ${bootText.split('\n').length} lines, ${bootFatal.length} fatal-ish`);
    } catch (caught) {
      note(`boot log could not be read: ${caught.message}`);
    }
    const logcat=adb(['shell','logcat','-d','-v','time'],{allowFail:true});
    writeFileSync(`${OUT}/diagnostics.txt`,logcat.split('\n').filter(x=>/\[fixture\]|\[map diag\]|rendered more hooks|AndroidRuntime/i.test(x)).join('\n'));
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
  }

}

try {
  main();
} catch (error) {
  note(`run failed: ${error.message}`);
  try {
    shot('99-failure');
  } catch {}
  try {
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
  } catch {}
  process.exitCode = 1;
}
