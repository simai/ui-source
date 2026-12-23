import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// sf-menu-context: a row is hovered when the pointer moved to it, not when the
// page moved under a pointer at rest. The element's own two methods, taken from
// its source, run here on a stand-in page; how browsers say pointerover after a
// layout is measured by tests/browser/anchored-panel-scroll.browser.mjs.
const source = readFileSync(new URL('../src/smart/menu-context/index.js', import.meta.url), 'utf8');
const method = (name) => {
  const start = source.indexOf(`\n  ${name}(`);
  assert.ok(start > 0, name);
  return source.slice(start, source.indexOf('\n  }\n', start) + 4);
};
const {watchPointer, handleEntryHover} = new Function('submenuOf', `return {${method('watchPointer')},${method('handleEntryHover')}};`)((entry) => entry.submenu);

function stand(t) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const heard = new Map();
  const page = {
    addEventListener: (type, run) => heard.set(type, [...heard.get(type) ?? [], run]),
    removeEventListener: (type, run) => heard.set(type, heard.get(type).filter((one) => one !== run)),
  };
  const log = [];
  const menu = {
    ownerDocument: page, _owned: {}, drill: false, _hoverRow: null, contains: () => true, entryOf: (row) => row,
    openSubmenu(row) { log.push(`open ${row.id}`); }, closeSubmenu() { log.push('close'); }, watchPointer, handleEntryHover,
  };
  const row = (id, submenu) => ({id, submenu, matches: () => false, closest() { return this; }});
  // What a browser sends: the document in capture, then the menu when the row is its own.
  const send = (type, target, x, y, pointerType = 'mouse') => {
    const event = {type, target, clientX: x, clientY: y, pointerType, composedPath: () => (target?.outside ? [] : [menu])};
    for (const run of heard.get(type) ?? []) run(event);
    if (!target?.outside && (type === 'pointerover' || type === 'pointermove')) menu.handleEntryHover(event);
  };
  const move = (target, x, y) => { send('pointerover', target, x, y); send('pointermove', target, x, y); };
  const rest = (ms = 120) => t.mock.timers.tick(ms);
  const stop = menu.watchPointer();
  return {menu, log, row, send, move, rest, stop, heard, submenu: {outside: true}};
}

test('moving straight to another row switches the submenu after 0.12 s', (t) => {
  const {log, row, move, rest} = stand(t);
  move(row('one', true), 50, 10);
  rest(119);
  assert.deepEqual(log, []);
  rest(1);
  assert.deepEqual(log, ['open one']);
  move(row('two', true), 50, 40);
  rest();
  assert.deepEqual(log, ['open one', 'open two']);
  move(row('plain', false), 50, 70);
  rest();
  assert.deepEqual(log, ['open one', 'open two', 'close']);
});

test('a page that moved under a pointer at rest over the submenu closes nothing', (t) => {
  const {log, row, send, move, rest, submenu} = stand(t);
  move(row('one', true), 50, 10);
  rest();
  move(submenu, 200, 40);
  const other = row('other', false);
  send('pointerover', other, 200, 40);
  rest(1000);
  assert.deepEqual(log, ['open one']);
  // One step of the hand in that same row, without a new pointerover, counts.
  send('pointermove', other, 201, 40);
  rest();
  assert.deepEqual(log, ['open one', 'close']);
});

test('the way into the submenu across another row is as it was: that row counts', (t) => {
  // Not new and not judged here: a row crossed on the diagonal closes the
  // submenu 0.12 s later, unless the pointer is back on the first row by then.
  const {log, row, move, rest, submenu} = stand(t);
  const one = row('one', true);
  move(one, 50, 10);
  rest();
  move(submenu, 200, 10);
  rest(1000);
  assert.deepEqual(log, ['open one'], 'straight across: kept');
  move(one, 60, 10);
  move(row('two', true), 90, 35);
  rest(60);
  move(submenu, 200, 40);
  rest(60);
  assert.deepEqual(log, ['open one', 'open two']);
});

test('a wheel over the menu: the row it brings under the pointer counts', (t) => {
  const {log, row, send, move, rest, submenu} = stand(t);
  move(row('one', true), 50, 10);
  rest();
  send('wheel', row('one', true), 50, 10);
  send('pointerover', row('nine', false), 50, 10);
  rest();
  assert.deepEqual(log, ['open one', 'close']);
  // A wheel over the submenu scrolls the submenu: nothing for this menu.
  move(row('one', true), 50, 10);
  move(submenu, 200, 40);
  rest();
  log.length = 0;
  send('wheel', submenu, 200, 40);
  send('pointerover', row('nine', false), 200, 40);
  rest();
  assert.deepEqual(log, []);
});

test('touch hovers nothing, and a closed menu keeps no listener', (t) => {
  const {log, row, send, rest, stop, heard} = stand(t);
  send('pointerdown', row('one', true), 50, 10, 'touch');
  send('pointerover', row('one', true), 50, 10, 'touch');
  // The page scrolled after the tap: the mouse events made from it stand still.
  send('pointerover', row('two', false), 50, 10);
  rest();
  assert.deepEqual(log, []);
  stop();
  assert.equal([...heard.values()].flat().length, 0);
  assert.match(source, /owned\.unwatchPointer = this\.watchPointer\(\);/);
  assert.match(source, /owned\.unwatchPointer\?\.\(\);/);
});
