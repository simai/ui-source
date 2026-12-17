// sf-tabs 1.7.1, component.tabs 1.6.1: the two gaps View round 28 named
// (ui-control control/evidence/2026-12-05-view-r28, findings 1a and 1b-gap).
// The browser proof is ui-control control/evidence/2026-12-08-tabs-gaps.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const sheet = read('src/component/tabs/scss/_css__tabs.scss');
const source = read('src/smart/tabs/index.js');
const row = '.sf-tabs:not(.sf-tabs--vertical) > .sf-tabs-top-container > .sf-tabs-top';

test('the row that scrolls draws no scrollbar and keeps no room for one', () => {
  const rule = sheet.slice(sheet.indexOf(`${row} {`), sheet.indexOf('}', sheet.indexOf(`${row} {`)));
  assert.match(rule, /overflow-x:\s*auto;/u);
  assert.match(rule, /scrollbar-width:\s*none;/u);
  assert.ok(sheet.includes(`${row}::-webkit-scrollbar {\n    display: none;\n  }`));
});

test('a selection the page wrote is brought into view after the row is laid out', () => {
  const layout = source.slice(source.indexOf('  layoutOverflow() {'), source.indexOf('  narrowPlace() {'));
  assert.match(layout, /this\.layoutRow\(\);[\s\S]*this\.followSelection\(\);[\s\S]*this\.markRowEdges\(\);/u);
  const follow = source.slice(source.indexOf('  followSelection() {'), source.indexOf('  edgeFade() {'));
  // Once for each selection: the row the person scrolled is left alone.
  assert.match(follow, /this\._keptRow === list && this\._keptKey === this\.selected\) return;/u);
  // The first drawing stands there without a movement.
  assert.match(follow, /keepSelectedInView\(\{ instant: !this\._keptRow \}\)/u);
  const keep = source.slice(source.indexOf('  keepSelectedInView('), source.indexOf('  followSelection() {'));
  assert.match(keep, /this\._keptKey = this\.selected;/u);
  // An instant selection is placed at once (1.7.4 round 2: the row is moved
  // by sf-tabs, duration 0 for an instant one).
  assert.match(keep, /this\.slideRow\(list, place, still \? 0 : this\.rowDuration\(list, '--sf-duration-slow', 500\)\);/u);
});

test('versions: sf-tabs 1.7.1 with its note, component.tabs 1.6.1', () => {
  const component = JSON.parse(read('src/smart/tabs/component.json'));
  assert.equal(component.version, '1.7.5'); // fix/sf-tabs-resize-loop // fix/sf-tabs-scroll-stop: a press, touch or sideways wheel stops the row's own movement // fix/sf-tabs-scroll // fix/smart-retired-classes: a patch, current class names only
  assert.equal(JSON.parse(read('src/smart/tabs/smart.manifest.json')).version, '1.7.5');
  assert.equal(JSON.parse(read('src/component/tabs/passport.json')).version, '1.6.2'); // fix/sf-tabs-resize-loop
  assert.ok(component['x-decisions'].some((line) => line.startsWith('version 1.7.1') && line.includes('View round 28')));
});
