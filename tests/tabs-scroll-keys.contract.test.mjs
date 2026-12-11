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
const rowGoal = method('\n  rowGoal(list) {', 'list')(styleOf);
const finishRow = method('\n  finishRow() {', '')(styleOf);
const stepRowInwards = method('\n  stepRowInwards(list) {', 'list')(styleOf);
// A host with the goal bookkeeping; watchRowEnd and watchRowWheel only add
// and drop listeners.
const host = () => ({rowGoal, finishRow, stepRowInwards, watchRowEnd() {}, watchRowWheel(list) { this.wheelOn = list; }});

test('a tab half under the far edge is moved whole into view to an absolute place', () => {
  const list = row({scroll: 100});
  keep.call(host(), list, tab(250, 120));
  assert.equal(list.calls.length, 1);
  assert.equal(list.calls[0].by, undefined, 'scrollTo, not a relative scrollBy over a movement in flight');
  assert.equal(list.calls[0].left, 170, 'the row moves by the 70 px the tab stands past the edge');
});

test('rtl: the place stays inside -room..0 and a tab past the start edge comes back', () => {
  const list = row({rtl: true, scroll: -650, pad: 16});
  keep.call(host(), list, tab(-40, 100));
  assert.equal(list.calls[0].left, -700, 'clamped to the row\'s room (700), not past it');
  const back = row({rtl: true, scroll: 0, pad: 16});
  keep.call(host(), back, tab(290, 60));
  assert.equal(back.calls[0].left, 0, 'never past 0 in rtl');
});

test('two presses in one frame: the second is measured where the first movement goes (desk R1)', () => {
  // End: the last tab, past the end; the smooth movement has not started.
  const list = row({scroll: 0});
  const tabs = host();
  keep.call(tabs, list, tab(900, 100));
  assert.equal(list.calls.at(-1).left, 700);
  // Home in the same frame: the first tab stands in view now, but not where
  // the row is going (700 px on); the row is sent back.
  keep.call(tabs, list, tab(0, 100));
  // The row has not moved yet: the first movement is stopped (a step in and
  // back, at once), not left to run.
  assert.deepEqual(list.calls.slice(1), [{left: 1, behavior: 'instant'}, {left: 0, behavior: 'instant'}]);
  // A row on its way (at 300 of a goal at 700): the first tab is sent back
  // smoothly, measured from the goal.
  tabs._rowGoal = {list, left: 700, at: performance.now()};
  list.scrollLeft = 300;
  keep.call(tabs, list, tab(-300, 100));
  assert.deepEqual(list.calls.at(-1), {left: 0, behavior: 'smooth'});
  // rtl, the same flip.
  const back = row({rtl: true, scroll: 0});
  const rtlTabs = host();
  keep.call(rtlTabs, back, tab(-600, 100));
  assert.equal(back.calls.at(-1).left, -600);
  keep.call(rtlTabs, back, tab(200, 100));
  assert.deepEqual(back.calls.at(-1), {left: 0, behavior: 'instant'});
});

test('sent back to where it stands: stopped with a step inwards and placed at once; the goal is finished at the end', () => {
  // At the row's end (rtl, Chrome's one pixel short), a goal pending.
  const list = row({rtl: true, scroll: -699});
  const tabs = host();
  tabs._rowGoal = {list, left: 0, at: performance.now()};
  // The last tab, already where the row stands.
  keep.call(tabs, list, tab(-900, 100));
  assert.deepEqual(list.calls.map(({left, behavior}) => [left, behavior]), [[-698, 'instant'], [-700, 'instant']], 'one step inwards, then the place');
  assert.equal(tabs._rowGoal.left, -700, 'the goal stays for a frame the compositor already moved');
  // The movement ends two pixels off: the rest is placed at once.
  list.scrollLeft = -697;
  list.isConnected = true;
  tabs.finishRow();
  assert.deepEqual(list.calls.at(-1), {left: -700, behavior: 'instant'});
  assert.equal(tabs._rowGoal, null);
  // Within a pixel: nothing more.
  tabs._rowGoal = {list, left: -700, at: performance.now()};
  list.scrollLeft = -699;
  const count = list.calls.length;
  tabs.finishRow();
  assert.equal(list.calls.length, count);
});

test('an instant move leaves no goal', () => {
  const list = row({scroll: 0});
  const tabs = host();
  keep.call(tabs, list, tab(900, 100), {instant: true});
  assert.equal(list.calls.at(-1).behavior, 'instant');
  assert.equal(tabs._rowGoal, null);
});

test('a tab already whole in view does not move the row', () => {
  const list = row({scroll: 100});
  keep.call(host(), list, tab(20, 100));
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

// sf-tabs 1.7.4 (desk remark M1 on 1.7.3): a person who takes the row while
// its own movement runs stops it where it stands. The browser proof with a
// real press, tap, wheel and swipe during the slide is the take part of the
// desk probe (ui-control control/evidence/2026-12-11-sf-tabs-scroll, tools/
// tabs174-keys.mjs) and the take cases of tests/browser/tabs-scroll-keys.
const frames = [];
const take = new Function('getComputedStyle', 'requestAnimationFrame', `return function (event) {${body('\n  takeRow(event) {')}}`)(styleOf, (run) => frames.push(run));
const wheelAmount = method('\n  wheelAmount(event, list) {', 'event, list')((list) => ({lineHeight: list.lineHeight ?? 'normal'}));
const listening = (list) => {
  list.isConnected = true;
  list.heard = {};
  list.addEventListener = (type, run) => { list.heard[type] = run; };
  list.removeEventListener = (type) => { delete list.heard[type]; };
  return list;
};
const taker = (list, left) => ({...host(), takeRow: take, wheelAmount, _rowGoal: {list, left, at: 0}});
const event = (type, extra = {}) => ({type, pointerType: 'mouse', prevented: false, preventDefault() { this.prevented = true; }, ...extra});

test('a press during the row\'s own movement stops it where it stands and drops the goal (1.7.4, M1)', () => {
  frames.length = 0;
  const list = listening(row({scroll: 400}));
  const tabs = taker(list, 700);
  tabs.watchRowWheel(list);
  tabs.takeRow(event('pointerdown'));
  assert.deepEqual(list.calls, [{left: 399, behavior: 'instant'}, {left: 400, behavior: 'instant'}], 'a step inwards and back to where the press found the row');
  assert.equal(tabs._rowGoal, null, 'the goal is dropped: nothing finishes the old movement');
  assert.equal(tabs.wheelOn, null, 'the wheel is no longer watched');
  // Chrome drew one more frame of the movement: the row is put back.
  list.scrollLeft = 520;
  frames.shift()();
  assert.deepEqual(list.calls.at(-1), {left: 400, behavior: 'instant'});
  // Moved away from the old goal since (a second wheel): left alone.
  const again = listening(row({scroll: 400}));
  taker(again, 700).takeRow(event('pointerdown'));
  again.scrollLeft = 300;
  frames.shift()();
  assert.equal(again.calls.length, 2);
});

test('with no movement of its own the row is the person\'s already: a press, touch or wheel changes nothing', () => {
  const list = listening(row({scroll: 400}));
  const tabs = {...taker(list, 700), _rowGoal: null};
  const wheel = event('wheel', {deltaX: -100, deltaY: 0, deltaMode: 0});
  for (const one of [event('pointerdown'), event('touchstart'), wheel]) tabs.takeRow(one);
  assert.equal(list.calls.length, 0);
  assert.equal(wheel.prevented, false);
});

test('a sideways wheel during the movement stops it and moves the row by its own amount; a vertical wheel leaves it', () => {
  frames.length = 0;
  const list = listening(row({scroll: 400}));
  const tabs = taker(list, 700);
  const down = event('wheel', {deltaX: 0, deltaY: 120, deltaMode: 0});
  tabs.takeRow(down);
  assert.equal(tabs._rowGoal.left, 700, 'a vertical wheel scrolls the page and the movement runs on');
  assert.equal(down.prevented, false);
  const wheel = event('wheel', {deltaX: -150, deltaY: 0, deltaMode: 0});
  tabs.takeRow(wheel);
  assert.equal(wheel.prevented, true, 'the browser would drop it (WebKit): sf-tabs moves the row itself');
  assert.deepEqual(list.calls, [{left: 399, behavior: 'instant'}, {left: 250, behavior: 'instant'}]);
  assert.equal(tabs._rowGoal, null);
  // rtl, Shift with a vertical wheel, lines; clamped to the row's room.
  const rtl = listening(row({rtl: true, scroll: -650}));
  const shifted = event('wheel', {deltaX: 0, deltaY: -10, shiftKey: true, deltaMode: 1});
  taker(rtl, 0).takeRow(shifted);
  assert.equal(rtl.calls.at(-1).left, -700, '10 lines of 16 px back towards the end, clamped at -700');
});

test('a touch is put back only when it ends without moving (a tap); a finger that moves keeps the row', () => {
  frames.length = 0;
  const list = listening(row({scroll: 400}));
  taker(list, 700).takeRow(event('touchstart', {pointerType: undefined}));
  assert.equal(frames.length, 0, 'no frame correction while the finger is down');
  list.scrollLeft = 520;
  list.heard.touchend();
  frames.shift()();
  assert.deepEqual(list.calls.at(-1), {left: 400, behavior: 'instant'}, 'a tap: the row stands where the finger found it');
  const swipe = listening(row({scroll: 400}));
  taker(swipe, 700).takeRow(event('pointerdown', {pointerType: 'touch'}));
  swipe.heard.touchmove();
  assert.equal(swipe.heard.touchend, undefined, 'a moving finger: the row is not put back');
});

test('the wheel is watched only while the row\'s own movement runs, and not passively', () => {
  const keepBody = body('\n  keepTabInView(list, target, { instant = false } = {}) {');
  assert.match(keepBody, /this\.watchRowEnd\(list\);\s*this\.watchRowWheel\(list\);/u);
  assert.match(keepBody, /else this\.watchRowWheel\(null\);/u);
  assert.match(body('\n  watchRowWheel(list) {'), /addEventListener\('wheel', this\._onRowWheel, \{passive: false\}\)/u);
  assert.match(body('\n  finishRow() {'), /this\.watchRowWheel\(null\);/u);
  assert.match(body('\n  watchRowEnd(list) {'), /for \(const type of \['touchstart', 'pointerdown'\]\) list\.addEventListener\(type, this\._onRowTaken, \{passive: true\}\);/u);
  // An End press arms it; reaching the goal drops it.
  const list = row({scroll: 0});
  const tabs = host();
  keep.call(tabs, list, tab(900, 100));
  assert.equal(tabs.wheelOn, list);
});

test('versions: sf-tabs 1.7.4 with its notes, component.tabs unchanged', () => {
  const component = JSON.parse(read('src/smart/tabs/component.json'));
  assert.equal(component.version, '1.7.4');
  assert.equal(JSON.parse(read('src/smart/tabs/smart.manifest.json')).version, '1.7.4');
  assert.equal(JSON.parse(read('src/component/tabs/passport.json')).version, '1.6.1');
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.7.3') && line.includes('N1.3')));
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.7.4') && line.includes('M1') && line.includes('M2')));
  // M2: the docs name the one case in which the page's selection moves the focus.
  assert.match(read('src/smart/tabs/docs/docs.md'), /Programmatic selection does not move focus, with one exception/u);
});
