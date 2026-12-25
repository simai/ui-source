#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engine chromium|webkit|firefox]
//        [--channel chrome] [--loads 3] [--quick] [--only <part of a case name>]
//        [--script] [--json <file>]
//
// The rows of a panel the browser places by CSS keep their scroll
// (src/core/js/float-anchor.js: a fitted panel keeps the tactic the browser
// chose). Panels taller than their room, at 1200x700 with classic scrollbars:
// a menu, one opened on a scrolled page, its level with a search, a submenu beside its row, a menu at the
// pointer, sf-dropdown; ltr and rtl, 100% and 200% text, mouse and touch.
//
// In Playwright's Firefox (build 1543) the script places these panels: the
// kept placement and Firefox's own notice about scroll-linked positioning are
// not judged there.
// --script has the script place the panels in any browser
// (data-sf-position-engine).
// The trigger is 120 px wide: in Playwright's WebKit a point given in rtl is
// off by the page's scrollbar (28 px at 200% text), past a narrow button.
//
//   rows    a wheel moves them (not with touch: scripted there), a relayout
//           leaves them, scrollIntoView shows a row
//   steps   the page scrolled, the window made smaller and back, the trigger
//           moved: the panel stays in the window, clear of its trigger, as far
//           from it as when it opened, and the rows where they stood
//   end     rows that fit take the kept placement off; a closed panel and a
//           menu that became the phone's sheet carry none of its styles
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

const rows = (prefix, count) => Array.from({length: count}, (unused, index) => ({id: `${prefix}-${index + 1}`, text: `${prefix} ${index + 1}`}));
const page = ({dir, text, drill}) => `<!doctype html><html lang="en" dir="${dir}" class="theme-light"${process.argv.includes('--script') ? ' data-sf-position-engine="script"' : ''}${text === '200' ? ' style="font-size:200%"' : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false,icons:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><link rel="stylesheet" href="/distr/component/icons/css/icons.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding-inline:16px;min-block-size:3000px"><div id="pad" style="block-size:200px"></div><button id="more" type="button" style="inline-size:120px">Menu</button> <sf-dropdown id="drop" label="Pick" style="inline-size:240px"></sf-dropdown>
<sf-menu-context id="menu" popup ${drill === '1' ? 'submenu="drill" ' : ''}aria-label="Actions"></sf-menu-context>
<script>window.rows = ${rows.toString()};
window.fresh = (count) => [{id: 'find', text: 'Search level', ...(${drill === '1'} ? {search: {placeholder: 'Find'}} : {}), submenu: rows('Found', 60)}, ...rows('Row', count)];
// The panel on show, its scrolling rows, and what it hangs from.
window.panel = () => [...document.querySelectorAll('[popover]')].filter((one) => { try { return one.matches(':popover-open') && one.querySelector('.sf-context-menu-content, .sf-list-container-wrap'); } catch { return false; } }).at(-1);
window.area = () => { const one = panel(); return one?.querySelector('.sf-context-menu-list, .sf-list-container-wrap') ?? one?.querySelector('.sf-context-menu-content'); };
customElements.whenDefined('sf-menu-context').then(() => { const menu = document.getElementById('menu');
  menu.entries = fresh(60);
  document.getElementById('more').addEventListener('click', () => menu.toggleFor(document.getElementById('more')));
  customElements.whenDefined('sf-dropdown').then(() => { document.getElementById('drop').options = Array.from({length: 60}, (unused, index) => ({value: String(index), text: 'Option ' + index})); window.ready = true; }); });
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
const browser = await playwright[engine].launch(engine === 'chromium' ? {channel: option('channel') || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {});
const only = option('only');

const CASES = {
  menu: {trigger: '#more'}, 'opened on a scrolled page': {trigger: '#more', from: 60}, 'search level': {trigger: '#more', drill: true, level: true}, 'submenu beside': {trigger: '#more', level: true, beside: true},
  'at the pointer': {point: true}, dropdown: {trigger: '#drop button, #drop [role=combobox]'},
};
const read = (tab, {trigger, point, beside}) => tab.evaluate(({trigger, point, beside}) => {
  const one = window.panel(), list = window.area();
  if (!one || !list) return {open: false};
  const box = one.getBoundingClientRect();
  const from = point ? null : beside ? [...document.querySelectorAll('.sf-context-menu--open .sf-context-menu-item')].find((row) => row.textContent.includes('Search level')).getBoundingClientRect() : document.querySelector(trigger).getBoundingClientRect();
  const over = from && Math.min(box.right, from.right) - Math.max(box.left, from.left) > 1 && Math.min(box.bottom, from.bottom) - Math.max(box.top, from.top) > 1;
  const gap = !from ? 0 : beside ? Math.min(Math.abs(box.left - from.right), Math.abs(from.left - box.right)) : Math.min(Math.abs(box.top - from.bottom), Math.abs(from.top - box.bottom));
  return {open: true, inside: box.top >= -1 && box.left >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1, over: Boolean(over), gap: Math.round(gap), list: Math.round(list.scrollTop), overflow: list.scrollHeight - list.clientHeight, height: Math.round(box.height)};
}, {trigger, point, beside});

async function run(name, spec, {dir, text, touch, load}) {
  where = `${name} ${dir} ${text}%${touch ? ' touch' : ''} load ${load}`;
  if (only && !where.includes(only)) return;
  const context = await browser.newContext({viewport: {width: 1200, height: 700}, hasTouch: touch});
  const tab = await context.newPage();
  const said = [];
  tab.on('pageerror', (error) => said.push(`pageerror ${error.message}`));
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !/preload|downloadable font|scroll-linked positioning effect/u.test(message.text())) said.push(`${message.type()} ${message.text()}`); });
  const wait = (ms = 400) => tab.waitForTimeout(ms);
  const press = (selector) => { const one = tab.locator(selector).last(); return touch ? one.tap({timeout: 4000}) : one.click({timeout: 4000}); };
  const scroll = (top) => tab.evaluate((value) => { window.area().scrollTop = value; }, top);
  const step = async (label, change, settled = 500) => {
    const before = await read(tab, spec);
    await change();
    await wait(settled);
    const now = await read(tab, spec);
    check(`${label}: open, in the window, clear of its trigger`, now.open && now.inside && !now.over, now);
    check(`${label}: as far from the trigger as when it opened`, Math.abs(now.gap - opened.gap) <= 1, {opened, now});
    check(`${label}: the rows where they stood`, Math.abs(now.list - Math.min(before.list, now.overflow)) <= 1, {before, now});
  };
  let opened = {};
  try {
    await tab.goto(`${origin}/?dir=${dir}&text=${text}&drill=${spec.drill ? 1 : 0}`);
    await tab.waitForFunction(() => window.ready && document.querySelector('#menu .sf-context-menu-item'), null, {timeout: 30000});
    await wait();
    if (spec.from) { await tab.evaluate((top) => window.scrollTo({top, behavior: 'instant'}), spec.from); await wait(); }
    if (spec.point) await tab.evaluate(() => document.getElementById('menu').openAt({x: 600, y: 300}));
    else await press(spec.trigger);
    await wait(600);
    if (spec.level) { await press('.sf-context-menu--open .sf-context-menu-item:has-text("Search level")'); await wait(600); }
    opened = await read(tab, spec);
    check('open, in the window, taller than its room', opened.open && opened.inside && !opened.over && opened.overflow > 200, opened);
    if (!opened.open) return;
    const box = await tab.evaluate(() => { const one = window.area().getBoundingClientRect(); return {x: one.left + one.width / 2, y: one.top + one.height / 2}; });
    if (touch) await scroll(150);
    else { await tab.mouse.move(box.x, box.y); await tab.mouse.wheel(0, 150); }
    await wait();
    check(touch ? 'the rows keep a scroll' : 'a wheel moves the rows', (await read(tab, spec)).list >= 100, await read(tab, spec));
    await scroll(150);
    const kept = await tab.evaluate(async () => { const list = window.area(); const was = list.scrollTop; window.panel().style.setProperty('--probe', '1'); const now = list.scrollTop; await new Promise((done) => setTimeout(done, 200)); return [was, now, list.scrollTop]; });
    check('a relayout leaves them', kept[0] === 150 && kept[1] === 150 && kept[2] === 150, kept);
    const shown = await tab.evaluate(async () => { const list = window.area(), all = list.querySelectorAll('[role^=menuitem], [role=option], .sf-context-menu-item'); const row = all[45]; row.scrollIntoView({block: 'nearest', behavior: 'instant'}); await new Promise((done) => setTimeout(done, 200)); const r = row.getBoundingClientRect(), a = list.getBoundingClientRect(); return {rows: all.length, seen: r.top >= a.top - 1 && r.bottom <= a.bottom + 1}; });
    check('scrollIntoView shows a row', shown.seen, shown);
    await tab.evaluate((top) => window.scrollTo({top, behavior: 'instant'}), spec.from ?? 0);
    await scroll(150);
    await wait();
    if (!spec.point) {
      await step('the page scrolled', () => tab.evaluate(() => window.scrollBy({top: 60, behavior: 'instant'})));
      await step('the page scrolled back', () => tab.evaluate((top) => window.scrollTo({top, behavior: 'instant'}), spec.from ?? 0));
      // Less room below than it opened with: handed to the script, and back.
      if (spec.from) {
        await step('the page scrolled to its top', () => tab.evaluate(() => window.scrollTo({top: 0, behavior: 'instant'})));
        await step('the page scrolled down again', () => tab.evaluate((top) => window.scrollTo({top, behavior: 'instant'}), spec.from));
      }
      await step('the trigger moved', () => tab.evaluate(() => { document.getElementById('pad').style.blockSize = '420px'; }));
      await step('the trigger moved back', () => tab.evaluate(() => { document.getElementById('pad').style.blockSize = '200px'; }));
    }
    await step('a smaller window', () => tab.setViewportSize({width: 1000, height: 560}));
    await step('the window as before', () => tab.setViewportSize({width: 1200, height: 700}));
    if (name === 'menu') {
      await tab.evaluate(() => { document.getElementById('menu').entries = window.fresh(2); });
      await wait(500);
      const few = await tab.evaluate(() => ({css: Boolean(window.panel().style.getPropertyValue('position-anchor')), cap: window.panel().style.maxHeight, overflow: window.area().scrollHeight - window.area().clientHeight}));
      check('rows that fit: the kept placement is off', (!few.css || few.cap === '') && few.overflow <= 0, few);
      await tab.evaluate(() => { document.getElementById('menu').entries = window.fresh(60); });
      await wait(500);
      await scroll(150);
      await wait();
      check('rows added again keep a scroll', (await read(tab, spec)).list === 150, await read(tab, spec));
    }
    if (spec.drill) {
      await tab.setViewportSize({width: 390, height: 700});
      await wait(500);
      const sheet = await tab.evaluate(() => { const one = window.panel(); return {sheet: one?.hasAttribute('data-sf-sheet'), left: ['position-area', 'position-anchor', 'position-try-fallbacks', 'max-height', 'top'].filter((key) => one?.style.getPropertyValue(key))}; });
      check('the sheet carries nothing of it', sheet.sheet && sheet.left.length === 0, sheet);
    }
    const surface = await tab.evaluateHandle(() => window.panel());
    for (let index = 0; index < 4; index += 1) { await tab.keyboard.press('Escape'); await wait(80); }
    await wait(300);
    const closed = await surface.evaluate((one) => ({open: one.isConnected && one.matches(':popover-open'), left: ['position-area', 'position-anchor', 'position-try-fallbacks', 'max-height', 'top'].filter((key) => one.isConnected && one.style.getPropertyValue(key)), anchors: document.querySelectorAll('[data-sf-float-anchor]').length}));
    check('closed: nothing of it left', !closed.open && closed.left.length === 0 && closed.anchors === 0, closed);
  } catch (error) { check('the steps run', false, String(error.message).split('\n')[0]); } finally {
    check('the console is clean', said.length === 0, said.slice(0, 4));
    await context.close();
  }
}

try {
  for (let load = 1; load <= (quick ? 1 : loads); load += 1) for (const [name, spec] of Object.entries(CASES)) for (const dir of ['ltr', 'rtl']) for (const text of ['100', '200']) {
    await run(name, spec, {dir, text, touch: false, load});
    if (text === '100') await run(name, spec, {dir, text, touch: true, load});
  }
} finally {
  await browser.close();
  server.close();
}

// A run that measured nothing says nothing: it is a failure.
if (!measured) failures.push({where: only || engine, name: 'nothing was measured', detail: null});
const byName = {};
for (const one of failures) byName[one.name] = (byName[one.name] ?? 0) + 1;
const result = {status: failures.length ? 'FAIL' : 'PASS', engine, measured, failed: failures.length, byName, failures: failures.slice(0, 12)};
if (option('json')) writeFileSync(option('json'), `${JSON.stringify({...result, failures}, null, 1)}\n`);
console.log(JSON.stringify(result, null, 1));
if (failures.length) process.exitCode = 1;
