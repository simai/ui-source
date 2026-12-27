#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--no-assert]
//
// The space under a table (utility.table 1.9.1; Larena 1.7.142 on GB40): in a
// striped table's scroll wrapper the table kept a margin of its own over m-0,
// so documents showed 32 px at 1440 and 28 at 390. Measured from the table's
// own bottom edge, not the wrapper's, on the built sheets, with the utilities
// in both orders (the Loader brings them as classes are met): the full sheet,
// and the margin sheet before and after the table's. At 1440 and 390, light
// and dark, in both looks and bare, in four places:
//   - before a paragraph: the space under a paragraph there;
//   - before a heading: the space between a paragraph and that heading;
//   - last in its area: none; a bare table outside a Document keeps its space;
//   - before another table: the space under a paragraph.
// --no-assert records without asserting (a base pair).
import {existsSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const asserting = !process.argv.includes('--no-assert');
const out = resolve(process.argv[2]);
const at = (path) => { const file = join(out, path); if (!existsSync(file)) throw new Error(`build asset not found: ${file}`); return readFileSync(file, 'utf8'); };
const core = at('core/core/css/core.css');
const full = at('core/core/css/utility.full.css');
// One utility's rule again after the full sheet: the order the Loader can give.
const again = {
  'full sheet': '',
  'margin last': '@layer sf.utilities{.m-0{margin:var(--sf-space-0)}}',
  'table last': (() => {
    // The whole .table block of the built sheet, again after .m-0.
    const found = /\n\s*\.table\s*\{/u.exec(full);
    if (!found) throw new Error('the .table rule is not in the full sheet');
    const blocks = [...full.matchAll(/\n\s*\.table\s*\{([^{}]*)/gu)].map((match) => match[1].slice(0, match[1].lastIndexOf(';') + 1));
    return `@layer sf.utilities{${blocks.map((own) => `.table{${own}}`).join('')}}`;
  })(),
};
const {render} = await import(pathToFileURL(resolve(import.meta.dirname, '../../src/core/js/composition/index.mjs')).href);

const text = (value) => [{type: 'text', value}];
const p = (id) => ({id, type: 'content.paragraph', data: {content: text('A paragraph of the text.')}});
const h = (id) => ({id, type: 'content.heading', data: {level: 2, content: text('Heading')}});
const table = (id, look) => ({id, type: 'content.table', data: {rows: [[text('Name'), text('Value')], [text('One'), text('1')]]}, props: {header: 'row', ...(look === 'stripe' ? {look} : {})}});
const drawn = async (...blocks) => {
  const result = await render({schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'ui-layout', locale: 'en', root: {id: 'root', type: 'layout.page', slots: {default: [
    {id: 's', type: 'layout.section', props: {width: 'full', padding_y: 2}, slots: {default: [{id: 'a', type: 'layout.area', slots: {default: blocks}}]}}]}}});
  if (!result.html || result.diagnostics.length) throw new Error(`render: ${JSON.stringify(result.diagnostics)}`);
  return result.html;
};
const bare = (html) => html.replace(/<div class="(?:table-frame|overflow-x-auto)" data-sf-composition-id="(\w+)"><table class="[^"]*">([\s\S]*?)<\/table><\/div>/gu, '<table class="table" data-sf-composition-id="$1">$2</table>');

const failures = [];
let checks = 0;
const check = (ok, what) => { checks += 1; if (!ok) failures.push(what); };
const near = (a, b) => Math.abs(a - b) < 0.5;
const browser = await chromium.launch({channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}));
for (const width of [1440, 390]) for (const theme of ['light', 'dark']) for (const [order, extra] of Object.entries(again)) {
  const tab = await browser.newPage({viewport: {width, height: 900}});
  const errors = [];
  tab.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  tab.on('pageerror', (error) => errors.push(String(error)));
  await tab.setContent(`<!doctype html><html lang="en" class="theme-${theme}"><head><meta charset="utf-8"></head><body style="margin:0"></body></html>`);
  for (const content of [core, full, extra]) if (content) await tab.addStyleTag({content});
  // From the bottom of the block's own box (a table: the table, not its
  // wrapper) to the next block, or to the end of the area.
  const gap = (html) => tab.evaluate((html) => {
    document.body.innerHTML = `<main>${html}</main>`;
    const block = document.querySelector('[data-sf-composition-id="t"]');
    const own = block.querySelector('table') ?? block;
    const next = document.querySelector('[data-sf-composition-id="next"]');
    const area = document.querySelector('[data-sf-composition-id="a"]');
    const end = next ? next.getBoundingClientRect().top : area.getBoundingClientRect().bottom - parseFloat(getComputedStyle(area).paddingBottom);
    return +(end - own.getBoundingClientRect().bottom).toFixed(2);
  }, html);
  const under = {
    'before a paragraph': await gap(await drawn(p('t'), p('next'))),
    'before a heading': await gap(await drawn(p('t'), h('next'))),
    last: await gap(await drawn(p('x'), p('t'))),
  };
  under['before a table'] = under['before a paragraph'];
  check(under['before a paragraph'] > 0, `${width} ${order}: a paragraph has a space under it`);
  for (const look of ['frame', 'stripe', 'bare']) {
    const t = table('t', look);
    const put = async (...blocks) => { const html = await drawn(...blocks); return look === 'bare' ? bare(html) : html; };
    const seen = {
      'before a paragraph': await gap(await put(t, p('next'))),
      'before a heading': await gap(await put(t, h('next'))),
      last: await gap(await put(p('x'), t)),
      'before a table': await gap(await put(t, table('next', look))),
    };
    for (const [place, value] of Object.entries(seen)) {
      check(near(value, under[place]), `${width} ${theme} ${order} ${look}, ${place}: ${value} px under the table, ${under[place]} under a paragraph`);
      if (!asserting) console.log(`${width} ${theme} ${order} ${look}, ${place}: ${value} (paragraph ${under[place]})`);
    }
  }
  // A bare table in a text outside a Document, and one with m-0.
  const plain = (own) => `<div><table class="${own}" data-sf-composition-id="t"><tbody><tr><td>One</td></tr></tbody></table><p data-sf-composition-id="next">Next</p></div>`;
  const alone = await gap(plain('table'));
  check(near(alone, under['before a paragraph']), `${width} ${theme} ${order}: a bare table outside a Document has ${alone} px under it`);
  const none = await gap(plain('table m-0'));
  check(near(none, 0), `${width} ${theme} ${order}: m-0 on a bare table leaves ${none} px`);
  check(!errors.length, `${width} ${theme} ${order}: console ${errors.join(' | ')}`);
  await tab.close();
}
await browser.close();
if (asserting && failures.length) {
  for (const failure of failures) console.log(`FAIL ${failure}`);
  console.log(`table-gap-m0: RED, ${failures.length} of ${checks}`);
  process.exit(1);
}
console.log(`table-gap-m0: ${asserting ? 'ok' : `recorded, ${failures.length} would fail`}, ${checks} checks`);
