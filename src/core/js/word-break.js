// A word wider than its place breaks with a hyphen: the measure and its watch
// (core.runtime 1.109.0). Moved here whole from component.buttons
// js/label-hyphens.js, which read it for sf-button alone (1.25.0, owner
// decision 2026-12-10, option B); sf-badge, sf-tag and sf-reference-link ask
// the same question of a text with overflow="wrap" (owner decision
// 2026-12-26). One measure, one watch, no copy in an element.
//
// hyphens: auto cannot be on for every text: it lowers the text's least width,
// so a row that does not fit would break short words. An element therefore
// measures and turns it on for a text whose widest word does not fit. The
// dictionary is the browser's for the language of the element or the page;
// without one the word breaks without the sign.
//
// Every bundle that breaks words carries its own copy of this module, so the
// one ruler lives on the shared global.

import { forgetMeasure, measureTogether } from './measure-pass.js';

// The gaps a line may break at: white space, except the no-break spaces.
const SPACES = /[^\S   ]+/u;
// A word may also break after a hyphen, a soft hyphen or a dash it holds.
const AFTER_HYPHEN = /(?<=[-­‐‒–])/u;

// The properties that make a word's width.
const FONT = [
  'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontStretch', 'fontVariant',
  'fontFeatureSettings', 'fontVariationSettings', 'fontKerning', 'fontOpticalSizing',
  'letterSpacing', 'textTransform', 'textRendering',
];

// The layout's own grain is 1/64 px; half a pixel hid a word 0.11 px wider
// than its line, which then broke without its hyphen.
const GRAIN = 1 / 16;

function ruler(doc) {
  const root = globalThis.SF = globalThis.SF || {};
  let span = root.__sfButtonRuler;
  if (!span || span.ownerDocument !== doc || !span.isConnected) {
    span = doc.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    // Fixed and hidden: it neither paints nor adds to any scroll area.
    span.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:0;visibility:hidden;white-space:pre;pointer-events:none;contain:layout style';
    (doc.body || doc.documentElement).append(span);
    Object.defineProperty(root, '__sfButtonRuler', {value: span, configurable: true, writable: true});
  }
  return span;
}

/** The widest unbreakable piece of a label's words, in CSS pixels. */
export function widestWord(label, style = getComputedStyle(label)) {
  const words = String(label.textContent || '')
    .split(SPACES)
    .flatMap((word) => word.split(AFTER_HYPHEN))
    .filter(Boolean);
  if (!words.length) return 0;
  const span = ruler(label.ownerDocument);
  for (const name of FONT) span.style[name] = style[name];
  span.lang = label.closest('[lang]')?.getAttribute('lang') || '';
  let widest = 0;
  for (const word of words) {
    span.textContent = word;
    widest = Math.max(widest, span.getBoundingClientRect().width);
  }
  span.textContent = '';
  return widest;
}

const px = (value) => Number.parseFloat(value) || 0;

/** The width the label's words have: its box less its own inset. */
export function labelRoom(label, style = getComputedStyle(label)) {
  return label.getBoundingClientRect().width
    - px(style.paddingInlineStart) - px(style.paddingInlineEnd)
    - px(style.borderInlineStartWidth) - px(style.borderInlineEndWidth);
}

/**
 * Whether the widest word of a text is wider than the room its box has, so
 * the line breaks inside the word. A text on one line breaks none. `words` is
 * the element that holds the words when the box holds more than them (the
 * new-tab sign of a reference).
 */
export function breaksWord(label, words = label) {
  if (!label?.isConnected || !words) return false;
  const style = getComputedStyle(label);
  const line = px(style.lineHeight) || px(style.fontSize) * 1.2;
  const height = label.getBoundingClientRect().height - px(style.paddingBlockStart) - px(style.paddingBlockEnd);
  if (!line || height < line * 1.5) return false;
  return widestWord(words, style) > labelRoom(label, style) + GRAIN;
}

/**
 * Keeps the answer true while the label's box, font or words change:
 *
 *   label()        the drawn label to read now, or null when there is none;
 *   breaks(label)  whether a word of it breaks (breaksWord);
 *   changed()      asked when `on` changed: the element draws again.
 *
 * Always read at the start of a frame, before it is laid out and drawn. A new
 * label drawn by a task is right in the frame that draws it first. One frame
 * stands with the former answer (a word too wide for its place breaks without
 * its hyphen) where the start of the frame came too early: a box that changed,
 * a label drawn inside a frame callback, and one drawn or changed in a hidden
 * block (a window, a tab, a menu), in the frame that shows it. Never two.
 * The observer only asks. Its answer written while it delivers changed the
 * label's own box in that pass, and the browser told the page «ResizeObserver
 * loop completed with undelivered notifications» (window.onerror, WebKit, a
 * wrapping tag made narrower, GB41 2026-12-27). So one change a frame at most.
 * Every label of the page is read in one pass and only then changed
 * (measure-pass.js): a change between two readings lays the page out again.
 */
export function createHyphenWatch({label, breaks, changed}) {
  let watched = null;
  let words = '';
  let observer = null;
  // undefined where the last answer stands: not laid out (its block is
  // hidden), so shown again it is drawn as it was from its first frame; or the
  // same answer.
  const read = () => {
    const now = label();
    if (now?.getClientRects?.().length === 0) return undefined;
    const on = Boolean(breaks(now));
    return on === watch.on ? undefined : on;
  };
  const write = (on) => {
    watch.on = on;
    changed();
  };
  const measureNextFrame = () => measureTogether(watch, read, write);
  const watch = {
    on: false,
    measure() {
      const on = read();
      if (on !== undefined) write(on);
    },
    // After each drawing: the label may be another element, or the same one
    // with other words, which may keep its box -- read then in the next
    // frame, as the observer would.
    follow() {
      const now = label();
      const text = now?.textContent ?? '';
      if (watched === now) {
        if (now && text !== words) measureNextFrame();
        words = text;
        return;
      }
      words = text;
      if (!now && watch.on) {
        // No label to hyphenate any more (cut, or an icon came beside it).
        watch.on = false;
        changed();
      }
      observer?.disconnect();
      observer = null;
      watched = now;
      if (now) measureNextFrame();
      if (!now || typeof ResizeObserver === 'undefined') return;
      // The label's box follows the width given, the font arriving and the
      // words: each may make a word fit or not.
      observer = new ResizeObserver(measureNextFrame);
      observer.observe(now);
    },
    disconnect() {
      observer?.disconnect();
      observer = null;
      watched = null;
      forgetMeasure(watch);
    },
  };
  return watch;
}
