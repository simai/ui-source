import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// component.buttons 1.24.0, owner decision 2026-12-10 «D + B» (ui-control
// study 2026-12-08-button-long-label): a label that stands alone in a button
// narrower than its words stands in the middle within its own inset, and a
// word wider than that wraps. The browser probe button-long-label measures it.
test('D + B: the long-label rule of a label that stands alone', () => {
  const sheet = read('src/component/buttons/scss/_css__buttons_custom.scss');
  const alone = ':not(.sf-button--truncate):has(> .sf-button-text-container):not(:has(> :not(.sf-button-text-container, .sf-button-spinner--overlay)))';
  assert.ok(sheet.includes(`.sf-button:where(${alone}) {\n  justify-content: center;\n}`), 'the label stands in the middle of its button');
  const label = `:where(.sf-button${alone}) > .sf-button-text-container {`;
  assert.ok(sheet.includes(`${label}\n  display: block;\n  min-inline-size: 0;\n  overflow-wrap: break-word;\n}`), 'the fallback floor and the wrap inside a word');
  // The floor: the label may take the button's border box, so its own
  // inset is the least inset; never anywhere or hyphens (both lower the least
  // content size and would narrow a row that does not fit).
  assert.match(sheet, /@supports \(min-inline-size: calc-size\(min-content, size\)\) \{\s*:where\(\.sf-button[^{]+\) > \.sf-button-text-container \{\s*min-inline-size: calc-size\(min-content, min\(size, 100% \+ var\(--sf-button--padding-inline-start\) \+ var\(--sf-button--padding-inline-end\)\)\);\s*\}\s*\}/u);
  // 1.25.0 (option B) adds hyphens for a measured label only (sf-button--hyphens), in its own block after this one.
  const block = sheet.slice(sheet.indexOf('/* A label wider than its button'), sheet.indexOf('/* A word wider than its button breaks'));
  assert.ok(block.length > 200, 'the D + B block is found');
  assert.doesNotMatch(block, /overflow-wrap:\s*anywhere|hyphens:\s*auto|word-break:\s*break-all/u);
  assert.equal(JSON.parse(read('src/component/buttons/passport.json')).version, '1.25.2'); // 1.25.2: no false «needs aria-label» while the words come; // 1.25.0: option B hyphens on top; 1.25.1: aria-disabled forced colours
});
