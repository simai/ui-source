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
  // Hyphens and the room together, and only where calc-size() keeps the room
  // (acceptance R1: without it the label shrank to a sliver in WebKit).
  assert.ok(block.includes(`@supports (min-inline-size: calc-size(min-content, size)) {\n  ${label}\n    min-inline-size: calc(100% + var(--sf-button--padding-inline-start) + var(--sf-button--padding-inline-end));\n    -webkit-hyphens: auto;\n    hyphens: auto;\n    hyphenate-limit-chars: 6 3 3;\n  }\n}`), 'hyphens and the room under calc-size support');
  assert.equal((block.match(/^\s+hyphens: auto;$/gmu) ?? []).length, 1, 'no hyphens outside the @supports block');
  // Every hyphens declaration of the sheet sits under the measured class.
  const rules = [...sheet.matchAll(/([^{}]+)\{[^{}]*\bhyphens:\s*auto/gu)].map((match) => match[1]);
  assert.ok(rules.length >= 1);
  for (const selector of rules) assert.match(selector, /sf-button--hyphens/u, `hyphens outside the measured class: ${selector.trim()}`);
});

test('option B: sf-button measures its own label and writes the class', () => {
  const helper = read('src/component/buttons/js/label-hyphens.js');
  assert.ok(helper.includes(`export const LABEL_ALONE = '.sf-button${ALONE}';`), 'the same label as the sheet');
  assert.match(helper, /export function forcesWord\(label\)/u);
  const measure = read('src/core/js/word-break.js');
  assert.match(helper, /import \{breaksWord\} from '\.\.\/\.\.\/\.\.\/core\/js\/word-break\.js';/u);
  assert.match(measure, /height < line \* 1\.5\) return false/u, 'a label on one line is not measured further');
  assert.match(helper, /if \(!label\?\.isConnected \|\| !canHyphenate\(\)\) return false;/u, 'no class where calc-size() is missing');
  const element = read('src/smart/button/index.js');
  assert.match(element, /import \{ forcesWord \} from "\.\.\/\.\.\/component\/buttons\/js\/label-hyphens\.js";/u);
  // 1.20.2: the watch moved into the module, one for every element that breaks
  // a word (tests/overflow-wrap.contract.test.mjs runs it).
  assert.match(measure, /const measureNextFrame = \(\) => measureTogether\(watch, read, write\);/u, 'at most one change a frame, in one pass with every other label');
  assert.match(measure, /new ResizeObserver\(measureNextFrame\)/u, 'the observer asks and writes nothing itself');
  assert.match(element, /label: \(\) => this\.hyphenLabel\(\),\n\s+breaks: forcesWord,/u);
  assert.match(element, /hyphenLabel\(\) \{\n\s*if \(this\.truncates\(\)\) return null;/u, 'a cut label is never hyphenated');
  const template = read('src/smart/button/js/templates/default.js');
  assert.ok(template.includes("context.hyphens && context.overflow !== 'truncate' ? 'sf-button--hyphens' : ''"));
  const passport = JSON.parse(read('src/component/buttons/passport.json'));
  assert.equal(passport.version, '1.26.0'); // 1.25.2: no false «needs aria-label» while the words come; // 1.25.1: aria-disabled GrayText in forced colours
  assert.ok(passport.files.includes('src/component/buttons/js/label-hyphens.js'));
  assert.equal(JSON.parse(read('src/smart/button/component.json')).version, '1.20.2'); // 1.20.1: aria-disabled stops the click (desk N1 of GB35)
  assert.equal(JSON.parse(read('src/smart/button/smart.manifest.json')).version, '1.20.2'); // 1.20.1: aria-disabled stops the click (desk N1 of GB35)
  const journal = JSON.parse(read('contracts/changes/journal.json'));
  assert.ok(journal.records.some((record) => record.id === 'behaviour-button-forced-hyphen'));
});
