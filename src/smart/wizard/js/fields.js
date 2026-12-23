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

/** Whether a field is sf-input-date choosing a period (its range holds in date mode only). */
export function isPeriod(control) {
  if (!['sf-input-date', 'sf-datepicker'].includes(control?.localName)) return false; // its former tag as well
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
 * the draft holds. A list belongs to several fields and goes to none of them.
 */
export function putAnswer(control, value) {
  if (control.type === 'checkbox' || control.type === 'radio') {
    control.checked = [].concat(value).map(String).includes(String(control.value));
  } else if (isPeriod(control)) {
    const period = periodOf(value);
    if (!period) return;
    control.removeAttribute('preset');
    control.value = period;
  } else if (!Array.isArray(value)) {
    if ('value' in control) control.value = value;
    else control.setAttribute('value', value);
  }
}
