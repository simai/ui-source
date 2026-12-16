#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// sf-drawer 1.22.7, on the built bytes, in Chromium and WebKit: no
// "ResizeObserver loop completed with undelivered notifications" (ui-mail in
// WebKit, 1 load in 40, where sf-editor's side panels stand in docked drawers).
// The drawer answered its ResizeObservers inside their callbacks and changed
// boxes they had delivered in the same frame; it answers in the next frame now.
//
//   edge    a floating panel with an outside close at 1440: its width crosses
//           the room its edge controls need, eight times, the window untouched.
//           Before 1.22.7 every crossing was a loop error (both engines). The
//           edge controls still move into the head and back (the answer holds).
//   docked  two docked open panels in a dock host, as ui-mail's: content that
//           grows and reflows, the panels' widths and the window change. The
//           host keeps the panels' widths as its padding (the answer holds).
//
// The loop error is a window error event, not a console message, in both
// engines: an init script counts it. Three loads of each scene per engine.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve, sep} from 'node:path';
import {chromium, webkit} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
// The page boots through the Loader, as an application does: /distr/<part>/...
// is the output's <part>/<part>/..., /distr/rule/... its core/rule/...
const local = (path) => {
  const [part, ...rest] = path.split('/');
  return part === 'rule' ? resolve(out, 'core', 'rule', ...rest) : resolve(out, part, part, ...rest);
};
const absent = ['core/css/core.css', 'core/js/core.js', 'smart/drawer/js/drawer.js', 'smart/resizer/js/resizer.js']
  .map(local).filter((path) => !existsSync(path));
if (absent.length) throw new Error(`${absent.length} build asset(s) not found under ${out}: ${absent.join(', ')}`);
const TYPES = {'.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'};

const failures = [];
let measured = 0;
const check = (name, pass, detail = {}) => { measured += 1; if (!pass) failures.push({name, ...detail}); };

const words = 'Текст абзаца, который переносится по ширине панели и меняет её высоту. ';
const SCENES = {
  edge: `<button type="button" id="o" aria-controls="d" data-drawer="open">Открыть</button>
<sf-drawer id="d" placement="inline-end" heading="Запись" close-placement="outside"><p>${words.repeat(3)}</p></sf-drawer>`,
  docked: `<main id="host" data-sf-drawer-dock-host data-sf-overlay-container style="display:flex;block-size:100vh;position:relative">
<sf-drawer id="left" docked open show-close="false" placement="inline-start" width="var(--blocks-width, var(--sf-g0))" label="Блоки">
 <div id="left-fill"><p>${words.repeat(3)}</p></div>
 <sf-resizer label="Ширина" target=".sf-drawer-panel" min="var(--sf-f6)" max="var(--sf-g5)" property="--blocks-width"></sf-resizer>
</sf-drawer>
<div id="canvas" style="flex:1;overflow:auto"><p>${words.repeat(30)}</p></div>
<sf-drawer id="right" docked open show-close="false" placement="inline-end" width="var(--fields-width, var(--sf-g2))" label="Свойства">
 <div id="right-fill"><p>${words.repeat(3)}</p></div>
 <sf-resizer edge="inline-start" label="Ширина" target=".sf-drawer-panel" min="var(--sf-f6)" max="var(--sf-g5)" property="--fields-width"></sf-resizer>
</sf-drawer></main>`,
};
const html = (scene) => `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0">${SCENES[scene]}</body></html>`;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  const scene = /^\/(edge|docked)$/u.exec(path)?.[1];
  if (scene) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(html(scene));
  }
  const file = path.startsWith('/distr/') ? local(path.slice('/distr/'.length)) : '';
  if (!file || !file.startsWith(out + sep)) { response.writeHead(404); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': TYPES[file.slice(file.lastIndexOf('.'))] || 'application/octet-stream', 'access-control-allow-origin': '*'});
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

// Counts the loop errors the window receives (the browser reports them there).
const COUNT_LOOPS = () => {
  window.__roLoops = 0;
  addEventListener('error', (event) => { if (/ResizeObserver loop/u.test(event.message || '')) window.__roLoops += 1; });
};
const frames = (page, n = 3) => page.evaluate((n) => new Promise((done) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : done());
  step(n);
}), n);

async function edge(page, where) {
  await page.waitForFunction(() => customElements.get('sf-button-close'));
  await page.click('#o');
  await page.waitForTimeout(500);
  const state = () => page.evaluate(() => {
    const root = document.querySelector('[data-sf-drawer-id="d"]');
    const edge = root.querySelector('.sf-drawer-edge').getBoundingClientRect();
    return {inHead: root.hasAttribute('data-sf-drawer-edge-in-head'), edge: [Math.round(edge.width), Math.round(edge.height)],
      panel: Math.round(root.querySelector('.sf-drawer-panel').getBoundingClientRect().width)};
  });
  const start = await state();
  check(`${where}: edge controls start outside the panel`, !start.inHead, start);
  // 1440 wide: 1420 leaves 20 px beside the panel, less than the outside
  // close needs; 416 leaves plenty.
  for (const [width, inHead] of [[1420, true], [416, false], [1415, true], [300, false], [1440, true], [416, false], [1430, true], [416, false]]) {
    await page.evaluate((w) => document.querySelector('[data-sf-drawer-id="d"] .sf-drawer-panel').style.setProperty('--sf-drawer-width', `${w}px`), width);
    await frames(page);
    const now = await state();
    check(`${where}: ${width} px panel draws its edge ${inHead ? 'in the head' : 'outside'}`, now.inHead === inHead && now.panel === width, now);
  }
}

async function docked(page, where, viewport) {
  await page.waitForTimeout(300);
  for (let i = 0; i < 6; i++) {
    await page.evaluate((i) => {
      for (const id of ['left-fill', 'right-fill']) document.getElementById(id).insertAdjacentHTML('beforeend', `<p>${'Новый блок письма '.repeat(8 + i * 6)}</p>`);
    }, i);
    await frames(page, 1);
  }
  for (const value of ['320px', '240px', '400px', '']) {
    await page.evaluate((v) => { if (v) document.documentElement.style.setProperty('--blocks-width', v); else document.documentElement.style.removeProperty('--blocks-width'); }, value);
    await frames(page, 1);
  }
  for (const w of [viewport - 160, viewport + 80, viewport]) {
    await page.setViewportSize({width: w, height: 800});
    await frames(page, 2);
  }
  await page.waitForTimeout(600);
  const m = await page.evaluate(() => {
    const host = getComputedStyle(document.getElementById('host'));
    const panel = (id) => Math.round(document.querySelector(`[data-sf-drawer-id="${id}"] .sf-drawer-panel`).getBoundingClientRect().width);
    return {start: parseFloat(host.paddingInlineStart), end: parseFloat(host.paddingInlineEnd), left: panel('left'), right: panel('right')};
  });
  check(`${where}: the host keeps both panels' widths`, m.start === m.left && m.end === m.right && m.left > 0 && m.right > 0, m);
}

for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await engine.launch();
  try {
    for (const scene of ['edge', 'docked']) for (let load = 1; load <= 3; load++) {
      const width = 1440;
      const context = await browser.newContext({viewport: {width, height: 800}});
      await context.addInitScript(COUNT_LOOPS);
      const page = await context.newPage();
      const said = [];
      page.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) said.push(error.message); });
      page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
      page.on('response', (answer) => { if (answer.status() >= 400) said.push(`${answer.status()} ${answer.url()}`); });
      const response = await page.goto(`${base}/${scene}`);
      check(`${engineName} ${scene} load ${load}: the page is served`, response?.status() === 200, {status: response?.status()});
      await page.waitForFunction(() => customElements.get('sf-drawer') && document.querySelector('[data-sf-drawer-root]'));
      const where = `${engineName} ${scene} load ${load}`;
      if (scene === 'edge') await edge(page, where);
      else await docked(page, where, width);
      await frames(page);
      const loops = await page.evaluate(() => window.__roLoops);
      check(`${where}: no ResizeObserver loop`, loops === 0, {loops});
      check(`${where}: no page or console error`, said.length === 0, {said: said.slice(0, 3)});
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
server.close();

console.log(JSON.stringify({probe: 'drawer-resize-loop', measured, failed: failures.length, failures}, null, 2));
if (failures.length) process.exitCode = 1;
