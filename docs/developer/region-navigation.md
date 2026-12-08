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

## Focus

Focus goes to the `h1` of the new page: first one inside a part moved to the
slot host, then one inside the root. A moved component that has not drawn its
heading by then is waited for through its own `updateComplete` promise (every
Smart component has one), and focus moves when it resolves, if no newer
navigation has started. No timer is used. A moved element that offers no
`updateComplete` (its code is not on the page yet) leaves focus where it was,
which is what a page without an `h1` always did.

## Tests

- `tests/region-navigation.contract.test.mjs`: which elements are moved, which
  are removed, what is left alone.
- `tests/browser/region-navigation.browser.mjs`: the swap on the built Core, a
  slot host that moves its children like the admin frame among the cases.
