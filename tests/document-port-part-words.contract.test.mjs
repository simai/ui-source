import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EDITOR_FIELD_WORDS, LABEL_RECOMMENDED_KEY, PART_LANDMARKS, editorFieldMessages, partWordKey, partWordKeys } from '../src/core/js/composition/editor-words.mjs';

// simai.document-port 1.1.0 (owner yes 2026-12-16, q-39185304b9): the editor names a part of the page
// (a layout.region) by its label, else by the part word of its landmark. The words live with the
// Framework's editor words (owner sf-composition) in every registered language, so hosts read them with
// the Framework and keep no copies (study docs/studies/document-port-origin-level, section 3).
const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const registry = read('src/core/contracts/language-registry.v1.json');
const builtIn = read('src/core/lang/built-in.json');

test('five part words and the label hint, keyed by landmark', () => {
  assert.deepEqual([...PART_LANDMARKS], ['banner', 'navigation', 'main', 'complementary', 'contentinfo']);
  assert.deepEqual(partWordKeys(), [
    'sf.composition.region.part.banner', 'sf.composition.region.part.navigation', 'sf.composition.region.part.main',
    'sf.composition.region.part.complementary', 'sf.composition.region.part.contentinfo', 'sf.composition.layout_region.label_recommended']);
  assert.equal(LABEL_RECOMMENDED_KEY, 'sf.composition.layout_region.label_recommended');
  assert.equal(partWordKey('region'), null, 'a region landmark always has a label (Regions 1.0.0)');
  assert.equal(partWordKey('none'), null, 'a part without a landmark is named by its name');
});

test('every registered language has every part word and the hint, its own words', () => {
  const english = EDITOR_FIELD_WORDS.en;
  assert.ok(registry.languages.length >= 11);
  for (const { locale, slug } of registry.languages) {
    const words = builtIn.built_in.includes(slug)
      ? read(`src/core/js/lang/editor/${slug}.json`).runtime
      : read(`src/core/lang/${slug}/editor.json`).words['sf-composition'];
    for (const key of partWordKeys()) {
      const word = words?.[key];
      assert.ok(typeof word === 'string' && word.trim() && word !== key, `${locale}: ${key}`);
      // «Menu» is the word in Italian, French and Brazilian Portuguese too.
      const same = key === 'sf.composition.region.part.navigation' && ['it', 'fr', 'pt-br'].includes(slug);
      if (slug !== 'en' && !same) assert.notEqual(word, english[key], `${locale}: ${key} is translated`);
    }
  }
});

test('the part words are not the landmark option words, which name the role in the settings', () => {
  const ru = read('src/core/js/lang/editor/ru.json').runtime;
  assert.deepEqual(Object.fromEntries(PART_LANDMARKS.map((landmark) => [landmark, ru[partWordKey(landmark)]])),
    { banner: 'Шапка', navigation: 'Меню', main: 'Содержимое', complementary: 'Боковая колонка', contentinfo: 'Подвал' });
  assert.deepEqual(Object.fromEntries(PART_LANDMARKS.map((landmark) => [landmark, EDITOR_FIELD_WORDS.en[partWordKey(landmark)]])),
    { banner: 'Header', navigation: 'Menu', main: 'Content', complementary: 'Sidebar', contentinfo: 'Footer' });
  assert.equal(ru['sf.composition.layout_region.landmark.main'], 'Основное содержимое');
  assert.equal(ru['sf.composition.layout_region.landmark.navigation'], 'Навигация');
});

test('editorFieldMessages without a manifest answers the part words', () => {
  const messages = editorFieldMessages(undefined, { locale: 'en', words: EDITOR_FIELD_WORDS });
  for (const key of partWordKeys()) assert.equal(messages[key], EDITOR_FIELD_WORDS.en[key], key);
});
