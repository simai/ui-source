import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';

// Composition contract edition 1.5 (2026-12-13, in-place actions; owner
// decision of 2026-12-12): it pins structured content conformance kit 5.1.0.
// content.step 1.4.0 takes an optional kind (done, current, default), a new
// parameter, so a minor of the kit: three cases added, no expectation of an
// earlier case changed, no other type version moves. 1.4.0 (kit 5.0.0) keeps
// its published bytes in history.

const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const json = (relative) => JSON.parse(read(relative));
const STANDARD = json('contracts/standards/simai.composition/1.5.0/standard.json');
const PREVIOUS = json('contracts/standards/history/simai.composition/1.4.0/standard.json');
const manifest = json('contracts/conformance/structured-content/manifest.json');
const uses = (standard, id) => standard.uses.find((entry) => entry.id === id);
const KIT = 'simai.composition.structured-content-conformance';
const ADDED = ['steps-kind', 'steps-kind-over-current', 'invalid-step-kind'];

test('edition 1.5.0 pins kit 5.1.0, the live kit, by version and digest', () => {
  assert.equal(STANDARD.version, '1.5.0');
  assert.equal(manifest.version, '5.1.0');
  const pin = uses(STANDARD, KIT);
  assert.equal(pin.version, '5.1.0');
  assert.equal(pin.path, '../../pinned/structured-content-conformance-5.1.0.manifest.json');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-5.1.0.manifest.json')).digest('hex'), pin.sha256);
  assert.deepEqual(json('contracts/standards/pinned/structured-content-conformance-5.1.0.manifest.json'), manifest);
});

test('edition 1.4.0 stays as released and still pins kit 5.0.0', () => {
  assert.equal(PREVIOUS.version, '1.4.0');
  const pin = uses(PREVIOUS, KIT);
  assert.equal(pin.version, '5.0.0');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-5.0.0.manifest.json')).digest('hex'), pin.sha256);
});

test('1.5.0 changes nothing but the kit pin and its own edition note', () => {
  assert.deepEqual(STANDARD.requirements, PREVIOUS.requirements);
  for (const entry of PREVIOUS.uses) if (entry.id !== KIT) assert.deepEqual(uses(STANDARD, entry.id), entry, entry.id);
  assert.deepEqual(STANDARD.extensions['simai.composition'], PREVIOUS.extensions['simai.composition']);
  const { edition_1_5: note, ...rest } = STANDARD.extensions['simai.ownership'];
  assert.deepEqual(rest, PREVIOUS.extensions['simai.ownership']);
  assert.match(note, /kit 5\.1\.0/u);
  assert.match(note, /content\.step 1\.4\.0/u);
});

test('kit 5.1.0 against 5.0.0: three cases added, content.step 1.4.0, no other type version moves', () => {
  const pinned = json('contracts/standards/pinned/structured-content-conformance-5.0.0.manifest.json');
  assert.deepEqual(manifest.cases.filter((id) => !ADDED.includes(id)), pinned.cases);
  for (const id of ADDED) assert.ok(manifest.cases.includes(id), id);
  assert.deepEqual(manifest.types, { ...pinned.types, 'content.step': '1.4.0' });
  for (const { type, version } of BUILTIN_TYPE_MANIFESTS) if (manifest.types[type]) assert.equal(version, manifest.types[type], type);
  const kind = json('contracts/conformance/structured-content/cases/steps-kind.json');
  assert.match(kind.expect.html, /sf-procedure-step--complete[^>]*>.*sf-procedure-step--current[^>]*aria-current="step"/su);
  const refused = json('contracts/conformance/structured-content/cases/invalid-step-kind.json');
  assert.equal(refused.expect.valid, false);
  assert.deepEqual(refused.expect.diagnostics.map(({ code }) => code), ['schema_enum']);
});
