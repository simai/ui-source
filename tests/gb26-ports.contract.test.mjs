// Group build 26, item 2: simai.dataview-port 1.17.0 and simai.property-view-port
// 1.23.0, additive editions (minor-is-additive, standard simai.composite-host-port).
//
// dataview 1.17.0: a confirmation may ask the reason of a write
// (data.confirm.reason {offered, required, max_length, hint}; Larena's tree,
// msg-5196f9ae), `reason` on every intent that carries a confirmation, the
// refusals reason_required / reason_invalid (approval_reason_invalid read the
// same), and record.open may name the picture the card showed (C443, letter
// msg-de2094ae).
// property-view 1.23.0: capability change-reason, change_reason on record
// answers, `reason` on group.save / record.save / record.delete, record.delete
// confirmed first, confirm.reason, the refusals, history events with reason,
// reason_sealed and revision, record.history not-offered (View reason and
// history study 2026-12-04, section 7), and maxSize / defaultCurrency on the
// field schemas the field renderers read (letter msg-5c7de2d5).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PORTS = new URL('../src/core/contracts/ports/', import.meta.url);
const edition = (port, version) => JSON.parse(readFileSync(new URL(`${port}/${version}/port.json`, PORTS), 'utf8'));
const kit = (port, version) => JSON.parse(readFileSync(new URL(`${port}/${version}/kit/manifest.json`, PORTS), 'utf8'));
const kitCase = (port, version, id) => JSON.parse(readFileSync(new URL(`${port}/${version}/kit/cases/${id}.json`, PORTS), 'utf8'));

// Everything the previous edition declared is in the next one, unchanged, except
// where `allowed` says a key grows: an object may gain properties (never lose or
// change one), a string may gain sentences at its end, a list may gain items.
const contains = (before, after, path, grows) => {
  if (Array.isArray(before)) {
    assert.ok(Array.isArray(after), `${path}: still a list`);
    if (grows(path)) for (const item of before) assert.ok(after.some((one) => JSON.stringify(one) === JSON.stringify(item)), `${path}: keeps ${JSON.stringify(item).slice(0, 80)}`);
    else assert.deepEqual(after, before, path);
    return;
  }
  if (before && typeof before === 'object') {
    assert.ok(after && typeof after === 'object', `${path}: still an object`);
    for (const [key, value] of Object.entries(before)) {
      assert.ok(key in after, `${path}.${key} is kept`);
      contains(value, after[key], `${path}.${key}`, grows);
    }
    return;
  }
  if (typeof before === 'string' && grows(path)) {
    assert.ok(after.startsWith(before.replace(/\.$/u, '')), `${path}: the earlier text, with sentences more`);
    return;
  }
  assert.deepEqual(after, before, path);
};
const grows = (path) => /summary$|\.description$|\.recheck$|\.examples$|\.answer\.(refused|unavailable)$|\.cases$/u.test(path)
  || /\.conformance\.(sha256|cases)$/u.test(path) || /^\.version$/u.test(path);

const REQUIRED_TO_OPTIONAL = (schema) => !schema.required?.includes('reason');

test('dataview-port 1.17.0 keeps 1.16.0 and adds only optional keys', () => {
  const before = edition('simai.dataview-port', '1.16.0');
  const after = edition('simai.dataview-port', '1.17.0');
  assert.equal(after.version, '1.17.0');
  const comparable = (doc) => ({ ...doc, version: undefined, conformance: undefined });
  contains(comparable(before), comparable(after), '', grows);
  for (const name of ['node.move', 'record.mutate', 'record.set', 'record.reorder', 'bulk.apply_selected', 'bulk.apply_under_filter']) {
    const payload = after.intents[name].payload;
    assert.equal(payload.properties.reason.maxLength, 500, `${name}: reason up to 500`);
    assert.ok(REQUIRED_TO_OPTIONAL(payload), `${name}: reason is optional`);
  }
  const rule = after.data.confirm.schema.properties.reason;
  assert.deepEqual(Object.keys(rule.properties), ['offered', 'required', 'max_length', 'hint']);
  assert.ok(!after.data.confirm.schema.required.includes('reason'));
  assert.deepEqual(Object.keys(after.intents['record.open'].payload.properties), ['action_id', 'record_ids', 'picture', 'picture_src']);
  assert.deepEqual(after.intents['record.open'].payload.required, before.intents['record.open'].payload.required);
  for (const word of ['reason_required', 'reason_invalid', 'approval_reason_invalid']) assert.ok(after.answer.schema.properties.reason.examples.includes(word), word);
  assert.deepEqual(Object.keys(after.intents), Object.keys(before.intents), 'no new intent');
  assert.deepEqual(Object.keys(after.capabilities), Object.keys(before.capabilities), 'no new capability');
});

test('dataview-port 1.17.0 kit: 1.16.0\'s cases unchanged and four more', () => {
  const [before, after] = [kit('simai.dataview-port', '1.16.0'), kit('simai.dataview-port', '1.17.0')];
  assert.deepEqual(after.cases.slice(0, before.cases.length), before.cases);
  const added = after.cases.slice(before.cases.length);
  assert.deepEqual(added, ['confirm-may-ask-a-reason', 'confirmed-write-carries-the-reason', 'reason-refusal-keeps-the-confirmation', 'record-open-names-the-picture']);
  for (const id of before.cases) assert.deepEqual(kitCase('simai.dataview-port', '1.17.0', id), kitCase('simai.dataview-port', '1.16.0', id), id);
  const port = edition('simai.dataview-port', '1.17.0');
  for (const id of added) {
    const one = kitCase('simai.dataview-port', '1.17.0', id);
    const payload = port.intents[one.when.intent].payload;
    for (const key of Object.keys(one.when.payload)) assert.ok(key in payload.properties, `${id}: ${key} is declared`);
    for (const key of payload.required) assert.ok(key in one.when.payload, `${id}: ${key} is sent`);
  }
});

test('property-view-port 1.23.0 keeps 1.22.1 and adds only optional keys', () => {
  const before = edition('simai.property-view-port', '1.22.1');
  const after = edition('simai.property-view-port', '1.23.0');
  assert.equal(after.version, '1.23.0');
  const comparable = (doc) => ({ ...doc, version: undefined, conformance: undefined });
  contains(comparable(before), comparable(after), '', grows);
  assert.deepEqual(Object.keys(after.capabilities).filter((name) => !(name in before.capabilities)), ['change-reason']);
  assert.deepEqual(Object.keys(after.intents), Object.keys(before.intents), 'no new intent');
  for (const name of ['group.save', 'record.save', 'record.delete']) {
    assert.equal(after.intents[name].payload.properties.reason.maxLength, 500, `${name}: reason`);
    assert.deepEqual(after.intents[name].payload.required, before.intents[name].payload.required, `${name}: nothing new required`);
  }
  assert.ok('confirm' in after.intents['record.delete'].payload.properties, 'record.delete may be confirmed');
  assert.deepEqual(after.answer.schema.properties.change_reason.required, ['required']);
  assert.ok(after.data.confirm.schema.properties.reason, 'confirm.reason');
  const event = after.data.history_page.schema.properties.events.items;
  assert.deepEqual(event.required, before.data.history_page.schema.properties.events.items.required);
  for (const key of ['reason', 'reason_sealed', 'revision']) assert.ok(key in event.properties, `history event ${key}`);
  const text = JSON.stringify(after);
  assert.equal((text.match(/"maxSize"/gu) || []).length, 2, 'maxSize on both file field schemas');
  assert.equal((text.match(/"defaultCurrency"/gu) || []).length, 2, 'defaultCurrency on both money field schemas');
  assert.match(after.answer.schema.properties.reason.description, /not-offered/u);
});

test('property-view-port 1.23.0 kit: 1.22.1\'s cases unchanged and six more, each payload declared', () => {
  const [before, after] = [kit('simai.property-view-port', '1.22.1'), kit('simai.property-view-port', '1.23.0')];
  assert.deepEqual(after.cases.slice(0, before.cases.length), before.cases);
  const added = after.cases.slice(before.cases.length);
  assert.equal(added.length, 6);
  for (const id of before.cases) assert.deepEqual(kitCase('simai.property-view-port', '1.23.0', id), kitCase('simai.property-view-port', '1.22.1', id), id);
  const port = edition('simai.property-view-port', '1.23.0');
  const eventKeys = Object.keys(port.data.history_page.schema.properties.events.items.properties);
  for (const id of added) {
    const one = kitCase('simai.property-view-port', '1.23.0', id);
    const payload = port.intents[one.when.intent].payload;
    for (const key of Object.keys(one.when.payload)) assert.ok(key in payload.properties, `${id}: ${key} is declared`);
    for (const event of one.given.events || []) for (const key of Object.keys(event)) assert.ok(eventKeys.includes(key), `${id}: event key ${key}`);
  }
});
