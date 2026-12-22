// The form name of the value (1.18.3). The browser names a form-associated
// element's entry after the host's own `name` attribute and leaves the element
// out of the form when there is none, so `input-name` -- which wins over `name`
// -- has to reach the form as an entry of its own. No DOM, so the rule is
// unit-tested as it is (tests/input-date-input-name.contract.test.mjs).

/**
 * The arguments of ElementInternals.setFormValue() for a value. Under the
 * host's own name: the value alone, and the browser names it. Under another
 * name: one entry with that name, which the browser submits instead of the
 * host's, and the bare value as the state it keeps for the element.
 *
 * @param {string|null} value sfFormValue(): null submits nothing.
 * @param {string} inputName the input-name attribute.
 * @param {string} hostName the host's name attribute.
 * @returns {[value: string|FormData|null, state?: string]}
 */
export function formEntry(value, inputName, hostName) {
    if (value === null || value === undefined || !inputName || inputName === hostName) return [value];
    const entry = new FormData();
    entry.append(inputName, value);
    return [entry, value];
}
