import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// sf-drawer 1.22.8: two drawers never go by one path id, so never share a
// portal. Measured by tests/browser/drawer-portal-id.browser.mjs.
const source = readFileSync(new URL('../src/smart/drawer/index.js', import.meta.url), 'utf8');
const resolve = source.slice(source.indexOf('  resolveDrawerId() {'), source.indexOf('  templateContext() {'));

test('a path id in use is given up for the next free number', () => {
  assert.match(resolve, /const stale = !this\.id && PATH_ID\.test\(written \|\| ''\) && this\.idInUse\(written\);/);
  assert.match(resolve, /for \(let next = 1; this\.idInUse\(generated\); next \+= 1\)/);
});

test('an id the page wrote is kept, and the path id is still counted in document order first', () => {
  assert.match(resolve, /if \(!this\.id && existing !== this\._generatedDrawerId\) this\.id = existing;/);
  assert.match(resolve, /let generated = partId\(instancePath\(this\)\);/);
});

test('the title id follows the id the drawer was given', () => {
  assert.match(source, /this\.drawerId === this\._generatedDrawerId\n\s*\? `\$\{this\.drawerId\}--title`/);
});
