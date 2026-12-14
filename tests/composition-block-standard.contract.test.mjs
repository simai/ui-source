import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BUILTIN_EDITOR_MANIFESTS,
  BUILTIN_FIELD_KINDS,
  BUILTIN_TYPE_MANIFESTS,
  Composition,
  stableStringify,
  IN_PLACE_FIELD_KINDS,
  MARK_ATTRIBUTES,
  checkFieldValue,
  emptyFieldValue,
  emptyItem,
  extendRegistry,
  inPlaceKind,
  parseFieldSubmission,
  render,
  renderFieldFallback,
  resolveFieldKind,
  slotAccepts,
  slotPlaces,
  validate,
  validateEditorManifest,
  validateFieldKinds,
  validatePlaces,
  validateTypeManifest,
  createRegistry,
  defineComposedType,
} from '../src/core/js/composition/index.mjs';

// The block standard F1-F4 (core.runtime 1.81.0): field kinds edited in place,
// places, marks and the check. ui-editor docs/studies/block-standard (9ed3329).

const schemaFields = (schema) => ({ schema, schema_version: 1 });
const doc = (root, profile = 'structured-content') => ({ ...schemaFields('simai.composition.document'), id: 'd', profile, root });
const page = (...children) => doc({ id: 'root', type: 'content.document', slots: { default: children } });
const codes = (result) => [...new Set((result.diagnostics || result).map(({ code }) => code))].sort();
const text = (value) => [{ type: 'text', value }];
const owner = 'acme/blocks';

// The STANDARD's mail "Steps" example as a product block: a heading and a
// list of items, each a title and a text.
const stepsType = {
  ...schemaFields('simai.composition.type-manifest'),
  type: 'acme.steps', version: '1.0.0', category: 'content', mode: 'leaf', profiles: ['structured-content'],
  data_schema: { type: 'object', additionalProperties: false, required: ['items'], properties: {
    heading: { type: 'string', maxLength: 200 },
    items: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['title'], properties: {
      id: { type: 'string' }, title: { type: 'string', maxLength: 120 }, text: { type: 'string', maxLength: 400 },
    } } },
  } },
  props_schema: { type: 'object', additionalProperties: false, properties: {} },
  presentation: { views: ['default'], presets: [], modifiers: [] },
  slots: {}, renderer: { kind: 'registered', name: 'acme.steps' }, assets: [], capabilities: ['html'],
};
const textField = (key, constraints, extra = {}) => ({ key, property: { type: 'text', version: 1 }, constraints, ...extra });
const stepsEditor = {
  ...schemaFields('simai.composition.editor-manifest'), type: 'acme.steps', type_version: '1.0.0',
  fields: [
    { ...textField('heading', { inline: 'plain', max_length: 200 }), plane: 'data', target: 'heading', group: 'basic', visibility: 'visible', label_key: 'acme.steps.heading', placeholder_key: 'acme.steps.heading_placeholder', owner },
    {
      key: 'items', plane: 'data', target: 'items', property: { type: 'list', version: 1 }, constraints: { min: 1, max: 3 },
      group: 'basic', visibility: 'visible', label_key: 'acme.steps.items', owner,
      item: { fields: [textField('title', { inline: 'plain', required: true, max_length: 120 }), textField('text', { inline: 'plain', max_length: 400 })], blank: { title: '', text: '' }, label_key: 'acme.steps.item' },
    },
  ],
};
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const drawSteps = ({ node, marks }) => `<section class="acme-steps" data-sf-composition-id="${escape(node.id)}">${node.data.heading !== undefined ? `<h3${marks.field('heading')}>${escape(node.data.heading)}</h3>` : ''}<ol>${node.data.items.map((item, index) => `<li${marks.item(`items.${index}`)}><b${marks.field(`items.${index}.title`)}>${escape(item.title)}</b> <span${marks.field(`items.${index}.text`)}>${escape(item.text ?? '')}</span></li>`).join('')}</ol></section>`;

// A card with a body (the whole block) and a footer that refuses a quote.
const cardType = {
  ...stepsType, type: 'acme.card', mode: 'composite', profiles: ['structured-content'],
  data_schema: { type: 'object', additionalProperties: false, properties: {} },
  slots: {
    body: { min: 0, max: 10, categories: ['content'], role: 'body', depth: 1 },
    footer: { min: 0, max: 3, categories: ['content'], exclude: ['content.quote'] },
    none: { min: 0, max: 0, accepts: 'none' },
  },
  renderer: { kind: 'registered', name: 'acme.card' },
};
const drawCard = ({ node, slots, marks }) => `<article data-sf-composition-id="${escape(node.id)}"><div${marks.slot('body')}>${slots.body || ''}</div><footer${marks.slot('footer')}>${slots.footer || ''}</footer><i${marks.slot('none')}></i></article>`;
const registry = extendRegistry([stepsType, cardType], { 'acme.steps': drawSteps, 'acme.card': drawCard });
const options = { editorManifests: [stepsEditor] };
const steps = (data) => ({ id: 's1', type: 'acme.steps', data });

// ------------------------------------------------------------------ F1 kinds

test('F1: three field kinds are edited in place, beside the four panel kinds', () => {
  // Since core.runtime 1.97.0 the panel has a fifth kind, multiline (multiline@1).
  assert.deepEqual(BUILTIN_FIELD_KINDS.map(({ kind }) => kind), ['choice', 'integer', 'text', 'multiline', 'toggle'], 'the published panel registry');
  assert.deepEqual(IN_PLACE_FIELD_KINDS.map(({ kind, match }) => `${kind}:${match.property[0].type}@${match.property[0].version}`), ['text-run:text@1', 'list:list@1', 'table:table@1']);
  assert.equal(resolveFieldKind(stepsEditor.fields[0]).kind, 'text-run');
  assert.equal(resolveFieldKind(stepsEditor.fields[1]).kind, 'list');
  assert.equal(inPlaceKind({ property: { type: 'string', version: 2 } }), null);
  assert.equal(inPlaceKind({ property: { type: 'table', version: 1 }, choices: ['a'] }), null, 'choices never make a field in place');
  assert.equal(Composition.MARK_ATTRIBUTES, MARK_ATTRIBUTES);
  for (const name of ['checkFieldValue', 'checkMarks', 'emptyFieldValue', 'emptyItem', 'inPlaceKind', 'validatePlaces']) assert.equal(typeof Composition[name], 'function', name);
});

test('F1: each kind has its empty value', () => {
  assert.equal(emptyFieldValue({ property: { type: 'text', version: 1 }, constraints: { inline: 'plain' } }), '');
  assert.deepEqual(emptyFieldValue({ property: { type: 'text', version: 1 }, constraints: { inline: 'rich' } }), []);
  assert.deepEqual(emptyFieldValue(stepsEditor.fields[1]), [{ title: '', text: '' }], 'min 1: one blank item');
  assert.deepEqual(emptyItem({ item: { fields: [textField('a', { inline: 'rich' }), textField('b', { inline: 'plain' })] } }), { a: [], b: '' }, 'no blank: each item field empty');
  const table = BUILTIN_EDITOR_MANIFESTS.find(({ type }) => type === 'content.table').fields.find(({ key }) => key === 'rows');
  assert.deepEqual(emptyFieldValue(table), [[[]]], 'one row of one empty rich cell');
  assert.deepEqual(emptyFieldValue({ property: { type: 'table', version: 1 }, constraints: { min_rows: 2, min_columns: 3, max_rows: 9, max_columns: 9, cell: { inline: 'plain' } } }), [['', '', ''], ['', '', '']]);
  assert.equal(emptyFieldValue({ property: { type: 'string', version: 2 } }), null);
  // A new table holds the empty value and still validates.
  assert.equal(validate(page({ id: 't', type: 'content.table', data: { rows: emptyFieldValue(table) } })).valid, true);
});

test('F1: the kind rules of a manifest, each with its reason', () => {
  assert.deepEqual(validateFieldKinds(stepsEditor), []);
  assert.deepEqual(validateEditorManifest(stepsEditor, stepsType), { valid: true, diagnostics: [], warnings: [] });
  const broken = (patch) => validateFieldKinds({ ...stepsEditor, fields: [{ ...stepsEditor.fields[0], ...patch }] });
  assert.deepEqual(codes(broken({ constraints: {} })), ['field_constraint_invalid', 'field_constraint_required']);
  assert.deepEqual(codes(broken({ constraints: { inline: 'plain', size: 3 } })), ['field_constraint_unknown']);
  assert.deepEqual(codes(broken({ constraints: { inline: 'rich', max_length: 9 } })), ['field_constraint_invalid']);
  assert.deepEqual(codes(broken({ constraints: { inline: 'plain', enter: 'jump' } })), ['field_constraint_invalid']);
  assert.deepEqual(codes(broken({ default: 'x' })), ['field_default_invalid']);
  const list = stepsEditor.fields[1];
  const listBroken = (patch) => validateFieldKinds({ ...stepsEditor, fields: [{ ...list, ...patch }] });
  assert.deepEqual(codes(listBroken({ item: undefined })), ['field_item_invalid']);
  assert.deepEqual(codes(listBroken({ constraints: { min: 4, max: 3 } })), ['field_constraint_invalid']);
  assert.deepEqual(codes(listBroken({ item: { fields: [{ ...list, key: 'inner' }] } })), ['field_item_invalid', 'field_nesting_too_deep'], 'a list in a list item holds no list');
  assert.deepEqual(codes(listBroken({ item: { ...list.item, blank: { title: 7 } } })), ['field_item_blank_invalid']);
  assert.deepEqual(codes(listBroken({ item: { fields: [textField('id', { inline: 'plain' })] } })), ['field_item_invalid'], 'id is the item\'s own');
  const table = { key: 'rows', property: { type: 'table', version: 1 }, constraints: { max_rows: 5, max_columns: 5, header: 'top', cell: { inline: 'html' } } };
  assert.deepEqual(codes(validateFieldKinds({ fields: [table] })), ['field_constraint_invalid']);
});

test('F1: an in-place field is the node\'s data, of the shape its kind says', () => {
  const props = validateEditorManifest({ ...stepsEditor, fields: [{ ...stepsEditor.fields[0], plane: 'props' }] }, { ...stepsType, props_schema: { type: 'object', additionalProperties: false, properties: { heading: { type: 'string' } } } });
  assert.ok(codes(props).includes('editor_in_place_plane'));
  const asTable = validateEditorManifest({ ...stepsEditor, fields: [{ ...stepsEditor.fields[0], property: { type: 'table', version: 1 }, constraints: { max_rows: 2, max_columns: 2, cell: { inline: 'plain' } } }] }, stepsType);
  assert.deepEqual(codes(asTable), ['field_kind_schema_mismatch'], 'a string is no table');
  const wider = validateEditorManifest({ ...stepsEditor, fields: [{ ...stepsEditor.fields[1], constraints: { min: 0, max: 50 } }] }, stepsType);
  assert.deepEqual(codes(wider), ['field_kind_schema_mismatch'], 'limits no wider than the schema\'s');
  const unknownItemField = validateEditorManifest({ ...stepsEditor, fields: [{ ...stepsEditor.fields[1], item: { fields: [textField('note', { inline: 'plain' })] } }] }, stepsType);
  assert.deepEqual(codes(unknownItemField), ['editor_destination_unknown']);
});

test('F1: the built-in content types declare their in-place fields within their schemas', () => {
  const types = new Map(BUILTIN_TYPE_MANIFESTS.map((entry) => [entry.type, entry]));
  const declared = Object.fromEntries(BUILTIN_EDITOR_MANIFESTS.flatMap((manifest) => manifest.fields.filter((field) => inPlaceKind(field)).map((field) => [`${manifest.type}.${field.key}`, `${inPlaceKind(field)}:${stableStringify(field.constraints)}`])));
  assert.deepEqual(declared, {
    // F5 (E6): the heading's and the paragraph's text, Enter splits.
    'content.heading.content': 'text-run:{"enter":"split","inline":"rich"}',
    'content.paragraph.content': 'text-run:{"enter":"split","inline":"rich"}',
    // Since core.runtime 1.97.0 (in-place actions): the button's label, the
    // note's title, the question, a tab's name, a step's title and a card's head.
    'element.button.text': 'text-run:{"inline":"plain","max_length":200,"min_length":1}',
    'content.list-item.content': 'text-run:{"enter":"split","inline":"rich"}',
    'content.code.code': 'text-run:{"enter":"newline","inline":"plain","max_length":200000}',
    'content.table.rows': 'table:{"cell":{"inline":"rich"},"header_prop":"header","max_columns":50,"max_rows":1000,"min_columns":1,"min_rows":1}',
    'content.table.caption': 'text-run:{"inline":"rich"}',
    'content.alert.title': 'text-run:{"inline":"rich"}',
    'content.details.summary': 'text-run:{"inline":"rich"}',
    'content.tab.label': 'text-run:{"inline":"plain","max_length":120,"min_length":1,"required":true}',
    'content.step.title': 'text-run:{"inline":"rich"}',
    'content.card.title': 'text-run:{"inline":"rich"}',
    'content.diagram.source': 'text-run:{"enter":"newline","inline":"plain","max_length":200000,"view":"drawn"}',
    'content.math.source': 'text-run:{"enter":"newline","inline":"plain","max_length":200000,"view":"drawn"}',
  });
  for (const manifest of BUILTIN_EDITOR_MANIFESTS.filter((entry) => entry.fields.some((field) => inPlaceKind(field)))) {
    assert.deepEqual(validateEditorManifest(manifest, types.get(manifest.type)), { valid: true, diagnostics: [], warnings: [] }, manifest.type);
    assert.deepEqual(validateFieldKinds(manifest), [], manifest.type);
  }
});

test('F1: plain text has a form control; a list, a table and inline content have none', () => {
  const code = BUILTIN_EDITOR_MANIFESTS.find(({ type }) => type === 'content.code').fields[0];
  assert.deepEqual(parseFieldSubmission(code, 'a\r\nb\rc'), { value: 'a\nb\nc' }, 'a form sends CRLF; the code keeps LF');
  assert.deepEqual(parseFieldSubmission(code, ''), { unset: true });
  assert.equal(parseFieldSubmission(stepsEditor.fields[0], 'a\nb').error.code, 'field_text_line_break', 'Enter moves on in a heading: no line in it');
  assert.equal(parseFieldSubmission(stepsEditor.fields[1], '[]').error.code, 'field_submission_unsupported');
  const area = renderFieldFallback({ ...code, value: 'let a = "<b>";' }, { instance: 'c1', messages: {} });
  assert.match(area, /<textarea class="sf-editor-field-control" dir="auto" spellcheck="false" maxlength="200000" id="sf-field-c1-code" name="c1\.data\.code">let a = &quot;&lt;b&gt;&quot;;<\/textarea>/u);
  assert.match(renderFieldFallback({ ...stepsEditor.fields[0], value: 'Start' }, { instance: 's1' }), /<input class="sf-editor-field-control" type="text" dir="auto" maxlength="200" id="sf-field-s1-heading" name="s1\.data\.heading" value="Start">/u);
  assert.equal(renderFieldFallback(stepsEditor.fields[1], { instance: 's1' }), '');
});

// ------------------------------------------------------------------ F4 values

test('F4: a Document that breaks a declared field is refused with a named reason', () => {
  const good = doc(steps({ heading: 'Three steps', items: [{ id: 'a', title: 'One', text: 'x' }, { title: 'Two' }] }));
  assert.deepEqual(validate(good, registry, options), { valid: true, diagnostics: [] });
  const cases = [
    [{ items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }] }, 'field_list_count', '/root/data/items'],
    [{ items: [{ id: 'a', title: 'a' }, { id: 'a', title: 'b' }] }, 'field_list_item_id_duplicate', '/root/data/items/1/id'],
    [{ items: [{ id: 'bad id', title: 'a' }] }, 'field_list_item_id_invalid', '/root/data/items/0/id'],
    [{ items: [{ title: '' }] }, 'field_required', '/root/data/items/0/title'],
    [{ heading: 'one\ntwo', items: [{ title: 'a' }] }, 'field_text_line_break', '/root/data/heading'],
  ];
  for (const [data, code, pointer] of cases) {
    const result = validate(doc(steps(data)), registry, options);
    assert.equal(result.valid, false, code);
    assert.deepEqual(result.diagnostics.map((entry) => [entry.code, entry.pointer]), [[code, pointer]], code);
  }
  // Without the host's editor manifests only the schema speaks.
  assert.equal(validate(doc(steps({ items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }] })), registry).valid, true);
});

test('F4: where the schema refused a value its reason stands alone; built-in Documents keep validating as before', () => {
  const noRows = validate(page({ id: 't', type: 'content.table', data: { rows: [] } }));
  assert.equal(noRows.valid, false);
  assert.equal(noRows.diagnostics.some(({ code }) => code.startsWith('field_')), false, 'no second reason for one fault');
  const wide = validate(page({ id: 't', type: 'content.table', data: { rows: [Array.from({ length: 51 }, () => text('x'))] } }));
  assert.equal(wide.diagnostics.some(({ code }) => code.startsWith('field_')), false);
  const nested = page(
    { id: 'l', type: 'content.list', slots: { items: [{ id: 'i', type: 'content.list-item', data: { content: text('a') }, slots: { default: [{ id: 'l2', type: 'content.list', slots: { items: [{ id: 'i2', type: 'content.list-item', data: { content: [] } }] } }] } }] } },
    { id: 'c', type: 'content.code', data: { code: 'a\n\tb\r\n' }, props: { lang: 'js' } },
    { id: 'm', type: 'content.math', data: { source: '' } },
    { id: 't', type: 'content.table', data: { rows: [[text('a'), text('b')], [text('c')]] } },
  );
  assert.deepEqual(validate(nested), { valid: true, diagnostics: [] }, 'nested lists, code with tabs and CR, an empty formula and a ragged table stay valid');
});

test('F4: the check never throws, whatever a field holds', () => {
  const hostile = [null, 0, 1.5, true, 'x', [], {}, [null], [[null]], [[{}]], [{ id: 1 }], { length: 3 }, '\u0000', [[[]]]];
  const fields = [...stepsEditor.fields, ...BUILTIN_EDITOR_MANIFESTS.flatMap((manifest) => manifest.fields.filter((field) => inPlaceKind(field)))];
  for (const field of fields) for (const value of hostile) assert.ok(Array.isArray(checkFieldValue(field, value, '$')), `${field.key} ${JSON.stringify(value)}`);
  for (const value of hostile) {
    for (const node of [steps({ items: value, heading: value }), { id: 't', type: 'content.table', data: { rows: value, caption: value } }, { id: 'c', type: 'content.code', data: { code: value } }]) {
      const result = validate(node.type === 'acme.steps' ? doc(node) : page(node), registry, options);
      assert.equal(typeof result.valid, 'boolean', JSON.stringify(value));
      // Only a string is code; nothing else here is a list or a table.
      if (!(node.type === 'content.code' && typeof value === 'string')) assert.equal(result.valid, false, `${node.type} ${JSON.stringify(value)}`);
    }
  }
});

// ------------------------------------------------------------------- F2 places

test('F2: places declare role, accepts, exclude and depth, each checked', () => {
  assert.deepEqual(validatePlaces(cardType), []);
  assert.deepEqual(validateTypeManifest(cardType, registry).diagnostics.map(({ code }) => code), []);
  const broken = (slots) => codes(validatePlaces({ ...cardType, slots }));
  assert.deepEqual(broken({ a: { min: 0, max: 1, role: 'aside' } }), ['slot_role_invalid']);
  assert.deepEqual(broken({ a: { min: 0, max: 1, role: 'body' }, b: { min: 0, max: 1, role: 'body' } }), ['slot_role_duplicate']);
  assert.deepEqual(broken({ a: { min: 0, max: 2, accepts: 'none' } }), ['slot_accepts_conflict']);
  assert.deepEqual(broken({ a: { min: 0, max: 2, accepts: 'any', types: ['content.paragraph'] } }), ['slot_accepts_conflict']);
  assert.deepEqual(broken({ a: { min: 0, max: 2, accepts: 'some' } }), ['slot_accepts_invalid']);
  assert.deepEqual(broken({ a: { min: 0, max: 2, exclude: [] } }), ['slot_exclude_invalid']);
  assert.deepEqual(broken({ a: { min: 0, max: 2, types: ['content.quote'], exclude: ['content.quote'] } }), ['slot_exclude_invalid']);
  assert.deepEqual(broken({ a: { min: 0, max: 2, depth: 0 } }), ['slot_depth_invalid']);
  assert.deepEqual(codes(validatePlaces({ ...cardType, mode: 'leaf', slots: { a: { min: 0, max: 0, accepts: 'none' } } })), ['slot_on_leaf']);
  assert.deepEqual(slotPlaces(cardType).map(({ name, role, accepts, exclude, depth }) => [name, role, accepts, exclude, depth]), [
    ['body', 'body', undefined, undefined, 1], ['footer', undefined, undefined, ['content.quote'], undefined], ['none', undefined, 'none', undefined, undefined],
  ]);
});

test('F2: a place refuses what it excludes, holds nothing when it accepts none, and keeps its depth', () => {
  const paragraph = (id) => ({ id, type: 'content.paragraph', data: { content: text(id) } });
  const card = (id, slots) => ({ id, type: 'acme.card', slots });
  assert.deepEqual(validate(doc(card('k', { body: [paragraph('p')], footer: [paragraph('q')] })), registry), { valid: true, diagnostics: [] });
  const quote = validate(doc(card('k', { footer: [{ id: 'q', type: 'content.quote', slots: { default: [paragraph('p')] } }] })), registry);
  assert.deepEqual(quote.diagnostics.map(({ code, pointer }) => [code, pointer]), [['slot_child_type_excluded', '/root/slots/footer/0']]);
  const none = validate(doc(card('k', { none: [paragraph('p')] })), registry);
  assert.ok(codes(none).includes('slot_accepts_none'));
  const inner = validate(doc(card('k', { body: [card('k2', { body: [paragraph('p')] })] })), registry);
  assert.deepEqual(inner.diagnostics.map(({ code, pointer }) => [code, pointer]), [['slot_depth_exceeded', '/root/slots/body/0']], 'depth 1: no card in a card');
  // Through another block too: a card in a details box in a card.
  const through = validate(doc(card('k', { body: [{ id: 'd', type: 'content.details', data: { summary: text('s') }, slots: { default: [card('k2', {})] } }] })), registry);
  assert.deepEqual(codes(through), ['slot_depth_exceeded']);
  // The footer declares no depth: a card in a card's footer is not refused by depth.
  assert.equal(validate(doc(card('k', { footer: [card('k2', {})] })), registry).valid, true);
  assert.equal(slotAccepts(registry, cardType, 'footer', 'content.quote'), false);
  assert.equal(slotAccepts(registry, cardType, 'footer', 'content.paragraph'), true);
  assert.equal(slotAccepts(registry, cardType, 'none', 'content.paragraph'), false);
});

// -------------------------------------------------------------------- F3 marks

const builtinPage = () => page(
  { id: 'tb', type: 'content.table', data: { caption: text('Plans'), rows: [[text('Plan'), text('Price')], [[{ type: 'text', value: 'Pro', marks: ['strong'] }], text('10 & more')]] }, props: { header: 'both' } },
  { id: 'cd', type: 'content.code', data: { code: 'if (a < b) {\n  return "x";\n}' }, props: { lang: 'js', title: 'main.js' } },
  { id: 'mt', type: 'content.math', data: { source: 'E = mc^2' } },
  { id: 'ls', type: 'content.list', props: { ordered: true }, slots: { items: [
    { id: 'li1', type: 'content.list-item', data: { content: text('One') } },
    { id: 'li2', type: 'content.list-item', data: { content: text('Two') }, slots: { default: [{ id: 'p2', type: 'content.paragraph', data: { content: text('more') } }] } },
  ] } },
  { id: 'tabs', type: 'content.tabs', slots: { tabs: [
    { id: 'tab1', type: 'content.tab', data: { label: 'A' }, slots: { default: [{ id: 'pa', type: 'content.paragraph', data: { content: text('a') } }] } },
    { id: 'tab2', type: 'content.tab', data: { label: 'B' }, slots: { default: [] } },
  ] } },
);
const layoutPage = () => doc({ id: 'pg', type: 'layout.page', slots: { default: [{ id: 'cols', type: 'layout.columns', props: { columns: 2 }, slots: { columns: [
  { id: 'c1', type: 'content.paragraph', data: { content: text('left') } }, { id: 'c2', type: 'content.paragraph', data: { content: text('right') } },
] } }] } }, 'ui-layout');
const mathRegistry = () => extendRegistry([], { 'content.math': ({ node }) => `<div class="math" data-sf-composition-id="${escape(node.id)}"><svg aria-label="${escape(node.data.source)}"></svg></div>` });
const MARK = /data-sf-composition-(?:field|item|table|slot)=/u;

test('F3: a published page carries no mark; drawn for editing, the built-in blocks mark their fields and places', async () => {
  const published = await render(builtinPage(), { registry: mathRegistry() });
  assert.doesNotMatch(published.html, MARK);
  assert.deepEqual(published.diagnostics, []);
  assert.equal((await render(builtinPage(), { registry: mathRegistry(), options: { editing: false } })).html, published.html, 'editing false is the published page');
  const { html, diagnostics } = await render(builtinPage(), { registry: mathRegistry(), options: { editing: true } });
  assert.deepEqual(diagnostics, []);
  assert.match(html, /<table class="table" data-sf-composition-table="rows"><caption data-sf-composition-field="caption">Plans<\/caption>/u);
  assert.match(html, /<code class="language-js" data-lang="js" data-sf-composition-field="code">if \(a &lt; b\)/u);
  assert.match(html, /<div class="math" data-sf-composition-field="source" data-sf-composition-id="mt">/u, 'a drawn formula is marked on its block');
  assert.match(html, /<ol data-sf-composition-id="ls" data-sf-composition-slot="items">/u);
  assert.match(html, /<li data-sf-composition-id="li2"><span data-sf-composition-field="content">Two<\/span><div data-sf-composition-slot="default"><p data-sf-composition-id="p2" data-sf-composition-field="content">more<\/p><\/div><\/li>/u);
  assert.match(html, /<div class="sf-tabs-main-container" data-sf-composition-slot="tabs">/u);
  assert.match(html, /<div class="sf-tabs-main-tab selected" data-sf-composition-id="tab1" data-sf-composition-slot="default">/u);
  const layout = await render(layoutPage(), { options: { editing: true } });
  assert.match(layout.html, /data-sf-composition-id="cols" data-composition-columns="2" data-sf-composition-slot="columns"/u);
  // An empty caption is drawn for editing, so it can be typed in place.
  const bare = await render(page({ id: 't', type: 'content.table', data: { rows: [[text('a')]] } }), { options: { editing: true } });
  assert.match(bare.html, /<caption data-sf-composition-field="caption"><\/caption>/u);
  await assert.rejects(() => render(builtinPage(), { options: { editing: 'yes' } }), /composition_editing_invalid:yes/u);
});

test('F3/F4: the marks of every converted block read clean against the Document', async () => {
  for (const [document, reg] of [[builtinPage(), mathRegistry()], [layoutPage(), undefined]]) {
    const { html } = await render(document, { registry: reg, options: { editing: true } });
    assert.deepEqual(Composition.checkMarks(html, document, reg), { valid: true, diagnostics: [], warnings: [] });
  }
  const product = doc(steps({ heading: 'Start', items: [{ id: 'a', title: 'Confirm', text: 'by the <link>' }, { title: 'Pay' }] }));
  const { html } = await render(product, { registry, options: { editing: true, editorManifests: [stepsEditor] } });
  assert.match(html, /<li data-sf-composition-item="items\.0"><b data-sf-composition-field="items\.0\.title">Confirm<\/b> <span data-sf-composition-field="items\.0\.text">by the &lt;link&gt;<\/span><\/li>/u);
  assert.deepEqual(Composition.checkMarks(html, product, registry, options), { valid: true, diagnostics: [], warnings: [] });
});

test('F4: checkMarks names what a renderer got wrong', async () => {
  const product = doc(steps({ heading: 'Start', items: [{ title: 'Confirm' }, { title: 'Pay' }] }));
  const check = async (draw) => {
    const reg = extendRegistry([stepsType], { 'acme.steps': draw });
    const { html } = await render(product, { registry: reg, options: { editing: true, editorManifests: [stepsEditor] } });
    return Composition.checkMarks(html, product, reg, options);
  };
  const shout = await check((args) => drawSteps(args).replace('>Start<', '>START<'));
  assert.deepEqual(codes(shout), ['field_transformed']);
  const unknown = await check((args) => drawSteps(args).replace('<ol>', '<ol data-sf-composition-field="subtitle">'));
  assert.deepEqual(codes(unknown), ['mark_undeclared']);
  const twice = await check((args) => drawSteps(args).replace('<ol>', '<ol data-sf-composition-item="items.0">'));
  assert.deepEqual(codes(twice), ['mark_duplicate']);
  const outside = await check(({ node, marks }) => `<section data-sf-composition-id="${node.id}"><h3${marks.field('heading')}>Start</h3><ol>${node.data.items.map((item, index) => `<li${marks.item(`items.${index}`)}></li><b${marks.field(`items.${index}.title`)}>${item.title}</b>`).join('')}</ol></section>`);
  assert.deepEqual(codes(outside), ['mark_outside_item']);
  const noItems = await check(({ node, marks }) => `<section data-sf-composition-id="${node.id}"><h3${marks.field('heading')}>Start</h3></section>`);
  assert.deepEqual([noItems.valid, noItems.warnings.map(({ code }) => code)], [true, ['field_unmarked']], 'an unmarked list is edited in the panel');
  // A card that marks one place but not the others.
  const card = doc({ id: 'k', type: 'acme.card', slots: { body: [] } });
  const partial = extendRegistry([cardType], { 'acme.card': ({ node, slots, marks }) => `<article data-sf-composition-id="${node.id}"><div${marks.slot('body')}>${slots.body || ''}</div></article>` });
  const drawn = await render(card, { registry: partial, options: { editing: true } });
  assert.deepEqual(Composition.checkMarks(drawn.html, card, partial).diagnostics.map(({ code, message }) => `${code} ${message.split(' ').slice(0, 3).join(' ')}`), ['slot_unmarked The place footer', 'slot_unmarked The place none']);
  // A table drawn with a row dropped.
  const table = page({ id: 't', type: 'content.table', data: { rows: [[text('a')], [text('b')]] } });
  const dropped = Composition.checkMarks('<div data-sf-composition-id="t"><table data-sf-composition-table="rows"><caption data-sf-composition-field="caption"></caption><tr><th>a</th></tr></table></div>', table);
  assert.deepEqual(codes(dropped), ['field_transformed']);
});

// ------------------------------------------------ F5 (core.runtime 1.84.0)
// Owner decisions of 2026-12-11 (study S3, block panel): the frame's gear
// opens 3 to 5 main fields (quick), and blocks convert into each other both
// ways, with the losses stated (converts_to). E6: the paragraph and the
// heading declare their text in place, and Enter splits them.

const registryTypes = () => createRegistry().types;
const editorOf = (type) => JSON.parse(JSON.stringify(BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === type)));
const checkEditor = (manifest) => validateEditorManifest(manifest, registryTypes().get(manifest.type), { types: registryTypes() });
// A value per column (each, core.runtime 1.88.0) is edited with the table, not in the gear.
const gear = (manifest) => manifest.fields.filter((field) => !inPlaceKind(field) && field.visibility !== 'hidden' && field.each === undefined);

test('F5: every shipped block marks its quick fields, 3 to 5, or all when it has fewer than 3', () => {
  for (const manifest of BUILTIN_EDITOR_MANIFESTS) {
    const quick = manifest.fields.filter((field) => field.quick === true);
    assert.ok(quick.length <= Composition.QUICK_MAX, manifest.type);
    assert.equal(quick.length, Math.min(gear(manifest).length, Math.max(Composition.QUICK_MIN, quick.length)), `${manifest.type}: ${quick.map(({ key }) => key)}`);
    assert.ok(quick.every((field) => !inPlaceKind(field)), `${manifest.type}: a field typed in place is not quick`);
  }
  assert.deepEqual(editorOf('content.heading').fields.filter(({ quick }) => quick).map(({ key }) => key), ['level', 'align', 'hidden']);
  assert.deepEqual(editorOf('layout.section').fields.filter(({ quick }) => quick).map(({ key }) => key), ['background', 'padding_y', 'width']);
});

test('F5: the quick rules, each with its reason; too few quick fields is a warning', () => {
  const button = editorOf('element.button');
  assert.deepEqual(checkEditor(button), { valid: true, diagnostics: [], warnings: [] });
  const many = editorOf('element.button');
  // Every panel field: the label is typed in place since core.runtime 1.97.0, never quick.
  for (const field of many.fields) if (!inPlaceKind(field)) field.quick = true;
  assert.deepEqual(codes(checkEditor(many)), ['field_quick_too_many']);
  const table = editorOf('content.table');
  table.fields.find(({ key }) => key === 'align').quick = true;
  assert.deepEqual(codes(checkEditor(table)), ['field_quick_each']);
  const wrong = editorOf('element.button');
  wrong.fields.find((field) => !inPlaceKind(field)).quick = 'yes';
  assert.deepEqual(codes(checkEditor(wrong)), ['field_quick_invalid']);
  const typed = editorOf('content.paragraph');
  typed.fields.find(({ key }) => key === 'content').quick = true;
  assert.deepEqual(codes(checkEditor(typed)), ['field_quick_in_place']);
  const few = editorOf('element.button');
  for (const field of few.fields) delete field.quick;
  few.fields.find((field) => !inPlaceKind(field)).quick = true;
  const warned = checkEditor(few);
  assert.deepEqual([warned.valid, warned.warnings.map(({ code }) => code)], [true, ['field_quick_few']]);
  // A hidden field is skipped by the gear: it does not count.
  const hidden = editorOf('element.button');
  for (const field of hidden.fields.filter(({ quick }) => quick).slice(0, 2)) field.visibility = 'hidden';
  assert.deepEqual(checkEditor(hidden).warnings.map(({ code }) => code), ['field_quick_few']);
  // Fewer than 3 fields for the gear: no warning, whatever is marked.
  assert.deepEqual(checkEditor(editorOf('content.table')).warnings, []);
  // The schema keeps quick a boolean.
  assert.equal(validateFieldKinds(button).length, 0);
});

test('F5: the paragraph, heading, quote, list, alert and code convert into each other both ways, losses stated', () => {
  const six = ['content.paragraph', 'content.heading', 'content.quote', 'content.list', 'content.alert', 'content.code'];
  const pairs = new Set();
  for (const type of six) {
    const manifest = editorOf(type);
    assert.deepEqual(checkEditor(manifest), { valid: true, diagnostics: [], warnings: [] }, type);
    for (const entry of manifest.converts_to) {
      assert.ok(six.includes(entry.type), `${type} -> ${entry.type}`);
      pairs.add(`${type}>${entry.type}`);
    }
  }
  // Both ways where a block's content fits: a list holds items, so it does not turn into a quote or an alert, nor those into it.
  const oneWay = [...pairs].filter((pair) => !pairs.has(pair.split('>').reverse().join('>')));
  assert.deepEqual(oneWay.sort(), []);
  assert.equal(pairs.size, 26);
  const entry = (from, to) => editorOf(from).converts_to.find(({ type }) => type === to);
  assert.deepEqual(entry('content.paragraph', 'content.heading'), { type: 'content.heading', map: { content: 'content', align: 'align', hidden: 'hidden' }, losses: [], content_lost: false });
  assert.deepEqual(entry('content.heading', 'content.paragraph'), { type: 'content.paragraph', map: { content: 'content', align: 'align', hidden: 'hidden' }, losses: ['level'], content_lost: false });
  assert.deepEqual(entry('content.paragraph', 'content.code'), { type: 'content.code', map: { content: 'code' }, losses: ['formatting', 'align', 'hidden'], content_lost: true });
  assert.deepEqual(entry('content.list', 'content.paragraph'), { type: 'content.paragraph', map: { 'slot:items': 'content' }, losses: ['children', 'ordered', 'start'], content_lost: true });
  assert.deepEqual(entry('content.quote', 'content.alert'), { type: 'content.alert', map: { 'slot:default': 'slot:default' }, losses: [], content_lost: false });
  assert.deepEqual(entry('content.alert', 'content.quote').content_lost, true, 'the alert title is content');
  assert.deepEqual(entry('content.code', 'content.list'), { type: 'content.list', map: { code: 'slot:items' }, losses: ['lang', 'title', 'numbers'], content_lost: false });
});

test('F5: the conversion rules, each with its reason', () => {
  const withEntry = (change, type = 'content.paragraph') => {
    const manifest = editorOf(type);
    manifest.converts_to = [change(JSON.parse(JSON.stringify(manifest.converts_to[0])))];
    return codes(checkEditor(manifest));
  };
  assert.deepEqual(withEntry((entry) => ({ ...entry, type: 'content.nothing' })), ['conversion_target_unknown']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, type: 'content.paragraph' })), ['conversion_invalid']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, extra: 1 })), ['conversion_invalid']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, content_lost: 'no' })), ['conversion_invalid']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, map: { ...entry.map, colour: 'align' } })), ['conversion_field_duplicate', 'conversion_field_unknown']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, map: { ...entry.map, hidden: 'shade' } })), ['conversion_field_unknown']);
  // An unmapped field that is not listed as lost.
  assert.deepEqual(withEntry((entry) => { delete entry.map.align; return entry; }), ['conversion_loss_unlisted']);
  assert.deepEqual(withEntry((entry) => { delete entry.map.align; entry.losses = ['align']; return entry; }), []);
  assert.deepEqual(withEntry((entry) => ({ ...entry, losses: ['colour'] })), ['conversion_loss_unknown']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, losses: ['align'] })), ['conversion_loss_unknown'], 'a mapped field is not lost');
  // Nothing goes into the heading's text: it requires one.
  assert.deepEqual(withEntry((entry) => { delete entry.map.content; entry.losses = ['content']; entry.content_lost = true; return entry; }), ['conversion_target_required']);
  // Text lost without the flag, and the flag without a loss of content.
  assert.deepEqual(withEntry((entry) => { delete entry.map.content; entry.losses = ['content']; return entry; }), ['conversion_content_lost_missing', 'conversion_target_required']);
  assert.deepEqual(withEntry((entry) => ({ ...entry, content_lost: true })), ['conversion_content_lost_unneeded']);
  // Inline content into plain text drops its formatting, which is stated.
  const toCode = (change) => withEntry((entry) => change({ ...entry, ...JSON.parse(JSON.stringify(editorOf('content.paragraph').converts_to.find(({ type }) => type === 'content.code'))) }));
  assert.deepEqual(toCode((entry) => ({ ...entry, losses: ['align', 'hidden'] })), ['conversion_loss_unlisted']);
  assert.deepEqual(toCode((entry) => ({ ...entry, losses: ['formatting', 'align', 'hidden'], content_lost: false })), ['conversion_content_lost_missing']);
  // A setting into text, and a place into a place that takes other blocks.
  assert.deepEqual(withEntry((entry) => ({ ...entry, map: { ...entry.map, align: 'content', content: 'align' } })), ['conversion_field_mismatch']);
  assert.deepEqual(withEntry(() => ({ type: 'content.quote', map: { 'slot:items': 'slot:default' }, losses: ['ordered', 'start'], content_lost: false }), 'content.list'), ['conversion_content_lost_missing', 'conversion_loss_unlisted']);
  // Named twice.
  const twice = editorOf('content.paragraph');
  twice.converts_to.push(twice.converts_to[0]);
  assert.deepEqual(codes(checkEditor(twice)), ['conversion_target_duplicate']);
  // Without the registered types the targets are not looked up; the shape is still checked.
  const alone = editorOf('content.paragraph');
  alone.converts_to[0].type = 'content.nothing';
  assert.deepEqual(validateEditorManifest(alone, registryTypes().get('content.paragraph')).diagnostics, []);
  alone.converts_to = {};
  assert.deepEqual(codes(validateEditorManifest(alone, registryTypes().get('content.paragraph'))), ['conversion_invalid']);
});

test('F5 (E6): the paragraph and the heading declare their text in place; Enter splits; drawn for editing it is marked', async () => {
  for (const type of ['content.paragraph', 'content.heading']) {
    const field = editorOf(type).fields.find(({ key }) => key === 'content');
    assert.deepEqual([field.plane, field.target, inPlaceKind(field), field.constraints], ['data', 'content', 'text-run', { inline: 'rich', enter: 'split' }], type);
    assert.deepEqual(emptyFieldValue(field), [], `${type}: a new block starts with an empty text`);
  }
  const document = page({ id: 'h', type: 'content.heading', data: { level: 2, content: text('Title') } }, { id: 'p', type: 'content.paragraph', data: { content: [{ type: 'text', value: 'Bold', marks: ['strong'] }, { type: 'text', value: ' text' }] } });
  const published = await render(document);
  assert.equal(published.html.includes('data-sf-composition-field'), false);
  const editing = await render(document, { options: { editing: true } });
  assert.match(editing.html, /<h2 data-sf-composition-id="h" data-sf-composition-field="content">Title<\/h2>/u);
  assert.match(editing.html, /<p data-sf-composition-id="p" data-sf-composition-field="content"><strong>Bold<\/strong> text<\/p>/u);
  assert.deepEqual(Composition.checkMarks(editing.html, document), { valid: true, diagnostics: [], warnings: [] });
  assert.deepEqual(codes(Composition.checkMarks(editing.html.replace('>Title<', '>TITLE<'), document)), ['field_transformed']);
});

test('F5: a site block\'s gear opens its first exposed parameters, at most five', () => {
  const definition = {
    type: 'site.hero',
    version: '1.0.0',
    profiles: ['ui-layout'],
    catalogue: { group: 'marketing' },
    root: { id: 'box', type: 'layout.section', slots: { default: [{ id: 'title', type: 'content.heading', data: { level: 2, content: text('Hi') } }] } },
    exposed: ['background', 'width', 'padding_y', 'padding_x', 'align', 'columns'].map((key) => ({ key, path: 'box', target: `props.${key}` })),
  };
  const { manifest, diagnostics } = defineComposedType(definition);
  assert.deepEqual(diagnostics, []);
  const form = Composition.composedEditorFields(manifest, undefined, { registry: extendRegistry([manifest]) });
  assert.deepEqual(form.fields.filter(({ quick }) => quick === true).map(({ key }) => key), ['background', 'width', 'padding_y', 'padding_x', 'align']);
  assert.equal(form.fields.length, 6);
  assert.equal(form.valid, true, JSON.stringify(form.diagnostics));
});
