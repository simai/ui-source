# Composition regions

`layout.regions` and `layout.region` let one Composition Document declare
several named page areas. The normative text, fixtures and lock live in
`src/core/contracts/composition-regions-v1/`. Recipe 1.0.1, Document v1 and the
type-manifest v1 schema are unchanged; the two types are additive registry
entries.

```json
{
  "id": "shell",
  "type": "layout.regions",
  "slots": {
    "regions": [
      {"id": "top", "type": "layout.region", "props": {"name": "header", "landmark": "banner", "sticky": true}, "slots": {"default": []}},
      {"id": "body", "type": "layout.region", "props": {"name": "main", "landmark": "main", "placement": "center"}, "slots": {"default": []}},
      {"id": "side", "type": "layout.region", "props": {"name": "aside", "landmark": "complementary", "placement": "end", "label": "Related"}, "slots": {"default": []}},
      {"id": "bottom", "type": "layout.region", "props": {"name": "footer", "landmark": "contentinfo"}, "slots": {"default": []}}
    ]
  }
}
```

The author chooses region names. `header`, `main`, `aside` and `footer` are
ordinary values, not a Framework vocabulary; semantics come from `landmark`.
A region can narrow its accepted categories with `accepts` and its child count
with `min_items`/`max_items`. Array order is DOM, reading and keyboard order.
At container widths from 48rem, `start`, `center` and `end` regions sit side by
side; `block` regions span the row. Columns are logical and mirror in RTL.

`SF.Composition.describeRegions(normalizedDocument)` returns each region with a
digest of its canonical subtree, so a product can invalidate only outputs that
depend on the changed region. A Recipe template fills regions through ordinary
`insertSlot` points: a passed slot replaces defaults, a missing slot inherits
them, and `[]` empties the region.

## Page parts: one part at a time, where it is stored

A page layout is assembled from parts: the regions of a page, a section and the
site (owner decisions 2026-12-15 and 2026-12-16). An editor draws the whole
page and edits one part at a time, at the level the part is stored. The
storage seam is `simai.document-port` 1.1.0, capability `origin-levels`
(`src/core/contracts/ports/simai.document-port/1.1.0/kit/README.md`):

- the resolved document marks each region with its origin
  (`extensions["simai:area"]`), and every parent level carries the reader's
  rights there, so «Edit the header» shows only where the reader may save it,
  and otherwise the editor says at which level the part is changed and, when
  the host names them, which roles change it (roles, never people);
- `document.open-level {area}` opens the part's origin level as a port of its
  own; an edit in place is saved there, and the page's own value does not
  change. The answer may say how many pages show the part, for the warning
  «this change appears on N pages»;
- «Replace for this page» is a separate explicit command: the part is copied
  into the page's value and the save names it in `replace`; a save that would
  copy an inherited part without naming it is refused.

A part is named, in the editor's part switch, on «Edit <part>» and in
messages, by one rule:

1. the region's `label` in the document language, when it has one;
2. else the part word of its landmark: `sf.composition.region.part.banner`
   (Header), `.navigation` (Menu), `.main` (Content), `.complementary`
   (Sidebar), `.contentinfo` (Footer);
3. a `region` landmark always has a label (`region_label_required`);
4. a `none` region may not have one (`region_label_forbidden`): its `name` is
   shown as it is.

The part words are the Framework's editor words (owner `sf-composition`) in
every registered language: `partWordKeys()` and `partWordKey(landmark)` in
`src/core/js/composition/editor-words.mjs`, and
`editorFieldMessages()` without a manifest answers them. They differ from the
landmark option words (`sf.composition.layout_region.landmark.*`, «Main
content», «Navigation»), which name the accessibility role in a region's
settings. The editor marks a region's `label` field recommended
(`sf.composition.layout_region.label_recommended`) when two parts would get
the same word. Hosts read the words with the Framework and keep no copies.

Regenerate fixtures and the lock after an intentional contract change:

```bash
npm run composition:build
npm run composition:capabilities:build
npm run test:composition-capabilities
php src/core/contracts/composition-regions-v1/checks/digest-parity.php \
  src/core/contracts/composition-regions-v1/fixtures/regions.json
```
