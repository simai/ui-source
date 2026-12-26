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
// The measure itself -- the ruler, the room, the watch -- is
// core/js/word-break.js, one for every element that breaks a word
// (component.buttons 1.26.0).

import {breaksWord} from '../../../core/js/word-break.js';

/** The button a label stands alone in (the selector of the D + B rule). */
export const LABEL_ALONE = '.sf-button:not(.sf-button--truncate):has(> .sf-button-text-container):not(:has(> :not(.sf-button-text-container, .sf-button-spinner--overlay)))';

/** The class sf-button writes on the inner button while its label is forced. */
export const HYPHENS_CLASS = 'sf-button--hyphens';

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
  return breaksWord(label);
}
