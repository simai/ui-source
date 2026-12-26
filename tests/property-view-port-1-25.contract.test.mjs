// simai.property-view-port 1.25.0, an additive edition (minor-is-additive,
// standard simai.composite-host-port): an applied answer may carry
// `message_status` beside `message`; "warning" says the write is done and
// something is left to do, and the card shows the words until they are closed
// (Larena, 2026-12-25). The same key as in simai.dataview-port 1.19.0
// (dataview-port-1-19.contract.test.mjs compares the two). Released first by
// sf-view-properties.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const PORTS = new URL('../src/core/contracts/ports/', import.meta.url);
const PORT = 'simai.property-view-port';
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


const ADDED = 'applied-with-work-left-is-a-warning';

test('property-view-port 1.25.0 keeps 1.24.0 and adds only the optional message_status', () => {
  const before = edition('1.24.0');
  const after = edition('1.25.0');
  assert.equal(after.version, '1.25.0');
  const comparable = (doc) => ({ ...doc, version: undefined, conformance: undefined });
  contains(comparable(before), comparable(after), '', grows);
  for (const part of ['capabilities', 'data', 'intents', 'settings']) assert.deepEqual(after[part], before[part], `${part}: as they were`);
  assert.deepEqual(after.compatibility.deprecated, before.compatibility.deprecated);
  assert.deepEqual(after.answer.schema.required, before.answer.schema.required);
  assert.deepEqual(Object.keys(after.answer.schema.properties).filter((key) => !(key in before.answer.schema.properties)), ['message_status']);
  const status = after.answer.schema.properties.message_status;
  assert.equal(status.type, 'string');
  assert.ok(!('enum' in status) && !('const' in status), 'an unknown word never makes the answer invalid');
  assert.match(status.description, /^Since 1\.25\.0, optional, on an applied answer with `message`/u);
  assert.match(after.summary, / 1\.25\.0 \(a minor, Larena 2026-12-25\)/u);
});

test('property-view-port 1.25.0 kit: 1.24.0\'s cases byte for byte and one more, its payload declared', () => {
  const [before, after] = [kit('1.24.0'), kit('1.25.0')];
  assert.equal(after.version, '1.25.0');
  assert.deepEqual(after.cases, [...before.cases, ADDED]);
  for (const id of before.cases) assert.ok(caseBytes('1.25.0', id).equals(caseBytes('1.24.0', id)), `${id}: byte for byte`);
  const port = edition('1.25.0');
  assert.equal(port.conformance.cases, after.cases.length);
  assert.equal(port.conformance.sha256, digest('1.25.0'));
  const one = kitCase('1.25.0', ADDED);
  assert.equal(one.id, ADDED);
  assert.equal(one.when.intent, one.intent);
  assert.equal(one.then.answer, 'applied');
  const { payload } = port.intents[one.intent];
  for (const key of Object.keys(one.when.payload)) assert.ok(key in payload.properties, `${key} is declared`);
  for (const key of payload.required) assert.ok(key in one.when.payload, `${key} is sent`);
  for (const key of one.then.answer_must_include) assert.ok(key in port.answer.schema.properties, `${key} is an answer key`);
});
