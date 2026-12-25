// sf-input-quantity 1.13.4: a page that writes the number back on every input
// (the View record card redraws the field on each key) keeps what the person
// types. Before, the write dropped the text and put the number written with
// its digits under the caret: 500 went out as 50, 12,5 as 1. The component's
// own class runs here over a small stand-in for the element base and a text box
// with a caret; the real element is the browser probe's
// (tests/browser/input-quantity-typing.browser.mjs).
// 1.13.5: a press that leaves the field holds its error line until the release.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as fields from '../src/smart/helpers/form-field.js';
import * as numbers from '../src/smart/input-quantity/value.mjs';

/* global Event, EventTarget, URL, document, process, setTimeout */

// The page the pointer is pressed on: the family's press record listens to it.
globalThis.document = new EventTarget();

const source = readFileSync(process.env.SF_QUANTITY_SOURCE || new URL('../src/smart/input-quantity/index.js', import.meta.url), 'utf8');

class Box {
  constructor() { this.attributes = new Map(); this.text = ''; this.caret = 0; }
  get value() { return this.text; }
  // As a browser's: a text written from script puts the caret at its end.
  set value(next) { this.text = next; this.caret = next.length; this.end = next.length; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  get selectionStart() { return this.caret; }
  get selectionEnd() { return this.end; }
  select(from = 0, to = this.text.length) { this.caret = from; this.end = to; }
}

class Base extends EventTarget {
  static get props() { return {}; }
  constructor() {
    super();
    this.attributes = new Map();
    this.box = new Box();
    this.sfInternals = {setValidity(flags) { this.flags = Object.keys(flags); }, setFormValue(value) { this.sent = value; }};
    this.isConnected = true;
    this.localName = 'sf-input-quantity';
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  setAttribute(name, value) {
    const before = this.getAttribute(name);
    this.attributes.set(name, String(value));
    this.attributeChangedCallback(name, before, String(value));
  }
  removeAttribute(name) {
    const before = this.getAttribute(name);
    this.attributes.delete(name);
    if (before !== null) this.attributeChangedCallback(name, before, null);
  }
  attributeChangedCallback() { this.stale = true; }
  onDisconnected() {}
  requestComponentUpdate() { this.stale = true; }
  // The element's next frame.
  draw() { if (this.stale) { this.stale = false; this.afterRender(); } }
  getProp() { return ''; }
  querySelector(selector) { return selector.endsWith('wrap input') ? this.box : null; }
  querySelectorAll() { return []; }
  contains() { return false; }
  sfHostState() {}
  sfSyncForm() { this.sfInternals.setFormValue(this.sfFormValue()); }
  sfWord(key) { return key; }
  sfEmit(type, detail) { this.asked = {type, ...detail}; return true; }
  syncInheritedState() {}
  get grouping() { return this.getAttribute('grouping') !== 'false'; }
  get removable() { return this.hasAttribute('removable'); }
  get disabled() { return this.hasAttribute('disabled'); }
  get readonly() { return this.hasAttribute('readonly'); }
  get name() { return this.getAttribute('name') ?? ''; }
  static define() {}
}

const given = {
  SfBaseElement: Base, elementFromManifest: () => Base, InheritedValueField: () => Base, manifest: {}, aliases: {}, languageFiles: {},
  camelName: (name) => name, pageLocale: () => 'ru', createFieldContract: () => ({}), ladderSize: (size) => size,
  bindFormReset: (input, sync) => { input.reset = sync; return () => {}; }, renderQuantityTemplate() {}, innerControlName: () => '',
  FormField: fields.FormField, ShownValidity: fields.ShownValidity, afterPress: fields.afterPress, syncFieldValidity: fields.syncFieldValidity, ...numbers,
};
const {SfQuantity, actions} = new Function(...Object.keys(given), `${source
  .replace(/^import [\s\S]*?;$/gmu, '').replace(/^export .*$/gmu, '')}\nreturn {SfQuantity, actions};`)(...Object.values(given));

// How a page answers `input`: not at all, or by writing the number back.
const HOSTS = {
  alone: null,
  'attribute at once': (host, value) => host.setAttribute('value', value ?? ''),
  'attribute before the next key': (host, value) => { host.later = () => host.setAttribute('value', value ?? ''); },
  // The write comes before the next key, the element's frame only after it.
  'attribute before the next key, drawn a key late': (host, value) => {
    host.later = () => { host.setAttribute('value', value ?? ''); host.late = 2; };
  },
  'property at once': (host, value) => { host.value = value; },
  'property before the next key': (host, value) => { host.later = () => { host.value = value; }; },
};

const field = (attributes = {}, answer = null) => {
  const host = new SfQuantity();
  for (const [name, value] of Object.entries(attributes)) host.setAttribute(name, value);
  host.stale = true;
  const {box} = host;
  const heard = {input: [], change: []};
  const settle = () => { const later = host.later; host.later = null; later?.(); if (host.late) host.late -= 1; if (!host.late) host.draw(); };
  for (const type of ['input', 'change']) {
    host.addEventListener(type, (event) => {
      heard[type].push(event.detail.value);
      answer?.(host, event.detail.value);
    });
  }
  const event = (more = {}) => ({target: box, currentTarget: box, preventDefault() { this.stopped = true; }, stopPropagation() {}, ...more});
  const write = (data, from, to) => {
    const before = event({inputType: data ? 'insertText' : 'deleteContentBackward', data});
    host.onBeforeInput(before);
    if (before.stopped) return;
    box.value = box.text.slice(0, from) + data + box.text.slice(to);
    box.select(from + data.length, from + data.length);
    host.onNativeInput(event());
    settle();
  };
  settle();
  const it = {
    host,
    box,
    heard,
    focus() { host.onInputFocus(event()); return it; },
    keys(text) { for (const key of text) write(key, box.caret, box.end); return it; },
    backspace(count = 1) {
      for (let at = 0; at < count; at += 1) write('', box.caret === box.end ? box.caret - 1 : box.caret, box.end);
      return it;
    },
    press(key) { const down = event({key}); host.onKeyDown(down); settle(); return down.stopped === true; },
    leave() { host.onNativeChange(event()); settle(); return it; },
    click(direction) { host.onStepClick(event({detail: 0}), direction); settle(); return it; },
    settle,
    get sent() { return host.sfInternals.sent; },
    get flags() { return host.sfInternals.flags; },
  };
  return it;
};

// [what, settings, keys (typed over the selected number), text, number, form, text after leaving, broken rules]
const CASES = {
  ru: [
    ['500', {}, '500', '500', 500, '500.00', '500,00'],
    ['12,5', {}, '12,5', '12,5', 12.5, '12.50', '12,50'],
    ['12.5 with a point', {}, '12.5', '12.5', 12.5, '12.50', '12,50'],
    ['0,05', {}, '0,05', '0,05', 0.05, '0.05', '0,05'],
    ['1000,25', {}, '1000,25', '1000,25', 1000.25, '1000.25', '1 000,25'],
    ['-12,5', {}, '-12,5', '-12,5', -12.5, '-12.50', '-12,50'],
    ['-0,5', {}, '-0,5', '-0,5', -0.5, '-0.50', '-0,50'],
    ['no minus over min 0', {min: '0'}, '-12,5', '12,5', 12.5, '12.50', '12,50'],
    ['past max', {max: '100'}, '500', '500', 500, '500.00', '500,00', ['rangeOverflow']],
    ['under min', {min: '10'}, '5', '5', 5, '5.00', '5,00', ['rangeUnderflow']],
    ['on the step', {step: '0.5'}, '12,5', '12,5', 12.5, '12.50', '12,50'],
    ['off the step', {step: '0.5'}, '12,3', '12,3', 12.3, '12.30', '12,30', ['stepMismatch']],
    ['off a step of 1 the page gave', {step: '1'}, '12,5', '12,5', 12.5, '12.50', '12,50', ['stepMismatch']],
    ['more digits than the field has', {}, '12,555', '12,555', 12.56, '12.56', '12,56'],
    ['a whole number', {precision: '0'}, '500', '500', 500, '500', '500'],
    ['three digits', {precision: '3'}, '1,125', '1,125', 1.125, '1.125', '1,125'],
  ],
  en: [
    ['500', {}, '500', '500', 500, '500.00', '500.00'],
    ['12.5', {}, '12.5', '12.5', 12.5, '12.50', '12.50'],
    ['12,5: the comma groups', {}, '12,5', '12,5', 125, '125.00', '125.00'],
    ['0.05', {}, '0.05', '0.05', 0.05, '0.05', '0.05'],
    ['1000.25', {}, '1000.25', '1000.25', 1000.25, '1000.25', '1,000.25'],
    ['1,000.25 grouped by hand', {}, '1,000.25', '1,000.25', 1000.25, '1000.25', '1,000.25'],
    ['-12.5', {}, '-12.5', '-12.5', -12.5, '-12.50', '-12.50'],
  ],
};
const plain = (text) => text.replace(/[\u00a0\u202f]/gu, ' ').replace(/\u2212/gu, '-');

for (const [how, answer] of Object.entries(HOSTS)) {
  for (const [locale, cases] of Object.entries(CASES)) {
    for (const [what, settings, keys, text, number, form, left, broken = []] of cases) {
      for (const value of ['', '7']) {
        test(`${how}, ${locale}, from «${value}»: ${what}`, () => {
          const it = field({precision: '2', locale, ...settings, ...(value ? {value} : {})}, answer).focus().keys(keys);
          assert.equal(it.box.text, text, 'the text stays as typed');
          assert.equal(it.host.value, number);
          assert.equal(it.heard.input.at(-1), number, 'what the page is told');
          assert.equal(it.sent, form, 'what the form sends');
          it.leave();
          assert.equal(plain(it.box.text), left);
          assert.equal(it.host.value, number);
          assert.deepEqual(it.flags, broken);
          assert.deepEqual(it.heard.change, [number], 'one change, on leaving');
        });
      }
    }
  }

  const start = (settings = {}) => field({precision: '2', locale: 'ru', value: '7', ...settings}, answer);

  test(`${how}: cleared to empty, then typed again`, () => {
    const it = start().focus().backspace();
    assert.equal(it.box.text, '');
    assert.equal(it.host.value, null);
    assert.equal(it.heard.input.at(-1), null);
    it.keys('500');
    assert.equal(it.box.text, '500');
    it.backspace(3).leave();
    assert.equal(it.box.text, '');
    assert.equal(it.sent, '');
    assert.deepEqual(it.heard.change, [null]);
  });

  test(`${how}: a digit in the middle leaves the caret where it was`, () => {
    const it = start({value: '1000'});
    it.focus().keys('1500');
    it.box.select(2, 2);
    it.keys('23');
    assert.equal(it.box.text, '152300');
    assert.equal(it.box.caret, 4);
    it.backspace();
    assert.equal(it.box.text, '15200');
    assert.equal(it.box.caret, 3);
    assert.equal(it.host.value, 15200);
  });

  test(`${how}: − and + step from what is typed`, () => {
    const it = start().focus().keys('12,5').click(1);
    assert.equal(it.box.text, '13,50');
    assert.equal(it.host.value, 13.5);
    assert.deepEqual(it.heard.input.slice(-2), [12.5, 13.5]);
    it.click(-1);
    assert.equal(it.box.text, '12,50');
    assert.deepEqual(it.heard.change, [12.5, 13.5, 12.5]);
    it.focus().keys('500').press('ArrowUp');
    assert.equal(it.host.value, 501);
  });

  test(`${how}: Enter commits; the number typed back is no change`, () => {
    const it = start().focus().keys('12,5');
    it.press('Enter');
    assert.equal(it.box.text, '12,50');
    assert.deepEqual(it.heard.change, [12.5]);
    it.focus().keys('9').backspace().keys('12,5').leave();
    assert.deepEqual(it.heard.change, [12.5]);
  });

  test(`${how}: «-» alone keeps the last number and stays in the box`, () => {
    const it = start().focus().keys('-');
    assert.equal(it.box.text, '-');
    assert.equal(it.host.value, 7);
    it.leave();
    assert.equal(it.box.text, '7,00');
    assert.deepEqual(it.heard, {input: [], change: []});
  });

  test(`${how}: a number of the page's own is taken`, () => {
    for (const write of [(host) => host.setAttribute('value', '42'), (host) => { host.value = 42; }, (host) => host.setValue('42')]) {
      const idle = start();
      write(idle.host);
      idle.settle();
      assert.equal(idle.box.text, '42,00');
      // While the person types too: the page's number takes the place of the text.
      const typing = start().focus().keys('12,5');
      write(typing.host);
      typing.settle();
      assert.equal(typing.box.text, '42,00');
      assert.equal(typing.host.value, 42);
      typing.leave();
      assert.deepEqual(typing.heard.change, [], 'the page is not told its own number');
      typing.focus().keys('3').leave();
      assert.equal(typing.host.value, 3);
      assert.deepEqual(typing.heard.change, [3]);
    }
  });

  test(`${how}: clear() empties a box that holds text`, () => {
    const it = start({value: ''}).focus().keys('-');
    actions.clear.call(it.host);
    it.settle();
    assert.equal(it.box.text, '');
  });

  test(`${how}: typed «0» and Enter in a cart line asks for removal`, () => {
    const it = start({min: '1', precision: '0', removable: ''}).focus().keys('0');
    it.press('Enter');
    assert.equal(it.host.asked?.source, 'typing');
    assert.equal(it.box.text, '7');
    assert.deepEqual(it.heard.change, []);
  });
}

test('Escape takes the typing back; a number the page holds already it leaves, and the key goes on to the page', () => {
  const alone = field({precision: '2', value: '7'}).focus().keys('12,5');
  assert.equal(alone.press('Escape'), true);
  assert.equal(alone.box.text, '7,00');
  assert.equal(alone.sent, '7.00');
  for (const answer of Object.values(HOSTS).filter(Boolean)) {
    const it = field({precision: '2', value: '7'}, answer).focus().keys('12,5');
    assert.equal(it.press('Escape'), false);
    assert.equal(it.host.value, 12.5);
    it.box.select();
    it.keys('-');
    assert.equal(it.press('Escape'), true);
    assert.equal(it.box.text, '12,50');
  }
});

test('a page that holds the number to its own bounds is obeyed', () => {
  const it = field({precision: '2', value: '7'}, (host, value) => host.setAttribute('value', Math.min(value, 100))).focus().keys('500');
  assert.equal(it.box.text, '100,00');
  assert.equal(it.host.value, 100);
});

test('a held + answered by the page on every step says one change', () => {
  for (const [how, answer] of Object.entries(HOSTS)) {
    const it = field({precision: '2', value: '7'}, answer);
    it.host._hold = {direction: 1};
    for (let step = 0; step < 3; step += 1) { it.host.stepBy(1, 'button', {change: false}); it.settle(); }
    it.host.stopHold();
    assert.deepEqual(it.heard, {input: [8, 9, 10], change: [10]}, how);
  }
});

// The default step is how far a press moves, not a rule for the value: only a
// step the page gave is checked, and every place that asks gets one answer.
const verdict = (it) => {
  it.host.showRangeError();
  return {flags: it.flags, word: it.host.rangeMessage, shown: it.host.shownInvalid, said: it.host._announcement};
};
const KEPT = {flags: [], word: '', shown: false, said: ''};
const BROKEN = {flags: ['stepMismatch'], word: 'step-mismatch', shown: true, said: 'step-mismatch'};

test('a field without a step of its own checks no multiple', () => {
  for (const step of [undefined, '', '0', '-0.5', 'any', 'one']) {
    for (const [keys, number] of [['12,5', 12.5], ['0,05', 0.05], ['1000,25', 1000.25]]) {
      for (const min of [undefined, '0', '0.01']) {
        const it = field({precision: '2', ...(step === undefined ? {} : {step}), ...(min ? {min} : {})}).focus().keys(keys).leave();
        assert.equal(it.host.value, number);
        assert.deepEqual(verdict(it), KEPT, `step ${step}, min ${min}, ${keys}`);
      }
    }
  }
});

test('min, max and the digits are checked without a step as before', () => {
  assert.deepEqual(verdict(field({precision: '2', max: '10'}).focus().keys('12,5').leave()).flags, ['rangeOverflow']);
  assert.deepEqual(verdict(field({precision: '2', min: '1'}).focus().keys('0,05').leave()).flags, ['rangeUnderflow']);
  assert.equal(field({precision: '2'}).focus().keys('12,555').leave().host.value, 12.56);
  assert.equal(field().focus().keys('12,5').box.text, '125', 'no digits: the mark is not typed');
});

test('a step the page gave is checked, 1 too, counted from min', () => {
  assert.deepEqual(verdict(field({precision: '2', step: '1'}).focus().keys('12,5').leave()), BROKEN);
  assert.deepEqual(verdict(field({precision: '2', step: '0.5'}).focus().keys('12,3').leave()), BROKEN);
  assert.deepEqual(verdict(field({precision: '2', step: '0.5'}).focus().keys('12,5').leave()), KEPT);
  assert.deepEqual(verdict(field({precision: '2', step: '1', min: '0.5'}).focus().keys('12,5').leave()), KEPT);
});

test('a step given later is checked from then on, and no longer once removed', () => {
  const it = field({precision: '2'}).focus().keys('12,5').leave();
  assert.deepEqual(verdict(it), KEPT);
  it.host.setAttribute('step', '1');
  it.settle();
  assert.deepEqual(verdict(it), BROKEN);
  it.host.removeAttribute('step');
  it.settle();
  // The drawing alone takes the line away: nobody has to leave the field again.
  assert.deepEqual({flags: it.flags, word: it.host.rangeMessage, shown: it.host.shownInvalid, said: it.host._announcement}, KEPT);
});

test('a value given at the start or put back by the reset to the inherited one is judged alike', () => {
  const it = field({precision: '2', value: '12.5'});
  assert.deepEqual(verdict(it), KEPT);
  it.host.clearOwnValue();
  assert.deepEqual(verdict(it), KEPT);
  assert.deepEqual(verdict(field({precision: '2', value: '12.5', step: '1'})), BROKEN);
});

test('without a step the buttons and the keys move by 1, a page by 10', () => {
  for (const step of [undefined, '0', 'any']) {
    const it = field({precision: '2', value: '12.5', ...(step ? {step} : {})});
    it.click(1); assert.equal(it.host.value, 13.5);
    it.click(-1); assert.equal(it.host.value, 12.5);
    it.press('ArrowUp'); assert.equal(it.host.value, 13.5);
    it.press('PageUp'); assert.equal(it.host.value, 23.5);
    it.press('PageDown'); assert.equal(it.host.value, 13.5);
    it.press('ArrowDown'); assert.equal(it.host.value, 12.5);
  }
});

// «0» and Enter in the remove mode: the page is asked, the number before the
// typing comes back. A page that wrote the 0 down is told that number, or it
// would hold 0 beside a field that shows 5 when the person says no.
for (const [how, answer] of Object.entries(HOSTS)) {
  const cart = (cancel = false) => {
    const it = field({locale: 'ru', precision: '0', value: '5', min: '1', 'remove-label': 'Удалить'}, answer);
    it.log = [];
    for (const type of ['input', 'change']) it.host.addEventListener(type, (event) => it.log.push(`${type} ${event.detail.value}`));
    Object.defineProperty(it.host, 'removeModeOn', {value: true});
    it.host.sfEmit = (type, detail) => { it.log.push(`${type} ${detail.value}`); return !cancel; };
    return it;
  };

  test(`${how}: 0 and Enter asks for removal and comes back to 5, in the field and in the page`, () => {
    const it = cart().focus().keys('0');
    assert.equal(it.press('Enter'), true, 'no submit');
    assert.equal(it.box.text, '5');
    assert.equal(it.host.value, 5);
    assert.deepEqual(it.log, answer ? ['input 0', 'remove 0', 'input 5'] : ['input 0', 'remove 0']);
    assert.equal(it.host.getAttribute('value') ?? '5', '5', 'the number the page wrote last');
    it.leave();
    assert.equal(it.heard.change.length, 0, 'nothing was changed');
    it.focus().keys('8').leave();
    assert.deepEqual(it.heard.change, [8]);
  });

  test(`${how}: a refused removal keeps the 0`, () => {
    const it = cart(true).focus().keys('0');
    it.press('Enter');
    assert.equal(it.host.value, 0);
    assert.deepEqual(it.log, ['input 0', 'remove 0', 'change 0']);
  });
}

// The page answers the request while it is being said. Chromium says change and
// blur to the box of a line taken out there; the line is gone by then.
const leaveBox = (it) => { it.host.onNativeChange({target: it.box, currentTarget: it.box, stopPropagation() {}}); it.host.commitDraft('commit'); };
const asking = (page, reply, settings = {}) => {
  const it = field({locale: 'ru', precision: '0', value: '5', min: '1', ...settings}, page);
  it.log = [];
  it.asks = 0;
  for (const type of ['input', 'change']) it.host.addEventListener(type, (event) => it.log.push(`${type} ${event.detail.value}`));
  Object.defineProperty(it.host, 'removeModeOn', {value: true});
  it.host.sfEmit = (type, detail) => { it.asks += 1; it.log.push(`remove ${detail.value} ${detail.source}`); return reply(it, it.asks) !== false; };
  // A press on the trash: its click ends a press that began on it.
  it.trash = () => {
    it.host.onStepPointerDown({button: 0, currentTarget: {disabled: false}}, -1);
    it.host.onStepClick({detail: 1, preventDefault() {}}, -1);
    it.settle();
    return it;
  };
  return it;
};
const takeOut = (it) => { it.host.isConnected = false; leaveBox(it); };
const ENTER = (it) => { it.press('Enter'); return it; };
const TRASH = (it) => it.trash();

for (const [how, page] of Object.entries(HOSTS)) {
  for (const [way, act, source] of [['Enter', ENTER, 'typing'], ['the trash', TRASH, 'button']]) {
    const request = ['input 0', `remove 0 ${source}`];

    test(`${how}, 0 and ${way}: a line taken out in the answer says nothing more`, () => {
      const it = act(asking(page, takeOut).focus().keys('0'));
      leaveBox(it);
      it.host.onDisconnected();
      assert.deepEqual(it.log, request);
    });

    test(`${how}, 0 and ${way}: a line taken out later, or never, says nothing more than the number that is back`, () => {
      const back = page ? ['input 5'] : [];
      const it = act(asking(page, () => {}).focus().keys('0'));
      assert.equal(it.box.text, '5');
      it.press('Enter');
      takeOut(it);
      assert.deepEqual(it.log, [...request, ...back]);
    });

    test(`${how}, 0 and ${way}: a question that takes the focus, answered no; then 0 again, then 8`, () => {
      const it = act(asking(page, leaveBox).focus().keys('0'));
      assert.deepEqual([it.box.text, it.host.value, it.heard.change], ['5', 5, []]);
      act(it.focus().keys('0'));
      assert.deepEqual([it.asks, it.box.text, it.heard.change], [2, '5', []], 'asked again, once');
      it.focus().keys('8').leave();
      assert.deepEqual(it.heard.change, [8]);
    });

    test(`${how}, 0 and ${way}: refused after the focus was taken, the 0 is one change with its error`, () => {
      const it = act(asking(page, (line) => { leaveBox(line); return false; }).focus().keys('0'));
      assert.deepEqual(it.log, [...request, 'change 0']);
      assert.deepEqual([it.box.text, it.host.shownInvalid], ['0', true]);
    });

    test(`${how}, 0 and ${way}: a number the page writes in its answer stays`, () => {
      const it = act(asking(page, (line) => { line.host.setAttribute('value', '3'); }).focus().keys('0'));
      it.leave();
      assert.deepEqual([it.box.text, it.host.value, it.log], ['3', 3, request]);
    });
  }

  test(`${how}: a line moved to another place in the answer goes on`, () => {
    const it = ENTER(asking(page, (line) => { takeOut(line); line.host.isConnected = true; }).focus().keys('0'));
    assert.deepEqual([it.box.text, it.host.value, it.heard.change], ['5', 5, []]);
    it.focus().keys('7').leave();
    assert.deepEqual(it.heard.change, [7]);
  });

  test(`${how}: the bound typed, then the trash: the change comes before the request, never after`, () => {
    const it = TRASH(asking(page, takeOut).focus().keys('1'));
    leaveBox(it);
    assert.deepEqual(it.log, ['input 1', 'change 1', 'remove 1 button']);
  });

  test(`${how}: − down to the bound, then the trash: the line goes, nothing after`, () => {
    const it = asking(page, takeOut, {value: '2'}).click(-1);
    assert.deepEqual(it.log, ['input 1', 'change 1']);
    TRASH(it);
    leaveBox(it);
    assert.deepEqual(it.log, ['input 1', 'change 1', 'remove 1 button']);
  });

  test(`${how}: a number begun is committed when the field is left or taken out with no request`, () => {
    for (const settings of [{}, {min: '1'}]) {
      const it = field({precision: '0', value: '5', ...settings}, page).focus().keys('8');
      it.host.isConnected = false;
      leaveBox(it);
      assert.deepEqual(it.heard.change, [8]);
    }
  });
}

// A press straight from the field, in the browser's order: the pointer goes down
// on the button, the box says change and blur, the pointer goes up, the button
// gets its click, and a task later the field draws what is wrong.
const pointer = (type) => document.dispatchEvent(new Event(type));
const task = () => new Promise((done) => { setTimeout(done, 5); });
const wrong = (answer, settings = {}) => field({value: '5', max: '100', step: '1', ...settings}, answer).focus().keys('500');
const blur = (it) => { it.leave(); it.host.commitDraft('commit'); it.host.dispatchEvent(new Event('focusout')); it.settle(); };
const shown = (it) => ({shown: it.host.shownInvalid, said: it.host._announcement});
const NO_LINE = {shown: false, said: ''};
const LINE = {shown: true, said: 'range-overflow'};

for (const [how, answer] of Object.entries(HOSTS)) {
  test(`${how}: a press from the field draws the error after the release, the rest at once`, async () => {
    const it = wrong(answer);
    pointer('pointerdown');
    pointer('mousedown');
    blur(it);
    await task();
    assert.deepEqual(shown(it), NO_LINE, 'the button is still under the pointer');
    assert.deepEqual([it.host.value, it.sent, it.flags, it.heard.change], [500, '500', ['rangeOverflow'], [500]]);
    pointer('pointerup');
    pointer('mouseup');
    assert.deepEqual(shown(it), NO_LINE, 'the click comes first');
    await task();
    assert.deepEqual(shown(it), LINE);
  });

  test(`${how}: Tab, Enter and a blur from script show the error at once`, () => {
    const left = wrong(answer);
    blur(left);
    assert.deepEqual(shown(left), LINE);
    const entered = wrong(answer);
    entered.press('Enter');
    assert.deepEqual(shown(entered), LINE);
  });
}

test('a touch: the box is left by the mousedown the browser makes after the finger is up', async () => {
  const it = wrong(HOSTS['attribute at once']);
  pointer('pointerdown');
  pointer('pointerup');
  pointer('mousedown');
  blur(it);
  await Promise.resolve();
  assert.deepEqual(shown(it), NO_LINE);
  pointer('mouseup');
  assert.deepEqual(shown(it), NO_LINE);
  await task();
  assert.deepEqual(shown(it), LINE);
});

test('a press the browser takes away shows the error too', async () => {
  for (const end of ['pointercancel', 'dragend', 'mouseup']) {
    const it = wrong(null);
    pointer('pointerdown');
    blur(it);
    pointer(end);
    await task();
    assert.deepEqual(shown(it), LINE, end);
  }
});

test('a release the page never hears shows the error after the hold', async (t) => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const it = wrong(null);
  pointer('pointerdown');
  blur(it);
  t.mock.timers.tick(3999);
  assert.deepEqual(shown(it), NO_LINE);
  t.mock.timers.tick(1);
  t.mock.timers.tick(1);
  assert.deepEqual(shown(it), LINE);
});

test('pressed again at once: the error waits for the last release and comes once', async () => {
  const it = wrong(null);
  pointer('pointerdown');
  blur(it);
  pointer('pointerup');
  pointer('pointerdown');
  await task();
  assert.deepEqual(shown(it), NO_LINE);
  pointer('pointerup');
  await task();
  assert.deepEqual(shown(it), LINE);
});

test('what the press did is read at the release', async () => {
  const during = async (act, settings) => {
    const it = wrong(null, settings);
    pointer('pointerdown');
    blur(it);
    act(it);
    it.settle();
    pointer('pointerup');
    await task();
    it.settle();
    return it;
  };
  assert.equal((await during((it) => { it.host.isConnected = false; })).host._rangeShown, false, 'taken off the page');
  assert.equal((await during((it) => it.host.setAttribute('disabled', ''))).host._rangeShown, false, 'switched off');
  assert.equal((await during((it) => it.host.setAttribute('readonly', ''))).host._rangeShown, false, 'made read only');
  assert.deepEqual(shown(await during((it) => it.host.setValue(50))), NO_LINE, 'the page wrote a right number');
  assert.deepEqual(shown(await during((it) => it.host.setAttribute('max', '1000'))), NO_LINE, 'the bound moved');
  assert.deepEqual(shown(await during((it) => it.focus().keys('7'))), NO_LINE, 'typed in again');
  assert.deepEqual(shown(await during(() => {})), LINE);
});

test('a reset pressed from the field leaves no error', async () => {
  const it = wrong(null);
  pointer('pointerdown');
  blur(it);
  pointer('pointerup');
  // The form's reset is told a task after the click.
  setTimeout(() => { it.box.reset(); it.host.formResetCallback(); }, 0);
  await task();
  it.settle();
  assert.deepEqual(shown(it), NO_LINE);
  assert.equal(it.host.value, 5);
});

test('the field\'s own − and + pressed over a wrong number: the step from the bound, no error on the way', async () => {
  const press = async (settings, keys, direction) => {
    const it = field({value: '5', min: '1', max: '100', step: '1', ...settings}).focus().keys(keys);
    const button = {disabled: false};
    pointer('pointerdown');
    it.host.onStepPointerDown({button: 0, currentTarget: button}, direction);
    const held = it.host._rangeShown;
    it.host.stopHold();
    pointer('pointerup');
    await task();
    return [held, it.host.value, it.host._rangeShown, it.heard.change.at(-1)];
  };
  assert.deepEqual(await press({}, '500', -1), [false, 100, false, 100]);
  assert.deepEqual(await press({}, '50', 1), [false, 51, false, 51]);
});
