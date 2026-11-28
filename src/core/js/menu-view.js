// The navigation base (owner decision C436, normative text
// control/smart-architecture/standard/menu-c436.md): one vocabulary for every
// navigation menu of SIMAI Framework -- sf-menu here, sf-admin-menu in the
// admin set over it -- and the parts both draw the same way: how the written
// view resolves into the drawn one (rules R1-R15), the width step it is
// drawn at, the one Cmd/Ctrl+B of the page and its memory, the rest intent
// a mouse opens layers with, and the reflected state probes and sheets read.
//
// The module holds no element. A tag hands in what it was written with and
// what the page is like now, and draws what resolveMenuView answers. A fix to
// a rule, a timing or the shortcut is made here, once, for both tags (C178:
// fix in the lowest owning layer).
//
// Kept on a shared global where it must be one per page (the shortcut's
// registry, the notes already printed): every Smart bundle carries its own
// copy of this module.
import {breakpointMedia} from './breakpoints.js';
import Preferences from './preferences.js';

// The vocabulary (section 3). Each tag accepts the values it states.
export const MENU_FIRST_LEVELS = Object.freeze(['expanded', 'overlay', 'rail']);
export const MENU_PANELS = Object.freeze(['one', 'two']);
export const MENU_BRANCHES = Object.freeze(['inline', 'flyout', 'drill']);
export const MENU_SIDES = Object.freeze(['start', 'end']);
export const MENU_ADAPT = Object.freeze(['auto', 'none']);
// What the element can reflect beyond the written values.
export const MENU_DRAWN_FIRST_LEVELS = Object.freeze(['expanded', 'overlay', 'rail', 'drawer']);
export const MENU_DRAWN_BRANCHES = Object.freeze(['inline', 'flyout', 'drill', 'column', 'row']);
// The layers sf-menu-toggle names (section 8).
export const MENU_LAYERS = Object.freeze(['overlay', 'drawer', 'flyout', 'panel', 'inline']);
export const MENU_RULES = Object.freeze(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15']);

// Timing (section 7): one rest delay for everything a resting mouse opens,
// and the grace after it leaves the opener and its layer.
export const MENU_REST_DELAY = 300;
export const MENU_CLOSE_GRACE = Object.freeze({overlay: 150, flyout: 300, panel: 500});

// What each rule does, for the console line and the docs.
const RULE_TEXT = Object.freeze({
  R1: 'panels="two" is the admin\'s: drawn as panels="one"',
  R2: 'two panels never stand on top: orientation vertical, side start',
  R3: 'two panels: level 2 is the column, branches ignored',
  R4: 'the top row shows words only: first-level expanded',
  R5: 'the top row draws no first-level icons',
  R6: 'the top row: branches and side ignored, its branches are panels under the item',
  R7: 'a rail cannot unfold in place: branches flyout',
  R8: 'flyouts only with the narrow rail: branches inline',
  R9: 'the documentation tree has no icons: first-level expanded',
  R10: 'tablet, adapt auto: expanded is drawn as overlay',
  R11: 'phone: the menu is a drawer',
  R12: 'phone: no room for a side panel, branches drill',
  R13: 'collapse always: a drawer at every width',
  R14: 'touch: the overlay acts as the rail',
  R15: 'a first-level item without an icon shows its first letter in the rail',
});

const pick = (value, values, fallback) => (values.includes(value) ? value : fallback);

/**
 * The width step a menu is drawn at, by the viewport (media queries, so the
 * static markup follows it with CSS alone): phone under md (44rem), tablet
 * from md up to xl (72rem), desktop from xl.
 */
export function menuStep(view = globalThis) {
  if (breakpointMedia('md', {below: true, view})?.matches === true) return 'phone';
  if (breakpointMedia('xl', {below: true, view})?.matches === true) return 'tablet';
  return 'desktop';
}

/** Calls back on every change of the step; answers the function that stops. */
export function watchMenuStep(callback, view = globalThis) {
  const lists = [breakpointMedia('md', {below: true, view}), breakpointMedia('xl', {below: true, view})].filter(Boolean);
  let last = menuStep(view);
  const run = () => {
    const next = menuStep(view);
    if (next === last) return;
    last = next;
    callback(next);
  };
  for (const list of lists) list.addEventListener?.('change', run);
  return () => {
    for (const list of lists) list.removeEventListener?.('change', run);
  };
}

/**
 * Resolves what a menu was written with into what it draws (section 4). No
 * combination is an error: every one draws a working menu.
 *
 * written: {tag, firstLevel, panels, branches, side, orientation, adapt,
 *           collapse, appearance, written: {firstLevel, branches, side}}
 *   (the inner written flags say which attributes the author set)
 * env:     {step: phone|tablet|desktop, touch, hosted, collapsed,
 *           rowCollapsed, iconless}
 *   hosted: the menu stands in a layer that hosts it (a site header's panel,
 *           a drawer): it draws its drawer content in place, never a second
 *           drawer (resolved ambiguity 3);
 *   collapsed: Cmd/Ctrl+B (or the pin button) holds it in its other form;
 *   rowCollapsed: a top row that does not fit has become its button;
 *   iconless: a first-level item has no icon.
 *
 * Answers {firstLevel, branches, panels, side, orientation, icons, letters,
 * collapsed, resolved: [rule ids]}.
 */
export function resolveMenuView(written = {}, env = {}) {
  const tag = written.tag || 'sf-menu';
  const admin = tag === 'sf-admin-menu';
  const set = written.written || {};
  const step = pick(env.step, ['phone', 'tablet', 'desktop'], 'desktop');
  const resolved = [];
  const hit = (id) => {
    if (!resolved.includes(id)) resolved.push(id);
  };
  let panels = pick(written.panels, MENU_PANELS, admin ? 'two' : 'one');
  let orientation = pick(written.orientation, ['vertical', 'horizontal'], 'vertical');
  let side = pick(written.side, MENU_SIDES, 'start');
  let firstLevel = pick(written.firstLevel, MENU_FIRST_LEVELS, admin ? 'overlay' : 'expanded');
  let branches = pick(written.branches, MENU_BRANCHES, 'inline');
  const collapse = pick(written.collapse, ['auto', 'always', 'narrow', 'none'], 'auto');
  const adapt = pick(written.adapt, MENU_ADAPT, 'auto');
  const appearance = written.appearance || 'default';
  let icons = true;
  let collapsed = false;

  // R1: two panels are the admin's.
  if (!admin && panels === 'two') {
    panels = 'one';
    hit('R1');
  }
  // R2: two panels never on top.
  if (panels === 'two' && orientation === 'horizontal') {
    orientation = 'vertical';
    side = 'start';
    hit('R2');
  }
  const horizontal = orientation === 'horizontal';
  if (horizontal) {
    // R4: the top row shows words only.
    if (firstLevel !== 'expanded') {
      firstLevel = 'expanded';
      hit('R4');
    }
    // R5: no first-level icons in the row (only when there are icons to drop).
    icons = false;
    if (env.rowIcons) hit('R5');
    // R6: branches and side of a row are its panels under the item.
    if ((set.branches && branches !== 'inline') || (set.side && side !== 'start')) hit('R6');
    branches = 'row';
    side = 'start';
  } else if (panels === 'two') {
    // R3: level 2 is the column.
    if (set.branches) hit('R3');
    branches = 'column';
  }

  // R13: hidden behind a «Меню» button at every width; R11: the phone. A
  // menu a layer hosts draws its content in place (no second drawer), and an
  // explicit collapse none keeps the column on a phone (resolved ambiguity 1).
  let drawer = false;
  if (!env.hosted) {
    if (collapse === 'always') {
      drawer = true;
      hit('R13');
    } else if (step === 'phone' && (horizontal ? env.rowCollapsed === true : collapse !== 'none')) {
      drawer = true;
      hit('R11');
    }
  }

  if (drawer) {
    firstLevel = 'drawer';
    // R12: no room for a side panel; two panels go inside.
    if (branches === 'flyout' || branches === 'column') {
      branches = 'drill';
      hit('R12');
    } else if (branches === 'row') {
      branches = 'inline';
    }
  } else if (!horizontal) {
    // R9: the documentation tree keeps its words.
    if (appearance === 'documentation-tree' && firstLevel !== 'expanded') {
      firstLevel = 'expanded';
      hit('R9');
    }
    // R10: the tablet keeps the content's room (R9 has fixed the tree).
    if (step === 'tablet' && adapt === 'auto' && firstLevel === 'expanded' && !resolved.includes('R9') && appearance !== 'documentation-tree' && !env.hosted) {
      firstLevel = 'overlay';
      hit('R10');
    }
    // Cmd/Ctrl+B and the pin button: the other form of the view.
    if (env.collapsed && appearance !== 'documentation-tree') {
      collapsed = true;
      firstLevel = firstLevel === 'expanded' ? 'rail' : 'expanded';
    }
    // R14: no hover on touch.
    if (env.touch && firstLevel === 'overlay') {
      firstLevel = 'rail';
      hit('R14');
    }
    if (branches !== 'column') {
      // R7: a rail cannot unfold in place.
      if (firstLevel === 'rail' && branches !== 'flyout') {
        branches = 'flyout';
        hit('R7');
      } else if (firstLevel !== 'rail' && branches === 'flyout') {
        // R8: flyouts only with the narrow rail.
        branches = 'inline';
        hit('R8');
      }
      // R12 holds on a phone column kept by collapse none as well.
      if (step === 'phone' && branches === 'flyout') {
        branches = 'drill';
        hit('R12');
      }
    }
  }
  // R15: the rail stays one width.
  const letters = (firstLevel === 'rail' || firstLevel === 'overlay') && env.iconless === true;
  if (letters) hit('R15');
  return {firstLevel, branches, panels, side, orientation, icons, letters, collapsed, resolved};
}

// One console.info line per element and rule, once, naming the rule and the
// fallback (section 3.1). The element keeps which it has printed.
const printed = new WeakMap();
export function noteMenuResolution(element, ids = [], tag = element?.localName || 'sf-menu') {
  if (!element || !ids.length) return;
  let seen = printed.get(element);
  if (!seen) {
    seen = new Set();
    printed.set(element, seen);
  }
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const name = element.id ? `#${element.id}` : '';
    console.info(`${tag}${name}: ${id}, ${RULE_TEXT[id] || 'resolved'} (C436)`);
  }
}

/** The words of a rule, for docs and probes. */
export function menuRuleText(id) {
  return RULE_TEXT[id] || '';
}

/**
 * Writes the reflected state on the host (section 3.1) and answers whether
 * anything changed.
 */
export function reflectMenuView(element, view) {
  if (!element) return false;
  const values = {
    'data-first-level': view.firstLevel,
    'data-branches': view.branches,
    'data-side': view.side,
    'data-panels': view.panels,
    'data-collapsed': view.collapsed ? 'true' : 'false',
    'data-resolved': (view.resolved || []).join(' '),
  };
  let changed = false;
  for (const [name, value] of Object.entries(values)) {
    if (element.getAttribute(name) === value) continue;
    element.setAttribute(name, value);
    changed = true;
  }
  return changed;
}

/** Whether two views draw the same. */
export function sameMenuView(a, b) {
  if (!a || !b) return false;
  return a.firstLevel === b.firstLevel && a.branches === b.branches && a.panels === b.panels && a.side === b.side
    && a.collapsed === b.collapsed && (a.resolved || []).join(' ') === (b.resolved || []).join(' ');
}

// --- Cmd/Ctrl+B, one menu per document (section 6) -----------------------

function shortcutState(doc = globalThis.document) {
  const root = globalThis.SF = globalThis.SF || {};
  if (!(root.__menuShortcuts instanceof Map)) Object.defineProperty(root, '__menuShortcuts', {value: new Map(), configurable: true});
  let state = root.__menuShortcuts.get(doc);
  if (!state) {
    state = {menus: new Map(), bound: false};
    root.__menuShortcuts.set(doc, state);
  }
  return state;
}

const isMac = () => {
  const nav = globalThis.navigator;
  const platform = nav?.userAgentData?.platform || nav?.platform || '';
  return /mac|iphone|ipad/iu.test(platform);
};

/** Whether a key press is the menu shortcut: Cmd+B on macOS (Ctrl+B too), Ctrl+B elsewhere. */
export function isMenuShortcut(event) {
  if (!event || event.altKey || event.shiftKey) return false;
  if (String(event.key).toLowerCase() !== 'b' && event.code !== 'KeyB') return false;
  return isMac() ? event.metaKey || event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** Whether a node takes text: there Cmd/Ctrl+B is bold. */
export function isEditableTarget(node) {
  const element = node?.nodeType === 1 ? node : node?.parentElement;
  if (!element) return false;
  if (element.closest?.('input, textarea, select')) return true;
  return Boolean(element.isContentEditable || element.closest?.('[contenteditable]:not([contenteditable="false"])'));
}

// Inside a layer that hosts navigation: there the page's menu does not react.
const HOSTING = '[data-sf-drawer-panel], [data-sf-modal-panel], dialog, [role="dialog"], .sf-site-header-panel, [data-sf-menu-drawer]';

/** The one menu of the document that reacts to the shortcut now, or null. */
export function menuShortcutOwner(doc = globalThis.document) {
  const {menus} = shortcutState(doc);
  const candidates = [...menus.entries()]
    .filter(([element, entry]) => element.isConnected && entry.accepts())
    .sort(([a, one], [b, two]) => {
      if (one.priority !== two.priority) return two.priority - one.priority;
      // Document order.
      return a.compareDocumentPosition(b) & 4 ? -1 : 1;
    });
  for (const [element] of candidates) {
    if (element.parentElement?.closest?.(HOSTING)) continue;
    return element;
  }
  return null;
}

function bindShortcut(doc, state) {
  if (state.bound) return;
  state.bound = true;
  doc.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || !isMenuShortcut(event)) return;
    if (isEditableTarget(event.target) || isEditableTarget(doc.activeElement)) return;
    const owner = menuShortcutOwner(doc);
    if (!owner) return;
    const entry = state.menus.get(owner);
    event.preventDefault();
    entry.toggle({source: 'user', via: 'shortcut'});
  });
}

/**
 * Registers a menu for Cmd/Ctrl+B. entry: {priority (sf-admin-menu 1,
 * sf-menu 0), accepts() (a vertical menu now), toggle({source})}. Answers the
 * function that leaves.
 */
export function registerMenuShortcut(element, entry = {}) {
  const doc = element?.ownerDocument || globalThis.document;
  if (!element || !doc) return () => {};
  const state = shortcutState(doc);
  state.menus.set(element, {priority: 0, accepts: () => true, toggle: () => {}, ...entry});
  bindShortcut(doc, state);
  return () => {
    if (state.menus.get(element)?.toggle === entry.toggle) state.menus.delete(element);
  };
}

// --- Memory (section 6) ----------------------------------------------------

const MEMORY_VERSION = 1;

function preferences() {
  return globalThis.SF?.Preferences || Preferences;
}

/** The key sf-menu keeps a remember name under. Empty name: none. */
export function menuMemoryKey(name, tag = 'sf-menu') {
  const clean = String(name ?? '').trim();
  return clean ? `${tag}/${clean}` : '';
}

/**
 * The kept collapsed state for a remember name, or null. A kept value whose
 * `from` is not the written first level is dropped: a product that changes
 * its default is not overridden by an old flip.
 */
export function readMenuMemory(name, from, tag = 'sf-menu') {
  const key = menuMemoryKey(name, tag);
  if (!key) return null;
  const value = preferences().read(key);
  if (!value || typeof value !== 'object' || value.v !== MEMORY_VERSION || typeof value.collapsed !== 'boolean') return null;
  if (value.from !== from) {
    preferences().remove(key);
    return null;
  }
  return value.collapsed;
}

export function writeMenuMemory(name, collapsed, from, tag = 'sf-menu') {
  const key = menuMemoryKey(name, tag);
  if (!key) return false;
  return preferences().write(key, {v: MEMORY_VERSION, collapsed: Boolean(collapsed), from});
}

// --- Rest intent (section 7) -------------------------------------------------

/**
 * A mouse resting on an opener: open() after `delay` while it stays inside,
 * close() after `grace` once it has left every root. Touch and pen never open
 * by resting (R14, decided per pointer event). A sweep that leaves before the
 * delay opens nothing.
 *
 * roots(): the elements that count as inside (the opener and its layer).
 * Answers {destroy(), cancel(), opening()}.
 */
// The input in use over an element (C436 R14): a press or a move of a touch
// or a pen is touch, a mouse move or press is a mouse. A touch's own moves
// say nothing new. Answers the stop.
export function watchPointerKind(element, change) {
  const listen = (event) => {
    const touch = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (event.type === 'pointermove' && touch) return;
    change(touch);
  };
  for (const type of ['pointerdown', 'pointermove']) element.addEventListener(type, listen, true);
  return () => {
    for (const type of ['pointerdown', 'pointermove']) element.removeEventListener(type, listen, true);
  };
}

export function watchRestIntent({roots, open, close, delay = MENU_REST_DELAY, grace = MENU_CLOSE_GRACE.overlay, isOpen = () => false, allowed = () => true}) {
  let openTimer = 0;
  let closeTimer = 0;
  const inside = (node) => node instanceof Node && roots().some((root) => root?.contains(node));
  const clear = () => {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    openTimer = 0;
    closeTimer = 0;
  };
  const over = (event) => {
    if (event.pointerType !== 'mouse' || !inside(event.target)) return;
    clearTimeout(closeTimer);
    closeTimer = 0;
    if (isOpen() || openTimer || !allowed()) return;
    openTimer = setTimeout(() => {
      openTimer = 0;
      if (allowed()) open();
    }, delay);
  };
  const out = (event) => {
    if (event.pointerType !== 'mouse') return;
    if (inside(event.relatedTarget)) return;
    if (!inside(event.target)) return;
    clearTimeout(openTimer);
    openTimer = 0;
    if (!isOpen() || closeTimer) return;
    closeTimer = setTimeout(() => {
      closeTimer = 0;
      close();
    }, grace);
  };
  const doc = globalThis.document;
  doc.addEventListener('pointerover', over, true);
  doc.addEventListener('pointerout', out, true);
  return {
    cancel: clear,
    opening: () => Boolean(openTimer),
    destroy() {
      clear();
      doc.removeEventListener('pointerover', over, true);
      doc.removeEventListener('pointerout', out, true);
    },
  };
}

const MenuView = Object.freeze({
  resolve: resolveMenuView,
  step: menuStep,
  rules: MENU_RULES,
  ruleText: menuRuleText,
  restDelay: MENU_REST_DELAY,
  closeGrace: MENU_CLOSE_GRACE,
  shortcutOwner: menuShortcutOwner,
});

// Imported by the tags that draw navigation (sf-menu, and sf-admin-menu in
// the admin set); not published on SF: no page calls it.
export default MenuView;
