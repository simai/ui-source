import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// A modal drawer's Tab cycle takes in the edge beside the panel: the close,
// copy and open-full controls a record panel stands there were never reached
// by Tab (simai.main keyboard QA, 2026-10-28).
const source = readFileSync(new URL('../src/smart/drawer/index.js', import.meta.url), 'utf8');

test('the Tab cycle runs through the panel and then its edge', () => {
  const body = source.slice(source.indexOf('  onKeyDown(event) {'), source.indexOf('  emitDrawerEvent('));
  assert.match(body, /const edge = this\.getDrawerRoot\(\)\?\.querySelector\('\[data-sf-drawer-edge\]'\);/u);
  // The panel's stops, then the edge's, by the layer stack's one list.
  assert.match(body, /const focusable = trapStopsIn\(panel, edge\);/u);
  // GB28 item 6 R1 (sf-drawer 1.22.5): every Tab is taken and moves along the list;
  // none is left to the browser, whose WebKit order skips buttons and links.
  assert.match(body, /const active = document\.activeElement;/u);
  assert.match(body, /if \(!inside\(active\)\) \{/u);
  assert.match(body, /event\.preventDefault\(\);\n    const active = document\.activeElement;/u);
  assert.match(body, /index = stops\.indexOf\(active\) \+ step;/u);
  // 1.22.6 (R2, R3): the list is the browser's own -- nothing that cannot take focus,
  // the editing host and the first summary counted -- and a stop that does not take
  // the focus is stepped over, at most once round the list.
  assert.match(source, /const TRAP_STOPS = `\$\{FOCUSABLE\},\[contenteditable\],summary`;/u);
  assert.match(source, /node\.matches\(':disabled'\)/u);
  assert.match(source, /getComputedStyle\(node\)\.visibility !== 'visible'/u);
  assert.match(body, /for \(let tries = 0; tries < stops\.length; tries \+= 1, index \+= step\) \{/u);
  assert.match(body, /if \(next === active \|\| document\.activeElement !== active\) break;/u);
  assert.doesNotMatch(body, /!panel\?\.contains\(document\.activeElement\)/u);
});
