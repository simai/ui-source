import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// component.buttons 1.25.0 and sf-button 1.20.0, owner decision 2026-12-10,
// option B (ui-control board/decisions.md): hyphenate only a label whose
// longest word is wider than the button. The browser probe
// button-forced-hyphen measures it on the built bytes.
const ALONE = ':not(.sf-button--truncate):has(> .sf-button-text-container):not(:has(> :not(.sf-button-text-container, .sf-button-spinner--overlay)))';

test('option B: hyphens only under sf-button--hyphens, on a label that stands alone', () => {
  const sheet = read('src/component/buttons/scss/_css__buttons_custom.scss');
  const block = sheet.slice(sheet.indexOf('/* A word wider than its button breaks'), sheet.indexOf('/* The split button'));
  assert.ok(block.length > 200, 'the option B block is found');
  const label = `:where(.sf-button.sf-button--hyphens${ALONE}) > .sf-button-text-container {`;
  assert.ok(block.includes(`${label}\n  -webkit-hyphens: auto;\n  hyphens: auto;\n  hyphenate-limit-chars: 6 3 3;\n}`), 'hyphens on the measured label');
  assert.ok(block.includes(`@supports (min-inline-size: calc-size(min-content, size)) {\n  ${label}\n    min-inline-size: calc(100% + var(--sf-button--padding-inline-start) + var(--sf-button--padding-inline-end));\n  }\n}`), 'the label keeps the room D gives it');
  // Every hyphens declaration of the sheet sits under the measured class.
  const rules = [...sheet.matchAll(/([^{}]+)\{[^{}]*\bhyphens:\s*auto/gu)].map((match) => match[1]);
  assert.ok(rules.length >= 1);
  for (const selector of rules) assert.match(selector, /sf-button--hyphens/u, `hyphens outside the measured class: ${selector.trim()}`);
});

test('option B: sf-button measures its own label and writes the class', () => {
  const helper = read('src/component/buttons/js/label-hyphens.js');
  assert.ok(helper.includes(`export const LABEL_ALONE = '.sf-button${ALONE}';`), 'the same label as the sheet');
  assert.match(helper, /export function forcesWord\(label\)/u);
  assert.match(helper, /height < line \* 1\.5\) return false/u, 'a label on one line is not measured further');
  const element = read('src/smart/button/index.js');
  assert.match(element, /import \{ forcesWord \} from "\.\.\/\.\.\/component\/buttons\/js\/label-hyphens\.js";/u);
  assert.match(element, /new ResizeObserver\(\(\) => this\.measureHyphens\(\)\)/u);
  assert.match(element, /hyphenLabel\(\) \{\n\s*if \(this\.truncates\(\)\) return null;/u, 'a cut label is never hyphenated');
  const template = read('src/smart/button/js/templates/default.js');
  assert.ok(template.includes("context.hyphens && context.overflow !== 'truncate' ? 'sf-button--hyphens' : ''"));
  const passport = JSON.parse(read('src/component/buttons/passport.json'));
  assert.equal(passport.version, '1.25.0');
  assert.ok(passport.files.includes('src/component/buttons/js/label-hyphens.js'));
  assert.equal(JSON.parse(read('src/smart/button/component.json')).version, '1.20.0');
  assert.equal(JSON.parse(read('src/smart/button/smart.manifest.json')).version, '1.20.0');
  const journal = JSON.parse(read('contracts/changes/journal.json'));
  assert.ok(journal.records.some((record) => record.id === 'behaviour-button-forced-hyphen'));
});
