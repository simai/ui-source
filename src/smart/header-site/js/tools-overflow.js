// What a collapsed bar gives up when its row has no room (owner decision
// q-cc03c96cb8, 2026-12-26: «лишнее в меню»): the row is always one line, and
// what does not fit stands in the bar's own menu, the side panel.
//
// The row engine's rules are kept (core/js/overflow-row.js, C155): what is
// pressed or main leaves later, and a row's action is drawn in the menu from
// the action itself (actionEntry) and presses it (controlOf). Its measuring
// (layoutActionRow) reads one flat flex row with one gap; the tools here stand
// in the page's own wrappers -- a name and a form inside a row inside the
// slot -- so the width is read from the tools as they are laid out, one step
// after another, and only the order is decided here.
import {actionEntry, controlOf, isMainAction, isPressed} from '../../../core/js/overflow-row.js';

export const OUT = 'sf-site-header-out';
export const CUT = 'sf-site-header-cut';

const TOLERANCE = 0.5;
const SKIP = 'template, script, style, dialog, [popover], [hidden], input[type="hidden"]';
const WRAPPER = 'div, form, nav, ul, ol, li, section';
const CONTROL = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]';
const SEARCH = 'sf-search, [icon="search"], [icon-start="search"], [role="search"], [type="search"]';

const isFramework = (element) => element.localName.startsWith('sf-')
  || Array.from(element.classList).some((name) => name.startsWith('sf-') && name !== OUT && name !== CUT);
const ownWords = (element) => Array.from(element.childNodes).some((node) => node.nodeType === 3 && node.textContent.trim());

// The tools one by one, reached through the page's plain wrappers.
export function toolLeaves(parent, found = []) {
  for (const child of parent.children) {
    if (child.matches(SKIP)) continue;
    if (child.matches(WRAPPER) && !isFramework(child) && child.children.length && !ownWords(child)) toolLeaves(child, found);
    else found.push(child);
  }
  return found;
}

// How a tool gives way. words: the page's own text, a person's name, cut
// first; control: one button or link, which the menu can press; fixed: what
// the menu cannot stand for (a field, a set of controls, an icon button with
// no name), so it stays. rank: the bigger leaves the sooner -- a plain
// control, the main or pressed one, one that opens a menu of its own (the
// profile); search never leaves.
export function describeTool(element) {
  const controls = element.matches(CONTROL) ? [element] : Array.from(element.querySelectorAll(CONTROL));
  if (!controls.length && !isFramework(element)) {
    return {element, kind: element.textContent.trim() ? 'words' : 'mark'};
  }
  if (element.matches(SEARCH) || element.querySelector(SEARCH)) return {element, kind: 'fixed'};
  const control = controlOf(element);
  if (controls.length !== 1 || !control?.matches('button, a[href]') || !actionEntry(element, 0).text) return {element, kind: 'fixed'};
  return {element, kind: 'control', rank: opensOwnMenu(element) ? 1 : isMainAction(element) || isPressed(element) ? 2 : 3};
}

export function opensOwnMenu(element) {
  return [element, controlOf(element)].some((one) => one && ((one.getAttribute('aria-haspopup') ?? 'false') !== 'false' || one.hasAttribute('aria-expanded')));
}

// The controls in the order they leave: by rank, and the last of equals first.
export function leaveOrder(tools, kept = null) {
  return tools.map((tool, at) => ({tool, at}))
    .filter(({tool}) => tool.kind === 'control' && tool.element !== kept)
    .sort((a, b) => (b.tool.rank - a.tool.rank) || (b.at - a.at))
    .map(({at}) => at);
}

// The bar's decision. room: the row's content box; menu: the menu button; gap:
// the row's gap; brand: {whole, least} or null -- least is the narrowest it is
// drawn (its picture is never squeezed, only its words are cut); names:
// [{whole, least}]; order: leaveOrder; width({names, out}): the tools' own
// width with the names at those widths (0: out of the bar) and the controls in
// out gone. In this order, each step only when the one before is not enough:
//   1. the names are cut, down to a letter and the ellipsis;
//   2. the brand leaves whole;
//   3. the names leave;
//   4. the controls leave, one by one.
export function planBar({room, menu, gap, brand, names, order, width}) {
  const span = (brandWidth, tools) => {
    const parts = [menu, brandWidth, tools].filter((part) => part > 0);
    return parts.reduce((sum, part) => sum + part, 0) + gap * Math.max(0, parts.length - 1);
  };
  const fits = (brandWidth, tools) => span(brandWidth, tools) <= room + TOLERANCE;
  const whole = names.map((name) => name.whole);
  const least = names.map((name) => name.least);
  const gone = names.map(() => 0);
  const brandWhole = brand?.whole ?? 0;
  if (fits(brandWhole, width({names: whole, out: []}))) return {brand: Boolean(brand), names: whole, out: []};
  // The room the cut names share, the first of them first.
  const shared = (brandWidth) => {
    let left = room - span(brandWidth, width({names: least, out: []}));
    return names.map((name) => {
      const more = Math.max(0, Math.min(left, name.whole - name.least));
      left -= more;
      return name.least + more;
    });
  };
  if (brand && fits(brand.least, width({names: least, out: []}))) return {brand: true, names: shared(brandWhole), out: []};
  if (names.length && fits(0, width({names: least, out: []}))) return {brand: false, names: shared(0), out: []};
  const out = [];
  const queue = [...order];
  while (queue.length && !fits(0, width({names: gone, out}))) out.push(queue.shift());
  return {brand: false, names: gone, out};
}

// Draws a state of the tools: names at their widths, controls out, and a
// wrapper that kept nothing out with them (its gap would stay behind).
export function drawTools(root, tools, {names, out}) {
  clearTools(root);
  let name = 0;
  tools.forEach((tool, at) => {
    if (tool.kind === 'words') {
      const width = names[name];
      const cut = width < tool.whole;
      name += 1;
      if (width <= 0) tool.element.classList.add(OUT);
      else if (cut) {
        tool.element.classList.add(CUT);
        tool.element.style.setProperty('--sf-site-header--words-size', `${width}px`);
      }
    } else if (out.includes(at) || (tool.kind === 'mark' && names.length && names.every((width) => width <= 0))) {
      tool.element.classList.add(OUT);
    }
  });
  for (const {element} of tools) {
    if (!element.classList.contains(OUT)) continue;
    let box = element.parentElement;
    while (box && box !== root.parentElement && toolLeaves(box).every((leaf) => leaf.classList.contains(OUT))) {
      box.classList.add(OUT);
      box = box.parentElement;
    }
  }
}

export function clearTools(root) {
  for (const element of [root, ...root.querySelectorAll(`.${OUT}, .${CUT}`)]) {
    element.classList.remove(OUT, CUT);
    element.style?.removeProperty('--sf-site-header--words-size');
    if (element !== root && element.getAttribute('style') === '') element.removeAttribute('style');
  }
}

// The brand's name for its row in the menu: the link's own, else its
// picture's, else its words.
export function brandName(brand) {
  const link = brand.querySelector('a[href]');
  const picture = brand.querySelector('img[alt]:not([alt=""]), svg[aria-label], svg > title');
  return (link?.getAttribute('aria-label') || link?.getAttribute('title')
    || brandWords(brand).map((element) => element.textContent.trim()).join(' ')
    || picture?.getAttribute('alt') || picture?.getAttribute('aria-label') || picture?.textContent || link?.hostname || '').trim();
}

// The elements that hold the brand's words, its picture's own title aside.
export function brandWords(brand) {
  const found = [];
  const walk = (element) => {
    if (element.localName === 'svg' || element.localName === 'sf-icon') return;
    if (ownWords(element)) found.push(element);
    else for (const child of element.children) walk(child);
  };
  walk(brand);
  return found;
}
