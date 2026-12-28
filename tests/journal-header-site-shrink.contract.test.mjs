import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// Desk of acceptance, GB41, N1: a page that did nothing sees a tool with
// shrink="icon" turn into its glyph in a collapsed bar without `fit` as well,
// and the journal did not say so.
test('the journal says that shrink="icon" works in a collapsed bar without fit', () => {
  const journal = JSON.parse(readFileSync(new URL('../contracts/changes/journal.json', import.meta.url), 'utf8'));
  const record = journal.records.find((one) => one.id === 'behaviour-header-site-tools-to-menu');
  const item = record.items.find((one) => /shrink="icon"/u.test(one.from) && /shrink="icon"/u.test(one.to));
  assert.ok(item, 'an item of its own');
  assert.equal(item.component, 'sf-header-site');
  assert.match(item.to, /without fit/u);
  assert.match(record.manual, /shrink/u);
});
