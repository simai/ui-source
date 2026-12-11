# Keyboard shortcuts: SF.shortcuts

The page's one registry of keyboard shortcuts, in core since core.runtime
1.82.0. The rules are the standard page
[../foundation-keyboard-shortcuts.md](../foundation-keyboard-shortcuts.md);
this page is how to use it.

## Register an action

```js
const stop = SF.shortcuts.register('block.duplicate', 'mod+d', (event, entry) => {
  duplicateSelected();
}, {
  scope: 'component',        // field | component | region | global (default)
  element: editorElement,    // required for every scope but global
  label: 'Дублировать блок', // the name the help sheet and a menu show
  group: 'Блоки',            // the help sheet's section
  when: () => hasSelection(),// false: the key goes on to the next entry
  overrides: 'browser',      // mod+d is the browser's bookmark key
});

// later, when the editor goes away
stop();
```

- `keys`: the notation of C04 (`mod+k`, `shift+mod+z`, `alt+up`, `escape`,
  `?`, `F2`); several separated by spaces (`'? mod+/'`), the first is drawn.
  The glyph form an older host wrote (`'⌘D'`, `'⌥↑'`, `'⌫'`) is read too.
- The handler gets the keydown and the entry. Answer `false` to pass the key
  on; anything else takes it (its default is prevented).
- `repeat: true` lets a held key repeat the action (arrows); off by default.
- Registering the same id on the same element again moves the entry: one id
  names one action per element.

## Show the keys

Name the action instead of repeating its keys. Every host that draws a
`shortcut` reads a registered id from the registry:

```html
<sf-tooltip text="Дублировать" shortcut="block.duplicate"></sf-tooltip>
<kbd data-sf-shortcut="block.duplicate"></kbd>
```

```js
menu.entries = [{id: 'duplicate', text: 'Дублировать', shortcut: 'block.duplicate'}];
SF.shortcuts.format('block.duplicate'); // '⌘D' on a Mac, 'Ctrl+D' elsewhere
SF.shortcuts.aria('block.duplicate');   // 'Meta+D' / 'Control+D'
```

`SF.shortcuts.view(value)` gives the caps a host renders (`{keys: [{text,
square}], join}`); `parse`, `matches(event, value)` and `isApple()` are the
same functions the registry hears with. A `<kbd data-sf-shortcut>` is drawn
again when the registry changes (`SF.shortcuts.onChange(callback)`).

## sf-button

`<sf-button shortcut="mod+k" shortcut-listen>` registers its keys as a
global entry (sf-button 1.19.0): one listener for every button, and of two
buttons listening for one combination only the later one that can be pressed
is pressed, with a conflict on the console. A button whose `shortcut` is a
registered id only draws the keys: the action's entry hears them.

## Conflicts

```js
SF.shortcuts.conflicts();
// [{kind: 'duplicate', keys: 'ctrl+e', ids: ['one', 'two'], scope: 'global', text: '…'},
//  {kind: 'browser', keys: 'ctrl+f', ids: ['find'], text: '…'}]
```

`duplicate`, `reserved` (refused at registration) and `typing` are also
said once each on the console; `browser` only here.

## The help sheet

```js
SF.shortcuts.enableHelp();                 // «?» outside a field, mod+/ anywhere
SF.shortcuts.enableHelp({keys: 'shift+/'}); // other keys
SF.shortcuts.openHelp();                   // from a button or a menu
SF.shortcuts.closeHelp();
```

The sheet is an sf-modal listing every entry by group, with its scope and its
keys. Its code is the chunk `core/js/core-shortcuts-help(.min).js`, fetched
on the first open; a page that never opens it does not fetch it. Words: English
and Russian ship; add a language with
`SF.language.register('sf-shortcuts', code, {title, other, field, component, region, empty})`.

## Former helpers

`component/kbd/js/shortcut.js` re-exports core's functions under the names
the hosts imported. sf-search's exported `parseShortcuts` and
`matchesShortcut`, and the composition overlay's `shortcutMatches`, keep their
names and read through the same parser.
