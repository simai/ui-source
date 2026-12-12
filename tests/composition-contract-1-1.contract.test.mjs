// Composition contract edition 1.1 (2026-12-04, additive): the form field,
// signatures and seals, the page break and page settings, table column
// widths, the media resolution rule, the new loss codes, strike in the
// schema and the type registry in the distribution. Requested by Mirai24 for
// its server export (DEV letter msg-f6a5eb0b25c24226a631).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import './support/russian-language-file.mjs';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { render, validate } from '../src/core/js/composition/index.mjs';
import { fromMarkdown, toMarkdown } from '../src/core/js/composition/markdown.mjs';
import { toHtml } from '../src/core/js/composition/html-value.mjs';
import { toEditorJs } from '../src/core/js/composition/editorjs.mjs';
import { INLINE_MODEL_VERSION, INLINE_OBJECT, inlineLength, isInlineField, normalizeInline, replaceRange, setLink, sliceInline, toggleMark } from '../src/core/js/composition/inline-model.mjs';

const json = (relative) => JSON.parse(readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8'));
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const field = (ref, extra = {}) => ({ type: 'field', ref, ...extra });
const doc = (blocks, data) => ({
  schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content',
  root: { id: 'r', type: 'content.document', ...(data ? { data } : {}), slots: { default: blocks } },
});
const paragraph = (...content) => ({ id: 'p', type: 'content.paragraph', data: { content } });
const codes = (list) => list.map(({ code }) => code);
const types = new Map(BUILTIN_TYPE_MANIFESTS.map((manifest) => [manifest.type, manifest]));

test('item 1: the form field is inline model 1.4.0, valid in every inline field, refused inside a link or without a ref', () => {
  assert.equal(INLINE_MODEL_VERSION, '1.4.0');
  const filled = field('customer.name', { value: 'Romashka LLC', marks: ['strong'] });
  const missing = field('customer.inn', { label: 'INN' });
  assert.ok(isInlineField(filled) && isInlineField(missing) && isInlineField(field('a/b:c-d_1')));
  assert.deepEqual(validate(doc([paragraph(text('Customer: '), filled, text(', '), missing)])), { valid: true, diagnostics: [] });
  // Every type with an inline field takes it (the same inline schema).
  const everywhere = doc([
    { id: 'h', type: 'content.heading', data: { content: [field('a', { value: 'x' })] } },
    { id: 'l', type: 'content.list', slots: { items: [{ id: 'li', type: 'content.list-item', data: { content: [field('b')] } }] } },
    { id: 't', type: 'content.table', data: { caption: [field('c')], rows: [[[field('d', { value: '1' })]]] } },
    { id: 'w', type: 'content.alert', data: { title: [field('e')] } },
    { id: 'f', type: 'content.figure', data: { src: '/a.png', alt: '', caption: [field('f')] } },
  ]);
  assert.deepEqual(validate(everywhere).diagnostics, []);
  for (const bad of [field('two words'), { type: 'field', value: 'x' }, field('a', { value: '' }), field('a', { marks: ['underline'] }), field('a', { style: 'x' })]) {
    assert.equal(validate(doc([paragraph(bad)])).valid, false, JSON.stringify(bad));
  }
  assert.equal(validate(doc([paragraph({ type: 'link', href: '/a', children: [field('a', { value: 'x' })] })])).valid, false, 'never inside a link');
  // An extension key rides with the field.
  assert.deepEqual(validate(doc([paragraph(field('a', { value: 'x', source: 'crm' }))])).diagnostics, []);
});

test('item 1: a field is an atom: one caret stop, kept by every operation, never linked, its marks its own', () => {
  const content = [text('Sum '), field('total', { value: '100', marks: ['strong'] }), text(' rub')];
  assert.deepEqual(normalizeInline(content), content);
  assert.equal(inlineLength(content), 4 + 1 + 4);
  assert.deepEqual(toggleMark(content, 0, 9, 'em').find(({ type }) => type === 'field'), content[1], 'a mark over the range leaves the field as it was');
  const linked = setLink(content, 0, 9, '/x');
  assert.deepEqual(linked.filter(({ type }) => type === 'field'), [content[1]], 'the link stops on each side of the field');
  assert.ok(linked.every((entry) => entry.type !== 'link' || entry.children.every(({ type }) => type !== 'field')));
  assert.deepEqual(sliceInline(content, 4, 5), [content[1]]);
  assert.deepEqual(replaceRange(content, 0, 4, [{ text: 'Total ', marks: [], href: null }]), [text('Total '), content[1], text(' rub')]);
  assert.equal(INLINE_OBJECT.length, 1);
});

test('item 1: render draws the value, a missing field its label or a blank, marked missing', async () => {
  const { html, diagnostics } = await render(doc([paragraph(field('a', { value: 'V&1', marks: ['strong'] }), field('b', { label: 'Name' }), field('c'))]));
  assert.deepEqual(diagnostics, []);
  assert.match(html, /<span data-sf-field="a"><strong>V&amp;1<\/strong><\/span>/u);
  assert.match(html, /<span class="color-on-surface-variant" data-sf-field="b" data-sf-field-missing="">Name<\/span>/u);
  assert.match(html, /<span class="color-on-surface-variant" data-sf-field="c" data-sf-field-missing="">________<\/span>/u);
});

test('item 2: content.signatures holds parties with role, name, position, date, signature and seal', async () => {
  const manifest = types.get('content.signatures');
  assert.equal(manifest.version, '1.0.0');
  assert.deepEqual(Object.keys(manifest.data_schema.properties).sort(), ['parties', 'title']);
  assert.deepEqual(Object.keys(manifest.data_schema.properties.parties.items.properties).sort(), ['date', 'name', 'position', 'role', 'seal', 'signature']);
  const block = { id: 's', type: 'content.signatures', data: { parties: [
    { role: 'Supplier', name: [text('A. Ivanov')], position: [text('Director')], date: [field('signed', { value: '04.12.2026' })], signature: { src: 'media:sig-1', alt: 'Signature' }, seal: { src: '/seal.png', alt: 'Seal' } },
    { role: 'Customer', name: [field('customer.signer')] },
  ] } };
  assert.deepEqual(validate(doc([block])).diagnostics, []);
  // The host resolves the media reference.
  const resolved = await render(doc([block]), { media: async (ref) => (ref === 'media:sig-1' ? '/files/sig-1.png' : null) });
  assert.deepEqual(resolved.diagnostics, []);
  assert.match(resolved.html, /<img src="\/files\/sig-1\.png" alt="Signature" height="64" loading="lazy" decoding="async" data-sf-signature-signature="">/u);
  assert.match(resolved.html, /<img src="\/seal\.png" alt="Seal"[^>]*data-sf-signature-seal="">/u);
  assert.match(resolved.html, /<div class="weight-medium">Customer<\/div>/u);
  // Without an address its place stays and render reports it.
  const unresolved = await render(doc([block]));
  assert.deepEqual(codes(unresolved.diagnostics), ['media_unresolved']);
  assert.equal(unresolved.diagnostics[0].path, 'node:s.data.parties[0].signature.src');
  assert.match(unresolved.html, /data-sf-media-unresolved="media:sig-1"/u);
  // A resolved address is held to the URL rule.
  const unsafe = await render(doc([block]), { media: async () => 'javascript:alert(1)' });
  assert.deepEqual(codes(unsafe.diagnostics), ['unsafe_url']);
  assert.doesNotMatch(unsafe.html, /javascript:/u);
  // An empty party is refused, by the registry's schema itself.
  assert.deepEqual(codes(validate(doc([{ id: 's', type: 'content.signatures', data: { parties: [{}] } }])).diagnostics), ['schema_min_properties']);
  // A link in a party's name follows the URL rule too.
  const badLink = { ...block, data: { parties: [{ role: 'A', name: [{ type: 'link', href: 'javascript:x()', children: [text('x')] }] }] } };
  assert.deepEqual(codes(validate(doc([badLink])).diagnostics), ['unsafe_url']);
});

test('item 3: content.page-break and the page settings of content.document', async () => {
  assert.equal(types.get('content.page-break').version, '1.0.0');
  assert.equal(types.get('content.document').version, '1.1.0');
  const page = { size: 'A4', orientation: 'landscape', margins: { top: 20, right: 10, bottom: 20, left: 30 } };
  const document = doc([paragraph(text('a')), { id: 'pb', type: 'content.page-break' }, { ...paragraph(text('b')), id: 'p2' }], { title: 'Act', page });
  assert.deepEqual(validate(document).diagnostics, []);
  const { html } = await render(document);
  assert.match(html, /<div data-sf-page-break="" aria-hidden="true" hidden data-sf-composition-id="pb"><\/div>/u);
  assert.doesNotMatch(html, /style=/u);
  for (const bad of [{ size: 'B5' }, { orientation: 'up' }, { margins: { top: 101 } }, { margins: { top: 1.5 } }, { gutter: 5 }]) {
    assert.equal(validate(doc([], { page: bad })).valid, false, JSON.stringify(bad));
  }
});

test('item 4: content.table widths are relative weights 1-100, read by paged outputs, not drawn as style', async () => {
  const table = types.get('content.table');
  // 1.3.0 took widths; 1.4.0 (edition 1.5) merged cells and the look.
  assert.equal(table.version, '1.4.0');
  const rows = [[[text('a')], [text('b')]]];
  assert.deepEqual(validate(doc([{ id: 't', type: 'content.table', props: { widths: [70, 30] }, data: { rows } }])).diagnostics, []);
  // One width per column: the longest row's cell count.
  assert.deepEqual(codes(validate(doc([{ id: 't', type: 'content.table', props: { widths: [100] }, data: { rows } }])).diagnostics), ['table_widths_count']);
  assert.deepEqual(codes(validate(doc([{ id: 't', type: 'content.table', props: { widths: [1, 2, 3] }, data: { rows } }])).diagnostics), ['table_widths_count']);
  for (const widths of [[0], [101], [1.5], [], Array(51).fill(1)]) {
    assert.equal(validate(doc([{ id: 't', type: 'content.table', props: { widths }, data: { rows } }])).valid, false, JSON.stringify(widths));
  }
  const { html } = await render(doc([{ id: 't', type: 'content.table', props: { widths: [70, 30] }, data: { rows } }]));
  assert.doesNotMatch(html, /style=|width/u);
});

test('item 5 and 6: no media bytes; media references resolved by the host; the four loss codes in the guarantee table', async () => {
  for (const block of [
    { id: 'f', type: 'content.figure', data: { src: 'data:image/png;base64,iVBORw0KGgo=', alt: '' } },
    { id: 's', type: 'content.signatures', data: { parties: [{ seal: { src: 'data:image/png;base64,iVBORw0KGgo=' } }] } },
  ]) assert.ok(codes(validate(doc([block])).diagnostics).includes('unsafe_url'), block.type);
  // The signature's registry schema refuses it too (schema_pattern), beside the URL rule.
  assert.deepEqual(codes(validate(doc([{ id: 's', type: 'content.signatures', data: { parties: [{ seal: { src: 'data:image/png;base64,iVBORw0KGgo=' } }] } }])).diagnostics).sort(), ['schema_pattern', 'unsafe_url']);
  const standard = json('contracts/standards/history/simai.composition/1.1.0/standard.json');
  assert.equal(standard.version, '1.1.0');
  const extension = standard.extensions['simai.composition'];
  assert.equal(extension.inline_model, '1.4.0');
  for (const code of ['media_unresolved', 'asset_unresolved', 'field_missing', 'not_expressible']) {
    assert.ok(extension.loss_codes.includes(code), code);
    assert.ok(extension.loss_code_meanings[code], code);
  }
  assert.deepEqual(extension.media.fields, ['content.figure.data.src', 'content.media.data.src', 'content.file.data.href', 'content.signatures.data.parties[].signature.src', 'content.signatures.data.parties[].seal.src']);
  assert.ok(standard.requirements.some(({ id }) => id === 'media-by-reference'));
  // The 1.0.0 edition keeps its bytes in history.
  assert.equal(json('contracts/standards/history/simai.composition/1.0.0/standard.json').version, '1.0.0');
});

test('item 7: strike is in the schema of every inline field and of the form field', () => {
  const inlineSchemas = [];
  const visit = (schema) => {
    if (!schema || typeof schema !== 'object') return;
    if (Array.isArray(schema)) { schema.forEach(visit); return; }
    if (schema.properties?.marks) inlineSchemas.push(schema.properties.marks);
    Object.values(schema).forEach(visit);
  };
  for (const manifest of BUILTIN_TYPE_MANIFESTS.filter(({ type }) => type.startsWith('content.'))) visit(manifest.data_schema);
  assert.ok(inlineSchemas.length > 20);
  for (const marks of inlineSchemas) assert.deepEqual(marks.items.enum, ['strong', 'em', 'code', 'strike']);
});

test('item 8: the type registry and the Document schema ship in the distribution, and the registry validates node data alone', () => {
  const passport = json('src/core/passports/core.runtime.json');
  const files = JSON.stringify(passport);
  assert.ok(files.includes('src/core/contracts/composition-types.v1.json'));
  assert.ok(files.includes('src/core/contracts/composition-document.v1.schema.json'));
  const registry = json('src/core/contracts/composition-types.v1.json');
  const entries = new Map(registry.entries.map((entry) => [entry.type, entry]));
  for (const type of ['content.signatures', 'content.page-break']) assert.ok(entries.has(type), type);
  assert.deepEqual(entries.get('content.table').props_schema.properties.widths.items, { maximum: 100, minimum: 1, type: 'integer' });
  // A host validating with the registry alone refuses data:, javascript: and vbscript: pictures in signatures.
  const party = entries.get('content.signatures').data_schema.properties.parties.items;
  assert.equal(party.minProperties, 1);
  for (const key of ['signature', 'seal']) {
    const pattern = new RegExp(party.properties[key].properties.src.pattern, 'u');
    for (const bad of ['data:image/png;base64,AA', 'DATA:x', ' javascript:alert(1)', 'JavaScript:x', 'vbscript:x']) assert.equal(pattern.test(bad), false, bad);
    for (const good of ['/sign/a.png', 'https://example.com/a.png', 'media:sig-1', './a.png']) assert.equal(pattern.test(good), true, good);
  }
  assert.ok(entries.get('content.paragraph').data_schema.properties.content.items.oneOf.some((branch) => branch.properties?.type?.const === 'field'));
  const standard = json('contracts/standards/history/simai.composition/1.1.0/standard.json');
  assert.equal(standard.extensions['simai.composition'].registry.distribution, 'distr/core/contracts/composition-types.v1.json');
});

test('toMarkdown keeps in step: fields, page break, page settings, widths and signatures are written or reported', async () => {
  const document = doc([
    paragraph(text('Customer: '), field('customer.name', { value: 'Romashka' }), text(', INN '), field('customer.inn', { label: 'INN' }), text(', date '), field('signed')),
    { id: 't', type: 'content.table', props: { widths: [70, 30] }, data: { rows: [[[text('a')], [text('b')]]] } },
    { id: 'pb', type: 'content.page-break' },
    { id: 's', type: 'content.signatures', data: { parties: [{ role: 'Supplier', name: [text('A. Ivanov')], signature: { src: 'media:sig-1', alt: 'Signature' } }] } },
  ], { page: { size: 'A4' } });
  const { value, losses } = await toMarkdown(document);
  assert.equal(value, 'Customer: Romashka, INN INN, date \\_\\_\\_\\_\\_\\_\\_\\_\n\n| a | b |\n| --- | --- |\n\n**Supplier**\\\nA. Ivanov\n\n![Signature](media:sig-1)\n');
  const by = (code) => losses.filter((loss) => loss.code === code).map(({ path, what }) => `${path} ${what}`);
  assert.deepEqual(by('field_missing'), [
    '$.root.slots.default[0].data.content[3] form field customer.inn is not filled: written as its label',
    '$.root.slots.default[0].data.content[5] form field signed is not filled: written as a blank',
  ]);
  const expressible = by('not_expressible');
  for (const what of ['$.root.data.page document page', '$.root.slots.default[0].data.content[1] form field customer.name: written as its value', '$.root.slots.default[1].props.widths table widths', '$.root.slots.default[2] page break']) {
    assert.ok(expressible.includes(what), what);
  }
  assert.ok(expressible.some((entry) => entry.startsWith('$.root.slots.default[3] signatures')));
  // Without a media option a reference is still never silent (media-by-reference, must).
  assert.deepEqual(by('media_unresolved'), ['$.root.slots.default[3].data.parties[0].signature.src media reference media:sig-1: no media option resolves it; written as the reference']);
  const figure = await toMarkdown(doc([{ id: 'f', type: 'content.figure', data: { src: 'media:img-1', alt: 'a' } }]));
  assert.equal(figure.value, '![a](media:img-1)\n');
  assert.deepEqual(figure.losses.filter(({ code }) => code === 'media_unresolved').map(({ path }) => path), ['$.root.slots.default[0].data.src']);
  // With the host's media option a reference is written as its address, or reported.
  const resolved = await toMarkdown(document, { media: async () => '/files/sig-1.png' });
  assert.match(resolved.value, /!\[Signature\]\(\/files\/sig-1\.png\)/u);
  // What it writes reads back as Markdown blocks.
  const back = await fromMarkdown(resolved.value);
  assert.deepEqual(back.value.root.slots.default.map(({ type }) => type), ['content.paragraph', 'content.table', 'content.paragraph', 'content.figure']);
  assert.deepEqual(resolved.losses.filter(({ code }) => code === 'media_unresolved'), []);
  const missing = await toMarkdown(document, { media: async () => null });
  assert.deepEqual(missing.losses.filter(({ code }) => code === 'media_unresolved').map(({ path }) => path), ['$.root.slots.default[3].data.parties[0].signature.src']);
  assert.match(missing.value, /!\[Signature\]\(media:sig-1\)/u);
});

test('the html@1 value has no place for a field: its text is written and the field reported', () => {
  const { value, losses } = toHtml(doc([paragraph(text('a '), field('x', { value: 'v' }), text(' '), field('y'))]));
  assert.equal(value, '<p>a v ________</p>');
  assert.deepEqual(losses.map(({ code }) => code), ['not_expressible', 'field_missing']);
});

test('toEditorJs reports what the document holds outside its blocks: the title and the page settings', async () => {
  const { losses } = await toEditorJs(doc([paragraph(text('a'))], { title: 'Act', page: { size: 'A4' } }));
  assert.deepEqual(losses.filter(({ path }) => path.startsWith('$.root.data')).map(({ code, path, what }) => `${code} ${path} ${what}`), [
    'not_expressible $.root.data.title document title',
    'not_expressible $.root.data.page document page',
  ]);
});
