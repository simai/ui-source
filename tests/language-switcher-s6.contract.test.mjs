// sf-language 1.10.0 and sf-menu-context 1.29.0: the one SIMAI language
// switcher of localization standard §6 (ui-control
// control/localization/SIMAI-LOCALIZATION-STANDARD.md; study
// control/studies/2026-12-04-language-switcher, variant 2; owner decisions
// C142 for the trigger, C278 for the registry). published takes the list, the
// order, the names and the slugs from the registry core publishes
// (SF.locales); href reads {slug} and {path} (the rest of the page's path, its
// query and its hash); a language with an address is a link row with hreflang
// and aria-current.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import './support/russian-language-file.mjs';
import {languageRows, normalizeLanguages, pageRest, publishedLanguages, slugOf, useNames} from '../src/smart/language/js/languages.js';
import {localeList} from '../src/core/js/locales.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
useNames(JSON.parse(read('src/smart/language/data/names.json')));
const manifest = JSON.parse(read('src/smart/language/component.json'));
const generated = JSON.parse(read('src/smart/language/smart.manifest.json'));
const index = read('src/smart/language/index.js');
const menu = JSON.parse(read('src/smart/menu-context/component.json'));
const menuTemplate = read('src/smart/menu-context/js/templates/default.js');
const registry = localeList();
const at = (pathname, search = '', hash = '') => ({pathname, search, hash});

test('published: the registry gives the list, its order, its names, its slugs and its directions', () => {
  const list = normalizeLanguages('', [], '', {published: 'ar ru zh-hans en pt-BR', registry});
  assert.deepEqual(list.map((one) => one.code), ['en', 'ru', 'zh-Hans', 'pt-BR', 'ar']);
  assert.deepEqual(list.map((one) => one.label), ['English', 'Русский', '简体中文', 'Português (Brasil)', 'العربية']);
  assert.deepEqual(list.map((one) => one.slug), ['en', 'ru', 'zh-hans', 'pt-br', 'ar']);
  assert.deepEqual(list.map((one) => one.dir), ['ltr', 'ltr', 'ltr', 'ltr', 'rtl']);
  // The whole registry published: eleven, Arabic the eleventh (C278).
  const all = normalizeLanguages('', [], '', {published: registry.map((one) => one.slug).join(' '), registry});
  assert.equal(all.length, 11);
  assert.equal(all[10].code, 'ar');
});

test('published: a code the registry does not hold is left out; an alias names its language', () => {
  assert.deepEqual(publishedLanguages('en xx tlh ru', registry).map((one) => one.code), ['en', 'ru']);
  assert.deepEqual(publishedLanguages('zh-CN pt-br', registry).map((one) => one.code), ['zh-Hans', 'pt-BR']);
  assert.equal(publishedLanguages('', registry), null);
  // A core that publishes no registry: the codes as written, as languages is.
  assert.deepEqual(publishedLanguages('ru en', null), ['ru', 'en']);
  assert.deepEqual(normalizeLanguages('', [], '', {published: 'ru en', registry: null}).map((one) => one.code), ['ru', 'en']);
});

test('published takes the place of languages; items take the place of both', () => {
  assert.deepEqual(normalizeLanguages('de fr', [], '', {published: 'ru en', registry}).map((one) => one.code), ['en', 'ru']);
  assert.deepEqual(normalizeLanguages('de fr', [{code: 'it'}, {code: 'ja'}], '', {published: 'ru en', registry}).map((one) => one.code), ['it', 'ja']);
});

test('§6: the language segment is swapped, the rest of the path, the query and the hash are kept', () => {
  const list = normalizeLanguages('', [], '/{slug}/{path}', {published: 'en ru zh-Hans ar', registry, location: at('/ru/framework/button/', '?tab=api', '#props')});
  assert.deepEqual(list.map((one) => one.href), [
    '/en/framework/button/?tab=api#props',
    '/ru/framework/button/?tab=api#props',
    '/zh-hans/framework/button/?tab=api#props',
    '/ar/framework/button/?tab=api#props',
  ]);
  // The locale's own main page, and a page under a slug that is not its code.
  assert.equal(normalizeLanguages('', [], '/{slug}/{path}', {published: 'en ru', registry, location: at('/ru/')})[0].href, '/en/');
  assert.equal(normalizeLanguages('', [], '/{slug}/{path}', {published: 'en zh-Hans', registry, location: at('/zh-hans/a/b')})[0].href, '/en/a/b');
});

test('{path} keeps nothing where the page is under no language; {code} and {slug} differ for a variant', () => {
  assert.deepEqual(pageRest('/{slug}/{path}', at('/about/team/', '?x=1', '#y'), ['en', 'ru']), {path: '', search: '', hash: ''});
  assert.deepEqual(pageRest('/{slug}/{path}', at('/ru/a/', '?x=1', '#y'), ['en', 'ru']), {path: 'a/', search: '?x=1', hash: '#y'});
  assert.deepEqual(pageRest('/docs/{slug}/{path}', at('/docs/EN/a'), ['en']), {path: 'a', search: '', hash: ''});
  assert.deepEqual(pageRest('https://ui.simai.io/{slug}/{path}', at('/ru/a'), ['ru']), {path: 'a', search: '', hash: ''});
  assert.deepEqual(pageRest('/{code}/', at('/ru/a'), ['ru']), {path: '', search: '', hash: ''});
  assert.deepEqual(pageRest('/{slug}/{path}', null, ['ru']), {path: '', search: '', hash: ''});
  const list = normalizeLanguages('pt-BR ru', [], '/{slug}/{path}', {registry, location: at('/about/')});
  assert.deepEqual(list.map((one) => one.href), ['/pt-br/', '/ru/']);
  assert.equal(normalizeLanguages('pt-BR ru', [], '/{code}/')[0].href, '/pt-BR/');
  assert.equal(slugOf('zh-Hans', registry), 'zh-hans');
  assert.equal(slugOf('tlh', registry), 'tlh');
});

test('a missing language goes to home, which reads {slug}; an item keeps its own href', () => {
  const list = normalizeLanguages('', [], '/{slug}/{path}', {published: 'en ru pt-BR', missing: 'pt-BR', home: '/{slug}/', registry, location: at('/ru/a/', '', '#b')});
  assert.deepEqual(list.map((one) => [one.href, one.missing]), [['/en/a/#b', false], ['/ru/a/#b', false], ['/pt-br/', true]]);
  const items = normalizeLanguages('', [{code: 'ru', href: '/ru/x/'}, {code: 'en'}], '/{slug}/{path}', {registry, location: at('/ru/a/')});
  assert.deepEqual(items.map((one) => one.href), ['/ru/x/', '/en/a/']);
});

test('link rows: a language with an address carries href and hreflang; without one it stays a radio row', () => {
  const list = normalizeLanguages('', [], '/{slug}/{path}', {published: 'en ru zh-Hans ar', registry, location: at('/ru/a/')});
  const rows = languageRows(list, list[1], {page: 'ru', links: true});
  assert.deepEqual(rows.map((row) => [row.id, row.href, row.hreflang, row.lang, row.checked]), [
    ['en', '/en/a/', 'en', 'en', false],
    ['ru', '/ru/a/', 'ru', 'ru', true],
    ['zh-Hans', '/zh-hans/a/', 'zh-Hans', 'zh-Hans', false],
    ['ar', '/ar/a/', 'ar', 'ar', false],
  ]);
  // An app menu's rows (menuEntry) are the app's to apply: no links unless asked.
  assert.ok(languageRows(list, list[1], {page: 'ru'}).every((row) => row.href === undefined && row.hreflang === undefined));
  const plain = languageRows(normalizeLanguages('ru en', []), null, {page: 'ru', links: true});
  assert.ok(plain.every((row) => row.href === undefined && row.kind === 'radio'));
});

test('sf-menu-context 1.29.0: a link row is a menuitem with hreflang, aria-current on the current one', () => {
  assert.equal(menu.version, '1.29.0');
  assert.equal(menu.settings.entries.of.hreflang.type, 'string');
  const from = menuTemplate.indexOf('if (entry.href && !submenu && !entry.disabled) {');
  const link = menuTemplate.slice(from, menuTemplate.indexOf('return html`<button', from));
  assert.match(link, /<a class=\$\{classes\} href=\$\{entry\.href\} role="menuitem"/u);
  assert.match(link, /hreflang=\$\{entry\.hreflang \?\? nothing\}/u);
  assert.match(link, /aria-current=\$\{here \? "page" : nothing\}/u);
  assert.match(link, /const here = Boolean\(entry\.current\) \|\| chosen;/u);
  assert.doesNotMatch(link, /aria-checked/u);
});

test('sf-language 1.10.0: the setting, the registry on the shared global, and what a pressed link does', () => {
  assert.equal(manifest.version, '1.10.0');
  assert.equal(generated.version, '1.10.0');
  assert.equal(manifest.settings.published.type, 'string');
  assert.equal(generated.inputs.properties.published.default, '');
  assert.match(manifest.settings.href.summary, /\{slug\}.*\{path\}/u);
  // The registry is core's, read from the shared global: no copy in the bundle.
  assert.match(index, /registry: globalThis\.SF\?\.locales\?\.list\?\.\(\) \?\? null/u);
  assert.doesNotMatch(index, /language-registry/u);
  // The trigger is C142's: nothing of it moved.
  assert.match(read('src/smart/language/js/templates/default.js'), /icon-start="translate"\s+icon-end="expand_more"/u);
  // A plain press: the same cancellable change, and the element goes itself
  // (the rows are drawn again before the browser would follow the anchor).
  assert.match(index, /press\.event\.preventDefault\(\);\n\s*this\.choose\(id, 'press'\);/u);
  // Opened aside, the press is the anchor's alone: the menu does not hear it.
  assert.match(index, /if \(event\.button !== 0 \|\| event\.ctrlKey \|\| event\.metaKey \|\| event\.shiftKey \|\| event\.altKey\) \{\n\s*event\.stopPropagation\(\);\n\s*return;/u);
  assert.match(index, /languageRows\(list, current, \{page: pageLocale\(this\), query, missing: this\.sfWord\('missing'\), links: true\}\)/u);
});

test('C278: published never adds a language the registry does not hold', () => {
  const codes = registry.map((one) => one.locale);
  assert.deepEqual(codes, ['en', 'ru', 'zh-Hans', 'es', 'pt-BR', 'de', 'fr', 'it', 'ja', 'ko', 'ar']);
  const asked = [...codes, 'tr', 'pl', 'nl', 'he'].join(' ');
  assert.deepEqual(normalizeLanguages('', [], '', {published: asked, registry}).map((one) => one.code), codes);
});
