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
