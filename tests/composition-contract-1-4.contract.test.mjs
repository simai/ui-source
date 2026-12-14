import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { render } from '../src/core/js/composition/index.mjs';

// Composition contract edition 1.4 (2026-12-10, group build 31; Larena
// msg-7ea1bb19): it pins structured content conformance kit 5.0.0. A
// paragraph with nothing to read prints nothing on a page, no empty p; drawn
// for an editor it stays. The expectation of paragraph-empty changed, a major
// of the kit by its own rule. No Document, type or requirement change; 1.3.0
// (kit 4.0.0) keeps its published bytes in history. Superseded by 1.5.0
// (kit 6.0.0, content.table 1.4.0), then 1.6.0 (kit 6.1.0, content.step 1.4.0):
// 1.4.0 keeps its bytes in history too.

const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
const json = (relative) => JSON.parse(read(relative));
// Superseded by 1.5.0 (kit 6.0.0): 1.4.0 keeps its published bytes in history.
const STANDARD = json('contracts/standards/history/simai.composition/1.4.0/standard.json');
const PREVIOUS = json('contracts/standards/history/simai.composition/1.3.0/standard.json');
// The kit 1.4.0 pins, as pinned (the live kit is 6.1.0 since edition 1.6.0).
const manifest = json('contracts/standards/pinned/structured-content-conformance-5.0.0.manifest.json');
const uses = (standard, id) => standard.uses.find((entry) => entry.id === id);
const KIT = 'simai.composition.structured-content-conformance';
const ADDED = ['paragraph-blank', 'paragraph-blank-between', 'paragraph-blank-link'];

test('edition 1.4.0 pins kit 5.0.0 by version and digest', () => {
  assert.equal(STANDARD.version, '1.4.0');
  assert.equal(manifest.version, '5.0.0');
  const pin = uses(STANDARD, KIT);
  assert.equal(pin.version, '5.0.0');
  assert.equal(pin.path, '../../pinned/structured-content-conformance-5.0.0.manifest.json');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-5.0.0.manifest.json')).digest('hex'), pin.sha256);
});

test('edition 1.3.0 stays as released and still pins kit 4.0.0', () => {
  assert.equal(PREVIOUS.version, '1.3.0');
  const pin = uses(PREVIOUS, KIT);
  assert.equal(pin.version, '4.0.0');
  assert.equal(createHash('sha256').update(read('contracts/standards/pinned/structured-content-conformance-4.0.0.manifest.json')).digest('hex'), pin.sha256);
});

test('1.4.0 changes nothing but the kit pin: requirements, other pins and the Document contract are 1.3.0\'s', () => {
  assert.deepEqual(STANDARD.requirements.map(({ id, level, text }) => [id, level, text]), PREVIOUS.requirements.map(({ id, level, text }) => [id, level, text]));
  for (const entry of PREVIOUS.uses) if (entry.id !== KIT) assert.deepEqual(uses(STANDARD, entry.id), entry, entry.id);
  assert.deepEqual(STANDARD.extensions['simai.composition'], PREVIOUS.extensions['simai.composition']);
  assert.equal(STANDARD.extensions['simai.ownership'].edition_1_3, PREVIOUS.extensions['simai.ownership'].edition_1_3);
  assert.match(STANDARD.extensions['simai.ownership'].edition_1_4, /kit 5\.0\.0/u);
});

test('kit 5.0.0 against 4.0.0: three cases added, paragraph-empty changed, the same type versions', () => {
  const pinned = json('contracts/standards/pinned/structured-content-conformance-4.0.0.manifest.json');
  assert.deepEqual(manifest.cases.filter((id) => !ADDED.includes(id)), pinned.cases);
  for (const id of ADDED) assert.ok(manifest.cases.includes(id), id);
  assert.deepEqual(manifest.types, pinned.types, 'no type version moves with the kit');
  // content.table moved on to 1.4.0 with kit 6.0.0 (edition 1.5.0), content.step with kit 6.1.0 (edition 1.6.0); every other type is as pinned.
  for (const { type, version } of BUILTIN_TYPE_MANIFESTS) if (manifest.types[type] && !['content.table', 'content.step'].includes(type)) assert.equal(version, manifest.types[type], type);
  const empty = json('contracts/conformance/structured-content/cases/paragraph-empty.json');
  assert.equal(empty.expect.html, '<article data-sf-composition-id="root"></article>');
});

const page = (content) => ({
  schema: 'simai.composition.document',
  schema_version: 1,
  id: 'page',
  profile: 'structured-content',
  root: { id: 'root', type: 'content.document', slots: { default: [{ id: 'p', type: 'content.paragraph', data: { content } }] } },
});

test('a blank paragraph prints nothing on a page and stays drawn for an editor', async () => {
  const blank = [[], [{ type: 'text', value: '' }], [{ type: 'text', value: ' \t\n\f\r ', marks: ['strong'] }], [{ type: 'break' }, { type: 'text', value: ' ' }]];
  for (const content of blank) {
    assert.equal((await render(page(content))).html, '<article data-sf-composition-id="root"></article>', JSON.stringify(content));
    for (const context of [{ options: { editing: true } }, { options: { unknown: 'placeholder' } }, { preview: true }]) {
      // Drawn for editing it also carries the block standard F5 field mark (core.runtime 1.84.0).
      assert.match((await render(page(content), context)).html, /<p data-sf-composition-id="p"( data-sf-composition-field="content")?>/u, `${JSON.stringify(content)} ${JSON.stringify(context)}`);
    }
  }
  // Something to read, or something that says what is missing, is drawn.
  const drawn = [[{ type: 'text', value: '.' }], [{ type: 'link', href: '/a', children: [{ type: 'text', value: ' ' }] }], [{ type: 'field', ref: 'name' }], [{ type: 'text', value: ' ' }]];
  for (const content of drawn) assert.match((await render(page(content))).html, /<p data-sf-composition-id="p">/u, JSON.stringify(content));
});
