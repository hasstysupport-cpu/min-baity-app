// Drive the installed Min Beity app on a running Android emulator, walk the two
// real ordering flows end to end, and capture a screenshot of every screen.
//
// Two things this version does that the earlier one did not:
//   1. It taps the CLICKABLE container around a label instead of the label text
//      itself. A React Native <Text> inside a <Pressable> swallows the tap, which
//      is why the previous pass never got past the provider menu.
//   2. It checks the process after every action and, the moment the app is gone,
//      dumps logcat. A crash is then evidence in the artifact, not a guess.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, readdirSync, appendFileSync } from 'node:fs';

const OUT = 'screens';
// 'all' runs the whole walk. 'account-only' skips the sign-up so the same walk
// can photograph the approved and the refused states after the database moved.
const STAGE = process.env.DRIVE_STAGE || 'all';
const PKG = 'app.minbaity.demo';
const PHONE = '01000000001';
const PASSWORD = 'Demo@1234';
const ONBOARDING_TEST_PHONE = '01000000987';
const ONBOARDING_TEST_NAME = 'QA Flash Synthetic Review 987';
const DRIVER_PHONE = '01000000003';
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
    adb(['shell', 'rm', '-f', '/sdcard/ui.xml'], { allowFail: true });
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
      resource: attr('resource-id'),
      package: attr('package'),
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
  const label =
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

function back() {
  adb(['shell', 'input', 'keyevent', '4']);
  sleep(1800);
}

function deepLink(path, label) {
  note(`deep link fallback -> ${path}`);
  adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `minbaity://${path}`]);
  sleep(3500);
  if (!alive()) crashDump(`deeplink-${label}`);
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
  const onHome = () => Boolean(target('رايح فين النهاردة')) || Boolean(target('اطلب مشوار'));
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

// Four readable synthetic JPEGs, no pictures or documents from a person.
const TEST_GALLERY = {
  'id-card.jpg': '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',
  'selfie.jpg': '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',
  'vehicle.jpg': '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',
  'papers.jpg': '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',
};

function prepareGallery() {
  for (const [name, label] of [
    ['id-card.jpg', 'بطاقة'],
    ['selfie.jpg', 'سيلفي'],
    ['vehicle.jpg', 'عربية'],
    ['papers.jpg', 'أوراق'],
  ]) {
    const local = `/tmp/${name}`;
    writeFileSync(local, Buffer.from(TEST_GALLERY[name], 'base64'));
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
function pickSyntheticPhoto(index) {
  // The picker takes a moment to draw its grid, and it did not draw at all on
  // one of the three taps in the previous run. So: look for a tile, wait, look
  // again, and only fall back to a coordinate on the last try.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    sleep(2200);
    const tiles = uiNodes()
      .filter((node) => node.package !== PKG && /ImageView|ImageButton/.test(node.cls) && node.area > 4000 && node.y1 > 150)
      .sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
    if (tiles.length >= 4) {
      const tile = tiles[index];
      adb(['shell', 'input', 'tap', String(tile.x), String(tile.y)]);
      note(`picked synthetic image tile ${index + 1} (attempt ${attempt}, ${tiles.length} tiles)`);
      sleep(2200);
      tapText('Done', { optional: true });
      tapText('إضافة', { optional: true });
      sleep(1500);
      return true;
    }
    note(`no image tile on attempt ${attempt}`);
  }


  return false;
}

function tapNode(node) {
  if (!node || !alive()) return false;
  adb(['shell', 'input', 'tap', String(node.x), String(node.y)]);
  sleep(1500);
  return true;
}

function scrollTo(getNode, direction = 'down', attempts = 6) {
  for (let i = 0; i < attempts; i += 1) {
    const node = getNode();
    if (node && node.area > 0 && node.y > 96 && node.y < 805) return node;
    const [from, to] = direction === 'down' ? ['700', '355'] : ['327', '698'];
    adb(['shell', 'input', 'swipe', '195', from, '195', to, '400']);
    sleep(800);
  }
  return null;
}

const exactLabel = (label) => uiNodes().find((node) => node.clickable && (node.desc === label || node.text === label));
const forResource = (suffix) => uiNodes().find((node) => node.resource.endsWith(suffix));
const forPlaceholder = (placeholder) => uiNodes().find((node) => node.cls.includes('EditText') && node.text.includes(placeholder));

function typeField(placeholder, value) {
  if (!tapNode(scrollTo(() => forPlaceholder(placeholder)))) return false;
  adb(['shell', 'input', 'text', value], { allowFail: true });
  sleep(600);
  hideKeyboard();
  return true;
}

function driverSignupFlow() {
  note('--- fresh synthetic driver signup ---');
  // Selection changes the radio state and color, not the visible text.
  if (!tapNode(scrollTo(() => target('استلم مشاوير')))) throw new Error('Driver login choice not found');
  if (!tapNode(scrollTo(() => target('معندكش حساب؟ سجّل')))) throw new Error('Signup link did not open');
  if (!waitForText('حساب سواق جديد')) throw new Error('Fresh driver registration did not open');
  const password = randomBytes(18).toString('hex');
  for (const [placeholder, value] of [
    ['اسمك زي ما تحب', ONBOARDING_TEST_NAME.replaceAll(' ', '%s')],
    ['01xxxxxxxxx', ONBOARDING_TEST_PHONE],
    ['6 حروف على الأقل', password],
    ['اكتبه تاني', password],
  ]) {
    if (!typeField(placeholder, value)) throw new Error(`Signup field not found: ${placeholder}`);
  }
  if (!tapNode(scrollTo(() => exactLabel('سجّل')))) throw new Error('Fresh account signup button not found');
  if (!waitForText('سجّل كسواق', 25000)) {
    shot('v1-driver-signup-not-routed');
    throw new Error('Fresh driver signup did not reach the application');
  }
  shot('v1-fresh-driver-application');
  note('fresh driver signup reached the application');
  deepLink('', 'signup-home');
  if (!waitForText('حسابي') || !tapNode(target('حسابي'))) throw new Error('Account tab not found');
  if (!tapNode(scrollTo(() => target('سجّل كسواق')))) {
    shot('v2-customer-entry-not-found');
    throw new Error('Signed-in account did not offer the no-application entry');
  }
  if (!waitForText('الاسم زي البطاقة')) throw new Error('Signed-in account did not open the same driver form');
  shot('v2-signed-in-driver-application');
  note('both entry points opened the same form; account offered a new application, not a pending provider');

  // Pick the photos before touching the plate or national ID inputs: Android
  // cannot restore focus to the numeric keyboard after a picker closes if the
  // numeric field has never been focused.
  prepareGallery();
  if (keyboardShown()) hideKeyboard();
  adb(['shell', 'input', 'swipe', '188', '752', '188', '373', '480']);
  sleep(900);
  shot('v3-gallery-ready');
  const photoRows = [
    ['id_card', 'بطاقتك'], ['selfie', 'صورة سيلفي'],
    ['vehicle', 'صورة التوك توك'], ['papers', 'أوراق العربية'],
  ];
  const photoRow = (kind, label) => forResource(`pick-${kind}`) || uiNodes().find((n) => n.clickable && n.desc.includes(label)) || target(label);
  for (const [index, [kind, label]] of photoRows.entries()) {
    const attached = () => {
      const row = photoRow(kind, label);
      return row && uiNodes().some((node) => node.y >= row.y1 && node.y <= row.y2 && (node.text || node.desc).includes('اترفعت'));
    };
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (attached()) break;
      if (!target('سجّل كسواق')) throw new Error('Registration closed before next picture');
      if (!tapNode(scrollTo(() => photoRow(kind, label)))) break;
      dismissSystemDialog();
      if (pickSyntheticPhoto(index) && attached()) break;
      if (!target('سجّل كسواق')) back();
    }
    if (!attached()) {
      shot(`v3-${kind}-not-attached`);
      throw new Error(`Local picture attachment not visible: ${kind}`);
    }
    shot(`v3-${kind}`);
  }
  if (!tapNode(scrollTo(() => forResource('accept-terms') || target('أوافق على شروط')))) {
    throw new Error('Terms row missing');
  }
  // Scroll back to the data fields only after all local attachments and terms.
  // Focus neither numeric input again while selecting a picture.
  scrollTo(() => forPlaceholder('مثال: ٣٢٤٥ ر'), 'up');
  if (!typeField('مثال: ٣٢٤٥ ر', '3245') || !typeField('١٤ رقم زي البطاقة', '00000000000000')) {
    shot('v3-application-fields-missing');
    throw new Error('Plate or synthetic national ID field not found');
  }
  if (target('سجّل كسواق') && keyboardShown()) hideKeyboard();
  if (!target('سجّل كسواق')) throw new Error('Registration closed before submission');
  shot('v4-pre-submit');
  note('pre-submit checkpoint: fixture account created, did not submit; waiting 120 seconds for authorized read-only panel check');
  sleep(120000);
  if (!tapNode(scrollTo(() => forResource('submit-driver') || target('ابعت الطلب')))) {
    throw new Error('Application submit button not found');
  }
  if (!waitForText('طلبك تحت المراجعة', 35000)) {
    shot('v5-submission-not-confirmed');
    throw new Error('App did not confirm pending application');
  }
  shot('v5-application-pending');
  scrollTo(() => target('صورك'));
  shot('v6-documents-under-review');
  note('app confirmed pending after submitting all four synthetic pictures');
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

function main() {
  const apk = execFileSync(
    'bash',
    ['-lc', 'ls apk/*.apk mobile/android/app/build/outputs/apk/release/*.apk 2>/dev/null | head -1'],
    { encoding: 'utf8' },
  ).trim();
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

  if (STAGE === 'driver-signup') {
    try {
      driverSignupFlow();
    } finally {
      writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    }
    return;
  }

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

  adb(['shell', 'input', 'swipe', '195', '720', '195', '200', '300']);
  sleep(1500);
  shot('04-home-scrolled');

  if (STAGE === 'rate') {
    ratePass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'ride-transitions') {
    rideTransitionsPass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'driver-mode') {
    driverModePass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'marker') {
    markerPass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'customer-card') {
    customerCardPass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'route') {
    routePass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'empty-trips') {
    emptyTripsPass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'driver-screens') {
    driverScreensPass();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'tour') {
    tourFlow();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  if (STAGE === 'failure') {
    failureFlow();
    writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
    log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
    return;
  }

  accountDeleteFlow();
  if (STAGE === 'account-only') {
    driverAccountPass();
  } else {
    rideFlow();
    driverFlow();
  }

  goHome();
  sleep(1500);
  tapText('مشاويري', { label: 'rides-tab', optional: true });
  sleep(3000);
  shot('18-orders');


  const full = adb(['shell', 'logcat', '-d', '-v', 'time'], { allowFail: true });
  writeFileSync(`${OUT}/logcat-full.txt`, full || '(empty)');
  const crash = adb(['shell', 'logcat', '-d', '-b', 'crash', '-v', 'time'], { allowFail: true });
  writeFileSync(`${OUT}/logcat-crash.txt`, crash || '(empty)');

  writeFileSync(`${OUT}/NOTES.md`, `${notes.join('\n')}\n`);
  log('screens:', readdirSync(OUT).filter((name) => name.endsWith('.png')).join(', '));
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
