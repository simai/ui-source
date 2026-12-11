#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--record file.json] [--no-assert]
//
// GB31 (Larena msg-7ea1bb19 and msg-8deb8ea5), on the built bytes, through the
// Loader, Russian, light and dark, at 1440 and 390 px, three loads each:
//   - a blank paragraph (no inline node; white space and a soft break only)
//     prints no node on a page; drawn for an editor's canvas (preview,
//     unknown: 'placeholder') it stays;
//   - the first block of a section, an area or a column has no block-start
//     margin and its last no block-end margin, whatever the block (a heading,
//     a paragraph, a note): the block's border box starts and ends at the
//     container's content box. Nested: a column in a section, a note in a
//     column, a container in a section, a grid cell, a section drawn without a
//     frame, and Larena's starter page (a section, an area, its blank
//     paragraph, then a heading);
//   - the space between two blocks (non-edge) is recorded per pair, for a
//     comparison with the base pair (--record).
//
// PROBE_RENDER_SRC: the ui-source tree whose src/core/js/composition renders
// the Document (default: this one). --no-assert records without asserting
// (the base pair).
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const args = process.argv.slice(2);
if (!args[0]) throw new Error('Build output root is required');
const out = resolve(args[0]);
const recordAt = args.includes('--record') ? resolve(args[args.indexOf('--record') + 1]) : '';
const asserting = !args.includes('--no-assert');
const source = resolve(process.env.PROBE_RENDER_SRC || resolve(import.meta.dirname, '../..'));
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
(0, eval)(readFileSync(join(parts.core, 'lang', 'ru.js'), 'utf8'));
const {render} = await import(pathToFileURL(join(source, 'src/core/js/composition/index.mjs')).href);

const text = (value) => [{type: 'text', value}];
const p = (id, value) => ({id, type: 'content.paragraph', data: {content: text(value)}});
const h = (id, level, value) => ({id, type: 'content.heading', data: {level, content: text(value)}});
const note = (id, value) => ({id, type: 'content.alert', props: {status: 'info'}, slots: {default: [p(`${id}-p`, value)]}});
const button = (id, value) => ({id, type: 'element.button', data: {text: value}});
const blank = (id) => ({id, type: 'content.paragraph', data: {content: []}});
const spaces = (id) => ({id, type: 'content.paragraph', data: {content: [{type: 'text', value: '   '}, {type: 'break'}]}});
const long = 'Макет и текст — одно дерево блоков; абзац в две-три строки, чтобы поля было видно. '.repeat(2);
const document = {
  schema: 'simai.composition.document', schema_version: 1, id: 'edges', profile: 'ui-layout', locale: 'ru',
  root: {id: 'root', type: 'layout.page', slots: {default: [
    // Larena's starter page (msg-8deb8ea5): a section, an area, its untouched blank paragraph, then the author's heading.
    {id: 'starter', type: 'layout.section', slots: {default: [{id: 'starter-area', type: 'layout.area', slots: {default: [
      blank('starter-blank'), h('starter-h', 2, 'Тестовый документ из редактора'), p('starter-p', long), spaces('starter-spaces'), p('starter-last', 'Последний абзац области.'),
    ]}}]}},
    // A section's own blocks: heading first, a note last.
    {id: 'plain', type: 'layout.section', slots: {default: [h('plain-h', 2, 'Заголовок секции'), p('plain-p', long), blank('plain-blank'), p('plain-p2', long), note('plain-note', 'Заметка в конце секции.')]}},
    // A paragraph first, a heading last.
    {id: 'para', type: 'layout.section', slots: {default: [p('para-p', long), h('para-h3', 3, 'Подзаголовок'), p('para-p2', long), h('para-last', 3, 'Заголовок в конце')]}},
    // Columns in a section: a heading first in one, a note first in another (a note in a column), a paragraph last.
    {id: 'cols', type: 'layout.section', slots: {default: [{id: 'cols-c', type: 'layout.columns', props: {columns: 3}, slots: {columns: [
      {id: 'col-1', type: 'layout.area', slots: {default: [h('col-1-h', 3, 'Колонка'), p('col-1-p', long)]}},
      note('col-2-note', 'Заметка в колонке.'),
      {id: 'col-3', type: 'layout.area', slots: {default: [note('col-3-note', 'Заметка первой в области колонки.'), p('col-3-p', long), h('col-3-h', 4, 'Последний заголовок')]}},
    ]}}]}},
    // A container in a section, a heading first inside it (an area takes no layout block).
    {id: 'nest', type: 'layout.section', slots: {default: [
      {id: 'nest-box', type: 'layout.container', slots: {default: [h('nest-h', 2, 'Внутри контейнера'), p('nest-p', long)]}},
      p('nest-after', 'После контейнера.'),
    ]}},
    // A layout grid: each cell a heading or a note first.
    {id: 'grid', type: 'layout.section', slots: {default: [{id: 'grid-g', type: 'layout.grid', slots: {default: [
      h('grid-h', 3, 'Ячейка'), note('grid-note', 'Заметка в ячейке.'), p('grid-p', 'Абзац в ячейке.'),
    ]}}]}},
    // Element blocks in an area (ui-editor 675e645 B13): two buttons in a row, three in a row, a button after a paragraph and a paragraph after one.
    {id: 'buttons', type: 'layout.section', slots: {default: [{id: 'buttons-area', type: 'layout.area', slots: {default: [
      button('two-1', 'Первая'), button('two-2', 'Вторая'), p('buttons-p', long), button('three-1', 'Раз'), button('three-2', 'Два'), button('three-3', 'Три'), p('buttons-after', 'Абзац после кнопки.'), button('buttons-last', 'Последняя'),
    ]}}]}},
    // The same blocks with a host's own class on each (sf-editor-node, as sf-editor's canvas marks its blocks; desk return R1).
    {id: 'host', type: 'layout.section', slots: {default: [{id: 'host-area', type: 'layout.area', slots: {default: [
      p('host-before', 'Абзац перед кнопками.'), button('host-1', 'Первая'), button('host-2', 'Вторая'), p('host-p', 'Абзац после кнопок.'), button('host-3', 'Ещё'), note('host-note', 'Заметка после кнопки.'), p('host-last', 'Последний.'),
    ]}}]}},
    // A section drawn without a frame (width full, no columns): its blocks are its own children.
    {id: 'bare', type: 'layout.section', props: {width: 'full'}, slots: {default: [h('bare-h', 2, 'Секция без рамки'), p('bare-p', long), p('bare-last', 'Последний.')]}},
  ]}},
};
const BLANK_IDS = ['starter-blank', 'starter-spaces', 'plain-blank'];
const page = await render(document);
if (page.diagnostics.length) throw new Error(`render: ${JSON.stringify(page.diagnostics)}`);
// A host's class on the element blocks of the host area: the spacing must not depend on it.
page.html = page.html.replace(/<div class="flex" data-sf-composition-id="(host-[0-9])">/gu, '<div class="flex sf-editor-node" data-sf-composition-id="$1">');
if ((page.html.match(/sf-editor-node/gu) || []).length !== 3) throw new Error('host classes not placed');
const canvas = await render(document, {preview: true, options: {embedded: true, unknown: 'placeholder'}});

// The containers whose edges are cleared, as the sheet names them.
const CONTAINERS = '[data-sf-composition-part="content"], section[data-sf-composition-id], [data-sf-composition-area], .sf-composition-column, [data-sf-composition-part="content"].grid > .min-w-0:not([data-sf-composition-id])';

const html = (body, theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script>
<script src="/distr/core/lang/ru.js"></script>
<style>body{margin:0;background:var(--sf-surface-0)}</style></head><body>${body}</body></html>`;
const types = {'.js': 'text/javascript', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/page' || path === '/canvas') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(html(path === '/page' ? page.html : canvas.html, url.searchParams.get('theme')));
  }
  // The browser asks for a page icon once per origin; the probe has none to give.
  if (path === '/favicon.ico') {
    response.writeHead(204);
    return response.end();
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream', 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}));
const failures = [];
let passes = 0;
const check = (ok, message) => {
  if (!asserting) return;
  if (ok) passes += 1;
  else failures.push(message);
};
const record = {html: page.html.length, views: {}};
const settle = async (tab) => {
  await tab.waitForLoadState('load');
  await tab.evaluate(() => document.fonts.ready);
  // The utilities arrive through the Loader: wait until the section's padding and the grid are in.
  await tab.waitForFunction(() => {
    const section = document.querySelector('[data-sf-composition-id="plain"]');
    const grid = document.querySelector('.sf-composition-columns');
    return section && parseFloat(getComputedStyle(section).paddingTop) > 0 && grid && getComputedStyle(grid).display === 'grid';
  }, null, {timeout: 15000});
  await tab.waitForTimeout(300);
};

for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    for (let load = 1; load <= 3; load += 1) {
      const view = `${width}-${theme}-${load}`;
      const context = await browser.newContext({viewport: {width, height: 900}});
      const tab = await context.newPage();
      const errors = [];
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(`${message.text()} ${message.location()?.url ?? ''}`); });
      tab.on('pageerror', (error) => errors.push(String(error)));
      await tab.goto(`${origin}/page?theme=${theme}`);
      await settle(tab);
      const measured = await tab.evaluate(({CONTAINERS, BLANK_IDS}) => {
        const box = (element) => element.getBoundingClientRect();
        const style = (element) => getComputedStyle(element);
        const blanks = BLANK_IDS.map((id) => [id, document.querySelectorAll(`[data-sf-composition-id="${id}"]`).length]);
        const emptyP = [...document.querySelectorAll('p')].filter((element) => !element.textContent.trim() && !element.children.length).length;
        const edges = [];
        const gaps = [];
        for (const container of document.querySelectorAll(CONTAINERS)) {
          const children = [...container.children].filter((child) => style(child).display !== 'none');
          if (!children.length) continue;
          const name = container.getAttribute('data-sf-composition-id') || `${container.className || container.tagName}@${container.closest('[data-sf-composition-id]')?.getAttribute('data-sf-composition-id')}`;
          const own = box(container);
          const cs = style(container);
          const top = own.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop);
          const bottom = own.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom);
          const first = children[0];
          const last = children.at(-1);
          const label = (element) => element.getAttribute('data-sf-composition-id') || element.querySelector('[data-sf-composition-id]')?.getAttribute('data-sf-composition-id') || element.tagName.toLowerCase();
          edges.push({
            container: name,
            first: label(first), firstTag: first.tagName.toLowerCase(), firstMarginTop: parseFloat(style(first).marginTop), firstOffset: +(box(first).top - top).toFixed(2),
            last: label(last), lastTag: last.tagName.toLowerCase(), lastMarginBottom: parseFloat(style(last).marginBottom), lastOffset: +(bottom - box(last).bottom).toFixed(2),
            paddingTop: parseFloat(cs.paddingTop), paddingBottom: parseFloat(cs.paddingBottom),
            // A grid item (a column, a grid cell) or a flex row item is as tall as its row: its end is the row's, not its last block's.
            stretched: (() => { const parent = style(container.parentElement); return /grid/u.test(parent.display) || (/flex/u.test(parent.display) && !parent.flexDirection.startsWith('column')); })(),
          });
          for (let index = 1; index < children.length; index += 1) {
            gaps.push({container: name, pair: `${label(children[index - 1])}>${label(children[index])}`, space: +(box(children[index]).top - box(children[index - 1]).bottom).toFixed(2), left: +(box(children[index]).left - box(children[index - 1]).left).toFixed(2)});
          }
        }
        // Heading to section top on Larena's starter page: the section's padding alone.
        const starter = document.querySelector('[data-sf-composition-id="starter"]');
        const heading = document.querySelector('[data-sf-composition-id="starter-h"]');
        const starterSpace = +(box(heading).top - box(starter).top).toFixed(2);
        const sideways = document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;inline-size:var(--sf-space-1\\/3);block-size:var(--sf-text--space-bottom)';
        document.body.append(probe);
        const space13 = probe.getBoundingClientRect().width;
        const textSpace = probe.getBoundingClientRect().height;
        probe.remove();
        return {blanks, emptyP, edges, gaps, space13, textSpace, starterSpace, starterPadding: parseFloat(style(starter).paddingTop), sideways};
      }, {CONTAINERS, BLANK_IDS});
      record.views[view] = measured;
      for (const [id, count] of measured.blanks) check(count === 0, `${view}: blank paragraph ${id} printed ${count} node(s)`);
      check(measured.emptyP === 0, `${view}: ${measured.emptyP} empty p on the page`);
      for (const edge of measured.edges) {
        check(edge.firstMarginTop === 0 && Math.abs(edge.firstOffset) < 0.5, `${view}: ${edge.container} first ${edge.first} (${edge.firstTag}) margin-top ${edge.firstMarginTop}, starts ${edge.firstOffset} px below the content edge`);
        check(edge.lastMarginBottom === 0 && (edge.stretched || Math.abs(edge.lastOffset) < 0.5), `${view}: ${edge.container} last ${edge.last} (${edge.lastTag}) margin-bottom ${edge.lastMarginBottom}, ends ${edge.lastOffset} px above the content edge`);
      }
      // Element blocks: one group of buttons 8 apart (C105 H5, --sf-space-1/3); a paragraph and a button the text's block space apart.
      const gap = (pair) => measured.gaps.find((entry) => entry.container === 'buttons-area' && entry.pair === pair)?.space;
      for (const pair of ['two-1>two-2', 'three-1>three-2', 'three-2>three-3']) check(Math.abs(gap(pair) - measured.space13) < 0.5, `${view}: buttons ${pair} ${gap(pair)} px apart, the group gap is ${measured.space13}`);
      const hostGap = (pair) => measured.gaps.find((entry) => entry.container === 'host-area' && entry.pair === pair)?.space;
      check(Math.abs(hostGap('host-1>host-2') - measured.space13) < 0.5, `${view}: host-classed buttons ${hostGap('host-1>host-2')} px apart, the group gap is ${measured.space13}`);
      for (const pair of ['host-2>host-p', 'host-3>host-note', 'host-before>host-1']) check(Math.abs(hostGap(pair) - measured.textSpace) < 0.5, `${view}: host-classed ${pair} ${hostGap(pair)} px apart, the text block space is ${measured.textSpace}`);
      for (const pair of ['two-2>buttons-p', 'buttons-p>three-1', 'three-3>buttons-after', 'buttons-after>buttons-last']) check(Math.abs(gap(pair) - measured.textSpace) < 0.5, `${view}: ${pair} ${gap(pair)} px apart, the text block space is ${measured.textSpace}`);
      check(Math.abs(measured.starterSpace - measured.starterPadding) < 0.5, `${view}: starter heading ${measured.starterSpace} px below the section top, padding ${measured.starterPadding}`);
      check(!measured.sideways, `${view}: the page scrolls sideways`);
      check(errors.length === 0, `${view}: console ${errors.join(' | ')}`);
      // The editor's canvas keeps every blank paragraph, so it can be typed in.
      await tab.goto(`${origin}/canvas?theme=${theme}`);
      await settle(tab);
      const kept = await tab.evaluate((ids) => ids.map((id) => [id, document.querySelectorAll(`p[data-sf-composition-id="${id}"]`).length]), BLANK_IDS);
      record.views[view].canvasBlanks = kept;
      for (const [id, count] of kept) check(count === 1, `${view}: canvas lost blank paragraph ${id}`);
      await context.close();
    }
  }
}
await browser.close();
server.close();
if (recordAt) writeFileSync(recordAt, `${JSON.stringify(record, null, 2)}\n`);
if (!asserting) {
  console.log(`composition-edges-gb31: recorded ${Object.keys(record.views).length} views${recordAt ? ` to ${recordAt}` : ''}`);
} else if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure}`);
  console.log(`composition-edges-gb31: ${failures.length} failure(s), ${passes} pass`);
  process.exitCode = 1;
} else {
  console.log(`composition-edges-gb31: ok, ${passes} pass`);
}
