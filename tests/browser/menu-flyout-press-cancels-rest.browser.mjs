#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads=3]
//
// sf-menu (C436 sections 5, 7, 12), GB31 return R2: a press decides a rail
// root's flyout, and a rest still pending does not undo it. Until sf-menu
// 1.17.2 (through) the 300 ms rest that started when the mouse arrived on a root
// survived the presses: a press opened the flyout, a second press closed it,
// and at arrival + 300 ms it opened again with no input. A small move inside
// the root after a press closed it started the rest anew, with the same end.
//
// 1440, first-level rail with flyouts; LTR and RTL; light and dark; a fresh
// context per view, `loads` times; real mouse moves and presses. The flyout's
// changes and the inputs are recorded in the page (a MutationObserver and
// capture listeners, the page's clock), so a read is not late by a CDP round
// trip. Cases:
// A. arrive, press (opens), press again where the pointer rests (closes):
//    closed 450 ms after the second press. A pair whose second press came
//    200 ms or more after the arrival (the machine, not the menu) is taken
//    again, up to three times: inside the rest is where the two meet.
// B. the flyout opened by a rest; a press closes it; the pointer moves
//    inside the root (onto its icon): closed 450 ms after the move.
// C. the pointer leaves the root and comes back: the rest opens it again
//    (the press held it closed only while the pointer stayed).
// D. a flyout Escape closed while the mouse was off the menu holds nothing:
//    the mouse coming from outside the menu and resting on the root opens it.
// Console errors 0.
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
  {id: 'orders', label: 'Заказы', icon: 'shopping_cart', href: '#orders', children: [
    {id: 'new', label: 'Новые', href: '#new'}, {id: 'paid', label: 'Оплаченные', href: '#paid'},
  ]},
  {id: 'people', label: 'Люди', icon: 'group', children: [{id: 'users', label: 'Пользователи', href: '#users'}, {id: 'roles', label: 'Роли', href: '#roles'}]},
  {id: 'files', label: 'Файлы', icon: 'folder', href: '#files'},
];
const esc = (value) => String(value).replace(/&/gu, '&amp;').replace(/'/gu, '&#39;');
const page = (q) => `<!doctype html><html lang="ru" dir="${q.get('dir') || 'ltr'}" class="theme-${q.get('theme') || 'light'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script>
<style>body{margin:0}.page-row{display:flex;gap:24px;padding:24px;align-items:flex-start}.page-main{flex:1;min-inline-size:0}</style></head>
<body class="bg-surface"><div class="page-row"><div id="col"><sf-menu id="m" label="Разделы" current="home" first-level="rail" branches="flyout" items='${esc(JSON.stringify(TREE))}'></sf-menu></div>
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

const ROOT = '#m [data-sf-menu-rail-root="people"]';
// Start a record: every change of the open flyout and every pointer input, on the page's clock.
const record = (tab) => tab.evaluate(() => {
  const menu = document.getElementById('m');
  const now = () => menu.querySelector('[data-sf-menu-flyout]:not([hidden])')?.dataset.sfMenuFlyout || '';
  window.__observer?.disconnect();
  const log = window.__log = {flyout: [[performance.now(), now()]], input: []};
  window.__observer = new MutationObserver(() => { const value = now(); if (value !== log.flyout.at(-1)[1]) log.flyout.push([performance.now(), value]); });
  window.__observer.observe(menu, {subtree: true, attributes: true, childList: true, attributeFilter: ['hidden', 'data-sf-menu-flyout']});
  if (!window.__listening) {
    window.__listening = true;
    for (const name of ['pointerover', 'pointermove', 'pointerdown', 'pointerup']) {
      addEventListener(name, (event) => window.__log?.input.push([name, event.timeStamp, Boolean(event.target?.closest?.('[data-sf-menu-rail-root="people"]'))]), true);
    }
  }
});
const log = (tab) => tab.evaluate(() => window.__log);
const at = (entries, time) => entries.filter(([t]) => t <= time).at(-1)?.[1] ?? '';
// Wait in the page's clock until `ms` after the last pointer input.
const quietFor = (tab, ms) => tab.waitForFunction((ms) => {
  const last = window.__log.input.at(-1)?.[1] ?? 0;
  return performance.now() > last + ms;
}, ms, {timeout: 20000, polling: 50});
const flyoutNow = (tab) => tab.evaluate(() => document.querySelector('#m [data-sf-menu-flyout]:not([hidden])')?.dataset.sfMenuFlyout || '');
const away = async (tab, dir) => {
  await tab.mouse.move(dir === 'rtl' ? 10 : 1400, 800);
  await tab.waitForFunction(() => !document.querySelector('#m [data-sf-menu-flyout]:not([hidden])'), null, {timeout: 4000}).catch(() => {});
};

const browser = await chromium.launch({headless: true, channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch({headless: true}));
try {
  for (let load = 1; load <= LOADS; load++) {
    for (const dir of ['ltr', 'rtl']) {
      for (const theme of ['light', 'dark']) {
        const label = `1440 rail flyout ${dir} ${theme} load ${load}`;
        const ctx = await browser.newContext({viewport: {width: 1440, height: 900}, colorScheme: theme});
        const tab = await ctx.newPage();
        const errors = [];
        tab.on('pageerror', (error) => errors.push(String(error)));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        const result = results[label] = {};
        try {
          await tab.goto(`${base}/menu.html?dir=${dir}&theme=${theme}`);
          await tab.waitForFunction(() => document.getElementById('m')?.getAttribute('data-first-level') === 'rail'
            && document.querySelector('#m [data-sf-menu-rail-root="people"]')?.getClientRects().length, null, {timeout: 20000});
          await tab.waitForTimeout(400);
          const box = await tab.locator(ROOT).boundingBox();
          const icon = await tab.locator(`${ROOT} .sf-menu-element-icon`).boundingBox();
          // A point of the root outside its icon (its padding), and the icon's centre.
          const edge = {x: box.x + 3, y: box.y + box.height / 2};
          const inner = {x: icon.x + icon.width / 2, y: icon.y + icon.height / 2};

          // A. The press pair inside the rest.
          let pair = null;
          for (let attempt = 1; attempt <= 3; attempt += 1) {
            await away(tab, dir);
            await tab.waitForTimeout(400);
            await record(tab);
            await tab.locator(ROOT).click();
            await tab.waitForFunction(() => window.__log.flyout.at(-1)[1] === 'people', null, {timeout: 4000, polling: 'raf'}).catch(() => {});
            await tab.mouse.down();
            await tab.mouse.up();
            await quietFor(tab, 600);
            const got = await log(tab);
            const arrived = got.input.find(([name, , onRoot]) => name === 'pointerover' && onRoot)?.[1];
            const downs = got.input.filter(([name]) => name === 'pointerdown').map(([, t]) => t);
            const ups = got.input.filter(([name]) => name === 'pointerup').map(([, t]) => t);
            pair = {attempt, arrivedToSecond: arrived === undefined || downs[1] === undefined ? null : Math.round(downs[1] - arrived),
              afterFirst: at(got.flyout, (downs[1] ?? Infinity) - 0.01), at250: at(got.flyout, ups[1] + 250), at450: at(got.flyout, ups[1] + 450),
              flyout: got.flyout.map(([t, value]) => [Math.round(t - (arrived ?? 0)), value])};
            if (pair.arrivedToSecond !== null && pair.arrivedToSecond < 200) break;
          }
          result.pair = pair;
          check(pair.afterFirst === 'people', `${label}: A press opens`, pair);
          check(pair.at250 === "", `${label}: A second press closes (within 250 ms)`, pair);
          check(pair.at450 === '', `${label}: A a press closes inside the rest and the rest does not reopen it (450 ms after)`, pair);

          // B. Opened by a rest, closed by a press, the pointer moves inside the root.
          await away(tab, dir);
          await tab.waitForTimeout(400);
          await tab.mouse.move(edge.x, edge.y);
          await tab.waitForFunction(() => document.querySelector('#m [data-sf-menu-flyout="people"]:not([hidden])'), null, {timeout: 4000}).catch(() => {});
          const rested = await flyoutNow(tab);
          check(rested === 'people', `${label}: B a resting mouse opens the flyout`, rested);
          await record(tab);
          await tab.mouse.down();
          await tab.mouse.up();
          await tab.waitForTimeout(60);
          await tab.mouse.move(inner.x, inner.y, {steps: 2});
          await quietFor(tab, 600);
          const moved = await log(tab);
          const up = moved.input.find(([name]) => name === 'pointerup')?.[1];
          const lastMove = moved.input.filter(([name, , onRoot]) => (name === 'pointerover' || name === 'pointermove') && onRoot).at(-1)?.[1];
          const inside = moved.input.some(([name, , onRoot]) => name === 'pointerover' && onRoot);
          const b = {inside, afterPress: at(moved.flyout, up + 100), at450: at(moved.flyout, (lastMove ?? up) + 450),
            flyout: moved.flyout.map(([t, value]) => [Math.round(t - (up ?? 0)), value])};
          result.move = b;
          check(inside, `${label}: B the move inside the root reached the page as pointerover`, b);
          check(b.afterPress === '', `${label}: B a press closes the flyout a rest opened`, b);
          check(b.at450 === '', `${label}: B closed by a press, a move inside the root does not reopen it (450 ms after the move)`, b);

          // C. Leave and come back: the rest opens it again.
          await away(tab, dir);
          await tab.waitForTimeout(400);
          await tab.mouse.move(edge.x, edge.y);
          const back = await tab.waitForFunction(() => document.querySelector('#m [data-sf-menu-flyout="people"]:not([hidden])'), null, {timeout: 4000}).then(() => true).catch(() => false);
          result.back = back;
          check(back, `${label}: C after leaving the root, a rest on it opens the flyout again`, back);

          // D. Escape by the keyboard with the mouse off the menu holds nothing:
          // a mouse that then comes from outside the menu and rests on the root opens it.
          await away(tab, dir);
          await tab.mouse.move(dir === 'rtl' ? 1430 : 10, 10);
          await tab.locator(ROOT).focus();
          await tab.keyboard.press(dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
          await tab.waitForFunction(() => document.querySelector('#m [data-sf-menu-flyout="people"]:not([hidden])'), null, {timeout: 4000}).catch(() => {});
          await tab.keyboard.press('Escape');
          await tab.waitForFunction(() => !document.querySelector('#m [data-sf-menu-flyout]:not([hidden])'), null, {timeout: 4000}).catch(() => {});
          await tab.mouse.move(edge.x, edge.y, {steps: 4});
          const keyed = await tab.waitForFunction(() => document.querySelector('#m [data-sf-menu-flyout="people"]:not([hidden])'), null, {timeout: 4000}).then(() => true).catch(() => false);
          result.keyed = keyed;
          check(keyed, `${label}: D closed by Escape with the mouse away, a rest on the root opens it`, keyed);
          check(!errors.length, `${label}: console clean`, errors);
        } catch (error) {
          failures.push(`${label}: ${error.message.split('\n')[0]}`);
        }
        await ctx.close();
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
console.log(failures.length ? `menu-flyout-press-cancels-rest: ${failures.length} failure(s), ${counts.pass} pass` : `menu-flyout-press-cancels-rest: ok, ${counts.pass} pass`);
process.exit(failures.length ? 1 : 0);
