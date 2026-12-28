// How many times a page of names is laid out while each asks whether it is cut
// (Larena 1.7.145: 20 rows of sf-reference-link, 78 layouts of the whole page,
// 0.87 s on the list). A browser lays the page out when a size is read after a
// write, so an element that reads and writes in its turn costs one layout an
// element. The real elements, the Smart base and lit run here; the page counts:
// a write to the document makes it dirty, a size read from a dirty page is a
// layout. Milliseconds are for tests/browser/reference-link-layouts.browser.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import {installPage} from './support/smart-dom.mjs';

const document = installPage();

// ---- the frame: tasks, the frame's callbacks, layout, the observers ---------
let queue = new Map();
let ids = 0;
globalThis.requestAnimationFrame = (call) => { ids += 1; queue.set(ids, call); return ids; };
globalThis.cancelAnimationFrame = (id) => queue.delete(id);
const observers = new Set();
globalThis.ResizeObserver = class {
  constructor(call) { this.call = call; this.seen = new Map(); observers.add(this); }
  observe(node) { this.seen.set(node, null); }
  unobserve(node) { this.seen.delete(node); }
  disconnect() { this.seen.clear(); }
};
const turn = () => new Promise((done) => { setTimeout(done, 0); });

// ---- the measure ------------------------------------------------------------
// The ruler of word-break.js is apart: fixed, hidden, its layout contained. It
// is written and read for each word of a name on two lines, and counted on its
// own, so that nothing is hidden: the page around it stays as it was.
const page = {dirty: false, layouts: 0, writes: 0, ruler: 0, room: 100};
const ruled = (node) => { const ruler = globalThis.SF?.__sfButtonRuler; return Boolean(ruler?.contains(node)); };
const wrote = (node) => { if (ruled(node)) page.ruler += 1; else if (node.isConnected) { page.dirty = true; page.writes += 1; } };
const read = (node) => { if (page.dirty && node.isConnected && !ruled(node)) { page.dirty = false; page.layouts += 1; } };
const proto = (name) => { for (let at = HTMLElement.prototype; at; at = Object.getPrototypeOf(at)) if (Object.hasOwn(at, name)) return at; return null; };
for (const name of ['insertBefore', 'remove', 'write']) {
  const on = proto(name);
  const was = on[name];
  on[name] = function (...given) { if (name === 'remove') wrote(this); const answer = was.apply(this, given); if (name !== 'remove') wrote(this); return answer; };
}
const LETTER = 10;
const width = (node) => node.textContent.trim().length * LETTER;
const measure = (name, get) => Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get() { read(this); return get(this); }});
measure('clientWidth', (node) => Math.min(page.room, width(node)));
measure('scrollWidth', (node) => width(node));
measure('clientHeight', () => 20);
measure('scrollHeight', () => 20);
HTMLElement.prototype.getClientRects = function () { read(this); return this.isConnected ? [1] : []; };
HTMLElement.prototype.getBoundingClientRect = function () {
  read(this);
  const wraps = Boolean(this.closest('.sf-reference-link--wrap, .sf-tag--wrap, .sf-badge--wrap'));
  const own = width(this);
  return {top: 0, left: 0, right: 0, bottom: 0, width: wraps ? Math.min(page.room, own) : own, height: wraps && own > page.room ? 40 : 20};
};
// The page's own finds every id; the selector of smart-dom reads no "/".
document.getElementById = (id) => { const find = (node) => { for (const one of node.children) { if (one.id === id) return one; const inside = find(one); if (inside) return inside; } return null; }; return find(document.documentElement); };
const style = globalThis.getComputedStyle;
globalThis.getComputedStyle = (node) => ({...style(node), lineHeight: '20px', fontSize: '14px'});

const errors = [];
const say = console.error;
console.error = (...told) => { errors.push(told.map(String).join(' ')); say(...told); };

// One frame, as the browser runs it. Answers how many times it was laid out
// because a callback read a dirty page: its own layout is not counted.
async function frame() {
  const before = page.layouts;
  const now = [...queue.values()];
  queue = new Map();
  for (const call of now) { call(); await turn(); }
  const forced = page.layouts - before;
  page.dirty = false;
  for (const one of [...observers]) {
    const changed = [...one.seen].filter(([node, was]) => node.isConnected && was !== `${page.room}/${width(node)}`);
    for (const [node] of changed) one.seen.set(node, `${page.room}/${width(node)}`);
    if (changed.length) { const written = page.writes; one.call([]); await turn(); assert.equal(page.writes, written, 'nothing is written while the observer delivers'); }
  }
  return forced;
}
async function rest() {
  let forced = 0;
  for (let at = 0; at < 8; at += 1) forced += await frame();
  assert.equal(queue.size, 0, 'nothing is asked for ever');
  return forced;
}
async function draw(count, make) {
  document.body.replaceChildren();
  page.room = 100;
  await turn();
  await rest();
  errors.length = 0;
  const list = document.createElement('div');
  const all = Array.from({length: count}, (_, index) => make(index));
  list.append(...all);
  const before = page.layouts;
  document.body.append(list);
  // The elements draw in their microtasks, before the first frame.
  await turn();
  const drawn = page.layouts - before;
  const forced = drawn + await rest();
  assert.deepEqual(errors, []);
  return {all, drawn, forced};
}

await import('../src/smart/reference-link/index.js');
await import('../src/smart/tag/index.js');
await import('../src/smart/button/index.js');

const make = (tag, given) => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(given)) element.setAttribute(name, value);
  return element;
};
const LONG = 'A name longer than its place';
const link = (given = {}) => (index) => make('sf-reference-link', {href: `/${index}`, line: '1', label: `${LONG} ${index}`, ...given});
const tag = (given = {}) => (index) => make('sf-tag', {text: `${LONG} ${index}`, ...given});
const button = (given = {}) => (index) => make('sf-button', {text: `${LONG} ${index}`, overflow: 'truncate', ...given});
const surfaceOf = (one) => { const id = one.querySelector('[data-tooltip]')?.getAttribute('data-tooltip'); return id ? one.querySelectorAll('.sf-tooltip').find((node) => node.id === id) : null; };

// 20 and 200 cost the same: the count does not follow the rows.
for (const [name, one, most] of [
  ['reference links whose names are cut', link(), 1],
  ['reference links whose names fit', link({label: 'Short'}), 1],
  ['reference links that wrap', link({overflow: 'wrap'}), 2],
  ['reference links that wrap and break a word', link({overflow: 'wrap', label: 'Incomprehensibilities of a name'}), 2],
  // These draw their tooltip in the template: all are read, then all drawn.
  ['tags whose names are cut', tag(), 2],
  ['tags whose names fit', tag({text: 'Short'}), 2],
  ['buttons whose names are cut', button(), 2],
]) {
  test(`${name}: 20 and 200 cost the same layouts`, async () => {
    const few = await draw(20, one);
    const many = await draw(200, one);
    assert.equal(few.all.filter((each) => each.children.length).length, 20, 'they are drawn');
    if (name.startsWith('reference')) assert.equal(many.drawn, 0, 'nothing is measured while the page is still being written');
    assert.deepEqual([few.forced <= most, many.forced], [true, few.forced], `20: ${few.forced}, 200: ${many.forced}`);
  });
}

test('narrowed and widened: one layout for all, the names follow', async () => {
  const {all} = await draw(200, link());
  for (const [room, cut] of [[1000, 0], [100, 200], [90, 200]]) {
    page.room = room;
    const forced = await rest();
    assert.ok(forced <= 1, `room ${room}: ${forced}`);
    assert.equal(all.filter(surfaceOf).length, cut, `room ${room}`);
  }
});

test('a cut name has its whole words in a hidden tooltip of its own; one that fits has none', async () => {
  const {all} = await draw(20, link());
  const surfaces = all.map(surfaceOf);
  assert.equal(new Set(surfaces.map((one) => one.id)).size, 20, 'twenty ids');
  surfaces.forEach((one, index) => {
    assert.equal(one.hidden, true);
    assert.equal(one.querySelector('.sf-tooltip-text').textContent, `${LONG} ${index}`);
    assert.equal(all[index].querySelector('a').getAttribute('data-tooltip'), one.id, 'on the link, which takes the pointer and the focus');
  });
  const short = await draw(20, link({label: 'Short'}));
  assert.equal(short.all.some((one) => one.querySelector('.sf-tooltip, [data-tooltip]')), false);
});

test('the tooltip is there in the first frame that shows the name', async () => {
  document.body.replaceChildren();
  await rest();
  const one = link()(1);
  document.body.append(one);
  await turn();
  await frame();
  assert.ok(surfaceOf(one));
});

test('another name: the tooltip says it; a disabled link has none', async () => {
  const {all: [one]} = await draw(1, link());
  const first = surfaceOf(one);
  one.setAttribute('label', `${LONG}, another`);
  await turn(); await rest();
  assert.equal(surfaceOf(one), first, 'the same surface');
  assert.equal(first.querySelector('.sf-tooltip-text').textContent, `${LONG}, another`);
  one.setAttribute('disabled', '');
  await turn(); await rest();
  assert.equal(one.querySelector('.sf-tooltip'), null);
});

test('taken out before the frame, and placed again: no tooltip is lost', async () => {
  document.body.replaceChildren();
  await rest();
  const one = link()(1);
  document.body.append(one);
  await turn();
  one.remove();
  await rest();
  document.body.append(one);
  await turn(); await rest();
  assert.equal(surfaceOf(one)?.querySelector('.sf-tooltip-text').textContent, `${LONG} 1`);
});

test('a drawn page at rest: a second look writes nothing', async () => {
  await draw(20, link());
  for (const one of observers) for (const node of one.seen.keys()) one.seen.set(node, 'another');
  const written = page.writes;
  await rest();
  assert.equal(page.writes, written);
});
