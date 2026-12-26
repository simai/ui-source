// simai.dataview-port 1.19.0, an additive edition (minor-is-additive, standard
// simai.composite-host-port), two optional keys (Larena, 2026-12-25 and
// 2026-12-26): filter.default may carry `default`, false takes the default mark
// off a saved filter; an applied answer may carry `message_status` beside
// `message`, "warning" says something is left to do. Released first by sf-view,
// which sends `default` only to a host that declares 1.19.0 or later. The other
// port's half: property-view-port-1-25.contract.test.mjs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const PORTS = new URL('../src/core/contracts/ports/', import.meta.url);
const PORT = 'simai.dataview-port';
const edition = (version) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/port.json`, PORTS), 'utf8'));
const kit = (version) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/kit/manifest.json`, PORTS), 'utf8'));
const caseBytes = (version, id) => readFileSync(new URL(`${PORT}/${version}/kit/cases/${id}.json`, PORTS));
const kitCase = (version, id) => JSON.parse(caseBytes(version, id).toString('utf8'));
// The digest the kit's README describes: every file's path and sha256, sorted.
const digest = (version) => {
  const root = new URL(`${PORT}/${version}/kit/`, PORTS);
  const sha = (value) => createHash('sha256').update(value).digest('hex');
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile())
    .map((one) => `${one.parentPath ?? one.path}/${one.name}`.replace(/\/+/gu, '/').slice(decodeURIComponent(root.pathname).length));
  return sha(files.sort().map((path) => `${path} ${sha(readFileSync(new URL(path, root)))}\n`).join(''));
};

// Everything the previous edition declared is in the next one, unchanged, except
// where `grows` says a key grows: an object may gain properties (never lose or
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
const grows = (path) => /summary$|\.description$|\.recheck$/u.test(path);


const ADDED = [
  'filter-default-false-clears-the-mark',
  'filter-default-false-on-another-keeps-the-mark',
  'filter-default-true-is-as-without-the-key',
  'applied-with-work-left-is-a-warning',
  'an-unknown-message-status-is-no-failure',
];
const RECORD = 'behaviour-dataview-filter-default-may-clear';

test('dataview-port 1.19.0 keeps 1.18.0 and adds two optional keys', () => {
  const before = edition('1.18.0');
  const after = edition('1.19.0');
  assert.equal(after.version, '1.19.0');
  const comparable = (doc) => ({ ...doc, version: undefined, conformance: undefined });
  contains(comparable(before), comparable(after), '', grows);
  for (const part of ['capabilities', 'data', 'intents']) assert.deepEqual(Object.keys(after[part]), Object.keys(before[part]), `no new ${part}`);
  assert.deepEqual(after.capabilities, before.capabilities);
  assert.deepEqual(after.data, before.data);
  for (const name of Object.keys(before.intents)) {
    if (name === 'filter.default') continue;
    assert.deepEqual(after.intents[name], before.intents[name], `${name} is as it was`);
  }
  assert.deepEqual(after.compatibility.deprecated, before.compatibility.deprecated);
  assert.match(after.summary, / Since 1\.19\.0 \(a minor; Larena, 2026-12-25 and 2026-12-26\)/u);
});

test('dataview-port 1.19.0: filter.default says which way, and is as before without the key', () => {
  const before = edition('1.18.0').intents['filter.default'];
  const after = edition('1.19.0').intents['filter.default'];
  assert.deepEqual(after.payload.required, ['id'], 'nothing new required');
  assert.equal(after.payload.additionalProperties, false, 'the payload stays closed');
  assert.deepEqual(Object.keys(after.payload.properties), ['id', 'default']);
  assert.deepEqual(after.payload.properties.id, before.payload.properties.id);
  assert.equal(after.payload.properties.default.type, 'boolean');
  assert.match(after.payload.properties.default.description, /^Since 1\.19\.0, optional\. Absent or true: .*Sent only to a host that declares 1\.19\.0 or later/u);
  assert.match(after.summary, /Since 1\.19\.0 .*false takes the mark off this filter, and no other gets it/u);
  for (const key of ['answers', 'answer_data', 'capability', 'carries_revision']) assert.deepEqual(after[key], before[key], key);
  // Why a component must look at the version: the payload of 1.18.0 is closed.
  assert.ok(!('default' in before.payload.properties) && before.payload.additionalProperties === false);
});

test('dataview-port 1.19.0: message_status is one optional open word of the answer', () => {
  const [before, after] = [edition('1.18.0').answer, edition('1.19.0').answer];
  assert.deepEqual(after.schema.required, before.schema.required);
  assert.deepEqual(Object.keys(after.schema.properties).filter((key) => !(key in before.schema.properties)), ['message_status']);
  const status = after.schema.properties.message_status;
  assert.equal(status.type, 'string');
  assert.ok(!('enum' in status) && !('const' in status), 'an unknown word never makes the answer invalid');
  assert.deepEqual(status.examples, ['warning']);
  assert.match(status.description, /^Since 1\.19\.0, optional, on an applied answer with `message`/u);
  // The same key, word for word but the edition and the reads, as in the other port.
  const other = JSON.parse(readFileSync(new URL('simai.property-view-port/1.25.0/port.json', PORTS), 'utf8')).answer.schema.properties.message_status;
  const plain = (one) => ({ ...one, description: one.description.replace(/Since 1\.\d+\.0/u, '').replace(/nor on the reads .*$/u, '') });
  assert.deepEqual(plain(status), plain(other));
});

test('dataview-port 1.19.0 kit: 1.18.0\'s cases byte for byte and five more, each payload declared', () => {
  const [before, after] = [kit('1.18.0'), kit('1.19.0')];
  assert.equal(after.version, '1.19.0');
  assert.deepEqual(after.cases, [...before.cases, ...ADDED]);
  for (const id of before.cases) assert.ok(caseBytes('1.19.0', id).equals(caseBytes('1.18.0', id)), `${id}: byte for byte`);
  const port = edition('1.19.0');
  assert.equal(port.conformance.cases, after.cases.length);
  assert.equal(port.conformance.sha256, digest('1.19.0'));
  assert.equal(edition('1.18.0').conformance.sha256, digest('1.18.0'), 'the edition before is not touched');
  for (const id of ADDED) {
    const one = kitCase('1.19.0', id);
    assert.equal(one.id, id);
    assert.equal(one.when.intent, one.intent);
    assert.equal(one.then.answer, 'applied');
    const { payload, capability } = port.intents[one.intent];
    assert.equal(one.capability, capability, `${id}: the capability`);
    for (const key of Object.keys(one.when.payload)) assert.ok(key in payload.properties, `${id}: ${key} is declared`);
    for (const key of payload.required) assert.ok(key in one.when.payload, `${id}: ${key} is sent`);
    for (const key of one.then.answer_must_include ?? []) assert.ok(key in port.answer.schema.properties, `${id}: ${key} is an answer key`);
  }
  const marked = (id) => kitCase('1.19.0', id).given.saved_filters.filter((one) => one.default).map((one) => one.id);
  const sent = (id) => kitCase('1.19.0', id).when.payload;
  assert.deepEqual([marked(ADDED[0]), sent(ADDED[0])], [['f-mine'], { id: 'f-mine', default: false }]);
  assert.deepEqual([marked(ADDED[1]), sent(ADDED[1])], [['f-new'], { id: 'f-mine', default: false }]);
  assert.deepEqual([marked(ADDED[2]), sent(ADDED[2])], [['f-new'], { id: 'f-team', default: true }]);
});

test('dataview-port 1.19.0: the change journal says what a host does to declare it', () => {
  const journal = JSON.parse(readFileSync(new URL('../contracts/changes/journal.json', import.meta.url), 'utf8'));
  const record = journal.records.find((one) => one.id === RECORD);
  assert.ok(record, 'recorded');
  assert.deepEqual(record.items.map(({ component }) => component), ['simai.dataview-port']);
  assert.match(record.manual, /stays on 1\.18\.0 changes nothing/u);
  assert.ok(edition('1.19.0').compatibility.recheck.some((line) => line.startsWith('a host that declares 1.19.0 and announces saved-filters reads default')));
});
