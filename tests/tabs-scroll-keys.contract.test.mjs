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
// A host with the goal bookkeeping: slideRow is recorded here (its frames are
// tested below with stand-in frames); a slide with a duration leaves a goal.
const host = () => ({
  rowGoal,
  rowDuration: () => 500,
  stopRow() { this._rowGoal = null; },
  slideRow(list, place, duration) {
    this.stopRow();
    list.calls.push({left: place, duration});
    if (duration > 0 && Math.abs(place - list.scrollLeft) > 1) this._rowGoal = {list, left: place};
  },
});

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
  // End: the last tab, past the end; the movement has not started.
  const list = row({scroll: 0});
  const tabs = host();
  keep.call(tabs, list, tab(900, 100));
  assert.deepEqual(list.calls.at(-1), {left: 700, duration: 500});
  // Home in the same frame: the first tab stands in view now, but not where
  // the row is going (700 px on); the row is sent back to 0.
  keep.call(tabs, list, tab(0, 100));
  assert.deepEqual(list.calls.at(-1), {left: 0, duration: 500});
  // A row on its way (at 300 of a goal at 700): measured from the goal.
  tabs._rowGoal = {list, left: 700};
  list.scrollLeft = 300;
  keep.call(tabs, list, tab(-300, 100));
  assert.deepEqual(list.calls.at(-1), {left: 0, duration: 500});
  // rtl, the same flip.
  const back = row({rtl: true, scroll: 0});
  const rtlTabs = host();
  keep.call(rtlTabs, back, tab(-600, 100));
  assert.equal(back.calls.at(-1).left, -600);
  keep.call(rtlTabs, back, tab(200, 100));
  assert.equal(back.calls.at(-1).left, 0);
});

test('an instant move is placed at once (duration 0)', () => {
  const list = row({scroll: 0});
  const tabs = host();
  keep.call(tabs, list, tab(900, 100), {instant: true});
  assert.deepEqual(list.calls.at(-1), {left: 700, duration: 0});
  assert.equal(tabs._rowGoal ?? null, null);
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

// sf-tabs 1.7.4 round 2 (desk return of 1.7.4: in Chrome the row jumped
// +1415 px and back under a tab pressed during the slide): sf-tabs moves the
// row itself, a frame at a time, and a press, a touch or a sideways wheel
// stops it by writing no further frame. The browser proof with real presses,
// taps and wheels in three engines is tests/browser/tabs-row-take.browser.mjs.
const frameQueue = [];
const raf = (run) => { frameQueue.push(run); return frameQueue.length; };
const caf = (id) => { frameQueue[id - 1] = null; };
const slide = new Function('requestAnimationFrame', 'cancelAnimationFrame', `return function (list, place, duration) {${body('\n  slideRow(list, place, duration) {')}}`)(raf, caf);
const stop = new Function('cancelAnimationFrame', `return function () {${body('\n  stopRow() {')}}`)(caf);
const takeRow = method('\n  takeRow() {', '')(styleOf);
const mover = (list) => ({_rowGoal: null, slideRow: slide, stopRow: stop, takeRow, rowGoal, watchRowTake(on) { this.watching = on; }});
const runFrame = (time) => {
  const pending = frameQueue.splice(0).filter(Boolean);
  for (const run of pending) run(time);
};

test('the row\'s own movement: a frame at a time on the ease-move curve, ending on its place', () => {
  frameQueue.length = 0;
  const list = row({scroll: 0});
  list.isConnected = true;
  const tabs = mover(list);
  tabs.slideRow(list, 700, 500);
  assert.equal(tabs.rowGoal(list), 700, 'the goal while it runs');
  assert.equal(tabs.watching, list, 'a press or a touch is watched while it runs');
  assert.equal(list.calls.length, 0, 'nothing is written before the first frame');
  runFrame(1000);
  assert.deepEqual(list.calls.at(-1), {left: 0, behavior: 'instant'});
  runFrame(1250);
  assert.equal(list.calls.at(-1).left, 350, 'half the time, half the way (ease-in-out cubic)');
  runFrame(1125);
  runFrame(1500);
  assert.deepEqual(list.calls.at(-1), {left: 700, behavior: 'instant'}, 'the last frame stands on the place');
  assert.equal(tabs.rowGoal(list), null);
  assert.equal(tabs.watching, null);
  assert.equal(frameQueue.filter(Boolean).length, 0, 'no frame after the end');
  // No duration, or the row already there: placed at once, no goal.
  const now = row({scroll: 100});
  const at = mover(now);
  at.slideRow(now, 400, 0);
  assert.deepEqual(now.calls, [{left: 400, behavior: 'instant'}]);
  assert.equal(at.rowGoal(now), null);
  at.slideRow(now, 100, 500);
  assert.equal(now.calls.length, 1, 'already where it stands: nothing');
});

test('a press or a touch during the movement stops it: no frame is written after the input (no excursion)', () => {
  frameQueue.length = 0;
  const list = row({scroll: 0});
  list.isConnected = true;
  const tabs = mover(list);
  tabs.slideRow(list, 700, 500);
  runFrame(1000);
  runFrame(1150);
  const written = list.calls.length;
  list.scrollLeft = list.calls.at(-1).left;
  tabs.takeRow();
  assert.equal(tabs.rowGoal(list), null, 'the goal is dropped');
  assert.equal(tabs.watching, null);
  runFrame(1166);
  runFrame(1183);
  assert.equal(list.calls.length, written, 'the row is not written again: it stands where the press found it');
  // A new movement starts from where the row stands and replaces the old one.
  tabs.slideRow(list, 0, 500);
  runFrame(2000);
  assert.equal(list.calls.at(-1).left, list.scrollLeft);
  // With no movement of its own a press changes nothing.
  const still = row({scroll: 400});
  const idle = mover(still);
  idle.takeRow();
  assert.equal(still.calls.length, 0);
  // A row taken out of the page stops at its next frame.
  frameQueue.length = 0;
  const gone = row({scroll: 0});
  gone.isConnected = true;
  const lost = mover(gone);
  lost.slideRow(gone, 700, 500);
  gone.isConnected = false;
  runFrame(1000);
  assert.equal(gone.calls.length, 0);
  assert.equal(lost.rowGoal(gone), null);
});

// The wheel over a scrolling row.
const wheelHost = ({rtl = false, scroll = 0, pageScrolls = false, goal = null} = {}) => {
  const list = row({rtl, scroll});
  list.lineHeight = '20px';
  const tabs = {
    _rowGoal: goal === null ? null : {list, left: goal},
    rowGoal, stopped: 0, slid: null,
    stopRow() { this.stopped += 1; this._rowGoal = null; },
    slideRow(on, place, duration) { this.slid = {place, duration}; },
    pageScrolls: () => pageScrolls,
    rowDuration: () => 100,
    wheelPixels: method('\n  wheelPixels(delta, mode, list) {', 'delta, mode, list')((one) => ({lineHeight: one.lineHeight})),
  };
  tabs.rowWheel = method('\n  rowWheel(event) {', 'event')(styleOf);
  return {list, tabs};
};
const wheelEvent = (list, extra) => ({currentTarget: list, deltaX: 0, deltaY: 0, deltaMode: 0, prevented: false, preventDefault() { this.prevented = true; }, ...extra});

test('a sideways wheel during the movement stops it and moves the row by its amount; at rest it is the browser\'s', () => {
  const {list, tabs} = wheelHost({scroll: 300, goal: 700});
  const side = wheelEvent(list, {deltaX: -150});
  tabs.rowWheel(side);
  assert.equal(tabs.stopped, 1);
  assert.equal(side.prevented, true, 'WebKit could drop it: sf-tabs moves the row itself');
  assert.deepEqual(list.calls, [{left: 150, behavior: 'instant'}], 'from where the row stands, by the wheel');
  assert.equal(tabs.slid, null);
  // At rest: the browser's, Shift with a vertical wheel included.
  for (const extra of [{deltaX: -150}, {deltaY: 100, shiftKey: true}]) {
    const one = wheelEvent(list, extra);
    tabs.rowWheel(one);
    assert.equal(one.prevented, false);
  }
  assert.equal(list.calls.length, 1);
  // rtl, Shift with a vertical wheel in lines, clamped to the row's room.
  const rtl = wheelHost({rtl: true, scroll: -650, goal: 0});
  const shifted = wheelEvent(rtl.list, {deltaY: -10, shiftKey: true, deltaMode: 1});
  rtl.tabs.rowWheel(shifted);
  assert.deepEqual(rtl.list.calls.at(-1), {left: -700, behavior: 'instant'}, '10 lines of 20 px, clamped at -700');
});

test('a vertical-only wheel moves the row only when the page would not scroll that way (B3)', () => {
  // The page scrolls: the page's wheel, the running movement goes on.
  const page = wheelHost({scroll: 300, goal: 700, pageScrolls: true});
  const scrolls = wheelEvent(page.list, {deltaY: 100});
  page.tabs.rowWheel(scrolls);
  assert.equal(scrolls.prevented, false);
  assert.equal(page.tabs.stopped, 0);
  assert.equal(page.tabs.slid, null);
  // The page would not scroll: the row moves towards its end by the wheel,
  // from where its movement was going, over --sf-duration-fast.
  const {list, tabs} = wheelHost({scroll: 300});
  const down = wheelEvent(list, {deltaY: 100});
  tabs.rowWheel(down);
  assert.equal(down.prevented, true);
  assert.deepEqual(tabs.slid, {place: 400, duration: 100});
  const lines = wheelEvent(list, {deltaY: -3, deltaMode: 1});
  tabs.rowWheel(lines);
  assert.deepEqual(tabs.slid, {place: 240, duration: 100}, 'three lines of 20 px up, towards the start');
  // A fine wheel (a touchpad step under 40 px) is placed at once.
  tabs.rowWheel(wheelEvent(list, {deltaY: 12}));
  assert.deepEqual(tabs.slid, {place: 312, duration: 0});
  // rtl: down goes towards the end, -room.
  const rtl = wheelHost({rtl: true, scroll: -650});
  const rtlDown = wheelEvent(rtl.list, {deltaY: 100});
  rtl.tabs.rowWheel(rtlDown);
  assert.deepEqual(rtl.tabs.slid, {place: -700, duration: 100}, 'clamped at the row\'s end');
  // At its end that way the row has nothing to give: not taken.
  const end = wheelHost({scroll: 700});
  const past = wheelEvent(end.list, {deltaY: 100});
  end.tabs.rowWheel(past);
  assert.equal(past.prevented, false);
  assert.equal(end.tabs.slid, null);
  // Ctrl with the wheel is the browser's zoom.
  const zoom = wheelHost({scroll: 300});
  const ctrl = wheelEvent(zoom.list, {deltaY: 100, ctrlKey: true});
  zoom.tabs.rowWheel(ctrl);
  assert.equal(ctrl.prevented, false);
  assert.equal(zoom.tabs.slid, null);
});

test('would the page scroll: the boxes around the row are asked outwards, the page last', () => {
  const pageScrolls = new Function('getComputedStyle', 'document', `return function (list, sign) {${body('\n  pageScrolls(list, sign) {')}}`);
  const box = (style, size = {}) => ({style: {overflowY: 'visible', overscrollBehaviorY: 'auto', ...style}, scrollTop: 0, scrollHeight: 100, clientHeight: 100, ...size});
  const run = ({chain, page, sign = 1, top = 'visible', bodyBox = box({}), view = null}) => {
    const documentElement = box({overflowY: top}, page);
    const doc = {scrollingElement: documentElement, documentElement, body: bodyBox};
    const top_ = view ?? {};
    if (!view) top_.parent = top_;
    const list = {parentElement: chain[0] ?? null, getRootNode: () => null, ownerDocument: {defaultView: top_}};
    const all = [...chain, bodyBox, documentElement];
    all.forEach((one, at) => { one.parentElement = all[at + 1] ?? null; one.getRootNode = () => null; });
    return pageScrolls((one) => one.style, doc)(list, sign);
  };
  const shortPage = {scrollHeight: 900, clientHeight: 900};
  const longPage = {scrollHeight: 2400, clientHeight: 900};
  assert.equal(run({chain: [box({})], page: longPage}), true, 'a long page at its top scrolls down');
  assert.equal(run({chain: [box({})], page: {...longPage, scrollTop: 1500}}), false, 'at its end it does not');
  assert.equal(run({chain: [box({})], page: longPage, sign: -1}), false, 'nor up from its top');
  assert.equal(run({chain: [box({})], page: shortPage}), false, 'a page that does not scroll');
  assert.equal(run({chain: [box({})], page: longPage, top: 'hidden'}), false, 'a page with overflow hidden');
  const panel = box({overflowY: 'auto'}, {scrollHeight: 600, clientHeight: 300});
  assert.equal(run({chain: [panel], page: shortPage}), true, 'a scrolling panel around the row takes it');
  assert.equal(run({chain: [box({overflowY: 'auto'}, {scrollHeight: 600, clientHeight: 300, scrollTop: 300}), box({overflowY: 'auto', overscrollBehaviorY: 'contain'})], page: longPage}), false, 'a scroll container that stops the chain: nothing scrolls');
  // Round 3 (desk B1): (c) overscroll-behavior on a box that does not scroll is ignored.
  assert.equal(run({chain: [box({overscrollBehaviorY: 'contain'})], page: longPage}), true, 'contain on a wrapper that does not scroll: the page scrolls');
  // (b) an app shell: html overflow hidden, the body scrolls.
  const shellBody = box({overflowY: 'auto'}, {scrollHeight: 2400, clientHeight: 900});
  assert.equal(run({chain: [box({})], page: shortPage, top: 'hidden', bodyBox: shellBody}), true, 'the body of an app shell scrolls');
  assert.equal(run({chain: [box({})], page: shortPage, top: 'hidden', bodyBox: {...shellBody, scrollTop: 1500}}), false, 'at its end it does not');
  // With html visible the body's overflow is the viewport's: body hidden stops the page.
  assert.equal(run({chain: [box({})], page: longPage, bodyBox: box({overflowY: 'hidden'})}), false, 'body hidden on a visible root');
  // (a) a frame: the wheel is the page's, the parent document may scroll.
  const parent = {};
  assert.equal(run({chain: [box({})], page: shortPage, view: {parent, frameElement: null}}), true, 'a row in a frame that does not scroll leaves the wheel to the page');
  assert.equal(run({chain: [box({})], page: shortPage, view: {parent: null, frameElement: {}}}), true);
});

test('the wheel is watched on every scrolling row, not passively; a press and a touch only while the row moves', () => {
  assert.match(body('\n  watchRowScroll(list) {'), /list\.addEventListener\('wheel', this\._onRowWheel, \{passive: false\}\);/u);
  assert.match(body('\n  watchRowTake(list) {'), /for \(const type of \['touchstart', 'pointerdown'\]\) list\.addEventListener\(type, this\._onRowTaken, \{passive: true\}\);/u);
  // The browser's own smooth scroll is no longer used for the row.
  assert.doesNotMatch(body('\n  keepTabInView(list, target, { instant = false } = {}) {'), /smooth/u);
  assert.doesNotMatch(source, /scrollend/u);
});

test('versions: sf-tabs 1.7.4 notes kept (now 1.7.5), component.tabs unchanged', () => {
  const component = JSON.parse(read('src/smart/tabs/component.json'));
  assert.equal(component.version, '1.7.5'); // fix/sf-tabs-resize-loop
  assert.equal(JSON.parse(read('src/smart/tabs/smart.manifest.json')).version, '1.7.5');
  assert.equal(JSON.parse(read('src/component/tabs/passport.json')).version, '1.6.2'); // fix/sf-tabs-resize-loop
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.7.3') && line.includes('N1.3')));
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.7.4') && line.includes('M1') && line.includes('M2') && line.includes('Round 2')));
  // M2: the docs name the one case in which the page's selection moves the focus.
  assert.match(read('src/smart/tabs/docs/docs.md'), /Programmatic selection does not move focus, with one exception/u);
});
