// sf-resizer 1.5.3 (fix/resizer-pointer-capture; ui-mail drawers acceptance,
// 2026-12-04): a drag holds its pointer. Without the capture the moves of a
// mouse that crossed an iframe went to the iframe's document -- the edge
// stopped following there, and a release over the frame was never heard, so
// the drag went on with no button held. The handle now takes the capture at
// the press and gives it back when the drag ends; a capture taken away ends
// the drag at the width drawn; a handle redrawn mid-drag passes it to root;
// an event without a real pointer (setPointerCapture throws) is followed by
// the page's listeners as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {attachResizer} from '../src/smart/resizer/engine.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// The least page the engine asks for: listeners on the window, the root
// element's mark of a running drag.
function page() {
  const listeners = new Map();
  const marks = new Set();
  const previous = {add: globalThis.addEventListener, remove: globalThis.removeEventListener, document: globalThis.document};
  globalThis.addEventListener = (type, listener) => listeners.set(type, [...(listeners.get(type) ?? []), listener]);
  globalThis.removeEventListener = (type, listener) => listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== listener));
  globalThis.document = {documentElement: {setAttribute: (name) => marks.add(name), removeAttribute: (name) => marks.delete(name)}};
  return {
    marks,
    heard: (type) => (listeners.get(type) ?? []).length,
    send: (type, event) => [...(listeners.get(type) ?? [])].forEach((listener) => listener({type, ...event})),
    restore: () => {
      globalThis.addEventListener = previous.add;
      globalThis.removeEventListener = previous.remove;
      globalThis.document = previous.document;
    },
  };
}

function element(name, {real = true} = {}) {
  const own = new Map();
  const held = new Set();
  const node = {
    name,
    isConnected: true,
    dataset: {},
    calls: [],
    attributes: new Map(),
    setAttribute: (key, value) => node.attributes.set(key, String(value)),
    removeAttribute: (key) => node.attributes.delete(key),
    addEventListener: (type, listener) => own.set(type, listener),
    removeEventListener: (type) => own.delete(type),
    contains: (other) => other === node || other?.parent === node,
    closest: () => node,
    focus: () => {},
    setPointerCapture: (id) => {
      node.calls.push(`set ${id}`);
      if (!real) throw new Error('NotFoundError');
      held.add(id);
    },
    hasPointerCapture: (id) => held.has(id),
    releasePointerCapture: (id) => {
      node.calls.push(`release ${id}`);
      held.delete(id);
    },
    drop: (id) => held.delete(id),
    fire: (type, event) => own.get(type)?.({type, target: node, preventDefault() {}, stopPropagation() {}, ...event}),
  };
  return node;
}

function panel(width = 300) {
  const state = {width, committed: [], started: 0, ended: 0};
  const session = {
    measure: () => state.width,
    limits: () => ({min: 200, max: 400}),
    apply: (next) => (state.width = next),
    commit: (next) => state.committed.push(next),
    direction: () => 1,
    start: () => state.started++,
    end: () => state.ended++,
  };
  return {state, session};
}

test('the press takes the capture on the handle; the release gives it back', () => {
  const window = page();
  try {
    const handle = element('handle');
    const {state, session} = panel();
    attachResizer(handle, {session: () => session});
    handle.fire('pointerdown', {pointerId: 7, button: 0, clientX: 100});
    assert.deepEqual(handle.calls, ['set 7'], 'captured at the press');
    assert.ok(handle.hasPointerCapture(7));
    window.send('gotpointercapture', {pointerId: 7, target: handle});
    window.send('pointermove', {pointerId: 7, clientX: 160});
    assert.equal(state.width, 360);
    window.send('pointerup', {pointerId: 7});
    assert.deepEqual(handle.calls, ['set 7', 'release 7'], 'given back at the release');
    assert.deepEqual(state.committed, [360]);
    assert.equal(window.marks.size, 0);
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture']) assert.equal(window.heard(type), 0, `${type} no longer heard`);
    // The capture's own goodbye after the release changes nothing.
    window.send('lostpointercapture', {pointerId: 7, target: handle});
    assert.deepEqual([state.committed, state.ended], [[360], 1]);
  } finally {
    window.restore();
  }
});

test('a cancelled pointer gives the capture back as well', () => {
  const window = page();
  try {
    const handle = element('handle');
    const {state, session} = panel();
    attachResizer(handle, {session: () => session});
    handle.fire('pointerdown', {pointerId: 3, button: 0, clientX: 100});
    window.send('pointermove', {pointerId: 3, clientX: 120});
    window.send('pointercancel', {pointerId: 3});
    assert.deepEqual(handle.calls, ['set 3', 'release 3']);
    assert.equal(state.ended, 1);
  } finally {
    window.restore();
  }
});

test('a capture taken away from a handle on the page ends the drag at the width drawn', () => {
  const window = page();
  try {
    const handle = element('handle');
    const {state, session} = panel();
    attachResizer(handle, {session: () => session});
    handle.fire('pointerdown', {pointerId: 7, button: 0, clientX: 100});
    window.send('gotpointercapture', {pointerId: 7, target: handle});
    window.send('pointermove', {pointerId: 7, clientX: 140});
    handle.drop(7);
    window.send('lostpointercapture', {pointerId: 7, target: handle});
    assert.deepEqual(state.committed, [340]);
    assert.equal(state.ended, 1);
    assert.equal('sfResizing' in handle.dataset, false);
    window.send('pointermove', {pointerId: 7, clientX: 400});
    assert.equal(state.width, 340, 'no move is followed after it');
  } finally {
    window.restore();
  }
});

test('another pointer, or a goodbye before the capture was given, ends nothing', () => {
  const window = page();
  try {
    const handle = element('handle');
    const {state, session} = panel();
    attachResizer(handle, {session: () => session});
    handle.fire('pointerdown', {pointerId: 7, button: 0, clientX: 100});
    window.send('lostpointercapture', {pointerId: 7, target: handle});
    window.send('gotpointercapture', {pointerId: 7, target: handle});
    window.send('lostpointercapture', {pointerId: 8, target: handle});
    window.send('pointermove', {pointerId: 7, clientX: 130});
    assert.deepEqual([state.width, state.ended], [330, 0]);
  } finally {
    window.restore();
  }
});

test('a handle redrawn mid-drag passes the capture to root; the drag goes on', () => {
  const window = page();
  try {
    const root = element('table');
    const handle = element('edge');
    handle.parent = root;
    handle.closest = () => handle;
    const {state, session} = panel();
    attachResizer(root, {handles: '.edge', session: () => session});
    root.fire('pointerdown', {pointerId: 5, button: 0, clientX: 100, target: handle});
    assert.deepEqual([handle.calls, root.calls], [['set 5'], []]);
    window.send('gotpointercapture', {pointerId: 5, target: handle});
    handle.isConnected = false;
    handle.drop(5);
    // The browser tells the document when the capturing node left the page.
    window.send('lostpointercapture', {pointerId: 5, target: globalThis.document});
    assert.deepEqual(root.calls, ['set 5']);
    assert.equal(state.ended, 0);
    window.send('gotpointercapture', {pointerId: 5, target: root});
    window.send('pointermove', {pointerId: 5, clientX: 150});
    assert.equal(state.width, 350);
    window.send('pointerup', {pointerId: 5});
    assert.deepEqual(root.calls, ['set 5', 'release 5']);
    assert.deepEqual(state.committed, [350]);
  } finally {
    window.restore();
  }
});

test('an event without a real pointer is followed by the page as before', () => {
  const window = page();
  try {
    const handle = element('handle', {real: false});
    const {state, session} = panel();
    attachResizer(handle, {session: () => session});
    handle.fire('pointerdown', {pointerId: 1, button: 0, clientX: 100});
    window.send('pointermove', {pointerId: 1, clientX: 90});
    window.send('pointerup', {pointerId: 1});
    assert.deepEqual(handle.calls, ['set 1'], 'asked once, nothing to give back');
    assert.deepEqual(state.committed, [290]);
  } finally {
    window.restore();
  }
});

test('detaching in the middle of a drag gives the capture back and commits nothing', () => {
  const window = page();
  try {
    const handle = element('handle');
    const {state, session} = panel();
    const detach = attachResizer(handle, {session: () => session});
    handle.fire('pointerdown', {pointerId: 2, button: 0, clientX: 100});
    window.send('pointermove', {pointerId: 2, clientX: 110});
    detach();
    assert.deepEqual(handle.calls, ['set 2', 'release 2']);
    assert.deepEqual(state.committed, []);
  } finally {
    window.restore();
  }
});

test('sf-resizer 1.5.3: version, changelog line and no selection while a drag runs', () => {
  const component = JSON.parse(read('src/smart/resizer/component.json'));
  const manifest = JSON.parse(read('src/smart/resizer/smart.manifest.json'));
  assert.equal(component.version, manifest.version);
  const [major, minor, patch] = component.version.split('.').map(Number);
  assert.ok(major > 1 || minor > 5 || patch >= 3, `1.5.3 or later, got ${component.version}`);
  assert.match(JSON.stringify(component), /version 1\.5\.3 \(2026-12-08[^"]*setPointerCapture/u);
  const sheet = read('src/smart/resizer/scss/_smart__resizer.scss');
  assert.match(sheet, /html\[data-sf-resizer-active\] \* \{[^}]*user-select: none !important/u);
  assert.match(sheet, /sf-resizer \{[^}]*touch-action: none/u);
});
