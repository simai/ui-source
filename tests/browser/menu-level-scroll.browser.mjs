#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engine chromium|webkit|firefox]
//        [--channel chrome] [--loads 3] [--quick] [--anchored-rtl] [--shots <dir>] [--json <file>]
//
// sf-menu-context 1.29.3 on the built bytes: where the list stands when a menu
// steps between levels (desk note N1 on 1.29.2). The sheet of an object's menu
// at 390 and the anchored submenu="drill" menu at 768 and 1440, at the page's
// text and at 200%, light and dark, three loads; real presses. The sheet in ltr
// and rtl. The anchored menu in ltr; --anchored-rtl adds rtl, which is RED in
// Chromium with classic scrollbars for a reason older than 1.29.3: there an
// anchored menu taller than the window does not keep any scroll (a wheel moves
// it 0 px, every relayout puts it back to its top). Not repaired here.
//
//   enter    a level opened far down a long list starts at its top in every
//            painted frame: the title, the way back and the focused row in view
//   back     the list returns to its place, the opened row focused and in view
//   search   the same with a level that has a search over its rows
//   rows     rows that arrive or change in an open level do not move it
//   above    a row put above an open level, or the opened row taken away
//   narrowed panels beside each other that become levels keep their places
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
if (!existsSync(local('smart/menu-context/js/menu-context.js'))) throw new Error(`sf-menu-context is not built under ${out}`);

const many = (prefix, count) => Array.from({length: count}, (unused, index) => ({id: `${prefix}-${index + 1}`, text: `${prefix} ${index + 1}`}));
const page = ({theme, dir, drill, text}) => `<!doctype html><html lang="en" dir="${dir}" class="theme-${theme}"${text === '200' ? ' style="font-size:200%"' : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false,icons:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><link rel="stylesheet" href="/distr/component/icons/css/icons.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;min-block-size:3000px"><table id="area"><tbody><tr id="r1"><td><button id="more" type="button" style="min-inline-size:44px;min-block-size:44px">⋯</button></td></tr></tbody></table>
<sf-menu-context id="menu" popup for="area" ${drill === '1' ? 'submenu="drill" ' : ''}aria-label="Actions"></sf-menu-context>
<script>
const many = ${many.toString()};
window.fresh = () => {
  const top = many('Row', 40), inner = many('Inner', 40);
  inner[24] = {id: 'deep', text: 'Deep level', submenu: many('Deep', 40)};
  top[29] = {id: 'long', text: 'Long level', submenu: inner};
  top[31] = {id: 'find', text: 'Search level', search: {placeholder: 'Find'}, submenu: many('Found', 40)};
  return top;
};
customElements.whenDefined('sf-menu-context').then(() => {
  const menu = document.getElementById('menu');
  menu.entries = fresh();
  document.getElementById('more').addEventListener('click', (event) => menu.toggleFor(event.currentTarget));
  window.ready = true;
});
window.area = () => { const open = [...document.querySelectorAll('.sf-context-menu--open')].at(-1); return open?.querySelector('.sf-context-menu-list') ?? open?.querySelector('.sf-context-menu-content'); };
// Every painted frame from now on: the level on show and its scroll.
window.watch = () => { const frames = window.frames_ = []; window.watching = true;
  (function step() { if (!window.watching) return; const list = area(); frames.push([document.querySelector('.sf-context-menu--open .sf-context-menu-level-title')?.textContent ?? '', list ? Math.round(list.scrollTop) : null]); requestAnimationFrame(step); })(); };
// The scroll of the list at the moment a row is pressed.
document.addEventListener('click', () => { window.pressedAt = area()?.scrollTop; }, true);
</script></body></html>`;

const TYPES = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  if (url.pathname === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(Object.fromEntries(url.searchParams)));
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
const settle = (tab, ms = 250) => tab.waitForTimeout(ms);
const look = (tab) => tab.evaluate(() => {
  const list = window.area(), open = [...document.querySelectorAll('.sf-context-menu--open')].at(-1);
  const hit = (element) => { if (!element) return false; const r = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(r.left + Math.min(r.width, innerWidth) / 2, r.top + r.height / 2)); };
  const whole = (element) => { if (!element || !list) return false; const r = element.getBoundingClientRect(), a = open.querySelector('.sf-context-menu-content').getBoundingClientRect(); return r.top >= a.top - 1 && r.bottom <= a.bottom + 1 && hit(element); };
  const active = document.activeElement, title = open?.querySelector('.sf-context-menu-level-title');
  return {title: title?.textContent ?? '', head: whole(title) && whole(open.querySelector('.sf-context-menu-back button')), top: Math.round(list?.scrollTop ?? -1),
    long: list ? list.scrollHeight > list.clientHeight + 40 : false, focus: active?.querySelector?.('.sf-context-menu-item-label')?.textContent.trim() ?? active?.className ?? '',
    seen: open?.contains(active) ? whole(active) : false, sheet: Boolean(open?.hasAttribute('data-sf-sheet')), page: Math.round(scrollY), surfaces: document.querySelectorAll('.sf-context-menu--open').length};
});
const row = (tab, text) => tab.locator('.sf-context-menu--open .sf-context-menu-item', {hasText: text}).last();
const near = (a, b) => Math.abs(a - b) <= 1;
const browser = await playwright[engine].launch(engine === 'chromium' ? {channel: option('channel') || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {});

async function open(name, {width, height = 844, touch = false, drill = false, theme = 'light', dir = 'ltr', text = '100'}) {
  where = name;
  const context = await browser.newContext({viewport: {width, height}, hasTouch: touch, ...(touch && engine !== 'firefox' ? {isMobile: true} : {})});
  const tab = await context.newPage();
  const said = [];
  // The icons come from the build: the subset service is not part of this.
  const asked = [];
  tab.on('request', (request) => { if (!request.url().startsWith(origin) && /^https?:/u.test(request.url())) asked.push(request.url()); });
  tab.on('pageerror', (error) => said.push(`pageerror ${error.message}`));
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type())) said.push(`${message.type()} ${message.text()}`); });
  await tab.goto(`${origin}/?theme=${theme}&dir=${dir}&drill=${drill ? 1 : 0}&text=${text}`);
  await tab.waitForFunction(() => window.ready && document.querySelector('#menu .sf-context-menu-item'), null, {timeout: 30000});
  await settle(tab);
  const press = async (locator) => { await (touch ? locator.tap({timeout: 4000}) : locator.click({timeout: 4000})); await settle(tab); };
  await press(tab.locator('#more'));
  return {tab, press, shot: async (label) => { if (shots) await tab.screenshot({path: join(shots, `${name.replace(/\W+/gu, '-')}-${label}.png`)}); },
    end: async () => { check('nothing is asked outside the build', asked.length === 0, asked.slice(0, 3)); check('the console is clean', said.length === 0, said.slice(0, 4)); await context.close(); }};
}

// Into a level by a real press; where the list stood is read at the press.
async function enter({tab, press}, text) {
  await row(tab, text).scrollIntoViewIfNeeded();
  await tab.evaluate(() => window.watch());
  await press(row(tab, text));
  const frames = await tab.evaluate(() => { window.watching = false; return window.frames_; });
  const at = await tab.evaluate(() => Math.round(window.pressedAt));
  const state = await look(tab);
  check(`${text}: starts at its top, the title, the way back and the focus in view`, state.title === text && state.top === 0 && state.head && state.seen, state);
  check(`${text}: no painted frame shows it scrolled`, frames.every(([title, top]) => title !== text || top === 0), frames.filter(([title, top]) => title === text && top).slice(0, 3));
  return at;
}
async function leave({tab, press}, text, at, by = 'key') {
  if (by === 'key') { await tab.keyboard.press('Escape'); await settle(tab); }
  else await press(tab.locator('.sf-context-menu--open .sf-context-menu-back button'));
  const state = await look(tab);
  check(`back from ${text}: the list where it stood, its row focused and in view`, near(state.top, at) && state.focus === text && state.seen, {at, ...state});
}
const scrollTo = (tab, top) => tab.evaluate((value) => { window.area().scrollTop = value; return Math.round(window.area().scrollTop); }, top);

async function steps(name, options, shoot) {
  const menu = await open(name, options);
  const {tab} = menu;
  check('the list is long', (await look(tab)).long && (await look(tab)).sheet === (options.width === 390), await look(tab));
  const first = await enter(menu, 'Long level');
  check('the list had been scrolled', first > 40, first);
  if (shoot) await menu.shot('level');
  const second = await enter(menu, 'Deep level');
  await scrollTo(tab, 400);
  await leave(menu, 'Deep level', second);
  await scrollTo(tab, 0);
  await leave(menu, 'Long level', first, 'press');
  if (shoot) await menu.shot('back');
  const third = await enter(menu, 'Search level');
  if (shoot) await menu.shot('search');
  await scrollTo(tab, 300);
  await leave(menu, 'Search level', third, 'press');
  // The keyboard's way in, from the row the way back left the focus on.
  await tab.keyboard.press(options.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
  await settle(tab);
  let state = await look(tab);
  check('the inward arrow: the same', state.title === 'Search level' && state.top === 0 && state.head && state.seen, state);
  await tab.keyboard.press('Escape');
  await settle(tab);
  check('the page behind did not move', (await look(tab)).page === 0, null);
  await tab.keyboard.press('Escape');
  await settle(tab);
  await menu.press(tab.locator('#more'));
  state = await look(tab);
  check('the next opening starts at the top of the list', state.top === 0 && !state.title && state.seen, state);
  await menu.end();
}

async function rows(name, options) {
  const menu = await open(name, options);
  const {tab} = menu;
  const set = (code) => tab.evaluate((body) => { const next = window.fresh(); new Function('entries', 'many', body)(next, many); document.getElementById('menu').entries = next; }, code).then(() => settle(tab));
  // Rows arrive: a level that was a note while it loaded.
  await set("entries[29].submenu = [{type: 'note', text: 'Loading'}, {id: 'one', text: 'One'}]");
  const at = await enter(menu, 'Long level');
  await set('');
  let state = await look(tab);
  check('rows that arrive leave the level at its top', state.title === 'Long level' && state.top === 0 && state.head, state);
  const held = await scrollTo(tab, 300);
  await set("entries[29].submenu[5].text = 'Changed'; entries[29].submenu.push(...many('More', 5))");
  state = await look(tab);
  check('rows that change or are added do not move it', near(state.top, held) && state.title === 'Long level', {held, ...state});
  await leave(menu, 'Long level', at);

  // A row put above the open level: the person stays in it.
  const again = await enter(menu, 'Long level');
  const still = await scrollTo(tab, 300);
  await set("entries.unshift({id: 'new', text: 'New row'})");
  state = await look(tab);
  check('above: the level stays, where it stood', state.title === 'Long level' && near(state.top, still), {still, ...state});
  await tab.keyboard.press('Escape');
  await settle(tab);
  state = await look(tab);
  check('above: the way back finds the row', state.focus === 'Long level' && state.seen && !state.title, {again, ...state});
  // The same list changed in place and set again.
  await enter(menu, 'Long level');
  await enter(menu, 'Deep level');
  await tab.evaluate(() => { const one = document.getElementById('menu'), list = one.entries; list.unshift({id: 'newer', text: 'Newer row'}); list.find((entry) => entry.id === 'long').submenu.unshift({id: 'inner-new', text: 'Inner new'}); one.entries = list; });
  await settle(tab);
  state = await look(tab);
  check('above: two levels stay when the list was changed in place', state.title === 'Deep level', state);
  // Another submenu at the old place is never shown for the one that was open.
  await set("entries.splice(29, 1, {id: 'other', text: 'Other level', submenu: many('Wrong', 5)})");
  state = await look(tab);
  check('the opened row taken away: the list, never another level', state.title === '' && state.surfaces === 1 && state.seen, state);
  await menu.end();
}

async function narrowed(name, options) {
  const menu = await open(name, {...options, width: 1440, height: 600});
  const {tab} = menu;
  await row(tab, 'Long level').click();
  await settle(tab);
  await row(tab, 'Deep level').click();
  await settle(tab);
  check('wide: panels beside each other', (await look(tab)).surfaces === 3, await look(tab));
  await tab.setViewportSize({width: 390, height: 600});
  await settle(tab, 500);
  let state = await look(tab);
  check('narrowed: the level from its top', state.title === 'Deep level' && state.top === 0 && state.head && state.seen, state);
  for (const text of ['Deep level', 'Long level']) {
    await tab.keyboard.press('Escape');
    await settle(tab);
    state = await look(tab);
    check(`narrowed: back at ${text}, its row in view`, state.focus === text && state.seen && state.top > 40, state);
  }
  await menu.end();
}

try {
  const looks = quick ? [['light', 'ltr']] : [['light', 'ltr'], ['dark', 'ltr'], ['light', 'rtl'], ['dark', 'rtl']];
  const anchoredRtl = process.argv.includes('--anchored-rtl');
  const skips = (dir, options) => dir === 'rtl' && options.width !== 390 && !anchoredRtl;
  for (let load = 1; load <= (quick ? 1 : loads); load += 1) {
    for (const [theme, dir] of looks) {
      for (const [label, options] of [
        ['sheet 390 touch', {width: 390, touch: true}], ['sheet 390 touch 200%', {width: 390, touch: true, text: '200'}],
        ['anchored 768', {width: 768, height: 700, drill: true}], ['anchored 1440', {width: 1440, height: 700, drill: true}], ['anchored 1440 200%', {width: 1440, height: 700, drill: true, text: '200'}],
      ]) {
        if (skips(dir, options)) continue;
        await steps(`${label} ${theme} ${dir} load ${load}`, {...options, theme, dir}, load === 1).catch((error) => check('the steps run', false, String(error.message).split('\n')[0]));
      }
      for (const [label, options] of [['rows 390', {width: 390, touch: true}], ['rows 1440', {width: 1440, height: 700, drill: true}]]) {
        if (skips(dir, options)) continue;
        await rows(`${label} ${theme} ${dir} load ${load}`, {...options, theme, dir}).catch((error) => check('the steps run', false, String(error.message).split('\n')[0]));
      }
      if (!skips(dir, {})) await narrowed(`narrowed ${theme} ${dir} load ${load}`, {theme, dir}).catch((error) => check('the steps run', false, String(error.message).split('\n')[0]));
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
