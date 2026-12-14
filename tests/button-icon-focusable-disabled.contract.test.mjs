// sf-button-icon 1.15.0, focusable-disabled (WAI-ARIA APG «Focusability of
// disabled controls»; desk N2 on sf-editor 1.13): the source holds the shape
// the browser probe tests/browser/button-icon-focusable-disabled.browser.mjs
// measures on the built bytes in three engines.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

test('the setting is declared, off by default, beside disabled, and the manifest and meta follow', () => {
  const component = json('src/smart/button-icon/component.json');
  const keys = Object.keys(component.settings);
  assert.equal(component.version, '1.15.0');
  assert.deepEqual({type: component.settings['focusable-disabled'].type, default: component.settings['focusable-disabled'].default}, {type: 'boolean', default: false});
  assert.equal(keys.indexOf('focusable-disabled'), keys.indexOf('disabled') + 1);
  assert.match(component.settings['focusable-disabled'].summary, /aria-disabled="true"/u);
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.15.0')));
  const manifest = json('src/smart/button-icon/smart.manifest.json');
  assert.equal(manifest.version, '1.15.0');
  assert.match(read('src/smart/button-icon/meta.mjs'), /"focusable-disabled": \{/u);
});

test('the template says aria-disabled in place of disabled only with both settings and never while loading', () => {
  const template = read('src/smart/button-icon/js/templates/default.js');
  assert.match(template, /const softDisabled = Boolean\(disabled && context\.focusableDisabled && !loading\);/u);
  assert.match(template, /\?disabled=\$\{\(disabled && !softDisabled\) \|\| loading\}/u);
  assert.match(template, /aria-disabled=\$\{softDisabled \? 'true' : nothing\}/u);
  // A link that is off has no href; focusable-disabled gives it a tab stop.
  assert.match(template, /tabindex=\$\{softDisabled \? '0' : nothing\}/u);
});

test('the host stops the click in capture while it is focusable-disabled, and patches the state without a redraw', () => {
  const element = read('src/smart/button-icon/index.js');
  assert.match(element, /^  'focusable-disabled',$/mu, 'not forwarded to the native button');
  assert.match(element, /softDisabled\(\) \{\n\s+return Boolean\(this\.disabled && this\.focusableDisabled && !this\.loading\);/u);
  assert.match(element, /event\.preventDefault\(\);\n\s+event\.stopImmediatePropagation\(\);/u);
  assert.match(element, /this\.addEventListener\('click', this\._softDisabledGuard, true\);/u);
  assert.match(element, /this\.removeEventListener\('click', this\._softDisabledGuard, true\);/u);
  assert.match(element, /const directPatchAttributes = \['disabled', 'focusable-disabled',/u);
});

test('the class sheet draws aria-disabled as disabled and keeps the focus ring, and names GrayText for it in forced colours', () => {
  const css = read('src/component/icon-buttons/scss/_css_icon_buttons.scss');
  assert.match(css, /\.sf-icon-button:is\(:disabled, \[aria-disabled="true"\]\):not\(\.sf-icon-button-state-loading:not\(\.disabled\)\) \{/u);
  assert.match(css, /\.sf-icon-button:not\(:disabled\):not\(\.disabled\):focus-visible \{/u);
  assert.match(read('src/component/icon-buttons/scss/_css_icon_buttons_custom.scss'), /\.sf-icon-button\[aria-disabled="true"\] \{\n\s+cursor: default;/u);
  // Forced colours (desk B1, round 2): the browser draws only :disabled in
  // GrayText, so aria-disabled names it on the frame and the glyph.
  const sheet = read('src/component/icon-buttons/scss/_css_icon_buttons.scss');
  const forced = sheet.slice(sheet.lastIndexOf('@media (forced-colors: active) {'));
  assert.match(forced, /\.sf-icon-button\.sf-icon-button\.sf-icon-button\.sf-icon-button\[aria-disabled="true"\] \{\n\s+color: GrayText;\n\s+border-color: GrayText;/u);
  assert.match(forced, /\[aria-disabled="true"\] \.sf-icon \{\n\s+color: GrayText;/u);
});

test('the docs describe it', () => {
  const docs = read('src/smart/button-icon/docs/docs.md');
  assert.match(docs, /^- `focusable-disabled` \(1\.15\.0\)/mu);
  assert.match(docs, /disabled focusable-disabled/u);
});

test('the class name tooltip leaves the text of sf-button-icon\'s own tooltip alone (the reason on keyboard focus)', () => {
  const tip = read('src/component/icon-buttons/js/_name-tooltip.js');
  assert.match(tip, /function syncMadeTip\(button\) \{\n\s+const id = button\?\.getAttribute\?\.\('data-tooltip'\);\n\s+if \(!id\) return;\n(?:\s+\/\/.*\n)+\s+if \(button\.parentElement\?\.closest\(SKIP_HOSTS\)\) return;/u);
  assert.equal(json('src/component/icon-buttons/passport.json').version, '1.22.2');
});
