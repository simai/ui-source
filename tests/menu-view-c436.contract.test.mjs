import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// The navigation base of owner decision C436 (ui-control
// control/smart-architecture/standard/menu-c436.md): the resolution R1-R15,
// the vocabulary sf-menu and sf-admin-menu share, the memory of Cmd/Ctrl+B
// and the one menu per document that reacts to it.

// SF.Preferences keeps a copy in the browser's storage: an in-memory one here.
if (!globalThis.localStorage) {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

const {
  MENU_RULES,
  MENU_REST_DELAY,
  MENU_CLOSE_GRACE,
  resolveMenuView,
  readMenuMemory,
  writeMenuMemory,
  menuMemoryKey,
  isMenuShortcut,
  menuRuleText,
} = await import('../src/core/js/menu-view.js');

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

const menu = (written = {}, env = {}) => resolveMenuView({tag: 'sf-menu', ...written, written: {
  firstLevel: 'firstLevel' in written, branches: 'branches' in written, side: 'side' in written,
}}, {step: 'desktop', ...env});

test('C436: the defaults draw an expanded inline column on a desktop and name no rule', () => {
  const view = menu();
  assert.deepEqual([view.firstLevel, view.branches, view.panels, view.side, view.collapsed], ['expanded', 'inline', 'one', 'start', false]);
  assert.deepEqual(view.resolved, []);
  const admin = resolveMenuView({tag: 'sf-admin-menu'}, {step: 'desktop'});
  assert.deepEqual([admin.firstLevel, admin.panels, admin.branches], ['overlay', 'two', 'column']);
});

test('C436: every rule R1-R15 is reached, each with its fallback', () => {
  const reached = new Set();
  const check = (id, view, expect) => {
    assert.ok(view.resolved.includes(id), `${id} in ${view.resolved}`);
    for (const [key, value] of Object.entries(expect)) assert.equal(view[key], value, `${id}: ${key}`);
    reached.add(id);
  };
  check('R1', menu({panels: 'two'}), {panels: 'one'});
  check('R2', resolveMenuView({tag: 'sf-admin-menu', panels: 'two', orientation: 'horizontal', side: 'end'}, {}), {orientation: 'vertical', side: 'start'});
  check('R3', resolveMenuView({tag: 'sf-admin-menu', panels: 'two', branches: 'drill', written: {branches: true}}, {}), {branches: 'column'});
  check('R4', menu({orientation: 'horizontal', firstLevel: 'rail'}), {firstLevel: 'expanded'});
  check('R5', menu({orientation: 'horizontal'}, {rowIcons: true}), {icons: false});
  check('R6', menu({orientation: 'horizontal', branches: 'flyout'}), {branches: 'row'});
  check('R7', menu({firstLevel: 'rail'}), {branches: 'flyout'});
  check('R8', menu({firstLevel: 'overlay', branches: 'flyout'}), {branches: 'inline'});
  check('R9', menu({firstLevel: 'rail', appearance: 'documentation-tree'}), {firstLevel: 'expanded'});
  check('R10', menu({}, {step: 'tablet'}), {firstLevel: 'overlay'});
  check('R11', menu({}, {step: 'phone'}), {firstLevel: 'drawer'});
  check('R12', menu({firstLevel: 'rail', branches: 'flyout'}, {step: 'phone'}), {firstLevel: 'drawer', branches: 'drill'});
  check('R13', menu({collapse: 'always'}), {firstLevel: 'drawer'});
  check('R14', menu({firstLevel: 'overlay'}, {touch: true}), {firstLevel: 'rail', branches: 'flyout'});
  check('R15', menu({firstLevel: 'rail'}, {iconless: true}), {letters: true});
  assert.deepEqual([...reached].sort(), [...MENU_RULES].sort());
  for (const id of MENU_RULES) assert.ok(menuRuleText(id).length > 10, id);
});

test('C436: adapt none holds the written view on a tablet; the phone still draws a drawer', () => {
  assert.equal(menu({adapt: 'none'}, {step: 'tablet'}).firstLevel, 'expanded');
  assert.equal(menu({adapt: 'none'}, {step: 'phone'}).firstLevel, 'drawer');
});

test('C436 resolved ambiguity 1: an explicit collapse none keeps the column on a phone; flyout still drills', () => {
  const view = menu({collapse: 'none'}, {step: 'phone'});
  assert.equal(view.firstLevel, 'expanded');
  assert.ok(!view.resolved.includes('R11'));
  assert.equal(menu({collapse: 'none', firstLevel: 'rail'}, {step: 'phone'}).branches, 'drill');
});

test('C436 resolved ambiguity 3: a menu a layer hosts draws its content in place, never a second drawer', () => {
  const view = menu({}, {step: 'phone', hosted: true});
  assert.notEqual(view.firstLevel, 'drawer');
  assert.ok(!view.resolved.includes('R11'));
  assert.notEqual(menu({}, {step: 'tablet', hosted: true}).firstLevel, 'overlay');
});

test('C436: a top row collapses to the drawer on a phone only when it does not fit', () => {
  assert.equal(menu({orientation: 'horizontal'}, {step: 'phone'}).firstLevel, 'expanded');
  assert.equal(menu({orientation: 'horizontal'}, {step: 'phone', rowCollapsed: true}).firstLevel, 'drawer');
});

test('C436 section 6: Cmd/Ctrl+B swaps expanded and rail and pins the overlay expanded', () => {
  assert.deepEqual([menu({}, {collapsed: true}).firstLevel, menu({}, {collapsed: true}).collapsed], ['rail', true]);
  assert.equal(menu({firstLevel: 'rail'}, {collapsed: true}).firstLevel, 'expanded');
  assert.equal(menu({firstLevel: 'overlay'}, {collapsed: true}).firstLevel, 'expanded');
  // The tablet's overlay (R10) is pinned open the same way.
  assert.equal(menu({}, {step: 'tablet', collapsed: true}).firstLevel, 'expanded');
  // A phone is a drawer whatever was kept.
  assert.equal(menu({}, {step: 'phone', collapsed: true}).firstLevel, 'drawer');
});

test('C436 section 6: the memory keeps {v, collapsed, from} and drops a value of another written view', () => {
  assert.equal(menuMemoryKey(''), '');
  assert.equal(menuMemoryKey('docs'), 'sf-menu/docs');
  assert.equal(readMenuMemory('c436-test', 'expanded'), null);
  writeMenuMemory('c436-test', true, 'expanded');
  assert.equal(readMenuMemory('c436-test', 'expanded'), true);
  assert.deepEqual(globalThis.SF.Preferences.read('sf-menu/c436-test'), {v: 1, collapsed: true, from: 'expanded'});
  // The product changed its default: the old flip is dropped.
  assert.equal(readMenuMemory('c436-test', 'overlay'), null);
  assert.equal(globalThis.SF.Preferences.read('sf-menu/c436-test'), null);
});

test('C436 section 6: the shortcut is B with Cmd on macOS (Ctrl too), Ctrl elsewhere, never with Alt or Shift', () => {
  const press = (init) => ({key: 'b', code: 'KeyB', altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, ...init});
  const platform = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const as = (name, run) => {
    Object.defineProperty(globalThis, 'navigator', {value: {platform: name}, configurable: true});
    try { run(); } finally {
      if (platform) Object.defineProperty(globalThis, 'navigator', platform);
      else delete globalThis.navigator;
    }
  };
  as('MacIntel', () => {
    assert.equal(isMenuShortcut(press({metaKey: true})), true);
    assert.equal(isMenuShortcut(press({ctrlKey: true})), true);
    assert.equal(isMenuShortcut(press({metaKey: true, shiftKey: true})), false);
  });
  as('Win32', () => {
    assert.equal(isMenuShortcut(press({ctrlKey: true})), true);
    assert.equal(isMenuShortcut(press({metaKey: true})), false);
    assert.equal(isMenuShortcut(press({ctrlKey: true, altKey: true})), false);
    assert.equal(isMenuShortcut(press({ctrlKey: true, key: 'i', code: 'KeyI'})), false);
  });
});

test('C436 section 7: one rest delay and the close grace per layer', () => {
  assert.equal(MENU_REST_DELAY, 300);
  assert.deepEqual({...MENU_CLOSE_GRACE}, {overlay: 150, flyout: 300, panel: 500});
});

test('C436: sf-menu declares the vocabulary, the layout event, toggle-collapsed and stays at ten public variables', () => {
  const manifest = json('src/smart/menu/component.json');
  assert.equal(manifest.version, '1.18.1'); // 1.18.1: the row's arrows under rtl // sf.data D3+D4: data-sf-source // GB31 R1, R2: later glyphs of closed layers, a press cancels the rest // GB23 C452: on float-anchor
  assert.deepEqual(manifest.settings['first-level'].values, ['expanded', 'overlay', 'rail']);
  assert.deepEqual(manifest.settings.panels.values, ['one', 'two']);
  assert.deepEqual(manifest.settings.branches.values, ['inline', 'flyout', 'drill']);
  assert.deepEqual(manifest.settings.side.values, ['start', 'end']);
  assert.deepEqual(manifest.settings.adapt.values, ['auto', 'none']);
  assert.equal(manifest.settings.remember.default, '');
  assert.ok(manifest.events.layout);
  assert.deepEqual(manifest.events.toggle.carries.layer.values, ['overlay', 'drawer', 'flyout', 'panel', 'inline']);
  assert.ok(manifest.actions['toggle-collapsed']);
  assert.equal(Object.keys(manifest['css-variables']).length, 10);
  for (const name of ['data-first-level', 'data-branches', 'data-side', 'data-panels', 'data-collapsed', 'data-resolved']) {
    assert.ok(manifest['host-states'][name], name);
  }
});

test('C436: the menu takes the shared base, and its layers reuse the open-state variables', () => {
  const element = read('src/smart/menu/index.js');
  assert.match(element, /from '\.\.\/\.\.\/core\/js\/menu-view\.js'/u);
  assert.match(element, /registerMenuShortcut\(this/u);
  assert.match(element, /readMenuMemory\(this\.remember/u);
  const sheet = read('src/smart/menu/scss/_smart__menu.scss');
  assert.match(sheet, /var\(--sf-menu-submenu-background-color, var\(--sf-surface-popup\)\)/u);
  assert.match(sheet, /var\(--sf-menu-submenu-border-color, var\(--sf-outline-variant\)\)/u);
  assert.doesNotMatch(sheet, /--sf-menu-(overlay|drawer|flyout|rail)-[a-z-]+:/u);
});
