# How to make a block

A block is a Composition node type of your own. It stands in a page
(profile `structured-content`) or in a layout (profile `ui-layout`) beside the
SIMAI Framework's types, is drawn by the same `SF.Composition.render`, and is
edited by the same editors. There is no format of its own: a block is

- a **type manifest** (`simai.composition.type-manifest`, schema version 1):
  its name, data, parameters, slots, renderer and assets;
- an **editor manifest** (`simai.composition.editor-manifest`, schema version
  1): the fields of its parameter form;
- a **renderer** the host registers: a function from the node to HTML;
- **cases** (`simai.composition.structured-content-conformance-case`, schema
  version 1): Documents holding it and what they draw.

The kit is in `kits/block/`: a template to start from, a generator, and a check
a developer runs on a block. `src/core/kits/block/sample-quote/` is a block
made from the kit alone.

The samples ship in the release, every file as it is, under
`distr/core/kits/block/<sample>/` (since 2026-11-04), so a host loads them
from the published package, for example
`https://cdn.jsdelivr.net/npm/@simai-studio/ui@<version>/distr/core/kits/block/sample-quote/type.json`.

## Quick start

```bash
node kits/block/new.mjs acme.price-card ../acme-blocks/price-card
# change type.json, editor.json, words.json, renderer.mjs, style.css, cases/
node kits/block/check.mjs ../acme-blocks/price-card --update   # write what it draws now into the cases, then read the diff
node kits/block/check.mjs ../acme-blocks/price-card            # BLOCK_CHECK_PASS acme.price-card@1.0.0 ...
```

The check runs against this checkout's `src/` by default; `--framework
<dir>` runs it against another SIMAI Framework: its `src/` folder or a built
distribution (`--framework ../ui/distr`), the folder that holds
`core/js/composition/index.mjs`. A checkout root is read as its `src/`; any
other folder is refused (`block_check_framework_missing`). `--json` prints
the report as JSON.

## The files of a block

| File | Format | Holds |
|:---|:---|:---|
| `type.json` | `simai.composition.type-manifest` v1 (`src/core/contracts/composition-type-manifest.v1.schema.json`) | name, version, category, mode, profiles, `data_schema`, `props_schema`, slots, renderer, assets |
| `editor.json` | `simai.composition.editor-manifest` v1 | one field per parameter |
| `words.json` | `simai.composition.editor-words` v1 | the words of the fields, by locale |
| `renderer.mjs` | an ES module | `export default ({node, slots, locale}) => html` |
| `style.css` | CSS | the block's own sheet, one of its assets |
| `cases/*.json` | `simai.composition.structured-content-conformance-case` v1 | a Document and what it draws |

`src/core/kits/block/sample-cards/` shows what the one block editor reads
from a block (since core.runtime 1.23.0, type manifest schema 1.3.0): its
place in the catalogue, its variants, layout parameters as SIMAI Framework
utilities, a named place and data from a host. The sections from
"The catalogue and variants" on describe them.

## Namespaces

A type's name is two or more lowercase segments: `<owner>.<name>`. The first
segment says whose it is.

- `content.*`: the SIMAI Framework's content types
  (`composition-content-types.md`);
- `layout.*`: the SIMAI Framework's layout types;
- `smart.*`: the SIMAI Framework's Smart components in a Composition;
- `<product>.*`: everything else, named after the product that owns it:
  `acme.price-card`, `sample.quote`.

A block never takes a SIMAI Framework namespace, and never the name of a type
the SIMAI Framework already has: the check refuses both
(`type_namespace_reserved`, `type_taken`). The namespace says who owns the
name, not where the block stands: `category` (`content`, `layout`) and
`profiles` say that. A content block is `category: "content"`, which every
content slot accepts, and lists `structured-content` (and `ui-layout` when it
may stand in a layout too).

## Data, parameters and the form

A node is a call: `data` is its content, `props` its parameters.

```json
{"id": "q", "type": "sample.quote", "data": {"author": "Ada Lovelace"}, "props": {"align": "center"},
 "slots": {"default": [{"id": "q1", "type": "content.paragraph", "data": {"content": [{"type": "text", "value": "..."}]}}]}}
```

`data_schema` and `props_schema` are closed objects (`type: "object"`,
`additionalProperties: false`). The Composition validator reads these
keywords, and only these: `type`, `const`, `enum`, `oneOf`, `minLength`,
`maxLength`, `pattern`, `minimum`, `maximum`, `minItems`, `maxItems`,
`uniqueItems`, `items`, `required`, `properties`, `additionalProperties:
false` (and `title`, `description`, `default` as annotations). Any other
keyword (`format`, `$ref`, `anyOf`) would be silently ignored, so a Document
the author meant to refuse would pass; the check refuses it
(`schema_keyword_unsupported`). A key the Document format refuses anywhere
(`html`, `script`, `class`, `token`, `password` and the rest) cannot be a key
of a block either (`schema_key_forbidden`).

A parameter equal to its default is not written. The default lives in the
editor manifest's field, and the renderer draws the same default when the
key is absent.

### The editor manifest

Each parameter, and each scalar data key a node needs, has a field. A form
drawn from the editor manifest alone can then make a complete block
(`form_required_field_missing` otherwise).

```json
{"key": "align", "plane": "props", "target": "align", "property": {"type": "string", "version": 2},
 "constraints": {"min_length": 1, "max_length": 16}, "group": "basic", "visibility": "visible",
 "choices": ["start", "center"], "default": "start",
 "label_key": "sample.quote.align", "help_key": "sample.quote.align_help",
 "capability_hints": ["composition.props.align"], "permission_hints": ["composition.node.update"], "owner": "sample/quote"}
```

`type_version` binds the field list to one exact version of the type. The
property identity and the presence of `choices` pick one of the published
field kinds (`composition-editor-field-kinds.md`):

| Kind | `property` | `choices` | Draws |
|:---|:---|:---|:---|
| choice | `string` 1 or 2 | required | a select |
| integer | `integer` 1 | none; `min` and `max` required | a number input |
| text | `string` 2 | none; `max_length` required (up to 2000) | a text input |
| toggle | `boolean` 1 | none | a switch; `false` is not written |

`owner` is the block's own (`<product>/<name>`); `simai/framework` owns the
built-in fields (`editor_owner_foreign`). The labels are words, not text in
the manifest: `words.json` gives `label_key`, `help_key` and
`<label_key>.<choice>` for each locale, and the host registers them as it does
any component's words:

```js
SF.language.register('sample.quote', 'en', words.words.en);
```

The check builds the form for every node of the block in the cases
(`projectEditorFields`, then `renderFieldFallback` per field), and puts every
value the form offers (each choice, both states of a toggle, the least and
the greatest integer) into the Document: each must still validate
(`form_value_breaks_document`). A choice the type's schema does not allow is
caught here.

## Registering the renderer

`renderer: {"kind": "registered", "name": "sample.quote"}` says a host supplies
the drawing. The host adds the type to the built-in ones and registers the
function under that name:

```js
import type from './sample-quote/type.json' with {type: 'json'};
import drawQuote from './sample-quote/renderer.mjs';

const registry = SF.Composition.extendRegistry([type], {[type.renderer.name]: drawQuote});
const {html, assets, diagnostics} = await SF.Composition.render(document, {registry});
```

`extendRegistry` keeps the SIMAI Framework's types; `createRegistry(list)`
takes the list as the whole registry. The same call works on a server: the
renderer is a plain module and the Composition runtime runs in Node
(`core/js/composition/index.mjs` of a released distribution).

The renderer gets `{node, slots, locale, context, manifest, marks,
resolvedBindings}` and returns a string (or a promise of one):

- `node` is the node as the Document holds it, validated. It is read, never
  changed: the check watches every call (`renderer_mutates_node`).
- `slots.<name>` is the HTML of a slot's children, drawn by their own
  renderers; `slots.<name>List` is the same, one string per child. A slot the
  type declares is placed (`renderer_slot_dropped`).
- `locale` is the Document's language (`en` when it has none).
- `marks` writes the marks an editor reads (see [The block
  standard](#the-block-standard)); each answers `''` on a published page.
- The outer element carries `data-sf-composition-id="<node id>"`, once
  (`renderer_node_id_missing`): the layout editors, the inline editor and the
  sortable find a node in the drawn page by it.

A type registered nowhere draws nothing in its place, and `render` reports
`renderer_unavailable` at `node:<id>`; the check asks this first, so a name a
SIMAI Framework renderer already answers to is caught
(`renderer_name_taken`). A block that is a web component is `"kind":
"custom-element"` with the element's tag as `name`: it is drawn as that
element with its props as attributes and listed in the render result's
`hydration`; the host loads the element's script as an asset.

## Slots and inline mapping

A slot is declared with its bounds and what it accepts:

```json
"slots": {"default": {"min": 1, "max": 20, "types": ["content.paragraph"]}}
```

`types` names the types a slot takes; `categories` (`content`, `layout`,
`smart`) takes a whole category. A child outside them is refused
(`slot_child_type_forbidden`, `slot_child_category_forbidden`), as is a count
outside `min` and `max` (`slot_cardinality`). A leaf block declares no slot.

Text with marks and links belongs in a slot of `content.paragraph` (or other
content types) rather than in the block's own data. There the SIMAI
Framework's inline model holds it: text runs with `strong`, `em` and `code`,
links of text runs, the inline component atoms. The Document's URL rule
applies to every link, the paragraph renderer escapes it, and the editors edit
it in place, each paragraph by its own `data-sf-composition-id`. The sample
quote keeps its words this way, and its author in plain data.

A block that must keep inline content in its own data can reuse the inline
schema of `content.paragraph`
(`BUILTIN_TYPE_MANIFESTS.find(({type}) => type === 'content.paragraph').data_schema.properties.content`),
but the validator applies the URL rule to the SIMAI Framework's own types by
name: a product type's data is its renderer's to check, links and addresses
alike. The check puts a link to `javascript:` into every inline field and
every text field the schemas let through, and refuses output that draws it.

## Assets and a safe preview

`assets` names what a drawn block needs beside its HTML. A SIMAI Framework
part is named as the built-in types name theirs (`component/alerts`,
`utility/table-frame`); a block's own sheet is named in its namespace
(`sample/quote`). `render` returns the set for the whole Document, and the
host loads each one it lists, so a page that holds no quote loads no quote
sheet. A block's sheet reads the SIMAI Framework's public variables
(`--sf-primary`, `--sf-on-surface`, `--sf-space-*`) so it follows the theme
and the dark mode.

The HTML a renderer writes is what an editor shows as the block's preview
and what a reader's page holds, so it is safe on its own:

- every value is escaped (`& < > " '`);
- every address is checked by the Document's URL rule (relative, a fragment,
  `http:`, `https:`, `mailto:`, `tel:`);
- no `script`, `style`, `iframe`, `object`, `embed`, `form`, `base`, `meta`,
  `link` or `template` element, no `on*` attribute, no `style` that loads or
  runs anything.

Behaviour (a carousel, a counter) is a custom element the host loads as an
asset, never a script in the HTML. The check reads every case's output and
the output of hostile values put into every text, address and inline field
(`output_element_forbidden`, `output_event_handler`, `output_unsafe_url`,
`output_unsafe_style`).

## The catalogue and variants

The one block editor (owner, 2026-11-03) offers blocks from one catalogue
with two tabs: **Text** (what is written into a text flow) and **Blocks**
(what a page is built from). A type says where it stands:

```json
"catalogue": {"group": "data", "label_key": "sample.cards.name",
              "keywords": {"en": ["cards", "news"], "ru": ["карточки", "новости"]}}
```

- `group` is one of the fixed groups `text`, `media`, `elements`, `layout`,
  `page-parts`, `marketing`, `data`, `forms`, or the type's own namespace
  (`acme` for `acme.*`): a product adds its own group and never edits the
  fixed list (`catalogue_group_unknown`). `category` keeps its meaning
  (`layout`, `content`, `component`, `smart`: what a slot accepts). Since
  2026-11-04 Elements and Layout replace `structure`, which said nothing to
  an author; `structure` stays a dated alias of `layout` until 2027-01-01 (in
  `catalogue.group` and in a slot's `groups`).
- `icon` (type manifest 1.5.0) is a SIMAI Framework icon name the catalogue
  draws beside the name (`catalogue_icon_invalid` otherwise). Each fixed
  group has an icon and a word too: `CATALOGUE_GROUP_TABLE`
  (`sf.composition.catalogue.group.<group>`), and each built-in type an icon
  (`BUILTIN_CATALOGUE_ICONS`).
- `also_in` (type manifest 1.6.0) lists further groups the type stands in
  besides its own: the catalogue lists it in each of them and counts it in
  each, a search names it once, under `group`; a slot that takes one of its
  groups takes it. A button is placed as often as it is written into text,
  so `element.button` and `content.divider` stand in Text too
  (`BUILTIN_CATALOGUE_ALSO_IN`). `catalogue(registry)` gives `sections`:
  `[{group, count, entries}]` in the fixed order, then a product's own,
  each section with something in it.
- `tab` is `text` or `blocks`; by default `text` for the text and media
  groups, `blocks` otherwise. Since 2026-11-04 the editor draws one list of
  sections for the library, the + and / alike; `tab` stays for a reader of
  the older catalogue.
- `label_key`, `help_key`, `keywords` per locale (search reads names,
  keywords and the group in both languages), `preview` (an image address)
  and `order` (0 to 1000).

A type without `catalogue` falls into its namespace's group; the check warns
(`catalogue_missing`). The SIMAI Framework's own types stand in the table
`BUILTIN_CATALOGUE` (`src/core/contracts/composition-blocks.v1.json`, with
`group_table`, `group_aliases`, `icons` and `also_in`).

Two blocks of one catalogue never share a name: a search by the name inserts
the block the name says (ui-editor 1.12.0 usability pass, core.runtime
1.88.0). `layout.grid` is the «Block grid» (Russian «Сетка блоков»): a page
part that holds any block, cards and sections too, and keeps its columns on
the phone. `content.grid`, a grid of a text that stands its blocks in one
column on the phone, and `content.list`, a list of text, carry no catalogue
word of the Framework's: a host names them (ui-editor: «Сетка», «Список»).
`form.select` is the «Dropdown list» («Выпадающий список»); `form.textarea`
is the «Multiline field» in English («Многострочное поле»), as the host's
`layout.area` is the «Text area». A grid (`layout.grid`, `content.grid`) gives
no cell to a child that prints nothing (a blank paragraph, an empty file).

The SIMAI Framework's built-in Elements and Layout (2026-11-04), each with
its editor manifest, words in English and Russian and an icon:

| Type | Group | Prints | Parameters |
| --- | --- | --- | --- |
| `element.button` | elements | `sf-button` | text; appearance, scheme, size, icon, icon_position |
| `element.button-icon` | elements | `sf-button-icon` | label (what a screen reader says); icon, appearance, scheme, size |
| `element.badge` | elements | `sf-badge` | text; appearance, scheme, size, icon |
| `element.icon` | elements | `sf-icon` | label; icon, size |
| `content.divider` | elements | the `sf-divider` class | |
| `layout.section` 1.3.0 | layout | `section`, frame and content | all seven sets; prints `p-y-8` and the page container unset |
| `layout.container` | layout | frame and content | width (narrow unset), spacing, background, visibility |
| `layout.grid` 1.1.0 | layout | a grid content part | grid (three columns on every screen, gap 5, as the prototype's grids hold on the phone), visibility |
| `layout.spacer` | layout | an empty block, `p-top-*` | size 1..8 per screen (6 unset), visibility |

An element stands in a block of its own (`<div data-sf-composition-id>`
around the element): the editor selects it and the utilities reach it, as
`sf-button`'s host draws no box. Unset, a button reads «Button» and a badge
«Badge» in the Document's language (Russian «Кнопка», «Метка»).
`layout.section` offers the variants plain, soft, accent, text (narrow, with
a text area) and two-columns; `layout.container` narrow, normal and soft;
`layout.grid` two, three and four cards; `element.button` plain, with an
icon and outlined.

The accent variant (`layout.section` 1.3.0) sets `background: accent`: the
primary role's own fill with on-primary text (`bg-primary color-on-primary`,
background set 1.1.0), as the prototype draws it; inside it the core sheet
switches the on-surface roles to on-primary, so a caption or an icon reads
on it, and a primary button inverts (the on-primary plate with primary ink;
an outlined or link primary takes the on-primary ink and edge), so it does
not melt into the fill. `primary` stays the primary container's light fill.

A heading inside a `content.card` is the card's title (the `.sf-card`
sheet, card 1.6.0): the heading-6 step on the card title line
(`--sf-title--height-card`), semibold -- 16 px on a 24 px line on a desktop,
14 on 20 on a phone, and the
same in a compact region, since headings do not follow density (C44; the
card's title variables change it); in a narrow card the words wrap and
a long word breaks at a hyphen where the page's language allows it.

Forms (2026-11-04), the group `forms`:

| Type | Prints | Parameters |
| --- | --- | --- |
| `form.form` | a `<form class="grid gap-4">` around its blocks | action (the host's address, the Document's URL rule), method; variants request (name, phone, send) and message (name, email, text, send) |
| `form.input` | `sf-input` | label, placeholder, input_type (text, email, tel, url), required, hint, name, size |
| `form.textarea` | `sf-input-textarea` | label, placeholder, rows 2..12, required, hint, name, size |
| `form.checkbox` | `sf-checkbox` | label, hint, checked, name, size |
| `form.switch` | `sf-switch` | label, hint, checked, name, size |
| `form.select` | `sf-dropdown` | label, options (words separated by commas), placeholder, required, name, size |
| `form.button-submit` | `sf-button` with `native-type="submit"` | text, appearance, size |

A field without a label whose `name` is `name`, `phone`, `email` or
`message` reads that word in the Document's language, any other «Field»; so
the form variants carry names, not the words of one language. A field fills
its column (a plain block); the submit button keeps its own width.

A **variant** is a named starting state of a type: parameters, data and the
child blocks it is inserted with. A new kind of header is a variant, not a
new type; a new type is needed only when the data or the renderer differs.

```json
"variants": [
  {"id": "three-columns", "label_key": "sample.cards.three_columns",
   "props": {"cols": {"xs": 1, "md": 2, "lg": 3}},
   "slots": {"intro": [{"id": "title", "type": "content.heading", "data": {"level": 2, "content": [{"type": "text", "value": "News"}]}}]}}
]
```

`SF.Composition.instantiateVariant(type, id, {id})` makes the node to insert:
every child gets a new id (`<id>-<child id>`) and a runtime link between them
follows. The check makes each variant into a node and validates it as a
Document of the type's first profile: a variant the type refuses fails the
`manifest` group (`$.variants.<id>...`). A saved block (a site's snapshot)
is the host's, not the manifest's.

An editor that inserts a block from a variant records it in the node's
extension `simai.composition:variant` as `{"id": "<variant id>"}`,
so any editor can show which values came from the variant. A renderer
ignores it.

## Layout parameters as utilities

A layout parameter keeps a **value** in the Document, never a class: `cols:
3`, on the tablet 2, on the phone 1. The parameter declares the SIMAI
Framework utility it becomes:

```json
"cols": {"type": "integer", "minimum": 1, "maximum": 4,
         "x-simai-utility": {"class": "grid-col-{value}", "responsive": true}},
"gap":  {"type": "integer", "minimum": 0, "maximum": 8, "default": 3,
         "x-simai-utility": {"class": "gap-{value}", "responsive": true}},
"hidden": {"type": "boolean", "default": false,
         "x-simai-utility": {"values": {"true": "hidden", "false": "block"}, "responsive": true}}
```

- `class` is a utility name ending in `{value}`; `values` maps each value to
  one class (or none). The names are the SIMAI Framework's own:
  `grid-col-*` (grid-template-columns), `col-span-*`, `gap-*`, `p-*`,
  `p-x-*`, `p-y-*`, `grid`, `flex`, `block`, `hidden`. The check prints every
  class a parameter can print, at every screen, and holds each to the
  utility rules (`utility_class_unknown`).
- `responsive: true` lets the node hold one value per screen, keyed by the
  SIMAI Framework breakpoints `xs` (the phone, no prefix), `sm`, `md` (the
  tablet), `lg` (the desktop), `xl`, `xxl`: `{"cols": {"xs": 1, "md": 2,
  "lg": 3}}`. A scalar stands for every screen. Each value is checked by the
  property's schema; another key is refused (`breakpoint_unknown`).

The runtime prints the classes mobile first, a prefix only where the value
changes, and puts them on the element that carries the node's
`data-sf-composition-id`: `grid-col-1 md:grid-col-2 lg:grid-col-3 gap-6`. At
the phone a value equal to the property's `default` prints nothing when
every screen keeps it: the block draws its default without a class. Once a
wider screen differs, the phone's value (the default when unset) is printed
as the base (core.runtime 1.26.0, G-36): `{"md": 3}` prints `grid-col-1
md:grid-col-3`, never `md:grid-col-3` alone. The renderer writes no grid, gap,
padding or visibility of its own and never an inline style for them; it gets
the printed classes as `utilities` if it needs to know them. The block's own
look (its colours, a picture's ratio) stays its sheet.

The parameter form shows the phone's value and lists the screens that differ
(`projectEditorFields` gives each such field `screens`), so the editor offers
a per-screen switch. `layout.area`, the text area of a layout, declares its
`padding` and `hidden` this way, and `layout.columns` (1.1.0) its `columns`
and `gap`: `{"columns": {"xs": 1, "md": 2, "lg": 3}, "gap": {"xs": 2, "md":
4}}` draws `grid grid-col-1 md:grid-col-2 lg:grid-col-3 gap-2 md:gap-4`. A Document
written for `layout.columns` 1.0.0 (one integer for every screen, no gap)
stays valid and draws that many columns on every screen with the type's own
gap (`gap-4`).

## Parameter sets

A block that takes the usual layout parameters names their **sets** instead
of declaring them again:

```json
"parameter_sets": ["background", "spacing", "width", "grid", "alignment", "breakout", "visibility"]
```

| Set | Parameters | Prints |
| --- | --- | --- |
| `background` | `background`: surface, container, primary, secondary, tertiary | `bg-surface-area`, `bg-surface-container`, `bg-primary-container`, … |
| `spacing` | `padding_y`, `padding_x`: 0..8, per screen | `p-y-*`, `p-x-*` |
| `width` | `width`: narrow, normal, wide, full (default) | on three elements, see below |
| `grid` | `columns` 1..12 (default 1), `gap` 0..8, per screen | `grid grid-col-*`, `gap-*` on the `content` part |
| `alignment` | `align`: start, center, end, per screen | `text-*` |
| `breakout` | `breakout`: true or false | `container-breakout` |
| `visibility` | `hidden`: true or false, per screen | `hidden` / `block` |

A registry (`extendRegistry`) adds the sets' properties to the type's
`props_schema`; the stored `type.json` keeps the names. A property the type
declares itself under a set's name is refused (`parameter_set_conflict`).
The fields come with the sets and their words are the SIMAI Framework's:
`SF.Composition.withParameterSetFields(editor, type)` adds them after the
block's own fields (the check does the same), so `editor.json` lists only the
block's own.

`width` and `grid` place classes on **parts**, inner elements the renderer
marks with `data-sf-composition-part`, because the container utilities work
across elements (measured, `docs/foundation-container-width.md`): a
container is centred by `m-inline-auto`, `max-container-N` widens a container
that is its descendant, and `container measure` on one element depends on
the order of the sheets.

| width | block element | `frame` | `content` |
| --- | --- | --- | --- |
| narrow | | `container m-inline-auto` | `measure m-inline-auto` |
| normal | | `container m-inline-auto` | |
| wide | `max-container-7` | `container m-inline-auto` | |
| full | | | |

The renderer draws the parts around its slots when those parameters are set,
before any child:

```js
const framed = ['width', 'columns', 'gap'].some((key) => node.props?.[key] !== undefined);
const inner = framed
  ? `<div data-sf-composition-part="frame"><div data-sf-composition-part="content">${slots.default || ''}</div></div>`
  : (slots.default || '');
return `<section data-sf-composition-id="${escapeHtml(node.id)}">${inner}</section>`;
```

A part the renderer does not draw gets nothing: its classes are left out and
reported (`utility_part_missing`; the check: `renderer_part_missing`).
`layout.section` 1.1.0 takes all seven sets this way.

### What a type prints unset

`parameter_defaults` (type manifest 1.5.0) gives the values a type prints
when a node leaves them unset: each key a property that prints a utility (its
own or a set's), each value one it takes, scalar or per screen
(`parameter_default_unknown`, `parameter_default_invalid`). A node's own
value replaces it whole, so a Document that sets a value keeps it.
`SF.Composition.effectiveProps(node, type)` gives what a node prints, and
the set fields' `default` follows (the phone's value when it differs per
screen), so an editor shows the value the page draws.

```json
"parameter_defaults": {"width": "normal", "padding_y": 8}
```

`layout.section` 1.2.0 prints this way: in the default theme a page never
draws its text at the sheet's edge. A section that sets `width: "full"` and no
columns draws no parts, as before; `padding_y: 0` prints `p-y-0`.

The blocks in a section's or a container's content part stand one rhythm
apart: the part is a flex column, `flex flex-col gap-y-3` (24 px at the
desktop, 16 px on the phone; the blocks' own block margins are cleared there,
as in a grid). A `gap` the Document sets is the rhythm, per screen
(`{"xs": 2, "lg": 5}` prints `flex flex-col gap-2 lg:gap-5`); with `columns`
the content is a grid and its gap rules instead. `layout.section` 1.4.0 and
`layout.container` 1.1.0 print it so (owner decision C212 (4): `space-y-*` is
retired); before them the part printed `space-y-*`. The page draws the same,
the printed HTML differs. A frame that prints `container`
inside another container's frame, at any depth, also prints `container-flush`:
a container in a section has no second gutter, so on the phone its text is as
wide as the section's own. A `container-breakout` node leaves its container,
and its frame keeps the gutter. The content part's padding alone sets the
inset: its first block has no block-start margin and its last no block-end
margin (core.styles 1.2.0), so a heading at the top of a section starts at
the section's padding; in a grid every cell starts at its row.

`content.heading` 1.2.0 and `content.paragraph` 1.3.0 take the `alignment`
and `visibility` sets (`align`: start, center, end as `text-*`; `hidden` as
`hidden`/`block`), per screen; unset they print nothing.

`element.button` takes `data.href`: the button is then a link (`sf-button`
1.4.0 draws an `<a>` with the button's look). Its address follows the content
link rule (`unsafe_url` otherwise).

A utility declaration may itself name a `part`, and `x-simai-utility` may be a
list of declarations (one per part); a value may become several classes
(`"grid grid-col-{value}"`), and a class a wider screen shares with a narrower
one is not printed again (`{"md": 2, "lg": 3}` prints `grid grid-col-1 md:grid-col-2 lg:grid-col-3`).

## Smart elements in a block

A renderer may print `sf-button`, `sf-button-icon`, `sf-badge`, `sf-icon`,
since 2026-11-04 the form fields `sf-input`, `sf-input-textarea`,
`sf-checkbox`, `sf-switch` and `sf-dropdown` (its `options` printed as JSON
text, which the element reads), and the `sf-divider` class component, with
the inputs their `smart.manifest.json` declares and nothing else:

```js
export default function render({ node, elements }) {
  return `<div data-sf-composition-id="${escapeHtml(node.id)}">${elements.print('sf-button', { text: node.data.action, appearance: 'tonal' })}</div>`;
}
```

`elements.print(name, inputs)` (and `SF.Composition.printElement`) writes the
attributes in a fixed order, leaves out a value equal to the input's default
and prints a boolean only when true. An input the manifest does not take, a
value it refuses or a missing label (`sf-button` needs `text` or
`aria-label`, `sf-button-icon` an `aria-label`) prints nothing and is a
render diagnostic. Not printed: `root-style` (an inline style), `root-class`
(free classes), `template`, runtime state and the legacy and alias names (the
manifest marks them). `PRINTED_ELEMENTS` names the elements and
`elementInputs(name)` their inputs; the table is generated from the manifests
(`src/core/js/composition/elements.generated.mjs`).

HTML a renderer writes by hand is read the same way:
`SF.Composition.checkPrintedElements(html)` reports every attribute those
manifests do not take, an inline style and a refused value; the check runs it
over every case (output group). `class`, `id`, `slot` and `data-*` stay host
attributes.

Every `sf-*` tag a distribution ships is listed in
`core/contracts/component-tags.v1.json` (schema beside it), for a host that
checks an element's name without JavaScript: one entry per tag with
`package` (`core` or `smart`; `pro` in the pro package's own file), the
defining component's `version`, `loaded_by` (`loader`: the Loader's `rule`
fetches it when the tag appears; `core`: core defines it at start; `page`: the
page loads its script itself) and `id`. A former tag kept for a renamed
element has its own entry with `alias_of`, `since` and `remove_after`.
`elsewhere` names the component packages whose tags ship in their own file.
The file is generated (`node scripts/generate-component-tags.mjs --write`);
`--check` and `tests/component-tags.contract.test.mjs` fail when it is stale,
when the Smart source defines a tag no entry lists, and when a Loader rule
lists a tag no `component.json` defines.

## Own modifiers

Every block has one more field the author may fill: classes of their own,
with a screen prefix (`md:p-x-3`, `hidden`, `lg:gap-2`). They live in the
node's extension, not in its props:

```json
"extensions": {"simai.composition:modifiers": {"utilities": ["md:p-x-3", "lg:gap-2"]}}
```

Each class is checked against the RuleLoader's utility rules (`SF.RuleLoader`
on a page, `options.utilityRules` on a server). A class no rule knows is left
out of the HTML and reported in the result's `notices`
(`modifier_unknown`); it never refuses the Document. Without the rules
nothing unchecked is printed (`modifier_rules_unavailable`). A block needs
nothing for this: the classes join the element with its node id, as the
layout utilities do. `SF.Composition.checkModifiers(classes, {rules})` is the
editor's check while the author types.

## Named places

A block with places (a split hero: text and a picture) gives each place a
slot. Each slot says what it accepts and how the editor names it:

```json
"slots": {
  "intro": {"min": 0, "max": 5, "categories": ["content"], "groups": ["text"],
            "label_key": "sample.cards.intro", "empty_key": "sample.cards.intro_empty"}
}
```

- `types`, `categories` and, since schema 1.3.0, `groups` (catalogue groups)
  decide what may stand there; a child of another group is refused
  (`slot_child_group_forbidden`). The editor hides what a place cannot
  accept: `SF.Composition.catalogue(registry, {parent, slot})` lists only
  those, and a tab with nothing that fits is left out.
- `label_key` names the place; `empty_key` is what an empty place offers
  (“A picture or a video”). `slotPlaces(type)` lists them.

## The block standard

Since core.runtime 1.81.0 a block says what in it is edited in place, and
the editor (sf-editor) edits it there without knowing the block: it types
text, adds, moves and removes list items, edits table cells, rows and
columns, and drops blocks into the block's places. The block writes no
editing code. It declares three things: its fields by kind, its places, and
the marks its renderer writes. Since core.runtime 1.84.0 it also names the
main fields its frame's gear opens and the blocks it converts into. The
stored Document does not change: a field kind describes data the node
already holds.

### Fields edited in place

Three property types of an editor manifest field, beside `string`,
`integer` and `boolean` (which stay in the panel). The field is the node's
data (`plane: "data"`), and its `target` is the key it is kept under.

| Property | Kind | Holds | Constraints |
|:---|:---|:---|:---|
| `text` 1 | `text-run` | one run of text: a string (`inline: "plain"`) or inline content (`inline: "rich"`, the model `content.paragraph` keeps) | `inline` (required), `min_length`, `max_length` (plain only), `required`, `enter`, `view` |
| `list` 1 | `list` | an array of items, each an object of fields | `min`, `max` (required); the field's `item` |
| `table` 1 | `table` | an array of rows, each an array of cells | `max_rows`, `max_columns`, `cell: {inline}` (required), `min_rows`, `min_columns`, `header` or `header_prop` |

```json
{"key": "items", "plane": "data", "target": "items",
 "property": {"type": "list", "version": 1},
 "constraints": {"min": 1, "max": 12},
 "item": {
   "fields": [
     {"key": "title", "property": {"type": "text", "version": 1}, "constraints": {"inline": "plain", "required": true, "max_length": 120}},
     {"key": "text", "property": {"type": "text", "version": 1}, "constraints": {"inline": "plain", "max_length": 400}}
   ],
   "blank": {"title": "", "text": ""},
   "label_key": "acme.steps.item"
 },
 "group": "basic", "visibility": "visible", "label_key": "acme.steps.items", "owner": "acme/blocks"}
```

- `enter` says what Enter does in a text: `next` (the default) moves to the
  next field, or adds an item at the end of an item's last field; `newline`
  types a new line (code, a formula); `split` splits the block (a
  paragraph, a heading, a list item). A text whose Enter is not `newline`
  holds no line break.
- Enter in a `split` text divides the block at the caret: the block keeps
  the text before it and its settings; the text after it starts a new block
  right after it, of the same type, whose other fields start by kind (a
  field edited in place its empty value, a panel field its default or
  nothing). A heading's new block may be a paragraph: the editor turns it
  into one by the heading's conversion to `content.paragraph`, which loses no
  text. Enter on an empty last list item leaves the list.
- `view: "drawn"` says the block draws a picture of the text (a formula, a
  diagram), not the text: the editor edits the source beside the drawing.
- `placeholder_key` is the word an empty text shows.
- A list item may carry an `id` (a stable id, unique in the list); the
  editor gives one to an item without it. Item fields are any kind, a table
  included, but not a list: one level of nesting.
- `blank` is the item Enter or the add control makes; without it each item
  field starts empty. `SF.Composition.emptyFieldValue(field)` gives a
  field's empty value (`''`, `[]`, `min` blank items, `min_rows` rows of
  `min_columns` empty cells), `emptyItem(field)` a new item.
- The limits are no wider than the type's `data_schema`
  (`field_kind_schema_mismatch` otherwise), and a field edited in place has
  no `default`.
- `header_prop` names the parameter that says which cells are headers
  (`content.table` reads `header`: `row`, `column`, `both`, `none`).
- Plain text has a form control (a text area when Enter types a new line); a
  list, a table and inline content have none: the block is their control.

The SIMAI Framework's own fields: `content.table` `rows` (a table of rich
cells, up to 1000 rows and 50 columns) and `caption`, `content.code`
`code` (Enter types a new line), `content.math` and `content.diagram`
`source` (drawn), `content.list-item` `content` (Enter splits the item),
and since 1.84.0 `content.paragraph` and `content.heading` `content`
(inline content, Enter splits the block; drawn for editing, the `p` or
`h1`-`h6` element is the field's mark).

### The gear: quick fields

The frame of a chosen block carries a gear. It opens the block's main
fields, the ones the editor manifest marks `quick: true`; the rest stay in
the panel.

1. A block marks at most 5 quick fields (`field_quick_too_many`).
2. A block with 3 or more fields for the gear (fields not edited in place
   and not hidden) marks at least 3; fewer is a warning, `field_quick_few`.
   A block with fewer than 3 marks the ones it has.
3. `quick` is a boolean (`field_quick_invalid`); a field edited in place is
   typed on the canvas and is never quick (`field_quick_in_place`). A hidden
   field is skipped by the gear and does not count.
4. A site block's gear opens its first exposed parameters, at most 5: list
   the main ones first.

```json
{"key": "appearance", "plane": "props", "target": "appearance", "quick": true, ...}
```

`SF.Composition.QUICK_MAX` (5) and `QUICK_MIN` (3) hold the numbers.
`validateEditorManifest` answers `{valid, diagnostics, warnings}`; the
block check prints the warning.

### Conversions

A block may say which blocks it turns into: `converts_to` on its editor
manifest, one entry per target.

```json
"converts_to": [
  {"type": "content.heading", "map": {"content": "content", "align": "align", "hidden": "hidden"}, "losses": [], "content_lost": false},
  {"type": "content.code", "map": {"content": "code"}, "losses": ["formatting", "align", "hidden"], "content_lost": true},
  {"type": "content.list", "map": {"content": "slot:items"}, "losses": ["align", "hidden"], "content_lost": false}
]
```

- `map` takes each source address to a target address. An address is a
  field of the block (a property of its data or its props, parameter sets
  included) or one of its places, `slot:<name>`.
- Field to field: the value is copied. Two texts (a string or inline
  content) map onto each other: plain text becomes one run of inline
  content, a new line a line break; inline content written as plain text
  keeps its text, a line break a new line where Enter types one and a space
  elsewhere, and loses its marks, links and inline atoms: the loss
  `formatting`. Other fields map only onto a field of the same schema.
- Text to a place: the text starts the place's first block, of the place's
  one declared type (a list's item) or else `content.paragraph`, in that
  block's text field. A place to text: the place's first block gives its
  text (its first text field; none gives an empty text); the other blocks
  go: the loss `children`. A place to a place: the blocks move; where the
  target place does not take every block the source place holds (the same
  types, categories, groups, accepts and exclude, and room for as many),
  the loss is `children`.
- `losses` lists every field and place of the source that is not mapped,
  and the words `formatting` and `children` where the map drops them.
- `content_lost` is true when content may go: a data field of text, a
  place, `formatting` or `children`. A setting (a level, an alignment, a
  status) goes without it. When it is true the editor asks the user to
  confirm before converting.

Rules for an editor that converts:

1. It offers only the targets a block declares, and asks the user first
   when the entry's `content_lost` is true.
2. One conversion is one undo step: the new block replaces the old one, in
   its place, with the same id, in one change of the history.
3. Every target field nothing maps to starts by kind, as a new block does
   (a required one is always mapped: `conversion_target_required`).
4. The result is validated as any edit; a value the target refuses is not
   written.

`validateEditorManifest(manifest, type, {types})` checks the entries
against the registered types (`types`: a registry's `types` map; without
it the targets are not looked up): `conversion_invalid` (the shape),
`conversion_target_unknown`, `conversion_target_duplicate`,
`conversion_field_unknown` (an address missing on either side),
`conversion_field_duplicate`, `conversion_field_mismatch` (a text onto a
setting, or settings of different shapes), `conversion_loss_unlisted`,
`conversion_loss_unknown`, `conversion_content_lost_missing`,
`conversion_content_lost_unneeded` and `conversion_target_required`.

The SIMAI Framework's own: `content.paragraph`, `content.heading`,
`content.quote`, `content.list`, `content.alert` (a callout) and
`content.code` convert into each other both ways, 26 entries; a list does
not turn into a quote or an alert, nor those into a list, since a list's
blocks are its items. `content.quote` has an editor manifest without fields
for its conversions.

### Places

A slot may say more about what it holds (type manifest schema 1.7.0):

| Key | Says |
|:---|:---|
| `role: "body"` | the place is the whole block: a drop anywhere on its empty area goes into it; one place at most |
| `accepts: "none"` | the place holds no blocks (its `min` and `max` are 0) |
| `accepts: "any"` | every type; it names no `types`, `categories` or `groups` |
| `exclude` | types the place refuses, e.g. `layout.columns` in a column |
| `depth` | how many levels of the block's own type may stand inside each other through this place: `1` lets no card stand in a card; unset, no limit |

```json
"slots": {
  "body":   {"min": 0, "max": 10, "categories": ["content"], "role": "body", "depth": 1},
  "footer": {"min": 0, "max": 3, "categories": ["content"], "exclude": ["content.quote"]}
}
```

The catalogue offers a place only what it accepts (`slotAccepts`,
`slotPlaces` list the keys).

### Repeated parts: items and run

Since core.runtime 1.97.0 (type manifest schema 1.8.0) a block says which of
its children are repeated parts an editor may add, move, rename or remove in
place, on the canvas, without the panel. A slot that holds parts of one kind
(tabs, steps, list items, columns) says `items`; a block type that repeats
side by side as its own neighbours (questions, cards) says `run`:

| Key | Says |
|:---|:---|
| `axis` | how the parts stand: `inline` (in a row), `block` (in a column), `grid` (in rows and columns); required |
| `actions` | what an editor offers on one part, from `insert` (before or after), `move`, `duplicate`, `rename`, `kind`, `remove`; unset, every action the declaration can carry |
| `title_field` | the part's name: a text field typed in place on the part (`text@1` on its data); `rename` needs it |
| `kind_field` | the part's kind: a choice of the part's editor manifest; `kind` needs it |
| `label_key` | the word of one part (`Tab`, `Step`), for the editor's item bar |

```json
"slots": {
  "steps": {"min": 1, "max": 100, "types": ["content.step"],
            "items": {"axis": "block", "title_field": "title", "kind_field": "kind", "label_key": "sf.composition.content_steps.item"}}
},
"run": {"axis": "block", "title_field": "summary", "label_key": "sf.composition.content_details.item"}
```

The limits are the place's own: `min` and `max` of the slot (for a run, of
the slot the run stands in), so an editor offers no `remove` at `min` and no
`insert` at `max`. A place that accepts nothing (`accepts: "none"`, `max` 0)
has no parts. `SF.Composition.slotItems(manifest, slot)` and
`SF.Composition.typeRun(manifest, parentManifest, slot)` answer the
declaration with its actions and limits; `validateTypeManifest` refuses a
malformed one (`slot_items_invalid`, `type_run_invalid`) and, given the
editor manifests, a name that is not typed in place or a kind that is not a
choice (`slot_items_title_unknown`, `slot_items_kind_unknown`).

The built-in declarations: `content.tabs` (tabs, inline, named by `label`),
`content.steps` (steps, block, named by `title`, of a `kind`),
`content.list` (items, block; an item's text is the item, it has no other
name), `layout.columns` (columns, inline), and the runs of `content.details`
(block, named by `summary`) and `content.card` (grid, named by `title`).
Nothing a Document holds changes with them; a Document draws as before.

### Marks

Drawn for an editor, `render(document, {registry, options: {editing:
true}})`, the renderers write data attributes that tie the drawing to the
Document; a published page (`editing` false, the default) carries none.
The renderer writes them with `marks`:

| Call | Writes | On |
|:---|:---|:---|
| `marks.field('heading')`, `marks.field('items.2.title')` | `data-sf-composition-field` | the element whose text is the value, nothing else in it |
| `marks.item('items.2')` | `data-sf-composition-item` | the element of one list item, around its fields' marks |
| `marks.table('rows')` | `data-sf-composition-table` | the `table` element; cells are found by `tr`, `th`, `td` |
| `marks.slot('body')` | `data-sf-composition-slot` | the element that holds the place's children |
| `marks.placeholder(word)` | `data-sf-composition-placeholder` | beside a field's mark when the field has no value and the element shows the page's word instead (a new button reads «Button»): the text is not the value, an editor clears it on the first key (core.runtime 1.97.0) |
| `marks.handle(child.id)` | `data-sf-composition-handle` | a control of one part drawn outside the part's own element, such as a tab's button: the marks inside it belong to that part (core.runtime 1.97.0) |

```js
export default function render({ node, marks }) {
  const items = node.data.items.map((item, index) => `<li${marks.item(`items.${index}`)}><b${marks.field(`items.${index}.title`)}>${escapeHtml(item.title)}</b></li>`).join('');
  return `<section data-sf-composition-id="${escapeHtml(node.id)}"><h3${marks.field('heading')}>${escapeHtml(node.data.heading)}</h3><ol>${items}</ol></section>`;
}
```

A drawn text (`view: "drawn"`) the renderer does not mark is marked on the
block's own element. A part's name (`title_field`) is drawn and marked even
while it is empty, so it can be typed in; a tab's name is marked inside its
button, the handle, and the button is tied to its panel at runtime
(`aria-controls`). A host's editor manifests reach the render and the
check as `options.editorManifests`.

### The check

`validate(document, registry, {editorManifests})` refuses a Document that
breaks a declared field or place, with a named reason, and never throws
whatever a field holds: `field_value_type`, `field_required`,
`field_text_length`, `field_text_line_break`, `field_list_count`,
`field_list_item_invalid`, `field_list_item_id_invalid`,
`field_list_item_id_duplicate`, `field_table_rows`, `field_table_columns`,
`field_table_cell_type`, `slot_child_type_excluded`, `slot_accepts_none`,
`slot_depth_exceeded`. Where the type's schema already refused a value, its
reason stands alone.

`SF.Composition.checkMarks(html, document, registry, {editorManifests})`
reads a drawing made for editing: `mark_undeclared` (a mark names no
declared field, item or place), `mark_duplicate`, `mark_outside_item`,
`field_transformed` (the drawn text is not the stored value, or a table
draws other rows or cells), `slot_unmarked` (a block that writes marks
leaves a place unmarked); a list or table drawn without its mark is a
warning, `field_unmarked`: it is edited in the panel. Since core.runtime
1.97.0 a handle that names no part is `mark_undeclared`, two handles of one
part `mark_duplicate`, and a part whose name is declared (`title_field`) but
drawn unmarked is `item_title_unmarked`. A field marked as showing its
placeholder must hold no value (`field_transformed` otherwise). `validatePlaces` and
`validateTypeManifest` check the places, `validateFieldKinds` and
`validateEditorManifest` the fields. The block check runs `checkMarks` on
every valid case (output group).

## Data from a host

A block never fetches. It declares which **shape** of data it takes, and the
host decides where the data comes from:

```json
"data_bindings": {"items": {"shapes": ["cards"], "empty_key": "sample.cards.empty"}},
"runtime": {"publishes": {"pagination": {"shape": "pagination", "binding": "items"}}}
```

- **Shapes** are small named contracts: `item`, `cards`, `gallery`,
  `section_title`, `menu`, and the runtime state `pagination`
  (`SF.Composition.DATA_SHAPES`). A host adds its own as `<owner>.<name>`
  (`createShapeRegistry`) and never changes these.
- **A binding** is the node's `bindings` entry of composition-document v1:
  `{owner, ref, target, revision}`, `ref` naming a source the host defines,
  `target` a key of `data_bindings`. What the host needs beside it lives in
  the extension `simai.composition:data`, keyed by the target: `shape`,
  `preset`, `mapping` (shape field to source field, e.g. `{"image":
  "PREVIEW_PICTURE"}`), `filter`, `sort`, `limit`, `page_param`, `params`
  (`{from: url | context | route, key}`) and `empty_text`. Only the host reads
  the query.
- **The source port** is what an editor asks a host: which sources give this
  shape, which fields a source has, and preview data for a binding.
  `SF.Composition.createSourcePort({sources, fields, preview})` checks every
  answer; Bitrix, Larena and the mail editor each implement the three
  functions.
- **Runtime links**: a pagination binds to the list's state with `{owner:
  "section", ref: "<list id>#pagination", target: "pagination"}`; the runtime
  resolves it inside the same section, never the host. The publishing type
  declares `runtime.publishes`, the accepting one `runtime.accepts`.

At render the host gives the data through `resolveBinding(binding, {node,
shape, settings})`. The renderer gets `resolvedBindings.<target>` and
`bindingStates.<target>`, one of `loading` (no answer yet), `empty`,
`error`, `ready` and `preview` (`render(..., {preview: true})`, demo data in
the editor). A source that throws, or answers outside its shape, leaves its
block in `error` (`binding_failed`, `binding_shape_mismatch`) and the page
still draws. The render result lists the runtime links in `runtime` for the
page to keep them live.

A host that keeps pictures itself (in the browser, before a server store)
names them in `content.figure` and `content.media` as it likes (`media:<id>`)
and gives the address at render through `resolveSource(src, {node})`, which
may answer a promise. The answer may be a `blob:` address of the page's own
origin besides what the Document's URL rule allows; any other answer draws
nothing and is reported as `unsafe_url` at `node:<id>.data.src`. Without a
resolver a stored `blob:` address stays `unsafe_url`. A host that keeps its
files behind a store gives the addresses of its `media:<id>` references, for
pictures and for files (`content.file` `href`), through the render option
`media(ref, {node, field})`; without it the block draws a placeholder and the
page is drawn ([Media references](composition-content-types.md#media-references)).

The check draws a data block in every state, with demo data of its shape
(`SF.Composition.demoData(shape)`) and with a hostile answer (markup in every
text, `javascript:` in every address): the block draws its element in each
state (`data_state_not_drawn`), and a host's answer is text the renderer
escapes and addresses it checks.

## Site blocks

The editor's block builder makes a **site block**: a type of the site's
catalogue (`site.*`) composed of existing blocks, with the parameters an
author may set. It is not written by hand:

```js
const {manifest, diagnostics} = SF.Composition.defineComposedType({
  type: 'site.promo', version: '1.0.0', profiles: ['ui-layout'],
  catalogue: {group: 'marketing', label_key: 'site.promo.name'},
  root: {id: 'box', type: 'layout.area', props: {padding: 4}, slots: {default: [/* heading "title", paragraph "lead" */]}},
  exposed: [{key: 'padding', path: 'box', target: 'props.padding'}],
}, registry);
```

The manifest's `composed.root` is the tree and `exposed` the parameters;
their schema is their target's, their default the tree's value, and the
renderer is the SIMAI Framework's `composed`. On a page an instance is
closed: it stores its type, the version it was written against (extension
`simai.composition:composed`), the exposed values in `props` and the texts
by path in `data.texts` (`"title/content": [...]`), nothing else. It draws
the type's **current** tree, so a new version reaches every instance while
the author's texts and values stay; the drawn ids are `<instance
id>:<tree id>`, so an editor maps a click back to a text path
(`composedPart`). A text whose block a new version removed is kept and not
drawn (`composed_text_orphaned`); `SF.Composition.upgradeComposed(document,
registry)` moves every instance to the current version and reports what it
dropped. The check accepts a site block's `type.json` (renderer `builtin`
`composed`) and holds its tree and its parameters to the definition
(`composed_schema_drift`).

### The form of a site block

A site block has no `editor.json`. Its form is its `exposed` list, each
parameter drawn by the field its target type's editor manifest declares for
that target, renamed to the exposed key and pointed at the instance's
`props.<key>`; the words are the exposed `label_key`, else the target
field's; the default is the tree's value:

```js
const form = SF.Composition.composedEditorFields(manifest, instance, {registry, editorManifests});
// form.manifest: an editor manifest v1 of the site block's version, made fresh, never stored
// form.fields:   projected as projectEditorFields does (value, source, screens)
// form.origins:  {padding: {path: 'box', type: 'layout.area', target: 'props.padding'}}
```

`editorManifests` are the product blocks' editor manifests (the SIMAI
Framework's own are always read). A target whose type declares no field for
it has no form field: `composed_editor_field_missing`, a warning in the
check. Texts are not in the form; the editor edits them in place by their
path (a field edited in place is never exposed as a parameter, and the tree
of a site block drawn for editing carries no marks). The gear opens the
first five exposed parameters (`quick`).

### Where site blocks live

The host stores a site's blocks in the **site's scope**: the type manifests
the block builder made (each version an author saved stays, so an instance
written against an older one still names it) and their words. The SIMAI
Framework keeps no copy and no global catalogue of them. A site moves its
blocks with an **export file**:

```json
{
  "schema": "simai.composition.site-blocks",
  "schema_version": 1,
  "site": "example.com",
  "exported_at": "2026-11-03T12:00:00Z",
  "types": [ { "type": "site.promo", "version": "1.1.0", "composed": {"root": {}}, "exposed": [] } ],
  "words": { "en": {"site.promo.name": "Promo"}, "ru": {"site.promo.name": "Промо"} }
}
```

- `types` holds whole type manifests as `defineComposedType` returned them,
  the current version of each block (an older version only while a stored
  Document still names it).
- `words` holds the keys the manifests name (`catalogue.label_key`,
  `exposed[].label_key`), per locale.
- On import the host remakes each manifest with `defineComposedType` from its
  `type`, `version`, `profiles`, `category`, `catalogue`, `composed.root` and
  `exposed` against its own registry, and refuses one that differs
  (`validateTypeManifest` reports `composed_schema_drift`) or whose tree names
  a type the site does not have. A type already present at the same version
  with other content is a conflict the host shows; it is never overwritten
  silently.
- The file holds no Documents, no data and no secrets: pages move with their
  own export.

## Helpers for a block editor

Since core.runtime 1.81.0 `SF.Composition` also gives the helpers an editor of
blocks (sf-editor) reads and edits a Document with, so the editor takes them
from the runtime the page already loaded instead of carrying its own copy:

- `isComposed(manifest)`: true when a type manifest is a site block (it has
  `composed.root`).
- `textFields(manifest)`: the names of a type's text fields (inline content
  an author writes), for any type manifest.
- `isBreakpointValue(value)`: true when a value is given per screen: an object
  whose keys are all breakpoint names (`UTILITY_BREAKPOINTS`).
- `isResponsive(schema)`: true when a parameter's schema takes a value per
  screen.
- `inlineLength(content)`: the length of inline content in offsets (each
  character one, each atom and break one).
- `sliceInline(content, start, end)`: the inline content between two offsets,
  marks and links kept.
- `readInlineDom(root, {marks, links, collapse})`: inline content read from a
  DOM subtree; foreign markup and styles are dropped.
- `renderInlineDom(document, content)`: inline content drawn as a
  DocumentFragment, with the element nesting the renderer uses.
- `textOffset(root, container, offset)`: the offset of a DOM position inside
  `root`.

They are the same functions the composition modules and sf-editor-inline use
(`SF.InlineEditor` keeps `readInlineDom`, `renderInlineDom` and `textOffset`).
An editor that may meet an older core checks for the name before it calls it.

## Versioning

`version` in `type.json` is the block's version, and `type_version` in
`editor.json` names the same one exactly (`editor_type_registration_mismatch`
otherwise). A Document names a type, not its version: every Document saved
with the block must stay valid and draw the same under each later version of
that name. So the version moves the way the conformance kit's does:

- **patch**: a renderer fix that keeps every case's HTML, a case added, words
  corrected;
- **minor**: an optional data key or parameter added, a choice added, a slot's
  `max` raised; every existing case still passes as it is;
- **major**: anything that refuses or redraws a stored Document (a key removed
  or renamed, a new required key, a choice removed, the HTML of an existing
  case changed). Under the same name that needs the host to migrate its
  Documents first; otherwise it is a new type name, and the old one stays
  registered while Documents hold it.

A drift shows in the check as `case_html_mismatch`: either the renderer is
wrong, or the change is meant, the cases are rewritten with `--update` and the
version moves.

## Unknown types stay opaque

A host that does not know a type never guesses it:

- `validate` reports `type_unknown` at the node, the Document is invalid, and
  `render` draws nothing: a page is never half drawn;
- the content editor sf-editor-content (formerly sf-content-editor) shows an
  unknown node as a placeholder with its type name, keeps its data and slots
  byte for byte, and only moves or removes it whole; the inline editor does
  the same with an inline entry it does not know;
- nothing is dropped silently: the host learns of an unknown type when it
  validates, not by losing it.
- an editor's canvas may ask for the page anyway: `render(document,
  {registry, options: {unknown: 'placeholder'}})` (and `validate` with the same
  option) makes `type_unknown` a notice instead of a refusal, draws the node as
  `<div class="sf-composition-unknown" role="note"
  data-sf-composition-type data-sf-composition-id>` holding its type name, and
  draws the rest of the page. Nothing of the node's data or slots is drawn,
  the Document and its digest stay unchanged, every other problem still
  refuses. The default, `unknown: 'refuse'`, is what a publishing host keeps;
  any other value throws `composition_unknown_mode_invalid`.

So a Document holding a block survives a host without the block, and comes
back unchanged when it is saved there. The check asks this of the runtime: a
host without the block refuses the case Document whole (`unknown_not_refused`,
`unknown_drawn`), a type the block does not know inside its slot is refused
the same way and kept as it came (`unknown_child_accepted`,
`unknown_child_drawn`, `unknown_child_changed`), and the renderer leaves every
node byte for byte (`renderer_mutates_node`).

## The check

`node kits/block/check.mjs <block folder>` runs five groups on the SIMAI
Framework's own Composition runtime:

| Group | Asks |
|:---|:---|
| `manifest` | `type.json` against the published schema, the namespace, closed schemas with the validator's keywords, the catalogue place, each variant as a Document, every utility a parameter prints, the data shapes, a site block's tree; `editor.json` by `validateEditorManifest` and the field kinds |
| `renderer` | `renderer.mjs` exports a function; unregistered the type draws nothing, registered it draws the block with its id and its slots |
| `form` | every required scalar has a field, the form builds for every node in the cases, every offered value keeps the Document valid, the words |
| `output` | every case under the conformance kit's rule: `valid`, the HTML (`contracts/conformance/structured-content/README.md`, "Comparing HTML"), the diagnostics, the assets; every output and every hostile value drawn safely; a data block in every state |
| `unknown` | the opaque rule above |

A group that cannot run says so (`SKIP`, with the reason) and the block does
not pass. A warning (`WARN`) names something worth adding: a parameter with
no field, a choice no case draws, a missing word, no case the block refuses.

```text
SIMAI Framework block check: sample.quote 1.1.0 (src/core/kits/block/sample-quote)
  PASS  manifest  the type and editor manifests are valid
  PASS  renderer  the renderer is registered and draws the block
  PASS  form      the parameter form builds from the editor manifest
  PASS  output    JSON to HTML gives the expected output, and the output is safe
  PASS  unknown   an unknown type stays safe, the block is kept byte for byte
BLOCK_CHECK_PASS sample.quote@1.1.0 groups=5 cases=7 warnings=0
```

The exit code is 0 when the block passes, 1 when it does not, 2 when the
check could not run. `tests/block-author-kit.test.mjs` runs the check on the
samples and the template and on broken copies of the samples.
