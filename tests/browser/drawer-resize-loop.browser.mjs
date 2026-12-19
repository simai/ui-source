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
//   threshold  a dock host as wide as the window, one docked panel of 320 px,
//              reduced motion (no padding transition): the window crosses the
//              48rem threshold five times (1000, 700, 1000, 760, 780, 1000).
//   hostwidth  the same, the host's own width changing (1100, 700, 1000, 760,
//              780, 1000) with the window untouched.
//   drag       ui-mail's two docked panels, reduced motion: a real mouse drags
//              the end panel's sf-resizer 300 px in and back.
//   Every painted frame of these three (read in a task posted from a
//   requestAnimationFrame callback, after that frame's style, layout,
//   ResizeObserver and paint): the column state must agree with the host's
//   width, and the host's padding with the panel's width, in the same frame.
//   1.22.7 as first written (c33343c4e) deferred the dock observers too and
//   painted a stale frame at every crossing (old column, 320 px padding) and
//   a dragged panel over the page (Приёмка return R1); 1.22.6 painted none.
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
SCENES.hostwidth = `<main id="host" data-sf-drawer-dock-host style="display:flex;inline-size:1000px;block-size:100vh;position:relative">
<div id="canvas" style="flex:1"><p>${words.repeat(20)}</p></div>
<sf-drawer id="right" docked open show-close="false" placement="inline-end" width="320px" label="Свойства"><p>${words.repeat(3)}</p></sf-drawer></main>`;
SCENES.threshold = SCENES.hostwidth.replace('inline-size:1000px;', '');
SCENES.drag = SCENES.docked.replace('max="var(--sf-g5)" property="--fields-width"', 'id="end-handle" max="900px" property="--fields-width"').replace(
  'edge="inline-start" label="Ширина" target=".sf-drawer-panel" min="var(--sf-f6)"', 'edge="inline-start" label="Ширина" target=".sf-drawer-panel" min="200px"');
const html = (scene) => `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0">${SCENES[scene]}</body></html>`;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  const scene = /^\/(edge|docked|threshold|hostwidth|drag)$/u.exec(path)?.[1];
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
// Samples read() after every painted frame until the returned stop is called.
const SAMPLER = () => {
  window.__sampling = (read) => {
    const seen = [];
    const channel = new MessageChannel();
    let on = true;
    // A change the test made between the frame and this task (the window or
    // the host resized there) is read before any frame drew it: such a sample
    // says nothing about a painted frame, and is left out.
    const stamp = () => `${innerWidth} ${document.getElementById('host')?.style.inlineSize || ''}`;
    let drawn = '';
    const next = () => requestAnimationFrame(() => { drawn = stamp(); channel.port2.postMessage(0); });
    channel.port1.onmessage = () => {
      if (!on) return;
      if (stamp() === drawn) seen.push(read());
      next();
    };
    next();
    return () => { on = false; return seen; };
  };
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

const THRESHOLD = 768; // 48rem at 16 px, the default dock breakpoint
const readDock = () => {
  window.__stop = window.__sampling(() => {
    const host = document.getElementById('host');
    const root = document.querySelector('[data-sf-drawer-id="right"]');
    return {host: Math.round(host.getBoundingClientRect().width), column: root.getAttribute('data-sf-drawer-column') === 'true',
      pad: parseFloat(getComputedStyle(host).paddingInlineEnd), panel: Math.round(root.querySelector('.sf-drawer-panel').getBoundingClientRect().width)};
  });
};
function judgeCrossings(where, seen) {
  const staleColumn = seen.filter((f) => f.column !== (f.host >= THRESHOLD));
  const stalePad = seen.filter((f) => Math.abs(f.pad - (f.column ? f.panel : 0)) > 2);
  check(`${where}: every painted frame's column state follows the host width`, staleColumn.length === 0,
    {frames: seen.length, stale: staleColumn.length, first: staleColumn.slice(0, 3)});
  check(`${where}: every painted frame's host padding is the column's width (0 floating)`, stalePad.length === 0,
    {frames: seen.length, stale: stalePad.length, first: stalePad.slice(0, 3)});
  const last = seen.at(-1);
  check(`${where}: settles a column at 1000 px`, last?.column === true && Math.abs(last.pad - last.panel) <= 1, {last});
}

async function threshold(page, where) {
  await page.setViewportSize({width: 1000, height: 800});
  await page.waitForTimeout(600);
  await page.evaluate(readDock);
  for (const w of [700, 1000, 760, 780, 1000]) {
    await page.setViewportSize({width: w, height: 800});
    await frames(page, 8);
  }
  judgeCrossings(where, await page.evaluate(() => window.__stop()));
}

async function hostwidth(page, where) {
  await page.waitForTimeout(600);
  await page.evaluate(readDock);
  for (const w of [1100, 700, 1000, 760, 780, 1000]) {
    await page.evaluate((w) => { document.getElementById('host').style.inlineSize = `${w}px`; }, w);
    await frames(page, 8);
  }
  judgeCrossings(where, await page.evaluate(() => window.__stop()));
}

async function drag(page, where) {
  await page.waitForFunction(() => customElements.get('sf-resizer'));
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    window.__stop = window.__sampling(() => {
      const host = getComputedStyle(document.getElementById('host'));
      const panel = (id) => document.querySelector(`[data-sf-drawer-id="${id}"] .sf-drawer-panel`).getBoundingClientRect();
      const right = panel('right');
      const left = panel('left');
      return {miss: Math.max(Math.abs(parseFloat(host.paddingInlineEnd) - right.width), Math.abs(parseFloat(host.paddingInlineStart) - left.width)),
        under: Math.round(document.getElementById('canvas').getBoundingClientRect().right - right.left)};
    });
  });
  const handle = await page.evaluate(() => {
    const box = document.getElementById('end-handle').getBoundingClientRect();
    return {x: box.left + box.width / 2, y: box.top + Math.min(box.height / 2, 300)};
  });
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x - 300, handle.y, {steps: 30});
  await frames(page, 2);
  await page.mouse.move(handle.x, handle.y, {steps: 30});
  await page.mouse.up();
  await frames(page, 6);
  const seen = await page.evaluate(() => window.__stop());
  const over = seen.filter((f) => f.miss > 2);
  // WebKit delivers a pointer move after the frame's layout now and then: one
  // frame behind the pointer at most, measured on 1.22.6 at up to 14 px.
  const bound = page.context().browser().browserType().name() === 'webkit' ? 24 : 2;
  const worst = Math.round(Math.max(0, ...seen.map((f) => f.miss)));
  check(`${where}: the host's paddings follow the dragged panel in the same painted frame (<= ${bound} px)`, worst <= bound,
    {frames: seen.length, over2px: over.length, worst, maxUnder: Math.max(0, ...seen.map((f) => f.under))});
}

const SCENE_RUN = {edge: (page, where) => edge(page, where), docked: (page, where) => docked(page, where, 1440), threshold, hostwidth, drag};
const REDUCED = new Set(['threshold', 'hostwidth', 'drag']);

for (const [engineName, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await engine.launch();
  try {
    for (const scene of Object.keys(SCENE_RUN)) for (let load = 1; load <= 3; load++) {
      const width = 1440;
      const context = await browser.newContext({viewport: {width, height: 800}, reducedMotion: REDUCED.has(scene) ? 'reduce' : 'no-preference'});
      await context.addInitScript(COUNT_LOOPS);
      await context.addInitScript(SAMPLER);
      const page = await context.newPage();
      const said = [];
      page.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) said.push(error.message); });
      page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
      page.on('response', (answer) => { if (answer.status() >= 400) said.push(`${answer.status()} ${answer.url()}`); });
      const response = await page.goto(`${base}/${scene}`);
      check(`${engineName} ${scene} load ${load}: the page is served`, response?.status() === 200, {status: response?.status()});
      await page.waitForFunction(() => customElements.get('sf-drawer') && document.querySelector('[data-sf-drawer-root]'));
      const where = `${engineName} ${scene} load ${load}`;
      await SCENE_RUN[scene](page, where);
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
