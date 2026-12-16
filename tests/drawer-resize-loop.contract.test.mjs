import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// sf-drawer 1.22.7: the drawer's ResizeObservers answer in the next animation
// frame. Answered inside the callback, the drawer changed boxes the observers
// had delivered in the same frame, and the browser reported "ResizeObserver
// loop completed with undelivered notifications" (ui-mail in WebKit). The
// browser probe tests/browser/drawer-resize-loop.browser.mjs counts the errors.
const source = readFileSync(new URL('../src/smart/drawer/index.js', import.meta.url), 'utf8');

test('every ResizeObserver of the drawer only schedules its answer', () => {
  const observers = [...source.matchAll(/new ResizeObserver\(([^\n]*)\)/gu)].map((match) => match[1]);
  assert.deepEqual(observers, [
    '() => this.scheduleDock(true)',
    '() => drawerManager.scheduleDock()',
    '() => this.scheduleEdges()',
  ]);
});

test('the answers wait for one animation frame per frame', () => {
  const dock = source.slice(source.indexOf('  scheduleDock(checkOnly = false) {'), source.indexOf('  syncDockIfChanged() {'));
  assert.match(dock, /if \(this\.dockFrame\) return;/u);
  assert.match(dock, /this\.dockFrame = requestAnimationFrame\(\(\) => \{/u);
  assert.match(dock, /if \(full\) this\.syncDock\(\);\n      else this\.syncDockIfChanged\(\);/u);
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
