// A page just big enough to run a real Smart element -- its own class, the
// Smart base and lit itself -- under node, with no browser and no package.
// It holds what those three call: a node tree, attributes with their
// reactions, templates parsed from lit's own markup, a tree walker, the
// selectors the elements use. It lays out and paints nothing: how an element
// looks is a browser probe's work (tests/browser/).
import {existsSync, readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = new URL('../../', import.meta.url);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);

class Node extends EventTarget {
  static ELEMENT_NODE = 1;
  static TEXT_NODE = 3;
  static COMMENT_NODE = 8;
  constructor() {
    super();
    this.childNodes = [];
    this.parentNode = null;
  }
  get ownerDocument() { return globalThis.document; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  get previousSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) - 1] ?? null; }
  get isConnected() { return this.getRootNode() === globalThis.document; }
  getRootNode() { let node = this; while (node.parentNode) node = node.parentNode; return node; }
  contains(other) { for (let node = other; node; node = node.parentNode) if (node === this) return true; return false; }
  insertBefore(node, before) {
    if (node.nodeType === 11) {
      for (const child of [...node.childNodes]) this.insertBefore(child, before);
      return node;
    }
    if (node === before) return node;
    node.remove();
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    if (at < 0) throw new Error('insertBefore: the reference is no child of this node');
    this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    if (this.isConnected) for (const one of walk(node)) one.connectedCallback?.();
    return node;
  }
  appendChild(node) { return this.insertBefore(node, null); }
  removeChild(node) { node.remove(); return node; }
  append(...nodes) { for (const node of nodes) this.appendChild(asNode(node)); }
  prepend(...nodes) { const first = this.firstChild; for (const node of nodes) this.insertBefore(asNode(node), first); }
  after(...nodes) { const next = this.nextSibling; for (const node of nodes) this.parentNode.insertBefore(asNode(node), next); }
  before(...nodes) { for (const node of nodes) this.parentNode.insertBefore(asNode(node), this); }
  replaceChildren(...nodes) { for (const child of [...this.childNodes]) child.remove(); this.append(...nodes); }
  remove() {
    if (!this.parentNode) return;
    const connected = this.isConnected;
    this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = null;
    if (connected) for (const one of walk(this)) one.disconnectedCallback?.();
  }
  get textContent() { return this.childNodes.filter((node) => node.nodeType !== 8).map((node) => node.textContent).join(''); }
  set textContent(value) { this.replaceChildren(...(String(value ?? '') ? [new Text(value)] : [])); }
  cloneNode(deep = false) {
    const copy = this.bare();
    if (deep) for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    return copy;
  }
  // The browser's events bubble; node's EventTarget has no tree.
  dispatchEvent(event) {
    const alive = super.dispatchEvent(event);
    if (event.bubbles && !event.cancelBubble) for (let node = this.parentNode; node; node = node.parentNode) EventTarget.prototype.dispatchEvent.call(node, copyOf(event));
    return alive;
  }
}
const copyOf = (event) => new CustomEvent(event.type, {detail: event.detail, cancelable: event.cancelable});
const asNode = (value) => (value instanceof Node ? value : new Text(value));
function* walk(node) { yield node; for (const child of [...node.childNodes]) yield* walk(child); }

class CharacterData extends Node {
  constructor(data = '') { super(); this.data = String(data); }
  get textContent() { return this.data; }
  set textContent(value) { this.data = String(value); }
  get nodeValue() { return this.data; }
  bare() { return new this.constructor(this.data); }
}
class Text extends CharacterData { nodeType = 3; }
class Comment extends CharacterData { nodeType = 8; }

class ParentNode extends Node {
  get children() { return this.childNodes.filter((node) => node.nodeType === 1); }
  get firstElementChild() { return this.children[0] ?? null; }
  querySelectorAll(selector) {
    const found = [];
    for (const node of walk(this)) if (node !== this && node.nodeType === 1 && matches(node, selector, this)) found.push(node);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}
class DocumentFragment extends ParentNode { nodeType = 11; bare() { return new DocumentFragment(); } }

const camel = (name) => name.replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase());
const kebab = (name) => name.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

class Element extends ParentNode {
  nodeType = 1;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  constructor() {
    super();
    this.localName = Element.making ?? tagOf.get(this.constructor) ?? 'div';
    this.attrs = new Map();
    this.style = {setProperty() {}, removeProperty() {}, getPropertyValue: () => ''};
    this.dataset = new Proxy({}, {
      get: (_, name) => this.getAttribute(`data-${kebab(String(name))}`) ?? undefined,
      set: (_, name, value) => { this.setAttribute(`data-${kebab(name)}`, value); return true; },
      has: (_, name) => this.hasAttribute(`data-${kebab(String(name))}`),
      deleteProperty: (_, name) => { this.removeAttribute(`data-${kebab(name)}`); return true; },
    });
    const list = () => (this.getAttribute('class') ?? '').split(/\s+/u).filter(Boolean);
    const write = (names) => this.setAttribute('class', names.join(' '));
    this.classList = {
      contains: (name) => list().includes(name),
      add: (...names) => write([...new Set([...list(), ...names])]),
      remove: (...names) => write(list().filter((name) => !names.includes(name))),
      toggle: (name, force = !list().includes(name)) => {
        if (force !== list().includes(name)) write(force ? [...list(), name] : list().filter((one) => one !== name));
        return force;
      },
    };
  }
  get tagName() { return this.localName.toUpperCase(); }
  get attributes() { return [...this.attrs].map(([name, value]) => ({name, value})); }
  getAttributeNames() { return [...this.attrs.keys()]; }
  hasAttributes() { return this.attrs.size > 0; }
  hasAttribute(name) { return this.attrs.has(name.toLowerCase()); }
  getAttribute(name) { return this.attrs.get(name.toLowerCase()) ?? null; }
  setAttribute(name, value) { this.write(name.toLowerCase(), String(value)); }
  removeAttribute(name) { if (this.hasAttribute(name)) this.write(name.toLowerCase(), null); }
  toggleAttribute(name, force = !this.hasAttribute(name)) {
    if (force && !this.hasAttribute(name)) this.setAttribute(name, '');
    if (!force) this.removeAttribute(name);
    return force;
  }
  write(name, value) {
    const old = this.getAttribute(name);
    if (value === null) this.attrs.delete(name); else this.attrs.set(name, value);
    if (this.constructor.observedAttributes?.includes(name)) this.attributeChangedCallback?.(name, old, value);
    for (const watch of watches) if (watch.node === this && watch.options.attributes) watch.observer.tell({type: 'attributes', target: this, attributeName: name});
  }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(value) { this.setAttribute('class', value); }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(value) { this.setAttribute('id', value); }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { this.toggleAttribute('disabled', Boolean(value)); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', Boolean(value)); }
  matches(selector) { return matches(this, selector, this); }
  closest(selector) { for (let node = this; node?.nodeType === 1; node = node.parentNode) if (matches(node, selector, this)) return node; return null; }
  get nextElementSibling() { const all = this.parentNode?.children ?? []; return all[all.indexOf(this) + 1] ?? null; }
  get previousElementSibling() { const all = this.parentNode?.children ?? []; return all[all.indexOf(this) - 1] ?? null; }
  getClientRects() { return []; }
  getBoundingClientRect() { return {width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0}; }
  focus() {}
  bare() {
    const copy = globalThis.document.createElement(this.localName);
    for (const [name, value] of this.attrs) copy.setAttribute(name, value);
    return copy;
  }
}
class HTMLElement extends Element {}
class HTMLInputElement extends HTMLElement {
  // The live state is the element's own once written, as in a browser.
  get checked() { return this.live ?? this.hasAttribute('checked'); }
  set checked(value) { this.live = Boolean(value); }
}
class HTMLTemplateElement extends HTMLElement {
  content = new DocumentFragment();
  set innerHTML(markup) { this.content.replaceChildren(); parse(markup, this.content); }
}

// ---- the markup lit writes for a template -----------------------------------
function parse(markup, into) {
  const open = [into];
  const tokens = /<!--([\s\S]*?)-->|<([!?])([^>]*)>|<\/([\w-]+)\s*>|<([a-zA-Z][\w-]*)((?:[^"'>]|"[^"]*"|'[^']*')*)>|([^<]+)/gu;
  for (let token; (token = tokens.exec(markup));) {
    const [, comment, bogus, bogusText, end, tag, attributes, text] = token;
    const top = open.at(-1);
    if (comment !== undefined) top.appendChild(new Comment(comment));
    else if (bogus) top.appendChild(new Comment(bogus === '?' ? `?${bogusText}` : bogusText));
    else if (end) { while (open.length > 1 && open.pop().localName !== end.toLowerCase()); }
    else if (tag) {
      const element = globalThis.document.createElement(tag.toLowerCase(), false);
      const pairs = attributes.replace(/\/$/u, '').matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/gu);
      for (const [, name, double, single, plain] of pairs) element.setAttribute(name, double ?? single ?? plain ?? '');
      top.appendChild(element);
      if (RAW.has(element.localName)) throw new Error(`smart-dom does not parse <${element.localName}>`);
      if (!VOID.has(element.localName)) open.push(element);
    } else if (text !== undefined) top.appendChild(new Text(text));
  }
}

// ---- the selectors the elements use -----------------------------------------
function splitTop(text, mark) {
  const parts = [''];
  let depth = 0;
  for (const letter of text) {
    if ('(['.includes(letter)) depth += 1;
    if (')]'.includes(letter)) depth -= 1;
    if (letter === mark && !depth) parts.push(''); else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}
function matches(node, selector, scope) {
  return splitTop(selector, ',').some((one) => {
    const steps = splitTop(one.replace(/\s*>\s*(?![^(]*\))/gu, ' > '), ' ');
    const at = (element, index) => {
      if (element?.nodeType !== 1 || !compound(element, steps[index], scope)) return false;
      if (index === 0) return true;
      if (steps[index - 1] === '>') return at(element.parentNode, index - 2);
      for (let up = element.parentNode; up; up = up.parentNode) if (at(up, index - 1)) return true;
      return false;
    };
    return at(node, steps.length - 1);
  });
}
function compound(node, text, scope) {
  const parts = text.match(/:(?:is|not|where)\((?:[^()]|\([^()]*\))*\)|::?[\w-]+(?:\([^)]*\))?|\[[^\]]*\]|[.#][\w-]+|\*|[\w-]+/gu) ?? [];
  return parts.every((part) => {
    if (part === '*') return true;
    if (part[0] === '.') return node.classList.contains(part.slice(1));
    if (part[0] === '#') return node.id === part.slice(1);
    if (part === ':scope') return node === scope;
    if (part === ':disabled') return node.disabled;
    if (part.startsWith(':not(')) return !matches(node, part.slice(5, -1), scope);
    if (/^:(?:is|where)\(/u.test(part)) return matches(node, part.slice(part.indexOf('(') + 1, -1), scope);
    if (part[0] === ':') return false;
    if (part[0] === '[') {
      const [, name, how, value] = /^\[([\w-]+)(?:([~^$*|]?=)["']?(.*?)["']?)?\]$/u.exec(part) ?? [];
      if (!name) throw new Error(`smart-dom does not read the selector ${part}`);
      const own = node.getAttribute(name);
      if (own === null || !how) return own !== null;
      return {'=': own === value, '*=': own.includes(value), '^=': own.startsWith(value), '$=': own.endsWith(value), '~=': own.split(/\s+/u).includes(value)}[how] ?? false;
    }
    return node.localName === part.toLowerCase();
  });
}

// ---- observers, the registry, the document ----------------------------------
const watches = new Set();
class MutationObserver {
  constructor(callback) { this.callback = callback; this.records = []; }
  observe(node, options = {}) { watches.add({node, options, observer: this}); }
  disconnect() { for (const watch of watches) if (watch.observer === this) watches.delete(watch); }
  takeRecords() { return this.records.splice(0); }
  tell(record) {
    this.records.push(record);
    if (this.records.length === 1) queueMicrotask(() => { const records = this.takeRecords(); if (records.length) this.callback(records, this); });
  }
}
class StillObserver { observe() {} unobserve() {} disconnect() {} }

const tagOf = new Map();
const classes = new Map();
const customElements = {
  get: (tag) => classes.get(tag),
  define(tag, type) { classes.set(tag, type); tagOf.set(type, tag); },
  whenDefined: (tag) => (classes.has(tag) ? Promise.resolve(classes.get(tag)) : new Promise(() => {})),
  upgrade() {},
};
class Document extends ParentNode {
  nodeType = 9;
  readyState = 'complete';
  activeElement = null;
  fonts = {ready: Promise.resolve(), addEventListener() {}};
  // A template's content is inert: its elements are made plain (upgrade off).
  createElement(tag, upgrade = true) {
    const name = String(tag).toLowerCase();
    const plain = {template: HTMLTemplateElement, input: HTMLInputElement}[name] ?? HTMLElement;
    const saved = Element.making;
    Element.making = name;
    try { return new ((upgrade && classes.get(name)) || plain)(); } finally { Element.making = saved; }
  }
  createElementNS(_, tag) { return this.createElement(tag); }
  createTextNode(data) { return new Text(data); }
  createComment(data) { return new Comment(data); }
  createDocumentFragment() { return new DocumentFragment(); }
  importNode(node, deep) { return node.cloneNode(deep); }
  createTreeWalker(top) {
    let current = top;
    const next = (node) => {
      if (node.firstChild) return node.firstChild;
      for (let at = node; at && at !== top; at = at.parentNode) if (at.nextSibling) return at.nextSibling;
      return null;
    };
    return {
      get currentNode() { return current; },
      set currentNode(node) { current = node; },
      nextNode() {
        let node = next(current);
        while (node && node.nodeType !== 1 && node.nodeType !== 8) node = next(node);
        if (node) current = node;
        return node;
      },
    };
  }
  getElementById(id) { return this.querySelector(`#${id}`); }
}

/** Puts the page in place; call it before a component is imported. */
export function installPage() {
  const document = new Document();
  const window = globalThis;
  Object.assign(window, {
    window, self: window, document, customElements, Node, Text, Comment, Element, HTMLElement, HTMLInputElement, HTMLTemplateElement,
    Document, DocumentFragment, MutationObserver, ResizeObserver: StillObserver, IntersectionObserver: StillObserver,
    ShadowRoot: class ShadowRoot extends DocumentFragment {}, CSSStyleSheet: class {},
    getComputedStyle: () => ({getPropertyValue: () => '', display: 'block', direction: 'ltr'}),
    matchMedia: () => ({matches: false, addEventListener() {}, removeEventListener() {}}),
    requestAnimationFrame: (run) => setTimeout(run, 0), cancelAnimationFrame: clearTimeout,
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    location: {href: 'http://page.test/', origin: 'http://page.test', protocol: 'http:', search: ''},
  });
  document.defaultView = window;
  document.documentElement = document.createElement('html');
  document.head = document.createElement('head');
  document.body = document.createElement('body');
  document.appendChild(document.documentElement);
  document.documentElement.append(document.head, document.body);

  // The sources import without extensions and carry sheets and JSON, as
  // webpack reads them.
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && context.parentURL?.startsWith(root.href)) {
        const file = fileURLToPath(new URL(specifier, context.parentURL));
        if (existsSync(`${file}.js`)) return next(`${specifier}.js`, context);
        if (existsSync(`${file}/index.js`)) return next(`${specifier}/index.js`, context);
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (/\.s?css$/u.test(url)) return {format: 'module', source: '', shortCircuit: true};
      if (url.endsWith('.json') && url.startsWith(root.href)) {
        return {format: 'module', source: `export default ${readFileSync(new URL(url), 'utf8')};`, shortCircuit: true};
      }
      return next(url, context);
    },
  });
  return document;
}

/** Every task the element queued has run, and what those queued in turn. */
export async function settled() {
  for (let round = 0; round < 6; round += 1) await new Promise((done) => setTimeout(done, 0));
}
