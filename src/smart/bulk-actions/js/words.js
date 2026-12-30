// The words of the row by the face they are drawn in (sf-bulk-actions 1.4.5).
let canvas = null;

// A text measurer for a face kept as {font, letterSpacing}, or null without a
// canvas: a button that is in «⋯» now has no element to ask.
export function faceWidth(face) {
  canvas ??= globalThis.document?.createElement('canvas') ?? null;
  const context = canvas?.getContext?.('2d');
  if (!context) return null;
  context.font = face.font;
  if ('letterSpacing' in context) context.letterSpacing = face.letterSpacing === 'normal' ? '0px' : face.letterSpacing;
  return (text) => context.measureText(text).width;
}

// The element a button's words stand in. A <button> keeps the browser's own
// font and draws its words in a label inside. An icon's name is no word, so an
// icon button has none (null): its font is not the words' one.
export function drawsWords(button) {
  for (let at = button; at;) {
    if ([...at.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) return at;
    at = [...at.children].find((child) => child.textContent.trim() && !child.matches('.sf-icon, sf-icon'));
  }
  return null;
}

export function wordsFace(element) {
  const {font, letterSpacing} = getComputedStyle(element);
  return {font, letterSpacing};
}
