// Group build 25 (coordinator letters msg-1148201c, msg-b1b1c852,
// msg-de2094ae, msg-88d1d650, msg-dcb0fe83, msg-36d20378, msg-5c7de2d5,
// msg-7af6e1e5): the source side of each fix. The looks and the behaviour in a
// browser are in tests/browser/gb25-group.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {listFlow, ROW_MOST, SHORT_OPTION_LENGTH} from '../src/smart/input-choice/js/choice-model.mjs';
import {SNAPSHOT_PLATFORM, freezeClock, pinPlatform} from '../scripts/first-paint-lib.mjs';

const root = new URL('../', import.meta.url);
const read = (relative) => readFileSync(new URL(relative, root), 'utf8');
const json = (relative) => JSON.parse(read(relative));

test('1. sf-settings: a checked field row takes no fill (C08), the chosen option keeps it, the unavailable ink wins', () => {
  const css = read('src/smart/settings/scss/_smart__settings.scss');
  const states = css.slice(css.indexOf('@layer sf.states {'));
  assert.match(states, /\.sf-settings-row--option\[data-checked\] \{\n\s+background-color: var\(--sf-primary-container\);\n\s+color: var\(--sf-on-primary-container\);/u);
  assert.doesNotMatch(states, /row--field[^{]*\[data-checked\][^{]*\{[^}]*(background-color|color: var\(--sf-on-primary-container\))/u);
  assert.doesNotMatch(states, /\.sf-settings-row\[data-checked\] \.sf-settings-row-icon/u, 'the chosen icon ink is the option\'s only');
  assert.ok(states.indexOf('.sf-settings-row[data-disabled] {') > states.indexOf('.sf-settings-row--option[data-checked] {'), 'unavailable after chosen');
  assert.match(states, /\.sf-settings-row\[data-disabled\] :is\(\.sf-settings-row-icon, \.sf-settings-row-check\) \{\n\s+--sf-icon--color: var\(--sf-on-surface-disabled\);/u);
  assert.equal(json('src/smart/settings/component.json').version, '1.13.4');
});

test('2. sf-form: a choice list only where sf-input-choice lays a row (C165 (3), FK-11)', () => {
  const source = read('src/smart/form/js/choice-list.js');
  assert.match(source, /import \{listFlow\} from '\.\.\/\.\.\/input-choice\/js\/choice-model\.mjs';/u);
  assert.match(source, /export const LIST_MOST = 3;/u);
  assert.equal(ROW_MOST, 3);
  assert.equal(SHORT_OPTION_LENGTH, 20);
  const options = (...labels) => labels.map((label) => ({label}));
  assert.equal(listFlow('auto', options('Обычная', 'Срочно')), 'row');
  assert.equal(listFlow('auto', options('Да', 'Нет', 'Не знаю')), 'row');
  assert.equal(listFlow('auto', options('А', 'Б', 'В', 'Г')), 'column', 'four is not a row: the form draws the dropdown');
  assert.equal(listFlow('auto', options('Очень длинный вариант ответа', 'Нет')), 'column');
  assert.equal(listFlow('auto', [{label: 'Да', caption: 'пояснение'}]), 'column');
  assert.equal(json('src/smart/form/component.json').version, '1.17.0');
});

test('3 and 7. ports declare the read keys in place, optional, no new edition', () => {
  const dataview = json('src/core/contracts/ports/simai.dataview-port/1.16.0/port.json');
  assert.equal(dataview.version, '1.16.0');
  const open = dataview.intents['record.open'].payload;
  assert.deepEqual(open.required, ['action_id', 'record_ids']);
  assert.equal(open.additionalProperties, false);
  assert.deepEqual(open.properties.picture, {...open.properties.picture, type: 'integer', minimum: 0});
  assert.equal(open.properties.picture_src.type, 'string');
  const property = json('src/core/contracts/ports/simai.property-view-port/1.22.1/port.json');
  assert.equal(property.version, '1.22.1');
  let fields = 0;
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    const props = node.properties;
    if (props && props.accept && props.currencies) {
      fields += 1;
      assert.deepEqual(props.maxSize.type, ['number', 'null']);
      assert.equal(props.maxSize.exclusiveMinimum, 0);
      assert.deepEqual(props.defaultCurrency.type, ['string', 'null']);
      assert.equal(props.defaultCurrency.pattern, '^[A-Z]{3}$');
      assert.ok(!(node.required ?? []).includes('maxSize') && !(node.required ?? []).includes('defaultCurrency'), 'optional');
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(property);
  assert.equal(fields, 2, 'the unplaced field and the field of a group');
  const renderers = read('src/smart/field-renderers/index.js');
  assert.match(renderers, /positiveLimit\(field\.maxSize\)/u);
  assert.match(renderers, /field\.defaultCurrency/u);
});

test('4. the Studio fixtures carry the types their manifests declare; bulk-actions and wizard-step declare every part', () => {
  const typed = {
    'empty-state': {'heading-level': 'integer'},
    'input-quantity': {min: 'number', max: 'number'},
    'progress-bar': {value: 'number'},
    'progress-ring': {value: 'number'},
    'progress-scale': {value: 'number'},
    'slider-range': {min: 'number', max: 'number'},
  };
  for (const [folder, props] of Object.entries(typed)) {
    const fixture = json(`src/smart/${folder}/studio.fixture.json`);
    for (const [name, type] of Object.entries(props)) {
      assert.equal(typeof fixture.props[name], 'number', `${folder} ${name}`);
      if (type === 'integer') assert.ok(Number.isInteger(fixture.props[name]), `${folder} ${name} integer`);
    }
  }
  for (const child of json('src/smart/tag-group/studio.fixture.json').children) {
    assert.deepEqual(Object.keys(child).sort(), ['children', 'element', 'props', 'text']);
    assert.equal(typeof child.text, 'string');
  }
  assert.deepEqual(json('src/smart/bulk-actions/component.json').values, {});
  const step = json('src/smart/wizard-step/component.json');
  assert.deepEqual(step.events, {});
  assert.deepEqual(step.actions, {});
  assert.equal(step.version, '1.0.9');
});

test('5. sf-bulk-actions: a row with nothing left to fold wraps instead of overflowing (C441)', () => {
  const element = read('src/smart/bulk-actions/index.js');
  const template = read('src/smart/bulk-actions/js/templates/default.js');
  const css = read('src/smart/bulk-actions/scss/_smart__bulk-actions.scss');
  assert.match(element, /\} else if \(this\.isRow && !this\._rowWrap\) \{\n\s+this\._rowWrap = this\.rowNeed\(root\);/u);
  assert.match(element, /if \(this\.rowInner\(root\) \+ 0\.5 >= this\._rowWrap\) \{/u);
  assert.match(template, /const held = !busy && !context\.done && !context\.rowWrap;/u);
  assert.match(template, /context\.rowWrap \? 'sf-bulk-actions--wrap' : ''/u);
  assert.match(css, /\.sf-bulk-actions--row\.sf-bulk-actions--wrap \.sf-bulk-actions__line \{\n\s+display: none;/u);
  assert.equal(json('src/smart/bulk-actions/component.json').version, '1.4.1');
});

test('6. the inline toolbar and the link window stand in the edited text\'s landmark (G-35)', () => {
  const source = read('src/core/js/composition/inline-editor.mjs');
  assert.match(source, /const overlayHost = overlayPlace\(element\);\n\s+overlayHost\.append\(toolbar\);/u);
  assert.match(source, /if \(links\) overlayHost\.append\(linkPanel\);/u);
  assert.doesNotMatch(source, /doc\.body\.append\((toolbar|linkPanel)\)/u);
  assert.match(source, /'main', '\[role="main"\]'/u);
  assert.match(source, /set\(style\.containerType\)/u, 'a size container would hold a fixed child: body then');
  assert.doesNotMatch(source, /export function overlayPlace/u, 'no new public name');
});

test('8. the first-paint pages pin the platform with the clock', async () => {
  assert.deepEqual(SNAPSHOT_PLATFORM, {platform: 'MacIntel', userAgentDataPlatform: 'macOS'});
  const calls = [];
  const page = {
    clock: {setFixedTime: async (date) => calls.push(['clock', date.toISOString()])},
    addInitScript: async (script, arg) => calls.push(['init', typeof script, arg]),
  };
  await freezeClock(page, {name: 'x'});
  assert.equal(calls[0][0], 'clock');
  assert.deepEqual(calls[1], ['init', 'function', SNAPSHOT_PLATFORM]);
  await pinPlatform(page);
  assert.equal(calls.length, 3);
  // The kit copy the sets run is the same file.
  assert.equal(read('src/core/js/composition/first-paint/lib.mjs').includes('export async function pinPlatform(page)'), true);
});
