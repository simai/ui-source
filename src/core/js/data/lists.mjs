// The open lists of sf.data 1.0.0 (registry.json `lists`) and the fallback a consumer shows for a
// value it does not know (SPEC §11, F1), plus RFC 6902 applied locally for a
// source that does not take `patch` (§8.1, §8.5).
//
// A minor version may add values to an open list; a 1.0 consumer never fails
// on one: it shows the fallback, or does not offer what it cannot name.

export const KNOWN = Object.freeze({
  answer: ['applied', 'conflict', 'refused', 'unavailable'],
  type: ['string', 'text', 'html', 'integer', 'number', 'decimal', 'money', 'boolean', 'date', 'datetime', 'time', 'enum', 'ref', 'url', 'file', 'list', 'object', 'localized'],
  filter_op: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'nin', 'between', 'contains', 'starts', 'null', 'preset'],
  paging: ['cursor', 'offset'],
  scope: ['public', 'shared', 'private'],
  severity: ['error', 'warning'],
  confirm_mode: ['always', 'server', 'never'],
  action_scope: ['record', 'selection', 'filter'],
  layout: ['table', 'list', 'cards', 'tree', 'chart', 'form'],
  tone: ['neutral', 'info', 'success', 'warning', 'danger'],
  job_state: ['queued', 'running', 'succeeded', 'failed', 'canceled'],
  pin: ['start', 'end'],
  notice: ['changed'],
});

// list -> the value shown for one the consumer does not know (§11 table).
const FALLBACK = Object.freeze({
  scope: 'private',
  severity: 'error',
  confirm_mode: 'always',
  layout: 'table',
  tone: 'neutral',
  job_state: 'running',
  pin: null,
});

/** The value a consumer acts on for `value` of the open list `list`. */
export function fallback(list, value) {
  const known = KNOWN[list];
  if (!known) return value;
  if (known.includes(value)) return value;
  if (list === 'scope' && value === undefined) return 'private';
  return Object.prototype.hasOwnProperty.call(FALLBACK, list) ? FALLBACK[list] : null;
}

/** Whether a consumer may offer `value` of an open list it acts on (filter ops, paging modes, action scopes). */
export const offerable = (list, value) => Boolean(KNOWN[list]?.includes(value));

/** How a field of an unknown type is shown: its JSON value as plain text, never dropped (§11). */
export function plainText(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** A problem with its severity as the consumer acts on it (unknown → error). */
export const problemShown = (problem) => ({...problem, severity: fallback('severity', problem?.severity ?? 'error')});

// ---------------------------------------------------------------- RFC 6902

const unescape = (part) => part.replace(/~1/gu, '/').replace(/~0/gu, '~');
const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function parentOf(doc, path) {
  if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('patch-failed');
  const parts = path.slice(1).split('/').map(unescape);
  const last = parts.pop();
  let node = doc;
  for (const part of parts) {
    if (node === null || typeof node !== 'object') throw new Error('patch-failed');
    node = Array.isArray(node) ? node[Number(part)] : node[part];
  }
  if (node === null || typeof node !== 'object') throw new Error('patch-failed');
  return {node, last};
}

function getAt(doc, path) {
  if (path === '') return doc;
  const {node, last} = parentOf(doc, path);
  return Array.isArray(node) ? node[Number(last)] : node[last];
}

/**
 * Applies JSON Patch operations to a copy of `doc` (add, remove, replace,
 * move, copy, test). Throws an Error 'patch-failed' when one does not apply.
 */
export function applyPatch(doc, operations) {
  let out = clone(doc);
  for (const operation of operations ?? []) {
    const {op, path} = operation;
    if (path === '') {
      if (op === 'test') { if (JSON.stringify(out) !== JSON.stringify(operation.value)) throw new Error('patch-failed'); continue; }
      if (op === 'replace' || op === 'add') { out = clone(operation.value); continue; }
      throw new Error('patch-failed');
    }
    if (op === 'test') {
      if (JSON.stringify(getAt(out, path)) !== JSON.stringify(operation.value)) throw new Error('patch-failed');
      continue;
    }
    let value = clone(operation.value);
    if (op === 'move' || op === 'copy') {
      value = clone(getAt(out, operation.from));
      if (value === undefined) throw new Error('patch-failed');
      if (op === 'move') {
        const from = parentOf(out, operation.from);
        if (Array.isArray(from.node)) from.node.splice(Number(from.last), 1);
        else delete from.node[from.last];
      }
    }
    const {node, last} = parentOf(out, path);
    if (Array.isArray(node)) {
      const index = last === '-' ? node.length : Number(last);
      if (!Number.isInteger(index) || index < 0 || index > node.length) throw new Error('patch-failed');
      if (op === 'remove') { if (index >= node.length) throw new Error('patch-failed'); node.splice(index, 1); }
      else if (op === 'replace') { if (index >= node.length) throw new Error('patch-failed'); node[index] = value; }
      else if (op === 'add' || op === 'move' || op === 'copy') node.splice(index, 0, value);
      else throw new Error('patch-failed');
    } else if (op === 'remove') {
      if (!(last in node)) throw new Error('patch-failed');
      delete node[last];
    } else if (op === 'replace') {
      if (!(last in node)) throw new Error('patch-failed');
      node[last] = value;
    } else if (op === 'add' || op === 'move' || op === 'copy') {
      node[last] = value;
    } else throw new Error('patch-failed');
  }
  return out;
}

/** The top-level fields a patch touches (`/title/ru` → `title`). */
export const patchedFields = (operations) => [...new Set((operations ?? [])
  .filter((operation) => operation.op !== 'test')
  .flatMap((operation) => [operation.path, operation.from].filter((path) => typeof path === 'string' && path.startsWith('/')))
  .map((path) => unescape(path.slice(1).split('/')[0])))];
