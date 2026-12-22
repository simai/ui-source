// sf-input-date 1.18.3 (Larena on pair GB38): input-name is the form name of
// the value and wins over name. The browser names a form-associated element's
// entry after the host's own name attribute, so input-name alone sent nothing
// and both sent name. The browser half is
// tests/browser/input-date-form-entry.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {formEntry} from '../src/smart/input-date/js/form-entry.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('under the host\'s own name the form gets the bare value, as before 1.18.3', () => {
  assert.deepEqual(formEntry('2026-12-15', '', 'n'), ['2026-12-15']);
  assert.deepEqual(formEntry('2026-12-15/2026-12-20', '', 'n'), ['2026-12-15/2026-12-20']);
  assert.deepEqual(formEntry('', '', 'n'), ['']);
  assert.deepEqual(formEntry('2026-12-15', 'n', 'n'), ['2026-12-15'], 'the same name twice is one name');
  assert.deepEqual(formEntry('2026-12-15', '', ''), ['2026-12-15'], 'without a name the browser leaves the element out');
});

test('input-name that is not the host\'s name is one entry of its own, alone and over name', () => {
  for (const host of ['', 'n']) {
    for (const value of ['2026-12-15', '2026-12-15/2026-12-20', '2026-12-15T10:30', '']) {
      const [entry, state, ...rest] = formEntry(value, 'at', host);
      assert.ok(entry instanceof FormData);
      assert.deepEqual([...entry], [['at', value]]);
      assert.equal(state, value, 'the state the browser keeps is the bare value');
      assert.equal(rest.length, 0);
    }
  }
});

test('a disabled field sends nothing under either name', () => {
  assert.deepEqual(formEntry(null, 'at', ''), [null]);
  assert.deepEqual(formEntry(null, '', 'n'), [null]);
});

test('the element gives its value to the form through formEntry and follows a changed name', () => {
  const source = read('src/smart/input-date/index.js');
  assert.match(source, /sfInternals\.setFormValue\(\.\.\.formEntry\(this\.sfFormValue\(\), this\.getAttribute\('input-name'\) \|\| '', this\.getAttribute\('name'\) \|\| ''\)\)/u);
  assert.match(source, /\(name === 'input-name' \|\| name === 'name'\) && oldValue !== newValue && this\._written\) this\.sfSyncForm\(\)/u);
  assert.doesNotMatch(source, /this\.setAttribute\('name'/u, 'the host\'s name attribute is the page\'s');
  const manifest = JSON.parse(read('src/smart/input-date/component.json'));
  assert.match(manifest.settings['input-name'].summary, /wins over name/u);
});
