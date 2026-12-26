// A word written once by a part a script makes comes in the page's language
// (core/js/late-words.js; after sf-gallery 1.6.1, 2026-12-24). On a Russian
// page the first notice's close button was «Close message» for good, an
// untitled class window was headed «Dialog»: the part is the first to ask for
// its words, and they come after it. The browser half is
// tests/browser/late-words.browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { language } from '../src/core/js/page-language.js';

const read = (path) => readFileSync(new globalThis.URL(`../${path}`, import.meta.url), 'utf8');
const html = { lang: 'ru', getAttribute: (name) => (name === 'lang' ? html.lang : null), setAttribute: (name, value) => { html[name] = value; } };
globalThis.document = { documentElement: html };
const { keepWord, sayAgain } = await import('../src/core/js/late-words.js');
const PACKS = globalThis.__sfPageLanguage.packs;
const WORDS = { en: { close: 'Close message' } };
const RU = 'Закрыть сообщение';
const AR = 'إغلاق';

class Element {
  constructor(parent = html) { this.parent = parent; this.attributes = {}; this.textContent = ''; this.writes = 0; }
  get isConnected() { return Boolean(this.parent); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = value; this.writes += 1; }
  closest() { return this.attributes.lang ? this : this.parent === html ? html : this.parent?.closest?.() ?? null; }
  querySelectorAll() { return []; }
}
const button = (parent) => new Element(parent);
const keep = (element, more = {}) => keepWord(element, { words: WORDS, key: 'close', component: 'sf-toast', attribute: 'aria-label', ...more });
const name = (element) => element.getAttribute('aria-label');

// Core as it is on a page: a language asked for is on its way, once.
function core(t, wait = 40) {
  language.forget();
  html.lang = 'ru';
  globalThis.SF_BOOT_CONFIG = { languageWait: wait };
  const fetched = new Set();
  PACKS.request = (code) => { if (!fetched.has(code)) { fetched.add(code); PACKS.pending.set(code, new Promise(() => {})); } };
  t.after(() => { PACKS.request = null; PACKS.pending.clear(); language.forget(); delete globalThis.SF_BOOT_CONFIG; });
  return (code, close) => {
    PACKS.pending.delete(code);
    language.registerPack({ schema: 'simai.language-pack', schema_version: 1, lang: code, words: { 'sf-toast': { close } } });
  };
}
const later = (ms) => new Promise((done) => { globalThis.setTimeout(done, ms); });

test('nothing is said while the words are on the way, and they are written when they come', (t) => {
  const arrive = core(t);
  const one = keep(button());
  const text = keepWord(button(), { words: WORDS, key: 'close', component: 'sf-toast' });
  assert.equal(name(one), '');
  assert.equal(text.textContent, '');
  arrive('ru', RU);
  assert.equal(name(one), RU);
  assert.equal(text.textContent, RU);
  assert.equal(name(keep(button())), RU, 'the next one has it at once');
});

test('no longer than the wait without a name, whatever else is fetched meanwhile', async (t) => {
  const arrive = core(t);
  const one = keep(button());
  // Another file of the language joins: its fetch replaces the first in the
  // store and starts the shared wait anew, or ends it with nothing said.
  await later(25);
  PACKS.pending.set('ru', new Promise(() => {}));
  await later(40);
  assert.equal(name(one), 'Close message');
  arrive('ru', RU);
  assert.equal(name(one), RU, 'and in the language when it comes after all');
});

test('no wait asked for: English at once, then the language', (t) => {
  const arrive = core(t, 0);
  const one = keep(button());
  assert.equal(name(one), 'Close message');
  arrive('ru', RU);
  assert.equal(name(one), RU);
});

test('what someone wrote there meanwhile stays', (t) => {
  const arrive = core(t);
  const one = keep(button());
  one.setAttribute('aria-label', 'Mine');
  const text = keepWord(button(), { words: WORDS, key: 'close', component: 'sf-toast' });
  text.textContent = 'Mine';
  arrive('ru', RU);
  language.use('en');
  assert.equal(name(one), 'Mine');
  assert.equal(text.textContent, 'Mine');
});

test('the section it is placed in counts: in one step, later, and by from()', async (t) => {
  const arrive = core(t);
  arrive('ru', RU);
  PACKS.request('ar');
  arrive('ar', AR);
  const section = new Element();
  section.attributes.lang = 'ar';
  const now = keep(button(null));
  now.parent = section;
  const after = keep(button(null));
  const from = keep(button(), { from: () => section });
  await Promise.resolve();
  assert.equal(name(now), AR);
  assert.equal(name(after), RU);
  after.parent = section;
  sayAgain(after);
  assert.equal(name(after), AR);
  assert.equal(name(from), AR);
});

test('the page\'s language changed; the same word is not written twice', (t) => {
  const arrive = core(t);
  const one = keep(button());
  arrive('ru', RU);
  const { writes } = one;
  language.register('sf-anything', 'ru', { a: 'б' });
  assert.equal(one.writes, writes);
  language.use('ar');
  assert.equal(name(one), '', 'another language, another wait');
  arrive('ar', AR);
  assert.equal(name(one), AR);
});

test('every part a script makes writes its own words through it, and a caller\'s word goes as given', () => {
  const toast = read('src/component/toast/js/_toast.js');
  assert.match(toast, /if \(closeLabel === undefined\) keepWord\(closeButton, \{ words: TOAST_TEXT, key: 'close'/u);
  assert.match(read('src/core/js/notify.js'), /keepWord\(area, \{words: NOTIFY_TEXT, key: 'region'/u);
  const modal = read('src/component/modal/js/_modal.js');
  assert.match(modal, /if \(params\.title\) title\.textContent = params\.title;\s+else this\.say\(title, 'title'\);/u);
  assert.match(modal, /this\.say\(closeButton, 'close', 'aria-label'\);/u);
  assert.match(modal, /this\.openedFrom = this\.lastActive;\s+sayAgain\(this\.template\);/u);
  for (const [path, key] of [['fab/js/_fab.js', 'top'], ['spinner/js/_spinner.js', 'label'], ['quantity/js/_quantity.js', ''], ['file-upload/js/_file_upload.js', '']]) {
    const source = read(`src/component/${path}`);
    assert.match(source, /keepWord\(/u, path);
    if (key) assert.match(source, new RegExp(`key: '${key}'`, 'u'), path);
    assert.doesNotMatch(source, /= pageText\([A-Z_]+, '[a-zA-Z]+', (?:document\.documentElement|props\?\.root)/u, path);
  }
});
