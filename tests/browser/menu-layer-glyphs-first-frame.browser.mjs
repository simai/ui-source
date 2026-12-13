#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads=3]
//
// sf-menu (C436), GB31 return R1: the rows a closed layer draws only when it
// opens have their glyphs in the icon font from the layer's first frame.
// Through sf-menu 1.17.2 the phone's drawer (390) drew its root icons (home,
// shopping_cart, group, folder) as their ligature names, 80-248 px wide, for
// 350-450 ms after its first opening: the icons were asked of the icon subset
// only once the drawer had drawn them. The same held for the icons of a rail
// flyout's rows at 1440. The menu now asks every glyph a later state may draw
// with its first drawing (laterGlyphs).
//
// Each view (390 drawer, 1440 rail flyout; LTR and RTL; light and dark) is a
// fresh context, `loads` times; the layer is opened by a real press on a page
// at rest (fonts loaded, no subset pending, every visible glyph of the menu
// drawn by the icon font), and every animation frame from
// before the press records each visible glyph of the menu and whether the
// icon font draws it (one glyph about a line wide, not the letters of its
// name). Console errors 0.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const LOADS = Number(process.argv.find((one) => one.startsWith('--loads='))?.split('=')[1] ?? 3);
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const absent = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')].filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);
const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2'};
// The rows under «Люди» carry icons the page draws nowhere else: a flyout's
// first opening draws them for the first time.
const TREE = [
  {id: 'home', label: 'Главная', icon: 'home', href: '#home'},
  {id: 'orders', label: 'Заказы', icon: 'shopping_cart', href: '#orders', badge: '12', children: [
    {id: 'new', label: 'Новые', href: '#new'}, {id: 'paid', label: 'Оплаченные', href: '#paid'},
  ]},
  {id: 'people', label: 'Люди', icon: 'group', children: [
    {id: 'users', label: 'Пользователи', icon: 'person', href: '#users'},
    {id: 'roles', label: 'Роли', icon: 'badge', href: '#roles'},
  ]},
  {id: 'files', label: 'Файлы', icon: 'folder', href: '#files'},
];
const esc = (value) => String(value).replace(/&/gu, '&amp;').replace(/'/gu, '&#39;');
const page = (q) => `<!doctype html><html lang="ru" dir="${q.get('dir') || 'ltr'}" class="theme-${q.get('theme') || 'light'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script>
<style>body{margin:0}.page-row{display:flex;gap:24px;padding:24px;align-items:flex-start}.page-main{flex:1;min-inline-size:0}</style></head>
<body class="bg-surface"><div class="page-row"><div id="col"><sf-menu id="m" label="Разделы" current="home" first-level="${q.get('fl') || 'expanded'}" branches="${q.get('br') || 'drill'}" items='${esc(JSON.stringify(TREE))}'></sf-menu></div>
<main class="page-main" id="main"><p>Страница</p></main></div></body></html>`;

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  if (path === '/menu.html') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(page(url.searchParams));
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream', 'access-control-allow-origin': '*'});
    response.end(body);
  } catch {
    response.writeHead(404); response.end();
  }
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const counts = {pass: 0};
const results = {};
const check = (ok, label, detail) => {
  if (ok) counts.pass += 1;
  else failures.push(`${label}${detail === undefined ? '' : ` ${JSON.stringify(detail).slice(0, 1200)}`}`);
};

// Every frame from now for 1500 ms: the visible glyphs of the menu and its
// layers (a lifted layer stays inside the element), each with whether the
// icon font draws it.
const watch = (target) => target.evaluate(() => {
  window.__glyphFrames = [];
  const read = () => {
    const glyphs = [];
    for (const node of document.getElementById('m').querySelectorAll('.sf-icon')) {
      if (!node.getClientRects().length) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = (node.textContent || '').trim();
      const width = range.getBoundingClientRect().width;
      const size = parseFloat(getComputedStyle(node).fontSize) || 16;
      glyphs.push({text, drawn: width > 0 && width <= size * 1.6, width: Math.round(width)});
    }
    return glyphs;
  };
  const start = performance.now();
  const tick = () => {
    window.__glyphFrames.push({t: Math.round(performance.now() - start), glyphs: read()});
    if (performance.now() - start < 1500) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
// The page at rest before the press: the menu drawn, no subset pending, and
// every visible glyph of the menu drawn by the icon font. document.fonts.status
// and iconSubsetPending alone turn ready before the subset face is even added
// (desk return R1-P, 2026-12-10: under load 30-75 the press came at ~1150 ms,
// the faces loaded at 1180-1430 ms, and the page's own glyphs -- menu, home,
// left_panel_open -- were undrawn in the «late» frames). A page whose own
// glyphs are not drawn in 20 s fails loudly instead of being measured.
const settle = async (target, label) => {
  await target.waitForFunction(() => {
    const menu = document.getElementById('m');
    return menu?.hasAttribute('data-first-level') && document.fonts.status === 'loaded' && !window.SF?.Loader?.iconSubsetPending;
  }, null, {timeout: 20000});
  const drawn = await target.waitForFunction(() => {
    const glyphs = [...document.getElementById('m').querySelectorAll('.sf-icon')].filter((node) => node.getClientRects().length);
    if (!glyphs.length) return false;
    return glyphs.every((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const width = range.getBoundingClientRect().width;
      const size = parseFloat(getComputedStyle(node).fontSize) || 16;
      return width > 0 && width <= size * 1.6;
    });
  }, null, {timeout: 20000, polling: 'raf'}).then(() => true).catch(() => false);
  if (!drawn) throw new Error(`${label}: settle: the menu's own glyphs were not drawn by the icon font within 20 s; nothing measured`);
  await target.waitForTimeout(400);
};

const VIEWS = [
  // The phone's drawer: the «Меню» press opens it; its first frame holds the root rows.
  {name: 'drawer', width: 390, height: 844, query: 'fl=expanded&br=drill', press: '#m [data-sf-menu-panel-toggle]',
    shown: '#m [data-sf-menu-drawer] [data-sf-menu-drill]', marks: ['home', 'shopping_cart', 'group', 'folder']},
  // The desktop rail: a press on «Люди» opens its flyout; its rows' icons are new to the page.
  {name: 'flyout', width: 1440, height: 900, query: 'fl=rail&br=flyout', press: '#m [data-sf-menu-rail-root="people"]',
    shown: '#m [data-sf-menu-flyout="people"]:not([hidden]) .sf-menu-element-icon', marks: ['person', 'badge']},
];

const browser = await chromium.launch({headless: true, channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch({headless: true}));
try {
  for (let load = 1; load <= LOADS; load++) {
    for (const view of VIEWS) {
      for (const dir of ['ltr', 'rtl']) {
        for (const theme of ['light', 'dark']) {
          const label = `${view.width} ${view.name} ${dir} ${theme} load ${load}`;
          const ctx = await browser.newContext({viewport: {width: view.width, height: view.height}, colorScheme: theme});
          const tab = await ctx.newPage();
          const errors = [];
          tab.on('pageerror', (error) => errors.push(String(error)));
          tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          try {
            await tab.goto(`${base}/menu.html?${view.query}&dir=${dir}&theme=${theme}`);
            await settle(tab, label);
            await watch(tab);
            await tab.locator(view.press).click();
            await tab.waitForFunction((one) => document.querySelector(one)?.getClientRects().length, view.shown, {timeout: 5000});
            await tab.waitForFunction(() => window.__glyphFrames.at(-1)?.t >= 1400, null, {timeout: 20000});
            const got = await tab.evaluate(() => window.__glyphFrames);
            const opened = got.filter((frame) => view.marks.every((mark) => frame.glyphs.some((glyph) => glyph.text === mark)));
            const late = opened.filter((frame) => frame.glyphs.some((glyph) => !glyph.drawn));
            check(opened.length > 0, `${label}: the layer's rows drawn after the press`, opened.length);
            check(late.length === 0, `${label}: the layer's glyphs are drawn by the icon font from its first frame`,
              {late: late.length, from: late[0]?.t, until: late.at(-1)?.t, first: late[0]?.glyphs.filter((glyph) => !glyph.drawn)});
            check(!errors.length, `${label}: console clean`, errors);
            results[label] = {frames: opened.length, late: late.length, lateFrom: late[0]?.t ?? null, lateUntil: late.at(-1)?.t ?? 0};
          } catch (error) {
            failures.push(`${label}: ${error.message.split('\n')[0]}`);
          }
          await ctx.close();
        }
      }
    }
  }
} catch (error) {
  failures.push(`crash: ${error.stack || error.message}`);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(results));
for (const failure of failures.slice(0, 60)) console.log(`FAIL ${failure}`);
console.log(failures.length ? `menu-layer-glyphs-first-frame: ${failures.length} failure(s), ${counts.pass} pass` : `menu-layer-glyphs-first-frame: ok, ${counts.pass} pass`);
process.exit(failures.length ? 1 : 0);
