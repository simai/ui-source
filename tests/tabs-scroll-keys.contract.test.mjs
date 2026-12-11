// sf-tabs 1.7.3: a scrolling row walked with the keys (GB28 acceptance notes
// N1.1 and N1.3, ui-control control/evidence/2026-12-08-gb28-three-accept).
// The methods run on stand-ins of the row; the browser proof with real key
// presses is tests/browser/tabs-scroll-keys.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const source = read('src/smart/tabs/index.js');

function body(signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, signature);
  const open = source.indexOf('{', start + signature.length - 1);
  let depth = 0, at = open;
  for (; at < source.length; at += 1) {
    if (source[at] === '{') depth += 1;
    else if (source[at] === '}' && --depth === 0) break;
  }
  return source.slice(open + 1, at);
}

const method = (signature, args) => new Function('getComputedStyle', `return function (${args}) {${body(signature)}}`);

// A row of 1000 px of tabs in a 300 px box at x 0..300, scrolled by `scroll`.
function row({rtl = false, scroll = 0, scrollWidth = 1000, pad = 0} = {}) {
  const calls = [];
  const list = {
    rtl, pad, scrollLeft: scroll, scrollWidth, clientWidth: 300, calls,
    getBoundingClientRect: () => ({left: 0, right: 300, width: 300}),
    scrollTo(options) { calls.push(options); },
    scrollBy(options) { calls.push({by: true, ...options}); },
    attributes: new Map(),
    getAttribute(name) { return this.attributes.get(name) ?? null; },
    setAttribute(name, value) { this.attributes.set(name, value); },
    hasAttribute(name) { return this.attributes.has(name); },
    removeAttribute(name) { this.attributes.delete(name); },
  };
  return list;
}
const styleOf = (list) => ({direction: list.rtl ? 'rtl' : 'ltr', scrollPaddingInlineStart: `${list.pad}px`, scrollPaddingInlineEnd: `${list.pad}px`});
const tab = (left, width) => ({getBoundingClientRect: () => ({left, right: left + width, width}), getClientRects: () => [1]});
const keep = method('\n  keepTabInView(list, target, { instant = false } = {}) {', 'list, target, { instant = false } = {}')(styleOf);

test('a tab half under the far edge is moved whole into view to an absolute place', () => {
  const list = row({scroll: 100});
  keep.call({}, list, tab(250, 120));
  assert.equal(list.calls.length, 1);
  assert.equal(list.calls[0].by, undefined, 'scrollTo, not a relative scrollBy over a movement in flight');
  assert.equal(list.calls[0].left, 170, 'the row moves by the 70 px the tab stands past the edge');
});

test('rtl: the place stays inside -room..0 and a tab past the start edge comes back', () => {
  const list = row({rtl: true, scroll: -650, pad: 16});
  keep.call({}, list, tab(-40, 100));
  assert.equal(list.calls[0].left, -700, 'clamped to the row\'s room (700), not past it');
  const back = row({rtl: true, scroll: 0, pad: 16});
  keep.call({}, back, tab(290, 60));
  assert.equal(back.calls[0].left, 0, 'never past 0 in rtl');
});

test('a tab already whole in view does not move the row', () => {
  const list = row({scroll: 100});
  keep.call({}, list, tab(20, 100));
  assert.equal(list.calls.length, 0);
});

test('the focus a key moves takes no browser scroll in a scrolling row and the row brings the tab in', () => {
  const focus = body('\n  focusTab(index) {');
  assert.match(focus, /target\.focus\(\{ preventScroll: true \}\);\s*if \(target\.getClientRects\(\)\.length\) this\.keepTabInView\(list, target\);/u);
  // A row that does not scroll keeps the browser's own focus scroll.
  assert.match(focus, /if \(!list\) \{\s*target\.focus\(\);\s*return;\s*\}/u);
  assert.match(body('\n  keepSelectedInView({ instant = false } = {}) {'), /this\.keepTabInView\(list, target, \{ instant \}\);/u);
});

test('the edge mark allows the pixel rtl rounding leaves at both ends', () => {
  const mark = method('\n  markRowEdges() {', '')(styleOf);
  const run = (scroll) => {
    const list = row({rtl: true, scroll, scrollWidth: 1000});
    mark.call({tabList: list, scrollRow: () => list, edgeFade: () => true});
    return list.getAttribute('data-sf-tabs-edge');
  };
  assert.equal(run(-699), 'start', 'one pixel short of the end (-699 of 700) is the end');
  assert.equal(run(1), 'end', 'at 1 back at the start is the start');
  assert.equal(run(-350), 'both');
  assert.equal(run(-697), 'both', 'three pixels short still hides a piece of a tab');
});

test('versions: sf-tabs 1.7.3 with its note, component.tabs unchanged', () => {
  const component = JSON.parse(read('src/smart/tabs/component.json'));
  assert.equal(component.version, '1.7.3');
  assert.equal(JSON.parse(read('src/smart/tabs/smart.manifest.json')).version, '1.7.3');
  assert.equal(JSON.parse(read('src/component/tabs/passport.json')).version, '1.6.1');
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.7.3') && line.includes('N1.3')));
});
