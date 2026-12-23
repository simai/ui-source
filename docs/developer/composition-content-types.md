# Composition content types

Page content is a Composition Document with the profile `structured-content`
(content standard, owner's decision 2026-10-31). It shares the Document v1
schema, ids, validation, canonical form and digest with a layout; the content
types are additive entries of `composition-types.v1.json`, each at 1.0.0. The
Recipe contract and its digest are unchanged.

```json
{
  "schema": "simai.composition.document",
  "schema_version": 1,
  "id": "guide",
  "profile": "structured-content",
  "root": {
    "id": "root",
    "type": "content.document",
    "data": {"title": "Getting started"},
    "slots": {"default": [
      {"id": "a", "type": "content.alert", "props": {"status": "warning"}, "data": {"title": [{"type": "text", "value": "Before you start"}]},
       "slots": {"default": [{"id": "a1", "type": "content.paragraph", "data": {"content": [{"type": "text", "value": "Save your work."}]}}]}}
    ]}
  }
}
```

A node is a call: `data` is its content, `props` its parameters, written only
when they differ from the default. Where a SIMAI Framework component has a word
for a parameter, the type uses it; elsewhere Docara's names stand.

| Type | Data | Props | Slots | Draws with |
|:---|:---|:---|:---|:---|
| `content.document` | `title`, `page` (size, orientation, margins; paged outputs only) | | `default` | `article`, the title an `h1` |
| `content.list` | | `ordered`, `start` | `items`: `content.list-item` | `ul` / `ol` |
| `content.list-item` | `content` (inline) | | `default`: nested blocks | `li` |
| `content.quote` | | | `default` | `blockquote` |
| `content.code` | `code` | `lang`, `title`, `numbers` | | component `highlight` (`pre > code`, `data-lang`, `data-lines`) |
| `content.divider` | | | | component `contentDivider` (`hr.sf-divider`) |
| `content.table` | `rows` (cells inline), `caption`, `spans` (merged cells, 1.4.0) | `header` (row, column, both, none), `align`, `widths` (paged outputs only), `look` (frame, stripe; 1.4.0) | | utility `table-frame` |
| `content.figure` | `src`, `alt`, `width`, `height`, `caption` | `ratio` (auto, 1/1, 4/3, 3/2, 16/9, 21/9), `fit` (cover, contain) | | component `figure` |
| `content.alert` | `title` (inline) | `status` (neutral, info, success, warning, error), `appearance` (default, outlined, flat) | `default` | component `alerts` (sf-alert's classes) |
| `content.details` | `summary` (inline) | `open`, `layout` (surface, lines) | `default` | native `details`: opens with no script |
| `content.tabs` | `label` | | `tabs`: `content.tab` | component `tabs` (`.sf-tabs`) |
| `content.tab` | `label` | | `default` | a `.sf-tabs-main-tab` panel |
| `content.steps` | | `current`, `layout` (timeline, list) | `steps`: `content.step` | component `procedure` |
| `content.step` | `title` (inline) | `kind` (default, done, current; 1.4.0) | `default` | `.sf-procedure-step` |
| `content.grid` | | `columns` (1-4), `gap` (0-4) | `default` | `grid` and `grid-col-*` utilities, one column on a phone |
| `content.card` | | `variant` (default, plain) | `default` | component `card` |
| `content.media` | `src`, `alt`, `width`, `height` | `side` (left, right), `ratio` | `default` | `grid` utilities and component `figure` |
| `content.file` | `href`, `value`, `label`, `mime`, `size` | | | component `download-file` (`a.sf-download-file[download]`) |
| `content.html` | `markup` | | | the html@1 subset of sf-rich-text |
| `content.diagram` | `source` | `engine` (mermaid), `title` | | a renderer the host registers |
| `content.math` | `source` (TeX) | `label` | | a renderer the host registers |
| `content.outlet` | | | | where a layout draws the page's content |
| `content.page-break` | | | | an empty, hidden `div[data-sf-page-break]`; a new page in the paged outputs |
| `content.signatures` | `title` (inline), `parties` (role, name, position, date, signature, seal) | | | `grid` utilities, one column per party |

Inline content (`content`, `title`, `summary`, `caption`, table cells) is the
inline model of `content.paragraph` (inline model 1.4.0): text runs with
`strong`, `em`, `code`, `strike` (`<s>`), links of text runs and breaks, the
soft line break `{"type": "break"}` (`<br>`), the inline component atoms and
the form field `{"type": "field", "ref", "value"?, "label"?, "marks"?}` (see
[Business documents](#business-documents-contract-edition-11)). Every link and every image
source follows the Document's URL rule (relative, a fragment, http(s), mailto,
tel); anything else is `unsafe_url`. A picture's `src` and a file's `href` may
instead hold a media reference, `media:<id>` (see
[Media references](#media-references)).

A paragraph with nothing to read prints nothing (conformance kit 5.0.0,
edition 1.4.0): a `content.paragraph` with no inline node, or whose inline
nodes are only text runs of white space (ASCII white space and the no-break
space U+00A0, in any marks) and soft breaks, draws no `p` and no node in its
place. Drawn for an editor (`options.editing`, or an editor's canvas:
`options.unknown: 'placeholder'` or `preview: true`) it stays, so it can be
typed in. A port of the renderer (Larena Layout) prints the same.

A step's own `kind` (`content.step` 1.4.0, conformance kit 6.1.0, edition
1.6.0) draws the procedure's markers: `done` the complete one
(`sf-procedure-step--complete`), `current` the current one
(`sf-procedure-step--current`, `aria-current="step"`), `default` the plain
one. It wins over what the steps' `current` says for that step; a step
without a kind follows `current` as before. A Markdown export reports the
kind it cannot write, as any field it does not write.

The first block of a section, an area or a column has no block-start margin,
and its last block no block-end margin, whatever the block (a heading, a
paragraph, a note): the container's own padding alone sets its edge
(`core.styles`, composition sheet). Between the blocks the gap rules. In the
block flow of an area, a column, a grid cell or a section without a frame, an
element block (a button, an icon button, a badge, an icon, a submit button)
keeps the text's block space below it, and the gap of one group of buttons
(`--sf-space-1/3`, 8 px) before another element block: any other block after
it (a paragraph, a note, code, a table, details, steps, a card, a divider)
stands as after a paragraph. A table (`content.table`, both looks) keeps the
same text block space below it there. A host's own classes on the block (an editor's
node and selection classes) do not change it.

One pair of edges is left to the blocks (`core.styles` 1.31.0): the outer
edges of a Document drawn embedded (`options.embedded`, below) in a host's
page. When the first section has `padding_y: 0` on every screen, no
background and no frame (`width: full`, no columns or gap), the first block of
the Document keeps its own block-start margin, so it stands under the host's
title as plain text does; the same section last, the last block keeps its
block-end margin. An area at that edge counts when it has no `padding`. The
edges between stacked sections and areas stay cleared, and so do those of a
main `layout.region`, of a page in a `content.outlet` and of a page that is
not embedded. An editor's canvas draws embedded, so it shows the same space.
A block with no outer margin of its own (code) still has none.

No rendered HTML carries a `style` attribute: a `content.table` column aligned
`center` or `end` puts the text-align utility class (`text-center`,
`text-end`) on its cells, which the `table-frame` sheet honours from the first
paint (`content.table` 1.0.1). `style` is a forbidden key anywhere in a
Document (`executable_or_secret_field_forbidden`), as `class` is. A Document
whose `profile` is unknown gets one `profile_unknown`; its nodes are then not
checked against a profile.

## A block of another source: content.foreign

`content.foreign` 1.0.0 (2026-11-10) keeps a block a converter cannot map:
data `{source: markdown|editorjs|html, raw, hash?}`, no props, in both
profiles. `raw` is at most 200 000 characters: the exact source slice for
Markdown and HTML, the block's JSON for Editor.js. `hash` is
`sha256:<64 hex>` of `raw` as UTF-8: `validate` checks its form, `normalize`
writes a missing one and reports a mismatch as the notice
`foreign_hash_mismatch`; `render` reports it as a diagnostic and draws nothing
for that block. A preserved block is kept, never dropped (owner decision C75,
2026-11-11): under `unknown: 'placeholder'` (an editor's canvas) it is shown
as the inert `sf-composition-unknown` plate with the source name, and for
Editor.js the tool name, as escaped text; on a public page it draws nothing
and `render` returns the notice `preserved_not_shown` (`node:<id>`, `source`)
for each such block, so a site build can warn. `raw` is never parsed into markup and never becomes
`content.html`.

## Conversions

Three lazily loaded core modules convert structured content; each call
returns `{value, losses: [{code, path, what}]}` and reports every loss
(`not_expressible`, `form_normalized`, `docara_alert_title_required`,
`foreign_hash_mismatch`), under the guarantee table of the standard
`simai.composition` 1.0.0:

- `composition/html-value.mjs`: `fromHtml(html)` and `toHtml(document)`, the
  html@1 value of `sf-input-rich` and the model; for every valid stored value
  `v`, `toHtml(fromHtml(v).value).value === v`. Cleaning a value is
  idempotent: inside a block's inline run, white space becomes one space; a
  space at the start or end of the run, after or before a line break, or after
  another space (in any format) is dropped; empty runs go; and these steps
  repeat until a pass changes nothing, so a stored value cleaned again is the
  same bytes.
- `composition/markdown.mjs`: `fromMarkdown(text)` and `toMarkdown(document,
  {ids})`, structured content and single text areas in Docara's authoring
  form (CommonMark, GFM tables and strike, `:::alert {type=warning}` and the
  other Docara directives, inline `:kbd[K]`, `:badge[…]{…}`, `:icon[…]{…}`).
  Docara's alert words are mapped (`type` and `status`, `variant` and
  `appearance`, `clear` and neutral, `danger` and `error`, the first heading
  and `data.title`); a block the model cannot hold exactly is kept as
  `content.foreign` with its source text, so a page read with no
  `form_normalized` loss prints back to the same bytes. The Markdown spelling
  of that block is `:::preserved {source=markdown|editorjs|html}` around one
  fenced block (C75); there is no `:::foreign` alias. On the way out the
  whole text is read back: a foreign Markdown block is written as it came only
  while it reads back as itself beside its neighbours, otherwise in the
  `:::preserved {source=markdown}` carrier (reported); any other difference is
  reported, never silent. A carriage return inside a foreign raw is reported,
  since Markdown line ends are LF. `content.media` is written as its picture
  and then its blocks, `content.file` as a link to the file (its label, or its
  address); both are reported, since the layout beside the picture and the
  file's type and size have no Markdown place. Any key a printer does not
  write is reported by name: a card's title and action, the document locale
  and extensions, a node's extensions, an inline extension key on a run (the
  run's text is written). The fixtures of document export
  (`tests/fixtures/document-export`, written by
  `scripts/generate-document-export-fixtures.mjs`) hold the content matrix and
  thirteen Documents with the Markdown each prints to.
- `composition/editorjs.mjs`: `fromEditorJs(output)` and `toEditorJs(document)`;
  the standard tools map to content types, any other block is kept as
  `content.foreign`, and a node a standard tool cannot bring back unchanged goes
  out as the tool `sf-<type>` carrying the node, so SIMAI -> Editor.js -> SIMAI
  is equal including ids.

## Rules beyond a type's schema

- `content.list-item`, `content.tab` and `content.step` stand only in their own
  parent (`content_parent_invalid`).
- A layout holds at most one `content.outlet` (`outlet_duplicate`); the outlet
  is a `ui-layout` type only.
- `content.html` is the explicit escape hatch: its markup is cleaned at render
  by the one html@1 rule (`src/core/js/composition/html-subset.mjs`, which
  sf-rich-text re-exports): `p h2 h3 h4 strong em a[href] ul ol li blockquote
  br`, nothing else, no attribute but a safe `href`. Its key is `markup`:
  `html` is refused anywhere in a Document. A converter never produces it by
  accident: it is written only when an author asks for raw markup.

## Pasting into structured content

html@1 is a stored type and does not grow: a value never holds `pre` or
`table`. A structured-content editor reads a paste with the subset's paste
profile, which is html@1 plus two blocks it maps to its own types instead of
flattening them into paragraphs:

```js
import {cleanTree, parseHtml, treeFromDom} from 'core/js/composition/html-subset.mjs';
const blocks = cleanTree(treeFromDom(template.content), {mode: 'value', profile: 'paste'});
// html@1 blocks (p, h2-h4, blockquote, ul, ol) and:
// {type: 'pre', text}                  -> content.code {data: {code: text}}
// {type: 'table', caption, rows, spans} -> content.table {data: {caption, rows, spans}}
//   rows: [{head, cells: [{header, leaves, covered?}]}]; a head row or header
//   cells suggest props.header 'row' or 'column'; rowspan/colspan give spans
//   [{row, column, rows, columns}] over a rectangular grid whose covered
//   cells are empty (covered: true), clamped to their row group
```

- `pre` (and `listing`) keeps its text with its line breaks and indentation; a
  `<br>` is a line break, the newline right after `<pre>` and trailing blank
  lines are dropped, marks inside are dropped (code is text).
- A simple table: `thead`, `tbody`, `tfoot` or rows straight in the table,
  cells `th` and `td`, an optional `caption`. A cell's content is the subset's
  inline leaves (strong, em, safe links); its paragraphs and list items are
  lines of it. `colspan` and `rowspan` are not read. A row with no text is not
  kept, nor a table without one.
- Everything inside is cleaned by the one rule: the same marks, the same href
  check, `script` and the other dropped elements go with their content.
- A `pre` or a `table` inside a list item, and a table inside a cell, are read
  as html@1 reads them.
- `serialize` writes the two blocks in html@1 terms (the lines of one
  paragraph, a paragraph per cell), so its output is still the subset; a
  profile other than `html` or `paste` throws `rich_text_profile_unknown`.

The mapping to Document nodes is the editor's: the content model's limits
(1000 rows, 50 cells, 200000 characters of code) apply there.

## A file to download

`content.file` (1.0.0, after the first edition) is a file a reader downloads;
`content.media` is a picture that stands in the page. Its data is the shape
the SIMAI Framework already uses for a stored file (the property-view `file`
type, sf-image-field's value):

| Key | | Meaning |
|:---|:---|:---|
| `href` | required | the address the file is fetched from; the Document's URL rule, else `unsafe_url`; or a media reference `media:<id>` ([Media references](#media-references)) |
| `value` | | the host's own reference to the stored file (an id, a key); stored, never drawn |
| `label` | | the name shown; without one, the last part of `href`, decoded, without its query and fragment |
| `mime` | | the media type, lowercase `type/subtype` with no parameters (`application/pdf`) |
| `size` | | bytes, a whole number |

```json
{"id": "report", "type": "content.file", "data": {"value": "file-42", "href": "/files/report.pdf", "label": "Annual report.pdf", "mime": "application/pdf", "size": 1468006}}
```

It draws sf-download-file's row as static HTML, with no script: an
`<a class="sf-download-file" href download type>` holding the icon of the
file's kind, the name and the size. The size reads in the Document's
`locale` by the rule sf-image-field uses (`composition/file-size.mjs`):
`1.4 MB` in English, `1,4 МБ` in Russian; another language takes its own
digits and the English unit words. The icon follows the media type:
`picture_as_pdf`, `image`, `movie`, `audio_file`, `folder_zip` (archives),
`table_chart` (spreadsheets and CSV), `slideshow` (presentations),
`description` (text and documents), else sf-download-file's own `download`.
The table is exported from `composition/file-size.mjs` as `FILE_ICONS`
([pattern, icon] pairs, the first match wins) with `fileIcon(mime)`, so an
editor that draws the same row takes the same icon without keeping a copy.
Its editor manifest has two text fields, `label` and `href`.

## Diagram and math

A diagram engine and a TeX typesetter are runtimes the SIMAI Framework does not
carry, so `content.diagram` and `content.math` are registered types: their
renderer kind is `registered` and the host supplies it, loading its assets on
demand (`composition/diagram`, `composition/math` are listed in the render
result's `assets`).

```js
const registry = SF.Composition.extendRegistry([], {
  'content.diagram': ({ node }) => drawDiagram(node.data.source, node.props),
  'content.math': ({ node }) => typeset(node.data.source, node.props),
});
const { html } = await SF.Composition.render(document, { registry });
```

Without one, `render` reports `renderer_unavailable` for the node and draws
nothing in its place.

## The page in a layout

`layout.region` names an area of a layout whose nodes are the layout's own; it
does not stand for a Document that comes from elsewhere. `content.outlet` does:
one layout serves many pages, and a page's author cannot change the layout.

```js
const { html } = await SF.Composition.render(layout, { content: pageDocument });
```

The page Document must be `structured-content` (`outlet_content_invalid`
otherwise); it is validated and rendered with the same registry, its
diagnostics are reported under `$.content`, and its assets join the layout's.
An invalid page draws nothing in the outlet.

## Drawing on a host's canvas

`layout.page` is the Document's main landmark: `render` draws it as `<main>`,
and a `layout.region` with `landmark: main` as `<main>` too. A host that shows
the Document inside its own page -- an editor's canvas, a preview pane --
already has a `main`, and a second one nested in it is an accessibility error
(`landmark-main-is-top-level`, `landmark-no-duplicate-main`). Such a host
renders embedded:

```js
const { html } = await SF.Composition.render(document, { registry, options: { embedded: true } });
```

Embedded, `layout.page` and a main region are drawn as `<div
data-sf-composition-landmark="main">` with the same id, children and classes;
every other element, the digest and the diagnostics stay as they are. The
default, `embedded: false`, is what a publishing host keeps. Anything but a
boolean throws `composition_embedded_invalid`. A layout's page content in a
`content.outlet` is drawn with the same option.

## Layout styles

`layout.columns` lists the asset `composition/layout`. Its styles are part of
`core/css/core.css`: a page that loads the core sheet draws the columns side
by side -- as many as `data-composition-columns` says, one where the columns
are set per screen, with the type's gap. The `grid`, `gap-*` and `grid-col-*`
utilities the renderer also prints are brought by the Loader where it runs and
win over the core sheet (it stands in the `sf.base` layer), so a column count
per screen applies there. A host needs nothing else for `composition/layout`.

## Text areas in a layout

For the one block editor (owner, 2026-11-03) a page keeps layout and content
in one Document: the author writes in `layout.area` nodes, and a page may
hold several. A text area takes content and Smart blocks (`categories:
content, smart`), not layout, and draws a plain `<div
data-sf-composition-area>`. Its `padding` (0 to 8) and `hidden` are layout
parameters held per screen and printed as SIMAI Framework utilities, never
inline styles:

```json
{"id": "main", "type": "layout.area", "props": {"padding": {"xs": 2, "lg": 4}, "hidden": {"md": true, "lg": false}}}
```

draws `<div class="md:hidden lg:block p-2 lg:p-4" data-sf-composition-area=""
data-sf-composition-id="main">`. Which nodes an author may write in is the
host's right to grant; the editor reads `layout.area` (capability
`content-area`) as the places it offers. `content.outlet` stays for a layout
that draws a separate page Document. The rules of layout parameters, own
modifiers, named places, site blocks and data are in
`block-author-guide.md`.

## Editor manifests

Each type with parameters has an editor manifest
(`composition-editor-manifests.v1.json`): one field per parameter with its
`key`, `plane`, `choices`, `default` and `visibility`, each mapped to one
published field kind (choice, integer, text, toggle). Every data field a type
requires has a field, so a parameters form drawn from the manifest alone is
complete: `content.figure` and `content.media` offer `src` (a text field up to
2048 characters; `validate` applies the Document's URL rule) beside `alt`.

## Business documents (contract edition 1.1)

Edition 1.1 of the Composition contract (`simai.composition` 1.1.0,
2026-12-04) is additive: the Document stays `schema_version` 1, each changed
type takes a minor version, and nothing valid before becomes invalid. It holds
what a contract, an invoice or an act needs for a server export to DOCX and
PDF (requested by Mirai24).

- **Form field** (inline model 1.4.0). `{"type": "field", "ref":
  "customer.name", "value": "Romashka LLC"}` is the value of the host form's
  field `ref` written into the text; without `value` the field is not filled
  and `label` (or the blank `________`) stands in its place. `ref` is letters,
  digits and `. _ : / -`, up to 200 characters; `value` 1 to 10000
  characters; `label` 1 to 200. It takes marks, never stands inside a link,
  and is one caret stop in an editor, like an inline component. It replaces
  the interim node extension `mirai:fields`. Render draws
  `<span data-sf-field="<ref>">` with the value; one not filled also
  `data-sf-field-missing` in `color-on-surface-variant`.
- **`content.signatures`**. `parties` (1 to 20): `role` (plain text), `name`,
  `position`, `date` (inline, so a field can stand there), `signature` and
  `seal` (`{src, alt}`; `src` an address or a media reference; the registry's
  schema itself refuses `data:`, `javascript:` and `vbscript:` there). A party
  holds at least one of these. A paged output keeps the block on one page.
- **`content.page-break`** starts a new page in the paged outputs; the screen
  keeps an empty, hidden mark.
- **Page settings**: `content.document` `data.page` = `{size: A3 | A4 | A5 |
  Letter | Legal, orientation: portrait | landscape, margins: {top, right,
  bottom, left}}`, whole millimetres 0 to 100. The screen ignores them.
- **Column widths**: `content.table` `props.widths`, one relative weight
  (1 to 100) per column, exactly as many as the longest row has cells
  (`table_widths_count` otherwise), for the paged outputs; the screen table stays
  automatic, since a renderer writes no `style`.
- **Merged cells and the look** (`content.table` 1.4.0, edition 1.5.0):
  `data.spans`, `[{row, column, rows, columns}]` from 0, each covering more
  than one cell inside the table, apart from the others, not crossing from
  the head row into the body, the cells it covers empty in `rows`
  (`table_span_invalid`, `table_span_outside`, `table_span_crosses_head`,
  `table_span_overlap`, `table_span_covers_content`). The renderer writes
  `rowspan`/`colspan`, and in a table with a span the cell marks
  (`data-sf-cell`: first, last, even, bottom) and a `tbody` per band of rows
  (`data-sf-band`: odd, even). `props.look`: `frame` (default) or `stripe`,
  `<div class="overflow-x-auto"><table class="table table-stripe m-0">`.
  In Markdown a table with merged cells, a header other than the first row,
  the stripe look or a caption is written in a block around a plain table:

  ```markdown
  :::table {header=both look=stripe merge="A2:A3 B4:C4"}

  | Plan | Price | Support |
  | --- | ---: | --- |
  | Team | 3 490 | chat |
  |  | 4 990 |  |
  | Business | on request |  |

  The caption is the paragraph after the table.

  :::
  ```

  Cell ranges are a spreadsheet's (column letter, row number; the header row
  is row 1). A merge that does not stand drops every merge of its table, with
  a `form_normalized` loss. A table with none of these stays a plain
  Markdown table.
- **No media bytes**: see [Media references](#media-references); a `data:`
  source is `unsafe_url` everywhere.
- **Loss codes** of every converter: `not_expressible`, `form_normalized`,
  `docara_alert_title_required`, `foreign_hash_mismatch`, and since 1.1
  `media_unresolved` (a reference the host gave no address for),
  `asset_unresolved` (a picture a paged output needs and the host's `asset`
  hook did not give) and `field_missing` (a field not filled). Markdown, the
  html@1 value and Editor.js write a field as its text and report it
  (Editor.js also reports the document's `title` and `page`, which it has no
  place for)
  (`not_expressible` when filled, `field_missing` when not); Markdown writes
  signatures as paragraphs and pictures and reports the page break, page
  settings and widths.
- **The registry in the package**: every distribution carries
  `distr/core/contracts/composition-types.v1.json` and
  `distr/core/contracts/composition-document.v1.schema.json`; a host checks a
  node's `data` and `props` against its type's `data_schema` and
  `props_schema` there, with no JavaScript.

## Report locations, hand-off and superseded extensions (contract edition 1.2)

Edition 1.2 of the Composition contract (`simai.composition` 1.2.0,
2026-12-07) is additive and changes no Document, schema or type version
(requested by Mirai24).

- **Where a report points.** Every loss of every converter and every
  diagnostic and notice of `validate`, `normalize` and `render` carries
  `pointer`, a JSON Pointer (RFC 6901) into the Document reported on (`""` is
  the whole report), and `node`, the id of the nearest node, beside the 1.1
  `path`:

  ```json
  {"code": "field_missing", "pointer": "/root/slots/default/1/data/parties/0/position/0", "node": "sg", "path": "$.root.slots.default[1].data.parties[0][4]", "what": "form field customer.position is not filled: written as a blank"}
  ```

  `pointer` names the stored entry: an inline entry by its index in the
  stored array (`children/<n>` inside a link), a signature party's field by
  its name. `path` keeps its 1.1 bytes (it counts the segments of normalized
  inline content and a party's joined paragraph), is deprecated, and goes
  only in edition 2.0.0, not before 2027-06-30. A layout's page-content
  diagnostics point into the content Document and carry `in: "content"`. A
  loss validates against `distr/core/contracts/composition-loss.v1.schema.json`.
- **Loss codes** `losses_truncated` (the report itself was cut: the last
  entry, at `pointer: ""`, counting the rest; `toMarkdown(document,
  {maxLosses})` cuts there) and `content_truncated` (content cut by an output
  limit, at its node; no Framework converter has such a limit yet).
- **Media hand-off.** A server export takes its pictures with the Document
  and fetches nothing: `{composition, media, assets}`
  (`distr/core/contracts/composition-media-handoff.v1.schema.json`). `media`
  is keyed by a media reference or by an address the Document holds, each
  entry `{href}` or `{base64, mime?, width?, height?, sha256?}`; `assets` by
  node id. A picture is PNG or JPEG, read by its bytes; at most 100 entries.

  ```js
  const hooks = SF.Composition.hooksFromHandoff(request); // {media, asset}
  await SF.Composition.render(request.composition, {media: hooks.media});
  hooks.asset({id: 'chart'}); // {bytes, mime, width?, height?} or null
  ```

  `media` answers an `{href}` entry with its address and a `{base64}` entry
  with its picture; render and Markdown draw only an address, so a picture
  there stays `media_unresolved`. Whatever the hand-off does not hold is
  `null`.
- **Superseded extensions.** `mirai:fields`, the interim node extension of
  form-field marks, is superseded by the inline form field; its sunset is
  2027-03-31. A Document with it stays valid; `validate` gives the notice
  `extension_superseded` (with `by` and `sunset`).
- **`content.foreign`'s data schema** is its registry entry in
  `distr/core/contracts/composition-types.v1.json` (`source`, `raw`, `hash`,
  and since `content.foreign` 1.1.0 an optional `text`). `text` is the block's
  plain readable text, written by its producer: paragraphs apart by one empty
  line, no markup. Render draws it as escaped paragraphs (a single line end a
  `<br>`) with the notice `form_normalized`, where a block without it draws
  nothing; `toMarkdown` writes an Editor.js or HTML block as that text in
  place of the `:::preserved` carrier (`form_normalized`; raw is not written),
  and a Markdown block keeps its raw. `hash` stays over `raw` alone.

  ```json
  {"id": "f1", "type": "content.foreign", "data": {"source": "editorjs", "raw": "{\"id\":\"f1\",\"type\":\"paragraph\",\"data\":{\"text\":\"A <b>bold</b> sentence.\"}}", "text": "A bold sentence."}}
  ```

## Media references

A host that stores its files itself (`simai.document-port`: a media
reference is an opaque `media:<id>` string in data until the media edition)
writes the reference where the address goes: `content.figure` and
`content.media` `data.src`, `content.file` `data.href`, and since contract
edition 1.1 `content.signatures` `data.parties[].signature.src` and
`data.parties[].seal.src`. A Document never holds media bytes (`data:` is
`unsafe_url`). A reference is
`media:` and 1 to 2042 characters with no space, quote, `<`, `>`, backtick or
backslash. `validate` accepts it there, so a stored Document never fails
because of one. Anywhere else (a link, a button, a card's action) it is not an
address and stays `unsafe_url`.

`render(document, {media})` takes the addresses from the host:

```js
const {html, diagnostics} = await SF.Composition.render(document, {
  media: (ref, {node, field}) => storage.url(ref.slice('media:'.length)), // may answer a promise
});
```

- `media(ref, {node, field})` is asked once for each block that holds a
  reference, before the URL check, on a page and on a server alike; `field`
  is `src` or `href`. Its answer must pass the Document's URL rule (a `blob:`
  address of the page's own origin too). An answer that fails the rule draws
  nothing and is reported `unsafe_url` at `node:<id>.data.<field>`.
- Without the option, or when it answers no address (`null`, `undefined`,
  `''`: the host does not know the reference), the page is drawn all the
  same. The block draws its placeholder and render reports
  `media_unresolved` at `node:<id>.data.<field>` with the `reference`:
  - a picture: the figure's empty media box (component `figure`'s
    placeholder, the container fill) at the block's ratio, 16:9 when it has
    none, so the picture's place is kept; with its `alt` as the box's name
    (`role="img"`), else hidden; the caption as usual;
  - a file: the download row with the icon of its `mime` and its `label`,
    as a `<span aria-disabled="true">` with no link. The reference is never
    shown as the name (core.runtime 1.88.0; before, a file without a label
    printed its reference, such as `media:unfilled`). A file without a
    label has nothing to show: on a page it prints nothing, as a blank
    paragraph does, so it is no flow child, no grid cell and moves no
    neighbour's margin (owner 2026-12-11: no data, show nothing); render
    still reports `media_unresolved`. Drawn for an editor
    (`options.editing`) it keeps the row and its icon with an empty name, for
    the editor to say what to fill.

  Each placeholder carries `data-sf-media-unresolved="<reference>"`. A
  reference is never written as an address.
- `toMarkdown(document, {media})` takes the same option: a resolved reference
  is written as its address; one with no address, and every reference when
  the option is not given, is written as the reference and reported
  `media_unresolved`.
- `resolveSource(src, {node})` ([block author guide](block-author-guide.md))
  still resolves any picture source. For a reference, `media` is asked when
  both are given; `resolveSource` alone resolves pictures, not files.
- The editor manifests say which fields take a reference: the
  `content.figure` and `content.media` `src` and the `content.file` `href`
  have `property.format: "media"` (core.runtime 1.88.0), so an editor may
  offer an upload there. A plain address stays valid in each of them; the
  types' data schemas are unchanged.

## Checks

- `tests/composition-contract-1-1.contract.test.mjs`: contract edition 1.1,
  one test per item (field, signatures, page break and settings, widths,
  media and loss codes, strike, the registry in the distribution, Markdown).
- `tests/composition-content-types.contract.test.mjs`: every type positive and
  negative, every renderer's HTML pinned, html cleaning, native details, the
  outlet, diagram and math, the editor manifests, and every class a renderer
  writes named by a utility rule or a component sheet.
- `tests/browser/composition-content-types.browser.mjs`: the Document holding
  every type (`tests/fixtures/composition/structured-content.json`) drawn on
  the built bytes, light and dark, at 1280 and 390 px, with no horizontal
  overflow; the details open with script disabled.
- `contracts/conformance/structured-content/`: the conformance kit, the
  Documents any renderer of structured content must draw and what it must
  draw (every type with its defaults and each parameter value, the inline
  model, escaping, the html@1 cleaning, the outlet, invalid Documents and
  their diagnostics), with its comparison rule in its README. A renderer in
  another language passes the same kit. `node
  scripts/generate-structured-content-conformance.mjs` writes it from the JS
  renderer, `--check` verifies it, and
  `tests/structured-content-conformance.contract.test.mjs` runs the JS
  renderer over it.
- `tests/browser/card.browser.mjs`, `figure.browser.mjs`,
  `procedure.browser.mjs`: the three display parts on their built sheets.

Regenerate the registries after changing a manifest:

```bash
npm run composition:build
```
