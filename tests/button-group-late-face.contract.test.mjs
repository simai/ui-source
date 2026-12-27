// The row of class buttons (component.button-group) follows the final face of
// its labels, as the Smart elements of tests/late-face-once.contract.test.mjs
// do. Two cases an observer of sizes does not tell of: a group stacked into a
// column, whose buttons are as wide as the group in any face, and a row with
// overflow="more" of sf-button, whose host has no box (display: contents).
//
// The real runtime runs over a controlled measure: a letter is `face` px wide,
// a button its label and 24, «Ещё» 40, the room what its holder says. The
// observer tells only of a box whose size changed, as a browser does. The host
// here is a small stand-in that draws a button; the real one is in the browser
// probe (tests/browser/late-face-once.browser.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import {installPage, settled} from './support/smart-dom.mjs';

const document = installPage();
let face = 10;
document.fonts = Object.assign(new EventTarget(), {ready: Promise.resolve(), check: () => true});

const OUT = 'sf-button-group-out';
const MORE = 'sf-button-group-more';
const host = (node) => node?.localName === 'sf-button';
const control = (item) => (host(item) ? item.firstElementChild : item);
const items = (root) => root.children.filter((item) => !item.classList.contains(MORE));
const stacked = (root) => root.hasAttribute('data-sf-stacked');
const widthOf = (item) => {
  if (!control(item) || item.classList.contains(OUT)) return 0;
  return item.classList.contains(MORE) ? 40 : control(item).textContent.length * face + 24;
};
const rowWidth = (root) => root.children.reduce((sum, item) => sum + widthOf(item), 0);

function boxOf(node) {
  const none = {left: 0, width: 0, height: 0};
  if (!node.isConnected || host(node)) return none;
  if (node.room) return {left: 0, width: node.room, height: 40};
  const root = node.closest('.sf-button-group');
  const {room} = root.parentElement;
  if (node === root) return {left: 0, width: stacked(root) ? room : Math.min(room, rowWidth(root)), height: stacked(root) ? 40 * items(root).length : 40};
  const item = host(node.parentElement) ? node.parentElement : node;
  if (item.parentElement !== root || !widthOf(item)) return none;
  if (stacked(root)) return {left: 0, width: room, height: 40};
  const before = root.children.slice(0, root.children.indexOf(item));
  return {left: before.reduce((sum, one) => sum + widthOf(one), 0), width: widthOf(item), height: 40};
}
HTMLElement.prototype.getBoundingClientRect = function () {
  const {left, width, height} = boxOf(this);
  return {left, right: left + width, width, top: 0, bottom: height, height};
};
HTMLElement.prototype.getClientRects = function () { return boxOf(this).width ? [this.getBoundingClientRect()] : []; };
const style = globalThis.getComputedStyle;
globalThis.getComputedStyle = (node) => ({
  ...style(node), font: '500 14px Text', letterSpacing: 'normal', columnGap: '0px',
  display: node.classList.contains(OUT) ? 'none' : host(node) ? 'contents' : 'flex',
});
const make = document.createElement.bind(document);
document.createElement = (tag, upgrade) => {
  const element = make(tag, upgrade);
  if (tag === 'canvas') element.getContext = () => ({font: '', measureText: (text) => ({width: text.length * face})});
  return element;
};

const watchers = new Set();
globalThis.ResizeObserver = class {
  constructor(callback) { this.callback = callback; this.nodes = new Map(); watchers.add(this); }
  observe(node) { this.nodes.set(node, null); }
  unobserve(node) { this.nodes.delete(node); }
  disconnect() { this.nodes.clear(); }
};
const deliver = () => {
  let told = false;
  for (const watcher of [...watchers]) {
    const changed = [];
    for (const [node, seen] of watcher.nodes) {
      const {width, height} = boxOf(node);
      const now = `${width} ${height}`;
      if (seen === now || (seen === null && !width && !height)) continue;
      watcher.nodes.set(node, now);
      changed.push({target: node});
    }
    if (changed.length) { told = true; watcher.callback(changed, watcher); }
  }
  return told;
};
const ROUNDS = 24;
const still = async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    await settled();
    if (!deliver()) return round;
  }
  return ROUNDS;
};
const arrive = async (width) => { face = width; await still(); document.fonts.dispatchEvent(new Event('loadingdone')); return still(); };

let draws = true;
class Button extends HTMLElement {
  connectedCallback() { if (draws && !this.firstElementChild) this.draw(); }
  draw() {
    const button = document.createElement('button');
    button.className = 'sf-button';
    button.textContent = this.getAttribute('text') ?? '';
    this.replaceChildren(button);
  }
}
customElements.define('sf-button', Button);
// The page here tells of every attribute; the runtime asks for a few, and
// writes others itself.
const Observer = globalThis.MutationObserver;
globalThis.MutationObserver = class extends Observer {
  constructor(callback) {
    super((records) => {
      const asked = records.filter((record) => !this.filter || this.filter.includes(record.attributeName));
      if (asked.length) callback(asked, this);
    });
  }
  observe(node, options) { this.filter = options?.attributeFilter; super.observe(node, options); }
};
const {initButtonGroups} = await import('../src/component/button-group/js/_button-group.js');

// 22 letters: 316 px in the wide face, 272 in the narrow one.
const LABELS = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
const button = {
  'class buttons': (text) => { const one = document.createElement('button'); one.className = 'sf-button'; one.textContent = text; return one; },
  'sf-button': (text) => { const one = document.createElement('sf-button'); one.setAttribute('text', text); return one; },
};
async function group(kind, overflow, room) {
  const holder = document.createElement('div');
  holder.room = room;
  const root = document.createElement('div');
  root.className = 'sf-button-group';
  if (overflow) root.setAttribute('overflow', 'more');
  // Not the row's main action, which never leaves it.
  for (const text of LABELS) { const one = button[kind](text); one.setAttribute('appearance', 'outline'); root.append(one); }
  holder.append(root);
  document.body.append(holder);
  initButtonGroups(root);
  await still();
  return {root, end: async () => { holder.remove(); await still(); }};
}
const shown = (root) => (stacked(root) ? 'column' : root.children.filter((item) => !item.classList.contains(OUT)).map((item) => (item.classList.contains(MORE) ? '+' : control(item).textContent)).join(' '));
const fresh = async (kind, overflow, room, width) => {
  face = width;
  const {root, end} = await group(kind, overflow, room);
  const seen = shown(root);
  await end();
  return seen;
};

for (const kind of Object.keys(button)) for (const overflow of [false, true]) {
  const name = `${kind}, ${overflow ? 'overflow="more"' : 'a group that stacks'}`;
  test(`${name}: a face that comes late fits the row as one that was there`, async () => {
    for (const [first, last] of [[10, 8], [8, 10]]) for (const room of [200, 250, 280, 300, 320]) {
      const want = await fresh(kind, overflow, room, last);
      face = first;
      const {root, end} = await group(kind, overflow, room);
      const rounds = await arrive(last);
      assert.equal(shown(root), want, `room ${room}, a letter ${first} then ${last}`);
      assert.ok(rounds < ROUNDS, `room ${room}: it comes to rest`);
      await end();
    }
    assert.notEqual(await fresh(kind, overflow, 290, 10), await fresh(kind, overflow, 290, 8), 'the two faces fit differently at 290');
  });
}

test('overflow="more" of sf-button: a label that grows is measured, with no face and no new room', async () => {
  face = 10;
  const {root, end} = await group('sf-button', true, 320);
  assert.equal(shown(root), LABELS.join(' '));
  control(root.children[0]).textContent = 'Alphabet';
  await still();
  assert.match(shown(root), /^Alphabet Bravo .*\+$/u);
  assert.ok(rowWidth(root) <= 320, 'the row stays in its room');
  await end();
});

test('overflow="more" of sf-button: buttons drawn after the group is bound are measured', async () => {
  face = 10;
  const want = await fresh('sf-button', true, 250, 10);
  draws = false;
  const {root, end} = await group('sf-button', true, 250);
  draws = true;
  for (const item of root.children) {
    item.draw();
    // The page here has no event path: the root is told whose event it is.
    root.dispatchEvent(Object.defineProperty(new Event('sf-after-render'), 'target', {value: item}));
  }
  await still();
  assert.equal(shown(root), want);
  await end();
});

test('a face that changes no label leaves the row alone', async () => {
  for (const overflow of [false, true]) {
    face = 10;
    const {root, end} = await group('sf-button', overflow, 250);
    let written = 0;
    const own = root.setAttribute;
    root.setAttribute = function (...one) { written += 1; return own.apply(this, one); };
    document.fonts.dispatchEvent(new Event('loadingdone'));
    await still();
    assert.equal(written, 0, `overflow ${overflow}`);
    await end();
  }
});
