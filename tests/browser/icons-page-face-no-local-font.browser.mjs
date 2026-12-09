#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// icons.enabled = false on a page that draws its icons with faces of its own.
// Docara sets every `.sf-icon` in its own subset family and brings that face
// itself; the Loader still loaded every face of the default family the icons
// sheet declares, so docara.io fetched the whole local font, 409 KB, on every
// page and drew nothing with it (ui-control
// control/evidence/2026-12-07-speed-docara-io/docara-after-local-build.md).
// The Loader now asks for the local face only once an icon is set in its
// family. Three pages, each through the real Loader with the subset off:
//
//   A. page faces only: every icon is set in a family the page brings. The
//      local font is never requested (watched past the 6 s wait), every icon
//      is marked loaded and drawn, and the ready event comes without it.
//   B. the same page, then one icon set in the default family is added after
//      the wait ended: the local font is requested, the icon stays unseen and
//      unmarked while the file is on its way, and is marked once it is in.
//   C. a page that does use the default family, the icons sheet withheld and
//      then the font withheld, watched frame by frame: once the Loader has
//      booted no frame shows an icon's letters, no icon is marked before the face has loaded, and the
//      icons are marked as soon as it has.
//   D. a page whose icons are set in a family the Loader does not know
//      ("Acme Glyphs", its own @font-face): the Loader cannot tell that face
//      draws them, so the local font is loaded as before and every icon is
//      marked and seen (acceptance 2026-12-08, R1: 0 of 6 drawn).
//   E. a page in the default family with no icon at the start. The icons
//      sheet itself is fetched with the first icon; the local font is asked
//      for as soon as that sheet declares it, not on a later look at the
//      icons (R2: 9 ms after the icon became 362 ms).
//   G. a face of the page's own beside icons in a family the Loader does not
//      know, one of the rounded and one of the sharp type. The icons sheet
//      declares one local face, the outlined one: asked for a face of the
//      icon's own type, the Loader never marked these two (final acceptance
//      2026-12-08, R1: 7 of 9 marked, base 9 of 9).
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync, readdirSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const iconsRoot = join(out, 'component', 'component', 'icons');
const absent = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css'),
  join(iconsRoot, 'css', 'icons.css')].filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);
// The page's own face is the distribution's font under another address and
// another family name: what matters is who asks for which file.
const fontFile = readdirSync(iconsRoot, {recursive: true}).map(String).find((name) => name.endsWith('.woff2'));
if (!fontFile) throw new Error(`no icon font under ${iconsRoot}`);

const boot = `<script>
  window.sfPath = '/distr/';
  window.SF_BOOT_CONFIG = {cacheVersion: 'icons-page-face', pluginListVersion: 'icons-page-face',
    preloader: {enabled: false}, icons: {enabled: false}, smart: {base: true}, theme: false};
  window.__ready = [];
  window.addEventListener('sf-icons-subset:ready', () => window.__ready.push(Math.round(performance.now())));
</script>`;
const icons = `<div id="before" style="display:flex;gap:16px;align-items:center">
  <i class="sf-icon" aria-hidden="true">verified</i>
  <span class="sf-icon sf-icon--size-5" aria-hidden="true">home</span>
  <sf-icon icon="settings" label="Настройки"></sf-icon>
  <sf-button-icon icon="notifications" aria-label="Уведомления"></sf-button-icon>
</div>
<div id="after" style="display:flex;gap:16px;align-items:center"></div>`;
const pageFace = `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>icons drawn by page faces</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  @font-face { font-family: 'Page Symbols Outlined Subset'; font-style: normal; font-weight: 100 700; font-display: block;
    src: url('/page-face.woff2') format('woff2'); }
  html body .sf-icon { font-family: 'Page Symbols Outlined Subset' !important; }
</style>
${boot}</head><body style="margin:16px">${icons}
<script src="/distr/core/js/core.js"></script></body></html>`;
const defaultFace = `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>icons drawn by the local font</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
${boot}
<script>
  // Every frame: an icon whose letters could be seen, or one marked loaded
  // while no face of its family has loaded.
  window.__frames = [];
  const seen = () => {
    const loadedFace = [...document.fonts].some((face) => face.status === 'loaded'
      && String(face.family).replace(/["']/g, '') === 'Material Symbols Outlined');
    let letters = 0; let early = 0; let marked = 0; let total = 0; let why = null;
    for (const el of document.querySelectorAll('.sf-icon')) {
      total++;
      const style = getComputedStyle(el);
      const isMarked = el.classList.contains('sf-icon-loaded');
      const hidden = parseFloat(style.fontSize) === 0
        || /^(transparent|rgba\\(0, 0, 0, 0\\))$/.test(style.webkitTextFillColor);
      if (isMarked) marked++;
      if (isMarked && !loadedFace) early++;
      if (!isMarked && !hidden) {
        letters++;
        why = why || {fill: style.webkitTextFillColor, fontSize: style.fontSize, family: style.fontFamily.slice(0, 40),
          sheets: document.styleSheets.length, loader: document.documentElement.hasAttribute('data-sf-loader'),
          icons: document.documentElement.getAttribute('data-sf-icons')};
      }
    }
    window.__frames.push({t: Math.round(performance.now()), total, marked, letters, early, loadedFace, why});
    requestAnimationFrame(seen);
  };
  requestAnimationFrame(seen);
</script></head><body style="margin:16px">${icons}
<script src="/distr/core/js/core.js"></script></body></html>`;

const foreignFace = `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>icons in a family the Loader does not know</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  @font-face { font-family: 'Acme Glyphs'; font-style: normal; font-weight: 100 700; font-display: block;
    src: url('/page-face.woff2') format('woff2'); }
  :root { --sf-icon--font-family: 'Acme Glyphs'; }
  html body .sf-icon { font-family: 'Acme Glyphs' !important; }
</style>
${boot}</head><body style="margin:16px">${icons}
<script src="/distr/core/js/core.js"></script></body></html>`;
const mixedFace = `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>a page face and an icon in a foreign family</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  @font-face { font-family: 'Page Symbols Outlined Subset'; font-style: normal; font-weight: 100 700; font-display: block;
    src: url('/page-face.woff2') format('woff2'); }
  @font-face { font-family: 'Acme Glyphs'; font-style: normal; font-weight: 100 700; font-display: block;
    src: url('/page-face.woff2') format('woff2'); }
  html body #before .sf-icon { font-family: 'Page Symbols Outlined Subset' !important; }
</style>
${boot}</head><body style="margin:16px">${icons}
<div style="margin-top:16px"><i class="sf-icon" id="acme" style="--sf-icon--font-family:'Acme Glyphs'" aria-hidden="true">star</i></div>
<script src="/distr/core/js/core.js"></script></body></html>`;
// The foreign icons of case G: the type classes name the Loader's rounded
// and sharp families, the inline variable puts the icon in the page's family.
const typedFace = `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>a page face and foreign icons of the rounded and sharp types</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  @font-face { font-family: 'Page Symbols Outlined Subset'; font-style: normal; font-weight: 100 700; font-display: block;
    src: url('/page-face.woff2') format('woff2'); }
  @font-face { font-family: 'Acme Glyphs'; font-style: normal; font-weight: 100 700; font-display: block;
    src: url('/page-face.woff2') format('woff2'); }
  html body #before .sf-icon { font-family: 'Page Symbols Outlined Subset' !important; }
</style>
${boot}</head><body style="margin:16px">${icons}
<div style="margin-top:16px;display:flex;gap:16px">
  <i class="sf-icon sf-icon--rounded" id="acme-rounded" style="--sf-icon--font-family:'Acme Glyphs'" aria-hidden="true">star</i>
  <i class="sf-icon sf-icon-rounded" id="acme-rounded-old" style="--sf-icon--font-family:'Acme Glyphs'" aria-hidden="true">star</i>
  <i class="sf-icon sf-icon--sharp" id="acme-sharp" style="--sf-icon--font-family:'Acme Glyphs'" aria-hidden="true">bolt</i>
  <i class="sf-icon sf-icon-shape" id="acme-sharp-old" style="--sf-icon--font-family:'Acme Glyphs'" aria-hidden="true">bolt</i>
  <i class="sf-icon" id="acme-plain" style="--sf-icon--font-family:'Acme Glyphs'" aria-hidden="true">star</i>
</div>
<script src="/distr/core/js/core.js"></script></body></html>`;
const lateIcon = `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>the first icon comes later</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
${boot}</head><body style="margin:16px"><p>Текст без значков.</p><div id="after"></div>
<script src="/distr/core/js/core.js"></script></body></html>`;
const pages = {'/page-face.html': pageFace, '/default-face.html': defaultFace, '/foreign-face.html': foreignFace,
  '/late-icon.html': lateIcon, '/mixed-face.html': mixedFace, '/typed-face.html': typedFace};

const holds = {sheet: Promise.resolve(), font: Promise.resolve()};
const localFontRequests = [];
const timeline = {sheet: 0, font: 0};
const pageFaceRequests = [];
const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2'};
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (pages[path]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(pages[path]);
  }
  if (path === '/page-face.woff2') {
    pageFaceRequests.push(path);
    response.writeHead(200, {'content-type': 'font/woff2'});
    return response.end(await readFile(join(iconsRoot, fontFile)));
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  if (path.startsWith('/distr/component/icons/')) {
    if (/\.(woff2|otf|ttf)$/u.test(file)) {
      localFontRequests.push(path);
      timeline.font = timeline.font || performance.now();
      await holds.font;
    } else if (/\.css$/u.test(file)) {
      await holds.sheet;
    }
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream'});
    response.end(body);
    if (path.startsWith('/distr/component/icons/') && /\.css$/u.test(file)) timeline.sheet = timeline.sheet || performance.now();
  } catch {
    response.writeHead(404); response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const evidence = {};
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };
const readIcons = (tab) => tab.evaluate(() => [...document.querySelectorAll('.sf-icon')].map((el) => {
  const style = getComputedStyle(el);
  return {
    text: el.textContent.trim(),
    id: el.id || '',
    loaded: el.classList.contains('sf-icon-loaded'),
    width: Math.round(el.getBoundingClientRect().width * 10) / 10,
    fontSize: parseFloat(style.fontSize),
    fill: style.webkitTextFillColor,
    family: style.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
  };
}));
const unseen = (icon) => icon.fontSize === 0 || /^(transparent|rgba\(0, 0, 0, 0\))$/u.test(icon.fill);
const smartReady = (tab) => tab.waitForFunction(() => customElements.get('sf-icon') && customElements.get('sf-button-icon')
  && document.querySelectorAll('sf-icon .sf-icon, sf-button-icon .sf-icon').length >= 2, null, {timeout: 15000});

const browser = await chromium.launch();
try {
  // A and B: the page brings its own face.
  {
    const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
    const errors = [];
    const subsetRequests = [];
    tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
    tab.on('request', (request) => { if (/icons\.simai\.io/u.test(request.url())) subsetRequests.push(request.url()); });
    await tab.goto(`${base}/page-face.html`, {waitUntil: 'domcontentloaded'});
    await smartReady(tab);
    await tab.waitForFunction(() => [...document.querySelectorAll('.sf-icon')].every((el) => el.classList.contains('sf-icon-loaded')),
      null, {timeout: 10000}).catch(() => {});
    const early = await readIcons(tab);
    const readyEarly = await tab.evaluate(() => ({ready: window.__ready, body: document.body.classList.contains('sf-icons-loaded'),
      now: Math.round(performance.now())}));
    // Past the 6 s the wait gave a face nobody declared or asked for.
    await tab.waitForTimeout(7000);
    const drawn = await readIcons(tab);
    evidence.pageFace = {icons: drawn.length, localFontRequests: [...localFontRequests], pageFaceRequests: pageFaceRequests.length,
      ready: readyEarly};
    check('A: the page face was asked for', pageFaceRequests.length > 0);
    check('A: the local font is never requested', localFontRequests.length === 0, {localFontRequests});
    check('A: the page holds its four icons', drawn.length === 4, {found: drawn.length});
    for (const icon of early) check('A: every icon is marked loaded without the local font', icon.loaded, icon);
    for (const icon of drawn) {
      check('A: every icon is drawn in the page family', icon.family === 'Page Symbols Outlined Subset', icon);
      check('A: every icon is marked loaded', icon.loaded, icon);
      check('A: every icon has a width', icon.width > 0 && icon.fontSize > 0, icon);
    }
    check('A: the ready event came before the 6 s timer', readyEarly.ready.length > 0 && readyEarly.ready[0] < 5000, readyEarly);
    check('A: the body is marked sf-icons-loaded', readyEarly.body, readyEarly);

    // B. One icon in the default family, added after the wait ended. Its file
    // is held, so the icon can be looked at while it waits.
    let releaseFont;
    holds.font = new Promise((done) => { releaseFont = done; });
    await tab.evaluate(() => {
      const late = document.createElement('i');
      late.className = 'sf-icon';
      late.id = 'late-default';
      late.setAttribute('aria-hidden', 'true');
      late.style.setProperty('font-family', "'Material Symbols Outlined'", 'important');
      late.textContent = 'star';
      document.getElementById('after').append(late);
    });
    await tab.waitForTimeout(800);
    const waiting = (await readIcons(tab)).find((icon) => icon.id === 'late-default');
    evidence.lateIcon = {waiting, localFontRequests: [...localFontRequests]};
    check('B: the local font is requested for the icon set in its family', localFontRequests.length > 0, {localFontRequests});
    check('B: the icon is not marked while its font is on the way', waiting && !waiting.loaded, {waiting});
    check('B: the icon does not spell its name while it waits', waiting && unseen(waiting), {waiting});
    releaseFont();
    await tab.waitForFunction(() => document.getElementById('late-default')?.classList.contains('sf-icon-loaded'), null,
      {timeout: 10000}).catch(() => {});
    const after = await readIcons(tab);
    const late = after.find((icon) => icon.id === 'late-default');
    check('B: the icon is marked once its font is in', late?.loaded === true, {late});
    check('B: the icon has a width', late && late.width > 0 && late.fontSize > 0, {late});
    for (const icon of after) check('B: the page-face icons stay marked', icon.loaded, icon);
    check('A, B: nothing is asked of icons.simai.io', subsetRequests.length === 0, {subsetRequests});
    check('A, B: the page raised no error', errors.length === 0, {errors});
    await tab.close();
  }

  // C. The default family, sheet and font withheld in turn, frame by frame.
  {
    localFontRequests.length = 0;
    let releaseSheet;
    let releaseFont;
    holds.sheet = new Promise((done) => { releaseSheet = done; });
    holds.font = new Promise((done) => { releaseFont = done; });
    const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
    const errors = [];
    tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
    await tab.goto(`${base}/default-face.html`, {waitUntil: 'domcontentloaded'});
    // The Smart icons wait for the icons sheet themselves; the static ones are
    // on the page from the first frame.
    await tab.waitForTimeout(700);
    const beforeSheet = localFontRequests.length;
    releaseSheet();
    await smartReady(tab);
    await tab.waitForFunction(() => [...document.fonts].some((face) => String(face.family).replace(/["']/g, '') === 'Material Symbols Outlined'),
      null, {timeout: 10000}).catch(() => {});
    // The font is asked for at once the sheet declares it and an icon is set in it.
    const sheetAt = await tab.evaluate(() => Math.round(performance.now()));
    await tab.waitForTimeout(500);
    const askedAfterSheet = localFontRequests.length;
    const releasedAt = await tab.evaluate(() => Math.round(performance.now()));
    releaseFont();
    await tab.waitForFunction(() => [...document.querySelectorAll('.sf-icon')].every((el) => el.classList.contains('sf-icon-loaded')),
      null, {timeout: 10000}).catch(() => {});
    await tab.waitForTimeout(300);
    const frames = await tab.evaluate(() => window.__frames);
    const drawn = await readIcons(tab);
    const firstFace = frames.find((frame) => frame.loadedFace);
    const firstAllMarked = frames.find((frame) => frame.total > 0 && frame.marked === frame.total);
    // core.css holds an icon unseen only on a page the Loader runs on
    // (data-sf-loader, set when core.js boots). The frames before that are
    // not this change's: they are counted apart and reported.
    const letters = frames.filter((frame) => frame.letters > 0 && frame.why?.loader);
    const beforeLoader = frames.filter((frame) => frame.letters > 0 && !frame.why?.loader);
    const earlyMarks = frames.filter((frame) => frame.early > 0);
    evidence.defaultFace = {frames: frames.length, requestsBeforeSheet: beforeSheet, requestsAfterSheet: askedAfterSheet,
      sheetAt, releasedAt, faceLoadedAt: firstFace?.t ?? null, allMarkedAt: firstAllMarked?.t ?? null,
      lettersFrames: letters.length, lettersFramesBeforeLoader: beforeLoader.length,
      lastFrameBeforeLoader: beforeLoader.at(-1)?.t ?? null, earlyFrames: earlyMarks.length};
    check('C: frames were watched', frames.length > 30, {frames: frames.length});
    check('C: the local font is requested once the sheet declares it', askedAfterSheet > 0, evidence.defaultFace);
    check('C: no frame shows an icon spelling its name', letters.length === 0, {first: letters[0]});
    check('C: no icon is marked before the face has loaded', earlyMarks.length === 0, {first: earlyMarks[0]});
    check('C: every icon is marked within 250 ms of the face loading',
      firstFace && firstAllMarked && firstAllMarked.t - firstFace.t <= 250, evidence.defaultFace);
    check('C: the page holds its four icons', drawn.length === 4, {found: drawn.length});
    for (const icon of drawn) {
      check('C: every icon is drawn in the local family', icon.family === 'Material Symbols Outlined', icon);
      check('C: every icon is marked loaded and has a width', icon.loaded && icon.width > 0, icon);
    }
    check('C: the page raised no error', errors.length === 0, {errors});
    await tab.close();
  }

  // D. A family the Loader does not know.
  {
    localFontRequests.length = 0;
    holds.sheet = Promise.resolve();
    holds.font = Promise.resolve();
    const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
    const errors = [];
    tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
    await tab.goto(`${base}/foreign-face.html`, {waitUntil: 'domcontentloaded'});
    await smartReady(tab);
    const markedIn = await tab.waitForFunction(() => [...document.querySelectorAll('.sf-icon')].every((el) => el.classList.contains('sf-icon-loaded'))
      && Math.round(performance.now()), null, {timeout: 4000}).then((handle) => handle.jsonValue()).catch(() => null);
    const drawn = await readIcons(tab);
    evidence.foreignFace = {icons: drawn.length, markedIn, localFontRequests: localFontRequests.length};
    check('D: every icon is marked within 4 s', markedIn !== null, {drawn});
    check('D: the page holds its four icons', drawn.length === 4, {found: drawn.length});
    for (const icon of drawn) {
      check('D: every icon is set in the foreign family', icon.family === 'Acme Glyphs', icon);
      check('D: every icon is marked, seen and has a width', icon.loaded && !unseen(icon) && icon.width > 0, icon);
    }
    check('D: the page raised no error', errors.length === 0, {errors});
    await tab.close();
  }

  // E. The default family, the first icon added after the page settled.
  {
    localFontRequests.length = 0;
    const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
    const errors = [];
    tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
    await tab.goto(`${base}/late-icon.html`, {waitUntil: 'domcontentloaded'});
    await tab.waitForTimeout(1500);
    const askedBefore = localFontRequests.length;
    timeline.sheet = 0;
    timeline.font = 0;
    const markedAfter = await tab.evaluate(() => new Promise((done) => {
      const late = document.createElement('i');
      late.className = 'sf-icon';
      late.id = 'late-first';
      late.setAttribute('aria-hidden', 'true');
      late.textContent = 'star';
      const started = performance.now();
      document.getElementById('after').append(late);
      const look = () => {
        if (late.classList.contains('sf-icon-loaded')) return done(Math.round(performance.now() - started));
        if (performance.now() - started > 3000) return done(null);
        requestAnimationFrame(look);
      };
      look();
    }));
    const late = (await readIcons(tab)).find((icon) => icon.id === 'late-first');
    const fontAfterSheet = timeline.sheet && timeline.font ? Math.round(timeline.font - timeline.sheet) : null;
    evidence.lateFirstIcon = {askedBefore, fontAfterSheet, markedAfter, late};
    check('E: nothing of the icons is fetched while the page has no icon', askedBefore === 0, evidence.lateFirstIcon);
    check('E: the local font is requested within 100 ms of its sheet', fontAfterSheet !== null && fontAfterSheet <= 100,
      evidence.lateFirstIcon);
    check('E: the icon is marked within 600 ms of being added', markedAfter !== null && markedAfter <= 600, evidence.lateFirstIcon);
    check('E: the icon is seen and has a width', late && late.loaded && !unseen(late) && late.width > 0, {late});
    check('E: the page raised no error', errors.length === 0, {errors});
    await tab.close();
  }

  // F. A face of the page's own beside an icon in a family the Loader does
  // not know (acceptance 2026-12-08, round 2): the foreign icon is marked too,
  // and the local font is still not fetched.
  {
    localFontRequests.length = 0;
    const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
    const errors = [];
    tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
    await tab.goto(`${base}/mixed-face.html`, {waitUntil: 'domcontentloaded'});
    await smartReady(tab);
    const markedIn = await tab.waitForFunction(() => [...document.querySelectorAll('.sf-icon')].every((el) => el.classList.contains('sf-icon-loaded'))
      && Math.round(performance.now()), null, {timeout: 4000}).then((handle) => handle.jsonValue()).catch(() => null);
    const drawn = await readIcons(tab);
    const acme = drawn.find((icon) => icon.id === 'acme');
    evidence.mixedFace = {icons: drawn.length, markedIn, localFontRequests: localFontRequests.length, acme};
    check('F: every icon is marked within 4 s', markedIn !== null, {drawn});
    check('F: the page holds its five icons', drawn.length === 5, {found: drawn.length});
    check('F: the foreign icon is set in its family, marked, seen and has a width',
      acme && acme.family === 'Acme Glyphs' && acme.loaded && !unseen(acme) && acme.width > 0, {acme});
    check('F: the local font is not fetched', localFontRequests.length === 0, {localFontRequests});
    check('F: the page raised no error', errors.length === 0, {errors});
    await tab.close();
  }

  // G. The same page with foreign icons of the rounded and the sharp type
  // (both spellings of each class): marked like the plain one.
  {
    localFontRequests.length = 0;
    const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
    const errors = [];
    tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
    await tab.goto(`${base}/typed-face.html`, {waitUntil: 'domcontentloaded'});
    await smartReady(tab);
    const markedIn = await tab.waitForFunction(() => [...document.querySelectorAll('.sf-icon')].every((el) => el.classList.contains('sf-icon-loaded'))
      && Math.round(performance.now()), null, {timeout: 4000}).then((handle) => handle.jsonValue()).catch(() => null);
    const drawn = await readIcons(tab);
    const typed = drawn.filter((icon) => icon.id.startsWith('acme-'));
    evidence.typedFace = {icons: drawn.length, marked: drawn.filter((icon) => icon.loaded).length, markedIn,
      localFontRequests: localFontRequests.length, typed};
    check('G: every icon is marked within 4 s', markedIn !== null, {unmarked: drawn.filter((icon) => !icon.loaded)});
    check('G: the page holds its nine icons', drawn.length === 9, {found: drawn.length});
    check('G: the page holds its five foreign icons', typed.length === 5, {found: typed.length});
    for (const icon of typed) {
      check(`G: ${icon.id} is set in its family, marked, seen and has a width`,
        icon.family === 'Acme Glyphs' && icon.loaded && !unseen(icon) && icon.width > 0, icon);
    }
    check('G: the local font is not fetched', localFontRequests.length === 0, {localFontRequests});
    check('G: the page raised no error', errors.length === 0, {errors});
    await tab.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify({passed: failures.length === 0, failures, evidence}, null, 1));
process.exitCode = failures.length ? 1 : 0;
