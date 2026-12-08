import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

import {
  clamp,
  formValue,
  formatNumber,
  inferPrecision,
  isEditableText,
  parseNumber,
  readNumber,
  roundTo,
  stepFrom,
} from '../src/smart/input-quantity/value.mjs';
import {FIELD_LADDER} from '../src/component/field-size.js';
import {retiredClassName} from '../src/core/js/utility-class-aliases.js';

// sf-quantity (owner, 2026-10-25): a number field with «−» and «+» over the class
// component quantity, for the integer fields of the property and data views.
// What a reader of the source cannot tell from one file is held here; the page
// itself is measured by tests/browser/quantity-smart.browser.mjs.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const source = read('src/smart/input-quantity/index.js');
const template = read('src/smart/input-quantity/js/templates/default.js');
const manifest = JSON.parse(read('src/smart/input-quantity/smart.manifest.json'));
const classSource = read('src/component/quantity/js/_quantity.js');
const sheet = read('src/component/quantity/scss/_css__quantity.scss');

test('quantity: typed text reads in the page\'s language, strictly', () => {
  const ru = {locale: 'ru', allowDecimal: true, allowNegative: true};
  assert.equal(parseNumber('2 567,5', ru), 2567.5, 'grouped, with the Russian comma');
  assert.equal(parseNumber('2.5', ru), 2.5, 'a point is a decimal mark on a Russian page too');
  assert.equal(parseNumber('1,234.5', {locale: 'en-US', allowDecimal: true}), 1234.5);
  assert.equal(parseNumber('1.234,5', {locale: 'de-DE', allowDecimal: true}), 1234.5, 'a German point groups');
  assert.equal(parseNumber('', ru), null, 'an empty box is nothing');
  for (const partial of ['-', ',', '-,']) assert.ok(Number.isNaN(parseNumber(partial, ru)), partial);
  for (const wrong of ['1,2,3', '12a', '1e3', '--1']) assert.ok(Number.isNaN(parseNumber(wrong, ru)), wrong);
  // An integer field takes no decimal mark, a field without a negative bound no minus.
  assert.ok(Number.isNaN(parseNumber('1,5', {locale: 'ru'})));
  assert.ok(Number.isNaN(parseNumber('-1', {locale: 'ru'})));
  // What can still become a number may be typed; nothing else may.
  for (const ok of ['', '-', '1,', '12 3']) assert.ok(isEditableText(ok, ru), ok);
  for (const no of ['a', '1,2,', '1-', '+1']) assert.ok(!isEditableText(no, ru), no);
  assert.ok(!isEditableText('1,', {locale: 'ru'}), 'no decimal mark in an integer field');
});

test('quantity: values are written back in the page\'s format and submitted with a point', () => {
  assert.equal(formatNumber(2567.5, {locale: 'ru', precision: 2}), '2 567,50');
  assert.equal(formatNumber(2026, {locale: 'ru', grouping: false}), '2026');
  assert.equal(formatNumber(null, {locale: 'ru'}), '');
  assert.equal(formValue(2567.5, 2), '2567.50');
  assert.equal(formValue(null, 2), '');
  assert.equal(roundTo(0.1 + 0.2, 1), 0.3);
  assert.equal(Object.is(roundTo(-0.001, 2), -0), false, 'no negative zero');
  assert.equal(inferPrecision('0.25'), 2);
  assert.equal(inferPrecision('1e-3'), 3);
  assert.equal(inferPrecision('5'), 0);
  assert.equal(readNumber(''), null);
  assert.equal(readNumber('x'), null);
  assert.equal(readNumber('-2.5'), -2.5);
});

test('quantity: a step lands inside the bounds, and an empty field starts from zero or the nearer bound', () => {
  const bounds = {step: 1, min: 0, max: 10, precision: 0};
  assert.equal(stepFrom(3, 1, bounds), 4);
  assert.equal(stepFrom(10, 1, bounds), 10, 'held at max');
  assert.equal(stepFrom(0, -1, bounds), 0, 'held at min');
  assert.equal(stepFrom(3, 10, bounds), 10, 'a page is clamped too');
  assert.equal(stepFrom(null, 1, bounds), 1);
  assert.equal(stepFrom(null, -1, bounds), 0);
  assert.equal(stepFrom(null, 1, {step: 1, min: 1, max: null}), 1, '«+» with min 1 gives 1, not 2');
  assert.equal(stepFrom(null, -1, {step: 1, min: null, max: -5}), -5);
  assert.equal(stepFrom(9.9, 1, {step: 0.1, max: 10, precision: 1}), 10);
  assert.equal(stepFrom(0.1, 2, {step: 0.1, precision: 1}), 0.3, 'no floating-point tail');
  assert.equal(clamp(5, null, null), 5);
});

test('quantity: it is a form field like sf-input, with the inherited value', () => {
  // Built from its component.json (standard 1.3.8 §4): the settings are the
  // manifest's, `error` is a dated alias of `invalid` (§17.2).
  assert.match(source, /base: InheritedValueField\(SfBaseElement\),/u);
  assert.match(source, /class SfQuantity extends ShownValidity\(FormField\(QuantityElement\)\)/u);
  const declared = JSON.parse(read('src/smart/input-quantity/component.json'));
  for (const prop of ['label', 'hint', 'placeholder', 'required', 'disabled', 'readonly', 'invalid', 'error-message', 'min', 'max', 'step', 'precision']) {
    assert.ok(declared.settings[prop], prop);
  }
  assert.ok(JSON.parse(read('src/smart/input-quantity/aliases.json')).aliases.some((row) => row.from === 'error' && row.to === 'invalid'));
  assert.match(source, /inheritedValue: \{attribute: 'inherited-value', default: ''\}/u);
  assert.match(source, /ariaLabel: \{attribute: 'aria-label', default: ''\}/u);
  assert.match(source, /get size\(\) \{ return ladderSize\(this\.getAttribute\('size'\)\); \}/u);
  assert.deepEqual(manifest.inputs.properties.size.enum, [...FIELD_LADDER]);
  assert.match(source, /createFieldContract\(this, \{\n      prefix: 'sf-quantity',/u);
  // The seams the inherited-value mixin asks for.
  for (const seam of ['inheritedOwnValue()', 'inheritedDisplayValue()', 'inheritedFocusTarget()', 'clearOwnValue()']) {
    assert.ok(source.includes(`  ${seam} {`), seam);
  }
  assert.match(source, /clearOwnValue\(\) \{\n    this\.writeValue\(null, 'reset', \{change: true\}\);/u);
  // C53 F3: the marker and its reset stand after the box, never inside it.
  assert.match(template, /renderInheritedSlot\(component, \{size: context\.size, disabled: !context\.interactive, className: 'sf-quantity-inherited'\}\)/u);
  // The form gets the number with a point from a hidden input; the box has no name.
  assert.match(template, /<input type="hidden" class="sf-quantity-value" name=\$\{context\.controlName\} value=\$\{context\.formValue\} \?disabled=\$\{context\.disabled\}>/u);
  const box = template.slice(template.indexOf('<input type="text"'), template.indexOf('${inheritedSlot}'));
  assert.doesNotMatch(box, /\sname=/u);
  assert.match(box, /\?required=\$\{field\.required\}/u);
});

test('quantity: the control is a WAI-ARIA spinbutton and the steppers are named buttons out of the tab order', () => {
  const box = template.slice(template.indexOf('<input type="text"'), template.indexOf('${inheritedSlot}'));
  assert.match(box, /role="spinbutton"/u);
  for (const attribute of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext', 'aria-invalid', 'aria-describedby', 'aria-labelledby']) {
    assert.ok(box.includes(`${attribute}=`), attribute);
  }
  assert.match(box, /inputmode=\$\{context\.precision > 0 \? 'decimal' : 'numeric'\}/u);
  const stepper = template.slice(template.indexOf('<button type="button"'), template.indexOf('</button>'));
  // Out of the tab order; only the trash of the remove mode (C122) is in it.
  assert.match(stepper, /tabindex=\$\{trash \? '0' : '-1'\}/u);
  assert.match(stepper, /aria-label=\$\{trash \? context\.removeLabel : down \? context\.decrementLabel : context\.incrementLabel\}/u);
  assert.match(stepper, /aria-controls=\$\{trash \? nothing : field\.controlId\}/u);
  assert.match(template, /const trash = down && context\.removeShown;/u);
  assert.match(stepper, /\?disabled=\$\{!context\.interactive \|\| reached\}/u);
  // The words are the class component's, in both languages, in the language
  // files (standard 1.3.8 §11); the labels default to them.
  const en = JSON.parse(read('src/smart/input-quantity/lang/en.json')).runtime;
  const ru = JSON.parse(read('src/smart/input-quantity/lang/ru.json')).runtime;
  assert.deepEqual([en.decrement, en.increment], ['Decrease value', 'Increase value']);
  assert.deepEqual([ru.decrement, ru.increment], ['Уменьшить значение', 'Увеличить значение']);
  const settings = JSON.parse(read('src/smart/input-quantity/component.json')).settings;
  assert.equal(settings['decrement-label']['default-from'], 'runtime.decrement');
  assert.equal(settings['increment-label']['default-from'], 'runtime.increment');
  // The APG keys.
  for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'Escape']) {
    assert.ok(source.includes(key), key);
  }
  assert.deepEqual(manifest.accessibility.keyboard, ['Tab', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', 'Escape']);
  assert.equal(manifest.accessibility.role, 'spinbutton');
  // A pointer press keeps the focus where it was; a held stepper repeats.
  assert.match(source, /onStepMouseDown\(event\) \{\n    event\.preventDefault\(\);/u);
  assert.match(source, /const REPEAT_DELAY = 400;\nconst REPEAT_INTERVAL = 60;/u);
  // The click that follows a pointer press is the same press.
  assert.match(source, /if \(event\.detail > 0\) return;/u);
});

test('quantity: input and change on the host with one detail shape; the box\'s own events stop', () => {
  assert.match(source, /this\.dispatchEvent\(new CustomEvent\(type, \{\n      bubbles: true,\n      composed: true,\n      detail: \{value: this\.value, text: this\.text, name: this\.name, source\},/u);
  assert.match(source, /onNativeInput\(event\) \{\n    event\.stopPropagation\(\);/u);
  assert.match(source, /onNativeChange\(event\) \{\n    event\.stopPropagation\(\);/u);
  // Set from code is not a change.
  const setValue = source.slice(source.indexOf('  setValue(next) {'), source.indexOf('  // ---- The form'));
  assert.ok(setValue.length > 40, 'the setter is found');
  assert.doesNotMatch(setValue, /dispatchEvent|_emit/u);
  // A hold sends input per step and one change when it ends.
  assert.match(source, /this\.stepBy\(direction, 'button', \{change: false\}\)/u);
  assert.match(source, /stopHold\(\) \{[\s\S]*?this\.commitChange\('button'\);/u);
  // The manifest says the events the source sends, change canonical, in the axes table.
  assert.deepEqual(Object.keys(manifest.events).sort(), ['change', 'input', 'sf-field-reset', 'sf-field:reset', 'sf-input-quantity-remove', 'sf-quantity-remove']);
  assert.equal(manifest.events.change.canonical, true);
  assert.deepEqual(manifest.events.change.payload, manifest.events.input.payload);
  assert.deepEqual(Object.keys(manifest.events.change.payload.properties), ['value', 'text', 'name', 'source']);
  const axes = JSON.parse(read('contracts/public-api-axes.json')).change_event.controls;
  assert.ok(axes.includes('input-quantity'));
});

test('quantity: it draws the class markup, and the class binder leaves it alone', () => {
  for (const part of ['sf-quantity-label', 'sf-quantity-text', 'sf-quantity-required', 'sf-quantity-wrap', 'sf-quantity-count']) {
    assert.ok(template.includes(part), part);
  }
  // The quiet neutral ghost (C15, QT-04); secondary was retired.
  assert.match(template, /const STEPPER = 'sf-quantity-count sf-icon-button sf-icon-button--icon sf-icon-button--ghost sf-icon-button--on-surface sf-icon-button--on-surface-variant sf-icon-button--size-1\/3';/u);
  assert.doesNotMatch(template, /sf-icon-button--secondary/u);
  assert.doesNotMatch(read('src/component/quantity/js/_quantity.js'), /sf-icon-button--secondary/u);
  assert.match(template, /`sf-quantity--size-\$\{context\.size\}`/u);
  // The layout utilities are those the class constructor applies.
  const utility = JSON.parse(read('src/component/quantity/json/quantity.utility.json'));
  // The template writes each of them by its current name (journal class-c212-alignment). The
  // hint map holds current names too since component.quantity 1.10.2; `current` stays so that
  // a retired name coming back into the map is read as its twin and caught by the next line.
  const current = (name) => retiredClassName(name)?.to || name;
  const classes = (hints) => hints.map((hint) => hint.match(/\(\.([^)]+)\)/u)?.[1]).filter(Boolean).map(current).join(' ');
  assert.equal(classes(utility['.sf-quantity']), 'flex flex-col flex-nowrap content-main-start');
  assert.ok(template.includes(`root: '${classes(utility['.sf-quantity'])}'`));
  assert.ok(template.includes(`wrap: '${classes(utility['.sf-quantity .sf-quantity-wrap'])}'`));
  assert.ok(template.includes(`count: '${classes(utility['.sf-quantity .sf-quantity-count'])}'`));
  // No sheet of its own beyond the inherited value's: the class sheet draws it.
  assert.doesNotMatch(source, /import '\.\/scss/u);
  assert.match(classSource, /function isSmartOwned\(root\) \{\n  return Boolean\(root\.closest\?\.\(tagSelector\('sf-input-quantity'\)\)\);/u);
  assert.match(classSource, /if \(!isSmartOwned\(root\)\) bindQuantity\(root\);/u);
  assert.match(classSource, /node\.matches\?\.\(QUANTITY_SELECTOR\) && !isSmartOwned\(node\)/u);
  // The help and error line the Smart field draws has its rule in the class sheet.
  assert.match(sheet, /\.sf-quantity \.sf-quantity-hint-text-wrap \{/u);
  assert.match(sheet, /\.sf-quantity\.error \.sf-quantity-hint-text-wrap \{\n  --sf-quantity-hint-text-wrap--color: var\(--sf-error\);/u);
});

test('quantity: the loader knows it and asks for what it draws with', () => {
  const rule = read('src/smart/input-quantity/rule.js');
  assert.match(rule, /SF\.RuleLoader\['cl-input-quantity'\] = \{\n  tags: \['sf-input-quantity', 'sf-quantity'\],/u);
  assert.match(rule, /\{ name: 'quantity' \},\n    \{ name: 'icons' \},\n    \{ name: 'icon-buttons' \},/u);
  assert.match(read('src/core/js/rule.src.js'), /import '\.\.\/\.\.\/smart\/input-quantity\/rule\.js';/u);
  assert.deepEqual(manifest.composition.uses, ['component.icon-buttons', 'component.icons', 'component.inputs', 'component.quantity', 'smart.help-mark']);
});

// The public variables (2026-10-25): nine on the class sheet, each read with the
// value it drew before as its fallback, so a page that sets none sees no change.
// The states write the internal names, so hover, error and disabled still show.
test('quantity: the public variables wrap the values the class sheet drew before', () => {
  const contract = JSON.parse(read('src/core/contracts/public-variables.v1.json'));
  const entry = contract.components.find((one) => one.component === 'quantity');
  assert.equal(entry.selector, '.sf-quantity');
  // Nine from 2026-10-25, and the invalid state's own (standard 1.3.8 §6).
  assert.equal(entry.variables.length, 10);
  for (const variable of entry.variables) assert.equal(variable.since, variable.state ? '2026-10-27' : '2026-10-25', variable.name);
  for (const line of [
    '--sf-quantity-wrap--background-color: var(--sf-quantity-background-color, var(--sf-transparent));',
    '--sf-quantity-wrap--border: var(--sf-quantity-border-width, var(--sf-px)) solid;',
    '--sf-quantity-wrap--border-color: var(--sf-quantity-border-color, var(--sf-outline));',
    '--sf-quantity-wrap--border-start-start-radius: var(--sf-quantity-radius, var(--sf-radius--ui));',
    // The class component keeps its gap; sf-input-quantity's steppers hug the number (C53 F2, D1 of its review).
    '--sf-quantity-wrap--gap: var(--sf-quantity-gap, var(--sf-space-2));',
    '--sf-quantity-wrap--gap: var(--sf-quantity-gap, calc(var(--sf-px) * 0));',
    '--sf-quantity-input--color: var(--sf-quantity-color, var(--sf-on-surface));',
    '--sf-icon-button--border-start-start-radius: var(--sf-quantity-stepper-radius, var(--sf-radius-1\\/2));',
  ]) assert.ok(sheet.includes(line), line);
  // The field is on the size ladder: the control height of its size, the
  // block padding sf-input's field has, steppers one rung down and standing as
  // far from the side as from the top (tests/browser/quantity-smart measures it).
  // Size 1/2's steppers are the 24 box of the icon ladder with the 4 of the
  // space ladder (C19 after C27: the 1/3 control height moved to 28 and is a
  // control's, not a stepper's).
  // The glyph is the field's own icon, as sf-input draws it at the same size
  // (QT-03): the stepper padding is what its box leaves around that glyph.
  // Size 1's stepper is the field less 4 a side (--sf-quantity--number-height),
  // so a compact region keeps the 4 too (fields IN-1, RG-QT-4).
  const stepperBox = {'1/2': ['var(--sf-icon-size-3)'], '1': ['var(--sf-quantity--number-height)']};
  for (const [size, down] of [['1', '1\\/2'], ['2', '1'], ['1\\/2', '1\\/3']]) {
    const [inner] = stepperBox[size.replace('\\', '')] || [`var(--sf-ui-${down}--control-height)`];
    const pad = `calc((${inner} - var(--sf-text-height-${size})) / 2)`;
    assert.ok(sheet.includes(`--sf-quantity-wrap--block-size: var(--sf-ui-${size}--control-height);`), size);
    assert.ok(sheet.includes(`--sf-quantity-wrap--padding-inline-start: var(--sf-quantity-padding-inline, calc((var(--sf-ui-${size}--control-height) - ${inner}) / 2 - var(--sf-px)));`), size);
    assert.ok(sheet.includes(`--sf-quantity-wrap--padding-top: var(--sf-quantity-padding-block, calc(var(--sf-ui-${size}--space-y-tightness-default) - var(--sf-px)));`), size);
    const steppers = sheet.slice(sheet.indexOf(`.sf-quantity.sf-quantity--size-${size} .sf-quantity-count {`)).split('}')[0];
    assert.ok(steppers.includes(`--sf-icon-button--padding-top: ${pad};`), size);
    const icon = sheet.slice(sheet.indexOf(`.sf-quantity.sf-quantity--size-${size} .sf-icon {`)).split('}')[0];
    assert.ok(icon.includes(`--sf-icon--height: var(--sf-text-height-${size});`), size);
  }
  assert.match(sheet, /block-size: var\(--sf-quantity-wrap--block-size\);/u);
  // Read-only draws the region line, as sf-input's read-only field (QT-08),
  // and takes no hover border.
  const readonly = sheet.slice(sheet.indexOf('.sf-quantity:not(.error):has(input:read-only:not(:disabled)) .sf-quantity-wrap {')).split('}')[0];
  assert.ok(readonly.includes('--sf-quantity-wrap--border-color: var(--sf-outline-variant);'));
  assert.ok(sheet.includes('.sf-quantity:has(input:enabled:not(:disabled):not(.disabled):not(:read-only):hover) .sf-quantity-wrap {'));
  // The states set the internal names only.
  for (const state of ['.sf-quantity.error .sf-quantity-wrap {', '.sf-quantity:has(input:disabled) .sf-quantity-wrap {', '.sf-quantity:has(input:disabled) input {']) {
    const block = sheet.slice(sheet.indexOf(state)).split('}')[0];
    assert.doesNotMatch(block, /--sf-quantity-[a-z]+(?:-[a-z]+)*:/u, state);
  }
  const docs = read('src/smart/input-quantity/docs.md');
  for (const variable of entry.variables) assert.ok(docs.includes(`| \`${variable.name}\` |`), variable.name);
});

test('quantity: read-only is sf-input\'s read-only look and changes nothing (C16, QT-08)', () => {
  // The same rule and tokens as sf-input's read-only field: no fill, the
  // region line (outline-variant) for the edge, the value in full ink.
  const inputSheet = read('src/component/inputs/scss/_css__inputs.scss');
  const inputRule = inputSheet.slice(inputSheet.indexOf('.sf-input:not(.error):is(.sf-input--bordered, .sf-input--filled):has(input:read-only:not(:disabled)) .sf-input-field {')).split('}')[0];
  assert.ok(inputRule.includes('--sf-input-field--background-color: var(--sf-transparent);'));
  assert.ok(inputRule.includes('--sf-input-field--border-color: var(--sf-outline-variant);'));
  // The read-only ground is set on the internal name, after the base rule, so
  // it wins over --sf-quantity-background-color too (C16: a fill reads as a
  // control to press).
  const base = '--sf-quantity-wrap--background-color: var(--sf-quantity-background-color, var(--sf-transparent));';
  const selector = '.sf-quantity:not(.error):has(input:read-only:not(:disabled)) .sf-quantity-wrap {';
  assert.ok(sheet.indexOf(base) > -1 && sheet.indexOf(base) < sheet.indexOf(selector));
  const rule = sheet.slice(sheet.indexOf(selector)).split('}')[0];
  assert.ok(rule.includes('--sf-quantity-wrap--background-color: var(--sf-transparent);'));
  assert.ok(rule.includes('--sf-quantity-wrap--border-color: var(--sf-outline-variant);'));
  const ink = sheet.slice(sheet.indexOf('.sf-quantity input {')).split('}')[0];
  assert.ok(ink.includes('--sf-quantity-input--color: var(--sf-quantity-color, var(--sf-on-surface));'));
  assert.doesNotMatch(sheet, /:read-only[^{]*\{[^}]*--sf-quantity-input--color/u);
  // No hover or press state reaches a read-only box, number place or
  // placeholder: every hover/press rule on the input skips :read-only.
  const pressed = sheet.split('\n').filter((one) => /\.sf-quantity[^{]*:(?:hover|active)\)?[^{]*\{/u.test(one) && /\binput\b/u.test(one));
  assert.ok(pressed.some((one) => one.includes('input::placeholder')), 'the placeholder press rule is checked');
  for (const line of pressed) {
    if (/\.sf-quantity-count|focus-visible/u.test(line)) continue;
    assert.match(line, /:not\(:read-only\)/u, line);
  }
  // The steppers are disabled buttons, so the icon button draws no hover or
  // press; the keys and the steppers do not step; the box stays focusable and
  // selectable (a read-only input, not a disabled one).
  assert.match(template, /\?disabled=\$\{!context\.interactive \|\| reached\}/u);
  assert.match(template, /\?readonly=\$\{context\.readonly\}/u);
  assert.match(source, /get interactive\(\) \{\n    return !this\.disabled && !this\.readonly;\n  \}/u);
  assert.match(source, /stepBy\(count, source, \{change = true\} = \{\}\) \{\n    if \(!this\.interactive\) return false;/u);
  assert.match(source, /onStepPointerDown\(event, direction\) \{\n(?: {4}[^\n]*\n)*? {4}if \(event\.button !== 0 \|\| !this\.interactive\) return;/u);
  // The class component: the steppers turn disabled with the input's
  // read-only, and a step or a typed character does nothing.
  assert.match(classSource, /const isDisabled = Boolean\(input\.disabled \|\| input\.readOnly\);/u);
  assert.match(classSource, /function adjustValue\(root, deltaSign\) \{\n  const input = root\.querySelector\('\.sf-quantity-wrap input'\);\n  if \(!input \|\| input\.disabled \|\| input\.readOnly\) return;/u);
  assert.match(classSource, /attributeFilter: \['disabled', 'readonly', 'min', 'max'\]/u);
  // The documentation says so.
  const docs = read('src/component/quantity/docs/docs.md');
  assert.match(docs, /no fill \(`--sf-transparent`, also over\n`--sf-quantity-background-color`/u);
});

test('quantity: C53 is the Smart field\'s look; the class component keeps its own (D1 of the C53 review)', async () => {
  const {readFileSync} = await import('node:fs');
  const sheet = readFileSync(new URL('../src/component/quantity/scss/_css__quantity.scss', import.meta.url), 'utf8');
  const custom = readFileSync(new URL('../src/component/quantity/scss/_css__custom.scss', import.meta.url), 'utf8');
  // The class markup (label.sf-quantity > .sf-quantity-wrap) keeps base's stretched number and text inset.
  assert.match(custom, /\.sf-quantity \.sf-quantity-wrap input \{\s*flex: 1 1 auto;\s*min-width: 0;\s*width: auto;/u);
  for (const size of ['1', '2', '1\\/2']) {
    assert.ok(sheet.includes(`.sf-quantity.sf-quantity--size-${size} input {\n  --sf-quantity-input--padding-inline-end: var(--sf-ui-${size}--text-space-x);`), size);
  }
  assert.doesNotMatch(sheet, /\.sf-quantity > \.sf-quantity-wrap \{/u);
  // Every C53 rule on the box reaches it through the Smart row.
  const c53 = sheet.slice(sheet.indexOf('/* Owner decision C53'), sheet.indexOf('/* The steppers are drawn by the script'));
  assert.doesNotMatch(c53, /\.sf-quantity(\.[\w-]+)* \.sf-quantity-wrap[ >{]/u);
  assert.ok(c53.includes('.sf-quantity .sf-quantity-row > .sf-quantity-wrap > input {\n    --sf-quantity-input--padding-inline-end: var(--sf-space-1\\/4);'));
});
