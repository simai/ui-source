import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {REGION_SLOT, drawnPart, placeRegionSlots, regionSlotNodes, undrawnParts} from '../src/core/js/region-navigation.js';

// Region navigation, the page's parts outside the region (enable({slotHost}),
// docs/developer/region-navigation.md): what is decided without a page -- which
// elements of the region html go to the slot host, which elements of the page
// before leave it, and what is never touched. The browser half is
// tests/browser/region-navigation.browser.mjs.

const root = new URL('../', import.meta.url);
const read = (relative) => readFileSync(new URL(relative, root), 'utf8');

// A tree small enough to read: attributes, children, and the four calls the
// rule makes (hasAttribute, querySelectorAll by one attribute, contains,
// remove, append).
function node(name, attributes = {}, children = []) {
  const self = {
    name,
    parent: null,
    children: [],
    hasAttribute: (key) => key in attributes,
    getAttribute: (key) => (key in attributes ? attributes[key] : null),
    contains: (other) => {
      for (let at = other; at; at = at.parent) if (at === self) return true;
      return false;
    },
    remove: () => {
      if (!self.parent) return;
      self.parent.children.splice(self.parent.children.indexOf(self), 1);
      self.parent = null;
    },
    append: (...nodes) => {
      for (const child of nodes) {
        child.remove();
        child.parent = self;
        self.children.push(child);
      }
    },
    querySelectorAll: (selector) => {
      const key = /^\[([\w-]+)\]$/u.exec(selector)?.[1];
      assert.ok(key, `the rule asks by one attribute only, got ${selector}`);
      const found = [];
      const walk = (at) => {
        for (const child of [...at.children]) {
          if (child.hasAttribute(key)) found.push(child);
          walk(child);
        }
      };
      walk(self);
      return found;
    },
  };
  self.append(...children);
  return self;
}
const names = (list) => list.map((entry) => entry.name);
const head = (name) => node(name, {slot: 'head', [REGION_SLOT]: ''});

// The admin frame after it has drawn: its areas hold what the page wrote.
function frame({withHead = true} = {}) {
  const content = node('content-root', {}, [node('old-body')]);
  const oldHead = head('old-head');
  const menu = node('menu', {slot: 'menu'});
  const bar = node('bar', {slot: 'bar'});
  const headArea = node('area-head', {}, withHead ? [oldHead] : []);
  const host = node('shell', {}, [
    node('frame', {}, [node('area-bar', {}, [bar]), node('area-menu', {}, [menu]), headArea, node('area-content', {}, [content])]),
  ]);
  return {host, content, oldHead, menu, bar, headArea};
}

test('the mark is the agreed attribute', () => {
  assert.equal(REGION_SLOT, 'data-sf-region-slot');
});

test('only a marked top-level element that names a slot goes to the slot host', () => {
  const nested = head('nested-head');
  const fragment = node('fragment', {}, [
    head('new-head'),
    node('unmarked-slot', {slot: 'head'}),
    node('marked-no-slot', {[REGION_SLOT]: ''}),
    node('body', {}, [nested]),
  ]);
  assert.deepEqual(names(regionSlotNodes(fragment)), ['new-head']);
  assert.deepEqual(regionSlotNodes(null), []);
});

test('the new part replaces the old one, wherever the host moved it', () => {
  const {host, content, oldHead, headArea} = frame();
  const next = head('new-head');
  const fragment = node('fragment', {}, [next, node('new-body')]);
  placeRegionSlots(host, content, regionSlotNodes(fragment));
  assert.equal(oldHead.parent, null, 'the head of the page before is out of the host');
  assert.deepEqual(names(headArea.children), []);
  assert.equal(next.parent, host, 'the new head is a child of the host, for the host to place');
  assert.deepEqual(names(fragment.children), ['new-body'], 'the root gets only what is its own');
});

test('a page without the part does not keep the part of the page before', () => {
  const {host, content, oldHead} = frame();
  placeRegionSlots(host, content, regionSlotNodes(node('fragment', {}, [node('new-body')])));
  assert.equal(oldHead.parent, null);
  assert.equal(host.querySelectorAll(`[${REGION_SLOT}]`).length, 0);
});

test('nothing unmarked is touched: the menu and the bar stay, whatever comes', () => {
  const {host, content, menu, bar} = frame();
  const fragment = node('fragment', {}, [head('new-head'), node('fake-menu', {slot: 'menu'}), node('fake-bar', {slot: 'bar'})]);
  placeRegionSlots(host, content, regionSlotNodes(fragment));
  assert.equal(menu.parent.name, 'area-menu');
  assert.equal(bar.parent.name, 'area-bar');
  assert.deepEqual(names(fragment.children), ['fake-menu', 'fake-bar'], 'an unmarked element that names a slot is content');
});

test('a marked element inside the root is the root\'s own and leaves with it, not here', () => {
  const {host, content} = frame({withHead: false});
  const inside = head('inside-root');
  content.append(inside);
  placeRegionSlots(host, content, []);
  assert.equal(inside.parent, content);
});

test('several parts keep the order written', () => {
  const {host, content} = frame();
  const fragment = node('fragment', {}, [head('first'), node('body'), node('second', {slot: 'top-end', [REGION_SLOT]: ''})]);
  placeRegionSlots(host, content, regionSlotNodes(fragment));
  assert.deepEqual(names(host.children), ['frame', 'first', 'second']);
});

// Focus on a heading drawn after the swap (acceptance return R1, 2026-12-08):
// what is waited for. A Smart component has whenRendered() and no
// updateComplete; an element whose code is not on the page is waited for
// through customElements.whenDefined first.
const part = (localName, extra = {}, inner = []) => ({localName, querySelectorAll: () => inner, ...extra});

test('the custom elements of the moved parts are the ones waited for', () => {
  const crumbs = part('sf-breadcrumbs');
  const plain = part('span');
  const headPart = part('sf-header-page', {}, [plain, crumbs]);
  assert.deepEqual(undrawnParts([headPart, part('div', {}, [])]), [headPart, crumbs]);
  assert.deepEqual(undrawnParts([]), []);
});

test('a defined Smart element is waited for through whenRendered, never updateComplete', async () => {
  const before = globalThis.customElements;
  const order = [];
  globalThis.customElements = {get: () => class {}, whenDefined: () => { order.push('whenDefined'); return Promise.resolve(); }};
  try {
    let drawn;
    const element = part('sf-header-page', {whenRendered: () => { order.push('whenRendered'); return new Promise((done) => { drawn = done; }); }});
    let settled = false;
    const wait = drawnPart(element).then(() => { settled = true; });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(settled, false, 'not before the element has drawn');
    drawn();
    await wait;
    assert.deepEqual(order, ['whenRendered']);
  } finally {
    globalThis.customElements = before;
  }
});

test('an element not defined yet is waited for until it is defined, then until it has drawn', async () => {
  const before = globalThis.customElements;
  const order = [];
  let define;
  const element = part('sf-header-page');
  globalThis.customElements = {get: () => undefined, whenDefined: (name) => { order.push(`whenDefined ${name}`); return new Promise((done) => { define = done; }); }};
  try {
    let settled = false;
    const wait = drawnPart(element).then(() => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false);
    // The definition upgrades the element: only now does it offer whenRendered.
    element.whenRendered = () => { order.push('whenRendered'); return Promise.resolve(); };
    define();
    await wait;
    assert.deepEqual(order, ['whenDefined sf-header-page', 'whenRendered']);
  } finally {
    globalThis.customElements = before;
  }
});

test('another library\'s updateComplete is honoured, and an element that offers nothing has drawn', async () => {
  const before = globalThis.customElements;
  globalThis.customElements = {get: () => class {}, whenDefined: () => Promise.resolve()};
  try {
    let read = 0;
    await drawnPart(part('x-lit', {get updateComplete() { read += 1; return Promise.resolve(); }}));
    assert.ok(read > 0);
    await drawnPart(part('x-plain'));
  } finally {
    globalThis.customElements = before;
  }
});

// Acceptance return R1 of round 2 (2026-12-08): sf-after-render bubbles, so a
// Smart element inside a part reports on the part too, and it does so first
// when the part still waits for its sheets. The Smart base's own
// whenRendered() is run here, lifted from its source, over two elements small
// enough to read: a listener list each, and an emit that climbs to the parent
// as a bubbling event does.
function smartPair() {
  const source = read('src/core/js/smart-base.js');
  const start = source.indexOf('  whenRendered(callback = null, options = {}) {');
  assert.ok(start > 0, 'whenRendered is where the test reads it');
  const whenRendered = new Function('callback = null', 'options = {}', source.slice(source.indexOf('{', source.indexOf(')', start)) + 1, source.indexOf('\n  }\n', start)));
  const element = (localName, parent = null) => {
    const listeners = new Set();
    const self = {
      localName,
      parent,
      _hasRendered: false,
      get isRendered() { return self._hasRendered === true; },
      querySelectorAll: () => [],
      createRenderDetail: (detail = {}) => ({component: self, ...detail}),
      runRenderedCallback: (callback, detail, event) => (typeof callback === 'function' ? callback.call(self, detail, event) : undefined),
      addEventListener: (type, listener) => { if (type === 'sf-after-render') listeners.add(listener); },
      removeEventListener: (type, listener) => { listeners.delete(listener); },
      listening: () => listeners.size,
      whenRendered,
      // emitComponentEvent('after-render'): the detail names the component,
      // and the event reaches every ancestor with the same target.
      render: () => {
        self._hasRendered = true;
        const event = {type: 'sf-after-render', target: self, detail: {component: self, changedAttributes: []}};
        for (let at = self; at; at = at.parent) for (const listener of [...at.listening.all()]) listener.call(at, event);
      },
    };
    self.listening.all = () => listeners;
    return self;
  };
  const parent = element('sf-header-page');
  const child = element('sf-button-icon', parent);
  return {parent, child};
}
const turns = async (count = 4) => { for (let at = 0; at < count; at += 1) await Promise.resolve(); };

test('whenRendered() ends on the element\'s own render, not on that of a Smart element inside it', async () => {
  const {parent, child} = smartPair();
  let calls = 0;
  let settled = false;
  const wait = parent.whenRendered(() => { calls += 1; }).then((detail) => { settled = detail; });
  child.render();
  await turns();
  assert.equal(settled, false, 'a child that renders first does not end the parent\'s wait');
  assert.equal(calls, 0, 'and the callback has not run');
  assert.equal(parent.listening(), 1, 'the parent still listens');
  parent.render();
  await wait;
  assert.equal(settled.component, parent);
  assert.equal(calls, 1);
  assert.equal(parent.listening(), 0, 'the listener is gone once the wait ends');
  child.render();
  parent.render();
  await turns();
  assert.equal(calls, 1, 'once');
});

test('whenRendered({next: true}) on a drawn element waits for its own next render too', async () => {
  const {parent, child} = smartPair();
  parent.render();
  let settled = false;
  const wait = parent.whenRendered(null, {next: true}).then(() => { settled = true; });
  child.render();
  await turns();
  assert.equal(settled, false);
  parent.render();
  await wait;
  assert.equal(settled, true);
  // A drawn element asked without next answers at once, as it always did.
  assert.equal((await parent.whenRendered()).immediate, true);
});

test('an sf-after-render that names no component is judged by its target', async () => {
  const {parent, child} = smartPair();
  let settled = false;
  const wait = parent.whenRendered().then(() => { settled = true; });
  for (const listener of [...parent.listening.all()]) listener.call(parent, {type: 'sf-after-render', target: child});
  await turns();
  assert.equal(settled, false);
  for (const listener of [...parent.listening.all()]) listener.call(parent, {type: 'sf-after-render', target: parent});
  await wait;
  assert.equal(settled, true);
});

test('a moved part whose child renders before it is waited for until the part itself has drawn', async () => {
  const before = globalThis.customElements;
  globalThis.customElements = {get: () => class {}, whenDefined: () => Promise.resolve()};
  try {
    const {parent, child} = smartPair();
    const done = [];
    drawnPart(child).then(() => done.push('child'));
    drawnPart(parent).then(() => done.push('part'));
    await turns();
    child.render();
    await turns();
    assert.deepEqual(done, ['child'], 'the part is not drawn yet: its heading is still out of view');
    parent.render();
    await turns();
    assert.deepEqual(done, ['child', 'part']);
  } finally {
    globalThis.customElements = before;
  }
});

test('a focus() that did not land is not counted as the move', () => {
  const source = read('src/core/js/region-navigation.js');
  const from = source.indexOf('function focusHeading(heading) {');
  const focusHeading = new Function('heading', source.slice(source.indexOf('{', from) + 1, source.indexOf('\n}\n', from)));
  const before = globalThis.document;
  const heading = (shown) => {
    const self = {attributes: {}, hasAttribute: (key) => key in self.attributes, setAttribute: (key, value) => { self.attributes[key] = value; },
      focus: () => { if (shown) globalThis.document.activeElement = self; }};
    return self;
  };
  try {
    globalThis.document = {body: {}, activeElement: null};
    globalThis.document.activeElement = globalThis.document.body;
    const hidden = heading(false);
    assert.equal(focusHeading(hidden), false, 'a heading held out of view takes no focus');
    assert.equal(hidden.attributes.tabindex, '-1');
    assert.equal(focusHeading(heading(true)), true);
  } finally {
    globalThis.document = before;
  }
  assert.match(source, /moved = focusHeading\(drawn\);/u, 'the late move is counted only when it landed');
  assert.doesNotMatch(source, /moved = true;/u);
});

test('the wait is written without a timer and without a product name', () => {
  const source = read('src/core/js/region-navigation.js');
  const from = source.indexOf('const headingIn');
  const focus = source.slice(from, source.indexOf("new CustomEvent('sf-region-load'"));
  assert.doesNotMatch(focus, /setTimeout|requestAnimationFrame/u);
  assert.match(focus, /mine !== sequence/u, 'a newer navigation keeps focus');
  assert.match(focus, /active !== held && active && active !== globalThis\.document\.body/u, 'a person who moved focus is not pulled back; focus lost to the body is not a move');
});

test('the option is opt-in, and the page documents the rule', () => {
  const source = read('src/core/js/region-navigation.js');
  assert.match(source, /slotHost: options\.slotHost \?\? null/u);
  assert.match(source, /if \(slotHost\) placeRegionSlots\(slotHost, root, slotted\);/u, 'without slotHost the swap is the one it was');
  assert.match(source, /const slotted = slotHost \? regionSlotNodes\(parsed\.content\) : \[\];/u);
  assert.doesNotMatch(source, /sf-admin-shell|sf-header-page/u, 'Core names no set component');
  const doc = read('docs/developer/region-navigation.md');
  for (const word of ['slotHost', 'data-sf-region-slot', 'never touched', 'whenRendered', 'customElements.whenDefined']) assert.ok(doc.includes(word), word);
  const api = JSON.parse(read('src/core/contracts/public-js-api.json'));
  const entry = (api.globals ?? api.entries ?? Object.values(api).find(Array.isArray)).find((item) => item.name === 'SF.RegionNavigation');
  assert.deepEqual(entry.members, ['enable', 'disable', 'navigate', 'scrollPosition', 'enabled']);
  assert.ok(entry.summary.includes('data-sf-region-slot'));
});

// foundation-sticky-and-scroll.md rule 4 (owner decision q-e7f8dcdc10): the
// scroll an entry keeps and Back brings back is the scroll of the box that
// scrolls the region, the document's only when no box does.
test('the scroll kept and brought back is the region box\'s, not the window\'s', () => {
  const source = read('src/core/js/region-navigation.js');
  assert.match(source, /import \{scrollerOf\} from '\.\/reading-position\.js';/u);
  assert.match(source, /function regionScroller\(\) \{[\s\S]*?return scrollerOf\(root\);\n\}/u);
  assert.match(source, /export function scrollPosition\(\) \{\n  const box = regionScroller\(\);\n  return box \? box\.scrollTop : \(globalThis\.scrollY \?\? 0\);/u);
  assert.match(source, /scrollRegionTo\(history === 'none' \? scroll : 0\);/u);
  assert.doesNotMatch(source, /globalThis\.scrollTo\(0, history/u, 'the window is scrolled only when no box scrolls the region');
  assert.equal((source.match(/scroll: globalThis\.scrollY/gu) ?? []).length, 0, 'no entry keeps the window\'s scroll directly');
  const refresh = read('src/core/js/fragment-refresh.js');
  assert.match(refresh, /globalThis\.SF\?\.RegionNavigation\?\.scrollPosition\?\.\(\) \?\? globalThis\.scrollY/u, 'block refresh keeps the scroll region navigation brings back');
  assert.ok(read('docs/developer/region-navigation.md').includes('scrollPosition()'));
});
