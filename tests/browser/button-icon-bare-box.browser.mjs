#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// A bare sf-button-icon holds the box it draws, width and height, before its
// code (GB17A-1 held the height, GB17B-1 the width of a link: an
// <sf-button-icon href> in an auto-width table cell or a flex row was 0 wide
// until its code came, its neighbours moved 28-32 px sideways and a
// right-aligned sum column's edge 183 px at 1440). The gate's 24b case for
// button-icon holds the height only (a cycle's sr-only live text widens the
// drawn union by a pixel), so this is the width's case.
//
// The held page links core.css alone (no code); the drawn page loads the
// code. For every case -- sizes 1/3, 1/2, 1, 2, 3 and no size; heights low,
// high, highest for sizes 1, 2 and 3; a button and a link (href); in a block,
// a flex row, an auto-width table cell, a full-width table with a
// right-aligned sum column and a line of text; the public padding variables
// -- the held host box is the drawn control's box (within 0.5 px) and the
// neighbours stand where they stand drawn (the word after it, the sum
// column's right edge, the mark under the case). Then the drawn page loads
// with no layout shift. 1440 and 390 (a touch phone), light and dark, 3 loads.
import {resolve, join} from 'node:path';
import {existsSync, readFileSync} from 'node:fs';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const failures = [];
const TOLERANCE = 0.5;
const type = (path) => path.endsWith('.css') ? 'text/css; charset=utf-8' : path.endsWith('.json') ? 'application/json' : 'text/javascript; charset=utf-8';
const serve = (route, path) => existsSync(path) ? route.fulfill({status: 200, contentType: type(path), body: readFileSync(path)}) : route.fulfill({status: 404, body: ''});
const base = 'https://cdn.jsdelivr.net/gh/simai/ui@main/distr/';

const cases = [];
const bi = (attrs) => `<sf-button-icon icon="download" aria-label="Скачать счёт" ${attrs}></sf-button-icon>`;
const LINK = 'href="/files/invoice-1043.pdf" download="invoice-1043.pdf" appearance="ghost"';
for (const size of ['', '1/3', '1/2', '1', '2', '3']) {
  const sz = size ? `size="${size}"` : '';
  const id = size ? size.replace('/', '_') : 'none';
  for (const [kind, extra] of [['button', ''], ['link', LINK]]) {
    cases.push({id: `block-${kind}-${id}`, html: `<div class="c">${bi(`${sz} ${extra}`)}</div>`});
    cases.push({id: `flex-${kind}-${id}`, html: `<div class="c row"><span class="w">Счёт 1043</span>${bi(`${sz} ${extra}`)}<span class="w next">после</span></div>`});
    cases.push({id: `cell-${kind}-${id}`, html: `<table class="c t"><tr><td><span class="w">Счёт 1043</span></td><td>${bi(`${sz} ${extra}`)}</td><td><span class="w next">12 500 ₽</span></td></tr></table>`});
    cases.push({id: `text-${kind}-${id}`, html: `<p class="c"><span class="w">Счёт</span> ${bi(`${sz} ${extra}`)} <span class="w next">после</span></p>`});
  }
}
for (const size of ['1/2', '1']) {
  for (const [kind, extra] of [['button', ''], ['link', LINK]]) {
    cases.push({id: `fulltable-${kind}-${size.replace('/', '_')}`, html: `<table class="c t full"><tr><td><span class="w">Счёт 1043</span></td><td class="num"><span class="w next">12 500 ₽</span></td><td>${bi(`size="${size}" ${extra}`)}</td></tr></table>`});
  }
}
for (const size of ['1', '2', '3']) {
  for (const height of ['low', 'high', 'highest']) {
    for (const [kind, extra] of [['button', ''], ['link', LINK]]) {
      cases.push({id: `flex-${kind}-${size}-${height}`, html: `<div class="c row"><span class="w">Счёт</span>${bi(`size="${size}" height="${height}" ${extra}`)}<span class="w next">после</span></div>`});
    }
  }
}
for (const [kind, extra] of [['button', ''], ['link', LINK]]) {
  cases.push({id: `padvars-${kind}`, html: `<div class="c row pad"><span class="w">Счёт</span>${bi(`size="1" ${extra}`)}<span class="w next">после</span></div>`});
}

// Inter's faces are font-display: optional (core/js/text-fonts.js): a face
// that is not in by the first frame is not used for the visit, and the page
// keeps the metric fallback. On a loaded machine one page of a pair got Inter
// and the other the fallback, a line of text was 1-2 px taller on one of them
// (38 or 39 px at 1440), and every case under the first line of text moved on
// one page only: 69-70 failures of 864, all in one view of one load, on GB27
// and GB28 alike. That is the text face, not the control, so the probe takes
// the face out of the race: its files are not served, both pages set the text
// in the fallback on every load, and the 404s of exactly those files are not
// read as console noise. A line of the page's own text, no control in it, is
// read on both pages as a guard: a pair whose lines still differ is taken
// again, up to REFERENCE_TRIES times, and is a failure after that.
// That pass never sets text in Inter, so a hold right only with the fallback
// would pass it (acceptance remark, 2026-12-10). A second pass, «inter», sets
// both pages in Inter without a race: the files are served, and the page
// declares the very faces of core.css again after it, the same descriptors
// with font-display: block. The last of equal faces is the one used, and a
// block face is used whenever it arrives, so after the font set settles both
// pages draw the text in Inter, on a quiet machine or a loaded one. Each page
// is asked whether its Inter faces are loaded, and a page without them is a
// failure, not a retry. The comparison is of the boxes once settled.
const REFERENCE_TRIES = 3;
const FONT_PASSES = ['fallback', 'inter'];
const interRules = [...readFileSync(join(out, 'core', 'core', 'css', 'core.css'), 'utf8').matchAll(/@font-face\s*\{[^}]*\}/gu)]
  .map(([rule]) => rule).filter((rule) => /font-family:\s*"Inter Variable"/u.test(rule));
const textFaces = new Set(interRules
  .flatMap((rule) => [...rule.matchAll(/url\(([^)]+)\)/gu)].map((match) => match[1].replace(/^.*\//u, '').replace(/["']/gu, ''))));
if (!textFaces.size) throw new Error('core.css names no Inter Variable face: the probe cannot pin the text face');
const isTextFace = (url) => textFaces.has(new URL(url).pathname.replace(/^.*\//u, ''));
// core.css names its files ../<hash>.woff2 from core/css/.
const interBlock = interRules.map((rule) => rule.replace(/font-display:\s*optional/u, 'font-display: block')
  .replace(/url\((["']?)\.\.\//gu, `url($1${base}core/`)).join('\n');
if (!/font-display: block/u.test(interBlock) || /font-display:\s*optional/u.test(interBlock)) throw new Error('the Inter faces of core.css could not be restated as block faces');
const reference = '<section data-reference><p class="c"><span class="w">Счёт</span> x <span class="w">после</span></p></section>';
const body = `<main id="stage">${reference}${cases.map((one) => `<section data-case="${one.id}">${one.html}<div class="mark">·</div></section>`).join('\n')}</main>`;
const pageCss = `.c{margin:0}.row{display:flex;gap:8px;align-items:center}.t{border-collapse:collapse}.t td{padding:4px 8px;border:1px solid}
.w{display:inline-block;inline-size:6rem;white-space:nowrap;overflow:hidden}.full{inline-size:100%}.num{text-align:right}.pad{--sf-icon-button-padding-block:2px;--sf-icon-button-padding-inline:10px}section{padding:4px 0}`;
const html = (theme, code, font) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="${base}core/css/core.css">
  ${font === 'inter' ? `<style>${interBlock}</style>` : ''}<style>${pageCss}</style>
  ${code ? `<script>window.sfPath='${base}';</script><script src="${base}core/lang/ru.js"></script><script type="module" src="${base}core/js/core.js"></script>` : ''}
  <script>window.__cls = 0; window.__shifts = []; new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) { window.__cls += entry.value; window.__shifts.push({at: Math.round(entry.startTime), value: entry.value, sources: (entry.sources || []).map((one) => { const node = one.node; const el = node?.nodeType === 1 ? node : node?.parentElement; return (el?.closest?.('section')?.dataset?.case || el?.closest?.('section')?.hasAttribute('data-reference') && 'reference' || '') + ' ' + (el?.localName || '') + '.' + (el?.className || '') + (node?.nodeType === 3 ? ' text' : ''); })}); } }).observe({type: 'layout-shift', buffered: true});</script>
  </head><body style="margin:16px">${body}</body></html>`;

// One reading per case: the control's box (the host before its code, the
// drawn button or link after: the host is display: contents then), the
// neighbour's left edge and right edge, the mark's top.
const read = () => [...document.querySelectorAll('section[data-case]')].map((section) => {
  const host = section.querySelector('sf-button-icon');
  const control = host.matches(':defined') ? host.querySelector(':scope > button, :scope > a') : host;
  const box = control ? control.getBoundingClientRect() : null;
  const next = section.querySelector('.next')?.getBoundingClientRect() ?? null;
  const mark = section.querySelector('.mark').getBoundingClientRect();
  const round = (n) => Math.round(n * 100) / 100;
  return {id: section.dataset.case, defined: host.matches(':defined'),
    box: box && [box.x, box.y, box.width, box.height].map(round),
    next: next && [next.left, next.right].map(round), mark: round(mark.top)};
});

// Both pages read once the font set settled (the text faces are not served,
// above, so that is the fallback's turn); the words around the control stand
// in boxes of a fixed width as well, so the fallback's narrower words (Inter
// Fallback, 1-3 px on these words) do not move the control.
const faces = async () => {
  await document.fonts.load('400 1rem "Inter Variable"', 'Счёт 1043 после 12 500 ₽ ·').catch(() => {});
  await document.fonts.ready;
};

const browser = await chromium.launch({headless: true, channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars']});
let compared = 0;
try {
  for (const font of FONT_PASSES) for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
    for (let load = 1; load <= 3; load += 1) {
      const view = `${font} ${width} ${theme} load ${load}`;
      const context = await browser.newContext({viewport: {width, height: 900}, isMobile: width < 768, hasTouch: width < 768});
      await context.route('http://probe.test/**', (route) => route.fulfill({status: 200, contentType: 'text/html; charset=utf-8',
        body: html(theme, !route.request().url().endsWith('/held'), font)}));
      await context.route('https://cdn.jsdelivr.net/gh/simai/ui@*/distr/**', (route) => {
        if (font === 'fallback' && isTextFace(route.request().url())) return route.fulfill({status: 404, body: ''});
        const [product, ...rest] = new URL(route.request().url()).pathname.replace(/^.*\/distr\//u, '').split('/');
        return serve(route, join(out, product, product, ...rest));
      });
      const page = await context.newPage();
      const said = [];
      page.on('console', (message) => {
        if (!['error', 'warning'].includes(message.type())) return;
        const from = message.location()?.url || '';
        if (font === 'fallback' && from.startsWith('http') && isTextFace(from)) return;
        said.push(message.text());
      });
      page.on('pageerror', (error) => failures.push({view, name: 'page error', said: error.message}));

      const line = () => document.querySelector('[data-reference]').getBoundingClientRect().height;
      // The block faces this page declared, by status: in the inter pass both
      // the Latin and the Cyrillic face the words need are loaded.
      const inter = () => {
        const block = [...document.fonts].filter((face) => face.family.replace(/["']/gu, '') === 'Inter Variable' && face.display === 'block');
        return {block: block.length, loaded: block.filter((face) => face.status === 'loaded').length,
          words: document.fonts.check('400 1rem "Inter Variable"', 'Счёт после')};
      };
      const interOn = [];
      let held = null;
      let drawn = null;
      let cls = 0;
      let shifts = [];
      let heldShifts = {cls: 0, shifts: []};
      let tries = 0;
      const lines = [];
      for (;;) {
        tries += 1;
        await page.goto('http://probe.test/held');
        await page.evaluate(faces);
        held = await page.evaluate(read);
        heldShifts = await page.evaluate(() => ({cls: window.__cls, shifts: window.__shifts}));
        const heldLine = await page.evaluate(line);
        if (font === 'inter') interOn.push(['held', await page.evaluate(inter)]);

        await page.goto('http://probe.test/drawn');
        await page.waitForFunction(() => [...document.querySelectorAll('sf-button-icon')].every((host) => host.matches(':defined') && host.querySelector(':scope > button, :scope > a')), null, {timeout: 20000});
        await page.evaluate(faces);
        await page.waitForTimeout(500);
        drawn = await page.evaluate(read);
        if (font === 'inter') interOn.push(['drawn', await page.evaluate(inter)]);
        cls = await page.evaluate(() => window.__cls);
        shifts = await page.evaluate(() => window.__shifts);
        const drawnLine = await page.evaluate(line);
        lines.push(`${heldLine}/${drawnLine}`);
        if (heldLine === drawnLine) break;
        if (tries >= REFERENCE_TRIES) { failures.push({view, name: 'the reference line of text is set alike on both pages', lines}); break; }
      }

      for (const after of drawn) {
        const before = held.find((one) => one.id === after.id);
        compared += 1;
        if (!before?.box || !after.box) { failures.push({view, id: after.id, name: 'a box before and after the code', before: before?.box, after: after.box}); continue; }
        const off = (a, b) => Math.abs(a - b) > TOLERANCE;
        const problems = [];
        if (off(before.box[2], after.box[2])) problems.push(`width ${before.box[2]} -> ${after.box[2]}`);
        if (off(before.box[3], after.box[3])) problems.push(`height ${before.box[3]} -> ${after.box[3]}`);
        if (off(before.box[0], after.box[0]) || off(before.box[1], after.box[1])) problems.push(`place ${before.box.slice(0, 2)} -> ${after.box.slice(0, 2)}`);
        if (before.next && after.next && (off(before.next[0], after.next[0]) || off(before.next[1], after.next[1]))) problems.push(`neighbour ${before.next} -> ${after.next}`);
        if (off(before.mark, after.mark)) problems.push(`mark under it ${before.mark} -> ${after.mark}`);
        if (problems.length) failures.push({view, id: after.id, name: 'the bare icon button holds the box it draws', problems});
      }
      for (const [which, on] of interOn) if (on.loaded < 2 || !on.words) failures.push({view, name: `the ${which} page sets its text in Inter`, on});
      // Layout shift is the fallback pass's check. In the inter pass a block
      // face that arrives after the first layout moves the text by itself: on
      // GB28 the held page, no control code at all, shifted 0.00196 at 1440
      // exactly as the drawn page did. Its boxes are still compared above.
      if (font === 'fallback' && cls > 0) failures.push({view, name: 'nothing shifts while the icon buttons draw', cls, shifts, held: heldShifts});
      if (said.length) failures.push({view, name: 'console', said});
      console.log(JSON.stringify({view, cases: drawn.length, cls, heldCls: heldShifts.cls, tries, lines, inter: interOn.length ? interOn : undefined}));
      await context.close();
    }
  }
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(JSON.stringify(failures, null, 2));
  console.error(`button-icon bare box: ${failures.length} failure(s) of ${compared} compared`);
  process.exit(1);
}
console.log(`button-icon bare box: pass, ${compared} case loads compared (${cases.length} cases x ${FONT_PASSES.length} font passes x 4 views x 3 loads)`);
