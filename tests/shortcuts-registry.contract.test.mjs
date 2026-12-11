// SF.shortcuts (core.runtime 1.82.0; owner decision 2026-12-10 on the
// shortcuts study): the page's one registry, its scopes and field rule, its
// conflict check and the one parser and formatter that replace sf-search's
// copy and the composition overlay's glyph reading. A small fake DOM; the
// built bytes are held by tests/browser/shortcuts-registry.browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

class FakeElement {
  constructor(localName, parent = null, attributes = {}) {
    this.localName = localName;
    this.parentNode = parent;
    this.attributes = attributes;
    this.isContentEditable = false;
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  contains(node) { for (let at = node; at; at = at.parentNode) if (at === this) return true; return false; }
  closest() { return null; }
}
globalThis.Element ??= FakeElement;

const keys = await import('../src/core/js/shortcuts/keys.mjs');
const {createShortcutRegistry, RESERVED, BROWSER, SCOPES} = await import('../src/core/js/shortcuts/registry.mjs');

function fakeDocument() {
  const listeners = [];
  return {listeners, addEventListener(type, listener) { listeners.push({type, listener}); }};
}

function press(target, init) {
  const path = [];
  for (let at = target; at; at = at.parentNode) path.push(at);
  return {
    type: 'keydown', key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
    repeat: false, isComposing: false, defaultPrevented: false, target,
    composedPath: () => path,
    preventDefault() { this.defaultPrevented = true; },
    ...init,
  };
}

const quiet = async (run) => {
  const warned = [];
  const original = console.warn;
  console.warn = (text) => warned.push(String(text));
  try {
    await run(warned);
  } finally {
    console.warn = original;
  }
  return warned;
};

test('One document listener, whatever registers; register answers its own take-back', async () => {
  await quiet(async () => {
    const doc = fakeDocument();
    const registry = createShortcutRegistry(doc, {apple: false});
    const ran = [];
    const stopA = registry.register('a', 'mod+e', () => ran.push('a'));
    registry.register('b', 'mod+y', () => ran.push('b'));
    assert.equal(doc.listeners.length, 1);
    const body = new FakeElement('body');
    assert.equal(registry.handle(press(body, {key: 'e', code: 'KeyE', ctrlKey: true})), true);
    assert.deepEqual(ran, ['a']);
    assert.equal(stopA(), true);
    assert.equal(registry.handle(press(body, {key: 'e', code: 'KeyE', ctrlKey: true})), false);
    assert.equal(registry.get('a'), null);
    assert.equal(registry.get('b').keys, 'mod+y');
    assert.equal(registry.unregister('b'), true);
    assert.deepEqual(registry.list(), []);
  });
});

test('Mod is Cmd on a Mac and Ctrl elsewhere; the glyphs come from one table', () => {
  const mac = createShortcutRegistry(fakeDocument(), {apple: true});
  const win = createShortcutRegistry(fakeDocument(), {apple: false});
  const body = new FakeElement('body');
  const hits = [];
  mac.register('save', 'mod+e', () => hits.push('mac'));
  win.register('save', 'mod+e', () => hits.push('win'));
  mac.handle(press(body, {key: 'e', code: 'KeyE', ctrlKey: true}));
  win.handle(press(body, {key: 'e', code: 'KeyE', metaKey: true}));
  assert.deepEqual(hits, []);
  mac.handle(press(body, {key: 'e', code: 'KeyE', metaKey: true}));
  win.handle(press(body, {key: 'e', code: 'KeyE', ctrlKey: true}));
  assert.deepEqual(hits, ['mac', 'win']);
  assert.equal(mac.format('shift+mod+z'), '⇧⌘Z');
  assert.equal(win.format('shift+mod+z'), 'Ctrl+Shift+Z');
  assert.equal(win.aria('mod+k'), 'Control+K');
  assert.equal(mac.aria('mod+k'), 'Meta+K');
  // The kbd helper and the core module are one: the same functions.
  return import('../src/component/kbd/js/shortcut.js').then((kbd) => {
    for (const name of ['parseShortcut', 'shortcutView', 'shortcutCaps', 'matchesShortcut', 'ariaKeyShortcuts', 'isEditableTarget', 'isCommandShortcut', 'isApplePlatform']) {
      assert.equal(kbd[name], keys[name], name);
    }
  });
});

test('The physical key is heard: mod+k on a Russian layout, where the key types «л»', () => {
  const registry = createShortcutRegistry(fakeDocument(), {apple: false});
  const body = new FakeElement('body');
  let ran = 0;
  registry.register('search', 'mod+k', () => { ran += 1; }, {overrides: 'browser'});
  assert.equal(registry.handle(press(body, {key: 'л', code: 'KeyK', ctrlKey: true})), true);
  assert.equal(ran, 1);
  // «?» is Shift+7 on the Russian layout: heard by the character.
  let help = 0;
  registry.register('help', '?', () => { help += 1; });
  assert.equal(registry.handle(press(body, {key: '?', code: 'Digit7', shiftKey: true})), true);
  assert.equal(help, 1);
});

test('The printed key wins over the physical one: QWERTZ keeps undo on mod+z and redo on mod+y (desk R1)', () => {
  for (const apple of [true, false]) {
    const registry = createShortcutRegistry(fakeDocument(), {apple});
    const body = new FakeElement('body');
    const ran = [];
    registry.register('edit.undo', 'mod+z', () => ran.push('undo'));
    registry.register('edit.redo', 'mod+y', () => ran.push('redo'));
    const held = apple ? {metaKey: true} : {ctrlKey: true};
    // German layout: the key that prints z sits where Y is (code KeyY), and y where Z is.
    registry.handle(press(body, {key: 'z', code: 'KeyY', ...held}));
    registry.handle(press(body, {key: 'y', code: 'KeyZ', ...held}));
    assert.deepEqual(ran, ['undo', 'redo'], apple ? 'Mac' : 'Windows');
    // A key that prints no Latin letter is heard by its place: Cyrillic «я» on KeyZ.
    registry.handle(press(body, {key: 'я', code: 'KeyZ', ...held}));
    assert.deepEqual(ran, ['undo', 'redo', 'undo']);
  }
  const event = (key, code) => ({key, code, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false});
  // AZERTY's top row prints & with no Shift: mod+1 is heard by its place; a digit printed decides by itself.
  assert.equal(keys.matchesShortcut(event('&', 'Digit1'), keys.parseShortcut('mod+1'), false), true);
  assert.equal(keys.matchesShortcut(event('2', 'Digit1'), keys.parseShortcut('mod+1'), false), false);
});

test('The innermost scope wins; when() false passes the key on', async () => {
  await quiet(async () => {
    const registry = createShortcutRegistry(fakeDocument(), {apple: false});
    const body = new FakeElement('body');
    const region = new FakeElement('main', body);
    const editor = new FakeElement('div', region);
    const block = new FakeElement('div', editor);
    const outside = new FakeElement('aside', body);
    const ran = [];
    registry.register('page.dup', 'mod+e', () => ran.push('global'));
    registry.register('region.dup', 'mod+e', () => ran.push('region'), {scope: 'region', element: region});
    let selected = true;
    registry.register('editor.dup', 'mod+e', () => ran.push('component'), {scope: 'component', element: editor, when: () => selected});
    registry.handle(press(block, {key: 'e', code: 'KeyE', ctrlKey: true}));
    registry.handle(press(outside, {key: 'e', code: 'KeyE', ctrlKey: true}));
    selected = false;
    registry.handle(press(block, {key: 'e', code: 'KeyE', ctrlKey: true}));
    assert.deepEqual(ran, ['component', 'global', 'region']);
    assert.throws(() => registry.register('x', 'mod+e', () => {}, {scope: 'component'}), /needs an element/u);
    assert.deepEqual(SCOPES, ['field', 'component', 'region', 'global']);
  });
});

test('A focused field never gets a key that types; named keys only from its own field scope; commands from any', () => {
  const registry = createShortcutRegistry(fakeDocument(), {apple: false});
  const body = new FakeElement('body');
  const form = new FakeElement('form', body);
  const field = new FakeElement('input', form, {type: 'text'});
  const ran = [];
  registry.register('help', '?', () => ran.push('?'));
  registry.register('next', 'j', () => ran.push('j'));
  registry.register('close', 'escape', () => ran.push('esc-global'));
  registry.register('field.clear', 'escape', () => ran.push('esc-field'), {scope: 'field', element: field});
  registry.register('field.letter', 'k', () => ran.push('k-field'), {scope: 'field', element: field});
  registry.register('undo', 'mod+z', () => ran.push('undo'));
  assert.equal(registry.handle(press(field, {key: '?', code: 'Slash', shiftKey: true})), false);
  assert.equal(registry.handle(press(field, {key: 'j', code: 'KeyJ'})), false);
  assert.equal(registry.handle(press(field, {key: 'k', code: 'KeyK'})), false);
  assert.equal(registry.handle(press(field, {key: 'Escape', code: 'Escape'})), true);
  assert.equal(registry.handle(press(field, {key: 'z', code: 'KeyZ', ctrlKey: true})), true);
  // Outside the field the same keys run.
  assert.equal(registry.handle(press(form, {key: '?', code: 'Slash', shiftKey: true})), true);
  assert.equal(registry.handle(press(form, {key: 'Escape', code: 'Escape'})), true);
  assert.deepEqual(ran, ['esc-field', 'undo', '?', 'esc-global']);
  // A checkbox does not type.
  const box = new FakeElement('input', form, {type: 'checkbox'});
  assert.equal(registry.handle(press(box, {key: 'j', code: 'KeyJ'})), true);
});

test('Conflicts: said once on the console and listed', async () => {
  const warned = await quiet(async () => {
    const registry = createShortcutRegistry(fakeDocument(), {apple: false});
    const body = new FakeElement('body');
    const ran = [];
    registry.register('one', 'mod+e', () => ran.push('one'));
    registry.register('two', 'ctrl+e', () => ran.push('two'));
    registry.register('two', 'ctrl+e', () => ran.push('two again'));
    const stop = registry.register('tab', 'mod+w', () => ran.push('tab'));
    registry.register('find', 'mod+f', () => {});
    registry.register('find.own', 'mod+g', () => {}, {overrides: 'browser'});
    registry.register('altgr', 'ctrl+alt+e', () => {});
    const conflicts = registry.conflicts();
    const kinds = conflicts.map((one) => `${one.kind}:${one.keys}`).sort();
    assert.deepEqual(kinds, ['browser:ctrl+f', 'duplicate:ctrl+e', 'typing:ctrl+alt+e']);
    assert.deepEqual(conflicts.find((one) => one.kind === 'duplicate').ids, ['one', 'two']);
    // The later one runs, once.
    registry.handle(press(body, {key: 'e', code: 'KeyE', ctrlKey: true}));
    assert.deepEqual(ran, ['two again']);
    assert.equal(stop(), false);
    assert.equal(registry.get('tab'), null);
  });
  assert.equal(warned.filter((text) => /registered twice/u.test(text)).length, 1, warned.join('\n'));
  assert.equal(warned.filter((text) => /kept by the browser or the system/u.test(text)).length, 1);
  assert.equal(warned.filter((text) => /types a character/u.test(text)).length, 1);
  assert.ok(warned.every((text) => text.startsWith('[SIMAI Framework] SF.shortcuts: ')));
  assert.ok(RESERVED.includes('mod+w') && BROWSER.includes('mod+k'));
});

test('A registered action\'s id names its keys for every host that draws them', async () => {
  const registry = createShortcutRegistry(fakeDocument(), {apple: false});
  const previous = globalThis.SF;
  globalThis.SF = {shortcuts: registry};
  try {
    let changes = 0;
    registry.onChange(() => { changes += 1; });
    registry.register('block.duplicate', 'mod+d', () => {}, {overrides: 'browser', label: 'Дублировать', group: 'Блоки'});
    await Promise.resolve();
    assert.equal(changes, 1);
    const text = (view) => view.keys.map((key) => key.text).join(view.join ? '+' : '');
    assert.equal(text(keys.shortcutView('block.duplicate', false)), 'Ctrl+D');
    assert.equal(text(keys.shortcutView('block.duplicate', true)), '⌘D');
    assert.equal(keys.ariaKeyShortcuts(keys.parseShortcut('block.duplicate'), false), 'Control+D');
    // Several combinations: the first is drawn, every one is heard.
    registry.register('help', '? mod+/', () => {});
    assert.equal(text(keys.shortcutView('help', false)), '?');
    const body = new FakeElement('body');
    assert.equal(registry.matches(press(body, {key: '/', code: 'Slash', ctrlKey: true}), 'help'), true);
    // Text a page wrote for people stays as written.
    assert.equal(text(keys.shortcutView('⇧⌘L', false)), '⇧⌘L');
    assert.equal(registry.list()[0].label, 'Дублировать');
    assert.equal(registry.run('block.duplicate'), true);
  } finally {
    globalThis.SF = previous;
  }
});

test('sf-search and the composition overlay read through the one parser', async () => {
  const [search, overlay, button] = await Promise.all([
    readFile(new URL('../src/smart/search/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/core/js/composition/overlay.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/smart/button/index.js', import.meta.url), 'utf8'),
  ]);
  assert.match(search, /from '\.\.\/\.\.\/core\/js\/shortcuts\/keys\.mjs'/u);
  assert.doesNotMatch(search, /event\.key \?\? ''\)\.toLowerCase\(\) !== shortcut\.key/u);
  assert.match(overlay, /from '\.\.\/shortcuts\/keys\.mjs'/u);
  assert.doesNotMatch(overlay, /SHORTCUT_MODIFIERS|SHORTCUT_KEYS/u);
  // sf-button listens through the registry, and keeps its own listener only under an older core.
  assert.match(button, /registry\.register\(SHORTCUT_IDS\.get\(this\)/u);
  const {shortcutMatches} = await import('../src/core/js/composition/overlay.mjs');
  const event = (key, init = {}) => ({key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init});
  assert.equal(shortcutMatches('⌘D', event('в', {code: 'KeyD', ctrlKey: true})), true);
  assert.equal(shortcutMatches('⌥↑', event('ArrowUp', {altKey: true})), true);
  assert.equal(shortcutMatches('⌫', event('Delete')), true);
});

test('SF.shortcuts is public, published by core alone, and its help sheet is a chunk of its own', async () => {
  const [api, index, registry] = await Promise.all([
    readFile(new URL('../src/core/contracts/public-js-api.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../src/core/js/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/core/js/shortcuts/registry.mjs', import.meta.url), 'utf8'),
  ]);
  const entry = api.globals.find((one) => one.name === 'SF.shortcuts');
  assert.ok(entry, 'SF.shortcuts is declared');
  assert.equal(entry.status, 'public');
  assert.equal(entry.loaded_by, 'core');
  const made = createShortcutRegistry(fakeDocument(), {apple: false});
  assert.deepEqual([...entry.members].sort(), Object.keys(made).sort());
  assert.match(index, /publishShortcuts\(\);/u);
  assert.match(registry, /import\(\/\* webpackChunkName: "core-shortcuts-help" \*\/ '\.\/help\.mjs'\)/u);
  assert.doesNotMatch(index, /shortcuts\/help\.mjs/u);
});
