# Region navigation

`SF.RegionNavigation` (Core, `src/core/js/region-navigation.js`) moves between
pages of one shell by asking for one region of the page and swapping it, instead
of loading the page. The wire is `simai.interface-fragment` (region-navigation,
full-load-fallback, history-markers); this page is about what the page writes.

## Turning it on

```js
SF.RegionNavigation.enable({
  region: 'content',                     // the region asked for (default)
  root: '#admin-content',                // where it stands on the page
  header: 'X-Product-Region',            // the request header that asks for it
  revisionMeta: 'product-shell-revision',// <meta name> holding the shell's revision
  scope: '/admin',                       // only addresses under this path
  slotHost: '#admin-shell',              // optional, see below
});
```

The host answers `{region, html, title, assets, shell_revision, url}` as JSON.
Any other answer is a full load. After a swap the children of `root` are the
region html, the title is the answer's, focus is on the page's `h1`, and the
document hears `sf-region-load`.

## Parts of the page outside the region: `slotHost`

A frame may keep a part of every page outside the region root. In the admin
frame the page head is a child of the frame element, named by a slot, and the
frame places it:

```html
<sf-admin-shell id="admin-shell">
  <sf-admin-menu slot="menu">…</sf-admin-menu>
  <sf-header-page slot="head" data-sf-region-slot heading="Orders"></sf-header-page>
  <div id="admin-content">…the region…</div>
</sf-admin-shell>
```

Navigation that replaces the children of `#admin-content` cannot reach that
head. With `slotHost` it can. The rule has one mark, `data-sf-region-slot`,
written by the page on each such part, in the full page and in the region html
alike:

```json
{"region": "content", "shell_revision": "…", "title": "Customers",
 "html": "<sf-header-page slot=\"head\" data-sf-region-slot heading=\"Customers\"></sf-header-page><sf-view-list>…</sf-view-list>"}
```

During the swap, when `slotHost` is set and found on the page:

1. Every element marked `data-sf-region-slot` inside the slot host and outside
   the root is removed. The host may have moved it deeper into itself; it is
   found wherever it stands. So a page whose html brings no head does not keep
   the head of the page before it.
2. Every top-level element of the region html that carries the mark and a
   `slot` attribute is appended to the slot host as its child, in the order
   written. The slot host's own code places it (`sf-admin-shell` watches its
   children and moves a late one to its area).
3. The rest of the region html becomes the children of the root, as always.

What is never touched: an element without the mark. The menu, the alert bar and
any other part of the frame name a slot too, and stay, whatever the region html
holds. Only top-level elements of the region html are looked at; a marked
element deeper in it, or one that names no slot, is content.

Without `slotHost` (or when the selector finds nothing) none of this happens:
a marked element is content like any other and goes into the root.

The answer contract does not change: these parts travel inside `html`.

## Scroll

A new page starts at the top, and Back and Forward bring back the scroll of
the entry, of the box that scrolls the region: the root itself when it
scrolls, else its nearest scrolling ancestor (an admin shell's work area,
`sf-admin-shell`), and the document only when no box does
([foundation-sticky-and-scroll.md](../foundation-sticky-and-scroll.md),
rule 4). `SF.RegionNavigation.scrollPosition()` answers that scroll now;
block refresh keeps it in the entry it leaves.

## Focus

Focus goes to the `h1` of the new page: first one inside a part moved to the
slot host, then one inside the root.

A moved part often has no heading yet when the swap ends. With a view
transition the browser lets a Smart component draw before the swap is reported;
without one (the device's reduced motion, the site's own stop-motion, a browser
without view transitions) the swap is synchronous and the component draws a
microtask later; and a component whose code is not on the page yet (the first
page had no head) draws only when it is defined. So every custom element among
the moved parts is waited for, never with a timer:

1. `customElements.whenDefined(tag)`, when the tag is not defined yet;
2. then what the element itself offers: the Smart base's `whenRendered()`
   (it resolves on the element's own first `sf-after-render`), or another
   library's `updateComplete` promise. A Smart component has no
   `updateComplete`.

The element's own render is meant. `sf-after-render` bubbles, and a Smart
element inside a part (a button in a page head) draws before the part does
whenever the part's sheet is still on the way: the part's `h1` is in the
document by then and held out of view, so it takes no focus. `whenRendered()`
does not end on such a render, and a `focus()` that did not land is not counted
as the move: the next element to draw tries again.

When a waited element has drawn and a moved part now holds an `h1`, focus moves
to it, provided no newer navigation has started and focus is still where the
swap left it or has fallen to the body (the element that held it was redrawn,
as a menu does with its current link); a person who has already moved to
another element is not pulled back. Until
then focus is on the root's `h1` when the region has one, otherwise where it
was. A page with no `h1` in a moved part or in the root leaves focus where it
was, as it always did.

## Tests

- `tests/region-navigation.contract.test.mjs`: which elements are moved, which
  are removed, what is left alone.
- `tests/browser/region-navigation.browser.mjs`: the swap on the built Core, a
  slot host that moves its children like the admin frame among the cases; its
  head is an element on the real Smart base, with and without reduced motion,
  defined before the swap and after it.
