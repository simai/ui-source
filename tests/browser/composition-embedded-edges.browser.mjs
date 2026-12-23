#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--record file.json] [--no-assert] [--shots folder]
//
// The outer edges of a Document embedded in a host's page (Larena
// msg-32433831), on the built sheets (core.css, utility.full.css and the code
// and table sheets, linked), at 1440 and 390 px, LTR and RTL:
//   - the host draws the page inside its own (render options.embedded) under a
//     title and over a next block, in three places: a grid cell of a regions
//     layout, a flex column (a documentation page), the plain block flow;
//   - the first section has padding_y 0, no background, no frame: its first
//     block (h2, h3, list) keeps its own space under the title, the last
//     block (paragraph, list, table, quote, h2, h3, code) its own space below,
//     with an area in the section and without. The oracle is the same markup
//     with its composition attributes renamed, which no edge rule matches;
//   - everything else keeps its edges cleared: a section with padding, with
//     padding on some screens only, with a background, with a frame; an area
//     with padding; columns, grid cells and containers at the edge; the edges
//     between stacked zero-padding sections and between areas; a main region,
//     a page in a layout's outlet, a page that is not embedded;
//   - recorded: a host's m-bottom-1 / m-bottom-1/3 on the Document's wrapper.
//
// --no-assert records without asserting (a base pair).
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const args = process.argv.slice(2);
if (!args[0]) throw new Error('Build output root is required');
const out = resolve(args[0]);
const option = (name) => (args.includes(name) ? resolve(args[args.indexOf(name) + 1]) : '');
const recordAt = option('--record');
const shotsAt = option('--shots');
const asserting = !args.includes('--no-assert');
const SHEETS = ['core/core/css/core.css', 'core/core/css/utility.full.css', 'component/component/highlight/css/highlight.css'].map((path) => join(out, path));
for (const sheet of SHEETS) if (!existsSync(sheet)) throw new Error(`build asset not found: ${sheet}`);
const {render} = await import(pathToFileURL(resolve(import.meta.dirname, '../../src/core/js/composition/index.mjs')).href);

const text = (value) => [{type: 'text', value}];
const p = (id, value = 'A paragraph of the text.') => ({id, type: 'content.paragraph', data: {content: text(value)}});
const h = (id, level) => ({id, type: 'content.heading', data: {level, content: text(`Heading of level ${level}`)}});
const list = (id) => ({id, type: 'content.list', slots: {items: [1, 2].map((n) => ({id: `${id}-${n}`, type: 'content.list-item', data: {content: text(`Item ${n}`)}}))}});
const BLOCKS = {
  p, list, h2: (id) => h(id, 2), h3: (id) => h(id, 3),
  table: (id) => ({id, type: 'content.table', data: {rows: [[text('Name'), text('Value')], [text('One'), text('1')]]}, props: {header: 'row'}}),
  quote: (id) => ({id, type: 'content.quote', slots: {default: [p(`${id}-p`, 'Quoted words.')]}}),
  code: (id) => ({id, type: 'content.code', data: {code: 'const a = 1;\n'}, props: {lang: 'js'}}),
};
const area = (id, children, props) => ({id, type: 'layout.area', ...(props ? {props} : {}), slots: {default: children}});
const ZERO = {width: 'full', padding_y: 0};
const section = (id, children, props = ZERO) => ({id, type: 'layout.section', props, slots: {default: children}});
const page = (...sections) => ({id: 'root', type: 'layout.page', slots: {default: sections}});
const drawn = async (root, options = {embedded: true}) => {
  const result = await render({schema: 'simai.composition.document', schema_version: 1, id: 'edges', profile: 'ui-layout', locale: 'en', root}, {options});
  if (!result.html || result.diagnostics.length) throw new Error(`render: ${JSON.stringify(result.diagnostics)}`);
  return result.html;
};
// The same markup, out of every edge rule's reach. A table's wrapper takes its
// space from the composition sheet too, so there the plain table stands with
// its own margin, as in the text a page held before.
const unruled = (html) => html.replaceAll('data-sf-composition-', 'data-plain-')
  .replace(/<div class="table-frame"( data-plain-id="[^"]*")><table class="table">([\s\S]*?)<\/table><\/div>/gu, '<table$1>$2</table>');

const HOSTS = {
  // A site page: the article is a grid cell, the footer the next cell.
  grid: (html) => `<div class="container p-y-2"><div class="sf-composition-regions"><div class="sf-composition-regions-grid"><main class="sf-composition-region" data-sf-region-placement="block"><article><h1 data-title>Page title</h1>${html}</article></main><footer class="sf-composition-region" data-sf-region-placement="block" data-next><p>Footer</p></footer></div></div></div>`,
  // A documentation page: the article is an item of a flex column, the pager the next one.
  flex: (html) => `<div class="container p-y-2"><div class="flex-1 min-w-0 flex flex-col gap-2"><div><article><h1 data-title>Page title</h1>${html}</article></div><nav data-next>Previous, next</nav></div></div>`,
  flow: (html) => `<div class="container p-y-2"><h1 data-title>Page title</h1>${html}<div data-next>The host's next block</div></div>`,
};

const cases = [];
const edge = async (name, root) => cases.push({name, kind: 'edge', html: await drawn(root)});
for (const first of ['h2', 'h3', 'list']) await edge(`first ${first}, area`, page(section('s', [area('a', [BLOCKS[first]('first'), p('last')])])));
for (const last of ['p', 'list', 'table', 'quote', 'h2', 'h3', 'code']) await edge(`last ${last}, area`, page(section('s', [area('a', [p('first'), BLOCKS[last]('last')])])));
await edge('h2 and list, no area', page(section('s', [h('first', 2), p('mid'), list('last')])));
await edge('two sections', page(section('s1', [area('a1', [h('first', 2), p('in-1')])]), section('s2', [area('a2', [h('in-2', 2), p('last')])])));
await edge('three sections, no area', page(section('s1', [h('first', 3), p('in-1')]), section('s2', [h('in-2', 2), p('in-3')]), section('s3', [h('in-4', 2), h('last', 3)])));
await edge('two areas', page(section('s', [area('a1', [h('first', 2), p('in-1')]), area('a2', [h('in-2', 2), p('last')])])));

const both = [h('first', 2), p('last')];
const guard = async (name, root, options) => cases.push({name, kind: 'guard', html: await drawn(root, options)});
await guard('padding 2', page(section('s', [area('a', both)], {width: 'full', padding_y: 2})));
await guard('padding 0, 4 from lg', page(section('s', [area('a', both)], {width: 'full', padding_y: {xs: 0, lg: 4}})));
await guard('padding 4, 0 from lg', page(section('s', [area('a', both)], {width: 'full', padding_y: {xs: 4, lg: 0}})));
for (const background of ['surface', 'container', 'accent']) await guard(`background ${background}`, page(section('s', [area('a', both)], {...ZERO, background})));
await guard('framed, padding 0', page(section('s', both, {width: 'normal', padding_y: 0})));
await guard('framed, padding 0, area', page(section('s', [area('a', both)], {width: 'normal', padding_y: 0})));
await guard('unset section', page(section('s', [area('a', both)], {})));
await guard('area with padding', page(section('s', [area('a', both, {padding: 2})])));
await guard('columns', page(section('s', [{id: 'c', type: 'layout.columns', props: {columns: 2}, slots: {columns: [area('c1', both), area('c2', [list('l2'), h('h2', 3)])]}}])));
await guard('grid', page(section('s', [{id: 'g', type: 'layout.grid', slots: {default: [h('g1', 2), BLOCKS.quote('g2'), list('g3')]}}])));
await guard('container', page(section('s', [{id: 'b', type: 'layout.container', slots: {default: both}}])));
await guard('padded, zero, padded', page(section('s1', [h('x1', 2), p('x2')], {width: 'full', padding_y: 2}), section('s2', [area('a', both)]), section('s3', [h('x3', 2), p('x4')], {width: 'full', padding_y: 2})));
await guard('main region', {id: 'root', type: 'layout.regions', slots: {regions: [{id: 'm', type: 'layout.region', props: {name: 'main', landmark: 'main'}, slots: {default: [section('s', [area('a', both)])]}}]}});
await guard('not embedded', page(section('s', [area('a', both)])), {});
// A layout prints its outlet as <div data-sf-outlet> around the page's own markup.
cases.push({name: 'page in an outlet', kind: 'guard', html: `<div data-sf-composition-landmark="main" data-sf-composition-id="layout"><div data-sf-outlet="" data-sf-composition-id="outlet">${await drawn(page(section('s', [area('a', both)])))}</div></div>`});

const CONTAINERS = '[data-sf-composition-part="content"], section[data-sf-composition-id], [data-sf-composition-area], .sf-composition-column, [data-sf-composition-part="content"].grid > .min-w-0:not([data-sf-composition-id])';
const failures = [];
let passes = 0;
const check = (ok, message) => { if (!asserting) return; if (ok) passes += 1; else failures.push(message); };
const near = (a, b) => Math.abs(a - b) < 0.5;
const record = {};
if (shotsAt) mkdirSync(shotsAt, {recursive: true});

const browser = await chromium.launch({channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}));
for (const width of [1440, 390]) {
  for (const dir of ['ltr', 'rtl']) {
    const tab = await browser.newPage({viewport: {width, height: 900}});
    await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" class="theme-light"><head><meta charset="utf-8"><style>body{margin:0}</style></head><body></body></html>`);
    for (const path of SHEETS) await tab.addStyleTag({path});
    const measure = (html) => tab.evaluate(({html, CONTAINERS}) => {
      document.body.innerHTML = html;
      const box = (element) => element.getBoundingClientRect();
      const round = (value) => +value.toFixed(2);
      const at = (id) => document.querySelector(`[data-sf-composition-id="${id}"], [data-plain-id="${id}"]`);
      const [first, last] = [at('first'), at('last')];
      const title = box(document.querySelector('[data-title]')).bottom;
      const next = box(document.querySelector('[data-next]')).top;
      const blocks = [...document.querySelectorAll('[data-sf-composition-id], [data-plain-id]')];
      return {
        above: first && round(box(first).top - title),
        below: last && round(next - box(last).bottom),
        // Every block's place under the title: what stands between the edges.
        tops: Object.fromEntries(blocks.map((element) => [element.getAttribute('data-sf-composition-id') ?? element.getAttribute('data-plain-id'), round(box(element).top - title)])),
        total: round(next - title),
        edges: [...document.querySelectorAll(CONTAINERS)].filter((element) => element.children.length).map((element) => ({
          of: element.getAttribute('data-sf-composition-id') ?? element.className,
          first: element.firstElementChild.getAttribute('data-sf-composition-id'), start: parseFloat(getComputedStyle(element.firstElementChild).marginTop),
          last: element.lastElementChild.getAttribute('data-sf-composition-id'), end: parseFloat(getComputedStyle(element.lastElementChild).marginBottom),
        })),
      };
    }, {html, CONTAINERS});
    for (const [host, wrap] of Object.entries(HOSTS)) {
      for (const {name, kind, html} of cases) {
        const label = `${width} ${dir} ${host}: ${name}`;
        const drawnAs = await measure(wrap(html));
        if (shotsAt && dir === 'ltr' && host === 'grid' && name === 'two sections') await tab.screenshot({path: join(shotsAt, `two-sections-${width}.png`)});
        const row = {above: drawnAs.above, below: drawnAs.below, total: drawnAs.total, tops: drawnAs.tops, edges: drawnAs.edges};
        if (kind === 'edge') {
          const plain = await measure(wrap(unruled(html)));
          row.plain = {above: plain.above, below: plain.below};
          check(near(drawnAs.above, plain.above), `${label}: the first block stands ${drawnAs.above} px under the title, the plain text ${plain.above}`);
          check(near(drawnAs.below, plain.below), `${label}: the next block stands ${drawnAs.below} px under the last one, after plain text ${plain.below}`);
          for (const suffix of ['m-bottom-1', 'm-bottom-1/3']) {
            const worked = await measure(wrap(html.replace('<div data-sf-composition-landmark', `<div class="${suffix}" data-sf-composition-landmark`)));
            row[suffix] = worked.below;
          }
        }
        // Every edge is cleared but the Document's two outer ones.
        for (const {of, first, start, last, end} of drawnAs.edges) {
          if (!(kind === 'edge' && first === 'first')) check(start === 0, `${label}: ${of} starts with ${first}, margin ${start}`);
          if (!(kind === 'edge' && last === 'last')) check(end === 0, `${label}: ${of} ends with ${last}, margin ${end}`);
        }
        record[label] = row;
      }
    }
    await tab.close();
  }
}
await browser.close();
if (recordAt) writeFileSync(recordAt, `${JSON.stringify(record, null, 1)}\n`);
if (!asserting) console.log(`composition-embedded-edges: recorded ${Object.keys(record).length} views`);
else if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure}`);
  console.log(`composition-embedded-edges: ${failures.length} failure(s), ${passes} pass`);
  process.exitCode = 1;
} else console.log(`composition-embedded-edges: ok, ${passes} pass`);
