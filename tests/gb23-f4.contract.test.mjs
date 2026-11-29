// Group build 23, block F4 (controls, menus and core words; r22 owner batch):
// the source holds the shape the browser probe tests/browser/gb23-f4.browser.mjs
// measures on the built bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('R14 (VL-113): the segmented track has a button radius, plate and segments concentric, square all square', () => {
  const css = read('src/component/button-group/scss/_css__button-group.scss');
  assert.match(css, /--sf-button-group--radius: var\(--sf-button-group--plate-radius\);/u);
  assert.match(css, /--sf-button-group--plate-inner-radius: max\(var\(--sf-a2\), calc\(var\(--sf-button-group--plate-radius\) - var\(--sf-button-group--padding\)\)\);/u);
  assert.match(css, /\.sf-button-group--radius-square \{\n\s+--sf-button-group--plate-radius: calc\(var\(--sf-px\) \* 0\);\n\s+--sf-button-group--plate-inner-radius: calc\(var\(--sf-px\) \* 0\);/u);
  assert.equal((css.match(/border-radius: var\(--sf-button-group--plate-inner-radius\);/gu) || []).length, 2, 'the segments and the plate');
});

test('C439: a pressed outline toggle has a primary frame and keeps its glyph outlined; ghost keeps the filled glyph', () => {
  const icon = read('src/component/icon-buttons/scss/_css_icon_buttons_custom.scss');
  const button = read('src/component/buttons/scss/_css__buttons_custom.scss');
  assert.match(icon, /\.sf-icon-button--outline:is\(\.sf-icon-button--on-surface, \.sf-icon-button--on-surface-variant, \.sf-icon-button--secondary\):is\(\.sf-icon-button--pressed, \[aria-pressed="true"\]\):not\(:disabled, \[aria-disabled="true"\]\):not\(\.disabled\) \{\n\s+--sf-icon-button--border-color: var\(--sf-primary\);/u);
  assert.match(button, /\.sf-button--outline:is\(\.sf-button--on-surface, \.sf-button--secondary\):is\(\.sf-button--pressed, \[aria-pressed="true"\]\):not\(:disabled, \[aria-disabled="true"\]\):not\(\.disabled\) \{\n\s+--sf-button--border-color: var\(--sf-primary\);/u);
  assert.match(icon, /^\.sf-icon-button:is\(\.sf-icon-button--ghost, \.sf-icon-button--link\):is\(\.sf-icon-button--on-surface, \.sf-icon-button--on-surface-variant, \.sf-icon-button--secondary\):is\(\.sf-icon-button--pressed, \[aria-pressed="true"\]\) \.sf-icon,$/mu);
  assert.match(button, /^\.sf-button:is\(\.sf-button--ghost, \.sf-button--link\):is\(\.sf-button--on-surface, \.sf-button--secondary\):is\(\.sf-button--pressed, \[aria-pressed="true"\]\) \.sf-icon,$/mu);
  assert.doesNotMatch(icon, /^\.sf-icon-button:is\(\.sf-icon-button--outline[^{]*\.sf-icon,$/mu);
});

test('C440: every .active state rule of buttons and icon buttons also reads aria-expanded="true", at the same specificity', () => {
  for (const path of ['src/component/buttons/scss/_css__buttons.scss', 'src/component/icon-buttons/scss/_css_icon_buttons.scss', 'src/component/icon-buttons/scss/_css_icon_buttons_custom.scss']) {
    const css = read(path).replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
    const bare = css.match(/\.active(?!, \[aria-expanded="true"\])/gu) || [];
    assert.equal(bare.length, 0, `${path}: .active without aria-expanded`);
    assert.ok(css.includes(':is(.active, [aria-expanded="true"])') || css.includes(':is(:active, .active, [aria-expanded="true"]'), path);
  }
});

test('C457 (R39): the settings pin is plain; a pinned one keeps the primary ink', () => {
  assert.match(read('src/smart/settings/js/templates/panel.js'), /class="sf-settings-row-pin" icon="push_pin" appearance="plain"\n\s+size=/u);
  const sheet = read('src/smart/settings/scss/_smart__settings.scss');
  const states = sheet.slice(sheet.indexOf('@layer sf.states {'));
  assert.match(states, /\.sf-settings-row\.sf-settings-row\[data-pinned\] > \.sf-settings-row-pin\.sf-settings-row-pin > (?:\.sf-icon-button){6}:not\(:disabled, \[aria-disabled="true"\]\) \{\n\s+--sf-icon--color: var\(--sf-primary\);/u, 'in sf.states, over plain\'s state rules');
});

test('C439: a pressed outline button keeps its glyph outlined in the templates too', () => {
  assert.match(read('src/smart/button-icon/js/templates/default.js'), /const keepsOutlinedGlyph = toggleLook \|\| ICON_BUTTON_LOOK\[appearance \|\| type\] === 'outline';[\s\S]*filled="\$\{filled \|\| \(!keepsOutlinedGlyph && /u);
  const button = read('src/smart/button/js/templates/default.js');
  assert.match(button, /const fillsPressedGlyph = \(appearance \|\| type\) !== 'outline';/u);
  assert.equal((button.match(/createIcon\((?:left|right)IconName, fillsPressedGlyph && /gu) || []).length, 2);
});

test('C449: the language menu without a search is sized by its rows; the panel width only with a search', () => {
  const index = read('src/smart/language/index.js');
  assert.match(read('src/smart/language/js/templates/default.js'), /width=\$\{context\.menuWidth\}/u);
  assert.match(index, /menuWidth: look === 'search' \? 'panel' : 'content',/u);
  assert.match(index, /entry\.search = \{placeholder: words\.search, empty: words\.empty\};\n\s+entry\.width = 'panel';/u);
});

test('SF.menu.open takes search and sets it before the menu opens', () => {
  const open = read('src/core/js/menu-open.js');
  assert.match(open, /const search = options\?\.search === true \? \{\} : \(options\?\.search && typeof options\.search === 'object' \? options\.search : null\);/u);
  assert.ok(open.indexOf('menu.search = search;') < open.indexOf('menu.openFor(anchor'), 'set before the opening');
});

test('L10N-F1: the skip link follows <html lang>', () => {
  const ds = read('src/core/js/display-settings.js');
  assert.match(ds, /import \{followLanguage, language, pageWord\} from '\.\/page-language\.js';/u);
  assert.match(ds, /followLanguage\(link, \(\) => \{\n\s+if \(link\.isConnected\) draw\(\);/u);
});

test('the said spans of sf-input stand at their containing block\'s start corner', () => {
  assert.match(read('src/component/inputs/scss/_css__inputs.scss'), /\.sf-input-count-said \{\n\s+position: absolute;\n(?:\s+\/\*[\s\S]*?\*\/\n)?\s+inset-block-start: 0;\n\s+inset-inline-start: 0;/u);
  assert.match(read('src/smart/input/js/templates/default.css'), /\.sf-input-caps-said \{\n\s+position: absolute;\n(?:\s+\/\*[\s\S]*?\*\/\n)?\s+inset-block-start: 0;\n\s+inset-inline-start: 0;/u);
});
