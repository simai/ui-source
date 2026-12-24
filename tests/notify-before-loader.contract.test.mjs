// A notice said while the page opens, before SF.Loader is there (Larena,
// 2026-12-24): the toast was asked for once, of a Loader that had not come, and
// nobody asked again; the notice stood unseen until the next one. The browser
// half is tests/browser/notify-before-loader.browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new globalThis.URL('../src/core/js/notify.js', import.meta.url), 'utf8');
// The wait for the toast, on a page of its own.
const slice = source.slice(source.indexOf('function toastApi()'), source.indexOf('function region()'));
const later = (ms) => new Promise((done) => { globalThis.setTimeout(done, ms); });

function openPage() {
  const page = new globalThis.EventTarget();
  page.SF = {};
  // The page's clock runs fast: 100 ms of it are 2 here, 5 s are 100.
  const whenToast = new Function('globalThis', 'setTimeout', `${slice}\nreturn whenToast;`)(page, (run, ms) => globalThis.setTimeout(run, ms / 50));
  const asked = [];
  const toast = { create: () => ({}) };
  const comes = () => { page.SF.Toast = toast; page.dispatchEvent(new globalThis.Event('Toast:ready')); };
  const loader = (answer = true) => { page.SF.Loader = { ensurePlugin: (name) => { asked.push(name); if (answer) globalThis.setTimeout(comes, 5); return answer; } }; };
  const said = [];
  const say = (name) => whenToast().then((api) => said.push([name, api === toast]));
  return { page, asked, loader, say, said, comes };
}

test('the toast is asked for when the Loader comes, once, and the notices go in their order', async () => {
  const { asked, loader, say, said } = openPage();
  for (const name of ['one', 'two', 'three']) say(name);
  await later(10);
  assert.deepEqual(asked, []);
  loader();
  await later(40);
  assert.deepEqual(asked, ['toast']);
  assert.deepEqual(said, [['one', true], ['two', true], ['three', true]]);
});

test('a Loader that comes after the five seconds is asked when it is ready', async () => {
  const { page, asked, loader, say, said } = openPage();
  say('one');
  await later(250);
  loader();
  page.dispatchEvent(new globalThis.Event('sf-loader-ready'));
  await later(30);
  assert.deepEqual(asked, ['toast']);
  assert.deepEqual(said, [['one', true]]);
});

test('a Loader there from the start is asked at once, once for every notice waiting', async () => {
  const { page, asked, loader, say, said } = openPage();
  loader();
  say('one');
  say('two');
  assert.deepEqual(asked, ['toast']);
  await later(30);
  page.dispatchEvent(new globalThis.Event('sf-loader-ready'));
  say('three');
  await later(10);
  assert.deepEqual(asked, ['toast']);
  assert.equal(said.length, 3);
});

test('no Loader on the page: a toast script included by hand is still found', async () => {
  const { page, asked, say, said, comes } = openPage();
  say('one');
  await later(20);
  page.SF.Toast = undefined;
  comes();
  await later(10);
  assert.deepEqual(asked, []);
  assert.deepEqual(said, [['one', true]]);
});

test('Toast:ready before SF.Toast is written does not lose the notice', async () => {
  const { page, say, said, comes } = openPage();
  say('one');
  page.dispatchEvent(new globalThis.Event('Toast:ready'));
  await later(5);
  assert.deepEqual(said, []);
  comes();
  await later(10);
  assert.deepEqual(said, [['one', true]]);
});
