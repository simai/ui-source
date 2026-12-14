import './support/russian-language-file.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BUILTIN_EDITOR_MANIFESTS,
  BUILTIN_TYPE_MANIFESTS,
  Composition,
  catalogueEntry,
  checkMarks,
  render,
  validateTypeManifest,
} from '../src/core/js/composition/index.mjs';
import { ITEM_ACTIONS, ITEM_AXES, MARK_ATTRIBUTES, slotItems, typeRun } from '../src/core/js/composition/block-standard.mjs';

// In-place actions (core.runtime 1.96.0, type manifest 1.8.0; owner decision
// of 2026-12-12, option A of the in-place actions study): a place declares its
// repeated parts (items), a block type that repeats side by side declares its
// run, each part is addressable on the canvas, and the titles are typed in
// place. A Document without the new keys draws as before.

const type = (name) => BUILTIN_TYPE_MANIFESTS.find((entry) => entry.type === name);
const text = (value) => ({ type: 'text', value });
const page = (...blocks) => ({
  schema: 'simai.composition.document',
  schema_version: 1,
  id: 'page',
  profile: 'structured-content',
  root: { id: 'root', type: 'content.document', slots: { default: blocks } },
});
// A button stands in a layout (ui-layout), not in structured content.
const layout = (...blocks) => ({ ...page(), profile: 'ui-layout', root: { id: 'pg', type: 'layout.page', slots: { default: blocks } } });
const button = { id: 'bt', type: 'element.button', data: { text: 'Buy' } };
const tabs = { id: 'tb', type: 'content.tabs', slots: { tabs: [
  { id: 'tab1', type: 'content.tab', data: { label: 'Mac' }, slots: { default: [{ id: 'p1', type: 'content.paragraph', data: { content: [text('One.')] } }] } },
  { id: 'tab2', type: 'content.tab', data: { label: 'Windows' }, slots: { default: [] } },
] } };
const steps = { id: 'st', type: 'content.steps', props: { current: 2 }, slots: { steps: [
  { id: 's1', type: 'content.step', props: { kind: 'done' }, data: { title: [text('Order')] } },
  { id: 's2', type: 'content.step', data: { title: [text('Pay')] } },
  { id: 's3', type: 'content.step', props: { kind: 'default' } },
] } };
const details = [
  { id: 'd1', type: 'content.details', data: { summary: [text('Why?')] }, slots: { default: [{ id: 'dp', type: 'content.paragraph', data: { content: [text('Because.')] } }] } },
  { id: 'd2', type: 'content.details', data: { summary: [text('How?')] } },
];
const extras = [
  { id: 'al', type: 'content.alert', slots: { default: [] } },
  { id: 'cd', type: 'content.card', slots: { default: [] } },
];

test('the built-in places and runs declare their parts', () => {
  assert.deepEqual(ITEM_AXES, ['inline', 'block', 'grid']);
  assert.deepEqual(ITEM_ACTIONS, ['insert', 'move', 'duplicate', 'rename', 'kind', 'remove']);
  assert.equal(MARK_ATTRIBUTES.handle, 'data-sf-composition-handle');
  assert.equal(MARK_ATTRIBUTES.placeholder, 'data-sf-composition-placeholder');
  assert.deepEqual(slotItems(type('content.tabs'), 'tabs'), { axis: 'inline', actions: ['insert', 'move', 'duplicate', 'rename', 'remove'], title_field: 'label', label_key: 'sf.composition.content_tabs.item', min: 1, max: 20 });
  assert.deepEqual(slotItems(type('content.steps'), 'steps'), { axis: 'block', actions: ITEM_ACTIONS, title_field: 'title', kind_field: 'kind', label_key: 'sf.composition.content_steps.item', min: 1, max: 100 });
  assert.deepEqual(slotItems(type('content.list'), 'items'), { axis: 'block', actions: ['insert', 'move', 'duplicate', 'remove'], label_key: 'sf.composition.content_list.item', min: 1, max: 500 });
  assert.deepEqual(slotItems(type('layout.columns'), 'columns'), { axis: 'inline', actions: ['insert', 'move', 'duplicate', 'remove'], label_key: 'sf.composition.layout_columns.item', min: 1, max: 12 });
  assert.equal(slotItems(type('content.tab'), 'default'), null, 'a place of free blocks has no items');
  assert.deepEqual(typeRun(type('content.details')), { axis: 'block', actions: ['insert', 'move', 'duplicate', 'rename', 'remove'], title_field: 'summary', label_key: 'sf.composition.content_details.item', min: 0, max: 500 });
  assert.equal(typeRun(type('content.card')).axis, 'grid');
  assert.equal(typeRun(type('content.paragraph')), null);
  // The run's limits are the place's it stands in.
  assert.deepEqual([typeRun(type('content.details'), type('content.tab'), 'default').min, typeRun(type('content.details'), type('content.tab'), 'default').max], [0, 100]);
  assert.equal(Composition.slotItems, slotItems);
  assert.equal(Composition.typeRun, typeRun);
  for (const manifest of BUILTIN_TYPE_MANIFESTS) assert.deepEqual(validateTypeManifest(manifest).diagnostics, [], manifest.type);
});

test('a malformed items or run declaration is refused, each with its reason', () => {
  const codes = (manifest) => validateTypeManifest(manifest).diagnostics.map(({ code }) => code);
  const tabsType = structuredClone(type('content.tabs'));
  const withItems = (items) => ({ ...tabsType, slots: { tabs: { ...tabsType.slots.tabs, items } } });
  assert.deepEqual(codes(withItems({ axis: 'diagonal' })), ['slot_items_invalid']);
  assert.deepEqual(codes(withItems({ axis: 'inline', actions: ['rename'] })), ['slot_items_invalid'], 'rename names its field');
  assert.deepEqual(codes(withItems({ axis: 'inline', actions: ['kind'], title_field: 'label' })), ['slot_items_invalid'], 'kind names its field');
  assert.deepEqual(codes(withItems({ axis: 'inline', actions: ['jump'] })), ['slot_items_invalid']);
  assert.deepEqual(codes({ ...structuredClone(type('content.details')), run: { axis: 'sideways' } }), ['type_run_invalid']);
  // The name field is a text typed in place on each part; the kind a choice.
  const fieldCodes = (manifest) => validateTypeManifest(manifest, undefined, { editorManifests: BUILTIN_EDITOR_MANIFESTS }).diagnostics.map(({ code }) => code);
  assert.deepEqual(fieldCodes(withItems({ axis: 'inline', title_field: 'nothing' })), ['slot_items_title_unknown']);
  const stepsType = structuredClone(type('content.steps'));
  assert.deepEqual(fieldCodes({ ...stepsType, slots: { steps: { ...stepsType.slots.steps, items: { axis: 'block', title_field: 'title', kind_field: 'title' } } } }), ['slot_items_kind_unknown']);
});

test('drawn for editing, every part is addressable and every title typed in place', async () => {
  const { html, diagnostics } = await render(page(tabs, steps, ...details, ...extras), { options: { editing: true } });
  assert.deepEqual(diagnostics, []);
  // A tab's button names its tab (the handle) and carries its name, typed in place.
  assert.match(html, /<button type="button"[^>]*data-sf-composition-handle="tab1"[^>]*>.*?<span class="sf-button-text-container" data-sf-composition-field="label">Mac<\/span>/su);
  assert.match(html, /data-sf-composition-id="tab1" data-sf-composition-slot="default"/u);
  // Each step: its kind, its title in place, its own blocks a place.
  assert.match(html, /<ol class="sf-procedure" data-sf-composition-id="st" data-sf-composition-slot="steps">/u);
  assert.match(html, /<li class="sf-procedure-step sf-procedure-step--complete" data-sf-composition-id="s1"><div class="sf-procedure-title" data-sf-composition-field="title">Order<\/div><div class="sf-procedure-content" data-sf-composition-slot="default"><\/div><\/li>/u);
  assert.match(html, /<li class="sf-procedure-step sf-procedure-step--current" data-sf-composition-id="s2" aria-current="step">/u);
  assert.match(html, /<li class="sf-procedure-step" data-sf-composition-id="s3"><div class="sf-procedure-title" data-sf-composition-field="title"><\/div>/u, 'an empty title is drawn to be typed in');
  // Details: the question in place, the answer a place.
  assert.match(html, /<summary[^>]*data-sf-composition-field="summary"[^>]*>.*?Why\?/su);
  assert.match(html, /data-sf-composition-id="d2"/u);
  // A note's title and a card's head, drawn empty to be typed in.
  assert.match(html, /data-sf-composition-id="al"[^>]*>.*?data-sf-composition-field="title"><\/[a-z0-9]+>/su);
  assert.match(html, /data-sf-composition-id="cd"[^>]*>.*?data-sf-composition-field="title"><\/h3>/su);
  assert.deepEqual(checkMarks(html, page(tabs, steps, ...details, ...extras)), { valid: true, diagnostics: [], warnings: [] });
  // A button's label, through sf-button's text slot.
  const laid = await render(layout(button), { options: { editing: true } });
  assert.deepEqual(laid.diagnostics, []);
  assert.match(laid.html, /data-sf-composition-id="bt"><sf-button text="Buy"><span slot="text" data-sf-composition-field="text">Buy<\/span><\/sf-button>/u);
  assert.deepEqual(checkMarks(laid.html, layout(button)), { valid: true, diagnostics: [], warnings: [] });
  // A new button (the catalogue inserts it with no data) shows the page's
  // word in its slot, marked as a placeholder, so it keeps its size on the
  // canvas (desk return B1: an empty slot drew a 48x16 button).
  const bare = { id: 'bt', type: 'element.button' };
  const fresh = await render(layout(bare), { options: { editing: true } });
  assert.deepEqual(fresh.diagnostics, []);
  assert.match(fresh.html, /<span slot="text" data-sf-composition-field="text" data-sf-composition-placeholder="Button">Button<\/span><\/sf-button>/u);
  assert.deepEqual(checkMarks(fresh.html, layout(bare)), { valid: true, diagnostics: [], warnings: [] });
  const over = laid.html.replace('data-sf-composition-field="text">', 'data-sf-composition-field="text" data-sf-composition-placeholder="Button">');
  assert.deepEqual(checkMarks(over, layout(button)).diagnostics.map(({ code }) => code), ['field_transformed'], 'a placeholder over a value');
  assert.doesNotMatch((await render(layout(bare))).html, /data-sf-composition-placeholder|slot="text"/u, 'the published page prints the attribute alone');
});

test('checkMarks names a handle that names no part and a title left unmarked', async () => {
  const document = page(tabs, steps);
  const { html } = await render(document, { options: { editing: true } });
  const stray = html.replace('data-sf-composition-handle="tab2"', 'data-sf-composition-handle="nobody"');
  assert.ok(checkMarks(stray, document).diagnostics.some(({ code }) => code === 'mark_undeclared'));
  const twice = html.replace('data-sf-composition-handle="tab2"', 'data-sf-composition-handle="tab1"');
  assert.ok(checkMarks(twice, document).diagnostics.some(({ code }) => code === 'mark_duplicate'));
  const unnamed = html.replace('<span class="sf-button-text-container" data-sf-composition-field="label">Mac', '<span class="sf-button-text-container">Mac');
  const read = checkMarks(unnamed, document);
  assert.ok([...read.diagnostics, ...read.warnings].some(({ code }) => code === 'item_title_unmarked'));
});

test('a published page carries no handle and no new mark; a Document without kind draws as before', async () => {
  const { html } = await render(page(tabs, steps, ...details, ...extras));
  assert.doesNotMatch(html, /data-sf-composition-(?:handle|field|slot)=/u);
  assert.doesNotMatch((await render(layout(button))).html, /slot="text"|data-sf-composition-field/u);
  const plain = { ...steps, slots: { steps: steps.slots.steps.map(({ props, ...step }) => step) } };
  const drawn = (await render(page(plain))).html;
  assert.match(drawn, /<li class="sf-procedure-step sf-procedure-step--complete" data-sf-composition-id="s1">/u, 'current 2: the first complete');
  assert.match(drawn, /<li class="sf-procedure-step sf-procedure-step--current" data-sf-composition-id="s2" aria-current="step">/u);
  const refused = await Composition.validate(page({ ...steps, slots: { steps: [{ id: 'x', type: 'content.step', props: { kind: 'skipped' } }] } }));
  assert.deepEqual(refused.diagnostics.map(({ code }) => code), ['schema_enum']);
});

test('the catalogue finds a block by its words, in en and ru; paragraph and multiline field look apart', () => {
  const find = (word, locale) => BUILTIN_TYPE_MANIFESTS.map(catalogueEntry).filter(Boolean).filter((entry) => (entry.keywords[locale] || []).some((one) => one.includes(word))).map(({ type: name }) => name);
  assert.deepEqual(find('нумерованный', 'ru'), ['content.list', 'content.steps']);
  assert.deepEqual(find('фото', 'ru').sort(), ['content.figure', 'content.media']);
  assert.ok(find('numbered', 'en').includes('content.list'));
  assert.ok(find('photo', 'en').includes('content.figure'));
  for (const manifest of BUILTIN_TYPE_MANIFESTS) {
    const entry = catalogueEntry(manifest);
    if (entry && manifest.type.startsWith('content.') && manifest.type !== 'content.document') assert.ok((entry.keywords.ru || []).length > 0 || entry.group === null, `${manifest.type} has Russian words`);
  }
  assert.notEqual(catalogueEntry(type('content.paragraph')).icon, catalogueEntry(type('form.textarea')).icon);
});
