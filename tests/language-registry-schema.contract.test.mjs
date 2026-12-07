import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

import {validateWithSchema} from '../scripts/manifest-schema.mjs';

// SIMAI localization standard 1.0 §3 (owner-approved 2026-12-01), decision L4:
// the registry of languages is kept in the Framework, ships in
// distr/core/contracts beside its schema, and is checked here against both
// the schema and the standard's table. ui-control checks the same file
// against the standard (§17).

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const schema = read('src/core/contracts/language-registry.v1.schema.json');
const registry = read('src/core/contracts/language-registry.v1.json');
const said = (value) => validateWithSchema(schema, value).map(({path, message}) => `${path} ${message}`);

// The table of §3: code, address, name, direction, switcher order, translation order.
const STANDARD = [
  ['en', 'en', 'English', 'ltr', 1, 1],
  ['ru', 'ru', 'Русский', 'ltr', 2, null],
  ['zh-Hans', 'zh-hans', '简体中文', 'ltr', 3, 2],
  ['es', 'es', 'Español', 'ltr', 4, 3],
  ['pt-BR', 'pt-br', 'Português (Brasil)', 'ltr', 5, 4],
  ['de', 'de', 'Deutsch', 'ltr', 6, 6],
  ['fr', 'fr', 'Français', 'ltr', 7, 7],
  ['it', 'it', 'Italiano', 'ltr', 8, 8],
  ['ja', 'ja', '日本語', 'ltr', 9, 5],
  ['ko', 'ko', '한국어', 'ltr', 10, 9],
  ['ar', 'ar', 'العربية', 'rtl', 11, 10],
];

test('§3: the registry validates against its schema and names it', () => {
  assert.equal(registry.$schema, './language-registry.v1.schema.json');
  assert.deepEqual(said(registry), []);
});

test('§3: the registry is the standard\'s table, record for record', () => {
  assert.deepEqual(
    registry.languages.map((one) => [one.locale, one.slug, one.name, one.direction, one.order, one.priority]),
    STANDARD,
  );
  for (const one of registry.languages) {
    assert.equal(one.slug, one.locale.toLowerCase(), `${one.locale}: the slug is the locale in lower case`);
    assert.equal(one.plural, 'intl', one.locale);
  }
  const zh = registry.languages.find((one) => one.locale === 'zh-Hans');
  for (const alias of ['zh-CN', 'zh-SG']) assert.ok(zh.aliases.includes(alias), alias);
});

test('§3, C278: eleven languages, no CIS language but Russian, no enabled flag, no non-standard codes', () => {
  assert.equal(registry.languages.length, 11);
  const names = registry.languages.flatMap((one) => [one.locale, ...one.aliases]).map((code) => code.toLowerCase().split('-')[0]);
  for (const cis of ['uk', 'be', 'kk', 'ky', 'tg', 'uz', 'tk', 'hy', 'az', 'ka', 'ro', 'mo']) assert.ok(!names.includes(cis), cis);
  for (const wrong of ['cn', 'br', 'jp', 'kr', 'ua']) assert.ok(!names.includes(wrong), wrong);
  for (const one of registry.languages) assert.ok(!('enabled' in one), `${one.locale}: a product publishes a language (§4)`);
});

test('the schema refuses what the standard forbids', () => {
  const en = registry.languages[0];
  const one = (record) => said({...registry, languages: [record]});
  assert.deepEqual(one(en), []);
  assert.deepEqual(one({...en, enabled: true}), ['/languages/0/enabled is not a declared property']);
  assert.deepEqual(one({...en, locale: 'cn-ZH'}), []);  // shape only; the table test holds the codes
  assert.equal(one({...en, locale: 'zh-hans'}).length, 1, 'a script is written Hans');
  assert.equal(one({...en, slug: 'zh-Hans'}).length, 1, 'a slug is lower case');
  assert.equal(one({...en, direction: 'ttb'}).length, 1);
  assert.equal(one({...en, order: 0}).length, 1);
  assert.equal(one({...en, priority: 0}).length, 1);
  assert.equal(one({...en, pack: 'remote'}).length, 1);
  const {aliases: _drop, ...noAliases} = en;
  assert.deepEqual(one(noAliases), ['/languages/0 must have aliases']);
  assert.equal(said({...registry, schema: 'simai.languages'}).length, 1);
  assert.equal(said({...registry, schema_version: 2}).length, 1);
});
