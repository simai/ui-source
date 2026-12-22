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
 * sf-wizard 1.5.5 and earlier may hold the answer of a field with two names
 * under its `name` attribute: with no field that submits under it, the answer
 * goes to the fields that carry it, unless the draft has their own answer.
 */
export function fieldsFor(root, name, answers = {}) {
  const fields = Array.from(root.querySelectorAll(NAMED));
  const found = fields.filter((control) => fieldName(control) === name);
  if (found.length) return found;
  return fields.filter((control) => control.getAttribute('name') === name && !Object.hasOwn(answers, fieldName(control)));
}
