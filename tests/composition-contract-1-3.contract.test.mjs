import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';

// Composition contract edition 1.3 (2026-12-10, group build 29): it pins structured
// content conformance kit 4.0.0. The reference renderer writes current class names
// (C212: weight-medium, bg-surface-page), which changed eleven kit expectations, a
// major of the kit by its own rule. No Document, type or requirement change; 1.2.0
// (kit 3.2.0) keeps its published bytes in history.

const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const json = (relative) => JSON.parse(read(relative));
// Superseded by 1.4.0 (kit 5.0.0), then 1.5.0 (kit 6.0.0) and 1.6.0 (kit 6.1.0): 1.3.0 keeps its published bytes in history.
const STANDARD = json('contracts/standards/history/simai.composition/1.3.0/standard.json');
const PREVIOUS = json('contracts/standards/history/simai.composition/1.2.0/standard.json');
// The kit 1.3.0 pins, as pinned (the live kit is 5.0.0 since edition 1.4.0).
const manifest = json('contracts/standards/pinned/structured-content-conformance-4.0.0.manifest.json');
const uses = (standard, id) => standard.uses.find((entry) => entry.id === id);
const KIT = 'simai.composition.structured-content-conformance';
const CHANGED = ['code-all', 'code-title', 'details-default', 'details-layout-lines', 'details-layout-surface', 'details-open', 'details-open-false', 'inline-everywhere', 'signatures', 'signatures-minimal', 'signatures-media-reference'];

test('edition 1.3.0 pins kit 4.0.0 by version and digest', () => {
  assert.equal(STANDARD.version, '1.3.0');
  assert.equal(manifest.version, '4.0.0');
  const pin = uses(STANDARD, KIT);
  assert.equal(pin.version, '4.0.0');
  assert.equal(pin.path, '../../pinned/structured-content-conformance-4.0.0.manifest.json');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-4.0.0.manifest.json')).digest('hex'), pin.sha256);
});

test('edition 1.2.0 stays as released and still pins kit 3.2.0', () => {
  assert.equal(PREVIOUS.version, '1.2.0');
  const pin = uses(PREVIOUS, KIT);
  assert.equal(pin.version, '3.2.0');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-3.2.0.manifest.json')).digest('hex'), pin.sha256);
  assert.equal(json('contracts/standards/pinned/structured-content-conformance-3.2.0.manifest.json').version, '3.2.0');
});

test('1.3.0 changes nothing but the kit pin: requirements, other pins and the Document contract are 1.2.0\'s', () => {
  assert.deepEqual(STANDARD.requirements.map(({ id, level, text }) => [id, level, text]), PREVIOUS.requirements.map(({ id, level, text }) => [id, level, text]));
  for (const entry of PREVIOUS.uses) if (entry.id !== KIT) assert.deepEqual(uses(STANDARD, entry.id), entry, entry.id);
  assert.deepEqual(STANDARD.extensions['simai.composition'], PREVIOUS.extensions['simai.composition']);
  assert.match(STANDARD.extensions['simai.ownership'].edition_1_3, /kit 4\.0\.0/u);
});

test('kit 4.0.0 against 3.2.0: the same cases and type versions, eleven expectations changed to current class names', () => {
  const pinned = json('contracts/standards/pinned/structured-content-conformance-3.2.0.manifest.json');
  assert.deepEqual(manifest.cases, pinned.cases);
  assert.deepEqual(manifest.types, pinned.types, 'no type version moves with the kit');
  // content.table moved on to 1.4.0 with kit 6.0.0 (edition 1.5.0), content.step with kit 6.1.0 (edition 1.6.0); every other type is as pinned.
  for (const { type, version } of BUILTIN_TYPE_MANIFESTS) if (manifest.types[type] && !['content.table', 'content.step'].includes(type)) assert.equal(version, manifest.types[type], type);
  for (const id of CHANGED) {
    const text = read(`contracts/conformance/structured-content/cases/${id}.json`);
    assert.doesNotMatch(text, /\bweight-5\b|\bbg-surface-0\b/u, id);
    assert.match(text, /\bweight-medium\b|\bbg-surface-page\b/u, id);
  }
});
