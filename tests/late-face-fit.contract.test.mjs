// The places of sf-pagination and the row of sf-bulk-actions depend on the
// final face of their words, never on the face that was there first: both keep
// widths (what seven places need; each action's button; the width the offer
// left at), and a face changes the words without changing the box they watch.
// The real elements run here over a controlled measure: a letter is `face` px
// wide, a gap 8, a button its words and 24, an icon button 32, the room as wide
// as its holder says. Pixels are the browser probes'
// (tests/browser/pagination-late-face.browser.mjs and
// tests/browser/bulk-actions-late-face.browser.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import {installPage, settled} from './support/smart-dom.mjs';

const document = installPage();
let face = 10;
const watchers = new Set();
document.fonts = Object.assign(new EventTarget(), {ready: Promise.resolve(), check: () => true});
globalThis.ResizeObserver = class {
  constructor(callback) { this.callback = callback; this.nodes = new Set(); watchers.add(this); }
  observe(node) { this.nodes.add(node); }
  unobserve(node) { this.nodes.delete(node); }
  disconnect() { this.nodes.clear(); }
};
const GAP = 8;
const has = (node, name) => node.classList?.contains(name);
const words = (node) => node.textContent.trim();
// An icon's name is one glyph in the icon's own face: it adds no letters.
const spoken = (node) => (node.nodeType === 3 ? node.textContent : node.nodeType !== 1 || has(node, 'sf-icon') ? '' : [...node.childNodes].map(spoken).join(''));
const letters = (node) => spoken(node).trim().replace(/\s+/gu, ' ').length;
const roomOf = (node) => { for (let at = node; at; at = at.parentElement) if (at.room) return at.room; return 0; };
const BOXES = ['sf-bulk-actions', 'sf-bulk-actions__lead', 'sf-bulk-actions__end', 'sf-bulk-actions__actions'];
const sum = (widths) => widths.reduce((all, one) => all + one, 0) + Math.max(0, widths.length - 1) * GAP;
const placeWidth = (item) => (has(item, 'sf-pagination-slot') ? Math.max(28, 2 * face + 16) : 32);
const widthOf = (node) => {
  if (node.localName === 'button') return node.closest('sf-button-icon') ? 32 : letters(node) * face + 24;
  if (has(node, 'sf-bulk-actions__count')) return words(node).length * face;
  if (has(node, 'sf-bulk-actions__line')) return 1;
  if (has(node, 'sf-pagination-item')) return placeWidth(node);
  return roomOf(node);
};
const list = (node) => has(node, 'sf-pagination-list');
Object.defineProperty(HTMLElement.prototype, 'clientWidth', {configurable: true, get() { return roomOf(this); }});
Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {configurable: true, get() { return list(this) ? sum(this.children.map(placeWidth)) : roomOf(this); }});
HTMLElement.prototype.getBoundingClientRect = function () { return {top: 0, left: 0, height: 32, width: widthOf(this)}; };
const make = document.createElement.bind(document);
document.createElement = (tag, upgrade) => {
  const element = make(tag, upgrade);
  if (tag === 'canvas') element.getContext = () => ({font: '', measureText(text) { return {width: text.length * (this.font.includes('Arial') ? 7 : face)}; }});
  return element;
};
const style = globalThis.getComputedStyle;
globalThis.getComputedStyle = (node) => ({
  // A <button> keeps the browser's own font: the words are drawn in its label.
  ...style(node), font: node.localName === 'button' && !has(node, 'sf-pagination-page') ? '13px Arial' : '500 14px Text', fontSize: '16px', letterSpacing: 'normal', columnGap: `${GAP}px`, paddingInlineStart: '0px', paddingInlineEnd: '0px',
  display: BOXES.some((name) => has(node, name)) || node.localName === 'button' ? 'flex' : node.localName?.startsWith('sf-') ? 'contents' : 'block',
});

// An icon button holds its icon's name as text, in the button's own font.
await import('../src/smart/icon/index.js');
await import('../src/smart/button/index.js');
await import('../src/smart/button-icon/index.js');
await import('../src/smart/pagination/index.js');
await import('../src/smart/bulk-actions/index.js');

const still = async () => { for (let turn = 0; turn < 6; turn += 1) { await settled(); await new Promise((done) => { setTimeout(done, 0); }); } };
const resized = async () => { for (const one of watchers) if (one.nodes.size) one.callback([...one.nodes].map((target) => ({target, contentRect: {width: roomOf(target)}}))); await still(); };
const arrive = async (width) => { face = width; document.fonts.dispatchEvent(new Event('loadingdone')); await still(); };
const holder = (room) => { const box = document.createElement('div'); box.room = room; document.body.append(box); return box; };

const ACTIONS = [{id: 'publish', text: 'Publish', icon: 'public'}, {id: 'move', text: 'Move to', icon: 'folder'}, {id: 'export', text: 'Export', icon: 'download'}, {id: 'delete', text: 'Delete', icon: 'delete'}];
const KINDS = {
  'sf-pagination': {
    // Seven places and two arrows: 9 items, 7 * (2 * face + 16) + 64 + 64.
    rooms: [330, 366, 380, 400], split: 366, wider: 800,
    draw(box, host = document.createElement('sf-pagination')) {
      for (const [name, value] of Object.entries({appearance: 'numbers', total: '240', 'page-size': '20', current: '6'})) host.setAttribute(name, value);
      box.append(host);
      return host;
    },
    shown: (host) => host.querySelectorAll('.sf-pagination-slot').map(words).join(' '),
    folded: (host) => host.querySelector('.sf-pagination-page--current'),
  },
  ...Object.fromEntries([
    ['sf-bulk-actions on a wide page', 'inline', [640, 650, 700], 640, 1200],
    ['sf-bulk-actions on a phone', 'inline', [330, 360, 400, 420], 360, 600],
    ['sf-bulk-actions in the list\'s row', 'row', [340, 360, 440, 520, 600], 520, 1200],
  ].map(([name, place, rooms, split, wider]) => [name, {
    rooms, split, wider,
    draw(box, host = document.createElement('sf-bulk-actions')) {
      for (const [key, value] of Object.entries({place, count: '12', 'page-count': '12', total: '240'})) host.setAttribute(key, value);
      host.actions = ACTIONS;
      box.append(host);
      return host;
    },
    shown: (host) => {
      const root = host.querySelector('.sf-bulk-actions');
      return [root.querySelector('.sf-bulk-actions__offer') ? 'offer' : '', ...root.querySelectorAll('.sf-bulk-actions__action').map((one) => one.getAttribute('data-sf-bulk-action') ?? one.querySelector('[data-sf-bulk-action]')?.getAttribute('data-sf-bulk-action') ?? 'unknown'),
        root.querySelector('.sf-bulk-actions__more') ? 'more' : '', has(root, 'sf-bulk-actions--wrap') ? 'two lines' : ''].filter(Boolean).join(' ');
    },
    folded: (host) => host.querySelector('.sf-bulk-actions__more'),
  }])),
};
const fresh = async (kind, room, width) => {
  face = width;
  const box = holder(room); const host = kind.draw(box); await still();
  const seen = kind.shown(host); box.remove(); await still();
  return seen;
};

for (const [name, kind] of Object.entries(KINDS)) {
  test(`${name}: a face that comes late leaves what one that was there leaves`, async () => {
    for (const [first, last] of [[10, 8], [8, 10]]) for (const room of kind.rooms) {
      const want = await fresh(kind, room, last);
      face = first;
      const box = holder(room); const host = kind.draw(box); await still();
      await arrive(last);
      assert.equal(kind.shown(host), want, `room ${room}, a letter ${first} then ${last}`);
      box.remove(); await still();
    }
    assert.notEqual(await fresh(kind, kind.split, 10), await fresh(kind, kind.split, 8), `the two faces fit differently at ${kind.split}`);
  });

  if (name.startsWith('sf-bulk-actions')) test(`${name}: a late face never shows a fuller row on its way`, async () => {
    // An action in the row, the offer, and one line in place of two.
    const full = (seen) => seen.split(' ').filter((one) => one !== 'more').length - (seen.endsWith('two lines') ? 10 : 0);
    let changed = 0;
    for (const [first, last] of [[10, 8], [8, 10]]) for (let room = kind.rooms[0] - (name.endsWith('a wide page') ? 220 : 40); room <= kind.rooms.at(-1) + 40; room += 6) {
      const want = await fresh(kind, room, last);
      face = first;
      const box = holder(room); const host = kind.draw(box); await still();
      const seen = [kind.shown(host)];
      host.addEventListener('sf-updated', () => { const now = kind.shown(host); if (now !== seen.at(-1)) seen.push(now); });
      await arrive(last);
      assert.equal(kind.shown(host), want, `room ${room}, a letter ${first} then ${last}`);
      const most = Math.max(full(seen[0]), full(want));
      assert.ok(seen.every((one) => full(one) <= most), `room ${room}, a letter ${first} then ${last}: ${seen.join(' | ')}`);
      if (seen.length > 1) changed += 1;
      box.remove(); await still();
    }
    assert.ok(changed, 'some rooms are fitted otherwise in the other face');
  });

  test(`${name}: the widths of the first face are not used after another came`, async () => {
    // Narrow and folded in one face, then the other comes, then the room grows.
    for (const [first, last] of [[10, 8], [8, 10]]) for (const room of [...kind.rooms, kind.wider]) {
      const want = await fresh(kind, room, last);
      face = first;
      const box = holder(kind.rooms[0] - 20); const host = kind.draw(box); await still();
      await arrive(last);
      box.room = room; await resized();
      assert.equal(kind.shown(host), want, `to ${room}, a letter ${first} then ${last}`);
      box.remove(); await still();
    }
  });

  test(`${name}: a drawing between the face and its word loses nothing`, async () => {
    const want = await fresh(kind, kind.split, 8);
    face = 10;
    const box = holder(kind.split); const host = kind.draw(box); await still();
    face = 8;
    host.requestComponentUpdate('between'); await still();
    await arrive(8);
    assert.equal(kind.shown(host), want);
    box.remove(); await still();
  });

  test(`${name}: another face (an icon's) leaves the drawn row alone`, async () => {
    face = 10;
    const box = holder(kind.split); const host = kind.draw(box); await still();
    const kept = kind.folded(host);
    assert.ok(kept, 'folded');
    let drawn = 0; host.addEventListener('sf-updated', () => { drawn += 1; });
    await arrive(10);
    assert.equal(kind.folded(host), kept, 'the button under a press or a focus stays');
    assert.equal(drawn, 0);
    box.remove(); await still();
  });

  test(`${name}: taken off the page it no longer listens`, async () => {
    face = 10;
    const box = holder(kind.split); const host = kind.draw(box); await still();
    box.remove(); await still();
    let asked = 0; host.requestComponentUpdate = () => { asked += 1; }; host.refresh = host.requestComponentUpdate;
    await arrive(8);
    assert.equal(asked, 0);
  });
}

// A fuller row can take room from itself: it makes the page taller or wider, a
// classic scrollbar comes and takes 15 px, and the folded row gives them back.
const fullness = (seen) => seen.split(' ').length - (seen.endsWith('two lines') ? 10 : 0);
for (const [name, kind] of Object.entries(KINDS)) {
  test(`${name}: a fold that gives the room of a scrollbar back settles, folded`, async () => {
    let torn = 0;
    for (let room = kind.rooms[0]; room <= kind.rooms.at(-1) + 15; room += 10) {
      const [narrow, wide] = [await fresh(kind, room - 15, 10), await fresh(kind, room, 10)];
      face = 10;
      const box = document.createElement('div'); let host = null; let reads = 0;
      Object.defineProperty(box, 'room', {configurable: true, get() {
        // An endless round would hold the test itself.
        reads += 1; if (reads > 50_000) throw new Error(`${room}: the fold goes round without end`);
        return host?.querySelector('button') && fullness(kind.shown(host)) > fullness(narrow) ? room - 15 : room;
      }});
      document.body.append(box);
      host = document.createElement(name.split(' ')[0]);
      // Every drawing asked for, but the live line, said 300 ms later.
      let drawn = 0; const ask = host.requestComponentUpdate;
      host.requestComponentUpdate = function (why) { if (why !== 'announcement') drawn += 1; return ask.call(this, why); };
      const said = []; const was = console.error; console.error = (...words) => said.push(words.join(' '));
      try {
        kind.draw(box, host); await still(); await resized();
        const quiet = drawn;
        await still(); await resized();
        assert.equal(drawn, quiet, `${room}: at rest`);
        assert.ok(drawn < 24, `${room}: ${drawn} drawings`);
        assert.deepEqual(said, [], `${room}: the console`);
        assert.equal(kind.shown(host), narrow, `${room}: the row that fits for sure`);
        if (narrow !== wide) torn += 1;
        // Room from outside is still taken.
        Object.defineProperty(box, 'room', {value: kind.wider, configurable: true});
        await resized();
        assert.equal(kind.shown(host), await fresh(kind, kind.wider, 10), `${room}, then ${kind.wider}`);
      } finally { console.error = was; }
      box.remove(); await still();
    }
    assert.ok(torn, 'some rooms stand between the two');
  });
}

// Most bars have no offer: a part of the page is taken, or nothing more is to
// be taken. A measure that asks for the offer's button all the same stops the
// fit, and the row never folds.
for (const [name, given, room, wider] of [
  ['part of the page is taken', {place: 'inline', count: '5', 'page-count': '12', total: '240'}, 420, 1200],
  ['no total is given', {place: 'top', count: '5'}, 420, 1200],
  ['part of the page is taken, in the list\'s row', {place: 'row', count: '5', 'page-count': '12', total: '240'}, 420, 1200],
]) test(`sf-bulk-actions without an offer, ${name}: it folds, opens and hears a late face`, async () => {
  const kind = {...KINDS['sf-bulk-actions on a wide page'], draw(box) {
    const host = document.createElement('sf-bulk-actions');
    for (const [key, value] of Object.entries(given)) host.setAttribute(key, value);
    host.actions = ACTIONS;
    box.append(host);
    return host;
  }};
  const narrow = await fresh(kind, room, 10);
  const wide = await fresh(kind, wider, 10);
  assert.ok(!narrow.includes('offer') && narrow.includes('more'), narrow);
  assert.ok(fullness(wide) > fullness(narrow), `${wide} against ${narrow}`);
  for (const [first, last] of [[10, 6], [6, 10]]) {
    const want = await fresh(kind, room, last);
    face = first;
    const box = holder(room); const host = kind.draw(box); await still();
    await arrive(last);
    assert.equal(kind.shown(host), want, `a letter ${first} then ${last}`);
    box.room = wider; await resized();
    assert.equal(kind.shown(host), await fresh(kind, wider, last), 'on a wider bar');
    box.remove(); await still();
  }
});
