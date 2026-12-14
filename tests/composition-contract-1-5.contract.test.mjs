import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { render, validate } from '../src/core/js/composition/index.mjs';
import { fromMarkdown, toMarkdown } from '../src/core/js/composition/markdown.mjs';

// Composition contract edition 1.5 (2026-12-13, table look round; owner
// decisions of 2026-12-12, C467): it pins structured content conformance kit
// 6.0.0. content.table 1.4.0, additive: merged cells (data.spans) and the look
// without a frame (props.look stripe); in Markdown a :::table block around a
// plain table. The expectation of export-not-expressible changed (a table's
// header column and caption have a place now), a major of the kit by its own
// rule. 1.4.0 (kit 5.0.0) keeps its published bytes in history.

const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const json = (relative) => JSON.parse(read(relative));
// Superseded by 1.6.0 (kit 6.1.0): 1.5.0 keeps its published bytes in history.
const STANDARD = json('contracts/standards/history/simai.composition/1.5.0/standard.json');
const PREVIOUS = json('contracts/standards/history/simai.composition/1.4.0/standard.json');
// The kit 1.5.0 pins, as pinned (the live kit is 6.1.0 since edition 1.6.0).
const manifest = json('contracts/standards/pinned/structured-content-conformance-6.0.0.manifest.json');
const uses = (standard, id) => standard.uses.find((entry) => entry.id === id);
const KIT = 'simai.composition.structured-content-conformance';
const ADDED = [
  'invalid-table-look', 'invalid-table-span-covers-content', 'invalid-table-span-crosses-head', 'invalid-table-span-outside', 'invalid-table-span-overlap', 'invalid-table-span-single',
  'table-look-frame', 'table-look-stripe', 'table-look-stripe-spans', 'table-spans', 'table-spans-caption-align', 'table-spans-header-column',
];

test('edition 1.5.0 pins kit 6.0.0 by version and digest', () => {
  assert.equal(STANDARD.version, '1.5.0');
  assert.equal(manifest.version, '6.0.0');
  const pin = uses(STANDARD, KIT);
  assert.equal(pin.version, '6.0.0');
  assert.equal(pin.path, '../../pinned/structured-content-conformance-6.0.0.manifest.json');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-6.0.0.manifest.json')).digest('hex'), pin.sha256);
});

test('edition 1.4.0 stays as released and still pins kit 5.0.0', () => {
  assert.equal(PREVIOUS.version, '1.4.0');
  const pin = uses(PREVIOUS, KIT);
  assert.equal(pin.version, '5.0.0');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-5.0.0.manifest.json')).digest('hex'), pin.sha256);
});

test('1.5.0 changes the kit pin and its own note: requirements, other pins and the Document contract are 1.4.0\'s', () => {
  assert.deepEqual(STANDARD.requirements.map(({ id, level, text }) => [id, level, text]), PREVIOUS.requirements.map(({ id, level, text }) => [id, level, text]));
  for (const entry of PREVIOUS.uses) if (entry.id !== KIT) assert.deepEqual(uses(STANDARD, entry.id), entry, entry.id);
  assert.deepEqual(STANDARD.extensions['simai.composition'], PREVIOUS.extensions['simai.composition']);
  assert.equal(STANDARD.extensions['simai.ownership'].edition_1_4, PREVIOUS.extensions['simai.ownership'].edition_1_4);
  assert.match(STANDARD.extensions['simai.ownership'].edition_1_5, /kit 6\.0\.0/u);
});

test('kit 6.0.0 against 5.0.0: twelve cases added, content.table at 1.4.0, every other type as it was', () => {
  const pinned = json('contracts/standards/pinned/structured-content-conformance-5.0.0.manifest.json');
  assert.deepEqual(manifest.cases.filter((id) => !ADDED.includes(id)), pinned.cases);
  for (const id of ADDED) assert.ok(manifest.cases.includes(id), id);
  assert.deepEqual(manifest.types, { ...pinned.types, 'content.table': '1.4.0' });
  // content.step moved on to 1.4.0 with kit 6.1.0 (edition 1.6.0); every other type is as pinned.
  for (const { type, version } of BUILTIN_TYPE_MANIFESTS) if (manifest.types[type] && type !== 'content.step') assert.equal(version, manifest.types[type], type);
});

const doc = (block) => ({
  schema: 'simai.composition.document',
  schema_version: 1,
  id: 'page',
  profile: 'structured-content',
  root: { id: 'root', type: 'content.document', slots: { default: [block] } },
});
const text = (value) => [{ type: 'text', value }];
const rows = [[text('A'), text('B'), text('C')], [text('1'), text('2'), text('3')], [[], text('5'), []], [text('7'), text('8'), []]];
const spans = [{ row: 1, column: 0, rows: 2, columns: 1 }, { row: 1, column: 2, rows: 2, columns: 1 }, { row: 3, column: 1, rows: 1, columns: 2 }];

test('merged cells: anchors span, covered cells are not drawn, cells are marked and bands grouped', async () => {
  const { html } = await render(doc({ id: 't', type: 'content.table', data: { rows, spans } }));
  assert.match(html, /<tbody data-sf-band="odd"><tr><td rowspan="2" data-sf-cell="first">1<\/td><td data-sf-cell="even">2<\/td><td rowspan="2" data-sf-cell="last">3<\/td><\/tr><tr><td data-sf-cell="even">5<\/td><\/tr><\/tbody>/u);
  assert.match(html, /<tbody data-sf-band="even"><tr><td data-sf-cell="first bottom">7<\/td><td colspan="2" data-sf-cell="last even bottom">8<\/td><\/tr><\/tbody>/u);
  // A table without a span is drawn as before: no marks, one tbody.
  const plain = (await render(doc({ id: 't', type: 'content.table', data: { rows: rows.slice(0, 2) } }))).html;
  assert.doesNotMatch(plain, /data-sf-(cell|band)/u);
  assert.equal((plain.match(/<tbody>/gu) || []).length, 1);
});

test('the stripe look: no frame, the table striped in a block that scrolls sideways', async () => {
  const { html } = await render(doc({ id: 't', type: 'content.table', props: { look: 'stripe' }, data: { rows: rows.slice(0, 2) } }));
  assert.match(html, /^<article data-sf-composition-id="root"><div class="overflow-x-auto" data-sf-composition-id="t"><table class="table table-stripe m-0">/u);
  assert.doesNotMatch(html, /table-frame/u);
});

test('spans that do not stand are refused, each with its code', () => {
  const codes = (data) => validate(doc({ id: 't', type: 'content.table', data })).diagnostics.map(({ code }) => code);
  assert.deepEqual(codes({ rows, spans }), []);
  assert.deepEqual(codes({ rows, spans: [{ row: 1, column: 1, rows: 2, columns: 1 }] }), ['table_span_covers_content']);
  assert.deepEqual(codes({ rows, spans: [{ row: 3, column: 1, rows: 1, columns: 3 }] }), ['table_span_outside']);
  assert.deepEqual(codes({ rows: [[text('A'), text('B')], [[], text('2')]], spans: [{ row: 0, column: 0, rows: 2, columns: 1 }] }), ['table_span_crosses_head']);
});

test('Markdown: a table with settings is a :::table block that reads back the same; a default table stays plain', async () => {
  const table = { id: 't', type: 'content.table', props: { header: 'both', look: 'stripe' }, data: { caption: text('Plans'), rows, spans } };
  const printed = await toMarkdown(doc(table));
  assert.match(printed.value, /^:::table \{header=both look=stripe merge="A2:A3 C2:C3 B4:C4"\}\n\n\| A \| B \| C \|/u);
  assert.match(printed.value, /\n\nPlans\n\n:::\n$/u);
  assert.deepEqual(printed.losses.filter(({ path }) => path !== '$'), []);
  const back = await fromMarkdown(printed.value, { id: 'page' });
  assert.deepEqual(back.losses, []);
  const read = back.value.root.slots.default[0];
  assert.deepEqual(read.data.spans, spans);
  assert.deepEqual(read.props, { header: 'both', look: 'stripe' });
  const plain = await toMarkdown(doc({ id: 't', type: 'content.table', data: { rows: rows.slice(0, 2) } }));
  assert.doesNotMatch(plain.value, /:::/u);
});
