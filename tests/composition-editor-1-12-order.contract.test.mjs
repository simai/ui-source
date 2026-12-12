import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import './support/russian-language-file.mjs';

import { BUILTIN_EDITOR_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { catalogue, createRegistry, render, validate, validateEditorManifest, projectEditorFields } from '../src/core/js/composition/index.mjs';
import { parseFieldSubmission, renderFieldFallback, resolveFieldKind, validateFieldKinds, validateFieldValue } from '../src/core/js/composition/fields.mjs';

// The ui-editor 1.12.0 usability pass ordered three Framework fixes
// (ui-editor docs/studies/scenarios-1.12/README.ru.md, findings 2, 6 and 7;
// core.runtime 1.86.0): distinct catalogue names, the file's address declared
// as media, and no reference text from an empty file on a page.

const SOURCE = new URL('../src/core/js/lang/editor/', import.meta.url);
const BUILT = new URL('../src/core/lang/', import.meta.url);
const LANGUAGES = readdirSync(SOURCE).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length)).sort();
const TYPE_WORD = 'sf.composition.catalogue.type.';
const wordsOf = (language) => JSON.parse(readFileSync(new URL(`${language}.json`, SOURCE), 'utf8')).runtime;

const documentOf = (...blocks) => ({
  schema: 'simai.composition.document',
  schema_version: 1,
  id: 'doc',
  profile: 'structured-content',
  root: { id: 'root', type: 'content.document', slots: { default: blocks } },
});
const inner = (html) => html.replace(/^<article data-sf-composition-id="root">/u, '').replace(/<\/article>$/u, '');

test('finding 6: no two catalogue types share a name in any registered language', () => {
  assert.deepEqual(LANGUAGES, ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt-br', 'ru', 'zh-hans']);
  for (const language of LANGUAGES) {
    const words = Object.entries(wordsOf(language)).filter(([key]) => key.startsWith(TYPE_WORD));
    assert.ok(words.length >= 14, language);
    const seen = new Map();
    for (const [key, value] of words) {
      const name = value.trim().toLocaleLowerCase(language);
      assert.ok(!seen.has(name), `${language}: ${key} and ${seen.get(name)} are both «${value}»`);
      seen.set(name, key);
    }
  }
});

test('finding 6: form.select and layout.grid say what they are, and the shipped packs agree', () => {
  const expected = {
    en: ['Dropdown list', 'Block grid'],
    ru: ['Выпадающий список', 'Сетка блоков'],
    de: ['Dropdown-Liste', 'Blockraster'],
    fr: ['Liste déroulante', 'Grille de blocs'],
    es: ['Lista desplegable', 'Cuadrícula de bloques'],
    it: ['Elenco a discesa', 'Griglia di blocchi'],
    'pt-br': ['Lista suspensa', 'Grade de blocos'],
    ja: ['ドロップダウンリスト', 'ブロックグリッド'],
    ko: ['드롭다운 목록', '블록 그리드'],
    'zh-hans': ['下拉列表', '区块网格'],
    ar: ['قائمة منسدلة', 'شبكة كتل'],
  };
  assert.deepEqual(Object.keys(expected).sort(), LANGUAGES);
  for (const [language, [select, grid]] of Object.entries(expected)) {
    const words = wordsOf(language);
    assert.equal(words[`${TYPE_WORD}form_select`], select, language);
    assert.equal(words[`${TYPE_WORD}layout_grid`], grid, language);
    if (language === 'en') continue;
    // The part a page fetches (core/lang/<code>/editor.json) carries the same words.
    const pack = JSON.parse(readFileSync(new URL(`${language}/editor.json`, BUILT), 'utf8'));
    const shipped = pack.words?.['sf-composition'];
    assert.ok(shipped, `${language} pack`);
    assert.equal(shipped[`${TYPE_WORD}form_select`], select, `${language} pack`);
    assert.equal(shipped[`${TYPE_WORD}layout_grid`], grid, `${language} pack`);
  }
  // The catalogue still offers both under their keys; only the shown word changed.
  const items = catalogue(createRegistry()).entries;
  const byType = Object.fromEntries(items.map((item) => [item.type, item]));
  assert.equal(byType['form.select']?.label_key, `${TYPE_WORD}form_select`);
  assert.equal(byType['layout.grid']?.label_key, `${TYPE_WORD}layout_grid`);
  assert.ok(byType['content.grid'] && byType['content.list'], 'content.grid and content.list are still offered');
});

test('finding 7: the file\'s href is declared media, and a plain address stays valid', async () => {
  const registry = createRegistry();
  const file = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.file');
  const href = file.fields.find((entry) => entry.key === 'href');
  assert.deepEqual(href.property, { type: 'string', version: 2, format: 'media' });
  assert.deepEqual(validateEditorManifest(file, registry.types.get('content.file'), { types: registry.types }), { valid: true, diagnostics: [], warnings: [] });
  // Any other format is refused; a field without one is read as before.
  const odd = structuredClone(file);
  odd.fields.find((entry) => entry.key === 'href').property.format = 'image';
  assert.deepEqual(validateEditorManifest(odd, registry.types.get('content.file'), { types: registry.types }).diagnostics.map(({ code }) => code), ['editor_property_format_unknown']);
  const plain = structuredClone(file);
  delete plain.fields.find((entry) => entry.key === 'href').property.format;
  assert.equal(validateEditorManifest(plain, registry.types.get('content.file'), { types: registry.types }).valid, true);
  // An old Document: a plain address in href loads and draws its link, on a page and for an editor.
  const stored = documentOf({ id: 'fl', type: 'content.file', data: { href: '/files/report.pdf', label: 'Report' } }, { id: 'f2', type: 'content.file', data: { href: 'https://cdn.example/a/Price%20list.xlsx' } });
  assert.deepEqual(validate(stored).diagnostics, []);
  for (const options of [{}, { editing: true }]) {
    const drawn = await render(stored, { options });
    assert.deepEqual(drawn.diagnostics, [], JSON.stringify(options));
    assert.match(drawn.html, /<a class="sf-download-file" href="\/files\/report\.pdf" download[^>]*data-sf-composition-id="fl">.*>Report<\/span>/u);
    assert.match(drawn.html, /<a class="sf-download-file" href="https:\/\/cdn\.example\/a\/Price%20list\.xlsx" download[^>]*>.*>Price list\.xlsx<\/span>/u);
  }
});

test('finding 2: an empty file prints nothing from its reference on a page', async () => {
  const stored = documentOf(
    { id: 'empty', type: 'content.file', data: { href: 'media:unfilled' } },
    { id: 'named', type: 'content.file', data: { href: 'media:42', label: 'Act.pdf', mime: 'application/pdf' } },
  );
  assert.deepEqual(validate(stored).diagnostics, []);
  for (const context of [{}, { media: () => null }]) {
    const page = await render(stored, context);
    assert.deepEqual(page.diagnostics.map(({ code, reference }) => `${code} ${reference}`), ['media_unresolved media:unfilled', 'media_unresolved media:42']);
    const body = inner(page.html);
    // No element at all (desk R1/R2): no flow child, no grid cell.
    assert.ok(body.startsWith('<span class="sf-download-file" aria-disabled="true" data-sf-media-unresolved="media:42"'), body);
    assert.doesNotMatch(body, /data-sf-composition-id="empty"|media:unfilled/u, body);
    // What a reader sees: the text between the tags.
    const visible = body.replace(/<[^>]*>/gu, ' ');
    assert.doesNotMatch(visible, /media:|unfilled/u, visible);
    assert.match(visible, /Act\.pdf/u, 'a labelled file still names itself');
  }
  // For an editor: the row and its icon stay, with an empty name, for the editor to fill.
  const editing = await render(stored, { options: { editing: true } });
  assert.match(editing.html, /<span class="sf-download-file" aria-disabled="true" data-sf-media-unresolved="media:unfilled"[^>]*data-sf-composition-id="empty"[^>]*>.*<span class="sf-download-file__name sf-download-file-file-name"><\/span>/u);
  assert.doesNotMatch(editing.html.replace(/<[^>]*>/gu, ' '), /media:/u);
});

// Round 2 (desk R2): a grid gives no cell to a child that prints nothing.
test('round 2: layout.grid and content.grid skip a child that prints nothing', async () => {
  const say = (value) => ({ id: `p-${value}`, type: 'content.paragraph', data: { content: [{ type: 'text', value }] } });
  const children = () => [
    { id: 'e', type: 'content.file', data: { href: 'media:unfilled' } },
    { id: 'b', type: 'content.paragraph', data: { content: [] } },
    say('One'),
    say('Two'),
  ];
  const documents = [
    documentOf({ id: 'g', type: 'content.grid', props: { columns: 3 }, slots: { default: children() } }),
    { schema: 'simai.composition.document', schema_version: 1, id: 'doc', profile: 'ui-layout', root: { id: 'root', type: 'layout.section', slots: { default: [{ id: 'g', type: 'layout.grid', slots: { default: children() } }] } } },
  ];
  for (const stored of documents) {
    assert.deepEqual(validate(stored).diagnostics, [], stored.profile);
    const page = await render(stored, {});
    assert.equal((page.html.match(/<div class="min-w-0">/gu) || []).length, 2, page.html);
    assert.doesNotMatch(page.html, /<div class="min-w-0"><\/div>/u);
    // For an editor every child keeps its cell.
    const editing = await render(stored, { options: { editing: true } });
    assert.equal((editing.html.match(/<div class="min-w-0">/gu) || []).length, 4, editing.html);
  }
});

// Round 2 (desk R3): no Framework catalogue word in English is the host's «Text area» (layout.area).
test('round 2: form.textarea is «Multiline field» in English, distinct from layout.area', async () => {
  const flat = wordsOf('en');
  assert.equal(flat['sf.composition.catalogue.type.form_textarea'], 'Multiline field');
  const types = Object.entries(flat).filter(([key]) => key.startsWith('sf.composition.catalogue.type.')).map(([, value]) => value);
  assert.ok(!types.includes('Text area'), types.join(', '));
});

// Round 2 (UI Editor msg-c0a48640): content.table offers align and widths per column.
test('round 2: content.table editor fields align and widths, each column', async () => {
  const manifest = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.table');
  const align = manifest.fields.find((field) => field.key === 'align');
  const widths = manifest.fields.find((field) => field.key === 'widths');
  assert.deepEqual([align.plane, align.target, align.group, align.each, align.choices, align.quick ?? false], ['props', 'align', 'basic', 'column', ['start', 'center', 'end'], false]);
  assert.deepEqual([widths.plane, widths.target, widths.group, widths.each, widths.constraints], ['props', 'widths', 'basic', 'column', { min: 1, max: 100 }]);
  assert.equal(resolveFieldKind(align).kind, 'choice');
  assert.equal(resolveFieldKind(widths).kind, 'integer');
  assert.deepEqual(validateFieldValue(align, ['start', 'end']), []);
  assert.equal(validateFieldValue(align, ['left'])[0].code, 'field_value_choice');
  assert.deepEqual(validateFieldValue(widths, [30, 70]), []);
  assert.equal(validateFieldValue(widths, [0])[0].code, 'field_value_range');
  // A scalar is one value for every column (round 3 compatibility rule).
  assert.deepEqual(validateFieldValue(widths, 30), []);
  assert.equal(parseFieldSubmission(align, 'start').error.code, 'field_submission_unsupported');
  assert.equal(renderFieldFallback(widths, { instance: 't' }), '');
  const table = createRegistry().types.get('content.table');
  const checked = validateEditorManifest(manifest, table);
  assert.deepEqual(checked.diagnostics, []);
  assert.deepEqual(validateFieldKinds(manifest), []);
  const node = { id: 't', type: 'content.table', props: { align: ['start', 'end'], widths: [40, 60] }, data: { rows: [['a', 'b']] } };
  const projected = projectEditorFields(manifest, table, node);
  assert.deepEqual(projected.diagnostics, []);
  assert.deepEqual(projected.fields.find((field) => field.key === 'align').value, ['start', 'end']);
  // each needs a table field and an array prop.
  const broken = { ...manifest, fields: manifest.fields.filter((field) => field.key !== 'rows') };
  assert.ok(validateEditorManifest(broken, table).diagnostics.some((entry) => entry.code === 'editor_each_no_table'));
  for (const language of ['en', 'ru']) {
    const flat = wordsOf(language);
    for (const key of ['align', 'align_help', 'align.start', 'align.center', 'align.end', 'widths', 'widths_help']) assert.ok(flat[`sf.composition.content_table.${key}`], `${language} ${key}`);
  }
});

// Round 3 (desk return on ff79bb1c2): each only on a choice or an integer, beside a table field.
test('round 3: each is refused on the table\'s rows and on any kind but choice and integer, by both validators', () => {
  const table = createRegistry().types.get('content.table');
  const manifest = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.table');
  const withEach = (key) => ({ ...manifest, fields: manifest.fields.map((field) => (field.key === key ? { ...field, each: 'column' } : field)) });
  // The table's own rows (table@1): the desk's case.
  const rows = withEach('rows');
  assert.ok(validateEditorManifest(rows, table).diagnostics.some((entry) => entry.code === 'editor_each_kind' && /table/u.test(entry.message)), JSON.stringify(validateEditorManifest(rows, table).diagnostics));
  assert.ok(validateFieldKinds(rows).some((entry) => entry.code === 'field_each_kind' && entry.path === '$.fields[0].each'), JSON.stringify(validateFieldKinds(rows)));
  // A text run in place (the caption) and a choice kept for a later check.
  const caption = withEach('caption');
  assert.ok(validateEditorManifest(caption, table).diagnostics.some((entry) => entry.code === 'editor_each_kind'));
  assert.ok(validateFieldKinds(caption).some((entry) => entry.code === 'field_each_kind'));
  // A plain text field and a toggle elsewhere: refused by kind in both.
  const file = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.file');
  const label = { ...file, fields: file.fields.map((field) => (field.key === 'label' ? { ...field, each: 'column' } : field)) };
  assert.ok(validateEditorManifest(label, createRegistry().types.get('content.file')).diagnostics.some((entry) => entry.code === 'editor_each_kind'));
  assert.ok(validateFieldKinds(label).some((entry) => entry.code === 'field_each_kind'));
  // A choice beside no table: refused for the table, not for its kind.
  const header = { ...manifest, fields: manifest.fields.filter((field) => field.key !== 'rows') };
  const codes = validateEditorManifest(header, table).diagnostics.map((entry) => entry.code);
  assert.ok(codes.includes('editor_each_no_table') && !codes.includes('editor_each_kind'), codes.join(','));
  // The shipped manifest stays valid in both.
  assert.deepEqual(validateEditorManifest(manifest, table).diagnostics, []);
  assert.deepEqual(validateFieldKinds(manifest), []);
});

// Round 3: a scalar align or widths (ui-editor 792e764 writes one) is accepted and means that value for every column.
test('round 3: a stored scalar align or widths is read as one value per column, never refused', async () => {
  const cell = (value) => [{ type: 'text', value }];
  const table = (props) => documentOf({ id: 't', type: 'content.table', props, data: { rows: [['a', 'b', 'c'].map(cell), ['d', 'e'].map(cell)] } });
  for (const props of [{ align: 'center' }, { widths: 40 }, { align: 'end', widths: 40 }, { header: 'row', align: 'center', widths: 40 }]) {
    const stored = table(props);
    assert.deepEqual(validate(stored).diagnostics, [], JSON.stringify(props));
    // validate does not rewrite the stored Document.
    assert.deepEqual(stored.root.slots.default[0].props, props);
    const page = await render(stored, {});
    assert.deepEqual(page.diagnostics, []);
    if (props.align) {
      const cells = page.html.match(/<t[dh](?:\s[^>]*)?>/gu);
      assert.ok(cells.length >= 5, page.html);
      for (const cell of cells) assert.match(cell, props.align === 'center' ? /class="text-center"/u : /class="text-end"/u, page.html);
    }
  }
  // The array is the read form: three columns, the longest row.
  const { normalize } = await import('../src/core/js/composition/index.mjs');
  const read = await normalize(table({ align: 'center', widths: 40 }));
  assert.deepEqual(read.document.root.slots.default[0].props, { align: ['center', 'center', 'center'], widths: [40, 40, 40] });
  // The editor reads the same.
  const manifest = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.table');
  const node = table({ align: 'center', widths: 40 }).root.slots.default[0];
  const projected = projectEditorFields(manifest, createRegistry().types.get('content.table'), node);
  assert.deepEqual(projected.diagnostics, []);
  assert.deepEqual(projected.fields.find((field) => field.key === 'align').value, ['center', 'center', 'center']);
  assert.deepEqual(projected.fields.find((field) => field.key === 'widths').value, [40, 40, 40]);
  // The field accepts one value, or up to 50; a value outside the kind stays refused.
  const align = manifest.fields.find((field) => field.key === 'align');
  const widths = manifest.fields.find((field) => field.key === 'widths');
  assert.deepEqual(validateFieldValue(align, 'center'), []);
  assert.deepEqual(validateFieldValue(widths, 40), []);
  assert.deepEqual(validateFieldValue(align, []), []);
  assert.equal(validateFieldValue(align, 'left')[0].code, 'field_value_choice');
  assert.equal(validateFieldValue(widths, 0)[0].code, 'field_value_range');
  assert.equal(validateFieldValue(widths, Array(51).fill(1))[0].code, 'field_value_type');
  // A scalar outside the kind is still refused by the Document's own schema.
  assert.ok(validate(table({ align: 'left' })).diagnostics.length > 0);
  assert.ok(validate(table({ widths: 0 })).diagnostics.length > 0);
  // An older partial align stays as it is: the missing columns are start.
  assert.deepEqual(validate(table({ align: ['end'] })).diagnostics, []);
});
