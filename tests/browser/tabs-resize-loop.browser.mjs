#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [loads]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// sf-tabs 1.7.5, on the built bytes, in Chromium, WebKit and Firefox: no
// "ResizeObserver loop completed with undelivered notifications", and no
// painted frame shows a stale «Ещё» row. GB36 acceptance return B1: with the
// Smart words wait, WebKit raised the loop error on every ui-mail load at
// 1440, where a 320 px row of four tabs grows from empty labels to words and
// sf-tabs moved tabs into «Ещё» inside the same observer delivery.
//
//   words   a Russian page whose language file comes 600 ms late (no script
//           form before core): the tabs have no labels of their own, so each
//           is named by the runtime word «Вкладка {n}», said as nothing while
//           the file is on its way, in a 320 px row. The labels grow to their
//           words when the file comes and the row moves tabs into «Ещё».
//   grow    the same row with the labels of the page: one frame writes longer
//           labels into the drawn tabs (as the words' redraw does), twice.
//   width   the row's own width changes (320, 240, 420, 200, 360, 320 px),
//           each in one frame.
//
// Every frame after its paint (a task posted from the frame callback) the row
// is read: the tabs kept in the row, «Ещё» shown and its text, the row's
// height, and whether a kept tab stands past the row's room (clipped). A
// change is made in a frame callback; the frames from it until the row
// settles (12 quiet frames) are compared with the settled row. A frame that
// differs is a stale frame and is counted per field:
//   - on a width change none may be stale (the row's own resize is laid out
//     before the paint, as before 1.7.5);
//   - on a label growth the layout waits for the next frame (1.7.5): at most
//     one frame may show the grown labels in the row laid out before them.
// Round 2 (C54): in no painted frame, the row's first one included, does a
// shown tab stand past the row's room; a tab left past it while the layout
// waits for its frame is hidden (sf-tabs-cut-pending), so it counts as not
// shown in that frame.
// The loop error is a window error event in every engine: an init script
// counts it. Light and dark, three loads per scene and engine; env WIDTH
// (viewport, 1440) and DIR (ltr or rtl).
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import {chromium, firefox, webkit} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const LOADS = Number(process.argv[3]) || 3;
const ENGINES = (process.env.ENGINES || 'chromium,webkit,firefox').split(',');
const SCENES = (process.env.SCENES || 'words,grow,width').split(',');
const WIDTH = Number(process.env.WIDTH || 1440);
const DIR = process.env.DIR === 'rtl' ? 'rtl' : 'ltr';
const parts = {
  core: join(out, 'core', 'core'),
  rule: join(out, 'core', 'rule'),
  component: join(out, 'component', 'component'),
  smart: join(out, 'smart', 'smart'),
  utility: join(out, 'utility', 'utility'),
};
for (const file of [join(parts.core, 'css/core.css'), join(parts.core, 'js/core.js'), join(parts.smart, 'tabs')]) {
  if (!existsSync(file)) throw new Error(`build asset not found: ${file}`);
}
const TYPES = {'.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'};
const LANGUAGE_DELAY = 600;

const labelled = JSON.stringify([{id: 'a', label: 'Блок'}, {id: 'b', label: 'Поля'}, {id: 'c', label: 'Тема'}, {id: 'd', label: 'Код'}]);
// No label: the tab is named by the runtime word «Вкладка {n}» (R184 T14).
const unlabelled = JSON.stringify([{id: 'a'}, {id: 'b'}, {id: 'c'}, {id: 'd'}]);
const GROWN = [['Оформление', 'Содержимое', 'Настройки', 'Доступность'], ['Внешний вид блока', 'Поля', 'Цвета темы', 'Исходный код']];
const row = (items) => `<main style="padding:16px"><div id="row" style="inline-size:320px;box-sizing:border-box">
<sf-tabs id="tabs" overflow="more" aria-label="Панель" items='${items}'></sf-tabs></div></main>`;
const html = (scene, theme) => `<!doctype html><html lang="ru" dir="${DIR}" class="theme-${theme}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
${scene === 'words' ? '' : '<script src="/distr/core/lang/ru.js"></script>'}
<script src="/distr/core/js/core.js"></script>
<style>body{margin:0;background:var(--sf-surface-0);color:var(--sf-on-surface)}</style></head>
<body>${row(scene === 'words' ? unlabelled : labelled)}</body></html>`;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  const page = /^\/(words|grow|width)-(light|dark)$/u.exec(path);
  if (page) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(html(page[1], page[2]));
  }
  const match = /^\/distr\/([^/]+)\/(.+)$/u.exec(path);
  const root = match && parts[match[1]];
  const file = root ? resolve(root, match[2]) : '';
  if (!file || !file.startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  // The language file is on its way for a while: the words wait.
  if (match[1] === 'core' && /^lang\/[^/]+\/.+\.json$/u.test(match[2])) await new Promise((done) => setTimeout(done, LANGUAGE_DELAY));
  response.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-store'});
  return response.end(readFileSync(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

// Before the page: count the loop errors, and read the row after every paint.
const INIT = () => {
  window.__roLoops = 0;
  addEventListener('error', (event) => { if (/ResizeObserver loop/u.test(event.message || '')) window.__roLoops += 1; });
  const log = window.__frames = [];
  window.__changes = [];
  const read = () => {
    const tabs = document.getElementById('tabs');
    const list = tabs?.querySelector(':scope > .sf-tabs > .sf-tabs-top-container > .sf-tabs-top');
    if (!list) return null;
    const container = list.parentElement;
    const room = list.getBoundingClientRect();
    const hosts = Array.from(list.children).filter((element) => element.hasAttribute('data-sf-tab-index') || element.querySelector(':scope > [data-sf-tab-index]'));
    const kept = [];
    let clipped = false;
    let labels = 0;
    hosts.forEach((host, at) => {
      const box = host.querySelector(':scope > button, :scope > a') || host;
      const rect = box.getBoundingClientRect();
      // A tab hidden until the next layout (sf-tabs-cut-pending) is not shown.
      if (rect.width > 0 && box.checkVisibility({visibilityProperty: true})) {
        kept.push(at);
        if (rect.right > room.right + 0.5 || rect.left < room.left - 0.5) clipped = true;
      }
      labels += (box.textContent || '').trim().length;
    });
    const more = container.querySelector(':scope > .sf-tabs-more');
    return {
      kept: kept.join(','),
      more: container.hasAttribute('data-sf-tabs-more') && (more?.querySelector(':scope > button')?.getBoundingClientRect().width ?? 0) > 0,
      moreText: container.hasAttribute('data-sf-tabs-more') ? (more?.querySelector('.sf-button-text-container')?.textContent || '').trim() : '',
      height: Math.round(container.getBoundingClientRect().height),
      clipped,
      labels,
    };
  };
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    const state = read();
    if (state) log.push({n: log.length, ...state, change: window.__changeNow || null});
    if (state?.clipped) window.__clippedFrames = (window.__clippedFrames || 0) + 1;
    window.__changeNow = null;
  };
  const tick = () => {
    // A change asked for is made in this frame's callback, before the paint.
    const change = window.__pending;
    if (change) {
      window.__pending = null;
      try { change.run(); } catch (error) { window.__changeError = String(error); }
      window.__changeNow = change.name;
      window.__changes.push(change.name);
    }
    channel.port2.postMessage(0);
    if (log.length < 3000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const failures = [];
let measured = 0;
const check = (name, pass, detail = {}) => { measured += 1; if (!pass) failures.push({name, ...detail}); };
const stale = {};
const frames = (page, n) => page.evaluate((n) => new Promise((done) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : done());
  step(n);
}), n);
const FIELDS = ['kept', 'more', 'moreText', 'height', 'clipped'];

// The frames from the change until the end, against the settled (last) frame.
async function staleFrames(page, change) {
  const log = await page.evaluate(() => window.__frames);
  const from = log.findIndex((frame) => frame.change === change);
  if (from < 0) return {missing: true};
  const tail = log.slice(from);
  const settled = tail[tail.length - 1];
  const byField = Object.fromEntries(FIELDS.map((field) => [field, tail.filter((frame) => frame[field] !== settled[field]).length]));
  const firstStale = tail.slice(0, 4).map((frame) => FIELDS.filter((field) => frame[field] !== settled[field]).join('+') || '-');
  return {byField, any: tail.filter((frame) => FIELDS.some((field) => frame[field] !== settled[field])).length, firstStale, settled, frames: tail.length};
}

async function change(page, name, run, arg) {
  await page.evaluate(([name, source, arg]) => {
    // eslint-disable-next-line no-new-func
    const fn = new Function('arg', source);
    window.__pending = {name, run: () => fn(arg)};
  }, [name, run, arg]);
  await page.waitForFunction((name) => window.__changes.includes(name), name, {timeout: 10000})
    .catch(async () => { throw new Error(`${name} not made: ${await page.evaluate(() => JSON.stringify({error: window.__changeError, frames: window.__frames.length, pending: Boolean(window.__pending)}))}`); });
  await frames(page, 14);
  return staleFrames(page, name);
}

const SET_LABELS = `
  const list = document.querySelector('#tabs > .sf-tabs > .sf-tabs-top-container > .sf-tabs-top');
  const boxes = Array.from(list.children).map((host) => host.querySelector(':scope > button .sf-button-text-container')).filter(Boolean);
  boxes.forEach((box, at) => { const name = box.querySelector('.sf-tabs-name') || box; name.textContent = arg[at]; });`;
const SET_WIDTH = `document.getElementById('row').style.inlineSize = arg + 'px';`;

const record = [];
for (const engineName of ENGINES) {
  const engine = {chromium, webkit, firefox}[engineName];
  const browser = engineName === 'chromium'
    ? await engine.launch({headless: true, channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars']})
    : await engine.launch({headless: true});
  try {
    for (const scene of SCENES) for (const theme of ['light', 'dark']) for (let load = 1; load <= LOADS; load++) {
      const where = `${engineName} ${scene} ${theme} load ${load}`;
      const context = await browser.newContext({viewport: {width: WIDTH, height: 800}, colorScheme: theme, locale: 'ru-RU'});
      await context.addInitScript(INIT);
      const page = await context.newPage();
      const said = [];
      page.on('pageerror', (error) => said.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') said.push(message.text()); });
      page.on('response', (answer) => { if (answer.status() >= 400) said.push(`${answer.status()} ${answer.url()}`); });
      const response = await page.goto(`${base}/${scene}-${theme}`);
      check(`${where}: the page is served`, response?.status() === 200, {status: response?.status()});
      await page.waitForFunction(() => document.querySelector('#tabs > .sf-tabs .sf-tabs-top > *'), null, {timeout: 20000});
      const entry = {where, steps: {}};
      if (scene === 'words') {
        // Until the words come, then 14 frames.
        await page.waitForFunction(() => /Вкладка/u.test(document.querySelector('#tabs .sf-tabs-top')?.textContent || ''), null, {timeout: 20000});
        await frames(page, 14);
        const log = await page.evaluate(() => window.__frames);
        const grown = log.findIndex((frame) => frame.labels > 0 && frame.labels >= log[log.length - 1].labels);
        const tail = grown < 0 ? [] : log.slice(grown);
        const settled = log[log.length - 1];
        const staleCount = tail.filter((frame) => FIELDS.some((field) => frame[field] !== settled[field])).length;
        entry.steps.words = {grownAt: grown, empty: log.filter((frame) => frame.labels === 0).length, stale: staleCount,
          firstStale: tail.slice(0, 4).map((frame) => FIELDS.filter((field) => frame[field] !== settled[field]).join('+') || '-'), settled};
        check(`${where}: the row settles with tabs in «Ещё»`, settled.more && settled.kept.split(',').length < 4 && !settled.clipped, settled);
        check(`${where}: at most one frame shows the grown words in the old row`, grown >= 0 && staleCount <= 1, entry.steps.words);
        (stale[`${engineName} words`] ??= []).push(staleCount);
      } else if (scene === 'grow') {
        await frames(page, 20);
        for (const [at, labels] of GROWN.entries()) {
          const result = await change(page, `grow-${at}`, SET_LABELS, labels);
          entry.steps[`grow-${at}`] = result;
          check(`${where}: labels grow (${at + 1}): at most one stale frame, the row settles unclipped`, !result.missing && result.any <= 1 && !result.settled.clipped, result);
          (stale[`${engineName} grow`] ??= []).push(result.any);
        }
      } else {
        await frames(page, 20);
        for (const width of [240, 420, 200, 360, 320]) {
          const result = await change(page, `width-${width}`, SET_WIDTH, width);
          entry.steps[`width-${width}`] = result;
          check(`${where}: row ${width} px: no stale frame`, !result.missing && result.any === 0 && !result.settled.clipped, result);
          (stale[`${engineName} width`] ??= []).push(result.any);
        }
      }
      await frames(page, 4);
      const loops = await page.evaluate(() => window.__roLoops);
      entry.loops = loops;
      // Every painted frame from the row's first one: no shown tab past the row's room (C54).
      const clippedFrames = await page.evaluate(() => window.__clippedFrames || 0);
      entry.clippedFrames = clippedFrames;
      check(`${where}: no painted frame shows a tab cut`, clippedFrames === 0, {clippedFrames});
      (stale[`${engineName} ${scene} cut frames`] ??= []).push(clippedFrames);
      check(`${where}: no ResizeObserver loop`, loops === 0, {loops});
      check(`${where}: no page or console error`, said.filter((text) => !/ResizeObserver loop/u.test(text)).length === 0, {said: said.slice(0, 3)});
      (stale[`${engineName} ${scene} loops`] ??= []).push(loops);
      record.push(entry);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
server.close();

if (process.env.RECORD) console.error(JSON.stringify(record));
console.log(JSON.stringify({probe: 'tabs-resize-loop', measured, failed: failures.length, summary: stale, failures}, null, 2));
if (failures.length) process.exitCode = 1;
