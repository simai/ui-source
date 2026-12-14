import assert from 'node:assert/strict';
import test from 'node:test';

// Owner decision C282: the page language's words come before the first
// drawing, with no flash of English. A Smart bundle that runs before core (a
// Docara example frame loads core last) drew its words in English for 1-8
// frames before the Russian pack came: sf-list «Loading the list», sf-tree
// «Loading…», the failure state's «Try again» (ui-control evidence
// 2026-12-14-sf-data-first-paint-accept, N1 and N2). A Smart element's word
// (sfWord) that would be said in a fallback language is said as nothing while
// the page language's words are on their way, for at most the Loader's
// languageWait; the element draws again when they come.

const {language, pageWord} = await import('../src/core/js/page-language.js');
const {elementFromManifest} = await import('../src/core/js/element-manifest.js');

const PACKS = globalThis.__sfPageLanguage.packs;
const node = (lang, tag = 'SF-X') => ({closest: () => ({getAttribute: () => lang}), tagName: tag});
const EN = {en: {'loading-text': 'Loading the list', retry: 'Try again'}};
const pack = (lang, words, extra = {}) => ({schema: 'simai.language-pack', schema_version: 1, delivery: 'framework', lang, words, ...extra});

// Each case starts before core (no pack requester), with nothing registered.
const state = async (fn) => {
  const saved = {request: PACKS.request, early: PACKS.early, config: globalThis.SF_BOOT_CONFIG, warn: console.warn};
  console.warn = () => {};
  PACKS.request = null;
  PACKS.pending.clear();
  globalThis.__sfPageLanguage.waiting?.clear();
  try {
    await fn();
  } finally {
    PACKS.request = saved.request;
    PACKS.early = saved.early;
    PACKS.pending.clear();
    globalThis.__sfPageLanguage.waiting?.clear();
    globalThis.SF_BOOT_CONFIG = saved.config;
    console.warn = saved.warn;
    language.forget();
  }
};

test('before core, a ru page waits for its words: a Smart word says nothing, not English', () => state(() => {
  assert.equal(pageWord(EN, 'loading-text', node('ru'), {component: 'sf-list', wait: true}), '');
  assert.equal(pageWord(EN, 'retry', node('ru-RU'), {component: 'sf-empty-state', wait: true}), '');
  // Without wait (a caller that keeps its words) the fallback is said, as before.
  assert.equal(pageWord(EN, 'loading-text', node('ru'), {component: 'sf-list'}), 'Loading the list');
}));

test('an English page never waits, and a page language word registered meanwhile is said', () => state(() => {
  assert.equal(pageWord(EN, 'loading-text', node('en'), {component: 'sf-list', wait: true}), 'Loading the list');
  assert.equal(pageWord(EN, 'loading-text', node('en-GB'), {component: 'sf-list', wait: true}), 'Loading the list');
  language.register('sf-list', 'ru', {'loading-text': 'Загружаю список'});
  assert.equal(pageWord(EN, 'loading-text', node('ru'), {component: 'sf-list', wait: true}), 'Загружаю список');
}));

test('the script form included before core is the words: nothing waits, a word it lacks is said in English', () => state(() => {
  const info = language.registerPack(pack('ru', {'sf-list': {'loading-text': 'Загружаю список'}}));
  info.whole = true;
  assert.equal(pageWord(EN, 'loading-text', node('ru'), {component: 'sf-list', wait: true}), 'Загружаю список');
  assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), 'Try again');
}));

test('with core, the words wait while a pack of the language is fetched, and are said once it is in', () => state(() => {
  PACKS.request = () => {};
  PACKS.pending.set('ru', new Promise(() => {}));
  assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), '');
  PACKS.pending.delete('ru');
  language.registerPack(pack('ru', {'sf-empty-state': {retry: 'Повторить'}}));
  assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), 'Повторить');
  // Core is here and nothing is on its way: a word the pack lacks is said in English (C177 (4)).
  assert.equal(pageWord(EN, 'loading-text', node('ru'), {component: 'sf-list', wait: true}), 'Loading the list');
  // A zh-CN page waits for its pack zh-hans too.
  PACKS.pending.set('zh-hans', new Promise(() => {}));
  PACKS.aliases = {...(PACKS.aliases ?? {}), 'zh-cn': 'zh-hans'};
  assert.equal(pageWord(EN, 'retry', node('zh-CN'), {component: 'sf-empty-state', wait: true}), '');
}));

test('the wait is the Loader\'s: languageWait 0 never waits; past the limit the fallback is said and the page draws again', () => state(async () => {
  globalThis.SF_BOOT_CONFIG = {languageWait: 0};
  assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), 'Try again');
  globalThis.SF_BOOT_CONFIG = {languageWait: 30};
  let drawn = 0;
  const off = language.onChange(() => { drawn += 1; });
  try {
    assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), '');
    await new Promise((resolve) => { setTimeout(resolve, 60); });
    assert.ok(drawn >= 1, 'the page is told to draw again at the limit');
    assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), 'Try again');
  } finally {
    off();
  }
  // Unset, the wait is the Loader's 800 ms: a word asked now still waits.
  globalThis.SF_BOOT_CONFIG = undefined;
  globalThis.__sfPageLanguage.waiting.clear();
  assert.equal(pageWord(EN, 'retry', node('ru'), {component: 'sf-empty-state', wait: true}), '');
}));

test('sfWord of a Smart element waits: its loading words are nothing on a ru page before core, English on an en page', () => state(() => {
  class FakeBase extends EventTarget {
    constructor() {
      super();
      this.localName = 'sf-list';
      this.tagName = 'SF-LIST';
    }
    getAttribute() { return null; }
    hasAttribute() { return false; }
    closest(selector) { return selector === '[lang]' ? {getAttribute: () => this.lang} : null; }
    requestComponentUpdate() {}
  }
  const Base = elementFromManifest({id: 'smart.list', tag: 'sf-list', version: '1.0.0', kind: 'leaf', settings: {}, actions: {}}, {
    base: FakeBase,
    lang: {en: {runtime: {'loading-text': 'Loading the list'}}},
  });
  class List extends Base {}
  const list = (lang) => Object.assign(new List(), {lang});
  assert.equal(list('ru').sfWord('loading-text'), '');
  assert.equal(list('en').sfWord('loading-text'), 'Loading the list');
  language.register('sf-list', 'ru', {'loading-text': 'Загружаю список'});
  assert.equal(list('ru').sfWord('loading-text'), 'Загружаю список');
}));
