import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const {entries} = JSON.parse(read('tests/known-docs-drift.json'));

// The number may only go down. Raising it is a decision made here, in review,
// and never a side effect of a red run.
const KNOWN_DOCS_DRIFT_LIMIT = 11;

test('the known documentation drift list is counted, reasoned and points at real tests', () => {
  assert.equal(entries.length, KNOWN_DOCS_DRIFT_LIMIT, 'an entry left: lower the limit; an entry came: it needs a decision, not a longer list');
  assert.equal(new Set(entries.map((entry) => `${entry.file}\n${entry.test}`)).size, entries.length, 'no entry twice');
  for (const entry of entries) {
    assert.match(entry.file, /^tests\/[a-z0-9-]+\.contract\.test\.mjs$/u);
    assert.ok(existsSync(new URL(`../${entry.file}`, import.meta.url)), entry.file);
    assert.ok(read(entry.file).includes(`'${entry.test}'`), `${entry.file} holds the test «${entry.test}»`);
    assert.match(read(entry.file), /UI_DOC_ROOT/u, `${entry.file} reads ui-doc: only a documentation contract is listed`);
    assert.match(entry.reason, /ui-doc .*\d{4}-\d{2}-\d{2}/u, 'the reason names the ui-doc change and its date');
  }
});

test('the gate compares the failures with the list and nothing else lets a failure through', () => {
  const gate = read('scripts/run-content-spacing-ci-gate.sh');
  assert.match(gate, /node scripts\/check-known-docs-drift\.mjs "\$unit_report" "\$unit_status"/u);
  assert.doesNotMatch(read('.github/workflows/validation.yml'), /continue-on-error/u);
  assert.doesNotMatch(gate, /\|\| true/u);
});
