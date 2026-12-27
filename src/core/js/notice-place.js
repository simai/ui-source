// Where the notices of the bottom corner stand while a sheet or a side panel
// is open (owner decision q-edc17386ff, 2026-12-26, variant A; ui-control
// control/studies/2026-12-22-notify-over-sheets).
//
// Messages stand over every window (C181 (3)), an error and a warning stay
// until a person closes them (C114 (6)), and the buttons of a sheet and of a
// side panel are pinned to its foot (C157 (3)): the three together put the
// message on top of «Save», whichever came first. So, while a layer is open:
//
//   - over a bottom sheet the messages stand on its top edge, a gap above it;
//   - where there is no room for them above it -- the sheet takes almost the
//     whole window -- and over a side panel, at every width, they stand a gap
//     above its row of buttons, and what they cover can be scrolled clear;
//   - a window in the middle moves them only when its own buttons would be
//     under them;
//   - with the keyboard of a phone up, they do not stand behind it.
//
// Nothing here is a setting. A page that put its messages at the top
// (SF.notifications.configure) keeps them there. notify.js calls this module;
// it reads the layers from the one document stack (layer-stack.js) and writes
// inset-block-end on the notification area, and the room to scroll on the panel.
import {openLayers} from './layer-stack.js';

const DRAWER = '[data-sf-drawer-panel]';
const WINDOW = '[data-sf-modal-surface]';
const SHEET = '[data-sf-sheet]';
const ANY_PANEL = `${DRAWER}, ${WINDOW}, ${SHEET}`;
// The rows of buttons the Framework pins under a body of its own.
const FEET = '[data-sf-drawer-foot], .sf-modal-footer, .sf-context-menu-footer, .sf-settings-panel-footer';
// What such a panel shows, for the room to scroll when it has no such row.
const BODIES = '[data-sf-drawer-body], [data-sf-modal-body-scroll], .sf-context-menu-content, .sf-settings-panel-body';
// A window put aside, and a panel another one is drawn over (C157 (6)).
const OUT_OF_SIGHT = '[data-sf-modal-hidden="true"], [data-sf-drawer-under]';
const SIDES = new Set(['left', 'right', 'inline-start', 'inline-end']);
// How deep the last row of a panel's content is looked for (sf-confirm's
// answers stand four boxes down).
const ROW_DEPTH = 8;
// The place is followed frame by frame after a layer opened, until it has not
// changed for so many frames: a panel is drawn and sized after it is declared.
const CALM_FRAMES = 5;
const WATCH_FRAMES = 90;

/**
 * Where the messages stand, from plain numbers (window pixels).
 *
 *   view    {top, bottom, height}  what a person sees of the window: its
 *           bottom is above the window's own when a keyboard is up
 *   home    how far from the window's bottom they stand with nothing open
 *   gap     between them and what they stand on
 *   notice  {left, right, height, size}  height closed, size as shown now (an
 *           open stack is taller; it never changes what they stand on)
 *   panels  the open layers, top one first: {kind: 'sheet' | 'side' |
 *           'window', left, right, top, bottom, row: {left, right, top,
 *           bottom} | null, last}; last: nothing under it can be reached
 *
 * Answers {lift, panel, room}: lift from the window's bottom, null for home;
 * room, how much of the panel's end is under the messages, 0 when nothing.
 */
export function noticePlace({view, home, gap, notice, panels}) {
  const over = (box) => box.left < notice.right && box.right > notice.left;
  const under = (box) => box.bottom > view.height - home - notice.height && box.top < view.height - home;
  const keyboard = Math.max(0, view.height - view.bottom);
  const found = (panel, floor, stand, room) => {
    const least = Math.max(floor, keyboard ? keyboard + gap : 0);
    let lift = Math.max(stand, least);
    // An open stack that would leave the window at the top comes down over the
    // sheet, never over the buttons.
    const top = view.height - lift - notice.size - view.top;
    if (top < gap) lift = Math.max(least, lift - (gap - top));
    return {lift, panel, room};
  };
  for (const [at, panel] of panels.entries()) {
    if (over(panel) && under(panel)) {
      const need = notice.height + 2 * gap;
      const row = panel.row && over(panel.row) && under(panel.row) ? view.height - panel.row.top + gap : 0;
      if (panel.kind === 'sheet' && panel.top - view.top >= need) {
        return found(at, row || home, view.height - panel.top + gap, 0);
      }
      if (row) return found(at, row, row, panel.kind === 'window' ? 0 : need);
      if (panel.kind !== 'window') return found(at, home, home, home + notice.height + gap);
    }
    if (panel.last) break;
  }
  return {lift: null, panel: -1, room: 0};
}

const px = (value) => Number.parseFloat(value) || 0;
const styleOf = (node) => globalThis.getComputedStyle(node);
const drawn = (node) => Boolean(node) && node.offsetHeight > 0 && styleOf(node).visibility !== 'hidden';

// How far a box is moved by its own motion now: a sheet slides up and a panel
// slides in, and the messages go to where they will stand, in one move.
export function motionOf(style) {
  const matrix = /^matrix(3d)?\((.+)\)$/u.exec(style?.transform ?? '');
  const parts = matrix ? matrix[2].split(',').map(px) : [];
  const [x, y] = matrix ? (matrix[1] ? [parts[12], parts[13]] : [parts[4], parts[5]]) : [0, 0];
  const own = String(style?.translate ?? 'none').split(' ');
  return {x: x + (own[0] === 'none' ? 0 : px(own[0])), y: y + px(own[1])};
}

function boxOf(node, moved) {
  const box = node.getBoundingClientRect();
  return {left: box.left - moved.x, right: box.right - moved.x, top: box.top - moved.y, bottom: box.bottom - moved.y};
}

function panelOf(owner) {
  const root = [owner.getDrawerRoot?.(), owner.modalRoot, owner.template, owner]
    .find((node) => typeof node?.querySelector === 'function');
  if (!root) return null;
  return root.matches?.(ANY_PANEL) ? root : root.querySelector(ANY_PANEL);
}

function kindOf(panel) {
  if (panel.matches(SHEET)) return 'sheet';
  const place = panel.matches(DRAWER)
    ? panel.closest('[data-sf-drawer-placement]')?.getAttribute('data-sf-drawer-placement')
    : panel.closest('[data-sf-modal-position]')?.getAttribute('data-sf-modal-position');
  if (place === 'bottom') return 'sheet';
  return SIDES.has(place) ? 'side' : 'window';
}

// The panel's row of buttons: its own foot, else the last row of its content
// when the sheet pins it to the panel's bottom (core mix/_mix__window-footer,
// content-actions: sf-confirm's answers, a form's last row, the page's own).
function rowOf(panel) {
  const foot = [...panel.querySelectorAll(FEET)].filter(drawn).at(-1);
  if (foot) return foot;
  let node = panel.querySelector(BODIES) ?? panel;
  for (let depth = 0; node && depth < ROW_DEPTH; depth += 1) {
    node = [...node.children].reverse()
      .find((child) => child.offsetHeight > 0 || styleOf(child).display === 'contents');
    if (!node) return null;
    const style = styleOf(node);
    if (style.position === 'sticky' && style.bottom !== 'auto' && px(style.bottom) <= 0) return node;
  }
  return null;
}

const scrolls = (node) => /auto|scroll/u.test(styleOf(node).overflowY);

/** The place of one notification area, kept while it shows messages. */
export function createNoticePlace() {
  let area = null;
  // What the area shows, as notify.js last said it; null when it is empty.
  let shown = null;
  let lift = null;
  // The room given to a panel: {target, room, sheet, styles: how to take it back}.
  let given = null;
  let frame = 0;
  let calm = 0;
  let pending = false;
  let left = 0;
  let bound = false;
  let observer = null;
  let observed = new Set();

  const takeBack = () => {
    if (!given) return;
    for (const {node, property, before} of given.styles) node.style[property] = before;
    given = null;
  };

  // The content under the messages can be scrolled out from under them: the
  // room is a margin over the row of buttons (it makes a body that scrolls by
  // itself shorter, and one that scrolls with the row longer), or the end of
  // the content where there is no row.
  const give = ({panel, rowNode: row, kind}, room) => {
    const target = row ?? panel.querySelector(BODIES) ?? panel;
    if (given?.target === target && given.room === room) return;
    takeBack();
    const property = row ? 'marginBlockStart' : 'paddingBlockEnd';
    const write = (node, name, value) => {
      given.styles.push({node, property: name, before: node.style[name]});
      node.style[name] = value;
    };
    given = {target, room, sheet: kind === 'sheet', styles: []};
    write(target, property, `${px(styleOf(target)[property]) + room}px`);
    // A control that takes the focus stops clear of the messages (WCAG 2.4.11).
    let scroller = target;
    while (scroller !== panel && !scrolls(scroller)) scroller = scroller.parentElement;
    if (scrolls(scroller)) {
      write(scroller, 'scrollPaddingBlockEnd', `${room + (row ? row.offsetHeight : 0)}px`);
    }
  };

  const follow = (nodes) => {
    if (typeof ResizeObserver !== 'function') return;
    observer ??= new ResizeObserver(() => watch());
    for (const node of observed) if (!nodes.has(node)) observer.unobserve(node);
    for (const node of nodes) if (!observed.has(node)) observer.observe(node);
    observed = nodes;
  };

  const place = () => {
    const {height, size, still} = shown;
    shown.still = false;
    // A sheet is read without the room given before: the room makes it taller,
    // and its own height says whether there is a place above it. What was
    // scrolled stays where it was.
    const scrolled = given?.sheet ? [...observed].map((node) => [node, node.scrollTop]).filter(([, top]) => top > 0) : [];
    if (given?.sheet) takeBack();
    const modal = new Set(openLayers('modal'));
    const nodes = new Set();
    const open = [];
    pending = false;
    for (const owner of [...openLayers()].reverse()) {
      const panel = owner === area ? null : panelOf(owner);
      // A drawer or a window declared and not drawn yet is waited for.
      if ((owner.getDrawerRoot || modal.has(owner)) && !drawn(panel)) pending = true;
      if (!panel || open.some((one) => one.panel === panel)) continue;
      for (const node of [panel, ...panel.querySelectorAll(`${FEET}, ${BODIES}`)]) nodes.add(node);
      if (!drawn(panel) || panel.closest(OUT_OF_SIGHT)) continue;
      const moved = motionOf(styleOf(panel.closest('[data-sf-modal-panel]') ?? panel));
      const row = rowOf(panel);
      open.push({panel, rowNode: row, kind: kindOf(panel), ...boxOf(panel, moved),
        row: row ? boxOf(row, moved) : null, last: modal.has(owner) || owner.modal === true});
    }
    follow(nodes);
    const box = area.getBoundingClientRect();
    const style = styleOf(area);
    // The area's distance from the window's edges is one token on every side.
    const home = px(style[area.dataset.placement.endsWith('start') ? 'insetInlineStart' : 'insetInlineEnd']);
    const windowHeight = globalThis.innerHeight || 0;
    const seen = globalThis.visualViewport;
    // Zoomed in by fingers, the visual viewport is a part of the page, not
    // what a keyboard left of it.
    const zoomed = !seen || Math.abs(seen.scale - 1) > 0.01;
    const found = noticePlace({
      view: {height: windowHeight, top: zoomed ? 0 : seen.offsetTop, bottom: zoomed ? windowHeight : seen.offsetTop + seen.height},
      home, gap: px(style.columnGap), notice: {left: box.left, right: box.right, height, size}, panels: open,
    });
    const next = found.lift === null || Math.abs(found.lift - home) < 0.5 ? null : Math.round(found.lift);
    if (found.room) give(open[found.panel], found.room);
    else takeBack();
    for (const [node, top] of scrolled) if (node.scrollTop !== top) node.scrollTo({top, behavior: 'instant'});
    if (next === lift) return false;
    lift = next;
    // The first message of an empty area is not carried there over the sheet.
    const kept = area.style.transition;
    if (still) area.style.transition = 'none';
    area.style.insetBlockEnd = lift === null ? '' : `${lift}px`;
    if (still) {
      void area.offsetHeight;
      area.style.transition = kept;
    }
    return true;
  };

  const step = () => {
    frame = 0;
    if (!shown) return;
    calm = place() || pending ? 0 : calm + 1;
    left -= 1;
    if (calm < CALM_FRAMES && left > 0) next();
  };
  const next = () => {
    if (!frame) frame = globalThis.requestAnimationFrame?.(step) ?? setTimeout(step, 16);
  };

  // The layers changed, a panel changed its size, the window or the keyboard.
  function watch() {
    if (!shown) return;
    calm = 0;
    left = WATCH_FRAMES;
    next();
  }

  const bind = () => {
    if (bound || typeof globalThis.addEventListener !== 'function') return;
    bound = true;
    globalThis.addEventListener('resize', watch);
    globalThis.visualViewport?.addEventListener('resize', watch);
    globalThis.visualViewport?.addEventListener('scroll', watch);
  };

  return {
    watch,
    /** How far from the window's bottom the messages stand, null at home. */
    get lift() { return lift; },
    /**
     * What the area shows now: {area, height, size, still}; height closed,
     * size as drawn; still: put in its place at once, not carried there. With
     * height 0 the last message is on its way out: it leaves from where it
     * stands, and the panel has its room back.
     */
    show(next) {
      area = next.area;
      if (!(next.height > 0)) {
        shown = null;
        takeBack();
        follow(new Set());
        return;
      }
      if (!area.dataset.placement.startsWith('bottom')) {
        this.home();
        return;
      }
      const same = shown?.height === next.height && shown?.size === next.size;
      shown = {...next};
      bind();
      place();
      if (!same) watch();
    },
    /** The area is empty, or a page put it at the top: its own place again. */
    home() {
      shown = null;
      takeBack();
      follow(new Set());
      lift = null;
      if (area) area.style.insetBlockEnd = '';
    },
  };
}
