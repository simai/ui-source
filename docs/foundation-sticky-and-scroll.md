# Sticky parts and scrolling

Part of the SIMAI Framework foundations standard (index:
[foundation-standard.md](foundation-standard.md)). The rules come from the
owner's decision of 2026-12-12 (question q-e7f8dcdc10; the decision number is
still to be given in ui-control `control/docs-review/decisions.md`), after the
study «Sticky parts without jerks» (ui-control
`control/studies/2026-12-12-sticky-scroll`), from C452 (popups move with the
browser, never by a script per frame) and from C420 (the admin shell), whose
«the document scrolls» this decision replaces. The reference for the admin
shell is the LiteLLM admin: the document does not scroll, the content is a
box with `min-height: 0; flex: 1; overflow-y: auto`.

## Rules

1. **The browser holds a sticky part** (q-e7f8dcdc10). A part that stays in
   place while something scrolls is `position: sticky` in the box that
   scrolls it, or stands outside that box altogether. No script writes a
   part's place in answer to `scroll` or `wheel`: with threaded scrolling the
   browser paints the scrolled frame before the script runs, so the part
   rides one frame with the content and jumps back. A script may decide
   *where* a part stands on choose, resize, content change and `scrollend`,
   and may follow the scroll for *state* only (a shadow, a «stuck» mark);
   popups keep C452 (CSS anchor positioning, the script as fallback read at
   rest).
2. **An admin shell scrolls its content, not the document** (q-e7f8dcdc10).
   The document does not scroll: the root is `overflow: hidden` and
   `overscroll-behavior: none`, and the frame is the window's height
   (`100dvh`). The menu and the header are fixed siblings of the work area,
   not sticky parts of a scrolling page. Only the work area scrolls, in its
   own box (`overflow-y: auto; min-block-size: 0`), with
   `overscroll-behavior-y: contain`: it keeps its own bounce at its edges and
   hands nothing on, so only it bounces and the menu and the header never
   move on scroll or overscroll. In SIMAI Framework this is `sf-admin-shell`
   (set admin); an admin layout of a product's own follows the same shape.
3. **The work area does the document's duties** (q-e7f8dcdc10). When the
   document no longer scrolls, its box must still: take the keys that scroll
   (PageDown, Space, arrows, Home, End) when nothing has the focus; scroll an
   anchor's target and a focused field into view with a step of room at the
   top (`scroll-padding-block-start` on the box, not on the root); come back
   to where it was on reload and Back (Chromium and WebKit restore only the
   document's scroll, not a box's), unless the page restores scroll itself
   (`history.scrollRestoration = "manual"`); print every page of its content
   (no window-high frame on paper). The phone menu is unchanged: it swaps
   with the work area under the top line.
4. **Code that reads the scroll asks which box scrolls** (q-e7f8dcdc10). A
   part that saves, restores or watches the scroll uses the box that
   scrolls it (`scrollerOf(node)`, `core/js/reading-position.js`), with the
   document only when no box does; it never assumes `window.scrollY`. A
   `scroll` listener on the window without capture hears the document alone;
   one that must hear a box listens on the box, or on the document with
   `capture: true`. A sticky data head inside the work area sticks at
   `inset-block-start: var(--sf-admin-shell-stick, 0)`, which the shell gives
   as 0.
5. **Content sites keep the document as the scroller** (C420 for the rest,
   the study's recommendation 5). A page that is not an app shell scrolls the
   document, never `html, body { height: 100% }` with the body scrolling;
   one sticky level per job (no sticky part inside a sticky column); a box
   that scrolls inside the page and holds sticky parts gets
   `overscroll-behavior: contain`.

## Numbers

No token. The rule is about which box scrolls; the values it uses are
CSS keywords and `100dvh`. `--sf-admin-shell-stick` (set admin) is 0.

## Pending

- `sf-admin-shell` on ui-admin `fix/sticky-content-scroll` (rules 2, 3):
  the root mark `data-sf-admin-shell`, the work area as the one scroll box,
  the key, restore and print duties, the probe
  `package/tests/browser/admin-shell-content-scroll.browser.mjs`.
- Region navigation and block refresh keep and bring back the scroll of the
  box that scrolls the region (rule 4), `SF.RegionNavigation.scrollPosition()`;
  `sf-fab` watches and scrolls the box it stands in (rule 4); this branch,
  ui-source `fix/sticky-content-scroll`.

## Known gaps

- The sf-editor block bar (ui-editor), the sf-editor-content quick toolbar
  (ui-pro), the composition overlay and the inline editor toolbar (Core) place
  themselves by a script on `scroll` (rule 1); the study lists the change for
  each. They are their components' own work.
- `sf-header-site` reads `window.scrollY` on a window listener (rule 4). It is
  a site header, used on content sites where the document scrolls, so it is
  right there; inside an app shell it would not see the scroll.
- `sf-admin-menu`'s `.sf-admin-nav` is sticky at the top of its own frame. In
  `sf-admin-shell` that does nothing (its column does not scroll); it is kept
  for a product page that still scrolls the document around the menu
  (Larena's admin until it moves to rule 2).
- A real rubber-band cannot be reproduced headless: the engines do not bounce
  on synthetic wheel events, and the overscroll spec keeps a bounce's visual
  shift out of `getBoundingClientRect()`. Rule 2 holds the bounce by layout
  (the menu is not in the box that bounces); the probe proves that no scroll
  reaches the document and that the fixed parts keep their box frame by
  frame, not what a trackpad's bounce looks like.

## Check

- ui-admin `package/tests/browser/admin-shell-content-scroll.browser.mjs`:
  Chromium, Firefox and WebKit at 1440, 768 and 390, three loads; the bar,
  the menu and the phone top line keep their box on every frame of a wheel
  scroll and of wheel past both edges, the document stays at 0, the work area
  scrolls; keys, anchor, focus, a sticky head, reload, print and the phone
  menu (rules 2, 3).
- `tests/region-navigation.contract.test.mjs` (rule 4: the scroll kept and
  brought back is the region box's); `tests/browser/region-navigation.browser.mjs`
  holds Back bringing the scroll back where the document scrolls. A browser
  case with the region inside a scrolling box is still to be added.
