// Every public attribute, method and event of a Smart component says what it
// does. The ui-doc reference tables (ui.simai.io, scripts/build-smart-reference.mjs)
// are generated from these manifests: an input with no description, or a
// method or an event whose summary is only the generator's placeholder
// («Public runtime method x.», «Runtime event x.», «verb (vocabulary).»), is a
// row whose «Что делает» or «Когда приходит» cell shows a dash (ui-control
// expert queue triage 2026-12-13, items 10, 11, 12, 15 and 17).
//
// The manifests declare no slots, so slots are not checked here; the docs
// describe them from their own config.
//
// KNOWN lists what this check found on 2026-12-13 in components outside that
// triage, left for their owners. A new empty row fails; a row filled since
// may leave the list (the test says which).
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../src/smart/', import.meta.url);

const KNOWN = new Map([
  ['accordion', 'event sf-accordion-toggle'],
  ['alert', 'attr heading, attr aria-label'],
  ['breadcrumbs', 'attr separator-icon, attr home-icon, attr home-label, attr item-class, attr link-class, attr current-class, attr separator-class, attr container-class, attr items, event sf-breadcrumbs-press'],
  ['button-close', 'attr aria-label'],
  ['button-copy', 'attr success-icon, attr success-text, attr error-text, event sf-button-copy-copied, event sf-button-copy-copy-failed'],
  ['drawer', 'attr open, event sf-drawer-open, event sf-drawer-opened, event sf-drawer-close, event sf-drawer-closed, event sf-drawer-snapped'],
  ['dropdown', 'attr disabled, attr label, attr mode, attr required, attr search, attr aria-label'],
  ['file-download', 'attr aria-label'],
  ['file-preview', 'event sf-file-preview-download, event sf-file-preview-detach'],
  ['file-upload', 'attr icon, attr text, attr accept, attr multiple, attr disabled, attr aria-label'],
  ['gallery', 'event change, event sf-gallery-opened, event sf-gallery-closed, event sf-gallery-select'],
  ['help-mark', 'event sf-help-mark-opened, event sf-help-mark-closed'],
  ['input-choice', 'attr aria-label'],
  ['input-code', 'attr disabled, attr readonly'],
  ['input-color', 'attr disabled'],
  ['input-country', 'attr label, attr hint, attr placeholder, attr disabled, attr use-mask, attr mask-style, attr iso2, attr dial-code, attr mask-pattern, attr flag-base, attr show-mask-placeholder, attr mask-placeholder-char, attr max-items, attr value, attr open, event input'],
  ['menu-context', 'attr text, attr content-class, attr aria-label, attr role, attr items, event sf-menu-context-opened, event sf-menu-context-closed'],
  ['menu', 'attr aria-label'],
  ['modal', 'attr open, attr minimized, attr aria-label, event sf-modal-open, event sf-modal-opened, event sf-modal-close, event sf-modal-closed, event sf-modal-minimize, event sf-modal-minimized, event sf-modal-expand, event sf-modal-expanded, event sf-modal-content-upload, event sf-modal-content-uploaded'],
  ['pagination', 'event sf-pagination-change, event sf-pagination-count, event sf-pagination-load-more'],
  ['popover', 'attr unsaved'],
  ['radio', 'attr label, attr description, attr disabled, attr name, attr checked'],
  ['resizer', 'attr edge, attr disabled, attr aria-label, event sf-resizer-resize'],
  ['slider-range', 'attr min, attr max, attr start, attr multiple, attr step, attr margin, attr connect, attr keyboard, attr prefix-text, attr suffix, attr lower-label, attr upper-label, attr label-position, attr disabled, attr value, attr aria-label'],
  ['slider', 'attr dots, attr thumbs, attr thumbs-class, attr thumb-class, attr arrows, attr loop, attr space-between, attr speed, attr slide-class, attr aria-label, event change'],
  ['sortable', 'attr orientation, attr aria-label'],
  ['steps', 'event sf-steps-change'],
  ['switch', 'attr label, attr description, attr disabled, attr name, attr checked'],
  ['tabs', 'attr size, attr variant, attr top-position, attr active-index, attr top-class, attr panel-class, attr aria-label, attr settings, event sf-tabs-change'],
  ['tag', 'event sf-tag-close'],
  ['theme-generator', 'attr size, attr aria-label'],
  ['tree-item', 'attr href, attr target, attr rel, attr disabled, attr open-icon, attr closed-icon, attr chevron-open-icon, attr chevron-closed-icon, attr selected'],
  ['tree', 'attr aria-label'],
].map(([folder, rows]) => [folder, new Set(rows.split(', '))]));

// The components the triage named: none of their rows may be empty.
const TRIAGED = ['badge', 'checkbox', 'empty-state', 'profile-picker', 'progress-bar', 'progress-ring', 'progress-scale', 'skeleton', 'spinner', 'toast'];

// The same test as scripts/build-smart-reference.mjs `generic` in ui-doc.
const placeholder = (text) => !String(text ?? '').trim()
  || /^Public runtime method [\w$]+\.$/u.test(text)
  || /^Runtime event [\w:-]+\.$/u.test(text)
  || /^[a-z][a-z-]* \(vocabulary\)\.$/u.test(text);

function emptyRows(manifest) {
  const rows = [];
  for (const [name, input] of Object.entries(manifest.inputs?.properties ?? {})) {
    if (!String(input?.description ?? '').trim()) rows.push(`attr ${name}`);
  }
  for (const [name, method] of Object.entries(manifest.methods ?? {})) {
    if (placeholder(method?.summary)) rows.push(`method ${name}`);
  }
  // An event alias is described by the event it stands for.
  for (const [name, event] of Object.entries(manifest.events ?? {})) {
    if (!event?.alias_of && placeholder(event?.summary)) rows.push(`event ${name}`);
  }
  return rows;
}

function findings() {
  const out = new Map();
  for (const folder of readdirSync(root).sort()) {
    const file = new URL(`${folder}/smart.manifest.json`, root);
    if (!existsSync(file)) continue;
    const rows = emptyRows(JSON.parse(readFileSync(file, 'utf8')));
    if (rows.length) out.set(folder, rows);
  }
  return out;
}

test('the triaged components describe every attribute, method and event', () => {
  const found = findings();
  for (const folder of TRIAGED) {
    assert.ok(existsSync(new URL(`${folder}/smart.manifest.json`, root)), folder);
    assert.deepEqual(found.get(folder) ?? [], [], `${folder}: rows without a description`);
  }
});

test('no Smart component gains an undescribed attribute, method or event', () => {
  const fresh = [];
  for (const [folder, rows] of findings()) {
    for (const row of rows) if (!KNOWN.get(folder)?.has(row)) fresh.push(`${folder} ${row}`);
  }
  assert.deepEqual(fresh, []);
});

test('the known list holds only rows still empty', (t) => {
  const found = findings();
  const filled = [];
  for (const [folder, rows] of KNOWN) {
    for (const row of rows) if (!found.get(folder)?.includes(row)) filled.push(`${folder} ${row}`);
  }
  // Filled since: good news, not a failure; the list can shrink.
  if (filled.length) t.diagnostic(`described since 2026-12-13, drop from KNOWN: ${filled.join('; ')}`);
});
