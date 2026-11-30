// The filter window by the filter standard (owner decision C444, remark R36;
// draft standard ui-control control/standards/view-filtering-1.0-draft.md;
// group build 23 block F1): the conformance checks that run as units in
// ui-source per type -- FC-1 (every field resolves to a search type, none to
// the former «own» control path), FC-2 (each search type's conditions in the
// §2 order) and FC-10 (the value the window answers with, in its operator's
// shape, snake_case operators only) -- and the small returns of the block:
// FB-F5 operator aliases, the summary words (§4.9, «любой из X»), L10N-F2,
// L10N-F3, R51. The windows themselves are probed by real presses in
// tests/browser/filter-window-c444.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

import {PROPERTY_TYPES, TYPE_ALIASES} from '../src/smart/field-renderers/registry.js';
import {OPERATOR_ALIASES, SEARCH_TYPES, filterOperatorOf, filterSearchTypeOf} from '../src/smart/field-renderers/search-types.js';
import {filterActive, filterBooleanValues, filterConditions, filterCount, filterEntryOf, filterKindOf, filterOffered, filterSummary,
  filterWidth} from '../src/smart/field-renderers/filter-conditions.js';
import {dateFilterConditions, isEmptyFilterEntry, normalizeFilterEntry} from '../src/smart/field-renderers/date-filter.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const SNAKE = /^[a-z]+(_[a-z0-9]+)*$/u;

// Draft §2, the polygon's field kinds.
const EXPECTED = {
  string: 'text', text: 'text', html: 'text', include: 'code', 'ru.inn': 'identifier', phone: 'phone', email: 'email',
  url: 'url', link: 'url', number: 'number', integer: 'number', percent: 'number', money: 'money', date: 'date',
  datetime: 'datetime', time: 'time', boolean: 'boolean', choice: 'option', choices: 'options', user: 'reference',
  lookup: 'reference', record: 'reference', relation: 'reference', file: 'file', color: 'colour', items: 'rows',
  password: 'secret', complex: 'none', compound: 'none', 'ru.requisites': 'none',
};

test('FC-1: every registry type names a search type of §2; no field reaches the former «own» path', () => {
  for (const entry of PROPERTY_TYPES) {
    assert.ok(SEARCH_TYPES[entry.searchType], `${entry.type} names no search type (registry searchType)`);
  }
  for (const [type, search] of Object.entries(EXPECTED)) assert.equal(filterSearchTypeOf({propertyType: type}), search, type);
  for (const alias of Object.keys(TYPE_ALIASES)) assert.ok(SEARCH_TYPES[filterSearchTypeOf({propertyType: alias})], alias);
  // The former control names a host declared still land on a search type.
  for (const [control, search] of [['multi-select', 'options'], ['single-select', 'option'], ['entity-multi-select', 'reference'], ['period', 'date'], ['date-range', 'date']]) {
    assert.equal(filterSearchTypeOf({propertyType: 'string', filter: {control}}), search, control);
  }
  // A string variant is its type; a field narrows only to a search of the same storage.
  assert.equal(filterSearchTypeOf({propertyType: 'string', variant: 'phone'}), 'phone');
  assert.equal(filterSearchTypeOf({propertyType: 'string', variant: 'password'}), 'secret');
  assert.equal(filterSearchTypeOf({propertyType: 'string', filter: {searchType: 'identifier'}}), 'identifier');
  assert.equal(filterSearchTypeOf({propertyType: 'string', filter: {searchType: 'number'}}), 'text', 'a string does not narrow to a number');
  for (const type of [...Object.keys(EXPECTED), 'single-select', 'entity-single-select', 'range']) {
    assert.notEqual(filterKindOf({propertyType: type}), 'own', type);
  }
  const source = read('src/smart/field-renderers/index.js');
  assert.doesNotMatch(source, /if \(kind === 'own'\) return renderFilterField\(field, host\);/u, 'the window never falls to the per-type controls');
  assert.doesNotMatch(read('src/smart/field-renderers/filter-conditions.js'), /return 'own'/u);
});

test('FC-2: each search type\'s conditions in the §2 order (date and time: C293\'s list)', () => {
  const want = {
    string: ['contains', 'not_contains', 'eq', 'starts_with', 'empty', 'not_empty'],
    include: ['contains', 'not_contains', 'empty', 'not_empty'],
    'ru.inn': ['eq', 'in', 'starts_with', 'empty', 'not_empty'],
    phone: ['contains', 'eq', 'empty', 'not_empty'],
    email: ['contains', 'eq', 'domain', 'empty', 'not_empty'],
    url: ['contains', 'domain', 'empty', 'not_empty'],
    link: ['contains', 'domain', 'empty', 'not_empty'],
    number: ['between', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'],
    money: ['between', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'],
    items: ['between', 'eq', 'not_empty', 'empty'],
    boolean: [],
    choice: ['in', 'not_in', 'empty', 'not_empty'],
    choices: ['in', 'all', 'not_in', 'empty', 'not_empty'],
    user: ['in', 'not_in', 'empty', 'not_empty'],
    file: ['kind_in', 'not_empty', 'empty'],
    color: ['in', 'not_in', 'empty', 'not_empty'],
    password: ['not_empty', 'empty'],
    complex: [],
  };
  for (const [type, list] of Object.entries(want)) assert.deepEqual(filterConditions({propertyType: type}), list, type);
  assert.deepEqual(filterConditions({propertyType: 'date'}), dateFilterConditions({propertyType: 'date'}).map((one) => one.key));
  assert.deepEqual(filterConditions({propertyType: 'time'}), ['eq', 'between', 'lt', 'gt', 'empty', 'not_empty']);
  // A declared narrower list is offered as declared, in the vocabulary's spelling.
  assert.deepEqual(filterConditions({propertyType: 'string', filter: {conditions: ['contains', 'startsWith']}}), ['contains', 'starts_with']);
  for (const type of Object.keys(want)) for (const one of filterConditions({propertyType: type})) assert.match(one, SNAKE, `${type}: ${one}`);
});

test('FC-10: the window answers {operator, value | values[, currency]} of §3, snake_case only', () => {
  assert.deepEqual(filterEntryOf({propertyType: 'string'}, {operator: 'startsWith', value: 'дв', values: ['x']}), {operator: 'starts_with', value: 'дв'});
  assert.deepEqual(filterEntryOf({propertyType: 'choice'}, {operator: 'in', values: ['new', 'wait'], value: 'x'}), {operator: 'in', values: ['new', 'wait']});
  assert.deepEqual(filterEntryOf({propertyType: 'choice'}, {operator: 'empty', values: ['new']}), {operator: 'empty'});
  assert.deepEqual(filterEntryOf({propertyType: 'money', currencies: ['RUB', 'USD']}, {operator: 'between', value: ['10000', '50000'], currency: 'RUB'}),
    {operator: 'between', value: ['10000', '50000'], currency: 'RUB'});
  assert.deepEqual(filterEntryOf({propertyType: 'boolean'}, {operator: 'in', values: [false, null]}), {operator: 'in', values: [false, null]});
  assert.deepEqual(filterEntryOf({propertyType: 'boolean'}, {operator: 'eq', value: true}), {operator: 'in', values: [true]}, 'the former single choice');
  assert.deepEqual(filterEntryOf({propertyType: 'boolean'}, {operator: 'empty'}), {operator: 'in', values: [null]});
  assert.deepEqual(filterEntryOf({propertyType: 'file'}, {operator: 'kind_in', values: ['image']}), {operator: 'kind_in', values: ['image']});
  assert.deepEqual(filterEntryOf({propertyType: 'password', filter: {presence: true}}, {operator: 'not-empty', value: true}), {operator: 'not_empty'});
  assert.deepEqual(filterEntryOf({propertyType: 'ru.inn'}, {operator: 'in', values: ['7707083893', '7728168971']}), {operator: 'in', values: ['7707083893', '7728168971']});
  assert.deepEqual(filterEntryOf({propertyType: 'date'}, {operator: 'last_days', value: 7}), {operator: 'last_days', value: 7});
  assert.deepEqual(filterEntryOf({propertyType: 'string'}, {}), {});
});

test('FB-F5: one vocabulary; the former spellings are read until 2027-01-01 and never written', () => {
  for (const [from, to] of Object.entries(OPERATOR_ALIASES)) {
    assert.equal(filterOperatorOf(from), to, from);
    assert.match(to, SNAKE);
  }
  assert.equal(normalizeFilterEntry({operator: 'not-empty', value: true}).operator, 'not_empty');
  assert.equal(normalizeFilterEntry({operator: 'last-days', value: 7}).operator, 'last_days');
  assert.equal(isEmptyFilterEntry({operator: 'next-days', value: 3}), false);
  assert.equal(normalizeFilterEntry({operator: 'week'}).operator, 'period', 'the C293 aliases stay');
  const registry = read('src/smart/field-renderers/registry.js');
  assert.doesNotMatch(registry, /'(not-empty|last-days|next-days)'/u);
  assert.doesNotMatch(read('src/smart/field-renderers/date-filter.js'), /condition\('(not-empty|last-days|next-days)'/u);
  const journal = json('contracts/changes/journal.json');
  const entries = journal.records;
  assert.ok(entries.some((one) => /value-filter-operator-snake-case/u.test(one.id ?? '')), 'the journal records the vocabulary');
});

test('C444 (3), VL-146: a secret is offered only with presence; a compound never', () => {
  assert.equal(filterOffered({propertyType: 'password'}), false);
  assert.equal(filterOffered({propertyType: 'password', filter: {presence: true}}), true);
  assert.equal(filterOffered({propertyType: 'complex'}), false);
  assert.equal(filterOffered({propertyType: 'ru.requisites'}), false);
  assert.equal(filterOffered({propertyType: 'string'}), true);
  assert.equal(filterActive({propertyType: 'password', filter: {presence: true}}, {operator: 'empty'}), true);
  assert.equal(filterActive({propertyType: 'password', filter: {presence: true}}, {}), false);
});

test('C444 (2): a boolean holds true, false and null, several at once', () => {
  assert.deepEqual(filterBooleanValues({operator: 'in', values: [true, null]}), [true, null]);
  assert.deepEqual(filterBooleanValues({operator: 'in', values: ['false', 'null']}), [false, null]);
  assert.deepEqual(filterBooleanValues({operator: 'not_empty'}), [true, false]);
  assert.equal(filterCount({propertyType: 'boolean'}, {operator: 'in', values: [true, false]}), 0, 'a boolean has no number on its button');
  assert.equal(filterCount({propertyType: 'file'}, {operator: 'kind_in', values: ['image', 'table']}), 2);
  assert.equal(filterWidth({propertyType: 'user'}), 'wide');
  assert.equal(filterWidth({propertyType: 'boolean'}), 'panel');
});

test('§4.9 words: «любой из X» without a colon; L10N-F3 English defaults', () => {
  const field = {propertyType: 'choice'};
  const label = (one) => ({in: 'любой из', empty: 'не задано', contains: 'содержит', gt: 'больше'})[one] ?? one;
  assert.equal(filterSummary(field, {operator: 'in', values: ['Новый', 'Ждёт оплаты']}, {label}).words, 'любой из Новый, Ждёт оплаты');
  assert.equal(filterSummary({propertyType: 'boolean'}, {operator: 'in', values: [false, null]}, {yes: 'Да', no: 'Нет', notSet: 'Не задано', or: 'или'}).words, 'нет или не задано');
  assert.equal(filterSummary({propertyType: 'money'}, {operator: 'between', value: ['10000', '50000']}, {from: 'от', to: 'до', unit: '₽', format: (one) => Number(one).toLocaleString('ru-RU')}).words,
    'от 10 000 до 50 000 ₽');
  assert.equal(filterSummary({propertyType: 'number'}, {operator: 'gt', value: '2'}, {label, unit: 'шт'}).words, 'больше 2 шт');
  assert.equal(filterSummary({propertyType: 'choice'}, {operator: 'empty'}, {label}).words, 'не задано');
  // L10N-F3: a caller that passes no words never sees Russian.
  assert.equal(filterSummary({propertyType: 'boolean'}, {operator: 'in', values: [true, null]}).words, 'yes or not set');
  assert.doesNotMatch(read('src/smart/field-renderers/filter-conditions.js'), /yes = 'Да'|no = 'Нет'/u);
});

test('L10N-F2: the currency sign falls back to English, not Russian', () => {
  const source = read('src/smart/field-renderers/index.js');
  assert.doesNotMatch(source, /pageLocale\([^)]*\) \|\| 'ru-RU'/u);
  assert.match(source, /new Intl\.NumberFormat\(pageLocale\(host\?\.node \?\? null\) \|\| 'en', \{style: 'currency', currency: code\}\)/u);
});

test('R51: a person in a list window stands on the cell\'s line, initials by default', () => {
  const template = read('src/smart/input-choice/js/templates/default.js');
  assert.match(template, /line=\$\{context\.panel \? '1\/2' : '1'\}/u);
  const source = read('src/smart/field-renderers/index.js');
  assert.match(source, /const person = filterTypeOf\(field\) === 'user' && look !== 'none';/u);
  assert.match(source, /return \[\{value: ME, label: own\.label \?\? setText\(host, 'filterMe'\)/u);
});

test('the new words are in all eleven language files', () => {
  const keys = ['operatorNotContainsWord', 'operatorNotEqualWord', 'operatorNotLessWord', 'operatorNotMoreWord', 'operatorDomainWord',
    'operatorContainsDigitsWord', 'operatorKindIn', 'operatorHasFile', 'operatorNoFile', 'operatorRowsFromTo', 'operatorRowsEqual',
    'operatorHasRows', 'operatorNoRows', 'filterSecretNote', 'filterNotSearchable', 'filterValue', 'filterManyPlaceholder', 'filterManyHint',
    'filterCodePlaceholder', 'filterIdentifierPlaceholder', 'filterPhonePlaceholder', 'filterEmailPlaceholder', 'filterUrlPlaceholder',
    'filterDomainPlaceholder', 'filterMe', 'filterOr', 'dateByDayZone', 'colourUnnamed', 'fileKind_table'];
  for (const lang of ['en', 'ru', 'ar', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt-br', 'zh-hans']) {
    const words = json(`src/smart/field-renderers/lang/${lang}.json`).runtime;
    for (const key of keys) assert.ok(typeof words[key] === 'string' && words[key].trim(), `${lang}: ${key}`);
    assert.match(words.dateByDayZone, /\{zone\}/u, lang);
    assert.match(words.colourUnnamed, /\{n\}/u, lang);
  }
});
