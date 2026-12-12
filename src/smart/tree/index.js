// A tree of entries: folders that open, files and links. One Tab stop walked
// with the arrows, an optional selection, and drops of records and files on an
// entry.
//
// The entries (standard simai.smart-component 1.3.8 §18; simai/ui-source#43).
// The tree draws them itself, flat, as rows of class markup -- the row
// sf-tree-item draws (../tree-item/js/templates/row.js) -- keyed by id, so a
// change of one entry rewrites that row in place and nothing else. Drawn as a
// nest of sf-tree-item elements, each with sf-icon elements in it, a tree of
// 2 000 nodes took 33 s to draw and 16.6 s for any change: every change built
// every element again, and every element that drew asked every other one for
// its tab stop. Over 300 visible entries only the rows in view of the nearest
// scroller are drawn, between two spacers (§18.4, `window`).
//
// From its component.json (§3, §4, §8): the settings are made by
// core/js/element-manifest.js; the events are open, select, toggle, move,
// attach and window, the old names their dated aliases (aliases.json).
import SfBaseElement from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {isTreeItemNode, treeItemNodeToData} from '../tree-item/js/node-data.js';
import {instancePath, partId} from '../../core/js/instance-path.js';
import {fileKind, fileType} from '../../core/js/file-types/index.js';
import {createInlineSpinner} from '../../component/spinner/js/_spinner-draw';
import {filesDrop, carriesFiles} from '../../core/js/files-drop.js';
import {rowsWindow} from '../../core/js/rows-window.js';
import { renderTreeTemplate, renderStaticTreeTemplate, renderTreeStateTemplate } from './js/templates/default';
import {connectDeclared, followData} from '../../core/js/data/follow.mjs';
import {treeData} from './data.mjs';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// What a list writes when its rows are dragged: {ids, source}.
const RECORDS_TYPE = 'application/x-sf-records+json';
// Quality profile gate 17 (window_from_entries): a tree that may hold more
// entries than this draws only those in view.
const WINDOW_FROM = 300;
// Rows drawn beyond the view on each side, and the height a row is taken to
// have before one has been measured.
const WINDOW_MARGIN = 20;
const ROW_GUESS = 48;

// An entry id as the local part of an element id: every character outside
// [A-Za-z0-9_-] written as _<hex>, so two ids never meet in one.
const idWord = (id) => String(id).replace(/[^A-Za-z0-9_-]/gu, (char) => `_${char.codePointAt(0).toString(16)}`);

// A branch: an entry with children, or one that says it has them before they
// are loaded (has-children). A file is never one.
const isBranch = (entry) => entry.kind !== 'file' && (entry.childIds.length > 0 || entry.hasChildren);
// A folder: a branch, or an entry the host calls one with nothing in it
// (C102: no children is a leaf unless kind="folder").
const isFolder = (entry) => isBranch(entry) || entry.kind === 'folder';
// The rows a lazy branch shows under itself (C102 item 6) are keyed by its id.
const PLACEHOLDER = '\u0000';

const text = (value) => (value === undefined || value === null ? '' : String(value));
const pick = (item, kebab, camel) => (item[kebab] !== undefined ? item[kebab] : item[camel]);

// One entry as the tree holds it: the fields of component.json's entry shape
// (kebab-case), read from the camelCase ones too, with its id (§18.1).
function normalizeEntry(item, place) {
  if (!item || typeof item !== 'object') return null;
  const value = text(item.value);
  const id = text(item.id ?? (value !== '' ? value : place));
  const children = Array.isArray(item.children) ? item.children : [];
  return {
    id,
    value,
    label: text(item.label ?? item.text ?? item.title),
    href: text(item.href),
    target: text(item.target),
    rel: text(item.rel),
    // `kind` is one of the twelve words of core file-types (C102); `type` the
    // legacy name. No kind: the entry's place says it -- children make a
    // folder, none a leaf whose name may say its type.
    kind: fileKind(item.kind || item.type),
    open: Boolean(item.open),
    selected: Boolean(item.selected),
    active: Boolean(item.active),
    disabled: Boolean(item.disabled),
    // A branch whose children are not here yet (TR-5): it shows the chevron
    // and opens, and its toggle is the host's cue to load them.
    hasChildren: Boolean(pick(item, 'has-children', 'hasChildren')),
    // A name (C102), or false for none; empty or true: chosen by kind,
    // extension and place.
    icon: item.icon === false || item.icon === 'false' ? false : typeof item.icon === 'string' && item.icon !== 'true' ? item.icon : '',
    // A second text after the name, a highlighted line, the «…» line, a
    // hidden page, and a lazy branch whose children failed to load (C102).
    note: text(item.note),
    // What the tooltip of a cut name says (GB28, Larena F8): a fuller name
    // than the row shows -- a path, a technical name. Empty: the name itself.
    // Shown only while the name is cut, as the name's tooltip is.
    hint: text(item.hint),
    mark: Boolean(item.mark),
    more: Boolean(item.more),
    hidden: Boolean(item.hidden),
    error: Boolean(item.error),
    openIcon: text(pick(item, 'open-icon', 'openIcon')),
    closedIcon: text(pick(item, 'closed-icon', 'closedIcon')),
    chevronOpenIcon: text(pick(item, 'chevron-open-icon', 'chevronOpenIcon')),
    chevronClosedIcon: text(pick(item, 'chevron-closed-icon', 'chevronClosedIcon')),
    openLabel: text(pick(item, 'open-label', 'openLabel')),
    closeLabel: text(pick(item, 'close-label', 'closeLabel')),
    revision: text(item.revision),
    children,
  };
}

const TreeElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  // The chevron's names (open-label, close-label) are the tree's own words
  // too, as sf-tree-item says them: a language file registers words under
  // one component's name (C282).
  lang: languageFiles,
  source: 'ru',
  aliases,
  actions: {
    expand({id}) { return this.setEntryOpen(id, true); },
    collapse({id}) { return this.setEntryOpen(id, false); },
    'expand-all'() { return this.setAllOpen(true); },
    'collapse-all'() { return this.setAllOpen(false); },
    'focus-entry'({id}) {
      const at = this._rows.findIndex((row) => row.id === text(id));
      if (at < 0) return {outcome: 'refused', reason: 'unknown'};
      this.focusRow(at);
      return {outcome: 'applied'};
    },
  },
});

class SfTree extends TreeElement {
  constructor() {
    super();
    this._itemObserver = null;
    this._source = [];
    this._entries = new Map();
    this._open = new Map();
    this._rows = [];
    this._tabStop = null;
    this._typeahead = '';
    this._typeaheadTimer = null;
    this._window = {first: 0, last: -1};
    this._gap = 0;
    // The window over the rows (§18.4) is core's rows window (FO2-5, the
    // one sf-list draws by): each row's height kept by its id, the range
    // held around a row a key went to, the scroll of any box between the
    // tree and the page followed.
    this._rowsWindow = rowsWindow({
      body: () => this.querySelector(':scope > .sf-tree'),
      rows: () => [...this.querySelectorAll(':scope > .sf-tree > .sf-tree-item')],
      onMove: () => this.requestComponentUpdate('window'),
      from: WINDOW_FROM + 1,
      margin: WINDOW_MARGIN,
      guess: ROW_GUESS,
      key: (index) => this._rows[index]?.id,
    });
    // The drawn entries whose name the line cuts (TR-14): their rows carry a
    // tooltip with the whole name.
    this._cut = new Set();
    this._resize = null;
    // Lazy branches whose retry was pressed: they show «Загрузка…» again
    // until the host answers with a new items (C102 item 6).
    this._retrying = new Set();
    this._spinners = new Map();
    // The first read failed with nothing shown (loadFailed): {kind, text}.
    this._failure = null;
  }

  // ---- the entries -------------------------------------------------------

  // Entries may arrive as data or as sf-tree-item children. The children are
  // read once and removed, and the tree watches only for children appearing.
  get items() {
    return this._source;
  }

  set items(value) {
    this._source = Array.isArray(value) ? value : [];
    // Entries given (an empty list too) answer the first read: its loading
    // sign or its failure goes.
    this._failure = null;
    if (this.loading) this.loading = false;
    this.takeEntries(true);
    this.requestComponentUpdate('items');
  }

  captureInitialItems(append = false) {
    const nodes = Array.from(this.childNodes || []).filter(isTreeItemNode);
    if (!nodes.length) return false;
    const next = nodes.map(treeItemNodeToData);
    this._source = append ? [...this._source, ...next] : next;
    nodes.forEach((node) => node.remove());
    this.takeEntries(false);
    return true;
  }

  observeItemChildren() {
    if (this._itemObserver) return;
    this._itemObserver = new MutationObserver((mutations) => {
      const added = mutations.some((mutation) => Array.from(mutation.addedNodes || []).some(isTreeItemNode));
      if (added && this.captureInitialItems(true)) this.requestComponentUpdate('items');
    });
    this._itemObserver.observe(this, {childList: true});
  }

  // Reads the source into entries by id. The open state of an id seen before
  // survives (§18.1 entry state); the selection keeps the ids still present,
  // or is set by the entries when they say selected (§18.2).
  takeEntries(fromData) {
    const entries = new Map();
    const said = [];
    const walk = (list, parent, prefix) => list.map((item, index) => {
      const entry = normalizeEntry(item, prefix ? `${prefix}/${index}` : String(index));
      if (!entry || entries.has(entry.id)) return null;
      entry.parent = parent;
      entries.set(entry.id, entry);
      if (!this._open.has(entry.id)) this._open.set(entry.id, entry.open);
      if (entry.selected) said.push(entry.id);
      entry.childIds = walk(entry.children, entry.id, entry.id).filter(Boolean);
      return entry.id;
    });
    this._roots = walk(this._source, null, '').filter(Boolean);
    this._rowsDirty = true;
    for (const id of [...this._open.keys()]) if (!entries.has(id)) this._open.delete(id);
    this._entries = entries;
    this._retrying.clear();
    for (const id of [...this._spinners.keys()]) if (!entries.has(id)) this._spinners.delete(id);
    const before = this.selectionIds();
    let next;
    if (said.length) next = this.multiple() ? said : [said.at(-1)];
    else next = before.filter((id) => entries.has(id));
    this.writeSelection(next, {quiet: !fromData || same(before, next)});
  }

  // The visible entries in order, with their level and place among siblings.
  // Kept until the entries or an open state change: a scroll only moves the
  // window over the same rows.
  flatten() {
    if (!this._rowsDirty && this._rows) return this._rows;
    this._rowsDirty = false;
    const rows = [];
    const visit = (ids, level) => ids.forEach((id, index) => {
      const entry = this._entries.get(id);
      const branch = isBranch(entry);
      const open = branch && this._open.get(id) === true;
      rows.push({id, entry, level, setsize: ids.length, posinset: index + 1, branch, open});
      if (open) visit(entry.childIds, level + 1);
      // An open lazy branch with nothing loaded yet: a «Загрузка…» row, or the
      // error row with its retry when the host said the load failed.
      if (open && !entry.childIds.length && entry.hasChildren) {
        const placeholder = entry.error && !this._retrying.has(id) ? 'error' : 'loading';
        rows.push({id: `${id}${PLACEHOLDER}${placeholder}`, placeholder, entry: {id: `${id}${PLACEHOLDER}`, parent: id, childIds: [], label: '', value: entry.value, disabled: placeholder === 'loading', placeholder}, level: level + 1, setsize: 1, posinset: 1, branch: false, open: false});
      }
    });
    visit(this._roots || [], 1);
    this._rows = rows;
    this._hasBranches = rows.some((row) => row.branch) || [...this._entries.values()].some(isBranch);
    return rows;
  }

  // ---- selection (§18.2) -------------------------------------------------

  // many and check keep a list of ids; one keeps one.
  multiple() {
    return this.selection === 'many' || this.selection === 'check';
  }

  selectionIds() {
    if (this.multiple()) return Array.isArray(this.selectedIds) ? this.selectedIds.map(text) : [];
    const one = text(this.selected);
    return one ? [one] : [];
  }

  // The selection as a set, kept while the value it is read from is the same
  // array (or id): a row asks whether it is selected on every drawing, and a
  // tree of 10 000 entries all checked scanned a 10 000-id list per row and
  // per entry -- 73 ms a change (simai/ui-source#43, tests/browser/tree-scale).
  selectionSet() {
    const source = this.multiple() ? this.selectedIds : text(this.selected);
    if (this._selectionSource !== source || !this._selectionSet) {
      this._selectionSource = source;
      this._selectionSet = new Set(this.selectionIds());
    }
    return this._selectionSet;
  }

  writeSelection(ids, {quiet = true} = {}) {
    const wanted = new Set(ids);
    const ordered = [...this._entries.keys()].filter((id) => wanted.has(id));
    this.__sfManifestData = this.__sfManifestData || {};
    this.__sfManifestData['selected-ids'] = ordered;
    const current = ids.at(-1) ?? '';
    if (text(this.getAttribute('selected')) !== current) {
      if (current) this.setAttribute('selected', current);
      else this.removeAttribute('selected');
    }
    if (!quiet) this.requestComponentUpdate('selection');
    return ordered;
  }

  get selectedIds() {
    return this.__sfManifestData?.['selected-ids'] ?? [];
  }

  set selectedIds(value) {
    this.writeSelection((Array.isArray(value) ? value : []).map(text));
    this.requestComponentUpdate('selected-ids');
  }

  isSelected(id) {
    return this.selection !== 'none' && this.selectionSet().has(id);
  }

  // ---- checks (selection="check", C102 item 7) ---------------------------

  // Every entry's check: 'true', 'false' or 'mixed'. A branch is what its
  // children are -- all checked, none, or some (mixed); a branch in the list
  // whose children are not in it checks them (children that arrived after it
  // was checked, or a list that names only the parent).
  checkStates() {
    const set = this.selectionSet();
    const states = new Map();
    const visit = (id, inherited) => {
      const entry = this._entries.get(id);
      const own = inherited || set.has(id);
      if (!entry.childIds.length) {
        states.set(id, own ? 'true' : 'false');
        return;
      }
      for (const child of entry.childIds) visit(child, own);
      states.set(id, branchCheck(entry.childIds.map((child) => states.get(child))));
    };
    for (const id of this._roots || []) visit(id, false);
    return states;
  }

  // A press or Space on a row: it and everything under it take the opposite
  // of its check, and every branch above it is what its children now are.
  checkRow(row) {
    const states = this.checkStates();
    const on = states.get(row.id) !== 'true';
    const mark = (id) => {
      states.set(id, on ? 'true' : 'false');
      for (const child of this._entries.get(id).childIds) mark(child);
    };
    mark(row.id);
    for (let parent = row.entry.parent; parent !== null && parent !== undefined; parent = this._entries.get(parent)?.parent) {
      const entry = this._entries.get(parent);
      if (!entry) break;
      states.set(parent, branchCheck(entry.childIds.map((child) => states.get(child))));
    }
    const ordered = this.writeSelection([...states].filter(([, state]) => state === 'true').map(([id]) => id), {quiet: false});
    this.sfEmit('select', {ids: ordered, id: row.id, selected: on});
  }

  selectRow(row) {
    const mode = this.selection;
    if (row.placeholder) return;
    if (mode === 'check') {
      this.checkRow(row);
      return;
    }
    if (mode !== 'one' && mode !== 'many') return;
    const ids = this.selectionIds();
    const on = mode === 'many' ? !ids.includes(row.id) : true;
    const next = mode === 'many' ? (on ? [...ids, row.id] : ids.filter((id) => id !== row.id)) : [row.id];
    const ordered = this.writeSelection(next, {quiet: false});
    this.sfEmit('select', {ids: ordered, id: row.id, selected: on});
  }

  // ---- open state (§18.1) ------------------------------------------------

  setEntryOpen(id, open) {
    const entry = this._entries.get(text(id));
    if (!entry) return {outcome: 'refused', reason: 'unknown'};
    if (!isBranch(entry)) return {outcome: 'refused', reason: 'leaf'};
    if (entry.disabled) return {outcome: 'refused', reason: 'disabled'};
    if (this._open.get(entry.id) === Boolean(open)) return {outcome: 'applied'};
    this._open.set(entry.id, Boolean(open));
    this._rowsDirty = true;
    this.requestComponentUpdate('open');
    this.sfEmit('toggle', {id: entry.id, open: Boolean(open), value: entry.value});
    return {outcome: 'applied'};
  }

  // The actions expand-all and collapse-all, and * on a row (its siblings):
  // every branch named that is not disabled; a toggle for each that changed.
  setAllOpen(open, ids = null) {
    const changed = [];
    for (const entry of ids ? ids.map((id) => this._entries.get(id)).filter(Boolean) : this._entries.values()) {
      if (!isBranch(entry) || entry.disabled || this._open.get(entry.id) === Boolean(open)) continue;
      this._open.set(entry.id, Boolean(open));
      changed.push(entry);
    }
    if (!changed.length) return {outcome: 'applied'};
    this._rowsDirty = true;
    this.requestComponentUpdate('open');
    for (const entry of changed) this.sfEmit('toggle', {id: entry.id, open: Boolean(open), value: entry.value});
    return {outcome: 'applied'};
  }

  // The error row's retry (C102 item 6): the branch shows «Загрузка…» again
  // and the host is asked to load it once more, retry {id, value}. A page
  // that cancels it (2.7.0) keeps the error row.
  retryEntry(id) {
    const entry = this._entries.get(text(id));
    if (!entry || !entry.error || this._retrying.has(entry.id)) return;
    if (!this.sfEmit('retry', {id: entry.id, value: entry.value})) return;
    this._retrying.add(entry.id);
    this._rowsDirty = true;
    this.requestComponentUpdate('retry');
  }

  /**
   * The tree could not be loaded and shows nothing (2.7.0): in place of the
   * rows, a failure, as sf-list shows it (C120 (3), (5)). kind error: the
   * source is unavailable, «Повторить» asks again (retry without an id);
   * no-access: forbidden; any other refusal: the host's sentence (text),
   * nothing to press. The next items takes it away.
   */
  loadFailed(first = {}, second = undefined) {
    const params = typeof first === 'string' ? {kind: first, text: second} : (first ?? {});
    const kind = ['error', 'no-access', 'refused'].includes(params.kind) ? params.kind : 'error';
    const said = typeof params.text === 'string' && params.text.trim() ? params.text.trim() : '';
    this._failure = {kind, text: said};
    if (this.loading) this.loading = false;
    this.requestComponentUpdate('failure');
    return {outcome: 'applied'};
  }

  // «Повторить» of the failure state: retry {id: null, value: null} (the
  // whole tree), cancellable; the tree shows its loading line until the host
  // answers with items or load-failed.
  onStateAction(event) {
    event.stopPropagation();
    if (event.detail?.id !== 'retry' || !this._failure) return;
    if (!this.sfEmit('retry', {id: null, value: null})) return;
    this._failure = null;
    this.loading = true;
    this.requestComponentUpdate('failure');
  }

  // A tree with no entries is its first read on its way (loading: the
  // «Загрузка…» line, sf-empty-state processing inline), that read failed
  // (loadFailed) or simply empty (drawn as before: an empty tree). Null
  // while it has entries or is none of the first two.
  blankState() {
    if (this._entries.size > 0) return null;
    if (this.loading === true) return {loading: true, loadingText: this.sfWord('loading')};
    const failure = this._failure;
    if (!failure) return null;
    return {
      loading: false,
      failure: {
        kind: failure.kind === 'no-access' ? 'no-access' : 'error',
        heading: failure.kind === 'no-access' ? '' : this.sfWord('error-text'),
        text: failure.text,
        actions: failure.kind === 'error' ? undefined : [],
      },
    };
  }

  // ---- the old details (aliases.json) ------------------------------------

  rowElement(id) {
    if (id === undefined || id === null) return null;
    return this.querySelector(`.sf-tree-item[data-sf-entry="${CSS.escape(String(id))}"]`);
  }

  sfAliasAdapters() {
    const item = (detail) => this.rowElement(detail.id ?? detail.parent);
    return {
      'sf-tree-selection-change': (detail) => ({item: item(detail), selected: detail.selected, value: this._entries.get(detail.id)?.value ?? ''}),
      'sf-tree-item-click': (detail) => ({item: item(detail), value: detail.value, originalEvent: this._pressEvent ?? null}),
      'sf-tree-item-toggle': (detail) => ({item: item(detail), open: detail.open, value: detail.value}),
      'sf-tree-records-drop': (detail) => ({value: this._entries.get(detail.parent)?.value ?? '', ids: detail.ids, source: detail.source}),
      'sf-tree-files-drop': (detail) => ({value: this._entries.get(detail.parent)?.value ?? '', files: detail.files}),
    };
  }

  // The helper the docs show: the row's element first, as the item was.
  onToggle(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('sf-tree-toggle', (event) => handler(this.rowElement(event.detail?.id), event.detail, event), options);
    }
    return this;
  }

  getRenderedItems() {
    return Array.from(this.querySelectorAll('.sf-tree-item[data-sf-entry]'));
  }

  getVisibleItems() {
    return this.getRenderedItems();
  }

  // ---- drops (owner, 2026-10-15, the file manager) -----------------------

  // An entry takes records dragged from a list -- accept-records -- and files
  // from the computer -- accept-files. The tree moves and uploads nothing
  // itself; it asks: move {ids, parent} and attach {files, parent}. The
  // records travel as application/x-sf-records+json, which sf-view-table writes.
  dropKind(event) {
    if (this.static) return null;
    if (this._dragId !== undefined && this.reorder) return 'entry';
    const types = [...(event.dataTransfer?.types ?? [])];
    if (this.acceptRecords && types.includes(RECORDS_TYPE)) return 'records';
    if (this.acceptFiles && types.includes('Files')) return 'files';
    return null;
  }

  dropNode(event) {
    const node = event.target?.closest?.('.sf-tree-item[data-sf-entry]');
    return node && this.contains(node) && node.getAttribute('aria-disabled') !== 'true' ? node : null;
  }

  markDropTarget(node, position = '') {
    if (this._dropTarget === node && this._dropPosition === position) return;
    this._dropTarget?.removeAttribute('data-sf-drop-target');
    this._dropTarget?.removeAttribute('data-sf-drop-position');
    this._dropTarget = node;
    this._dropPosition = position;
    if (node && position) node.setAttribute('data-sf-drop-position', position);
    if (node && (!position || position === 'inside')) node.setAttribute('data-sf-drop-target', '');
  }

  // ---- reorder inside the tree (C102 §7 item 11) -------------------------

  // Where a dragged entry lands on a row: the upper quarter puts it before
  // the row, the lower quarter after it, the middle into it -- only an entry
  // that can hold others (a folder, a page; not a file). Never into itself or
  // anything under it.
  dropPlace(event, node) {
    const dragged = this._entries.get(this._dragId);
    const target = this._entries.get(node.dataset.sfEntry);
    if (!dragged || !target) return null;
    for (let id = target.id; id !== null && id !== undefined; id = this._entries.get(id)?.parent) {
      if (id === dragged.id) return null;
    }
    const box = node.querySelector(':scope > .sf-tree-item-container')?.getBoundingClientRect() ?? node.getBoundingClientRect();
    const at = (event.clientY - box.top) / (box.height || 1);
    const holds = isFolder(target) || target.kind === 'page' || (!target.kind && this.typeOf(target, false, false).kind === 'file');
    let position = at < 0.25 ? 'before' : at > 0.75 ? 'after' : holds ? 'inside' : at < 0.5 ? 'before' : 'after';
    if (position === 'inside') return {position, parent: target.id, before: null};
    const siblings = target.parent === null ? this._roots : this._entries.get(target.parent).childIds;
    let before = target.id;
    if (position === 'after') {
      const rest = siblings.slice(siblings.indexOf(target.id) + 1).filter((id) => id !== dragged.id);
      before = rest[0] ?? null;
    }
    if (before === dragged.id) return null;
    return {position, parent: target.parent, before};
  }

  handleTreeDragStart = (event) => {
    const node = event.target?.closest?.('.sf-tree-item[data-sf-entry][draggable="true"]');
    if (!this.reorder || !node || !this.contains(node)) return;
    const entry = this._entries.get(node.dataset.sfEntry);
    if (!entry || entry.disabled) return;
    this._dragId = entry.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', entry.label);
  };

  handleTreeDragEnd = () => {
    this._dragId = undefined;
    this.markDropTarget(null);
  };

  handleTreeDragOver = (event) => {
    const kind = this.dropKind(event);
    // Files are core's files drop (FO-1, bound in connectedCallback).
    if (kind === 'files') return;
    const node = kind ? this.dropNode(event) : null;
    if (!node) { this.markDropTarget(null); return; }
    if (kind === 'entry') {
      const place = this.dropPlace(event, node);
      if (!place) { this.markDropTarget(null); return; }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      this.markDropTarget(node, place.position);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = kind === 'files' ? 'copy' : 'move';
    this.markDropTarget(node);
  };

  handleTreeDragLeave = (event) => {
    if (carriesFiles(event)) return;
    if (!this.contains(event.relatedTarget)) this.markDropTarget(null);
  };

  handleTreeDrop = (event) => {
    const kind = this.dropKind(event);
    if (kind === 'files') return;
    const node = kind ? this.dropNode(event) : null;
    if (kind === 'entry') {
      const place = node ? this.dropPlace(event, node) : null;
      const id = this._dragId;
      this.markDropTarget(null);
      this._dragId = undefined;
      if (!place) return;
      event.preventDefault();
      // The tree moves nothing itself: the host moves the entry and gives a
      // new items. parent null is the tree's top level; before null, the end.
      this.sfEmit('move', {ids: [id], parent: place.parent, before: place.before, source: null});
      return;
    }
    this.markDropTarget(null);
    if (!node) return;
    event.preventDefault();
    const parent = node.dataset.sfEntry;
    let payload = {};
    try { payload = JSON.parse(event.dataTransfer.getData(RECORDS_TYPE) || '{}'); } catch { payload = {}; }
    const ids = Array.isArray(payload.ids) ? payload.ids.map(String) : [];
    if (!ids.length) return;
    this.sfEmit('move', {ids, parent, before: null, source: payload.source ?? null});
  };

  // ---- lifecycle ---------------------------------------------------------

  connectedCallback() {
    // A printed JSON island first (standard 1.3.8 §5.4): what is read below may be in it.
    this.sfReadIsland();
    this.addEventListener('dragover', this.handleTreeDragOver);
    this.addEventListener('dragleave', this.handleTreeDragLeave);
    this.addEventListener('drop', this.handleTreeDrop);
    this.addEventListener('dragstart', this.handleTreeDragStart);
    this.addEventListener('dragend', this.handleTreeDragEnd);
    // Files from the computer on an entry: core's files drop (FO-1, FO1-4).
    // The entry under the pointer takes them; the tree uploads nothing, it
    // asks attach {files, parent}. A dropped folder arrives as its files.
    this._filesDrop ??= filesDrop(this, {
      mark: false,
      target: (event) => (!this.static && this.acceptFiles && this._dragId === undefined ? this.dropNode(event) : null),
      onOver: (over, node) => this.markDropTarget(over ? node : null),
      onFiles: (files, {target}) => {
        if (files.length) this.sfEmit('attach', {files, parent: target.dataset.sfEntry});
      },
    });
    this.addEventListener('keydown', this.handleTreeKeydown);
    this.addEventListener('focusin', this.handleTreeFocusIn);
    this.addEventListener('click', this.handleTreeClick);
    this.observeItemChildren();
    this.captureInitialItems();
    super.connectedCallback();
  }

  // An sf.data source named by data-sf-source (migration plan step D3,
  // core/js/data/follow.mjs): the records reach the tree through
  // its items, an opened branch reads its level (query.parent); the properties path stays as it was.
  onDataConnected(binding, context) {
      followData(this, binding, context, treeData);
  }

  onConnected() {
    super.onConnected?.();
    connectDeclared(this);
  }

  disconnectedCallback() {
    this.removeEventListener('dragover', this.handleTreeDragOver);
    this.removeEventListener('dragleave', this.handleTreeDragLeave);
    this.removeEventListener('drop', this.handleTreeDrop);
    this.removeEventListener('dragstart', this.handleTreeDragStart);
    this.removeEventListener('dragend', this.handleTreeDragEnd);
    this._filesDrop?.stop();
    this._filesDrop = null;
    this.markDropTarget(null);
    this.removeEventListener('keydown', this.handleTreeKeydown);
    this.removeEventListener('focusin', this.handleTreeFocusIn);
    this.removeEventListener('click', this.handleTreeClick);
    clearTimeout(this._typeaheadTimer);
    this._itemObserver?.disconnect();
    this._itemObserver = null;
    this._rowsWindow.stop();
    this._resize?.disconnect();
    this._resize = null;
    super.disconnectedCallback();
  }

  // ---- the window (§18.4) ------------------------------------------------

  // The rows' gap: a spacer stands for the rows it replaces less the gap
  // the list keeps after it.
  measureGap() {
    const list = this.querySelector(':scope > .sf-tree');
    if (!list) return false;
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const changed = Math.abs(gap - this._gap) > 0.5;
    this._gap = gap;
    return changed;
  }

  // ---- focus: one Tab stop (roving tabindex) -----------------------------

  tabStopIndex() {
    const at = (id) => (id ? this._rows.findIndex((row) => row.id === id) : -1);
    const stop = at(this._tabStop);
    if (stop >= 0) return stop;
    const chosen = this._rows.findIndex((row) => !row.placeholder && (this.isSelected(row.id) || row.entry.active));
    return chosen >= 0 ? chosen : this._rows.length ? 0 : -1;
  }

  // Focus moves without a smooth scroll: a page that scrolls smoothly would
  // carry the row out of the window halfway and the focus with it.
  focusRow(index) {
    const row = this._rows[index];
    if (!row) return;
    this._tabStop = row.id;
    const show = (element) => {
      element.scrollIntoView?.({block: 'nearest', behavior: 'instant'});
      element.focus({preventScroll: true});
    };
    const drawn = this.rowElement(row.id);
    if (drawn) {
      this.syncTabStop();
      show(drawn);
      return;
    }
    // Outside the window: the range is put around it, it is drawn, then
    // scrolled to and focused; the range stays there until the page scrolls.
    this._rowsWindow.reveal(index);
    this.requestComponentUpdate('focus');
    this.whenRendered?.(() => {
      const element = this.rowElement(row.id);
      if (element) show(element);
    }, {next: true});
  }

  // The drawn rows' tabindex, without a redraw: the tab stop, or the first
  // drawn row when the window holds the tab stop out.
  syncTabStop() {
    const rows = this.getRenderedItems();
    const stop = this._rows[this.tabStopIndex()]?.id;
    const target = rows.find((row) => row.dataset.sfEntry === stop) || rows[0];
    for (const row of rows) row.tabIndex = row === target ? 0 : -1;
  }

  rowIndexOf(event) {
    const node = event.target?.closest?.('.sf-tree-item[data-sf-entry]');
    if (!node || !this.contains(node)) return -1;
    return this._rows.findIndex((row) => row.id === node.dataset.sfEntry);
  }

  handleTreeFocusIn = (event) => {
    const at = this.rowIndexOf(event);
    if (at < 0) return;
    this._tabStop = this._rows[at].id;
    this.syncTabStop();
  };

  // A press selects, the way the space bar does; the chevron stops its own
  // press, so opening a branch is still not choosing it.
  handleTreeClick = (event) => {
    const at = this.rowIndexOf(event);
    if (at < 0) return;
    const row = this._rows[at];
    this._tabStop = row.id;
    this.syncTabStop();
    if (row.placeholder === 'error') {
      this.retryEntry(row.entry.parent);
      return;
    }
    if (row.entry.disabled || row.placeholder) return;
    if (this.selection === 'one' || this.selection === 'many' || this.selection === 'check') this.selectRow(row);
  };

  // A press on a name: the request open {id}. A link still follows itself.
  pressName(row, event) {
    if (row.entry.disabled) {
      event?.preventDefault();
      return;
    }
    this._pressEvent = event ?? null;
    this.sfEmit('open', {id: row.id, value: row.entry.value});
    this._pressEvent = null;
  }

  activateRow(row) {
    if (row.placeholder === 'error') {
      this.retryEntry(row.entry.parent);
      return;
    }
    if (row.entry.disabled || row.placeholder) return;
    const link = this.rowElement(row.id)?.querySelector(':scope > .sf-tree-item-container > a[href]');
    if (link) link.click();
    else this.pressName(row, null);
  }

  moveTypeahead(index, key) {
    clearTimeout(this._typeaheadTimer);
    this._typeahead += key.toLocaleLowerCase();
    this._typeaheadTimer = setTimeout(() => { this._typeahead = ''; }, 500);
    const count = this._rows.length;
    for (let step = 1; step <= count; step += 1) {
      const at = (index + step) % count;
      if (!this._rows[at].placeholder && this._rows[at].entry.label.trim().toLocaleLowerCase().startsWith(this._typeahead)) {
        this.focusRow(at);
        return;
      }
    }
  }

  handleTreeKeydown = (event) => {
    const index = this.rowIndexOf(event);
    if (index < 0 || event.target.closest('.sf-tree-item[data-sf-entry]') !== event.target) return;
    const row = this._rows[index];
    const last = this._rows.length - 1;
    let target = -1;
    let handled = true;
    switch (event.key) {
      case 'ArrowDown': target = Math.min(index + 1, last); break;
      case 'ArrowUp': target = Math.max(index - 1, 0); break;
      case 'Home': target = 0; break;
      case 'End': target = last; break;
      case 'ArrowRight':
        if (row.branch && !row.open) this.setEntryOpen(row.id, true);
        else if (row.open && row.entry.childIds.length) target = index + 1;
        break;
      case 'ArrowLeft':
        if (row.branch && row.open) this.setEntryOpen(row.id, false);
        else if (row.entry.parent !== null) target = this._rows.findIndex((one) => one.id === row.entry.parent);
        break;
      case 'Enter':
        if (row.branch) this.setEntryOpen(row.id, !row.open);
        else this.activateRow(row);
        break;
      case ' ':
        if (this.selection === 'none' || row.placeholder) this.activateRow(row);
        else if (!row.entry.disabled) this.selectRow(row);
        break;
      case '*': {
        // APG: every sibling branch of the row opens.
        const siblings = row.entry.parent === null || row.entry.parent === undefined ? this._roots : this._entries.get(row.entry.parent)?.childIds ?? [];
        this.setAllOpen(true, siblings);
        break;
      }
      default:
        handled = false;
    }
    if (!handled && event.key.length === 1 && !event.altKey && !event.metaKey && !event.ctrlKey) {
      this.moveTypeahead(index, event.key);
      handled = true;
    }
    if (!handled) return;
    event.preventDefault();
    event.stopPropagation();
    if (target >= 0) this.focusRow(target);
  };

  // ---- drawing -----------------------------------------------------------

  // The kind and icon an entry is shown with (core file-types, C102): icon,
  // kind, the name's extension (file-types="name"), its place. The tree's
  // icons setting keeps them on every row, on folders only, or on none. An
  // entry's own open-icon / closed-icon still name its glyph (a section icon
  // a host passed that way before icon took a name).
  typeOf(entry, branch, open) {
    const folder = branch || entry.kind === 'folder';
    const custom = folder ? (open ? entry.openIcon : entry.closedIcon) : entry.closedIcon || entry.openIcon;
    return fileType({
      icon: entry.icon === false ? false : entry.icon || custom || '',
      kind: entry.kind,
      name: entry.label,
      folder,
      open,
      byName: this.fileTypes !== 'none',
    });
  }

  iconOf(entry, branch, open) {
    const mode = this.icons;
    if (mode === 'none') return '';
    if (mode === 'branches' && !(branch || entry.kind === 'folder')) return '';
    return this.typeOf(entry, branch, open).icon;
  }

  // The spinner of a lazy branch's «Загрузка…» row: one element per branch,
  // so a redraw does not start it again.
  spinnerFor(id) {
    let spinner = this._spinners.get(id);
    if (!spinner) {
      spinner = createInlineSpinner({className: 'sf-tree-item-spinner-ring'});
      this._spinners.set(id, spinner);
    }
    return spinner;
  }

  // Whether an entry's descendants hold the current page (an entry that is
  // active, aria-current="page").
  holdsCurrent(entry, seen = new Set()) {
    for (const id of entry?.childIds ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const child = this._entries.get(id);
      if (child?.active || this.holdsCurrent(child, seen)) return true;
    }
    return false;
  }

  rowContext(row, tabStopId) {
    const entry = row.entry;
    if (row.placeholder) {
      return {
        id: row.id,
        placeholder: row.placeholder,
        label: row.placeholder === 'error' ? this._words.error : this._words.loading,
        retryLabel: this._words.retry,
        spinner: row.placeholder === 'loading' ? this.spinnerFor(entry.parent) : null,
        onRetry: row.onRetry,
        level: row.level,
        tabStop: row.id === tabStopId,
      };
    }
    const check = this.selection === 'check';
    const selected = !check && this.isSelected(row.id);
    return {
      id: row.id,
      value: entry.value,
      label: entry.label,
      href: entry.href,
      target: entry.target,
      rel: entry.rel,
      kind: entry.kind,
      open: row.open,
      selected,
      active: entry.active,
      disabled: entry.disabled,
      nodeIcon: this.iconOf(entry, row.branch, row.open),
      folder: row.branch || entry.kind === 'folder',
      note: entry.note,
      mark: entry.mark,
      more: entry.more,
      pageHidden: entry.hidden,
      hiddenWord: this._words.hidden,
      check: check ? this._checks?.get(row.id) ?? 'false' : '',
      // The check box takes the tree's step (C109 point 3).
      checkSize: this.size,
      draggable: Boolean(this.reorder) && !entry.disabled,
      openIcon: entry.openIcon || 'folder_open',
      closedIcon: entry.closedIcon || 'folder',
      chevronOpenIcon: entry.chevronOpenIcon || 'keyboard_arrow_down',
      chevronClosedIcon: entry.chevronClosedIcon || 'chevron_right',
      openLabel: entry.openLabel || this._words.open,
      closeLabel: entry.closeLabel || this._words.close,
      hasChildren: row.branch,
      level: row.level,
      setsize: row.setsize,
      posinset: row.posinset,
      tabStop: row.id === tabStopId,
      // A closed branch that holds the current page: a medium label, as the
      // menu column's (C129, R065 a; RG-NV 31h). The class markup finds it by
      // :has; the tree draws only the open rows, so it says it.
      itemClass: row.branch && !row.open && this.holdsCurrent(entry) ? 'sf-tree-item--holds-current' : '',
      tipId: this._cut.has(row.id) ? partId(this._tipPath, `tip-${idWord(row.id)}`) : '',
      hint: entry.hint,
      selection: this.selection,
      onToggle: row.onToggle,
      onName: row.onName,
    };
  }

  // Handlers made once per id, so a redraw binds the same functions and Lit
  // leaves the rows' listeners alone.
  handlersFor(id) {
    if (!this._handlers) this._handlers = new Map();
    let handlers = this._handlers.get(id);
    if (!handlers) {
      handlers = {
        onToggle: (event) => {
          event.preventDefault();
          event.stopPropagation();
          const row = this._rows.find((one) => one.id === id);
          if (row && !row.entry.disabled) this.setEntryOpen(id, !row.open);
        },
        onName: (event) => {
          const row = this._rows.find((one) => one.id === id);
          if (row) this.pressName(row, event);
        },
        onRetry: (event) => {
          event.preventDefault();
          event.stopPropagation();
          const row = this._rows.find((one) => one.id === id);
          if (row?.placeholder === 'error') this.retryEntry(row.entry.parent);
        },
      };
      this._handlers.set(id, handlers);
    }
    return handlers;
  }

  // The static tree (C102 item 5): the entries as a nested list, all of
  // them, nothing to press.
  staticContext() {
    const node = (id) => {
      const entry = this._entries.get(id);
      const branch = entry.childIds.length > 0;
      return {
        entry,
        nodeIcon: this.iconOf(entry, isBranch(entry), branch),
        folder: isFolder(entry),
        hiddenWord: this._words.hidden,
        children: entry.childIds.map(node),
      };
    };
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      nodes: (this._roots || []).map(node),
      ariaLabel: this.getAttribute('aria-label') || '',
      rootClass: this.getRootClass(),
      rootStyle: this.getRootStyle(),
    });
  }

  templateContext() {
    this._words = {
      open: this.sfWord('open-label'),
      close: this.sfWord('close-label'),
      loading: this.sfWord('loading'),
      error: this.sfWord('load-error'),
      retry: this.sfWord('retry'),
      hidden: this.sfWord('hidden'),
    };
    if (this.static) {
      this._rows = [];
      this._rowsDirty = true;
      this._rowsWindow.slice(0);
      return this.staticContext();
    }
    const rows = this.flatten();
    for (const id of [...(this._handlers?.keys() ?? [])]) if (!this._entries.has(id.split(PLACEHOLDER)[0])) this._handlers.delete(id);
    this._checks = this.selection === 'check' ? this.checkStates() : null;
    // The tooltips' ids start with the tree's path (§7.1.1), read once a drawing.
    this._tipPath = this._cut.size ? instancePath(this, {kind: 'sf-tree'}) : '';
    const tabStopId = rows[this.tabStopIndex()]?.id;
    const slice = this._rowsWindow.slice(rows.length);
    const first = slice ? slice.first : 0;
    const last = slice ? slice.last : rows.length - 1;
    const changed = first !== this._window.first || last !== this._window.last;
    this._window = {first, last};
    if (changed && slice) queueMicrotask(() => this.sfEmit('window', {first, last}));
    const drawn = rows.slice(first, last + 1).map((row) => this.rowContext({...row, ...this.handlersFor(row.id)}, tabStopId));
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      rows: drawn,
      // The first drawn row stands in for the tab stop the window holds out.
      tabStopDrawn: drawn.some((row) => row.tabStop),
      // A spacer stands for the rows it replaces; the list's gap after it is
      // one of theirs.
      before: slice && first > 0 ? Math.max(0, slice.before - (this._gap || 0)) : 0,
      after: slice && last < rows.length - 1 ? Math.max(0, slice.after - (this._gap || 0)) : 0,
      windowed: Boolean(slice),
      hasBranches: this._hasBranches,
      selection: this.selection,
      ariaLabel: this.getAttribute('aria-label') || '',
      rootClass: this.getRootClass(),
      rootStyle: this.getRootStyle(),
    });
  }

  template() {
    const state = this.blankState();
    if (state) {
      this._rows = [];
      this._rowsDirty = true;
      return renderTreeStateTemplate(this.createTemplateContext({
        ...this.getPropsContext(),
        component: this,
        state,
        rootClass: this.getRootClass(),
        rootStyle: this.getRootStyle(),
      }));
    }
    const context = this.templateContext();
    return this.static ? renderStaticTreeTemplate(context) : renderTreeTemplate(context);
  }

  // A row is measured after every drawing: the first one may be drawn before
  // the sheets arrive, taller than it will be. A height that changed places
  // the spacers again.
  afterRender(changedAttributes) {
    super.afterRender?.(changedAttributes);
    this.watchWidth();
    if (!this._rows.length) return;
    const gap = this.measureGap();
    if (this._rowsWindow.windowed) {
      this._rowsWindow.start();
      this._rowsWindow.sync();
    } else {
      this._rowsWindow.stop();
    }
    const cut = this.measureCut();
    if (cut || (gap && this._rowsWindow.windowed)) this.requestComponentUpdate(cut ? 'cut' : 'window');
  }

  // ---- long names (TR-14) ------------------------------------------------

  // A name is one line, cut with an ellipsis (the tree sheet); a drawn row
  // whose name does not fit gets the whole name as its tooltip and its
  // aria-label. Whether it fits is read from the drawn name: the column, the
  // font and the indent decide it, not the length of the text. True when the
  // set of cut rows changed and the rows are to be drawn again.
  measureCut() {
    let changed = false;
    for (const node of this.getRenderedItems()) {
      const name = node.querySelector(':scope > .sf-tree-item-container > .sf-tree-item-name');
      if (!name) continue;
      const id = node.dataset.sfEntry;
      const cut = name.scrollWidth - name.clientWidth > 0.5;
      if (cut === this._cut.has(id)) continue;
      if (cut) this._cut.add(id);
      else this._cut.delete(id);
      changed = true;
    }
    for (const id of [...this._cut]) if (!this._entries.has(id)) this._cut.delete(id);
    return changed;
  }

  // A column that narrows or widens cuts other names, and so does the sheet
  // that arrives after the first drawing (the names wrapped until then, and
  // nothing was cut): the tree's box changes either way, and is measured again.
  watchWidth() {
    const list = this.querySelector(':scope > .sf-tree');
    if (this._resize || !list || typeof ResizeObserver === 'undefined') return;
    this._resize = new ResizeObserver(() => {
      if (this.measureCut()) this.requestComponentUpdate('cut');
    });
    this._resize.observe(list);
  }
}

function same(a, b) {
  return a.length === b.length && a.every((one, index) => one === b[index]);
}

// A branch's check from its children's: all checked, none, or some.
function branchCheck(states) {
  if (states.every((state) => state === 'true')) return 'true';
  return states.some((state) => state !== 'false') ? 'mixed' : 'false';
}

SfTree.define('sf-tree');

export {SfTree};
