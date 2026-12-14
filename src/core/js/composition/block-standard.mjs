import { isPlainObject } from './canonical.mjs';

// The block standard (core.runtime 1.81.0): what a block declares so that an
// editor edits it in place without knowing the block.
//
// - Fields (F1): three property types of an editor manifest field, edited in
//   place: text@1 (one run of text), list@1 (items, each an object of fields)
//   and table@1 (rows of cells). Each has its empty value and its limits.
// - Places (F2): a slot says what it holds -- role (the whole block is the
//   place), accepts (none or any), exclude (types refused) and depth (how many
//   levels of the block's own type may stand inside each other).
// - Marks (F3): data attributes a renderer writes when it is called with
//   options.editing, tying the drawn DOM to a field path, a list item, a table
//   and a place.
// - The check (F4): validate refuses a Document that breaks a declared field
//   or place with a named reason; checkMarks reads a drawing made for editing.
// - The gear and the conversions (F5, core.runtime 1.84.0): quick fields the
//   frame's gear opens, and converts_to, the blocks a block turns into, with
//   its field map and what is lost.
// - In-place actions (core.runtime 1.98.0, type manifest schema 1.8.0, owner
//   decision 2026-12-12, option A of the in-place actions study): a place
//   that holds repeated parts declares them (items: direction, the actions an
//   editor offers on one part, its name and kind fields), and a block that
//   repeats side by side declares its run (run). The limits are the place's
//   own min and max. A handle mark ties a part drawn apart from its own
//   element (a tab's button) to that part.
//
// The stored Document does not change: a field kind describes data the node
// already holds.

const diagnostic = (code, path, message, details = {}) => ({ code, path, message, ...details });
const STABLE_SEGMENT = /^[a-z][a-z0-9_]*$/u;
const STABLE_KEY = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/u;
const TYPE_NAME = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;
const ITEM_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/u;

// The attributes of the marks. They share the composition prefix of
// data-sf-composition-id, the node's own mark: data-sf-field is the inline
// form field's reference (inline model 1.4.0) and is not reused.
export const MARK_ATTRIBUTES = Object.freeze({
  field: 'data-sf-composition-field',
  item: 'data-sf-composition-item',
  table: 'data-sf-composition-table',
  slot: 'data-sf-composition-slot',
  // A part drawn apart from its own element names it by its node id: a tab's
  // button stands for the tab whose panel is the tab's element. The marks
  // inside a handle belong to the node it names (core.runtime 1.98.0).
  handle: 'data-sf-composition-handle',
  // A field drawn for editing with no value shows the word a page shows in
  // its place (a new button reads «Button»), so it keeps its size and has
  // something to aim at. The mark says the text is that word, not the
  // value: an editor clears it on the first key and saves nothing until
  // then. Its value is the word shown (core.runtime 1.98.0, desk return B1).
  placeholder: 'data-sf-composition-placeholder',
});

export const TEXT_INLINE = Object.freeze(['plain', 'rich']);
// What Enter does inside a text field: moves to the next field (or adds an
// item at the end of a list item's last field), types a new line (code, a
// formula), or splits the block in two (a paragraph, a list item).
export const TEXT_ENTER = Object.freeze(['next', 'newline', 'split']);
// How a text field is drawn: as its text, or as a drawing made from it (a
// formula, a diagram), which an editor edits beside the drawing.
export const TEXT_VIEW = Object.freeze(['text', 'drawn']);
export const TABLE_HEADERS = Object.freeze(['row', 'column', 'both', 'none']);
export const SLOT_ROLES = Object.freeze(['body']);
export const SLOT_ACCEPTS = Object.freeze(['none', 'any']);

// The field kinds edited in place. `match` follows the panel kinds'
// (fields.mjs): the property identity, never choices.
export const IN_PLACE_FIELD_KINDS = Object.freeze([
  Object.freeze({
    kind: 'text-run',
    version: 1,
    match: { property: [{ type: 'text', version: 1 }], choices: 'forbidden' },
    constraints: { allowed: ['inline', 'min_length', 'max_length', 'required', 'enter', 'view'], required: ['inline'] },
    empty: { plain: '', rich: [] },
    marks: [MARK_ATTRIBUTES.field],
    item_fields: false,
  }),
  Object.freeze({
    kind: 'list',
    version: 1,
    match: { property: [{ type: 'list', version: 1 }], choices: 'forbidden' },
    constraints: { allowed: ['min', 'max'], required: ['max'] },
    empty: 'min items, each the item blank',
    marks: [MARK_ATTRIBUTES.item, MARK_ATTRIBUTES.field],
    item_fields: true,
  }),
  Object.freeze({
    kind: 'table',
    version: 1,
    match: { property: [{ type: 'table', version: 1 }], choices: 'forbidden' },
    constraints: { allowed: ['min_rows', 'max_rows', 'min_columns', 'max_columns', 'header', 'header_prop', 'cell'], required: ['max_rows', 'max_columns', 'cell'] },
    empty: 'min_rows rows of min_columns empty cells (at least one of each)',
    marks: [MARK_ATTRIBUTES.table],
    item_fields: false,
  }),
]);

const KIND_BY_PROPERTY = new Map(IN_PLACE_FIELD_KINDS.map((entry) => [`${entry.match.property[0].type}@${entry.match.property[0].version}`, entry]));

/** The in-place kind of an editor field ('text-run', 'list', 'table'), or null. */
export function inPlaceKind(field) {
  if (!isPlainObject(field?.property) || Array.isArray(field.choices)) return null;
  return KIND_BY_PROPERTY.get(`${field.property.type}@${field.property.version}`)?.kind ?? null;
}

export const isInPlaceField = (field) => inPlaceKind(field) !== null;

const constraintsOf = (field) => (isPlainObject(field?.constraints) ? field.constraints : {});
const intOr = (value, fallback) => (Number.isInteger(value) ? value : fallback);

/** The value of an empty text: '' for plain text, [] for inline content. */
function emptyText(inline) {
  return inline === 'rich' ? [] : '';
}

/**
 * The empty value of an in-place field: what a new block or a new item holds.
 * A list holds its min items (the item blank each, else each item field
 * empty); a table min_rows rows of min_columns empty cells, at least one of
 * each. null for a field of another kind.
 */
export function emptyFieldValue(field) {
  const kind = inPlaceKind(field);
  const constraints = constraintsOf(field);
  if (kind === 'text-run') return emptyText(constraints.inline);
  if (kind === 'list') return Array.from({ length: Math.max(0, intOr(constraints.min, 0)) }, () => emptyItem(field));
  if (kind === 'table') {
    const rows = Math.max(1, intOr(constraints.min_rows, 1));
    const columns = Math.max(1, intOr(constraints.min_columns, 1));
    const cell = constraintsOf({ constraints: constraints.cell }).inline;
    return Array.from({ length: rows }, () => Array.from({ length: columns }, () => emptyText(cell)));
  }
  return null;
}

/** A new item of a list field: its blank, else each item field's empty value. */
export function emptyItem(field) {
  const item = isPlainObject(field?.item) ? field.item : {};
  if (isPlainObject(item.blank)) return JSON.parse(JSON.stringify(item.blank));
  return Object.fromEntries((Array.isArray(item.fields) ? item.fields : [])
    .filter((entry) => isInPlaceField(entry))
    .map((entry) => [entry.key, emptyFieldValue(entry)]));
}

const isEmptyText = (value) => value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

// --------------------------------------------------------------- the values

function checkText(field, value, path, problems, { present }) {
  const constraints = constraintsOf(field);
  if (!present || isEmptyText(value)) {
    if (constraints.required === true) problems.push(diagnostic('field_required', path, 'The field is required and empty'));
    if (!present) return;
  }
  if (constraints.inline === 'rich') {
    if (!Array.isArray(value)) problems.push(diagnostic('field_value_type', path, 'Inline content is an array'));
    return;
  }
  if (typeof value !== 'string') {
    problems.push(diagnostic('field_value_type', path, 'Plain text is a string'));
    return;
  }
  const length = [...value].length;
  if ((Number.isInteger(constraints.min_length) && length > 0 && length < constraints.min_length)
    || (Number.isInteger(constraints.max_length) && length > constraints.max_length)) problems.push(diagnostic('field_text_length', path, 'The text is longer or shorter than the field allows'));
  // A new line only where Enter types one.
  if (constraints.enter !== 'newline' && /[\n\r]/u.test(value)) problems.push(diagnostic('field_text_line_break', path, 'Only a field whose Enter types a new line holds one'));
}

function checkList(field, value, path, problems, { present, depth }) {
  if (!present) return;
  if (!Array.isArray(value)) {
    problems.push(diagnostic('field_value_type', path, 'A list is an array of items'));
    return;
  }
  const constraints = constraintsOf(field);
  if ((Number.isInteger(constraints.min) && value.length < constraints.min) || (Number.isInteger(constraints.max) && value.length > constraints.max)) {
    problems.push(diagnostic('field_list_count', path, `The list holds ${value.length} items, outside ${intOr(constraints.min, 0)}..${constraints.max}`));
  }
  const itemFields = Array.isArray(field.item?.fields) ? field.item.fields : [];
  const ids = new Set();
  value.forEach((item, index) => {
    const at = `${path}[${index}]`;
    if (!isPlainObject(item)) {
      problems.push(diagnostic('field_list_item_invalid', at, 'A list item is an object'));
      return;
    }
    // An item without an id is given one by the editor; an id it has is
    // stable and unique, history and merging address the item by it.
    if (item.id !== undefined) {
      if (typeof item.id !== 'string' || !ITEM_ID.test(item.id)) problems.push(diagnostic('field_list_item_id_invalid', `${at}.id`, 'An item id is a stable id'));
      else if (ids.has(item.id)) problems.push(diagnostic('field_list_item_id_duplicate', `${at}.id`, `Duplicate item id ${item.id}`));
      else ids.add(item.id);
    }
    for (const entry of itemFields) {
      if (!isPlainObject(entry) || typeof entry.key !== 'string') continue;
      problems.push(...checkFieldValue(entry, item[entry.key], `${at}.${entry.key}`, { present: entry.key in item, depth: depth + 1 }));
    }
  });
}

function checkTable(field, value, path, problems, { present }) {
  if (!present) return;
  if (!Array.isArray(value) || value.some((row) => !Array.isArray(row))) {
    problems.push(diagnostic('field_value_type', path, 'A table is an array of rows, each an array of cells'));
    return;
  }
  const constraints = constraintsOf(field);
  if ((Number.isInteger(constraints.min_rows) && value.length < constraints.min_rows) || (Number.isInteger(constraints.max_rows) && value.length > constraints.max_rows)) {
    problems.push(diagnostic('field_table_rows', path, `The table has ${value.length} rows, outside ${intOr(constraints.min_rows, 1)}..${constraints.max_rows}`));
  }
  const rich = constraintsOf({ constraints: constraints.cell }).inline === 'rich';
  value.forEach((row, index) => {
    if ((Number.isInteger(constraints.min_columns) && row.length < constraints.min_columns) || (Number.isInteger(constraints.max_columns) && row.length > constraints.max_columns)) {
      problems.push(diagnostic('field_table_columns', `${path}[${index}]`, `Row ${index + 1} has ${row.length} cells, outside ${intOr(constraints.min_columns, 1)}..${constraints.max_columns}`));
    }
    row.forEach((cell, column) => {
      if (rich ? !Array.isArray(cell) : typeof cell !== 'string') problems.push(diagnostic('field_table_cell_type', `${path}[${index}][${column}]`, rich ? 'A cell is inline content' : 'A cell is plain text'));
    });
  });
}

/**
 * The problems of one in-place field's value: [{code, path, message}]. It
 * never throws, whatever the value. present: whether the key is in the node's
 * data (an absent optional text or list is not a problem). Fields of another
 * kind answer [].
 */
export function checkFieldValue(field, value, path = '$', { present = value !== undefined, depth = 0 } = {}) {
  const problems = [];
  const kind = inPlaceKind(field);
  if (kind === 'text-run') checkText(field, value, path, problems, { present });
  else if (kind === 'list') checkList(field, value, path, problems, { present, depth });
  else if (kind === 'table') checkTable(field, value, path, problems, { present });
  return problems;
}

// ------------------------------------------------------------ the manifests

const nonNegative = (value) => Number.isInteger(value) && value >= 0;

function checkTextConstraints(constraints, path, problems) {
  if (!TEXT_INLINE.includes(constraints.inline)) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.inline`, `inline is one of ${TEXT_INLINE.join(', ')}`));
  if (constraints.enter !== undefined && !TEXT_ENTER.includes(constraints.enter)) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.enter`, `enter is one of ${TEXT_ENTER.join(', ')}`));
  if (constraints.view !== undefined && !TEXT_VIEW.includes(constraints.view)) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.view`, `view is one of ${TEXT_VIEW.join(', ')}`));
  if (constraints.required !== undefined && typeof constraints.required !== 'boolean') problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.required`, 'required is a boolean'));
  for (const key of ['min_length', 'max_length']) if (constraints[key] !== undefined && !(Number.isInteger(constraints[key]) && constraints[key] >= 1)) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.${key}`, `${key} is a positive integer`));
  if (constraints.inline === 'rich' && (constraints.min_length !== undefined || constraints.max_length !== undefined)) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints`, 'Inline content has no length limit of its own'));
  if (Number.isInteger(constraints.min_length) && Number.isInteger(constraints.max_length) && constraints.min_length > constraints.max_length) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints`, 'min_length must not exceed max_length'));
}

function checkRange(constraints, low, high, path, problems) {
  for (const key of [low, high]) if (constraints[key] !== undefined && !nonNegative(constraints[key])) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.${key}`, `${key} is an integer of 0 or more`));
  if (nonNegative(constraints[low]) && nonNegative(constraints[high]) && constraints[low] > constraints[high]) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints`, `${low} must not exceed ${high}`));
}

const ITEM_FIELD_KEYS = new Set(['key', 'property', 'constraints', 'label_key', 'placeholder_key', 'item', 'choices', 'default']);
const ITEM_KEYS = new Set(['fields', 'blank', 'label_key']);

/**
 * The kind rules of one in-place field of an editor manifest (fields.mjs
 * validateFieldKinds adds them): constraints, the item of a list, nesting.
 * depth 0 is a field of the block, 1 a field of a list item.
 */
export function validateInPlaceField(field, path = '$', depth = 0) {
  const problems = [];
  const kind = inPlaceKind(field);
  if (!kind) return problems;
  const constraints = constraintsOf(field);
  const entry = IN_PLACE_FIELD_KINDS.find((candidate) => candidate.kind === kind);
  for (const key of Object.keys(constraints)) if (!entry.constraints.allowed.includes(key)) problems.push(diagnostic('field_constraint_unknown', `${path}.constraints.${key}`, `${key} is not a ${kind} constraint`));
  for (const key of entry.constraints.required) if (constraints[key] === undefined) problems.push(diagnostic('field_constraint_required', `${path}.constraints.${key}`, `${kind} requires ${key}`));
  if (field.placeholder_key !== undefined && (kind !== 'text-run' || !STABLE_KEY.test(field.placeholder_key))) problems.push(diagnostic('field_placeholder_invalid', `${path}.placeholder_key`, 'A text field names its placeholder by a stable key'));
  if (field.item !== undefined && kind !== 'list') problems.push(diagnostic('field_item_unexpected', `${path}.item`, 'Only a list has an item'));
  if ('default' in field) problems.push(diagnostic('field_default_invalid', `${path}.default`, 'A field edited in place has its empty value, not a default'));
  if (kind === 'text-run') checkTextConstraints(constraints, path, problems);
  if (kind === 'list') {
    checkRange(constraints, 'min', 'max', path, problems);
    if (depth > 0) problems.push(diagnostic('field_nesting_too_deep', path, 'A list item holds no list (one level of nesting)'));
    const item = field.item;
    if (!isPlainObject(item) || !Array.isArray(item.fields) || item.fields.length === 0 || item.fields.length > 50) {
      problems.push(diagnostic('field_item_invalid', `${path}.item`, 'A list has an item with 1 to 50 fields'));
    } else {
      for (const key of Object.keys(item)) if (!ITEM_KEYS.has(key)) problems.push(diagnostic('field_item_invalid', `${path}.item.${key}`, `Unknown item key ${key}`));
      if (item.label_key !== undefined && !STABLE_KEY.test(item.label_key)) problems.push(diagnostic('field_item_invalid', `${path}.item.label_key`, 'An item names itself by a stable key'));
      const keys = new Set();
      item.fields.forEach((itemField, index) => {
        const at = `${path}.item.fields[${index}]`;
        if (!isPlainObject(itemField)) {
          problems.push(diagnostic('field_item_invalid', at, 'An item field is an object'));
          return;
        }
        for (const key of Object.keys(itemField)) if (!ITEM_FIELD_KEYS.has(key)) problems.push(diagnostic('field_item_invalid', `${at}.${key}`, `Unknown item field key ${key}`));
        if (typeof itemField.key !== 'string' || !STABLE_SEGMENT.test(itemField.key) || itemField.key === 'id') problems.push(diagnostic('field_item_invalid', `${at}.key`, 'An item field key is a stable segment other than id'));
        else if (keys.has(itemField.key)) problems.push(diagnostic('field_item_invalid', `${at}.key`, `Duplicate item field ${itemField.key}`));
        else keys.add(itemField.key);
        if (itemField.label_key !== undefined && !STABLE_KEY.test(itemField.label_key)) problems.push(diagnostic('field_item_invalid', `${at}.label_key`, 'An item field names itself by a stable key'));
        problems.push(...validateInPlaceField(itemField, at, depth + 1));
      });
      if (item.blank !== undefined) {
        if (!isPlainObject(item.blank)) problems.push(diagnostic('field_item_invalid', `${path}.item.blank`, 'An item blank is an object'));
        else {
          const blankProblems = checkFieldValue({ ...field, constraints: { ...constraints, min: 0 } }, [item.blank], `${path}.item.blank`);
          problems.push(...blankProblems.filter(({ code }) => code !== 'field_required').map((entry) => ({ ...entry, code: 'field_item_blank_invalid', path: entry.path.replace(/\[0\]/u, '') })));
        }
      }
    }
  }
  if (kind === 'table') {
    checkRange(constraints, 'min_rows', 'max_rows', path, problems);
    checkRange(constraints, 'min_columns', 'max_columns', path, problems);
    for (const key of ['max_rows', 'max_columns']) if (constraints[key] === 0) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.${key}`, `${key} is 1 or more`));
    if (constraints.header !== undefined && !TABLE_HEADERS.includes(constraints.header)) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.header`, `header is one of ${TABLE_HEADERS.join(', ')}`));
    if (constraints.header_prop !== undefined && !(typeof constraints.header_prop === 'string' && STABLE_SEGMENT.test(constraints.header_prop))) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.header_prop`, 'header_prop names a parameter'));
    if (!isPlainObject(constraints.cell) || !TEXT_INLINE.includes(constraints.cell.inline) || Object.keys(constraints.cell).some((key) => key !== 'inline')) problems.push(diagnostic('field_constraint_invalid', `${path}.constraints.cell`, `cell is {inline: ${TEXT_INLINE.join(' | ')}}`));
  }
  return problems;
}

const INLINE_ARRAY = (schema) => isPlainObject(schema) && schema.type === 'array';

/**
 * Whether the type's data schema holds what an in-place field says it holds:
 * a string for plain text, an array for inline content, an array of objects
 * for a list, an array of arrays for a table, and limits no wider than the
 * schema's. A schema without the keyword says nothing and is not refused.
 */
export function checkInPlaceSchema(field, schema, path = '$') {
  const problems = [];
  const kind = inPlaceKind(field);
  if (!kind || !isPlainObject(schema)) return problems;
  const mismatch = (message) => problems.push(diagnostic('field_kind_schema_mismatch', path, message));
  const constraints = constraintsOf(field);
  if (kind === 'text-run') {
    if (constraints.inline === 'rich' && schema.type !== undefined && !INLINE_ARRAY(schema)) mismatch('Inline content is stored as an array');
    if (constraints.inline === 'plain' && schema.type !== undefined && schema.type !== 'string') mismatch('Plain text is stored as a string');
  } else if (kind === 'list') {
    if (schema.type !== undefined && schema.type !== 'array') mismatch('A list is stored as an array');
    else if (isPlainObject(schema.items) && schema.items.type !== undefined && schema.items.type !== 'object') mismatch('A list item is stored as an object');
    else {
      if (Number.isInteger(schema.minItems) && !(Number.isInteger(constraints.min) && constraints.min >= schema.minItems)) mismatch(`min must be at least the schema's minItems ${schema.minItems}`);
      if (Number.isInteger(schema.maxItems) && Number.isInteger(constraints.max) && constraints.max > schema.maxItems) mismatch(`max must not exceed the schema's maxItems ${schema.maxItems}`);
      const properties = isPlainObject(schema.items?.properties) ? schema.items.properties : null;
      for (const itemField of Array.isArray(field.item?.fields) ? field.item.fields : []) {
        if (!properties || !isPlainObject(itemField)) continue;
        if (!(itemField.key in properties)) problems.push(diagnostic('editor_destination_unknown', `${path}.item.${itemField.key}`, `The item field ${itemField.key} is not in the schema's item`));
        else problems.push(...checkInPlaceSchema(itemField, properties[itemField.key], `${path}.item.${itemField.key}`));
      }
    }
  } else if (kind === 'table') {
    if (schema.type !== undefined && schema.type !== 'array') mismatch('A table is stored as an array of rows');
    else if (isPlainObject(schema.items) && schema.items.type !== undefined && schema.items.type !== 'array') mismatch('A table row is stored as an array of cells');
    else {
      const row = isPlainObject(schema.items) ? schema.items : {};
      if (Number.isInteger(schema.minItems) && !(intOr(constraints.min_rows, 1) >= schema.minItems)) mismatch(`min_rows must be at least the schema's minItems ${schema.minItems}`);
      if (Number.isInteger(schema.maxItems) && Number.isInteger(constraints.max_rows) && constraints.max_rows > schema.maxItems) mismatch(`max_rows must not exceed the schema's maxItems ${schema.maxItems}`);
      if (Number.isInteger(row.minItems) && !(intOr(constraints.min_columns, 1) >= row.minItems)) mismatch(`min_columns must be at least the schema's row minItems ${row.minItems}`);
      if (Number.isInteger(row.maxItems) && Number.isInteger(constraints.max_columns) && constraints.max_columns > row.maxItems) mismatch(`max_columns must not exceed the schema's row maxItems ${row.maxItems}`);
      const cell = isPlainObject(row.items) ? row.items : null;
      const cellInline = constraintsOf({ constraints: constraints.cell }).inline;
      if (cell && cell.type !== undefined && (cellInline === 'rich' ? cell.type !== 'array' : cell.type !== 'string')) mismatch(cellInline === 'rich' ? 'A rich cell is stored as an array' : 'A plain cell is stored as a string');
    }
  }
  return problems;
}

// --------------------------------------------------------------- the places

const SLOT_KEYS_NEW = ['role', 'accepts', 'exclude', 'depth'];

/** The problems of a type's places (type manifest schema 1.7.0). */
export function validatePlaces(manifest) {
  const problems = [];
  const slots = isPlainObject(manifest?.slots) ? manifest.slots : {};
  let bodies = 0;
  for (const [name, slot] of Object.entries(slots)) {
    if (!isPlainObject(slot)) continue;
    const path = `$.slots.${name}`;
    if (slot.role !== undefined) {
      if (!SLOT_ROLES.includes(slot.role)) problems.push(diagnostic('slot_role_invalid', `${path}.role`, `role is one of ${SLOT_ROLES.join(', ')}`));
      else bodies += 1;
    }
    if (slot.accepts !== undefined) {
      if (!SLOT_ACCEPTS.includes(slot.accepts)) problems.push(diagnostic('slot_accepts_invalid', `${path}.accepts`, `accepts is one of ${SLOT_ACCEPTS.join(', ')}`));
      else if (slot.accepts === 'none' && (slot.max !== 0 || slot.min !== 0)) problems.push(diagnostic('slot_accepts_conflict', `${path}.accepts`, 'A place that accepts none has min and max 0'));
      else if (slot.accepts === 'any' && (slot.types || slot.categories || slot.groups)) problems.push(diagnostic('slot_accepts_conflict', `${path}.accepts`, 'A place that accepts any names no types, categories or groups'));
    }
    if (slot.exclude !== undefined && (!Array.isArray(slot.exclude) || slot.exclude.length === 0 || slot.exclude.some((type) => typeof type !== 'string' || !TYPE_NAME.test(type)) || new Set(slot.exclude).size !== slot.exclude.length)) {
      problems.push(diagnostic('slot_exclude_invalid', `${path}.exclude`, 'exclude is a non-empty list of type names'));
    } else if (Array.isArray(slot.exclude) && Array.isArray(slot.types) && slot.exclude.some((type) => slot.types.includes(type))) {
      problems.push(diagnostic('slot_exclude_invalid', `${path}.exclude`, 'A type cannot be both accepted and excluded'));
    }
    if (slot.depth !== undefined && !(Number.isInteger(slot.depth) && slot.depth >= 1 && slot.depth <= 16)) problems.push(diagnostic('slot_depth_invalid', `${path}.depth`, 'depth is an integer from 1 to 16'));
  }
  if (bodies > 1) problems.push(diagnostic('slot_role_duplicate', '$.slots', 'One place at most is the whole block (role body)'));
  if (manifest?.mode === 'leaf' && Object.values(slots).some((slot) => isPlainObject(slot) && SLOT_KEYS_NEW.some((key) => key in slot))) {
    problems.push(diagnostic('slot_on_leaf', '$.slots', 'A leaf block declares no places'));
  }
  return problems;
}

/**
 * The problems of one child in a place, beyond types, categories and groups:
 * a place that accepts none, a type it excludes, and the depth of the block's
 * own type. lineage lists the owner's ancestors, outermost first, each {type,
 * depth} (depth: the declared depth of the place the path went through).
 */
export function placeProblems(slot, ownerType, child, lineage, path) {
  const problems = [];
  if (!isPlainObject(slot) || !isPlainObject(child)) return problems;
  if (slot.accepts === 'none') problems.push(diagnostic('slot_accepts_none', path, 'This place holds no blocks'));
  if (Array.isArray(slot.exclude) && slot.exclude.includes(child.type)) problems.push(diagnostic('slot_child_type_excluded', path, `${child.type} is excluded from this place`));
  const chain = [...lineage, { type: ownerType, depth: slot.depth }];
  const same = chain.filter((entry) => entry.type === child.type);
  const limits = same.map((entry) => entry.depth).filter(Number.isInteger);
  if (limits.length && same.length + 1 > Math.min(...limits)) problems.push(diagnostic('slot_depth_exceeded', path, `${child.type} stands ${same.length + 1} levels inside itself, more than ${Math.min(...limits)}`));
  return problems;
}

// ------------------------------------------- a value per column (each: 'column')

// A table's value per column stored as one value (core.runtime 1.88.0,
// editor fields 1.6.0 compatibility rule): an editor that does not know
// each: 'column' (ui-editor 792e764) writes align 'center' or widths 40. It is
// accepted and means that value for every column: read, it is the array of
// that value, one per column of the longest row (at most 50). The Document
// stored is not rewritten by validate; normalize and render read the array.
export const TABLE_COLUMN_PROPS = Object.freeze(['align', 'widths']);
export function tableColumnCount(node) {
  const rows = Array.isArray(node.data?.rows) ? node.data.rows : [];
  return Math.min(50, Math.max(1, ...rows.map((row) => (Array.isArray(row) ? row.length : 0))));
}
const scalarColumnValue = (value) => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
/** The node with a scalar align or widths of a content.table read as one value per column; the same node when there is none. */
export function readTableColumns(node) {
  if (!isPlainObject(node) || node.type !== 'content.table' || !isPlainObject(node.props)) return node;
  const scalar = TABLE_COLUMN_PROPS.filter((key) => scalarColumnValue(node.props[key]));
  if (!scalar.length) return node;
  const columns = tableColumnCount(node);
  const props = { ...node.props };
  for (const key of scalar) props[key] = Array.from({ length: columns }, () => node.props[key]);
  return { ...node, props };
}
// ------------------------------------------------- in-place actions (1.98.0)

// The direction the parts run in: a row (tabs, columns), a column (steps, list
// items, a run of details) or a grid (cards). An editor chooses its arrows,
// icons and words by it, and flips the row under rtl.
export const ITEM_AXES = Object.freeze(['inline', 'block', 'grid']);
// What an editor may do to one part, beside it: insert a part before or after
// it (and append one at the end), move it, duplicate it, rename it (the caret
// goes into its name field), change its kind (its kind field, a choice) and
// remove it. The place's min and max are the limits: nothing is added at max
// or removed at min.
export const ITEM_ACTIONS = Object.freeze(['insert', 'move', 'duplicate', 'rename', 'kind', 'remove']);
const ITEMS_KEYS = new Set(['axis', 'actions', 'title_field', 'kind_field', 'label_key']);

// The shape of one declaration (items on a place, run on a type).
function checkItemsShape(items, path, problems, code) {
  if (!isPlainObject(items)) {
    problems.push(diagnostic(code, path, 'The declaration is an object'));
    return;
  }
  for (const key of Object.keys(items)) if (!ITEMS_KEYS.has(key)) problems.push(diagnostic(code, `${path}.${key}`, `Unknown key ${key}`));
  if (!ITEM_AXES.includes(items.axis)) problems.push(diagnostic(code, `${path}.axis`, `axis is one of ${ITEM_AXES.join(', ')}`));
  if (items.actions !== undefined && (!Array.isArray(items.actions) || items.actions.length === 0 || items.actions.some((action) => !ITEM_ACTIONS.includes(action)) || new Set(items.actions).size !== items.actions.length)) {
    problems.push(diagnostic(code, `${path}.actions`, `actions is a non-empty list of distinct ${ITEM_ACTIONS.join(', ')}`));
  }
  for (const key of ['title_field', 'kind_field']) if (items[key] !== undefined && !(typeof items[key] === 'string' && STABLE_SEGMENT.test(items[key]))) problems.push(diagnostic(code, `${path}.${key}`, `${key} names a field of the part`));
  if (items.label_key !== undefined && !(typeof items.label_key === 'string' && STABLE_KEY.test(items.label_key))) problems.push(diagnostic(code, `${path}.label_key`, 'The part names itself by a stable key'));
  if (Array.isArray(items.actions)) {
    if (items.actions.includes('rename') && items.title_field === undefined) problems.push(diagnostic(code, `${path}.actions`, 'rename needs title_field'));
    if (items.actions.includes('kind') && items.kind_field === undefined) problems.push(diagnostic(code, `${path}.actions`, 'kind needs kind_field'));
  }
}

/**
 * The problems of a type's in-place action declarations, by their shape
 * (type manifest schema 1.8.0): items on a place (slot_items_invalid; a
 * place that holds nothing declares none) and run on the type
 * (type_run_invalid; a run stands in its parent's place, so the type is not
 * a page or a root).
 */
export function validateItemDeclarations(manifest) {
  const problems = [];
  const slots = isPlainObject(manifest?.slots) ? manifest.slots : {};
  for (const [name, slot] of Object.entries(slots)) {
    if (!isPlainObject(slot) || slot.items === undefined) continue;
    const path = `$.slots.${name}.items`;
    checkItemsShape(slot.items, path, problems, 'slot_items_invalid');
    if (slot.accepts === 'none' || slot.max === 0) problems.push(diagnostic('slot_items_invalid', path, 'A place that holds nothing has no parts'));
  }
  if (manifest?.run !== undefined) checkItemsShape(manifest.run, '$.run', problems, 'type_run_invalid');
  return problems;
}

// The types a place takes by name (types), or null when it takes categories,
// groups or any type: a name or kind field is read from each named type.
const namedTypes = (slot) => (Array.isArray(slot?.types) && slot.types.length && !slot.categories && !slot.groups && slot.accepts !== 'any' ? slot.types : null);

/**
 * The problems of the fields a declaration names (title_field, kind_field)
 * against the parts' editor manifests. fieldsOf(type) answers a type's editor
 * fields (null when it has no editor manifest). The name field is a text
 * field edited in place (text@1) of the part's data; the kind field a choice
 * of the part. A place that takes categories names neither:
 * slot_items_title_unknown, slot_items_kind_unknown; on a run the same codes
 * read the type's own fields.
 */
export function validateItemFields(manifest, fieldsOf) {
  const problems = [];
  const check = (items, types, path) => {
    for (const [key, code, fits] of [
      ['title_field', 'slot_items_title_unknown', (field) => inPlaceKind(field) === 'text-run' && field.plane === 'data'],
      ['kind_field', 'slot_items_kind_unknown', (field) => Array.isArray(field.choices) && !inPlaceKind(field)],
    ]) {
      if (!isPlainObject(items) || typeof items[key] !== 'string') continue;
      if (!types) {
        problems.push(diagnostic(code, `${path}.${key}`, `A place that takes categories names no ${key}`));
        continue;
      }
      for (const type of types) {
        const fields = typeof fieldsOf === 'function' ? fieldsOf(type) : null;
        const field = Array.isArray(fields) ? fields.find((entry) => isPlainObject(entry) && entry.key === items[key]) : null;
        if (!field || !fits(field)) problems.push(diagnostic(code, `${path}.${key}`, `${type} has no ${key === 'title_field' ? 'text edited in place' : 'choice'} named ${items[key]}`));
      }
    }
  };
  for (const [name, slot] of Object.entries(isPlainObject(manifest?.slots) ? manifest.slots : {})) {
    if (isPlainObject(slot?.items)) check(slot.items, namedTypes(slot), `$.slots.${name}.items`);
  }
  if (isPlainObject(manifest?.run)) check(manifest.run, [manifest.type], '$.run');
  return problems;
}

/**
 * What an editor offers on the parts of a place, or null when the place
 * declares no items: {axis, actions, title_field?, kind_field?, label_key?,
 * min, max}. Without actions the default is every action the declaration
 * allows: rename with a name field, kind with a kind field; move, insert and
 * duplicate when two parts or more fit; remove when max is above min. min and
 * max are the place's: the editor disables add, insert and duplicate at max
 * and remove at min, and says why.
 */
export function slotItems(manifest, slotName) {
  const slot = manifest?.slots?.[slotName];
  if (!isPlainObject(slot) || !isPlainObject(slot.items)) return null;
  return declared(slot.items, intOr(slot.min, 0), intOr(slot.max, 500));
}

/**
 * The run of a block that repeats side by side (content.details, a card), or
 * null: the same answer as slotItems. A run is the siblings of this type
 * that stand next to each other in one place; its limits are that place's,
 * given by the parent (parentManifest, slotName), else 0 and 500.
 */
export function typeRun(manifest, parentManifest = undefined, slotName = undefined) {
  if (!isPlainObject(manifest?.run)) return null;
  const slot = parentManifest?.slots?.[slotName];
  return declared(manifest.run, intOr(slot?.min, 0), intOr(slot?.max, 500));
}

function declared(items, min, max) {
  const allowed = new Set(Array.isArray(items.actions) ? items.actions : ITEM_ACTIONS);
  if (items.title_field === undefined) allowed.delete('rename');
  if (items.kind_field === undefined) allowed.delete('kind');
  if (max < 2) ['move', 'insert', 'duplicate'].forEach((action) => allowed.delete(action));
  if (max <= min) allowed.delete('remove');
  return Object.freeze({
    axis: items.axis,
    actions: Object.freeze(ITEM_ACTIONS.filter((action) => allowed.has(action))),
    ...(items.title_field !== undefined ? { title_field: items.title_field } : {}),
    ...(items.kind_field !== undefined ? { kind_field: items.kind_field } : {}),
    ...(items.label_key !== undefined ? { label_key: items.label_key } : {}),
    min,
    max,
  });
}

// ------------------------------------------- the gear and the conversions (F5)

// The gear of a block's frame opens its main fields: an editor manifest field
// marks itself quick: true. At most QUICK_MAX per block; a block with
// QUICK_MIN or more fields for the gear marks at least QUICK_MIN (a warning
// below). A field edited in place is typed on the canvas: it is not quick. A
// hidden field is not shown, so the gear skips it and it does not count.
export const QUICK_MAX = 5;
export const QUICK_MIN = 3;

// The fields the gear can show: not edited in place, not hidden, not a value
// per column (each: 'column', core.runtime 1.88.0: edited with the table).
const gearFields = (fields) => fields.filter((field) => isPlainObject(field) && !isInPlaceField(field) && field.visibility !== 'hidden' && field.each === undefined);

/** The quick rules of an editor manifest: {diagnostics, warnings}. */
export function validateQuickFields(editorManifest) {
  const diagnostics = [];
  const warnings = [];
  const fields = Array.isArray(editorManifest?.fields) ? editorManifest.fields : [];
  let quick = 0;
  fields.forEach((field, index) => {
    if (!isPlainObject(field) || field.quick === undefined) return;
    const path = `$.fields[${index}].quick`;
    if (typeof field.quick !== 'boolean') diagnostics.push(diagnostic('field_quick_invalid', path, 'quick is a boolean'));
    else if (field.quick && isInPlaceField(field)) diagnostics.push(diagnostic('field_quick_in_place', path, 'A field edited in place is typed on the canvas, not in the gear'));
    else if (field.quick && field.each !== undefined) diagnostics.push(diagnostic('field_quick_each', path, 'A value per column is edited with the table, not in the gear'));
    // A hidden field is not shown: the gear skips it, as a host may hide any field.
    else if (field.quick && field.visibility !== 'hidden') quick += 1;
  });
  if (quick > QUICK_MAX) diagnostics.push(diagnostic('field_quick_too_many', '$.fields', `${quick} quick fields, at most ${QUICK_MAX}`));
  const gear = gearFields(fields).length;
  if (gear >= QUICK_MIN && quick < QUICK_MIN) warnings.push(diagnostic('field_quick_few', '$.fields', `${quick} quick fields of ${gear}: the gear opens ${QUICK_MIN} to ${QUICK_MAX}`));
  return { diagnostics, warnings };
}

// A block converts into another (converts_to on its editor manifest): each
// entry names the target type, a map of the source's addresses to the
// target's, the losses and whether content is lost. An address is a field of
// the block (a property of its data or its props, parameter sets included)
// or one of its places, written slot:<name>. Besides the source's unmapped
// fields and places, a loss may be one of these words: formatting (inline
// content written as plain text: marks, links and inline atoms go) and
// children (a place's blocks beyond the first, or those the target place does
// not take). content_lost is true when a loss is content: a data field of
// text, a place, formatting or children; the editor then asks the user first.
// One conversion is one undo step.
export const CONVERSION_LOSSES = Object.freeze(['formatting', 'children']);
export const CONVERSION_KEYS = Object.freeze(['type', 'map', 'losses', 'content_lost']);
export const CONVERSION_MAX = 50;
const SLOT_ADDRESS = /^slot:([a-z][a-z0-9-]*)$/u;
const FIELD_ADDRESS = /^[a-z][a-z0-9_]*$/u;

/** How a schema stores text: 'plain' (a string), 'rich' (inline content), or null. */
export function textForm(schema) {
  if (!isPlainObject(schema)) return null;
  // A string with a closed list of values is a setting, not text.
  if (schema.type === 'string') return schema.enum || 'const' in schema ? null : 'plain';
  const options = schema.type === 'array' && isPlainObject(schema.items) ? schema.items.oneOf || schema.items.anyOf : null;
  return Array.isArray(options) && options.some((entry) => entry?.properties?.type?.const === 'text') ? 'rich' : null;
}

// One address of a block: {plane, key, schema} for a field, {slot, place} for
// a place, or null when the block has no such address.
function addressOf(manifest, address) {
  if (typeof address !== 'string') return null;
  const slot = SLOT_ADDRESS.exec(address);
  if (slot) return isPlainObject(manifest?.slots?.[slot[1]]) ? { slot: slot[1], place: manifest.slots[slot[1]] } : null;
  if (!FIELD_ADDRESS.test(address)) return null;
  for (const plane of ['data', 'props']) {
    const properties = manifest?.[`${plane}_schema`]?.properties;
    if (isPlainObject(properties) && isPlainObject(properties[address])) return { plane, key: address, schema: properties[address] };
  }
  return null;
}

// Every address of a block: its data and props fields and its places.
function addressesOf(manifest) {
  const list = [];
  for (const plane of ['data', 'props']) list.push(...Object.keys(isPlainObject(manifest?.[`${plane}_schema`]?.properties) ? manifest[`${plane}_schema`].properties : {}));
  list.push(...Object.keys(isPlainObject(manifest?.slots) ? manifest.slots : {}).map((name) => `slot:${name}`));
  return list;
}

const sameJson = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const PLACE_TAKES = ['types', 'categories', 'groups', 'accepts', 'exclude'];
// Whether a target place takes every block the source place holds.
const placeTakesAll = (source, target) => PLACE_TAKES.every((key) => sameJson(source[key], target[key]))
  && (!Number.isInteger(target.max) || (Number.isInteger(source.max) && source.max <= target.max));

// Whether a lost address is content: a data field of text or a place.
const contentAddress = (manifest, address) => {
  if (CONVERSION_LOSSES.includes(address)) return true;
  const found = addressOf(manifest, address);
  return Boolean(found && (found.slot || (found.plane === 'data' && textForm(found.schema))));
};

/**
 * The conversion rules of an editor manifest's converts_to: [{code, path,
 * message}]. source is the block's type manifest, parameter sets expanded;
 * typeOf(name) answers a target's, or undefined when the target is not
 * registered (left unchecked when no typeOf is given).
 */
export function validateConversions(editorManifest, source, typeOf = undefined) {
  const problems = [];
  const entries = editorManifest?.converts_to;
  if (entries === undefined) return problems;
  if (!Array.isArray(entries) || entries.length > CONVERSION_MAX) return [diagnostic('conversion_invalid', '$.converts_to', `converts_to is a list of at most ${CONVERSION_MAX} entries`)];
  const targets = new Set();
  entries.forEach((entry, index) => {
    const path = `$.converts_to[${index}]`;
    if (!isPlainObject(entry)) {
      problems.push(diagnostic('conversion_invalid', path, 'A conversion is an object'));
      return;
    }
    for (const key of Object.keys(entry)) if (!CONVERSION_KEYS.includes(key)) problems.push(diagnostic('conversion_invalid', `${path}.${key}`, `Unknown conversion key ${key}`));
    if (typeof entry.type !== 'string' || !TYPE_NAME.test(entry.type)) problems.push(diagnostic('conversion_invalid', `${path}.type`, 'type names the target block'));
    else if (entry.type === editorManifest.type) problems.push(diagnostic('conversion_invalid', `${path}.type`, 'A block does not convert into itself'));
    else if (targets.has(entry.type)) problems.push(diagnostic('conversion_target_duplicate', `${path}.type`, `${entry.type} is named twice`));
    else targets.add(entry.type);
    if (!isPlainObject(entry.map)) problems.push(diagnostic('conversion_invalid', `${path}.map`, 'map is an object of source address to target address'));
    if (!Array.isArray(entry.losses) || entry.losses.some((loss) => typeof loss !== 'string') || new Set(entry.losses).size !== entry.losses.length) problems.push(diagnostic('conversion_invalid', `${path}.losses`, 'losses is a list of distinct addresses and loss words'));
    if (typeof entry.content_lost !== 'boolean') problems.push(diagnostic('conversion_invalid', `${path}.content_lost`, 'content_lost is a boolean'));
    if (problems.some((problem) => problem.path.startsWith(path))) return;
    const target = typeof typeOf === 'function' ? typeOf(entry.type) : null;
    if (target === undefined) {
      problems.push(diagnostic('conversion_target_unknown', `${path}.type`, `${entry.type} is not a registered block`));
      return;
    }
    const losses = new Set(entry.losses);
    const needs = new Set();
    const usedTargets = new Set();
    for (const [from, to] of Object.entries(entry.map)) {
      const at = `${path}.map.${from}`;
      const left = addressOf(source, from);
      const right = target ? addressOf(target, to) : (typeof to === 'string' && (SLOT_ADDRESS.test(to) || FIELD_ADDRESS.test(to)) ? {} : null);
      if (!left) problems.push(diagnostic('conversion_field_unknown', at, `${from} is not a field or place of ${editorManifest.type}`));
      if (!right) problems.push(diagnostic('conversion_field_unknown', at, `${String(to)} is not a field or place of ${entry.type}`));
      if (typeof to === 'string' && usedTargets.has(to)) problems.push(diagnostic('conversion_field_duplicate', at, `${to} is mapped twice`));
      usedTargets.add(to);
      if (!left || !right || !target) continue;
      const fromText = left.slot ? 'rich' : textForm(left.schema);
      const toText = right.slot ? 'rich' : textForm(right.schema);
      if (left.slot && right.slot) {
        if (!placeTakesAll(left.place, right.place)) needs.add('children');
      } else if (left.slot || right.slot || (fromText && toText)) {
        // Text into a place starts its first block; a place into text keeps its first block's text.
        if (!fromText || !toText) problems.push(diagnostic('conversion_field_mismatch', at, `${from} and ${to} are not both text or places`));
        if (left.slot && !right.slot) needs.add('children');
        if (fromText === 'rich' && toText === 'plain') needs.add('formatting');
      } else if (!sameJson(left.schema, right.schema)) {
        problems.push(diagnostic('conversion_field_mismatch', at, `${from} and ${to} hold values of different shapes`));
      }
    }
    for (const address of addressesOf(source)) if (!(address in entry.map) && !losses.has(address)) problems.push(diagnostic('conversion_loss_unlisted', `${path}.losses`, `${address} is neither mapped nor listed as lost`));
    for (const word of needs) if (!losses.has(word)) problems.push(diagnostic('conversion_loss_unlisted', `${path}.losses`, `${word} is lost and not listed`));
    for (const loss of entry.losses) {
      if (CONVERSION_LOSSES.includes(loss)) continue;
      if (!addressOf(source, loss)) problems.push(diagnostic('conversion_loss_unknown', `${path}.losses`, `${loss} is not a field, place or loss word of ${editorManifest.type}`));
      else if (loss in entry.map) problems.push(diagnostic('conversion_loss_unknown', `${path}.losses`, `${loss} is mapped and listed as lost`));
    }
    const lost = needs.size > 0 || entry.losses.some((loss) => contentAddress(source, loss));
    if (lost && entry.content_lost !== true) problems.push(diagnostic('conversion_content_lost_missing', `${path}.content_lost`, 'Content is lost: content_lost is true, so the editor asks first'));
    if (!lost && entry.content_lost === true) problems.push(diagnostic('conversion_content_lost_unneeded', `${path}.content_lost`, 'No content is lost: content_lost is false'));
    if (target) {
      const mapped = new Set(Object.values(entry.map));
      for (const key of Array.isArray(target.data_schema?.required) ? target.data_schema.required : []) {
        if (!mapped.has(key)) problems.push(diagnostic('conversion_target_required', `${path}.map`, `${entry.type} requires ${key}; nothing is mapped to it`));
      }
      for (const [name, place] of Object.entries(isPlainObject(target.slots) ? target.slots : {})) {
        if (Number.isInteger(place?.min) && place.min > 0 && !mapped.has(`slot:${name}`)) problems.push(diagnostic('conversion_target_required', `${path}.map`, `${entry.type} holds at least ${place.min} in slot:${name}; nothing is mapped to it`));
      }
    }
  });
  return problems;
}

// ---------------------------------------------------------------- the marks

const escapeAttribute = (value) => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * The marks a renderer writes: each answers ` <attribute>="<value>"`, or ''
 * when the Document is not drawn for editing, so the published HTML carries
 * none. field(path), item(path), table(path), slot(name), handle(node id).
 */
export function markWriter(editing) {
  const write = (name) => (value) => (editing ? ` ${MARK_ATTRIBUTES[name]}="${escapeAttribute(value)}"` : '');
  return Object.freeze({ editing: editing === true, field: write('field'), item: write('item'), table: write('table'), slot: write('slot'), handle: write('handle'), placeholder: write('placeholder') });
}

/** Adds an attribute to the element that carries a node's id, once. */
export function withNodeAttribute(html, id, name, value) {
  if (typeof html !== 'string') return html;
  const marker = `data-sf-composition-id="${escapeAttribute(id)}"`;
  const at = html.indexOf(marker);
  if (at === -1) return html;
  const end = html.indexOf('>', at);
  const start = html.lastIndexOf('<', at);
  if (end === -1 || start === -1 || html.slice(start, end).includes(` ${name}="`)) return html;
  return `${html.slice(0, at)}${name}="${escapeAttribute(value)}" ${html.slice(at)}`;
}

// A small reader of the HTML a renderer writes: elements with their
// attributes, parents and text. It reads well-formed renderer output; it is
// not a browser parser and needs no DOM, so the check runs on a server.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const decode = (text) => text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z0-9]+);/giu, (whole, name) => {
  if (name[0] === '#') {
    const code = name[1] === 'x' || name[1] === 'X' ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
  }
  return ENTITIES[name.toLowerCase()] ?? whole;
});

export function readMarkup(html) {
  const root = { tag: '#root', attributes: {}, children: [], parent: null };
  const elements = [];
  let current = root;
  const pattern = /<!--[\s\S]*?-->|<\/([A-Za-z][A-Za-z0-9-]*)\s*>|<([A-Za-z][A-Za-z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)|(<)/gu;
  for (const match of String(html ?? '').matchAll(pattern)) {
    const [, closing, opening, attributeText, selfClosing, text, stray] = match;
    if (text !== undefined || stray !== undefined) {
      current.children.push({ text: decode(text ?? stray) });
    } else if (opening) {
      const attributes = {};
      for (const [, name, , double, single, bare] of (attributeText || '').matchAll(/([^\s"'>/=]+)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu)) {
        attributes[name.toLowerCase()] = decode(double ?? single ?? bare ?? '');
      }
      const element = { tag: opening.toLowerCase(), attributes, children: [], parent: current };
      current.children.push(element);
      elements.push(element);
      if (!selfClosing && !VOID.has(element.tag)) current = element;
    } else if (closing) {
      const tag = closing.toLowerCase();
      let open = current;
      while (open !== root && open.tag !== tag) open = open.parent;
      if (open !== root) current = open.parent;
    }
  }
  return { root, elements };
}

export function textOf(element) {
  if (element.text !== undefined) return element.text;
  if (element.tag === 'br') return '\n';
  return element.children.map(textOf).join('');
}

// The node a mark belongs to: the nearest element that carries a node's id,
// or a handle that names one (a tab's button stands for its tab).
const ownerId = (element) => element.attributes?.[MARK_ATTRIBUTES.handle] ?? element.attributes?.['data-sf-composition-id'];
const nodeOwner = (element, from = element) => {
  for (let at = from; at; at = at.parent) if (ownerId(at) !== undefined) return at;
  return null;
};
const withinElement = (element, ancestor) => {
  for (let at = element; at; at = at.parent) if (at === ancestor) return true;
  return false;
};
const rowsOf = (table) => {
  const rows = [];
  const walk = (element) => {
    for (const child of element.children || []) {
      if (child.tag === 'tr') rows.push(child.children.filter((cell) => cell.tag === 'td' || cell.tag === 'th'));
      else if (child.tag === 'thead' || child.tag === 'tbody' || child.tag === 'tfoot') walk(child);
    }
  };
  walk(table);
  return rows;
};

// The drawn table as its grid (content.table 1.4.0, merged cells): each row
// as many places as the stored row, a cell in its anchor's place and null in
// each place a cell drawn above or before it covers (rowspan, colspan).
const gridOf = (table) => {
  const grid = [];
  rowsOf(table).forEach((cells, row) => {
    grid[row] ||= [];
    let column = 0;
    for (const cell of cells) {
      while (grid[row][column] !== undefined) column += 1;
      const columns = Math.max(1, Number.parseInt(cell.attributes.colspan ?? '1', 10) || 1);
      const rows = Math.max(1, Number.parseInt(cell.attributes.rowspan ?? '1', 10) || 1);
      for (let down = 0; down < rows; down += 1) {
        grid[row + down] ||= [];
        for (let across = 0; across < columns; across += 1) grid[row + down][column + across] = down || across ? null : cell;
      }
      column += columns;
    }
  });
  return grid;
};

/**
 * Reads a drawing made for editing (render with options.editing) against the
 * Document and the fields its types declare. Each mark belongs to the node
 * whose element is its nearest data-sf-composition-id. Answers {valid,
 * diagnostics, warnings}:
 *
 * - mark_undeclared: a mark names no declared field, item or place;
 * - mark_duplicate: a value marked twice in one node;
 * - mark_outside_item: an item field's mark outside its item's mark;
 * - field_transformed: a drawn text differs from the stored value (inlineText
 *   gives the text of inline content), a table's rows or cells differ; a
 *   field marked as showing its placeholder holds no value (1.98.0), and one
 *   that holds a value never shows a placeholder;
 * - slot_unmarked: a block that writes marks leaves a declared place unmarked;
 * - item_title_unmarked: a part whose place declares items with a name field
 *   (or a block whose run does) draws that name unmarked (1.98.0);
 * - a handle that names no part of its block is mark_undeclared, one named
 *   twice mark_duplicate (1.98.0);
 * - field_unmarked (warning): a list or table drawn without its mark, edited
 *   in the panel only.
 *
 * fieldsFor(node) answers the node's in-place fields (an editor manifest's
 * fields); manifestFor(node) its type manifest.
 */
export function checkMarks(html, { document, fieldsFor, manifestFor, inlineText = () => null } = {}) {
  const diagnostics = [];
  const warnings = [];
  const nodes = new Map();
  const visit = (node) => {
    if (!isPlainObject(node)) return;
    if (typeof node.id === 'string') nodes.set(node.id, node);
    for (const children of Object.values(isPlainObject(node.slots) ? node.slots : {})) if (Array.isArray(children)) children.forEach(visit);
  };
  visit(document?.root);
  const { elements } = readMarkup(html);
  const byNode = new Map();
  const attributes = Object.values(MARK_ATTRIBUTES);
  const ownMarks = attributes.filter((name) => name !== MARK_ATTRIBUTES.handle);
  const handles = [];
  for (const element of elements) {
    // A handle belongs to the node around it, and names one of its parts.
    if (element.attributes[MARK_ATTRIBUTES.handle] !== undefined) {
      const parent = nodeOwner(element, element.parent);
      handles.push({ element, value: element.attributes[MARK_ATTRIBUTES.handle], parent: parent ? ownerId(parent) : undefined });
    }
    if (!ownMarks.some((name) => element.attributes[name] !== undefined)) continue;
    const owner = nodeOwner(element);
    const id = owner ? ownerId(owner) : undefined;
    if (!byNode.has(id)) byNode.set(id, { owner, marks: [] });
    byNode.get(id).marks.push(element);
  }
  // Each handle names a part in a place of the node it stands in, once.
  const handled = new Set();
  for (const { value, parent } of handles) {
    const at = `node:${parent ?? ''}`;
    const owner = nodes.get(parent);
    const parts = Object.values(isPlainObject(owner?.slots) ? owner.slots : {}).flatMap((children) => (Array.isArray(children) ? children : []));
    if (handled.has(value)) diagnostics.push(diagnostic('mark_duplicate', at, `${MARK_ATTRIBUTES.handle}="${value}" is marked twice`));
    else if (!parts.some((child) => isPlainObject(child) && child.id === value)) diagnostics.push(diagnostic('mark_undeclared', at, `${MARK_ATTRIBUTES.handle}="${value}" names no part of this block`));
    handled.add(value);
  }
  const seenBy = new Map();
  for (const [id, { marks }] of byNode) {
    const node = nodes.get(id);
    const at = `node:${id ?? ''}`;
    if (!node) {
      for (const element of marks) diagnostics.push(diagnostic('mark_undeclared', at, `A mark stands outside any node: ${ownMarks.filter((name) => element.attributes[name] !== undefined).map((name) => `${name}="${element.attributes[name]}"`).join(' ')}`));
      continue;
    }
    const fields = (fieldsFor?.(node) || []).filter(isInPlaceField);
    const manifest = manifestFor?.(node);
    const slotNames = new Set(Object.keys(isPlainObject(manifest?.slots) ? manifest.slots : {}));
    const seen = new Map();
    seenBy.set(id, seen);
    const itemElements = new Map();
    const declared = (name, value) => {
      const key = `${name}=${value}`;
      if (seen.has(key)) {
        diagnostics.push(diagnostic('mark_duplicate', at, `${MARK_ATTRIBUTES[name]}="${value}" is marked twice`));
        return false;
      }
      seen.set(key, true);
      return true;
    };
    // The paths a node may mark.
    const textPaths = new Map();
    const tablePaths = new Map();
    const itemPaths = new Map();
    for (const field of fields) {
      const kind = inPlaceKind(field);
      const value = node.data?.[field.target];
      if (kind === 'text-run') textPaths.set(field.target, { field, value });
      if (kind === 'table') tablePaths.set(field.target, { field, value });
      if (kind === 'list' && Array.isArray(value)) {
        value.forEach((item, index) => {
          itemPaths.set(`${field.target}.${index}`, { field, item });
          for (const itemField of Array.isArray(field.item?.fields) ? field.item.fields : []) {
            const itemKind = inPlaceKind(itemField);
            const path = `${field.target}.${index}.${itemField.key}`;
            if (itemKind === 'text-run') textPaths.set(path, { field: itemField, value: item?.[itemField.key], item: `${field.target}.${index}` });
            if (itemKind === 'table') tablePaths.set(path, { field: itemField, value: item?.[itemField.key], item: `${field.target}.${index}` });
          }
        });
      }
    }
    for (const element of marks) {
      const item = element.attributes[MARK_ATTRIBUTES.item];
      if (item !== undefined && declared('item', item)) {
        if (!itemPaths.has(item)) diagnostics.push(diagnostic('mark_undeclared', at, `${MARK_ATTRIBUTES.item}="${item}" names no list item`));
        else itemElements.set(item, element);
      }
    }
    for (const element of marks) {
      const fieldPath = element.attributes[MARK_ATTRIBUTES.field];
      if (fieldPath !== undefined && declared('field', fieldPath)) {
        const entry = textPaths.get(fieldPath);
        if (!entry) diagnostics.push(diagnostic('mark_undeclared', at, `${MARK_ATTRIBUTES.field}="${fieldPath}" names no text field`));
        else {
          if (entry.item && itemElements.has(entry.item) && !withinElement(element, itemElements.get(entry.item))) diagnostics.push(diagnostic('mark_outside_item', at, `${fieldPath} is marked outside its item ${entry.item}`));
          const constraints = constraintsOf(entry.field);
          if (constraints.view !== 'drawn') {
            const expected = constraints.inline === 'rich' ? inlineText(Array.isArray(entry.value) ? entry.value : []) : (typeof entry.value === 'string' ? entry.value : '');
            const shown = element.attributes[MARK_ATTRIBUTES.placeholder];
            if (shown !== undefined) {
              if (expected !== '') diagnostics.push(diagnostic('field_transformed', at, `${fieldPath} shows a placeholder over its value`));
            } else if (expected !== null && textOf(element) !== expected) diagnostics.push(diagnostic('field_transformed', at, `${fieldPath} draws text other than its value`));
          }
        }
      }
      const tablePath = element.attributes[MARK_ATTRIBUTES.table];
      if (tablePath !== undefined && declared('table', tablePath)) {
        const entry = tablePaths.get(tablePath);
        if (!entry) diagnostics.push(diagnostic('mark_undeclared', at, `${MARK_ATTRIBUTES.table}="${tablePath}" names no table field`));
        else if (element.tag !== 'table') diagnostics.push(diagnostic('mark_undeclared', at, `${MARK_ATTRIBUTES.table} stands on a table element`));
        else {
          // Merged cells: a stored cell a merged one covers is empty and not
          // drawn; every other stored cell is drawn in its place.
          const drawn = gridOf(element);
          const stored = Array.isArray(entry.value) ? entry.value : [];
          const rich = constraintsOf({ constraints: constraintsOf(entry.field).cell }).inline === 'rich';
          const textOfValue = (value) => (rich ? inlineText(Array.isArray(value) ? value : []) : (typeof value === 'string' ? value : ''));
          if (drawn.length !== stored.length || drawn.some((cells, index) => !Array.isArray(stored[index]) || cells.length !== stored[index].length)) {
            diagnostics.push(diagnostic('field_transformed', at, `${tablePath} draws ${drawn.length} rows where ${stored.length} are stored, or other cells`));
          } else {
            drawn.forEach((cells, row) => cells.forEach((cell, column) => {
              const expected = textOfValue(stored[row][column]);
              if (cell === null) {
                if (expected) diagnostics.push(diagnostic('field_transformed', at, `${tablePath} cell ${row + 1}:${column + 1} is covered by a merged cell but holds text`));
              } else if (expected !== null && textOf(cell) !== expected) diagnostics.push(diagnostic('field_transformed', at, `${tablePath} cell ${row + 1}:${column + 1} draws text other than its value`));
            }));
          }
        }
      }
      const slot = element.attributes[MARK_ATTRIBUTES.slot];
      if (slot !== undefined && declared('slot', slot) && !slotNames.has(slot)) diagnostics.push(diagnostic('mark_undeclared', at, `${MARK_ATTRIBUTES.slot}="${slot}" names no place`));
    }
    // A block that writes marks writes one for each place; a list or table
    // left unmarked is edited in the panel.
    for (const name of slotNames) if (!seen.has(`slot=${name}`)) diagnostics.push(diagnostic('slot_unmarked', at, `The place ${name} is not marked; its children could not be shown`));
    for (const [path, entry] of tablePaths) if (!entry.item && !seen.has(`table=${path}`)) warnings.push(diagnostic('field_unmarked', at, `The table ${path} is not marked: edited in the panel`));
    for (const field of fields) if (inPlaceKind(field) === 'list' && Array.isArray(node.data?.[field.target]) && node.data[field.target].length && ![...seen.keys()].some((key) => key.startsWith(`item=${field.target}.`))) warnings.push(diagnostic('field_unmarked', at, `The list ${field.target} is not marked: edited in the panel`));
  }
  // A part whose place (items) or run names its name field marks it, so
  // rename has a place to put the caret: item_title_unmarked.
  for (const node of nodes.values()) {
    const manifest = manifestFor?.(node);
    const titled = [];
    for (const [name, slot] of Object.entries(isPlainObject(manifest?.slots) ? manifest.slots : {})) {
      if (typeof slot?.items?.title_field !== 'string' || !Array.isArray(node.slots?.[name])) continue;
      for (const child of node.slots[name]) if (isPlainObject(child) && namedTypes(slot)?.includes(child.type)) titled.push([child, slot.items.title_field]);
    }
    if (typeof manifest?.run?.title_field === 'string') titled.push([node, manifest.run.title_field]);
    for (const [part, key] of titled) {
      if (!seenBy.get(part.id)?.has(`field=${key}`)) diagnostics.push(diagnostic('item_title_unmarked', `node:${part.id}`, `The name ${key} of ${part.type} is not marked: rename has no place`));
    }
  }
  // A block that declares in-place fields or places but writes no mark at all.
  for (const node of nodes.values()) {
    if (byNode.has(node.id)) continue;
    const fields = (fieldsFor?.(node) || []).filter(isInPlaceField);
    if (fields.some((field) => ['list', 'table'].includes(inPlaceKind(field)) && node.data?.[field.target] !== undefined)) warnings.push(diagnostic('field_unmarked', `node:${node.id}`, `${node.type} writes no marks: edited in the panel`));
  }
  return { valid: diagnostics.length === 0, diagnostics, warnings };
}

export default {
  CONVERSION_LOSSES, IN_PLACE_FIELD_KINDS, ITEM_ACTIONS, ITEM_AXES, MARK_ATTRIBUTES, QUICK_MAX, QUICK_MIN, checkFieldValue, checkInPlaceSchema, checkMarks,
  emptyFieldValue, emptyItem, inPlaceKind, isInPlaceField, markWriter, placeProblems, slotItems, textForm, typeRun, validateConversions, validateInPlaceField,
  validateItemDeclarations, validateItemFields, validatePlaces, validateQuickFields,
};
