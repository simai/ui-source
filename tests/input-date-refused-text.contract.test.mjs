// sf-input-date 1.19.0 (Larena servers, msg-5ca1b463a6414cc4934f): typed text
// the field cannot take stays, is marked with what is wrong and holds the
// form; it was put back to the former value without a word. The component's own
// class runs here over a small stand-in for the element base, with the real
// form mixins (helpers/form-field.js); how it is drawn is the browser probe's
// (tests/browser/input-date-refused-text.browser.mjs).
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import * as fields from '../src/smart/helpers/form-field.js';
import * as calendar from '../src/smart/input-date/js/locale-calendar.js';
import {formEntry} from '../src/smart/input-date/js/form-entry.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const words = (code) => json(`src/smart/input-date/lang/${code}.json`).runtime;
let page = 'ru'; // the page's language
const kebab = (name) => name.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

class Internals {
  setValidity(flags, message = '') { this.validity = {...flags, valid: !Object.keys(flags).length}; this.validationMessage = message; }
  setFormValue(value) { this.sent = value; }
}

class Base extends EventTarget {
  constructor() {
    super();
    this.attributes = new Map();
    this.sfInternals = new Internals();
    this.isConnected = true;
    this.localName = 'sf-input-date';
    this.said = [];
  }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  write(name, value) {
    const before = this.getAttribute(name);
    if (value === null) this.attributes.delete(name); else this.attributes.set(name, String(value));
    this.attributeChangedCallback(name, before, this.getAttribute(name));
  }
  setAttribute(name, value) { this.write(name, value); }
  removeAttribute(name) { if (this.hasAttribute(name)) this.write(name, null); }
  attributeChangedCallback() {}
  getBooleanAttr(name, fallback) { return this.hasAttribute(name) ? this.getAttribute(name) !== 'false' : fallback; }
  getNumberAttr(name, fallback) { return this.hasAttribute(name) ? Number(this.getAttribute(name)) : fallback; }
  getEnumAttr(name, values, fallback) { return values.includes(this.getAttribute(name)) ? this.getAttribute(name) : fallback; }
  getProp() { return ''; }
  setState(next) {
    for (const [key, value] of Object.entries(next)) {
      if (value === '' || value === null || value === undefined || value === false) this.removeAttribute(kebab(key));
      else this.setAttribute(kebab(key), value);
    }
  }
  set(next) { Object.assign(this.state, next); }
  createRef() { return {value: null}; }
  requestComponentUpdate() {}
  reportComponentError(error) { throw error; }
  contains() { return false; }
  sfWord(key, {vars = {}} = {}) {
    const word = words(page)[key];
    assert.ok(word, `the word ${key}`);
    return typeof word === 'string' ? word.replace(/\{([a-z]+)\}/gu, (whole, name) => vars[name] ?? whole) : word.other;
  }
  sfEmit(type, detail) { this.said.push(detail); this.dispatchEvent(new Event(type)); }
  get validity() { return this.sfInternals.validity; }
  get validationMessage() { return this.sfInternals.validationMessage; }
  static define() {}
}

const given = {
  SfBaseElement: Base, elementFromManifest: () => Base, manifest: {}, aliases: {}, languageFiles: {}, noteDeprecated() {},
  FIELD_APPEARANCES: ['bordered', 'filled'], FIELD_APPEARANCE_DEFAULT: 'bordered', sayFieldAppearanceFormer() {},
  ladderSize: (size) => size, toNumber: (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback),
  pageLocale: () => page, isTopOpenSurface: () => true, holdOpenSurfaceMark() {}, formEntry, ...calendar,
  FormField: fields.FormField, ShownValidity: fields.ShownValidity, syncFieldValidity: fields.syncFieldValidity, afterPress: fields.afterPress,
};
const source = read('src/smart/input-date/index.js');
const SfDatepicker = new Function(...Object.keys(given), `${source.replace(/^import .*$/gmu, '')}\nreturn SfDatepicker;`)(...Object.values(given));

// The text box as the element draws it: `typed` is what stands in it.
const field = (attributes = {}) => {
  const host = new SfDatepicker();
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  const box = {value: host.fieldText};
  host._input = box;
  const event = (type) => ({type, target: box, stopPropagation() {}, preventDefault() {}});
  host.sfSyncFormState();
  return {
    host,
    box,
    keys(text) { box.value = text; host.handleInputInput(event('input')); },
    leave(text) { this.keys(text); host.handleInputChange(event('change')); },
    enter() { host.handleInputKeydown({...event('keydown'), key: 'Enter'}); },
    get flags() { return Object.keys(host.validity).filter((flag) => flag !== 'valid'); },
    get shown() { return host.sfShownMessage(host.invalid, host.errorMessage); },
    get sent() { return host.sfInternals.sent; },
  };
};

const REFUSED = [
  ['a day that does not exist', {}, '31.02.2027', 'badInput', 'Такой даты нет: 31.02.2027.'],
  ['the ISO form of one', {}, '2027-02-31', 'badInput', 'Такой даты нет: 2027-02-31.'],
  ['half a date', {}, '31.12', 'badInput', 'Введите дату в виде ДД.ММ.ГГГГ.'],
  ['past max-date', {'max-date': '2027-12-31'}, '01.01.2030', 'rangeOverflow', 'Дата не позже 31.12.2027.'],
  ['before min-date', {'min-date': '2026-12-24'}, '23.12.2026', 'rangeUnderflow', 'Дата не раньше 24.12.2026.'],
  ['a time that does not exist', {mode: 'time'}, '25:70', 'badInput', 'Введите время в виде ЧЧ:ММ.'],
  ['before min-time', {mode: 'time', 'min-time': '09:00'}, '08:30', 'rangeUnderflow', 'Время не раньше 09:00.'],
  ['past max-time', {mode: 'time', 'max-time': '18:00'}, '18:01', 'rangeOverflow', 'Время не позже 18:00.'],
  ['off the minute step', {mode: 'time', 'minute-step': '15'}, '10:20', 'stepMismatch', 'Минуты — с шагом 15.'],
  ['a date without its time', {mode: 'datetime'}, '05.11.2026', 'badInput', 'Введите дату и время в виде ДД.ММ.ГГГГ ЧЧ:ММ.'],
  ['a day that does not exist, with a time', {mode: 'datetime'}, '31.02.2027 10:00', 'badInput', 'Такой даты нет: 31.02.2027 10:00.'],
  ['past the time of a bound on its day', {mode: 'datetime', 'max-date': '2027-12-31T18:00'}, '31.12.2027 19:00', 'rangeOverflow', 'Время не позже 18:00.'],
  ['past a bound with a time', {mode: 'datetime', 'max-date': '2027-12-31T18:00'}, '01.01.2028 10:00', 'rangeOverflow', 'Дата не позже 31.12.2027 18:00.'],
  ['past a bound without one', {mode: 'datetime', 'max-date': '2027-12-31'}, '01.01.2028 10:00', 'rangeOverflow', 'Дата не позже 31.12.2027.'],
];

for (const [name, attributes, text, flag, message] of REFUSED) {
  test(`${name}: the text stays, is marked and holds the form`, () => {
    const held = {date: '2027-01-15', datetime: '2027-01-15T10:00', time: '10:00'}[attributes.mode ?? 'date'];
    for (const value of [held, '']) {
      const it = field({...attributes, name: 'until', ...(value ? {value} : {})});
      it.leave(text);
      assert.equal(it.host.fieldText, text);
      assert.equal(it.box.value, text);
      assert.deepEqual(it.flags, [flag]);
      assert.equal(it.shown, message);
      assert.equal(it.host.validationMessage, message);
      assert.equal(it.host.value, value, 'value is the last one taken');
      assert.equal(it.sent, null, 'the form gets no entry, never the former value');
      assert.equal(it.host.said.length, 0, 'no change');
    }
  });
}

test('nothing is marked while typing; Enter and leaving mark it', () => {
  const it = field();
  it.keys('31.02.2027');
  assert.deepEqual(it.flags, []);
  assert.equal(it.shown, '');
  it.enter();
  assert.deepEqual(it.flags, ['badInput']);
  assert.equal(it.shown, 'Такой даты нет: 31.02.2027.');
});

test('the error follows the correction and goes when the text is right; the value comes with the commit, once', () => {
  const it = field({'max-date': '2027-12-31', value: '2027-01-15'});
  it.leave('01.01.2030');
  it.keys('01.01.20');
  assert.equal(it.shown, 'Введите дату в виде ДД.ММ.ГГГГ.');
  it.keys('01.02.2027');
  assert.deepEqual(it.flags, []);
  assert.equal(it.shown, '');
  assert.equal(it.sent, '2027-02-01', 'a form sent now gets the text seen, not the former date');
  assert.equal(it.host.said.length, 0);
  it.leave('01.02.2027');
  assert.equal(it.host.value, '2027-02-01');
  assert.equal(it.host.fieldText, '01.02.2027');
  assert.equal(it.host.said.length, 1);
});

test('typing the former value again, or nothing, ends the refusal', () => {
  const it = field({value: '2027-01-15'});
  it.leave('31.02.2027');
  it.leave('2027-01-15');
  assert.equal(it.box.value, '15.01.2027');
  assert.deepEqual([it.flags, it.shown, it.sent, it.host.said.length], [[], '', '2027-01-15', 0]);
  it.leave('31.02.2027');
  it.leave('');
  assert.deepEqual([it.flags, it.host.value, it.sent, it.host.said.length], [[], '', '', 1]);
  const empty = field();
  empty.leave('31.02.2027');
  empty.leave('');
  assert.deepEqual([empty.flags, empty.shown, empty.host.fieldText, empty.host.said.length], [[], '', '', 0]);
});

test('required: a refused text is told what is wrong with it, an emptied one that it is missing', () => {
  const it = field({required: ''});
  assert.deepEqual(it.flags, ['valueMissing']);
  it.leave('31.02.2027');
  assert.deepEqual(it.flags, ['badInput']);
  it.keys('');
  assert.deepEqual(it.flags, ['valueMissing']);
});

test('emptied after a refused text: the error goes; a required field asks, shown, also over a former value', () => {
  for (const value of ['', '2027-01-15']) {
    const free = field({name: 'until', ...(value ? {value} : {})});
    free.leave('31.02.2027');
    free.keys('');
    assert.deepEqual([free.flags, free.shown, free.sent], [[], '', ''], 'while it is emptied');
    free.leave('');
    assert.deepEqual([free.flags, free.shown, free.sent, free.host.value], [[], '', '', '']);
    const asks = field({name: 'until', required: '', ...(value ? {value} : {})});
    asks.leave('31.02.2027');
    asks.keys('');
    assert.deepEqual([asks.flags, asks.shown], [['valueMissing'], 'Выберите дату.']);
    asks.leave('');
    assert.deepEqual([asks.flags, asks.shown, asks.host.value, asks.host._refused], [['valueMissing'], 'Выберите дату.', '', null]);
  }
});

test('one input-name, with name or alone: a refused text is no entry, the corrected one is one entry under it', () => {
  for (const names of [{'input-name': 'coupon[until]'}, {'input-name': 'coupon[until]', name: 'until'}]) for (const value of ['', '2027-01-15']) {
    const it = field({...names, 'max-date': '2027-12-31', ...(value ? {value} : {})});
    for (const text of ['31.02.2027', '01.01.2030']) {
      it.leave(text);
      assert.equal(it.sent, null, `${text}: no entry, not an empty one and not the former date`);
    }
    // A name written while the text is refused brings no entry either.
    it.host.setAttribute('input-name', 'coupon[till]');
    it.host.sfSyncForm();
    assert.equal(it.sent, null);
    it.leave('01.02.2027');
    assert.deepEqual([...it.sent], [['coupon[till]', '2027-02-01']]);
  }
});

test('Escape closes the calendar and leaves the refused text with its error', () => {
  const frame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (run) => run();
  try {
    const it = field({value: '2027-01-15'});
    it.leave('31.02.2027');
    let kept = 0;
    const press = () => it.host.handleDocumentKeydown({key: 'Escape', defaultPrevented: false, preventDefault() { kept += 1; }, stopPropagation() {}});
    it.host.setAttribute('open', '');
    press();
    assert.deepEqual([it.host.open, kept], [false, 1]);
    press();
    assert.equal(kept, 1, 'a closed calendar leaves Escape to the page');
    assert.deepEqual([it.host.fieldText, it.flags, it.shown, it.sent, it.host.value], ['31.02.2027', ['badInput'], 'Такой даты нет: 31.02.2027.', null, '2027-01-15']);
  } finally {
    globalThis.requestAnimationFrame = frame;
  }
});

test('the bound is written as the page\'s language writes a date, in its words', () => {
  try {
    for (const [code, max, min] of [['en', '12/31/2027', '01/05/2027'], ['de', '31.12.2027', '05.01.2027'], ['fr', '31/12/2027', '05/01/2027'], ['ru', '31.12.2027', '05.01.2027']]) {
      page = code;
      const it = field({'min-date': '2027-01-05', 'max-date': '2027-12-31'});
      it.leave('2030-01-01');
      assert.equal(it.shown, words(code)['date-too-late'].replace('{max}', max));
      it.leave('2026-01-01');
      assert.equal(it.shown, words(code)['date-too-early'].replace('{min}', min));
    }
  } finally {
    page = 'ru';
  }
});

test('the page\'s own error wins and stays', () => {
  const it = field({invalid: '', 'error-message': 'Срок занят'});
  it.leave('31.02.2027');
  assert.equal(it.shown, 'Срок занят');
  it.leave('01.02.2027');
  assert.equal(it.host.getAttribute('error-message'), 'Срок занят');
  assert.equal(it.host.hasAttribute('invalid'), true);
  const custom = field();
  custom.host.setCustomValidity('Своя ошибка');
  custom.leave('31.02.2027');
  assert.deepEqual([custom.flags, custom.host.validationMessage], [['customError'], 'Своя ошибка']);
});

test('a value written by the page or the calendar, a reset and readonly take the refused text away', () => {
  for (const write of [
    (host) => { host.value = '2027-01-15'; },
    (host) => { host.date = '2027-03-01'; },
    (host) => host.setAttribute('date', '2027-03-01'),
    (host) => host.setState({date: '2027-01-15', context: ''}),
    (host) => { host._written = {date: null}; host.formResetCallback(); },
    (host) => { host.setAttribute('readonly', ''); host.sfSyncFormState(); },
  ]) {
    const it = field({value: '2027-01-15'});
    it.leave('31.02.2027');
    write(it.host);
    assert.equal(it.host.fieldText, it.host.displayValue, String(write));
    assert.deepEqual(it.flags, [], String(write));
    assert.equal(it.shown, '', String(write));
    assert.equal(it.sent, it.host.value, String(write));
  }
});

test('disabled: the text stays, nothing is checked and nothing is sent', () => {
  const it = field({value: '2027-01-15'});
  it.leave('31.02.2027');
  it.host.setAttribute('disabled', '');
  it.host.sfSyncFormState();
  assert.deepEqual([it.host.fieldText, it.flags, it.sent], ['31.02.2027', [], null]);
});

test('a bound the page moves counts at once', () => {
  const it = field({'max-date': '2027-12-31'});
  it.leave('01.01.2030');
  it.host.setAttribute('max-date', '2028-12-31');
  it.host.sfSyncFormState();
  assert.equal(it.shown, 'Дата не позже 31.12.2028.');
  it.host.setAttribute('max-date', '2031-12-31');
  it.host.sfSyncFormState();
  assert.deepEqual([it.flags, it.sent], [[], '2030-01-01']);
});

test('a value the page wrote past its own bounds is not refused by Enter; an empty mask is empty', () => {
  const it = field({value: '2020-01-01', 'min-date': '2026-01-01'});
  it.enter();
  assert.deepEqual([it.flags, it.shown], [[], '']);
  const masked = field({mask: ''});
  masked.leave('__.__.____');
  assert.deepEqual(masked.flags, []);
  masked.leave('31.__.____');
  assert.deepEqual(masked.flags, ['badInput']);
});

test('a range takes no typing, so it refuses none', () => {
  const it = field({range: '', 'start-value': '2027-01-10', 'end-value': '2027-01-12'});
  it.leave('31.02.2027');
  assert.deepEqual([it.host._refused, it.flags, it.sent], [null, [], '2027-01-10/2027-01-12']);
});

test('every language says it, with the same places for the bound, the format and the text', () => {
  const keys = ['date-format', 'date-too-early', 'date-too-late', 'datetime-format', 'no-such-date', 'time-format', 'time-off-step', 'time-too-early', 'time-too-late'];
  const places = (word) => (word.match(/\{[a-z]+\}/gu) ?? []).sort().join();
  const english = words('en');
  const codes = readdirSync(new URL('../src/smart/input-date/lang/', import.meta.url)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
  assert.equal(codes.length, 11);
  for (const code of codes) for (const key of keys) {
    assert.ok(places(english[key]), key);
    assert.equal(places(words(code)[key] ?? ''), places(english[key]), `${code} ${key}`);
  }
});

test('the manifest names what the field can report', () => {
  const manifest = json('src/smart/input-date/component.json');
  assert.deepEqual(manifest.form.validity, ['value-missing', 'range-underflow', 'range-overflow', 'step-mismatch', 'bad-input', 'custom-error']);
});
