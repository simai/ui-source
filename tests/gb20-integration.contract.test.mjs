// Group build 20 integration items (ui-control evidence 2026-11-27-group-build-20):
// I1 choice panels keep the scrollbar's room, I3 device scope before the script,
// I4 the tabs gear on the divider, I5 the Loader drops removed closed containers.
// I2 (C186 (7) clarified) is held by tests/inline-code.contract.test.mjs and
// tests/plain-group-3-c186.contract.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {PHONE_BELOW, markPageLayout} from '../src/core/js/device.js';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const slice = (source, from, to) => {
  const start = source.indexOf(from);
  assert.ok(start >= 0, `anchor not found: ${from}`);
  const end = source.indexOf(to, start + from.length);
  assert.ok(end > start, `anchor not found: ${to}`);
  return source.slice(start, end);
};

test('I1: a choice panel keeps its scrollbar room and its head ends in the checks column (DEV answer 1)', () => {
  const sheet = read('src/smart/input-choice/scss/_smart__choice.scss');
  const scroll = slice(sheet, '.sf-choice--list[data-panel] .sf-choice-scroll {', '}');
  assert.match(scroll, /scrollbar-gutter:\s*stable;/u);
  assert.match(sheet, /\.sf-choice--list\[data-panel\]\[data-sf-choice-track\] \.sf-choice-search \{\s*padding-inline-end:\s*max\(var\(--sf-choice--panel-inset\), var\(--sf-scroll-bg-width\)\);/u);
  assert.match(sheet, /:has\(> sf-dropdown > \.sf-dropdown--band, > \.sf-dropdown--band\):has\(\.sf-choice--list\[data-panel\]\[data-sf-choice-track\]\) > :is\(sf-dropdown, \.sf-dropdown--band\) \{\s*--sf-dropdown-band-end:/u);
  assert.equal(JSON.parse(read('src/smart/input-choice/component.json')).version, '1.12.3'); // GB25 FK-11: the row stays one line where it fits // GB23 F1: R51 panel avatar
});

test('I3: printed items of the other layout are hidden by the page layout word, the signal\'s own width (DEV answer 3)', () => {
  const sheet = read('src/core/scss/_sf_css__placeholder.scss');
  assert.match(sheet, /:root\[data-sf-layout="phone"\] :not\(:defined\) \[data-sf-devices~="desktop"\]:not\(\[data-sf-devices~="phone"\]\),\s*:root\[data-sf-layout="desktop"\] :not\(:defined\) \[data-sf-devices~="phone"\]:not\(\[data-sf-devices~="desktop"\]\) \{\s*display: none;/u);
  // No width rule of its own: the sheets stay on the ladder (C18, the one breakpoint).
  const block = slice(sheet, '/* Device scope before the script', '/* sf-hide-show before its script');
  assert.doesNotMatch(block.replace(/\/\*[\s\S]*?\*\//gu, ''), /@media|@container|px/u);
  // Core writes the word from PHONE_BELOW of the page and follows resize.
  const listeners = [];
  const attributes = new Map();
  const root = {clientWidth: 390, hasAttribute: (name) => attributes.has(name), getAttribute: (name) => attributes.get(name) ?? null, setAttribute: (name, value) => attributes.set(name, value)};
  const doc = {documentElement: root, defaultView: {innerWidth: 390, addEventListener: (type, listener) => listeners.push([type, listener])}};
  markPageLayout(doc);
  assert.equal(attributes.get('data-sf-layout'), 'phone');
  root.clientWidth = PHONE_BELOW;
  listeners.find(([type]) => type === 'resize')[1]();
  assert.equal(attributes.get('data-sf-layout'), 'desktop');
  markPageLayout(doc);
  assert.equal(listeners.length, 1, 'one mark per page');
  // core writes it as it boots; the module itself does not (each bundle
  // carries a copy of device.js).
  assert.match(read('src/core/js/index.js'), /import \{markPageLayout\} from '\.\/device\.js';[\s\S]*?markPageLayout\(document\);/u);
  assert.doesNotMatch(read('src/core/js/device.js'), /^if \(typeof document !== 'undefined'\) markPageLayout/mu);
  const template = read('src/smart/tabs/js/templates/default.js');
  assert.match(template, /function devicesMark\(item\) \{\s*const scope = item\.selected \? null : devicesOf\(item\);/u);
  assert.equal((template.match(/data-sf-devices=\$\{devicesMark\(item\)\}/gu) || []).length, 4, 'every tab form carries the mark');
});

test('I4: the settings gear of an underline row sits on the divider as «Ещё» does', () => {
  const sheet = read('src/component/tabs/scss/_css__tabs.scss');
  assert.match(sheet, /> \.sf-tabs-top-container--tools > \.sf-tabs-more > button,\s*:is\(\.sf-tabs--underline, :where\(\.sf-tabs:not\(\.sf-tabs--pills, \.sf-tabs--vertical\)\)\) > \.sf-tabs-top-container--tools > \.sf-tabs-settings > button \{\s*margin-block-end: calc\(/u);
  assert.equal(JSON.parse(read('src/component/tabs/passport.json')).version, '1.6.2'); // fix/sf-tabs-resize-loop // tabs-gaps (View r28): the scroll row draws no scrollbar, a written selection is kept in view // GB23 F3: C447 header bar, scroll row keeps the selected tab in view
  assert.equal(JSON.parse(read('src/smart/tabs/component.json')).version, '1.7.5'); // fix/sf-tabs-resize-loop // fix/sf-tabs-scroll-stop: a press, touch or sideways wheel stops the row's own movement // fix/sf-tabs-scroll: keys keep the selected tab whole in view, rtl edge mark // fix/smart-retired-classes: a patch, current class names only // tabs-gaps (View r28): the scroll row draws no scrollbar, a written selection is kept in view // GB23 F3: C447 header bar, scroll row keeps the selected tab in view
});

test('I5: the Loader stops watching a closed container that left the page', () => {
  const loader = read('src/core/js/loader.js');
  const source = slice(loader, 'SFLoaderPlugin.prototype.watchClosedContainer = function (container) {', "// The tag's elements stay invisible while its module is on the way");
  const observed = [];
  class MutationObserver {
    constructor(callback) { this.callback = callback; }
    observe(target) { observed.push(target); }
    disconnect() { observed.length = 0; }
  }
  const context = {MutationObserver, CLOSED_CONTAINER_ATTRIBUTES: ['hidden'], isClosedContainer: (node) => node.closed, SFLoaderPlugin: function () {}};
  context.SFLoaderPlugin.prototype = {};
  vm.runInNewContext(source, context);
  const loaderPlugin = Object.create(context.SFLoaderPlugin.prototype);
  const kept = {isConnected: true, closed: true};
  const removed = {isConnected: true, closed: true};
  loaderPlugin.watchClosedContainer(kept);
  loaderPlugin.watchClosedContainer(removed);
  assert.deepEqual(observed, [kept, removed]);
  removed.isConnected = false;
  loaderPlugin.dropClosedContainersOutOfPage();
  assert.deepEqual(observed, [kept], 'the removed container is no longer observed');
  assert.equal(loaderPlugin.closedContainers.has(removed), false);
  // The main observer asks for it when nodes leave the page.
  assert.match(loader, /if \(this\.closedContainers\?\.size && relevantChanges\.some\(\(change\) => change\.type === 'childList' && change\.removedNodes\.length\)\) \{\s*this\.dropClosedContainersOutOfPage\(\);/u);
});

test('I6: compact below 60rem holds for a fine pointer on a page in the desktop layout only (C435)', async () => {
  const {QUERIES, PAGE_DESKTOP} = await import('../scripts/generate-density.mjs');
  assert.equal(PAGE_DESKTOP, ':root[data-sf-layout="desktop"]');
  const density = read('src/core/scss/_sf_css__density.scss');
  const below = density.slice(density.indexOf(`@media ${QUERIES[1]}`));
  assert.ok(below.length > 0 && QUERIES[1] === '(not (min-width: 60rem)) and (pointer: fine)');
  // Every selector of the block below the breakpoint stands under the page's desktop word.
  const selectors = below.split('\n').filter((line) => line.includes('[data-sf-density=')).map((line) => line.trim().replace(/\s*[,{]$/u, ''));
  assert.ok(selectors.length >= 6, selectors.join(' | '));
  for (const selector of selectors) assert.ok(selector.startsWith(PAGE_DESKTOP), selector);
});
