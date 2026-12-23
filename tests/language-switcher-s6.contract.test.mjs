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
  assert.equal(menu.version, '1.29.3');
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
  assert.equal(manifest.version, '1.10.5'); // 1.10.5: the arrows move the way they point under rtl // 1.10.4: a script in the code decides the direction // 1.10.3: a press before sf-menu-context is defined
  assert.equal(generated.version, '1.10.5');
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

// Acceptance returns of variant 2 (ui-control
// control/evidence/2026-12-08-language-v2-accept): R3 a «$» in the page's
// address, R2 Space on a link row.
test('R3 (1.10.1): a «$» in the path, the query and the hash is written as it is', () => {
  const hrefs = (pathname, search = '', hash = '', pattern = '/{slug}/{path}') => normalizeLanguages('', [], pattern, {published: 'en ru', registry, location: at(pathname, search, hash)}).map((one) => one.href);
  // Each of these is a replacement pattern of String.replace when the value is given as text.
  for (const special of ['$$', '$&', '$`', "$'", '$1', '$<path>', '$']) {
    assert.deepEqual(hrefs(`/ru/cost-${special}-plan/`), [`/en/cost-${special}-plan/`, `/ru/cost-${special}-plan/`], `path ${special}`);
    assert.deepEqual(hrefs('/ru/a/', `?price=${special}&x=1`, `#sum-${special}`), [`/en/a/?price=${special}&x=1#sum-${special}`, `/ru/a/?price=${special}&x=1#sum-${special}`], `query and hash ${special}`);
    assert.deepEqual(hrefs(`/ru/${special}/`, `?${special}`, `#${special}`), [`/en/${special}/?${special}#${special}`, `/ru/${special}/?${special}#${special}`], `all three ${special}`);
  }
  // The desk's cases, word for word.
  assert.equal(hrefs('/ru/cost-$$-plan/')[0], '/en/cost-$$-plan/');
  assert.equal(hrefs('/ru/a$&b/')[0], '/en/a$&b/');
  assert.equal(hrefs('/ru/a$`b/')[0], '/en/a$`b/');
  // One pass: a value that holds a word is not read again, and every word of
  // the pattern is put in, as often as it is written.
  assert.equal(hrefs('/ru/{slug}/{code}/{path}/')[0], '/en/{slug}/{code}/{path}/');
  assert.deepEqual(hrefs('/ru/a$$/', '', '', 'https://x.example/{slug}/{path}|{code}|{lang}|{path}'), ['https://x.example/en/a$$/|en|en|a$$/', 'https://x.example/ru/a$$/|ru|ru|a$$/']);
  // home is a pattern too: a code's own text is written as it is.
  const items = normalizeLanguages('', [{code: 'ru'}, {code: 'en', missing: true}], '/{code}/{path}', {home: '/{slug}/home/', location: at('/ru/a$&b/')});
  assert.deepEqual(items.map((one) => one.href), ['/ru/a$&b/', '/en/home/']);
  const source = read('src/smart/language/js/languages.js');
  const body = source.slice(source.indexOf('function addressOf('), source.indexOf('\n}\n', source.indexOf('function addressOf(')));
  assert.match(body, /\.replace\(\/\\\{\(code\|lang\|slug\|path\)\\\}\/gu, \(word, name\) => words\[name\]\)/u);
  assert.equal(body.match(/\.replace\(/gu).length, 1, 'one pass, by a function');
});

test('R2 (sf-menu-context 1.29.1): Space presses a link row as Enter does, and only a link row', () => {
  const source = read('src/smart/menu-context/index.js');
  assert.match(source, /this\.addEventListener\("keydown", this\.handleLinkRowKeyDown\);/u);
  const from = source.indexOf('  handleLinkRowKeyDown(event) {');
  assert.ok(from > 0, 'the menu has a handler for the keys of a link row');
  const text = source.slice(from, source.indexOf('\n  }\n', from) + 4);
  // The handler itself, run against a row that records its presses.
  const handler = new Function(`return ({${text}}).handleLinkRowKeyDown;`)();
  const run = ({key = ' ', link = true, inside = true, ...rest} = {}) => {
    const row = {clicks: 0, click() { this.clicks += 1; }, matches: (selector) => link && selector === 'a.sf-context-menu-item[href]'};
    const event = {key, target: row, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...rest};
    handler.call({contains: (node) => inside && node === row}, event);
    return {clicks: row.clicks, taken: event.defaultPrevented};
  };
  assert.deepEqual(run(), {clicks: 1, taken: true}, 'Space on a link row is its press, and the page does not scroll');
  assert.deepEqual(run({repeat: true}), {clicks: 0, taken: true}, 'a held key presses once');
  assert.deepEqual(run({link: false}), {clicks: 0, taken: false}, 'a button row keeps the platform\'s Space');
  assert.deepEqual(run({inside: false}), {clicks: 0, taken: false}, 'a link outside the menu is not the menu\'s');
  assert.deepEqual(run({key: 'Enter'}), {clicks: 0, taken: false}, 'Enter is the anchor\'s own');
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) assert.deepEqual(run({[modifier]: true}), {clicks: 0, taken: false}, modifier);
  assert.deepEqual(run({defaultPrevented: true}).clicks, 0, 'a key someone took is left alone');
  // The manifest said so all along: Space selects.
  assert.equal(menu.accessibility?.keys?.Space ?? menu.a11y?.keys?.Space ?? JSON.stringify(menu).match(/"Space":\s*"select"/u)?.[0] ? true : false, true);
  // sf-language hears that press as a plain one: the row's click, noted before the menu says select.
  assert.match(index, /this\.addEventListener\('click', \(event\) => this\.onRowPress\(event\), true\);/u);
});

// Acceptance return of 2026-12-08 (sf-language 1.10.3, ui-control
// control/evidence/2026-12-08-gb28-larena-block-r1-accept): the trigger
// pressed before sf-menu-context is defined, the page's address moved since
// the rows were drawn. toggleMenu() and the Smart base's whenRendered() are
// run here, lifted from their sources, over an element small enough to read;
// the definition comes when the test says so.
function lateMenu({moved = true} = {}) {
  const from = index.indexOf('  toggleMenu() {');
  assert.ok(from > 0, 'toggleMenu is where the test reads it');
  const toggleMenu = new Function('customElements', 'onPhone', `return ({${index.slice(from, index.indexOf('\n  }\n', from) + 4)}}).toggleMenu;`);
  const base = read('src/core/js/smart-base.js');
  const start = base.indexOf('  whenRendered(callback = null, options = {}) {');
  assert.ok(start > 0, 'whenRendered is where the test reads it');
  const whenRendered = new Function('callback = null', 'options = {}', base.slice(base.indexOf('{', base.indexOf(')', start)) + 1, base.indexOf('\n  }\n', start)));
  let define = null;
  const defined = new Promise((done) => { define = done; });
  const listeners = new Set();
  const log = [];
  const menu = {isOpen: false, toggleFor: async () => { menu.isOpen = !menu.isOpen; log.push(menu.isOpen ? 'open' : 'close'); return {outcome: 'applied', value: menu.isOpen}; }};
  const element = {
    look: 'menu',
    disabled: false,
    menu,
    triggerButton: {querySelector: () => null},
    pageAddress: moved ? '/ru/#moved' : '/ru/',
    _drawnFor: '/ru/',
    _query: '',
    isRendered: true,
    updates: 0,
    requestComponentUpdate: () => { element.updates += 1; },
    createRenderDetail: (detail = {}) => ({component: element, ...detail}),
    runRenderedCallback: (callback, detail, event) => (typeof callback === 'function' ? callback.call(element, detail, event) : undefined),
    addEventListener: (type, listener) => { if (type === 'sf-after-render') listeners.add(listener); },
    removeEventListener: (type, listener) => { listeners.delete(listener); },
    whenRendered,
    revealChosen: () => {},
    followChosen: () => {},
    // The element's own render, as emitComponentEvent('after-render') says it.
    render: () => {
      element._drawnFor = element.pageAddress;
      const event = {type: 'sf-after-render', target: element, detail: {component: element, changedAttributes: []}};
      for (const listener of [...listeners]) listener.call(element, event);
    },
  };
  element.toggleMenu = toggleMenu({whenDefined: (name) => { log.push(`whenDefined ${name}`); return defined; }}, () => false);
  return {element, menu, log, define, waiting: () => listeners.size};
}
const settle = async (count = 8) => { for (let at = 0; at < count; at += 1) await Promise.resolve(); };

test('a press before sf-menu-context is defined opens the menu on that press, the address moved', async () => {
  const {element, menu, log, define, waiting} = lateMenu();
  element.toggleMenu();
  assert.equal(element.updates, 1, 'the rows are asked to be drawn again');
  assert.equal(waiting(), 1, 'and the wait for that drawing is taken with it, before the menu\'s code has come');
  // The update is drawn while the menu's code is still on its way.
  element.render();
  await settle();
  assert.deepEqual(log, ['whenDefined sf-menu-context']);
  assert.equal(waiting(), 0, 'the wait ended on the render it was taken for');
  define();
  await settle();
  assert.deepEqual(log, ['whenDefined sf-menu-context', 'open'], 'the menu opens when its tag is defined, with no further render');
  assert.equal(menu.isOpen, true);
  // A later render of the element (a changed size) opens or closes nothing.
  element.render();
  await settle();
  assert.deepEqual(log, ['whenDefined sf-menu-context', 'open']);
  assert.equal(waiting(), 0);
});

test('the definition before the render, and a press with nothing to draw again, open the menu once too', async () => {
  // The tag is defined first, the update is drawn after: the menu waits for the rows.
  const early = lateMenu();
  early.element.toggleMenu();
  early.define();
  await settle();
  assert.deepEqual(early.log, ['whenDefined sf-menu-context'], 'not before the rows are drawn again');
  early.element.render();
  await settle();
  assert.deepEqual(early.log, ['whenDefined sf-menu-context', 'open']);
  // The address has not moved: no update, no wait, the menu opens at the definition.
  const still = lateMenu({moved: false});
  still.element.toggleMenu();
  assert.equal(still.element.updates, 0);
  assert.equal(still.waiting(), 0, 'no wait is left for a render nobody asked for');
  still.define();
  await settle();
  assert.deepEqual(still.log, ['whenDefined sf-menu-context', 'open']);
  still.element.render();
  await settle();
  assert.deepEqual(still.log, ['whenDefined sf-menu-context', 'open']);
});
