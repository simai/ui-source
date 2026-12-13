// A code block the user is typing in is not drawn again under the caret
// (component.highlight 1.11.4). sf-editor 1.10.0 lost the caret on every key:
// the highlighter's observer saw the block's text change and wrote the block's
// markup anew while it had focus. The block is now left as typed while focus
// or the selection is in it and is drawn once when they leave. The browser
// probe tests/browser/highlight-editing-caret.browser.mjs types into a real
// block; this test pins the decision and its place in the observer.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const runtime = readFileSync(new URL('../src/component/highlight/js/index.js', import.meta.url), 'utf8');
const start = runtime.indexOf('function canEdit(');
const end = runtime.indexOf('\n}\n', runtime.indexOf('function beingEdited(')) + 3;
assert.ok(start > 0 && end > start, 'canEdit and beingEdited are in the runtime');
const beingEdited = (() => {
  const sandbox = {};
  vm.runInNewContext(`${runtime.slice(start, end)}\nthis.beingEdited = beingEdited;`, sandbox);
  return sandbox.beingEdited;
})();

// A small tree: nodes know their parent; contains walks up.
function node(name, {parent = null, editable, attribute} = {}) {
  const item = {
    name, parent, isConnected: true,
    contains(other) { for (let at = other; at; at = at.parent) if (at === this) return true; return false; },
    closest(selector) {
      if (selector !== '[contenteditable]') return null;
      for (let at = this; at; at = at.parent) if (at.attribute !== undefined) return at;
      return null;
    },
    getAttribute(nameOf) { return nameOf === 'contenteditable' ? this.attribute ?? null : null; },
  };
  if (editable !== undefined) item.isContentEditable = editable;
  if (attribute !== undefined) item.attribute = attribute;
  return item;
}

function page({hostEditable = true, codeEditable = hostEditable, active = 'code', selection = 'code', jsdomLike = false} = {}) {
  const body = node('body', jsdomLike ? {} : {editable: false});
  const host = node('host', jsdomLike ? {parent: body, attribute: hostEditable ? 'true' : 'false'} : {parent: body, editable: hostEditable});
  const pre = node('pre', jsdomLike ? {parent: host} : {parent: host, editable: hostEditable});
  const code = node('code', jsdomLike ? {parent: pre} : {parent: pre, editable: codeEditable});
  const text = node('#text', {parent: code});
  const other = node('p', {parent: host});
  const button = node('button', {parent: body});
  const nodes = {body, host, pre, code, text, other, button};
  const doc = {
    body,
    activeElement: active ? nodes[active] : null,
    getSelection: () => ({anchorNode: selection ? nodes[selection] : null, focusNode: selection ? nodes[selection] : null}),
  };
  Object.values(nodes).forEach((item) => { item.ownerDocument = doc; item.getRootNode = () => doc; });
  return {doc, ...nodes};
}

test('a block is being edited while focus is in it', () => {
  const {code} = page({active: 'code', selection: null});
  assert.equal(beingEdited(code), true);
});

test('a block inside an editing host is being edited while the selection is in it', () => {
  const {code} = page({active: 'host', selection: 'text'});
  assert.equal(beingEdited(code), true);
});

test('jsdom-like nodes without isContentEditable read the contenteditable attribute', () => {
  assert.equal(beingEdited(page({active: 'host', selection: 'text', jsdomLike: true}).code), true);
  assert.equal(beingEdited(page({hostEditable: false, active: 'host', selection: 'text', jsdomLike: true}).code), false);
});

test('a block is drawn as before when it cannot be edited, when focus left, or when the caret is elsewhere in the host', () => {
  assert.equal(beingEdited(page({hostEditable: false, active: 'host', selection: 'text'}).code), false, 'not editable');
  assert.equal(beingEdited(page({active: 'button', selection: 'text'}).code), false, 'focus moved to a button');
  assert.equal(beingEdited(page({active: 'body', selection: 'text'}).code), false, 'focus went back to the page');
  assert.equal(beingEdited(page({active: 'host', selection: 'other'}).code), false, 'caret in another paragraph of the host');
  assert.equal(beingEdited(page({active: null}).code), false, 'no active element');
  const detached = page().code;
  detached.isConnected = false;
  assert.equal(beingEdited(detached), false, 'detached');
});

test('the observer asks beingEdited before it draws a block, and draws it once when editing ends', () => {
  const observer = runtime.slice(runtime.indexOf('const textChanged = (block) =>'));
  const guard = observer.indexOf('if (beingEdited(block))');
  assert.ok(guard > 0, 'textChanged checks beingEdited');
  assert.ok(guard < observer.indexOf('highlightBlock(block)') && guard < observer.indexOf('refresh(block'), 'the check comes before any drawing');
  assert.match(runtime, /addEventListener\('focusout', later, true\)/u, 'focus leaving the block is heard');
  assert.match(runtime, /addEventListener\('selectionchange', later\)/u, 'the caret leaving the block is heard');
  assert.match(runtime, /if \(beingEdited\(block\)\) return;\n\s+editing\.delete\(block\);\n\s+if \(block\.isConnected\) textChanged\(block\);/u, 'a settled block is drawn again');
});
