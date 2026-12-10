// The help sheet of SF.shortcuts (core.runtime 1.82.0): every registered
// shortcut by group, with its scope and its keys, in an sf-modal. A chunk of
// its own (core-shortcuts-help), fetched only when a page opens it -- by
// SF.shortcuts.openHelp() or the keys enableHelp() registers («?» outside a
// field, mod+/ anywhere) -- so a page that never asks pays nothing for it.
//
// Built from the Framework's own parts, nothing drawn here: sf-modal holds
// the sheet (its heading, Escape, the close button, focus and its return);
// each combination is a <kbd data-sf-shortcut> that the kbd component fills
// with the platform's caps and the words a screen reader says (C04, C191),
// written by the registry's own formatter. Layout values are the systems'
// (spacing roles: groups apart by --sf-space-1, H6; a heading and its rows
// by --sf-space-1/4, H3; a name and its keys by --sf-space-1/2, H2; the
// heading on the text ladder's step 1/2); no colour of its own.
import {fillShortcut} from '../../../component/kbd/js/index.js';

const MARK = 'data-sf-shortcuts-help';

// English and Russian ship here; a product adds a language with
// SF.language.register('sf-shortcuts', code, words).
const WORDS = {
  en: {
    title: 'Keyboard shortcuts',
    other: 'General',
    field: 'in a field',
    component: 'in a component',
    region: 'in an area',
    global: '',
    empty: 'No keyboard shortcuts on this page.',
  },
  ru: {
    title: 'Сочетания клавиш',
    other: 'Общие',
    field: 'в поле',
    component: 'в компоненте',
    region: 'в области',
    global: '',
    empty: 'На этой странице нет сочетаний клавиш.',
  },
};

function say(word, node) {
  const pageText = globalThis.SF?.pageText;
  if (typeof pageText === 'function') return pageText(WORDS, word, node, 'sf-shortcuts');
  const lang = String(node?.closest?.('[lang]')?.getAttribute('lang') || 'en').toLowerCase().split('-')[0];
  return WORDS[lang]?.[word] ?? WORDS.en[word] ?? word;
}

const SCOPE_ORDER = ['field', 'component', 'region', 'global'];

// The sheet's body: a heading per group, a row per action -- its name, its
// scope when it is not the page's, its keys at the end.
function renderBody(doc, entries, node) {
  // sf-modal shows a slot holder's children: the holder carries the slot,
  // the list inside it the layout.
  const holder = doc.createElement('div');
  holder.setAttribute('slot', 'content');
  const body = doc.createElement('div');
  body.setAttribute('data-sf-shortcuts-list', '');
  body.setAttribute('style', 'display:flex;flex-direction:column;gap:var(--sf-space-1)');
  holder.append(body);
  if (!entries.length) {
    const empty = doc.createElement('p');
    empty.textContent = say('empty', node);
    body.append(empty);
    return holder;
  }
  const groups = new Map();
  for (const entry of entries) {
    const name = entry.group || say('other', node);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(entry);
  }
  for (const [name, rows] of groups) {
    const section = doc.createElement('section');
    section.setAttribute('style', 'display:flex;flex-direction:column;gap:var(--sf-space-1\\/4)');
    const heading = doc.createElement('h3');
    heading.textContent = name;
    heading.setAttribute('style', 'margin:0;font-size:var(--sf-text-size-1\\/2);line-height:var(--sf-text-height-1\\/2);font-weight:var(--sf-font-weight-medium);color:var(--sf-on-surface-variant)');
    const list = doc.createElement('ul');
    list.setAttribute('style', 'display:flex;flex-direction:column;margin:0;padding:0;list-style:none');
    rows.sort((a, b) => SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope));
    for (const entry of rows) {
      const row = doc.createElement('li');
      row.setAttribute('style', 'display:flex;align-items:center;justify-content:space-between;gap:var(--sf-space-1\\/2)');
      row.dataset.sfShortcutId = entry.id;
      const label = doc.createElement('span');
      label.textContent = entry.label || entry.id;
      const scope = say(entry.scope, node);
      if (scope) {
        const where = doc.createElement('span');
        where.textContent = ` · ${scope}`;
        where.setAttribute('style', 'color:var(--sf-on-surface-variant)');
        label.append(where);
      }
      const keys = doc.createElement('kbd');
      keys.setAttribute('data-sf-shortcut', entry.keys.split(' ')[0]);
      fillShortcut(keys);
      row.append(label, keys);
      list.append(row);
    }
    section.append(heading, list);
    body.append(section);
  }
  return holder;
}

async function defined(doc, tag, ms = 10000) {
  const registry = doc.defaultView?.customElements;
  if (!registry || registry.get(tag)) return Boolean(registry);
  return Promise.race([
    registry.whenDefined(tag).then(() => true),
    new Promise((settle) => globalThis.setTimeout(() => settle(false), ms)),
  ]);
}

/** Opens the sheet over `doc`, built afresh from the registry's entries. */
export async function openShortcutsHelp(registry, {document: doc = globalThis.document, within} = {}) {
  if (!doc?.body) return false;
  const node = within ?? doc.activeElement ?? doc.body;
  let modal = doc.querySelector(`sf-modal[${MARK}]`);
  if (!modal) {
    modal = doc.createElement('sf-modal');
    modal.setAttribute(MARK, '');
    modal.setAttribute('show-footer', 'false');
    doc.body.append(modal);
  }
  modal.setAttribute('heading', say('title', node));
  const entries = registry.list().map((entry) => (entry.id === 'sf.shortcuts.help' && !entry.label ? {...entry, label: say('title', node)} : entry));
  modal.querySelector(':scope > [slot="content"]')?.remove();
  modal.append(renderBody(doc, entries, node));
  if (!(await defined(doc, 'sf-modal'))) return false;
  const answer = await modal.open?.();
  return answer?.outcome ? answer.outcome === 'applied' : true;
}

/** Closes the sheet when it is open. */
export async function closeShortcutsHelp(doc = globalThis.document) {
  const modal = doc?.querySelector?.(`sf-modal[${MARK}]`);
  if (!modal?.close) return false;
  await modal.close();
  return true;
}
