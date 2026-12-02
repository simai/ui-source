// sf-settings 1.13.1 (group build 22 integration; DEV msg-bac72305d4b442618943,
// Docara reader preferences): the panel look draws option icons and setting
// icons in the slot of the option's colour circle. Measured in a browser in
// tests/browser/settings-swatch.browser.mjs (the icons-modal cases).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const panel = read('src/smart/settings/js/templates/panel.js');
const css = read('src/smart/settings/scss/_smart__settings.scss');
const docs = read('src/smart/settings/docs.md');
const manifest = JSON.parse(read('src/smart/settings/component.json'));

test('a row leads with its circle, else its icon, else the kept slot in a list where another row has one', () => {
  assert.match(panel, /function lead\(row\) \{\n\s+if \(row\.swatch\) return html`<span class="sf-settings-row-swatch"[^\n]+\n\s+if \(row\.icon\) return icon\(row\.icon, 'sf-settings-row-icon'\);\n\s+return row\.leads \? html`<span class="sf-settings-row-swatch-place" aria-hidden="true"><\/span>` : nothing;/u);
  assert.match(panel, /const leads = rows\.some\(\(row\) => row\.swatch \|\| row\.icon\);/u);
  assert.match(panel, /swatch: swatches\[at\], icon: swatches\[at\] \? '' : iconName\(option\.icon\),/u, 'the circle wins over an option icon');
  assert.match(panel, /disabled: Boolean\(item\.disabled\), icon: iconName\(item\.icon\),/u, 'a switch draws its setting icon');
  assert.match(panel, /listOf\(key, 'group', '', withLeads\(switches\), context\)/u);
});

test('a choice and a fields list draw the setting icon before their label; a range before its name', () => {
  assert.match(panel, /\?hidden=\$\{rows\.every\(\(row\) => row\.hidden\)\}>\$\{labelIcon\(item\)\}\$\{item\.text\}<\/div>/u);
  assert.match(panel, /\$\{label \? labelIcon\(item\) : nothing\}\$\{label\}\$\{caption\}/u);
  assert.match(panel, /\$\{iconName\(item\.icon\) \? icon\(iconName\(item\.icon\), 'sf-settings-row-icon'\) : nothing\}<span class="sf-settings-row-text">/u);
});

test('the slot is the row\'s line square; the label keeps its line; sizes from the systems only', () => {
  assert.match(css, /\.sf-settings-row-icon \{[^}]*inline-size: var\(--sf-settings-panel--line\);\n\s+block-size: var\(--sf-settings-panel--line\);/u);
  assert.match(css, /\.sf-settings-panel-label-icon \{[^}]*--sf-icon--font-size: var\(--sf-text-height-1\\\/2\);[^}]*inline-size: var\(--sf-settings-panel--line\);\n\s+block-size: var\(--sf-text-height-1\\\/2\);/u);
  assert.doesNotMatch(css.slice(css.indexOf('.sf-settings-row-icon {'), css.indexOf('/* The check (C106 (2))')), /\d+px|#[0-9a-f]{3,8}\b|color:/iu, 'no raw sizes and no colour in the geometry block');
});

test('the icon is a step paler than its name and takes the row\'s ink (C107)', () => {
  assert.match(css, /\.sf-settings-row-icon,\n\s+\.sf-settings-panel-label-icon \{\n\s+--sf-icon--color: var\(--sf-on-surface-variant\);/u);
  // GB25 (C08): the chosen option's icon takes its ink; a checked field row has no fill.
  assert.match(css, /\.sf-settings-row--option\[data-checked\] \.sf-settings-row-icon \{\n\s+--sf-icon--color: var\(--sf-on-primary-container\);/u);
  assert.match(css, /\.sf-settings-row\[data-disabled\] :is\(\.sf-settings-row-icon, \.sf-settings-row-check\) \{\n\s+--sf-icon--color: var\(--sf-on-surface-disabled\);/u);
});

test('documented; the version and its decision line (1.13.2 after it, GB23 C452)', () => {
  assert.match(docs, /В виде `panel` значки рисуются там же, где в меню/u);
  assert.equal(manifest.version, '1.13.4'); // GB25: C08 // GB23 F4: the pin is plain (C458); GB23 C452 is 1.13.2
  assert.ok(manifest['x-decisions'].some((line) => /^version 1\.13\.1 \(2026-11-29, group build 22 integration; DEV msg-bac72305d4b442618943/u.test(line)));
  assert.deepEqual(Object.keys(manifest['css-variables']), ['--sf-settings-panel-width', '--sf-settings-panel-height']);
});
