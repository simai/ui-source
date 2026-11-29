// The conditions of a filter field's window, per search type (owner decisions
// C310, 2026-11-18, and C444, 2026-11-29; draft standard ui-control
// control/standards/view-filtering-1.0-draft.md §2–§4; group build 23 F1):
// which conditions a field has, which of them need a value, what the field
// button shows after applying, and how wide the window is. The search types
// are search-types.js; every property type names one, so no field reaches
// a per-type control of its own («own») any more (FB-F1).
//
//   option, reference, colour      любой из · ни один из · не задано · задано
//   options                        любой из · все из · ни один из · не задано · задано
//   file                           вид файла · есть файл · нет файла
//   boolean                        Да / Нет / Не задано as checks, several, «Применить» (C444 (2))
//   text, code, identifier, phone, email, url   their lists (search-types.js)
//   number, money, rows            от – до · равно · не равно · больше · не меньше · меньше · не больше · не задано · задано
//   date, datetime, time           C293's list (date-filter.js)
//   secret                         задан / не задан, only when the host turns presence on (C444 (3))
//
// A field's filter.conditions, when given, is the list the window offers.
// The stored value is {operator, value?, values?, currency?} (§3): in, all,
// not_in, kind_in carry values; empty and not_empty carry none; a boolean is
// {operator: 'in', values: (true | false | null)[]}, null for «не задано».
import {FILE_KINDS, LIST_OPERATORS as LIST_OPERATOR_NAMES, SEARCH_TYPES, VALUELESS_OPERATORS, filterOffered, filterOperatorOf,
  filterSearchTypeOf, filterTypeOf, normalizeFilterOperator} from './search-types.js';
import {dateConditionOf, dateFilterConditions, isEmptyFilterEntry} from './date-filter.js';

export {FILE_KINDS, filterOffered, filterOperatorOf, filterSearchTypeOf, filterTypeOf, normalizeFilterOperator};

export const LIST_CONDITIONS = SEARCH_TYPES.option.conditions;
export const MULTI_CONDITIONS = SEARCH_TYPES.options.conditions;
export const STRING_CONDITIONS = SEARCH_TYPES.text.conditions;
export const NUMBER_CONDITIONS = SEARCH_TYPES.number.conditions;
export const VALUELESS_CONDITIONS = VALUELESS_OPERATORS;
const LIST_OPERATORS = new Set(LIST_OPERATOR_NAMES);

// The window kind of each search type, for a host that still reads it: list,
// multi (choices), boolean, string (the text family), number (number, money,
// rows), date (date, datetime, time), secret, none.
const KINDS = Object.freeze({
  text: 'string', code: 'string', identifier: 'string', phone: 'string', email: 'string', url: 'string',
  number: 'number', money: 'number', rows: 'number', date: 'date', datetime: 'date', time: 'date',
  boolean: 'boolean', option: 'list', options: 'multi', reference: 'list', file: 'list', colour: 'list',
  secret: 'secret', none: 'none',
});

/** What kind of window a field has: list, multi, boolean, string, number, date, secret or none (never own). */
export function filterKindOf(field = {}) {
  return KINDS[filterSearchTypeOf(field)];
}

/** The conditions the window offers for a field, the field's own list first; a date's are its condition keys (C293). */
export function filterConditions(field = {}) {
  const own = field.filter?.conditions;
  if (Array.isArray(own) && own.length) return own.map(filterOperatorOf);
  const search = filterSearchTypeOf(field);
  if (SEARCH_TYPES[search].control === 'date') return dateFilterConditions(field).map((one) => one.key);
  return [...SEARCH_TYPES[search].conditions];
}

/** The condition a value holds, or the field's first (a date: its condition key). */
export function filterCondition(field = {}, value = {}) {
  const search = filterSearchTypeOf(field);
  if (SEARCH_TYPES[search].control === 'date') return value?.operator ? (dateConditionOf(field, value)?.key ?? '') : '';
  const conditions = filterConditions(field);
  const given = value?.operator || field.filter?.defaultCondition || field.filter?.defaultOperator;
  const asked = given ? filterOperatorOf(given) : '';
  if (asked && (!conditions.length || conditions.includes(asked))) return asked;
  return conditions[0] || asked || '';
}

// The colour of a condition (owner decision C314): only an unusual condition
// has one. Excluding (ни один из, не равно, не содержит) is error red,
// presence (не задано, задано) tertiary purple; every other condition is
// the grey of the band (C313) and a grey dot in its menu.
const EXCLUDING_CONDITIONS = new Set(['not_in', 'neq', 'not_contains']);

/** A condition's colour (C314): 'error' for an excluding one, 'tertiary' for presence, '' for the rest (grey). */
export function filterConditionTone(operator) {
  const name = filterOperatorOf(operator);
  if (EXCLUDING_CONDITIONS.has(name)) return 'error';
  if (VALUELESS_CONDITIONS.includes(name)) return 'tertiary';
  return '';
}

/** Whether a condition is answered without a value (не задано / задано). */
export function filterValueless(operator) {
  return VALUELESS_CONDITIONS.includes(filterOperatorOf(operator));
}

const filled = (one) => one !== undefined && one !== null && String(one).trim() !== '';

/**
 * The values a boolean filter holds (C444 (2)): true, false and null (не
 * задано), several at once. The former single choice is read too:
 * {operator: 'eq', value}, {operator: 'empty'}, {operator: 'not_empty'}.
 */
export function filterBooleanValues(value = {}) {
  if (!value || typeof value !== 'object') return [];
  const operator = value.operator ? filterOperatorOf(value.operator) : '';
  const read = (one) => (one === null || one === 'null' ? null : one === true || String(one) === 'true' ? true : one === false || String(one) === 'false' ? false : undefined);
  if (operator === 'empty') return [null];
  if (operator === 'not_empty') return [true, false];
  if (Array.isArray(value.values)) return [...new Set(value.values.map(read).filter((one) => one !== undefined))];
  if (value.value !== undefined && value.value !== '') {
    const one = read(Array.isArray(value.value) ? value.value[0] : value.value);
    return one === undefined ? [] : [one];
  }
  return [];
}

/** Whether the value sets a condition at all (the field button takes its colour). */
export function filterActive(field = {}, value = {}) {
  if (!value || typeof value !== 'object') return false;
  const search = filterSearchTypeOf(field);
  if (search === 'boolean') return filterBooleanValues(value).length > 0;
  if (search === 'none') return false;
  if (SEARCH_TYPES[search].control === 'date') return Boolean(value.operator) && !isEmptyFilterEntry(value);
  const operator = filterCondition(field, value);
  if (search === 'secret') return filterValueless(operator) && Boolean(value.operator);
  if (filterValueless(operator)) return Boolean(value.operator);
  if (Array.isArray(value.values)) return value.values.length > 0;
  if (Array.isArray(value.value)) return value.value.some(filled);
  return filled(value.value);
}

/** The number on the field button and in «Применить (N)»: chosen values of a list condition only (C310). */
export function filterCount(field = {}, value = {}) {
  const search = filterSearchTypeOf(field);
  if (SEARCH_TYPES[search].control !== 'list') return 0;
  const operator = filterCondition(field, value);
  if (!LIST_OPERATORS.has(operator)) return 0;
  return Array.isArray(value?.values) ? value.values.length : 0;
}

/** How wide the window is: panel (20rem) or wide (24rem, people and records, or options with a caption). */
export function filterWidth(field = {}) {
  const own = field.filter?.width;
  if (own === 'panel' || own === 'wide') return own;
  if (SEARCH_TYPES[filterSearchTypeOf(field)].wide) return 'wide';
  const options = Array.isArray(field.filter?.options) ? field.filter.options : [];
  return options.some((option) => option && option.caption) ? 'wide' : 'panel';
}

/**
 * The value the window answers with, in the shape of its operator (§3): the
 * operator in the vocabulary's spelling, values for a list, value for a
 * value condition (with the currency of a money field of several), nothing
 * for не задано / задано; a boolean {operator: 'in', values}. A date keeps
 * the date filter's own shape (C293). What a former condition left in the
 * draft does not travel.
 */
export function filterEntryOf(field = {}, entry = {}) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
  const search = filterSearchTypeOf(field);
  const one = normalizeFilterOperator(entry);
  const own = Object.fromEntries(Object.entries(one).filter(([, item]) => item !== undefined));
  if (SEARCH_TYPES[search].control === 'date') return own;
  if (search === 'boolean') {
    const values = filterBooleanValues(one);
    return values.length ? {operator: 'in', values} : {};
  }
  if (!one.operator && !Array.isArray(one.values) && !filled(one.value) && !(Array.isArray(one.value) && one.value.some(filled))) return {};
  const operator = filterCondition(field, one);
  if (filterValueless(operator)) return {operator};
  if (LIST_OPERATORS.has(operator)) return {operator, values: Array.isArray(one.values) ? [...one.values] : []};
  return {operator, value: one.value, ...(one.currency ? {currency: one.currency} : {})};
}

/**
 * What the field button says after applying (C300, C310; the words of draft
 * §4.9): {active, count, words}. count is shown only for list conditions;
 * any other active condition is the colour alone, its words in the tooltip:
 * «любой из Новый, Ждёт оплаты» (no colon), «нет или не задано», «от 10 000
 * до 50 000 ₽», «содержит двор», «не задано».
 * label(operator) gives a condition's words; name(value) an option's name;
 * format(value) a number as the page writes it. The other words default to
 * English, so a caller that passes none never shows another language.
 */
export function filterSummary(field = {}, value = {}, {label = (one) => one, name = (one) => one, format = (one) => one,
  yes = 'Yes', no = 'No', notSet = 'not set', or = 'or', from = 'from', to = 'to', unit = ''} = {}) {
  const active = filterActive(field, value);
  if (!active) return {active: false, count: 0, words: ''};
  const search = filterSearchTypeOf(field);
  if (search === 'boolean') {
    const names = filterBooleanValues(value).map((one) => String(one === true ? yes : one === false ? no : notSet).toLocaleLowerCase());
    return {active, count: 0, words: names.join(` ${or} `)};
  }
  const operator = filterCondition(field, value);
  const count = filterCount(field, value);
  if (filterValueless(operator)) return {active, count: 0, words: label(operator)};
  if (Array.isArray(value.values)) {
    const names = value.values.map((one) => name(String(one))).join(', ');
    return {active, count, words: `${label(operator)} ${names}`.trim()};
  }
  const tail = unit ? ` ${unit}` : '';
  if (Array.isArray(value.value)) {
    const [a, b] = value.value.map((one) => (filled(one) ? format(String(one)) : ''));
    const span = a && b ? `${from} ${a} ${to} ${b}` : a ? `${from} ${a}` : `${to} ${b}`;
    return {active, count: 0, words: `${span}${tail}`};
  }
  return {active, count: 0, words: `${label(operator)} ${format(String(value.value))}${tail}`.trim()};
}
