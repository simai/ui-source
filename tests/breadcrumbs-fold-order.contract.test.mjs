// The fold of a trail depends on the final width and the final words alone,
// never on what came first: the face of its text, its room or its place
// (Larena 1.7.142 on GB40: at 390 the path above a title was whole on one load
// and behind «…» on the next). The real element and the real class runtime run
// here over a controlled measure: a letter is `face` px wide, a separator 20,
// «…» 28, the room as wide as its holder says. Pixels are the browser probe's
// (tests/browser/breadcrumbs-fold-order.browser.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import {installPage, settled} from './support/smart-dom.mjs';

const document = installPage();
let face = 10;
const watchers = new Set();
const fonts = new EventTarget();
document.fonts = Object.assign(fonts, {ready: Promise.resolve(), check: () => true});
globalThis.ResizeObserver = class {
  constructor(callback) { this.callback = callback; this.nodes = new Set(); watchers.add(this); }
  observe(node) { this.nodes.add(node); }
  unobserve(node) { this.nodes.delete(node); }
  disconnect() { this.nodes.clear(); }
};
const roomOf = (node) => { for (let at = node; at; at = at.parentElement) if (at.room) return at.room; return 0; };
const words = (node) => node.textContent.trim();
const entryWidth = (entry) => {
  if (entry.hidden) return 0;
  const crumb = entry.querySelectorAll('.sf-breadcrumbs-item').find((one) => !one.classList.contains('sf-breadcrumbs-item--separator'));
  const separator = entry.querySelector('.sf-breadcrumbs-item--separator') ? 20 : 0;
  return separator + (crumb?.hasAttribute('aria-expanded') || words(crumb) === '…' ? 28 : words(crumb).length * face);
};
const define = (name, get) => Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get});
define('clientWidth', function () { return this.localName === 'ol' ? roomOf(this) : 0; });
define('scrollWidth', function () { return this.localName === 'ol' ? Math.max(roomOf(this), this.children.reduce((sum, one) => sum + entryWidth(one), 0)) : 0; });
HTMLElement.prototype.getBoundingClientRect = function () {
  if (this.localName === 'li') return {top: 0, height: this.hidden ? 0 : 24, width: entryWidth(this)};
  return {top: 0, height: 24, width: roomOf(this)};
};
const make = document.createElement.bind(document);
document.createElement = (tag, upgrade) => {
  const element = make(tag, upgrade);
  if (tag === 'canvas') element.getContext = () => ({font: '', measureText: (text) => ({width: text.length * face})});
  return element;
};
const style = globalThis.getComputedStyle;
globalThis.getComputedStyle = (node) => ({...style(node), font: '400 14px Text', letterSpacing: 'normal'});

Object.defineProperty(HTMLElement.prototype, 'innerHTML', {configurable: true, set(markup) { const template = make('template'); template.innerHTML = markup; this.replaceChildren(template.content); }});

await import('../src/smart/breadcrumbs/index.js');
// The class runtime finds its trails through one observer of the page.
let placed = null;
const Observer = globalThis.MutationObserver;
globalThis.MutationObserver = class extends Observer { constructor(callback) { super(callback); placed = callback; } };
await import('../src/component/breadcrumbs/js/breadcrumbs.js');
globalThis.MutationObserver = Observer;

const NAMES = ['Site', 'Section', 'Settings', 'Mail'];
// 23 letters and three separators: 290 in the wide face, 244 in the narrow.
const holder = (room) => { const box = document.createElement('div'); box.room = room; document.body.append(box); return box; };
const FORMS = {
  'items in the attribute': (host) => host.setAttribute('items', JSON.stringify(NAMES.map((label) => ({label, href: '#'})))),
  'item elements': (host) => host.append(...NAMES.map((label) => { const item = document.createElement('sf-breadcrumbs-item'); item.setAttribute('href', '#'); item.textContent = label; return item; })),
  'the items property': (host) => { host.items = NAMES.map((label) => ({label, href: '#'})); },
  'class markup': null,
};
function trail(form, box) {
  let host;
  if (form === 'class markup') {
    host = document.createElement('nav');
    host.className = 'sf-breadcrumbs';
    const list = document.createElement('ol');
    NAMES.forEach((label, index) => {
      const entry = document.createElement('li');
      if (index) { const separator = document.createElement('div'); separator.className = 'sf-breadcrumbs-item sf-breadcrumbs-item--separator'; entry.append(separator); }
      const crumb = document.createElement('a');
      crumb.className = 'sf-breadcrumbs-item sf-breadcrumbs-item--link';
      const container = document.createElement('span'); container.className = 'sf-breadcrumbs-item-container';
      const text = document.createElement('span'); text.textContent = label;
      container.append(text); crumb.append(container); entry.append(crumb); list.append(entry);
    });
    host.append(list);
    box.append(host);
    placed([{type: 'childList', target: box, addedNodes: [host], removedNodes: []}]);
  } else {
    host = document.createElement('sf-breadcrumbs');
    if (form === 'item elements') { FORMS[form](host); box.append(host); } else { box.append(host); FORMS[form](host); }
  }
  return host;
}
const shown = (host) => host.querySelector('ol').children.filter((entry) => !entry.hidden).map((entry) => words(entry)).join(' > ');
const resized = async () => { for (const one of watchers) if (one.nodes.size) one.callback([]); await settled(); };
const arrive = async (width) => { face = width; fonts.dispatchEvent(new Event('loadingdone')); await settled(); };
const fresh = async (form, room, width) => {
  face = width;
  const box = holder(room); const host = trail(form, box); await settled();
  const seen = shown(host); box.remove(); await settled();
  return seen;
};

for (const form of Object.keys(FORMS)) {
  test(`${form}: a face that comes late folds the trail as one that was there`, async () => {
    for (const [first, last] of [[10, 8], [8, 10]]) for (const room of [230, 260, 300]) {
      const want = await fresh(form, room, last);
      face = first;
      const box = holder(room); const host = trail(form, box); await settled();
      await arrive(last);
      assert.equal(shown(host), want, `room ${room}, a letter ${first} then ${last}`);
      box.remove(); await settled();
    }
    assert.notEqual(await fresh(form, 260, 10), await fresh(form, 260, 8), 'the two faces fold differently at 260');
  });

  test(`${form}: another face (an icon's) leaves the drawn trail alone`, async () => {
    face = 10;
    const box = holder(260); const host = trail(form, box); await settled();
    const button = host.querySelector('button') ?? host.querySelector('[aria-expanded]');
    assert.ok(button, 'folded');
    let drawn = 0; host.addEventListener('sf-updated', () => { drawn += 1; });
    await arrive(10);
    assert.equal(host.querySelector('button') ?? host.querySelector('[aria-expanded]'), button, 'the button under a press or a focus stays');
    assert.equal(drawn, 0);
    box.remove(); await settled();
  });

  test(`${form}: a trail moved to another room folds for that room`, async () => {
    for (const [first, last] of [[200, 400], [400, 200]]) {
      const want = await fresh(form, last, 10);
      face = 10;
      const [before, after] = [holder(first), holder(last)];
      const host = trail(form, before); await settled();
      after.append(host); await settled(); await resized();
      assert.equal(shown(host), want, `${first} then ${last}`);
      before.remove(); after.remove(); await settled();
    }
  });
}

test('sf-breadcrumbs: room that grows while the trail folds is not lost', async () => {
  const want = await fresh('items in the attribute', 400, 10);
  for (let turns = 0; turns < 12; turns += 1) {
    face = 10;
    const box = holder(200); const host = trail('items in the attribute', box);
    for (let turn = 0; turn < turns; turn += 1) await null;
    box.room = 400;
    await settled(); await resized();
    assert.equal(shown(host), want, `${turns} microtasks in`);
    box.remove(); await settled();
  }
});

// Whole, the trail takes a second line, the page a classic scrollbar, and the
// trail loses 15 px; folded, it has them back.
const folded = (host) => (host?.querySelector('ol')?.children ?? []).some((one) => one.hidden || words(one).includes('…'));
for (const form of Object.keys(FORMS)) {
  test(`${form}: a fold that gives the room of a scrollbar back settles, folded`, async () => {
    for (const [whole, given] of [[285, 300], [260, 275], [275, 290], [180, 195]]) {
      face = 10;
      const want = await fresh(form, whole, 10);
      face = 10;
      const box = document.createElement('div');
      Object.defineProperty(box, 'room', {configurable: true, get: () => (folded(box) ? given : whole)});
      document.body.append(box);
      const said = []; const was = console.error; console.error = (...all) => said.push(all.join(' '));
      let drawn = 0; box.addEventListener('sf-updated', () => { drawn += 1; });
      try {
        const host = trail(form, box); await settled(); await resized(); await settled();
        const quiet = drawn;
        await resized(); await settled();
        assert.equal(drawn, quiet, `${whole}: at rest`);
        assert.ok(drawn < 10, `${whole}: ${drawn} drawings`);
        assert.deepEqual(said, [], `${whole}: the console`);
        assert.ok(folded(host), `${whole}: folded, the trail that fits for sure`);
        if (whole === 285) assert.equal(shown(host), want);
        // Room from outside is still taken.
        Object.defineProperty(box, 'room', {value: 400, configurable: true});
        await resized(); await settled();
        assert.equal(shown(host), await fresh(form, 400, 10), `${whole}, then 400`);
      } finally { console.error = was; }
      box.remove(); await settled();
    }
  });
}

for (const form of Object.keys(FORMS).filter((one) => one !== 'class markup')) {
  test(`${form}: a trail moved before its first drawing is drawn`, async () => {
    const want = await fresh(form, 400, 10);
    for (let turns = 0; turns < 8; turns += 1) {
      const [before, after] = [holder(200), holder(400)];
      const host = trail(form, before);
      for (let turn = 0; turn < turns; turn += 1) await null;
      after.append(host); await settled(); await resized();
      assert.ok(host.querySelector('ol'), `${turns} microtasks in: drawn`);
      assert.equal(shown(host), want, `${turns} microtasks in`);
      before.remove(); after.remove(); await settled();
    }
  });

  test(`${form}: a trail given to sf-header-page is drawn in its path`, async () => {
    await import('../src/smart/header-page/index.js');
    for (const first of ['the trail', 'the header']) {
      face = 8;
      const box = holder(600); const head = document.createElement('sf-header-page'); head.setAttribute('heading', 'Rules');
      const host = document.createElement('sf-breadcrumbs'); host.setAttribute('slot', 'path');
      if (first === 'the trail' && form !== 'item elements') box.append(host);
      FORMS[form](host);
      if (first === 'the trail') box.append(host);
      head.append(host); box.append(head);
      for (let turn = 0; turn < 6; turn += 1) await settled();
      const path = box.querySelector('sf-breadcrumbs');
      assert.ok(path?.querySelector('ol'), `${first} first: drawn`);
      assert.equal(shown(path), NAMES.join(' > '), `${first} first`);
      box.remove(); await settled();
    }
  });
}
