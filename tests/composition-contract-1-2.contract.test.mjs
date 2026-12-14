import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import './support/russian-language-file.mjs';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { hooksFromHandoff, normalize, render, validate } from '../src/core/js/composition/index.mjs';
import { fromEditorJs, toEditorJs } from '../src/core/js/composition/editorjs.mjs';
import { toHtml } from '../src/core/js/composition/html-value.mjs';
import { fromMarkdown, toMarkdown } from '../src/core/js/composition/markdown.mjs';
import { nodeAt, pointerOf } from '../src/core/js/composition/tree.mjs';

// Composition contract edition 1.2 (2026-12-07): five Mirai24 remarks (bus
// msg-c22c68d6bda24ecda050; study ui-control control/studies/2026-12-07-composition-1-2).
// 1 pointer and node beside the deprecated path; 2 the media hand-off;
// 3 losses_truncated and content_truncated; 4 superseded extensions;
// 5 content.foreign's data schema named. No Document change.

const json = (relative) => JSON.parse(readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8'));
// Edition 1.2.0 is superseded by 1.3.0 (kit 4.0.0), then 1.4.0 (kit 5.0.0), 1.5.0 (kit 6.0.0) and 1.6.0 (kit 6.1.0), and keeps its published bytes in history.
const STANDARD = json('contracts/standards/history/simai.composition/1.2.0/standard.json');
const LOSS_SCHEMA = json('src/core/contracts/composition-loss.v1.schema.json');
const HANDOFF_SCHEMA = json('src/core/contracts/composition-media-handoff.v1.schema.json');
const kit = (relative) => json(`contracts/conformance/structured-content/${relative}`);
const manifest = kit('manifest.json');
const cases = manifest.cases.map((id) => kit(`cases/${id}.json`));

// ui-source has no dependencies: a strict validator of the keywords these two
// schemas use, refusing any other (as tests/document-port.contract.test.mjs does).
const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'propertyNames', 'enum', 'const', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'maxProperties', '$ref', 'oneOf', 'not']);
const ANNOTATIONS = new Set(['$schema', '$id', 'title', 'description', '$defs', 'deprecated']);
const kindOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value);
function errorsOf(root, value) {
  const errors = [];
  const check = (node, data, path) => {
    for (const keyword of Object.keys(node)) if (!KEYWORDS.has(keyword) && !ANNOTATIONS.has(keyword)) throw new Error(`keyword ${keyword} is not supported`);
    if (node.$ref) {
      assert.match(node.$ref, /^#\/\$defs\//u);
      check(root.$defs[node.$ref.slice(8)], data, path);
    }
    if (node.type !== undefined && !(node.type === kindOf(data) || (node.type === 'number' && kindOf(data) === 'integer'))) { errors.push(`${path} must be ${node.type}`); return; }
    if (node.const !== undefined && JSON.stringify(node.const) !== JSON.stringify(data)) errors.push(`${path} must be ${node.const}`);
    if (node.enum && !node.enum.includes(data)) errors.push(`${path} not in enum`);
    if (typeof data === 'number') {
      if (node.minimum !== undefined && data < node.minimum) errors.push(`${path} too small`);
      if (node.maximum !== undefined && data > node.maximum) errors.push(`${path} too large`);
    }
    if (typeof data === 'string') {
      if (node.minLength !== undefined && [...data].length < node.minLength) errors.push(`${path} too short`);
      if (node.maxLength !== undefined && [...data].length > node.maxLength) errors.push(`${path} too long`);
      if (node.pattern && !new RegExp(node.pattern, 'u').test(data)) errors.push(`${path} must match ${node.pattern}`);
    }
    if (kindOf(data) === 'object') {
      const keys = Object.keys(data);
      if (node.maxProperties !== undefined && keys.length > node.maxProperties) errors.push(`${path} has too many keys`);
      for (const name of node.required ?? []) if (!Object.hasOwn(data, name)) errors.push(`${path} must have ${name}`);
      for (const [name, entry] of Object.entries(data)) {
        if (node.propertyNames) check(node.propertyNames, name, `${path}/${name}`);
        if (node.properties && Object.hasOwn(node.properties, name)) check(node.properties[name], entry, `${path}/${name}`);
        else if (node.additionalProperties === false) errors.push(`${path}/${name} is not declared`);
        else if (node.additionalProperties && node.additionalProperties !== true) check(node.additionalProperties, entry, `${path}/${name}`);
      }
    }
    const passes = (part) => { const mark = errors.length; check(part, data, path); const ok = errors.length === mark; errors.length = mark; return ok; };
    if (node.not && passes(node.not)) errors.push(`${path} must not match`);
    if (node.oneOf && node.oneOf.filter(passes).length !== 1) errors.push(`${path} must match one shape`);
  };
  check(root, value, '');
  return errors;
}

// RFC 6901: the value a pointer names, or undefined.
function resolve(document, pointer) {
  if (pointer === '') return document;
  return pointer.split('/').slice(1).map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~')).reduce((value, key) => (value !== null && typeof value === 'object' && Object.hasOwn(value, Array.isArray(value) ? Number(key) : key) ? value[Array.isArray(value) ? Number(key) : key] : undefined), document);
}
// A pointer names a value, or a member a report says is missing (an alert's
// title under no data): its parent or grandparent is there.
const settles = (document, pointer) => [pointer, pointer.replace(/\/[^/]*$/u, ''), pointer.replace(/(?:\/[^/]*){2}$/u, '')].some((at) => resolve(document, at) !== undefined);
// The nearest node, found independently of nodeAt: the longest node pointer that is a prefix.
function nearest(document, pointer) {
  let found = null;
  const visit = (node, at) => {
    if (!node || typeof node !== 'object') return;
    if ((pointer === at || pointer.startsWith(`${at}/`)) && typeof node.id === 'string') found = node.id;
    for (const [slot, list] of Object.entries(node.slots || {})) if (Array.isArray(list)) list.forEach((child, index) => visit(child, `${at}/slots/${slot}/${index}`));
  };
  visit(document?.root, '/root');
  return found;
}

test('item 1, before/after: a $-path and a node path become RFC 6901 pointers; the nearest node is found', () => {
  const document = { root: { id: 'root', type: 'content.document', slots: { default: [{ id: 'a.b', type: 'content.paragraph' }, { id: 'sg', type: 'content.signatures', data: { parties: [{}] } }] } } };
  assert.equal(pointerOf('$'), '');
  assert.equal(pointerOf('$.root.slots.default[2].data.src'), '/root/slots/default/2/data/src');
  assert.equal(pointerOf('$.root.extensions.mirai:fields'), '/root/extensions/mirai:fields');
  assert.equal(pointerOf('node:sg.data.parties[0].seal.src', document), '/root/slots/default/1/data/parties/0/seal/src');
  // An id with a dot: the longest id the path starts with.
  assert.equal(pointerOf('node:a.b.data.content', document), '/root/slots/default/0/data/content');
  assert.equal(pointerOf('node:missing', document), null);
  assert.equal(nodeAt(document, '/root/slots/default/1/data/parties/0'), 'sg');
  assert.equal(nodeAt(document, '/root/data/page'), 'root');
  assert.equal(nodeAt(document, '/locale'), null);
});

test('item 1: every diagnostic of every kit case carries a pointer that settles in its Document and the nearest node; path keeps the $ or node: form', async () => {
  let checked = 0;
  for (const entry of cases) {
    const { document, content } = entry.input;
    const result = await render(document, content === undefined ? {} : { content });
    assert.deepEqual(result.diagnostics.map(({ code, pointer, node, path, in: within }) => ({ code, pointer, ...(node === undefined ? {} : { node }), path, ...(within === undefined ? {} : { in: within }) })), entry.expect.diagnostics, entry.id);
    for (const diagnostic of [...result.diagnostics, ...(result.notices || [])]) {
      assert.equal(Object.keys(diagnostic)[0], 'code', entry.id);
      assert.equal(Object.keys(diagnostic)[1], 'pointer', entry.id);
      assert.equal(typeof diagnostic.pointer, 'string', `${entry.id}: ${diagnostic.code}`);
      assert.match(diagnostic.path, /^(\$|node:)/u, entry.id);
      const target = diagnostic.in === 'content' ? content : document;
      if (diagnostic.code !== 'outlet_content_invalid') assert.ok(settles(target, diagnostic.pointer), `${entry.id}: ${diagnostic.code} ${diagnostic.pointer}`);
      assert.equal(diagnostic.node ?? null, nearest(target, diagnostic.pointer), `${entry.id}: node of ${diagnostic.pointer}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 100, `${checked} diagnostics`);
  const outlet = cases.find(({ id }) => id === 'outlet-content-invalid').expect.diagnostics[0];
  assert.deepEqual(outlet, { code: 'unsafe_url', pointer: '/root/slots/default/0/data/src', node: 'f', path: '$.content.root.slots.default[0].data.src', in: 'content' });
});

test('item 1: every loss of the kit converters validates against the loss schema, and its pointer settles in the Document reported on', async () => {
  let checked = 0;
  const each = (losses, document, where) => {
    for (const loss of losses) {
      assert.deepEqual(errorsOf(LOSS_SCHEMA, loss), [], `${where}: ${JSON.stringify(loss)}`);
      if (!loss.pointer.startsWith('/root') || !document) continue;
      assert.ok(settles(document, loss.pointer), `${where}: ${loss.pointer}`);
      assert.equal(loss.node ?? null, nearest(document, loss.pointer), `${where}: node of ${loss.pointer}`);
      checked += 1;
    }
  };
  for (const id of manifest.converters.markdown) {
    const entry = kit(`markdown/${id}.json`);
    if (entry.input?.document) each(entry.expect.losses, entry.input.document, id);
    else { each(entry.expect.losses, entry.expect.document, id); each(entry.expect.print_losses, entry.expect.document, `${id} printed`); }
  }
  for (const id of manifest.converters.editorjs) {
    const entry = kit(`editorjs/${id}.json`);
    each(entry.expect.losses, entry.expect.document, id);
    each(entry.expect.back_losses, entry.expect.document, `${id} back`);
  }
  for (const entry of cases.filter(({ expect }) => expect.valid)) {
    each((await toMarkdown(entry.input.document)).losses, entry.input.document, `${entry.id} markdown`);
    each((await toEditorJs(entry.input.document)).losses, entry.input.document, `${entry.id} editorjs`);
    each(toHtml(entry.input.document).losses, entry.input.document, `${entry.id} html`);
  }
  assert.ok(checked >= 300, `${checked} losses`);
});

test('item 1, before/after: an inline loss points at the stored entry and a party field by name; path keeps its 1.1 index', async () => {
  const entry = kit('markdown/export-pointers-1-2.json');
  const losses = (await toMarkdown(entry.input.document)).losses;
  const mark = losses.find(({ what }) => what === 'mark underline');
  // Before (1.1, path): the fourth segment of the normalized content. After (pointer): the third stored entry.
  assert.equal(mark.path, '$.root.slots.default[0].data.content[3]');
  assert.equal(mark.pointer, '/root/slots/default/0/data/content/2');
  assert.deepEqual(resolve(entry.input.document, mark.pointer), { type: 'text', value: 'd', marks: ['underline'] });
  const field = losses.find(({ code }) => code === 'field_missing');
  assert.equal(field.path, '$.root.slots.default[1].data.parties[0][4]');
  assert.equal(field.pointer, '/root/slots/default/1/data/parties/0/position/0');
  assert.equal(field.node, 'sg');
  assert.equal(losses.find(({ what }) => what === 'document locale').node, undefined);
  // The same rule in the html@1 value, inside a link. (Editor.js writes a
  // block it cannot carry whole in its sf- tool, so its inline losses never
  // reach the report.)
  const linked = { schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content', root: { id: 'root', type: 'content.document', slots: { default: [
    { id: 'p', type: 'content.paragraph', data: { content: [{ type: 'link', href: 'https://simai.io', children: [{ type: 'text', value: 'a' }, { type: 'text', value: 'b', marks: ['wavy'] }] }, { type: 'text', value: 'c', marks: ['wavy'] }] } },
  ] } } };
  assert.deepEqual((await toEditorJs(linked)).losses, []);
  const value = toHtml(linked).losses;
  assert.deepEqual(value.map(({ pointer }) => pointer), ['/root/slots/default/0/data/content/0/children/1', '/root/slots/default/0/data/content/1']);
  // A reader's losses point into the Document read.
  const read = await fromEditorJs({ time: 1, blocks: [{ id: 'x', type: 'paragraph', data: { text: 'a <u>b</u>' } }] });
  assert.deepEqual(read.losses.map(({ code, pointer, node }) => [code, pointer, node]), [['not_expressible', '/time', undefined], ['not_expressible', '/root/slots/default/0/data/text', 'x']]);
  const markdown = await fromMarkdown('> [!NOTE]\n> x\n');
  for (const loss of markdown.losses) assert.ok(settles(markdown.value, loss.pointer), loss.pointer);
});

test('item 2: the hand-off schema takes a Mirai24-shaped request and refuses bytes in an address, other formats and more than 100 entries', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]).toString('base64');
  const request = {
    composition: kit('markdown/export-document-1-1.json').input.document,
    media: { 'media:seal-1': { base64: png, mime: 'image/png', width: 120, height: 120 }, '/sign/a.png': { base64: jpeg, mime: 'image/jpeg' }, 'media:contract-pdf': { href: 'https://files.example/contract.pdf' } },
    assets: { 'diagram-1': { base64: png, mime: 'image/png', sha256: 'a'.repeat(64) } },
  };
  assert.deepEqual(errorsOf(HANDOFF_SCHEMA, request), []);
  assert.deepEqual(errorsOf(HANDOFF_SCHEMA, { composition: request.composition }), []);
  const refused = (change) => errorsOf(HANDOFF_SCHEMA, { ...request, ...change }).length > 0;
  assert.ok(refused({ media: { 'media:x': { href: 'data:image/png;base64,AAAA' } } }), 'data: address');
  assert.ok(refused({ media: { 'media:x': { href: 'JavaScript:alert(1)' } } }), 'javascript: address');
  assert.ok(refused({ media: { 'media:x': { base64: png, mime: 'image/svg+xml' } } }), 'svg');
  assert.ok(refused({ media: { 'media:x': { base64: png, href: '/a.png' } } }), 'both shapes');
  assert.ok(refused({ assets: { 'bad id': { base64: png } } }), 'node id');
  assert.ok(refused({ media: Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`media:${index}`, { base64: png }])) }), '101 entries');
  assert.ok(refused({ extra: true }), 'unknown key');
  assert.ok(errorsOf(HANDOFF_SCHEMA, { media: {} }).length > 0, 'composition required');
});

test('item 2: hooksFromHandoff gives addresses and pictures by reference, address and node id, and fetches nothing', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]).toString('base64');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const composition = { schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content', root: { id: 'root', type: 'content.document', slots: { default: [
    { id: 'f1', type: 'content.figure', data: { src: 'media:linked', alt: 'Linked' } },
    { id: 'f2', type: 'content.figure', data: { src: 'media:bytes', alt: 'Bytes' } },
  ] } } };
  const fetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('a hand-off fetches nothing'); };
  try {
    const hooks = hooksFromHandoff({ composition, media: { 'media:linked': { href: 'https://cdn.example/a.png' }, 'media:bytes': { base64: png, mime: 'image/jpeg', width: 10 }, 'https://site.example/b.png': { base64: png }, 'media:svg': { base64: svg, mime: 'image/png' }, 'media:unsafe': { href: 'javascript:alert(1)' } }, assets: { chart: { base64: png, height: 5 } } });
    assert.deepEqual(Object.keys(hooks).sort(), ['asset', 'media']);
    assert.equal(hooks.media('media:linked', { node: composition.root.slots.default[0], field: 'src' }), 'https://cdn.example/a.png');
    const picture = hooks.media('media:bytes');
    assert.equal(picture.mime, 'image/png', 'the bytes decide, not mime');
    assert.equal(picture.width, 10);
    assert.deepEqual([...picture.bytes], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    assert.equal(hooks.media('https://site.example/b.png').mime, 'image/png', 'keyed by an address');
    assert.equal(hooks.media('media:svg'), null, 'an SVG is no picture');
    assert.equal(hooks.media('media:unsafe'), null);
    assert.equal(hooks.media('media:absent'), null);
    assert.equal(hooks.media('__proto__'), null);
    assert.deepEqual({ ...hooks.asset({ id: 'chart' }), bytes: null }, { bytes: null, mime: 'image/png', height: 5 });
    assert.equal(hooks.asset({ id: 'other' }), null);
    // Render draws the address and keeps a picture's place (it draws only addresses).
    const drawn = await render(composition, { media: hooks.media });
    assert.match(drawn.html, /src="https:\/\/cdn\.example\/a\.png"/u);
    assert.deepEqual(drawn.diagnostics.map(({ code, pointer, node }) => [code, pointer, node]), [['media_unresolved', '/root/slots/default/1/data/src', 'f2']]);
    const markdown = await toMarkdown(composition, { media: hooks.media });
    assert.match(markdown.value, /!\[Linked\]\(https:\/\/cdn\.example\/a\.png\)/u);
    assert.deepEqual(markdown.losses.filter(({ code }) => code === 'media_unresolved').map(({ pointer }) => pointer), ['/root/slots/default/1/data/src']);
  } finally {
    globalThis.fetch = fetch;
  }
  assert.throws(() => hooksFromHandoff(null), /composition_handoff_invalid/u);
  assert.throws(() => hooksFromHandoff({ media: {} }), /composition_handoff_invalid/u);
  assert.throws(() => hooksFromHandoff({ composition, media: [] }), /composition_handoff_invalid/u);
  assert.throws(() => hooksFromHandoff({ composition, media: Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`media:${index}`, { href: '/a' }])) }), /composition_handoff_invalid/u);
});

test('item 3, before/after: a long loss list is cut with one losses_truncated entry; content_truncated is a loss code', async () => {
  const entry = kit('markdown/export-losses-truncated.json');
  const whole = await toMarkdown(entry.input.document);
  const cut = await toMarkdown(entry.input.document, entry.input.options);
  assert.equal(whole.losses.some(({ code }) => code === 'losses_truncated'), false, 'before: no limit, no cut');
  assert.equal(cut.value, whole.value, 'the Markdown is the same');
  assert.deepEqual(cut.losses.slice(0, 2), whole.losses.slice(0, 2));
  assert.deepEqual(cut.losses.at(-1), { code: 'losses_truncated', pointer: '', path: '$', what: `${whole.losses.length - 2} more losses` });
  assert.equal(cut.losses.length, 3);
  assert.deepEqual((await toMarkdown(entry.input.document, { maxLosses: whole.losses.length })).losses, whole.losses);
  assert.deepEqual(errorsOf(LOSS_SCHEMA, { code: 'content_truncated', pointer: '/root/slots/default/0/data/content/0', node: 'a', path: '$.root.slots.default[0].data.content[0]', what: 'text cut at 100000 characters' }), []);
  assert.ok(errorsOf(LOSS_SCHEMA, { code: 'truncated', pointer: '', path: '$', what: 'x' }).length > 0, 'the code list is closed');
  assert.ok(errorsOf(LOSS_SCHEMA, { code: 'not_expressible', pointer: 'root', path: '$', what: 'x' }).length > 0, 'a pointer starts with /');
  const codes = STANDARD.extensions['simai.composition'].loss_codes;
  assert.deepEqual(codes.slice(-2), ['losses_truncated', 'content_truncated']);
  assert.deepEqual([...LOSS_SCHEMA.properties.code.enum].sort(), [...codes].sort());
  for (const code of codes) assert.ok(STANDARD.extensions['simai.composition'].loss_code_meanings[code], code);
});

test('item 4, before/after: mirai:fields stays valid and gives the notice extension_superseded; other keys do not', () => {
  const page = (extensions) => ({ schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content', root: { id: 'root', type: 'content.document', slots: { default: [{ id: 'a', type: 'content.paragraph', data: { content: [{ type: 'text', value: 'x' }] }, ...(extensions ? { extensions } : {}) }] } } });
  assert.deepEqual(validate(page()), { valid: true, diagnostics: [] }, 'before: no extension, no notice');
  const superseded = validate(page({ 'mirai:fields': [{ run: 0, ref: 'a', missing: false }] }));
  assert.equal(superseded.valid, true);
  assert.deepEqual(superseded.diagnostics, []);
  assert.deepEqual(superseded.notices.map(({ code, pointer, node, sunset }) => [code, pointer, node, sunset]), [['extension_superseded', '/root/slots/default/0/extensions/mirai:fields', 'a', '2027-03-31']]);
  assert.equal(validate(page({ 'mirai:slot': 'x' })).notices, undefined);
  const listed = STANDARD.extensions['simai.composition'].superseded_extensions;
  assert.deepEqual(listed.map(({ key, sunset, notice }) => [key, sunset, notice]), [['mirai:fields', '2027-03-31', 'extension_superseded']]);
  assert.ok(cases.some(({ id, expect }) => id === 'extension-superseded' && expect.valid && expect.diagnostics.length === 0));
});

test('item 5 and the edition: content.foreign\'s data schema is its registry entry; 1.2.0 pins kit 3.2.0 and changes no Document contract', () => {
  const foreign = BUILTIN_TYPE_MANIFESTS.find(({ type }) => type === 'content.foreign');
  assert.equal(foreign.version, '1.1.0');
  assert.deepEqual(foreign.data_schema.required, ['source', 'raw']);
  assert.deepEqual(Object.keys(foreign.data_schema.properties), ['source', 'raw', 'hash', 'text']);
  assert.ok(JSON.stringify(json('src/core/contracts/composition-types.v1.json')).includes('"text":{"maxLength":200000,"minLength":1,"type":"string"}'), 'the shipped registry carries text');
  assert.match(STANDARD.requirements.find(({ id }) => id === 'foreign-block').guidance, /composition-types\.v1\.json.*content\.foreign/u);
  assert.equal(STANDARD.version, '1.2.0');
  const said = (id) => STANDARD.requirements.find((entry) => entry.id === id).text;
  assert.match(said('losses-are-reported'), /pointer.*node.*2027-06-30/su);
  assert.match(said('media-by-reference'), /hand-off \{composition, media, assets\}/u);
  assert.match(said('versioning'), /superseded.*extension_superseded/su);
  const previous = json('contracts/standards/history/simai.composition/1.1.0/standard.json');
  const uses = (standard, id) => standard.uses.find((entry) => entry.id === id);
  for (const id of ['simai.framework.composition-recipe', 'simai.framework.composition-type-manifest']) assert.deepEqual(uses(STANDARD, id), uses(previous, id), `${id} unchanged`);
  assert.equal(uses(STANDARD, 'simai.composition.structured-content-conformance').version, '3.2.0');
  // The kit moved on to 4.0.0 (edition 1.3.0), 5.0.0 (edition 1.4.0, three
  // cases added), 6.0.0 (edition 1.5.0: content.table 1.4.0) and 6.1.0 (edition 1.6.0: content.step 1.4.0, three cases
  // added); the copy 1.2.0 pins is still readable, and every case it names is
  // still in the live kit, at the same type versions but content.table's and content.step's.
  const pinned = json('contracts/standards/pinned/structured-content-conformance-3.2.0.manifest.json');
  assert.equal(pinned.version, '3.2.0');
  for (const id of pinned.cases) assert.ok(manifest.cases.includes(id), id);
  // content.table moved on to 1.4.0 with kit 6.0.0 (edition 1.5.0), content.step with kit 6.1.0 (edition 1.6.0).
  assert.deepEqual({ ...pinned.types, 'content.table': manifest.types['content.table'], 'content.step': '1.4.0' }, manifest.types);
  assert.equal(pinned.types['content.step'], '1.3.0');
  const report = STANDARD.extensions['simai.composition'].report;
  assert.deepEqual(report.path, { status: 'deprecated', since: '1.2.0', removal: '2.0.0', not_before: '2027-06-30', by: 'pointer and node' });
  const files = json('src/core/passports/core.runtime.json').files;
  for (const file of ['src/core/contracts/composition-loss.v1.schema.json', 'src/core/contracts/composition-media-handoff.v1.schema.json']) assert.ok(files.includes(file), file);
  assert.equal(STANDARD.extensions['simai.composition'].media.handoff.schema, 'distr/core/contracts/composition-media-handoff.v1.schema.json');
});

test('item 5 C, before/after: content.foreign 1.1.0 text is drawn and written in place of raw, reported form_normalized; 1.0.0 blocks behave as before', async () => {
  const raw = '{"id":"f1","type":"paragraph","data":{"text":"A <b>bold</b> sentence."}}';
  const page = (data) => ({ schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content', root: { id: 'root', type: 'content.document', slots: { default: [{ id: 'f1', type: 'content.foreign', data: { source: 'editorjs', raw, ...data } }] } } });
  // Before: no text, nothing drawn, the carrier in Markdown.
  const plain = await render(page({}));
  assert.equal(plain.html, '<article data-sf-composition-id="root"></article>');
  assert.deepEqual(plain.notices.map(({ code }) => code), ['preserved_not_shown']);
  assert.match((await toMarkdown(page({}))).value, /^:::preserved \{source=editorjs\}/u);
  // After: the text, escaped; raw never reaches the page.
  const text = 'A bold sentence <i>.\n\nSecond\nline.';
  assert.deepEqual(validate(page({ text })), { valid: true, diagnostics: [] });
  const drawn = await render(page({ text }));
  assert.equal(drawn.html, '<article data-sf-composition-id="root"><div data-sf-foreign-text="editorjs" data-sf-composition-id="f1"><p>A bold sentence &lt;i&gt;.</p><p>Second<br>line.</p></div></article>');
  assert.doesNotMatch(drawn.html, /<b>/u);
  assert.deepEqual(drawn.notices.map(({ code, pointer, node }) => [code, pointer, node]), [['form_normalized', '/root/slots/default/0/data/text', 'f1']]);
  const written = await toMarkdown(page({ text }));
  assert.equal(written.value, 'A bold sentence \\<i>.\n\nSecond\\\nline.\n');
  assert.deepEqual(written.losses.filter(({ code }) => code !== 'not_expressible').map(({ code, pointer }) => [code, pointer]), [['form_normalized', '/root/slots/default/0/data/text']]);
  // hash stays over raw: the same with or without text.
  assert.equal((await normalize(page({ text }))).document.root.slots.default[0].data.hash, (await normalize(page({}))).document.root.slots.default[0].data.hash);
  // An editor still shows the inert plate; an empty text is refused.
  assert.match((await render(page({ text }), { options: { unknown: 'placeholder' } })).html, /sf-composition-unknown/u);
  assert.deepEqual(validate(page({ text: '' })).diagnostics.map(({ code, pointer }) => [code, pointer]), [['schema_min_length', '/root/slots/default/0/data/text']]);
});
