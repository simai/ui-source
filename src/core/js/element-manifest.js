// An element from its manifest (standard simai.smart-component 1.3.8 §3, §4,
// §4.1, §4.4, §7.7, §8, §11, §17.1).
//
// A component folder holds component.json, its language files and its
// aliases.json; the element's attribute and property code, the methods of its
// actions and the names of its events are not written by hand but made from
// them here:
//
//   import manifest from './component.json';
//   import en from './lang/en.json';
//   import ru from './lang/ru.json';
//   import aliases from './aliases.json';
//   const Base = elementFromManifest(manifest, {base: SfBaseElement, lang: {en, ru}, aliases, actions: {...}});
//   class SfThing extends Base { ...behaviour only... }
//
// Why at load and not in the build: ui-builder compiles a Smart component's
// index.js with webpack and babel and transforms nothing of its own, so the
// JSON files are bundled as they are (webpack reads JSON imports) and the
// plumbing is made once per class when the bundle runs. A build step can take
// this over later without a change in the components: the input is the same
// manifest.
//
// What the class gets:
//
// - settings (§4): an attribute and a property per setting, typed (`string`,
//   `enum`, `boolean`, `number`, `icon`, `date`, `id`; `list`, `object` and
//   `state` are properties only); a setting with `"default-from":
//   "runtime.<word>"` defaults to that word in the element's language;
// - values (§4, §4.3): a value with a default is also a setting of the same
//   name; the others are read-only properties that a component overrides with
//   its own getter;
// - events (§8): `sfEmit(verb, detail)` sends `<tag>-<verb>`, or the native
//   name for `change`, `input` and `"carries": "native"` (with the detail
//   when one is given), through the dated aliases, so the old names follow;
// - actions (§4.4): one method per action that takes its `with` parameters as
//   one object or in declared order and answers an outcome, `{outcome:
//   'applied'}` or `{outcome: 'refused', reason}`; `"emits"` sends its event
//   once first, and a page that cancels it makes the action refused; a
//   waiting action whose instance is removed answers `cancelled`;
// - the base action `connect-port {port}` (§4.1, §4.9): `connectPort(port)`,
//   `setHostPort` its alias, the port kept on the instance's scope and read
//   as `sfPort`, the component's `onPortConnected(port, {signal})` its hook
//   (core/js/host-port.js; the Smart base has it, another base gets it here);
// - the base values `shown` and `started` (§4.1) and the host state
//   `data-sf-started`; `sfHostState(name, on)` writes the declared
//   `host-states` (§5.3);
// - static `aliases` from aliases.json (§16.20), installed by the base;
// - words (§11, §11.1): `sfWord(key, {count, vars})`, with the element's own
//   word first, then the nearest [lang], the page's choice, <html lang>,
//   English, the source language and the key;
// - a form control (§17.1): `formAssociated` and ElementInternals where the
//   browser has them; `sfFormValue()` is what the form gets.
//
// Members the runtime adds start with `sf`, which no manifest name may
// (§3.1), so a generated setting or action never collides with them.

import { watchIgnoredGlyphs } from './ignored-glyphs.js';
import { dispatchAliased } from './aliases.js';
import { pageWord } from './page-language.js';
import { noteDeprecated } from './deprecations.js';
import { bindPageActions } from './page-actions.js';
import { installPortAction } from './host-port.js';

const RESERVED = new Set([
  'props', 'api', 'view', 'scope', 'parts', 'receive', 'render', 'connected',
  'disconnected', 'updated', 'outside', 'data',
  'template', 'root-class', 'root-style', 'focus', 'blur', 'connect-port', 'shown', 'started',
]);

const PROPERTY_ONLY = new Set(['list', 'object', 'state']);

// core/js/smart-base.js toBoolean: what an attribute value means as true.
const TRUE_WORDS = new Set(['1', 'true', 'yes', 'on', 'checked', 'disabled', 'download', 'indeterminate', 'multiple']);

export const camelName = (name) => String(name).replace(/-([a-z0-9])/gu, (_, letter) => letter.toUpperCase());

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;

// The browser's own members (§3.1): read from the prototype, never from a copy.
function isNativeMember(property) {
  let proto = globalThis.HTMLElement?.prototype;
  while (proto) {
    if (Object.prototype.hasOwnProperty.call(proto, property)) return true;
    proto = Object.getPrototypeOf(proto);
  }
  return false;
}

// The browser's own names a field reports under (§8, §17.3): a page listens
// for `change` and `input` on any form control, ours included, so they keep
// those names whatever they carry -- a detail when the component gives one,
// never `<tag>-change`. A component that holds other content and is no value
// control (sf-tabs, sf-steps, sf-pagination) declares `"x-native": false` on
// the event: it sends `<tag>-change`, so a field's change bubbling out of a
// panel is never taken for its own.
const NATIVE_EVENTS = new Set(['change', 'input']);

/** The DOM name of an event the manifest declares by its verb (§8). */
export function eventName(manifest, verb) {
  const declared = manifest?.events?.[verb];
  if (declared?.carries === 'native') return verb;
  // An event a trait brings carries no tag in its name: one name for the
  // whole family, so a form hears every field at once (`"shared": "<trait>"`,
  // §8, §20.2). The verb names it in full: `field-reset` -> `sf-field-reset`.
  if (declared?.shared) return `sf-${verb}`;
  if (NATIVE_EVENTS.has(verb) && declared?.['x-native'] !== false) return verb;
  return `${manifest.tag}-${verb}`;
}

/** An action's answer as an outcome (§4.4, vocabulary §3.1). */
export function toOutcome(result) {
  if (result === undefined || result === null || result === true) return {outcome: 'applied'};
  if (result === false) return {outcome: 'refused', reason: 'refused'};
  if (typeof result === 'string') {
    return ['applied', 'cancelled', 'conflict', 'unavailable'].includes(result)
      ? {outcome: result}
      : {outcome: 'refused', reason: result};
  }
  if (typeof result === 'object' && typeof result.outcome === 'string') return result;
  return {outcome: 'applied', value: result};
}

// One spelling of the outcomes for every component and every set (duplication
// audit 2026-11-03, A-26): about thirty components declared their own
// `applied` and `refused`, and view-table carried the action wrapping below
// for the view set alone (ui-pro view-table/js/manifest-actions.js).

/** applied, with the value the action gives back when it has one. */
export const applied = (value) => (value === undefined ? {outcome: 'applied'} : {outcome: 'applied', value});

/** refused, with its reason and an optional message for a person. */
export const refused = (reason = 'refused', message) => (message === undefined
  ? {outcome: 'refused', reason}
  : {outcome: 'refused', reason, message});

/** cancelled: a newer call or the element's removal took the place of this one. */
export const cancelled = () => ({outcome: 'cancelled'});

/**
 * An action's answer as an outcome, read the way a class-written action
 * answers: as toOutcome, and also the element itself (a method that answered
 * `this`) as applied and a host port's answer ({answer, reason, message},
 * vocabulary §3.1) as the outcome it names.
 */
export function outcomeOf(result, element) {
  if (element !== undefined && result === element) return {outcome: 'applied'};
  if (result && typeof result === 'object' && typeof result.outcome !== 'string' && typeof result.answer === 'string') {
    const {answer, reason, message} = result;
    return {...result, outcome: answer, ...(reason ? {reason} : {}), ...(message ? {message} : {})};
  }
  if (typeof result === 'string') return {outcome: 'applied', value: result};
  return toOutcome(result);
}

/**
 * The actions a manifest declares, on a class that already has the methods
 * (§4.4). elementFromManifest makes a method per action, but a class that
 * predates its manifest keeps its own methods, which shadow the generated
 * ones. Each is wrapped once so that it takes its `with` parameters as one
 * object as well as positionally, and answers an outcome (outcomeOf).
 */
export function answerActions(Class, manifest) {
  const proto = Class.prototype;
  for (const [name, spec] of Object.entries(manifest?.actions || {})) {
    const method = camelName(name);
    const run = proto[method];
    if (typeof run !== 'function' || run.sfAction) continue;
    const names = Object.keys(spec?.with || {});
    const wrapped = function manifestAction(...args) {
      // One object naming only declared parameters is the object form.
      if (args.length === 1 && isPlainObject(args[0])) {
        const given = Object.keys(args[0]);
        if (!names.length && !given.length) args = [];
        else if (names.length && given.length && given.every((key) => names.includes(key) || names.map(camelName).includes(key))) {
          args = names.map((key) => args[0][key] ?? args[0][camelName(key)]);
        }
      }
      const result = run.apply(this, args);
      if (result && typeof result.then === 'function') return result.then((value) => outcomeOf(value, this));
      return outcomeOf(result, this);
    };
    wrapped.sfAction = true;
    Object.defineProperty(proto, method, {configurable: true, writable: true, value: wrapped});
  }
  return Class;
}

/**
 * A setting the class reads through a getter of its own is writable as a
 * property too, as §4 makes every setting: the setter writes the attribute
 * the getter reads (an assembly binds by property when the element has one).
 */
export function settingSetters(Class, manifest) {
  const proto = Class.prototype;
  for (const [name, spec] of Object.entries(manifest?.settings || {})) {
    if (['list', 'object', 'state'].includes(spec?.type)) continue;
    const property = camelName(name);
    let owner = proto;
    let found = null;
    while (owner && owner !== globalThis.HTMLElement?.prototype && owner !== Object.prototype) {
      found = Object.getOwnPropertyDescriptor(owner, property);
      if (found) break;
      owner = Object.getPrototypeOf(owner);
    }
    if (!found || !found.get || found.set) continue;
    Object.defineProperty(owner, property, {
      configurable: true,
      get: found.get,
      set(value) {
        if (spec.type === 'boolean') {
          if (value === true || value === '' || value === 'true') this.setAttribute(name, '');
          else if (value === false && spec.default === true) this.setAttribute(name, 'false');
          else this.removeAttribute(name);
        } else if (value === null || value === undefined) {
          this.removeAttribute(name);
        } else {
          this.setAttribute(name, String(value));
        }
      },
    });
  }
  return Class;
}

function typedDefault(spec) {
  if (Object.prototype.hasOwnProperty.call(spec, 'default')) return spec.default;
  switch (spec.type) {
    case 'boolean': return false;
    case 'number': return 0;
    case 'list': return [];
    case 'object':
    case 'state': return {};
    case 'enum': return spec.values?.[0] ?? '';
    default: return '';
  }
}

function runtimeWordOf(spec) {
  const from = spec?.['default-from'];
  return typeof from === 'string' && from.startsWith('runtime.') ? from.slice('runtime.'.length) : '';
}

/**
 * The members a manifest declares, read once: what the element exposes and
 * how each name is spelled on it.
 */
export function readManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || !manifest.tag) {
    throw new TypeError('elementFromManifest: a manifest with a tag is required');
  }
  const members = [];
  const refused = [];
  const take = (part, name, spec, writable) => {
    const property = camelName(name);
    if (RESERVED.has(name) || name.startsWith('_') || name.startsWith('sf')) {
      refused.push({part, name, reason: 'reserved'});
      return;
    }
    members.push({
      part,
      name,
      property,
      type: spec.type || 'string',
      values: Array.isArray(spec.values) ? spec.values : null,
      default: typedDefault(spec),
      optional: spec.optional === true,
      attribute: PROPERTY_ONLY.has(spec.type) ? '' : name,
      writable,
      word: runtimeWordOf(spec),
      native: isNativeMember(property),
    });
  };
  for (const [name, spec] of Object.entries(manifest.settings || {})) take('settings', name, spec || {}, true);
  for (const [name, spec] of Object.entries(manifest.values || {})) {
    // A value a person changes is also writable as a setting (§4); one that
    // only shows (effective-*) is read.
    const writable = Object.prototype.hasOwnProperty.call(spec || {}, 'default') || Boolean(spec?.['default-from']);
    take('values', name, spec || {}, writable && !name.startsWith('effective-'));
  }
  const events = Object.fromEntries(Object.entries(manifest.events || {}).map(([verb, spec]) => [verb, {
    verb,
    name: eventName(manifest, verb),
    cancelable: spec?.cancelable === true,
    native: NATIVE_EVENTS.has(verb) || spec?.carries === 'native',
  }]));
  const actions = Object.entries(manifest.actions || {}).map(([name, spec]) => ({
    name,
    method: camelName(name),
    with: Object.keys(spec?.with || {}),
    emits: spec?.emits || '',
  }));
  return {tag: manifest.tag, members, events, actions, refused, hostStates: {...(manifest['host-states'] || {})}, form: manifest.form || null};
}

/** The base's `props` for the members that live in attributes or properties. */
export function propsFromManifest(manifest) {
  const {members} = readManifest(manifest);
  const props = {};
  for (const member of members) {
    if (!member.writable) continue;
    const config = {default: member.default, attribute: member.attribute || false};
    if (member.type === 'boolean') config.type = Boolean;
    else if (member.type === 'number') config.type = Number;
    else if (member.type === 'list') config.type = Array;
    else if (PROPERTY_ONLY.has(member.type)) config.type = Object;
    if (member.values) config.values = member.values;
    if (PROPERTY_ONLY.has(member.type)) {
      config.parser = function readProperty(raw, fallback, element) {
        const store = element?.__sfManifestData;
        return store && Object.prototype.hasOwnProperty.call(store, member.name) ? store[member.name] : fallback;
      };
    } else if (member.word) {
      config.parser = function readWord(raw, fallback, element) {
        return raw !== undefined && raw !== null ? raw : element.sfWord(member.word);
      };
    }
    props[member.property] = config;
  }
  return props;
}

function readAttribute(element, member) {
  const raw = element.getAttribute(member.attribute);
  if (member.type === 'boolean') {
    if (raw === null) return member.optional && member.default === undefined ? undefined : Boolean(member.default);
    // The base's reading, so the template and the property agree: present
    // and empty is true, then the words the base takes for true.
    return raw === '' || TRUE_WORDS.has(raw.toLowerCase());
  }
  if (raw === null) return member.word ? element.sfWord(member.word) : member.default;
  if (member.type === 'number') {
    const number = Number(raw);
    return raw.trim() !== '' && Number.isFinite(number) ? number : member.default;
  }
  if (member.values && !member.values.includes(raw)) return member.default;
  return raw;
}

function writeAttribute(element, member, value) {
  if (value === null || value === undefined) {
    element.removeAttribute(member.attribute);
    return;
  }
  if (member.type === 'boolean') {
    // An optional boolean keeps «off» as a value of its own (§4.2), and so
    // does one that is on by default: taking the attribute away would read
    // as the default, on (sf-pagination's count-known, total-exact).
    if (value) element.setAttribute(member.attribute, '');
    else if (member.optional || member.default === true) element.setAttribute(member.attribute, 'false');
    else element.removeAttribute(member.attribute);
    return;
  }
  element.setAttribute(member.attribute, String(value));
}

// Every setting is a property of the same name (§5.1, the model guide). A
// component that writes its own getter for one -- to normalise what the
// attribute says -- shadows the pair this base defines, and the setter goes
// with it, so `element.size = '2'` changed nothing and said nothing. Measured
// on 2026-10-31: sf-badge status, sf-dropdown size, sf-input size,
// sf-textarea rows and sf-toast duration all dropped the value in silence, and
// twenty-three components hold such a getter. The author's getter stays; the
// base's setter is put back beside it, once per class, when its first element
// is built.
const completedAccessors = new WeakSet();

function completeOwnAccessors(Class, baseProto, members) {
  if (typeof Class !== 'function' || completedAccessors.has(Class)) return;
  completedAccessors.add(Class);
  for (let proto = Class.prototype; proto && proto !== baseProto; proto = Object.getPrototypeOf(proto)) {
    for (const member of members) {
      if (member.native || !member.writable || !member.attribute) continue;
      const own = Object.getOwnPropertyDescriptor(proto, member.property);
      if (!own || !own.get || own.set || !own.configurable) continue;
      Object.defineProperty(proto, member.property, {
        configurable: true,
        enumerable: own.enumerable,
        get: own.get,
        set(value) { writeAttribute(this, member, value); },
      });
    }
  }
}

function defineMembers(target, members) {
  for (const member of members) {
    // The browser's own members stay the browser's (§3.1); a component that
    // must answer one writes its own accessor.
    if (member.native) continue;
    if (!member.writable) {
      Object.defineProperty(target, member.property, {
        configurable: true,
        get() { return member.default; },
      });
      continue;
    }
    if (!member.attribute) {
      Object.defineProperty(target, member.property, {
        configurable: true,
        get() {
          const store = this.__sfManifestData;
          return store && Object.prototype.hasOwnProperty.call(store, member.name) ? store[member.name] : member.default;
        },
        set(value) {
          if (!this.__sfManifestData) this.__sfManifestData = {};
          this.__sfManifestData[member.name] = value;
          this.requestComponentUpdate?.(member.name);
        },
      });
      continue;
    }
    Object.defineProperty(target, member.property, {
      configurable: true,
      get() { return readAttribute(this, member); },
      set(value) { writeAttribute(this, member, value); },
    });
  }
}

// The positional form (§4.4 "MAY") names only the parameters a call gave:
// step(id, state) is {id, state}, not {id, state, text: undefined, ...}, so an
// action that writes the fields it was given leaves the others alone.
function parameters(action, args) {
  if (args.length === 1 && isPlainObject(args[0])
    && (action.with.length !== 1 || Object.keys(args[0]).every((key) => action.with.includes(key)))) {
    return {...args[0]};
  }
  return Object.fromEntries(action.with.slice(0, args.length)
    .map((name, index) => [name, args[index]])
    .filter(([, value]) => value !== undefined));
}

// A class-written action whose method takes its `with` fields in declared
// order (elementFromManifest's `positional`) also takes them as one object
// (§4.4): a single plain object that names declared parameters only, at least
// one, becomes the arguments in order. Anything else -- the fields in order,
// an element, a list, an object of the action's own data -- goes through as
// it came. The method's answer is left as the class gives it.
const objectFormClasses = new WeakSet();

function positionalArguments(names, args) {
  if (args.length !== 1 || !isPlainObject(args[0]) || !names.length) return args;
  const given = Object.keys(args[0]);
  const camel = names.map(camelName);
  if (!given.length || !given.every((key) => names.includes(key) || camel.includes(key))) return args;
  const ordered = names.map((name, index) => (Object.prototype.hasOwnProperty.call(args[0], name) ? args[0][name] : args[0][camel[index]]));
  while (ordered.length && ordered[ordered.length - 1] === undefined) ordered.pop();
  return ordered;
}

function takeObjectForms(Class, baseProto, actions, positional) {
  if (!positional.size || typeof Class !== 'function' || objectFormClasses.has(Class)) return;
  objectFormClasses.add(Class);
  for (const action of actions) {
    if (!positional.has(action.name) || !action.with.length) continue;
    for (let proto = Class.prototype; proto && proto !== baseProto; proto = Object.getPrototypeOf(proto)) {
      const own = Object.getOwnPropertyDescriptor(proto, action.method);
      if (!own) continue;
      const run = own.value;
      if (typeof run !== 'function' || run.sfObjectForm || !own.configurable) break;
      const names = action.with;
      const wrapped = function objectFormAction(...args) {
        return run.apply(this, positionalArguments(names, args));
      };
      wrapped.sfObjectForm = true;
      Object.defineProperty(proto, action.method, {...own, value: wrapped});
      break;
    }
  }
}

function defineActions(target, actions, implementations, events) {
  for (const action of actions) {
    if (isNativeMember(action.method)) continue;
    const run = implementations?.[action.name];
    Object.defineProperty(target, action.method, {
      configurable: true,
      writable: true,
      value: function generatedAction(...args) {
        const params = parameters(action, args);
        if (action.emits) {
          const event = events[action.emits];
          const allowed = this.sfEmit(action.emits, params, {cancelable: event?.cancelable ?? true});
          if (!allowed) return {outcome: 'refused', reason: 'prevented'};
        }
        if (typeof run !== 'function') {
          globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: action ${action.name} has no code`);
          return {outcome: 'refused', reason: 'not-implemented'};
        }
        let result;
        try {
          result = run.call(this, params, {signal: this.sfScope});
        } catch (error) {
          this.reportComponentError?.(error, `action ${action.name}`);
          return {outcome: 'refused', reason: 'error'};
        }
        if (result && typeof result.then === 'function') {
          const signal = this.sfScope;
          return Promise.resolve(result).then(
            (value) => (signal?.aborted ? {outcome: 'cancelled'} : toOutcome(value)),
            (error) => {
              if (signal?.aborted || error?.name === 'AbortError') return {outcome: 'cancelled'};
              this.reportComponentError?.(error, `action ${action.name}`);
              return {outcome: 'refused', reason: 'error'};
            },
          );
        }
        return toOutcome(result);
      },
    });
  }
}

// The nearest closed container (§7.2.1): `hidden`, a closed <details> or
// <dialog>. What has no box in an opened container is not shown.
function isShown(element) {
  if (!element.isConnected) return false;
  for (let node = element; node && node.nodeType === 1; node = node.parentElement || node.getRootNode?.()?.host) {
    if (node.hidden) return false;
    const tag = node.localName;
    if (node !== element && (tag === 'details' || tag === 'dialog') && !node.open) return false;
  }
  return true;
}

// A label's activation of a form-associated host (§17.1, RD-1). A <label>
// around a Smart form control, or one `for` its id, takes the host as its
// labeled control: the host is the first labelable element inside it. The
// platform then clicks the host, which has no activation of its own, and the
// native control drawn inside stays as it was. The host passes that press on
// as a native label would: the control takes the focus, and a checkbox or a
// radio is clicked (it toggles and sends its own input and change).
// Only a click addressed to the host itself is passed on; a press on the
// control, its own text or a part inside reaches them as before and is not
// handled twice. A checkable's host click goes no further: its ancestors hear
// the control's click instead, one click for one press, as with a native one.
const LABEL_CONTROLS = 'input:not([type="hidden"]), select, textarea';
const CHECKABLE = new Set(['checkbox', 'radio']);
const nearestFormHost = (node) => {
  for (let element = node.parentElement; element; element = element.parentElement) {
    if (element.constructor?.formAssociated === true) return element;
  }
  return null;
};
function activateFromLabel(event) {
  if (event.target !== this || event.defaultPrevented) return;
  const control = this.sfLabelControl?.();
  if (!control || control === this || !this.contains(control) || control.matches?.(':disabled')) return;
  // A person's press moves the focus to the control first, as a label does;
  // a script's host.click() leaves the focus where it is.
  if (event.isTrusted) control.focus?.({focusVisible: false});
  if (control.localName === 'input' && CHECKABLE.has(String(control.type).toLowerCase())) {
    event.stopPropagation();
    control.click();
  }
}

/**
 * The class a component extends: its manifest's plumbing over `base`.
 *
 * options:
 *   base      the class to extend (the Smart base, or a trait over it);
 *   lang      `{<locale>: <lang file>}`; the `runtime` words are the element's;
 *   source    the language the component was written in (the fallback before
 *             the key; default the first file that `lang` names);
 *   aliases   the component's aliases.json;
 *   actions   `{<action>(params, {signal}) => outcome}`, the actions' code;
 *   formerWords
 *             `{since, remove_after, words: {<key>: <old key>}}`: the keys
 *             a product may still have registered its words under (the
 *             camelCase keys before §11's language files). A word registered
 *             under an old key is said until the day, noted once in
 *             SF.deprecations.
 *   positional
 *             the actions whose method the class writes itself and takes the
 *             `with` fields in declared order (`setData(data, reason)`): the
 *             runtime gives each the object form too (§4.4), so
 *             `setData({data, reason})` is the same call.
 */
export function elementFromManifest(manifest, {base, lang = {}, source, aliases, actions = {}, formerWords, positional = []} = {}) {
  const Base = base || globalThis.SF?.smart?.SfBaseElement;
  if (typeof Base !== 'function') throw new TypeError('elementFromManifest: a base class is required');
  const read = readManifest(manifest);
  const generatedProps = propsFromManifest(manifest);
  // Settings that arrive after the first paint (§5.4): their skeleton holds
  // the box until they do.
  const late = [].concat(manifest.presentation?.skeleton?.late ?? [])
    .map((name) => read.members.find((member) => member.name === name))
    .filter(Boolean);
  const words = Object.fromEntries(Object.entries(lang).map(([locale, file]) => [locale.toLowerCase(), {...(file?.runtime || {})}]));
  const sourceLanguage = source || Object.keys(words)[0] || '';
  const formerKeys = formerWords?.words || {};
  const positionalActions = new Set([].concat(positional ?? []));
  const formAssociated = Boolean(read.form) && typeof globalThis.ElementInternals === 'function'
    && typeof globalThis.ElementInternals.prototype?.setFormValue === 'function';

  class ManifestElement extends Base {
    static get manifest() { return manifest; }
    // What SF.Assembly reads of a part it places (assembly/definition.mjs
    // interfaces.of): the same manifest, so a rule can ask its actions.
    static get sfInterface() { return manifest; }
    static get sfManifest() { return read; }
    static get sfWords() { return words; }
    static get formAssociated() { return formAssociated; }

    static get props() {
      return {...super.props, ...generatedProps};
    }

    constructor() {
      super();
      completeOwnAccessors(new.target, ManifestElement.prototype, read.members);
      takeObjectForms(new.target, ManifestElement.prototype, read.actions, positionalActions);
      this.sfInternals = formAssociated && typeof this.attachInternals === 'function' ? this.attachInternals() : null;
      if (formAssociated) this.addEventListener('click', activateFromLabel);
    }

    /**
     * The control a label's activation reaches (§17.1): a form-associated
     * host is labelable, so a <label> around it (or for its id) clicks the
     * host itself, and the native control drawn inside never hears it. This
     * is that control: the component's own `getInputElement()`, else its
     * first native control that is not a nested form host's. A component
     * overrides it; null leaves the activation as it is.
     */
    sfLabelControl() {
      const own = typeof this.getInputElement === 'function' ? this.getInputElement() : undefined;
      if (own !== undefined) return own || null;
      for (const control of this.querySelectorAll(LABEL_CONTROLS)) {
        if (nearestFormHost(control) === this) return control;
      }
      return null;
    }

    connectedCallback() {
      this.sfReadIsland();
      this.sfReadListAttributes();
      super.connectedCallback();
      // A leaf outside an assembly starts with the page (§7.2.1 `now`).
      this.toggleAttribute('data-sf-started', true);
      // An element on the Smart base hands its glyphs over after each drawing;
      // one on a plain base is watched while it sits in an ignored region.
      if (typeof this.adoptIgnoredGlyphs !== 'function') {
        this.__sfGlyphWatch?.disconnect();
        this.__sfGlyphWatch = watchIgnoredGlyphs(this);
      }
    }

    disconnectedCallback() {
      super.disconnectedCallback?.();
      this.__sfGlyphWatch?.disconnect();
      this.__sfGlyphWatch = null;
    }

    /**
     * The first values of the settings an attribute cannot hold, lists and
     * objects, from the JSON island a server prints in the host (§5.4):
     * `<script type="application/json" data-sf-settings>{"items": [...]}</script>`.
     * Read once, before the first render; an attribute or a property the page
     * set first wins. The island is taken out, so a component that reads its
     * children never meets it.
     */
    sfReadIsland() {
      const island = Array.from(this.children ?? []).find((child) => child.localName === 'script'
        && child.hasAttribute('data-sf-settings') && /^application\/json$/iu.test(child.type));
      if (!island) return;
      island.remove();
      let data;
      try {
        data = JSON.parse(island.textContent || '{}');
      } catch (error) {
        globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: the data-sf-settings island is not JSON`, error);
        return;
      }
      for (const [name, value] of Object.entries(isPlainObject(data) ? data : {})) {
        const member = read.members.find((one) => one.name === name);
        // A setting named as one of the browser's own members (sf-change's
        // before and after, ChildNode methods) is an attribute only (§3.1,
        // owner decision C279): a script and the island pass the component's
        // shared list instead (sf-change: changes, one change is a list of
        // one), so the island leaves the name out and says which to use.
        if (member && member.writable && member.native && member.attribute) {
          globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: the island's "${name}" is attribute only (C279); pass it in the list setting (sf-change: changes) or as the attribute`);
          continue;
        }
        if (!member || !member.writable || member.native) {
          globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: the island's "${name}" is not a setting`);
          continue;
        }
        if (member.attribute ? this.hasAttribute(member.attribute) : Object.prototype.hasOwnProperty.call(this.__sfManifestData ?? {}, name)) continue;
        this[member.property] = value;
      }
    }

    /**
     * A list or an object written as a JSON attribute in markup (Smart joint
     * pass SM-LS-1, SM-LD-1, 2026-11-17): one rule for every list setting.
     * sf-accordion items, sf-change changes and sf-avatar-group avatars read
     * their attribute themselves; sf-list and sf-list-description drew their
     * empty state from the same markup and said nothing. A component that
     * observes the attribute keeps its own reading; for the others the
     * attribute is read once, when the element first connects, after the
     * island, and only when nothing gave the setting first (a property or the
     * island wins). Later changes go through the property. An attribute that
     * is not JSON, or not the setting's shape (a list for a list), is said
     * once in the console and the setting keeps its value.
     */
    sfReadListAttributes() {
      if (this.__sfListAttributesRead) return;
      this.__sfListAttributesRead = true;
      const observed = new Set(this.constructor.observedAttributes ?? []);
      for (const member of read.members) {
        if (!['list', 'object'].includes(member.type) || member.attribute || !member.writable || member.native || observed.has(member.name)) continue;
        if (typeof this.hasAttribute !== 'function' || !this.hasAttribute(member.name)) continue;
        const current = this[member.property];
        const given = Array.isArray(current) ? current.length > 0
          : (current !== null && typeof current === 'object' ? Object.keys(current).length > 0 : current !== undefined && current !== null);
        if (given || Object.prototype.hasOwnProperty.call(this.__sfManifestData ?? {}, member.name)) continue;
        const raw = this.getAttribute(member.name);
        let value;
        try {
          value = JSON.parse(raw);
        } catch (error) {
          globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: the "${member.name}" attribute is not JSON; give the ${member.type} as JSON, a property or a data-sf-settings island`, error);
          continue;
        }
        const shaped = member.type === 'list' ? Array.isArray(value) : value !== null && typeof value === 'object';
        if (!shaped) {
          globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: the "${member.name}" attribute is not a ${member.type}`);
          continue;
        }
        this[member.property] = value;
      }
    }

    /**
     * The late lists a printed skeleton still holds (§5.4, §7.3 phase 3).
     * A skeleton names the late lists it stands for in data-sf-late (printed
     * when a component declares more than one): a job printed without steps
     * holds only its counters, and never waits for steps that are not
     * coming. A skeleton that names none holds every declared late list, as
     * before. Each list releases its own hold when it arrives: a list given
     * explicitly, even empty, has arrived -- an empty list is data (the empty
     * state), not data still to come. Only a list nobody set -- its default
     * -- is still held.
     */
    sfLateHeld() {
      if (!late.length || this.getAttribute('data-sf-first-paint') !== 'skeleton') return [];
      const named = this.getAttribute('data-sf-late');
      const words = named === null ? null : named.split(/\s+/u).filter(Boolean);
      const held = words ? late.filter((member) => words.includes(member.name)) : late;
      return held.filter((member) => {
        if (member.attribute && this.hasAttribute(member.attribute)) return false;
        const store = this.__sfManifestData;
        if (!member.attribute && store && Object.prototype.hasOwnProperty.call(store, member.name)) {
          const given = store[member.name];
          if (given !== undefined && given !== null) return false;
        }
        // Read through the property: a component may keep the setting itself.
        const value = this[member.property];
        return value === undefined || value === null || (Array.isArray(value) && !value.length);
      }).map((member) => member.name);
    }

    /**
     * Whether the element keeps its printed skeleton (§5.4, §7.3 phase 3):
     * the host was printed with data-sf-first-paint="skeleton" and a late
     * list it holds (sfLateHeld) has not arrived. The first render waits for
     * every one, so the skeleton turns into content in one frame.
     * A component whose data comes another way (a port) overrides this.
     */
    sfAwaitingData() {
      return this.sfLateHeld().length > 0;
    }

    /** §4.1: the element has a box in an opened container. */
    get shown() { return isShown(this); }

    /** §4.1: its assembly has started it (a leaf on a page, once connected). */
    get started() { return this.hasAttribute('data-sf-started'); }

    /** The DOM name of a declared event (§8). */
    sfEventName(verb) {
      return read.events[verb]?.name ?? eventName(manifest, verb);
    }

    /**
     * Sends a declared event by its verb. Answers false when a listener
     * refused a cancelable one.
     */
    sfEmit(verb, detail = {}, {cancelable} = {}) {
      const event = read.events[verb];
      if (!event) globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: event ${verb} is not declared`);
      return dispatchAliased(this, this.sfEventName(verb), {
        detail,
        bubbles: true,
        composed: true,
        cancelable: cancelable ?? event?.cancelable ?? false,
      });
    }

    /** A word of the element's own, in its language (§11, §11.1). */
    sfWord(key, {count, vars} = {}) {
      const former = Object.hasOwn(formerKeys, key) ? formerKeys[key] : undefined;
      const onFormer = former === undefined ? undefined : (old) => noteDeprecated({
        component: this.localName,
        tag: this.localName,
        kind: 'word',
        from: old,
        to: key,
        since: formerWords.since,
        remove_after: formerWords.remove_after,
      });
      // wait: no word of another language while the page's are on their way
      // (C282; core/js/page-language.js wordsOnTheirWay).
      return pageWord(words, key, this, {component: this.localName, source: sourceLanguage, count, vars, former, onFormer, wait: true});
    }

    /** Writes a declared host state (§5.3). */
    sfHostState(name, value) {
      const type = read.hostStates[name];
      if (!type) {
        globalThis.console?.warn?.(`[SIMAI Framework] ${this.localName}: host state ${name} is not declared`);
        return;
      }
      if (type === 'boolean') {
        if (value) this.setAttribute(name, 'true');
        else this.removeAttribute(name);
      } else if (value === null || value === undefined || value === '') {
        this.removeAttribute(name);
      } else {
        this.setAttribute(name, String(value));
      }
    }

    /**
     * What a form gets (§17.1): the value named by `form.submits` while the
     * value named by `form.value` holds, nothing while disabled. A boolean
     * value submits only when true. A component overrides it for a value of
     * its own shape.
     */
    sfFormValue() {
      const form = read.form;
      if (!form) return null;
      if (form.disabled && this[camelName(form.disabled)]) return null;
      const value = this[camelName(form.value)];
      if (form.submits && form.submits !== form.value) {
        if (!value) return null;
        const submitted = this[camelName(form.submits)];
        return submitted === undefined || submitted === null ? null : String(submitted);
      }
      if (value === undefined || value === null || value === false) return null;
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    }

    /** Tells the form what the element holds now. */
    sfSyncForm() {
      if (!this.sfInternals) return;
      try {
        this.sfInternals.setFormValue(this.sfFormValue());
      } catch (error) {
        this.reportComponentError?.(error, 'form');
      }
    }

    get form() { return this.sfInternals?.form ?? null; }
    get labels() { return this.sfInternals?.labels ?? null; }
    get validity() { return this.sfInternals?.validity; }
    get validationMessage() { return this.sfInternals?.validationMessage ?? ''; }
    get willValidate() { return this.sfInternals?.willValidate ?? false; }
    checkValidity() { return this.sfInternals ? this.sfInternals.checkValidity() : true; }
    reportValidity() { return this.sfInternals ? this.sfInternals.reportValidity() : true; }
    setCustomValidity(message = '') {
      if (!this.sfInternals) return;
      if (message) this.sfInternals.setValidity({customError: true}, String(message));
      else this.sfInternals.setValidity({});
    }

    formDisabledCallback(disabled) {
      this.sfFormDisabled = Boolean(disabled);
      this.requestComponentUpdate?.('form-disabled');
    }
  }

  defineMembers(ManifestElement.prototype, read.members);
  // connect-port is the base's (§4.1): a base without it gets it here.
  installPortAction(ManifestElement.prototype);
  defineActions(ManifestElement.prototype, read.actions, actions, read.events);
  // data-sf-action="<id>.<action>" runs a declared action (§8 one page trigger).
  if (read.actions.length) bindPageActions();
  if (aliases) ManifestElement.aliases = aliases;
  return ManifestElement;
}
