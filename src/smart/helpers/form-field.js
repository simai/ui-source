// The form half of a field made from its component.json (standard
// simai.smart-component 1.3.8 §17.1, §17.2), over the element that
// core/js/element-manifest.js gives:
//
//   const Element = elementFromManifest(manifest, {base: SfBaseElement, ...});
//   class SfThing extends FormField(Element) { ... }
//
// The manifest runtime makes the element form-associated and gives it
// `sfFormValue()` and `sfSyncForm()`. What a field adds here:
//
// - validity (§17.2): `value-missing` while `required` and the form value is
//   empty, and `custom-error` from setCustomValidity() or the action
//   set-error; both live in ElementInternals, so `form.checkValidity()`,
//   `:invalid` and a submit see them. A component says what is missing and
//   where the browser points with `fieldValidity()`;
// - reset (§17.1 item 4): `form.reset()` calls `fieldReset()`, which returns
//   the component to its default without events, then the form is told again;
// - restore: `formStateRestoreCallback` hands the saved form value to
//   `fieldRestore(state)` when the component has one.
//
// Without ElementInternals (an old browser) every call here is a no-op and the
// component keeps its named inner control, as before (§16 item 11).

export const FormField = (Base) => class extends Base {
  /** What the browser shows for a missing value; a component overrides it. */
  fieldValidity() {
    const required = this.hasAttribute('required') && this.getAttribute('required') !== 'false';
    const value = this.sfFormValue?.();
    return {
      valueMissing: required && !this.disabled && (value === null || value === undefined || value === ''),
      message: this.sfWord?.('value-missing') || 'value-missing',
      anchor: null,
    };
  }

  /** §17.2: a custom error keeps the form from submitting until it is cleared. */
  setCustomValidity(message = '') {
    this._fieldCustomError = String(message ?? '');
    this.fieldSyncValidity();
  }

  fieldSyncValidity() {
    const internals = this.sfInternals;
    if (!internals) return;
    const custom = this._fieldCustomError || '';
    const {valueMissing = false, message = '', anchor = null} = this.fieldValidity() || {};
    const flags = {};
    let text = '';
    if (custom) {
      flags.customError = true;
      text = custom;
    }
    if (valueMissing) {
      flags.valueMissing = true;
      text = text || message || 'value-missing';
    }
    try {
      if (Object.keys(flags).length) {
        const target = anchor && this.contains(anchor) ? anchor : undefined;
        internals.setValidity(flags, text, target);
      } else {
        internals.setValidity({});
      }
    } catch (error) {
      this.reportComponentError?.(error, 'validity');
    }
  }

  /** The form value and the validity, told to the form together. */
  fieldSyncForm() {
    this.sfSyncForm?.();
    this.fieldSyncValidity();
  }

  formResetCallback() {
    if (typeof this.fieldReset === 'function') {
      try {
        this.fieldReset();
      } catch (error) {
        this.reportComponentError?.(error, 'form reset');
      }
    }
    this.fieldSyncForm();
  }

  formStateRestoreCallback(state) {
    if (typeof this.fieldRestore === 'function') this.fieldRestore(state);
    this.fieldSyncForm();
  }
};
