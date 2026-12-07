import assert from 'node:assert/strict';
import test from 'node:test';

// SIMAI localization standard 1.0 §8 (owner-approved 2026-12-01): a missing
// word is looked up in the requested language, the same language without its
// region, English, then Russian. Until 2026-12-04 the Framework's chain
// stopped at English, so a word a product registered only in Russian was
// shown as its key on any other page.

const {language, localeText, pageWord} = await import('../src/core/js/page-language.js');

const node = (lang, tag = 'SF-X') => ({closest: () => ({getAttribute: () => lang}), tagName: tag});

const quiet = async (fn) => {
  const saved = console.warn;
  const warnings = [];
  console.warn = (text) => warnings.push(String(text));
  globalThis.__sfMissingWords = new Map();
  globalThis.__sfWordWarnings = new Set();
  try {
    await fn(warnings);
  } finally {
    console.warn = saved;
    language.forget();
  }
};

test('§8: requested, then without region, then en, then ru', () => quiet(() => {
  const dictionary = {
    'it-ch': {a: 'svizzero'},
    it: {a: 'italiano', b: 'solo it'},
    en: {a: 'english', b: 'only en', c: 'only en'},
    ru: {a: 'русский', b: 'только ru', c: 'только ru', d: 'только ru'},
  };
  assert.equal(localeText(dictionary, 'a', 'it-CH', 'sf-x'), 'svizzero');
  assert.equal(localeText(dictionary, 'b', 'it-CH', 'sf-x'), 'solo it');
  assert.equal(localeText(dictionary, 'c', 'it-CH', 'sf-x'), 'only en');
  assert.equal(localeText(dictionary, 'd', 'it-CH', 'sf-x'), 'только ru', 'Russian is the last step');
  assert.equal(localeText(dictionary, 'e', 'it-CH', 'sf-x'), 'e', 'the key only when no language has the word');
  assert.equal(localeText(dictionary, 'd', 'en', 'sf-x'), 'только ru', 'an English page falls back to Russian too');
}));

test('§8: a word registered only in Russian is said on a page in another language, and the gap is reported', () => quiet((warnings) => {
  // Core is here (its pack requester): before core a gap is a moment, not reported.
  const packs = globalThis.__sfPageLanguage.packs;
  const request = packs.request;
  packs.request = () => {};
  packs.early = null;
  try {
    sayRussianOnly(warnings);
  } finally {
    packs.request = request;
  }
}));

function sayRussianOnly(warnings) {
  language.register('sf-x', 'ru', {title: 'Заголовок'});
  assert.equal(pageWord({}, 'title', node('de-AT')), 'Заголовок');
  assert.equal(pageWord({}, 'title', node('ja')), 'Заголовок');
  assert.equal(pageWord({en: {title: 'Title'}}, 'title', node('ja')), 'Title', 'English comes before Russian');
  assert.equal(pageWord({}, 'title', node('ru-RU')), 'Заголовок');
  assert.ok(!warnings.some((text) => text.includes('"ru"')), 'a Russian page is not missing a Russian word');
  assert.ok(warnings.some((text) => /"de": words missing, said in Russian/u.test(text)), warnings.join('\n'));
}

test('§8: plural forms follow the language the word was found in', () => quiet(() => {
  const dictionary = {ru: {files: {one: '{n} файл', few: '{n} файла', many: '{n} файлов', other: '{n} файла'}}};
  assert.equal(pageWord(dictionary, 'files', node('fr'), {count: 5}), '5 файлов');
  assert.equal(pageWord(dictionary, 'files', node('fr'), {count: 2}), '2 файла');
}));

test('§8: a word the author set on the component still wins (the caller\'s), and a registered word beats a shipped one per language', () => quiet(() => {
  language.register('sf-x', 'en', {label: 'Product English'});
  assert.equal(pageWord({en: {label: 'Shipped'}, ru: {label: 'Русский'}}, 'label', node('es')), 'Product English');
}));
