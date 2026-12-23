#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engine chromium|webkit|firefox]
//
// sf-menu-context 1.29.6: a row is hovered when the pointer moved to it. With a
// real mouse, ltr and rtl: a rest on a row opens its submenu, another row
// switches it after 0.12 s, a plain row closes it, the pointer inside the
// submenu keeps it, a wheel over the menu closes it, the keys open and close
// it -- and a window resized under a pointer at rest closes nothing.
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
const page = ({dir, text, drill}) => `<!doctype html><html lang="en" dir="${dir}" class="theme-light"${text === '200' ? ' style="font-size:200%"' : ''}><head><meta charset="utf-8">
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

let measured = 0; const failures = []; const check = (n, ok, d) => { measured += 1; if (!ok) failures.push({name: n, detail: d}); };
const browser = await playwright[engine].launch(engine === 'chromium' ? {channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars']} : {});
try {
  for (const dir of ['ltr', 'rtl']) {
    const tab = await (await browser.newContext({viewport: {width: 1200, height: 700}})).newPage(); const said = [];
    tab.on('pageerror', (e) => said.push(e.message)); tab.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/preload|font/u.test(m.text())) said.push(m.text()); });
    await tab.goto(`${origin}/?dir=${dir}&text=100&drill=0`);
    await tab.waitForFunction(() => window.ready && document.querySelector('#menu .sf-context-menu-item'));
    await tab.evaluate(() => { const list = window.fresh(60); list.splice(1, 0, {id: 'two', text: 'Second level', submenu: window.rows('Two', 5)}); document.getElementById('menu').entries = list; });
    await tab.waitForTimeout(400); await tab.click('#more'); await tab.waitForTimeout(500);
    const row = (text) => tab.evaluate((t) => { const r = [...document.querySelectorAll('#menu .sf-context-menu-item')].find((one) => one.textContent.trim().startsWith(t)).getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; }, text);
    const sub = () => tab.evaluate(() => [...document.querySelectorAll('body > sf-menu-context:not(#menu)')].map((one) => one.getAttribute('aria-label')).join());
    const to = async (text, ms = 400) => { const p = await row(text); await tab.mouse.move(p.x, p.y); await tab.waitForTimeout(ms); };
    await to('Search level'); check(`${dir} rest on a row opens`, await sub() === 'Search level', await sub());
    await to('Second level', 40); check(`${dir} not before 0.12 s`, await sub() === 'Search level', await sub());
    await tab.waitForTimeout(400); check(`${dir} another row switches`, await sub() === 'Second level', await sub());
    await to('Row 1'); check(`${dir} a plain row closes`, await sub() === '', await sub());
    await to('Search level');
    const inside = await tab.evaluate(() => { const r = window.panel().getBoundingClientRect(); return {x: r.left + r.width / 2, y: 400}; });
    await tab.mouse.move(inside.x, inside.y); await tab.waitForTimeout(500); check(`${dir} into the submenu keeps it`, await sub() === 'Search level', await sub());
    // The menu moves to the pointer, not the pointer to the menu: in rtl a
    // window 160 px narrower carries the menu under it.
    await tab.setViewportSize({width: 1040, height: 700}); await tab.waitForTimeout(600);
    check(`${dir} a window resized under a pointer at rest keeps it`, await sub() === 'Search level', await sub());
    await tab.setViewportSize({width: 1200, height: 700}); await tab.waitForTimeout(400);
    await to('Search level'); await tab.mouse.wheel(0, 200); await tab.waitForTimeout(700);
    check(`${dir} a wheel over the menu: the row left, its submenu closed`, await sub() === '', await sub());
    await tab.evaluate(() => { document.querySelector('#menu .sf-context-menu-content').scrollTop = 0; }); await tab.waitForTimeout(300);
    await tab.mouse.move(600, 5); await tab.evaluate(() => [...document.querySelectorAll('#menu .sf-context-menu-item')][0].focus());
    const key = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight', back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    await tab.keyboard.press(key); await tab.waitForTimeout(400); check(`${dir} the key opens`, await sub() === 'Search level', await sub());
    await tab.keyboard.press(back); await tab.waitForTimeout(400); check(`${dir} the key closes`, await sub() === '', await sub());
    check(`${dir} console`, said.length === 0, said); await tab.context().close();
  }
} finally { await browser.close(); server.close(); }
if (!measured) failures.push({name: 'nothing was measured'});
console.log(JSON.stringify({engine, measured, failed: failures.length, failures}, null, 1)); if (failures.length) process.exitCode = 1;
