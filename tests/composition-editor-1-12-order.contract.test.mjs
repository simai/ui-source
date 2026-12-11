import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import './support/russian-language-file.mjs';

import { BUILTIN_EDITOR_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { catalogue, createRegistry, render, validate, validateEditorManifest } from '../src/core/js/composition/index.mjs';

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
    assert.ok(body.startsWith('<span class="sf-download-file" aria-disabled="true" hidden data-sf-media-unresolved="media:unfilled" data-sf-composition-id="empty"></span>'), body);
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
