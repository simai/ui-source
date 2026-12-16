import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// sf-drawer 1.22.7: the edge observer answers in the next animation frame.
// Answered inside the callback, the drawer changed boxes the observer had
// delivered in the same frame, and the browser reported "ResizeObserver loop
// completed with undelivered notifications". The dock observers answer at once
// (as in 1.22.6): deferred, they painted a stale frame (Приёмка return R1).
// The browser probe tests/browser/drawer-resize-loop.browser.mjs counts the
// errors and watches the dock frame by frame.
const source = readFileSync(new URL('../src/smart/drawer/index.js', import.meta.url), 'utf8');

test('the edge observer schedules its answer; the dock observers answer at once', () => {
  const observers = [...source.matchAll(/new ResizeObserver\(([^\n]*)\)/gu)].map((match) => match[1]);
  assert.deepEqual(observers, [
    '() => this.syncDockIfChanged())',
    '() => drawerManager.syncDock())',
    '() => this.scheduleEdges())',
  ].map((text) => text.slice(0, -1)));
  assert.doesNotMatch(source, /scheduleDock|dockFrame/u);
});

test('the edge answer waits for one animation frame per frame', () => {
  const edges = source.slice(source.indexOf('  scheduleEdges() {'), source.indexOf('  observeScrollEdges(root) {'));
  assert.match(edges, /if \(this\._edgeFrame\) return;/u);
  assert.match(edges, /this\._edgeFrame = requestAnimationFrame\(\(\) => \{/u);
  assert.match(edges, /this\.onPanelScroll\(\);\n      this\.placeCloseOnAxis\(\);/u);
  assert.match(source, /if \(this\._edgeFrame\) cancelAnimationFrame\(this\._edgeFrame\);/u);
});

test('the first drawing still answers at once', () => {
  const dock = source.slice(source.indexOf('  observeDock(root) {'), source.indexOf('  applyStackPosition('));
  assert.match(dock, /this\._dockObserver\.observe\(panel\);\n    drawerManager\.syncDock\(\);/u);
  const edges = source.slice(source.indexOf('  observeScrollEdges(root) {'), source.indexOf('  handleRootClick(event) {'));
  assert.match(edges, /this\.onPanelScroll\(\);\n  \}/u);
});
