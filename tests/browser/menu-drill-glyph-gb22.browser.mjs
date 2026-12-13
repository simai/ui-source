#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads=3]
//
// sf-menu (C436): the glyphs a later state of the menu draws are in the icon
// font when that state is first drawn (GB22 acceptance note N3, DEV
// msg-ee043f65). On a phone (390) the drawer's first drill-in drew «Назад»
// without its arrow_back glyph for about half a second: the glyph was asked
// of the icon subset only when the row appeared. The probe opens the drawer
// by a real press, goes inside a root by a real press and records from that
// frame on whether each glyph of the menu is drawn by the icon font (its
// ligature one glyph wide, not the letters of its name); likewise the pin
// button's other glyph after a press at 1440. Fresh contexts, `loads` each,
// console errors 0.
//
// The drawer's own first frame is watched too, from before the «Меню» press.
// Until 2026-12-09 the drill-in watch began 400 ms after that press, and the
// drill-in check read the drawer's root glyphs (home, shopping_cart, group,
// folder) as not drawn in its first frames on GB27 and GB28 alike, 3 of 3: the
// drawer draws them before their glyphs are in the icon subset (asked about
// 165 ms after the press, in about 350-450 ms later), and on a loaded machine
// that tail reached into the drill-in's window. That is the drawer's first
// opening, not the drill-in, so it has its own check now, and the drill-in
// watch starts once the drawer's glyphs are in.
// sf-menu 1.17.3 asks those glyphs with the first drawing (GB31 return R1),
// so the drawer check is green from then on.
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
const TREE = [
  {id: 'home', label: 'Главная', icon: 'home', href: '#home'},
  {id: 'orders', label: 'Заказы', icon: 'shopping_cart', href: '#orders', badge: '12', children: [
    {id: 'new', label: 'Новые', href: '#new'}, {id: 'paid', label: 'Оплаченные', href: '#paid'},
  ]},
  {id: 'people', label: 'Люди', icon: 'group', children: [{id: 'users', label: 'Пользователи', href: '#users'}, {id: 'roles', label: 'Роли', href: '#roles'}]},
  {id: 'files', label: 'Файлы', icon: 'folder', href: '#files'},
];
const esc = (value) => String(value).replace(/&/gu, '&amp;').replace(/'/gu, '&#39;');
const page = (q) => `<!doctype html><html lang="ru" dir="ltr" class="theme-light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script>
<style>body{margin:0}.page-row{display:flex;gap:24px;padding:24px;align-items:flex-start}.page-main{flex:1;min-inline-size:0}</style></head>
<body class="bg-surface"><div class="page-row"><div id="col"><sf-menu id="m" label="Разделы" current="users" first-level="${q.get('fl') || 'expanded'}" branches="${q.get('br') || 'flyout'}" items='${esc(JSON.stringify(TREE))}'></sf-menu></div>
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

// From now on, every frame: the glyphs drawn in the menu and its layers, each
// with whether the icon font draws it (one glyph about a line wide) or not.
const watch = (page) => page.evaluate(() => {
  window.__glyphFrames = [];
  const read = () => {
    const menu = document.getElementById('m');
    const glyphs = [];
    for (const node of menu.querySelectorAll('.sf-icon')) {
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
const frames = (page) => page.evaluate(() => window.__glyphFrames);
const settle = (page) => page.waitForFunction(() => {
  const menu = document.getElementById('m');
  return menu?.hasAttribute('data-first-level') && document.fonts.status === 'loaded' && !window.SF?.Loader?.iconSubsetPending;
}, null, {timeout: 20000}).then(() => page.waitForTimeout(800));

const browser = await chromium.launch({headless: true});
try {
  for (let load = 1; load <= LOADS; load++) {
    // The phone: the drawer, then the first drill-in.
    {
      const label = `390 drawer drill load ${load}`;
      const ctx = await browser.newContext({viewport: {width: 390, height: 844}});
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${base}/menu.html`);
      await settle(page);
      await watch(page);
      await page.locator('#m [data-sf-menu-panel-toggle]').click();
      await page.waitForFunction(() => document.querySelector('#m [data-sf-menu-drawer] [data-sf-menu-drill]')?.getClientRects().length, null, {timeout: 5000});
      await page.waitForTimeout(1600);
      const opened = (await frames(page)).filter((frame) => frame.glyphs.some((glyph) => glyph.text === 'home'));
      const openLate = opened.filter((frame) => frame.glyphs.some((glyph) => !glyph.drawn));
      check(opened.length > 0, `${label}: the drawer's rows drawn after the «Меню» press`, opened.length);
      check(openLate.length === 0, `${label}: the drawer's glyphs are drawn by the icon font from the drawer's first frame`,
        {late: openLate.length, from: openLate[0]?.t, until: openLate.at(-1)?.t, first: openLate[0]?.glyphs.filter((glyph) => !glyph.drawn)});
      // The drill-in is watched from a drawer whose glyphs are in.
      await page.waitForFunction(() => !window.SF?.Loader?.iconSubsetPending, null, {timeout: 20000});
      await page.waitForTimeout(400);
      await watch(page);
      await page.locator('#m [data-sf-menu-drawer] [data-sf-menu-drill="orders"]').click();
      await page.waitForTimeout(1600);
      const got = await frames(page);
      const withBack = got.filter((frame) => frame.glyphs.some((glyph) => glyph.text === 'arrow_back'));
      const late = withBack.filter((frame) => !frame.glyphs.find((glyph) => glyph.text === 'arrow_back').drawn);
      check(withBack.length > 0, `${label}: «Назад» drawn after the drill-in press`, got.length);
      check(late.length === 0, `${label}: arrow_back is drawn by the icon font from its first frame`, {late: late.length, first: late[0], lastLate: late.at(-1)?.t});
      const undrawn = got.flatMap((frame) => frame.glyphs.filter((glyph) => !glyph.drawn).map((glyph) => `${frame.t}:${glyph.text}`));
      check(undrawn.length === 0, `${label}: every glyph of the drawer drawn in every frame`, undrawn.slice(0, 12));
      check(!errors.length, `${label}: console clean`, errors);
      results[label] = {frames: withBack.length, late: late.length, lateUntil: late.at(-1)?.t ?? 0, drawerLate: openLate.length, drawerLateFrom: openLate[0]?.t ?? null, drawerLateUntil: openLate.at(-1)?.t ?? 0};
      await ctx.close();
    }
    // The desktop: the pin button's other glyph after a press.
    {
      const label = `1440 pin press load ${load}`;
      const ctx = await browser.newContext({viewport: {width: 1440, height: 900}});
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await page.goto(`${base}/menu.html`);
      await settle(page);
      await watch(page);
      await page.locator('#m [data-sf-menu-pin]').click();
      await page.waitForTimeout(1600);
      const got = await frames(page);
      const withOpen = got.filter((frame) => frame.glyphs.some((glyph) => glyph.text === 'left_panel_open'));
      const late = withOpen.filter((frame) => !frame.glyphs.find((glyph) => glyph.text === 'left_panel_open').drawn);
      check(withOpen.length > 0, `${label}: the rail's pin glyph drawn after the press`, got.length);
      check(late.length === 0, `${label}: left_panel_open is drawn by the icon font from its first frame`, {late: late.length, lastLate: late.at(-1)?.t});
      check(!errors.length, `${label}: console clean`, errors);
      results[label] = {frames: withOpen.length, late: late.length, lateUntil: late.at(-1)?.t ?? 0};
      await page.locator('#m [data-sf-menu-pin]').click();
      await ctx.close();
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
console.log(failures.length ? `menu-drill-glyph-gb22: ${failures.length} failure(s), ${counts.pass} pass` : `menu-drill-glyph-gb22: ok, ${counts.pass} pass`);
process.exit(failures.length ? 1 : 0);
