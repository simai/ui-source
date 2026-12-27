// The space under a table is the text's block space, once (Larena 1.7.142 on
// GB40). A striped table in a Document is <div class="overflow-x-auto"><table
// class="table table-stripe m-0">, and the wrapper has the space
// (composition-host-canvas.contract.test.mjs). .table set a margin of its own
// in the utilities' layer, as heavy as .m-0 and after it in the built sheet,
// so .m-0 lost and the table's 16 stood inside the wrapper over the wrapper's
// 16 (12 on a phone): 32 and 28 px. The boxes are measured in
// tests/browser/table-gap-m0.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gmu, '');
const depthOne = (css, open) => {
  // The declarations of a block itself, without those of the rules in it.
  let depth = 1;
  let own = '';
  for (let at = css.indexOf(open) + open.length; depth && at < css.length; at += 1) {
    if (css[at] === '{' && css[at - 1] !== '#') depth += 1;
    else if (css[at] === '}' && depth > 1) depth -= 1;
    else if (css[at] === '}') break;
    else if (depth === 1) own += css[at];
  }
  return own;
};

test('the utility .table says nothing of its outer margin, so any margin utility on it holds', () => {
  const sheet = read('src/utility/table/default/scss/_sf_css__table.scss').replace(/#\{([^}]*)\}/gu, '$1');
  assert.match(sheet, /@layer sf\.utilities \{/u);
  const own = depthOne(sheet, '\n    .table {');
  assert.match(own, /inline-size: 100%;/u, 'the .table block is read');
  assert.doesNotMatch(own, /margin/u);
});

test('a bare table takes the text\'s block space from the base, under every utility', () => {
  const sheet = read('src/core/scss/_sf_css__typograpy.scss');
  const rule = /\n {2}p,\s*table,\s*ol,\s*ul,\s*q,\s*blockquote \{[^}]*margin-bottom: var\(\s*--sf-text--space-bottom\s*\);/u;
  const at = sheet.search(rule);
  assert.ok(at > sheet.indexOf('@layer sf.base {'));
  assert.ok(at < sheet.indexOf('@layer sf.utilities {'));
  const order = read('src/core/scss/_sf_layer_order.scss').match(/@layer ([^;]+);/u)[1].split(',').map((name) => name.trim());
  assert.ok(order.indexOf('sf.base') < order.indexOf('sf.utilities'));
});
