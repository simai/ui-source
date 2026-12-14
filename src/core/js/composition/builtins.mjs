import { INLINE_EXTENSION_KEY, inlineComponentSchemas, inlineFieldSchema } from './inline-model.mjs';
import { REGION_ACCEPTS, REGION_LANDMARKS, REGION_PLACEMENTS } from './regions.mjs';
import { schemaFields } from './schema-name.mjs';
import { parameterSetFields } from './parameter-sets.mjs';

const SECTION_SETS = Object.freeze(['background', 'spacing', 'width', 'grid', 'alignment', 'breakout', 'visibility']);
// A heading's and a paragraph's own parameters (2026-11-04): how the text lines
// up and on which screens it shows, per screen.
const TEXT_SETS = Object.freeze(['alignment', 'visibility']);
// What a section prints when the Document leaves it unset (layout.section
// 1.2.0, visual parity 2026-11-04, as the accepted prototype draws it): space
// above and below (p-y-8) and the page container (width normal: frame
// container m-inline-auto), so in the default theme no text touches the
// page's edge. A section that sets its own values keeps them.
const SECTION_DEFAULTS = Object.freeze({ width: 'normal', padding_y: 8 });
// A layout grid keeps its columns on every screen, as the accepted prototype's
// features and cards grids do on the phone (layout.grid 1.1.0, 2026-11-04;
// measured there at 380: three columns, gap 20, its gap m). A Document sets
// the phone's own value where one column is wanted.
const GRID_DEFAULTS = Object.freeze({ columns: 3, gap: 5 });
const CONTAINER_DEFAULTS = Object.freeze({ width: 'narrow' });
const catalogueWord = (type) => `sf.composition.catalogue.type.${type.replace('.', '_').replaceAll('-', '_')}`;
// The catalogue's search words (owner decision C282): English here; Russian
// is the words the ru language file registered for sf-composition (its editor
// part, sf.composition.catalogue.keywords.<type>, the words joined by commas),
// read when they are asked, so a catalogue built after the file arrived
// finds «сетка». Empty until then.
const catalogueKeywords = (type, en) => {
  const key = `sf.composition.catalogue.keywords.${type.replace('.', '_').replaceAll('-', '_')}`;
  return Object.freeze(Object.defineProperty({ en: Object.freeze([...en]) }, 'ru', {
    enumerable: true,
    get: () => {
      const word = globalThis.__sfPageLanguage?.registered?.get?.('sf-composition')?.get?.('ru')?.[key];
      return typeof word === 'string' ? word.split(',').map((one) => one.trim()).filter(Boolean) : [];
    },
  }));
};
const variantWord = (type, id) => `sf.composition.catalogue.variant.${type.replace('.', '_').replaceAll('-', '_')}.${id.replaceAll('-', '_')}`;

// Text runs, links of text runs, and since content.heading and
// content.paragraph 1.1.0 the inline component atoms: one shape per declared
// name, never inside a link and without marks.
// Inline model 1.2.0 (2026-11-10): a soft line break {type: 'break', marks?}
// in every inline field and inside a link, and the mark strike.
export const CONTENT_FOREIGN_SOURCES = Object.freeze(['markdown', 'editorjs', 'html']);
const inlineMarksSchema = {
  type: 'array',
  uniqueItems: true,
  items: { enum: ['strong', 'em', 'code', 'strike'] },
};
const inlineTextSchema = {
  type: 'object',
  required: ['type', 'value'],
  additionalProperties: false,
  // Extension keys (a newer producer's lang, title, ...): kept by the inline model.
  patternProperties: { [INLINE_EXTENSION_KEY]: {} },
  properties: {
    type: { const: 'text' },
    value: { type: 'string', maxLength: 100000 },
    marks: inlineMarksSchema,
  },
};
const inlineBreakSchema = {
  type: 'object',
  required: ['type'],
  additionalProperties: false,
  patternProperties: { [INLINE_EXTENSION_KEY]: {} },
  properties: {
    type: { const: 'break' },
    marks: inlineMarksSchema,
  },
};
const inlineContentSchema = {
  type: 'array',
  items: {
    oneOf: [
      inlineTextSchema,
      inlineBreakSchema,
      {
        type: 'object',
        required: ['type', 'href', 'children'],
        additionalProperties: false,
        patternProperties: { [INLINE_EXTENSION_KEY]: {} },
        properties: {
          type: { const: 'link' },
          href: { type: 'string', minLength: 1, maxLength: 2048 },
          children: {
            type: 'array',
            minItems: 1,
            items: { oneOf: [inlineTextSchema, inlineBreakSchema] },
          },
        },
      },
      ...inlineComponentSchemas(),
      // Inline model 1.4.0 (2026-12-04, contract edition 1.1): the form field.
      inlineFieldSchema(),
    ],
  },
};

const routeEnd = {
          type: 'object',
          required: ['endpoint', 'port'],
          additionalProperties: false,
          properties: {
            endpoint: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,31}$' },
            port: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,31}$' },
          },
        };

const emptyObjectSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {},
};

// The first edition of the structured-content types (owner's decision
// 2026-10-31, the content standard's step 3). Where a SIMAI Framework
// component already has a word, the type uses it (content.alert takes status
// and appearance as sf-alert does); elsewhere Docara's parameter names stand
// (details open and layout, figure ratio and fit, code lang and title, steps
// current and layout, grid columns and gap, card variant, media side and
// ratio). A type's renderer draws the existing display parts; card, figure
// and the numbered procedure are CSS components of their own.

// The blocks a content container holds: any content type, or a Smart type.
// The item types (content.list-item, content.tab, content.step) are content
// too; Document validation keeps each inside its own parent.
const contentSlot = (min, max) => ({ min, max, categories: ['content', 'smart'] });
const contentManifest = (type, fields) => ({
  ...schemaFields('simai.composition.type-manifest', 1),
  type,
  version: '1.0.0',
  category: 'content',
  profiles: ['ui-layout', 'structured-content'],
  data_schema: emptyObjectSchema,
  props_schema: emptyObjectSchema,
  presentation: { views: ['default'], presets: [], modifiers: [] },
  slots: {},
  renderer: { kind: 'builtin', name: type },
  assets: [],
  capabilities: ['html'],
  ...fields,
});
const closed = (properties, required = []) => ({
  type: 'object',
  ...(required.length ? { required } : {}),
  additionalProperties: false,
  properties,
});
// A link target or an image source: the Document's URL rule (relative, a
// fragment, http(s), mailto, tel) is applied by validate on top of this.
const urlSchema = { type: 'string', minLength: 1, maxLength: 2048 };
const plainText = (maxLength) => ({ type: 'string', minLength: 1, maxLength });
// A picture source that a host validating with the registry alone can hold
// to the media rule (contract edition 1.1): no data:, javascript: or
// vbscript: address, whatever the case or leading blanks. validate applies
// the full URL rule on top. Older URL fields keep urlSchema (their schema
// is unchanged; validate's rule refuses the same addresses).
const pictureSource = { ...urlSchema, pattern: '^(?![\\s\\u0000-\\u001f]*(?:[Dd][Aa][Tt][Aa]|[Jj][Aa][Vv][Aa][Ss][Cc][Rr][Ii][Pp][Tt]|[Vv][Bb][Ss][Cc][Rr][Ii][Pp][Tt]):)' };
const sourceText = { type: 'string', maxLength: 200000 };
const imageData = {
  src: urlSchema,
  // The empty text marks an image that only decorates.
  alt: { type: 'string', maxLength: 1000 },
  width: { type: 'integer', minimum: 1, maximum: 100000 },
  height: { type: 'integer', minimum: 1, maximum: 100000 },
};
// One list for the figure, the media block and a card's picture (owner
// decision C188 (6)); 3/4, the one vertical ratio, since content.figure and
// content.media 1.2.0 (owner decision C230, 2026-11-16).
// Page sizes of the paged outputs (contract edition 1.1): ISO A3-A5, US Letter and Legal.
export const CONTENT_PAGE_SIZES = Object.freeze(['A3', 'A4', 'A5', 'Letter', 'Legal']);
// A page margin in whole millimetres.
const pageMargin = { type: 'integer', minimum: 0, maximum: 100 };
export const CONTENT_RATIOS = Object.freeze(['1/1', '4/3', '3/2', '16/9', '21/9', '3/4']);
export const CONTENT_ALERT_STATUSES = Object.freeze(['neutral', 'info', 'success', 'warning', 'error']);
export const CONTENT_ALERT_APPEARANCES = Object.freeze(['default', 'outlined', 'flat']);
// A media type in its lowercase form: type/subtype, no parameters.
export const CONTENT_FILE_MIME = '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$';
export const CONTENT_TABLE_HEADERS = Object.freeze(['row', 'column', 'both', 'none']);
// A table's look (content.table 1.4.0, owner 2026-12-12): in a frame (the
// default), or without one and with stripes, as Docara draws its tables
// (.table.table-stripe; Larena msg-30c0accb).
export const CONTENT_TABLE_LOOKS = Object.freeze(['frame', 'stripe']);

const TABLE_START = Object.freeze(Array.from({ length: 3 }, () => Object.freeze(Array.from({ length: 3 }, () => Object.freeze([])))));
const emptyCell = (cell) => cell === undefined || (Array.isArray(cell) && cell.length === 0);

/**
 * The merged cells of a table that stand (content.table 1.4.0), and the
 * problems of those that do not. A span stands when it covers more than one
 * cell, lies inside the table (its rows, and the longest row's columns), does
 * not cross from a head row into the body, overlaps no other span and every
 * cell it covers besides its anchor is empty. A renderer draws only the spans
 * that stand; validate reports the rest. Pure: rows are inline content.
 * @returns {{spans: Array<{row:number,column:number,rows:number,columns:number}>, problems: Array<{code:string,index:number,message:string}>}}
 */
export function contentTableSpans(rows, spans, { headRow = false } = {}) {
  const grid = Array.isArray(rows) ? rows : [];
  const width = Math.max(0, ...grid.map((row) => (Array.isArray(row) ? row.length : 0)));
  const taken = new Map();
  const standing = [];
  const problems = [];
  (Array.isArray(spans) ? spans : []).forEach((span, index) => {
    const { row, column, rows: height, columns: breadth } = span || {};
    if (![row, column, height, breadth].every(Number.isInteger) || row < 0 || column < 0 || height < 1 || breadth < 1) return problems.push({ code: 'table_span_invalid', index, message: 'A span is {row, column, rows, columns}, whole numbers' });
    if (height === 1 && breadth === 1) return problems.push({ code: 'table_span_invalid', index, message: 'A span covers more than one cell' });
    if (row + height > grid.length || column + breadth > width) return problems.push({ code: 'table_span_outside', index, message: `A span reaches past the table of ${grid.length} rows and ${width} columns` });
    if (headRow && row === 0 && height > 1) return problems.push({ code: 'table_span_crosses_head', index, message: 'A span does not cross from the head row into the body' });
    const cells = [];
    for (let r = row; r < row + height; r += 1) for (let c = column; c < column + breadth; c += 1) cells.push([r, c]);
    if (cells.some(([r, c]) => taken.has(`${r}:${c}`))) return problems.push({ code: 'table_span_overlap', index, message: 'Two spans cover one cell' });
    if (cells.some(([r, c]) => (r !== row || c !== column) && !emptyCell(grid[r]?.[c]))) return problems.push({ code: 'table_span_covers_content', index, message: 'A span covers a cell that is not empty' });
    for (const [r, c] of cells) taken.set(`${r}:${c}`, index);
    standing.push({ row, column, rows: height, columns: breadth });
    return undefined;
  });
  standing.sort((left, right) => left.row - right.row || left.column - right.column);
  return { spans: standing, problems };
}
// The kinds of a step (content.step 1.4.0).
export const CONTENT_STEP_KINDS = Object.freeze(['default', 'done', 'current']);
// Which parent an item type stands in; validate reports any other place.
export const CONTENT_ITEM_PARENTS = Object.freeze({
  'content.list-item': 'content.list',
  'content.tab': 'content.tabs',
  'content.step': 'content.steps',
});

// A SIMAI Framework icon name (Material Symbols): what sf-icon draws.
const iconName = { type: 'string', pattern: '^[a-z0-9][a-z0-9_]{0,63}$' };
// What a form field submits under: a form control name.
const fieldName = { type: 'string', pattern: '^[A-Za-z_][A-Za-z0-9_.\\[\\]-]{0,63}$' };
// A layout type of the one block editor: a ui-layout block with parameter sets.
const layoutManifest = (type, fields) => ({
  ...schemaFields('simai.composition.type-manifest', 1),
  type,
  version: '1.0.0',
  category: 'layout',
  mode: 'composite',
  profiles: ['ui-layout'],
  data_schema: emptyObjectSchema,
  props_schema: emptyObjectSchema,
  presentation: { views: ['default'], presets: [], modifiers: [] },
  renderer: { kind: 'builtin', name: type },
  assets: [],
  capabilities: ['html'],
  ...fields,
});
// An element type: one smart element, printed from its inputs.
const elementManifest = (type, asset, fields) => ({
  ...schemaFields('simai.composition.type-manifest', 1),
  type,
  version: '1.0.0',
  category: 'smart',
  mode: 'leaf',
  profiles: ['ui-layout'],
  presentation: { views: ['default'], presets: [], modifiers: [] },
  slots: {},
  renderer: { kind: 'builtin', name: type },
  assets: [asset],
  capabilities: ['html'],
  ...fields,
});

export const BUILTIN_TYPE_MANIFESTS = Object.freeze([
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.page',
    version: '1.0.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: emptyObjectSchema,
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: {
      default: { min: 0, max: 500, categories: ['layout', 'content', 'smart'] },
    },
    renderer: { kind: 'builtin', name: 'layout.page' },
    assets: [],
    capabilities: ['html'],
  },
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.section',
    // 1.1.0 (2026-11-03): the parameter sets of the one block editor --
    // background, spacing, width, columns, alignment, edge to edge and
    // visibility, all SIMAI Framework utilities (parameter-sets.mjs).
    // 1.2.0 (2026-11-04): the section prints its spacing and width by default
    // (parameter_defaults: p-y-8, the page container), and offers variants.
    // A Document that sets them keeps its own values.
    // 1.3.0 (2026-11-04): the accent variant is the primary role's own fill
    // with on-primary text (background accent), as the prototype draws it,
    // not the primary container's light tint.
    // 1.4.0 (2026-11-16, owner decision C212 (4)): the content part's blocks
    // stand in a flex column one gap apart (flex flex-col gap-y-3, a gap the
    // Document sets as gap-*), no longer space-y-*, a retired class. The page
    // draws the same; the printed HTML differs.
    version: '1.4.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: emptyObjectSchema,
    parameter_sets: SECTION_SETS,
    parameter_defaults: SECTION_DEFAULTS,
    variants: [
      { id: 'plain', label_key: variantWord('layout.section', 'plain') },
      { id: 'soft', label_key: variantWord('layout.section', 'soft'), props: { background: 'container' } },
      { id: 'accent', label_key: variantWord('layout.section', 'accent'), props: { background: 'accent' } },
      { id: 'text', label_key: variantWord('layout.section', 'text'), props: { width: 'narrow' }, slots: { default: [{ id: 'area', type: 'layout.area' }] } },
      { id: 'two-columns', label_key: variantWord('layout.section', 'two-columns'), props: { columns: { xs: 1, md: 2 }, gap: 6 } },
    ],
    presentation: {
      views: ['default'],
      presets: ['surface', 'contrast'],
      modifiers: ['contained', 'spacious'],
    },
    slots: {
      default: { min: 0, max: 500, categories: ['layout', 'content', 'smart'] },
    },
    renderer: { kind: 'builtin', name: 'layout.section' },
    assets: [],
    capabilities: ['html'],
  },
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.columns',
    // 1.1.0: columns and gap take a value per screen and print SIMAI Framework
    // grid utilities (one block editor, owner 2026-11-03); a 1.0.0 value (one
    // integer for every screen, no gap) stays valid.
    // Since core.runtime 1.98.0 (in-place actions, type manifest 1.8.0) the
    // columns are its repeated parts, side by side (items). What an editor
    // offers, not what a Document holds: the type version stays.
    version: '1.1.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        columns: { type: 'integer', minimum: 1, maximum: 12, default: 1, 'x-simai-utility': { class: 'grid-col-{value}', responsive: true } },
        gap: { type: 'integer', minimum: 0, maximum: 8, 'x-simai-utility': { class: 'gap-{value}', responsive: true } },
      },
    },
    presentation: { views: ['default'], presets: [], modifiers: ['equal', 'responsive'] },
    slots: {
      columns: { min: 1, max: 12, categories: ['layout', 'content', 'smart'], items: { axis: 'inline', actions: ['insert', 'move', 'duplicate', 'remove'], label_key: 'sf.composition.layout_columns.item' } },
    },
    renderer: { kind: 'builtin', name: 'layout.columns' },
    assets: ['composition/layout'],
    capabilities: ['html'],
  },
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'content.heading',
    // 1.2.0 (2026-11-04, visual parity): alignment and visibility per screen,
    // the SIMAI Framework sets a section takes (text-*, hidden/block).
    // 1.3.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
    // 1.4.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.5.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    version: '1.5.0',
    category: 'content',
    mode: 'leaf',
    profiles: ['ui-layout', 'structured-content'],
    data_schema: {
      type: 'object',
      required: ['content'],
      additionalProperties: false,
      properties: {
        level: { type: 'integer', minimum: 1, maximum: 6 },
        content: inlineContentSchema,
      },
    },
    props_schema: emptyObjectSchema,
    parameter_sets: TEXT_SETS,
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: {},
    renderer: { kind: 'builtin', name: 'content.heading' },
    assets: [],
    capabilities: ['html', 'rich-text'],
  },
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'content.paragraph',
    // 1.3.0 (2026-11-04): alignment and visibility per screen, as the heading.
    // 1.4.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
    // 1.5.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.6.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    version: '1.6.0',
    category: 'content',
    mode: 'leaf',
    profiles: ['ui-layout', 'structured-content'],
    data_schema: {
      type: 'object',
      required: ['content'],
      additionalProperties: false,
      properties: { content: inlineContentSchema },
    },
    props_schema: emptyObjectSchema,
    parameter_sets: TEXT_SETS,
    // G-39 (1.2.0): the prototype's lead is 19/30 px in the variant ink; the
    // SIMAI Framework's large body text role (20/28 px, 16/24 on the phone) in
    // on-surface-variant. Muted is the variant ink alone.
    presentation: { views: ['default'], presets: [], modifiers: ['lead', 'muted'], modifier_utilities: { lead: ['text-2', 'color-on-surface-variant'], muted: ['color-on-surface-variant'] } },
    slots: {},
    renderer: { kind: 'builtin', name: 'content.paragraph' },
    assets: [],
    capabilities: ['html', 'rich-text'],
  },
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.regions',
    version: '1.0.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: emptyObjectSchema,
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: {
      regions: { min: 1, max: 12, types: ['layout.region'] },
    },
    renderer: { kind: 'builtin', name: 'layout.regions' },
    assets: [],
    capabilities: ['html', 'regions'],
  },
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.region',
    version: '1.0.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: {
      type: 'object',
      required: ['name', 'landmark'],
      additionalProperties: false,
      properties: {
        name: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,31}$' },
        landmark: { enum: [...REGION_LANDMARKS] },
        placement: { enum: [...REGION_PLACEMENTS] },
        label: { type: 'string', minLength: 1, maxLength: 120 },
        sticky: { type: 'boolean' },
        accepts: { type: 'array', minItems: 1, uniqueItems: true, items: { enum: [...REGION_ACCEPTS] } },
        min_items: { type: 'integer', minimum: 0, maximum: 500 },
        max_items: { type: 'integer', minimum: 0, maximum: 500 },
      },
    },
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: {
      default: { min: 0, max: 500, categories: ['layout', 'content', 'smart'] },
    },
    renderer: { kind: 'builtin', name: 'layout.region' },
    assets: [],
    capabilities: ['html', 'regions'],
  },  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.scope',
    version: '1.0.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: {
      type: 'object',
      required: ['routes'],
      additionalProperties: false,
      properties: {
        routes: {
          type: 'array',
          minItems: 1,
          maxItems: 32,
          items: {
            type: 'object',
            required: ['id', 'from', 'to'],
            additionalProperties: false,
            properties: {
              id: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,63}$' },
              from: routeEnd,
              to: routeEnd,
            },
          },
        },
      },
    },
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: {
      default: { min: 1, max: 500, categories: ['layout', 'content', 'smart'] },
    },
    renderer: { kind: 'builtin', name: 'layout.scope' },
    assets: [],
    capabilities: ['html', 'hydration', 'routing'],
  },
  // A text area of a layout (one block editor, owner 2026-11-03): where an
  // author writes. A page may hold several; the rest of the layout is the
  // designer's, and the host grants the rights. Its padding and visibility are
  // SIMAI Framework utilities per screen (x-simai-utility, utilities.mjs),
  // never inline styles.
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'layout.area',
    version: '1.0.0',
    category: 'layout',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: emptyObjectSchema,
    props_schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        padding: { type: 'integer', minimum: 0, maximum: 8, 'x-simai-utility': { class: 'p-{value}', responsive: true } },
        hidden: { type: 'boolean', default: false, 'x-simai-utility': { values: { true: 'hidden', false: 'block' }, responsive: true } },
      },
    },
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: {
      default: { min: 0, max: 500, categories: ['content', 'smart'], label_key: 'sf.composition.layout_area.content', empty_key: 'sf.composition.layout_area.empty' },
    },
    renderer: { kind: 'builtin', name: 'layout.area' },
    assets: [],
    capabilities: ['html', 'content-area'],
  },
  // Layout types of the one block editor (visual parity, 2026-11-04; G-21):
  // a container that holds part of a section in its own width, a grid of
  // equal cells, and an empty space. Each prints SIMAI Framework utilities
  // only, through its parameter sets and props.
  layoutManifest('layout.container', {
    // 1.1.0 (2026-11-16, owner decision C212 (4)): the content part is a flex
    // column, its blocks gap-y-3 apart, no longer space-y-3 (retired).
    version: '1.1.0',
    parameter_sets: ['width', 'spacing', 'background', 'visibility'],
    parameter_defaults: CONTAINER_DEFAULTS,
    slots: { default: { min: 0, max: 500, categories: ['layout', 'content', 'smart'] } },
    catalogue: { group: 'layout', icon: 'width_normal', label_key: catalogueWord('layout.container'), keywords: catalogueKeywords('layout.container', ['container', 'width', 'wrapper']), order: 140 },
    variants: [
      { id: 'narrow', label_key: variantWord('layout.container', 'narrow') },
      { id: 'normal', label_key: variantWord('layout.container', 'normal'), props: { width: 'normal' } },
      { id: 'soft', label_key: variantWord('layout.container', 'soft'), props: { background: 'container', padding_y: 4, padding_x: 4 } },
    ],
  }),
  layoutManifest('layout.grid', {
    // 1.1.0 (2026-11-04): its columns hold on the phone (three, gap 5), and
    // its card variants keep theirs, as the prototype draws them at 380.
    version: '1.1.0',
    parameter_sets: ['grid', 'visibility'],
    parameter_defaults: GRID_DEFAULTS,
    slots: { default: { min: 0, max: 48, categories: ['layout', 'content', 'smart'] } },
    catalogue: { group: 'layout', icon: 'grid_on', label_key: catalogueWord('layout.grid'), keywords: catalogueKeywords('layout.grid', ['grid', 'tiles', 'gallery', 'cells']), order: 150 },
    variants: [2, 3, 4].map((count) => ({
      id: `cards-${count}`,
      label_key: variantWord('layout.grid', `cards-${count}`),
      props: { columns: count },
      slots: { default: Array.from({ length: count }, (_, index) => ({ id: `card-${index + 1}`, type: 'content.card' })) },
    })),
  }),
  layoutManifest('layout.spacer', {
    mode: 'leaf',
    props_schema: closed({
      size: { type: 'integer', minimum: 1, maximum: 8, 'x-simai-utility': { class: 'p-top-{value}', responsive: true } },
    }),
    parameter_sets: ['visibility'],
    parameter_defaults: { size: 6 },
    slots: {},
    catalogue: { group: 'layout', icon: 'height', label_key: catalogueWord('layout.spacer'), keywords: catalogueKeywords('layout.spacer', ['spacer', 'space', 'gap']), order: 160 },
  }),
  // Elements (visual parity, 2026-11-04; G-20): the smart elements a block
  // prints, each a type of its own so an author places it anywhere a block
  // goes. Its parameters are the element's inputs (smart.manifest.json, held
  // by elements.print); the type's defaults are the prototype's.
  elementManifest('element.button', 'smart/button', {
    // Unset, the button reads «Button» in the Document's language until the
    // author writes. With an address it is a link with the button's look
    // (sf-button 1.4.0 href); the Document's URL rule holds it.
    data_schema: closed({ text: plainText(200), href: urlSchema }),
    props_schema: closed({
      appearance: { enum: ['default', 'tonal', 'outline', 'link', 'surface'], default: 'default' },
      scheme: { enum: ['primary', 'secondary', 'on-surface', 'on-surface-variant'], default: 'primary' },
      size: { enum: ['1/2', '1', '2'], default: '1' },
      icon: iconName,
      icon_position: { enum: ['start', 'end'], default: 'start' },
    }),
    catalogue: { group: 'elements', icon: 'smart_button', label_key: catalogueWord('element.button'), keywords: catalogueKeywords('element.button', ['button', 'link', 'call to action', 'cta']), order: 100 },
    variants: [
      { id: 'plain', label_key: variantWord('element.button', 'plain') },
      { id: 'icon', label_key: variantWord('element.button', 'icon'), props: { icon: 'arrow_forward', icon_position: 'end' } },
      { id: 'outline', label_key: variantWord('element.button', 'outline'), props: { appearance: 'outline' } },
    ],
  }),
  elementManifest('element.button-icon', 'smart/button-icon', {
    // The label is what a screen reader says: an icon button has no words.
    // Unset, it says «Button» in the Document's language.
    data_schema: closed({ label: plainText(120) }),
    props_schema: closed({
      icon: { ...iconName, default: 'favorite' },
      appearance: { enum: ['default', 'tonal', 'outline', 'surface', 'ghost'], default: 'tonal' },
      scheme: { enum: ['primary', 'secondary', 'on-surface', 'on-surface-variant'], default: 'primary' },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'elements', icon: 'add_circle', label_key: catalogueWord('element.button-icon'), keywords: catalogueKeywords('element.button-icon', ['icon button', 'icon', 'button']), order: 110 },
  }),
  elementManifest('element.badge', 'smart/badge', {
    data_schema: closed({ text: plainText(120) }),
    props_schema: closed({
      appearance: { enum: ['main', 'tonal', 'outline'], default: 'tonal' },
      scheme: { enum: ['neutral', 'primary', 'secondary', 'tertiary'], default: 'primary' },
      size: { enum: ['1/3', '1/2', '1'], default: '1/2' },
      icon: iconName,
    }),
    catalogue: { group: 'elements', icon: 'label', label_key: catalogueWord('element.badge'), keywords: catalogueKeywords('element.badge', ['badge', 'tag', 'status', 'label']), order: 120 },
  }),
  elementManifest('element.icon', 'smart/icon', {
    // The label names the icon for a screen reader; without it the icon only decorates.
    data_schema: closed({ label: plainText(120) }),
    props_schema: closed({
      icon: { ...iconName, default: 'star' },
      size: { enum: ['1', '2', '3', '4', '5'], default: '2' },
    }),
    catalogue: { group: 'elements', icon: 'star', label_key: catalogueWord('element.icon'), keywords: catalogueKeywords('element.icon', ['icon', 'symbol', 'pictogram']), order: 130 },
  }),
  // Forms (2026-11-04; the ui-editor host's G-20): a form and its fields,
  // each field one SIMAI Framework Smart element printed from its inputs
  // (sf-input, sf-input-textarea, sf-checkbox, sf-switch, sf-dropdown,
  // sf-button with native-type submit). The form is a <form> around them;
  // where it is sent is the host's (action), checked by the Document's URL
  // rule. A field names what it submits (name); without a label, a field
  // whose name is a common one (name, phone, email, message) reads its word
  // in the Document's language, any other «Field»; so the variants carry
  // names, not words of one language.
  {
    ...schemaFields('simai.composition.type-manifest', 1),
    type: 'form.form',
    version: '1.0.0',
    category: 'smart',
    mode: 'composite',
    profiles: ['ui-layout'],
    data_schema: closed({ action: urlSchema }),
    props_schema: closed({ method: { enum: ['post', 'get'], default: 'post' } }),
    presentation: { views: ['default'], presets: [], modifiers: [] },
    slots: { default: { min: 0, max: 50, categories: ['content', 'smart'] } },
    renderer: { kind: 'builtin', name: 'form.form' },
    assets: [],
    capabilities: ['html'],
    catalogue: { group: 'forms', icon: 'contact_mail', label_key: catalogueWord('form.form'), keywords: catalogueKeywords('form.form', ['form', 'request', 'contact', 'feedback']), order: 100 },
    variants: [
      {
        id: 'request',
        label_key: variantWord('form.form', 'request'),
        slots: { default: [
          { id: 'name', type: 'form.input', data: { name: 'name' } },
          { id: 'phone', type: 'form.input', data: { name: 'phone' }, props: { input_type: 'tel' } },
          { id: 'send', type: 'form.button-submit' },
        ] },
      },
      {
        id: 'message',
        label_key: variantWord('form.form', 'message'),
        slots: { default: [
          { id: 'name', type: 'form.input', data: { name: 'name' } },
          { id: 'email', type: 'form.input', data: { name: 'email' }, props: { input_type: 'email' } },
          { id: 'text', type: 'form.textarea', data: { name: 'message' } },
          { id: 'send', type: 'form.button-submit' },
        ] },
      },
    ],
  },
  elementManifest('form.input', 'smart/input', {
    data_schema: closed({ label: plainText(200), placeholder: plainText(200), hint: plainText(300), name: fieldName }),
    props_schema: closed({
      input_type: { enum: ['text', 'email', 'tel', 'url'], default: 'text' },
      required: { type: 'boolean', default: false },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'forms', icon: 'input', label_key: catalogueWord('form.input'), keywords: catalogueKeywords('form.input', ['field', 'input', 'text field', 'email', 'phone']), order: 110 },
  }),
  elementManifest('form.textarea', 'smart/input-textarea', {
    data_schema: closed({ label: plainText(200), placeholder: plainText(200), hint: plainText(300), name: fieldName }),
    props_schema: closed({
      rows: { type: 'integer', minimum: 2, maximum: 12, default: 3 },
      required: { type: 'boolean', default: false },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'forms', icon: 'wrap_text', label_key: catalogueWord('form.textarea'), keywords: catalogueKeywords('form.textarea', ['text area', 'message', 'comment', 'multiline']), order: 120 },
  }),
  elementManifest('form.checkbox', 'smart/checkbox', {
    data_schema: closed({ label: plainText(300), hint: plainText(300), name: fieldName }),
    props_schema: closed({
      checked: { type: 'boolean', default: false },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'forms', icon: 'check_box', label_key: catalogueWord('form.checkbox'), keywords: catalogueKeywords('form.checkbox', ['checkbox', 'agree', 'consent', 'tick']), order: 130 },
  }),
  elementManifest('form.switch', 'smart/switch', {
    data_schema: closed({ label: plainText(300), hint: plainText(300), name: fieldName }),
    props_schema: closed({
      checked: { type: 'boolean', default: false },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'forms', icon: 'toggle_on', label_key: catalogueWord('form.switch'), keywords: catalogueKeywords('form.switch', ['switch', 'toggle', 'on off']), order: 140 },
  }),
  elementManifest('form.select', 'smart/dropdown', {
    // The options are words, one after another, separated by commas: what an
    // author writes in one field. Each option submits its own words.
    data_schema: closed({ label: plainText(200), placeholder: plainText(200), options: plainText(2000), name: fieldName }),
    props_schema: closed({
      required: { type: 'boolean', default: false },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'forms', icon: 'arrow_drop_down_circle', label_key: catalogueWord('form.select'), keywords: catalogueKeywords('form.select', ['select', 'dropdown', 'choice', 'list']), order: 150 },
  }),
  elementManifest('form.button-submit', 'smart/button', {
    // Unset, it reads «Send» in the Document's language.
    data_schema: closed({ text: plainText(200) }),
    props_schema: closed({
      appearance: { enum: ['default', 'tonal', 'outline'], default: 'default' },
      size: { enum: ['1/2', '1', '2'], default: '1' },
    }),
    catalogue: { group: 'forms', icon: 'send', label_key: catalogueWord('form.button-submit'), keywords: catalogueKeywords('form.button-submit', ['submit', 'send', 'button']), order: 160 },
  }),
  // The root of a structured-content Document: the page's blocks in order,
  // under the page's title (the accepted content editor prototype writes
  // this root).
  // 1.1.0 (2026-12-04, contract edition 1.1): page, the page settings of the
  // paged outputs (DOCX, print, PDF): size, orientation and margins in
  // millimetres. The screen ignores them; a converter without pages reports
  // them (not_expressible).
  contentManifest('content.document', {
    version: '1.1.0',
    mode: 'composite',
    profiles: ['structured-content'],
    data_schema: closed({
      title: { type: 'string', maxLength: 300 },
      page: closed({
        size: { enum: [...CONTENT_PAGE_SIZES] },
        orientation: { enum: ['portrait', 'landscape'] },
        margins: closed({
          top: pageMargin, right: pageMargin, bottom: pageMargin, left: pageMargin,
        }),
      }),
    }),
    slots: { default: contentSlot(0, 500) },
  }),
  // Since core.runtime 1.98.0 (in-place actions): its items are its
  // repeated parts, in a column; an item's text is the item, so it has no
  // separate name to rename. The type version stays (items is what an editor
  // offers, not what a Document holds).
  contentManifest('content.list', {
    mode: 'composite',
    props_schema: closed({
      ordered: { type: 'boolean' },
      start: { type: 'integer', minimum: 1, maximum: 1000000 },
    }),
    slots: { items: { min: 1, max: 500, types: ['content.list-item'], items: { axis: 'block', actions: ['insert', 'move', 'duplicate', 'remove'], label_key: 'sf.composition.content_list.item' } } },
  }),
  // 1.1.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
  contentManifest('content.list-item', {
    // 1.2.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.3.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    version: '1.3.0',
    mode: 'composite',
    data_schema: closed({ content: inlineContentSchema }, ['content']),
    // A nested list, or more paragraphs and code under the item's own line.
    slots: { default: contentSlot(0, 50) },
    capabilities: ['html', 'rich-text'],
  }),
  contentManifest('content.quote', {
    mode: 'composite',
    slots: { default: contentSlot(1, 100) },
  }),
  contentManifest('content.code', {
    mode: 'leaf',
    data_schema: closed({ code: sourceText }, ['code']),
    props_schema: closed({
      lang: { type: 'string', pattern: '^[a-z0-9][a-z0-9+#._-]{0,31}$' },
      title: plainText(200),
      numbers: { type: 'boolean' },
    }),
    assets: ['component/highlight'],
  }),
  contentManifest('content.divider', {
    mode: 'leaf',
    assets: ['component/contentDivider'],
  }),
  // Contract edition 1.1 (2026-12-04): a page break of the paged outputs
  // (DOCX, print, PDF): what follows starts a new page. The screen draws an
  // empty, hidden mark; Markdown has no place for it (not_expressible).
  contentManifest('content.page-break', {
    mode: 'leaf',
    profiles: ['structured-content'],
  }),
  // Contract edition 1.1 (2026-12-04): the signatures and seals of a business
  // document (a contract, an invoice, an act), one party each: its role
  // (Supplier, Customer), the signer's name, position and date (inline, so a
  // form field can stand there), and the pictures of the signature and the
  // seal, an address or a media reference the host resolves (media:<id>).
  // A paged output keeps the block on one page.
  contentManifest('content.signatures', {
    mode: 'leaf',
    profiles: ['structured-content'],
    data_schema: closed({
      title: inlineContentSchema,
      parties: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        // A party says something: an empty one is refused.
        items: { ...closed({
          role: plainText(200),
          name: inlineContentSchema,
          position: inlineContentSchema,
          date: inlineContentSchema,
          signature: closed({ src: pictureSource, alt: { type: 'string', maxLength: 1000 } }, ['src']),
          seal: closed({ src: pictureSource, alt: { type: 'string', maxLength: 1000 } }, ['src']),
        }), minProperties: 1 },
      },
    }, ['parties']),
    capabilities: ['html', 'rich-text'],
  }),
  // 1.0.1 (2026-11-10): a column's alignment is the text-align utility class on
  // its cells, not a style attribute; it looks the same. 1.1.0: inline model
  // 1.2.0 in its caption and cells (the break, the mark strike).
  contentManifest('content.table', {
    // 1.2.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.3.0 (2026-12-04, contract edition 1.1): inline model 1.4.0 (the form
    // field), and widths: one relative weight per column (1-100), read by the
    // paged outputs (DOCX, print); the screen table stays automatic, since a
    // renderer writes no style attribute.
    // 1.4.0 (2026-12-13, owner 2026-12-12, table look round): merged cells,
    // data.spans, each {row, column, rows, columns} from 0, the covered cells
    // kept empty in rows so the grid stays rectangular; and props.look, the
    // frame (default) or no frame with stripes (Docara's look).
    version: '1.4.0',
    mode: 'leaf',
    data_schema: closed({
      caption: inlineContentSchema,
      rows: {
        type: 'array',
        minItems: 1,
        maxItems: 1000,
        items: { type: 'array', minItems: 1, maxItems: 50, items: inlineContentSchema },
      },
      spans: {
        type: 'array',
        minItems: 1,
        maxItems: 1000,
        items: closed({
          row: { type: 'integer', minimum: 0, maximum: 999 },
          column: { type: 'integer', minimum: 0, maximum: 49 },
          rows: { type: 'integer', minimum: 1, maximum: 1000 },
          columns: { type: 'integer', minimum: 1, maximum: 50 },
        }, ['row', 'column', 'rows', 'columns']),
      },
    }, ['rows']),
    props_schema: closed({
      header: { enum: [...CONTENT_TABLE_HEADERS] },
      align: { type: 'array', maxItems: 50, items: { enum: ['start', 'center', 'end'] } },
      widths: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'integer', minimum: 1, maximum: 100 } },
      look: { enum: [...CONTENT_TABLE_LOOKS] },
    }),
    assets: ['utility/table-frame'],
    capabilities: ['html', 'rich-text'],
    // The catalogue offers the look without a frame as a starting state of
    // its own (Larena msg-30c0accb: the author picks it, and changes it in
    // the block's settings).
    // Each starts as a head row and two body rows of three empty cells.
    variants: [
      { id: 'frame', label_key: variantWord('content.table', 'frame'), data: { rows: TABLE_START } },
      { id: 'stripe', label_key: variantWord('content.table', 'stripe'), props: { look: 'stripe' }, data: { rows: TABLE_START } },
    ],
  }),
  // 1.1.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
  // 1.2.0 (2026-11-16, owner decision C230): ratio takes 3/4.
  contentManifest('content.figure', {
    // 1.3.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.4.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    version: '1.4.0',
    mode: 'leaf',
    data_schema: closed({ ...imageData, caption: inlineContentSchema }, ['src', 'alt']),
    props_schema: closed({
      ratio: { enum: ['auto', ...CONTENT_RATIOS] },
      fit: { enum: ['cover', 'contain'] },
    }),
    assets: ['component/figure'],
    capabilities: ['html', 'rich-text'],
  }),
  // 1.1.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
  contentManifest('content.alert', {
    // 1.2.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.3.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    version: '1.3.0',
    mode: 'composite',
    data_schema: closed({ title: inlineContentSchema }),
    props_schema: closed({
      status: { enum: [...CONTENT_ALERT_STATUSES] },
      appearance: { enum: [...CONTENT_ALERT_APPEARANCES] },
    }),
    slots: { default: contentSlot(0, 100) },
    assets: ['component/alerts'],
    capabilities: ['html', 'rich-text'],
  }),
  // 1.1.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
  contentManifest('content.details', {
    // 1.2.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.3.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    // Since core.runtime 1.98.0 (in-place actions): details standing next to
    // each other are one run of questions (run), each named by its summary;
    // the type version stays.
    version: '1.3.0',
    mode: 'composite',
    run: { axis: 'block', title_field: 'summary', label_key: 'sf.composition.content_details.item' },
    data_schema: closed({ summary: inlineContentSchema }, ['summary']),
    props_schema: closed({
      open: { type: 'boolean' },
      layout: { enum: ['surface', 'lines'] },
    }),
    slots: { default: contentSlot(0, 100) },
    capabilities: ['html', 'rich-text'],
  }),
  // Since core.runtime 1.98.0 (in-place actions): the tabs are its repeated
  // parts, in a row, each named by its label (items); the type version stays.
  contentManifest('content.tabs', {
    mode: 'composite',
    // The accessible name of the row of tabs.
    data_schema: closed({ label: plainText(120) }),
    slots: { tabs: { min: 1, max: 20, types: ['content.tab'], items: { axis: 'inline', title_field: 'label', label_key: 'sf.composition.content_tabs.item' } } },
    assets: ['component/tabs'],
  }),
  contentManifest('content.tab', {
    mode: 'composite',
    data_schema: closed({ label: plainText(120) }, ['label']),
    slots: { default: contentSlot(0, 100) },
  }),
  // Since core.runtime 1.98.0 (in-place actions): the steps are its repeated
  // parts, in a column, each named by its title and of its kind (items); the
  // type version stays.
  contentManifest('content.steps', {
    mode: 'composite',
    props_schema: closed({
      current: { type: 'integer', minimum: 1, maximum: 100 },
      layout: { enum: ['timeline', 'list'] },
    }),
    slots: { steps: { min: 1, max: 100, types: ['content.step'], items: { axis: 'block', title_field: 'title', kind_field: 'kind', label_key: 'sf.composition.content_steps.item' } } },
    assets: ['component/procedure'],
  }),
  // 1.1.0 (2026-11-10): inline model 1.2.0, the break and the mark strike.
  contentManifest('content.step', {
    // 1.2.0 (2026-11-16): inline model 1.3.0, the badge atom's icon-only (C134; compact its alias).
    // 1.3.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
    // 1.4.0 (core.runtime 1.98.0, owner decision 2026-12-12): the step's own
    // kind, drawn with the markers the procedure already has: done (the
    // filled marker with a check), current (the filled marker with a ring)
    // or default (the empty one). Unset, the steps' current decides, as
    // before.
    version: '1.4.0',
    mode: 'composite',
    data_schema: closed({ title: inlineContentSchema }),
    props_schema: closed({ kind: { enum: [...CONTENT_STEP_KINDS] } }),
    slots: { default: contentSlot(0, 100) },
    capabilities: ['html', 'rich-text'],
  }),
  contentManifest('content.grid', {
    mode: 'composite',
    props_schema: closed({
      columns: { type: 'integer', minimum: 1, maximum: 4 },
      gap: { type: 'integer', minimum: 0, maximum: 4 },
    }),
    slots: { default: contentSlot(1, 48) },
  }),
  // 1.1.0 (2026-11-16, owner decision C231, fulfils C188 (1)): the card's
  // header, sf-card-header -- the title (inline, drawn as the card's title)
  // and one action at its end, an icon link of size 1/2: action_icon, its
  // name for a screen reader action_label and action_href by the Document's
  // URL rule; it is drawn when all three are given. All optional; a card
  // without them is drawn as in 1.0.0.
  // 1.2.0 (2026-12-04): inline model 1.4.0, the form field (contract edition 1.1).
  // Since core.runtime 1.98.0 (in-place actions): cards standing next to
  // each other are one run (a grid of cards), each named by its title; the
  // type version stays.
  contentManifest('content.card', {
    version: '1.2.0',
    mode: 'composite',
    run: { axis: 'grid', title_field: 'title', label_key: 'sf.composition.content_card.item' },
    data_schema: closed({
      title: inlineContentSchema,
      action_icon: iconName,
      action_label: plainText(120),
      action_href: urlSchema,
    }),
    props_schema: closed({ variant: { enum: ['default', 'plain'] } }),
    slots: { default: contentSlot(0, 100) },
    assets: ['component/card', 'component/icon-buttons'],
    capabilities: ['html', 'rich-text'],
  }),
  // 1.1.0 (2026-11-16, owner decision C230): ratio takes 3/4.
  contentManifest('content.media', {
    version: '1.1.0',
    mode: 'composite',
    data_schema: closed({ ...imageData }, ['src', 'alt']),
    props_schema: closed({
      side: { enum: ['left', 'right'] },
      ratio: { enum: [...CONTENT_RATIOS] },
    }),
    slots: { default: contentSlot(0, 100) },
    assets: ['component/figure'],
  }),
  // A file to download, not to play in the page (content.media plays). Its
  // data is the shape the SIMAI Framework already uses for a stored file (the
  // property-view file type, sf-image-field's value): value the host's
  // reference, href the address it is fetched from, label the name shown
  // (else the address's last part), mime and size in bytes, both optional.
  // The renderer draws sf-download-file's row as a plain <a download>.
  contentManifest('content.file', {
    mode: 'leaf',
    data_schema: closed({
      value: { type: 'string', minLength: 1, maxLength: 2048 },
      href: urlSchema,
      label: plainText(300),
      mime: { type: 'string', maxLength: 255, pattern: CONTENT_FILE_MIME },
      size: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    }, ['href']),
    assets: ['component/download-file'],
  }),
  // The escape hatch: markup in the html@1 subset of sf-rich-text, cleaned at
  // render by that subset's one rule. The key is not "html": that word is
  // refused anywhere in a Document.
  contentManifest('content.html', {
    mode: 'leaf',
    data_schema: closed({ markup: sourceText }, ['markup']),
  }),
  // A block from another source kept as it came (2026-11-10, F2.2): the source
  // format and its text, never parsed into markup and never drawn on a public
  // page; an editor draws an inert placeholder naming the source. hash is
  // sha256:<hex> of raw as UTF-8: validate checks its form, normalize
  // recomputes it, and a mismatch keeps the block and draws nothing
  // (foreign_hash_mismatch). It goes back only to its own source format.
  // 1.1.0 (contract edition 1.2, Mirai24 remark 5): an optional text, the
  // block's plain readable text written by its producer (paragraphs apart by
  // one empty line, no markup). A reader that finds it prints it where raw
  // cannot go (render, Markdown outside the block's own format) and reports
  // form_normalized; hash stays over raw alone.
  contentManifest('content.foreign', {
    version: '1.1.0',
    mode: 'leaf',
    data_schema: closed({
      source: { enum: [...CONTENT_FOREIGN_SOURCES] },
      raw: { type: 'string', maxLength: 200000 },
      hash: { type: 'string', pattern: '^sha256:[0-9a-f]{64}$' },
      text: { type: 'string', minLength: 1, maxLength: 200000 },
    }, ['source', 'raw']),
  }),
  // Diagram and math draw with a runtime the SIMAI Framework does not carry
  // (a diagram engine, a TeX typesetter). They are registered types whose
  // renderer a host supplies -- createRegistry(manifests, {'content.diagram':
  // render}) -- and whose assets it loads on demand; without one, render
  // reports renderer_unavailable for the node.
  contentManifest('content.diagram', {
    mode: 'leaf',
    data_schema: closed({ source: sourceText }, ['source']),
    props_schema: closed({
      engine: { enum: ['mermaid'] },
      title: plainText(200),
    }),
    renderer: { kind: 'registered', name: 'content.diagram' },
    assets: ['composition/diagram'],
  }),
  contentManifest('content.math', {
    mode: 'leaf',
    data_schema: closed({ source: sourceText }, ['source']),
    props_schema: closed({ label: plainText(200) }),
    renderer: { kind: 'registered', name: 'content.math' },
    assets: ['composition/math'],
  }),
  // Where a layout puts the page's content: a layout document holds one, and
  // render(layout, {content: document}) draws the structured-content document
  // in its place. layout.region names an area whose nodes are the layout's
  // own; nothing in it stands for a document that comes from elsewhere.
  contentManifest('content.outlet', {
    mode: 'leaf',
    profiles: ['ui-layout'],
  }),
]);

// Published typed ports. Framework owns the element protocol; the product owns
// what a request means, data access and authorization.
//
// The list port is answered by sf-view-table (formerly sf-table), which lives
// in the SIMAI Framework Pro package since 2026-10-11 (the component folder in
// simai/ui-pro, package pro). The port stays here: it is a public contract of
// the free Framework (composition-ports.v1.json, the routing contract lock), and
// the package's tests read it from this file in their overlay of ui-source.

// The list port as the routing contract 1.0.0 published it, under the former
// tag. Frozen: its bytes are pinned by the lock (port:sf-table@1.0.0), so a
// consumer that pinned 1.0.0 stays valid. Not registered by default.
export const PORT_MANIFEST_SF_TABLE_1_0_0 = Object.freeze({
  ...schemaFields('simai.composition.port-manifest', 1),
  element: 'sf-table',
  version: '1.0.0',
  component: 'smart.data-view',
  component_version: '1.2.0',
  outputs: {
    selection: {
      value: 'record-ids.v1',
      summary: 'Explicit current-result selection of this instance, emitted once per change, including clearing.',
    },
  },
  inputs: {
    context: {
      value: 'record-ids.v1',
      effect: 'request',
      summary: 'Restricts this collection to records related to the given identities. The table clears its selection, enters loading and emits sf-table-query-intent with the route sequence; the host resolves the relation and access and answers with applyQueryResult.',
      request_event: 'sf-table-query-intent',
      result_method: 'applyQueryResult',
    },
  },
});

// 1.1.0 (2026-11-07): the same ports under the element's own tag sf-view-table
// (sf-view-table 1.14.0, rename plan R2) and its query event; values and
// effects unchanged.
export const BUILTIN_PORT_MANIFESTS = Object.freeze([
  {
    ...schemaFields('simai.composition.port-manifest', 1),
    element: 'sf-view-table',
    version: '1.1.0',
    component: 'smart.view-table',
    component_version: '1.14.0',
    outputs: {
      selection: {
        value: 'record-ids.v1',
        summary: 'Explicit current-result selection of this instance, emitted once per change, including clearing.',
      },
    },
    inputs: {
      context: {
        value: 'record-ids.v1',
        effect: 'request',
        summary: 'Restricts this collection to records related to the given identities. The table clears its selection, enters loading and emits sf-view-table-query with the route sequence; the host resolves the relation and access and answers with applyQueryResult.',
        request_event: 'sf-view-table-query',
        result_method: 'applyQueryResult',
      },
    },
  },
]);

// Former port element names (routing.mjs PORT_ELEMENT_ALIASES): a binding to
// sf-table finds the sf-view-table manifest until the record's remove_after.
export { PORT_ELEMENT_ALIASES as BUILTIN_PORT_ELEMENT_ALIASES } from './routing.mjs';



// One editor field of a first-edition content type: the label and help keys
// follow the type and the key, the owner is the SIMAI Framework.
const contentField = (type, key, plane, kind, fields) => {
  const name = type.replace('.', '_').replaceAll('-', '_');
  const property = kind === 'choice' || kind === 'text' ? { type: 'string', version: 2 }
    : kind === 'multiline' ? { type: 'multiline', version: 1 }
    : kind === 'integer' ? { type: 'integer', version: 1 } : { type: 'boolean', version: 1 };
  return {
    key,
    plane,
    target: key,
    property,
    constraints: kind === 'toggle' ? {} : kind === 'choice' ? { min_length: 1, max_length: 16 } : {},
    group: 'basic',
    visibility: 'visible',
    label_key: `sf.composition.${name}.${key}`,
    help_key: `sf.composition.${name}.${key}_help`,
    capability_hints: [`composition.${plane}.${key}`],
    permission_hints: ['composition.node.update'],
    owner: 'simai/framework',
    ...fields,
  };
};
const contentEditor = (type, fields) => ({
  ...schemaFields('simai.composition.editor-manifest', 1),
  type,
  type_version: '1.0.0',
  fields,
});
const advanced = { group: 'advanced', visibility: 'collapsed' };
// An address the host may fill from its own media (core.runtime 1.88.0, the
// ui-editor 1.12.0 usability pass): a picture's src and a file's href. The
// editor offers an upload there (a media:<id> reference); a plain address
// stays valid, the type's data schema is unchanged.
const MEDIA_PROPERTY = Object.freeze({ property: Object.freeze({ type: 'string', version: 2, format: 'media' }) });
// A field edited in place (the block standard, core.runtime 1.81.0): text@1,
// list@1 or table@1 of the node's data, with the limits its schema already
// keeps, so no stored Document is refused that was not refused before. Its
// renderer marks it when drawn for editing (options.editing).
const IN_PLACE_PROPERTY = { text: { type: 'text', version: 1 }, list: { type: 'list', version: 1 }, table: { type: 'table', version: 1 } };
const inPlaceField = (type, key, kind, constraints, extra = {}) => ({
  key,
  plane: 'data',
  target: key,
  property: IN_PLACE_PROPERTY[kind],
  constraints,
  group: 'basic',
  visibility: 'visible',
  label_key: `sf.composition.${type.replace('.', '_').replaceAll('-', '_')}.${key}`,
  ...extra,
  capability_hints: [`composition.data.${key}`],
  permission_hints: ['composition.node.update'],
  owner: 'simai/framework',
});
// Code, a formula and a diagram keep their source as typed: Enter types a new
// line. A formula and a diagram are drawn from it, so they are edited beside
// the drawing.
const SOURCE_TEXT = { inline: 'plain', enter: 'newline', max_length: 200000 };

const DECLARED_EDITOR_MANIFESTS = [
  {
    ...schemaFields('simai.composition.editor-manifest', 1),
    type: 'layout.section',
    type_version: '1.4.0',
    fields: [
      {
        key: 'surface',
        plane: 'presentation',
        target: 'preset',
        property: { type: 'string', version: 2 },
        constraints: { min_length: 1, max_length: 32 },
        group: 'preset',
        visibility: 'visible',
        choices: ['surface', 'contrast'],
        default: 'surface',
        label_key: 'sf.composition.layout_section.surface',
        help_key: 'sf.composition.layout_section.surface_help',
        capability_hints: ['composition.presentation.preset'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
      // 1.1.0: the fields of its parameter sets; 1.2.0: width and the space
      // above and below default to what the section prints unset.
      ...parameterSetFields({ parameter_sets: SECTION_SETS, parameter_defaults: SECTION_DEFAULTS }),
    ],
  },
  {
    ...schemaFields('simai.composition.editor-manifest', 1),
    type: 'layout.columns',
    type_version: '1.1.0',
    fields: [
      {
        key: 'columns',
        plane: 'props',
        target: 'columns',
        property: { type: 'integer', version: 1 },
        constraints: { min: 1, max: 12 },
        group: 'basic',
        visibility: 'visible',
        default: 2,
        label_key: 'sf.composition.layout_columns.columns',
        help_key: 'sf.composition.layout_columns.columns_help',
        capability_hints: ['composition.props.columns'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
      {
        key: 'gap',
        plane: 'props',
        target: 'gap',
        property: { type: 'integer', version: 1 },
        constraints: { min: 0, max: 8 },
        group: 'basic',
        visibility: 'visible',
        default: 4,
        label_key: 'sf.composition.layout_columns.gap',
        help_key: 'sf.composition.layout_columns.gap_help',
        capability_hints: ['composition.props.gap'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
    ],
  },
  {
    ...schemaFields('simai.composition.editor-manifest', 1),
    type: 'content.heading',
    type_version: '1.5.0',
    fields: [
      {
        key: 'level',
        plane: 'data',
        target: 'level',
        property: { type: 'integer', version: 1 },
        constraints: { min: 1, max: 6 },
        group: 'advanced',
        visibility: 'collapsed',
        default: 2,
        label_key: 'sf.composition.content_heading.level',
        help_key: 'sf.composition.content_heading.level_help',
        capability_hints: ['composition.data.level'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
      ...parameterSetFields({ parameter_sets: TEXT_SETS }),
      // The block standard F5 (E6): the heading's text, typed in place;
      // Enter splits it. Last, so the panel fields keep their places.
      inPlaceField('content.heading', 'content', 'text', { inline: 'rich', enter: 'split' }),
    ],
  },  {
    ...schemaFields('simai.composition.editor-manifest', 1),
    type: 'layout.region',
    type_version: '1.0.0',
    fields: [
      {
        key: 'placement',
        plane: 'props',
        target: 'placement',
        property: { type: 'string', version: 2 },
        constraints: { min_length: 1, max_length: 16 },
        group: 'basic',
        visibility: 'visible',
        choices: [...REGION_PLACEMENTS],
        default: 'block',
        label_key: 'sf.composition.layout_region.placement',
        help_key: 'sf.composition.layout_region.placement_help',
        capability_hints: ['composition.props.placement'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
      {
        key: 'label',
        plane: 'props',
        target: 'label',
        property: { type: 'string', version: 2 },
        constraints: { min_length: 1, max_length: 120 },
        group: 'basic',
        visibility: 'visible',
        label_key: 'sf.composition.layout_region.label',
        help_key: 'sf.composition.layout_region.label_help',
        capability_hints: ['composition.props.label'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
      {
        key: 'landmark',
        plane: 'props',
        target: 'landmark',
        property: { type: 'string', version: 2 },
        constraints: { min_length: 1, max_length: 16 },
        group: 'advanced',
        visibility: 'collapsed',
        choices: [...REGION_LANDMARKS],
        label_key: 'sf.composition.layout_region.landmark',
        help_key: 'sf.composition.layout_region.landmark_help',
        capability_hints: ['composition.props.landmark'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
      {
        key: 'sticky',
        plane: 'props',
        target: 'sticky',
        property: { type: 'boolean', version: 1 },
        constraints: {},
        group: 'advanced',
        visibility: 'collapsed',
        default: false,
        label_key: 'sf.composition.layout_region.sticky',
        help_key: 'sf.composition.layout_region.sticky_help',
        capability_hints: ['composition.props.sticky'],
        permission_hints: ['composition.node.update'],
        owner: 'simai/framework',
      },
    ],
  },
  contentEditor('layout.area', [
    contentField('layout.area', 'padding', 'props', 'integer', { constraints: { min: 0, max: 8 } }),
    contentField('layout.area', 'hidden', 'props', 'toggle', { default: false }),
  ]),
  // The layout and element types of the one block editor (2026-11-04).
  // The block standard F5 (E6): the paragraph's text, typed in place; Enter
  // splits it.
  { ...contentEditor('content.paragraph', [
    ...parameterSetFields({ parameter_sets: TEXT_SETS }),
    inPlaceField('content.paragraph', 'content', 'text', { inline: 'rich', enter: 'split' }),
  ]), type_version: '1.6.0' },
  { ...contentEditor('layout.container', parameterSetFields({ parameter_sets: ['width', 'spacing', 'background', 'visibility'], parameter_defaults: CONTAINER_DEFAULTS })), type_version: '1.1.0' },
  { ...contentEditor('layout.grid', parameterSetFields({ parameter_sets: ['grid', 'visibility'], parameter_defaults: GRID_DEFAULTS })), type_version: '1.1.0' },
  contentEditor('layout.spacer', [
    contentField('layout.spacer', 'size', 'props', 'integer', { constraints: { min: 1, max: 8 }, default: 6 }),
    ...parameterSetFields({ parameter_sets: ['visibility'] }),
  ]),
  // The label is typed in place (core.runtime 1.98.0): the button's text slot.
  contentEditor('element.button', [
    inPlaceField('element.button', 'text', 'text', { inline: 'plain', min_length: 1, max_length: 200 }, { help_key: 'sf.composition.element_button.text_help' }),
    contentField('element.button', 'href', 'data', 'text', { constraints: { min_length: 1, max_length: 2048 } }),
    contentField('element.button', 'appearance', 'props', 'choice', { choices: ['default', 'tonal', 'outline', 'link', 'surface'], default: 'default' }),
    contentField('element.button', 'size', 'props', 'choice', { choices: ['1/2', '1', '2'], default: '1' }),
    contentField('element.button', 'icon', 'props', 'text', { constraints: { min_length: 1, max_length: 64 } }),
    contentField('element.button', 'icon_position', 'props', 'choice', { choices: ['start', 'end'], default: 'start' }),
    contentField('element.button', 'scheme', 'props', 'choice', { ...advanced, choices: ['primary', 'secondary'], default: 'primary' }),
  ]),
  contentEditor('element.button-icon', [
    contentField('element.button-icon', 'icon', 'props', 'text', { constraints: { min_length: 1, max_length: 64 }, default: 'favorite' }),
    contentField('element.button-icon', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 120 } }),
    contentField('element.button-icon', 'appearance', 'props', 'choice', { choices: ['default', 'tonal', 'outline', 'surface', 'ghost'], default: 'tonal' }),
    contentField('element.button-icon', 'size', 'props', 'choice', { choices: ['1/2', '1', '2'], default: '1' }),
    contentField('element.button-icon', 'scheme', 'props', 'choice', { ...advanced, choices: ['primary', 'secondary'], default: 'primary' }),
  ]),
  contentEditor('element.badge', [
    contentField('element.badge', 'text', 'data', 'text', { constraints: { min_length: 1, max_length: 120 } }),
    contentField('element.badge', 'appearance', 'props', 'choice', { choices: ['main', 'tonal', 'outline'], default: 'tonal' }),
    contentField('element.badge', 'scheme', 'props', 'choice', { choices: ['neutral', 'primary', 'secondary', 'tertiary'], default: 'primary' }),
    contentField('element.badge', 'size', 'props', 'choice', { choices: ['1/3', '1/2', '1'], default: '1/2' }),
    contentField('element.badge', 'icon', 'props', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
  ]),
  contentEditor('element.icon', [
    contentField('element.icon', 'icon', 'props', 'text', { constraints: { min_length: 1, max_length: 64 }, default: 'star' }),
    contentField('element.icon', 'size', 'props', 'choice', { choices: ['1', '2', '3', '4', '5'], default: '2' }),
    contentField('element.icon', 'label', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 120 } }),
  ]),
  // Forms (2026-11-04).
  contentEditor('form.form', [
    contentField('form.form', 'action', 'data', 'text', { constraints: { min_length: 1, max_length: 2048 } }),
    contentField('form.form', 'method', 'props', 'choice', { ...advanced, choices: ['post', 'get'], default: 'post' }),
  ]),
  contentEditor('form.input', [
    contentField('form.input', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    contentField('form.input', 'placeholder', 'data', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    contentField('form.input', 'input_type', 'props', 'choice', { choices: ['text', 'email', 'tel', 'url'], default: 'text' }),
    contentField('form.input', 'required', 'props', 'toggle', { default: false }),
    contentField('form.input', 'hint', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 300 } }),
    contentField('form.input', 'name', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
    contentField('form.input', 'size', 'props', 'choice', { ...advanced, choices: ['1/2', '1', '2'], default: '1' }),
  ]),
  contentEditor('form.textarea', [
    contentField('form.textarea', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    // A multiline field's sample text may itself run over lines (core.runtime
    // 1.98.0: the multiline panel kind, multiline@1).
    contentField('form.textarea', 'placeholder', 'data', 'multiline', { constraints: { min_length: 1, max_length: 200, rows: 3 } }),
    contentField('form.textarea', 'rows', 'props', 'integer', { constraints: { min: 2, max: 12 }, default: 3 }),
    contentField('form.textarea', 'required', 'props', 'toggle', { default: false }),
    contentField('form.textarea', 'hint', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 300 } }),
    contentField('form.textarea', 'name', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
    contentField('form.textarea', 'size', 'props', 'choice', { ...advanced, choices: ['1/2', '1', '2'], default: '1' }),
  ]),
  contentEditor('form.checkbox', [
    contentField('form.checkbox', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 300 } }),
    contentField('form.checkbox', 'hint', 'data', 'text', { constraints: { min_length: 1, max_length: 300 } }),
    contentField('form.checkbox', 'checked', 'props', 'toggle', { default: false }),
    contentField('form.checkbox', 'name', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
    contentField('form.checkbox', 'size', 'props', 'choice', { ...advanced, choices: ['1/2', '1', '2'], default: '1' }),
  ]),
  contentEditor('form.switch', [
    contentField('form.switch', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 300 } }),
    contentField('form.switch', 'hint', 'data', 'text', { constraints: { min_length: 1, max_length: 300 } }),
    contentField('form.switch', 'checked', 'props', 'toggle', { default: false }),
    contentField('form.switch', 'name', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
    contentField('form.switch', 'size', 'props', 'choice', { ...advanced, choices: ['1/2', '1', '2'], default: '1' }),
  ]),
  contentEditor('form.select', [
    contentField('form.select', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    contentField('form.select', 'options', 'data', 'text', { constraints: { min_length: 1, max_length: 2000 } }),
    contentField('form.select', 'placeholder', 'data', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    contentField('form.select', 'required', 'props', 'toggle', { default: false }),
    contentField('form.select', 'name', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
    contentField('form.select', 'size', 'props', 'choice', { ...advanced, choices: ['1/2', '1', '2'], default: '1' }),
  ]),
  contentEditor('form.button-submit', [
    contentField('form.button-submit', 'text', 'data', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    contentField('form.button-submit', 'appearance', 'props', 'choice', { choices: ['default', 'tonal', 'outline'], default: 'default' }),
    contentField('form.button-submit', 'size', 'props', 'choice', { choices: ['1/2', '1', '2'], default: '1' }),
  ]),
  contentEditor('content.list', [
    contentField('content.list', 'ordered', 'props', 'toggle', { default: false }),
    contentField('content.list', 'start', 'props', 'integer', { ...advanced, constraints: { min: 1, max: 1000000 }, default: 1 }),
  ]),
  // A quote has no field of its own: its blocks stand in its place. Its
  // editor manifest declares what it converts into (the block standard F5).
  contentEditor('content.quote', []),
  // The block standard: an item's text, typed in place; Enter splits the item.
  { ...contentEditor('content.list-item', [
    inPlaceField('content.list-item', 'content', 'text', { inline: 'rich', enter: 'split' }),
  ]), type_version: '1.3.0' },
  contentEditor('content.code', [
    inPlaceField('content.code', 'code', 'text', SOURCE_TEXT),
    contentField('content.code', 'lang', 'props', 'text', { constraints: { min_length: 1, max_length: 32 }, default: 'text' }),
    contentField('content.code', 'title', 'props', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    contentField('content.code', 'numbers', 'props', 'toggle', { ...advanced, default: false }),
  ]),
  // The block standard: the cells and the caption are typed in place; the
  // header row or column is the header parameter (header_prop).
  { ...contentEditor('content.table', [
    inPlaceField('content.table', 'rows', 'table', { min_rows: 1, max_rows: 1000, min_columns: 1, max_columns: 50, header_prop: 'header', cell: { inline: 'rich' } }),
    inPlaceField('content.table', 'caption', 'text', { inline: 'rich' }),
    contentField('content.table', 'header', 'props', 'choice', { choices: ['row', 'column', 'both', 'none'], default: 'row' }),
    // core.runtime 1.88.0 (ui-editor 1.12.0 order, owner remark 10): the
    // alignment and width of each column, props the type already held; the
    // editor offers alignment in the table bar and widths in the settings.
    contentField('content.table', 'align', 'props', 'choice', { choices: ['start', 'center', 'end'], each: 'column', quick: false }),
    contentField('content.table', 'widths', 'props', 'integer', { constraints: { min: 1, max: 100 }, each: 'column' }),
    contentField('content.table', 'look', 'props', 'choice', { choices: [...CONTENT_TABLE_LOOKS], default: 'frame' }),
  ]), type_version: '1.4.0' },
  // src is the one field the type requires besides alt: a host draws a
  // complete form from the manifest alone (simai/ui-source#64). The address
  // is a text field; validate applies the Document's URL rule on top.
  { ...contentEditor('content.figure', [
    contentField('content.figure', 'src', 'data', 'text', { ...MEDIA_PROPERTY, constraints: { min_length: 1, max_length: 2048 } }),
    contentField('content.figure', 'alt', 'data', 'text', { constraints: { min_length: 1, max_length: 1000 } }),
    contentField('content.figure', 'ratio', 'props', 'choice', { choices: ['auto', ...CONTENT_RATIOS], default: 'auto' }),
    contentField('content.figure', 'fit', 'props', 'choice', { choices: ['cover', 'contain'], default: 'cover' }),
  ]), type_version: '1.4.0' },
  // The title is typed in place (core.runtime 1.98.0).
  { ...contentEditor('content.alert', [
    inPlaceField('content.alert', 'title', 'text', { inline: 'rich' }),
    contentField('content.alert', 'status', 'props', 'choice', { choices: ['neutral', 'info', 'success', 'warning', 'error'], default: 'neutral' }),
    contentField('content.alert', 'appearance', 'props', 'choice', { choices: ['default', 'outlined', 'flat'], default: 'default' }),
  ]), type_version: '1.3.0' },
  // The summary (the question) is typed in place (core.runtime 1.98.0).
  { ...contentEditor('content.details', [
    inPlaceField('content.details', 'summary', 'text', { inline: 'rich' }),
    contentField('content.details', 'open', 'props', 'toggle', { default: false }),
    contentField('content.details', 'layout', 'props', 'choice', { choices: ['surface', 'lines'], default: 'surface' }),
  ]), type_version: '1.3.0' },
  contentEditor('content.tabs', [
    contentField('content.tabs', 'label', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 120 } }),
  ]),
  // A tab's name is typed in place on its button (core.runtime 1.98.0).
  contentEditor('content.tab', [
    inPlaceField('content.tab', 'label', 'text', { inline: 'plain', min_length: 1, max_length: 120, required: true }, { help_key: 'sf.composition.content_tab.label_help' }),
  ]),
  contentEditor('content.steps', [
    contentField('content.steps', 'current', 'props', 'integer', { constraints: { min: 1, max: 100 } }),
    contentField('content.steps', 'layout', 'props', 'choice', { choices: ['timeline', 'list'], default: 'timeline' }),
  ]),
  // A step's title is typed in place; its kind is a choice (core.runtime 1.98.0).
  { ...contentEditor('content.step', [
    inPlaceField('content.step', 'title', 'text', { inline: 'rich' }),
    contentField('content.step', 'kind', 'props', 'choice', { choices: [...CONTENT_STEP_KINDS], default: 'default' }),
  ]), type_version: '1.4.0' },
  contentEditor('content.grid', [
    contentField('content.grid', 'columns', 'props', 'integer', { constraints: { min: 1, max: 4 }, default: 3 }),
    contentField('content.grid', 'gap', 'props', 'integer', { ...advanced, constraints: { min: 0, max: 4 }, default: 2 }),
  ]),
  // The head's title is typed in place (core.runtime 1.98.0).
  { ...contentEditor('content.card', [
    inPlaceField('content.card', 'title', 'text', { inline: 'rich' }),
    contentField('content.card', 'variant', 'props', 'choice', { choices: ['default', 'plain'], default: 'default' }),
    contentField('content.card', 'action_icon', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 64 } }),
    contentField('content.card', 'action_label', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 120 } }),
    contentField('content.card', 'action_href', 'data', 'text', { ...advanced, constraints: { min_length: 1, max_length: 2048 } }),
  ]), type_version: '1.2.0' },
  { ...contentEditor('content.media', [
    contentField('content.media', 'src', 'data', 'text', { ...MEDIA_PROPERTY, constraints: { min_length: 1, max_length: 2048 } }),
    contentField('content.media', 'alt', 'data', 'text', { constraints: { min_length: 1, max_length: 1000 } }),
    contentField('content.media', 'side', 'props', 'choice', { choices: ['left', 'right'], default: 'right' }),
    contentField('content.media', 'ratio', 'props', 'choice', { choices: [...CONTENT_RATIOS], default: '16/9' }),
  ]), type_version: '1.1.0' },
  contentEditor('content.file', [
    contentField('content.file', 'label', 'data', 'text', { constraints: { min_length: 1, max_length: 300 } }),
    contentField('content.file', 'href', 'data', 'text', { ...MEDIA_PROPERTY, constraints: { min_length: 1, max_length: 2048 } }),
  ]),
  contentEditor('content.diagram', [
    inPlaceField('content.diagram', 'source', 'text', { ...SOURCE_TEXT, view: 'drawn' }),
    contentField('content.diagram', 'title', 'props', 'text', { constraints: { min_length: 1, max_length: 200 } }),
    // One engine only: the choice is kept for stored Documents and hidden
    // from the panel and the gear (ui-editor round 1.13, a one-choice select).
    contentField('content.diagram', 'engine', 'props', 'choice', { group: 'advanced', visibility: 'hidden', choices: ['mermaid'], default: 'mermaid' }),
  ]),
  contentEditor('content.math', [
    inPlaceField('content.math', 'source', 'text', { ...SOURCE_TEXT, view: 'drawn' }),
    contentField('content.math', 'label', 'props', 'text', { constraints: { min_length: 1, max_length: 200 } }),
  ]),
];

// The block standard F5 (core.runtime 1.84.0, owner decisions of 2026-12-11).
// The gear of a block's frame opens its main fields: 3 to 5 quick fields per
// block, or every field when it has fewer than 3 (a block with none for the
// gear marks none).
const QUICK_FIELDS = {
  'layout.section': ['background', 'width', 'padding_y'],
  'layout.columns': ['columns', 'gap'],
  'content.heading': ['level', 'align', 'hidden'],
  'layout.region': ['placement', 'label', 'sticky'],
  'layout.area': ['padding', 'hidden'],
  'content.paragraph': ['align', 'hidden'],
  'layout.container': ['width', 'padding_y', 'background'],
  'layout.grid': ['columns', 'gap', 'hidden'],
  'layout.spacer': ['size', 'hidden'],
  'element.button': ['href', 'appearance', 'size'],
  'element.button-icon': ['icon', 'label', 'appearance'],
  'element.badge': ['text', 'appearance', 'scheme'],
  'element.icon': ['icon', 'size', 'label'],
  'form.form': ['action', 'method'],
  'form.input': ['label', 'placeholder', 'input_type', 'required'],
  'form.textarea': ['label', 'placeholder', 'rows', 'required'],
  'form.checkbox': ['label', 'hint', 'checked'],
  'form.switch': ['label', 'hint', 'checked'],
  'form.select': ['label', 'options', 'placeholder', 'required'],
  'form.button-submit': ['text', 'appearance', 'size'],
  'content.list': ['ordered', 'start'],
  'content.code': ['lang', 'title', 'numbers'],
  'content.table': ['header', 'look'],
  'content.figure': ['src', 'alt', 'ratio'],
  'content.alert': ['status', 'appearance'],
  'content.details': ['open', 'layout'],
  'content.tabs': ['label'],
  'content.step': ['kind'],
  'content.steps': ['current', 'layout'],
  'content.grid': ['columns', 'gap'],
  'content.card': ['variant', 'action_icon', 'action_label', 'action_href'],
  'content.media': ['src', 'alt', 'side'],
  'content.file': ['label', 'href'],
  'content.diagram': ['title'],
  'content.math': ['label'],
};

// The blocks a text block converts into, both ways among the paragraph, the
// heading, the quote, the list, the alert (a callout) and code. map: source
// address -> target address (a field, or a place as slot:<name>); losses:
// what the source keeps that the target does not; content_lost: the editor
// asks the user first. A list does not turn into a quote or an alert (its
// blocks are items), nor those into a list.
const TEXT_SETTINGS = ['align', 'hidden'];
const CODE_SETTINGS = ['lang', 'title', 'numbers'];
const ALERT_SETTINGS = ['title', 'status', 'appearance'];
const conversion = (type, map, losses, content_lost) => ({ type, map, losses, content_lost });
const fromText = (field, settings, rich) => [
  ...['content.quote', 'content.alert'].map((type) => conversion(type, { [field]: 'slot:default' }, settings, false)),
  conversion('content.list', { [field]: 'slot:items' }, settings, false),
  rich ? conversion('content.code', { [field]: 'code' }, ['formatting', ...settings], true) : null,
].filter(Boolean);
const fromPlace = (place, settings) => [
  ...['content.paragraph', 'content.heading'].map((type) => conversion(type, { [place]: 'content' }, ['children', ...settings], true)),
  conversion('content.code', { [place]: 'code' }, ['children', 'formatting', ...settings], true),
];
const CONVERSIONS = {
  'content.paragraph': [conversion('content.heading', { content: 'content', align: 'align', hidden: 'hidden' }, [], false), ...fromText('content', TEXT_SETTINGS, true)],
  'content.heading': [conversion('content.paragraph', { content: 'content', align: 'align', hidden: 'hidden' }, ['level'], false), ...fromText('content', ['level', ...TEXT_SETTINGS], true)],
  'content.code': [
    ...['content.paragraph', 'content.heading'].map((type) => conversion(type, { code: 'content' }, CODE_SETTINGS, false)),
    ...fromText('code', CODE_SETTINGS, false),
  ],
  'content.quote': [...fromPlace('slot:default', []), conversion('content.alert', { 'slot:default': 'slot:default' }, [], false)],
  'content.list': fromPlace('slot:items', ['ordered', 'start']),
  'content.alert': [...fromPlace('slot:default', ALERT_SETTINGS), conversion('content.quote', { 'slot:default': 'slot:default' }, ALERT_SETTINGS, true)],
};

export const BUILTIN_EDITOR_MANIFESTS = Object.freeze(DECLARED_EDITOR_MANIFESTS.map((manifest) => {
  const quick = QUICK_FIELDS[manifest.type] || [];
  return {
    ...manifest,
    fields: manifest.fields.map((field) => (quick.includes(field.key) ? { ...field, quick: true } : field)),
    ...(CONVERSIONS[manifest.type] ? { converts_to: CONVERSIONS[manifest.type] } : {}),
  };
}));

export default BUILTIN_TYPE_MANIFESTS;
