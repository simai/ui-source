# Keyboard shortcuts

Part of the SIMAI Framework foundations standard (index:
[foundation-standard.md](foundation-standard.md)). The rules come from the
shortcuts study (ui-control `prototypes/2026-12-10-shortcuts`, owner remark B6
on sf-editor 1.9.0), decided by the owner on 2026-12-10 («согласен с
рекомендацией»: one registry in core, menus and tooltips take their keys from
it, conflicts are caught, «?» opens the list of every shortcut; the decision
number is still to be given in ui-control `control/docs-review/decisions.md`),
and from the earlier kbd decisions C04 (how a combination reads) and C191 (9),
(10) (combinations in running text). `tests/shortcuts-registry.contract.test.mjs`
and `tests/browser/shortcuts-registry.browser.mjs` hold them. The developer page
is [developer/keyboard-shortcuts.md](developer/keyboard-shortcuts.md).

## Rules

1. **Declared once, in the registry** (owner 2026-12-10). Every shortcut a
   page, a product or a component listens for is an entry of `SF.shortcuts`
   (core): `register(id, keys, handler, {scope, element, label, group, when})`.
   One document listener hears them all; a component does not add a keydown
   listener of its own for an action a person may press from anywhere. Keys a
   component handles while it has focus (arrows in a list, Enter in a field,
   Escape in a layer) stay in the component: they are navigation, not
   shortcuts.
2. **Names** (owner 2026-12-10). The id is `<area>.<action>` in lower case
   with dots and hyphens (`block.duplicate`, `search.open`,
   `editor.undo`); `sf.` is the Framework's own. The keys are the notation
   of C04: words joined by `+`, modifiers first, the key last (`mod+k`,
   `shift+mod+z`, `escape`, `?`), several combinations for one action
   separated by spaces (`? mod+/`), the first one drawn. `mod` is Cmd on a
   Mac and Ctrl elsewhere; write `ctrl` or `meta` only for a key that is the
   same physical key on every platform. A combination is exact: a modifier
   held that it does not name makes it another combination (`backspace` is
   not heard with Shift held, `mod+z` not with Control on a Mac); only a
   punctuation key does not mind Shift, which many layouts need to type it
   (`?`). The label is the action's name as a menu says it.
3. **Displayed from one source** (owner 2026-12-10, C04). A menu entry, a
   tooltip, an sf-button and a `<kbd data-sf-shortcut>` take an action's id
   for their `shortcut` and draw the keys the registry holds, in the
   platform's words (⇧⌘Z on a Mac, Ctrl+Shift+Z elsewhere). The glyphs and
   the words come from one table (`core/js/shortcuts/keys.mjs`); nobody
   writes ⌘ or Ctrl in a string of their own.
4. **Logical order, any direction** (owner 2026-12-10). A combination reads
   Ctrl Shift Z under `dir="rtl"` too; the kbd group keeps the left-to-right
   order.
5. **Any keyboard layout, the printed key first** (owner 2026-12-10; desk
   return R1, 2026-12-11). The key a combination names is the key that
   prints it: `mod+z` is the key that types z on QWERTY, QWERTZ and AZERTY
   alike, wherever it sits. The physical key (`KeyboardEvent.code`) stands
   in only when the key pressed prints no character of that kind: a letter
   binding when it prints no Latin letter (Cyrillic, Greek, a Mac's Option
   glyph), so `mod+k` works where that key types «л»; a digit binding when
   it prints no digit (AZERTY's top row). Matching both at once made one
   press on QWERTZ, where Z and Y swap places, fit `mod+z` and `mod+y`.
6. **Scopes, innermost first** (owner 2026-12-10). `field` (a field
   element), `component` (a component's element), `region` (an area of the
   page) and `global`. A scope holds while the key's target is inside its
   element; the entry nearest the target wins, then the narrower scope, then
   the later registration. `when()` false passes the key on.
7. **Fields keep their typing** (owner 2026-12-10, after C04's rule of
   sf-button). While focus is in a field (an input that types, a textarea, a
   select, editable text), a key that types a character (`/`, `?`, a letter,
   Space, Shift with one of them) is never a shortcut; a named key alone
   (Escape, Enter, an arrow, F2) only for an entry of scope `field` on that
   field; a combination with Cmd, Ctrl, Alt or Meta is a command and runs
   there too.
8. **Reserved keys** (owner 2026-12-10). Keys the browser or the system
   keeps are refused, the page never hears them: Cmd/Ctrl+N, T, W and with
   Shift, Cmd+Q, Ctrl+Tab and Ctrl+Shift+Tab, Cmd+Tab, Cmd+Space, Alt+F4.
   Browser actions (Cmd/Ctrl+D, S, P, F, G, L, R, H, J, O, U, K, + − 0, F5,
   F11, F12) are taken over only with `overrides: 'browser'`. A combination
   that types on some layouts is not used: Ctrl+Alt+letter (AltGr), ⌥+letter
   on a Mac.
9. **Conflicts are caught** (owner 2026-12-10). One combination twice in
   one scope and element, a reserved key, a browser action without
   `overrides: 'browser'` and a typing combination are listed by
   `SF.shortcuts.conflicts()`; all but the browser action are said once each
   on the console (`[SIMAI Framework] SF.shortcuts: …`). Of two entries in a
   conflict the later one runs, never both.
10. **«?» lists them** (owner 2026-12-10). A page that opts in
    (`SF.shortcuts.enableHelp()`) opens the help sheet with «?» outside a
    field and Cmd/Ctrl+/ anywhere: an sf-modal with every entry by group,
    its scope and its keys. The sheet is a chunk of its own; a page that
    does not opt in does not fetch it.

## Numbers

The help sheet's spacing, from the spacing roles
([foundation-spacing-roles.md](foundation-spacing-roles.md)).

| Rule | Token | On | normal | compact | phone |
| --- | --- | --- | --- | --- | --- |
| 10, H6 groups | `--sf-space-1` | between groups | 16 | 12 | 12 |
| 10, H3 | `--sf-space-1/4` | a group's heading and rows | 4 | 4 | 4 |
| 10, H2 | `--sf-space-1/2` | an action's name and its keys | 12 | 8 | 8 |

## Released

The whole page, since core.runtime 1.82.0, component.kbd 1.8.0, sf-button
1.19.0 and sf-search 1.13.1; the pair `ui-ed1ebcc48f9f` (core.runtime 1.98.0)
carries it.

sf-editor (its own package) has its actions in the registry since 1.17.0:
fourteen entries `editor.<action>` in the `component` scope of its element.
Text being typed would take undo before the document's listener hears it, so
the editor hands such a key to `SF.shortcuts.handle(event)` on its way in; the
registry still decides which entry runs. Arrows alone, Enter, Escape and the
menu key stay in the editor (rule 1).

## Known gaps

- sf-input-rich and the composition inline editor still read their own keys
  by `event.key` in their handlers (undo, redo, bold, italic, link); they
  move to the registry with their own work.
- The menus' Cmd/Ctrl+B (`src/core/js/menu-view.js`: `isMenuShortcut`,
  `registerMenuShortcut`) opens and folds a menu from a document listener of
  its own. The code names no reason; it has rules the registry does not: one
  menu of the page takes the key, by priority, then the first in the page
  (the registry takes the later entry), a menu inside a drawer or a window
  does not, a field in focus keeps the key for bold (rule 7 lets a command
  through), and Control works beside Cmd on a Mac.
- The composition editor's overlay (`src/core/js/composition/overlay.mjs`:
  `shortcutMatches`, `runShortcut`) hears the `shortcut` of each action the
  host gives it (`⌥↑`, `⌘D`, `⌫`, or the notation) in its own listeners. It
  reads through the one parser, so the layout rule holds. The code names no
  reason; it differs from the registry in that `mod` is Cmd or Control on
  every platform, `⌫` is Delete too, of several overlays the one clicked last
  takes the key, and the keys of the canvas's frame are heard in the frame's
  document, where the registry has no listener.
- sf-search keeps a listener of its own for its `shortcut`; it reads through
  the one parser, so the layout rule holds, but its keys are not yet entries
  of the registry and the help sheet does not list them.

## Check

- `tests/shortcuts-registry.contract.test.mjs`: the registry, scopes, the
  field rule, conflicts, platforms, the layout rule, display by id, the
  public entry and the lazy help chunk.
- `tests/browser/shortcuts-registry.browser.mjs`: the built core with real
  keys on a Mac and on Windows, a Russian layout, a field, a conflict, two
  sf-buttons with one combination, the help sheet opening and closing, and
  the key order under `dir="rtl"`.
