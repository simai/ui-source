// The two documentation contracts of the badge that wait for ui-doc and are
// listed in tests/known-docs-drift.json. They live in a file that holds
// nothing else (acceptance follow-up N1, 2026-12-08): the runner reports the
// death of a file's process only when the file had no failed test of its own,
// and a file with a listed failure always has one, so any other test standing
// behind it could be lost unseen. Here a death can only take a listed result,
// which the gate already reads as red. tests/known-docs-drift.contract.test.mjs
// holds this file to its list. The other badge contracts:
// tests/badges-owner.contract.test.mjs.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import process from 'node:process';
import test from 'node:test';
import {URL} from 'node:url';

const uiDocRoot = process.env.UI_DOC_ROOT
  ? new URL(`file://${process.env.UI_DOC_ROOT.replace(/\/$/, '')}/`)
  : null;
const readUiDoc = (path) => readFile(new URL(path, uiDocRoot), 'utf8');

// The stylesheet still draws `.sf-badge--danger` as `sf-badge--error`
// (BADGE_SCHEME_ALIASES). By D03 the one place for a former name is the guide
// of former names, and the class reference of the page names the class that
// replaced it. Both wait for ui-doc: see tests/known-docs-drift.json. They are
// two tests so that each page reports on its own: while the guide fails, the
// class reference is still read. The list pins the text of the one assertion
// that waits for ui-doc; any other failure of these tests is a new one.
test('Badge retired class alias is in the former-names guide', {
  skip: uiDocRoot === null,
}, async () => {
  const names = await readUiDoc('content/ru/guide/smart-components/names.md');
  const start = names.indexOf('#### `<sf-badge>`');
  assert.notEqual(start, -1);
  const end = names.indexOf('\n#### ', start + 1);
  const section = names.slice(start, end === -1 ? undefined : end);
  assert.match(section, /^\| `sf-badge--error` \| `sf-badge--danger` \|/m, 'former names: sf-badge--danger -> sf-badge--error');
});

test('Badge class reference names the four status classes', {
  skip: uiDocRoot === null,
}, async () => {
  const page = await readUiDoc('content/ru/components/feedback/badges.md');
  const modifiers = page.match(/^\| Модификаторы \|[^\n]*/m)?.[0] || '';
  // `error` is read last: it is the one the page lacks today, and the three
  // before it must not hide behind it.
  for (const status of ['info', 'success', 'warning', 'error']) {
    assert.ok(modifiers.includes(`\`sf-badge--${status}\``), `class reference names sf-badge--${status}`);
  }
});
