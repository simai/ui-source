import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// SIMAI localization standard 1.0 §7 (owner-approved 2026-12-01): an
// application takes the system's language (the «System language» option)
// through the registry -- SF.locales.fromSystem(). pt-PT is offered as pt-BR
// but is not the same language; Traditional Chinese is never taken to
// Simplified; anything else is English.

const {systemLocale, matchLocale, localeList, localeRecord, locales} = await import('../src/core/js/locales.js');
const registry = JSON.parse(readFileSync(new URL('../src/core/contracts/language-registry.v1.json', import.meta.url), 'utf8'));

const take = (tag) => {
  const {locale, exact} = systemLocale(tag);
  return [locale, exact];
};

test('§7: each browser language of the standard\'s table', () => {
  const table = [
    ['en', 'en', true], ['en-US', 'en', true], ['en-GB', 'en', true],
    ['ru', 'ru', true], ['ru-RU', 'ru', true],
    ['es', 'es', true], ['es-419', 'es', true], ['es-MX', 'es', true],
    ['pt-BR', 'pt-BR', true], ['pt-br', 'pt-BR', true], ['pt_BR', 'pt-BR', true],
    ['pt-PT', 'pt-BR', false], ['pt', 'pt-BR', false],
    ['de', 'de', true], ['de-AT', 'de', true], ['fr-CA', 'fr', true], ['it-CH', 'it', true],
    ['ja', 'ja', true], ['ja-JP', 'ja', true], ['ko-KR', 'ko', true],
    ['ar', 'ar', true], ['ar-EG', 'ar', true],
    ['zh-CN', 'zh-Hans', true], ['zh-SG', 'zh-Hans', true], ['zh-Hans', 'zh-Hans', true], ['zh-Hans-CN', 'zh-Hans', true], ['ZH-cn', 'zh-Hans', true],
  ];
  for (const [tag, locale, exact] of table) assert.deepEqual(take(tag), [locale, exact], tag);
});

test('§7: Traditional Chinese is not taken to Simplified; it falls to English', () => {
  for (const tag of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant', 'zh-Hant-TW', 'zh-Hant-HK', 'zh-Hant-CN']) {
    assert.equal(matchLocale(tag), null, tag);
    assert.deepEqual(systemLocale(tag), {locale: 'en', exact: false, source: null}, tag);
  }
});

test('§7, C278: a language the registry does not hold is English', () => {
  for (const tag of ['uk', 'uk-UA', 'kk-KZ', 'be', 'pl', 'tr', 'nl-NL', 'he', '', 'x', '123', null, undefined]) {
    if (tag === undefined) continue;
    assert.deepEqual(systemLocale(tag), {locale: 'en', exact: false, source: null}, String(tag));
  }
  assert.deepEqual(systemLocale([]), {locale: 'en', exact: false, source: null});
});

test('§7: the first browser language the registry answers wins, in the person\'s order', () => {
  assert.deepEqual(systemLocale(['zh-TW', 'ja-JP', 'en']), {locale: 'ja', exact: true, source: 'ja-JP'});
  assert.deepEqual(systemLocale(['uk-UA', 'ru-RU', 'en-US']), {locale: 'ru', exact: true, source: 'ru-RU'});
  assert.deepEqual(systemLocale(['pt-PT', 'en']), {locale: 'pt-BR', exact: false, source: 'pt-PT'});
  assert.deepEqual(systemLocale(['fr-FR', 'zh-CN']), {locale: 'fr', exact: true, source: 'fr-FR'});
});

test('§7: with no list it reads navigator.languages, else navigator.language', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {languages: ['de-CH', 'en'], language: 'de-CH'}});
    assert.deepEqual(locales.fromSystem(), {locale: 'de', exact: true, source: 'de-CH'});
    Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {languages: [], language: 'ko-KR'}});
    assert.deepEqual(locales.fromSystem(), {locale: 'ko', exact: true, source: 'ko-KR'});
    Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {}});
    assert.deepEqual(locales.fromSystem(), {locale: 'en', exact: false, source: null});
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
    else delete globalThis.navigator;
  }
});

test('§3: list() is the registry in switcher order and get() finds a locale, slug or alias', () => {
  assert.deepEqual(localeList().map((one) => one.locale), ['en', 'ru', 'zh-Hans', 'es', 'pt-BR', 'de', 'fr', 'it', 'ja', 'ko', 'ar']);
  assert.deepEqual(locales.list(), localeList());
  assert.ok(Object.isFrozen(locales.list()[0]), 'a caller cannot change the registry');
  for (const code of ['zh-Hans', 'zh-hans', 'ZH-CN', 'zh_SG', 'zh']) assert.equal(localeRecord(code)?.locale, 'zh-Hans', code);
  assert.equal(locales.get('pt').locale, 'pt-BR');
  assert.equal(locales.get('ar').direction, 'rtl');
  assert.equal(locales.get('uk'), null);
  assert.equal(locales.get(''), null);
  assert.deepEqual(localeList(registry), localeList());
});

test('the answer is read from the registry, nothing else', () => {
  const mini = {languages: [{locale: 'en', slug: 'en', order: 1, aliases: []}, {locale: 'pt-PT', slug: 'pt-pt', order: 2, aliases: []}]};
  assert.deepEqual(systemLocale('pt-BR', mini), {locale: 'pt-PT', exact: false, source: 'pt-BR'});
  assert.deepEqual(systemLocale('de', mini), {locale: 'en', exact: false, source: null});
});
