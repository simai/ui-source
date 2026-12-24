import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import test from 'node:test';

// A list placed by the script (SF.Position) follows its trigger when the page's
// layout moves it: no scroll, no resize, nothing the dropdown itself hears. The
// real portal.js and the real position.js run here on a stand-in document;
// Floating UI is stood in for by its contract: autoUpdate() calls back when the
// reference moved (layoutShift), computePosition() puts the panel under it.
// In browsers: tests/browser/anchored-panel-scroll.browser.mjs.
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const inline = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
function swap(source, line, by) {
  assert.ok(source.includes(line), line);
  return source.replace(line, () => by);
}

class Element {
  constructor(box, classes = []) {
    this.box = box;
    this.attributes = new Map();
    this.dataset = {};
    this.isConnected = true;
    this.parentElement = null;
    this.classList = {contains: (name) => classes.includes(name), toggle() {}, remove() {}, [Symbol.iterator]: () => classes[Symbol.iterator]()};
    const values = {};
    this.style = Object.assign(Object.create({
      getPropertyValue: (name) => values[name] ?? '', getPropertyPriority: () => '',
      setProperty: (name, value) => { values[name] = value; }, removeProperty: (name) => { delete values[name]; },
    }), {position: ''});
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  getBoundingClientRect() { return {...this.box, bottom: this.box.top + this.box.height, right: this.box.left + this.box.width}; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  contains(other) { return other === this; }
  closest() { return null; }
  matches() { return this.open === true; }
  showPopover() { this.open = true; }
  hidePopover() { this.open = false; }
}

async function stand(t) {
  const watched = new Set();
  const frames = [];
  const observer = class { observe() {} disconnect() {} };
  const documentElement = Object.assign(new Element({left: 0, top: 0, width: 1200, height: 700}), {clientWidth: 1200, clientHeight: 700});
  const stood = {
    Element, HTMLElement: Element, Node: Element, MutationObserver: observer, ResizeObserver: observer,
    document: {documentElement, activeElement: null, body: documentElement},
    window: {innerWidth: 1200, innerHeight: 700},
    getComputedStyle: () => ({direction: 'ltr', visibility: 'visible', display: 'block', maxHeight: 'none', maxWidth: 'none', getPropertyValue: () => ''}),
    requestAnimationFrame: (run) => frames.push(run), cancelAnimationFrame() {},
    __floating: {
      autoUpdate(reference, floating, update, options = {}) {
        const one = {update, options};
        watched.add(one);
        update();
        return () => watched.delete(one);
      },
      async computePosition(reference) {
        const box = reference.getBoundingClientRect();
        return {x: box.left, y: box.bottom, placement: 'bottom-start'};
      },
      flip() {}, offset() {}, platform: {}, shift() {}, size() {},
    },
  };
  for (const [name, value] of Object.entries(stood)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
    t.after(() => { if (before) Object.defineProperty(globalThis, name, before); else delete globalThis[name]; });
  }
  const before = globalThis.SF;
  delete globalThis.SF;
  t.after(() => { if (before) globalThis.SF = before; else delete globalThis.SF; });

  const position = inline(swap(swap(await read('src/core/js/position.js'),
    "import {autoUpdate, computePosition, flip, offset, platform, shift, size} from '@floating-ui/dom';",
    'const {autoUpdate, computePosition, flip, offset, platform, shift, size} = globalThis.__floating;'),
  "import {logicalSide, physicalPlacement} from './position-placement.js';",
  "const logicalSide = () => 'block-end', physicalPlacement = () => 'bottom-start';"));
  // floatEngine() answers 'script' in this document, as it does in Firefox.
  const portal = inline(swap(swap(swap(await read('src/component/dropdown/portal.js'),
    "from '../../core/js/position.js'", `from '${position}'`),
  "import {anchorFloating} from '../../core/js/float-anchor.js';", 'const anchorFloating = (reference, floating, options) => BundledPosition.anchor(reference, floating, {...options, topLayer: false, offset: 0, padding: 0});'),
  "import {PanelScrollbar} from '../panel-scrollbar.js';", 'const PanelScrollbar = class {};'));
  const {openDropdownPortal, closeDropdownPortal} = await import(portal);

  const field = new Element({left: 16, top: 200, width: 240, height: 40}, ['sf-dropdown-field']);
  const root = new Element({left: 16, top: 200, width: 240, height: 40});
  root.querySelector = (selector) => (selector.includes('.sf-dropdown-field') ? field : null);
  field.parentElement = root;
  const list = new Element({left: 0, top: 0, width: 240, height: 300});
  const settle = async () => {
    for (let index = 0; index < 5; index += 1) {
      await new Promise((done) => setImmediate(done));
      for (const run of frames.splice(0)) run();
    }
  };
  // The page's layout moves the trigger; only a watcher of layout shifts knows.
  const shift = (top) => {
    field.box = {...field.box, top};
    for (const one of [...watched]) if (one.options.layoutShift !== false) one.update();
  };
  return {root, list, watched, settle, shift, openDropdownPortal, closeDropdownPortal};
}

test('the list follows a trigger moved without a scroll, and is let go when it closes', async (t) => {
  const {root, list, watched, settle, shift, openDropdownPortal, closeDropdownPortal} = await stand(t);
  assert.equal(openDropdownPortal(root, list), true);
  await settle();
  assert.equal(list.style.top, '240px');
  assert.ok([...watched].every(({options}) => options.elementResize === false && options.ancestorScroll === false), 'sizes and scroll are heard by the dropdown itself');
  shift(420);
  await settle();
  assert.equal(list.style.top, '460px', 'the list went down with its trigger');
  shift(200);
  await settle();
  assert.equal(list.style.top, '240px', 'and came back');
  closeDropdownPortal(list);
  assert.equal(watched.size, 0, 'a closed list watches nothing');
});

test('no panel of the Framework opts out of following its trigger', async () => {
  const root = new URL('../src/', import.meta.url);
  for (const entry of await readdir(root, {recursive: true})) {
    if (!/\.m?js$/u.test(entry)) continue;
    assert.ok(!/autoUpdate:\s*false/u.test(await readFile(new URL(entry, root), 'utf8')), entry);
  }
});
