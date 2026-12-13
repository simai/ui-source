import { INLINE_COMPONENTS, INLINE_MARKS, INLINE_OBJECT, breakSegment, currentInlineProps, fromSegments, inlineComponentView, inlineExtensions, isInlineComponent, normalizeInline, safeHref, toSegments } from './inline-model.mjs';

// Inline content to and from the DOM: what the inline editor reads back from
// an edited element (readInlineDom), what it draws into one
// (renderInlineDom), and offsets between the two (textOffset). Moved whole
// out of inline-editor.mjs (core.runtime 1.81.0, block standard F5), so core's
// SF.Composition gives them without the editor's toolbar, link window and
// words; inline-editor.mjs imports them from here and still names them.

const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD', 'TITLE', 'META', 'LINK', 'IMG', 'SVG', 'OBJECT', 'IFRAME', 'NOSCRIPT']);
const BLOCK = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'TABLE', 'BLOCKQUOTE', 'SECTION', 'ARTICLE']);
// While editing, an atom or an opaque node is one element that is not
// editable inside and carries its entry as JSON here, so reading the DOM back,
// and pasting what the editor copied, return the entry exactly.
const NODE_ATTRIBUTE = 'data-sf-inline-node';
const ATOM_TAGS = new Map(Object.entries(INLINE_COMPONENTS).map(([name, entry]) => [entry.tag.toUpperCase(), name]));
const isAtomElement = (node) => node?.nodeType === 1 && node.hasAttribute(NODE_ATTRIBUTE);
// A mark the editor has no element for is drawn as a span carrying its name,
// never as an element of that name, so it survives the DOM read-back.
const MARK_ATTRIBUTE = 'data-sf-inline-mark';
// The extension keys of a text run, a break or a link (inline model,
// 2026-11-11) ride on a wrapper span (or the <a>) as JSON, so the DOM
// read-back keeps them. Foreign paste loses them with the other
// data-sf-inline-* attributes.
const EXTRA_ATTRIBUTE = 'data-sf-inline-extra';
const readExtra = (node) => {
  const json = node?.nodeType === 1 ? node.getAttribute(EXTRA_ATTRIBUTE) : null;
  if (json === null) return null;
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length ? value : null;
  } catch {
    return null;
  }
};
const MARK_TAGS = new Map([['strong', 'strong'], ['em', 'em'], ['code', 'code'], ['strike', 's']]);
// A break the editor drew carries this attribute; any other <br> the browser
// or a paste brings is read as a break too, except the placeholder a browser
// keeps as the last child of an emptied or break-ended line.
const BREAK_ATTRIBUTE = 'data-sf-inline-break';
const isBreakElement = (node) => node?.nodeType === 1 && node.tagName === 'BR' && node.hasAttribute(BREAK_ATTRIBUTE);

/** The entry an atom element holds: its JSON, or for a drawn atom without it, its tag and declared attributes. */
function atomEntry(element) {
  const json = element.getAttribute(NODE_ATTRIBUTE);
  if (json !== null) {
    try {
      const entry = JSON.parse(json);
      // Only atoms and opaque nodes travel this way; text and links are read from the DOM.
      if (entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.type === 'string' && entry.type !== 'text' && entry.type !== 'link') return entry;
    } catch { /* not ours: read the element as markup */ }
    return null;
  }
  const name = ATOM_TAGS.get(element.tagName.toUpperCase());
  if (!name) return null;
  const declared = INLINE_COMPONENTS[name].props;
  const props = {};
  if (name === 'kbd') props.text = element.textContent.replace(/\s+/gu, ' ').trim();
  else for (const [key, kind] of Object.entries(declared)) {
    if (!element.hasAttribute(key)) continue;
    props[key] = kind === 'boolean' ? true : element.getAttribute(key);
  }
  // An element read back is written under the current names: a dated alias
  // attribute (sf-badge compact) becomes its new prop (icon-only).
  const current = currentInlineProps(name, props);
  const entry = { type: 'component', name, ...(Object.keys(current).length ? { props: current } : {}) };
  return isInlineComponent(entry) ? entry : null;
}

/** Reads inline content from any DOM subtree; foreign markup and styles are dropped. */
export function readInlineDom(root, { marks = INLINE_MARKS, links = true, collapse = false } = {}) {
  const segments = [];
  const carry = (extra, linkExtra, href) => ({ ...(extra ? { extra } : {}), ...(href && linkExtra ? { linkExtra } : {}) });
  const visit = (node, active, href, extra = null, linkExtra = null) => {
    if (node.nodeType === 3) {
      let text = node.nodeValue.replace(/\u00a0/gu, ' ').replace(/[\r\n\t\f\v]/gu, ' ');
      if (collapse) text = text.replace(/ {2,}/gu, ' ');
      if (text) segments.push({ text, marks: [...active], href, ...carry(extra, linkExtra, href) });
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1 && node !== root) {
      const entry = atomEntry(node);
      if (entry) {
        // An atom is never inside a link, even when pasted inside an <a>.
        segments.push({ text: INLINE_OBJECT, marks: [], href: entry.type === 'component' ? null : href, node: entry, ...(entry.type === 'component' ? {} : carry(null, linkExtra, href)) });
        return;
      }
    }
    if (node.nodeType === 1 && SKIP.has(node.tagName.toUpperCase())) return;
    const tag = node.nodeType === 1 ? node.tagName.toUpperCase() : '';
    const next = new Set(active);
    let nextHref = href;
    if (tag === 'STRONG' || tag === 'B') next.add('strong');
    if (tag === 'EM' || tag === 'I') next.add('em');
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') next.add('code');
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.add('strike');
    // A mark this editor cannot draw rides on its wrapper (renderInlineDom).
    const carried = node.nodeType === 1 ? node.getAttribute(MARK_ATTRIBUTE) : null;
    // Any non-empty name, the inline model's own rule (sortMarks).
    if (carried) next.add(carried);
    if (node.nodeType === 1 && node.style) {
      const weight = node.style.fontWeight;
      if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) next.add('strong');
      if (node.style.fontStyle === 'italic') next.add('em');
    }
    let nextExtra = extra;
    let nextLinkExtra = linkExtra;
    if (tag === 'A' && !href && links) {
      const candidate = node.getAttribute('href');
      if (safeHref(candidate)) {
        nextHref = candidate;
        nextLinkExtra = readExtra(node);
      }
    } else if (node.nodeType === 1 && tag !== 'A') {
      const own = readExtra(node);
      if (own) nextExtra = { ...(extra || {}), ...own };
    }
    if (tag === 'BR') {
      // A line break is a break (inline model 1.2.0), no longer a space. The
      // placeholder <br> a browser leaves as the last child of the edited
      // element (an emptied editor, or the empty line after a final break)
      // is not content; a break the editor drew says so itself.
      if (!node.hasAttribute(BREAK_ATTRIBUTE) && isLastLeaf(node, root)) return;
      segments.push({ ...breakSegment([...active], href, readExtra(node) || extra), ...carry(null, linkExtra, href) });
      return;
    }
    for (const child of node.childNodes) visit(child, next, nextHref, nextExtra, nextLinkExtra);
    // Nested blocks (pasted paragraphs) are separated by one space; the root is not.
    if (BLOCK.has(tag) && node !== root) segments.push({ text: ' ', marks: [], href: null });
  };
  visit(root, new Set(), null);
  // The field's marks limit the known ones; a mark the model does not know is
  // kept as it came, so an edit never drops it (validation still reports it).
  const allowed = new Set(marks);
  const keep = (mark) => allowed.has(mark) || !INLINE_MARKS.includes(mark);
  let content = fromSegments(segments.map((segment) => ({ ...segment, marks: segment.marks.filter(keep), href: links ? segment.href : null })));
  if (collapse) {
    const flat = toSegments(content);
    if (flat.length && !flat[0].node) flat[0] = { ...flat[0], text: flat[0].text.replace(/^ +/u, '') };
    if (flat.length && !flat.at(-1).node) flat[flat.length - 1] = { ...flat.at(-1), text: flat.at(-1).text.replace(/ +$/u, '') };
    content = fromSegments(flat);
  }
  return content;
}

/**
 * Renders inline content with the same element nesting as the Framework
 * renderer. An atom draws its component's element, an opaque node a
 * placeholder; both are not editable inside and carry their entry.
 */
export function renderInlineDom(doc, content) {
  const fragment = doc.createDocumentFragment();
  const object = (entry) => {
    const view = inlineComponentView(entry);
    const element = doc.createElement(view ? view.tag : 'span');
    if (view) {
      for (const [name, value] of view.attributes) element.setAttribute(name, value);
      if (view.text) element.textContent = view.text;
    } else element.textContent = INLINE_OBJECT;
    element.setAttribute('contenteditable', 'false');
    element.setAttribute(NODE_ATTRIBUTE, JSON.stringify(entry));
    return element;
  };
  const run = (entry) => {
    if (entry.type !== 'text' && entry.type !== 'break') return object(entry);
    let node;
    if (entry.type === 'break') {
      node = doc.createElement('br');
      node.setAttribute(BREAK_ATTRIBUTE, '');
    } else node = doc.createTextNode(entry.value);
    for (const mark of entry.marks || []) {
      const wrapper = doc.createElement(MARK_TAGS.get(mark) || 'span');
      if (!MARK_TAGS.has(mark)) wrapper.setAttribute(MARK_ATTRIBUTE, mark);
      wrapper.append(node);
      node = wrapper;
    }
    const extra = inlineExtensions(entry);
    if (extra) {
      const wrapper = doc.createElement('span');
      wrapper.setAttribute(EXTRA_ATTRIBUTE, JSON.stringify(extra));
      wrapper.append(node);
      node = wrapper;
    }
    return node;
  };
  const normalized = normalizeInline(content);
  for (const entry of normalized) {
    if (entry.type === 'link') {
      const anchor = doc.createElement('a');
      anchor.setAttribute('href', entry.href);
      const linkExtra = inlineExtensions(entry);
      if (linkExtra) anchor.setAttribute(EXTRA_ATTRIBUTE, JSON.stringify(linkExtra));
      for (const child of entry.children) anchor.append(run(child));
      fragment.append(anchor);
    } else fragment.append(run(entry));
  }
  // A line that ends on a break needs one more <br> to show its empty last
  // line; that one is the placeholder and is not read back.
  const last = normalized.at(-1);
  // It goes inside the marks of that break, so text typed on the new line
  // keeps them, as it would after a break inside a line.
  if (last?.type === 'break' || (last?.type === 'link' && last.children.at(-1)?.type === 'break')) {
    let host = fragment;
    while (host.lastChild?.nodeType === 1 && host.lastChild.tagName !== 'BR') host = host.lastChild;
    host.append(doc.createElement('br'));
  }
  return fragment;
}

// True when node is the last thing inside root: nothing follows it at any level.
function isLastLeaf(node, root) {
  for (let current = node; current && current !== root; current = current.parentNode) if (current.nextSibling) return false;
  return true;
}

// The units of offset inside root, in document order: text nodes outside
// atoms, and atom elements, which hold one unit each.
function units(root) {
  const list = [];
  const visit = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) list.push(child);
      else if (isAtomElement(child) || isBreakElement(child)) list.push(child);
      else if (child.nodeType === 1) visit(child);
    }
  };
  visit(root);
  return list;
}
const unitLength = (unit) => (unit.nodeType === 3 ? unit.nodeValue.length : 1);

/** Offset of a DOM position inside root: characters of text nodes, one per atom. */
export function textOffset(root, container, offset) {
  const range = root.ownerDocument.createRange();
  range.setStart(root, 0);
  range.setEnd(container, offset);
  let total = 0;
  for (const unit of units(root)) {
    if (unit === container) return total + offset;
    // A unit counts once its end is inside [root start, position].
    const [parent, index] = unit.nodeType === 3 ? [unit, unit.nodeValue.length] : [unit.parentNode, [...unit.parentNode.childNodes].indexOf(unit) + 1];
    if (range.comparePoint(parent, index) !== 0) break;
    total += unitLength(unit);
  }
  return total;
}

// The DOM position of an offset: inside a text node where one holds it, else
// beside the atom, so the caret never lands inside one.
export function locate(root, offset) {
  let total = 0;
  const list = units(root);
  for (const unit of list) {
    if (unit.nodeType === 3) {
      if (offset <= total + unit.nodeValue.length) return [unit, offset - total];
    } else if (offset <= total) return [unit.parentNode, [...unit.parentNode.childNodes].indexOf(unit)];
    total += unitLength(unit);
  }
  const last = list.at(-1);
  if (!last) return [root, 0];
  return last.nodeType === 3 ? [last, last.nodeValue.length] : [last.parentNode, [...last.parentNode.childNodes].indexOf(last) + 1];
}
