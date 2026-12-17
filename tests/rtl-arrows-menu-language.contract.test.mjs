import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

// sf-menu 1.18.1 and sf-language 1.10.5: the arrows move the way they point,
// as sf-segmented 1.8.8 and core/js/roving.js do. Under dir="rtl" the first
// item stands on the right, so ArrowLeft goes to the next item and ArrowRight
// to the previous one; Up/Down, Home/End keep the logical order. sf-segmented
// 1.8.9: a vertical group answers Up and Down only, as roving.js does for a
// vertical list, so Left and Right are left to the page.
//
// Each element's own key handler is taken from the source and run on a
// stand-in host, so the unit checks what the handler does, not how it is
// written. The browser probes are tests/browser/menu-rtl-arrows.browser.mjs,
// language-rtl-arrows.browser.mjs and segmented-rtl-arrows.browser.mjs.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFile(path.join(root, file), 'utf8');

// The text of a class method from its header to the first line that closes it
// at the method's indentation.
function method(source, header) {
  const start = source.indexOf(`\n  ${header}`);
  assert.ok(start > 0, `${header} is in the source`);
  const end = source.indexOf('\n  }\n', start);
  assert.ok(end > start, `${header} ends`);
  return source.slice(start, end + 4).trim();
}

const ORDER = ['a', 'b', 'c', 'd'];
const LR = [
  // [direction, key, from, expected]
  ['ltr', 'ArrowRight', 'b', 'c'],
  ['ltr', 'ArrowLeft', 'b', 'a'],
  ['ltr', 'ArrowRight', 'd', 'a'],
  ['ltr', 'ArrowLeft', 'a', 'd'],
  ['rtl', 'ArrowRight', 'b', 'a'],
  ['rtl', 'ArrowLeft', 'b', 'c'],
  ['rtl', 'ArrowRight', 'a', 'd'],
  ['rtl', 'ArrowLeft', 'd', 'a'],
  ['ltr', 'Home', 'c', 'a'],
  ['ltr', 'End', 'b', 'd'],
  ['rtl', 'Home', 'c', 'a'],
  ['rtl', 'End', 'b', 'd'],
];

// ------------------------------------------------------------------ sf-menu

const menuSource = await read('src/smart/menu/index.js');
const rowKey = method(menuSource, 'rowKey(li, key) {');

function menuRow(direction) {
  const nav = {direction};
  const list = {};
  const items = ORDER.map((value) => {
    const control = {value, focus() { element.focused.push(value); }};
    return {value, parentElement: list, control, matches: () => false};
  });
  const element = {
    focused: [],
    entered: [],
    querySelector: (selector) => (selector === ':scope > nav' ? nav : null),
    reachable: (one) => (one === list ? items : []),
    rowControl: (li) => li?.control ?? null,
    enterBranch(li, last) { this.entered.push([li.value, last]); return true; },
  };
  const install = new Function('getComputedStyle', `return {${rowKey}};`);
  element.rowKey = install((node) => ({direction: node === nav || node === element ? direction : 'ltr'})).rowKey;
  return {element, item: (value) => items[ORDER.indexOf(value)]};
}

for (const [direction, key, from, expected] of LR) {
  test(`sf-menu row ${direction}: ${key} from ${from} focuses ${expected}`, () => {
    const {element, item} = menuRow(direction);
    assert.equal(element.rowKey(item(from), key), true, 'the key is taken');
    assert.deepEqual(element.focused, [expected], 'one focus per press');
  });
}

test('sf-menu row: Down and Up still enter a branch, in both directions', () => {
  for (const direction of ['ltr', 'rtl']) {
    const {element, item} = menuRow(direction);
    const branch = item('b');
    branch.matches = (selector) => selector === '.sf-menu-item--has-submenu';
    assert.equal(element.rowKey(branch, 'ArrowDown'), true);
    assert.equal(element.rowKey(branch, 'ArrowUp'), true);
    assert.deepEqual(element.entered, [['b', false], ['b', true]]);
    assert.deepEqual(element.focused, []);
  }
});

// -------------------------------------------------------------- sf-language

const languageSource = await read('src/smart/language/index.js');
const onTrackKeys = method(languageSource, 'onTrackKeys(event) {');
const WALK = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);
assert.match(languageSource, /const WALK = new Set\(\['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'\]\);/u);

function languageTrack(direction) {
  const focused = [];
  const radios = ORDER.map((value) => ({value, closest: (selector) => (selector === '.sf-button-group-narrow' ? null : radios.find((one) => one.value === value)), focus() { focused.push(value); }}));
  const track = {contains: (node) => radios.includes(node), querySelectorAll: () => radios};
  const element = {querySelector: () => track};
  const install = new Function('getComputedStyle', 'WALK', 'TRACK', `return {${onTrackKeys}};`);
  element.onTrackKeys = install((node) => ({direction: radios.includes(node) ? direction : 'ltr'}), WALK, 'track').onTrackKeys;
  const press = (from, key) => {
    let prevented = false;
    element.onTrackKeys({key, target: radios[ORDER.indexOf(from)], preventDefault: () => { prevented = true; }, stopPropagation() {}});
    return prevented;
  };
  return {press, focused};
}

for (const [direction, key, from, expected] of [...LR, ['ltr', 'ArrowDown', 'b', 'c'], ['rtl', 'ArrowDown', 'b', 'c'], ['ltr', 'ArrowUp', 'b', 'a'], ['rtl', 'ArrowUp', 'b', 'a']]) {
  test(`sf-language track ${direction}: ${key} from ${from} focuses ${expected}`, () => {
    const {press, focused} = languageTrack(direction);
    assert.equal(press(from, key), true, 'the key is taken');
    assert.deepEqual(focused, [expected], 'one focus per press');
  });
}

// ------------------------------------------------------------- sf-segmented

const segmentedSource = await read('src/smart/segmented/index.js');
const start = segmentedSource.indexOf('  handleKeyDown = (event) => {');
const end = segmentedSource.indexOf('\n  };\n', start);
const field = segmentedSource.slice(start, end + 5).trim();

function segmented(direction, orientation) {
  const track = {direction};
  const element = {
    value: 'b', disabled: false, orientation, selected: [],
    normalizedItems: ORDER.map((value) => ({value, disabled: false})),
    querySelector: (selector) => (selector.includes('.sf-button-group') ? track : null),
    select(next) { this.selected.push(next); this.value = next; },
    addEventListener() {}, focus() {},
  };
  new Function('getComputedStyle', `return function () { this.${field} };`)(() => ({direction})).call(element);
  const press = (key) => {
    let prevented = false;
    element.handleKeyDown({key, target: {closest: () => null}, preventDefault: () => { prevented = true; }});
    return prevented;
  };
  return {element, press};
}

for (const direction of ['ltr', 'rtl']) {
  test(`sf-segmented vertical ${direction}: ArrowLeft and ArrowRight are left to the page`, () => {
    const {element, press} = segmented(direction, 'vertical');
    assert.equal(press('ArrowLeft'), false);
    assert.equal(press('ArrowRight'), false);
    assert.deepEqual(element.selected, []);
    assert.equal(element.value, 'b');
  });
  test(`sf-segmented vertical ${direction}: Up, Down, Home and End walk the order`, () => {
    const {element, press} = segmented(direction, 'vertical');
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowUp', 'End', 'Home']) assert.equal(press(key), true, key);
    assert.deepEqual(element.selected, ['c', 'b', 'a', 'd', 'a']);
  });
  test(`sf-segmented horizontal ${direction}: ArrowRight still walks`, () => {
    const {element, press} = segmented(direction, 'horizontal');
    assert.equal(press('ArrowRight'), true);
    assert.equal(element.value, direction === 'rtl' ? 'a' : 'c');
  });
}

test('the rtl arrows probes are in the impact lists of smart.menu and smart.language', async () => {
  const {probesFor} = await import('../scripts/dependency-graph.mjs');
  assert.ok(probesFor(['smart.menu']).includes('menu-rtl-arrows'));
  assert.ok(probesFor(['smart.language']).includes('language-rtl-arrows'));
  assert.ok(probesFor(['smart.segmented']).includes('segmented-rtl-arrows'));
});
