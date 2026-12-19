import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

// sf-segmented 1.8.8: the arrows move the way they point. Under dir="rtl"
// the first option stands on the right, so ArrowRight selects the previous
// option and ArrowLeft the next (WAI-ARIA radio group; core/js/roving.js and
// sf-tabs do the same). Up/Down, Home/End keep the logical order. The
// element's own key handler is taken from the source and run on a stand-in
// host, so the unit checks what the handler does, not how it is written.
// The browser probe is tests/browser/segmented-rtl-arrows.browser.mjs.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = await readFile(path.join(root, 'src/smart/segmented/index.js'), 'utf8');

const start = source.indexOf('  handleKeyDown = (event) => {');
assert.ok(start > 0, 'sf-segmented has a handleKeyDown field');
const end = source.indexOf('\n  };\n', start);
assert.ok(end > start, 'handleKeyDown ends');
const field = source.slice(start, end + 5).trim();
const install = new Function('getComputedStyle', `return function () { this.${field} };`);

function host({direction, value = 'b', items = ['a', 'b', 'c', 'd'], disabled = []}) {
  const track = {direction};
  const element = {
    value,
    disabled: false,
    selected: [],
    normalizedItems: items.map((one) => ({value: one, disabled: disabled.includes(one)})),
    querySelector: (selector) => (selector.includes('.sf-button-group') ? track : null),
    select(next) {
      this.selected.push(next);
      this.value = next;
    },
    addEventListener() {},
    focus() {},
  };
  install((node) => ({direction: node === track || node === element ? direction : 'ltr'})).call(element);
  return element;
}

function press(element, key) {
  let prevented = false;
  element.handleKeyDown({key, target: {closest: () => null}, preventDefault: () => { prevented = true; }});
  return prevented;
}

const cases = [
  // [direction, key, from, expected]
  ['ltr', 'ArrowRight', 'b', 'c'],
  ['ltr', 'ArrowLeft', 'b', 'a'],
  ['ltr', 'ArrowRight', 'd', 'a'],
  ['ltr', 'ArrowLeft', 'a', 'd'],
  ['rtl', 'ArrowRight', 'b', 'a'],
  ['rtl', 'ArrowLeft', 'b', 'c'],
  ['rtl', 'ArrowRight', 'a', 'd'],
  ['rtl', 'ArrowLeft', 'd', 'a'],
  ['ltr', 'ArrowDown', 'b', 'c'],
  ['ltr', 'ArrowUp', 'b', 'a'],
  ['rtl', 'ArrowDown', 'b', 'c'],
  ['rtl', 'ArrowUp', 'b', 'a'],
  ['ltr', 'Home', 'c', 'a'],
  ['ltr', 'End', 'b', 'd'],
  ['rtl', 'Home', 'c', 'a'],
  ['rtl', 'End', 'b', 'd'],
];

for (const [direction, key, from, expected] of cases) {
  test(`sf-segmented ${direction}: ${key} from ${from} selects ${expected}`, () => {
    const element = host({direction, value: from});
    assert.equal(press(element, key), true, 'the key is taken');
    assert.deepEqual(element.selected, [expected], 'one selection per press');
    assert.equal(element.value, expected);
  });
}

test('sf-segmented rtl: the arrows skip a disabled option in the order they point', () => {
  const element = host({direction: 'rtl', value: 'c', disabled: ['b']});
  press(element, 'ArrowRight');
  assert.equal(element.value, 'a');
  press(element, 'ArrowLeft');
  assert.equal(element.value, 'c');
});

test('sf-segmented: other keys are left to the page', () => {
  const element = host({direction: 'rtl'});
  assert.equal(press(element, 'Enter'), false);
  assert.deepEqual(element.selected, []);
});

test('1.8.8: the rtl arrows probe is in the pair\'s browser sweep and in the impact list of smart.segmented', async () => {
  const probe = await readFile(path.join(root, 'tests/browser/segmented-rtl-arrows.browser.mjs'), 'utf8');
  assert.match(probe, /chromium,firefox,webkit/u);
  assert.match(probe, /for \(const dir of \['ltr', 'rtl'\]\)/u);
  assert.match(probe, /moves the focus/u);
  assert.match(probe, /sends \$\{moved \? 'one change' : 'no change'\}/u);
  const {probesFor} = await import('../scripts/dependency-graph.mjs');
  assert.ok(probesFor(['smart.segmented']).includes('segmented-rtl-arrows'));
});
