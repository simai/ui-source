// SF.shortcuts: the page's one registry of keyboard shortcuts (core.runtime
// 1.82.0; owner decision 2026-12-10 on the shortcuts study, ui-control
// prototypes/2026-12-10-shortcuts: «согласен с рекомендацией» -- one registry
// in core, menus and tooltips take their keys from it, conflicts are caught,
// «?» opens the list of every shortcut). The standard is
// docs/foundation-keyboard-shortcuts.md, the developer page
// docs/developer/keyboard-shortcuts.md.
//
//   const stop = SF.shortcuts.register('block.duplicate', 'mod+d', (event) => duplicate(),
//     {scope: 'component', element: editor, label: 'Дублировать блок', group: 'Блоки', when: () => hasSelection()});
//
// - One keydown listener on the document, whatever registers: two places that
//   ask for one combination never both run.
// - Scopes, innermost first: field, component, region, global. A scope other
//   than global holds while the key's target is inside its element; of the
//   holding entries the one whose element is nearest the target wins, then
//   the narrower scope, then the later registration. `when(event)` false or a
//   handler that answers false passes the key to the next one.
// - A focused field (an input that types, a textarea, a select, editable
//   text) never gets a key that types a character (`/`, `?`, `k`, Space,
//   Shift+letter); a named key alone (Escape, Enter, an arrow) only from an
//   entry of scope field whose element holds the field; a command (mod, ctrl,
//   alt or meta) from any.
// - Conflicts are said once each on the console and listed by conflicts():
//   one combination twice in one scope and element, a key the browser or the
//   system keeps (refused: the page never hears it), a browser action taken
//   without `overrides: 'browser'`, and a combination that types a character
//   on some layouts (Ctrl+Alt+letter is AltGr; ⌥+letter on a Mac).
// - The help sheet (./help.mjs) is opt-in and lazy: enableHelp() registers
//   «?» and mod+/ to open it; its code is a chunk of its own that a page
//   which never asks does not fetch.
//
// Core alone publishes it, on the page's one SF (every bundle carries its own
// copy of this file's helpers, never of its state).
import {
  ariaKeyShortcuts,
  formatShortcut,
  isApplePlatform,
  isCharacterShortcut,
  isCommandShortcut,
  isEditableTarget,
  matchesShortcut,
  parseShortcut,
  parseShortcuts,
  shortcutId,
  shortcutView,
} from './keys.mjs';

export const SCOPES = Object.freeze(['field', 'component', 'region', 'global']);

// Keys the browser or the system keeps: a page never hears them, so an
// action on them would never run (Chromium, Firefox and Safari, 2026).
export const RESERVED = Object.freeze([
  'mod+n', 'mod+t', 'mod+w', 'shift+mod+n', 'shift+mod+t', 'shift+mod+w', 'mod+q', 'ctrl+tab', 'shift+ctrl+tab',
  'alt+f4', 'meta+tab', 'meta+space',
]);
// Browser actions a page may take over, only when it says so
// (`overrides: 'browser'`): bookmark, save, print, find, address bar,
// reload, history, downloads, open, view source, the search box, zoom.
export const BROWSER = Object.freeze([
  'mod+d', 'mod+s', 'mod+p', 'mod+f', 'mod+g', 'mod+l', 'mod+r', 'mod+h', 'mod+j', 'mod+o', 'mod+u', 'mod+k',
  'mod+plus', 'mod+-', 'mod+0', 'f5', 'f11', 'f12',
]);

const HELP_ID = 'sf.shortcuts.help';
const HELP_KEYS = '? mod+/';

function warnOnce(said, key, text) {
  if (said.has(key)) return;
  said.add(key);
  globalThis.console?.warn?.(`[SIMAI Framework] SF.shortcuts: ${text}`);
}

// The entry as a caller sees it: no handler, nothing to change.
function viewOf(entry) {
  return Object.freeze({
    id: entry.id,
    keys: entry.keys,
    scope: entry.scope,
    element: entry.element,
    label: entry.label,
    group: entry.group,
    overrides: entry.overrides,
  });
}

/**
 * A registry over one document. Core publishes one as SF.shortcuts; a test
 * may make its own.
 */
export function createShortcutRegistry(doc = globalThis.document, {apple = isApplePlatform} = {}) {
  const platform = () => (typeof apple === 'function' ? apple() : Boolean(apple));
  let entries = [];
  let sequence = 0;
  let listening = false;
  const watchers = new Set();
  const said = new Set();
  let pending = false;
  let help = null;

  const changed = () => {
    if (pending) return;
    pending = true;
    const flush = () => {
      pending = false;
      for (const watcher of [...watchers]) {
        try {
          watcher();
        } catch (error) {
          globalThis.console?.error?.(error);
        }
      }
    };
    if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(flush);
    else Promise.resolve().then(flush);
  };

  const idsOf = (entry, isApple = platform()) => entry.parsed.map((parsed) => shortcutId(parsed, isApple));
  const owner = (entry) => (entry.scope === 'global' ? null : entry.element);

  // What is wrong with the entries: [{kind, keys, ids, text}].
  function conflicts() {
    const isApple = platform();
    const reserved = new Set(RESERVED.map((keys) => shortcutId(parseShortcut(keys), isApple)));
    const browser = new Set(BROWSER.map((keys) => shortcutId(parseShortcut(keys), isApple)));
    const found = [];
    const seen = new Map();
    for (const entry of entries) {
      entry.parsed.forEach((parsed, at) => {
        const keys = idsOf(entry, isApple)[at];
        if (reserved.has(keys)) found.push({kind: 'reserved', keys, ids: [entry.id], text: `${entry.id}: ${keys} is kept by the browser or the system; the page never hears it`});
        else if (browser.has(keys) && entry.overrides !== 'browser') found.push({kind: 'browser', keys, ids: [entry.id], text: `${entry.id}: ${keys} takes over a browser action; say overrides: 'browser' if that is meant`});
        const has = (name) => parsed.modifiers.has(name);
        const ctrl = has('ctrl') || (has('mod') && !isApple);
        const letter = /^[a-z0-9]$/u.test(parsed.key);
        if (letter && has('alt') && ((ctrl && !isApple) || (isApple && !has('mod') && !has('ctrl') && !has('meta')))) {
          found.push({kind: 'typing', keys, ids: [entry.id], text: `${entry.id}: ${keys} types a character on some layouts (${isApple ? '⌥+letter on a Mac' : 'Ctrl+Alt is AltGr'})`});
        }
        const place = `${entry.scope}\u0000${keys}`;
        const same = seen.get(place) ?? [];
        const other = same.find((one) => owner(one) === owner(entry) && one.id !== entry.id);
        if (other) found.push({kind: 'duplicate', keys, ids: [other.id, entry.id], scope: entry.scope, text: `${keys} is registered twice in the ${entry.scope} scope (${other.id}, ${entry.id}); the later one runs`});
        same.push(entry);
        seen.set(place, same);
      });
    }
    return found;
  }

  function sayConflicts() {
    for (const conflict of conflicts()) {
      if (conflict.kind === 'browser') continue;
      warnOnce(said, `${conflict.kind}\u0000${conflict.keys}\u0000${conflict.ids.join('\u0000')}`, conflict.text);
    }
  }

  function listen() {
    if (listening || !doc?.addEventListener) return;
    listening = true;
    doc.addEventListener('keydown', (event) => handle(event));
  }

  /**
   * register(id, keys, handler, {scope, element, label, group, when,
   * overrides, repeat}): answers a function that takes this entry back.
   */
  function register(id, keys, handler, options = {}) {
    const name = String(id ?? '').trim();
    if (!name) throw new TypeError('SF.shortcuts.register: an id is required');
    if (typeof handler !== 'function') throw new TypeError(`SF.shortcuts.register(${name}): a handler function is required`);
    const parsed = parseShortcuts(keys);
    if (!parsed.length) throw new TypeError(`SF.shortcuts.register(${name}): no keys in ${JSON.stringify(keys)}`);
    const scope = SCOPES.includes(options.scope) ? options.scope : 'global';
    const element = options.element ?? null;
    if (scope !== 'global' && !element) throw new TypeError(`SF.shortcuts.register(${name}): the ${scope} scope needs an element`);
    const isApple = platform();
    const reserved = new Set(RESERVED.map((one) => shortcutId(parseShortcut(one), isApple)));
    const kept = parsed.filter((one) => reserved.has(shortcutId(one, isApple)));
    if (kept.length === parsed.length) {
      warnOnce(said, `reserved\u0000${name}`, `${name}: ${parsed.map((one) => shortcutId(one, isApple)).join(', ')} is kept by the browser or the system; not registered`);
      return () => false;
    }
    // One id names one action per element: registered again, it moves.
    entries = entries.filter((one) => !(one.id === name && one.element === element));
    const entry = {
      id: name,
      keys: String(keys).trim().replace(/\s*\+\s*/gu, '+').replace(/\s+/gu, ' '),
      parsed,
      handler,
      scope,
      element,
      label: options.label === undefined ? '' : String(options.label),
      group: options.group === undefined ? '' : String(options.group),
      when: typeof options.when === 'function' ? options.when : null,
      overrides: options.overrides === 'browser' ? 'browser' : '',
      repeat: Boolean(options.repeat),
      sequence: ++sequence,
    };
    entries.push(entry);
    listen();
    sayConflicts();
    changed();
    return () => {
      const before = entries.length;
      entries = entries.filter((one) => one !== entry);
      if (entries.length !== before) changed();
      return entries.length !== before;
    };
  }

  /** Takes back every entry of an id, or only the one of `element`. */
  function unregister(id, element) {
    const before = entries.length;
    entries = entries.filter((one) => !(one.id === id && (element === undefined || one.element === element)));
    if (entries.length !== before) changed();
    return entries.length !== before;
  }

  /** The latest entry of an id, without its handler, or null. */
  function get(id) {
    for (let at = entries.length - 1; at >= 0; at -= 1) if (entries[at].id === id) return viewOf(entries[at]);
    return null;
  }

  /** Every entry, in registration order; with {within: node}, those that hold for a key there. */
  function list({within} = {}) {
    const shown = within ? entries.filter((entry) => entry.scope === 'global' || (entry.element && entry.element.contains?.(within))) : entries;
    return shown.map(viewOf);
  }

  // The path a key travels from its target out, through shadow roots.
  function pathOf(event) {
    const path = event.composedPath?.() ?? [];
    if (path.length) return path;
    const out = [];
    for (let node = event.target; node; node = node.parentNode ?? node.host) out.push(node);
    return out;
  }

  // The entries that would take this key, best first.
  function candidates(event) {
    const path = pathOf(event);
    const target = path[0] ?? event.target;
    const field = isEditableTarget(target)
      || Boolean(target?.closest?.('[contenteditable]:not([contenteditable="false"])'));
    const isApple = platform();
    const hits = [];
    for (const entry of entries) {
      const parsed = entry.parsed.find((one) => matchesShortcut(event, one, isApple));
      if (!parsed) continue;
      if (event.repeat && !entry.repeat) continue;
      let depth = path.length + 1;
      if (entry.scope !== 'global') {
        depth = path.indexOf(entry.element);
        if (depth < 0) continue;
      }
      if (field) {
        if (isCharacterShortcut(parsed)) continue;
        if (!isCommandShortcut(parsed) && entry.scope !== 'field') continue;
      }
      hits.push({entry, depth});
    }
    return hits.sort((a, b) => a.depth - b.depth
      || SCOPES.indexOf(a.entry.scope) - SCOPES.indexOf(b.entry.scope)
      || b.entry.sequence - a.entry.sequence).map((hit) => hit.entry);
  }

  /**
   * The document's one listener: runs the best entry for a keydown and
   * answers whether one took it (the key's default is then prevented).
   */
  function handle(event) {
    if (!event || event.type !== 'keydown' || event.defaultPrevented || event.isComposing) return false;
    for (const entry of candidates(event)) {
      if (entry.when && !entry.when(event)) continue;
      const answer = entry.handler(event, viewOf(entry));
      if (answer === false) continue;
      event.preventDefault();
      return true;
    }
    return false;
  }

  /** Runs an action by id as its keys would (a menu entry, a button). */
  function run(id, event) {
    for (let at = entries.length - 1; at >= 0; at -= 1) {
      const entry = entries[at];
      if (entry.id !== id) continue;
      if (entry.when && !entry.when(event)) continue;
      return entry.handler(event, viewOf(entry)) !== false;
    }
    return false;
  }

  /** Calls `watcher` after entries change; answers a function that stops it. */
  function onChange(watcher) {
    if (typeof watcher !== 'function') return () => false;
    watchers.add(watcher);
    return () => watchers.delete(watcher);
  }

  function loadHelp() {
    help ??= import(/* webpackChunkName: "core-shortcuts-help" */ './help.mjs');
    return help;
  }

  /** Opens the help sheet: every entry by group and scope (a lazy chunk). */
  async function openHelp(options = {}) {
    const module = await loadHelp();
    return module.openShortcutsHelp(registry, {document: doc, ...options});
  }

  async function closeHelp() {
    if (!help) return false;
    const module = await help;
    return module.closeShortcutsHelp(doc);
  }

  /**
   * Opts a page in to the help sheet: «?» outside a field and mod+/
   * anywhere open it. Answers a function that takes them back.
   */
  function enableHelp({keys = HELP_KEYS, label, group} = {}) {
    return register(HELP_ID, keys, () => {
      openHelp();
    }, {label: label ?? '', group: group ?? '', overrides: 'browser'});
  }

  const registry = Object.freeze({
    register,
    unregister,
    get,
    list,
    conflicts,
    handle,
    run,
    onChange,
    enableHelp,
    openHelp,
    closeHelp,
    parse: (value) => parseShortcut(value),
    view: (value) => shortcutView(value, platform()),
    format: (value) => formatShortcut(value, platform()),
    aria: (value) => parseShortcuts(value).map((one) => ariaKeyShortcuts(one, platform())).join(' '),
    matches: (event, value) => parseShortcuts(value).some((one) => matchesShortcut(event, one, platform())),
    isApple: () => platform(),
  });
  return registry;
}

/** Puts the page's one registry on SF.shortcuts (core alone calls this). */
export function publishShortcuts(root = globalThis) {
  if (!root || typeof root.document === 'undefined') return null;
  root.SF = root.SF || {};
  if (!root.SF.shortcuts) root.SF.shortcuts = createShortcutRegistry(root.document);
  return root.SF.shortcuts;
}
