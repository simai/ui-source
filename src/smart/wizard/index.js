// sf-wizard: the universal step-by-step wizard (owner decision 2026-11-06,
// ui-control control/decisions/2026-11-06-sf-wizard.md). The frame holds the
// progress, the step's title and «why», the step's body and one footer; each
// step is a child sf-wizard-step whose children are its body:
//
//   <sf-wizard heading="Настройка сервера">
//     <sf-wizard-step name="address" label="Адрес панели" type="form" …>
//       <form>…Framework fields…</form>
//     </sf-wizard-step>
//     …
//   </sf-wizard>
//
// The steps are live nodes placed in the frame (data-sf-live) and never
// copied: a server's form, its errors and its listeners stay what they are.
// The wizard keeps nothing the host must know: the states are the steps'
// attributes, the answers its value, and every move and press an event.
//
// Places: inline, modal (an sf-modal the wizard composes), drawer (an
// sf-drawer it composes, owner decision C179 (3)) and pages (the server's
// page per step: the footer's submit buttons post the step's form with their
// word, sf-button 1.5.0 form/name/value).
//
// The draft (C179 (6)): the wizard keeps its place, the steps' states and
// the answers itself, after every move and a moment after every edit, under
// remember -- else the element's id -- in SF.Preferences (the browser's copy
// is localStorage sf-pref:sf-wizard/<key>; a product that keeps preferences
// for its user, SF.Preferences, gets it too). Closing a window is «continue
// later»: no question, the draft stays, and close says where it stopped.
import SfBaseElement from '../../core/js/smart-base';
import {applied, refused, elementFromManifest} from '../../core/js/element-manifest';
import {renderWizardTemplate} from './js/templates/default';
import {NAMED, fieldName, fieldsFor} from './js/fields.js';
import BundledPreferences from '../../core/js/preferences.js';
import {breakpointMedia} from '../../core/js/breakpoints.js';
import manifest from './component.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
import './scss/index.scss';

export const TYPES = ['info', 'form', 'action', 'review', 'result'];
export const STATES = ['done', 'skipped', 'running', 'error'];
// The progress draws a row up to this many steps, the count above (owner);
// auto also draws the count where the row does not fit (C101 (4), fitProgress).
export const ROW_LIMIT = 7;
// Rounding slack only: the row's steps do not shrink, so a row wider than its
// place by half a pixel already cuts its last label (measured at the switch
// point: 717.53 in 717 cut «Готово» by 0.53 px).
const FIT_SLACK = 0.05;
// sf-steps' word for each state of a step.
export const STAGES = {done: 'completed', skipped: 'skipped', running: 'running', error: 'error', '': 'default'};
// The place kept for remember: SF.Preferences under sf-wizard/<key> (the
// browser's copy is localStorage sf-pref:sf-wizard/<key>; a host that keeps
// preferences for its user gets it too).
const STORE = 'sf-wizard/';
// The draft is kept this long after the last edit (C179 (6)).
const DRAFT_DELAY = 400;
// The draft's own version: 2 keeps an answer under the name its field submits
// under, 1 (sf-wizard 1.5.5 and earlier) kept it under the name attribute.
const DRAFT_VERSION = 2;
const preferences = () => globalThis.SF?.Preferences || BundledPreferences;

// One wizard id per instance, the same on every render (a first-paint
// snapshot stays stable).
let sequence = 0;

const text = (value) => (value === undefined || value === null ? '' : String(value).trim());

/** A step element read as data. */
export function readStep(element, index) {
  const attr = (name) => text(element.getAttribute(name));
  const type = attr('type');
  const state = attr('state');
  return {
    element,
    index,
    name: attr('name') || `step-${index + 1}`,
    label: attr('label') || attr('heading') || `${index + 1}`,
    heading: attr('heading') || attr('label'),
    // The step's «why»: its description attribute.
    why: attr('description'),
    type: TYPES.includes(type) ? type : 'info',
    state: STATES.includes(state) ? state : '',
    optional: element.hasAttribute('optional') && element.getAttribute('optional') !== 'false',
    href: attr('href'),
    actionText: attr('action-text'),
    message: attr('message'),
  };
}

/** The step shown: the one current names, else the first not done or skipped, else the first. */
export function currentIndex(steps, current) {
  if (!steps.length) return -1;
  const named = steps.findIndex((step) => step.name === current);
  if (named >= 0) return named;
  const open = steps.findIndex((step) => step.state !== 'done' && step.state !== 'skipped');
  return open >= 0 ? open : 0;
}

/** Whether a press in the progress may open step `index` under the rule. */
export function reachable(steps, index, at, rule = 'linear') {
  if (index === at || index < 0 || index >= steps.length) return index === at;
  if (rule === 'free') return true;
  const passed = (step) => step.state === 'done' || step.state === 'skipped' || step.state === 'error';
  if (rule === 'visited') return passed(steps[index]) || index < at;
  // linear: any step up to the first one not done or skipped.
  const first = steps.findIndex((step) => step.state !== 'done' && step.state !== 'skipped');
  return index <= Math.max(first < 0 ? steps.length - 1 : first, at);
}

/** What the primary button does on a step, and its word. */
export function primaryOf(step, last) {
  if (!step) return {action: 'next', word: 'next'};
  if (step.type === 'action') {
    if (step.state === 'error') return {action: 'retry', word: 'retry'};
    if (step.state !== 'done') return {action: 'run', word: 'run', text: step.actionText};
  }
  if (step.type === 'review' && step.state !== 'done') return {action: 'apply', word: 'apply', text: step.actionText};
  if (step.type === 'result' || last) return {action: 'done', word: 'done', text: step.type === 'action' ? '' : step.actionText};
  return {action: 'next', word: 'next', text: step.type === 'action' ? '' : step.actionText};
}

// A node inside a [hidden] element that stands within root (root's own
// hidden, a closed step, does not count).
// A Framework field that draws its own errors (C153 (3), the ShownValidity
// mixin of smart/helpers/form-field.js): it has the shown-message reader.
function showsOwnErrors(field) {
  return typeof field?.sfShownMessage === 'function';
}

// The message the wizard writes on a field that does not draw its own errors.
function fieldMessage(control, word) {
  const validity = control?.validity;
  if (!validity || validity.valid) return '';
  if (validity.valueMissing) return word('required');
  if (validity.customError) return control.validationMessage || word('invalid');
  return word('invalid');
}

// A plain control (no Framework field around it) shows the browser's own
// bubble; the wizard gives that bubble the Framework's words through the
// control's custom validity (C153 (3), study WZ-6) and marks what it set, so
// the next check and the person's edit take it off again. A custom error the
// page set itself is never touched.
const OWN_WORDS = 'data-sf-wizard-words';

function sayInWords(control, message) {
  if (!message || typeof control?.setCustomValidity !== 'function') return;
  if (control.validity?.customError && !control.hasAttribute(OWN_WORDS)) return;
  control.setCustomValidity(message);
  control.setAttribute(OWN_WORDS, '');
}

function dropWords(control) {
  if (!control?.hasAttribute?.(OWN_WORDS)) return;
  control.removeAttribute(OWN_WORDS);
  control.setCustomValidity?.('');
}

function hiddenWithin(node, root) {
  const hidden = node.parentElement?.closest('[hidden]');
  return Boolean(hidden && hidden !== root && root.contains(hidden));
}

/** The named answers of a step, as its forms would post them: FormData of
 * each form (Framework fields are form-associated, a native control is
 * itself), then the named controls outside a form, under the same names
 * (js/fields.js). A name given twice is a list; a file is its name. */
export function answersOf(root) {
  if (!root) return {};
  const values = {};
  const add = (name, value) => {
    if (!name) return;
    const answer = typeof File !== 'undefined' && value instanceof File ? value.name : value;
    if (Object.hasOwn(values, name)) values[name] = [].concat(values[name], answer);
    else values[name] = answer;
  };
  const forms = root.localName === 'form' ? [root] : [...root.querySelectorAll('form')];
  for (const form of forms) {
    for (const [name, value] of new FormData(form)) add(name, value);
  }
  // Named controls outside any form of the step.
  for (const control of root.querySelectorAll(NAMED)) {
    if (control.closest('form') || control.disabled || hiddenWithin(control, root)) continue;
    const native = ['input', 'select', 'textarea'].includes(control.localName);
    if (!native && !control.constructor?.formAssociated) continue;
    // A native control drawn inside a Framework field is the field's, not an answer.
    if (native && control.parentElement?.closest(NAMED)?.constructor?.formAssociated) continue;
    const type = (control.type || '').toLowerCase();
    if (['submit', 'button', 'reset', 'image'].includes(type)) continue;
    if (type === 'file') { for (const file of control.files ?? []) add(fieldName(control), file); continue; }
    if ((type === 'checkbox' || type === 'radio') && !control.checked) continue;
    if (control.localName === 'select' && control.multiple) {
      for (const option of control.selectedOptions) add(fieldName(control), option.value);
      continue;
    }
    if (!native && (control.checked === false)) continue;
    add(fieldName(control), control.value ?? '');
  }
  return values;
}

const WizardElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  actions: {
    open() { return this.openWindow(); },
    close() { return this.closeWindow('api'); },
    'go-to-step'(args = {}) {
      const name = typeof args === 'string' ? args : args?.name;
      const steps = this.steps;
      const index = steps.findIndex((step) => step.name === text(name));
      if (index < 0) return refused('missing');
      if (index === this.index) return refused('current');
      this.show(index, {person: false});
      return applied();
    },
    next() { return this.primary(); },
  },
});

class SfWizard extends WizardElement {
  constructor() {
    super();
    this._steps = [];
    this._id = `sf-wizard-${++sequence}`;
    this._listOpen = false;
    this._dirty = false;
    this._savedAt = 0;
    this._draftTimer = 0;
    this._announce = '';
    this._marked = new Set();
    this._restored = false;
    this._onSubmit = (event) => this.onNativeSubmit(event);
    this._onInvalid = (event) => this.onNativeInvalid(event);
    this._onInput = (event) => this.onInput(event);
    this._onClick = (event) => this.onBodyClick(event);
    this._onTrigger = (event) => this.onTrigger(event);
    this._onModal = (event) => this.onModalClose(event);
    this._onPhone = () => this.requestComponentUpdate('phone');
    this._onStepsDrawn = (event) => {
      if (event.target?.classList?.contains('sf-wizard-steps')) this.fitProgress();
    };
  }

  // ------------------------------------------------------------ the steps

  // The steps: the sf-wizard-step elements of this wizard, wherever they
  // stand -- direct children, inside the printed picture (first paint), or in
  // the frame's body once placed (also when a window carried the frame into
  // its portal).
  captureSlotTemplates() {
    const first = !this._slotTemplatesCaptured;
    super.captureSlotTemplates();
    if (first) this.collectSteps();
    if (first && typeof MutationObserver === 'function') {
      this._stepObserver = new MutationObserver(() => {
        if (this.collectSteps()) this.requestComponentUpdate('steps');
      });
    }
    this._stepObserver?.observe(this, {childList: true});
  }

  collectSteps() {
    const own = (element) => element.closest('sf-wizard') === this || element.sfWizard === this;
    const found = Array.from(this.querySelectorAll('sf-wizard-step')).filter(own);
    const fresh = found.filter((step) => !this._steps.includes(step));
    if (!fresh.length) return false;
    // Page order: the printed or written order of the host's own steps.
    this._steps = [...this._steps, ...fresh];
    for (const step of fresh) step.sfWizard = this;
    return true;
  }

  get stepElements() {
    return this._steps;
  }

  get steps() {
    return this._steps.map((element, index) => readStep(element, index));
  }

  get index() {
    return currentIndex(this.steps, this.current);
  }

  get place() {
    const value = this.getAttribute('place');
    return ['inline', 'modal', 'drawer', 'pages'].includes(value) ? value : 'inline';
  }

  // A window place: an sf-modal or an sf-drawer the wizard composes.
  get inWindow() {
    return this.place === 'modal' || this.place === 'drawer';
  }

  // A phone (below sm, the step the windows' sheets read, C159 (2)): the
  // window takes the whole screen and the footer stays at its bottom
  // (C179 (4)).
  get onPhone() {
    return Boolean(this._phoneQuery?.matches);
  }

  // The value open (places modal and drawer); the action open() is the method of that name.
  get isOpen() {
    return this.hasAttribute('open') && this.getAttribute('open') !== 'false';
  }

  get isPages() {
    return this.place === 'pages';
  }

  // A step told its wizard it changed (sf-wizard-step).
  stepChanged() {
    this.requestComponentUpdate('step');
  }

  // The one value of every answer, by step and field (owner).
  get value() {
    const value = {};
    for (const step of this.steps) {
      const answers = answersOf(step.element);
      if (Object.keys(answers).length) value[step.name] = answers;
    }
    return value;
  }

  set value(_value) {
    // Read-only: the wizard collects it from the steps' fields.
  }

  get stepStates() {
    return this.steps.map((step) => ({name: step.name, state: step.state}));
  }

  get currentStep() {
    return this.steps[this.index] ?? null;
  }

  get busy() {
    return this.currentStep?.state === 'running';
  }

  // The form of a step: its first form, or the form its controls belong to.
  formOf(step) {
    const element = step?.element;
    if (!element) return null;
    const form = element.querySelector('form') ?? element.closest('form');
    if (form && !form.id) form.id = `${this._id}-form-${step.index + 1}`;
    return form;
  }

  // ------------------------------------------------------------ lifecycle

  onConnected() {
    super.onConnected?.();
    this.listen(this);
    this.bindTriggers();
    this._phoneQuery = breakpointMedia('sm', {below: true});
    this._phoneQuery?.addEventListener?.('change', this._onPhone);
    this.restore();
    if (this.isPages && this.focusTitle) this.whenDrawn(() => this.focusStepTitle(), {first: true});
  }

  onDisconnected() {
    super.onDisconnected?.();
    this.listen(null);
    this._stepObserver?.disconnect();
    this.unbindTriggers();
    this._phoneQuery?.removeEventListener?.('change', this._onPhone);
    this._phoneQuery = null;
    this.unobserveFit();
    if (this._draftTimer) { clearTimeout(this._draftTimer); this._draftTimer = 0; this.keep(); }
  }

  // The steps' events reach the wizard where the frame stands: in the host,
  // or in a window's portal at the end of the body (place modal).
  listen(target) {
    const pairs = [['submit', this._onSubmit, true], ['invalid', this._onInvalid, true], ['input', this._onInput, false], ['change', this._onInput, false], ['click', this._onClick, false]];
    if (this._listening) for (const [type, handler, capture] of pairs) this._listening.removeEventListener(type, handler, capture);
    this._listening = target;
    if (target) for (const [type, handler, capture] of pairs) target.addEventListener(type, handler, capture);
  }

  // The frame: in the host, or in the window's portal.
  get frameRoot() {
    return this.querySelector(`.sf-wizard[data-sf-wizard="${this._id}"]`)
      ?? this.ownerDocument.querySelector(`.sf-wizard[data-sf-wizard="${this._id}"]`);
  }

  find(selector) {
    return this.frameRoot?.querySelector(selector) ?? null;
  }

  // The steps stand in the frame's body; while the first paint's picture is
  // replaced, they must not take a printed picture meant for the frame's own
  // controls (smart-base handOverStaticMarkup): they keep their own.
  handOverStaticMarkup(printed) {
    const marked = this._steps.filter((step) => !step.hasAttribute('data-sf-static'));
    marked.forEach((step) => step.setAttribute('data-sf-static', ''));
    try {
      super.handOverStaticMarkup(printed);
    } finally {
      marked.forEach((step) => step.removeAttribute('data-sf-static'));
    }
  }

  // Runs after the element's next drawing (and its controls' own).
  whenDrawn(callback, {first = false} = {}) {
    const run = () => {
      const settle = () => callback();
      if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(settle);
      else Promise.resolve().then(settle);
    };
    if (first && this._hasRendered) { run(); return; }
    const done = (event) => {
      if (event.target !== this) return;
      this.removeEventListener('sf-after-render', done);
      run();
    };
    this.addEventListener('sf-after-render', done);
  }

  // ------------------------------------------------------------ remember

  // The draft's key (C179 (6)): remember, else the element's id; none, the
  // draft lives as long as the page (the steps keep their fields).
  get storeKey() {
    const key = text(this.remember) || text(this.id);
    return key && !this.isPages ? `${STORE}${key}` : '';
  }

  keep() {
    if (this._draftTimer) { clearTimeout(this._draftTimer); this._draftTimer = 0; }
    const key = this.storeKey;
    if (!key) return;
    preferences()?.write(key, {v: DRAFT_VERSION, current: this.currentStep?.name ?? '', steps: this.stepStates, value: this.value});
    const minute = (at) => Math.floor(at / 60000);
    const shown = this._savedAt;
    this._savedAt = Date.now();
    if (!shown || minute(shown) !== minute(this._savedAt)) this.requestComponentUpdate('draft');
  }

  // A moment after an edit the draft is kept (one write per pause).
  keepSoon() {
    if (!this.storeKey) return;
    if (this._draftTimer) clearTimeout(this._draftTimer);
    this._draftTimer = setTimeout(() => { this._draftTimer = 0; this.keep(); }, DRAFT_DELAY);
  }

  // «Черновик сохранён в 12:04» in the page's language, once kept.
  get savedLine() {
    if (!this._savedAt || !this.storeKey) return '';
    let time = '';
    try {
      time = new Intl.DateTimeFormat(this.closest('[lang]')?.getAttribute('lang') || undefined, {hour: '2-digit', minute: '2-digit'}).format(this._savedAt);
    } catch { time = ''; }
    return this.sfWord('saved', {vars: {time}});
  }

  forget() {
    const key = this.storeKey;
    if (!key) return;
    preferences()?.remove(key);
  }

  // The place, the states and the answers kept last time (remember).
  restore() {
    if (this._restored) return;
    this._restored = true;
    const key = this.storeKey;
    if (!key) return;
    const kept = preferences()?.read(key);
    if (!kept || typeof kept !== 'object') return;
    const steps = this.steps;
    for (const {name, state} of Array.isArray(kept.steps) ? kept.steps : []) {
      const step = steps.find((one) => one.name === name);
      if (step && STATES.includes(state) && state !== 'running' && !step.state) step.element.setAttribute('state', state);
    }
    for (const [name, answers] of Object.entries(kept.value && typeof kept.value === 'object' ? kept.value : {})) {
      const step = steps.find((one) => one.name === name);
      if (step) this.fill(step.element, answers, !(kept.v >= DRAFT_VERSION));
    }
    if (kept.current && steps.some((step) => step.name === kept.current)) this.current = kept.current;
  }

  // Answers written back into the step's fields, found by the name they submit
  // under (js/fields.js); a Framework field takes its through its own value, so
  // it draws it.
  fill(root, answers, old = false) {
    for (const [name, value] of Object.entries(answers || {})) {
      for (const control of fieldsFor(root, name, old)) {
        const field = control.localName.includes('-') ? control : control.closest(NAMED);
        const target = field ?? control;
        if (target.type === 'checkbox' || target.type === 'radio') {
          target.checked = [].concat(value).map(String).includes(String(target.value));
        } else if (!Array.isArray(value)) {
          if ('value' in target) target.value = value;
          else target.setAttribute('value', value);
        }
      }
    }
  }

  // ------------------------------------------------------------ moves

  show(index, {person = true, mark = null} = {}) {
    const steps = this.steps;
    const from = this.index;
    if (index < 0 || index >= steps.length) return;
    if (mark && steps[from] && steps[from].state !== mark) steps[from].element.setAttribute('state', mark);
    const previous = steps[from]?.name ?? '';
    this.current = steps[index].name;
    this._dirty = false;
    this.sfHostState('data-dirty', false);
    this._listOpen = false;
    this._announce = this.sfWord('moved', {vars: {n: index + 1, count: steps.length, step: steps[index].label}});
    this.requestComponentUpdate('move');
    if (person) this.sfEmit('change', {previous, current: steps[index].name, value: this.value});
    this.keep();
    this.whenDrawn(() => this.focusStepTitle());
  }

  focusStepTitle() {
    this.find(`#${this._id}-title`)?.focus({preventScroll: false});
  }

  // A press in the progress (sf-steps or the list) or on data-wizard-step.
  goTo(index) {
    const steps = this.steps;
    const at = this.index;
    if (index === at || this.busy) return false;
    if (!reachable(steps, index, at, this.navigation)) return false;
    if (this.isPages) {
      const step = steps[index];
      if (step.href) this.follow(step.name, step.href);
      return Boolean(step.href);
    }
    this.show(index);
    return true;
  }

  back() {
    if (this.busy) return refused('busy');
    const at = this.index;
    if (at <= 0) return refused('first');
    if (this.isPages) {
      const step = this.steps[at - 1];
      if (step.href) this.follow(step.name, step.href);
      return applied();
    }
    this.show(at - 1);
    return applied();
  }

  // place pages: a link, as a request first.
  follow(name, href, event = null) {
    const allowed = this.sfEmit('navigate', {id: name, href}, {cancelable: true});
    if (!allowed) { event?.preventDefault(); return; }
    if (!event) globalThis.location?.assign(href);
  }

  // ------------------------------------------------------------ validation

  // The browser's own validation over the step's controls (required, type,
  // pattern, a form-associated element's validity). Each invalid Framework
  // field gets invalid and the message; the first takes focus.
  validate(step) {
    const root = step?.element;
    if (!root) return true;
    const controls = Array.from(root.querySelectorAll('input, select, textarea, *')).filter((node) => {
      if (typeof node.checkValidity !== 'function' || node.disabled) return false;
      if (hiddenWithin(node, root)) return false;
      if (['input', 'select', 'textarea'].includes(node.localName)) return node.willValidate !== false;
      return node.constructor?.formAssociated === true && node.willValidate;
    });
    // The words the last check gave plain controls go first: the browser
    // checks the value as it is now.
    controls.forEach(dropWords);
    // checkValidity fires the native invalid events this wizard listens to:
    // the wizard's own check speaks once, below.
    this._validating = true;
    let invalid;
    try { invalid = controls.filter((control) => !control.checkValidity()); } finally { this._validating = false; }
    if (!invalid.length) return true;
    invalid.forEach((control) => this.markInvalid(control));
    const first = invalid[0];
    first.focus?.({preventScroll: false});
    if (!this.fieldOf(first)) first.reportValidity?.();
    this.sfEmit('invalid', {step: step.name, fields: invalid.map((control) => fieldName(control) || control.name || '').filter(Boolean)});
    return false;
  }

  // The Framework field around a control: an element whose manifest has the
  // setting invalid (sf-input, sf-input-textarea, sf-dropdown …).
  fieldOf(control) {
    for (let node = control; node && node !== this; node = node.parentElement) {
      if (node.localName?.includes('-') && node.constructor?.manifest?.settings?.invalid) return node;
    }
    return null;
  }

  markInvalid(control) {
    const field = this.fieldOf(control);
    // A field that shows its own errors (owner decision C153 (3): sf-input
    // and its family) says them in the Framework's words on its own invalid
    // event, which the check above fired; it is not marked from outside, so
    // the browser's words never stand in its message (study WZ-6).
    if (field && showsOwnErrors(field)) {
      this._marked.add(field);
      return;
    }
    if (field) {
      if (!field.hasAttribute('invalid')) {
        field.setAttribute('invalid', '');
        field.setAttribute('data-sf-wizard-invalid', '');
        // The Framework's words in the page's language (C153 (3)): an empty
        // required field says «required», the page's own custom error stays
        // as written, any other failure says «invalid» -- never the
        // browser's validationMessage.
        const message = fieldMessage(control, (key) => this.sfWord(key));
        if (!field.getAttribute('error-message') && message) {
          field.setAttribute('error-message', message);
          field.setAttribute('data-sf-wizard-message', '');
        }
      }
      this._marked.add(field);
    } else {
      // A plain control: the browser's bubble, in the Framework's words.
      sayInWords(control, fieldMessage(control, (key) => this.sfWord(key)));
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('data-sf-wizard-invalid', '');
      this._marked.add(control);
    }
  }

  // What the wizard set goes when the person edits the field.
  unmark(target) {
    for (const node of Array.from(this._marked)) {
      if (!(node === target || node.contains?.(target))) continue;
      this._marked.delete(node);
      if (!node.hasAttribute('data-sf-wizard-invalid')) continue;
      node.removeAttribute('data-sf-wizard-invalid');
      if (node.localName.includes('-')) {
        node.removeAttribute('invalid');
        if (node.hasAttribute('data-sf-wizard-message')) {
          node.removeAttribute('error-message');
          node.removeAttribute('data-sf-wizard-message');
        }
      } else {
        node.removeAttribute('aria-invalid');
        dropWords(node);
      }
    }
  }

  onNativeInvalid(event) {
    // place pages: the browser validates the post; the Framework field shows
    // the message instead of the browser's bubble, and the first takes focus.
    const control = event.target;
    if (!this.currentStep?.element?.contains(control)) return;
    if (this.fieldOf(control)) event.preventDefault();
    if (this._validating) return;
    this.markInvalid(control);
    if (!this._invalidSent) {
      this._invalidSent = true;
      queueMicrotask(() => {
        this._invalidSent = false;
        const first = Array.from(this._marked)[0];
        (first?.localName?.includes('-') ? first.querySelector('input, select, textarea, button') : first)?.focus?.();
        this.sfEmit('invalid', {step: this.currentStep?.name ?? '', fields: Array.from(this._marked).map(fieldName).filter(Boolean)});
      });
    }
  }

  onInput(event) {
    const step = this.currentStep;
    if (!step?.element?.contains(event.target)) return;
    this.unmark(event.target);
    if (!this._dirty) {
      this._dirty = true;
      this.sfHostState('data-dirty', true);
    }
    this.keepSoon();
  }

  // ------------------------------------------------------------ presses

  // The primary button: validation, the request, then the move (inline,
  // modal) or the post (pages, the browser's own submit of the button).
  primary(skip = false) {
    const steps = this.steps;
    const at = this.index;
    const step = steps[at];
    if (!step) return refused('missing');
    if (this.busy) return refused('busy');
    const last = at === steps.length - 1;
    const {action} = skip ? {action: 'skip'} : primaryOf(step, last);
    if (!skip && !this.validate(step)) return refused('invalid');
    const values = answersOf(step.element);
    if (!this.sfEmit('submit', {step: step.name, action, values, value: this.value}, {cancelable: true})) return refused('prevented');
    this._dirty = false;
    this.sfHostState('data-dirty', false);
    if (this.isPages) return this.post(step, action, last);
    // Inline and modal: an action step without a host that runs it is done.
    if (action === 'run' || action === 'retry' || action === 'apply') {
      step.element.setAttribute('state', 'done');
      if (step.type === 'action') { this.keep(); return applied(); }
    }
    if (action === 'done' || last) {
      if (step.state !== 'done') step.element.setAttribute('state', 'done');
      const value = this.value;
      this.forget();
      this._savedAt = 0;
      this.sfEmit('completed', {steps: this.stepStates, value});
      if (this.inWindow) this.finishWindow('close');
      return applied();
    }
    this.show(at + 1, {mark: skip ? 'skipped' : 'done'});
    return applied();
  }

  // place pages: the step's form posts with the button's word; a step
  // without a form moves by the next step's address.
  post(step, action, last) {
    const form = this.formOf(step);
    if (form) {
      const button = this.find(action === 'skip' ? '.sf-wizard-skip button' : '.sf-wizard-primary button');
      const keep = form.noValidate;
      if (action === 'skip') form.noValidate = true;
      if (step.type === 'action' && action !== 'skip') this.markRunning(step);
      this._posting = true;
      try {
        if (button && typeof form.requestSubmit === 'function') form.requestSubmit(button.form === form ? button : undefined);
        else form.submit();
      } finally {
        this._posting = false;
        form.noValidate = keep;
      }
      return applied();
    }
    const next = this.steps[step.index + 1];
    const href = action === 'done' || last ? this.doneHref : next?.href;
    if (href) this.follow(next && !last ? next.name : step.name, href);
    return applied();
  }

  // The step shows running once the browser has read the form: the entry
  // list is built after the submit event, and a redraw in between (the
  // microtasks of a person's press run before it) would disable the
  // submitter and drop its word from the post.
  markRunning(step) {
    setTimeout(() => step.element.setAttribute('state', 'running'));
  }

  // A native submit inside the steps: in place pages the footer's own button
  // (or Enter in a field) posts it, so the request goes first and the step
  // shows running; elsewhere it is the primary press.
  onNativeSubmit(event) {
    if (this._posting) return;
    const step = this.currentStep;
    if (!step?.element?.contains(event.target) && this.formOf(step) !== event.target) return;
    if (this.isPages) {
      const word = event.submitter?.value || primaryOf(step, this.index === this.steps.length - 1).action;
      const values = answersOf(step.element);
      if (!this.sfEmit('submit', {step: step.name, action: word, values, value: this.value}, {cancelable: true})) {
        event.preventDefault();
        return;
      }
      this._dirty = false;
      if (step.type === 'action' && word !== 'skip') this.markRunning(step);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.primary();
  }

  // Footer presses in place pages are native (submit buttons and links);
  // their request is sent by onNativeSubmit or here.
  onFooter(event, which) {
    if (this.isPages) {
      const steps = this.steps;
      const step = this.currentStep;
      if (which === 'back') {
        const previous = steps[this.index - 1];
        if (previous?.href) this.follow(previous.name, previous.href, event);
        return;
      }
      if (which === 'skip' || which === 'primary') {
        if (this.busy) { event.preventDefault(); return; }
        const form = this.formOf(step);
        if (!form) {
          const last = this.index === steps.length - 1;
          const next = steps[this.index + 1];
          const href = which === 'primary' && (last || primaryOf(step, last).action === 'done') ? this.doneHref : next?.href;
          if (!this.sfEmit('submit', {step: step.name, action: which === 'skip' ? 'skip' : primaryOf(step, last).action, values: {}, value: this.value}, {cancelable: true})) { event.preventDefault(); return; }
          if (href) this.follow(next && !last ? next.name : step.name, href, event);
          return;
        }
        // The browser checks the post: the words the last check gave plain
        // controls go first, it sees the value as it is now.
        step.element?.querySelectorAll(`[${OWN_WORDS}]`).forEach(dropWords);
        if (which === 'skip') {
          // Skip posts without validation: the browser reads novalidate on
          // the form when the press's default action runs, after this.
          form.noValidate = true;
          setTimeout(() => { form.noValidate = false; });
        }
      }
      return;
    }
    if (which === 'back') this.back();
    else if (which === 'skip') this.primary(true);
    else this.primary();
  }

  // «Изменить» in a review: any element with data-wizard-step="<name>".
  onBodyClick(event) {
    const link = event.target?.closest?.('[data-wizard-step]');
    if (!link || !this.frameRoot?.contains(link)) return;
    const index = this.steps.findIndex((step) => step.name === link.getAttribute('data-wizard-step'));
    if (index < 0) return;
    if (this.isPages && link.getAttribute('href')) return;
    event.preventDefault();
    this.goTo(index);
  }

  onProgress(event) {
    const index = Number(event.detail?.current);
    if (!Number.isInteger(index)) return;
    if (!this.goTo(index)) {
      // sf-steps moved its own mark: put it back on the step shown.
      event.target?.setAttribute?.('current', String(this.index));
    }
  }

  toggleList(force) {
    this._listOpen = force === undefined ? !this._listOpen : Boolean(force);
    this.requestComponentUpdate('list');
  }

  // ------------------------------------------------------------ leaving

  // «Продолжить позже», and every close of a window (C179 (6)): the draft
  // is kept, nothing is asked.
  continueLater(event) {
    this.leave('later', event);
  }

  leave(reason, event = null) {
    const detail = {reason, current: this.currentStep?.name ?? '', steps: this.stepStates, value: this.value};
    if (!this.sfEmit('close', detail, {cancelable: true})) {
      event?.preventDefault();
      return refused('prevented');
    }
    this.keep();
    if (this.inWindow) this.finishWindow(reason);
    else if (!event && this.laterHref && reason === 'later') globalThis.location?.assign(this.laterHref);
    this.requestComponentUpdate('leave');
    return applied();
  }

  // ------------------------------------------------------------ the window

  // The window the wizard composes: its sf-modal or sf-drawer.
  get modal() {
    return this.querySelector(':scope > :is(sf-modal.sf-wizard-modal, sf-drawer.sf-wizard-drawer)') ?? this._modal ?? null;
  }

  triggers() {
    const ids = text(this.for).split(/\s+/u).filter(Boolean);
    return ids.map((id) => this.ownerDocument.getElementById(id)).filter(Boolean);
  }

  bindTriggers() {
    if (!this.inWindow) return;
    for (const trigger of this.triggers()) {
      trigger.addEventListener('click', this._onTrigger);
      trigger.setAttribute('aria-haspopup', 'dialog');
    }
  }

  unbindTriggers() {
    for (const trigger of this.triggers()) trigger.removeEventListener('click', this._onTrigger);
  }

  onTrigger(event) {
    event.preventDefault();
    this.openWindow();
  }

  openWindow() {
    if (!this.inWindow) return refused('place');
    if (this.isOpen) return refused('open');
    if (!this.sfEmit('open', {}, {cancelable: true})) return refused('prevented');
    this.toggleAttribute('open', true);
    this.requestComponentUpdate('open');
    this.whenDrawn(() => this.whenDrawn(() => this.focusStepTitle()));
    return applied();
  }

  closeWindow(reason = 'api') {
    if (!this.inWindow || !this.isOpen) return refused('closed');
    return this.leave(reason);
  }

  finishWindow() {
    this._closing = true;
    this.toggleAttribute('open', false);
    this.modal?.close?.({reason: 'api'});
    this._closing = false;
    this.requestComponentUpdate('close');
  }

  // The window asks before it closes (its ×, Escape, the scrim): it is the
  // wizard's close, «continue later» (C179 (6)) -- the draft is kept and
  // nothing is asked, so the window's own question about changes (C159 (6))
  // does not come either.
  onModalClose(event) {
    if (event.target !== this.modal || this._closing) return;
    const reason = event.detail?.reason === 'escape' || event.detail?.reason === 'outside' ? event.detail.reason : 'close';
    event.preventDefault();
    this.leave(reason);
  }

  // ------------------------------------------------------------ drawing

  templateContext() {
    const steps = this.steps;
    const count = steps.length;
    const index = this.index;
    const step = steps[index] ?? null;
    const last = index === count - 1;
    const rule = this.navigation;
    const word = (key, vars) => this.sfWord(key, vars ? {vars} : {});
    // The steps' bodies: the current one shown, the others hidden.
    steps.forEach((one) => {
      one.element.hidden = one.index !== index;
      one.element.sfWizard = this;
    });
    // The drawn progress: auto resolves to a row up to ROW_LIMIT steps, the
    // count above; a row that does not fit draws the count too (fitProgress).
    const shape = this.progress === 'auto' || !this.progress ? (count > ROW_LIMIT ? 'count' : 'row') : this.progress;
    const primary = primaryOf(step, last);
    this.sfHostState('data-place', this.place);
    this.sfHostState('data-busy', this.busy);
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      id: this._id,
      place: this.place,
      size: this.size === '1/2' ? '1/2' : '1',
      heading: this.heading,
      // The region's (and the modal's) accessible name.
      name: this.heading || this.label,
      level: Math.min(Math.max(Number(this.level) || 2, 1), 6),
      shape,
      steps: steps.map((one) => ({
        ...one,
        current: one.index === index,
        reachable: reachable(steps, one.index, index, rule),
        stateWord: one.state ? word(`state-${one.state}`) : '',
      })),
      count,
      index,
      step,
      first: index <= 0,
      last,
      busy: this.busy,
      listOpen: this._listOpen,
      phone: this.onPhone,
      saved: this.savedLine,
      announce: this._announce,
      form: this.isPages ? this.formOf(step) : null,
      stepNodes: this._steps,
      backHref: steps[index - 1]?.href ?? '',
      nextHref: steps[index + 1]?.href ?? '',
      doneHref: this.doneHref,
      primary: {...primary, text: primary.text || word(primary.word)},
      offerLater: this.hasAttribute('later') || Boolean(this.laterHref),
      laterHref: this.laterHref,
      actionName: this.actionName || 'wizard-action',
      open: this.isOpen,
      words: {
        position: word('position', {n: index + 1, count}),
        back: word('back'),
        skip: word('skip'),
        later: word('later'),
        steps: word('steps'),
        allSteps: word('all-steps'),
        hideSteps: word('hide-steps'),
        progress: word('progress'),
        running: step?.message || this.runningText || word('running-text'),
      },
      rootClass: this.getRootClass(),
    });
  }

  template() {
    return renderWizardTemplate(this.templateContext());
  }

  afterRender(changedAttributes) {
    super.afterRender?.(changedAttributes);
    const modal = this.querySelector(':scope > :is(sf-modal.sf-wizard-modal, sf-drawer.sf-wizard-drawer)');
    if (modal && modal !== this._modal) {
      this._modal?.removeEventListener('sf-modal-close', this._onModal);
      this._modal?.removeEventListener('sf-drawer-close', this._onModal);
      this._modal = modal;
      modal.addEventListener(modal.localName === 'sf-drawer' ? 'sf-drawer-close' : 'sf-modal-close', this._onModal);
    }
    if (modal) {
      // The window follows the value open.
      const shown = Boolean(modal.openState);
      if (this.isOpen && !shown) modal.open?.();
      const frame = this.frameRoot;
      if (frame && frame !== this._listening) this.listen(frame);
    }
    this.revealInColumn();
    this.fitProgress();
  }

  // ------------------------------------------------------------ the row's fit

  /**
   * progress auto (owner decision C101 (4)): the row of steps while it fits
   * the wizard's own width, else the count line «Шаг N из M» over the bar.
   * The row is laid out at its one-line width for a moment (data-sf-measure
   * on the frame and on sf-steps' root, in the same task, never painted) and
   * compared with the room the head gives it; where it is wider the frame
   * is marked data-sf-progress-fit="count" and the sheet draws the count
   * line (the mark goes when the row fits). The row stays in the markup, out of view, so a wider wizard
   * measures it again. Measured after each drawing of the wizard and of its
   * sf-steps (before the first paint of the row: sf-steps' after-render), when
   * the fonts are in, and when the wizard's own width changes (a
   * ResizeObserver on the frame, the change applied in the next frame so the
   * observer never sees its own change).
   */
  fitProgress() {
    const frame = this.frameRoot;
    if (!frame || !this.isConnected) return;
    this.observeFit(frame);
    const auto = this.progress === 'auto' || !this.progress;
    if (!auto || !frame.classList.contains('sf-wizard--progress-row')) {
      frame.removeAttribute('data-sf-progress-fit');
      return;
    }
    const root = frame.querySelector('.sf-wizard-steps > .sf-steps');
    const list = root?.querySelector(':scope > .sf-steps-container');
    // sf-steps has not drawn yet: its after-render comes back here.
    if (!root || !list) return;
    frame.setAttribute('data-sf-measure', '');
    root.setAttribute('data-sf-measure', '');
    const room = root.getBoundingClientRect().width;
    const need = list.getBoundingClientRect().width;
    root.removeAttribute('data-sf-measure');
    frame.removeAttribute('data-sf-measure');
    this._fitWidth = frame.getBoundingClientRect().width;
    // Not laid out (a closed window, display none): nothing to decide.
    if (!room) return;
    // Only the count is marked: a row that fits is the frame as drawn, so a
    // printed first paint (snapshot) carries nothing measured.
    const fit = need > room + FIT_SLACK ? 'count' : 'row';
    if (fit === 'count') {
      if (frame.getAttribute('data-sf-progress-fit') !== fit) frame.setAttribute('data-sf-progress-fit', fit);
    } else {
      frame.removeAttribute('data-sf-progress-fit');
    }
  }

  observeFit(frame) {
    if (frame === this._fitFrame) return;
    this.unobserveFit();
    this._fitFrame = frame;
    frame.addEventListener('sf-after-render', this._onStepsDrawn);
    if (typeof ResizeObserver !== 'function') return;
    if (!this._fitObserver) {
      this._fitObserver = new ResizeObserver(() => {
        const seen = this._fitFrame?.getBoundingClientRect().width;
        if (!seen || Math.abs(seen - (this._fitWidth ?? 0)) < 0.5 || this._fitQueued) return;
        this._fitQueued = true;
        const settle = () => { this._fitQueued = false; this.fitProgress(); };
        if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(settle);
        else Promise.resolve().then(settle);
      });
      globalThis.document?.fonts?.ready?.then?.(() => this.fitProgress());
    }
    this._fitObserver.observe(frame);
  }

  unobserveFit() {
    this._fitObserver?.disconnect();
    this._fitFrame?.removeEventListener('sf-after-render', this._onStepsDrawn);
    this._fitFrame = null;
  }

  /**
   * Keeps the current step in view in the column's own scroller after a move
   * (block nearest): only the column scrolls, never the page, and a step
   * already in view does not move. Read after layout, once per step.
   */
  revealInColumn() {
    const scroller = this.find('.sf-wizard-column-scroll');
    if (!scroller) { this._revealed = undefined; return; }
    const key = `${this.index}:${scroller.clientHeight > 0}`;
    if (key === this._revealed) return;
    const settle = () => {
      const item = scroller.querySelector('[aria-current="step"]');
      if (!item || !scroller.isConnected || scroller.clientHeight === 0) return;
      this._revealed = `${this.index}:true`;
      const view = scroller.getBoundingClientRect();
      const box = item.getBoundingClientRect();
      if (box.top < view.top) scroller.scrollTop -= view.top - box.top;
      else if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom;
    };
    if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(settle);
    else settle();
  }
}

SfWizard.define('sf-wizard');

export {SfWizard};
