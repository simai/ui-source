// The named fields of a step, each under the name its answer goes by: one
// reading for collecting the answers, putting a kept draft back and naming the
// wrong fields, so what was kept under a name is found under it again.
//
// A native control and a Framework field submit under `name`. A field that
// names its form entry itself says so in `input-name`, which wins over `name`
// (sf-input-date). The attributes are read, not the element's properties: the
// draft is put back before every field has its code.

/** What stands for a named field in a selector. */
export const NAMED = '[name], [input-name]';

/** The name a field submits its value under; '' for none. */
export function fieldName(control) {
  const own = control?.localName?.includes('-') ? control.getAttribute('input-name') : '';
  return own || control?.getAttribute?.('name') || '';
}

/**
 * The fields of root an answer kept under `name` belongs to. A draft of
 * sf-wizard 1.5.5 and earlier (old) kept every answer under the `name`
 * attribute: it goes back to the field that carries it. Where fields that
 * submit under different names share that attribute, nobody can tell whose
 * answer it is, and it goes to none: no answer is better than another field's.
 */
export function fieldsFor(root, name, old = false) {
  const fields = Array.from(root.querySelectorAll(NAMED));
  if (!old) return fields.filter((control) => fieldName(control) === name);
  const found = fields.filter((control) => control.getAttribute('name') === name);
  return new Set(found.map(fieldName)).size > 1 ? [] : found;
}

const isOn = (value) => value !== null && value !== 'false';

// A Framework field is known by its traits, not by its tag: the page places
// the fields, the wizard draws none of them.
const isHost = (control) => Boolean(control?.localName?.includes('-'));

/** A Framework field whose code has not come yet: its attributes are all there is. */
const isWaiting = (control) => isHost(control) && Boolean(globalThis.customElements) && !globalThis.customElements.get(control.localName);

/** Whether a field chooses a period: the setting range (sf-input-date), which holds in date mode only. */
export function isPeriod(control) {
  if (!isHost(control)) return false;
  if (typeof control.range === 'boolean') return control.range;
  return isOn(control.getAttribute('range')) && ['', 'date'].includes(control.getAttribute('mode') || '');
}

/**
 * The [start, end] of a kept period, null when it is not one. A form keeps
 * start/end, or the start alone while no end is chosen; outside a form
 * sf-wizard 1.5.6 and earlier kept the list [start, end].
 */
export function periodOf(value) {
  if (typeof value === 'string') {
    const [start, end = '', ...more] = value.split('/');
    return more.length ? null : [start, end];
  }
  if (!Array.isArray(value) || value.length !== 2) return null;
  // Two fields' answers under one name are a list too, of whole periods.
  return value.every((one) => typeof one === 'string' && !one.includes('/')) ? [...value] : null;
}

/**
 * What a field outside any form answers: its value, a period as the start/end
 * a form gets from it (its value is a list, and a list among the answers is a
 * name given twice).
 */
export function answerOf(control) {
  if (isPeriod(control) && typeof control.sfFormValue === 'function') return control.sfFormValue() ?? '';
  return control.value ?? '';
}

/**
 * A kept answer put back into its field. A field takes it as its value, so it
 * draws it; one whose code has not come yet takes the attribute. A period is
 * [start, end], a property alone (sf-input-date reads one set before its code
 * came); its preset gives way: it wins over the dates, and the dates are what
 * the draft holds. A list belongs to several fields and goes to none of them;
 * the name of a file is no file, and the browser throws when it is written.
 */
export function putAnswer(control, value) {
  if (control.localName === 'input' && control.type === 'file') return;
  if (isPeriod(control)) {
    const period = periodOf(value);
    if (!period) return;
    control.removeAttribute('preset');
    control.value = period;
  } else if (!Array.isArray(value)) {
    if ('value' in control) control.value = value;
    else control.setAttribute('value', value);
  }
}

// A box is a field whose answer is its mark: checked, it submits its value,
// not checked, nothing at all. So the answers alone do not say that a person
// took a mark off, and a box's value is never written: only its mark is.
/** Whether a field is a box: a native checkbox or radio, or a Framework field whose manifest says its form value is checked. */
export function isBox(control) {
  if (isHost(control)) return control.constructor?.manifest?.form?.value === 'checked';
  return control?.localName === 'input' && ['checkbox', 'radio'].includes(control.type);
}

/** A node inside a [hidden] element that stands within root (root's own hidden, a closed step, does not count). */
export function hiddenWithin(node, root) {
  const hidden = node.parentElement?.closest('[hidden]');
  return Boolean(hidden && hidden !== root && root.contains(hidden));
}

/** What a box submits when it is checked; "on" without a value, as a native one. */
function boxValue(box) {
  return typeof box.value === 'string' ? box.value : box.getAttribute('value') ?? 'on';
}

// true, false, or null: a switch with an inherited value that has no state of
// its own. The host's attribute is its state, before its code came and after.
function markOf(box) {
  if (!isHost(box)) return Boolean(box.checked);
  if (box.getAttribute('inherited-value') && !box.hasAttribute('checked')) return null;
  return typeof box.checked === 'boolean' ? box.checked : isOn(box.getAttribute('checked'));
}

function mark(box, state) {
  if (!isHost(box)) { box.checked = state === true; return; }
  if (markOf(box) === state) return;
  if (state) box.setAttribute('checked', '');
  else if (state === false && box.getAttribute('inherited-value')) box.setAttribute('checked', 'false');
  else box.removeAttribute('checked');
  box.removeAttribute('indeterminate'); // a press takes the dash off
}

/**
 * The marks of a step's boxes, for the draft: {name: [{value, checked}]} in
 * the page's order. A disabled box is the page's, not the person's, and a
 * native box drawn inside a Framework field is that field's.
 */
export function checksOf(root) {
  const checks = {};
  for (const box of root.querySelectorAll(NAMED)) {
    const name = fieldName(box);
    if (!name || !isBox(box) || box.disabled || box.matches(':disabled')) continue;
    if (!box.closest('form') && hiddenWithin(box, root)) continue;
    if (!isHost(box) && box.parentElement?.closest(NAMED)?.constructor?.formAssociated) continue;
    if (!Object.hasOwn(checks, name)) checks[name] = [];
    checks[name].push({value: boxValue(box), checked: markOf(box)});
  }
  return checks;
}

/** Each box gets the mark kept for its value; boxes with one value, in the page's order. One nothing was kept for stays as the page gave it. */
function putChecks(boxes, kept) {
  if (!Array.isArray(kept)) return;
  const left = kept.filter((one) => one && [true, false, null].includes(one.checked));
  for (const box of boxes) {
    const at = left.findIndex((one) => one.value === boxValue(box));
    if (at >= 0) mark(box, left.splice(at, 1)[0].checked);
  }
}

/**
 * The marks by the answers alone, for a draft of 1.5.6 and earlier, which kept
 * no others: a box is checked when its value is among them. Boxes with one
 * value, some of them checked: which ones cannot be told, they stay.
 */
function putChecksByAnswer(boxes, value) {
  const answers = [].concat(value).map(String);
  const count = (list, one) => list.filter((other) => other === one).length;
  const values = boxes.map(boxValue);
  boxes.forEach((box, at) => {
    const kept = count(answers, values[at]);
    if (!kept || kept >= count(values, values[at])) mark(box, kept > 0);
  });
}

/**
 * The answers of a name put back into fields nothing says to be boxes or not
 * (a draft without marks). One that still waits for its code takes the answer
 * as its value; if it turns out to be a box, it gets its own value back and
 * the mark instead.
 */
function putUnmarked(fields, value) {
  for (const control of fields) if (!isBox(control) && !isWaiting(control)) putAnswer(control, value);
  const waiting = fields.filter(isWaiting);
  if (!waiting.length) { putChecksByAnswer(fields.filter(isBox), value); return; }
  const own = waiting.map((control) => control.getAttribute('value'));
  for (const control of waiting) putAnswer(control, value);
  Promise.all(waiting.map((control) => globalThis.customElements.whenDefined(control.localName))).then(() => {
    waiting.forEach((control, at) => {
      if (!isBox(control)) return;
      if (own[at] === null) control.removeAttribute('value');
      else control.setAttribute('value', own[at]);
    });
    putChecksByAnswer(fields.filter(isBox), value);
  });
}

/**
 * A step's draft put back into its fields: the answers, and the marks of the
 * boxes (checks, whose names say which fields are boxes before their code
 * comes). old: a draft that kept its answers under the name attribute.
 */
export function putDraft(root, answers, checks, old = false) {
  const kept = checks && typeof checks === 'object' ? checks : {};
  for (const [name, value] of Object.entries(answers || {})) {
    const fields = fieldsFor(root, name, old);
    if (!Array.isArray(kept[name])) putUnmarked(fields, value);
    else for (const control of fields) if (!isBox(control) && !isWaiting(control)) putAnswer(control, value);
  }
  for (const [name, marks] of Object.entries(kept)) {
    putChecks(fieldsFor(root, name).filter((control) => isBox(control) || isWaiting(control)), marks);
  }
}
