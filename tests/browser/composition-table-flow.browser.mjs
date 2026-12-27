#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--record file.json] [--no-assert] [--shots folder]
//
// The space under a table in a Document's flow (Larena msg-2d3e8da5), on the
// built sheets (core.css, utility.full.css), at 1440, 500 and 390 px, LTR and
// RTL, in both looks (frame, stripe), with a caption and without:
//   - in an area, a section without a frame and a column, a block after a
//     table stands the text's block space below it, as after a paragraph and
//     as after a plain <table>; a heading and a list keep their larger margin;
//   - a last table has no margin, but at the outer edge of an embedded
//     Document, where it keeps it, as every block does;
//   - a margin utility on the block wins;
//   - not changed: the gaps of a framed section, a container and a grid cell;
//     a table in a card, a note, details; a table in a content.document, in a
//     page or a region without a section; an author's HTML table; a scroll
//     wrapper that is no table block; a table outside a Document.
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
const SHEETS = ['core/core/css/core.css', 'core/core/css/utility.full.css'].map((path) => join(out, path));
for (const sheet of SHEETS) if (!existsSync(sheet)) throw new Error(`build asset not found: ${sheet}`);
const {render} = await import(pathToFileURL(resolve(import.meta.dirname, '../../src/core/js/composition/index.mjs')).href);

const text = (value) => [{type: 'text', value}];
const p = (id) => ({id, type: 'content.paragraph', data: {content: text('A paragraph of the text.')}});
const h = (id, level) => ({id, type: 'content.heading', data: {level, content: text(`Heading of level ${level}`)}});
const list = (id) => ({id, type: 'content.list', slots: {items: [{id: `${id}-1`, type: 'content.list-item', data: {content: text('Item')}}]}});
const LOOKS = {};
for (const look of ['frame', 'stripe']) for (const caption of [false, true]) {
  LOOKS[`${look}${caption ? ', caption' : ''}`] = (id) => ({id, type: 'content.table',
    data: {rows: [[text('Name'), text('Value')], [text('One'), text('1')]], ...(caption ? {caption: text('Caption')} : {})},
    props: {header: 'row', ...(look === 'stripe' ? {look} : {})}});
}
const area = (id, ...children) => ({id, type: 'layout.area', slots: {default: children}});
const section = (props, ...children) => ({id: 's', type: 'layout.section', props, slots: {default: children}});
const BARE = {width: 'full', padding_y: 2};
const page = (...children) => ({id: 'root', type: 'layout.page', slots: {default: children}});
const drawn = async (root, options = {}, profile = 'ui-layout') => {
  const result = await render({schema: 'simai.composition.document', schema_version: 1, id: 'table', profile, locale: 'en', root}, {options});
  if (!result.html || result.diagnostics.length) throw new Error(`render: ${JSON.stringify(result.diagnostics)}`);
  return result.html;
};

// The next block's space is compared with the same markup whose table stands
// without its wrapper and its classes: the plain table of a text. The boxes
// here are the wrapper's; the space inside it, from the table's own bottom, is
// table-gap-m0.browser.mjs.
const plainTable = (html) => html.replace(/<div class="(?:table-frame|overflow-x-auto)" data-sf-composition-id="t"><table class="[^"]*">([\s\S]*?)<\/table><\/div>/u, '<table data-sf-composition-id="t">$1</table>');

const failures = [];
let passes = 0;
const check = (ok, message) => { if (!asserting) return; if (ok) passes += 1; else failures.push(message); };
const near = (a, b) => Math.abs(a - b) < 0.5;
const record = {};
if (shotsAt) mkdirSync(shotsAt, {recursive: true});
const browser = await chromium.launch({channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}));

for (const width of [1440, 500, 390]) for (const dir of ['ltr', 'rtl']) {
  const tab = await browser.newPage({viewport: {width, height: 900}});
  await tab.setContent(`<!doctype html><html lang="en" dir="${dir}" class="theme-light"><head><meta charset="utf-8"></head><body style="margin:0"></body></html>`);
  for (const path of SHEETS) await tab.addStyleTag({path});
  const measure = (html) => tab.evaluate((html) => {
    document.body.innerHTML = `<main>${html}<div data-after>After</div><div data-space style="block-size:var(--sf-text--space-bottom)"></div></main>`;
    const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const round = (value) => +value.toFixed(2);
    const table = document.querySelector('[data-sf-composition-id="t"]');
    const next = box('[data-sf-composition-id="next"]');
    return {
      margin: parseFloat(getComputedStyle(table).marginBottom),
      next: next ? round(next.top - table.getBoundingClientRect().bottom) : null,
      after: round(box('[data-after]').top - table.getBoundingClientRect().bottom),
      space: round(box('[data-space]').height),
    };
  }, html);
  for (const [look, table] of Object.entries(LOOKS)) {
    const at = `${width} ${dir} ${look}`;
    const keep = async (name, html) => (record[`${at}: ${name}`] = await measure(html));
    const t = table('t');

    // The flow: a table followed by a block.
    const places = {
      area: (...blocks) => page(section(BARE, area('a', ...blocks))),
      'framed area': (...blocks) => page(section({width: 'normal'}, area('a', ...blocks))),
      section: (...blocks) => page(section(BARE, ...blocks)),
      column: (...blocks) => page(section(BARE, {id: 'c', type: 'layout.columns', props: {columns: 2}, slots: {columns: [area('c1', ...blocks), area('c2', p('x'))]}})),
    };
    for (const [place, put] of Object.entries(places)) {
      const html = await drawn(put(p('before'), t, p('next')));
      if (shotsAt && place === 'area' && dir === 'ltr' && !look.includes('caption')) {
        await measure(html);
        await tab.screenshot({path: join(shotsAt, `table-${look}-${width}.png`), clip: {x: 0, y: 0, width, height: 260}});
      }
      const seen = await keep(`${place}, paragraph after`, html);
      check(seen.space > 0 && near(seen.next, seen.space), `${at}: ${place}: a paragraph stands ${seen.next} px under the table, the text's block space is ${seen.space}`);
    }
    for (const [name, block] of Object.entries({h2: h('next', 2), h3: h('next', 3), list: list('next'), table: {...t, id: 'next'}})) {
      const html = await drawn(places.area(p('before'), t, block));
      const seen = await keep(`area, ${name} after`, html);
      const plain = await measure(plainTable(html));
      seen.plain = plain.next;
      check(near(seen.next, plain.next) && seen.next >= seen.space - 0.5, `${at}: ${name} stands ${seen.next} px under the table, ${plain.next} under a plain one`);
    }
    // A last table: cleared, but at the outer edge of an embedded Document.
    const last = await keep('area, last', await drawn(places.area(p('before'), t)));
    check(last.margin === 0, `${at}: a last table has a margin of ${last.margin}`);
    const outer = await keep('embedded, last', await drawn(page(section({width: 'full', padding_y: 0}, area('a', p('before'), t))), {embedded: true}));
    check(near(outer.after, outer.space), `${at}: the host's block stands ${outer.after} px under a last table of an embedded Document, ${outer.space} expected`);
    // A utility on the block wins.
    const own = await keep('m-bottom-0', (await drawn(places.area(p('before'), t, p('next')))).replace(/class="(table-frame|overflow-x-auto)"/u, 'class="$1 m-bottom-0"'));
    check(own.margin === 0 && near(own.next, 0), `${at}: m-bottom-0 on the block leaves ${own.next} px`);

    // What the rule does not reach.
    const guards = {
      'framed section': await drawn(page(section({width: 'normal'}, p('before'), t, p('next')))),
      container: await drawn(page(section(BARE, {id: 'b', type: 'layout.container', slots: {default: [t, p('next')]}}))),
      'grid cell': await drawn(page(section(BARE, {id: 'g', type: 'layout.grid', slots: {default: [t, p('next')]}}))),
      card: await drawn(places.area({id: 'k', type: 'content.card', slots: {default: [t, p('next')]}})),
      note: await drawn(places.area({id: 'k', type: 'content.alert', slots: {default: [t, p('next')]}})),
      details: await drawn(places.area({id: 'k', type: 'content.details', data: {summary: text('More')}, props: {open: true}, slots: {default: [t, p('next')]}})),
      'content.document': await drawn({id: 'root', type: 'content.document', slots: {default: [t, p('next')]}}, {}, 'structured-content'),
      'page without a section': await drawn(page(t, p('next'))),
      region: await drawn({id: 'root', type: 'layout.regions', slots: {regions: [{id: 'm', type: 'layout.region', props: {name: 'main', landmark: 'main'}, slots: {default: [t, p('next')]}}]}}),
    };
    const alone = (await drawn(page(t))).replace(/^<main[^>]*>|<\/main>$/gu, '');
    guards['outside a Document'] = `${alone}<p data-sf-composition-id="next">Next</p>`;
    guards['in an author\'s HTML'] = `<div data-sf-composition-area=""><div data-sf-composition-id="html">${alone}<p data-sf-composition-id="next">Next</p></div></div>`;
    guards['a wrapper with no table of its own'] = `<div data-sf-composition-area=""><div class="overflow-x-auto" data-sf-composition-id="t"><pre>code</pre></div><p data-sf-composition-id="next">Next</p></div>`;
    for (const [name, html] of Object.entries(guards)) {
      const seen = await keep(`guard, ${name}`, html);
      check(seen.margin === 0, `${at}: ${name}: the table block has a margin of ${seen.margin}`);
    }
  }
  await tab.close();
}
await browser.close();
if (recordAt) writeFileSync(recordAt, `${JSON.stringify(record, null, 1)}\n`);
if (!asserting) console.log(`composition-table-flow: recorded ${Object.keys(record).length} views`);
else if (failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure}`);
  console.log(`composition-table-flow: ${failures.length} failure(s), ${passes} pass`);
  process.exitCode = 1;
} else console.log(`composition-table-flow: ok, ${passes} pass`);
