// sf-language: the site's language picker. One element whose look follows the
// number of languages it is given:
//
//   <sf-language languages="ru en"></sf-language>            two and more: a button «RU ▾» and a menu
//   <sf-language languages="ru en de … ja zh ar"></sf-language>  eight and more: the menu with search
//   <sf-language languages="ru en" mode="inline"></sf-language>  a settings page: a segmented switch
//
// One language draws nothing. Each language is named in itself («Deutsch»),
// and in the menu in English beside it («German»): the names of the languages
// it supports ship with it (data/names.json, CLDR), the browser
// (Intl.DisplayNames) names the rest. A choice is a cancellable change event first; not cancelled, the
// element follows the language's href when it has one (a site with /ru/ and
// /en/), and otherwise applies it to the page: SF.language.use(code), and lang
// and dir on <html>. remember="<name>" keeps the choice (SF.Preferences, in
// the browser under sf-pref:sf-language/<name>); reading it back before the
// first paint is the site's (docs.md).
//
//   <sf-language published="en ru ar" href="/{slug}/{path}"></sf-language>
//
// is the switcher of the SIMAI localization standard §6 (1.10.0): the site's
// published languages in the registry's order and under the registry's names
// (SF.locales, core), each row of the menu a real link to this page in that
// language -- the language's segment swapped, the rest of the path, the query
// and the hash kept -- with hreflang, and aria-current="page" on the one the
// page is in. The trigger is the same (C142).
//
// It composes the Framework's parts and draws nothing of its own: the switch
// is sf-segmented on its track, the trigger sf-button with
// the Material Symbols «translate» glyph, the current code and expand_more, the list sf-menu-context with its
// search. Their events stay inside: the page hears this element's change.
//
// From its component.json (standard simai.smart-component 1.3.14 §3, §4, §8,
// §17.1): settings, values, the select action and the change event are made
// by core/js/element-manifest.js; the host is the form control.
import SfBaseElement from '../../core/js/smart-base';
import {applied, refused, elementFromManifest} from '../../core/js/element-manifest';
import {noteDeprecated} from '../../core/js/deprecations.js';
import {pageLocale} from '../../core/js/page-language';
import BundledPreferences from '../../core/js/preferences.js';
import {tagSelector} from '../../core/js/tag-aliases.js';
import {instancePath, partId} from '../../core/js/instance-path.js';
import {layoutWidth} from '../../core/js/overflow-row.js';
import {FormField} from '../helpers/form-field';
import {renderLanguageTemplate} from './js/templates/default';
import {SIZES, canonicalCode, languageRows, lookFor, matchLanguage, normalizeLanguages, useNames} from './js/languages';
import names from './data/names.json';
import manifest from './component.json';
import {files as languageFiles} from './lang/index.mjs';

// The width an element is drawn at: its own layout box, or -- an element
// with display: contents (the sf-icon host) has none -- the boxes of what it
// draws, side by side. 0 when nothing is drawn.
function renderedWidth(element) {
  if (!element || !element.getClientRects().length && getComputedStyle(element).display !== 'contents') return 0;
  if (getComputedStyle(element).display !== 'contents') return layoutWidth(element);
  return Array.from(element.children).reduce((sum, child) => sum + renderedWidth(child), 0);
}
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
const en = languageFiles.en;

useNames(names);

// The parts it draws, found under their current names and their former ones.
const MENU = `:scope > .sf-language-parts > ${tagSelector('sf-menu-context')}`;
// The trigger: sf-button «文A RU ▾» (trigger code), or sf-button-icon, the
// glyph alone (trigger icon, owner decision C369).
const TRIGGER = `:scope > .sf-language-parts > :is(${tagSelector('sf-button')}, ${tagSelector('sf-button-icon')}, button.sf-language-name)`;
const TRACK = `:scope > .sf-language-parts > ${tagSelector('sf-segmented')}`;
const FIELD = `:scope > .sf-language-parts > ${tagSelector('sf-dropdown')}`;
// The bar that may ask this element to give way (shrink): the nearest
// ancestor that fits its row (queueFit). The language does not draw it, so it
// names no bar tag.
const fittingBar = (element) => {
  let node = element.parentElement;
  while (node && typeof node.queueFit !== 'function') node = node.parentElement;
  return node;
};

// A phone: below the md breakpoint, where core declares --sf-breakpoint-md
// (sf-menu-context's own test for its sheet).
const onPhone = (node) => {
  const root = node?.ownerDocument?.documentElement;
  return Boolean(root) && !getComputedStyle(root).getPropertyValue('--sf-breakpoint-md').trim();
};

// The keys that walk the switch's segments (C142 (4): they move the focus;
// Enter or Space chooses, since a choice may reload the page).
const WALK = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

// The boolean compact showed the codes; it is a dated alias of labels="code"
// (owner decision C134: compact means density only; journal
// attribute-language-compact-to-labels-code), read here, since a boolean's
// presence cannot be a value alias of the shim.
const COMPACT_ALIAS = {component: 'sf-language', tag: 'sf-language', kind: 'attribute', from: 'compact', to: 'labels="code"', since: '2026-11-13', remove_after: '2027-01-01'};
const LABELS = ['name', 'code'];

const text = (value) => (value === undefined || value === null ? '' : String(value).trim());

// A remembered choice is a preference of the person (SF.Preferences, owner
// 2026-10-14): in the browser under sf-pref:sf-language/<remember>, and by a
// host that keeps preferences for its user. The registry is the shared one
// when core has published it (every bundle has its own copy).
const preferences = () => globalThis.SF?.Preferences || BundledPreferences;

/** The SF.Preferences key a remember name keeps the choice under. */
export const rememberKey = (name) => (text(name) ? `sf-language/${text(name)}` : '');

const LanguageElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  actions: {
    select(args = {}) {
      const value = typeof args === 'string' ? args : args?.value;
      return this.choose(value, 'api');
    },
  },
});

class SfLanguage extends FormField(LanguageElement) {
  constructor() {
    super();
    // What the element last drew, so a change of the page's language that
    // this element did not make moves the shown value with it.
    this._shownLook = '';
    // What the menu's search field holds: the element narrows the rows
    // itself (the menu's search is remote), by word starts.
    this._query = '';
    // The switch's arrows move the focus only (C142 (4)): taken here, in
    // the capture phase, before sf-segmented's own keys choose.
    this.addEventListener('keydown', (event) => this.onTrackKeys(event), true);
    // A link row of the menu (1.10.0) is pressed: noted here, before the
    // menu says its select, so the choice can answer for where the press
    // goes; a press that opens the link aside never reaches the menu.
    this._rowPress = null;
    this.addEventListener('click', (event) => this.onRowPress(event), true);
  }

  connectedCallback() {
    // The island first: the languages may be in it.
    this.sfReadIsland();
    // The value a form reset returns to: the one the element was written with,
    // or the page's language when it was written with none.
    if (!Object.prototype.hasOwnProperty.call(this, '_resetValue')) this._resetValue = this.getAttribute('value') || '';
    super.connectedCallback();
  }

  // The languages, made safe: each with its names, short label, href and dir.
  get languageList() {
    return normalizeLanguages(this.languages, this.items, this.href, {
      missing: this.missing,
      home: this.home,
      published: this.published,
      // The registry is core's (SF.locales, localization standard §3, L4):
      // one copy on the shared global, never one per bundle.
      registry: globalThis.SF?.locales?.list?.() ?? null,
      location: this.ownerDocument?.defaultView?.location ?? null,
    });
  }

  // The page's address the link rows were last drawn for: an address
  // pattern with {path} keeps the page's path, query and hash, and the hash
  // (or a router's path) may change while the page stays.
  get pageAddress() {
    if (!String(this.href ?? '').includes('{path}')) return '';
    const location = this.ownerDocument?.defaultView?.location;
    return location ? `${location.pathname}${location.search}${location.hash}` : '';
  }

  // The language shown as chosen: the value when it is one of the list, else
  // the page's language, else the first.
  get current() {
    const list = this.languageList;
    if (!list.length) return null;
    const own = this.getAttribute('value');
    const doc = this.ownerDocument?.documentElement;
    return (own && matchLanguage(list, own))
      ?? matchLanguage(list, doc?.getAttribute('lang') || pageLocale(doc))
      ?? list[0];
  }

  // The value is a language code of the list; the chosen one is read through
  // current, so an element written without value says the page's language.
  get value() {
    return this.current?.code ?? '';
  }

  set value(next) {
    const code = canonicalCode(next);
    if (code) this.setAttribute('value', code);
    else this.removeAttribute('value');
    this.sfSyncFormState?.();
  }

  // What the segments say: name or code. labels wins; without it the dated
  // boolean compact says code, noted once per element in SF.deprecations.
  get labelsShown() {
    const own = this.getAttribute('labels');
    if (LABELS.includes(own)) return own;
    if (own === null && this.hasAttribute('compact')) {
      if (!this._compactNoted) {
        this._compactNoted = true;
        noteDeprecated(COMPACT_ALIAS);
      }
      return 'code';
    }
    return 'name';
  }

  // The property of the dated boolean, for a script that set it: it writes the
  // attribute, which is read (and noted) as above.
  get compact() {
    return this.hasAttribute('compact');
  }

  set compact(next) {
    this.toggleAttribute('compact', Boolean(next));
  }

  // compact is observed so a change of it draws again (the base's
  // attributeChangedCallback asks for the update).
  static get observedAttributes() {
    return [...new Set([...super.observedAttributes, 'compact'])];
  }

  // What the element looks like now: none, inline, menu or search.
  get look() {
    return lookFor(this.languageList.length, {mode: this.mode, inlineMax: this.inlineMax, searchFrom: this.searchFrom});
  }

  // What the form gets (§17.1): the chosen code, nothing while disabled or
  // with no language to choose.
  sfFormValue() {
    if (this.disabled || this.sfFormDisabled) return null;
    return this.value || null;
  }

  fieldReset() {
    this.value = this._resetValue;
  }

  // The choice: the request first (change, cancellable); not cancelled, the
  // value is the language, the choice is remembered, and the page goes to its
  // href or takes the language.
  choose(next, reason = 'press') {
    const list = this.languageList;
    const language = matchLanguage(list, next);
    if (!language) return refused('unknown');
    if (this.disabled || this.sfFormDisabled) return refused('disabled');
    const previous = this.value;
    if (language.code === previous) return refused('unchanged');
    const detail = {value: language.code, previous, href: language.href, dir: language.dir, reason};
    if (!this.sfEmit('change', detail, {cancelable: true})) {
      // The switch shows what it had: the segment a person pressed goes back.
      this.requestComponentUpdate('refused');
      return refused('prevented');
    }
    this.value = language.code;
    this.keep(language.code);
    if (language.href) {
      this.go(language.href);
    } else if (this.apply !== 'none') {
      this.applyLanguage(language);
    }
    this.requestComponentUpdate('value');
    return applied({value: language.code});
  }

  keep(code) {
    const key = rememberKey(this.remember);
    if (!key) return;
    try {
      preferences().write(key, code);
    } catch {
      // A page without storage (private mode, blocked) still changes language.
    }
  }

  go(href) {
    const location = this.ownerDocument?.defaultView?.location;
    if (location && typeof location.assign === 'function') location.assign(href);
  }

  // The page takes the language: the components' words (SF.language.use,
  // which also writes <html lang>), and the direction it is written in.
  applyLanguage(language) {
    const root = this.ownerDocument?.documentElement;
    const shared = globalThis.SF?.language;
    if (typeof shared?.use === 'function') shared.use(language.code);
    if (root) {
      if (root.getAttribute('lang') !== language.code) root.setAttribute('lang', language.code);
      if (root.getAttribute('dir') !== language.dir) root.setAttribute('dir', language.dir);
    }
  }

  // ---------------------------------------------------------------- the parts

  // A segment was pressed. The group has already moved its plate; the
  // element answers for it, and the group's own change stays inside.
  onGroupChange(event) {
    event.stopPropagation();
    const group = event.currentTarget;
    const result = this.choose(group?.value, 'press');
    if (result.outcome !== 'applied' && group && group.value !== this.value) group.value = this.value;
  }

  // An arrow, Home or End in the switch moves the focus between the
  // languages and chooses nothing; Enter or Space presses the focused one
  // (its native click), which chooses it. Owner decision C142 (4): a choice
  // may reload the page or go to another address, so walking must not.
  onTrackKeys(event) {
    if (!WALK.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const track = this.querySelector(TRACK);
    const from = event.target?.closest?.('button[role="radio"]');
    if (!track || !from || !track.contains(from) || from.closest('.sf-button-group-narrow')) return;
    const radios = [...track.querySelectorAll('button[role="radio"]:not(:disabled)')];
    const at = radios.indexOf(from);
    if (at < 0) return;
    // The arrows move the way they point (1.10.5; as core/js/roving.js and
    // sf-segmented): under dir="rtl" the first language stands on the right,
    // so ArrowRight goes to the previous one and ArrowLeft to the next. Up and
    // Down, Home and End keep the logical order.
    const rtl = (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && getComputedStyle(from).direction === 'rtl';
    const back = rtl ? ['ArrowRight', 'ArrowUp'] : ['ArrowLeft', 'ArrowUp'];
    const next = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? radios.length - 1
        : back.includes(event.key)
          ? (at - 1 + radios.length) % radios.length
          : (at + 1) % radios.length;
    event.preventDefault();
    event.stopPropagation();
    radios[next].focus();
  }

  // The field look's dropdown chose a language: the element answers for it,
  // and the dropdown's own change stays inside.
  onFieldChange(event) {
    event.stopPropagation();
    const field = event.currentTarget;
    const next = event.detail?.value ?? field?.value;
    if (!next) return;
    const result = this.choose(next, 'press');
    if (result.outcome !== 'applied' && field && field.value !== this.value) field.value = this.value;
  }

  // A row of the menu was chosen: the menu closes itself and returns focus to
  // the trigger; its event stays inside.
  onMenuSelect(event) {
    event.stopPropagation();
    const id = event.detail?.id;
    const press = this._rowPress;
    this._rowPress = null;
    if (!id) return;
    if (!press) {
      this.choose(id, 'press');
      return;
    }
    // A link row (1.10.0), pressed plainly: the choice is the same request
    // (change, cancellable) and the element goes to the language's address
    // itself. The press is not left to the anchor: the menu closes and its
    // rows are drawn again (a search's rows go back to the whole list)
    // before the browser would follow it, and the anchor pressed would by
    // then hold another language's address. Refused -- cancelled, disabled,
    // or the language the page is in -- the press goes nowhere.
    press.event.preventDefault();
    this.choose(id, 'press');
  }

  // A press on a link row of the menu, before the menu hears it. With a
  // modifier key the browser opens the link aside (a new tab, a window, a
  // download): the press stays the anchor's alone -- the menu does not hear
  // it, so it stays open with its rows as they are, and this page sends no
  // change and keeps its language.
  onRowPress(event) {
    this._rowPress = null;
    const row = event.target?.closest?.('a.sf-context-menu-item[href]');
    if (!row || !this.menu?.contains(row)) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      event.stopPropagation();
      return;
    }
    this._rowPress = {event};
  }

  get menu() {
    return this.querySelector(MENU);
  }

  // The drawn trigger button (the setting trigger is its form: code or icon).
  get triggerButton() {
    return this.querySelector(TRIGGER);
  }

  /**
   * The trigger's boxes for a bar that fits its row (the site header, collapse
   * auto, or a step with fit): its width as drawn and its width shrunk, the
   * code trigger less its translate glyph (shrink="code", group build 20).
   * Read while whole, the glyph is drawn; read while shrunk, both widths are
   * the drawn one. Layout boxes, as the bar reads its row. A trigger that
   * does not shrink says the same width twice. The glyph is measured as it
   * is drawn (group build 21, Docara msg-cd7ddadb): the sf-icon host is
   * display: contents and has no box of its own, so its width read 0, the
   * bar counted no gain from shrinking the language and moved a section into
   * «Ещё» first (the docs header at 1280); its drawn face is the box now.
   */
  shrinkBoxes() {
    const host = this.triggerButton;
    const box = host?.querySelector(':scope > button') ?? host ?? this;
    const width = layoutWidth(box);
    const shrinks = this.getAttribute('shrink') === 'code' && host?.matches(tagSelector('sf-button'));
    const glyph = shrinks ? box.querySelector(':scope > sf-icon:first-child') : null;
    return {width, shrunk: width - renderedWidth(glyph)};
  }

  /**
   * Opens or closes the menu of a menu or search look. Open, the chosen
   * language is in view (research LG-5: with Greek chosen of forty the list
   * opened at Русский): in the menu look it takes the focus, so the arrows go
   * on from it; in the search look the field keeps the focus and the list is
   * scrolled to the chosen row.
   */
  toggleMenu() {
    const menu = this.menu;
    const host = this.triggerButton;
    if (!menu || !host || this.disabled) return;
    const anchor = host.querySelector('button') ?? host;
    // The link rows keep the page's path, query and hash: drawn again when
    // the page's address has moved since (a hash, a router).
    const reset = Boolean(this._query) || this._drawnFor !== this.pageAddress;
    // The wait for that drawing is taken here, with the update it is for,
    // and not after the menu's code has come: asked for behind that gap, on
    // a press that came before sf-menu-context was defined, the update was
    // already drawn, the wait went on to some later render, the press was
    // lost and the menu opened by itself at that render (acceptance return
    // of 2026-12-08, 1.10.3).
    let drawn = null;
    if (reset) {
      this._query = '';
      this.requestComponentUpdate('query');
      drawn = this.whenRendered(null, {next: true});
    }
    // From searchFrom languages on a phone the menu is a sheet at the bottom
    // of the screen (owner decision C142 (5)): sf-menu-context's own sheet,
    // the one a form takes there, with the search on top and no field
    // focused, so no keyboard covers the list; the chosen row takes the
    // focus. Up to searchFrom the menu stays a popover by the trigger.
    const sheet = this.look === 'search' && onPhone(this);
    customElements.whenDefined('sf-menu-context').then(async () => {
      await drawn;
      const result = await menu.toggleFor(anchor, sheet ? {width: 'form', focus: 'none'} : {});
      if (result?.outcome !== 'applied' || result.value !== true) return;
      this._sheet = sheet;
      this.revealChosen(menu, true);
      this.followChosen(menu);
    });
  }

  // The chosen row in view, within the menu's own scrolling list (the page
  // does not move); focused in the menu look, where no field takes the focus.
  revealChosen(menu, focus) {
    if (!menu.isOpen) return;
    const row = menu.querySelector('[role="menuitemradio"][aria-checked="true"], a[role="menuitem"][aria-current="page"]');
    if (!row) return;
    if (focus && (this.look === 'menu' || this._sheet)) row.focus({preventScroll: true});
    let list = row.parentElement;
    while (list && list !== menu && !(list.scrollHeight > list.clientHeight + 1 && /(auto|scroll)/u.test(getComputedStyle(list).overflowY))) list = list.parentElement;
    if (!list || list === menu) return;
    const box = list.getBoundingClientRect();
    const own = row.getBoundingClientRect();
    // Out of view, it comes to the middle of the list (as far as the list
    // goes); in view, nothing moves.
    if (own.top < box.top || own.bottom > box.bottom) list.scrollTop += own.top - box.top - (box.height - own.height) / 2;
  }

  // The menu is placed after it opens, and placed again when it or the
  // screen changes size: a placement measures the panel at its natural
  // height for a moment, which takes the list's scroll back to the top
  // (within one frame, so the list's size does not change). So until the
  // person does something in the menu, the chosen row is brought back into
  // view whenever the list changes size or is scrolled by something else.
  followChosen(menu) {
    this.stopFollowing();
    const surface = menu.querySelector(':scope > .sf-context-menu');
    if (!surface) return;
    const again = () => this.revealChosen(menu, false);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(again) : null;
    observer?.observe(surface);
    const lists = [...surface.querySelectorAll('.sf-context-menu-list, .sf-context-menu-content')];
    for (const list of lists) {
      observer?.observe(list);
      list.addEventListener('scroll', again, {passive: true});
    }
    const stop = () => this.stopFollowing();
    const events = ['pointerdown', 'wheel', 'keydown', 'input', 'touchstart'];
    for (const name of events) surface.addEventListener(name, stop, {passive: true});
    this._following = () => {
      observer?.disconnect();
      for (const list of lists) list.removeEventListener('scroll', again);
      for (const name of events) surface.removeEventListener(name, stop);
    };
  }

  stopFollowing() {
    const following = this._following;
    this._following = null;
    following?.();
  }

  disconnectedCallback() {
    this.stopFollowing();
    super.disconnectedCallback?.();
  }

  // The menu's search field changed: the rows are narrowed here (remote).
  onMenuSearch(event) {
    event.stopPropagation();
    const query = String(event.detail?.query ?? '');
    if (query === this._query) return;
    this._query = query;
    this.requestComponentUpdate('query');
  }

  // The menu closed: the next opening starts with every row (the menu clears
  // its field without telling a remote search).
  onMenuClosed(event) {
    event.stopPropagation();
    this.stopFollowing();
    if (!this._query) return;
    this._query = '';
    this.requestComponentUpdate('query');
  }

  // The menu's rows: the name in itself, beside it its name in the page's
  // language (owner decision C142 (3): «Deutsch немецкий»; none when the two
  // are the same word, «Русский» on a Russian page), the radio mark on the
  // chosen one; each row in its own language. A language this page has no
  // translation of says so under its name (C142 (6)). A search
  // keeps the rows whose words -- the label, the native name, the English
  // name, the name in the page's language and the code -- a query's words
  // begin (research LG-8: a query matched inside words, «ит» found
  // литовский).
  menuEntries(list, current, query = '') {
    return languageRows(list, current, {page: pageLocale(this), query, missing: this.sfWord('missing'), links: true});
  }

  // The field look's options (sf-dropdown): the name in itself, the code as
  // the value.
  fieldOptions(list) {
    return list.map((language) => ({type: 'text', text: language.label, value: language.code}));
  }

  templateContext() {
    const list = this.languageList;
    const current = this.current;
    const look = lookFor(list.length, {mode: this.mode, inlineMax: this.inlineMax, searchFrom: this.searchFrom});
    const size = SIZES.includes(this.size) ? this.size : '1';
    this.sfHostState('data-look', look);
    this._shownLook = look;
    this._drawnFor = this.pageAddress;
    const label = this.label;
    return this.createTemplateContext({
      ...this.getPropsContext(),
      component: this,
      look,
      size,
      // The menu has two rungs: rows of 32 px up to 1/2, of 40 px from 1.
      menuSize: size === '1/3' || size === '1/2' ? '1/2' : '1',
      // The menu's width (1.9.0, owner decision C449, refining C142 (3) and
      // C32): without a search it is an ordinary menu sized by its rows
      // (C32's 160-288, no step), measured as it opens and kept while it is
      // open; the panel's step only for the search look, whose field needs it.
      menuWidth: look === 'search' ? 'panel' : 'content',
      codes: this.labelsShown === 'code',
      disabled: Boolean(this.disabled || this.sfFormDisabled),
      list,
      current,
      value: current?.code ?? '',
      label,
      triggerLabel: current ? this.sfWord('trigger', {vars: {label, name: current.native}}) : label,
      // The trigger's name tooltip (C160 (1)): its surface's id, from the
      // element's path (§7.1.1).
      // trigger icon (C369): the glyph alone, sf-button-icon, which shows
      // its own name tooltip, so no surface is drawn here.
      // trigger name (C381): the glyph and the current language's own name
      // in the link role; the name is shown, so no tooltip either.
      icon: this.getAttribute('trigger') === 'icon',
      name: this.getAttribute('trigger') === 'name',
      tipId: (look === 'menu' || look === 'search') && !['icon', 'name'].includes(this.getAttribute('trigger')) ? partId(instancePath(this, {kind: 'sf-language'}), 'tooltip') : '',
      entries: look === 'menu' || look === 'search' ? this.menuEntries(list, current, look === 'search' ? this._query : '') : [],
      search: look === 'search' ? this.searchOptions() : null,
      // The field look (C142 (8)): sf-dropdown of the same size -- it stands
      // on the whole field ladder since sf-dropdown 1.18.0 (it drew 1/3 and 3
      // at 1/2 and 2) -- its search from searchFrom languages.
      fieldSize: size,
      fieldOptions: look === 'field' ? this.fieldOptions(list) : [],
      fieldSearch: look === 'field' && list.length >= (Number(this.searchFrom) || 8),
      rootClass: this.getRootClass(),
    });
  }

  // The menu's search: the field's words, and remote -- the menu tells this
  // element the query and shows the rows it is given.
  searchOptions() {
    return {placeholder: this.sfWord('search'), empty: this.sfWord('empty'), remote: true};
  }

  template() {
    return renderLanguageTemplate(this.templateContext());
  }

  afterRender() {
    // The menu takes its search as a property; the template cannot clear it
    // once set, so it is written here every drawing.
    const menu = this.menu;
    if (menu) {
      const search = this.look === 'search' ? this.searchOptions() : null;
      if (JSON.stringify(menu.search) !== JSON.stringify(search)) menu.search = search;
    }
    // The trigger's name tooltip (C160 (1)): the controller is a lazy
    // relation, asked for once a trigger with its tooltip is drawn.
    if (!this._tipAsked && this.querySelector('.sf-language-tooltip')) {
      this._tipAsked = true;
      globalThis.SF?.Loader?.ensurePlugin?.('tooltip');
    }
    // shrink="code" (group build 20): the bar that fits its row counted this
    // trigger whole until it was drawn (its glyph is what it gives up); once
    // the trigger button has drawn, the bar decides its row again.
    const trigger = this.getAttribute('shrink') === 'code' ? this.triggerButton : null;
    if (trigger && trigger !== this._shrinkAskedFor && typeof trigger.whenRendered === 'function') {
      this._shrinkAskedFor = trigger;
      trigger.whenRendered(() => fittingBar(this)?.queueFit());
    }
    this.sfSyncFormState();
  }
}

/**
 * The «Язык» row of an app's menu (owner decision C142 (7)): an
 * sf-menu-context entry with the translate glyph, the current language's
 * name as its value and a submenu of sf-language's rows -- the name in
 * itself, its name in the page's language beside it (C49), the radio mark on
 * the current one -- with a search from searchFrom languages. The rows' ids
 * are «language:<code>»; the menu's select event carries it, and the app
 * applies the language (SfLanguage.codeOf(id) reads the code back).
 *
 *   menu.entries = [themeRow, SfLanguage.menuEntry({languages: 'ru en de', value: 'ru'}), ...];
 */
SfLanguage.menuEntry = function menuEntry({languages = '', items = [], value = '', page = '', label = '', missing = '', home = '', href = '', published = '', searchFrom = 8} = {}) {
  const list = normalizeLanguages(languages, items, href, {missing, home, published, registry: globalThis.SF?.locales?.list?.() ?? null, location: globalThis.location ?? null});
  const doc = globalThis.document?.documentElement;
  const pageCode = page || doc?.getAttribute('lang') || 'en';
  // The page language's words: English built in, any other the words its
  // language file registered for sf-language (C282).
  const code = String(pageCode).toLowerCase().replace('_', '-');
  const registered = globalThis.__sfPageLanguage?.registered?.get?.('sf-language');
  // A registry alias takes its pack's words (zh-cn: zh-hans, pt: pt-br;
  // core/lang/index.json aliases, kept on the shared store by core).
  const pack = (one) => globalThis.__sfPageLanguage?.packs?.aliases?.[one] ?? one;
  const base = code.split('-')[0];
  const words = {...en.runtime, ...[...new Set([base, pack(base), pack(code), code])].reduce((all, one) => ({...all, ...(registered?.get?.(one) ?? {})}), {})};
  const current = (value && matchLanguage(list, value)) ?? matchLanguage(list, pageCode) ?? list[0] ?? null;
  const entry = {
    id: 'language',
    text: label || words.label,
    icon: 'translate',
    value: current?.label,
    submenu: languageRows(list, current, {page: pageCode, missing: words.missing, prefix: 'language:'}),
  };
  // Sized by its rows without a search (C449, refining C142 (3)); the
  // panel's width only with the search, whose field needs it.
  if (list.length >= (Number(searchFrom) || 8)) {
    entry.search = {placeholder: words.search, empty: words.empty};
    entry.width = 'panel';
  }
  return entry;
};

/** The language code of an app menu row's id («language:de» -> «de»); '' for another row. */
SfLanguage.codeOf = (id) => (String(id ?? '').startsWith('language:') ? String(id).slice('language:'.length) : '');

SfLanguage.define('sf-language');

export {SfLanguage, languageRows};
