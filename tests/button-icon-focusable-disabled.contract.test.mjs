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
  assert.equal(component.version, '1.15.1');
  assert.deepEqual({type: component.settings['focusable-disabled'].type, default: component.settings['focusable-disabled'].default}, {type: 'boolean', default: false});
  assert.equal(keys.indexOf('focusable-disabled'), keys.indexOf('disabled') + 1);
  assert.match(component.settings['focusable-disabled'].summary, /aria-disabled="true"/u);
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.15.0')));
  const manifest = json('src/smart/button-icon/smart.manifest.json');
  assert.equal(manifest.version, '1.15.1');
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

test('the host stops the click in capture while it is focusable-disabled, and the template alone writes the state', () => {
  const element = read('src/smart/button-icon/index.js');
  assert.match(element, /^  'focusable-disabled',$/mu, 'not forwarded to the native button');
  assert.match(element, /softDisabled\(\) \{\n\s+return Boolean\(this\.disabled && this\.focusableDisabled && !this\.loading\);/u);
  assert.match(element, /event\.preventDefault\(\);\n\s+event\.stopImmediatePropagation\(\);/u);
  assert.match(element, /this\.addEventListener\('click', this\._softDisabledGuard, true\);/u);
  assert.match(element, /this\.removeEventListener\('click', this\._softDisabledGuard, true\);/u);
  // 1.15.1: written past lit, the state stood wrong after the next drawing
  // (smart-patched-state.contract.test.mjs).
  assert.match(element, /const directPatchAttributes = \['title', 'tooltip'\];/u);
  assert.doesNotMatch(element, /button\.disabled = /u);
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

test('component.buttons names GrayText for aria-disabled in forced colours, as icon-buttons does (1.25.1)', () => {
  // sf-button hands the host's aria-disabled to its native button (aria-* pass
  // through: not a setting, not data-*), so the class rule reaches the element.
  const element = read('src/smart/button/index.js');
  assert.doesNotMatch(element, /^  "aria-disabled",$/mu, 'aria-disabled must stay forwarded to the native button');
  assert.match(element, /host\?\.forwardHostAttributes\(button, \{/u);
  const sheet = read('src/component/buttons/scss/_css__buttons.scss');
  const states = sheet.slice(sheet.indexOf('@layer sf.states {'));
  const forced = states.slice(states.indexOf('@media (forced-colors: active) {'));
  const block = forced.slice(0, forced.indexOf('\n  }\n'));
  assert.match(block, /(?:\.sf-button){7}\[aria-disabled="true"\]:not\(\.sf-button-state-loading:not\(\.disabled\)\) \{\n\s+color: GrayText;\n\s+border-color: GrayText;\n\s+\}/u);
  assert.match(block, /(?:\.sf-button){7}\[aria-disabled="true"\]:not\(\.sf-button-state-loading:not\(\.disabled\)\) :is\(\.sf-icon, \.sf-button-shortcut\) \{\n\s+color: GrayText;\n\s+\}/u);
  // The label of a loading button is never repainted, disabled or not (desk
  // round 2): the loading look keeps it transparent under the spinner.
  assert.match(block, /(?:\.sf-button){7}\[aria-disabled="true"\]:not\(\.sf-button-state-loading\) \.sf-button-text-container \{\n\s+color: GrayText;\n\s+\}/u);
  // A loading button keeps its look (C36), as in every disabled-look rule of
  // the sheet: no aria-disabled GrayText rule in the forced block skips the
  // loading exception (an sf-button href says aria-disabled while it loads).
  const ariaRules = block.match(/^\s*[^\n{]*\[aria-disabled="true"\][^\n{]*\{/gmu) || [];
  assert.ok(ariaRules.length >= 4, 'the forced block holds the aria-disabled rules');
  for (const rule of ariaRules) {
    assert.match(rule, /\[aria-disabled="true"\]:not\(\.sf-button-state-loading(?::not\(\.disabled\))?\)/u, rule.trim());
    // A rule that paints the label skips every loading button, .disabled too.
    if (/sf-button-text-container/u.test(rule)) assert.match(rule, /\[aria-disabled="true"\]:not\(\.sf-button-state-loading\) /u, rule.trim());
  }
  // In Chromium the ring stays the system's focus colour (desk N1, measured:
  // Highlight); Firefox draws it in GrayText. No text says it follows
  // currentColor everywhere.
  for (const path of ['src/component/buttons/scss/_css__buttons.scss', 'src/component/buttons/docs/docs.md', 'src/component/icon-buttons/scss/_css_icon_buttons.scss', 'src/component/icon-buttons/docs/docs.md']) {
    assert.doesNotMatch(read(path), /currentColor`? and follows/u, path);
  }
  for (const path of ['src/component/buttons/docs/docs.md', 'src/component/icon-buttons/docs/docs.md']) {
    assert.match(read(path), /focus ring stays the\s+system's focus colour \(`Highlight`\) in Chromium/u, path);
  }
  assert.equal(json('src/component/buttons/passport.json').version, '1.26.0'); // 1.25.2: no false «needs aria-label» while the words come;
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
