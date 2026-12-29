
import registerComponent from '../../register-helper';
import BundledPosition from '../../../core/js/position.js';
import {anchorFloating} from '../../../core/js/float-anchor.js';
import { partId } from '../../../core/js/instance-path.js';
import { surfaceShortcut, writeTriggerKeyShortcuts } from './_keyshortcuts.js';
import { repeatsName, triggerName, tooltipText } from './_name-repeat.js';

// Prefer the helper Core published; an isolated bundle uses its own copy.
const positioning = () => globalThis.SF?.Position || BundledPosition;
const ARROW_CLASS = /(?:^|\s)sf-tooltip--arrow-([a-z-]+)/;
// The arrow names the tooltip side: a bottom arrow points down at the trigger,
// so the tooltip sits above it. Flipping swaps to the mirrored arrow.
const ARROW_FLIP = {
  'bottom-center': 'top-center', 'top-center': 'bottom-center',
  'bottom-inline-start': 'top-inline-start', 'top-inline-start': 'bottom-inline-start',
  'bottom-inline-end': 'top-inline-end', 'top-inline-end': 'bottom-inline-end',
  'inline-start': 'inline-end', 'inline-end': 'inline-start',
  'bottom-left': 'top-left', 'top-left': 'bottom-left',
  'bottom-right': 'top-right', 'top-right': 'bottom-right',
  left: 'right', right: 'left',
};

function arrowPlacement(arrow, rtl) {
  const start = rtl ? 'end' : 'start';
  const end = rtl ? 'start' : 'end';
  switch (arrow) {
    case 'bottom-center': return {side: 'block-start', align: 'center'};
    case 'top-center': return {side: 'block-end', align: 'center'};
    case 'bottom-inline-start': return {side: 'block-start', align: 'start'};
    case 'bottom-inline-end': return {side: 'block-start', align: 'end'};
    case 'top-inline-start': return {side: 'block-end', align: 'start'};
    case 'top-inline-end': return {side: 'block-end', align: 'end'};
    case 'inline-end': return {side: 'inline-start', align: 'center'};
    case 'inline-start': return {side: 'inline-end', align: 'center'};
    // Legacy physical arrows keep their visual side in either direction.
    case 'bottom-left': return {side: 'block-start', align: start};
    case 'bottom-right': return {side: 'block-start', align: end};
    case 'top-left': return {side: 'block-end', align: start};
    case 'top-right': return {side: 'block-end', align: end};
    case 'left': return {side: rtl ? 'inline-start' : 'inline-end', align: 'center'};
    case 'right': return {side: rtl ? 'inline-end' : 'inline-start', align: 'center'};
    default: return {side: 'block-end', align: 'center'};
  }
}

const tooltipInstances = new WeakMap();

// The tooltip kind of C59 (owner decision 2026-11-11, research
// control/research/2026-11-11-popover.md): a pointer resting on a trigger
// opens its tooltip after 0.5 s, so a pointer crossing a toolbar does not pop
// one on every button; once a tooltip shows, its neighbours open at once --
// while one is open and for 300 ms after the last one closed. Keyboard focus
// opens it at once. On a touch screen, where nothing hovers, a long press
// (held 0.5 s) shows it; it stays while the finger is down and 1.5 s after.
// Times, not lengths: the Framework has no delay tokens (sf-menu's hover
// delays are written the same way, C30).
const OPEN_DELAY = 500;
const GROUP_WINDOW = 300;
const TOUCH_SHOWN = 1500;
// The group is page-wide: every bundle that carries this controller counts on
// one shared record, not on a module-scope one of its own.
const GROUP = Symbol.for('sf.tooltip.group');
const group = () => globalThis[GROUP] || (globalThis[GROUP] = {open: 0, closedAt: -Infinity});
// The triggers whose focus came before their tooltip was linked: a part that
// measures its name at the start of a frame (sf-reference-link 1.4.2) puts its
// link here, and the controller answers that focus when it links it. Any
// other trigger that gets a tooltip under the focus shows none, as before.
const FOCUSED_FIRST = Symbol.for('sf.tooltip.focused-first');
const now = () => globalThis.performance?.now?.() ?? Date.now();
const warm = () => group().open > 0 || now() - group().closedAt < GROUP_WINDOW;

// Whether the focus shows (the platform's :focus-visible); where the selector
// is unknown, the focus counts as shown, as before.
function focusVisible(element) {
  try {
    return element?.matches?.(':focus-visible') !== false;
  } catch {
    return true;
  }
}
// At most two lines (owner decision C160 (2)), the whole tooltip's: the
// sheet cuts the text after its second line, or a text and its supporting
// text after one line each; the console says once per page which tooltip
// was cut, so the page moves the explanation to a «?» beside the control
// (sf-help-mark). The supporting text was not counted: a line and three
// lines under it showed four, unsaid. Shared across bundles, as the group.
const CUT_SAID = Symbol.for('sf.tooltip.cut-said');
function sayCut(surface, trigger) {
  const parts = [...surface.querySelectorAll('.sf-tooltip-text, .sf-tooltip-supporting-text')];
  if (!parts.some((part) => part.scrollHeight > part.clientHeight + 1)) return;
  if (globalThis[CUT_SAID]) return;
  globalThis[CUT_SAID] = true;
  const words = parts.map((part) => part.textContent).join(' ').replace(/\s+/gu, ' ').trim();
  globalThis.console?.warn?.(`[SIMAI Framework] tooltip: «${words.slice(0, 60)}${words.length > 60 ? '…' : ''}» (${trigger.closest?.('[id]')?.id ? `#${trigger.closest('[id]').id}` : trigger.localName}) is longer than two lines and was cut. A tooltip names a control; an explanation goes to a «?» beside it (sf-help-mark), decision C160.`);
}
const TRIGGER_SELECTOR = '[data-tooltip]';
const SURFACE_SELECTOR = '.sf-tooltip, sf-tooltip';

function descriptionTokens(trigger) {
  return (trigger.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter(Boolean);
}

class SfTooltipController {
  static componentName = 'Tooltip';

  constructor(trigger) {
    this.trigger = trigger;
    this.anchor = trigger?.closest?.('.sf-tooltip-anchor') || null;
    this.surface = null;
    this.pointerInside = false;
    this.focusInside = false;
    this.dismissed = false;
    this.originalDescription = null;
    this.authorDescribed = false;
    this.originalRole = null;
    this.originalHidden = false;
    this.onPointerEnter = this.handlePointerEnter.bind(this);
    this.onPointerLeave = this.handlePointerLeave.bind(this);
    this.onFocusIn = this.handleFocusIn.bind(this);
    this.onFocusOut = this.handleFocusOut.bind(this);
    this.onPress = this.handlePress.bind(this);
    this.onPointerDown = this.handlePointerDown.bind(this);
    this.onTouchEnd = this.handleTouchEnd.bind(this);
    this.onClickCapture = this.handleClickCapture.bind(this);
    this.onContextMenu = this.handleContextMenu.bind(this);
    this.openTimer = 0;
    this.touchTimer = 0;
    this.touchHold = false;
    this.touchShown = false;
    this.swallowClick = false;
    this.onDocumentKeydown = this.handleDocumentKeydown.bind(this);
  }

  resolveSurface() {
    const reference = this.trigger?.getAttribute?.('data-tooltip')?.trim();
    if (reference) {
      const candidate = this.trigger.ownerDocument.getElementById(reference);
      return candidate?.matches?.(SURFACE_SELECTOR) ? candidate : null;
    }

    if (!this.anchor) return null;
    return [...this.anchor.children].find(
      (child) => child !== this.trigger && child.matches?.(SURFACE_SELECTOR),
    ) || null;
  }

  init() {
    if (!this.trigger || tooltipInstances.has(this.trigger)) return;

    this.surface = this.resolveSurface();
    if (!this.surface) return;

    // A path id (standard 1.3.8 §7.1.1, simai/ui-source#41), not a module
    // counter: the trigger's path -- its id, else its place among the page's
    // [data-tooltip] triggers, which no id written here moves -- and the local
    // name tooltip.
    if (!this.surface.id) {
      const doc = this.trigger.ownerDocument;
      const path = this.trigger.id
        ? `page/${this.trigger.id}`
        : `data-tooltip[${[...doc.querySelectorAll(TRIGGER_SELECTOR)].indexOf(this.trigger) + 1}]`;
      this.surface.id = partId(path, 'tooltip');
    }

    this.originalDescription = this.trigger.getAttribute('aria-describedby');
    // An id the author gave the tooltip is part of the host contract
    // (coordinator decision 2026-12-01 on C160): the page's aria-describedby
    // may point to it, and a reference the author wrote stays, even when the
    // words repeat the trigger's name. Only the link this controller adds is
    // taken back for a repeated name.
    this.authorDescribed = descriptionTokens(this.trigger).includes(this.surface.id);
    this.originalRole = this.surface.getAttribute('role');
    this.originalHidden = this.surface.hidden;

    this.syncDescription();
    this.trigger.setAttribute('data-tooltip', this.surface.id);
    this.surface.setAttribute('role', 'tooltip');
    // A shortcut the tooltip shows is said on the trigger (KB-4).
    writeTriggerKeyShortcuts(this.trigger, surfaceShortcut(this.surface));
    this.surface.hidden = true;
    this.surface.classList.remove('active');

    const pointerRoot = this.anchor || this.trigger;
    pointerRoot.addEventListener('pointerenter', this.onPointerEnter);
    pointerRoot.addEventListener('pointerleave', this.onPointerLeave);
    this.trigger.addEventListener('focusin', this.onFocusIn);
    this.trigger.addEventListener('focusout', this.onFocusOut);
    this.trigger.addEventListener('pointerdown', this.onPointerDown);
    this.trigger.addEventListener('pointerup', this.onTouchEnd);
    this.trigger.addEventListener('pointercancel', this.onTouchEnd);
    this.trigger.addEventListener('click', this.onClickCapture, true);
    this.trigger.addEventListener('click', this.onPress);
    this.trigger.addEventListener('contextmenu', this.onContextMenu);
    tooltipInstances.set(this.trigger, this);
    if (globalThis[FOCUSED_FIRST]?.delete(this.trigger) && this.trigger.ownerDocument.activeElement === this.trigger) this.handleFocusIn();
  }

  // A tooltip that only repeats the trigger's name -- the usual case for an
  // icon-only button -- is not its description too, or a screen reader says
  // the name twice (docs trial 4, 2026-10-15); nor is one whose words stand
  // whole inside the name: «Повторить» on a button named «Повторить
  // Отчёт.xlsx» (2026-11-16). The tooltip is still shown. Read when the link
  // is made and again when the tooltip opens, as the name or the words may
  // have changed since.
  syncDescription() {
    if (!this.trigger || !this.surface) return;
    const descriptions = new Set(descriptionTokens(this.trigger));
    if (this.authorDescribed) descriptions.add(this.surface.id);
    else if (repeatsName(triggerName(this.trigger, this.surface), tooltipText(this.surface))) descriptions.delete(this.surface.id);
    else descriptions.add(this.surface.id);
    const value = [...descriptions].join(' ');
    if (value) {
      if (this.trigger.getAttribute('aria-describedby') !== value) this.trigger.setAttribute('aria-describedby', value);
    } else if (this.trigger.hasAttribute('aria-describedby')) {
      this.trigger.removeAttribute('aria-describedby');
    }
  }

  destroy() {
    if (!this.trigger || !this.surface) return;
    this.stopPosition();

    const pointerRoot = this.anchor || this.trigger;
    pointerRoot.removeEventListener('pointerenter', this.onPointerEnter);
    pointerRoot.removeEventListener('pointerleave', this.onPointerLeave);
    this.trigger.removeEventListener('focusin', this.onFocusIn);
    this.trigger.removeEventListener('focusout', this.onFocusOut);
    this.trigger.removeEventListener('pointerdown', this.onPointerDown);
    this.trigger.removeEventListener('pointerup', this.onTouchEnd);
    this.trigger.removeEventListener('pointercancel', this.onTouchEnd);
    this.trigger.removeEventListener('click', this.onClickCapture, true);
    this.trigger.removeEventListener('click', this.onPress);
    this.trigger.removeEventListener('contextmenu', this.onContextMenu);
    this.clearTimers();
    this.trigger.ownerDocument.removeEventListener(
      'keydown',
      this.onDocumentKeydown,
    );

    writeTriggerKeyShortcuts(this.trigger, '');
    if (this.originalDescription === null) {
      this.trigger.removeAttribute('aria-describedby');
    } else {
      this.trigger.setAttribute('aria-describedby', this.originalDescription);
    }
    if (this.originalRole === null) {
      this.surface.removeAttribute('role');
    } else {
      this.surface.setAttribute('role', this.originalRole);
    }
    if (!this.surface.hidden) this.leaveGroup();
    this.surface.hidden = this.originalHidden;
    this.surface.classList.remove('active');
    tooltipInstances.delete(this.trigger);
  }

  clearTimers() {
    clearTimeout(this.openTimer);
    clearTimeout(this.touchTimer);
    this.openTimer = 0;
    this.touchTimer = 0;
  }

  // A pointer resting on the trigger: the tooltip after OPEN_DELAY, or at once
  // while the group is warm (a neighbour shows, or closed a moment ago).
  handlePointerEnter(event) {
    if (event.pointerType === 'touch') return;
    this.pointerInside = true;
    if (this.dismissed || !this.surface?.hidden) return;
    if (warm()) {
      this.open();
      return;
    }
    clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => {
      this.openTimer = 0;
      if (this.pointerInside && !this.dismissed) this.open();
    }, OPEN_DELAY);
  }

  // The pointer leaves: the tooltip goes unless keyboard focus holds it. A
  // focus a press left (not :focus-visible) does not, and the next hover
  // shows the tooltip again.
  handlePointerLeave(event) {
    // A finger lifted leaves too; the long press keeps its own time.
    if (event?.pointerType === 'touch') return;
    clearTimeout(this.openTimer);
    this.openTimer = 0;
    this.pointerInside = false;
    const active = this.trigger.ownerDocument.activeElement;
    if (!this.focusInside || !focusVisible(active)) {
      this.dismissed = false;
      this.close();
    }
  }

  // Keyboard focus only (:focus-visible): the focus a mouse press leaves on a
  // button is not a reason to describe it, and a tooltip that rose after a
  // click stayed over what the click opened (owner, 2026-11-09).
  handleFocusIn(event) {
    this.focusInside = true;
    if (this.touchHold || this.touchShown) return;
    if (!this.dismissed && focusVisible(event?.target ?? this.trigger)) this.open();
  }

  // A press on the trigger -- a pointer, or Enter or Space that click it --
  // hides the tooltip; it stays hidden until the pointer leaves and the focus
  // goes. A pointer press comes before the focus it gives, so that focus
  // does not show it either.
  handlePress() {
    clearTimeout(this.openTimer);
    this.openTimer = 0;
    this.dismissed = true;
    this.close();
  }

  // A finger: a tap is a press (it hides the tooltip, as a mouse press does);
  // held for OPEN_DELAY it is a long press, which shows the tooltip instead.
  handlePointerDown(event) {
    if (event.pointerType !== 'touch') {
      this.handlePress();
      return;
    }
    this.clearTimers();
    this.swallowClick = false;
    this.touchHold = true;
    if (this.touchShown) {
      this.touchShown = false;
      this.close();
    }
    this.touchTimer = setTimeout(() => {
      this.touchTimer = 0;
      if (!this.touchHold) return;
      this.touchShown = true;
      this.dismissed = false;
      this.open();
    }, OPEN_DELAY);
  }

  // The finger lifts (or the browser takes the touch for a scroll): a tooltip
  // the long press showed stays TOUCH_SHOWN more, and the click the release
  // may still send is not a press of the trigger.
  handleTouchEnd(event) {
    if (event.pointerType !== 'touch' || !this.touchHold) return;
    this.touchHold = false;
    clearTimeout(this.touchTimer);
    this.touchTimer = 0;
    if (!this.touchShown) return;
    if (event.type === 'pointerup') {
      this.swallowClick = true;
      setTimeout(() => { this.swallowClick = false; }, GROUP_WINDOW);
    }
    this.touchTimer = setTimeout(() => {
      this.touchTimer = 0;
      this.touchShown = false;
      this.close();
    }, TOUCH_SHOWN);
  }

  handleClickCapture(event) {
    if (!this.swallowClick) return;
    this.swallowClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // The browser's own long-press menu would cover the tooltip.
  handleContextMenu(event) {
    if (this.touchHold || this.touchShown) event.preventDefault();
  }

  handleFocusOut() {
    Promise.resolve().then(() => {
      this.focusInside = this.anchor
        ? this.anchor.contains(this.trigger.ownerDocument.activeElement)
        : this.trigger === this.trigger.ownerDocument.activeElement;
      if (!this.focusInside && !this.pointerInside) {
        this.dismissed = false;
        this.close();
      }
    });
  }

  handleDocumentKeydown(event) {
    if (event.key !== 'Escape' || this.surface?.hidden) return;
    this.dismissed = true;
    this.close();
  }

  leaveGroup() {
    const shared = group();
    shared.open = Math.max(0, shared.open - 1);
    shared.closedAt = now();
  }

  open() {
    // The surface was replaced or taken out after the link was made (a page
    // that redrew the tooltip with new text): link the trigger again, so the
    // new surface is the one shown and not the cached old one.
    if (this.surface && !this.surface.isConnected) {
      const trigger = this.trigger;
      this.destroy();
      relinkTrigger(trigger)?.open();
      return;
    }
    if (!this.surface || !this.surface.hidden) return;
    // A trigger whose menu or panel is open (aria-expanded="true") shows no
    // tooltip: it stood over the open menu and covered its first item when
    // the pointer stayed on «⋯» after the press (group builds 14 and 15,
    // sf-bulk-actions; the link the first press made had not seen it).
    if (expandedTrigger(this.trigger)) return;
    clearTimeout(this.openTimer);
    this.openTimer = 0;
    this.syncDescription();
    group().open += 1;
    this.surface.hidden = false;
    this.surface.classList.add('active');
    this.startPosition();
    sayCut(this.surface, this.trigger);
    this.trigger.ownerDocument.addEventListener(
      'keydown',
      this.onDocumentKeydown,
    );
  }

  // Shared Framework geometry (SF.Position): the arrow chooses the side, the
  // tooltip flips (with a mirrored arrow) and shifts inside the viewport.
  startPosition() {
    this.stopPosition();
    const reference = this.anchor || this.trigger;
    // A Smart <sf-tooltip> host has no box of its own (display: contents); the
    // rendered .sf-tooltip inside it is what gets positioned.
    const box = this.surface.localName === 'sf-tooltip'
      ? this.surface.querySelector('.sf-tooltip')
      : this.surface;
    if (!box) return;
    const tail = box.matches('[class*="sf-tooltip--arrow-"]')
      ? box
      : box.querySelector('[class*="sf-tooltip--arrow-"]');
    const arrow = tail?.className.match(ARROW_CLASS)?.[1] || 'none';
    const rtl = getComputedStyle(reference).direction === 'rtl';
    const {side, align} = arrowPlacement(arrow, rtl);
    // With a tail, the tail's point keeps --sf-space-1/4 from the trigger
    // (--sf-tooltip--tail-gap): the half side it stood at let the point
    // reach 2 px into the trigger.
    const offset = arrow === 'none'
      ? 'var(--sf-space-1\\/4)'
      : positioning().resolveLength('var(--sf-tooltip--tail-gap)', tail);
    const translate = [box.style.getPropertyValue('translate'), box.style.getPropertyPriority('translate')];
    const tailNode = tail?.querySelector('.sf-tooltip-tail') || null;
    const tailTranslate = tailNode ? [tailNode.style.getPropertyValue('translate'), tailNode.style.getPropertyPriority('translate')] : null;
    // The static layout centres with translate; anchored coordinates are exact.
    box.style.translate = 'none';
    let shown = arrow;
    const anchor = anchorFloating(reference, box, {
      side, align, offset, fitHeight: false,
      onPosition: ({side: actual}) => {
        if (!tail || arrow === 'none') return;
        const next = actual === side ? arrow : (ARROW_FLIP[arrow] || arrow);
        if (next !== shown) {
          tail.classList.replace(`sf-tooltip--arrow-${shown}`, `sf-tooltip--arrow-${next}`);
          shown = next;
        }
        // A shifted tooltip keeps its tail on the trigger: centred tails move by
        // the shift, limited so they stay clear of the rounded corners.
        if (!tailNode || !/center|^inline-|^left$|^right$/.test(shown)) return;
        const target = reference.getBoundingClientRect();
        const own = box.getBoundingClientRect();
        const vertical = actual === 'block-start' || actual === 'block-end';
        const corner = positioning().resolveLength('var(--sf-tooltip-tail-corner-offset)', tail);
        const limit = Math.max(0, (vertical ? own.width : own.height) / 2 - corner);
        const delta = vertical
          ? (target.left + target.width / 2) - (own.left + own.width / 2)
          : (target.top + target.height / 2) - (own.top + own.height / 2);
        const move = Math.max(-limit, Math.min(limit, delta));
        tailNode.style.translate = vertical ? `${move}px 0` : `0 ${move}px`;
      },
    });
    this.position = {anchor, box, tail, tailNode, tailTranslate, arrow, translate, shown: () => shown};
  }

  stopPosition() {
    if (!this.position) return;
    const {anchor, box, tail, tailNode, tailTranslate, arrow, translate} = this.position;
    anchor.stop();
    if (tailNode) {
      if (tailTranslate[0]) tailNode.style.setProperty('translate', tailTranslate[0], tailTranslate[1]);
      else tailNode.style.removeProperty('translate');
    }
    const shown = this.position.shown();
    if (tail && shown !== arrow) tail.classList.replace(`sf-tooltip--arrow-${shown}`, `sf-tooltip--arrow-${arrow}`);
    if (translate[0]) box.style.setProperty('translate', translate[0], translate[1]);
    else box.style.removeProperty('translate');
    this.position = null;
  }

  close() {
    if (!this.surface) return;
    clearTimeout(this.openTimer);
    this.openTimer = 0;
    if (!this.surface.hidden) this.leaveGroup();
    this.stopPosition();
    this.surface.hidden = true;
    this.surface.classList.remove('active');
    this.trigger.ownerDocument.removeEventListener(
      'keydown',
      this.onDocumentKeydown,
    );
  }
}

// The trigger has opened what it controls: a menu, a list, a panel.
function expandedTrigger(trigger) {
  return trigger?.getAttribute?.('aria-expanded') === 'true';
}

// A trigger linked again: its old link (listeners, aria-describedby, the
// cached surface) undone, and a new one made if it still names a surface.
function relinkTrigger(trigger) {
  tooltipInstances.get(trigger)?.destroy();
  if (!trigger.isConnected || !trigger.hasAttribute('data-tooltip')) return null;
  new SfTooltipController(trigger).init();
  return tooltipInstances.get(trigger) || null;
}

// data-tooltip removed: the link goes -- no tooltip on hover or focus, the
// listeners off, aria-describedby back to the page's own. Changed to name
// another surface: the trigger is linked to that one, so the new text shows.
// The controller writes the surface's id into data-tooltip itself; that
// write, which names the surface already linked, changes nothing.
function syncTooltipAttribute(trigger) {
  if (!(trigger instanceof HTMLElement)) return;
  const instance = tooltipInstances.get(trigger);
  // Its menu opened while the tooltip showed: the tooltip goes.
  if (expandedTrigger(trigger)) instance?.close();
  if (!trigger.hasAttribute('data-tooltip')) {
    instance?.destroy();
    return;
  }
  const reference = trigger.getAttribute('data-tooltip').trim();
  if (instance && instance.surface?.isConnected && reference === instance.surface.id) return;
  relinkTrigger(trigger);
}

function initTooltipTriggers(root = document) {
  if (!root?.querySelectorAll) return;

  if (root.matches?.(TRIGGER_SELECTOR)) {
    new SfTooltipController(root).init();
  }
  root.querySelectorAll(TRIGGER_SELECTOR).forEach((trigger) => {
    if (!tooltipInstances.has(trigger)) {
      new SfTooltipController(trigger).init();
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initTooltipTriggers(), {
    once: true,
  });
} else {
  initTooltipTriggers();
}

if (typeof MutationObserver !== 'undefined') {
  const observer = new MutationObserver((mutations) => {
    let retryDocument = false;

    mutations.forEach((mutation) => {
      if (mutation.type === 'attributes') {
        syncTooltipAttribute(mutation.target);
        return;
      }
      mutation.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;
        initTooltipTriggers(node);
        if (node.matches?.(SURFACE_SELECTOR)
          || node.querySelector?.(SURFACE_SELECTOR)) {
          retryDocument = true;
        }
      });
    });

    if (retryDocument) initTooltipTriggers();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-tooltip', 'aria-expanded'],
  });
}

registerComponent('Tooltip', SfTooltipController);

export default SfTooltipController;
