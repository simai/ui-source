import assert from 'node:assert/strict';
import test from 'node:test';

// A horizontal order runs from the right in a right-to-left page. The drag
// module read it from the left there: a column dragged past its neighbour
// stayed where it was, and one dragged back changed places the wrong way.
// What is held here is the mirror: a right-to-left layout answers a mirrored
// pointer with the same place, and draws the mirrored line or outline. The
// left-to-right and the vertical answers are written out, so they cannot move.

const WIDTH = 400;
const mirrored = (rect) => ({left: WIDTH - rect.left - rect.width, top: rect.top, width: rect.width, height: rect.height});
const full = (rect) => ({...rect, right: rect.left + rect.width, bottom: rect.top + rect.height});

// As much of a page as the module asks for.
class Node {
  constructor(rect = {left: 0, top: 0, width: 0, height: 0}, attributes = {}) {
    this.rect = rect; this.attributes = {...attributes}; this.children = []; this.style = {}; this.dataset = {};
    this.listeners = []; this.parentElement = null; this.isConnected = true; this.tagName = 'DIV'; this.direction = 'ltr';
    this.classList = {add() {}, remove() {}};
  }
  getBoundingClientRect() { return full(this.rect); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) { return name in this.attributes; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  querySelectorAll(selector) { return selector.includes('data-sf-sortable-item') ? this.children.filter((child) => child.hasAttribute('data-sf-sortable-item')) : []; }
  querySelector() { return null; }
  contains(node) { return node === this || this.children.includes(node); }
  closest(selector) { return selector === 'sf-sortable' ? (this.isList ? this : this.parentElement) : this.hasAttribute('data-sf-sortable-item') ? this : null; }
  append(...nodes) { for (const node of nodes) { node.remove(); node.parentElement = this; this.children.push(node); } }
  remove() { const from = this.parentElement?.children; if (from?.includes(this)) from.splice(from.indexOf(this), 1); this.parentElement = null; }
  before(node) { node.remove(); node.parentElement = this.parentElement; this.parentElement.children.splice(this.parentElement.children.indexOf(this), 0, node); }
  after(node) { node.remove(); node.parentElement = this.parentElement; this.parentElement.children.splice(this.parentElement.children.indexOf(this) + 1, 0, node); }
  get nextElementSibling() { const row = this.parentElement?.children ?? []; return row[row.indexOf(this) + 1] ?? null; }
  cloneNode() { return new Node(this.rect, this.attributes); }
  addEventListener(type, call, options) { this.listeners.push({type, call, signal: options?.signal}); }
  removeEventListener(type, call) { this.listeners = this.listeners.filter((entry) => entry.type !== type || entry.call !== call); }
  dispatchEvent() { return true; }
  fire(type, event) { for (const entry of [...this.listeners]) if (entry.type === type && !entry.signal?.aborted) entry.call(event); }
}

const body = new Node();
const page = new Node();
page.body = body;
page.documentElement = new Node();
page.scrollingElement = null;
page.createElement = () => new Node();
page.querySelector = (selector) => (selector.startsWith('.sf-sortable-indicator') ? body.children.find((node) => node.className === 'sf-sortable-indicator') ?? null : null);
const windowEvents = new Node();
Object.assign(globalThis, {
  document: page, Element: Node, HTMLElement: Node,
  getComputedStyle: (node) => ({direction: node.direction, overflowX: 'visible', overflowY: 'visible', borderRadius: '0px'}),
  addEventListener: windowEvents.addEventListener.bind(windowEvents), removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
});
const {attachSortable, defineSortable} = await import('../src/core/js/composition/sortable.mjs');
let SfSortable = null;
defineSortable({get: () => undefined, define: (name, element) => { SfSortable = element; }});
const {createSortableInserter, insertionGeometry, nearestInsertion} = await import('../src/core/js/composition/sortable-inserter.mjs');
const shared = globalThis.__sfSortableSharedV1;

const itemsOf = (rects, names) => rects.map((rect, at) => new Node(rect, {'data-sf-sortable-item': names[at]}));

// One drag through SF.Sortable.attach: the item taken, the pointer let go at x, y.
function attached(rects, {rtl = false, take, x, y = 15, ...options}) {
  const row = new Node({left: 0, top: 0, width: WIDTH, height: 30});
  row.direction = rtl ? 'rtl' : 'ltr';
  const cells = itemsOf(rects, ['A', 'B', 'C', 'D']);
  row.append(...cells);
  const intents = [];
  const detach = attachSortable(row, {items: '[data-sf-sortable-item]', keyboard: false, onIntent: ({item, index}) => intents.push([item, index]), ...options});
  const from = cells[take].getBoundingClientRect();
  const pointer = {pointerId: 1, pointerType: 'mouse', preventDefault() {}};
  row.fire('pointerdown', {...pointer, button: 0, target: cells[take], clientX: from.left + from.width / 2, clientY: from.top + from.height / 2});
  windowEvents.fire('pointermove', {...pointer, clientX: x, clientY: y});
  const drawn = body.children.find((node) => ['sf-sortable-indicator', 'sf-sortable-column-outline'].includes(node.className));
  const outline = drawn ? {left: parseFloat(drawn.style.left), width: parseFloat(drawn.style.width), top: parseFloat(drawn.style.top)} : null;
  windowEvents.fire('pointerup', pointer);
  detach();
  body.children = [];
  return {intents, outline};
}

// One drag over an sf-sortable list: the place it names and what it draws.
function listed(rects, {rtl = false, orientation = '', take = 0, x, y, preview = ''}) {
  const list = Object.assign(new SfSortable(), {isList: true, tagName: 'SF-SORTABLE', rect: {left: 0, top: 0, width: WIDTH, height: 200}, direction: rtl ? 'rtl' : 'ltr'});
  list.setAttribute('group', 'g');
  if (orientation) list.setAttribute('orientation', orientation);
  if (preview) list.setAttribute('preview', preview);
  const cells = itemsOf(rects, ['A', 'B', 'C', 'D']);
  list.append(...cells);
  page.elementFromPoint = () => list;
  shared.session = {source: cells[take], sourceBox: cells[take].getBoundingClientRect(), item: cells[take].getAttribute('data-sf-sortable-item'),
    sourceIndex: take, fromList: list, from: 'g', group: 'g', mode: 'move', silhouette: preview !== 'line', wrappedLists: new Set()};
  list.retarget(x, y);
  const {index} = shared.session;
  const line = body.children.find((node) => node.className === 'sf-sortable-indicator' && !node.hidden);
  const outline = line ? {left: parseFloat(line.style.left), width: parseFloat(line.style.width)} : null;
  const order = list.children.map((node) => node.getAttribute('data-sf-sortable-item') ?? '_').join('');
  shared.session = null;
  body.children = [];
  return {index, outline, order};
}

// An item picked up by keyboard in one of three lists side by side, and the keys
// pressed then: the list and the place it stands at after each.
function carried(keys, {rtl = false, from = 1, stacked = false} = {}) {
  const row = new Node({left: 0, top: 0, width: WIDTH, height: 200});
  row.direction = rtl ? 'rtl' : 'ltr';
  const lists = ['one', 'two', 'three'].map((id, at) => {
    const box = stacked ? {left: 0, top: at * 90, width: 120, height: 80} : {left: at * 130, top: 0, width: 120, height: 200};
    const list = Object.assign(new SfSortable(), {isList: true, tagName: 'SF-SORTABLE', rect: rtl ? mirrored(box) : box, direction: row.direction, announce() {}});
    list.setAttribute('id', id);
    list.setAttribute('group', 'g');
    list.append(...itemsOf([0, 40].map((top) => ({left: list.rect.left, top: list.rect.top + top, width: 120, height: 40})), [`${id}-1`, `${id}-2`]));
    return list;
  });
  row.append(...lists);
  page.querySelectorAll = (selector) => (selector === 'sf-sortable' ? lists : []);
  const [source] = lists[from].children;
  shared.session = {source, item: source.getAttribute('data-sf-sortable-item'), sourceIndex: 0, index: 0, fromList: lists[from], list: lists[from],
    from: lists[from].getAttribute('id'), group: 'g', mode: 'move', input: 'keyboard'};
  const stood = keys.map((key) => {
    lists[from].onKeyDown({key, target: source, preventDefault() {}, stopPropagation() {}});
    return `${shared.session.list.getAttribute('id')} ${shared.session.index}`;
  });
  shared.session = null;
  body.children = [];
  return stood;
}

// The insertion places of a list, first to last.
function places(rects, {rtl = false, orientation = ''} = {}) {
  const list = Object.assign(new Node({left: 0, top: 0, width: WIDTH, height: 200}), {clientLeft: 0, clientTop: 0, clientWidth: WIDTH, clientHeight: 200, direction: rtl ? 'rtl' : 'ltr'});
  if (orientation) list.setAttribute('orientation', orientation);
  const all = rects.map((rect) => new Node(rect));
  return {at: rects.map((rect, index) => index).concat(rects.length).map((index) => insertionGeometry(list, all, index)), near: (x, y) => nearestInsertion(list, all, x, y)?.index};
}

const columns = [0, 100, 200, 300].map((left) => ({left, top: 0, width: 100, height: 30}));
const rows = [0, 40, 80, 120].map((top) => ({left: 0, top, width: WIDTH, height: 40}));
const grid = [[0, 0], [200, 0], [0, 50], [200, 50]].map(([left, top]) => ({left, top, width: 200, height: 50}));
const flip = (outline) => outline && {...outline, left: WIDTH - outline.left - outline.width};

test('left to right: a column goes past the neighbour whose middle the pointer passed', () => {
  assert.deepEqual(attached(columns, {take: 0, x: 160}).intents, [['A', 1]]);
  assert.deepEqual(attached(columns, {take: 0, x: 140}).intents, []);
  assert.deepEqual(attached(columns, {take: 0, x: 390}).intents, [['A', 3]]);
  assert.deepEqual(attached(columns, {take: 2, x: 140}).intents, [['C', 1]]);
  assert.deepEqual(attached(columns, {take: 3, x: 10}).intents, [['D', 0]]);
  assert.deepEqual(attached(columns, {take: 0, x: 160}).outline, {left: 100, width: 100, top: 0});
  assert.deepEqual(attached(columns, {take: 2, x: 140, preview: 'line'}).outline, {left: 99, width: 2, top: 0});
});

test('right to left: a column dragged past its neighbour goes after it, and back before it', () => {
  const rtl = columns.map(mirrored);
  // A stands at the right end; its neighbour B is on its left.
  assert.deepEqual(attached(rtl, {rtl: true, take: 0, x: WIDTH - 160}).intents, [['A', 1]]);
  assert.deepEqual(attached(rtl, {rtl: true, take: 0, x: WIDTH - 140}).intents, []);
  assert.deepEqual(attached(rtl, {rtl: true, take: 1, x: WIDTH - 40}).intents, [['B', 0]]);
  assert.deepEqual(attached(rtl, {rtl: true, take: 3, x: WIDTH - 10}).intents, [['D', 0]]);
});

test('right to left: every pointer place of a head row answers as its mirror, and draws the mirror', () => {
  for (const preview of ['column', 'line']) for (const take of [0, 1, 2, 3]) for (let x = 5; x < WIDTH; x += 10) {
    const ltr = attached(columns, {take, x, preview});
    const rtl = attached(columns.map(mirrored), {rtl: true, take, x: WIDTH - x, preview});
    assert.deepEqual(rtl, {intents: ltr.intents, outline: flip(ltr.outline)}, `${preview}, ${'ABCD'[take]} at ${x}`);
  }
});

test('columns of unequal width mirror as well', () => {
  const wide = [[0, 40], [40, 180], [220, 60], [280, 120]].map(([left, width]) => ({left, top: 0, width, height: 30}));
  for (const take of [0, 1, 2, 3]) for (let x = 5; x < WIDTH; x += 10) {
    const ltr = attached(wide, {take, x});
    assert.deepEqual(attached(wide.map(mirrored), {rtl: true, take, x: WIDTH - x}), {intents: ltr.intents, outline: flip(ltr.outline)}, `${'ABCD'[take]} at ${x}`);
  }
});

test('rows go down the page in either direction', () => {
  for (const rtl of [false, true]) {
    const drag = (take, y) => attached(rows, {rtl, take, x: 200, y, orientation: 'vertical'});
    assert.deepEqual(drag(0, 70).intents, [['A', 1]]);
    assert.deepEqual(drag(0, 50).intents, []);
    assert.deepEqual(drag(3, 5).intents, [['D', 0]]);
    assert.deepEqual(drag(0, 70).outline, {left: 0, width: WIDTH, top: 79});
  }
});

test('sf-sortable: a horizontal list and a grid mirror; a vertical list does not change', () => {
  assert.deepEqual(listed(columns, {orientation: 'horizontal', x: 160, y: 15}), {index: 1, outline: null, order: 'AB_CD'});
  assert.deepEqual(listed(grid, {x: 350, y: 25}), {index: 1, outline: null, order: 'AB_CD'});
  for (const preview of ['', 'line']) for (const take of [0, 1, 2, 3]) for (let x = 5; x < WIDTH; x += 10) {
    const where = `${preview || 'outline'}, ${'ABCD'[take]} at ${x}`;
    const across = listed(columns, {orientation: 'horizontal', take, x, y: 15, preview});
    assert.deepEqual(listed(columns.map(mirrored), {rtl: true, orientation: 'horizontal', take, x: WIDTH - x, y: 15, preview}), {...across, outline: flip(across.outline)}, `row: ${where}`);
    for (const y of [25, 75]) {
      const cell = listed(grid, {take, x, y, preview});
      assert.deepEqual(listed(grid.map(mirrored), {rtl: true, take, x: WIDTH - x, y, preview}), {...cell, outline: flip(cell.outline)}, `grid row ${y}: ${where}`);
    }
  }
  for (const rtl of [false, true]) {
    assert.deepEqual(listed(rows, {rtl, x: 200, y: 70}), {index: 1, outline: null, order: 'AB_CD'});
    assert.deepEqual(listed(rows, {rtl, x: 200, y: 70, preview: 'line'}), {index: 1, outline: {left: 0, width: WIDTH}, order: 'ABCD'});
  }
});

test('an item carried by keyboard goes to the list the arrow points at', () => {
  assert.deepEqual(carried(['ArrowRight', 'ArrowLeft', 'ArrowLeft']), ['three 0', 'two 0', 'one 0']);
  // Right to left the first list stands at the right, the third at the left.
  assert.deepEqual(carried(['ArrowRight', 'ArrowLeft', 'ArrowLeft'], {rtl: true}), ['one 0', 'two 0', 'three 0']);
  // Lists one under another have no side: back and on, either way of writing.
  for (const rtl of [false, true]) assert.deepEqual(carried(['ArrowRight', 'ArrowLeft', 'ArrowLeft'], {rtl, stacked: true}), ['three 0', 'two 0', 'one 0']);
  // Nothing stands beyond the last list on either side.
  assert.deepEqual(carried(['ArrowRight'], {from: 2}), ['three 0']);
  assert.deepEqual(carried(['ArrowLeft'], {rtl: true, from: 2}), ['three 0']);
  for (const rtl of [false, true]) assert.deepEqual(carried(['ArrowDown', 'ArrowUp', 'ArrowUp'], {rtl}), ['two 1', 'two 0', 'two 0']);
});

test('the insertion points of a row and of a grid mirror; those of a vertical list do not change', () => {
  const uneven = [[0, 40], [50, 180], [240, 60]].map(([left, width]) => ({left, top: 0, width, height: 30}));
  const cells = [[0, 0, 150], [170, 0, 230], [0, 50, 150], [170, 50, 230]].map(([left, top, width]) => ({left, top, width, height: 40}));
  assert.deepEqual(places(uneven, {orientation: 'horizontal'}).at.map(({at}) => at), [0, 45, 235, 300]);
  assert.deepEqual(places(uneven.map(mirrored), {rtl: true, orientation: 'horizontal'}).at.map(({at}) => at), [400, 355, 165, 100]);
  assert.deepEqual(places(cells).at.map(({at, start}) => [at, start]), [[0, 0], [160, 0], [0, 50], [160, 50], [400, 50]]);
  assert.deepEqual(places(cells.map(mirrored), {rtl: true}).at.map(({at, start}) => [at, start]), [[400, 0], [240, 0], [400, 50], [240, 50], [0, 50]]);
  for (let x = 2; x < WIDTH; x += 7) {
    assert.equal(places(uneven.map(mirrored), {rtl: true, orientation: 'horizontal'}).near(WIDTH - x, 15), places(uneven, {orientation: 'horizontal'}).near(x, 15), `row at ${x}`);
    for (const y of [20, 70]) assert.equal(places(cells.map(mirrored), {rtl: true}).near(WIDTH - x, y), places(cells).near(x, y), `grid at ${x}, ${y}`);
  }
  const down = places(rows);
  assert.deepEqual(down.at.map(({axis, at}) => [axis, at]), [['y', 0], ['y', 40], ['y', 80], ['y', 120], ['y', 160]]);
  assert.deepEqual(places(rows, {rtl: true}).at, down.at);
  assert.deepEqual(places([], {rtl: true, orientation: 'horizontal'}).at, places([], {orientation: 'horizontal'}).at);
});

test('the arrows on the insertion point go the way they point across a row and a grid', () => {
  const walk = (rects, {rtl = false, orientation = ''}, keys) => {
    const list = Object.assign(new Node({left: 0, top: 0, width: WIDTH, height: 200}), {isList: true, clientLeft: 0, clientTop: 0, clientWidth: WIDTH, clientHeight: 200, scrollLeft: 0, scrollTop: 0,
      direction: rtl ? 'rtl' : 'ltr', inserterItems: [{value: 'text', label: 'Text'}], announce() {}, updateInstructions() {}, toggleAttribute() {}});
    if (orientation) list.setAttribute('orientation', orientation);
    list.append(...itemsOf(rects, ['A', 'B', 'C', 'D']));
    const made = [];
    page.createElement = () => { const node = Object.assign(new Node(), {toggleAttribute() {}, compareDocumentPosition: () => 0}); made.push(node); return node; };
    Object.defineProperty(Node.prototype, 'parentNode', {configurable: true, get() { return this.parentElement; }});
    globalThis.Node ??= {DOCUMENT_POSITION_FOLLOWING: 4};
    const controller = createSortableInserter(list);
    controller.connect();
    const [control] = made;
    const button = control.children[0];
    page.activeElement = button;
    const press = (key) => button.fire('keydown', {key, preventDefault() {}, target: button});
    press('Home');
    const stood = keys.map((key) => { press(key); return Number(control.dataset.index); });
    controller.disconnect();
    page.activeElement = null;
    page.createElement = () => new Node();
    return stood;
  };
  const keys = ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'];
  const turned = ['ArrowLeft', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'];
  for (const [rects, orientation] of [[columns, 'horizontal'], [grid, '']]) {
    assert.deepEqual(walk(rects, {orientation}, keys), [1, 2, 1, 2, 1]);
    assert.deepEqual(walk(rects.map(mirrored), {rtl: true, orientation}, turned), [1, 2, 1, 2, 1]);
  }
  for (const rtl of [false, true]) assert.deepEqual(walk(rows, {rtl}, keys), [1, 2, 1, 2, 1]);
});
