import SfBaseElement, { toBoolean } from '../../core/js/smart-base';
import { elementFromManifest, applied, refused } from '../../core/js/element-manifest';
import { ladderSize } from '../../component/field-size';
import { renderDropdownTemplate } from './js/templates/default';
import { createDropdownInteraction } from '../../component/dropdown/interaction';
import { bindFormReset } from '../../component/form-reset-helper';
import { openDropdownPortal, closeDropdownPortal, alignDropdownInPlace, scrolledInside } from '../../component/dropdown/portal';
import { holdOpenSurfaceMark } from '../../core/js/open-surface-mark';
import { PanelScrollbar } from '../../component/panel-scrollbar';
import { InheritedValueField } from '../helpers/inherited-value';
import { FormField, innerControlName, ownInvalid } from '../helpers/form-field';
import { instancePath, partId } from '../../core/js/instance-path.js';
import { iconWords } from '../../core/js/icon-choices.js';
import { sayFieldAppearanceFormer } from '../helpers/field-appearance.js';
import { noteDeprecated } from '../../core/js/deprecations';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// sf-dropdown from its component.json (standard simai.smart-component 1.3.8
// §3, §4, §8, §17, §19): its settings are attributes and properties made by
// core/js/element-manifest.js, its words are lang/<locale>.json, and the old
// names -- type, sf-dropdown:change -- are dated aliases. Since 1.9.0 the
// host is the form control through ElementInternals (FormField): it submits
// the value, reports value-missing and the page's custom error, and the
// hidden input it still draws for the reset binding carries no name then
// (§17.1 item 6). Owner decision C55: it shows an error as sf-input does.

// The last pointer press on the page, wherever it was. A focus that arrives
// on the trigger from code right after a press elsewhere -- the browser moving
// to the first invalid field after a click on «Отправить» -- is not the
// keyboard's, so :focus-visible does not match and the field showed no ring
// (sf-input's text box always matches it). A press inside the dropdown or its
// list is the person's own focus and keeps the ring off, as before.
let lastPointerTarget = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (event) => {
    lastPointerTarget = event.composedPath?.()[0] || event.target;
  }, true);
}

// The action (§4.4) answers an outcome and is not a person's change, so it
// sends no event. As sf-input-quantity's: the message shown under the field
// and a custom error the form will not submit over; an empty message clears
// both.
const actions = {
  'set-error'({ message } = {}) {
    const text = String(message ?? '');
    if (text) {
      this.setAttribute('error-message', text);
      this.setAttribute('invalid', '');
    } else {
      this.removeAttribute('error-message');
      this.removeAttribute('invalid');
    }
    this.setCustomValidity(text);
    return 'applied';
  },
};

const DropdownElement = elementFromManifest(manifest, {
  base: InheritedValueField(SfBaseElement),
  lang: languageFiles,
  source: 'ru',
  aliases,
  actions,
});

function normalizeSize(value) {
  // The field ladder's five steps (field-size.js FIELD_LADDER; queue #70):
  // 1/3 and 3 are the dropdown's own, as sf-input's.
  return ladderSize(value);
}

function normalizeListItemType(value) {
  const normalized = String(value || '').toLowerCase();
  const supported = ['text', 'icon', 'checkbox', 'avatar', 'color'];
  return supported.includes(normalized) ? normalized : 'text';
}

function parseOptionNode(node, dropdownSize = '1') {
  if (!(node instanceof HTMLElement)) return null;
  if (node.tagName.toLowerCase() !== 'sf-list-item') return null;

  return {
    type: normalizeListItemType(node.getAttribute('kind') || node.getAttribute('type')),
    size: normalizeSize(node.getAttribute('size') || dropdownSize),
    text: node.getAttribute('text') || '',
    icon: node.getAttribute('icon') || 'person',
    checked: node.hasAttribute('checked') || toBoolean(node.getAttribute('checked')),
    selected: node.hasAttribute('selected') || toBoolean(node.getAttribute('selected')),
    disabled: node.hasAttribute('disabled') || toBoolean(node.getAttribute('disabled')),
    colorClass: node.getAttribute('color-class') || 'bg-tertiary',
    avatarImageUrl: node.getAttribute('avatar-image-url') || '',
    avatarTitle: node.getAttribute('avatar-title') || node.getAttribute('text') || '',
    value: node.getAttribute('value') ?? node.getAttribute('text') ?? '',
    ariaLabel: node.getAttribute('aria-label') || '',
    // Where this option comes from. Options carrying the same group, one after
    // another, are drawn under one heading.
    group: node.getAttribute('group') || '',
    // A status dot before the name (owner decision C314 (4)).
    dot: node.getAttribute('dot') || '',
  };
}

// An option may also arrive as data rather than as a child element. The shape is
// the one parseOptionNode produces, so both paths answer the same questions and
// a missing field falls back the same way.
// An option's name is label, as sf-input-choice's and sf-input-lookup's
// (Larena LF-2, 2026-11-18: one option shape, {value, label}). text, the
// first spelling here, is read until 2027-01-01 and noted once in
// SF.deprecations (journal sf-dropdown-option-text-to-label).
const OPTION_TEXT_ALIAS = {component: 'sf-dropdown', tag: 'sf-dropdown', kind: 'property', attribute: 'options', from: 'text', to: 'label', since: '2026-11-18', remove_after: '2027-01-01'};

function parseOptionData(option, dropdownSize = '1') {
  if (!option || typeof option !== 'object') return null;
  const named = option.label ?? option.text;
  if ((option.label === undefined || option.label === null) && option.text !== undefined && option.text !== null) noteDeprecated(OPTION_TEXT_ALIAS);
  const text = named === undefined || named === null ? '' : String(named);
  const value = option.value === undefined || option.value === null ? text : String(option.value);
  if (text === '' && value === '') return null;

  return {
    // `kind` is the list item's axis; `type` its legacy name.
    type: normalizeListItemType(option.kind || option.type),
    size: normalizeSize(option.size || dropdownSize),
    text,
    icon: option.icon ? String(option.icon) : 'person',
    checked: toBoolean(option.checked),
    selected: toBoolean(option.selected),
    disabled: toBoolean(option.disabled),
    colorClass: option.colorClass ? String(option.colorClass) : 'bg-tertiary',
    // An option's colour (owner decision C308 FO-4, C302's one data word): its
    // name is drawn as a tonal badge in it.
    color: typeof option.color === 'string' ? option.color.trim() : '',
    avatarImageUrl: option.avatarImageUrl ? String(option.avatarImageUrl) : '',
    avatarTitle: option.avatarTitle ? String(option.avatarTitle) : text,
    value,
    ariaLabel: option.ariaLabel ? String(option.ariaLabel) : '',
    group: option.group ? String(option.group) : '',
    dot: option.dot ? String(option.dot) : '',
    ink: option.ink ? String(option.ink) : '',
  };
}

function parseOptionList(value, dropdownSize = '1') {
  let list = value;
  if (typeof list === 'string') {
    const text = list.trim();
    if (text === '') return [];
    try {
      list = JSON.parse(text);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  return list
    .map((option) =>
      typeof option === 'string' || typeof option === 'number'
        ? parseOptionData({ label: String(option), value: String(option) }, dropdownSize)
        : parseOptionData(option, dropdownSize),
    )
    .filter(Boolean);
}

function splitValues(value = '') {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function serializeValues(values = []) {
  return values.map((value) => String(value)).join(',');
}

function getOptionLabel(option = {}) {
  if (option.type === 'avatar') return option.avatarTitle || option.text || option.value || '';
  return option.text || option.avatarTitle || option.value || '';
}

class SfDropdown extends FormField(DropdownElement) {
  constructor() {
    super();
    this._options = [];
    this._optionsCaptured = false;
    this._optionsFromData = false;
    this._open = false;
    this._searchValue = '';
    this._selectedValues = [];
    this._dropdownRoot = null;
    this._list = null;
    this._documentClickHandler = this.handleDocumentClick.bind(this);
    // The page's scroll moves the field, so the list follows it; the list's
    // own scroll moves nothing, and placing the panel for it only interrupts
    // the wheel (owner R171).
    this._viewportHandler = (event) => {
      if (scrolledInside(this._list, event)) return;
      this.positionPortalList();
    };
    // value-missing, shown: set when the form's check fails on this field
    // (a submit attempt, checkValidity(), reportValidity()), gone once it
    // holds a value or the form is reset.
    this._missingShown = false;
    this._messageRef = '';
    // C153 (3): never the browser's bubble; the first wrong field of a
    // submit takes the focus (helpers/form-field.js ownInvalid).
    ownInvalid(this, () => {
      if (!this.validity?.valueMissing || this._missingShown) return;
      this._missingShown = true;
      this.requestComponentUpdate('invalid');
    });
    this.addEventListener('focusin', (event) => this.markFocusRing(event));
    this.addEventListener('focusout', (event) => this.markFocusRing(event, false));
  }

  // The manifest's settings, and what the dropdown reads more closely (the
  // size ladder's words, columns as text, the trait's settings).
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: 'template', default: 'default' },
      size: { default: '1' },
      // The axis is called appearance, because that is the question it answers.
      // `type` keeps working: see contracts/public-api-axes.json. The field
      // look is named bordered, as every field's (FM-9, 2026-11-16); outlined
      // is its dated alias until 2027-01-01 (aliases.json, change journal
      // value-dropdown-appearance-outlined-to-bordered). band (owner decision
      // C313, FF-11): the field as a grey band across its place, with no
      // frame and no radius, the height of a panel's search header, its text
      // and chevron where the open list's rows put theirs.
      appearance: {default: 'bordered', values: ['filled', 'bordered', 'band'], aliases: ['type'], valueAliases: {bordered: ['outlined']}},
      mode: { default: 'select', values: ['tag', 'select'] },
      multiple: { type: Boolean, default: false },
      portal: { type: Boolean, default: true },
      value: { default: '' },
      name: { default: '' },
      label: { default: '' },
      required: { type: Boolean, default: false },
      placeholder: { default: '' },
      searchPlaceholder: { default: '' },
      search: { type: Boolean, default: true },
      // How the options are laid out. A list is one option a row; a grid puts
      // several in a row, which is the only way a hundred icons can be looked
      // at -- a column of them is a column nobody scrolls to the end of.
      layout: { default: 'list', values: ['list', 'grid'] },
      // How wide the open list is (FF-2): at least the field and up to the
      // list's step by its options (field, C32), or the list's step whatever
      // the field (list) -- a narrow filter button opened a list as narrow;
      // or exactly the trigger (trigger, FF-10): a trigger as wide as its
      // place -- the filter window's condition band -- opens its menu at its
      // own width, edges flush with it.
      listWidth: { attribute: 'list-width', default: 'field', values: ['field', 'list', 'trigger'] },
      columns: { default: '6' },
      disabled: { type: Boolean, default: false },
      // The option value the field falls back to while nothing is chosen
      // (simai/ui-source#28): its label is shown as inherited, in select mode.
      inheritedValue: { attribute: 'inherited-value', default: '' },
      inheritedText: { attribute: 'inherited-text', default: '' },
      resetLabel: { attribute: 'reset-label', default: '' },
    };
  }

  // options is data, not a setting the manifest maps to an attribute, so it
  // is observed here: a page that rewrites the attribute redraws the list.
  static get observedAttributes() {
    return [...new Set([...super.observedAttributes, 'options'])];
  }

  connectedCallback() {
    // A printed JSON island first (standard 1.3.8 §5.4): what is read below may be in it.
    this.sfReadIsland();
    // Options printed as an attribute (JSON) are data, as the property is: the
    // selected option's text was empty when only the property was read.
    if (!this._optionsFromData && this.hasAttribute('options')) this.options = this.getAttribute('options');
    this.captureOptions();
    if (!Object.prototype.hasOwnProperty.call(this, '_resetValues')) {
      this._resetValues = [...this.selectedValues];
    }
    super.connectedCallback();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue !== newValue) {
      if (name === 'value') this._selectedValues = splitValues(newValue);
      if (name === 'options' && this.isConnected) this.options = newValue;
      if (name === 'disabled' && this.disabled) {
        this._open = false;
        this._searchValue = '';
      }
    }
    super.attributeChangedCallback(name, oldValue, newValue);
  }

  get componentName() {
    return 'dropdown';
  }

  get templateName() {
    return this.getAttribute('template') || 'default';
  }

  get size() {
    return normalizeSize(this.getAttribute('size'));
  }

  get appearance() {
    return this.getProp('appearance');
  }

  get mode() {
    return this.getEnumAttr('mode', ['tag', 'select'], 'select');
  }

  get multiple() {
    if (!this.hasAttribute('multiple')) {
      return this.mode === 'tag';
    }

    return this.getBooleanAttr('multiple', true);
  }

  get portal() {
    return this.getBooleanAttr('portal', true);
  }

  get name() {
    return this.getAttribute('name') || '';
  }

  get selectedValue() {
    return this.getAttribute('value') || '';
  }

  get label() {
    return this.getAttribute('label') || '';
  }

  get required() {
    return this.getBooleanAttr('required', false);
  }

  // A field with nothing chosen says so (choice fields, Larena 2026-11-06):
  // without a placeholder of its own it read as an empty box, and a host that
  // could not tell «unset» from «not drawn yet» drew the first option instead.
  // The word is the page's language; the value stays empty until a person
  // picks, and nothing is chosen for them.
  get placeholder() {
    return this.getAttribute('placeholder') || this.sfWord('empty');
  }

  // The control a person reaches is the readonly input inside the trigger, and
  // nothing named it (simai/ui-source#32, axe «label», critical, in ui-mail):
  // the visible label is a sibling span, not the wrapping <label>, and a name
  // given to the host -- aria-label, a <label for> or aria-labelledby pointing
  // at it -- names the host, which is not the control. The name is taken in
  // that order of precedence: the drawn label, then what the page said about
  // the host.
  accessibleName() {
    if (this.getProp('label')) return this.getProp('label');
    const own = this.getAttribute('aria-label');
    if (own) return own;
    const byIds = (this.getAttribute('aria-labelledby') || '')
      .split(/\s+/u)
      .filter(Boolean)
      .map((id) => this.ownerDocument?.getElementById(id)?.textContent?.trim() || '')
      .filter(Boolean)
      .join(' ');
    if (byIds) return byIds;
    const labels = this.id && this.ownerDocument
      ? [...this.ownerDocument.querySelectorAll('label[for]')].filter((label) => label.htmlFor === this.id)
      : [];
    return labels.map((label) => label.textContent.trim()).filter(Boolean).join(' ');
  }

  get searchPlaceholder() {
    // The search field read «Placeholder» on every page; a native change it
    // fires when left is stopped in the template, so the dropdown's own change
    // is the only one a listener on it hears.
    return this.getAttribute('search-placeholder') || this.sfWord('search');
  }

  get layout() {
    return this.getEnumAttr('layout', ['list', 'grid'], 'list');
  }

  get columns() {
    const value = Number.parseInt(this.getAttribute('columns') ?? '', 10);
    return Number.isFinite(value) && value > 0 ? String(value) : '6';
  }

  get search() {
    return this.getBooleanAttr('search', true);
  }

  get disabled() {
    return this.getBooleanAttr('disabled', false);
  }

  get selectedValues() {
    return this.hasAttribute('value') ? splitValues(this.selectedValue) : this._selectedValues;
  }

  get selectedOptions() {
    const options = this.options;
    return [...new Set(this.selectedValues)]
      .map(value => options.find(option => String(option.value) === value))
      .filter(Boolean);
  }

  get triggerText() {
    if (this.mode === 'tag') {
      return '';
    }

    const options = this.multiple ? this.selectedOptions : this.selectedOptions.slice(0, 1);
    return options.map(getOptionLabel).join(', ');
  }

  get hiddenValue() {
    return this.selectedValues.join(',');
  }

  // The error the field shows: the page's (invalid, error-message, set-error)
  // or, while it holds nothing, the required one the form's check found.
  get shownMissing() {
    return this._missingShown && !this.hiddenValue;
  }

  get shownInvalid() {
    return Boolean(this.invalid) || this.shownMissing;
  }

  // The line under the field: the error while one is shown, else the hint
  // (as sf-input's: an invalid field with no message keeps its hint).
  get shownMessage() {
    if (this.invalid && this.errorMessage) return this.errorMessage;
    if (this.shownMissing) return this.sfWord('value-missing');
    return this.hint || '';
  }

  get shownMessageIsError() {
    return Boolean((this.invalid && this.errorMessage) || this.shownMissing);
  }

  // The trigger is the control: focus(), the browser's pointer at the first
  // invalid field and the error's aria all go to it.
  triggerElement() {
    return this.querySelector('.sf-dropdown-field > button');
  }

  focusDelegate() {
    return this.triggerElement();
  }

  // §17.2: value-missing while required and empty (an inherited value does
  // not count), with the trigger as the place the browser points at.
  fieldValidity() {
    const required = this.hasAttribute('required') && this.getAttribute('required') !== 'false';
    const valueMissing = required && !this.disabled && !this.hiddenValue;
    return {
      valueMissing,
      message: valueMissing ? this.sfWord('value-missing') : '',
      anchor: this.triggerElement(),
    };
  }

  // The browser's restore of a form (back, reload) gives the value back.
  fieldRestore(state) {
    if (typeof state === 'string') this.value = state;
  }

  // A person's choice that leaves a value clears the error shown, the page's
  // as well (C55: «ошибка снимается при выборе»).
  clearShownError() {
    this._missingShown = false;
    if (this.invalid || this.hasAttribute('error-message')) {
      this.removeAttribute('error-message');
      this.removeAttribute('invalid');
      this.setCustomValidity('');
    }
  }

  // The ring on the field for a focus from code after a press elsewhere.
  markFocusRing(event, entering = true) {
    const trigger = this.triggerElement();
    if (!trigger || event.target !== trigger) return;
    const own = lastPointerTarget instanceof Node
      && (this.contains(lastPointerTarget) || Boolean(this._list?.contains(lastPointerTarget)));
    trigger.toggleAttribute('data-sf-focus-ring', entering && !own);
  }

  // aria-invalid and the message on the trigger. The interaction keeps its own
  // description (the chosen labels) in aria-describedby; only this message's
  // id is added and taken out here.
  syncErrorState() {
    const trigger = this.triggerElement();
    if (!trigger) return;
    const message = this.querySelector('.sf-dropdown-message');
    const id = message?.id || '';
    const refs = (trigger.getAttribute('aria-describedby') || '')
      .split(/\s+/u)
      .filter((ref) => ref && ref !== this._messageRef && ref !== id);
    if (id) refs.push(id);
    this._messageRef = id;
    if (refs.length) trigger.setAttribute('aria-describedby', refs.join(' '));
    else trigger.removeAttribute('aria-describedby');
    if (this.shownInvalid) trigger.setAttribute('aria-invalid', 'true');
    else trigger.removeAttribute('aria-invalid');
    if (this.shownInvalid && this.shownMessageIsError && id) trigger.setAttribute('aria-errormessage', id);
    else trigger.removeAttribute('aria-errormessage');
  }

  captureOptions() {
    if (this._optionsFromData) {
      return;
    }

    const optionNodes = Array.from(this.children).filter(
      (child) =>
        child instanceof HTMLElement &&
        child.tagName.toLowerCase() === 'sf-list-item',
    );

    if (!optionNodes.length) {
      return;
    }

    this._options = optionNodes
      .map((node) => parseOptionNode(node, this.size))
      .filter(Boolean);
    this._optionsCaptured = true;
    this.watchOptionNodes(optionNodes);

    if (!this.selectedValue && !this._selectedValues.length) {
      this._selectedValues = this._options
        .filter((option) => option.selected)
        .map((option) => String(option.value));
    }

    optionNodes.forEach((child) => child.remove());
  }

  /**
   * The option elements taken out of the page keep their owner: a parent's
   * template still writes them (a Lit repeat updates the nodes it made, in or
   * out of the page). Their words follow it -- a page whose language changes
   * redraws the parent, which rewrites each option's text, and the list showed
   * the words it was first drawn with (field orders, open point 1). The taken
   * elements are watched and read again when an attribute changes; what is
   * chosen stays chosen.
   */
  watchOptionNodes(nodes) {
    this._optionWatch?.disconnect();
    this._optionWatch = null;
    this._optionNodes = nodes;
    if (!nodes.length || typeof globalThis.MutationObserver !== 'function') return;
    this._optionWatch = new MutationObserver(() => {
      if (this._optionsFromData || this._optionNodes !== nodes) return;
      this._options = nodes.map((node) => parseOptionNode(node, this.size)).filter(Boolean);
      this.requestComponentUpdate('options');
    });
    for (const node of nodes) this._optionWatch.observe(node, {attributes: true});
  }

  /**
   * Options given as data instead of as child elements. A Smart parent that
   * renders this dropdown from a template owns those children, and capturing
   * them means removing them, which takes them out of the parent's hands for
   * good: it can no longer put a changed list back. Data has no owner to take
   * them from.
   */
  set options(value) {
    const next = parseOptionList(value, this.size);
    this._optionWatch?.disconnect();
    this._optionWatch = null;
    this._optionsFromData = true;
    this._options = next;
    this._optionsCaptured = true;
    if (!this.selectedValue && !this._selectedValues.length) {
      this._selectedValues = next.filter((option) => option.selected).map((option) => String(option.value));
    }
    this.requestComponentUpdate('options');
  }

  get options() {
    if (!Array.isArray(this._options) || !this._options.length) {
      return [];
    }

    const selectedSet = new Set(this.selectedValues);

    return this._options.map((option) => ({
      ...option,
      size: normalizeSize(option.size || this.size),
      selected: selectedSet.has(String(option.value)),
    }));
  }

  get visibleOptions() {
    const query = String(this._searchValue || '').trim().toLowerCase();

    if (!query) {
      return this.options;
    }

    // An icon option is found by its glyph's words too, in Russian and in
    // English (owner decision C151 point 8, SF.icons.choices.words): a
    // product's chooser labels its options with the glyph name, and «папка»
    // found nothing in a grid of folder_open, topic and folder.
    return this.options.filter((option) => {
      if (getOptionLabel(option).toLowerCase().includes(query)) return true;
      if (!option.icon) return false;
      const words = iconWords(option.icon);
      return [...words.ru, ...words.en].some((word) => word.toLowerCase().includes(query));
    });
  }

  templateContext() {
    const props = this.getPropsContext();
    // outlined, the former name of bordered (FM-9): said once per page in the
    // console as well as noted (1.20.5, helpers/field-appearance.js).
    // The alias layer writes bordered in place of outlined before the
    // template reads it and notes the use; the note says it was there.
    const look = String(this.getAttribute('appearance') ?? this.getAttribute('type') ?? '').trim().toLowerCase();
    const noted = (globalThis.SF?.deprecations?.list?.() ?? []).some((one) => one.component === 'sf-dropdown' && one.kind === 'value' && one.from === 'outlined');
    if (look === 'outlined' || noted) {
      sayFieldAppearanceFormer('sf-dropdown', {from: 'outlined', to: 'bordered', since: '2026-11-16', journal: 'value-dropdown-appearance-outlined-to-bordered', noted: look !== 'outlined'});
    }

    return this.createTemplateContext({
      ...props,
      component: this,
      open: this._open,
      multiple: this.multiple,
      value: this.hiddenValue,
      // The host is the form control where the browser has ElementInternals:
      // the hidden input carries no name then (§17.1 item 6).
      controlName: innerControlName(this, this.name),
      invalid: this.shownInvalid,
      message: this.shownMessage,
      messageIsError: this.shownMessageIsError,
      messageId: partId(instancePath(this, { kind: 'sf-dropdown' }), 'message'),
      triggerText: this.triggerText,
      searchValue: this._searchValue,
      searchPlaceholder: this.searchPlaceholder,
      placeholder: this.placeholder,
      accessibleName: this.accessibleName(),
      selectedValues: this.selectedValues,
      selectedOptions: this.selectedOptions,
      options: this.visibleOptions,
      listWidth: ['list', 'trigger'].includes(this.listWidth) ? this.listWidth : 'field',
      nothingFound: String(this._searchValue || '').trim() && !this.visibleOptions.length ? this.sfWord('nothing-found') : '',
      inheritedValue: this.inheritedValue,
      inheritedLabel: this.hasInheritedValue ? this.inheritedDisplayValue() : '',
    });
  }

  // The inherited-value seam. The value is the selection; what the inherited
  // value reads as is its options' labels, as a chosen value reads -- a machine
  // value in the field would be a value nobody can recognise.
  inheritedOwnValue() {
    return this.hiddenValue;
  }

  inheritedDisplayValue() {
    const options = this.options;
    return splitValues(this.inheritedValue)
      .map((value) => {
        const option = options.find((item) => String(item.value) === value);
        return option ? getOptionLabel(option) : value;
      })
      .join(', ');
  }

  // The trigger is what a keyboard reaches and what names the field.
  inheritedFocusTarget() {
    return this.querySelector('.sf-dropdown-field > button');
  }

  // A reset is a change the person made: said as change, once, like removing
  // the last tag.
  clearOwnValue() {
    this._selectedValues = [];
    this.setAttributeValue('value', '');
    this.dispatchDropdownChange(null, []);
    this.requestComponentUpdate('reset-to-inherited');
  }

  template() {
    return renderDropdownTemplate(this.templateContext());
  }

  beforeRender() {
    this.captureOptions();
  }

  afterRender() {
    const previousRoot = this._dropdownRoot;
    const previousList = this._list;
    this._dropdownRoot = this.querySelector('.sf-dropdown');
    // Lit keeps references to this node even while the fallback projects it.
    this._list = this.querySelector('.sf-list') || (previousRoot===this._dropdownRoot ? previousList : null);
    if (previousList !== this._list) closeDropdownPortal(previousList);
    this.syncDocumentListeners();
    this.syncPortalListeners();
    this.syncOpenSurfaceMark();
    this.positionPortalList();
    // An open list that stays in place (portal off) marks its rows' scroll
    // area itself; a portalled one is marked by the portal (owner C07, R029).
    this._scrollbar ??= new PanelScrollbar();
    this._scrollbar.watch(this._open && !this.portal ? this._list?.querySelector('.sf-list-container-wrap') : null, 'sf-list-container-wrap--scrollbar');
    if (previousRoot !== this._dropdownRoot) {
      this._interaction?.release();
      this._interaction = null;
    }
    if (this._dropdownRoot && !this._interaction) {
      this._interaction = createDropdownInteraction(this._dropdownRoot, {
        owner: this,
        getList: () => this._list,
        isOpen: () => this._open,
        isDisabled: () => this.disabled,
        isMultiple: () => this.multiple,
        open: () => this.openDropdown(),
        close: () => this.closeDropdown(),
        select: item => this.selectValue(item.dataset.value || ''),
        selectedLabels: () => this.selectedOptions.map(getOptionLabel),
      });
    }
    this._interaction?.refresh();
    this.syncInheritedState();
    this.syncErrorState();
    this.sfSyncFormState();
    const resetControl = this.querySelector('.sf-dropdown-hidden-input') ||
      this.querySelector('.sf-dropdown-field > button');
    if (this._resetControl !== resetControl) {
      this._releaseReset?.();
      this._resetControl = resetControl;
      this._releaseReset = resetControl ? bindFormReset(resetControl, () => {
        this._interaction?.beforeClose();
        this._selectedValues = [...this._resetValues];
        this.setAttributeValue('value', serializeValues(this._selectedValues));
        this._open = false;
        this._searchValue = '';
        this._missingShown = false;
        // Native reset may change the display even when Lit's cached value has
        // not changed. The component owns this property synchronization.
        const display = this.querySelector('.sf-dropdown-field input:not([type="hidden"])');
        if (display) display.value = this.triggerText;
        this.requestComponentUpdate('reset');
      }) : null;
    }
  }

  onDisconnected() {
    holdOpenSurfaceMark(this, false);
    closeDropdownPortal(this._list);
    this._scrollbar?.disconnect();
    this._releaseReset?.();
    this._releaseReset = null;
    this._resetControl = null;
    this._interaction?.release();
    this._interaction = null;
    this.removeDocumentListeners();
    this.removePortalListeners();
    super.onDisconnected();
  }

  // The actions open-dropdown, close-dropdown and toggle-dropdown are these
  // methods, which shadow the generated ones, so they answer the outcome
  // themselves (§4.4; they returned the element before 1.26.0).
  openDropdown() {
    if (this.disabled) return refused('inactive');
    if (this._open) return refused('unchanged');
    this._open = true;
    this.requestComponentUpdate('open');
    return applied();
  }

  closeDropdown() {
    if (!this._open) return refused('unchanged');
    this._interaction?.beforeClose();
    this._open = false;
    this._searchValue = '';
    this.requestComponentUpdate('close');
    return applied();
  }

  toggleDropdown() {
    if (this._open) {
      return this.closeDropdown();
    }

    return this.openDropdown();
  }

  handleTriggerClick(event) {
    if (this.disabled) return;
    event?.preventDefault?.();
    this.toggleDropdown();
  }

  handleSearchInput(event) {
    this._searchValue = event?.target?.value || '';
    this.requestComponentUpdate('search');
  }

  handleOptionClick(event) {
    if (this.disabled) return;
    const item = event.target?.closest?.('.sf-list-item');
    if (!item || (!this.contains(item) && !this._list?.contains(item)) || item.classList.contains('disabled')) {
      return;
    }

    event.preventDefault();
    this.selectValue(item.dataset.value || '');
  }

  handleOptionKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    this.handleOptionClick(event);
  }

  handleDocumentClick(event) {
    if (!this._open || this.contains(event.target) || this._list?.contains(event.target)) {
      return;
    }

    this.closeDropdown();
  }

  selectValue(value = '') {
    if (this.disabled) return this;
    const option = this.options.find(
      (item) => String(item.value) === String(value),
    );

    if (!option || option.disabled) {
      return this;
    }

    // Picking the item already chosen changes nothing, so it sends no change --
    // as a native select does. It sent one per pick, the same value again.
    const unchanged = !this.multiple
      && this.selectedValues.length === 1
      && this.selectedValues[0] === String(option.value);

    if (this.multiple) {
      const selected = new Set(this.selectedValues);
      if (selected.has(String(option.value))) {
        selected.delete(String(option.value));
      } else {
        selected.add(String(option.value));
      }
      this._selectedValues = Array.from(selected);
    } else {
      this._selectedValues = [String(option.value)];
    }

    const nextValues = [...this._selectedValues];
    this.setAttributeValue('value', serializeValues(nextValues));
    if (!unchanged) this.dispatchDropdownChange(option, nextValues);

    if (!this.multiple) {
      this._interaction?.beforeClose();
      this._open = false;
      this._searchValue = '';
    }

    this.requestComponentUpdate('select');
    return this;
  }

  removeSelectedValue(value = '') {
    if (this.disabled) return this;
    const selected = new Set(this.selectedValues);
    selected.delete(String(value));
    this._selectedValues = Array.from(selected);
    const nextValues = [...this._selectedValues];
    this.setAttributeValue('value', serializeValues(nextValues));
    this.dispatchDropdownChange(null, nextValues);
    this.requestComponentUpdate('remove-tag');
    return this;
  }

  // The person's change (§8): `change` on the host with data only, then its old
  // name sf-dropdown:change with root added, through the alias table.
  dispatchDropdownChange(option = null, values = this.selectedValues) {
    if (values.length) this.clearShownError();
    this.sfEmit('change', {
      value: option?.value || '',
      label: option ? getOptionLabel(option) : '',
      values,
      item: option,
      multiple: this.multiple,
    });
  }

  // The old name keeps its old detail (§16.20 split row): root was the element.
  sfAliasAdapters() {
    return { 'sf-dropdown:change': (detail) => ({ ...detail, root: this }) };
  }

  // An open list owns Escape, so the root says a surface is open and a drawer, a
  // modal or a record panel leaves that press alone -- they listen on the
  // document in capture and would otherwise close before the list saw the key.
  // Synced from the rendered state, because `_open` is set from several places
  // and every one of them ends in an update.
  syncOpenSurfaceMark() {
    holdOpenSurfaceMark(this, this._open);
  }

  syncDocumentListeners() {
    if (this._open) {
      document.addEventListener('click', this._documentClickHandler);
      return;
    }

    this.removeDocumentListeners();
  }

  removeDocumentListeners() {
    document.removeEventListener('click', this._documentClickHandler);
  }

  syncPortalListeners() {
    if (this._open && this.portal) {
      window.addEventListener('resize', this._viewportHandler);
      document.addEventListener('scroll', this._viewportHandler, true);
      return;
    }

    this.removePortalListeners();
  }

  removePortalListeners() {
    window.removeEventListener('resize', this._viewportHandler);
    document.removeEventListener('scroll', this._viewportHandler, true);
  }

  positionPortalList() {
    if (!this._list || !this._dropdownRoot || !this.portal || !this._open) {
      closeDropdownPortal(this._list);
      // In place: the list grows toward the side the screen has room on.
      if (this._open) alignDropdownInPlace(this._list);
      return;
    }
    openDropdownPortal(this._dropdownRoot,this._list,()=>this.closeDropdown());
  }

  // The selected machine value, as the manifest declares it: a string, values
  // joined by commas for a multiple selection. It used to return every template
  // setting as an object, so `dropdown.value` was never the value (documentation
  // trial, 2026-10-12).
  get value() {
    return this.hiddenValue;
  }

  // A string or an array selects; an object still sets attributes, as it did.
  set value(nextValue) {
    if (nextValue && typeof nextValue === 'object' && !Array.isArray(nextValue)) {
      this.setValueAttributes(nextValue);
      return;
    }
    const values = Array.isArray(nextValue) ? nextValue.map(String) : splitValues(nextValue == null ? '' : String(nextValue));
    this.setAttributeValue('value', serializeValues(values));
  }
}

SfDropdown.define('sf-dropdown');
