// sf-form: a form drawn from field descriptions (owner decision C182,
// 2026-11-14; study control/research/2026-11-14-form.md, prototype
// prototypes/form-study.html).
//
//   <sf-form label="Кнопка"><script type="application/json" data-sf-settings>
//     {"fields": [{"key": "text", "label": "Текст", "propertyType": "string", "required": true}],
//      "value": {"text": "Подробнее"}}
//   </script></sf-form>
//
// The descriptor is the Framework field descriptor sf-view-properties sends:
// the property registry's type and parameters plus key, label, hint, help,
// width and group (C182 (3)). Every control is the field renderers' own
// (src/smart/field-renderers, renderEditField and renderViewField); the form
// draws only the frame around them: the label row, the hint, the error, the
// groups, the layout, the errors summary and the buttons. The bundle carries
// the renderers, which also publish themselves as SF.fieldRenderers.
//
// From its component.json (standard simai.smart-component 1.3.15 §3, §4, §8,
// §17.4): the settings and values are made by core/js/element-manifest.js;
// value, valid, check-validity and reset are the aggregating form's contract.
import SfBaseElement from '../../core/js/smart-base';
import {noteDeprecated} from '../../core/js/deprecations';
import {applied, refused, elementFromManifest} from '../../core/js/element-manifest';
import {instancePath, partId} from '../../core/js/instance-path';
import {nothing, html} from 'lit';
import {OWN_ERROR_CONTROLS, PROPERTY_TYPES, fieldConditions, fieldTemplate, numberValue, propertyModes, renderEditField, renderViewField} from '../field-renderers/index.js';
import {holdFieldsReadOnly, windowFields} from '../../component/modal/js/_focus';
import {pageLocale} from '../../core/js/page-language';
import {validityWords} from '../helpers/form-field.js';
import {CONFIRM_ICON, CONFIRM_STATES} from '../helpers/confirm-surface.js';
import {renderFormTemplate} from './js/templates/default';
import {isListChoice, renderChoiceList} from './js/choice-list.js';
import manifest from './component.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
import './scss/index.scss';

// The field host (1.7.0, record card order FO-C305-1): the half of the field
// renderers' host interface a record keeps -- the pages of a reference picker
// (record, relation, user), the transfer of a file, the host's own words and
// formatting, and the drawing of a type a component set draws (items, complex,
// ru.requisites). The form keeps setFieldValue and setFieldError, so what the
// controls write is the form's value and its validation.
export const FIELD_HOST_METHODS = Object.freeze([
  'getFieldOptionsPage', 'getFieldOptionSearch', 'setFieldOptionSearch', 'loadFieldOptions',
  'getFieldUploads', 'startFieldUpload', 'retryFieldUpload',
  'getFieldText', 'formatFieldValue',
]);
const PICKED_TYPES = new Set(['record', 'relation', 'user']);
// The types a component set draws (the registry's `set`): the host draws them.
const SET_TYPES = new Set(PROPERTY_TYPES.filter((entry) => entry.set).map((entry) => entry.type).concat('compound'));

/**
 * A page of a reference picker over a field's own `options` (1.7.0): a form
 * without a host that pages candidates still offers a short list of records or
 * people given whole, searched by its label and caption.
 */
export function optionsPage(field, search = '') {
  const query = String(search ?? '').trim().toLocaleLowerCase();
  const items = (Array.isArray(field?.options) ? field.options : [])
    .filter((item) => item && typeof item === 'object' && item.value !== undefined && item.value !== null)
    .filter((item) => !query || `${item.label ?? ''} ${item.caption ?? ''}`.toLocaleLowerCase().includes(query));
  return {status: 'ready', items, nextCursor: null};
}

/**
 * Files chosen in a form that transfers nothing (1.7.0): each is a stored file
 * of the field's shape, {name, size, mime}, carrying the File itself in `file`
 * for the host to send with the values.
 */
export function chosenFiles(items) {
  return (Array.isArray(items) ? items : []).map((item) => {
    const file = item?.file ?? item;
    if (!file || typeof file !== 'object') return null;
    return {name: String(file.name ?? item?.name ?? ''), size: Number(file.size ?? 0) || 0,
      mime: String(file.type ?? item?.mime ?? ''), file};
  }).filter((one) => one && one.name);
}

// The field widths are the field width steps (DEV look answer 2026-11-20,
// C396): short (20 characters, 160 px at text 16) and medium (28, 224), the
// roles --sf-field--width-short / -medium the fields' own width setting takes,
// or full. s and m, the former names (8rem and 16rem), draw short and medium
// until WIDTH_ALIASES_UNTIL and are said once (change journal
// value-form-field-width-s-m).
export const WIDTHS = ['short', 'medium', 'full'];
export const WIDTH_ALIASES = {s: 'short', m: 'medium'};
const WIDTH_ALIASES_SINCE = '2026-11-20';
const WIDTH_ALIASES_UNTIL = '2027-01-01';

/** A field's width as drawn: a step, full, or '' (none); s and m read as short and medium, told to note(from, to). */
export function fieldWidth(width, note = null) {
  if (WIDTHS.includes(width)) return width;
  const to = WIDTH_ALIASES[width];
  if (!to) return '';
  note?.(width, to);
  return to;
}

// apply answer (owner decision C291 (3), FO-8): the states of the confirm
// surface, of which open and pending draw the fields to answer.
const ANSWERING = new Set(['open', 'pending']);

// The property types already reported as unknown, once per page for each.
const UNKNOWN_TYPES_TOLD = new Set();

function warnUnknownType(field, hostDraws = false) {
  const type = String(field?.propertyType ?? '');
  if (UNKNOWN_TYPES_TOLD.has(type) || hostDraws) return;
  const modes = propertyModes(type);
  if (modes.view || modes.edit) return;
  UNKNOWN_TYPES_TOLD.add(type);
  console.warn(`sf-form: the field «${field?.key ?? ''}» is left out: the Framework's field renderers draw no property type «${type}»`);
}

// The controls of the field family that say an error in their own message
// line, linked to their native control (C153 (3)): the form gives them
// invalid and error-message. Every other control gets its error line from the
// form. Read by tag, so it is known before the control's bundle arrives.
// The yes/no and file controls joined them in 1.6.0 (field orders FO-1): the
// field renderers name the controls they draw that say their error under
// themselves (OWN_ERROR_CONTROLS: the switch, the checkbox and the «Да» |
// «Нет» buttons of a yes/no, a file's upload area), where the form drew a line
// under a control with a normal edge.
export const SPEAKING_TAGS = new Set([
  'sf-input', 'sf-input-choice', 'sf-input-code', 'sf-input-color', 'sf-input-country', 'sf-input-date',
  'sf-input-image', 'sf-input-lookup', 'sf-input-quantity', 'sf-input-rich', 'sf-input-textarea', 'sf-dropdown',
]);

// Whether the control says the field's error itself: one of the tags above,
// and not one option of a checklist (a long choices field drawn as boxes,
// whose error is the form's line under the list).
export function speaksError(control) {
  if (!control || !(SPEAKING_TAGS.has(control.localName) || OWN_ERROR_CONTROLS.includes(control.localName))) return false;
  return !(control.localName === 'sf-checkbox' && control.closest?.('.sf-field-checklist'));
}

// The element a screen reader reads a field's description with: a group of
// choices as a whole, else the control's own focus target, else its first
// native control.
function messageTarget(control) {
  const group = control.querySelector('[role="radiogroup"], [role="group"]');
  if (group) return group;
  const delegate = typeof control.focusDelegate === 'function' ? control.focusDelegate() : null;
  if (delegate && delegate !== control && control.contains(delegate)) return delegate;
  return control.querySelector('input:not([type="hidden"]), textarea, select, button, [role="combobox"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])');
}

const text = (value) => (value === undefined || value === null ? '' : String(value).trim());

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = (value) => {
  if (!isObject(value)) return {};
  try {
    return structuredClone(value);
  } catch {
    return {...value};
  }
};
// FO-4: what ends a press, and how long a press may hold a field's check.
const PRESS_ENDS = ['pointerup', 'pointercancel', 'mouseup', 'dragend'];
const PRESS_HOLD_MS = 4000;
const same = (a, b) => {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
};

/** Whether a field's value counts as given: not absent, not empty text, not an empty list. */
export function hasValue(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

// A yes/no drawn as a switch or a checkbox is answered by its value, an
// unticked box is «Нет»; the buttons «Да» | «Нет» can say «не задано», so a
// required one asks for an answer like any other field (GB13 note 1).
export function answeredByValue(field) {
  if ((field?.propertyType || field?.type || field?.dataType) !== 'boolean') return false;
  const drawn = fieldTemplate(field);
  return drawn.type === 'boolean' && drawn.template !== 'buttons';
}

// A required yes/no drawn as a checkbox by its own template is a consent
// («Я согласен с условиями»): it is answered only when ticked, as a native
// required checkbox is (DEV msg-f27d2e7a, group build 17 F2). The switch is
// a setting answered by its value, and the switch template a form saved by a
// button draws as a checkbox (buttonSaved) stays so: only a field whose own
// template is the checkbox asks for the tick.
export function ticksToAnswer(field) {
  if ((field?.propertyType || field?.type || field?.dataType) !== 'boolean') return false;
  const drawn = fieldTemplate(field);
  return drawn.type === 'boolean' && drawn.template === 'checkbox';
}

// Where a field's value comes from (admin settings study FS-1, owner decision
// C422): the descriptor's `origin` -- {value, level, locked, reason} and the
// words own, above, inherited, over the form's `origin` words. With `value`,
// the upper level's value, the level follows the field: equal to it the value
// is inherited, any other is the site's own. `locked` (or level locked) closes
// the field above: read-only, the reason under it.
export const ORIGIN_LEVELS = Object.freeze(['own', 'inherited', 'locked']);

/** A field's origin as given, or null: {level?, value?, hasValue, locked, reason, own, above, inherited}. */
export function readOrigin(field) {
  const origin = field?.origin;
  if (!isObject(origin)) return null;
  const level = ORIGIN_LEVELS.includes(origin.level) ? origin.level : '';
  return {
    level,
    hasValue: Object.prototype.hasOwnProperty.call(origin, 'value'),
    value: origin.value,
    locked: origin.locked === true || level === 'locked',
    reason: text(origin.reason),
    own: text(origin.own),
    above: text(origin.above),
    inherited: text(origin.inherited),
  };
}

/**
 * The level of a field's value now: locked when closed above; with the upper
 * level's value, inherited while the value equals it (in the field's own
 * type: a whole number typed as «20» is 20) and own otherwise; else the level
 * given; '' without an origin.
 */
export function originLevel(field, value) {
  const origin = readOrigin(field);
  if (!origin) return '';
  if (origin.locked) return 'locked';
  if (origin.hasValue) return same(numberValue(field, value), numberValue(field, origin.value)) ? 'inherited' : 'own';
  return origin.level;
}

/** The fields as given, made safe: objects with a key and a type, each key once, width one of short, medium, full or none (s, m read as short, medium). */
export function normalizeFields(list, noteWidth = null) {
  const seen = new Set();
  const fields = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!isObject(item)) continue;
    const key = text(item.key);
    const type = text(item.propertyType || item.type || item.dataType);
    if (!key || !type || seen.has(key)) continue;
    seen.add(key);
    const width = fieldWidth(item.width, noteWidth);
    fields.push({...item, key, label: text(item.label) || key, propertyType: type, width, group: text(item.group)});
  }
  return fields;
}

/**
 * The groups the fields stand in, in order: the listed groups that hold a
 * field, then one group of its own for the fields without a listed group.
 * Each is {key, label, fields}.
 */
export function groupFields(fields, groups) {
  const listed = (Array.isArray(groups) ? groups : []).filter(isObject).map((group) => ({key: text(group.key), label: text(group.label)}))
    .filter((group, index, all) => group.key && all.findIndex((one) => one.key === group.key) === index);
  const keys = new Set(listed.map((group) => group.key));
  const out = listed.map((group) => ({...group, fields: fields.filter((field) => field.group === group.key)}))
    .filter((group) => group.fields.length);
  const rest = fields.filter((field) => !keys.has(field.group));
  if (rest.length) out.push({key: '', label: '', fields: rest});
  return out;
}

// The leave guard (FS-4, C422, C166 (6), C159 (6)). Every guarded form of
// the page, on a global so that the forms of two bundles share it; one
// question at a time for all of them.
const GUARDED = Symbol.for('sf.form.guarded');
const LEAVE_ASKED = Symbol.for('sf.form.leave-asked');
const LEAVE_SEEN = Symbol.for('sf.form.leave-seen');
const guardedForms = () => (globalThis[GUARDED] ??= new Set());

/** Whether a press on a link leaves the page: another document, or an address in it that names no element (a route). */
export function linkLeaves(anchor, doc = globalThis.document) {
  let url;
  try {
    url = new URL(anchor.href, doc?.baseURI);
  } catch {
    return false;
  }
  if (!/^https?:$|^file:$/u.test(url.protocol)) return false;
  const here = new URL(doc?.location?.href ?? url.href);
  if (url.origin !== here.origin || url.pathname !== here.pathname || url.search !== here.search) return true;
  if (!url.hash || url.hash === '#') return url.href !== here.href;
  let id = url.hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    /* kept as written */
  }
  return !doc?.getElementById?.(id);
}

// The upper level's value in the origin line (FS-1): words in the line's text,
// as the study draws it -- a choice is its option's label (the view would
// draw a badge), any other type what the view draws.
function originValueText(field, value, host) {
  const options = field?.options || field?.filter?.options || field?.constraints?.options;
  if (Array.isArray(options)) {
    const option = options.find((item) => String(item?.value) === String(value));
    if (option) return String(option.label ?? option.text ?? value);
  }
  return renderViewField(field, value, host, {size: '1/2'});
}

const FormElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  actions: {
    'check-validity'() {
      return this.checkFields({focus: false, submit: false}) ? applied() : refused('invalid');
    },
    reset() {
      this.restore();
      return applied();
    },
    // The field host's answers changed (a page, an upload's progress): the
    // fields are drawn again with what it answers now (1.7.0).
    'refresh-fields'() {
      this.requestComponentUpdate('field-host');
      return applied();
    },
    'set-errors'(args = {}) {
      const errors = isObject(args?.errors) ? args.errors : (isObject(args) && !('errors' in args) ? args : {});
      return this.applyHostErrors(errors);
    },
    // FS-2, FS-3: the host's answer to a save it took over (it cancelled
    // submit): the values are saved -- clean, not busy, «Сохранено в HH:MM».
    saved(args = {}) {
      if (!this.isEditing || this.isAnswer || this.isInstant) return refused('mode');
      this.markSaved(text(args?.at));
      return applied();
    },
    // FS-4: a host's own route asks before it leaves: applied when the form
    // has no unsaved changes or the person chose «Не сохранять» (the fields
    // are back to the saved state), refused {reason: stayed} otherwise.
    async 'confirm-leave'() {
      return (await this.askLeave()) ? applied() : refused('stayed');
    },
  },
});

class SfForm extends FormElement {
  constructor() {
    super();
    // The saved state and what the fields hold now.
    this._saved = {};
    this._values = {};
    // Shown errors by key, the host's errors by key, the fields the person
    // changed, and whether a submit was tried since the last saved state.
    this._errors = new Map();
    this._hostErrors = new Map();
    this._touched = new Set();
    this._submitted = false;
    this._dirty = false;
    // The mode the form returns to after a save or a cancel: view when it was
    // opened from view.
    this._fromView = false;
    // apply answer: which answer is on its way, true (Отправить) or false
    // (Отмена); null when the host set pending itself.
    this._pressed = null;
    this._hosts = new Map();
    // apply instant (1.13.1, FO-1): what each field last applied (sent as
    // sf-form-change), by key, as JSON; a key not in it applied the saved
    // state. The input events on their way through the form: a value written
    // while one is dispatched is typed, not yet applied.
    this._applied = new Map();
    this._typing = new Set();
    // FO-4: a press that began on the form while a field was left holds that
    // field's check until the press is over.
    this._pressing = false;
    this._held = new Set();
    this._onSubmit = (event) => this.onNativeSubmit(event);
    // FS-4: the browser's own question on closing the tab, and a press on a
    // link that leaves the page while there are unsaved changes.
    this._onBeforeUnload = (event) => {
      if (!this.guards()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    this._onLeavePress = (event) => this.onLeavePress(event);
    this._onPress = (event) => this.onSubmitPress(event);
    this._onTyping = (event) => {
      if (!this.isInstant) return;
      this.typing();
      this._typing.add(event);
    };
    this._onPressStart = () => this.holdChecks();
    this._onFocusOut = (event) => this.onFieldLeave(event);
    this._onInput = (event) => this.onFieldInput(event);
    // A control's own drawing may rewrite its native control's
    // aria-describedby: the form's lines are linked again after it.
    this._onControlDrawn = (event) => {
      if (event.target !== this && event.target?.closest?.('.sf-form-control')) {
        this.markConsents();
        this.linkMessages();
      }
    };
  }

  onConnected() {
    super.onConnected?.();
    this.addEventListener('submit', this._onSubmit);
    this.addEventListener('click', this._onPress);
    this.addEventListener('focusout', this._onFocusOut);
    this.addEventListener('input', this._onTyping, true);
    this.addEventListener('input', this._onInput);
    this.addEventListener('pointerdown', this._onPressStart, true);
    this.addEventListener('mousedown', this._onPressStart, true);
    this.addEventListener('sf-after-render', this._onControlDrawn);
    guardedForms().add(this);
    globalThis.addEventListener?.('beforeunload', this._onBeforeUnload);
    // On the window in capture, before a menu or a page's router hears it.
    globalThis.addEventListener?.('click', this._onLeavePress, true);
  }

  onDisconnected() {
    super.onDisconnected?.();
    this.removeEventListener('submit', this._onSubmit);
    this.removeEventListener('click', this._onPress);
    this.removeEventListener('focusout', this._onFocusOut);
    this.removeEventListener('input', this._onTyping, true);
    this.removeEventListener('input', this._onInput);
    this.removeEventListener('pointerdown', this._onPressStart, true);
    this.removeEventListener('mousedown', this._onPressStart, true);
    this.removeEventListener('sf-after-render', this._onControlDrawn);
    guardedForms().delete(this);
    globalThis.removeEventListener?.('beforeunload', this._onBeforeUnload);
    globalThis.removeEventListener?.('click', this._onLeavePress, true);
    this._releaseBusy?.();
    this._releaseBusy = null;
    this.releaseChecks();
  }

  // ---------------------------------------------------------------- leaving (FS-4)

  // Whether leaving now would lose changes this form guards: guard on, edited,
  // changed and not saved.
  guards() {
    return this.guard === true && this.isConnected && this._dirty && this.isEditing && !this.isInstant && !this.isAnswer;
  }

  // A press on a link that leaves the page (another page, or a route the page
  // draws in place) while a guarded form holds changes: the press is held --
  // neither the menu nor the page's router hears it -- the cancelable leave
  // event goes out, and unless a host took it the form asks «Уйти без
  // сохранения?». «Не сохранять» puts the fields back and presses the link
  // again; «Продолжить правку» stays. A link inside the form, one opening in
  // another tab or downloading, or a press with a modifier key passes.
  onLeavePress(event) {
    if (event[LEAVE_SEEN] || !this.guards()) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.composedPath?.().find((node) => node?.localName === 'a' && node.hasAttribute?.('href'));
    if (!anchor || this.contains(anchor) || anchor.hasAttribute('download')) return;
    const target = anchor.getAttribute('target');
    if (target && target !== '_self') return;
    if (!linkLeaves(anchor, this.ownerDocument)) return;
    event[LEAVE_SEEN] = true;
    event.preventDefault();
    event.stopImmediatePropagation();
    const href = anchor.href;
    if (!this.sfEmit('leave', {href}, {cancelable: true})) return;
    this.askLeave().then((left) => {
      if (left && anchor.isConnected) anchor.click();
    });
  }

  // The question of C159 (6) in a question window: «Не сохранять», red,
  // first; «Продолжить правку», quiet, with the focus. One at a time for the
  // page; true when nothing is lost or the person chose not to save, and then
  // every guarded form's changes are dropped.
  askLeave() {
    const dirty = [...guardedForms()].filter((form) => form.isConnected && form._dirty && form.isEditing && !form.isInstant && !form.isAnswer);
    if (!dirty.includes(this) && this._dirty && this.isEditing && !this.isInstant && !this.isAnswer) dirty.push(this);
    if (!dirty.length) return Promise.resolve(true);
    if (globalThis[LEAVE_ASKED]) return globalThis[LEAVE_ASKED];
    const doc = this.ownerDocument;
    const asked = new Promise((resolve) => {
      const question = doc.createElement('sf-modal');
      question.setAttribute('size', 'question');
      question.setAttribute('initial-focus', 'safe');
      question.setAttribute('data-sf-form-leave', '');
      question.setAttribute('heading', this.sfWord('leave-heading'));
      const body = doc.createElement('p');
      body.setAttribute('slot', 'content');
      body.className = 'sf-form-leave-text';
      body.textContent = this.sfWord('leave-text');
      const footer = doc.createElement('div');
      footer.setAttribute('slot', 'footer');
      const discard = doc.createElement('sf-button');
      discard.setAttribute('status', 'danger');
      discard.setAttribute('text', this.sfWord('leave-discard'));
      discard.setAttribute('data-sf-form-leave-answer', 'discard');
      const keep = doc.createElement('sf-button');
      keep.setAttribute('appearance', 'ghost');
      keep.setAttribute('scheme', 'on-surface');
      keep.setAttribute('text', this.sfWord('leave-keep'));
      keep.setAttribute('data-sf-modal-close', '');
      keep.setAttribute('data-sf-form-leave-answer', 'keep');
      footer.append(discard, keep);
      question.append(body, footer);
      let answer = null;
      const settle = (left) => {
        if (answer !== null) return;
        answer = left;
        globalThis[LEAVE_ASKED] = null;
        if (left) for (const form of dirty) form.restore();
        resolve(left);
      };
      discard.addEventListener('click', () => {
        settle(true);
        question.close?.({reason: 'api'});
      });
      question.addEventListener('sf-modal-close', () => settle(false));
      question.addEventListener('sf-modal-closed', () => {
        settle(false);
        question.remove();
      });
      // The window is fetched when the question opens (lazy relations, GB18 L3):
      // the press waits for it, and opens it as it is if the wait gives up. Its
      // two answers are sf-button, a relation the form draws with already.
      const opened = globalThis.SF?.Loader?.ensure?.(['sf-modal'], {press: true});
      Promise.resolve(opened).catch(() => {}).then(() => {
        question.setAttribute('open', '');
        doc.body.append(question);
      });
    });
    globalThis[LEAVE_ASKED] = asked;
    return asked;
  }

  // The ids the template writes come from the instance path (§7.1.1), never
  // from a counter.
  get _id() {
    return partId(instancePath(this, {kind: 'sf-form'}));
  }

  // ---------------------------------------------------------------- value

  // Set from code, the value is the saved state: the form shows it, forgets
  // the errors and is not dirty. No event, as for a native field. Read, it
  // is what is sent (FO3-1, Larena settings standard §4): a field its
  // conditions hide is left out, though the form keeps what it held while it
  // is open, so showing the field again brings it back.
  get value() {
    return this.sendable(this._values);
  }

  sendable(values) {
    const out = this.typed(values);
    for (const field of this.list) {
      if (field.when && fieldConditions(field, values).visible === false) delete out[field.key];
    }
    return out;
  }

  // The values in the types their fields write (FS-9): a whole number set
  // from code as «30» is sent, and compared for dirty, as the number 30 the
  // field writes once typed (field renderers numberValue).
  typed(values) {
    const out = clone(values);
    if (!out || typeof out !== 'object') return out;
    for (const field of this.list) {
      if (field?.key in out) out[field.key] = numberValue(field, out[field.key]);
    }
    return out;
  }

  // A host error for a field its conditions hide (FO3-1): it cannot stand at
  // its field, so the summary says it by the field's label rather than
  // dropping it. It does not hold the next submit back: the field is not sent.
  hiddenHostErrors() {
    if (!this._hostErrors.size) return [];
    return this.list.map((field) => this.conditioned(field))
      .filter((field) => field.visible === false && this._hostErrors.has(field.key))
      .map((field) => ({key: field.key, message: `${text(field.label) || field.key}: ${this._hostErrors.get(field.key)}`, href: null}));
  }

  set value(next) {
    this._saved = clone(next);
    this._values = clone(next);
    this._applied.clear();
    this.forget();
    // The host's answer to a save it took over (FS-2): the form is not busy.
    if (this.busy) this.busy = false;
    this.requestComponentUpdate('value');
  }

  get valid() {
    return this.shownFields().every((field) => !this.errorOf(field));
  }

  get dirty() {
    return this._dirty;
  }

  get list() {
    return normalizeFields(this.fields, (from, to) => noteDeprecated({component: 'sf-form', tag: 'sf-form', kind: 'value',
      attribute: 'fields[].width', from, to, since: WIDTH_ALIASES_SINCE, remove_after: WIDTH_ALIASES_UNTIL}));
  }

  // The fields the form shows now: every field the renderers draw whose
  // conditions show it, as its conditions make it. A field of a type the
  // renderers do not know at all (items or compound, which a component set
  // draws, or a misspelt type) is still left out, and the page hears it once
  // per type, with the field that brought it (set boundary study,
  // 2026-11-17): it was dropped without a word.
  shownFields() {
    // An answer declined or run out shows only its outcome (the confirm
    // surface; C35: a declined answer says nothing).
    if (this.isAnswer && !ANSWERING.has(this.answerState) && this.answerState !== 'accepted') return [];
    const editing = this.isEditing;
    return this.list.map((field) => this.conditioned(field)).filter((field) => {
      if (field.visible === false) return false;
      warnUnknownType(field, this.hostDraws(field));
      return editing ? this.drawsEdit(field) : this.drawsView(field);
    });
  }

  // A field as its conditions make it over the values on screen (FO-3,
  // field-renderers/conditions.js): when.visible shows or hides it, when.required
  // makes it required, when.enabled false draws it read-only. A field with no
  // when is as declared. A hidden field keeps its value and is not checked.
  conditioned(field) {
    // A field closed above (FS-1) is read-only whatever its conditions say.
    const locked = readOrigin(field)?.locked === true;
    if (!field?.when) return locked && field.readonly !== true ? {...field, readonly: true} : field;
    const {visible, required, enabled} = fieldConditions(field, this._values);
    return {...field, visible, required, readonly: field.readonly === true || !enabled || locked};
  }

  // The field of a key as it stands now (its conditions applied).
  fieldOf(key) {
    const field = this.list.find((one) => one.key === key);
    return field ? this.conditioned(field) : null;
  }

  // A field of a type the renderers do not draw in this mode is left out; a
  // type a component set draws stands where the field host draws it (1.7.0).
  drawsEdit(field) {
    if (this.hostDraws(field)) return true;
    const modes = propertyModes(field.propertyType);
    return modes.edit || (field.readonly === true && modes.view);
  }

  drawsView(field) {
    return this.hostDraws(field) || propertyModes(field.propertyType).view;
  }

  // The field host draws the types a component set draws (items, complex,
  // ru.requisites; 1.7.0): renderField(field, value, host, {editing, size}).
  hostDraws(field) {
    return SET_TYPES.has(String(field?.propertyType ?? '')) && typeof this.fieldHost?.renderField === 'function';
  }

  get isEditing() {
    if (this.isAnswer) return ANSWERING.has(this.answerState);
    // A form without the right to change it (FS-5, C348) is read, never edited.
    if (this.isReadOnly) return false;
    return this.mode !== 'view';
  }

  // readonly (FS-5): the values as text, no «Изменить», no «Сохранить», the
  // reason where the buttons stand. Not for apply answer (its own states).
  get isReadOnly() {
    return this.readonly === true && !this.isAnswer;
  }

  // apply answer: a form a person answers once (C291 (3)); mode is not read.
  get isAnswer() {
    return this.apply === 'answer';
  }

  get answerState() {
    // waiting (the confirm surface's, sf-confirm 1.6.0) is not a form's state: read as open, as before.
    return CONFIRM_STATES.includes(this.state) && this.state !== 'waiting' ? this.state : 'open';
  }

  get isInstant() {
    return this.apply === 'instant';
  }

  renderOptions() {
    const options = this.isInstant ? {apply: 'instant'} : {};
    // size 1/2: the controls a rung down, for a form in a message (C291 (3)).
    if (this.size === '1/2') options.size = '1/2';
    return options;
  }

  forget() {
    this._errors.clear();
    this._hostErrors.clear();
    this._touched.clear();
    this._submitted = false;
    this.setDirty(false);
  }

  setDirty(dirty) {
    this._dirty = Boolean(dirty);
    this.sfHostState('data-dirty', this._dirty);
  }

  // ---------------------------------------------------------------- the renderers' host

  // One host per field (the field renderers' interface): setFieldValue writes
  // the value, setFieldError says an incomplete text (a mask). Since 1.7.0 the
  // rest of the interface is the field host's (fieldHost), called with the
  // field and, last, this host -- so a host that stores a file it was handed
  // writes it with host.setFieldValue into the form's value. Without a field
  // host the form answers two of them itself: a reference picker pages the
  // field's own options, and a file field keeps the files chosen in its value
  // (the File in `file`), the host sending them with the values.
  hostOf(field) {
    const outer = this.fieldHost && typeof this.fieldHost === 'object' ? this.fieldHost : null;
    let entry = this._hosts.get(field.key);
    if (entry && entry.outer === outer) return entry.host;
    const host = {
      setFieldValue: (one, value) => this.writeValue(one?.key ?? field.key, value),
      setFieldError: (one, message) => this.writeRendererError(one?.key ?? field.key, message),
    };
    for (const name of FIELD_HOST_METHODS) {
      if (typeof outer?.[name] !== 'function') continue;
      host[name] = (...args) => {
        const answer = outer[name].call(outer, ...args, host);
        // What the host answers later (an upload landed, a page arrived) is
        // drawn when it settles.
        if (answer && typeof answer.then === 'function') {
          answer.then(() => this.requestComponentUpdate('field-host'), () => this.requestComponentUpdate('field-host'));
        }
        if (name === 'startFieldUpload' || name === 'retryFieldUpload') this.requestComponentUpdate('field-host');
        return answer;
      };
    }
    if (!host.loadFieldOptions && PICKED_TYPES.has(String(field.propertyType ?? '')) && Array.isArray(field.options)) {
      const searches = new Map();
      host.getFieldOptionsPage = (one) => optionsPage(one ?? field, searches.get((one ?? field).key) ?? '');
      host.getFieldOptionSearch = (one) => searches.get((one ?? field).key) ?? '';
      host.setFieldOptionSearch = (one, words) => searches.set((one ?? field).key, String(words ?? ''));
      host.loadFieldOptions = async () => undefined;
    }
    if (!host.startFieldUpload && String(field.propertyType ?? '') === 'file') {
      host.getFieldUploads = () => [];
      host.startFieldUpload = (one, items) => {
        const current = one ?? field;
        const held = this._values[current.key];
        const files = chosenFiles(items);
        if (!files.length) return null;
        const multiple = current.multiple === true || Array.isArray(held);
        const before = Array.isArray(held) ? held : held ? [held] : [];
        this.writeValue(current.key, multiple ? [...before, ...files] : files[0]);
        return null;
      };
    }
    this._hosts.set(field.key, {outer, host});
    return host;
  }

  writeValue(key, value) {
    if (value === undefined) delete this._values[key];
    else this._values[key] = value;
    this._touched.add(key);
    this._hostErrors.delete(key);
    this.setDirty(!same(this.typed(this._values), this.typed(this._saved)));
    // «Сохранено в HH:MM» gives way to the next change (FS-3).
    if (this.savedAt) this.savedAt = '';
    this.sfEmit('input', {key, value});
    // apply instant: one sf-form-change per commit of the field (FO-1). A
    // value typed (written while an input event is on its way) is applied
    // when the control commits it -- its change, which writes it again -- or
    // when the person leaves the field; a value written any other way (a
    // choice, a box, a file) is applied at once. Either way only a value
    // that differs from the one last applied is sent.
    if (this.isInstant && !this.typing()) this.applyField(key);
    // A shown error goes the moment the value is right, and keeps the words
    // of what is wrong now (C153 (3)).
    if (this._errors.has(key)) {
      this.recheck(key);
      // A control reads its new value when it is drawn (an upload area its
      // list): its own validity is read again then, so a file that landed
      // does not keep «Дождитесь, пока файлы загрузятся» (1.7.0).
      this.whenDrawn(() => {
        if (this._errors.has(key)) this.recheck(key);
      });
    }
    // A field another field's value hid, or made optional, takes its error
    // with it (FO-3).
    for (const other of [...this._errors.keys()]) if (other !== key && this.list.find((one) => one.key === other)?.when) this.recheck(other);
    this.requestComponentUpdate('value');
  }

  // Whether an input event is being dispatched through the form now (the
  // events done are let go: eventPhase is NONE once the dispatch is over).
  typing() {
    for (const event of this._typing) if (event.eventPhase === 0) this._typing.delete(event);
    return this._typing.size > 0;
  }

  // apply instant: the field's value is applied, sent once as sf-form-change
  // when it differs from what it last applied (the saved state before).
  applyField(key) {
    if (!this.isInstant) return;
    const value = this._values[key];
    const now = JSON.stringify(value);
    const before = this._applied.has(key) ? this._applied.get(key) : JSON.stringify(this._saved[key]);
    if (now === before) return;
    this._applied.set(key, now);
    this.sfEmit('change', {key, value});
  }

  writeRendererError(key, message) {
    const words = text(message);
    if (words) this._rendererErrors = {...(this._rendererErrors || {}), [key]: words};
    else if (this._rendererErrors) delete this._rendererErrors[key];
  }

  // ---------------------------------------------------------------- checks

  // What is wrong with a field now, or '' -- the host's error first, then a
  // missing value in the form's words, then the renderer's (an incomplete
  // mask), then the control's own validity in its own words.
  errorOf(field) {
    const key = field.key;
    if (this._hostErrors.has(key)) return this._hostErrors.get(key);
    if (field.readonly === true) return '';
    const value = this._values[key];
    // A required yes/no is answered by its value, an unticked box is «Нет»;
    // its buttons are answered by a press (answeredByValue).
    if (field.required === true && !answeredByValue(field) && !hasValue(value)) {
      return this.sfWord('value-missing', {vars: {label: field.label}});
    }
    // A required checkbox of its own template is answered by the tick (F2).
    if (field.required === true && ticksToAnswer(field) && value !== true) {
      return this.sfWord('value-missing', {vars: {label: field.label}});
    }
    const rendered = this._rendererErrors?.[key];
    if (rendered) return rendered;
    const control = this.controlOf(key);
    const validity = control?.validity;
    if (validity && validity.valid === false) {
      if (validity.valueMissing) return field.required === true ? this.sfWord('value-missing', {vars: {label: field.label}}) : '';
      return validityWords(control) || control.validationMessage || '';
    }
    return '';
  }

  recheck(key) {
    const field = this.fieldOf(key);
    if (!field) return;
    if (field.visible === false) {
      this._errors.delete(key);
      this.sfHostState('data-invalid', this._errors.size > 0);
      this.requestComponentUpdate('validity');
      return;
    }
    const message = this.errorOf(field);
    if (message) this._errors.set(key, message);
    else this._errors.delete(key);
    this.sfHostState('data-invalid', this._errors.size > 0);
    this.requestComponentUpdate('validity');
  }

  // A check of every field shown: each wrong one shows its error. With focus,
  // one error moves the focus to its field and two or more to the summary.
  checkFields({focus = false} = {}) {
    this._submitted = true;
    this._errors.clear();
    const wrong = [];
    for (const field of this.shownFields()) {
      const message = this.errorOf(field);
      if (!message) continue;
      this._errors.set(field.key, message);
      wrong.push(field.key);
    }
    const hidden = this.hiddenHostErrors();
    this.sfHostState('data-invalid', wrong.length > 0 || hidden.length > 0);
    this.requestComponentUpdate('validity');
    if (!wrong.length) {
      if (focus && hidden.length) this.whenDrawn(() => this.focusSummary());
      return true;
    }
    this.sfEmit('invalid', {fields: wrong});
    if (focus) this.whenDrawn(() => (wrong.length + hidden.length > 1 ? this.focusSummary() : this.focusField(wrong[0])));
    return false;
  }

  applyHostErrors(errors) {
    if (this.isReadOnly) return refused('readonly');
    // The host's answer to a save it took over (FS-2): the form is not busy.
    if (this.busy) this.busy = false;
    const shown = new Set(this.list.map((field) => field.key));
    const entries = Object.entries(errors).map(([key, message]) => [text(key), text(message)]).filter(([key, message]) => key && message);
    if (entries.length && !entries.some(([key]) => shown.has(key))) return refused('missing');
    // apply answer: the host's errors answer a Send that could not be taken;
    // the form is open again with them. An answer settled is not reopened.
    if (this.isAnswer) {
      if (!ANSWERING.has(this.answerState)) return refused('closed');
      if (this.answerState === 'pending') this.state = 'open';
    }
    this._hostErrors = new Map(entries.filter(([key]) => shown.has(key)));
    if (!this._hostErrors.size) {
      for (const key of [...this._errors.keys()]) this.recheck(key);
      return applied();
    }
    if (!this.isEditing) {
      this._fromView = true;
      this.mode = 'edit';
    }
    this.checkFields({focus: true});
    return applied();
  }

  // ---------------------------------------------------------------- presses

  onNativeSubmit(event) {
    if (!event.target?.classList?.contains('sf-form')) return;
    event.preventDefault();
    this.submit();
  }

  // The form's own submit button pressed -- a click, or Enter in a one-line
  // field, which the browser turns into a click on it (1.13.1, FO-2): the
  // form submits without the browser's form submission, which a sandboxed
  // frame without allow-forms blocks (no submit, no invalid, «Blocked form
  // submission»). The press is the form's; the browser submits nothing.
  onSubmitPress(event) {
    if (event.defaultPrevented) return;
    const button = event.target?.closest?.('button[type="submit"], input[type="submit"]');
    const root = button?.form;
    if (!root || !root.classList?.contains('sf-form') || root.closest('sf-form') !== this) return;
    if (button.disabled) return;
    event.preventDefault();
    this.submit();
  }

  // FO-4: a pointer pressed on the form. A field it leaves keeps its check
  // until the press is over, so an error line drawn under that field does
  // not move «Сохранить» from under the pointer before the click lands (at
  // 390 the line moved it 20 px down and the save was lost). The press's own
  // click checks every field when it is «Сохранить»; the held checks run
  // after it.
  holdChecks() {
    if (this._pressing) return;
    this._pressing = true;
    const doc = this.ownerDocument;
    const done = () => {
      for (const type of PRESS_ENDS) doc.removeEventListener(type, done, true);
      clearTimeout(this._pressTimer);
      // After the click the release starts (a task later), not before it.
      setTimeout(() => this.releaseChecks(), 0);
    };
    this._pressDone = done;
    for (const type of PRESS_ENDS) doc.addEventListener(type, done, true);
    // A release the page never hears (outside the window) ends the hold too.
    this._pressTimer = setTimeout(done, PRESS_HOLD_MS);
  }

  releaseChecks() {
    const doc = this.ownerDocument;
    if (this._pressDone) for (const type of PRESS_ENDS) doc?.removeEventListener(type, this._pressDone, true);
    this._pressDone = null;
    clearTimeout(this._pressTimer);
    this._pressing = false;
    const held = [...this._held];
    this._held.clear();
    if (!this.isConnected || !this.isEditing) return;
    for (const key of held) {
      if (!this._touched.has(key) && !this._submitted && !this._errors.has(key)) continue;
      this.recheck(key);
    }
  }

  submit() {
    if (this.isAnswer) return this.answer(true);
    if (!this.isEditing || this.isInstant) return refused('mode');
    if (this.busy) return refused('busy');
    if (!this.checkFields({focus: true})) return refused('invalid');
    const value = this.value;
    // The keys whose value is the upper level's again (FS-1): the host may
    // store them as inherited rather than as an own value equal to it.
    const inherited = this.list.filter((field) => field.key in value && originLevel(field, value[field.key]) === 'inherited').map((field) => field.key);
    if (!this.sfEmit('submit', {value, inherited}, {cancelable: true})) return refused('prevented');
    this.markSaved();
    return applied();
  }

  // The values are the saved state now (a submit not cancelled, or the host's
  // `saved` after a save it took over): clean, not busy, «Сохранено в HH:MM»
  // in the state line (FS-2, FS-3); a form opened from view returns to view.
  markSaved(at = '') {
    this._saved = clone(this._values);
    this._applied.clear();
    this.forget();
    if (this.busy) this.busy = false;
    const when = at ? new Date(at) : new Date();
    this.savedAt = Number.isNaN(when.getTime()) ? new Date().toISOString() : when.toISOString();
    if (this._fromView) this.toView();
    else this.requestComponentUpdate('saved');
  }

  // «Вернуть общее» (FS-1): the field takes the upper level's value as the
  // person's change -- dirty until «Сохранить», applied at once in an instant
  // form -- after the cancelable reset-field event; the focus goes to the field.
  inheritField(key) {
    const field = this.fieldOf(key);
    const origin = readOrigin(field);
    if (!field || !origin?.hasValue || origin.locked || !this.isEditing || field.readonly === true || this.busy) return refused('mode');
    const value = clone({v: origin.value}).v;
    if (!this.sfEmit('reset-field', {key, value}, {cancelable: true})) return refused('prevented');
    this.writeValue(key, value);
    this.whenDrawn(() => this.focusField(key));
    return applied();
  }

  cancel() {
    if (this.isAnswer) return this.answer(false);
    if (this.busy) return;
    this.restore();
    this.sfEmit('cancel', {value: this.value});
    if (this._fromView) this.toView();
  }

  // apply answer: «Отправить» (true) checks the fields and sends the values,
  // «Отмена» (false) declines. The form goes pending before the event, so a
  // host may set the outcome in its handler; a cancelled event is an answer
  // the host did not take, and the form is open again (the confirm surface).
  answer(accepted) {
    if (this.answerState !== 'open') return refused('closed');
    if (accepted && !this.checkFields({focus: true})) return refused('invalid');
    const focusWasInside = this.contains(this.ownerDocument.activeElement);
    this._pressed = accepted;
    this.state = 'pending';
    const detail = accepted ? {accepted, value: this.value} : {accepted};
    if (!this.sfEmit('answer', detail, {cancelable: true})) {
      this._pressed = null;
      this.state = 'open';
      return refused('prevented');
    }
    // The values sent are what the read view shows after the answer.
    if (accepted) {
      this._saved = clone(this._values);
      this.forget();
    }
    // The pressed button is gone with the answers: the line that says what
    // happened takes the focus rather than the page.
    if (focusWasInside) this.whenDrawn(() => this.querySelector('.sf-form-state')?.focus({preventScroll: true}));
    this.requestComponentUpdate('answer');
    return applied();
  }

  restore() {
    this._values = clone(this._saved);
    this._applied.clear();
    this._rendererErrors = {};
    this.forget();
    this.sfHostState('data-invalid', false);
    this.requestComponentUpdate('reset');
  }

  toEdit() {
    if (this.isReadOnly) return;
    this._fromView = true;
    this.mode = 'edit';
    this.sfHostState('data-mode', 'edit');
    this.requestComponentUpdate('mode');
    this.whenDrawn(() => this.focusField(this.shownFields()[0]?.key));
  }

  toView() {
    this._fromView = false;
    this.mode = 'view';
    this.sfHostState('data-mode', 'view');
    this.requestComponentUpdate('mode');
    const restore = this.contains(this.ownerDocument.activeElement) || this.ownerDocument.activeElement === this.ownerDocument.body;
    if (restore) this.whenDrawn(() => this.querySelector('.sf-form-edit button, .sf-form-edit')?.focus({preventScroll: true}));
  }

  // Leaving a field the person changed, or any field after a submit, checks it.
  onFieldLeave(event) {
    const box = event.target?.closest?.('.sf-form-field');
    if (!box || !this.contains(box)) return;
    if (event.relatedTarget && box.contains(event.relatedTarget)) return;
    const key = box.getAttribute('data-key');
    if (!key || !this.isEditing) return;
    // A layer of the field (a list, a picker) holds the focus for it.
    queueMicrotask(() => {
      if (box.matches(':focus-within')) return;
      // apply instant: leaving the field applies what was typed (FO-1).
      if (this.isInstant) this.applyField(key);
      if (!this._touched.has(key) && !this._submitted && !this._errors.has(key)) return;
      if (this._pressing) {
        this._held.add(key);
        return;
      }
      this.recheck(key);
    });
  }

  // Typing into a field that shows an error takes the error away the moment
  // the control says the text is right, before the control writes it.
  onFieldInput(event) {
    const box = event.target?.closest?.('.sf-form-field');
    if (!box || !this.contains(box)) return;
    const key = box.getAttribute('data-key');
    if (!key) return;
    this._touched.add(key);
    if (!this._errors.has(key) || this._hostErrors.has(key)) return;
    // A consent box is answered by its value, which its change writes: its
    // input event comes first, and clearing the error then redrew the box
    // under the click, so the change never came and the tick was lost (F2).
    if (ticksToAnswer(this.fieldOf(key))) return;
    const control = this.controlOf(key);
    if (control?.validity?.valid && control.validity.valueMissing === false) {
      const field = this.fieldOf(key);
      if (field && (field.required !== true || hasValue(control.value))) {
        this._errors.delete(key);
        this.sfHostState('data-invalid', this._errors.size > 0);
        this.requestComponentUpdate('validity');
      }
    }
  }

  // ---------------------------------------------------------------- focus

  controlOf(key) {
    const slot = this.querySelector(`.sf-form-field[data-key="${CSS.escape(String(key))}"] > .sf-form-control`);
    if (!slot) return null;
    // The control that says its own error first: a file field draws the files
    // it holds (sf-file-preview) before its upload area (FO-1).
    let first = null;
    for (const node of slot.querySelectorAll('*')) {
      if (!node.localName.startsWith('sf-') || node.localName === 'sf-help-mark') continue;
      if (speaksError(node)) return node;
      first ??= node;
    }
    return first;
  }

  focusField(key) {
    if (!key) return;
    const control = this.controlOf(key);
    const slot = control?.closest('.sf-form-control');
    const target = control?.focusDelegate?.() || slot?.querySelector('input:not([type="hidden"]), textarea, select, button, [tabindex]:not([tabindex="-1"])') || control;
    try {
      target?.focus?.();
    } catch {
      /* a field taken out of the page */
    }
  }

  focusSummary() {
    this.querySelector('.sf-form-summary')?.focus();
  }

  // Runs after the element's next drawing (and its controls').
  whenDrawn(callback) {
    const done = (event) => {
      if (event.target !== this) return;
      this.removeEventListener('sf-after-render', done);
      const settle = () => callback();
      if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(settle);
      else Promise.resolve().then(settle);
    };
    this.addEventListener('sf-after-render', done);
  }

  // ---------------------------------------------------------------- drawing

  // After each drawing, in the same task: a control of the field family says
  // its error itself (invalid, error-message); a checkbox carries its label.
  renderTemplateResult(templateResult) {
    const result = super.renderTemplateResult(templateResult);
    this.syncControls();
    this.syncBusy();
    return result;
  }

  // busy (FS-2, C159 (9)): while the host saves, «Сохранить» shows its
  // loading (its colour kept), «Отмена» waits, and every field is read-only --
  // the same hold as a window that saves; it all comes back with the answer.
  syncBusy() {
    const busy = this.busy === true && this.isEditing;
    if (busy && !this._releaseBusy) {
      const body = this.querySelector('.sf-form-body');
      this._releaseBusy = holdFieldsReadOnly(windowFields(body));
    } else if (!busy && this._releaseBusy) {
      const release = this._releaseBusy;
      this._releaseBusy = null;
      release();
    }
  }

  // A yes/no drawn as a checkbox has no label row (C165 (4)), and its «?»
  // went with the row (FS-6): the form hands the checkbox the same mark it
  // draws after a text field's label -- sf-help-mark size 1/2, the field's
  // help and «Подробнее: <label>» -- through the checkbox's help slot, so it
  // stands after the name beside the box (C59) at the size of every other
  // «?» in the form. Set again only when the words change.
  syncCheckboxHelp(control, field) {
    if (typeof control.setSlot !== 'function') {
      // Not upgraded yet: once it is.
      if (control.__sfFormHelpWait || !globalThis.customElements) return;
      control.__sfFormHelpWait = true;
      globalThis.customElements.whenDefined(control.localName).then(() => {
        control.__sfFormHelpWait = false;
        if (control.isConnected) this.syncCheckboxHelp(control, field);
      });
      return;
    }
    const help = text(field.help);
    const held = control.__sfFormHelp;
    if (!help) {
      if (held) {
        control.__sfFormHelp = null;
        control.setSlot('help');
      }
      return;
    }
    const label = this.sfWord('help-label', {vars: {label: field.label}});
    if (held && held.help === help && held.label === label) return;
    const mark = this.ownerDocument.createElement('sf-help-mark');
    mark.className = 'sf-form-help';
    mark.setAttribute('size', '1/2');
    mark.setAttribute('text', help);
    mark.setAttribute('label', label);
    control.__sfFormHelp = {help, label};
    control.setSlot('help', mark);
  }

  syncControls() {
    for (const field of this.list) {
      const control = this.controlOf(field.key);
      if (!control) continue;
      const message = this.isEditing ? (this._errors.get(field.key) || '') : '';
      const speaks = speaksError(control);
      // A yes/no checkbox carries its label (a box beside its name, not under it).
      if (speaks && control.localName === 'sf-checkbox' && control.getAttribute('label') !== field.label) control.setAttribute('label', field.label);
      if (speaks && control.localName === 'sf-checkbox') this.syncCheckboxHelp(control, field);
      if (speaks) {
        if (message) {
          if (control.getAttribute('error-message') !== message) control.setAttribute('error-message', message);
          if (!control.hasAttribute('invalid')) control.setAttribute('invalid', '');
          control.setAttribute('data-sf-form-invalid', '');
        } else if (control.hasAttribute('data-sf-form-invalid')) {
          control.removeAttribute('data-sf-form-invalid');
          control.removeAttribute('invalid');
          control.removeAttribute('error-message');
        }
      }
    }
    this.markConsents();
    this.linkMessages();
  }

  // A consent box (a required checkbox of its own template, F2) says it is
  // required to a screen reader. Run after the form's drawing and after the
  // box's own, which draws a new input when its error comes or goes.
  markConsents() {
    for (const field of this.list) {
      if (!ticksToAnswer(field)) continue;
      const box = this.controlOf(field.key)?.querySelector?.('input[type="checkbox"]');
      if (!box) continue;
      const asks = this.isEditing && field.required === true && field.readonly !== true;
      if (asks && box.getAttribute('aria-required') !== 'true') box.setAttribute('aria-required', 'true');
      else if (!asks && box.hasAttribute('aria-required')) box.removeAttribute('aria-required');
    }
  }

  // The hint or the error line the form draws under a control is read with
  // that control: its id joins the aria-describedby of the control's native
  // focus target, and leaves it once the line is gone (the error gives the
  // hint's place back). A screen reader heard the label and the value of a
  // field and never its hint. Ids the control set itself are kept.
  linkMessages() {
    for (const box of this.querySelectorAll('.sf-form-field')) {
      const key = box.getAttribute('data-key');
      const control = key ? this.controlOf(key) : null;
      const target = control ? messageTarget(control) : null;
      if (!target) continue;
      const lines = [...box.children]
        .filter((node) => node.matches('.sf-form-hint, .sf-form-error') && node.id)
        .map((node) => node.id);
      const before = String(target.getAttribute('aria-describedby') || '').split(/\s+/u).filter(Boolean);
      const own = before.filter((id) => !id.endsWith(`--hint-${key}`) && !id.endsWith(`--error-${key}`));
      const next = [...new Set([...own, ...lines])];
      if (next.join(' ') === before.join(' ')) continue;
      if (next.length) target.setAttribute('aria-describedby', next.join(' '));
      else target.removeAttribute('aria-describedby');
    }
  }

  templateContext() {
    const editing = this.isEditing;
    const instant = this.isInstant;
    const fields = this.shownFields();
    const id = this._id;
    const word = (key, options) => this.sfWord(key, options);
    const groups = groupFields(fields, this.groups).map((group, index, all) => ({
      ...group,
      legend: all.length > 1 ? group.label : '',
      fields: group.fields.map((field) => this.fieldContext(field, {editing, instant, id})),
    }));
    const answer = this.isAnswer ? this.answerContext() : null;
    const errors = editing ? fields.filter((field) => this._errors.has(field.key))
      .map((field) => ({key: field.key, message: this._errors.get(field.key), href: `#${id}--field-${field.key}`})) : [];
    const hiddenErrors = editing ? this.hiddenHostErrors() : [];
    this.sfHostState('data-mode', editing ? 'edit' : 'view');
    this.sfHostState('data-dirty', this._dirty);
    this.sfHostState('data-state', answer ? answer.state : null);
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      id,
      label: text(this.label),
      editing,
      instant,
      answer,
      size: this.size === '1/2' ? '1/2' : '1',
      labels: this.labels === 'start' ? 'start' : 'top',
      footer: this.footer === 'sticky' ? 'sticky' : 'static',
      // The slot footer-action (1.18.0): the page's node, only beside «Сохранить» and «Отмена».
      footerAction: editing && !instant && !answer && !this.isReadOnly && this.hasSlotContent('footer-action')
        ? this.getSlotContent('footer-action') : null,
      groups,
      requiredNote: editing && !instant && !(answer && answer.state !== 'open') && fields.some((field) => field.required === true && field.readonly !== true && !answeredByValue(field)),
      // From two errors, or one a hidden field holds (FO3-1), the summary.
      errorList: editing && ((this._submitted && errors.length + hiddenErrors.length > 1) || hiddenErrors.length) ? [...errors, ...hiddenErrors] : null,
      dirty: answer ? false : this._dirty,
      // FS-2, FS-3, FS-5.
      busy: this.busy === true && editing && !answer,
      saved: !answer && !this._dirty && editing ? this.savedText() : '',
      // The reason line, not readonly: the template's context key readonly would read the getter's name (template-context).
      readonlyLine: this.isReadOnly ? (text(this.readonlyReason) || this.sfWord('readonly-reason')) : '',
      words: {
        send: word('send'),
        requiredNote: word('required-note'),
        submit: word('submit'),
        cancel: word('cancel'),
        edit: word('edit'),
        unsaved: word('unsaved'),
        // The summary counts every error it lists, a hidden field's too (FO3-1).
        errorsTitle: word('errors-title', {count: errors.length + hiddenErrors.length}),
      },
      rootClass: this.getRootClass(),
    });
  }

  // «Сохранено в 14:35» (FS-3): the time of the last save in the page's
  // language, the hours and minutes of the reader's clock; '' without one.
  savedText() {
    const at = this.savedAt ? new Date(this.savedAt) : null;
    if (!at || Number.isNaN(at.getTime())) return '';
    let time;
    try {
      time = new Intl.DateTimeFormat(pageLocale(this), {hour: '2-digit', minute: '2-digit'}).format(at);
    } catch {
      time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    }
    return this.sfWord('saved-at', {vars: {time}});
  }

  // apply answer: the state, the line under the fields and its glyph (the
  // confirm surface's: schedule, check_circle, timer_off).
  answerContext() {
    const state = this.answerState;
    if (state !== 'pending') this._pressed = null;
    const line = {
      pending: this._pressed === false ? 'answer-cancelling' : 'answer-sending',
      accepted: 'answer-sent',
      expired: 'answer-expired',
    }[state];
    return {
      state,
      open: state === 'open',
      pending: state === 'pending',
      pressed: state === 'pending' ? this._pressed : null,
      text: line ? this.sfWord(line) : '',
      icon: line ? CONFIRM_ICON[state] : '',
    };
  }

  // The value in the read view; an empty one says the quiet word of
  // sf-list-description (C33: «Не указан», en «Not set»; one word in both
  // parts, each language file's empty-value equal to sf-list-description's
  // empty-text -- Larena LF-12, 2026-11-18). It drew nothing before, and the
  // label stood over a blank.
  viewControl(field, value, host) {
    const control = renderViewField(field, value, host, this.size === '1/2' ? {size: '1/2'} : {});
    const blank = value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
    if (control === nothing || ((control === null || control === undefined) && blank)) {
      return html`<span class="sf-field-view sf-form-empty">${this.sfWord('empty-value')}</span>`;
    }
    return control;
  }

  // A yes/no in a form saved by a button is a checkbox (C165 (4)): a switch
  // acts at once, and sf-switch warns when it stands in such a form. The
  // field's template says how a yes/no is drawn (C303 (4)); its default, the
  // switch, is the instant form's, so a form that saves by a button (submit or
  // answer) draws the switch template as the checkbox. «Да / Нет» buttons stay
  // buttons. Group build 13, DEV return FF-R1.
  buttonSaved(field, editing) {
    if (!editing || this.isInstant) return field;
    const drawn = fieldTemplate(field);
    return drawn.type === 'boolean' && drawn.template === 'switch' ? {...field, template: 'checkbox'} : field;
  }

  fieldContext(given, {editing, id}) {
    const field = this.buttonSaved(given, editing);
    const value = this._values[field.key];
    const host = this.hostOf(field);
    // A short choice is a ready group of radios or checks (C165 (1)).
    const size = this.size === '1/2' ? '1/2' : '1';
    let control;
    if (this.hostDraws(field)) {
      control = this.fieldHost.renderField(field, value, host, {editing: editing && field.readonly !== true, size}) ?? null;
    } else if (editing) {
      control = isListChoice(field) ? renderChoiceList(field, value, host) : renderEditField(field, value, host, this.renderOptions());
      // A control the renderers cannot build here (a picker nobody pages)
      // shows the value it holds, read-only, as the renderers' own fallback.
      if (control === null || control === undefined) control = renderViewField(field, value, host, size === '1/2' ? {size} : {});
    } else {
      control = this.viewControl(field, value, host);
    }
    // A yes/no drawn as a checkbox carries its label beside the box (C165
    // (4)): no label row over it. The field's template says which it is
    // (C303 (4)); the form no longer picks it from required and apply.
    const drawn = fieldTemplate(field);
    const checkbox = editing && drawn.type === 'boolean' && drawn.template === 'checkbox' && field.readonly !== true;
    const error = editing ? (this._errors.get(field.key) || '') : '';
    const element = this.controlOf(field.key);
    const speaks = speaksError(element);
    return {
      key: field.key,
      id: `${id}--field-${field.key}`,
      label: field.label,
      labelRow: !checkbox,
      required: editing && field.required === true && field.readonly !== true && !answeredByValue(field),
      help: text(field.help),
      helpLabel: this.sfWord('help-label', {vars: {label: field.label}}),
      // The hint gives its place to the error (C153 (3)).
      hint: editing && !error ? text(field.hint) : '',
      hintId: `${id}--hint-${field.key}`,
      // The form draws the error line only where the control does not.
      error: error && !speaks ? error : '',
      errorId: `${id}--error-${field.key}`,
      width: field.width,
      control,
      origin: this.originContext(field, value, host, editing),
      focus: () => this.focusField(field.key),
    };
  }

  // The line under a field that says where its value comes from (FS-1,
  // C422): only an own value -- «Своё для simai.ru · у всех сайтов: Москва»
  // and «Вернуть общее» while editing -- and a field closed above, with its
  // reason. An inherited value says the host's words when it gives them («Как
  // у всех сайтов»), nothing by default. None in a read-only form (FS-5: the
  // reason line says why for the whole form).
  originContext(field, value, host, editing) {
    const origin = readOrigin(field);
    if (!origin || this.isReadOnly || this.isAnswer) return null;
    const words = isObject(this.origin) ? this.origin : {};
    const level = originLevel(field, value);
    if (level === 'locked') {
      return {level, lead: origin.reason || text(words.locked) || this.sfWord('origin-locked'), upper: null, reset: null};
    }
    if (level === 'own') {
      let upper = null;
      if (origin.hasValue) {
        const shown = originValueText(field, origin.value, host);
        upper = {
          above: origin.above || text(words.above) || this.sfWord('origin-above'),
          value: shown === null || shown === undefined || shown === nothing || shown === ''
            ? this.sfWord('empty-value') : shown,
        };
      }
      const reset = editing && origin.hasValue && field.readonly !== true ? {
        text: this.sfWord('origin-reset'),
        press: () => this.inheritField(field.key),
      } : null;
      return {level, lead: origin.own || text(words.own) || this.sfWord('origin-own'), upper, reset};
    }
    if (level === 'inherited') {
      const quiet = origin.inherited || text(words.inherited);
      return quiet ? {level, lead: quiet, upper: null, reset: null} : null;
    }
    return null;
  }

  template() {
    return renderFormTemplate(this.templateContext());
  }
}

SfForm.define('sf-form');

export {SfForm};
