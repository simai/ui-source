// The full-screen viewer speaks the page's language (sf-gallery 1.6.1; Larena,
// 2026-12-24: «1 of 1» in a Russian admin). The bundles hold English only
// (C282); a page that opens the viewer from sf-file-preview has no sf-gallery
// element, so the viewer itself asks for the gallery's words first, already
// open. It said English then and never again. The viewer runs here over a
// stand-in document; the real one is tests/browser/gallery-viewer-language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { followLanguage, language, pageWord } from '../src/core/js/page-language.js';

const read = (path) => readFileSync(new globalThis.URL(`../${path}`, import.meta.url), 'utf8');
const runtime = (code) => JSON.parse(read(`src/smart/gallery/lang/${code}.json`)).runtime;
const [en, ru, ar] = ['en', 'ru', 'ar'].map(runtime);
const PACKS = globalThis.__sfPageLanguage.packs;

class Node {
  constructor(lang = null, parent = null) { this.lang = lang; this.parent = parent; this.isConnected = true; this.attributes = {}; }
  getAttribute(name) { return name === 'lang' ? this.lang : this.attributes[name] ?? null; }
  setAttribute(name, value) { if (name === 'lang') this.lang = value; else this.attributes[name] = String(value); }
  closest(selector) { assert.equal(selector, '[lang]'); return this.lang ? this : this.parent?.closest(selector) ?? null; }
  contains() { return true; }
  getClientRects() { return []; }
  focus() {}
}
// What a template says: its static text and its values, in order.
const flat = (part) => (Array.isArray(part?.strings)
  ? part.strings.map((text, at) => text + (at < part.values.length ? flat(part.values[at]) : '')).join('')
  : typeof part === 'function' || part === null || part === undefined || part === false ? '' : String(part));

function viewerOn(root) {
  const handlers = {};
  const bar = { said: '' };
  const dialog = Object.assign(new Node(null, root), {
    open: false, said: '', draws: 0,
    addEventListener: (name, run) => { handlers[name] = run; },
    showModal() { this.open = true; },
    close() { this.open = false; handlers.close(); },
    querySelector: (selector) => (selector === '.sf-gallery-viewer-bar' ? bar : null),
    querySelectorAll: () => [],
  });
  const document = { documentElement: root, activeElement: null, body: { append() {} }, createElement: () => dialog };
  globalThis.document = document;
  const source = read('src/smart/gallery/js/viewer.js').replace(/^import .*$/gmu, '').replace(/^export /gmu, '');
  const html = (strings, ...values) => ({ strings: [...strings], values });
  const render = (template, target) => { target.said = flat(template).replace(/\s+/gu, ' '); if (target === dialog) dialog.draws += 1; };
  const page = { SF: {} };
  const Image = class {};
  const Viewer = new Function('html', 'nothing', 'render', 'followLanguage', 'language', 'pageWord', 'WORDS', 'document', 'Node', 'HTMLElement', 'Image', 'globalThis', `${source}\nreturn Viewer;`)(
    html, null, render, followLanguage, language, pageWord, { en }, document, Node, Node, Image,
    Object.assign(page, { document }),
  );
  return { viewer: new Viewer(), dialog, bar, all: () => [dialog.getAttribute('aria-label'), dialog.said, bar.said].join(' | ') };
}

const items = ['a', 'b', 'c'].map((name) => ({ src: `/${name}.jpg`, name, meta: 'JPG', download: true, open: true }));
const said = (dictionary, n, total, name) => [
  dictionary['viewer-label'], dictionary['viewer-previous'], dictionary['viewer-next'], dictionary['viewer-close'],
  dictionary['viewer-open-tab'], dictionary['viewer-download'].replace('{name}', name),
  `JPG · ${dictionary['viewer-count-words'].replace('{n}', n).replace('{total}', total)}<`,
];
const pack = (lang, words) => ({ schema: 'simai.language-pack', schema_version: 1, lang, words: { 'sf-gallery': words } });

// Core as it is on a page: a word asked for starts a fetch, once.
function core(t) {
  const asked = [];
  const fetched = new Set();
  language.forget();
  PACKS.request = (code, component) => { asked.push([code, component]); if (!fetched.has(code)) PACKS.pending.set(code, new Promise(() => {})); fetched.add(code); };
  t.after(() => { PACKS.request = null; PACKS.pending.clear(); language.forget(); delete globalThis.document; });
  return { asked, arrive: (code, words) => { PACKS.pending.delete(code); language.registerPack(pack(code, words)); } };
}
const has = (text, list) => { for (const word of list) assert.ok(text.includes(word), `«${word}» in: ${text}`); };
const hasNot = (text, list) => { for (const word of list) assert.ok(!text.includes(word), `no «${word}» in: ${text}`); };

test('the words that come after the viewer opened are written in it, every one', (t) => {
  const { asked, arrive } = core(t);
  const { viewer, all } = viewerOn(new Node('ru'));
  viewer.view(items, { start: 2, counter: 'words' });
  assert.ok(asked.some(([code, component]) => code === 'ru' && component === 'sf-gallery'), 'the viewer asks for the part itself');
  hasNot(all(), said(en, 2, 3, 'b'));
  assert.ok(!/·\s*</u.test(all()), 'no loose separator while the counter has no word');
  arrive('ru', ru);
  has(all(), said(ru, 2, 3, 'b'));
  viewer.goTo(3);
  has(all(), said(ru, 3, 3, 'c'));
});

test('without a language file the viewer says English', (t) => {
  core(t);
  const { viewer, all } = viewerOn(new Node('ru'));
  viewer.view(items, { counter: 'words' });
  PACKS.pending.delete('ru');
  language.register('sf-anything', 'ru', {}); // the drawing core asks for when the fetch settles
  has(all(), said(en, 1, 3, 'a'));
});

test('a section\'s own language is the viewer\'s, for an opener given as a function too', (t) => {
  const { arrive } = core(t);
  const root = new Node('en');
  const { viewer, all } = viewerOn(root);
  const opener = new Node(null, new Node('ar', root));
  for (const from of [opener, () => opener]) {
    viewer.view(items, { counter: 'words', opener: from });
    arrive('ar', ar);
    has(all(), said(ar, 1, 3, 'a'));
    viewer.close();
  }
  viewer.view(items, { counter: 'words', opener: () => null });
  has(all(), said(en, 1, 3, 'a'));
});

test('the page\'s language changed under an open viewer; a closed one is not drawn', (t) => {
  const { arrive } = core(t);
  const { viewer, dialog, all } = viewerOn(new Node('ru'));
  viewer.view(items, { counter: 'words' });
  arrive('ru', ru);
  viewer.zoom = { scale: 2, x: 3, y: 4 };
  language.use('ar');
  arrive('ar', ar);
  has(all(), said(ar, 1, 3, 'a'));
  assert.deepEqual(viewer.zoom, { scale: 2, x: 3, y: 4 }, 'the zoom stays');
  viewer.close();
  const { draws } = dialog;
  language.use('ru');
  assert.equal(dialog.draws, draws);
});

test('the names the caller gives stay', (t) => {
  const { arrive } = core(t);
  const { viewer, all } = viewerOn(new Node('ru'));
  viewer.view(items, { start: 2, label: 'Mine', labels: { previous: 'Back one', next: 'On one' } });
  arrive('ru', ru);
  has(all(), ['Mine', 'Back one', 'On one', ru['viewer-close'], 'JPG · 2 / 3<']);
});
