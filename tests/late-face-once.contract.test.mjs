// The components that waited for the page's faces once, by document.fonts.ready:
// that promise is resolved before a face is asked for, and a face that comes
// later changes the words and not the box the component watches. Here a face
// comes after the fit, on loadingdone alone, and the fit has to be the one the
// face would have got had it been there first.
//
// The real elements run over a controlled measure: a letter is `face` px wide,
// a box as wide as its holder says. The observer is an honest one: it tells
// only of a box whose size changed, as a browser does; so a component that
// already learns of the face from its own box is green without a listener.
// Pixels are the browser probe's (tests/browser/late-face-once.browser.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import {installPage, settled} from './support/smart-dom.mjs';

const document = installPage();
let face = 10;
document.fonts = Object.assign(new EventTarget(), {ready: Promise.resolve(), check: () => true});

// Who listens for a face.
const listeners = new Set();
for (const [name, note] of [['addEventListener', 'add'], ['removeEventListener', 'delete']]) {
  const own = document.fonts[name];
  document.fonts[name] = function (type, listener, options) {
    if (type === 'loadingdone') listeners[note](listener);
    return own.call(this, type, listener, options);
  };
}

const has = (node, name) => Boolean(node.classList?.contains(name));
const within = (node, selector) => Boolean(node.closest?.(selector));
const words = (node) => node.textContent.trim().length * face;
const sum = (numbers) => numbers.reduce((all, one) => all + one, 0);
const roomOf = (node) => { for (let at = node; at; at = at.parentElement) if (at.room) return at.room; return 0; };
const stepsNeed = (list) => sum(list.querySelectorAll('.sf-step-container').map((label) => words(label) + 32));
const shownName = (name) => name.querySelector(name.hasAttribute('data-fitted') ? '.sf-file-preview-fit' : '.sf-file-preview-full');
// A tag, and a plain row's «+N»: the text and 16.
let figures = {};
// The compact density: shorter letters, less padding, a lower tag. Nothing is
// written on any element of a row: its sizes change by the sheet alone.
let compact = false;
const tagHeight = () => (compact ? 24 : 32);
const tagWidth = (tag) => { const text = tag.getAttribute('text') ?? tag.textContent.trim(); return text.length * (compact ? face - 1 : face) + (compact ? 8 : 16) + (figures[text] ?? 0); };
const tagRow = (node) => node?.localName === 'sf-tag-group' || has(node, 'page-tags');

function boxOf(node) {
  const room = roomOf(node);
  const box = (width, height = 32) => ({width, height});
  if (!room || within(node, '[hidden]')) return box(0, 0);
  if (has(node, 'sf-button-group')) {
    const need = sum(node.querySelectorAll('.sf-button-group-segment').map((one) => words(one) + 24)) + 8;
    if (node.hasAttribute('data-sf-measure') || has(node, 'sf-button-group--folded')) return box(need);
    return box(has(node, 'sf-button-group--full-width') ? room : Math.min(need, room));
  }
  if (within(node, '.sf-steps')) {
    const frame = node.closest('.sf-wizard');
    if (frame?.getAttribute('data-sf-progress-fit') === 'count' && !frame.hasAttribute('data-sf-measure')) return box(0, 0);
    const root = node.closest('.sf-steps');
    const list = root.querySelector('.sf-steps-container');
    const height = has(root, 'sf-steps--layout-column') ? 40 * list.children.length : 32;
    return box(node === list && root.hasAttribute('data-sf-measure') ? stepsNeed(list) : room, height);
  }
  // «+N» makes its row a little higher, as a fold of its own can.
  if (tagRow(node)) return box(room, tagHeight() + (node.querySelector(':scope > [data-sf-tag-group-more], :scope > [data-sf-tag-more]') ? 2 : 0));
  if (node.localName === 'sf-tag') return box(node.hasAttribute('data-sf-tag-over') ? 0 : tagWidth(node));
  if (node.hasAttribute('data-sf-tag-more')) return box(tagWidth(node));
  if (node.hasAttribute('data-sf-tag-group-more')) return box(tagWidth(node.querySelector('sf-tag')));
  if (has(node, 'sf-file-preview-name')) return box(room, 20 * Math.min(Number(node.dataset.lines), Math.ceil(words(shownName(node)) / room)));
  if (within(node, '.sf-file-preview-name')) return box(Math.min(words(node), room * Number(node.closest('.sf-file-preview-name').dataset.lines)), 20);
  return box(room);
}

const watchers = new Set();
globalThis.ResizeObserver = class {
  constructor(callback) { this.callback = callback; this.nodes = new Map(); watchers.add(this); }
  observe(node) { this.nodes.set(node, null); }
  unobserve(node) { this.nodes.delete(node); }
  disconnect() { this.nodes.clear(); }
};
// One frame's delivery; true when anything had another size.
const deliver = () => {
  let told = false;
  for (const watcher of [...watchers]) {
    const entries = [];
    for (const [target, seen] of watcher.nodes) {
      const {width, height} = target.isConnected ? boxOf(target) : {width: 0, height: 0};
      if (seen === `${width} ${height}` || (seen === null && !width && !height)) continue;
      watcher.nodes.set(target, `${width} ${height}`);
      entries.push({target, contentRect: {width, height}, borderBoxSize: [{inlineSize: width, blockSize: height}]});
    }
    if (entries.length) { told = true; watcher.callback(entries, watcher); }
  }
  return told;
};
const ROUNDS = 24;
// Frames until nothing changes; the number of them.
const still = async () => {
  for (let round = 0; round < ROUNDS; round += 1) {
    await settled(); await settled();
    if (!deliver()) return round;
  }
  return ROUNDS;
};
const arrive = async (width) => { face = width; await still(); document.fonts.dispatchEvent(new Event('loadingdone')); return still(); };

const nameBox = (node, side, axis) => {
  const lines = Math.ceil(words(shownName(node)) / roomOf(node));
  if (axis === 'width') return side === 'scroll' && Number(node.dataset.lines) === 1 ? Math.max(roomOf(node), words(shownName(node))) : roomOf(node);
  return 20 * (side === 'scroll' ? lines : Math.min(lines, Number(node.dataset.lines)));
};
for (const [name, side, axis] of [['clientWidth', 'client', 'width'], ['clientHeight', 'client', 'height'], ['scrollWidth', 'scroll', 'width'], ['scrollHeight', 'scroll', 'height']]) {
  Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get() {
    if (has(this, 'sf-file-preview-name')) return nameBox(this, side, axis);
    return axis === 'width' ? boxOf(this).width : boxOf(this).height;
  }});
}
Object.defineProperty(HTMLElement.prototype, 'offsetParent', {configurable: true, get() { return this.parentElement; }});
for (const side of ['offsetLeft', 'offsetTop', 'clientLeft', 'clientTop']) HTMLElement.prototype[side] = 0;
HTMLElement.prototype.getBoundingClientRect = function () {
  const {width, height} = boxOf(this);
  // The tags of a row stand one after another, 4 apart.
  const row = tagRow(this.parentElement) ? this.parentElement : null;
  const before = row ? row.children.slice(0, row.children.indexOf(this)).map((one) => boxOf(one).width).filter(Boolean) : [];
  const left = sum(before) + before.length * 4;
  return {top: 0, bottom: height, height, left, right: left + width, width};
};
Object.defineProperty(HTMLElement.prototype, 'innerHTML', {configurable: true, set(markup) { const inert = document.createElement('template'); inert.innerHTML = markup; this.replaceChildren(...inert.content.childNodes); }});
const make = document.createElement.bind(document);
document.createElement = (tag, upgrade) => {
  const element = make(tag, upgrade);
  element.classList[Symbol.iterator] = () => element.className.split(/\s+/u).filter(Boolean).values();
  if (tag === 'canvas') element.getContext = () => ({font: '', measureText: (text) => ({width: text.length * face})});
  return element;
};
const style = globalThis.getComputedStyle;
globalThis.getComputedStyle = (node) => ({
  ...style(node), font: '500 14px Text', fontSize: '16px', letterSpacing: 'normal', flexWrap: 'nowrap', flexDirection: 'row', boxSizing: 'border-box',
  width: `${boxOf(node).width}px`, height: `${boxOf(node).height}px`,
  display: node.hasAttribute?.('data-sf-tag-over') ? 'none' : 'flex',
});

for (const name of ['segmented', 'steps', 'wizard', 'tag', 'tag-group', 'file-preview', 'popover']) await import(`../src/smart/${name}/index.js`);

const set = (host, attributes) => { for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value); };
const LABELS = ['Address', 'Database', 'Mail', 'Finish'];
const track = (more) => ({
  // 25 letters: 25 * face + 104.
  rooms: [280, 300, 320, 340], torn: [354, 358, 362, 367],
  // Unfolded it may stand on a line of its own under its neighbours.
  tall: (host) => !host.querySelector('.sf-button-group--folded'),
  draw(host) { set(host, {...more, value: 'Mail', items: JSON.stringify(LABELS.map((label) => ({label, value: label})))}); },
  shown: (host) => (host.querySelector('sf-dropdown') ? 'dropdown' : host.querySelector('.sf-button-group') ? 'track' : 'nothing'),
});
const LONG = LABELS.map((label) => `${label} of the server`);
const CITIES = ['Kazan', 'Samara', 'Perm', 'Ufa', 'Omsk', 'Tver'];
const NAME = 'contract-with-the-supplier-2026-signed.pdf';
const KINDS = {
  'sf-segmented at full width': track({'full-width': ''}),
  'sf-segmented as wide as its labels': track({}),
  // 81 letters: 81 * face + 128.
  'sf-steps': {
    rooms: [800, 860, 920, 990], torn: [322, 328, 334, 482, 490, 940, 950],
    tall: (host) => host.querySelector('.sf-steps--layout-column:not([data-sf-measure])'),
    draw(host) { set(host, {current: '1', items: JSON.stringify(LONG.map((label) => ({label})))}); },
    shown: (host) => /sf-steps--layout-(\w+)/u.exec(host.querySelector('.sf-steps')?.className)?.[1],
  },
  'sf-wizard': {
    rooms: [800, 860, 920, 990], torn: [940, 945, 950],
    tall: (host) => host.querySelector('.sf-wizard[data-sf-measure], .sf-wizard:not([data-sf-progress-fit])'),
    draw(host) {
      for (const label of LONG) { const step = document.createElement('sf-wizard-step'); set(step, {name: label, label}); host.append(step); }
    },
    shown: (host) => (host.querySelector('.sf-steps') ? host.querySelector('.sf-wizard').getAttribute('data-sf-progress-fit') ?? 'row' : 'nothing'),
  },
  // Six tags, 26 letters, a gap of 4.
  'sf-tag-group': {
    rooms: [200, 240, 280, 320, 360], torn: [200, 205, 210, 280, 285, 290, 400, 405, 410],
    tall: (host, narrow) => host.querySelectorAll(':scope > sf-tag:not([data-sf-tag-over])').length > narrow.split(' ').filter((word) => !word.startsWith('+')).length,
    draw(host) { for (const text of CITIES) { const tag = document.createElement('sf-tag'); set(tag, {text}); host.append(tag); } },
    shown: (host) => [...host.children].filter((one) => boxOf(one).width).map((one) => one.getAttribute('text') ?? one.querySelector('sf-tag').getAttribute('text')).join(' '),
  },
  // The same tags in a row of the page's own, no group (smart/tag/js/tag-row.js).
  'div with sf-tag': {
    rooms: [200, 240, 280, 320, 360], torn: [200, 205, 210, 280, 285, 290, 400, 405, 410],
    tall: (host, narrow) => host.querySelectorAll(':scope > sf-tag:not([data-sf-tag-over])').length > narrow.split(' ').filter((word) => !word.startsWith('+')).length,
    draw(host) {
      host.className = 'page-tags';
      host.requestComponentUpdate = (why) => host.querySelector('sf-tag').requestComponentUpdate(why);
      for (const text of CITIES) { const tag = document.createElement('sf-tag'); set(tag, {text}); host.append(tag); }
    },
    shown: (host) => [...host.children].filter((one) => boxOf(one).width).map((one) => one.getAttribute('text') ?? one.textContent.trim()).join(' '),
  },
  'sf-file-preview': {
    rooms: [180, 200, 210], torn: [210, 215, 220, 225],
    tall: (host) => host.querySelector('.sf-file-preview-name:not([data-fitted])'),
    draw(host) { set(host, {'file-name': NAME}); },
    shown: (host) => shownName(host.querySelector('.sf-file-preview-name')).textContent.trim(),
  },
};

const place = (room) => { const box = document.createElement('div'); box.room = room; document.body.append(box); return box; };
const mount = async (name, room, box = place(room)) => {
  const host = document.createElement(name.split(' ')[0]);
  KINDS[name].draw(host); box.append(host);
  await still();
  return {box, host};
};
const drop = async (box) => { box.remove(); await still(); };
const fresh = async (name, room, width) => {
  face = width;
  const {box, host} = await mount(name, room);
  const seen = KINDS[name].shown(host);
  await drop(box);
  return seen;
};

for (const [name, kind] of Object.entries(KINDS)) {
  test(`${name}: a face that comes late leaves what one that was there leaves`, async () => {
    let differ = 0;
    for (const [first, last] of [[10, 8], [8, 10]]) for (const room of kind.rooms) {
      const [was, want] = [await fresh(name, room, first), await fresh(name, room, last)];
      if (was !== want) differ += 1;
      face = first;
      const {box, host} = await mount(name, room);
      assert.equal(kind.shown(host), was);
      await arrive(last);
      assert.equal(kind.shown(host), want, `room ${room}, a letter ${first} then ${last}`);
      await drop(box);
    }
    assert.ok(differ > 1, 'the two faces fit differently in both directions');
  });
}

for (const [name, kind] of Object.entries(KINDS)) {
  test(`${name}: a drawing between the face and its word loses nothing`, async () => {
    for (const [first, last] of [[10, 8], [8, 10]]) for (const room of kind.rooms) {
      const want = await fresh(name, room, last);
      face = first;
      const {box, host} = await mount(name, room);
      face = last; host.requestComponentUpdate('between'); await still();
      await arrive(last);
      assert.equal(kind.shown(host), want, `room ${room}, a letter ${first} then ${last}`);
      await drop(box);
    }
  });

  // WebKit sends no loadingdone: ready alone tells, a new promise for each load,
  // and the load starts when the words are laid out. A row of tags without a
  // group had no word of a face before GB42 either.
  if (name !== 'div with sf-tag') test(`${name}: ready alone tells of a face, as in WebKit`, async () => {
    const {ready} = document.fonts;
    try {
      for (const [first, last] of [[10, 8], [8, 10]]) for (const room of kind.rooms) {
        const want = await fresh(name, room, last);
        face = first;
        let come; document.fonts.ready = new Promise((done) => { come = done; });
        const {box, host} = await mount(name, room);
        face = last; come(); await still();
        assert.equal(kind.shown(host), want, `room ${room}, a letter ${first} then ${last}`);
        // Another load later, asked for by words drawn again.
        document.fonts.ready = new Promise((done) => { come = done; });
        host.requestComponentUpdate('again'); await still();
        face = first; come(); await still();
        assert.equal(kind.shown(host), await fresh(name, room, first), `room ${room}, back to ${first}`);
        await drop(box);
      }
    } finally { document.fonts.ready = ready; }
  });

  test(`${name}: another face (an icon's) leaves what is drawn alone`, async () => {
    for (const room of kind.rooms) {
      face = 10;
      const {box, host} = await mount(name, room);
      const nodes = () => [...host.querySelectorAll('*')];
      const [was, seen] = [nodes(), kind.shown(host)];
      let drawn = 0; host.addEventListener('sf-updated', () => { drawn += 1; });
      await arrive(10);
      assert.equal(drawn, 0);
      assert.equal(kind.shown(host), seen);
      assert.ok(was.length === nodes().length && nodes().every((node, index) => node === was[index]), `${room}: the same nodes`);
      await drop(box);
    }
  });

  test(`${name}: moved and taken off the page it does not listen on`, async () => {
    face = 10;
    const before = listeners.size;
    const {box, host} = await mount(name, kind.rooms[0]);
    const listening = listeners.size;
    assert.ok(listening > before, 'it listens');
    const other = place(kind.rooms[0]);
    other.append(host); await still();
    assert.equal(listeners.size, listening, 'moved, it listens once');
    host.remove(); await still();
    assert.equal(listeners.size, before, 'taken off, not at all');
    await drop(box); await drop(other);
  });

  // A state can take room from itself: it is taller, a classic scrollbar comes
  // and takes 15 px, and the other state gives them back.
  test(`${name}: a fit that gives the room of a scrollbar back settles`, async () => {
    for (const room of kind.torn) {
      const [narrow, wide] = [await fresh(name, room - 15, 10), await fresh(name, room, 10)];
      face = 10;
      const box = document.createElement('div'); let host = null;
      Object.defineProperty(box, 'room', {configurable: true, get() { return host?.children.length && kind.tall(host, narrow) ? room - 15 : room; }});
      document.body.append(box);
      host = document.createElement(name.split(' ')[0]);
      let drawn = 0; host.addEventListener('sf-updated', () => { drawn += 1; });
      const said = []; const was = console.error; console.error = (...all) => said.push(all.join(' '));
      try {
        kind.draw(host); box.append(host);
        assert.ok(await still() < ROUNDS, `${room}: goes round without end`);
        const quiet = drawn;
        await still();
        assert.equal(drawn, quiet, `${room}: at rest`);
        assert.ok(drawn < ROUNDS, `${room}: ${drawn} drawings`);
        const seen = kind.shown(host);
        assert.ok([narrow, wide].includes(seen), `${room}: ${seen}`);
        assert.ok(await arrive(10) < ROUNDS, `${room}: a face starts the round`);
        assert.equal(kind.shown(host), seen);
        assert.deepEqual(said, [], `${room}: the console`);
        // Words that need less are tried again, and settle too.
        assert.ok(await arrive(8) < ROUNDS, `${room}: another face`);
        const after = drawn;
        await still();
        assert.equal(drawn, after, `${room}: at rest in another face`);
        const now = kind.shown(host);
        await arrive(10);
        const back = kind.shown(host);
        assert.ok([narrow, wide].includes(back), `${room}: back in the first face, ${back}`);
        assert.ok([await fresh(name, room - 15, 8), await fresh(name, room, 8)].includes(now), `${room}: ${now}`);
        face = 10;
        // Room from outside is still taken.
        Object.defineProperty(box, 'room', {value: 2000, configurable: true});
        await still();
        assert.equal(kind.shown(host), await fresh(name, 2000, 10));
      } finally { console.error = was; }
      await drop(box);
    }
  });
}

// The group's «+N» is a real sf-tag: written, it draws and asks the group to fit
// again. A fit that writes nothing new ends it.
const quietGroup = async (room, count = 6) => {
  face = 10;
  const box = place(room); const host = document.createElement('sf-tag-group');
  for (let at = 0; at < count; at += 1) { const tag = document.createElement('sf-tag'); set(tag, {text: CITIES[at % CITIES.length]}); host.append(tag); }
  const seen = {fits: 0, words: []};
  const {fit, moreElement} = host;
  host.fit = function () { seen.fits += 1; return fit.call(this); };
  host.moreElement = function (...given) {
    const more = moreElement.apply(this, given); const trigger = more.querySelector('sf-tag');
    if (!trigger.watched) {
      trigger.watched = true;
      const write = trigger.setAttribute;
      trigger.setAttribute = function (name, value) { if (name === 'text' || name === 'aria-label') seen.words.push(`${name} ${value}`); return write.call(this, name, value); };
    }
    return more;
  };
  box.append(host); await still();
  return {box, host, seen};
};
// Many frames in which nothing is to be done.
const silent = async ({seen, host}, what) => {
  const fits = seen.fits; const words = seen.words.length; const shown = KINDS['sf-tag-group'].shown(host);
  for (let frame = 0; frame < 10; frame += 1) await still();
  assert.equal(seen.fits - fits, 0, `${what}: fits at rest`);
  assert.equal(seen.words.length - words, 0, `${what}: words at rest`);
  assert.equal(KINDS['sf-tag-group'].shown(host), shown);
};
const hiddenIn = (host) => host.querySelectorAll(':scope > sf-tag[data-sf-tag-over]').length;
// What a new group of the same tags shows in the same room and face.
const newGroup = async (host, room) => {
  const box = place(room); const other = document.createElement('sf-tag-group');
  for (const tag of host.querySelectorAll(':scope > sf-tag')) { const copy = document.createElement('sf-tag'); set(copy, {text: tag.getAttribute('text')}); other.append(copy); }
  box.append(other); await still();
  const seen = KINDS['sf-tag-group'].shown(other);
  await drop(box);
  return seen;
};

for (const [hidden, room] of [[1, 360], [2, 320], [5, 120]]) {
  test(`sf-tag-group, ${hidden} hidden: it fits, says the number once and falls silent`, async () => {
    const all = await quietGroup(room);
    const {box, host, seen} = all;
    const {shown} = KINDS['sf-tag-group'];
    const step = async (what, act) => {
      const [fits, words] = [seen.fits, seen.words.length];
      await act(); await still();
      assert.ok(seen.fits - fits <= 6, `${what}: ${seen.fits - fits} fits`);
      const said = seen.words.slice(words).filter((word) => word.startsWith('aria-label'));
      assert.ok(said.length <= 1, `${what}: said once, not ${said.join(', ')}`);
      assert.equal(shown(host), await newGroup(host, box.room), what);
      await silent(all, what);
    };
    assert.equal(hiddenIn(host), hidden);
    assert.deepEqual(seen.words.filter((word) => word.startsWith('text')), [`text +${hidden}`], 'the number is written once');
    assert.equal(seen.words.filter((word) => word.startsWith('aria-label')).length, 1, 'and its word');
    await silent(all, 'drawn');
    await step('a narrower face comes late', () => arrive(8));
    await step('a wider one', () => arrive(11));
    await step('the first again', () => arrive(10));
    for (const width of [room - 40, room + 40, room + 80, 420, 900, room]) await step(`a room of ${width}`, () => { box.room = width; });
    // The page here tells of attributes alone; a browser tells of children too.
    const told = () => host._mutations.tell({type: 'childList', target: host});
    const added = document.createElement('sf-tag'); set(added, {text: 'Sochi'});
    await step('a tag added', () => { host.append(added); told(); });
    await step('a tag removed', () => { added.remove(); told(); });
    await step('the first tag removed', () => { host.querySelector('sf-tag').remove(); told(); });
    await drop(box);
  });
}

// The popover says on «+N» what it opens and that it is closed. Since 1.2.5
// «+N» is written once, before its button is there, and nothing told the
// popover of the button: it stayed silent until the first press (GB42).
test('sf-tag-group: «+N» says that it opens a window, and which, before any press', async () => {
  const says = (host, what) => {
    const button = host.querySelector('[data-sf-tag-group-more] sf-tag[slot="trigger"] button');
    assert.ok(button, `${what}: «+N» is drawn`);
    assert.equal(button.getAttribute('aria-expanded'), 'false', `${what}: closed`);
    assert.equal(button.getAttribute('aria-haspopup'), 'dialog', `${what}: opens a dialog`);
    const panel = host.querySelector('.sf-tag-group__panel');
    assert.ok(panel.id);
    assert.equal(button.getAttribute('aria-controls'), panel.id, `${what}: this one`);
  };
  const all = await quietGroup(320);
  const {box, host} = all;
  const popover = host.querySelector('sf-popover');
  let told = 0; const {updateDom} = popover;
  popover.updateDom = function () { told += 1; return updateDom.call(this); };
  const rest = async (what) => { const was = told; await silent(all, what); assert.equal(told, was, `${what}: the popover rests`); };
  says(host, 'drawn'); await rest('drawn');
  for (const [what, act] of [['fewer fit', () => { box.room = 240; }], ['more fit', () => { box.room = 360; }], ['a wider face', () => arrive(11)], ['the first again', () => arrive(10)]]) {
    await act(); await still();
    says(host, what); await rest(what);
  }
  box.room = 2000; await still();
  assert.equal(host.querySelector('[data-sf-tag-group-more]'), null, 'all fit: no «+N»');
  box.room = 240; await still();
  says(host, 'back'); await rest('back');
  assert.ok(told <= 12, `${told} drawings of the popover`);
  await drop(box);
});

test('sf-tag-group: a number wider than the next one does not take turns with it', async () => {
  // «+3» asks for more room than «+4»: with «+4» drawn three would do.
  figures = {'+3': 14};
  try {
    for (let room = 240; room <= 340; room += 4) {
      const all = await quietGroup(room);
      assert.ok(all.seen.fits <= 6, `${room}: ${all.seen.fits} fits`);
      await silent(all, `${room}`);
      await drop(all.box);
    }
  } finally { figures = {}; }
});

const DENSITY = {
  'sf-tag-group': async (room) => { const {box, host, seen} = await quietGroup(room); return {box, host, seen}; },
  'div with sf-tag': async (room) => { face = 10; return mount('div with sf-tag', room); },
};
for (const [name, draw] of Object.entries(DENSITY)) {
  test(`${name}: a live change of density is fitted as a new row is, both ways`, async () => {
    const {shown} = KINDS[name];
    const hidden = new Set(); let differ = 0;
    try {
      for (const start of [false, true]) for (let room = 100; room <= 400; room += 15) {
        const other = async (dense) => { compact = dense; const one = await draw(room); const reads = shown(one.host); await drop(one.box); return reads; };
        const [was, want] = [await other(start), await other(!start)];
        if (was !== want) differ += 1;
        compact = start;
        const {box, host, seen} = await draw(room);
        assert.equal(shown(host), was);
        hidden.add(hiddenIn(host));
        const fits = seen?.fits;
        compact = !start; await still();
        assert.equal(shown(host), want, `room ${room}, to the ${start ? 'normal' : 'compact'} density`);
        if (seen) {
          assert.ok(seen.fits - fits <= 6, `${room}: ${seen.fits - fits} fits`);
          await silent({seen, host}, `${room}`);
        } else assert.ok(!deliver(), `${room}: at rest`);
        compact = start; await still();
        assert.equal(shown(host), was, `room ${room}, and back`);
        await drop(box);
      }
    } finally { compact = false; }
    assert.ok([1, 2, 5].every((count) => hidden.has(count)), `hidden: ${[...hidden]}`);
    assert.ok(differ > 10, `${differ} rooms fit differently`);
  });
}
