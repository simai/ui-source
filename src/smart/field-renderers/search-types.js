// Search types (owner decision C444, remark R36; draft standard ui-control
// control/standards/view-filtering-1.0-draft.md §2, §3; group build 23 F1,
// FB-F1 and FB-F5). How a value is searched: its conditions, in their order,
// and the control of its value. Every property type of the registry names its
// search type (registry.js `searchType`); several types share one, a type has
// exactly one. A field may narrow it with filter.searchType, only to a search
// type of the same storage (a string used as a number code is an identifier).
// No type falls to an «own» control or to a silent text search: a type the
// registry does not know is searched as text with one console warning, and a
// type of the registry without a search type fails a unit test.
//
//   text        string, text, html       contains, not_contains, eq, starts_with, empty, not_empty
//   code        include                  contains, not_contains, empty, not_empty
//   identifier  ru.inn                   eq, in (a pasted list), starts_with, empty, not_empty
//   phone       phone                    contains (digits), eq, empty, not_empty
//   email       email                    contains, eq, domain, empty, not_empty
//   url         url, link                contains, domain, empty, not_empty
//   number      number, integer, percent between, eq, neq, gt, gte, lt, lte, empty, not_empty
//   money       money                    as number; a field of several currencies asks the currency first
//   date        date                     C293's list (date-filter.js)
//   datetime    datetime                 as date, compared by days in the request's time zone
//   time        time                     C293's time list
//   boolean     boolean                  no condition: rows Да / Нет / Не задано, several, a footer
//   option      choice                   in, not_in, empty, not_empty
//   options     choices                  in, all, not_in, empty, not_empty
//   reference   user, record, relation, lookup   as option; a user field puts «Я» (@me) first
//   file        file                     kind_in, not_empty («есть файл»), empty («нет файла»)
//   colour      color                    as option, rows with a swatch and a name
//   rows        items                    between, eq, not_empty, empty (counts the rows)
//   secret      password                 not offered; a host may turn on presence only
//   none        complex, ru.requisites   not offered as a whole; their parts are fields
//
// The operators (§3, FB-F5) are one vocabulary in snake_case, the same in the
// window, the request and a saved filter. The former spellings are read as
// aliases until OPERATOR_ALIASES_UNTIL and never written.
//
// No DOM here and no Lit: the window, a host's server and the tests read the
// same rules.
import {noteDeprecated} from '../../core/js/deprecations.js';
import {PROPERTY_TYPES, STRING_VARIANT_TYPES, TYPE_ALIASES} from './registry.js';

const SET_NAME = 'sf-field-renderers';

export const OPERATOR_ALIASES_UNTIL = '2027-01-01';
// The former spellings and the one each is read as.
export const OPERATOR_ALIASES = Object.freeze({
    'not-empty': 'not_empty',
    notEmpty: 'not_empty',
    startsWith: 'starts_with',
    'starts-with': 'starts_with',
    'last-days': 'last_days',
    'next-days': 'next_days',
    notContains: 'not_contains',
    'not-contains': 'not_contains',
    'not-in': 'not_in',
    ne: 'neq',
    not_eq: 'neq',
    'kind-in': 'kind_in',
});

/** An operator in the vocabulary's spelling (snake_case); a former spelling is noted once on the page. */
export function filterOperatorOf(operator) {
    const name = operator === undefined || operator === null ? '' : String(operator);
    const read = OPERATOR_ALIASES[name];
    if (!read) return name;
    noteDeprecated({component: SET_NAME, kind: 'value', attribute: 'filter operator', from: name, to: read,
        since: '2026-11-30', remove_after: OPERATOR_ALIASES_UNTIL});
    return read;
}

/** A filter entry with its operator in the vocabulary's spelling: {operator, value?, values?, currency?}. */
export function normalizeFilterOperator(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.operator === undefined) return entry;
    const operator = filterOperatorOf(entry.operator);
    return operator === entry.operator ? entry : {...entry, operator};
}

const conditions = (...names) => Object.freeze(names);
const NUMBER = conditions('between', 'eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty');
const LIST = conditions('in', 'not_in', 'empty', 'not_empty');

// control: how the value is asked -- input (one bordered sf-input), number
// (one or two, «От» «До»), date (date-filter.js), list (sf-input-choice),
// checks (rows with checks, no band), none (not offered).
// storage: what a field may narrow to (filter.searchType).
const searchType = (control, list, extra = {}) => Object.freeze({control, conditions: list, ...extra});
export const SEARCH_TYPES = Object.freeze({
    text: searchType('input', conditions('contains', 'not_contains', 'eq', 'starts_with', 'empty', 'not_empty'), {storage: 'string'}),
    code: searchType('input', conditions('contains', 'not_contains', 'empty', 'not_empty'), {storage: 'string'}),
    identifier: searchType('input', conditions('eq', 'in', 'starts_with', 'empty', 'not_empty'), {storage: 'string', inputmode: 'numeric'}),
    phone: searchType('input', conditions('contains', 'eq', 'empty', 'not_empty'), {storage: 'string', inputmode: 'tel'}),
    email: searchType('input', conditions('contains', 'eq', 'domain', 'empty', 'not_empty'), {storage: 'string', inputmode: 'email'}),
    url: searchType('input', conditions('contains', 'domain', 'empty', 'not_empty'), {storage: 'string', inputmode: 'url'}),
    number: searchType('number', NUMBER, {storage: 'decimal', inputmode: 'decimal'}),
    money: searchType('number', NUMBER, {storage: 'money', inputmode: 'decimal'}),
    rows: searchType('number', conditions('between', 'eq', 'not_empty', 'empty'), {storage: 'rows', inputmode: 'numeric'}),
    date: searchType('date', null, {storage: 'date'}),
    datetime: searchType('date', null, {storage: 'datetime'}),
    time: searchType('date', null, {storage: 'time'}),
    boolean: searchType('checks', conditions(), {storage: 'boolean'}),
    option: searchType('list', LIST, {storage: 'option'}),
    options: searchType('list', conditions('in', 'all', 'not_in', 'empty', 'not_empty'), {storage: 'options', multiple: true}),
    reference: searchType('list', LIST, {storage: 'reference', wide: true}),
    file: searchType('list', conditions('kind_in', 'not_empty', 'empty'), {storage: 'file'}),
    colour: searchType('list', LIST, {storage: 'colour'}),
    secret: searchType('checks', conditions('not_empty', 'empty'), {storage: 'secret'}),
    none: searchType('none', conditions(), {storage: 'none'}),
});

// The operators that carry values[] (a list) and those that carry nothing.
export const LIST_OPERATORS = Object.freeze(['in', 'all', 'not_in', 'kind_in']);
export const VALUELESS_OPERATORS = Object.freeze(['empty', 'not_empty']);

// The kinds a file is searched by (§2 file): never its name.
export const FILE_KINDS = Object.freeze(['image', 'document', 'table', 'archive', 'other']);

// The former control names a host declared in filter.control, read as the
// search type of the type they served.
const CONTROL_SEARCH = Object.freeze({
    'single-select': 'option', 'multi-select': 'options', 'entity-single-select': 'reference',
    'entity-multi-select': 'reference', range: 'number', 'date-range': 'date', period: 'date',
});

const REGISTERED = new Map(PROPERTY_TYPES.map((one) => [one.type, one.searchType]));
const WARNED = new Set();

/** The property type a filter is drawn for: the field's declared control, else its type. */
export function filterTypeOf(field = {}) {
    return String(field.filter?.control || field.propertyType || field.type || field.dataType || 'text');
}

function registeredSearch(type, field) {
    if (REGISTERED.has(type)) return REGISTERED.get(type);
    if (CONTROL_SEARCH[type]) return CONTROL_SEARCH[type];
    const alias = TYPE_ALIASES[type]?.type;
    if (alias && REGISTERED.has(alias)) return REGISTERED.get(alias);
    if (type === 'string' && STRING_VARIANT_TYPES[field.variant]) return REGISTERED.get(STRING_VARIANT_TYPES[field.variant]);
    return '';
}

/** The search type of a field (§2): its own narrower filter.searchType of the same storage, else its type's. */
export function filterSearchTypeOf(field = {}) {
    const type = filterTypeOf(field);
    let found = registeredSearch(type, field);
    if (type === 'string' && STRING_VARIANT_TYPES[field.variant]) found = registeredSearch(STRING_VARIANT_TYPES[field.variant], field);
    if (!found) {
        if (!WARNED.has(type) && typeof console !== 'undefined') {
            WARNED.add(type);
            console.warn(`${SET_NAME}: the property type «${type}» names no search type; it is searched as text (view-filtering §2).`);
        }
        found = 'text';
    }
    const asked = field.filter?.searchType;
    if (asked && SEARCH_TYPES[asked] && asked !== found && narrows(found, asked)) return asked;
    return found;
}

// A string's search narrows to another string search (an identifier, a code,
// a phone, an e-mail address, an address); nothing else narrows.
function narrows(from, to) {
    return SEARCH_TYPES[from].storage === 'string' && SEARCH_TYPES[to].storage === 'string';
}

/** Whether a field is offered in a list's filter fields at all (§4.7): a secret only with filter.presence, a compound never. */
export function filterOffered(field = {}) {
    const type = filterSearchTypeOf(field);
    if (type === 'none') return false;
    if (type === 'secret') return field.filter?.presence === true;
    return true;
}
