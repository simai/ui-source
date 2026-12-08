#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [screenshot folder]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// sf-language 1.10.0, the one SIMAI language switcher (localization standard
// §6; ui-control control/studies/2026-12-04-language-switcher, variant 2), on
// the built bytes with the real Loader, by real clicks and keys. A small site
// serves one page under every language of the registry
// (/<slug>/framework/button/), each with its own lang and dir; the header's
// tools hold <sf-language published="…" href="/{slug}/{path}">.
//
// Read at 1440, 768 and 390, light and dark, three loads each:
// - the trigger is C142's («文A RU ▾», named «Язык: Русский»);
// - the rows are links in the registry's order under the registry's names:
//   a[href][hreflang][lang] role menuitem, href this page in that language
//   with the path, the query and the hash, aria-current="page" on the
//   current one alone, no radio row;
// - a click on a row goes there (Arabic: dir rtl, the trigger and the menu
//   mirrored; back to English: ltr); Enter on the trigger opens, the arrows
//   walk, Enter on a row goes, Space on a row goes the same (1.29.1; the
//   page does not scroll under the menu), Escape closes and returns the focus;
// - a cancelled change goes nowhere; the current row goes nowhere; a row
//   opened in a new tab leaves this page and sends no change; a moved hash
//   is in the rows the next time the menu opens;
// - eleven languages: the menu with search, on a phone the sheet at the
//   bottom (C142 (5)), its rows links too;
// - the older writing languages="…" href="/{code}/" gives link rows as well.
// No sideways scroll, no console or page errors.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync} from 'node:fs';
import {extname, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = process.argv[2];
const shots = process.argv[3] || '';
if (shots) mkdirSync(shots, {recursive: true});
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};

// The registry as the standard's table has it (C278: eleven, Arabic the
// eleventh), written here on purpose: the probe does not read the source it
// checks.
const REGISTRY = [
  ['en', 'en', 'English', 'ltr'], ['ru', 'ru', 'Русский', 'ltr'], ['zh-Hans', 'zh-hans', '简体中文', 'ltr'], ['es', 'es', 'Español', 'ltr'],
  ['pt-BR', 'pt-br', 'Português (Brasil)', 'ltr'], ['de', 'de', 'Deutsch', 'ltr'], ['fr', 'fr', 'Français', 'ltr'], ['it', 'it', 'Italiano', 'ltr'],
  ['ja', 'ja', '日本語', 'ltr'], ['ko', 'ko', '한국어', 'ltr'], ['ar', 'ar', 'العربية', 'rtl'],
].map(([locale, slug, name, dir]) => ({locale, slug, name, dir}));
const THREE = ['en', 'ru', 'ar'];
const REST = 'framework/button/';
const QUERY = '?tab=api';
const HASH = '#props';

// The page of one language. n=3 publishes en ru ar, written out of order (the
// registry orders them); n=11 the whole registry; old=1 is the older writing.
const shell = (record, query) => {
  const theme = query.get('theme') === 'dark' ? 'dark' : 'light';
  const published = query.get('n') === '11' ? REGISTRY.map((one) => one.slug).reverse().join(' ') : 'ar ru en';
  const picker = query.get('old') === '1'
    ? `<sf-language id="picker" slot="tools" languages="en ru ar" href="/{code}/" size="1/2"></sf-language>`
    : `<sf-language id="picker" slot="tools" published="${published}" href="/{slug}/{path}" size="1/2"></sf-language>`;
  return `<!doctype html><html lang="${record.locale}" dir="${record.dir}" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${record.name}</title>
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.__changes=[];document.addEventListener('change',(event)=>{if(event.target.id!=='picker')return;window.__changes.push(event.detail.value);if(window.__cancel)event.preventDefault();});</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>body{margin:0;background:var(--sf-surface);color:var(--sf-on-surface);font-family:var(--sf-font-family, system-ui)}main{padding:16px;min-block-size:1400px}</style></head>
<body><sf-header-site>
  <a slot="brand" href="/${record.slug}/">SIMAI</a>
  <nav aria-label="Sections"><a href="/${record.slug}/framework/">Framework</a><a href="/${record.slug}/docara/">Docara</a></nav>
  ${picker}
  <sf-segmented id="theme" slot="tools" appearance="segmented" theme-switch size="1/2"></sf-segmented>
</sf-header-site>
<main><h1 id="title">${record.name}</h1><p id="props">Button</p><p id="events">Events</p></main></body></html>`;
};

const served = [];
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  if (match) {
    const file = parts[match[1]] ? join(parts[match[1]], match[2]) : '';
    if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
    const type = types[extname(file)] ?? 'application/octet-stream';
    response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type});
    return response.end(readFileSync(file));
  }
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  const record = REGISTRY.find((one) => one.slug === path.split('/')[1]);
  if (!record) { response.writeHead(404); return response.end(); }
  served.push(path);
  response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
  return response.end(shell(record, url.searchParams));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
const ok = (name, pass, detail = '') => { results.push({name, pass: Boolean(pass), detail}); };
const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance;
// Headless always. PROBE_CHANNEL=chrome runs the installed Chrome (headless,
// its scroll bars drawn) instead of the bundled headless shell.
const browser = await chromium.launch(process.env.PROBE_CHANNEL ? {channel: process.env.PROBE_CHANNEL, headless: true, ignoreDefaultArgs: ['--hide-scrollbars']} : {});

const ROWS = '#picker sf-menu-context .sf-context-menu-item';
const TRIGGER = '#picker sf-button button';

async function settle(tab) {
  await tab.waitForFunction(() => customElements.get('sf-language') && document.querySelector('#picker')?.hasAttribute('data-look'), null, {timeout: 30000});
  await tab.waitForFunction(() => document.querySelector('#picker sf-button button, #picker sf-segmented button'), null, {timeout: 15000}).catch(() => null);
  await tab.waitForLoadState('networkidle', {timeout: 15000}).catch(() => null);
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(400);
}

// A collapsed bar (a phone) holds the language in its side panel (C161 (8)):
// the panel is opened before the trigger is pressed.
async function reach(tab) {
  const collapsed = await tab.evaluate(() => {
    const button = document.querySelector('.sf-site-header-menu-button button');
    const trigger = document.querySelector('#picker sf-button button');
    return Boolean(button && button.getBoundingClientRect().width > 0 && !(trigger && trigger.getBoundingClientRect().width > 0));
  });
  if (collapsed) {
    await press(tab, '.sf-site-header-menu-button button');
    await tab.waitForFunction(() => document.querySelector('#picker sf-button button')?.getBoundingClientRect().width > 0, null, {timeout: 10000}).catch(() => null);
    await tab.waitForTimeout(400);
  }
  return collapsed;
}

// A real press. A control that is not drawn (a build without this version)
// fails the checks that follow instead of stopping the probe.
const press = (tab, selector, options = {}) => tab.click(selector, {timeout: 4000, ...options}).then(() => true, () => false);

const menuOpen = (tab) => tab.evaluate(() => Boolean(document.querySelector('#picker sf-menu-context .sf-context-menu')?.matches(':popover-open')));

async function openMenu(tab) {
  await reach(tab);
  if (!(await menuOpen(tab))) await press(tab, TRIGGER);
  await tab.waitForFunction(() => document.querySelector('#picker sf-menu-context .sf-context-menu')?.matches(':popover-open'), null, {timeout: 6000}).catch(() => null);
  await tab.waitForTimeout(450);
}

// What the menu holds, as a person and a reader of the markup meet it.
const readRows = (tab) => tab.evaluate((selector) => {
  const r = (el) => el.getBoundingClientRect();
  const rows = [...document.querySelectorAll(selector)];
  const surface = document.querySelector('#picker sf-menu-context .sf-context-menu');
  const field = document.querySelector('#picker .sf-context-menu-search-input');
  return {
    rows: rows.map((row) => ({
      tag: row.localName, role: row.getAttribute('role'), href: row.getAttribute('href'), hreflang: row.getAttribute('hreflang'), lang: row.getAttribute('lang'),
      current: row.getAttribute('aria-current'), checked: row.getAttribute('aria-checked'),
      label: row.querySelector('.sf-context-menu-item-label')?.textContent.trim() ?? '',
      labelStart: (() => { const label = row.querySelector('.sf-context-menu-item-label'); if (!label) return null; const range = document.createRange(); range.selectNodeContents(label); const box = range.getBoundingClientRect(); return {left: box.left - r(row).left, right: r(row).right - box.right}; })(),
      fill: getComputedStyle(row).backgroundColor, h: Math.round(r(row).height * 10) / 10,
    })),
    panel: surface ? {left: r(surface).left, right: r(surface).right, top: r(surface).top, bottom: r(surface).bottom, width: r(surface).width} : null,
    sheet: Boolean(surface?.hasAttribute('data-sf-sheet')), search: Boolean(field), focusOnField: Boolean(field) && document.activeElement === field,
    focus: document.activeElement?.getAttribute?.('hreflang') ?? document.activeElement?.localName ?? '',
    overflow: document.documentElement.scrollWidth > innerWidth, innerHeight, innerWidth,
  };
}, ROWS);

const readTrigger = (tab) => tab.evaluate(() => {
  const r = (el) => el?.getBoundingClientRect();
  const host = document.querySelector('#picker sf-button');
  const button = host?.querySelector('button');
  const icons = [...(button?.querySelectorAll('sf-icon') ?? [])].map((icon) => icon.getAttribute('icon') || icon.textContent.trim());
  const glyph = button?.querySelector('sf-icon');
  const code = [...document.querySelectorAll('#picker .sf-language-code > span')].find((one) => getComputedStyle(one).visibility === 'visible');
  const glyphBox = glyph ? (glyph.firstElementChild ? r(glyph.firstElementChild) : r(glyph)) : null;
  return {
    look: document.querySelector('#picker')?.getAttribute('data-look') ?? null,
    name: button?.getAttribute('aria-label') ?? '', popup: button?.getAttribute('aria-haspopup') ?? '', expanded: button?.getAttribute('aria-expanded') ?? '',
    icons, code: code?.textContent.trim() ?? '', value: document.querySelector('#picker')?.value ?? '',
    glyphBeforeCode: glyphBox && code ? glyphBox.left < r(code).left : null,
    lang: document.documentElement.lang, dir: document.documentElement.dir, direction: getComputedStyle(document.documentElement).direction,
    overflow: document.documentElement.scrollWidth > innerWidth,
  };
});

const address = (tab) => { const url = new URL(tab.url()); return `${url.pathname}${url.search}${url.hash}`; };
const want = (slug, query, hash = HASH) => `/${slug}/${REST}${query}${hash}`;

async function start({width, theme, n = 3, old = false, slug = 'ru'}) {
  const query = `${QUERY}&n=${n}&theme=${theme}${old ? '&old=1' : ''}`;
  const context = await browser.newContext({viewport: {width, height: 760}, locale: 'ru-RU', colorScheme: theme, reducedMotion: 'reduce'});
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text()}`); });
  tab.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${new URL(r.url()).pathname}`); });
  await tab.goto(`${base}${want(slug, query)}`);
  await settle(tab);
  return {tab, context, errors, query};
}

const linksOf = (m) => m.rows.filter((row) => row.tag === 'a' && row.role === 'menuitem');

for (const theme of ['light', 'dark']) {
  for (const width of [1440, 768, 390]) {
    // ------------------------------------------------ three languages, the menu
    {
      const label = `three ${width} ${theme}`;
      const {tab, context, errors, query} = await start({width, theme});

      // Three loads: the same trigger and the same rows each time.
      const loads = [];
      for (let load = 1; load <= 3; load += 1) {
        if (load > 1) { await tab.reload(); await settle(tab); }
        await reach(tab);
        const t = await readTrigger(tab);
        await openMenu(tab);
        const m = await readRows(tab);
        loads.push({t, m});
        await tab.keyboard.press('Escape');
        await tab.waitForTimeout(250);
      }
      const {t, m} = loads[0];
      ok(`${label}: the trigger is C142's: translate glyph, the code RU, expand_more, named «Язык: Русский», a menu button`,
        t.look === 'menu' && t.icons.join() === 'translate,expand_more' && t.code === 'RU' && t.name === 'Язык: Русский' && t.popup === 'menu' && t.glyphBeforeCode === true, JSON.stringify(t));
      const links = linksOf(m);
      ok(`${label}: every row is a link: three anchors of role menuitem, no radio row`, m.rows.length === 3 && links.length === 3 && m.rows.every((row) => row.checked === null), JSON.stringify(m.rows.map((row) => [row.tag, row.role, row.checked])));
      ok(`${label}: the rows are the registry's: its order (en ru ar, written «ar ru en») and its names`, m.rows.map((row) => row.label).join('|') === 'English|Русский|العربية', m.rows.map((row) => row.label).join('|'));
      ok(`${label}: each href is this page in that language: the segment swapped, path, query and hash kept`, links.map((row) => row.href).join(' ') === THREE.map((slug) => want(slug, query)).join(' '), links.map((row) => row.href).join(' '));
      ok(`${label}: each link says hreflang and lang, the language it leads to`, links.map((row) => `${row.hreflang}:${row.lang}`).join(' ') === 'en:en ru:ru ar:ar', links.map((row) => `${row.hreflang}:${row.lang}`).join(' '));
      ok(`${label}: aria-current="page" is on the current language alone`, m.rows.map((row) => row.current).join() === ',page,', m.rows.map((row) => row.current).join());
      ok(`${label}: the current row keeps the chosen row's fill, the others have none`, m.rows[1]?.fill !== m.rows[0]?.fill && m.rows[0]?.fill === m.rows[2]?.fill, JSON.stringify(m.rows.map((row) => row.fill)));
      ok(`${label}: the menu is a popup by its trigger, inside the window, no sideways scroll`, !m.sheet && !m.search && m.panel && m.panel.left >= -0.5 && m.panel.right <= width + 0.5 && !m.overflow, JSON.stringify(m.panel));
      ok(`${label}: three loads draw the same trigger and the same rows`, loads.every((one) => JSON.stringify(one.m.rows.map((row) => [row.href, row.hreflang, row.current])) === JSON.stringify(m.rows.map((row) => [row.href, row.hreflang, row.current])) && one.t.code === 'RU'), JSON.stringify(loads.map((one) => [one.t.code, one.m.rows.length])));

      // Escape closed it and the focus is back on the trigger.
      const afterEscape = await tab.evaluate(() => ({open: Boolean(document.querySelector('#picker sf-menu-context .sf-context-menu')?.matches(':popover-open')), onTrigger: document.activeElement === document.querySelector('#picker sf-button button')}));
      ok(`${label}: Escape closes the menu and returns the focus to the trigger`, !afterEscape.open && afterEscape.onTrigger, JSON.stringify(afterEscape));

      // The current language's row goes nowhere.
      const before = served.length;
      await openMenu(tab);
      await press(tab, `${ROWS}[hreflang="ru"]`);
      await tab.waitForTimeout(500);
      ok(`${label}: a press on the current language goes nowhere and sends no change`, served.length === before && address(tab) === want('ru', query) && (await tab.evaluate(() => window.__changes.length)) === 0, `${address(tab)} served ${served.length - before}`);

      // A cancelled change goes nowhere.
      await tab.evaluate(() => { window.__cancel = true; });
      await openMenu(tab);
      await press(tab, `${ROWS}[hreflang="en"]`);
      await tab.waitForTimeout(500);
      const cancelled = await tab.evaluate(() => ({changes: window.__changes.join(), value: document.querySelector('#picker').value}));
      ok(`${label}: a cancelled change goes nowhere: the address and the value stay`, served.length === before && address(tab) === want('ru', query) && cancelled.changes === 'en' && cancelled.value === 'ru', `${address(tab)} ${JSON.stringify(cancelled)}`);
      await tab.evaluate(() => { window.__cancel = false; window.__changes.length = 0; });
      if (await menuOpen(tab)) { await tab.keyboard.press('Escape'); await tab.waitForTimeout(250); }

      // A row opened in a new tab leaves this page as it is.
      await openMenu(tab);
      const [aside] = await Promise.all([
        context.waitForEvent('page', {timeout: 6000}).catch(() => null),
        press(tab, `${ROWS}[hreflang="en"]`, {modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control']}),
      ]);
      if (aside) await aside.waitForLoadState('domcontentloaded').catch(() => null);
      await tab.waitForTimeout(400);
      const stayed = await tab.evaluate(() => ({changes: window.__changes.length, value: document.querySelector('#picker').value, lang: document.documentElement.lang}));
      ok(`${label}: a row opened in a new tab opens the English page there; this page stays Russian, sends no change and keeps its menu open`,
        Boolean(aside) && address(aside) === want('en', query) && address(tab) === want('ru', query) && stayed.changes === 0 && stayed.value === 'ru' && stayed.lang === 'ru' && (await menuOpen(tab)), `${aside ? address(aside) : 'no tab'} ${address(tab)} ${JSON.stringify(stayed)}`);
      if (aside) await aside.close();
      if (await menuOpen(tab)) { await tab.keyboard.press('Escape'); await tab.waitForTimeout(250); }

      // The hash moved while the page stayed: the rows follow at the next opening.
      await tab.evaluate(() => { location.hash = '#events'; });
      await tab.waitForTimeout(200);
      await openMenu(tab);
      const moved = await readRows(tab);
      ok(`${label}: a moved hash is in the rows the next time the menu opens`, linksOf(moved).map((row) => row.href).join(' ') === THREE.map((slug) => want(slug, query, '#events')).join(' '), linksOf(moved).map((row) => row.href).join(' '));
      await tab.keyboard.press('Escape');
      await tab.evaluate(() => { location.hash = '#props'; });
      await tab.waitForTimeout(250);

      // A real click on Arabic: the Arabic page, written right to left.
      await openMenu(tab);
      if (shots) await tab.screenshot({path: join(shots, `s6-three-ru-${width}-${theme}.png`)});
      await Promise.all([tab.waitForURL((url) => url.pathname.startsWith('/ar/'), {timeout: 8000}).catch(() => null), press(tab, `${ROWS}[hreflang="ar"]`)]);
      await settle(tab);
      await reach(tab);
      const ar = await readTrigger(tab);
      ok(`${label}: a click on العربية goes to the Arabic page with the path, the query and the hash`, address(tab) === want('ar', query), address(tab));
      ok(`${label}: the Arabic page is rtl; the trigger shows AR, named in Arabic, mirrored (the glyph after the code on screen)`,
        ar.lang === 'ar' && ar.dir === 'rtl' && ar.direction === 'rtl' && ar.code === 'AR' && ar.value === 'ar' && /العربية/u.test(ar.name) && ar.glyphBeforeCode === false && !ar.overflow, JSON.stringify(ar));
      await openMenu(tab);
      const arRows = await readRows(tab);
      if (shots) await tab.screenshot({path: join(shots, `s6-three-ar-${width}-${theme}.png`)});
      ok(`${label}: on the Arabic page the rows are the same links, aria-current on العربية`,
        linksOf(arRows).map((row) => row.href).join(' ') === THREE.map((slug) => want(slug, query)).join(' ') && arRows.rows.map((row) => row.current).join() === ',,page', JSON.stringify(arRows.rows.map((row) => [row.href, row.current])));
      ok(`${label}: rtl: the rows' words start at the right edge, the menu stays in the window, no sideways scroll`,
        arRows.rows.every((row) => row.labelStart && row.labelStart.right < row.labelStart.left) && arRows.panel && arRows.panel.left >= -0.5 && arRows.panel.right <= width + 0.5 && !arRows.overflow, JSON.stringify({rows: arRows.rows.map((row) => row.labelStart), panel: arRows.panel}));

      // And back to English: ltr again.
      await Promise.all([tab.waitForURL((url) => url.pathname.startsWith('/en/'), {timeout: 8000}).catch(() => null), press(tab, `${ROWS}[hreflang="en"]`)]);
      await settle(tab);
      await reach(tab);
      const en = await readTrigger(tab);
      ok(`${label}: from Arabic a click on English goes to the English page, ltr, the trigger EN`, address(tab) === want('en', query) && en.lang === 'en' && en.dir === 'ltr' && en.code === 'EN' && en.glyphBeforeCode === true, `${address(tab)} ${JSON.stringify(en)}`);

      // The keyboard, where the trigger is in the bar (a collapsed bar's panel has its own keys).
      await tab.focus(TRIGGER, {timeout: 4000}).catch(() => null);
      await tab.keyboard.press('Enter');
      await tab.waitForFunction(() => document.querySelector('#picker sf-menu-context .sf-context-menu')?.matches(':popover-open'), null, {timeout: 10000}).catch(() => null);
      await tab.waitForTimeout(450);
      const opened = await readRows(tab);
      ok(`${label}: Enter on the trigger opens the menu, the focus on the current language's link`, opened.rows.length === 3 && opened.focus === 'en', JSON.stringify({rows: opened.rows.length, focus: opened.focus}));
      await tab.keyboard.press('ArrowDown');
      const second = await tab.evaluate(() => document.activeElement?.getAttribute?.('hreflang'));
      await tab.keyboard.press('ArrowDown');
      const third = await tab.evaluate(() => document.activeElement?.getAttribute?.('hreflang'));
      ok(`${label}: the arrows walk the links in order`, second === 'ru' && third === 'ar', `${second} ${third}`);
      await Promise.all([tab.waitForURL((url) => url.pathname.startsWith('/ar/'), {timeout: 8000}).catch(() => null), tab.keyboard.press('Enter')]);
      await settle(tab);
      const byKey = await readTrigger(tab);
      ok(`${label}: Enter on a link goes to that language (Arabic, rtl)`, address(tab) === want('ar', query) && byKey.dir === 'rtl' && byKey.code === 'AR', `${address(tab)} ${JSON.stringify(byKey)}`);

      // Space is the same press as Enter on a link row (acceptance return R2,
      // sf-menu-context 1.29.1): a menuitem answers both.
      await reach(tab);
      await tab.focus(TRIGGER, {timeout: 4000}).catch(() => null);
      await tab.keyboard.press('Enter');
      await tab.waitForFunction(() => document.querySelector('#picker sf-menu-context .sf-context-menu')?.matches(':popover-open'), null, {timeout: 10000}).catch(() => null);
      await tab.waitForTimeout(450);
      await tab.keyboard.press('Home');
      // First with the change cancelled: the page stays, so what Space does
      // to the page itself can be read -- it must not scroll it.
      const spaceHeld = await tab.evaluate(() => { window.__cancel = true; window.__changes.length = 0; return {scroll: window.scrollY, room: document.documentElement.scrollHeight - window.innerHeight}; });
      const spaceServed = served.length;
      await tab.keyboard.press('Space');
      await tab.waitForTimeout(500);
      const spaceStayed = await tab.evaluate(() => ({scroll: window.scrollY, changes: window.__changes.join()}));
      ok(`${label}: Space on a link sends the cancellable change; cancelled, the page stays and does not scroll`, spaceStayed.changes === 'en' && served.length === spaceServed && address(tab) === want('ar', query) && spaceHeld.room > 0 && spaceStayed.scroll === spaceHeld.scroll, `${JSON.stringify(spaceHeld)} ${JSON.stringify(spaceStayed)} ${address(tab)} served ${served.length - spaceServed}`);
      await tab.evaluate(() => { window.__cancel = false; window.__changes.length = 0; });
      if (await menuOpen(tab)) { await tab.keyboard.press('Escape'); await tab.waitForTimeout(250); }
      // A collapsed bar's panel may have closed with the menu: open it again.
      await reach(tab);
      await tab.focus(TRIGGER, {timeout: 4000}).catch(() => null);
      await tab.keyboard.press('Enter');
      await tab.waitForFunction(() => document.querySelector('#picker sf-menu-context .sf-context-menu')?.matches(':popover-open'), null, {timeout: 10000}).catch(() => null);
      await tab.waitForTimeout(450);
      await tab.keyboard.press('Home');
      const onFirst = await tab.evaluate(() => ({lang: document.activeElement?.getAttribute?.('hreflang'), tag: document.activeElement?.localName}));
      const servedBefore = served.length;
      await Promise.all([tab.waitForURL((url) => url.pathname.startsWith('/en/'), {timeout: 8000}).catch(() => null), tab.keyboard.press('Space')]);
      await settle(tab);
      const bySpace = await readTrigger(tab);
      ok(`${label}: Space on a link goes to that language as Enter does (English, ltr), one navigation`, onFirst.tag === 'a' && onFirst.lang === 'en' && address(tab) === want('en', query) && bySpace.dir === 'ltr' && bySpace.code === 'EN' && served.length === servedBefore + 1, `${JSON.stringify(onFirst)} ${address(tab)} served ${served.length - servedBefore} ${JSON.stringify(bySpace)}`);

      ok(`${label}: no console or page errors`, !errors.length, errors.join(' | '));
      await context.close();
    }

    // ------------------------------------------- eleven languages, the search
    {
      const label = `eleven ${width} ${theme}`;
      const {tab, context, errors, query} = await start({width, theme, n: 11, slug: 'ar'});
      const t = await (async () => { await reach(tab); return readTrigger(tab); })();
      ok(`${label}: the Arabic page: rtl, the search look, the trigger AR`, t.look === 'search' && t.dir === 'rtl' && t.code === 'AR' && !t.overflow, JSON.stringify(t));
      await openMenu(tab);
      const m = await readRows(tab);
      if (shots) await tab.screenshot({path: join(shots, `s6-eleven-ar-${width}-${theme}.png`)});
      const links = linksOf(m);
      ok(`${label}: eleven link rows in the registry's order, Arabic the eleventh and current`,
        links.length === 11 && m.rows.length === 11 && links.map((row) => row.hreflang).join(' ') === REGISTRY.map((one) => one.locale).join(' ') && m.rows.map((row) => row.current).filter(Boolean).length === 1 && m.rows[10].current === 'page', JSON.stringify(m.rows.map((row) => [row.hreflang, row.current])));
      ok(`${label}: the names are the registry's and the hrefs its slugs (zh-hans, pt-br) with the path, query and hash`,
        m.rows.map((row) => row.label).join('|') === REGISTRY.map((one) => one.name).join('|') && links.map((row) => row.href).join(' ') === REGISTRY.map((one) => want(one.slug, query)).join(' '), `${m.rows.map((row) => row.label).join('|')} ${links.map((row) => row.href).join(' ')}`);
      if (width < 600) {
        ok(`${label}: on a phone the menu is the sheet at the bottom, the screen's width, its search on top without the focus (C142 (5))`,
          m.sheet && m.search && !m.focusOnField && m.panel && near(m.panel.width, width) && near(m.panel.bottom, m.innerHeight), JSON.stringify({sheet: m.sheet, panel: m.panel, focusOnField: m.focusOnField}));
        ok(`${label}: the sheet's rows are one height and the page does not scroll sideways`, new Set(m.rows.map((row) => row.h)).size === 1 && !m.overflow, JSON.stringify(m.rows.map((row) => row.h)));
      } else {
        ok(`${label}: the menu with search is a popup in the window, the field focused`, !m.sheet && m.search && m.focusOnField && m.panel && m.panel.left >= -0.5 && m.panel.right <= width + 0.5 && !m.overflow, JSON.stringify({panel: m.panel, focusOnField: m.focusOnField}));
      }
      // The search narrows the links; a real click on the one found goes there.
      await press(tab, '#picker .sf-context-menu-search-input');
      await tab.keyboard.type('Deu');
      await tab.waitForTimeout(350);
      const found = await readRows(tab);
      ok(`${label}: «Deu» finds Deutsch alone, still a link`, found.rows.length === 1 && found.rows[0].tag === 'a' && found.rows[0].hreflang === 'de' && found.rows[0].href === want('de', query), JSON.stringify(found.rows.map((row) => [row.tag, row.hreflang, row.href])));
      await Promise.all([tab.waitForURL((url) => url.pathname.startsWith('/de/'), {timeout: 8000}).catch(() => null), press(tab, `${ROWS}[hreflang="de"]`)]);
      await settle(tab);
      await reach(tab);
      const de = await readTrigger(tab);
      ok(`${label}: a click on Deutsch goes from the Arabic page to the German one: ltr, the trigger DE`, address(tab) === want('de', query) && de.lang === 'de' && de.dir === 'ltr' && de.code === 'DE', `${address(tab)} ${JSON.stringify(de)}`);
      // Escape on the opened list.
      await openMenu(tab);
      await tab.keyboard.press('Escape');
      await tab.waitForTimeout(300);
      ok(`${label}: Escape closes the list`, !(await menuOpen(tab)), '');
      ok(`${label}: no console or page errors`, !errors.length, errors.join(' | '));
      await context.close();
    }
  }

  // ------------------------------------------------- the older writing, once
  {
    const label = `languages + /{code}/ 1440 ${theme}`;
    const {tab, context, errors} = await start({width: 1440, theme, old: true});
    await openMenu(tab);
    const m = await readRows(tab);
    const links = linksOf(m);
    ok(`${label}: languages="en ru ar" href="/{code}/" draws link rows too: /en/ /ru/ /ar/, hreflang, aria-current on ru`,
      links.length === 3 && links.map((row) => `${row.href} ${row.hreflang} ${row.current}`).join('|') === '/en/ en null|/ru/ ru page|/ar/ ar null', JSON.stringify(m.rows.map((row) => [row.tag, row.href, row.hreflang, row.current])));
    ok(`${label}: no console or page errors`, !errors.length, errors.join(' | '));
    await context.close();
  }
}

await browser.close();
server.close();
for (const one of results) console.log(`${one.pass ? 'PASS' : 'FAIL'} ${one.name}${one.pass ? '' : `  ${one.detail}`}`);
console.log(`${results.filter((one) => one.pass).length}/${results.length} passed`);
if (results.some((one) => !one.pass)) process.exitCode = 1;
