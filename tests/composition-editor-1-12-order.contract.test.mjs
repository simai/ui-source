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
  assert.equal(validateFieldValue(widths, 30)[0].code, 'field_value_type');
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
