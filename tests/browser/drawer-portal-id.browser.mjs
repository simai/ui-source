#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engine chromium|webkit|firefox]
//        [--channel chrome] [--loads 3] [--quick] [--shots <dir>] [--json <file>]
//
// sf-drawer 1.22.8 on the built bytes: two drawers never draw in one portal
// (Larena: a panel taken out of the page and put back kept its drawer-id, which
// another panel had taken, and did not appear above it).
//
//   return   A leaves, B comes and opens, A is put back and opened above B
//   copy     the same with a copy of A's markup, its generated id included
//   before   B is inserted before a connected A
//   shadow   two drawers in two shadow roots
//   kept     ids the page wrote, and the path ids of a page without a
//            collision (sf-drawer-1, -2, -3), stay, also after a round trip
//
// 390, 768 and 1440, light and dark, ltr and rtl, three loads; real presses.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback = '') => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const engine = option('engine', 'chromium');
const loads = Number(option('loads', '3'));
const shots = option('shots');
const quick = process.argv.includes('--quick');
if (shots) mkdirSync(shots, {recursive: true});

const local = (path) => {
  const [part, ...rest] = path.split('/');
  return part === 'rule' ? join(out, 'core', 'rule', ...rest) : join(out, part, part, ...rest);
};
if (!existsSync(local('smart/drawer/js/drawer.js'))) throw new Error(`sf-drawer is not built under ${out}`);

const page = (theme, dir) => `<!doctype html><html lang="en" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;min-block-size:100vh"><div id="place"></div><p><button id="go" type="button" style="min-block-size:44px">Open B</button></p>
<sf-drawer data-boot heading="Boot"></sf-drawer></body></html>`;

const TYPES = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  if (url.pathname === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(url.searchParams.get('theme'), url.searchParams.get('dir')));
  }
  const file = url.pathname.startsWith('/distr/') ? local(decodeURIComponent(url.pathname.slice(7))) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const origin = `http://127.0.0.1:${server.address().port}`;

let measured = 0;
const failures = [];
let where = '';
const check = (name, ok, detail) => { measured += 1; if (!ok) failures.push({where, name, detail}); };

// The panels on screen: the drawer, its portal, the title the page shows there.
const look = (tab) => tab.evaluate(() => {
  const all = [...document.querySelectorAll('sf-drawer'), ...[...document.querySelectorAll('[data-shadow]')].flatMap((host) => [...host.shadowRoot.querySelectorAll('sf-drawer')])];
  const portals = [...document.querySelectorAll('[data-sf-drawer-portal]')];
  const titles = [...document.querySelectorAll('.sf-drawer-title')];
  const shown = titles.filter((title) => {
    const rect = title.getBoundingClientRect();
    return rect.width && title.contains(document.elementFromPoint(rect.left + 4, rect.top + rect.height / 2));
  }).map((title) => title.textContent.trim());
  return {
    ids: all.map((drawer) => `${drawer.getAttribute('heading')}:${drawer.getAttribute('drawer-id') ?? ''}:${drawer.id}`),
    portals: portals.map((portal) => portal.getAttribute('data-sf-drawer-portal')),
    panels: portals.map((portal) => portal.querySelectorAll('[data-sf-drawer-panel]').length),
    titleIds: titles.map((title) => title.id), shown,
    named: [...document.querySelectorAll('[data-sf-drawer-panel][aria-labelledby], [data-sf-drawer-id] [aria-labelledby], [data-sf-drawer-id][aria-labelledby]')]
      .map((panel) => document.getElementById(panel.getAttribute('aria-labelledby'))?.textContent.trim()),
  };
});
const distinct = (list) => new Set(list).size === list.length;
const settle = (tab, ms = 500) => tab.waitForTimeout(ms);

const browser = await playwright[engine].launch(engine === 'chromium' ? {channel: option('channel') || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {});
async function open(name, {width, theme, dir}) {
  where = name;
  const context = await browser.newContext({viewport: {width, height: 844}, hasTouch: width === 390});
  const tab = await context.newPage();
  const said = [];
  tab.on('pageerror', (error) => said.push(`pageerror ${error.message}`));
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type())) said.push(`${message.type()} ${message.text()}`); });
  await tab.goto(`${origin}/?theme=${theme}&dir=${dir}`);
  await tab.waitForFunction(() => document.querySelector('[data-boot][drawer-id]') && document.querySelector('[data-sf-drawer-portal]'), null, {timeout: 30000});
  await tab.evaluate(() => {
    document.querySelector('[data-boot]').remove();
    window.drawer = (heading, body, attributes = {}) => {
      const one = document.createElement('sf-drawer');
      one.setAttribute('heading', heading);
      for (const [name, value] of Object.entries(attributes)) one.setAttribute(name, value);
      one.innerHTML = body;
      return one;
    };
  });
  return {tab, shot: async (label) => { if (shots) await tab.screenshot({path: join(shots, `${name.replace(/\W+/gu, '-')}-${label}.png`)}); },
    end: async () => { check('the console is clean', said.length === 0, said.slice(0, 4)); await context.close(); }};
}

// B is opened by a press on the page, A by a press inside B's panel.
async function over(name, how, options, shoot) {
  const {tab, shot, end} = await open(name, options);
  await tab.evaluate((kind) => {
    const place = document.getElementById('place');
    const a = window.drawer('Panel A', '<p>Text of A</p>');
    place.append(a);
    window.a = a;
    window.first = a.getAttribute('drawer-id');
    if (kind !== 'before') a.remove();
    const b = window.drawer('Panel B', '<p>Text of B</p><button type="button" id="next" style="min-block-size:44px">Open A</button>');
    place.prepend(b);
    window.b = b;
    document.getElementById('go').onclick = () => b.open();
    b.querySelector('#next').onclick = () => {
      if (kind === 'return') place.append(a);
      if (kind === 'copy') { place.insertAdjacentHTML('beforeend', a.outerHTML); window.a = place.lastElementChild; }
      window.a.open();
    };
  }, how);
  await settle(tab);
  await tab.locator('#go').click();
  await settle(tab);
  let state = await look(tab);
  check('B is open', state.shown.join() === 'Panel B', state);
  await tab.locator('#next').click({timeout: 1500}).catch((error) => check('A can be opened from B', false, error.message.split('\n')[0]));
  await settle(tab, 700);
  state = await look(tab);
  if (shoot) await shot('A-over-B');
  check('each drawer has a portal of its own', state.portals.length === 2 && distinct(state.portals) && state.panels.every((count) => count === 1), state);
  check('A is shown above B', state.shown.includes('Panel A'), state);
  check('each panel is named by its own title', distinct(state.titleIds) && [...state.named].sort().join() === 'Panel A,Panel B', state);
  await tab.evaluate(() => window.a.close());
  await settle(tab, 700);
  state = await look(tab);
  check('A closed, B is still there', state.shown.join() === 'Panel B' && await tab.evaluate(() => window.b.hasAttribute('open')), state);
  await tab.evaluate(() => window.a.remove());
  await settle(tab);
  state = await look(tab);
  check('A removed, B keeps its panel', state.portals.length === 1 && state.panels[0] === 1 && state.shown.join() === 'Panel B', state);
  await end();
}

async function shadow(name, options) {
  const {tab, end} = await open(name, options);
  await tab.evaluate(() => {
    for (const heading of ['Panel A', 'Panel B']) {
      const host = document.createElement('div');
      host.dataset.shadow = '';
      host.attachShadow({mode: 'open'}).append(window.drawer(heading, '<p>Text</p>'));
      document.getElementById('place').append(host);
    }
  });
  await settle(tab);
  const state = await look(tab);
  check('drawers in shadow roots have portals of their own', state.portals.length === 2 && distinct(state.portals), state);
  await end();
}

async function kept(name, options) {
  const {tab, end} = await open(name, options);
  await tab.evaluate(() => {
    const place = document.getElementById('place');
    window.list = [window.drawer('One', ''), window.drawer('Two', ''), window.drawer('Named', '', {id: 'record'}), window.drawer('Written', '', {'drawer-id': 'history'}), window.drawer('Three', '')];
    place.append(...window.list);
  });
  await settle(tab);
  const wanted = 'One:sf-drawer-1:,Two:sf-drawer-2:,Named::record,Written:history:history,Three:sf-drawer-3:';
  let state = await look(tab);
  check('path ids in document order, written ids as written', state.ids.join() === wanted, state.ids);
  await tab.evaluate(() => { for (const one of window.list) { const next = one.nextSibling; one.remove(); one.parentNode ?? document.getElementById('place').insertBefore(one, next); } });
  await settle(tab);
  state = await look(tab);
  check('the same after each was taken out and put back', state.ids.join() === wanted && state.portals.length === 5 && distinct(state.portals), state);
  await end();
}

try {
  const looks = quick ? [['light', 'ltr']] : [['light', 'ltr'], ['dark', 'rtl']];
  for (let load = 1; load <= (quick ? 1 : loads); load += 1) {
    for (const [theme, dir] of looks) {
      for (const width of [390, 768, 1440]) {
        const options = {width, theme, dir};
        for (const how of ['return', 'copy', 'before']) await over(`${how} ${width} ${theme} ${dir} load ${load}`, how, options, load === 1 && how === 'return');
        await shadow(`shadow ${width} ${theme} ${dir} load ${load}`, options);
        await kept(`kept ${width} ${theme} ${dir} load ${load}`, options);
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
const byName = {};
for (const one of failures) byName[one.name] = (byName[one.name] ?? 0) + 1;
const result = {status: failures.length ? 'FAIL' : 'PASS', engine, measured, failed: failures.length, byName, failures: failures.slice(0, 12)};
if (option('json')) writeFileSync(option('json'), `${JSON.stringify({...result, failures}, null, 1)}\n`);
console.log(JSON.stringify(result, null, 1));
if (failures.length) process.exitCode = 1;
