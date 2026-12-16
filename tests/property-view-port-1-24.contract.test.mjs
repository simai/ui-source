// simai.property-view-port 1.24.0, an additive edition (minor-is-additive,
// standard simai.composite-host-port): the attempt of a save. record.create,
// record.save and group.save carry an optional `attempt`, 32 lowercase hex
// digits, one per press; the capability `attempt-replay` lets a host answer a
// repeated attempt with what the first one did; refusals record_invalid and
// attempt_reused. The revision check is unchanged. Requested by Larena (T-039,
// update-server cabinet Clients); accepted ahead of the pair by
// sf-view-properties 1.40.0 (ui-view feat/property-view-attempt).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PORTS = new URL('../src/core/contracts/ports/', import.meta.url);
const PORT = 'simai.property-view-port';
const edition = (version) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/port.json`, PORTS), 'utf8'));
const kit = (version) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/kit/manifest.json`, PORTS), 'utf8'));
const kitCase = (version, id) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/kit/cases/${id}.json`, PORTS), 'utf8'));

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

const INTENTS = ['record.create', 'record.save', 'group.save'];
const HEX = /^[0-9a-f]{32}$/u;

test('property-view-port 1.24.0 keeps 1.23.0 and adds only the optional attempt', () => {
  const before = edition('1.23.0');
  const after = edition('1.24.0');
  assert.equal(after.version, '1.24.0');
  const comparable = (doc) => ({ ...doc, version: undefined, conformance: undefined });
  contains(comparable(before), comparable(after), '', grows);
  assert.deepEqual(Object.keys(after.capabilities).filter((name) => !(name in before.capabilities)), ['attempt-replay']);
  assert.deepEqual(after.capabilities['attempt-replay'].intents, INTENTS);
  assert.deepEqual(Object.keys(after.intents), Object.keys(before.intents), 'no new intent');
  for (const name of Object.keys(after.intents)) {
    const added = Object.keys(after.intents[name].payload?.properties ?? {}).filter((key) => !(key in (before.intents[name].payload?.properties ?? {})));
    assert.deepEqual(added, INTENTS.includes(name) ? ['attempt'] : [], `${name}: payload keys added`);
  }
  for (const name of INTENTS) {
    const payload = after.intents[name].payload;
    assert.equal(payload.additionalProperties, false, `${name}: the payload stays closed`);
    assert.equal(payload.properties.attempt.type, 'string');
    assert.equal(payload.properties.attempt.pattern, '^[0-9a-f]{32}$', `${name}: attempt is 32 lowercase hex`);
    assert.match(payload.properties.attempt.description, /^Since 1\.24\.0, optional\./u);
    assert.deepEqual(payload.required, before.intents[name].payload.required, `${name}: nothing new required`);
  }
  assert.match(after.answer.schema.properties.reason.description, /Since 1\.24\.0 `record_invalid`.*`attempt_reused`/u);
  assert.equal(after.answer.schema.properties.reason.description.startsWith(before.answer.schema.properties.reason.description), true);
  assert.deepEqual(Object.keys(after.answer.schema.properties), Object.keys(before.answer.schema.properties), 'no new answer key');
  assert.ok(after.compatibility.recheck.some((line) => line.startsWith('a press again after a lost answer carries the same attempt')));
  assert.match(after.summary, / 1\.24\.0 \(a minor, Larena T-039/u);
});

test('property-view-port 1.24.0 kit: 1.23.0\'s cases unchanged and six more, each payload declared', () => {
  const [before, after] = [kit('1.23.0'), kit('1.24.0')];
  assert.deepEqual(after.cases.slice(0, before.cases.length), before.cases);
  const added = after.cases.slice(before.cases.length);
  assert.deepEqual(added, [
    'save-pressed-again-carries-the-same-attempt',
    'create-pressed-again-makes-one-record',
    'a-changed-value-is-a-new-attempt',
    'an-applied-save-ends-the-attempt',
    'attempt-is-32-lowercase-hex',
    'attempt-without-replay-is-ignored',
  ]);
  for (const id of before.cases) assert.deepEqual(kitCase('1.24.0', id), kitCase('1.23.0', id), id);
  const port = edition('1.24.0');
  assert.equal(port.conformance.cases, after.cases.length);
  for (const id of added) {
    const one = kitCase('1.24.0', id);
    assert.equal(one.id, id);
    assert.ok(INTENTS.includes(one.when.intent), `${id}: an intent that carries an attempt`);
    const payload = port.intents[one.when.intent].payload;
    for (const key of Object.keys(one.when.payload)) assert.ok(key in payload.properties, `${id}: ${key} is declared`);
    for (const key of payload.required) assert.ok(key in one.when.payload, `${id}: ${key} is sent`);
    assert.ok('attempt' in one.when.payload, `${id}: carries an attempt`);
    if (id === 'attempt-is-32-lowercase-hex') {
      assert.doesNotMatch(one.when.payload.attempt, HEX);
      assert.equal(one.then.answer, 'refused');
    } else {
      assert.match(one.when.payload.attempt, HEX, `${id}: attempt is 32 lowercase hex`);
    }
    const replays = one.given.capabilities.includes('attempt-replay');
    assert.equal(replays, id !== 'attempt-without-replay-is-ignored', `${id}: attempt-replay given`);
  }
  // A replay carries the earlier attempt; a new press carries another one.
  const replayed = kitCase('1.24.0', 'save-pressed-again-carries-the-same-attempt');
  assert.equal(replayed.when.payload.attempt, replayed.given.earlier.attempt);
  const created = kitCase('1.24.0', 'create-pressed-again-makes-one-record');
  assert.equal(created.when.payload.attempt, created.given.earlier.attempt);
  for (const id of ['a-changed-value-is-a-new-attempt', 'an-applied-save-ends-the-attempt']) {
    const one = kitCase('1.24.0', id);
    assert.notEqual(one.when.payload.attempt, one.given.earlier.attempt, `${id}: a new attempt`);
  }
});
