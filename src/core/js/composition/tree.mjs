// The block tree of a Composition Document: where a node stands, its
// ancestors, its children in slot order, new ids and copies with new ids.
// Pure functions over plain JSON; nothing here knows about the page.
//
// Provenance: the shared editing parts of SIMAI Editor (ui-editor
// package/src/smart/editor/js/tree.mjs) were moved into the SIMAI Framework
// core by their rightholder, Rim Zabarov (owner decision 2026-11-10,
// composition F3.1). This file is written for the Framework and is licensed
// with it (REUSE.toml: Apache-2.0); no SIMAI Editor code is imported.
import { isPlainObject } from './canonical.mjs';

export { isPlainObject };

/** A deep copy of plain JSON; undefined stays undefined. */
export const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Whether two plain JSON values are the same (key order counts). */
export const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

/** The children of a node in slot order: [{slot, index, node}]. */
export function childrenOf(node) {
  const out = [];
  for (const [slot, list] of Object.entries(isPlainObject(node?.slots) ? node.slots : {})) {
    (Array.isArray(list) ? list : []).forEach((child, index) => out.push({ slot, index, node: child }));
  }
  return out;
}

/** Calls visit(node, parent, slot, index) for every node, parents first; visit returns false to skip a node's children. */
export function walk(root, visit, parent = null, slot = '', index = 0) {
  if (!isPlainObject(root)) return;
  if (visit(root, parent, slot, index) === false) return;
  for (const child of childrenOf(root)) walk(child.node, visit, root, child.slot, child.index);
}

/** Where a node stands: {node, parent, slot, index, ancestors} (ancestors from the root down to the parent), or null. */
export function locate(root, id) {
  if (!isPlainObject(root) || id === undefined || id === null) return null;
  if (root.id === id) return { node: root, parent: null, slot: '', index: 0, ancestors: [] };
  const trail = [root];
  const search = (node) => {
    for (const child of childrenOf(node)) {
      if (child.node?.id === id) return { node: child.node, parent: node, slot: child.slot, index: child.index, ancestors: [...trail] };
      trail.push(child.node);
      const found = search(child.node);
      trail.pop();
      if (found) return found;
    }
    return null;
  };
  return search(root);
}

/** Every id of a subtree, added to `into`. */
export function idsOf(node, into = new Set()) {
  walk(node, (current) => {
    if (current.id !== undefined) into.add(current.id);
  });
  return into;
}

/**
 * Makes ids `<prefix><n>` (n in base 36) that no node of the tree holds;
 * the ids it gives are taken too. next.reserve(node) marks a subtree's ids
 * taken (a node inserted from outside).
 */
export function idMaker(root, prefix = 'e') {
  const taken = idsOf(root);
  let count = taken.size;
  const next = () => {
    let id;
    do id = `${prefix}${(count += 1).toString(36)}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };
  next.reserve = (node) => idsOf(node, taken);
  next.taken = (id) => taken.has(id);
  return next;
}

/**
 * A copy of a subtree with new ids all through it. Runtime links inside the
 * copy follow the ids: a binding with owner 'section' and ref '<id>#<state>'
 * points at the copied node.
 */
export function freshCopy(node, next) {
  const copy = clone(node);
  const map = new Map();
  walk(copy, (current) => {
    const id = next();
    map.set(current.id, id);
    current.id = id;
  });
  walk(copy, (current) => {
    if (!Array.isArray(current.bindings)) return;
    current.bindings = current.bindings.map((binding) => {
      if (binding?.owner !== 'section' || typeof binding.ref !== 'string') return binding;
      const [from, state] = binding.ref.split('#');
      return map.has(from) ? { ...binding, ref: `${map.get(from)}#${state}` } : binding;
    });
  });
  return copy;
}

/** The list of a slot, made when it is missing. */
export function slotList(node, slot) {
  if (!isPlainObject(node.slots)) node.slots = {};
  if (!Array.isArray(node.slots[slot])) node.slots[slot] = [];
  return node.slots[slot];
}

/** Puts a node into a slot at an index (clamped to the list). */
export function insertAt(parent, slot, index, node) {
  const list = slotList(parent, slot);
  list.splice(Math.max(0, Math.min(index, list.length)), 0, node);
}

/** Takes the node at an index out of a slot; null when there is none. */
export function removeAt(parent, slot, index) {
  const list = parent?.slots?.[slot];
  if (!Array.isArray(list)) return null;
  return list.splice(index, 1)[0] ?? null;
}

/** Whether `id` stands inside the subtree of `ancestorId` (or is it). */
export function within(root, ancestorId, id) {
  const at = locate(root, ancestorId);
  return Boolean(at && locate(at.node, id));
}

// Where a report entry points (contract edition 1.2): a JSON Pointer
// (RFC 6901) from the Document reported on, and the id of the nearest node.
// A loss or a diagnostic keeps its 1.1 `path` byte for byte beside them
// (deprecated, removed only in edition 2.0.0, not before 2027-06-30).

/** One RFC 6901 reference token. */
export const pointerToken = (key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1');

/** The JSON Pointer of a list of keys. */
export const pointerFrom = (keys) => keys.map((key) => `/${pointerToken(key)}`).join('');

// The keys of the `$`-form: `.name` and `[index]` steps after a start. A key
// may hold a dot (an extension key vendor.example:feature): with the value
// the path starts at, the longest key it holds wins.
function stepsOf(rest, start = undefined) {
  const keys = [];
  let value = start;
  let at = 0;
  while (at < rest.length) {
    const index = /^\[(\d+)\]/u.exec(rest.slice(at));
    if (index) {
      keys.push(Number(index[1]));
      value = Array.isArray(value) ? value[Number(index[1])] : undefined;
      at += index[0].length;
      continue;
    }
    if (rest[at] !== '.') return null;
    const tail = rest.slice(at + 1);
    const plain = /^[^.[\]]+/u.exec(tail);
    if (!plain) return null;
    let key = plain[0];
    if (isPlainObject(value) && !Object.hasOwn(value, key)) {
      const held = Object.keys(value).filter((name) => tail.startsWith(name) && /^(?:$|[.[])/u.test(tail.slice(name.length))).sort((left, right) => right.length - left.length)[0];
      if (held) key = held;
    }
    keys.push(key);
    value = isPlainObject(value) ? value[key] : undefined;
    at += 1 + key.length;
  }
  return keys;
}

/** Calls visit(node, pointer) for every node of a Document's tree, the root first. */
function eachNode(root, visit, pointer = '/root') {
  if (!isPlainObject(root)) return;
  visit(root, pointer);
  for (const { slot, index, node } of childrenOf(root)) eachNode(node, visit, `${pointer}/slots/${pointerToken(slot)}/${index}`);
}

/**
 * The JSON Pointer of a report path: the `$`-form (`$.root.slots.default[2].data.src`)
 * as it stands, the node-anchored form (`node:<id>.data.src`) through the
 * Document. '' is the whole Document; null when the path names nothing it can follow.
 */
export function pointerOf(path, document = undefined) {
  if (typeof path !== 'string') return null;
  if (path === '' || path === '$') return '';
  if (path.startsWith('$')) {
    const keys = stepsOf(path.slice(1), document);
    return keys ? pointerFrom(keys) : null;
  }
  if (!path.startsWith('node:') || !isPlainObject(document)) return null;
  const anchored = path.slice(5);
  let best = null;
  eachNode(document.root, (node, pointer) => {
    if (typeof node.id !== 'string' || !anchored.startsWith(node.id)) return;
    const next = anchored.charAt(node.id.length);
    if (next !== '' && next !== '.' && next !== '[') return;
    if (!best || node.id.length > best.id.length) best = { id: node.id, pointer, node };
  });
  if (!best) return null;
  const keys = stepsOf(anchored.slice(best.id.length), best.node);
  return keys ? `${best.pointer}${pointerFrom(keys)}` : null;
}

/** The id of the nearest node a pointer stands in (the node itself or its closest ancestor), or null. */
export function nodeAt(document, pointer) {
  if (!isPlainObject(document) || typeof pointer !== 'string' || !pointer.startsWith('/root')) return null;
  const keys = pointer.split('/').slice(1).map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
  let value = document.root;
  let nearest = isPlainObject(value) && typeof value.id === 'string' ? value.id : null;
  // A node stands at /root and at slots/<name>/<index> under a node.
  for (let index = 1; index + 2 < keys.length; index += 3) {
    if (keys[index] !== 'slots' || !isPlainObject(value?.slots)) break;
    const list = value.slots[keys[index + 1]];
    const child = Array.isArray(list) && /^(0|[1-9]\d*)$/u.test(keys[index + 2] ?? '') ? list[Number(keys[index + 2])] : undefined;
    if (!isPlainObject(child)) break;
    value = child;
    if (typeof child.id === 'string') nearest = child.id;
  }
  return nearest;
}

/**
 * A report entry with `pointer` and `node` beside its `path`: {code, pointer,
 * node?, path, ...}. An entry that already has a pointer keeps it (a
 * producer that knows the stored address better, an outlet's content).
 */
export function withPointer(entry, document = undefined) {
  if (!isPlainObject(entry) || typeof entry.path !== 'string') return entry;
  // Settled already: an entry with its node, or one about another Document (`in`).
  if (typeof entry.pointer === 'string' && ('node' in entry || entry.in !== undefined)) return entry;
  const pointer = typeof entry.pointer === 'string' ? entry.pointer : pointerOf(entry.path, document);
  if (pointer === null) return entry;
  const node = nodeAt(document, pointer);
  const { code, pointer: _pointer, ...rest } = entry;
  return { code, pointer, ...(node !== null ? { node } : {}), ...rest };
}

/** A list of report entries, each with its pointer and node. */
export const withPointers = (entries, document = undefined) => (Array.isArray(entries) ? entries.map((entry) => withPointer(entry, document)) : entries);

export default { childrenOf, clone, freshCopy, idMaker, idsOf, insertAt, isPlainObject, locate, nodeAt, pointerFrom, pointerOf, pointerToken, removeAt, same, slotList, walk, withPointer, withPointers, within };
