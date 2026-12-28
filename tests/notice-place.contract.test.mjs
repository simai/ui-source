// The notices of the bottom corner beside an open sheet or side panel (owner
// decision q-edc17386ff, variant A): over the sheet, or a gap above its row of
// buttons where there is no room over it, never on the buttons. The place is
// counted from plain numbers (noticePlace) and kept by createNoticePlace over
// the one layer stack; the geometry in a browser is
// tests/browser/notify-over-sheets.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createNoticePlace, motionOf, noticePlace} from '../src/core/js/notice-place.js';
import {closeLayer, openLayer} from '../src/core/js/layer-stack.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const phone = {view: {height: 844, top: 0, bottom: 844}, home: 12, gap: 8, notice: {left: 12, right: 378, height: 90, size: 90}};
const desktop = {view: {height: 900, top: 0, bottom: 900}, home: 16, gap: 8, notice: {left: 956, right: 1424, height: 90, size: 90}};
const sheet = (top, foot = 64, more = {}) => ({kind: 'sheet', left: 0, right: 390, top, bottom: 844,
  row: foot ? {left: 0, right: 390, top: 844 - foot, bottom: 844} : null, last: true, ...more});
const side = (row = true, more = {}) => ({kind: 'side', left: 972, right: 1440, top: 0, bottom: 900,
  row: row ? {left: 972, right: 1440, top: 830, bottom: 900} : null, last: true, ...more});
const place = (base, ...panels) => noticePlace({...base, panels});

test('nothing open, or a layer that does not reach the corner: its own place', () => {
  assert.equal(place(phone).lift, null);
  assert.equal(place(desktop, side(true, {left: 0, right: 468})).lift, null, 'a panel at the other side');
  assert.equal(place(desktop, {kind: 'window', left: 400, right: 1040, top: 300, bottom: 600, row: {left: 400, right: 1040, top: 540, bottom: 600}, last: true}).lift, null);
});

test('a short sheet: on its top edge, a gap above it, with nothing to scroll', () => {
  assert.deepEqual(place(phone, sheet(500)), {lift: 844 - 500 + 8, panel: 0, room: 0});
  assert.deepEqual(place(phone, sheet(500, 0)), {lift: 352, panel: 0, room: 0}, 'a sheet without buttons, a menu');
});

test('a sheet with no room above it: a gap above its buttons, the content scrolls clear', () => {
  assert.equal(place(phone, sheet(106)).lift, 844 - 106 + 8, 'just enough: 90 and two gaps');
  assert.deepEqual(place(phone, sheet(105)), {lift: 72, panel: 0, room: 106});
  assert.deepEqual(place(phone, sheet(0)), {lift: 72, panel: 0, room: 106});
  assert.deepEqual(place(phone, sheet(0, 0)), {lift: 12, panel: 0, room: 110}, 'no buttons: its own place, the end scrolls clear');
});

test('a side panel, on a desktop too: a gap above its buttons', () => {
  assert.deepEqual(place(desktop, side()), {lift: 78, panel: 0, room: 106});
  assert.deepEqual(place(desktop, side(false)), {lift: 16, panel: 0, room: 114});
  // In a right-to-left page the corner and the panel change sides together.
  const flip = (box) => ({...box, left: 1440 - box.right, right: 1440 - box.left});
  const mirrored = {...side(), ...flip(side()), row: flip(side().row)};
  assert.equal(noticePlace({...desktop, notice: flip(desktop.notice), panels: [mirrored]}).lift, 78);
});

test('a window in the middle: only when its own buttons would be under the messages', () => {
  const tall = {kind: 'window', left: 200, right: 1100, top: 30, bottom: 870, row: {left: 200, right: 1100, top: 800, bottom: 870}, last: true};
  assert.deepEqual(place(desktop, tall), {lift: 108, panel: 0, room: 0});
  assert.equal(place(desktop, {...tall, right: 900, row: {...tall.row, right: 900}}).lift, null);
});

test('the top layer decides; under a window that holds the focus nothing is read', () => {
  assert.equal(place(phone, sheet(600), sheet(0)).lift, 252, 'a menu sheet over a full sheet');
  const question = {kind: 'window', left: 400, right: 1040, top: 300, bottom: 600, row: null, last: true};
  assert.equal(place(desktop, question, side()).lift, null);
  assert.equal(place(desktop, {...question, last: false}, side()).lift, 78);
});

test('the keyboard of a phone: not behind it', () => {
  const typing = {...phone, view: {height: 844, top: 0, bottom: 508}};
  assert.equal(place(typing, sheet(700)).lift, 344, 'a sheet the keyboard covers');
  assert.equal(place(typing, sheet(400)).lift, 452, 'a sheet taller than the keyboard');
  assert.equal(place(typing, sheet(0)).lift, 344, 'its buttons are behind the keyboard');
  // The browser moved the view down to the field: the top is out of sight too.
  assert.equal(place({...phone, view: {height: 844, top: 336, bottom: 844}}, sheet(400)).lift, 72);
});

test('an open stack comes down over the sheet, never over the buttons, and changes no choice', () => {
  const open = {...phone, notice: {...phone.notice, size: 384}};
  const lift = place(open, sheet(300)).lift;
  assert.equal(844 - lift - 384, 8, 'its top stands a gap below the window\'s');
  assert.equal(place({...phone, notice: {...phone.notice, size: 900}}, sheet(300)).lift, 72, 'the buttons are the floor');
  assert.equal(place(open, sheet(105)).room, 106);
});

test('a panel on its way in is read where it will stand', () => {
  assert.deepEqual(motionOf({transform: 'none', translate: 'none'}), {x: 0, y: 0});
  assert.deepEqual(motionOf({transform: 'matrix(1, 0, 0, 1, 468, 12)', translate: '0px 30px'}), {x: 468, y: 42});
  assert.deepEqual(motionOf({transform: 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,5,6,0,1)', translate: '4px'}), {x: 9, y: 6});
});

// ---- createNoticePlace over the layer stack, with boxes of plain numbers ----

function box(name, {style = {}, rect, children = []} = {}) {
  const node = {
    name, children, isConnected: true, scrollTop: 0, computed: {position: 'static', bottom: 'auto', display: 'block', overflowY: 'visible',
      visibility: 'visible', transform: 'none', translate: 'none', marginBlockStart: '0px', paddingBlockEnd: '0px', ...style},
    style: {marginBlockStart: '', paddingBlockEnd: '', scrollPaddingBlockEnd: '', insetBlockEnd: '', transition: ''},
    getBoundingClientRect: () => rect(),
    get offsetHeight() { const {top, bottom} = rect(); return bottom - top; },
    matches: (selector) => selector.split(',').some((one) => one.trim() === name),
    closest: (selector) => {
      for (let at = node; at; at = at.parentElement) if (at.matches(selector) || at.marks?.includes(selector)) return at;
      return null;
    },
    querySelectorAll: (selector) => children.flatMap((child) => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]),
    querySelector: (selector) => node.querySelectorAll(selector)[0] ?? null,
    getAttribute: () => node.place ?? null,
    scrollTo: ({top}) => { node.scrollTop = top; },
  };
  for (const child of children) child.parentElement = node;
  return node;
}

// A bottom sheet of the drawer: its panel scrolls, its foot is pinned.
function drawer({height, foot = 64, transform = 'none'}) {
  const own = {height, foot};
  const room = () => Number.parseFloat(footNode.style.marginBlockStart || 0) + Number.parseFloat(body.style.paddingBlockEnd || 0);
  const top = () => 844 - Math.min(844 - 40, own.height + room());
  const footNode = box('[data-sf-drawer-foot]', {rect: () => ({left: 0, right: 390, top: 844 - own.foot, bottom: 844})});
  const body = box('[data-sf-drawer-body]', {rect: () => ({left: 0, right: 390, top: top(), bottom: 844 - own.foot})});
  const panel = box('[data-sf-drawer-panel]', {style: {overflowY: 'auto', transform}, children: [body, footNode],
    rect: () => ({left: 0, right: 390, top: top(), bottom: 844})});
  const root = box('root', {children: [panel], rect: () => ({left: 0, right: 390, top: 0, bottom: 844})});
  root.place = 'bottom';
  root.marks = ['[data-sf-drawer-placement]'];
  return {owner: {isConnected: true, modal: true, getDrawerRoot: () => root}, panel, body, foot: footNode, own};
}

function page(t) {
  const frames = [];
  const before = {};
  const globals = {
    innerHeight: 844,
    visualViewport: undefined,
    ResizeObserver: undefined,
    getComputedStyle: (node) => ({getPropertyValue: () => '', ...node.computed, ...Object.fromEntries(Object.entries(node.style ?? {}).filter(([, value]) => value !== ''))}),
    requestAnimationFrame: (run) => frames.push(run),
    addEventListener() {},
  };
  for (const [name, value] of Object.entries(globals)) { before[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, {value, configurable: true, writable: true}); }
  t.after(() => { for (const [name, old] of Object.entries(before)) { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; } });
  const area = box('area', {style: {insetInlineEnd: '12px', columnGap: '8px'}, rect: () => ({left: 12, right: 378, top: 0, bottom: 90})});
  area.dataset = {placement: 'bottom-end'};
  return {area, run: () => { let count = 0; while (frames.length && count < 200) { frames.shift()(); count += 1; } return count; }};
}

test('a notice first, then the sheet; the sheet closed with the notice still there', (t) => {
  const {area, run} = page(t);
  const kept = createNoticePlace();
  kept.show({area, height: 90, size: 90});
  assert.equal(area.style.insetBlockEnd, '');
  const short = drawer({height: 344});
  openLayer(short.owner, {kind: 'panel'});
  t.after(() => closeLayer(short.owner));
  kept.watch();
  assert.ok(run() < 20, 'the watch ends');
  assert.equal(area.style.insetBlockEnd, '352px');
  assert.equal(short.foot.style.marginBlockStart, '', 'nothing to scroll clear of');
  closeLayer(short.owner);
  kept.watch();
  run();
  assert.equal(area.style.insetBlockEnd, '');
  assert.equal(kept.lift, null);
});

test('the sheet changes its height: the notice follows, and the room it gave does not feed back', (t) => {
  const {area, run} = page(t);
  const kept = createNoticePlace();
  const one = drawer({height: 344});
  openLayer(one.owner, {kind: 'panel'});
  t.after(() => closeLayer(one.owner));
  kept.show({area, height: 90, size: 90, still: true});
  assert.equal(area.style.insetBlockEnd, '352px');
  assert.equal(area.style.transition, '', 'the transition is back after the first place');
  one.own.height = 700;
  kept.watch(); run();
  assert.equal(area.style.insetBlockEnd, '708px');
  one.own.height = 760;
  one.panel.scrollTop = 40;
  kept.watch(); run();
  assert.equal(area.style.insetBlockEnd, '72px');
  assert.equal(one.foot.style.marginBlockStart, '106px');
  assert.equal(one.panel.style.scrollPaddingBlockEnd, '170px');
  assert.equal(one.panel.scrollTop, 40);
  // The room made the panel as tall as it may be; its own height is read.
  one.own.height = 700;
  kept.watch(); run();
  assert.equal(area.style.insetBlockEnd, '708px');
  assert.equal(one.foot.style.marginBlockStart, '');
  assert.equal(one.panel.style.scrollPaddingBlockEnd, '');
});

test('the last notice leaves from where it stands and gives the room back; an area at the top is left alone', (t) => {
  const {area} = page(t);
  const kept = createNoticePlace();
  const full = drawer({height: 2000});
  openLayer(full.owner, {kind: 'panel'});
  t.after(() => closeLayer(full.owner));
  kept.show({area, height: 90, size: 90});
  assert.equal(full.foot.style.marginBlockStart, '106px');
  kept.show({area, height: 0, size: 0});
  assert.equal(full.foot.style.marginBlockStart, '');
  assert.equal(area.style.insetBlockEnd, '72px');
  kept.home();
  assert.equal(area.style.insetBlockEnd, '');
  area.dataset.placement = 'top-end';
  kept.show({area, height: 90, size: 90});
  assert.equal(area.style.insetBlockEnd, '');
  assert.equal(full.foot.style.marginBlockStart, '');
});

test('a drawer sliding in is read where it will stand; one not drawn yet is waited for', (t) => {
  const {area, run} = page(t);
  const kept = createNoticePlace();
  const moving = drawer({height: 344, transform: 'matrix(1, 0, 0, 1, 0, 0)'});
  let ready = false;
  const root = moving.owner.getDrawerRoot;
  moving.owner.getDrawerRoot = () => (ready ? root() : null);
  moving.owner.querySelector = () => null;
  openLayer(moving.owner, {kind: 'panel'});
  t.after(() => closeLayer(moving.owner));
  kept.show({area, height: 90, size: 90});
  assert.equal(area.style.insetBlockEnd, '');
  ready = true;
  run();
  assert.equal(area.style.insetBlockEnd, '352px');
});

test('buttons pinned at the end of the content are the row', (t) => {
  const {area} = page(t);
  const kept = createNoticePlace();
  const one = drawer({height: 2000, foot: 0});
  const row = box('row', {style: {position: 'sticky', bottom: '0px'}, rect: () => ({left: 0, right: 390, top: 774, bottom: 844})});
  const form = box('form', {children: [row], rect: () => ({left: 0, right: 390, top: 60, bottom: 844})});
  one.body.children.push(form);
  form.parentElement = one.body;
  openLayer(one.owner, {kind: 'panel'});
  t.after(() => closeLayer(one.owner));
  kept.show({area, height: 90, size: 90});
  assert.equal(area.style.insetBlockEnd, '78px');
  assert.equal(row.style.marginBlockStart, '106px');
});

test('notify.js and the toast sheet keep to it', () => {
  const notify = read('src/core/js/notify.js');
  assert.match(notify, /place: \(\{zIndex, index\}\) => \{[\s\S]*?state\.place\.watch\(\);/u, 'every change of the stack is heard');
  assert.match(notify, /stackEntering !== undefined && state\.place\.lift === null/u, 'over a sheet a message does not come in across the buttons');
  assert.match(notify, /state\.place\.home\(\);\s*state\.placed = false;/u);
  const css = read('src/component/toast/scss/_css__toast.scss').replace(/\/\*[\s\S]*?\*\//gu, '');
  assert.match(css, /\.sf-notifications \{[^}]*gap: var\(--sf-space-1\\\/2\) var\(--sf-space-1\\\/3\);/u);
  assert.match(css, /\.sf-notifications\[data-placement\^="bottom"\] \{[^}]*transition: inset-block-end/u);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.sf-notifications\[data-placement\^="bottom"\],/u);
});

test('the area moves only when a message stands in its place (GB41, probe notify)', () => {
  const source = read('src/core/js/notify.js');
  // Made without a move: its sheet may come after it, and the way from the
  // window's edge to its place was then drawn as one.
  assert.match(source, /area\.className = 'sf-notifications';\n\s+area\.style\.transition = 'none';/u);
  assert.match(source, /state\.placed = false;\n\s+area\.style\.transition = 'none';/u, 'empty again');
  assert.match(source, /if \(state\.placed && area\.style\.transition && areaPlaced\(area\)\) area\.style\.transition = '';/u);
  // The first place over a sheet gives back what stood there, not the move.
  assert.match(read('src/core/js/notice-place.js'), /const kept = area\.style\.transition;[\s\S]*?area\.style\.transition = kept;/u);
});
