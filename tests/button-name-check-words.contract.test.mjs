// component.buttons 1.25.2: an sf-button with an icon and no label is told it
// needs aria-label (C211), but not while the page language's words are on their
// way: sf-tabs' «Ещё» on an Arabic page (View probe property-view-rtl-phone)
// was drawn without its word for that moment and named in the console, once and
// for good. The browser side: tests/browser/tabs-more-label.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {checkButton, BUTTON_ICON_ONLY} from '../src/component/buttons/js/button-checks.js';
import {pageWord} from '../src/core/js/page-language.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const store = globalThis.__sfPageLanguage;

// What the check reads of a button: its class, its name and whether it holds
// words beside the glyph.
const button = (words = '') => {
  const one = {
    localName: 'button', id: '', isConnected: true, words, label: null, childNodes: [],
    classList: Object.assign(['sf-button', 'sf-button--ghost'], {contains: (name) => ['sf-button', 'sf-button--ghost'].includes(name)}),
    getAttribute: (name) => (name === 'aria-label' ? one.label : null),
    hasAttribute: () => false,
    querySelector: () => null,
    matches: (selector) => selector === BUTTON_ICON_ONLY && !one.words,
    get textContent() { return `${one.words}expand_more`; },
  };
  return one;
};

const watch = (t, languageWait) => {
  const said = [];
  t.mock.method(console, 'warn', (message) => { said.push(message); });
  t.mock.timers.enable({apis: ['setTimeout']});
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  if (languageWait !== undefined) globalThis.SF_BOOT_CONFIG = {languageWait};
  t.after(() => { store.waiting.clear(); store.packs.pending.clear(); store.packs.request = null; delete globalThis.SF_BOOT_CONFIG; });
  return {said: () => said.filter((message) => /needs aria-label/u.test(message)), pass: (ms) => { for (let left = ms; left > 0; left -= 50) { now += 50; t.mock.timers.tick(50); } }};
};
// The real wait: an element asks for its word while core fetches the Arabic file.
const ask = () => pageWord({en: {more: 'More'}}, 'more', {tagName: 'SF-TABS', closest: () => ({getAttribute: () => 'ar'})}, {wait: true});
const fetching = () => { store.packs.request = () => {}; store.packs.pending.set('ar', new Promise(() => {})); };

test('the Arabic word is there: the empty label is the wait, not a missing translation', (t) => {
  watch(t);
  assert.ok(JSON.parse(read('src/smart/tabs/lang/ar.json')).runtime.more);
  store.packs.request = () => {};
  assert.equal(ask(), 'More', 'nothing on its way: the fallback is said, never nothing');
  fetching();
  assert.equal(ask(), '');
});

test('a button whose word is on its way is not told it has no name, nor when the word came', (t) => {
  const {said, pass} = watch(t);
  fetching();
  assert.equal(ask(), '');
  const more = button();
  checkButton(more, 'sf-button');
  pass(300);
  assert.deepEqual(said(), []);
  more.words = 'المزيد';
  pass(2000);
  assert.deepEqual(said(), []);
});

test('a button that stays without a name is told so after the wait, once', (t) => {
  const {said, pass} = watch(t);
  fetching();
  ask();
  const nameless = button();
  checkButton(nameless, 'sf-button');
  pass(2000);
  assert.equal(said().length, 1);
  checkButton(nameless, 'sf-button');
  pass(2000);
  assert.equal(said().length, 1);
});

test('with no word on its way it is told at once, and where a page never waits', (t) => {
  const {said, pass} = watch(t, 0);
  checkButton(button(), 'sf-button');
  assert.equal(said().length, 1);
  fetching();
  ask();
  checkButton(button(), 'sf-button');
  pass(200);
  assert.equal(said().length, 2);
});

test('a button taken out of the page meanwhile is let go', (t) => {
  const {said, pass} = watch(t);
  fetching();
  ask();
  const gone = button();
  checkButton(gone, 'sf-button');
  gone.isConnected = false;
  pass(2000);
  assert.deepEqual(said(), []);
});
