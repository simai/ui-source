#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// A Smart word says nothing while the page language's words are on their way
// (core/js/page-language.js wordsOnTheirWay, C282: no English before the
// Russian). Words a component keeps outside its language redraw then stayed
// empty or wrong after the words came (ui-control evidence
// 2026-12-14-sf-data-loading-words-accept, B2):
//   - sf-slider's thumbnails were named «1 / 2» instead of their pictures'
//     names: every redraw binds the carousel again, and a later bind took the
//     engine's «1 / 2» for the page's own name (on 7b77b9bec too, at the
//     third bind);
//   - sf-input-textarea's polite count line kept the nothing said while
//     waiting until the count crossed a threshold;
//   - sf-contents' «Ещё (n)» lost its word.
// The page is booted the Docara way: a sandboxed srcdoc frame that runs
// smart-base and the bundles first and core last, so the bundles draw before
// anyone can fetch the Russian; every Russian part answers PACK_DELAY ms late.
// When no pack is pending and the page is still, the words are checked; then
// every element is drawn again for its language twice (a later pack, a
// SF.language.use()) and checked again. Three loads at a desktop and a phone
// width; console errors fail the run.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const PACK_DELAY = Number(process.env.PACK_DELAY || 300);
const LOADS = Number(process.env.LOADS || 3);
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const BUNDLES = ['slider', 'input-textarea', 'contents'];
const absent = [join(out, 'core', 'core', 'js', 'core.min.js'), join(out, 'core', 'core', 'js', 'smart-base.min.js'),
  ...BUNDLES.map((name) => join(out, 'smart', 'smart', name, 'js', `${name}.min.js`))].filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);

const PICTURE = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const TEXT = 'Кресло для кабинета и гостиной: мягкая спинка, дубовые ножки, гарантия три года. Доставка по Москве за один день, сборка бесплатно.';
const ITEMS = JSON.stringify({items: ['Основное', 'Доступ', 'Уведомления', 'Интеграции', 'Удаление'].map((text, at) => ({id: `s${at}`, text, level: 2}))});
const markup = `<main id="stage">
<sf-slider id="slider" thumbs dots="false"><img slot="slide" src="${PICTURE}" alt="Один"><img slot="slide" src="${PICTURE}" alt="Два"></sf-slider>
<sf-input-textarea id="textarea" label="Описание" maxlength="160" value="${TEXT}"></sf-input-textarea>
<div style="inline-size:320px"><sf-contents id="contents" layout="bar" sticky="false"><script type="application/json" data-sf-settings>${ITEMS}</script></sf-contents></div>
</main>`;
const scripts = ['/distr/core/js/smart-base.min.js', ...BUNDLES.map((name) => `/distr/smart/${name}/js/${name}.min.js`), '/distr/core/js/core.min.js'];
const frame = (origin) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><link rel="icon" href="data:,"><base href="${origin}/">
<link rel="stylesheet" href="${origin}/distr/core/css/core.css">
<script>window.sfPath='/distr/';window.SF_BOOT_CONFIG={theme:false,preloader:{enabled:false}};</script></head>
<body style="margin:0;padding:16px">${markup}
<script>${JSON.stringify(scripts)}.forEach(function (src) { var s = document.createElement('script'); s.src = src; s.async = false; document.head.appendChild(s); });</script>
</body></html>`;
const page = (origin) => `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Smart words, core last</title></head><body style="margin:0">
<script>var f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.style.cssText = 'width:100%;height:900px;border:0';
f.srcdoc = ${JSON.stringify(frame(origin)).replace(/</g, '\\u003c')}; document.body.appendChild(f);</script></body></html>`;

const types = new Map([['.js', 'text/javascript'], ['.css', 'text/css'], ['.json', 'application/json'], ['.woff2', 'font/woff2'], ['.svg', 'image/svg+xml']]);
let origin = '';
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    return response.end(page(origin));
  }
  try {
    const mount = mounts.find(([prefix]) => url.pathname.startsWith(prefix));
    if (!mount) throw new Error('not served');
    const file = resolve(mount[1], decodeURIComponent(url.pathname.slice(mount[0].length)));
    if (!file.startsWith(mount[1] + sep)) throw new Error('path escape');
    const bytes = await readFile(file);
    // The Russian parts come late: the bundles have drawn by then.
    if (url.pathname.startsWith('/distr/core/lang/ru')) await new Promise((settle) => setTimeout(settle, PACK_DELAY));
    // The frame's origin is "null": every file is allowed to it.
    response.writeHead(200, {'Content-Type': `${types.get(file.slice(file.lastIndexOf('.'))) ?? 'application/octet-stream'}; charset=utf-8`,
      'Content-Length': bytes.length, 'Access-Control-Allow-Origin': '*'});
    return response.end(bytes);
  } catch {
    response.writeHead(404, {'Access-Control-Allow-Origin': '*'});
    return response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
origin = `http://127.0.0.1:${server.address().port}`;

// The words of the three, as a person and a screen reader get them.
const words = () => {
  const slider = document.getElementById('slider');
  const thumbs = [...slider.querySelectorAll('.swiper-slide[role="button"]')].map((slide) => slide.getAttribute('aria-label'));
  const said = document.querySelector('#textarea .sf-textarea-count-said')?.textContent.trim() ?? null;
  const more = document.querySelector('#contents .sf-contents-more');
  const nav = more?.closest('[data-more]');
  return {thumbs, said, more: nav ? {text: more.getAttribute('text'), name: more.querySelector(':scope > button')?.getAttribute('aria-label') ?? null} : null};
};
const quiet = () => {
  const store = window.__sfPageLanguage;
  return typeof store?.packs?.request === 'function' && store.packs.pending.size === 0
    && ['sf-slider', 'sf-input-textarea', 'sf-contents'].every((tag) => customElements.get(tag));
};
const check = (label, got, failures) => {
  if (JSON.stringify(got.thumbs) !== JSON.stringify(['Один', 'Два'])) failures.push(`${label}: sf-slider thumbnails named ${JSON.stringify(got.thumbs)}, not «Один», «Два»`);
  if (got.said !== '131 / 160') failures.push(`${label}: sf-input-textarea polite line ${JSON.stringify(got.said)}, not «131 / 160»`);
  if (!got.more) failures.push(`${label}: sf-contents drew no «Ещё (n)» at 320 px`);
  else if (!/^Ещё \(\d+\)$/u.test(got.more.text ?? '') || got.more.name !== got.more.text) failures.push(`${label}: sf-contents more ${JSON.stringify(got.more)}, not «Ещё (n)»`);
};

const failures = [];
const report = {packDelayMs: PACK_DELAY, loads: LOADS, runs: []};
const browser = await chromium.launch({channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars']});
try {
  for (const width of [1440, 390]) {
    for (let load = 1; load <= LOADS; load += 1) {
      const label = `${width} load ${load}`;
      const tab = await browser.newPage({viewport: {width, height: 1000}});
      const errors = [];
      tab.on('pageerror', (error) => errors.push(String(error)));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      tab.on('response', (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
      await tab.goto(`${origin}/`);
      const inner = await tab.waitForFunction(() => document.querySelector('iframe')?.contentWindow, null, {timeout: 10000}).then(() => tab.frames().find((one) => one !== tab.mainFrame()));
      await inner.waitForFunction(quiet, null, {timeout: 15000, polling: 50});
      await tab.waitForTimeout(800);
      const settled = await inner.evaluate(words);
      check(`${label}, settled`, settled, failures);
      // Drawn again for the language, twice: what a later pack or SF.language.use() does.
      for (let again = 0; again < 2; again += 1) {
        await inner.evaluate(() => { for (const el of document.querySelectorAll('sf-slider, sf-input-textarea, sf-contents')) el.requestComponentUpdate('language'); });
        await tab.waitForTimeout(500);
      }
      const redrawn = await inner.evaluate(words);
      check(`${label}, drawn again`, redrawn, failures);
      if (errors.length) failures.push(`${label}: page errors ${errors.join(' | ')}`);
      report.runs.push({label, settled, redrawn});
      await tab.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report));
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('LANGUAGE_WORDS_CORE_LAST_OK');
