import SfBaseElement, { toAttributeName } from '../../core/js/smart-base';
import {
  bindRangeSlider,
  formatRangeSliderNumber,
  formatRangeSliderText,
  getRangeSliderValue,
  setRangeSliderValue,
  unbindRangeSlider,
} from '../../component/range-slider/js/_range_slider';
import { renderRangeSliderTemplate } from './js/templates/default';
import { setLoaderDragState } from '../helpers/loaderDragState';
import { elementFromManifest } from '../../core/js/element-manifest';
import { noteDeprecated } from '../../core/js/deprecations.js';
import { fieldSize } from '../../component/field-size';
import { instancePath, partId } from '../../core/js/instance-path.js';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).


function serializeValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '')).join(',');
  }

  if (value === null || value === undefined) {
    return '';
  }

  return String(value);
}

function firstValue(value) {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }

  return String(value ?? '').split(',')[0] ?? '';
}

function getValueHandleCount(value) {
  if (Array.isArray(value)) {
    return Math.min(Math.max(value.length, 1), 2);
  }

  const normalized = String(value ?? '');
  if (normalized.includes(',')) {
    return 2;
  }

  return 1;
}

// label was how each handle showed its value (none | text | tooltip) until
// 1.4.0; it is the visible name of the field now, as on every field (owner
// decision C78), and that setting is value-display. Those three words in label
// keep their old meaning until 2027-01-01 and are noted in SF.deprecations
// (change journal attribute-slider-range-c78).
const VALUE_DISPLAYS = ['none', 'text', 'tooltip'];

function legacyValueDisplay(element) {
  const label = String(element.getAttribute('label') ?? '').trim().toLowerCase();
  return VALUE_DISPLAYS.includes(label) ? label : null;
}

// The marks of the scale, placed on the range: the ends (scale) or the
// author's list "value:text,...", each at its share of the track.
function scaleMarks(element) {
  const min = Number(element.min ?? 0);
  const max = Number(element.max ?? 100);
  const span = max - min;
  if (!(span > 0)) return [];
  const raw = String(element.getAttribute('marks') ?? '').trim();
  const list = raw
    ? raw.split(',').map((item) => {
      const at = item.indexOf(':');
      const value = Number((at < 0 ? item : item.slice(0, at)).trim());
      return {value, text: at < 0 ? null : item.slice(at + 1).trim()};
    }).filter((mark) => Number.isFinite(mark.value) && mark.value >= min && mark.value <= max)
    : element.hasAttribute('scale') && element.getAttribute('scale') !== 'false' ? [{value: min, text: null}, {value: max, text: null}] : [];
  return list.map((mark) => ({
    ...mark,
    percent: ((mark.value - min) / span) * 100,
    edge: mark.value === min ? 'start' : mark.value === max ? 'end' : '',
  }));
}

// A number typed in the from/to field, read the way the slider writes it:
// the locale's group marks and spaces go, its decimal mark (and the other of
// «.» and «,» where the locale does not group with it) is a point. NaN for
// text that is not a number.
function parseTyped(text, locale, units = []) {
  let group = ',';
  let decimal = '.';
  try {
    const parts = new Intl.NumberFormat(locale || undefined).formatToParts(12345.6);
    group = parts.find((part) => part.type === 'group')?.value ?? group;
    decimal = parts.find((part) => part.type === 'decimal')?.value ?? decimal;
  } catch { /* the platform's default marks */ }
  // The field's own unit and any currency sign go as the spaces do (RF-1,
  // C202): «12500 ₽», «12 500₽» and «$ 12,500» are the number the box shows.
  let value = String(text ?? '');
  for (const unit of units) {
    const own = String(unit ?? '').trim();
    if (own) value = value.split(own).join('');
  }
  value = value.replace(/\p{Sc}/gu, '').replace(/[\s\u00a0\u202f]/gu, '').replace(/[\u2212\u2013]/gu, '-');
  const groupMark = group.replace(/[\s\u00a0\u202f]/gu, '');
  if (groupMark && groupMark !== decimal) value = value.split(groupMark).join('');
  value = value.split(decimal).join('.');
  if (decimal !== ',' && groupMark !== ',') value = value.split(',').join('.');
  if (!/^-?\d*(?:\.\d*)?$/u.test(value) || !/\d/u.test(value)) return Number.NaN;
  return Number(value);
}

function getSliderHandleCount(root) {
  if (!(root instanceof HTMLElement)) {
    return 0;
  }

  return root.querySelectorAll('.sf-range-slider-handle').length || 0;
}

// sf-slider-range from its component.json (standard simai.smart-component
// 1.3.8 §3, §4, §8, §16.20): the settings are attributes and properties made by
// core/js/element-manifest.js and its dated aliases are aliases.json -- prefix
// is prefix-text, and the old change names follow change.
const RangeSliderElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
});

// The class component's events, copied onto the host under their old method
// names. Outside the interface: change is the host's own (sfEmit), and the
// shim sends sf-range-slider-change and onSliderChange after it.
const sliderEventAliases = {
  'sf-range-slider-update': 'onSliderUpdate',
  'sf-range-slider-set': 'onSliderSet',
  'sf-range-slider-start': 'onSliderStart',
  'sf-range-slider-end': 'onSliderEnd',
};

class SfRangeSlider extends RangeSliderElement {
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: 'template', default: 'default' },
      // A number or null, read as the manifest's accessor reads it (§4.2).
      step: {
        type: Number,
        default: null,
        parser: (raw, fallback) => (raw !== undefined && raw !== null && String(raw).trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : fallback),
      },
      rootClass: { default: '' },
    };
  }


  constructor() {
    super();
    this._boundRoot = null;
    this._syncingValueAttribute = false;
    this._syncingMultipleAttribute = false;
    this._loaderObserverLocked = false;
    this._autoMultiple = false;
    this._explicitMultiple = null;
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) {
      return;
    }

    if (name === 'value' && this._syncingValueAttribute) {
      return;
    }

    if (name === 'multiple' && !this._syncingMultipleAttribute) {
      this._autoMultiple = false;
      this._explicitMultiple =
        newValue === null ? false : this.getBooleanAttr('multiple', true);
    }

    if (name === 'value') {
      this.syncAutoMultipleAttribute(newValue);
    }

    super.attributeChangedCallback(name, oldValue, newValue);
  }

  get step() {
    return this.getProp('step');
  }

  get start() {
    return this.getAttribute('start') || '';
  }

  get value() {
    const sliderValue = this.getValue();
    if (sliderValue !== null && sliderValue !== undefined) {
      return serializeValue(sliderValue);
    }

    return this.getAttribute('value') || this.start || '0';
  }

  set value(nextValue) {
    this.setValue(nextValue);
  }

  get hasExplicitMultiple() {
    return this._explicitMultiple !== null || (this.hasAttribute('multiple') && !this._autoMultiple);
  }

  get multiple() {
    if (this._explicitMultiple !== null) {
      return this._explicitMultiple;
    }

    if (this.hasExplicitMultiple) {
      return this.getBooleanAttr('multiple', false);
    }

    return getValueHandleCount(this.getAttribute('value') || this.start) > 1;
  }

  syncAutoMultipleAttribute(value) {
    if (this.hasExplicitMultiple) {
      return;
    }

    const shouldBeMultiple = getValueHandleCount(value) > 1;
    if (shouldBeMultiple) {
      this._autoMultiple = true;
      if (!this.hasAttribute('multiple')) {
        this._syncingMultipleAttribute = true;
        this.setAttribute('multiple', '');
        this._syncingMultipleAttribute = false;
      }
      return;
    }

    if (this._autoMultiple) {
      this._autoMultiple = false;
      this._syncingMultipleAttribute = true;
      this.removeAttribute('multiple');
      this._syncingMultipleAttribute = false;
    }
  }

  get margin() {
    return this.getAttribute('margin') || '';
  }

  get connect() {
    return this.getAttribute('connect') || '';
  }

  get keyboard() {
    return this.getBooleanAttr('keyboard', true);
  }

  // The visible name above the slider (C78). A former value-display word is
  // not a name.
  get label() {
    if (legacyValueDisplay(this)) return '';
    return this.getAttribute('label') || '';
  }

  // The three form sizes (S5): the slider row is the control height of the step.
  get size() {
    return fieldSize(this.getAttribute('size') || '1', 'sf-slider-range');
  }

  get valueDisplay() {
    const own = String(this.getAttribute('value-display') ?? '').trim().toLowerCase();
    if (VALUE_DISPLAYS.includes(own)) return own;
    const legacy = legacyValueDisplay(this);
    if (legacy) {
      noteDeprecated({component: 'sf-slider-range', kind: 'attribute', from: `label="${legacy}"`, to: `value-display="${legacy}"`,
        since: '2026-11-12', remove_after: '2027-01-01'});
      return legacy;
    }
    return 'none';
  }

  get suffix() {
    return this.getAttribute('suffix') || '';
  }

  get lowerLabel() {
    return this.getAttribute('lower-label') || '';
  }

  get upperLabel() {
    return this.getAttribute('upper-label') || '';
  }


  get tooltipPosition() {
    return this.getAttribute('tooltip-position') || '';
  }

  get textPosition() {
    return this.getAttribute('text-position') || '';
  }

  get labelPosition() {
    return this.getAttribute('label-position') || '';
  }

  get disabled() {
    return this.getBooleanAttr('disabled', false);
  }

  set disabled(nextValue) {
    this.setDisabled(!!nextValue);
  }

  get initialValue() {
    return this.getAttribute('value') || this.start || '0';
  }

  templateContext() {
    const props = this.getPropsContext();
    const valueDisplay = this.valueDisplay;
    const name = this.label;

    return this.createTemplateContext({
      ...props,
      component: this,
      rootClass: this.getRootClass(),
      multiple: this.multiple,
      start: this.initialValue,
      name,
      nameId: name ? `${partId(instancePath(this, {kind: 'sf-range-slider'}))}--name` : '',
      // The help line under the field and the «?» after its label (C153,
      // field parity with sf-input): the line describes the handles and the
      // from/to boxes.
      hint: props.hint || '',
      help: name ? props.help || '' : '',
      hintId: props.hint ? `${partId(instancePath(this, {kind: 'sf-range-slider'}))}--hint` : '',
      valueDisplay,
      size: this.size,
      // The class draws a tooltip over each handle; the value as text sits at
      // the end of the name line, drawn here (C78).
      handleLabel: valueDisplay === 'tooltip' ? 'tooltip' : 'none',
      outputText: this.outputText(),
      scaleMarks: scaleMarks(this),
      // field and ticks: the properties' reading (the base's: present and
      // empty, or a word for true), so the template and the property agree
      // (template-context probe).
      field: this.field,
      fieldLabels: this.fieldLabels(),
      fieldWords: [this.sfWord('from'), this.sfWord('to')],
      fieldUnit: [this.prefixText, this.suffix].map((unit) => String(unit ?? '').trim()).filter(Boolean).join(' '),
      fieldDecimal: String(this.step ?? '').includes('.') || Number(this.getAttribute('precision')) > 0,
      ticks: this.ticks,
    });
  }

  // Each number of the from/to field is named as its handle is: lower-label and
  // upper-label, else one phrase of the language with the field's name or the
  // host's aria-label in it (from-label «{name}, от»), else the word alone.
  // The name has its place in the phrase, not glued before or after it (C177).
  fieldLabels() {
    const name = this.label || this.getAttribute('aria-label') || '';
    if (!this.multiple) return [name];
    return [[this.lowerLabel, 'from'], [this.upperLabel, 'to']].map(([own, key]) => own
      || (name ? this.sfWord(`${key}-label`, {vars: {name}}) : this.sfWord(key)));
  }

  // The numbers of the from/to field follow the handles; the box being typed in
  // is left alone. The rulers beside each box hold the ends of the range in the
  // slider's writing, so every box is as wide as the wider end: a value never
  // outgrows its box (C80, acceptance R2). A ruler takes the box's text size,
  // which core raises to 16px on a touch phone (touch_fields, no zoom on focus).
  syncField(values) {
    const root = this.getSliderRoot();
    const inputs = this.querySelectorAll('.sf-range-slider-field-input');
    if (!root || !inputs.length) return;
    const list = values ?? String(this.value || '').split(',').map(Number).filter(Number.isFinite);
    const ends = [this.min, this.max].map((bound) => formatRangeSliderNumber(root, bound));
    this.querySelectorAll('.sf-range-slider-field-box').forEach((box) => {
      const input = box.querySelector('.sf-range-slider-field-input');
      const size = input ? getComputedStyle(input).fontSize : '';
      box.querySelectorAll('.sf-range-slider-field-ruler').forEach((ruler, index) => {
        if (ruler.textContent !== ends[index]) ruler.textContent = ends[index];
        if (size && getComputedStyle(ruler).fontSize !== size) ruler.style.fontSize = size;
      });
    });
    inputs.forEach((input, index) => {
      if (document.activeElement !== input && list[index] !== undefined) {
        const text = formatRangeSliderNumber(root, list[index]);
        // The default value too (the value attribute): a printed first frame
        // (static markup, RF-3) shows the numbers before any code.
        if (input.defaultValue !== text) input.defaultValue = text;
        input.value = text;
      }
    });
  }

  onFieldKeyDown(event, index) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    this.commitField(index);
  }

  // Enter or leaving the box puts the typed number on the handle (C80): the
  // slider admits it within range, step and the other handle, the box then shows
  // what was admitted, and a person's change is a change.
  commitField(index) {
    const root = this.getSliderRoot();
    const input = this.querySelectorAll('.sf-range-slider-field-input')[index];
    if (!root || !input || this.disabled || this.readonly) return;
    const typed = parseTyped(input.value, root.getAttribute('data-locale') || root.closest('[lang]')?.getAttribute('lang'), [this.prefixText, this.suffix]);
    const before = getRangeSliderValue(root);
    const current = Array.isArray(before) ? [...before] : [before];
    if (Number.isFinite(typed)) current[index] = typed;
    this.setValue(this.multiple ? current : current[0]);
    const after = getRangeSliderValue(root);
    const values = Array.isArray(after) ? after : [after];
    input.value = formatRangeSliderNumber(root, values[index]);
    if (String(after) !== String(before)) {
      this.syncOutput(values);
      this.emitChange({values, value: this.multiple ? values : values[0], handleCount: values.length, handle: index});
    }
  }

  // A mark without text of its own writes its number the slider's way.
  syncScale() {
    const root = this.getSliderRoot();
    if (!root) return;
    this.querySelectorAll('.sf-range-slider-scale-mark').forEach((mark, index) => {
      const own = scaleMarks(this)[index];
      if (own && own.text === null) mark.textContent = formatRangeSliderNumber(root, own.value);
    });
  }

  // The value as the name line writes it: «45 %», «5 000 – 20 000 ₽».
  outputText(values) {
    const root = this.getSliderRoot();
    const list = values ?? String(this.value || '').split(',').map(Number).filter(Number.isFinite);
    if (!root || !list.length) return '';
    return formatRangeSliderText(root, list);
  }

  syncOutput(values) {
    const output = this.querySelector('.sf-range-slider-output');
    if (output) output.textContent = this.outputText(values);
  }

  template() {
    return renderRangeSliderTemplate(this.templateContext());
  }

  resolveUpdateMode(changedAttributes = []) {
    if (!this.getSliderRoot()) {
      return 'lit';
    }

    if (
      changedAttributes.includes('value') &&
      this.shouldRebuildForValue(this.getAttribute('value') || this.start || '0')
    ) {
      return 'lit';
    }

    const requiresRerender = changedAttributes.some((name) =>
      [
        'template',
        'connected',
        'min',
        'max',
        'start',
        'multiple',
        'step',
        'page-step',
        'margin',
        'connect',
        'keyboard',
        'label',
        'value-display',
        'size',
        'prefix-text',
        'suffix',
        'lower-label',
        'upper-label',
        'precision',
        'grouping',
        'locale',
        'tooltip-position',
        'text-position',
        'label-position',
        'root-class',
        // Disabled is drawn by the template from the setting (§5.3), not
        // toggled on the root by a script.
        'disabled',
        'readonly',
        'ticks',
        'scale',
        'marks',
        'field',
      ].includes(name),
    );

    return requiresRerender ? 'lit' : 'dom';
  }

  // A value set while the drawing was on its way went to the engine this
  // drawing replaces, and the new one starts from the value drawn (data-start).
  catchUpValue(root) {
    const value = this.initialValue;
    if (!root.hasAttribute('data-start') || root.getAttribute('data-start') === value) return;
    // Another number of handles draws again (resolveUpdateMode).
    if (!this.shouldRebuildForValue(value)) setRangeSliderValue(root, value);
  }

  writeRootStyle(root) {
    // The drawn root is the group (F3): the style goes where root-class does.
    const group = root.closest('.sf-range-slider-group') || root;
    const style = this.getRootStyle();
    if (style) group.setAttribute('style', style);
    else group.removeAttribute('style');
  }

  updateDom(changedAttributes = []) {
    const root = this.getSliderRoot();
    if (!(root instanceof HTMLElement)) {
      return false;
    }

    if (changedAttributes.includes('style') || changedAttributes.includes('root-style')) {
      this.writeRootStyle(root);
      // Written past lit, which keeps the style it drew last: the next drawing
      // writes it again (afterRender).
      this._rootStylePatched = true;
    }

    if (
      changedAttributes.includes('value') &&
      this.shouldRebuildForValue(this.getAttribute('value') || this.start || '0')
    ) {
      return false;
    }

    if (changedAttributes.includes('value')) {
      setRangeSliderValue(root, this.getAttribute('value') || this.start || '0');
    }

    return true;
  }

  afterRender() {
    if (this._boundRoot) {
      this.removeSliderListeners(this._boundRoot);
      unbindRangeSlider(this._boundRoot);
      this._boundRoot = null;
    }

    this._boundRoot = this.getSliderRoot();
    if (this._boundRoot) {
      // Once patched, always written after a drawing: a patch can land while a
      // drawing is on its way, and lit then holds a style the box never kept.
      if (this._rootStylePatched && this.hasBuiltInTemplate(this.componentTemplateName)) this.writeRootStyle(this._boundRoot);
      bindRangeSlider(this._boundRoot, this);
      // The listeners first: they keep the inner change of the value caught up
      // from the page, and write the admitted value back to the host.
      this.addSliderListeners(this._boundRoot);
      this.catchUpValue(this._boundRoot);

      if (this.disabled && this._boundRoot.noUiSlider) {
        this._boundRoot.noUiSlider.disable();
      }
      // The first render had no slider to format with.
      this.syncOutput();
      this.syncScale();
      this.syncField();
    }
    this.sfSyncForm();
  }

  // A form control (1.3.1, §17.1): the value a form gets is the one the slider
  // shows; nothing while disabled. A range submits two entries under one name
  // (price=5000&price=20000, as Radix and a pair of native inputs do: S3), so a
  // server reads both without splitting a string. The value written first is
  // the one a reset puts back.
  connectedCallback() {
    if (this._defaultValue === undefined) this._defaultValue = this.getAttribute('value');
    super.connectedCallback?.();
  }

  sfFormValue() {
    if (this.disabled || this.sfFormDisabled) return null;
    const value = this.value;
    if (value === undefined || value === null) return null;
    const parts = String(value).split(',').map((part) => part.trim()).filter((part) => part !== '');
    const name = this.getAttribute('name') || '';
    if (parts.length > 1 && name && typeof FormData === 'function') {
      const data = new FormData();
      parts.slice(0, 2).forEach((part) => data.append(name, part));
      return data;
    }
    return String(value);
  }

  formResetCallback() {
    const initial = this._defaultValue;
    this.setValue(initial === null || initial === undefined ? (this.start || this.min || '0') : initial);
    this.sfSyncForm();
  }

  onDisconnected() {
    if (this._boundRoot) {
      this.removeSliderListeners(this._boundRoot);
      unbindRangeSlider(this._boundRoot);
      this._boundRoot = null;
    }

    this.unlockLoaderObserver();
  }

  addSliderListeners(root) {
    root.addEventListener('sf-range-slider-update', this._handleSliderUpdate);
    root.addEventListener('sf-range-slider-start', this._handleSliderStart);
    root.addEventListener('sf-range-slider-end', this._handleSliderEnd);
    root.addEventListener('sf-range-slider-set', this._handleSliderEnd);
    root.addEventListener('sf-range-slider-change', this._handleSliderEnd);
    root.addEventListener('sf-range-slider-change', this._handleInnerChange);
    root.addEventListener('change', this._handleInnerChange);

    Object.keys(sliderEventAliases).forEach((eventName) => {
      root.addEventListener(eventName, this._handleSliderAlias);
    });
  }

  removeSliderListeners(root) {
    root.removeEventListener('sf-range-slider-update', this._handleSliderUpdate);
    root.removeEventListener('sf-range-slider-start', this._handleSliderStart);
    root.removeEventListener('sf-range-slider-end', this._handleSliderEnd);
    root.removeEventListener('sf-range-slider-set', this._handleSliderEnd);
    root.removeEventListener('sf-range-slider-change', this._handleSliderEnd);
    root.removeEventListener('sf-range-slider-change', this._handleInnerChange);
    root.removeEventListener('change', this._handleInnerChange);

    Object.keys(sliderEventAliases).forEach((eventName) => {
      root.removeEventListener(eventName, this._handleSliderAlias);
    });

    this.unlockLoaderObserver();
  }

  lockLoaderObserver() {
    if (this._loaderObserverLocked) {
      return;
    }

    this._loaderObserverLocked = true;
    setLoaderDragState(true);
  }

  unlockLoaderObserver() {
    if (!this._loaderObserverLocked) {
      return;
    }

    this._loaderObserverLocked = false;
    setLoaderDragState(false);
  }

  _handleSliderStart = () => {
    this.lockLoaderObserver();
  };

  _handleSliderEnd = () => {
    this.unlockLoaderObserver();
  };

  _handleSliderUpdate = (event) => {
    const values = event.detail?.values;
    if (!values?.length) {
      return;
    }

    this.syncOutput(this.multiple ? values : values.slice(0, 1));
    this.syncField(this.multiple ? values : values.slice(0, 1));
    const serialized = serializeValue(this.multiple ? values : values[0]);

    if ((this.getAttribute('value') || '') === serialized) {
      return;
    }

    this._syncingValueAttribute = true;
    this.setAttribute('value', serialized);
    this._syncingValueAttribute = false;
    this.sfSyncForm();
  };

  // The class component's change and sf-range-slider-change stop at the
  // host: a person's change leaves it once, as the host's own event, without
  // the element in its detail (§8), and the shim sends the old names after it
  // with the same detail (aliases.json). A value set from code sends nothing.
  _handleInnerChange = (event) => {
    event.stopPropagation();
    if (event.type !== 'change' || event.target !== this.getSliderRoot()) return;
    const {values, value, handleCount, handle} = event.detail || {};
    this.emitChange({ values, value, handleCount, handle });
  };

  // change keeps its native name (§8, §17.3); a drag, a key or the from/to
  // field all send it from here, once per person's change.
  emitChange(detail) {
    this.sfEmit('change', detail);
  }

  _handleSliderAlias = (event) => {
    const alias = sliderEventAliases[event.type];
    if (!alias) {
      return;
    }

    this.dispatchEvent(
      new CustomEvent(alias, {
        bubbles: true,
        composed: true,
        detail: {
          ...(event.detail || {}),
          sourceEvent: event,
          rangeSlider: this,
        },
      }),
    );
  };

  getSliderRoot() {
    return this.querySelector('.sf-range-slider');
  }

  shouldRebuildForValue(value) {
    const root = this.getSliderRoot();
    const currentCount = getSliderHandleCount(root);
    const nextCount =
      this.multiple || (!this.hasExplicitMultiple && getValueHandleCount(value) > 1)
        ? 2
        : 1;

    return currentCount > 0 && currentCount !== nextCount;
  }

  getValue() {
    const root = this.getSliderRoot();
    return root ? getRangeSliderValue(root) : null;
  }

  setValue(nextValue) {
    const nextMultiple =
      this.hasExplicitMultiple ? this.multiple : getValueHandleCount(nextValue) > 1;
    const serialized = serializeValue(nextMultiple ? nextValue : firstValue(nextValue));
    const root = this.getSliderRoot();

    if (!this.hasExplicitMultiple) {
      if (nextMultiple) {
        this._autoMultiple = true;
        this._syncingMultipleAttribute = true;
        this.setAttribute('multiple', '');
        this._syncingMultipleAttribute = false;
      } else if (this._autoMultiple) {
        this._autoMultiple = false;
        this._syncingMultipleAttribute = true;
        this.removeAttribute('multiple');
        this._syncingMultipleAttribute = false;
      }
    }

    // The old reflected value can still imply multiple=true until the next
    // render. Decide from this request, not from that stale attribute.
    const currentCount = getSliderHandleCount(root);
    if (currentCount > 0 && currentCount !== (nextMultiple ? 2 : 1)) {
      this.setAttribute('value', serialized);
      return this;
    }

    if (root?.noUiSlider) {
      setRangeSliderValue(root, serialized);
      this._syncingValueAttribute = true;
      // Reflect the value actually admitted by range/step/margin constraints.
      this.setAttribute('value', serializeValue(getRangeSliderValue(root)));
      this._syncingValueAttribute = false;
      this.sfSyncForm();
      return this;
    }

    this.setAttribute('value', serialized);
    this.sfSyncForm();
    return this;
  }

  setDisabled(nextValue = false) {
    if (nextValue) {
      this.setAttribute('disabled', '');
    } else {
      this.removeAttribute('disabled');
    }

    this.requestComponentUpdate('disabled');
    return this;
  }

  get state() {
    return {
      min: this.min,
      max: this.max,
      start: this.start,
      value: this.value,
      multiple: this.multiple,
      step: this.step,
      pageStep: this.pageStep,
      margin: this.margin,
      connect: this.connect,
      keyboard: this.keyboard,
      label: this.label,
      valueDisplay: this.valueDisplay,
      size: this.size,
      prefixText: this.prefixText,
      suffix: this.suffix,
      lowerLabel: this.lowerLabel,
      upperLabel: this.upperLabel,
      precision: this.precision,
      grouping: this.grouping,
      locale: this.locale,
      tooltipPosition: this.tooltipPosition,
      textPosition: this.textPosition,
      labelPosition: this.labelPosition,
      disabled: this.disabled,
      readonly: this.readonly,
      rootClass: this.getRootClass(),
    };
  }

  setState(nextState = {}) {
    Object.entries(nextState || {}).forEach(([key, value]) => {
      if (key === 'value') {
        this.setValue(value);
        return;
      }

      if (key === 'multiple') {
        this._autoMultiple = false;
        this._explicitMultiple = !!value;
        if (value) {
          this.setAttribute('multiple', '');
        } else {
          this.setAttribute('multiple', 'false');
        }
        return;
      }

      if (key === 'disabled') {
        this.setDisabled(!!value);
        return;
      }

      const attr = toAttributeName(key);
      if (!attr) {
        return;
      }

      if (value === false || value === null || value === undefined || value === '') {
        this.removeAttribute(attr);
        return;
      }

      if (value === true) {
        this.setAttribute(attr, '');
        return;
      }

      this.setAttribute(attr, String(value));
    });

    return this;
  }

  onUpdateValue(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('sf-range-slider-update', (event) => {
        handler(event.detail?.value, event.detail, event);
      }, options);
    }

    return this;
  }

  onSliderUpdate(handler, options) {
    return this.onUpdateValue(handler, options);
  }

  // Binds change, the canonical name; it bound the legacy sf-range-slider-change,
  // which is emitted with the same detail but is the one to be retired.
  onChange(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('change', (event) => {
        if (!event.detail || !('value' in event.detail)) return;
        handler(event.detail?.value, event.detail, event);
      }, options);
    }

    return this;
  }

  onSliderChange(handler, options) {
    return this.onChange(handler, options);
  }

  onSet(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('sf-range-slider-set', (event) => {
        handler(event.detail?.value, event.detail, event);
      }, options);
    }

    return this;
  }

  onSliderSet(handler, options) {
    return this.onSet(handler, options);
  }

  onStart(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('sf-range-slider-start', (event) => {
        handler(event.detail?.value, event.detail, event);
      }, options);
    }

    return this;
  }

  onSliderStart(handler, options) {
    return this.onStart(handler, options);
  }

  onEnd(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('sf-range-slider-end', (event) => {
        handler(event.detail?.value, event.detail, event);
      }, options);
    }

    return this;
  }

  onSliderEnd(handler, options) {
    return this.onEnd(handler, options);
  }
}

SfRangeSlider.define('sf-slider-range');
