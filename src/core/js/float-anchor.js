// The floating-surface engine of C59 (owner decision 2026-11-11), internal to
// the Framework. It is not on window.SF and not in the public JS API contract
// (dispatcher 2026-11-11: a public engine name is an owner-level API decision,
// taken once the later kinds prove the shape).
//
// Decision C452 (owner, 2026-11-29): every Framework popup -- menus, dropdowns,
// filter windows, tooltips, popovers -- is moved by the browser (CSS anchor
// positioning) or lives inside the scrolling container. The script engine
// (SF.Position, Floating UI) is only a fallback, never switched on for good by
// one stale read, and no per-frame script moves a popup on scroll. Every
// component that anchors a surface does it here, not through
// SF.Position.anchor() directly.
//
// It places a panel by CSS anchor positioning (anchor-name, position-area,
// position-try-fallbacks and @position-try rules) where the browser has it and
// the panel stands in the top layer, and by SF.Position (Floating UI)
// everywhere else: no CSS anchor positioning, a reference that draws no single
// box, a panel outside the top layer. The CSS tactics follow SF.Position's
// middleware: flip to the other side, shift along the edge (an aligned panel
// to the window's edge less the padding), fit the height (the side with more
// room, a panel that misses it by less than the padding taking its whole
// height, R018) and take the reference's width (matchWidth). Only when no
// tactic keeps the panel in the window clear of its trigger -- read once the
// page is at rest -- does the script place it, and the browser takes it back
// at the next rest where a tactic fits again. It builds on SF.Position's
// public API only; position.js itself is not changed here.
//
// While the page scrolls the browser moves the panel and nothing is read:
// during a scroll Chrome reports an anchored panel's box a frame stale (a
// sticky chip row that un-sticks read 2-40 px over the chip, owner remark R42),
// and such a read once switched the script on for the rest of the opening.
// The side, the arrow and onPosition are read again when the scroll ends.
//
// Both engines say the side the panel took in data-sf-side (block-start,
// block-end, inline-start, inline-end) and, asked (arrow: true), where the
// reference's centre is in the panel's box: --sf-position-arrow-x and -y, in
// px, kept arrowPadding from the panel's corners.
import BundledPosition from './position.js';

const positioning = () => globalThis.SF?.Position || BundledPosition;

// <html data-sf-position-engine="script"> keeps the script on a page (a
// diagnostic, and the tests' way to drive the fallback).
const ENGINE_ATTRIBUTE = 'data-sf-position-engine';

// Anchor names are document-wide: every bundle that carries this module counts
// on one shared counter, not on a module-scope one of its own.
const COUNTER = Symbol.for('sf.float-anchor.names');

function nextAnchorName() {
  globalThis[COUNTER] = (globalThis[COUNTER] || 0) + 1;
  return `--sf-anchor-${globalThis[COUNTER]}`;
}

// The name is given by a rule, not by the reference's inline style: a Smart
// host's \`style\` is its author style, handed to its template root (an inline
// anchor-name never reached the host's box), and its style attribute is
// rewritten on every render. The reference carries the names in
// data-sf-float-anchor; one adopted sheet per document or shadow root holds a
// rule per name, and the panel's @position-try rules, kept on a shared global
// as the counter is.
const ANCHOR_ATTRIBUTE = 'data-sf-float-anchor';
const SHEETS = Symbol.for('sf.float-anchor.sheets');

function anchorSheet(root) {
  if (!root || !('adoptedStyleSheets' in root)) return null;
  const sheets = globalThis[SHEETS] || (globalThis[SHEETS] = new WeakMap());
  let entry = sheets.get(root);
  if (!entry) {
    const view = (root.ownerDocument || root).defaultView || globalThis;
    if (typeof view.CSSStyleSheet !== 'function') return null;
    entry = {sheet: new view.CSSStyleSheet(), rules: new Map()};
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, entry.sheet];
    sheets.set(root, entry);
  }
  return entry;
}

function writeAnchorRules(entry) {
  entry.sheet.replaceSync([...entry.rules.values()].join('\n'));
}

export function supportsCssAnchoring() {
  try {
    return typeof CSS !== 'undefined' && CSS.supports('anchor-name: --sf-a')
      && CSS.supports('position-area: bottom span-right') && CSS.supports('position-try-fallbacks: flip-block')
      && CSS.supports('justify-self: anchor-center');
  } catch {
    return false;
  }
}

// The keyword a fitted height is written with: the room the area leaves, less
// the gap (a margin).
function stretchKeyword() {
  try {
    if (CSS.supports('max-height: stretch')) return 'stretch';
    if (CSS.supports('max-height: -webkit-fill-available')) return '-webkit-fill-available';
  } catch { /* no CSS.supports */ }
  return '';
}

function supportsAnchorSize() {
  try {
    return CSS.supports('width: anchor-size(width)');
  } catch {
    return false;
  }
}

function inTopLayer(element) {
  try {
    return element.matches(':popover-open') || element.matches(':modal');
  } catch {
    return false;
  }
}

const drawsNoBox = (element) => getComputedStyle(element).display === 'contents';

// The box CSS anchors to: the reference itself, or for a host that draws no
// box of its own (every Smart host is display: contents) the one box it draws
// -- sf-button's <button>. A host that draws several boxes, or none, has no
// single box to anchor to: the script measures their union.
function cssAnchorOf(reference) {
  if (!(reference instanceof Element)) return null;
  if (!drawsNoBox(reference)) return reference;
  const found = [];
  const walk = (element) => {
    for (const child of element.children) {
      if (drawsNoBox(child)) walk(child);
      else if (child.getClientRects().length) found.push(child);
      if (found.length > 1) return;
    }
  };
  walk(reference);
  return found.length === 1 ? found[0] : null;
}

/** The engine a panel is placed by: 'css' or 'script'. */
export function floatEngine(reference, floating, options = {}) {
  if (floating?.ownerDocument?.documentElement?.getAttribute(ENGINE_ATTRIBUTE) === 'script') return 'script';
  if (!supportsCssAnchoring()) return 'script';
  if (options.fitHeight && !stretchKeyword()) return 'script';
  if (options.matchWidth && !supportsAnchorSize()) return 'script';
  const box = cssAnchorOf(reference);
  if (!box) return 'script';
  if (!anchorSheet(box.getRootNode())) return 'script';
  if (box.getRootNode() !== floating.getRootNode() || !inTopLayer(floating)) return 'script';
  return 'css';
}

// Floating UI mirrors start/end alignment for a right-to-left element; the CSS
// area is physical, so the mirrored placement is written out.
function mirroredPlacement(placement, rtl) {
  const [side, align] = placement.split('-');
  if (!rtl || !align || (side !== 'top' && side !== 'bottom')) return placement;
  return `${side}-${align === 'start' ? 'end' : 'start'}`;
}

const OPPOSITE = {top: 'bottom', bottom: 'top', left: 'right', right: 'left'};
const OTHER_ALIGN = {start: 'end', end: 'start'};

function measuredSide(box, panel) {
  if (panel.bottom <= box.top + 1) return 'top';
  if (panel.top >= box.bottom - 1) return 'bottom';
  if (panel.right <= box.left + 1) return 'left';
  return 'right';
}

// One way to stand at the anchor, as declarations: the side, the alignment
// (start, end, or none -- centred), shifted (along the edge, to the window's
// edge less the padding) or not, and the height: natural, loose (natural, into
// the far padding: a panel that misses its room by less than the padding takes
// its whole height, R018) or fitted (the room on that side). The area carries
// the gap as a margin and the window's padding as insets; across the side the
// insets are SF.Position's edges (a field nearer the window's edge than the
// padding lets its panel reach that edge too).
function placementDeclarations({side, align, shift = false, height = 'natural'}, metrics) {
  const across = side === 'top' || side === 'bottom';
  const [low, high] = across ? ['left', 'right'] : ['top', 'bottom'];
  const span = shift || !align ? 'span-all'
    : across ? (align === 'start' ? 'span-right' : 'span-left') : (align === 'start' ? 'span-bottom' : 'span-top');
  const insets = {top: metrics.padding, right: metrics.padding, bottom: metrics.padding, left: metrics.padding};
  insets[OPPOSITE[side]] = '0px';
  if (height === 'loose') insets[side] = '0px';
  insets[low] = metrics.edges[low];
  insets[high] = metrics.edges[high];
  if (align && !shift) insets[align === 'start' ? low : high] = '0px';
  const margins = {top: '0px', right: '0px', bottom: '0px', left: '0px'};
  margins[OPPOSITE[side]] = metrics.gap;
  if (align && !shift && metrics.alignment) margins[align === 'start' ? low : high] = metrics.alignment;
  const declarations = [['position-area', `${side} ${span}`]];
  for (const edge of ['top', 'right', 'bottom', 'left']) declarations.push([edge, insets[edge]], [`margin-${edge}`, margins[edge]]);
  // Physical words: start and end of self-alignment follow the direction, the
  // area does not (a shifted panel in RTL stood at the wrong edge).
  const self = !align ? 'anchor-center' : !shift ? 'normal'
    : across ? (align === 'start' ? 'right' : 'left') : (align === 'start' ? 'end' : 'start');
  declarations.push([across ? 'justify-self' : 'align-self', self], [across ? 'align-self' : 'justify-self', 'normal']);
  if (height === 'fit') declarations.push(['max-height', metrics.stretch]);
  return declarations;
}

// The browser tries at most five fallbacks (Chrome 153: a sixth is never
// reached), so the plan decides at rest what does not change while the page
// scrolls -- across the side for a panel above or below (a vertical scroll
// moves it along the side only), the side itself for a panel beside -- and
// leaves the browser only what a scroll can change.
//
// Above or below: the alignment that keeps the panel in the window, else the
// shift (tactic 'shift', SF.Position's order: the preferred alignment, else
// shifted; tactic 'flip', sf-popover's since C59 S1 and a point's: the
// preferred, the other, else shifted). The browser tries the other side, then
// -- fitHeight -- the side with more room loose (R018) and fitted, as
// SF.Position's flip and size choose when neither side fits.
//
// Beside: the side that has the room (else the one with more), and the browser
// tries the other alignment (tactic 'flip') and the shift along the side.
function plan(side, align, settings, geometry) {
  const across = side === 'top' || side === 'bottom';
  const flipped = OPPOSITE[side];
  const {box, width: panelWidth, viewport, gap, padding, edges} = geometry;
  const rooms = {top: box.top, bottom: viewport.height - box.bottom, left: box.left, right: viewport.width - box.right};
  if (across) {
    let cross = {align};
    if (align && Number.isFinite(panelWidth)) {
      const fits = (a) => (a === 'start' ? box.left + panelWidth <= viewport.width - edges.right + 0.5
        : box.right - panelWidth >= edges.left - 0.5);
      if (!fits(align)) {
        if (settings.tactic === 'flip' && fits(OTHER_ALIGN[align])) cross = {align: OTHER_ALIGN[align]};
        else if (settings.shift) cross = {align, shift: true};
      }
    }
    const tries = settings.flip ? [{side: flipped, ...cross}] : [];
    if (settings.fitHeight) {
      const more = settings.flip && rooms[flipped] > rooms[side] ? flipped : side;
      tries.push({side: more, ...cross, height: 'loose'}, {side: more, ...cross, height: 'fit'});
    }
    return {base: {side, ...cross}, tries};
  }
  let chosen = side;
  if (settings.flip && Number.isFinite(panelWidth)) {
    const fits = (s) => rooms[s] >= gap + panelWidth + padding - 0.5;
    if (!fits(side)) chosen = fits(flipped) || rooms[flipped] > rooms[side] ? flipped : side;
  }
  const tries = [];
  if (align && settings.tactic === 'flip') tries.push({side: chosen, align: OTHER_ALIGN[align]});
  if (align && settings.shift) tries.push({side: chosen, align, shift: true});
  return {base: {side: chosen, align}, tries, room: rooms[chosen]};
}

const CSS_WRITTEN = ['position', 'top', 'right', 'bottom', 'left', 'margin', 'max-width', 'max-height', 'position-anchor', 'position-area',
  'position-try-fallbacks', 'position-try-order', 'justify-self', 'align-self'];
const ARROW_WRITTEN = ['--sf-position-arrow-x', '--sf-position-arrow-y'];

// A scroll that has not ended: no event for this long, or a scrollend.
const SETTLE_MS = 120;

// The part of a panel whose rows scroll, now: a menu's level with a search
// scrolls its list where the level before it scrolled the whole content.
const scrollsRows = (one) => one.isConnected && one.scrollHeight > one.clientHeight + 1;
export function rowsArea(floating) {
  return [...floating.querySelectorAll('*')].find((one) => scrollsRows(one)
    && /^(?:auto|scroll)$/u.test(getComputedStyle(one).overflowY));
}

// Whether a fitted panel still has rows to scroll. `kept.area` follows them to
// another part of the panel; false when nothing in it scrolls any more.
export function followRows(kept, floating) {
  if (!scrollsRows(kept.area)) kept.area = rowsArea(floating) ?? kept.area;
  return scrollsRows(kept.area);
}

// Where everything inside a panel stands scrolled, read before its height cap
// is taken off or changed; the returned function puts it back.
export function holdScroll(floating) {
  const held = [floating, ...floating.querySelectorAll('*')].filter((one) => one.scrollTop || one.scrollLeft)
    .map((one) => [one, one.scrollTop, one.scrollLeft]);
  return () => {
    for (const [one, top, left] of held) {
      if (one.scrollTop !== top || one.scrollLeft !== left) one.scrollTo({top, left, behavior: 'instant'});
    }
  };
}

/**
 * Keeps `floating` anchored to `reference`, by CSS where it can and by
 * SF.Position.anchor() where it cannot. options: SF.Position.anchor()'s
 * (side, align, offset, padding, flip, shift, fitHeight, matchWidth,
 * alignmentOffset, topLayer, onPosition) plus arrow, arrowPadding and tactic
 * ('shift', SF.Position's order, or 'flip', sf-popover's). As in
 * SF.Position.anchor(), the panel is lifted into the top layer unless
 * topLayer is false. Returns {update(), stop(), side, engine}.
 */
export function anchorFloating(reference, floating, options = {}) {
  const Position = positioning();
  // A point -- a reference of no size, where a right-click or a long press
  // was (sf-menu-context, C164 (1)) -- opens as system menus do: the other
  // alignment first, then the other side (SF.Position flips a point on both
  // axes).
  const point = reference instanceof Element && reference.getClientRects().length > 0
    && reference.getBoundingClientRect().width === 0 && reference.getBoundingClientRect().height === 0;
  const settings = {side: 'block-end', align: 'start', offset: 'var(--sf-space-1\\/4)', padding: 'var(--sf-space-1\\/2)',
    alignmentOffset: 0, flip: true, shift: true, fitHeight: false, matchWidth: false, topLayer: true,
    arrow: false, arrowPadding: 'var(--sf-space-1)', tactic: point ? 'flip' : 'shift', ...options};
  const style = floating.style;
  const written = [...CSS_WRITTEN, ...(settings.matchWidth === 'min' ? ['min-width'] : settings.matchWidth ? ['width'] : [])];
  const saved = [...written, ...ARROW_WRITTEN].map((name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
  const restore = (names) => {
    for (const [name, value, priority] of saved) {
      if (!names.includes(name)) continue;
      if (value) style.setProperty(name, value, priority);
      else style.removeProperty(name);
    }
  };
  // Lifted before its caps are read and its engine chosen, as SF.Position
  // lifts it: the panel is measured where it is drawn.
  const lower = settings.topLayer ? Position.liftToTopLayer?.(floating) ?? null : null;
  const forced = floating.ownerDocument?.documentElement?.getAttribute(ENGINE_ATTRIBUTE) === 'script';
  const controller = {side: settings.side, engine: floatEngine(reference, floating, settings), stopped: false};
  const view = floating.ownerDocument.defaultView;
  const anchorBox = cssAnchorOf(reference);
  let script = null;
  let anchorName = '';
  let lastScroll = -Infinity;
  let written_ = '';
  // The panel's natural width and what it was measured for: the anchor's
  // width and inline place, the window, and the panel's own size changes.
  let natural = NaN;
  let measuredFor = '';
  // The plan last written, and the fitted placement the panel keeps (below).
  let planned = null;
  let kept = null;

  const writeArrow = (box, panel) => {
    if (!settings.arrow) return;
    const inset = Position.resolveLength(settings.arrowPadding, reference.parentElement);
    const clamp = (value, whole) => {
      const edge = Math.min(inset, whole / 2);
      return Math.max(edge, Math.min(whole - edge, value));
    };
    style.setProperty('--sf-position-arrow-x', `${Math.round(clamp(box.left + box.width / 2 - panel.left, panel.width))}px`);
    style.setProperty('--sf-position-arrow-y', `${Math.round(clamp(box.top + box.height / 2 - panel.top, panel.height))}px`);
  };

  // The panel's anchor: its name in the anchor box's data-sf-float-anchor and
  // a rule that gives the box that name, beside any it already has. If
  // something takes the attribute away, it is written again before the next
  // paint (a MutationObserver runs in the same task's microtasks).
  // The sheet the name was written in: an anchor taken out of the document
  // (a row removed while its menu closes) has no sheet of its own any more,
  // and its rules are still released from the sheet that holds them.
  let nameSheet = null;
  // Written only when it changes: a panel rewritten while the compositor
  // scrolls is drawn off its anchor for a frame.
  const put = (name, value) => {
    if (style.getPropertyValue(name) !== value) style.setProperty(name, value);
  };
  const holdAnchorName = () => {
    const entry = anchorName ? nameSheet : anchorSheet(anchorBox.getRootNode());
    if (!entry) return;
    if (!anchorName) {
      anchorName = nextAnchorName();
      nameSheet = entry;
      const current = getComputedStyle(anchorBox).getPropertyValue('anchor-name').trim();
      const names = current && current !== 'none' ? current.split(',').map((name) => name.trim()).filter(Boolean) : [];
      entry.rules.set(anchorName, `[${ANCHOR_ATTRIBUTE}~="${anchorName}"] { anchor-name: ${[...names, anchorName].join(', ')}; }`);
      writeAnchorRules(entry);
    }
    const held = (anchorBox.getAttribute(ANCHOR_ATTRIBUTE) || '').split(/\s+/u).filter(Boolean);
    if (!held.includes(anchorName)) anchorBox.setAttribute(ANCHOR_ATTRIBUTE, [...held, anchorName].join(' '));
  };

  const releaseAnchorName = () => {
    if (!anchorName) return;
    const entry = nameSheet;
    nameSheet = null;
    if (entry) {
      entry.rules.delete(anchorName);
      entry.rules.delete(`${anchorName}|try`);
      writeAnchorRules(entry);
    }
    const rest = (anchorBox.getAttribute(ANCHOR_ATTRIBUTE) || '').split(/\s+/u).filter((name) => name && name !== anchorName);
    if (rest.length) anchorBox.setAttribute(ANCHOR_ATTRIBUTE, rest.join(' '));
    else anchorBox.removeAttribute(ANCHOR_ATTRIBUTE);
    anchorName = '';
    written_ = '';
    natural = NaN;
    kept = null;
  };

  // The script: SF.Position.anchor(), which writes data-sf-side itself; the
  // arrow is read after each placement. It is the fallback: the panel was
  // lifted here, so it does not lift it again.
  const startScript = (putBack = null) => {
    controller.engine = 'script';
    script = Position.anchor(reference, floating, {
      ...settings,
      topLayer: false,
      onPosition: (position) => {
        // Its first placement gives the panel a height again.
        putBack?.();
        putBack = null;
        controller.side = position.side;
        writeArrow(Position.referenceRect(reference), floating.getBoundingClientRect());
        settings.onPosition?.({...position, engine: 'script'});
      },
    });
  };

  const stopScript = () => {
    script?.stop();
    script = null;
  };

  // The author's caps, read before anything is written inline.
  const authored = getComputedStyle(floating);
  const capOf = (value) => (Number.isFinite(parseFloat(value)) && !String(value).trim().endsWith('%') ? parseFloat(value) : Infinity);
  const widthCap = capOf(authored.maxWidth);
  const heightCap = capOf(authored.maxHeight);

  // The gap and the padding in pixels, for the plan's decisions (each length
  // of a token is a probe that restyles the page: once per window size and
  // density, never per frame).
  let lengths = null;
  const lengthsNow = () => {
    const context = reference.parentElement;
    const density = reference.closest?.('[data-sf-density]')?.getAttribute('data-sf-density') || '';
    const key = `${view.innerWidth}x${view.innerHeight}|${density}`;
    if (!lengths || lengths.key !== key) {
      lengths = {key, gap: Position.resolveLength(settings.offset, context), padding: Position.resolveLength(settings.padding, context)};
    }
    return lengths;
  };

  // CSS: the browser places it. The area, the tries and the caps are written
  // at an opening, a resize, a size change and the end of a scroll -- never
  // per frame -- and only when they changed.
  const writeCss = (box, measuredWidth, measure = false) => {
    const rtl = getComputedStyle(reference).direction === 'rtl';
    // The gap and the window's padding are written as the lengths they were
    // given (var(--sf-space-…) follows a density change at once, with no
    // resize and no reopen); only the caps and the plan need numbers.
    const length = (value) => (typeof value === 'number' ? `${value}px` : String(value || 0));
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const padding = length(settings.padding);
    const numbers = lengthsNow();
    // SF.Position's edges: a field nearer the window's edge than the padding
    // lets its panel reach that edge too.
    const nearest = (distance) => Math.max(0, Math.round(distance));
    const near = (distance) => `min(${padding}, ${nearest(distance)}px)`;
    const metrics = {
      gap: length(settings.offset),
      padding,
      alignment: settings.alignmentOffset ? length(settings.alignmentOffset) : '',
      stretch: stretchKeyword(),
      edges: {left: near(box.left), right: near(width - box.right), top: padding, bottom: padding},
    };
    const placement = mirroredPlacement(Position.physicalPlacement(settings.side, settings.align, rtl), rtl);
    const [side, align = ''] = placement.split('-');
    // Measuring, the panel stands below its anchor across the whole window
    // (its natural width, as SF.Position measures it: in a narrow area a box
    // of no set width shrinks to fit).
    const {base, tries, room} = measure ? {base: {side: 'bottom', align: 'start', shift: true}, tries: []} : plan(side, align, settings, {
      box, width: measuredWidth, viewport: {width, height}, gap: numbers.gap, padding: numbers.padding,
      edges: {left: Math.min(numbers.padding, nearest(box.left)), right: Math.min(numbers.padding, nearest(width - box.right))},
    });
    const across = side === 'top' || side === 'bottom';
    // Beside its anchor a panel is at most the room on its side (SF.Position's
    // size): the side is chosen at rest, and a vertical scroll does not change it.
    const crossRoom = across ? `${width}px - ${metrics.edges.left} - ${metrics.edges.right}`
      : Number.isFinite(room) ? `${Math.floor(room - numbers.gap - numbers.padding)}px` : `${width}px - 2 * ${padding}`;
    const maxWidth = Number.isFinite(widthCap) ? `min(${widthCap}px, max(0px, ${crossRoom}))` : `max(0px, ${crossRoom})`;
    // Beside its row a fitted panel may take the window's height less the
    // padding, and shifts to stay in it (SF.Position's size with shift).
    const maxHeight = settings.fitHeight && !across
      ? `min(${Number.isFinite(heightCap) ? `${heightCap}px` : '100vh'}, max(0px, ${height}px - 2 * ${padding}))` : '';
    const widthRule = settings.matchWidth ? `min(anchor-size(width), max(0px, ${crossRoom}))` : '';
    planned = {tries, metrics};
    const signature = JSON.stringify([base, tries, metrics, maxWidth, maxHeight, widthRule, measure]);
    holdAnchorName();
    const entry = nameSheet;
    if (!entry || signature === written_) return;
    written_ = signature;
    const names = tries.map((_, index) => `${anchorName}-try-${index + 1}`);
    const rules = tries.map((tactic, index) => `@position-try ${names[index]} { ${placementDeclarations(tactic, metrics)
      .map(([name, value]) => `${name}: ${value};`).join(' ')} }`);
    entry.rules.set(`${anchorName}|try`, rules.join('\n'));
    writeAnchorRules(entry);
    put('position', 'fixed');
    for (const [name, value] of placementDeclarations(base, metrics)) put(name, value);
    put('position-anchor', anchorName);
    put('position-try-fallbacks', names.length ? names.join(', ') : 'none');
    put('position-try-order', 'normal');
    put('max-width', maxWidth);
    if (maxHeight) put('max-height', maxHeight);
    else style.removeProperty('max-height');
    if (settings.matchWidth === 'min') put('min-width', widthRule);
    else if (settings.matchWidth) put('width', widthRule);
  };

  // Measured, then written: the panel's natural width says whether it keeps
  // its alignment or shifts (or, beside its anchor, which side has the room).
  // Both in one task: no frame shows the measuring. The width is measured
  // again only when what it depends on changed -- not because the page
  // scrolled: a rewrite of an anchored panel while the compositor scrolls
  // draws it a scroll step off its anchor in Chrome (GB23 lag gate: the
  // end of each wheel step re-wrote it, and every popup was 20 px off).
  const planCss = (box) => {
    const key = [box.left, box.right, box.height].map(Math.round).concat([document.documentElement.clientWidth, document.documentElement.clientHeight]).join(' ');
    if (!Number.isFinite(natural) || key !== measuredFor) {
      writeCss(box, NaN, true);
      natural = floating.getBoundingClientRect().width;
      measuredFor = key;
    }
    writeCss(box, natural);
  };

  // A panel fitted to its room keeps the tactic the browser chose as its own
  // placement, the others its fallbacks as before. Left among the tries it was
  // laid out after placements without a height cap, in which its rows need no
  // scrollbar, and the rows lost their scroll on every layout: in WebKit
  // always, in Chromium in rtl and whenever the panel was written again. The
  // browser still places and moves the panel (C452).
  //
  // Kept while the choice would come out the same: the rows still overflow,
  // the side is still the roomier one and the whole panel fits on neither. The
  // whole height is the panel's and what its rows overflow by. The panel's
  // height is not compared with its room: with that comparison Chrome wrote the
  // panel again while the page scrolled.
  const keepsFitted = (box) => {
    const {side, width, place} = kept;
    if (place !== placeOf(box) || !followRows(kept, floating)) return false;
    const {area} = kept;
    const panel = floating.getBoundingClientRect();
    if (Math.abs(panel.width - width) > 0.5) return false;
    const rooms = {top: box.top, bottom: document.documentElement.clientHeight - box.bottom};
    const other = settings.flip ? rooms[OPPOSITE[side]] : -Infinity;
    return rooms[side] >= other && Math.max(rooms[side], other) - lengthsNow().gap < panel.height + area.scrollHeight - area.clientHeight;
  };
  const placeOf = (box) => `${Math.round(box.left)} ${Math.round(box.right)} ${lengthsNow().key}`;
  const placeCss = () => {
    const box = anchorBox.getBoundingClientRect();
    if (kept && keepsFitted(box)) return;
    // The choice is the browser's again, for this task: the panel is laid out
    // without a height cap, so where its rows stood is put back.
    const putBack = holdScroll(floating);
    if (kept) {
      kept = null;
      written_ = '';
    }
    planCss(box);
    const fitted = planned?.tries.find((one) => one.height === 'fit');
    if (fitted && getComputedStyle(floating).maxHeight === planned.metrics.stretch) {
      const area = rowsArea(floating);
      if (area) {
        for (const [name, value] of placementDeclarations(fitted, planned.metrics)) put(name, value);
        kept = {area, side: fitted.side, width: floating.getBoundingClientRect().width, place: placeOf(box)};
      }
    }
    putBack();
  };

  // Where the browser put it: the side, the arrow, and whether it stayed in
  // the window clear of its trigger. Read only at rest, where the boxes are
  // the ones drawn.
  const readCss = () => {
    const box = anchorBox.getBoundingClientRect();
    const panel = floating.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const out = panel.left < -0.5 || panel.top < -0.5 || panel.right > width + 0.5 || panel.bottom > height + 0.5;
    const visible = box.bottom > 0 && box.top < height && box.right > 0 && box.left < width;
    // A panel wider than the room on either side of its anchor is slid back
    // into the window by the browser -- over its own trigger, the side read
    // as the wrong one (a 180 px start/end panel at a 120 px trigger in a 390
    // window covered 45 px of it and said inline-end for start: C59 S1
    // acceptance D2).
    const covers = Math.min(panel.right, box.right) - Math.max(panel.left, box.left) > 0.5
      && Math.min(panel.bottom, box.bottom) - Math.max(panel.top, box.top) > 0.5;
    return {box, panel, bad: (out || covers) && visible};
  };

  const report = ({box, panel}) => {
    const rtl = getComputedStyle(reference).direction === 'rtl';
    const physical = measuredSide(box, panel);
    controller.side = Position.logicalSide(physical, rtl);
    if (floating.dataset.sfSide !== controller.side) floating.dataset.sfSide = controller.side;
    writeArrow(box, panel);
    settings.onPosition?.({side: controller.side, placement: physical, x: panel.left, y: panel.top, engine: 'css'});
  };

  // Hands the panel to the script: no tactic keeps it in the window clear of
  // its trigger. Floating UI shifts and narrows it. Between the two the panel
  // has no height cap, so where its rows stood is put back.
  const toScript = (putBack = holdScroll(floating)) => {
    restore(written);
    releaseAnchorName();
    startScript(putBack);
  };

  const scrolling = () => view.performance.now() - lastScroll < SETTLE_MS;
  let confirm = 0;

  // One placement by CSS, at rest. A bad read is trusted only when a second
  // frame says so too (or, for the first placement of an opening, at once:
  // its boxes were laid out just now).
  const settleCss = (first = false) => {
    // While the page scrolls the browser keeps the panel at its anchor and
    // nothing is read or written: the boxes read then are a frame stale.
    if (scrolling() && !first) return;
    placeCss();
    if (scrolling()) return;
    const read = readCss();
    if (!read.bad) {
      if (confirm) view.cancelAnimationFrame(confirm);
      confirm = 0;
      report(read);
      return;
    }
    if (first) {
      toScript();
      return;
    }
    if (confirm) return;
    confirm = view.requestAnimationFrame(() => {
      confirm = 0;
      if (controller.stopped || controller.engine !== 'css' || scrolling()) return;
      const again = readCss();
      if (again.bad) toScript();
      else report(again);
    });
  };

  // The fallback gives the panel back to the browser at rest where a tactic
  // keeps it in the window again. The two engines are swapped in one task, so
  // no frame shows the panel between them.
  const retryCss = () => {
    if (forced || !script || !anchorBox || floatEngine(reference, floating, settings) !== 'css') return;
    const putBack = holdScroll(floating);
    stopScript();
    controller.engine = 'css';
    placeCss();
    const read = readCss();
    if (read.bad) toScript(putBack);
    else {
      putBack();
      report(read);
    }
  };

  const settle = () => {
    // A panel or anchor out of the document has nothing to be placed at.
    if (controller.stopped || !floating.isConnected || !anchorBox?.isConnected) return;
    if (controller.engine === 'css') settleCss();
    else retryCss();
  };

  // What brings a placement: an opening, a resize, a size change of the panel
  // or its anchor, and the end of a scroll anywhere (capture) -- one per
  // frame. A scroll itself only says the page is not at rest.
  let frame = 0;
  let quiet = 0;
  const soon = () => {
    if (frame || controller.stopped) return;
    frame = view.requestAnimationFrame(() => { frame = 0; settle(); });
  };
  const onScroll = (event) => {
    // A scroll inside the panel moves nothing outside it.
    if (event?.target instanceof Node && floating.contains(event.target)) return;
    lastScroll = view.performance.now();
    view.clearTimeout(quiet);
    quiet = view.setTimeout(() => { lastScroll = -Infinity; soon(); }, SETTLE_MS);
  };
  const onScrollEnd = (event) => {
    if (event?.target instanceof Node && floating.contains(event.target)) return;
    view.clearTimeout(quiet);
    lastScroll = -Infinity;
    soon();
  };
  const onResize = () => soon();

  controller.update = () => {
    if (controller.engine === 'css') {
      settleCss();
      return Promise.resolve(null);
    }
    return script ? script.update() : Promise.resolve(null);
  };

  view.addEventListener('scroll', onScroll, {capture: true, passive: true});
  view.addEventListener('scrollend', onScrollEnd, {capture: true, passive: true});
  view.addEventListener('resize', onResize, {passive: true});
  // A size change of the panel (its content) or of its anchor asks for a new
  // measure; the panel's size after a placement that changed nothing is the
  // one written, so it does not ask again.
  let sized = '';
  const sizes = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(() => {
    const now = [floating.offsetWidth, floating.offsetHeight, anchorBox.offsetWidth, anchorBox.offsetHeight].join(' ');
    if (now === sized) return;
    sized = now;
    natural = NaN;
    if (controller.engine === 'css') soon();
  }) : null;
  sizes?.observe(floating);
  if (anchorBox) sizes?.observe(anchorBox);
  const restyled = anchorBox && typeof view.MutationObserver === 'function'
    ? new view.MutationObserver(() => { if (!controller.stopped && controller.engine === 'css') holdAnchorName(); }) : null;
  restyled?.observe(anchorBox, {attributes: true, attributeFilter: [ANCHOR_ATTRIBUTE]});

  controller.stop = () => {
    controller.stopped = true;
    view.removeEventListener('scroll', onScroll, {capture: true});
    view.removeEventListener('scrollend', onScrollEnd, {capture: true});
    view.removeEventListener('resize', onResize);
    sizes?.disconnect();
    restyled?.disconnect();
    if (frame) view.cancelAnimationFrame(frame);
    if (confirm) view.cancelAnimationFrame(confirm);
    view.clearTimeout(quiet);
    stopScript();
    releaseAnchorName();
    delete floating.dataset.sfSide;
    restore([...written, ...ARROW_WRITTEN]);
    lower?.();
  };

  if (controller.engine === 'css') settleCss(true);
  else startScript();
  return controller;
}
