// A word wider than its button breaks with a hyphen (component.buttons
// 1.25.0, owner decision 2026-12-10, option B: «hyphenate only labels whose
// longest word is wider than the button»; ui-control board/decisions.md).
//
// D + B (1.24.0) wraps such a word inside itself without a sign. Hyphenation
// cannot be on for every label: hyphens: auto lowers a label's least content
// size, so a row of buttons that does not fit would narrow them and break
// short words (measured in the D + B study: «Отмена» on three lines in a 200 px
// row). So the button measures: only a label that stands alone in its button
// (the D + B rule's own label) and whose widest word is wider than the room
// the label has gets sf-button--hyphens; the sheet then turns hyphens: auto on
// for that label alone. A label on one line is never forced and is not
// measured further.
//
// The dictionary is the browser's for the label's language: the lang of the
// button or of the page, as CSS hyphens: auto reads it. Where the browser has
// no dictionary for that language, or the page says no lang, the word breaks
// as before, without the sign.
//
// Shared by the bundles that draw buttons: every bundle carries its own copy
// of this module, so the one ruler lives on the shared global.

/** The button a label stands alone in (the selector of the D + B rule). */
export const LABEL_ALONE = '.sf-button:not(.sf-button--truncate):has(> .sf-button-text-container):not(:has(> :not(.sf-button-text-container, .sf-button-spinner--overlay)))';

/** The class sf-button writes on the inner button while its label is forced. */
export const HYPHENS_CLASS = 'sf-button--hyphens';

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

const GRAIN = 0.5;

/**
 * Whether this browser keeps the label's room while it hyphenates: the room
 * rule is a calc-size() floor (D, 1.24.0). Without it (WebKit, Firefox today)
 * hyphens: auto would let the label shrink to a sliver and its pieces spill
 * out of the button, so there the word breaks as in 1.24.0, without the sign
 * (option B: where B cannot be drawn it looks like A).
 */
export function canHyphenate() {
  try {
    return Boolean(globalThis.CSS?.supports?.('min-inline-size', 'calc-size(min-content, size)'));
  } catch {
    return false;
  }
}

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
 * Whether a label's longest word is wider than the room it has, so the button
 * breaks it: the case option B hyphenates. A label on one line is not.
 */
export function forcesWord(label) {
  if (!label?.isConnected || !canHyphenate()) return false;
  const button = label.parentElement;
  try {
    if (!button?.matches(LABEL_ALONE)) return false;
  } catch {
    return false;
  }
  const style = getComputedStyle(label);
  const line = px(style.lineHeight) || px(style.fontSize) * 1.2;
  const height = label.getBoundingClientRect().height - px(style.paddingBlockStart) - px(style.paddingBlockEnd);
  if (!line || height < line * 1.5) return false;
  return widestWord(label, style) > labelRoom(label, style) + GRAIN;
}
