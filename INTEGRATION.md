# Integration: dated aliases (core/1.3-aliases)

Standard simai.smart-component 1.3.8 §16.20 (and §8, §16 items 6, 7, 13, 26,
32, 41), vocabulary 1.1.5 §9. This branch adds the alias shim as new modules
and does not touch files that other branches own. Two files need one edit
each to wire it in; the exact patch is below (`git apply --check` passes on
origin/main `5100227`).

## What this branch adds

- `src/core/js/alias-table.js` — reads and checks a component's
  `aliases.json` (`readAliasTable`, `aliasExpired`, `propertyOf`). Pure data.
- `src/core/js/aliases.js` — the runtime: `SF.aliases.install(element, table,
  {signal, adapters, tag})`, `uninstall`, `dispatch`, `of`, `read`,
  `expired`, `strict`.
- `src/core/js/deprecations.js` — `noteDeprecated` also keeps `tag`, `since`,
  `remove_after`, `expired` when given (undated records keep their shape),
  and prints an expired name once without an opt-in.
- `tests/aliases.contract.test.mjs`, `tests/browser/aliases.browser.mjs`,
  `tests/fixtures/aliases-vocabulary-1.1.5.json`.

Without the patch the modules already work for anyone who imports
`aliases.js`; with it every page has `SF.aliases`, and every Smart element whose
class declares `static aliases` installs its table on its first connect.

## The patch (owners: core/1.3-first-paint for index.js and smart-base.js)

```diff
--- a/src/core/js/index.js
+++ b/src/core/js/index.js
@@ -1,5 +1,6 @@
 import './public-path';
 import './internal.js';
+import './aliases.js';
 import './rule';
 import './mask';
 import './composition/index.mjs';
--- a/src/core/js/smart-base.js
+++ b/src/core/js/smart-base.js
@@ -1,5 +1,6 @@
 import { noteDeprecated } from './deprecations.js';
 import './internal.js';
+import { installAliases } from './aliases.js';
 import { html, nothing, render } from "lit";
 import {createRef} from "lit/directives/ref.js";
 import {Directive, PartType, directive} from "lit/directive.js";
@@ -442,6 +443,13 @@
     this.captureSlotTemplates();
     this.__sfSourceCaptured = true;
     this._isMounted = true;
+    // Dated aliases (standard 1.3.8 §16.20): the component's aliases.json,
+    // installed once per element and kept while it is detached, so a page
+    // that moves it keeps its old names. Before onConnected, so the old
+    // attributes in the markup have filled the new ones when it draws.
+    if (this.constructor.aliases && !this.__sfAliases) {
+      this.__sfAliases = installAliases(this, this.constructor.aliases, {tag: this.localName});
+    }
     this.onConnected();
     // A component chooses its words when it draws and would otherwise keep
     // them for ever: changing the page's language used to mean reloading it.
```

Why there:

- `index.js`: beside `internal.js`, so `SF.aliases` exists before any
  component bundle runs. Every bundle carries its own copy of the module; the
  state is on `SF.__aliases` and the first copy's API stays, so the order of
  bundles does not matter.
- `smart-base.js`: before `onConnected()`, so old attributes in the markup
  have filled the new ones when the component first draws. Installed once per
  element and kept while it is detached (a page that moves an element keeps
  its old names); nothing leaks: per element state is in a WeakMap and the
  wrappers are own properties of the element. When the instance scope of
  §7.7 lands, pass its signal: `installAliases(this, table, {tag, signal:
  this.scope.signal})` — aborting it uninstalls.
- `emitComponentEvent` and every component's own `this.dispatchEvent` need no
  change: the element's `dispatchEvent` is wrapped, so a component that still
  sends an old name sends the new one first, and a component that sends the
  new name has the old ones follow.

## For the build and the converter (control/smart-architecture/migration)

- The build sets `static aliases` on a component class from its
  `aliases.json` (the converter's `migration/out/<folder>/aliases.json`), as a
  list or `{tag, aliases: [...]}`. Rows: `{from, to, kind:
  event|setting|attribute|action|value, since, remove_after, mode?:
  same-detail|detail-adds|split}`.
- Two optional fields the converter should write where it knows them:
  - `when: {<detail field>: <value>}` on event rows that fold several old
    names into one new name by detail (modal:after-hide and modal:after-show
    → change `{minimized}`). Without it such rows are refused
    `needs-when`, because each old name would be sent on every new event.
  - `setting` on `value` rows: the attribute the value belongs to.
- `split` rows need a detail adapter, passed by the component
  (`install(el, table, {adapters: {<old name>: (newDetail, newName) =>
  oldDetail | undefined}})`); without one they are refused `needs-adapter`.
- A refused row never throws; `install` answers `{installed, refused:
  [{from, to, kind, reason}]}`, and a build or a lint can run
  `readAliasTable` to fail early.

## Decisions to know

- **Expiry.** After `remove_after` (the last promised day, whole, UTC) an old
  name is `expired`: still delivered in 1.x, noted `expired: true`, warned
  once without an opt-in. A date passing must not break a running page
  between deploys; the release whose sweep deletes the row is the removal.
  `<html data-sf-aliases="strict">` or `SF.aliases.strict = true` rehearses
  the sweep: expired events are not sent, attributes not mapped, properties
  read `undefined`, methods throw.
- **What a use is.** For an event, a listener touching the old event (detail,
  target, currentTarget, composedPath, preventDefault, stop…), counted once
  per dispatch, one record per name. No global prototype is patched to
  track listeners (stand 18 patched `EventTarget.prototype.addEventListener`);
  a listener that touches nothing is not noted.
- **Members the browser owns** (`title`, `blur`, `spellcheck`, `remove`, …)
  are not shadowed as properties or methods unless the component already
  overrides them; the attribute alias still works.
- **Read-only settings.** Today's base exposes settings as getters over their
  attributes; an old property writes such a setting through its attribute.

## Proof on this branch

- `node --test tests/aliases.contract.test.mjs` — 26 tests: stand 18's
  alias suite (both names, order, one detail, shared cancel both ways, facts,
  journal shape and count, native close, expiry, strict, two module copies)
  plus promotion of today's old names, when/adapters, attributes both ways,
  markup at install, properties, native members, values, actions, expiry of
  members, uninstall and abort, re-install, table checks, the UTC day.
- `PLAYWRIGHT_BROWSERS_PATH=… node tests/browser/aliases.browser.mjs` — 19
  checks on the published pair 5.20261025.1053: sf-accordion click (new
  first, old once, one detail), sf-menu press refused through either name
  (browser does not navigate), journal beside the pair's own notes, setting
  and action aliases on the real element including the MutationObserver
  path, expiry and strict, uninstall.
