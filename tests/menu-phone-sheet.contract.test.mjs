import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// sf-menu-context on a phone (owner decision q-13415b28ec, 2026-12-26): a plain
// button's menu is the bottom sheet, and in a sheet the head of a long level
// stays. The element's own methods, taken from its source, run here on stand-in
// menus; the look is measured by tests/browser/menu-phone-sheet.browser.mjs.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const source = read('src/smart/menu-context/index.js');
const sheet = read('src/component/context-menu/scss/_css__context_menu.scss');
const method = (name) => {
  const start = source.indexOf(`\n  ${name}(`);
  assert.ok(start > 0, name);
  return source.slice(start, source.indexOf('\n  }\n', start) + 4);
};
const beside = () => {
  const [, list] = /\nconst BESIDE_ON_PHONE = (\[[\s\S]*?\])\.join\(", "\);/u.exec(source) ?? [];
  assert.ok(list, 'the menus that stay beside their control are one list');
  return new Function(`return ${list}`)();
};

function menu(given = {}) {
  const {opensFromButton} = new Function('BESIDE_ON_PHONE', `return {${method('opensFromButton')}};`)(beside().join(', '));
  return {menuRole: 'menu', tabs: [], entries: [{id: 'open', text: 'Open'}], search: null, asked: [],
    matches(selector) { this.asked.push(selector); return Boolean(given.owned); }, opensFromButton, ...given};
}

test('a plain button\'s menu is a sheet on a phone, its search and empty first answer too', () => {
  assert.equal(menu().opensFromButton({width: 'content'}), true);
  assert.equal(menu().opensFromButton({width: ''}), true);
  assert.equal(menu().opensFromButton(), true);
  assert.equal(menu({entries: [], search: {remote: true}}).opensFromButton(), true);
});

test('what is not a plain button\'s menu keeps its place', () => {
  assert.equal(menu().opensFromButton({parentMenu: {}}), false, 'a submenu');
  assert.equal(menu().opensFromButton({point: {under: null}}), false, 'a bare point');
  for (const width of ['list', 'panel', 'trigger', '16rem']) assert.equal(menu().opensFromButton({width}), false, width);
  assert.equal(menu({menuRole: 'dialog'}).opensFromButton(), false, 'a dialog');
  assert.equal(menu({tabs: [{id: 'a'}]}).opensFromButton(), false, 'a panel with tabs');
  assert.equal(menu({entries: []}).opensFromButton(), false, 'markup instead of entries');
  const owned = menu({owned: true});
  assert.equal(owned.opensFromButton(), false, 'a component\'s own menu');
  assert.deepEqual(owned.asked, [beside().join(', ')]);
});

test('every menu a component keeps beside its control is named as its component draws it', () => {
  const drawn = {
    '[data-sf-menu-shared]': ['src/core/js/menu-open.js', "const SHARED = 'data-sf-menu-shared';"],
    '[data-sf-menu-owned]': ['src/core/js/overflow-row.js', "menu.setAttribute('data-sf-menu-owned', '');"],
    '.sf-language-parts > *': ['src/smart/language/index.js', ':scope > .sf-language-parts > ${tagSelector('],
    '.sf-settings-parts > *': ['src/smart/settings/index.js', ':scope > .sf-settings-parts > ${tagSelector('],
    '.sf-image-field-parts > *': ['src/smart/input-image/index.js', '.sf-image-field-parts > ${tagSelector('],
    '[data-sf-breadcrumbs-generated]': ['src/component/breadcrumbs/js/breadcrumbs.js', "menu.dataset.sfBreadcrumbsGenerated = 'menu';"],
    '.sf-profile-picker-actions-menu': ['src/smart/profile-picker/index.js', "menu.className = 'sf-profile-picker-actions-menu';"],
    '.sf-list-attention-menu': ['src/smart/list-attention/js/templates/default.js', 'class="sf-list-attention-menu"'],
  };
  assert.deepEqual(beside().sort(), Object.keys(drawn).sort());
  for (const [name, [path, text]] of Object.entries(drawn)) assert.ok(read(path).includes(text), `${name} in ${path}`);
  // Two components mark their own menu as they open it.
  assert.match(read('src/smart/breadcrumbs/index.js'), /setAttribute\('data-sf-menu-owned', ''\);[\s\S]*?menu\.toggleFor\(/);
  assert.match(read('src/smart/pagination/index.js'), /setAttribute\("data-sf-menu-owned", ""\);[\s\S]*?menu\.toggleFor\(/);
});

test('the sheet is the one there is, followed when the window turns into a phone and back', () => {
  assert.match(source, /const sheets = FORM_KINDS\.has\(kind\) \|\| Boolean\(found\) \|\| \(this\.drill && !parentMenu\)\n\s*\|\| this\.opensFromButton\(\{parentMenu, point, width\}\);\n\s*const sheet = sheets && onPhone\(\);/);
  assert.match(source, /if \(sheets\) \{\n\s*owned\.onResize = /);
  assert.equal(source.match(/setAttribute\("data-sf-sheet"/gu).length, 1);
});

test('a sheet\'s level keeps its head on top, painted, and only a sheet\'s', () => {
  const head = String.raw`\.sf-context-menu\[data-sf-sheet\] \.sf-context-menu-content:not\(\.sf-context-menu-content--search\) > \.sf-context-menu-drill-head \{`;
  assert.match(sheet, new RegExp(String.raw`${head}\s*position: sticky;\s*inset-block-start: calc\(-1 \* var\(--sf-context-menu-content--padding-top, 0px\)\);\s*z-index: 1;`));
  assert.match(sheet, new RegExp(String.raw`${head}\s*background-color: var\(--sf-context-menu-content--background-color\);`));
  assert.match(sheet, /:has\(> \.sf-context-menu-drill-head\) \{\s*scroll-padding-block-start: /);
  for (const [, selector] of sheet.matchAll(/([^{}]*drill-head[^{}]*)\{[^{}]*position: sticky/gu)) assert.match(selector, /\[data-sf-sheet\]/);
});

// A list of 44 px rows under a 40 px head, seen through 200 px from y 100.
function level({sheet, scrollTop}) {
  const own = new Function(`return {${['showLevelRow', 'stayingHead', 'showRow', 'focusRow'].map(method).join(',')}};`)();
  const head = {getBoundingClientRect: () => ({height: 40}), contains: (node) => node === back};
  const area = {scrollTop, getBoundingClientRect: () => ({top: 100, bottom: 300}), querySelector: () => head, closest: () => (sheet ? {} : null)};
  const focused = [];
  const row = {dataset: {sfEntry: '2/3'}, focus: (options) => focused.push(options),
    getBoundingClientRect: () => ({top: 100 + 40 + 3 * 44 - area.scrollTop, bottom: 100 + 40 + 4 * 44 - area.scrollTop})};
  const back = {focus: (options) => focused.push(options)};
  const menu = {...own, syncMenuItems() {}, scrollArea: () => area, menuItems: () => [row], availableMenuItems: () => [row]};
  return {area, row, back, focused, menu, run: (options) => menu.showLevelRow('2/3', options)};
}

test('a row come back to stands under the head that stays, and is focused without a page scroll', () => {
  const stays = level({sheet: true, scrollTop: 0});
  stays.run({top: 160});
  assert.equal(stays.row.getBoundingClientRect().top, 140, 'right under the head');
  assert.deepEqual(stays.focused, [{preventScroll: true}]);
  const scrolls = level({sheet: false, scrollTop: 0});
  scrolls.run({top: 160});
  assert.equal(scrolls.area.scrollTop, 160, 'an anchored menu is as it was');
  const clear = level({sheet: true, scrollTop: 0});
  clear.run({top: 100});
  assert.equal(clear.area.scrollTop, 100, 'a row in view moves nothing');
});

// Firefox scrolls to no row that shows in part: one half under the head that
// stays was left there (GB42).
test('a row the keys go to is brought out from under the head that stays', () => {
  const under = level({sheet: true, scrollTop: 160});
  under.menu.focusRow(under.row);
  assert.equal(under.row.getBoundingClientRect().top, 140, 'right under the head');
  assert.deepEqual(under.focused, [{preventScroll: true}]);
  const below = level({sheet: true, scrollTop: 0});
  below.row.getBoundingClientRect = () => ({top: 290 - below.area.scrollTop, bottom: 334 - below.area.scrollTop});
  below.menu.focusRow(below.row);
  assert.equal(below.area.scrollTop, 34, 'and from under the lower edge');
  const anchored = level({sheet: false, scrollTop: 160});
  anchored.menu.focusRow(anchored.row);
  assert.deepEqual([anchored.area.scrollTop, anchored.focused], [160, [undefined]], 'an anchored menu leaves it to the browser');
  const back = level({sheet: true, scrollTop: 160});
  back.menu.focusRow(back.back);
  assert.deepEqual([back.area.scrollTop, back.focused], [160, [undefined]], 'so does the way back in the head itself');
  assert.match(method('handleMenuKeyDown'), /this\.focusRow\(items\[next\]\);/u);
  assert.match(method('typeahead'), /this\.focusRow\(found\);/u);
});
