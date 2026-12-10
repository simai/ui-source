import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import Composition, * as named from '../src/core/js/composition/index.mjs';
import { isComposed, textFields } from '../src/core/js/composition/composed.mjs';
import { isBreakpointValue, isResponsive } from '../src/core/js/composition/utilities.mjs';
import { inlineLength, sliceInline } from '../src/core/js/composition/inline-model.mjs';
import * as inlineDom from '../src/core/js/composition/inline-dom.mjs';
import * as inlineEditor from '../src/core/js/composition/inline-editor.mjs';

// Block standard F5 (core.runtime 1.80.0): SF.Composition gives the nine
// helpers sf-editor bundled from the composition modules, so the editor takes
// them from the runtime. They are the modules' own functions, not copies; the
// browser probe tests/browser/composition-runtime-exports.browser.mjs holds
// them on window.SF.Composition of the built core.

const NINE = ['isComposed', 'textFields', 'readInlineDom', 'renderInlineDom', 'textOffset', 'isBreakpointValue', 'isResponsive', 'inlineLength', 'sliceInline'];
const OWN = { isComposed, textFields, isBreakpointValue, isResponsive, inlineLength, sliceInline, readInlineDom: inlineDom.readInlineDom, renderInlineDom: inlineDom.renderInlineDom, textOffset: inlineDom.textOffset };

test('SF.Composition and the module give the nine helpers, the same functions the modules hold', () => {
  for (const name of NINE) {
    assert.equal(typeof Composition[name], 'function', `Composition.${name}`);
    assert.equal(Composition[name], OWN[name], `Composition.${name} is the module's own`);
    assert.equal(named[name], OWN[name], `named export ${name}`);
  }
  // sf-editor-inline keeps naming the DOM three, and they are the same ones.
  for (const name of ['readInlineDom', 'renderInlineDom', 'textOffset']) {
    assert.equal(inlineEditor[name], inlineDom[name], `inline-editor.mjs ${name}`);
    assert.equal(inlineEditor.default[name], inlineDom[name], `inline-editor.mjs default ${name}`);
  }
  assert.ok(Object.isFrozen(Composition));
});

test('the public JS API lists the nine as public members of SF.Composition', () => {
  const contract = JSON.parse(readFileSync(new URL('../src/core/contracts/public-js-api.json', import.meta.url), 'utf8'));
  const entry = contract.globals.find((global) => global.name === 'SF.Composition');
  for (const name of NINE) {
    assert.ok(entry.members.includes(name), `${name} is a member`);
    assert.ok(!(entry.internal_members ?? []).includes(name), `${name} is not internal`);
  }
});

test('isComposed and textFields', () => {
  assert.equal(Composition.isComposed({ type: 'site.hero', composed: { root: { id: 'r', type: 'layout.section' } } }), true);
  assert.equal(Composition.isComposed({ type: 'content.paragraph' }), false);
  assert.equal(Composition.isComposed(null), false);
  const paragraph = Composition.BUILTIN_TYPE_MANIFESTS.find((manifest) => manifest.type === 'content.paragraph');
  assert.ok(Composition.textFields(paragraph).includes('content'));
  assert.deepEqual(Composition.textFields(null), []);
});

test('isBreakpointValue and isResponsive', () => {
  assert.equal(Composition.isBreakpointValue({ xs: 1, md: 2 }), true);
  assert.equal(Composition.isBreakpointValue({ xs: 1, wide: 2 }), false);
  assert.equal(Composition.isBreakpointValue({}), false);
  assert.equal(Composition.isBreakpointValue(3), false);
  assert.equal(Composition.isResponsive({ type: 'string', 'x-simai-utility': { class: 'gap-{value}', responsive: true } }), true);
  assert.equal(Composition.isResponsive({ type: 'string', 'x-simai-utility': { class: 'gap-{value}' } }), false);
  assert.equal(Composition.isResponsive({ type: 'string' }), false);
});

test('inlineLength and sliceInline', () => {
  const content = [{ type: 'text', value: 'Hello ' }, { type: 'text', value: 'world', marks: ['strong'] }];
  assert.equal(Composition.inlineLength(content), 11);
  assert.deepEqual(Composition.sliceInline(content, 4, 8), [{ type: 'text', value: 'o ' }, { type: 'text', value: 'wo', marks: ['strong'] }]);
  assert.deepEqual(Composition.sliceInline(content, 8, 4), Composition.sliceInline(content, 4, 8));
});

// A small DOM, enough for the three DOM helpers in Node; the browser probe
// runs them on a real one.
class FakeNode {
  constructor(nodeType, ownerDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
    this.childNodes = [];
    this.parentNode = null;
  }
  get nextSibling() {
    const siblings = this.parentNode?.childNodes ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  append(...nodes) {
    for (const node of nodes) {
      const list = node.nodeType === 11 ? [...node.childNodes] : [node];
      for (const child of list) {
        child.parentNode?.childNodes.splice(child.parentNode.childNodes.indexOf(child), 1);
        child.parentNode = this;
        this.childNodes.push(child);
      }
    }
  }
}
class FakeElement extends FakeNode {
  constructor(tag, ownerDocument) {
    super(1, ownerDocument);
    this.tagName = tag.toUpperCase();
    this.attributes = new Map();
    this.style = {};
  }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
}
const fakeDocument = () => {
  const doc = {
    createElement: (tag) => new FakeElement(tag, doc),
    createTextNode: (value) => Object.assign(new FakeNode(3, doc), { nodeValue: value }),
    createDocumentFragment: () => new FakeNode(11, doc),
    createRange: () => ({ setStart() {}, setEnd() {}, comparePoint: () => 0 }),
  };
  return doc;
};

test('renderInlineDom and readInlineDom give the same content back', () => {
  const doc = fakeDocument();
  const content = [{ type: 'text', value: 'Hello ' }, { type: 'text', value: 'world', marks: ['strong'] }, { type: 'link', href: 'https://example.com/', children: [{ type: 'text', value: '!' }] }];
  const root = doc.createElement('p');
  root.append(Composition.renderInlineDom(doc, content));
  assert.deepEqual(root.childNodes.map((node) => node.tagName ?? '#text'), ['#text', 'STRONG', 'A']);
  assert.deepEqual(Composition.readInlineDom(root), Composition.normalizeInline(content));
  // Links off: the link's text stays, its address goes.
  assert.deepEqual(Composition.readInlineDom(root, { links: false }), Composition.normalizeInline([{ type: 'text', value: 'Hello ' }, { type: 'text', value: 'world', marks: ['strong'] }, { type: 'text', value: '!' }]));
});

test('textOffset counts the characters before a DOM position', () => {
  const doc = fakeDocument();
  const root = doc.createElement('p');
  root.append(Composition.renderInlineDom(doc, [{ type: 'text', value: 'Hello' }]));
  assert.equal(Composition.textOffset(root, root.childNodes[0], 3), 3);
});
