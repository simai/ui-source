import SfBaseElement from '../../core/js/smart-base';
import { elementFromManifest } from '../../core/js/element-manifest';
import { fieldSize } from '../../component/field-size';
import { breaksWord, createHyphenWatch } from '../../core/js/word-break.js';
import { forgetMeasure, measureTogether } from '../../core/js/measure-pass.js';
import { renderReferenceLinkTemplate } from './js/templates/default';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// sf-reference-link from its component.json (standard simai.smart-component
// 1.3.8 §3, §4): the settings are the attributes and properties
// core/js/element-manifest.js makes from the manifest. size and line keep
// their getters (a form size mapped onto the field ladder), icon its own
// (absent is the arrow, empty is none).
const ReferenceLinkElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
});

// The links whose focus came before their tooltip was linked: the tooltip's
// controller (component tooltip, 1.8.4) shows it when it links one. Page-wide,
// as the controller's own group: each bundle carries its modules.
const FOCUSED_FIRST = Symbol.for('sf.tooltip.focused-first');
const focusedFirst = () => globalThis[FOCUSED_FIRST] || (globalThis[FOCUSED_FIRST] = new WeakSet());

class SfReferenceLink extends ReferenceLinkElement {

  get templateName() {
    return this.getAttribute('template') || 'default';
  }

  // Without a size the reference keeps its card spacing; with one it is a
  // control of that form size.
  get size() {
    const size = this.getAttribute('size') || '';
    return size ? fieldSize(size, 'sf-reference-link') : '';
  }

  set size(value) {
    super.size = value;
  }

  // On a text line the reference is a link on the line rather than a card.
  get line() {
    const line = this.getAttribute('line') || '';
    return line ? fieldSize(line, 'sf-reference-link line') : '';
  }

  set line(value) {
    super.line = value;
  }

  // An absent attribute is the default icon; an empty one is no icon at all.
  // Read as `|| default` the two were the same answer, so a reference drawn
  // beside its own label could not drop the arrow it does not need.
  // An absent icon is the arrow in a card, a size or on a line; a reference
  // in text (appearance inline) has no arrow unless one is named -- a link
  // in a sentence is told by its colour and line, the icon there says the
  // record's type (C147 (1), (2)).
  get icon() {
    const icon = this.getAttribute('icon');
    if (icon === null) return this.getAttribute('appearance') === 'inline' ? '' : 'arrow_forward';
    return icon;
  }

  set icon(value) {
    super.icon = value;
  }

  // What the copy button copies (C147 (8)): the address in full, as the
  // browser's own «copy link address» gives it, not the href as written.
  get copyValue() {
    const href = this.getAttribute('href') || '';
    if (!href) return '';
    try {
      return new URL(href, this.ownerDocument?.baseURI || globalThis.location?.href).href;
    } catch {
      return href;
    }
  }

  templateContext() {
    const props = this.getPropsContext();

    return this.createTemplateContext({
      ...props,
      component: this,
      size: this.size,
      line: this.line,
      icon: this.icon,
      appearance: this.appearance,
      state: this.state,
      copy: this.copy,
      copyValue: this.copyValue,
      hyphens: Boolean(this._sfHyphens?.on),
      words: {
        // Said after the name (C147 (4)), as sf-file-download says it (C25).
        newTab: this.sfWord('new-tab-text'),
        copy: this.sfWord('copy-label'),
        missing: this.sfWord('missing-text'),
        forbidden: this.sfWord('forbidden-text'),
      },
      ariaLabel: this.getAttribute('aria-label') || '',
      rootClass: this.getRootClass(),
    });
  }

  template() {
    return renderReferenceLinkTemplate(this.templateContext());
  }

  // A card is in a place of its own (C181 (2), dispatcher decision
  // 2026-11-15): its host draws a block, the container sf-reference-link its
  // card stacks in by the place's width (the component sheet). Every other
  // form -- in text, plain, a size, a line -- is a run or a control in a row
  // or a cell: its host stays display: contents, as every Smart host. What
  // the page set inline that a child inherits stays on the host before it.
  get isCard() {
    const appearance = this.appearance || 'card';
    return appearance !== 'inline' && appearance !== 'plain' && !this.size && !this.line;
  }

  applyHostDisplayStyle() {
    const next = [this.hostInheritedStyle(), `display: ${this.isCard ? 'block' : 'contents'};`].filter(Boolean).join(' ');
    return this.writeHostStyle(next);
  }

  afterRender(callback) {
    if (typeof callback === 'function') return super.afterRender(callback);
    // appearance, size or line may have changed the form since connect;
    // the host's style is written only when it differs.
    this.applyHostDisplayStyle();
    this.markCutName();
    this.observeRoom();
    this.watchHyphens();
    return undefined;
  }

  onConnected() {
    super.onConnected?.();
    this.addEventListener('focusin', this.handleNameFocus);
  }

  // A page may draw a reference and give it the focus in one task (1.4.2),
  // before the frame that reads whether its name is cut.
  handleNameFocus = (event) => {
    if (this._cutAsked && event.target?.matches?.('a.sf-reference-link__link')) this._focusedLink = event.target;
  };

  disconnectedCallback() {
    this._roomObserver?.disconnect();
    this._roomObserver = null;
    this._roomRoot = null;
    forgetMeasure(this);
    this._sfHyphens?.disconnect();
    super.disconnectedCallback();
  }

  // A long name (C147 (9)): a card shows two lines, a sized reference or one
  // on a line (a table cell, a field) one; past that an ellipsis. A name cut
  // that way has its whole text in the Framework tooltip on hover and
  // keyboard focus (as the breadcrumbs, C93 (6)), through the tooltip
  // component's controller (data-tooltip). Text that wraps in a sentence is
  // never cut, so an inline reference has none, nor one with overflow="wrap".
  // Every reference of the page is read in one pass at the start of the next
  // frame and only then written (1.4.1, core/js/measure-pass.js): read and
  // written each in its turn, 20 rows laid the whole page out 78 times. The
  // tooltip is hidden, so the first paint is the same.
  markCutName() {
    this._cutAsked = true;
    measureTogether(this, () => this.readCutName(), (name) => this.writeCutName(name));
  }

  // What the page shows: the link and its whole name when it is cut.
  readCutName() {
    this._cutAsked = false;
    const root = this.querySelector(':scope > .sf-reference-link');
    const link = root && !root.matches('.sf-reference-link--inline, .sf-reference-link--wrap')
      ? root.querySelector('a.sf-reference-link__link')
      : null;
    const label = link?.querySelector('.sf-reference-link__label');
    const cut = Boolean(link && label)
      && (link.scrollWidth > link.clientWidth + 1 || link.scrollHeight > link.clientHeight + 1);
    return cut ? {link, words: label.textContent.replace(/\s+/gu, ' ').trim()} : {link: null, words: ''};
  }

  writeCutName({link, words}) {
    const focused = this._focusedLink;
    this._focusedLink = null;
    let surface = this._cutTooltip;
    if (!link) {
      if (surface) {
        if (this._cutLink?.getAttribute('data-tooltip') === surface.id) this._cutLink.removeAttribute('data-tooltip');
        surface.remove();
        this._cutTooltip = null;
        this._cutLink = null;
      }
      return;
    }
    const doc = this.ownerDocument;
    if (!surface) {
      // The Framework's plain tooltip in class markup, as the clipboard
      // component writes it for an icon button's name.
      surface = doc.createElement('span');
      surface.className = 'sf-tooltip sf-tooltip--dark sf-tooltip--size-1/3 sf-reference-link__name-tooltip flex';
      surface.hidden = true;
      const content = doc.createElement('span');
      // A name is long by definition: the plate is a block (the utility
      // hint of the tooltip sheet), so a second line keeps its fill.
      content.className = 'sf-tooltip-content flex flex-col items-start';
      const text = doc.createElement('span');
      text.className = 'sf-tooltip-text';
      content.append(text);
      surface.append(content);
      const base = `${this.id ? `page/${this.id}` : 'sf-reference-link'}/name`;
      let id = base.replace(/[^\w:./-]/gu, '-');
      for (let index = 2; doc.getElementById(id); index++) id = `${base}-${index}`;
      surface.id = id;
      this._cutTooltip = surface;
    }
    const text = surface.querySelector('.sf-tooltip-text');
    // Written again, the same words would make the page dirty for nothing.
    if (text.textContent !== words) text.textContent = words;
    if (!surface.isConnected) this.append(surface);
    if (this._cutLink && this._cutLink !== link) this._cutLink.removeAttribute('data-tooltip');
    this._cutLink = link;
    if (link.getAttribute('data-tooltip') === surface.id) return;
    if (focused === link && doc.activeElement === link) focusedFirst().add(link);
    link.setAttribute('data-tooltip', surface.id);
  }

  // ─── overflow="wrap" (1.4.0, owner decision 2026-12-26) ───────
  // The drawn name's box while the reference wraps, else null: the link, or
  // the words where a reference has none (disabled, no address, gone).
  wrappedName() {
    return this.querySelector(':scope > .sf-reference-link--wrap > .sf-reference-link__main > :is(.sf-reference-link__link, span)');
  }

  // A word wider than the room breaks with a hyphen, by the button's
  // measure (core/js/word-break.js). The words are the
  // name's, not the new-tab sign's beside it. A reference that does not wrap
  // is not measured.
  watchHyphens() {
    if (!this._sfHyphens && !this.wrappedName()) return;
    this._sfHyphens ||= createHyphenWatch({
      label: () => this.wrappedName(),
      breaks: (box) => breaksWord(box, box?.querySelector('.sf-reference-link__label') ?? box),
      changed: () => this.requestComponentUpdate('hyphens'),
    });
    this._sfHyphens.follow();
  }

  // The host is display: contents, so the box watched is the root it draws.
  observeRoom() {
    const root = this.querySelector(':scope > .sf-reference-link');
    if (typeof ResizeObserver === 'undefined' || !root || root === this._roomRoot) return;
    this._roomObserver?.disconnect();
    this._roomRoot = root;
    this._roomObserver = new ResizeObserver(() => this.markCutName());
    this._roomObserver.observe(root);
  }

  handleRootClick = (event) => {
    if (!this.disabled) {
      this.followFromRoute(event);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }
  };

  // The route stands above the link's overlay so it can be selected (RL-11).
  // A press on it still follows the link, unless the reader has just selected
  // text: then the press was a selection, not a choice.
  followFromRoute(event) {
    const route = event.target?.closest?.('.sf-reference-link__meta');
    const link = route?.closest('.sf-reference-link')?.querySelector('.sf-reference-link__link');
    if (!route || !link || event.defaultPrevented) {
      return;
    }

    const selection = globalThis.getSelection?.();
    if (selection && !selection.isCollapsed && String(selection).trim()) {
      return;
    }

    // One click reaches the page: the link's, as if the press had been on it.
    event.preventDefault();
    event.stopPropagation();
    link.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: globalThis,
      button: event.button,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    }));
  }

  onClick(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener('click', handler, options);
    }

    return this;
  }
}

SfReferenceLink.define('sf-reference-link');
