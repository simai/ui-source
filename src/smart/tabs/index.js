import { html, nothing } from 'lit';
import SfBaseElement, { toAttributeName, toNumber } from '../../core/js/smart-base';
import { elementFromManifest } from '../../core/js/element-manifest';
import { instancePath, partId } from '../../core/js/instance-path';
import { isTag } from '../../core/js/tag-aliases.js';
import { followDensity, RELATIVE } from '../../core/js/density.js';
import { BREAKPOINTS, breakpointMedia } from '../../core/js/breakpoints.js';
import { noteDeprecated } from '../../core/js/deprecations';
import { fitInOrder, fitBesideMore, layoutRowRoom, layoutWidth, squeezeStep, standardMenu, textWidth, triggerExtra } from '../../core/js/overflow-row.js';
import { menuOpen } from '../../core/js/menu-open.js';
import { inLayout, layoutOf, watchLayout } from '../../core/js/device.js';
import { renderTabsTemplate, errorBadgeClasses } from './js/templates/default';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// sf-tabs from its component.json (standard simai.smart-component 1.3.8 §3,
// §4, §7.2.1, §7.2.3, §8, §11): the settings are attributes and properties
// made by core/js/element-manifest.js, the words are lang/<locale>.json, the
// actions answer outcomes, and the old event name sf-tab-change is a dated
// alias of sf-tabs-change.
const TabsElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
  // setData(data, reason) and setPanels(panels, reason) take their fields in
  // order; the runtime gives them the object form of §4.4 as well.
  positional: ['set-data', 'set-panels'],
});

// A page's or an assembly's own panels: direct children of the host
// (§7.2.1 «A tab opens a part», §7.2.3 a panel per entry).
const isPagePanel = (node) => node?.nodeType === 1 && node.getAttribute('role') === 'tabpanel'
  && !node.hasAttribute('slot') && !node.hasAttribute('data-sf-static');
const OVERFLOWS = ['scroll', 'wrap', 'more'];
// fit (owner decision C96 item 7): the tabs share the row equally -- auto on
// a phone when two to four fit, always, or never.
const FITS = ['auto', 'always', 'never'];
// The looks of sf-tabs 1.3.0 (owner decision C96 item 1): the line (the
// default) and the plate (pills); vertical is the menu column. The filled
// look without a type, full and the scheme fills are retired.
const RETIRED = { since: '2026-11-12', remove_after: '2027-01-01' };
// A field that says it is wrong, inside a panel (goToError).
// The tooltip controller asked for by a row that hides a name (GB16-6).
let rowTipsAsked = false;
const INVALID = '[aria-invalid="true"], [invalid]:not([invalid="false"]), :invalid';
// What takes the focus inside a panel: a panel holding one is not a tab stop
// of its own (APG tabs; R184 T8).
const FOCUSABLE = [
  'a[href]', 'area[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'iframe', 'audio[controls]', 'video[controls]',
  'summary', '[contenteditable]:not([contenteditable="false"])', '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Which item a tab in the list draws. An sf-button moves its data attributes
// to the button inside it, so the index is read wherever it landed.
// A panel with something to read or to show: an element, or words. The
// drawing's comment marks and white space are nothing.
function panelHasContent(panel) {
  for (const node of panel.childNodes) {
    if (node.nodeType === 1) return true;
    if (node.nodeType === 3 && node.textContent.trim()) return true;
  }
  return false;
}

// A box's content width: its border box less its padding and border.
// Layout widths (1.4.7): before any scale() or rotate() around the tabs.
function contentWidth(box) {
  const width = layoutWidth(box);
  if (!width) return 0;
  const style = globalThis.getComputedStyle?.(box);
  const sides = ['paddingInlineStart', 'paddingInlineEnd', 'borderInlineStartWidth', 'borderInlineEndWidth']
    .reduce((sum, side) => sum + (Number.parseFloat(style?.[side]) || 0), 0);
  return Math.max(0, width - sides);
}

// One attribute order on a tab's button, whichever ran last (VO-1). The
// button host (sf-button, sf-button-icon) forwards its data-* -- the tab's
// data-sf-tab-index among them -- by taking them off and appending them, so
// a forward after the tabs set id, role and aria-* left them at the end, and
// one before left them in front: a printed page read «stale» by chance. When
// a forwarded name stands before one the tabs write, the tabs append the
// forwarded names again, in the host's order -- the order a later forward
// writes. Names others add later (a tooltip's aria-describedby) stay after.
const TAB_OWN_ATTRIBUTES = new Set(['id', 'role', 'aria-controls', 'aria-selected', 'aria-disabled',
  'aria-labelledby', 'aria-label', 'aria-current', 'tabindex']);

function settleForwardedAttributes(tab) {
  const host = tab?.parentElement;
  const keys = host && host.__sfHostDataAttributeTarget === tab
    ? tab[host.__sfHostDataAttributeTargetKeys]
    : null;
  if (!keys?.size) return;
  const names = Array.from(keys).filter((name) => tab.hasAttribute(name) && !TAB_OWN_ATTRIBUTES.has(name));
  if (!names.length) return;
  const order = Array.from(tab.attributes).map((attribute) => attribute.name);
  const lastOwn = order.reduce((at, name, index) => (TAB_OWN_ATTRIBUTES.has(name) ? index : at), -1);
  const placed = names.map((name) => order.indexOf(name));
  if (placed.every((at, index) => at > lastOwn && (index === 0 || at > placed[index - 1]))) return;
  for (const name of names) {
    const value = tab.getAttribute(name);
    tab.removeAttribute(name);
    tab.setAttribute(name, value);
  }
}

function tabIndexOf(element) {
  const own = element?.dataset?.sfTabIndex ?? element?.querySelector?.(':scope > [data-sf-tab-index]')?.dataset?.sfTabIndex;
  const index = Number(own);
  return own !== undefined && Number.isInteger(index) ? index : null;
}

// The drawn box of a tab: the button inside an sf-button or sf-button-icon,
// or the tab itself. The row measures it and the resize observer watches it,
// the same element both times.
function tabBox(host) {
  return (host.matches('sf-button') || isTag(host, 'sf-button-icon'))
    ? host.querySelector(':scope > .sf-button, :scope > .sf-icon-button, :scope > button')
    : host;
}

function parseItems(items = '') {
  // The list as JSON in the attribute reads like the property.
  if (typeof items === 'string' && items.trim().startsWith('[')) {
    try {
      return parseItems(JSON.parse(items));
    } catch {
      // Not JSON: the "label::flags|label" form below.
    }
  }
  if (Array.isArray(items)) {
    return items
      .map((item) => (typeof item === 'string' ? { label: item } : item))
      .filter(Boolean);
  }

  return String(items || '')
    .split('|')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((entry) => {
      const [labelPart, flagsPart = ''] = entry.split('::');
      const flags = flagsPart
        .split(',')
        .map((flag) => flag.trim().toLowerCase())
        .filter(Boolean);
      const options = {};

      flags.forEach((flag) => {
        const [key, value] = flag.split('=');
        if (!value && !['icon-start', 'icon-end', 'iconstart', 'iconend'].includes(key)) return;
        options[key] = value;
      });

      return {
        label: labelPart.trim(),
        disabled: flags.includes('disabled'),
        icon: options.icon || '',
        iconLeft: options['icon-left'] || options.iconleft || '',
        iconRight: options['icon-right'] || options.iconright || '',
        iconStart: options['icon-start'] ?? options.iconstart ?? null,
        iconEnd: options['icon-end'] ?? options.iconend ?? null,
      };
    });
}

function normalizeIndex(index, total) {
  const value = toNumber(index, 0);
  if (!Number.isFinite(value) || value < 0 || value >= total) {
    return 0;
  }

  return value;
}

function normalizeComponentDescriptor(component = null) {
  if (!component || typeof component !== 'object' || !component.type) {
    return null;
  }

  return {
    type: component.type,
    props: component.props && typeof component.props === 'object' ? component.props : {},
  };
}

function normalizeTabItem(item = {}) {
  if (typeof item === 'string') {
    return {
      label: item,
    };
  }

  if (!item || typeof item !== 'object') {
    return null;
  }

  const component = normalizeComponentDescriptor(item.component);

  return {
    ...item,
    component,
    label: item.label || item.text || item.title || '',
  };
}

function normalizePanelItem(item = {}) {
  if (typeof item === 'string') {
    return {
      text: item,
    };
  }

  if (!item || typeof item !== 'object') {
    return null;
  }

  return {
    ...item,
    component: normalizeComponentDescriptor(item.component),
  };
}

class SfTabs extends TabsElement {
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: 'template', default: 'default' },
      type: { default: null },
      // The sheet's sizes (component.json): an unknown one draws as 1.
      size: { default: '1', values: ['1/2', '1', '2'] },
      variant: { default: 'buttons' },
      scheme: { default: 'default' },
      topPosition: {default: 'start'},
      // more (the default since 1.2.0, owner decision C54, 2026-11-11): what
      // does not fit goes into «Ещё (n)» whole; scroll keeps the former
      // scrolling row, wrap wraps the rows.
      overflow: { default: 'more' },
      fit: { default: 'auto' },
      // fold (owner remark VR11-1, group build 16): auto -- vertical tabs turn
      // into the line with «Ещё» on a narrow place (C181 (2)); never -- the
      // vertical list stays at any width of its place (a host that sizes the
      // column itself, as sf-view-properties' section column does).
      fold: { default: 'auto', values: ['auto', 'never'] },
      // A gear at the end of the tabs: the person orders and hides them; the
      // host keeps the choice (sf-tabs-settings-change, setSettings).
      configurable: { type: Boolean, default: false },
      // A panel is drawn when its tab is first opened, and kept (R184 T8).
      lazy: { type: Boolean, default: false },
      // The address keeps the selected tab (#<id>): Back and links work (R184 T10).
      hash: { type: Boolean, default: false },
      // The tab row stays in sight while the panel scrolls.
      sticky: { type: Boolean, default: false },
      activeIndex: { type: Number, default: 0 },
      items: {
        default: [],
        parser(value, fallback, element) {
          if (value !== undefined && value !== null) return parseItems(value);
          return parseItems(element?.__sfManifestData?.items ?? []);
        },
      },
      rootClass: { default: '' },
      topClass: { default: '' },
      panelClass: { default: '' },
    };
  }

  constructor() {
    super();
    // The page's own panels, in their order (see capturePagePanels).
    this._pagePanels = [];
    this._data = {
      tabs: [],
      panels: [],
    };
    this.addEventListener('click', this.handleRootClick);
    this.addEventListener('keydown', this.handleRootKeyDown);
    this._settings = { order: [], hidden: [] };
    // The entries whose panel was drawn once (lazy): kept drawn.
    this._openedPanels = new Set();
    // The page's panels that came with a tabindex of their own: left as they are.
    this._authoredPanelFocus = new WeakSet();
    // A change of the row's own box is laid out in the observer's own
    // callback, which runs after the browser's layout and before it paints:
    // the row is never painted as it stood before the change. Laid out a
    // frame later, the first frame of every row showed all its tabs clipped
    // (C54 D3): the Smart base defines its elements in a frame callback, so
    // the tabs and their buttons are drawn in one, and a layout asked for
    // from there came a frame later, after a paint. The first observation of
    // the row is such a change, so the first paint is the laid row. A change
    // of a tab's box or of the trigger's alone -- a label that grows to its
    // words when the language file comes, «Ещё (n)» drawing its new count --
    // is laid out in the next frame, once for every delivery of that frame
    // (1.7.5): laid out in the callback, it hid and showed tabs and the
    // trigger, boxes at the depth of the ones just delivered, and the browser
    // reported "ResizeObserver loop completed with undelivered notifications"
    // (ui-mail in WebKit at 1440 on every load with the words wait, GB36
    // acceptance B1). The row's own box stands above every box the layout
    // changes, so the browser delivers those in the same frame.
    this._resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => this.onResize(entries))
      : null;
    this.addEventListener('sf-after-render', (event) => {
      // Built-in Smart buttons can finish rendering after their owning Tabs.
      if (event.target !== this && event.target.parentElement === this.tabList) {
        this.syncTabSemantics();
        // A tab drawn after the row was laid out has its width only now; its
        // box is watched, so the observer lays the row out before the paint.
        this.observeTabBoxes();
        this.scheduleOverflow();
      } else if (event.target !== this && event.target.closest?.('[data-sf-tab-panel]')?.closest('sf-tabs') === this) {
        // A part in a panel drawn after the tabs: its field may be what takes
        // the focus there.
        this.schedulePanelFocus();
      }
    });
  }

  // type is optional (component.json): absent is no type, not the first value.
  get type() {
    return this.getProp('type');
  }

  set type(value) {
    if (value === null || value === undefined || value === '') this.removeAttribute('type');
    else this.setAttribute('type', String(value));
  }

  get tabList() {
    // The row: a tablist, or the nav of a strip of links (R184 T4).
    return this.querySelector(':scope > .sf-tabs > .sf-tabs-top-container > .sf-tabs-top');
  }

  // The tab of each item, by the item's index: the tabs are drawn in the
  // person's order, and a hidden one is not drawn at all.
  get tabTargets() {
    const targets = [];
    for (const element of Array.from(this.tabList?.children || [])) {
      // An icon link of a strip of links is drawn by the tabs themselves (T4).
      const target = (element.matches('sf-button') || isTag(element, 'sf-button-icon'))
        ? element.querySelector(':scope > button, :scope > a')
        : element.matches('[role="tab"], a.sf-icon-button') ? element : null;
      const index = tabIndexOf(element);
      if (Number.isInteger(index)) targets[index] = target;
    }
    return targets;
  }

  afterRender(callback) {
    if (typeof callback === 'function') return super.afterRender(callback);
    // With hash, the first drawing opens the tab the address names.
    if (!this._addressRead) {
      this._addressRead = true;
      this.readAddress({ person: false });
    }
    this.syncTabSemantics();
    this.syncPanelFocus();
    this.followPlace();
    // The box that has a size: sf-tabs is display:contents, so observing the
    // element itself never fired and «Ещё» was laid out once, wrong after any
    // resize (docs trial 4, 2026-10-15).
    const container = this.tabList?.parentElement;
    if (this._resizeObserver && container && this._observed !== container) {
      // disconnect() lets every box go: the trigger and the tabs are watched
      // again below.
      this._resizeObserver.disconnect();
      this._observedTrigger = null;
      this._observedTabs = null;
      this._resizeObserver.observe(container);
      this._observed = container;
    }
    // «Ещё (n)» changes its width with its count after the row was laid out
    // (its sf-button draws the new text later), and the room it takes is the
    // tabs' room: the last tab stood clipped under overflow-x: clip (C54
    // defect, «Архив» in the filled look at 640 px). Its button is watched as
    // well, so the row is laid out again with the trigger's real width.
    const trigger = this.querySelector(':scope > .sf-tabs > .sf-tabs-top-container > .sf-tabs-more > button');
    if (this._resizeObserver && trigger && this._observedTrigger !== trigger) {
      if (this._observedTrigger) this._resizeObserver.unobserve(this._observedTrigger);
      this._resizeObserver.observe(trigger);
      this._observedTrigger = trigger;
    }
    // A tab's own box: a sheet or a text face arriving later widens the tabs
    // without resizing the row, and the observer lays the row out again before
    // that frame is painted.
    this.observeTabBoxes();
    // A scrolling row (overflow="scroll") marks its hidden edges as it scrolls.
    this.watchRowScroll(this.scrollRow() ? this.tabList : null);
    // The text face arriving later widens every tab without resizing the box.
    if (!this._fontsListener && globalThis.document?.fonts?.addEventListener) {
      this._fontsListener = () => this.scheduleOverflow();
      document.fonts.addEventListener('loadingdone', this._fontsListener);
    }
    this.scheduleOverflow();
  }

  // The drawn box of each tab (its button, or the tab itself), each watched
  // once; a box gone from the row is let go.
  observeTabBoxes() {
    if (!this._resizeObserver) return;
    const boxes = new Set();
    for (const element of Array.from(this.tabList?.children || [])) {
      if (!Number.isInteger(tabIndexOf(element))) continue;
      const box = tabBox(element);
      if (box) boxes.add(box);
    }
    this._observedTabs ??= new Set();
    for (const box of this._observedTabs) {
      if (!boxes.has(box)) { this._resizeObserver.unobserve(box); this._observedTabs.delete(box); }
    }
    for (const box of boxes) {
      if (!this._observedTabs.has(box)) { this._resizeObserver.observe(box, {box: 'border-box'}); this._observedTabs.add(box); }
    }
  }

  // The width each tab box is left at by the last layout: none for a tab put
  // in «Ещё», its measured width for one kept in the row. A shortened tab has
  // none to expect.
  expectTabSizes(hosts, widths, kept) {
    const expected = new WeakMap();
    hosts.forEach((host, at) => {
      const box = tabBox(host);
      if (!box || host.classList.contains('sf-tabs-squeezed') || host.classList.contains('sf-tabs-icon-only')) return;
      expected.set(box, kept && !kept.includes(at) ? 0 : widths[at]);
    });
    this._expectedTabSizes = expected;
  }

  // The row's own resize (its first observation among them) is laid out now,
  // before the paint; a tab's or the trigger's resize alone in the next
  // frame (1.7.5). Laid out now, a tab's resize hid tabs and resized the
  // trigger, boxes no deeper than the ones delivered, which the browser
  // could not deliver in that frame: a ResizeObserver loop error.
  //
  // Until that frame a tab the resize left past the row's room is hidden
  // (visibility, so no box changes and the observer has nothing new to
  // deliver): a tab is never painted cut (C54). In ui-mail the trigger drew
  // its count after the row's first layout and «Картинки» stood 22 px past
  // the room for one painted frame (round 1 of 1.7.5, desk RETURN B1).
  onResize(entries) {
    if (this.onlyOwnSizes(entries)) return;
    const row = this._observed;
    if (row && entries.some((entry) => entry.target === row)) this.layoutOverflowNow();
    else {
      this.hideCutTabs();
      this.scheduleOverflow();
    }
  }

  // The tabs that stand past the row's room now (either edge, so a right to
  // left row counts too) are hidden until the next layout, which clears the
  // mark (layoutRow). Only the «Ещё» row: a scrolling row is meant to run on.
  hideCutTabs() {
    const list = this.tabList;
    if (!list || this.overflow !== 'more' || this.look === 'vertical') return;
    const style = getComputedStyle(list);
    const rect = list.getBoundingClientRect();
    const start = rect.left + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.paddingLeft) || 0);
    const end = rect.right - (parseFloat(style.borderRightWidth) || 0) - (parseFloat(style.paddingRight) || 0);
    for (const host of Array.from(list.children)) {
      if (!Number.isInteger(tabIndexOf(host)) || host.classList.contains('sf-tabs-overflowed')) continue;
      const box = tabBox(host)?.getBoundingClientRect();
      if (!box || box.width === 0) continue;
      if (box.right > end + 0.5 || box.left < start - 0.5) host.classList.add('sf-tabs-cut-pending');
    }
  }

  // The observer's report of the layout's own work -- tabs it hid or showed
  // again, at the widths it left them -- is not a change to lay out again:
  // laid out for it, every row was laid out twice for each resize and the
  // 470-row page took twice as long to settle (C54 D3, cost.mjs: 27 s, base
  // 12 s, at 1440).
  onlyOwnSizes(entries) {
    const expected = this._expectedTabSizes;
    if (!expected) return false;
    return entries.every((entry) => this.ownSize(entry));
  }

  ownSize(entry) {
    const expected = this._expectedTabSizes;
    if (!expected?.has(entry.target)) return false;
    const size = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
    return Math.abs(size - expected.get(entry.target)) <= 0.5;
  }

  connectedCallback() {
    // Vertical tabs become a row with «Ещё» (C96 item 5) on a narrow place:
    // below the h1 step (md, 44rem) of the width they stand in, not of the
    // screen (C181 (2)) -- a vertical column in a 30rem panel of a wide page
    // stayed a column beside a squeezed panel, one in a wide frame of a phone
    // preview folded. The window's step is left only for a place with no
    // width yet. fit auto reads the row's own width (narrowPlace).
    if (!this._narrowMedia) {
      this._narrowMedia = breakpointMedia('md', { below: true });
      this._onNarrow = () => this.followPlace();
      this._narrowMedia?.addEventListener?.('change', this._onNarrow);
    }
    this._narrow = this.readNarrow();
    if (!this._placeObserver && typeof ResizeObserver === 'function') {
      this._placeObserver = new ResizeObserver(() => this.followPlace());
    }
    this.watchPlace();
    this._deviceLayout = layoutOf(this);
    this._stopLayout?.();
    this._stopLayout = watchLayout(this, (now) => {
      this._deviceLayout = now;
      this.requestComponentUpdate('layout');
    });
    super.connectedCallback?.();
    // The address is read again when it changes (Back, Forward, a link to
    // #<id> on the page); the listener answers only with hash on.
    if (!this._addressListener) {
      this._addressListener = () => this.readAddress({ person: true });
      globalThis.addEventListener?.('hashchange', this._addressListener);
      globalThis.addEventListener?.('popstate', this._addressListener);
    }
  }

  disconnectedCallback() {
    this._stopLayout?.();
    this._stopLayout = null;
    this._narrowMedia?.removeEventListener?.('change', this._onNarrow);
    this._narrowMedia = null;
    this._placeObserver?.disconnect();
    this._watchedPlace = null;
    this._watchedRoot = null;
    if (this._addressListener) {
      globalThis.removeEventListener?.('hashchange', this._addressListener);
      globalThis.removeEventListener?.('popstate', this._addressListener);
      this._addressListener = null;
    }
    this._resizeObserver?.disconnect();
    this.watchRowScroll(null);
    this.stopRow();
    this._observed = null;
    this._observedTrigger = null;
    this._observedTabs = null;
    if (this._fontsListener) {
      document.fonts?.removeEventListener?.('loadingdone', this._fontsListener);
      this._fontsListener = null;
    }
    this._panelObserver?.disconnect();
    this._panelContentObserver?.disconnect();
    this._panelContentWatched = null;
    this._moreMenu?.close?.({restoreFocus: false});
    this._moreMenu?.remove?.();
    this._settingsMenu?.close?.({restoreFocus: false});
    this._settingsMenu?.remove?.();
    super.disconnectedCallback?.();
  }

  text(key) {
    return this.sfWord(key);
  }

  // The host's path id (§7.1.1, simai/ui-source#41): the tab, panel and label
  // ids are <path>--tab-<n>, --panel-<n> and --label-<n>. A module counter
  // numbered them in creation order before.
  get tabsId() {
    return partId(instancePath(this, { kind: 'sf-tabs' }));
  }

  // ─── the page's panels (§7.2.1, §7.2.3) ───────────────────────────────────
  // <div role="tabpanel"> written inside the host, or placed there by an
  // assembly, are the panels: the same live nodes, moved into the panel row
  // and never copied. A panel with data-entry="<id>" is the panel of that
  // entry; the others follow in order. A closed one carries `hidden`, so a
  // part with start opened inside it starts when its tab opens.
  // The panels a page adds later are watched while the element is in the
  // page (§7.7): the watch stops when it is taken out and starts again, with
  // the panels added meanwhile, when it is placed again.
  captureSlotTemplates() {
    const first = !this._slotTemplatesCaptured;
    super.captureSlotTemplates();
    if (first) this.notePanelSlots();
    if (first) {
      this.capturePagePanels();
      if (typeof MutationObserver === 'function') {
        this._panelObserver = new MutationObserver(() => {
          if (this.capturePagePanels()) this.requestComponentUpdate('panels');
        });
      }
    } else if (this.capturePagePanels()) {
      this.requestComponentUpdate('panels');
    }
    this._panelObserver?.observe(this, { childList: true });
  }

  // A panel slot whose host carried only its slot attribute -- <p
  // slot="panel-0"> -- gives the panel its children, and the host is dropped
  // (the base unwraps it). The panel the content goes into carries that slot
  // name instead, so a page that finds its panel by [slot="panel-0"] after the
  // drawing still finds it (R184 T15: it got null). A host the content keeps
  // (one with other attributes) carries its own slot attribute.
  notePanelSlots() {
    this._unwrappedPanelSlots = new Set();
    for (const [name, nodes] of this._liveSlotNodes ?? []) {
      if (!/^panel-\d+$/u.test(name)) continue;
      if (!nodes.some((node) => node?.nodeType === 1 && node.getAttribute('slot') === name)) this._unwrappedPanelSlots.add(name);
    }
  }

  // The slot name a panel carries (see notePanelSlots), or none.
  panelSlotOf(item) {
    return this._unwrappedPanelSlots?.has(item.slotName) && this.hasSlotContent?.(item.slotName) ? item.slotName : null;
  }

  capturePagePanels() {
    const found = Array.from(this.children).filter(isPagePanel);
    for (const panel of found) {
      if (panel.hasAttribute('tabindex')) this._authoredPanelFocus.add(panel);
      panel.remove();
      this._pagePanels.push(panel);
    }
    return found.length > 0;
  }

  // The page's panel of an entry: by data-entry, else by place among the ones
  // without it.
  pagePanelFor(item, index) {
    if (!this._pagePanels.length) return null;
    const byEntry = this._pagePanels.find((panel) => panel.getAttribute('data-entry') === item.key);
    if (byEntry) return byEntry;
    const loose = this._pagePanels.filter((panel) => !panel.hasAttribute('data-entry'));
    return loose[index] ?? null;
  }

  // The label a page panel carries for its tab (aria-label), or none.
  pagePanelLabel(key, index) {
    const panel = this.pagePanelFor({ key }, index);
    return String(panel?.getAttribute('aria-label') ?? '').trim();
  }

  // Manual activation over deferred panels (§7.2.1): a panel holding a part
  // that starts later is opened by Enter or Space, never by the arrows alone.
  get manualActivation() {
    return this._pagePanels.some((panel) => panel.querySelector?.('[data-sf-start]'))
      || Boolean(this.querySelector?.(':scope > .sf-tabs > .sf-tabs-main-container [data-sf-start]'));
  }

  // The menus the tabs open («Ещё», the settings) are a step the tabs are: 1/2
  // for tabs at 1/2, 1 otherwise.
  menuSize() {
    return (this.getAttribute('size') ?? '1') === '1/2' ? '1/2' : '1';
  }

  // Every item an address: the row is a strip of links -- a <nav> of <a>,
  // the current one aria-current="page" -- not a tablist (owner decision C96
  // item 8; R184 T4: a tab with href was a role=tab button that promised a
  // panel and had no link to open in a new tab).
  get links() {
    const items = this.computedItems;
    return items.length > 0 && items.every((item) => item.href);
  }

  syncTabSemantics() {
    if (this.links) {
      this.syncLinkSemantics();
      return;
    }
    const items = this.computedItems;
    const shown = new Set(this.displayItems.map((item) => item.index));
    const tabStop = items.find(item => item.selected && !item.disabled && shown.has(item.index))
      || items.find(item => !item.disabled && shown.has(item.index));
    const tabsId = this.tabsId;
    this.tabTargets.forEach((tab, index) => {
      const item = items[index];
      if (!tab || !item) return;
      if (item.href && item.selected) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute?.('aria-current');
      tab.id = `${tabsId}--tab-${index}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', this.pagePanelFor(item, index)?.id || `${tabsId}--panel-${index}`);
      tab.setAttribute('aria-selected', item.selected ? 'true' : 'false');
      tab.setAttribute('aria-disabled', item.disabled ? 'true' : 'false');
      const label = tab.querySelector(':scope > .sf-button-text-container');
      if (label) {
        // Preserve authored text slots while excluding decorative icon ligatures
        // from the name. Icon-only buttons receive item.label in the template.
        label.id = `${tabsId}--label-${index}`;
        tab.setAttribute('aria-labelledby', label.id);
      } else if (item.label) {
        // An icon-only tab is named on its inner button. On the sf-icon-button
        // host the name would make the host a named node inside the tablist,
        // where only tabs are allowed, and the tab itself would stay unnamed.
        tab.setAttribute('aria-label', item.label);
      }
      tab.tabIndex = item === tabStop ? 0 : -1;
      settleForwardedAttributes(tab);
    });
  }

  // A strip of links: no tab roles and no roving tab stop; the current link
  // says aria-current="page". A disabled link is sf-button's: no href,
  // aria-disabled.
  syncLinkSemantics() {
    const items = this.computedItems;
    this.tabTargets.forEach((link, index) => {
      const item = items[index];
      if (!link || !item) return;
      for (const name of ['role', 'aria-controls', 'aria-selected', 'aria-labelledby', 'tabindex']) {
        if (name === 'role' && link.getAttribute('role') === 'link') continue;
        link.removeAttribute(name);
      }
      if (link.localName !== 'a') link.removeAttribute('aria-disabled');
      if (item.disabled) link.setAttribute('aria-disabled', 'true');
      if (item.selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      if (!link.querySelector(':scope > .sf-button-text-container') && item.label) link.setAttribute('aria-label', item.label);
    });
  }

  ownedTab(event) {
    const tab = event.target?.closest?.('[data-sf-tab-index]');
    if (!(tab instanceof HTMLElement) || tab.closest('sf-tabs') !== this
      || tab.closest('.sf-tabs-top') !== this.tabList) return null;
    return this.tabTargets.includes(tab) ? tab : null;
  }

  getData() {
    const data = this._data;

    return data && typeof data === 'object'
      ? data
      : {
          tabs: [],
          panels: [],
        };
  }

  normalizeData(data = {}) {
    const tabsSource = data.tabs || data.items || [];
    const panelsSource = data.panels || data.content || [];

    return {
      ...data,
      tabs: Array.isArray(tabsSource)
        ? tabsSource.map(normalizeTabItem).filter(Boolean)
        : [],
      panels: Array.isArray(panelsSource)
        ? panelsSource.map(normalizePanelItem).filter(Boolean)
        : [],
    };
  }

  setData(data = {}, reason = 'data') {
    const currentData = this.getData();
    const nextData = typeof data === 'function' ? data(currentData) : data;

    if (!nextData || typeof nextData !== 'object') {
      return { outcome: 'refused', reason: 'invalid' };
    }

    this._data = this.normalizeData({
      ...currentData,
      ...nextData,
    });
    this.requestComponentUpdate(reason);

    return { outcome: 'applied' };
  }

  setItems(items = [], reason = 'items') {
    const nextItems = typeof items === 'function' ? items(this.dataTabs) : items;

    return this.setData(
      {
        tabs: Array.isArray(nextItems) ? nextItems : [],
      },
      reason,
    );
  }

  addItems(items = [], reason = 'items') {
    const nextItems = Array.isArray(items) ? items : [items];

    return this.setItems(
      (currentItems) => [...currentItems, ...nextItems.filter(Boolean)],
      reason,
    );
  }

  setPanels(panels = [], reason = 'panels') {
    const nextPanels =
      typeof panels === 'function' ? panels(this.dataPanels) : panels;

    return this.setData(
      {
        panels: Array.isArray(nextPanels) ? nextPanels : [],
      },
      reason,
    );
  }

  addPanels(panels = [], reason = 'panels') {
    const nextPanels = Array.isArray(panels) ? panels : [panels];

    return this.setPanels(
      (currentPanels) => [...currentPanels, ...nextPanels.filter(Boolean)],
      reason,
    );
  }

  get items() {
    return this.getProp('items');
  }

  // A list setting is a property (§4, §16 item 42): the list given here wins
  // until the attribute is written again.
  set items(value) {
    if (!this.__sfManifestData) this.__sfManifestData = {};
    this.__sfManifestData.items = value;
    if (this.hasAttribute('items')) this.removeAttribute('items');
    else this.requestComponentUpdate('items');
  }

  get dataTabs() {
    const data = this.getData();

    return Array.isArray(data.tabs) ? data.tabs : [];
  }

  get dataPanels() {
    const data = this.getData();

    return Array.isArray(data.panels) ? data.panels : [];
  }

  get panelSlotNames() {
    const names = new Set();

    [this._slotTemplates, this._liveSlotNodes].forEach((storage) => {
      if (!storage) return;
      storage.forEach((_, name) => {
        if (/^panel-\d+$/.test(name)) {
          names.add(name);
        }
      });
    });

    return Array.from(names).sort((a, b) => {
      return toNumber(a.replace('panel-', ''), 0) - toNumber(b.replace('panel-', ''), 0);
    });
  }

  get tabCount() {
    return Math.max(
      this.dataTabs.length,
      this.dataPanels.length,
      this.items.length,
      this.panelSlotNames.length,
      this._pagePanels.filter((panel) => !panel.hasAttribute('data-entry')).length,
    );
  }

  get computedItems() {
    const items = this.dataTabs.length ? this.dataTabs : this.items;
    const panels = this.dataPanels;
    const activeIndex = this.activeIndex;

    return Array.from({ length: this.tabCount }).map((_, index) => {
      const item = items[index] || {};

      const own = String(item.id ?? item.key ?? index);
      const errors = Number(this._errors?.has(own) ? this._errors.get(own) : item.errors);
      return {
        ...item,
        // A tab without a label takes its page panel's aria-label (1.6.0: a
        // server prints <div role="tabpanel" aria-label="…"> per tab and no
        // items, Docara's :::tabs), else is named in the page's language
        // (R184 T14: the English «Tab N» on every page).
        label: item.label || this.pagePanelLabel?.(own, index) || this.sfWord('tab', {vars: {n: index + 1}}),
        // The entry's id (§16 item 42); key is its old name.
        key: String(item.id ?? item.key ?? index),
        // The errors in the tab's panel (C96 item 6): a count on the tab, said
        // with its name.
        errors: Number.isFinite(errors) && errors > 0 ? Math.floor(errors) : 0,
        pinned: Boolean(item.pinned),
        count: item.count ?? null,
        href: item.href || '',
        disabled: Boolean(item.disabled),
        // A short text in a tooltip on the tab; for a disabled one, why it is
        // off (R184 T9).
        hint: item.hint ? String(item.hint) : '',
        icon: item.icon || '',
        iconStart: item.iconStart ?? (item.iconLeft || item.icon || ''),
        iconEnd: item.iconEnd ?? (item.iconRight || ''),
        iconLeft: item.iconStart ?? (item.iconLeft || item.icon || ''),
        iconRight: item.iconEnd ?? (item.iconRight || ''),
        component: item.component || null,
        panel: panels[index] || null,
        index,
        slotName: item.slotName || `panel-${index}`,
        tabSlotName: item.tabSlotName || `tab-${index}`,
        selected: index === activeIndex,
      };
    });
  }

  get activeIndex() {
    // `selected` names the entry by its id (§7.2.3 values.selected).
    const selectedId = this.getAttribute('selected');
    if (selectedId) {
      const items = this.dataTabs.length ? this.dataTabs : this.items;
      const at = items.findIndex((item, index) => String(item?.id ?? item?.key ?? index) === selectedId);
      if (at >= 0) return at;
    }
    const rawValue =
      this.getAttribute('active-index') ||
      this.getAttribute('active') ||
      this.getAttribute('data-active-index') ||
      0;

    return normalizeIndex(rawValue, Math.max(this.tabCount, 1));
  }

  set activeIndex(value) {
    this.setAttribute('active-index', String(toNumber(value, 0)));
  }

  // The selected entry's id (§4 values): writing it selects that tab and is
  // not reported (§8).
  get selected() {
    return this.computedItems[this.activeIndex]?.key ?? '';
  }

  set selected(value) {
    if (value === null || value === undefined || value === '') this.removeAttribute('selected');
    else this.setAttribute('selected', String(value));
  }

  // The width the vertical look folds on (C181 (2)): the box that holds the
  // tabs and their content (VP-26, C96 (5), C289 (5)); before the first
  // drawing, the parent's content box. Layout widths (1.4.7): a screen box
  // inside scale() or rotate() is not the width the md step is compared with.
  placeWidth() {
    const place = this.placeBox();
    if (place) return contentWidth(place);
    const parent = this.parentElement;
    if (!parent) return 0;
    return contentWidth(parent);
  }

  // With the panels inside, the tabs' own block holds the tabs and the
  // content (sf-tabs itself is display: contents). A tab list alone -- the
  // host draws the content beside it, as sf-view-properties' section column
  // does -- stands in a column of its own, always below the step: its own
  // block folded the column into the line with «Ещё (n)» even full screen at
  // 1440 (VP-26). Its place is then the first box around it wider than that
  // column: the wrapper of the column and the content. A column's own
  // wrappers (as wide as it) are passed over; with none wider, its own block.
  placeBox() {
    const root = this.querySelector(':scope > .sf-tabs');
    if (!root) return null;
    if (this.holdsContent()) return root;
    const own = layoutWidth(root);
    const top = this.ownerDocument?.documentElement;
    for (let box = this.parentElement; box && box !== top; box = box.parentElement) {
      if (contentWidth(box) > own + 0.5) return box;
    }
    return root;
  }

  // The content stands inside the tabs: a panel given (a page panel, a slot,
  // a part or a text) or one the page filled.
  holdsContent() {
    return this.computedItems.some((item) => this.pagePanelFor(item, item.index)
      || this.hasSlotContent?.(item.slotName)
      || item.panel?.component
      || typeof item.panel?.text !== 'undefined')
      || this.drawnPanels().some(panelHasContent);
  }

  readNarrow() {
    if (this.getAttribute('type') !== 'vertical') return false;
    const width = this.placeWidth();
    if (width > 0) {
      const rem = Number.parseFloat(globalThis.getComputedStyle?.(document.documentElement).fontSize) || 16;
      return width < Number.parseFloat(BREAKPOINTS.md) * rem;
    }
    return this._narrowMedia?.matches === true;
  }

  followPlace() {
    this.watchPlace();
    const narrow = this.readNarrow();
    if (narrow === this._narrow) return;
    this._narrow = narrow;
    this.requestComponentUpdate('narrow');
  }

  // Only vertical tabs fold, so only they watch their place.
  watchPlace() {
    if (!this._placeObserver) return;
    // The tabs' own block and the box they fold by (placeBox): a column that
    // changes width can change which box that is.
    const vertical = this.getAttribute('type') === 'vertical';
    const root = vertical ? this.querySelector(':scope > .sf-tabs') : null;
    const place = vertical ? (this.placeBox() || this.parentElement) : null;
    if (place === this._watchedPlace && root === this._watchedRoot) return;
    this._placeObserver.disconnect();
    this._watchedPlace = place;
    this._watchedRoot = root;
    if (place) this._placeObserver.observe(place);
    if (root && root !== place) this._placeObserver.observe(root);
  }

  // The look drawn (C96 item 1): line unless pills or vertical; vertical on a
  // narrow place is the line with «Ещё» (item 5) unless fold="never" (VR11-1;
  // an unknown value is auto). The place is still watched and read under
  // never, so fold back to auto folds a list on a narrow place at once. type="full" is the line with fit
  // always; no type and the scheme fills draw the line.
  get look() {
    const type = this.getAttribute('type');
    if (type === 'pills') return 'pills';
    if (type === 'vertical') return this._narrow && this.getAttribute('fold') !== 'never' ? 'underline' : 'vertical';
    return 'underline';
  }

  get fit() {
    const value = this.getAttribute('fit');
    if (FITS.includes(value)) return value;
    return this.getAttribute('type') === 'full' ? 'always' : 'auto';
  }

  // The retired looks, each noted once per element (SF.deprecations).
  noteRetiredLooks() {
    const type = this.getAttribute('type');
    const scheme = this.getAttribute('scheme');
    const notes = [];
    if (type === 'full') notes.push({ attribute: 'type', from: 'full', to: 'underline' });
    if (scheme === 'outline' || scheme === 'link') notes.push({ attribute: 'scheme', from: scheme, to: null });
    this._retiredNoted ??= new Set();
    for (const note of notes) {
      const key = `${note.attribute}=${note.from}`;
      if (this._retiredNoted.has(key)) continue;
      this._retiredNoted.add(key);
      noteDeprecated({ component: 'sf-tabs', tag: 'sf-tabs', kind: 'value', ...note, ...RETIRED });
    }
  }

  // fit: the tabs share the row equally (C96 item 7); auto on a narrow place,
  // the row's own width below the h1 step (C181 (2)), as the sheet shares a
  // printed row.
  fitsEqually(count) {
    const fit = this.fit;
    if (fit === 'never' || this.look === 'vertical') return false;
    return fit === 'always' ? count > 1 : this.narrowPlace() && count >= 2 && count <= 4;
  }

  get overflow() {
    const value = this.getAttribute('overflow');
    return OVERFLOWS.includes(value) ? value : 'more';
  }

  get configurable() {
    return this.getBooleanAttr('configurable', false);
  }

  get lazy() {
    return this.getBooleanAttr('lazy', false);
  }

  get hash() {
    return this.getBooleanAttr('hash', false);
  }

  get sticky() {
    return this.getBooleanAttr('sticky', false);
  }

  // ─── the address (hash) ────────────────────────────────────────────────────
  // The tab the address names: #<id> of an item, or #<id> of an element
  // inside one of the panels (a link to a section of a closed tab opens it).
  addressedIndex() {
    const raw = globalThis.location?.hash?.slice(1);
    if (!raw) return null;
    let id = raw;
    try { id = decodeURIComponent(raw); } catch { /* the hash as written */ }
    const items = this.computedItems;
    const at = items.findIndex((item) => item.key === id);
    if (at >= 0) return at;
    const target = globalThis.document?.getElementById?.(id);
    const panel = target?.closest?.('[data-sf-tab-panel]');
    if (panel && panel.closest('sf-tabs') === this) return Number(panel.dataset.sfTabPanel);
    return null;
  }

  // On the first drawing the address selects without a change (as the
  // selected attribute does); Back, Forward and a #link are the person's.
  readAddress({ person }) {
    if (!this.hash || this.links) return;
    const index = this.addressedIndex();
    if (index === null || index === this.activeIndex) return;
    this.selectTab(index, { person, fromAddress: true });
  }

  // A tab the person chose is a new entry of the history, so Back returns
  // to the previous tab; the path and the query stay.
  writeAddress(item) {
    if (!this.hash || this.links || !globalThis.history?.pushState || !globalThis.location) return;
    const next = `#${encodeURIComponent(item.key)}`;
    if (globalThis.location.hash === next) return;
    globalThis.history.pushState(globalThis.history.state, '', `${globalThis.location.pathname}${globalThis.location.search}${next}`);
  }

  // ─── the panels: drawn when opened (lazy), a tab stop when nothing in them is
  // A panel is drawn unless lazy and never opened; the open one is drawn.
  panelDrawn(item) {
    return !this.lazy || item.selected || this._openedPanels.has(item.key);
  }

  // A panel is a tab stop of its own only when nothing in it takes the focus
  // (APG tabs; R184 T8: every panel was, even one that starts with a field).
  // An empty panel is no stop either: tabs that drive the host's content
  // elsewhere (sf-view-properties' vertical tabs) drew a stop with nothing to
  // read. A panel the host fills later becomes one then (watched below).
  // A page's panel written with a tabindex keeps it.
  syncPanelFocus() {
    const links = this.links;
    const panels = this.drawnPanels();
    // A panel row drawn hidden because no panel had content (the template's
    // data-sf-panels-empty) shows while a drawn panel holds something the
    // host wrote into it, and hides again when it is empty.
    const row = this.querySelector?.(':scope > .sf-tabs > .sf-tabs-main-container[data-sf-panels-empty]');
    if (row && !links) row.hidden = !panels.some(panelHasContent);
    for (const panel of panels) {
      if (this._authoredPanelFocus.has(panel)) continue;
      if (links || !panelHasContent(panel) || panel.querySelector(FOCUSABLE)) panel.removeAttribute('tabindex');
      else panel.setAttribute('tabindex', '0');
    }
    this.watchPanelContent(panels);
  }

  // The words or parts a host writes into a drawn panel after the drawing
  // decide its stop again.
  watchPanelContent(panels) {
    if (typeof MutationObserver !== 'function') return;
    this._panelContentObserver ||= new MutationObserver(() => this.schedulePanelFocus());
    this._panelContentWatched ||= new WeakSet();
    for (const panel of panels) {
      if (this._panelContentWatched.has(panel)) continue;
      this._panelContentWatched.add(panel);
      this._panelContentObserver.observe(panel, { childList: true, subtree: true, characterData: true });
    }
  }

  schedulePanelFocus() {
    if (this._panelFocusQueued) return;
    this._panelFocusQueued = true;
    queueMicrotask(() => {
      this._panelFocusQueued = false;
      this.syncPanelFocus();
    });
  }

  // callback() once the panel of this item is drawn: now, or after the
  // drawing that draws a lazy panel opened for the first time.
  whenPanelDrawn(item, callback) {
    if (this.panelDrawn({ ...item, selected: false })) {
      callback();
      return;
    }
    const drawn = (event) => {
      if (event.target !== this) return;
      this.removeEventListener('sf-after-render', drawn);
      callback();
    };
    this.addEventListener('sf-after-render', drawn);
  }

  // ─── the person's arrangement ─────────────────────────────────────────────
  // {order: [keys], hidden: [keys]}, kept by the host. A key the items no
  // longer have is ignored; an item the order does not name follows, visible,
  // in its declared place; a pinned tab is never hidden.
  get settings() {
    return { order: [...this._settings.order], hidden: [...this._settings.hidden] };
  }

  set settings(value) {
    this.setSettings(value);
  }

  setSettings(settings = {}) {
    const order = Array.isArray(settings?.order) ? settings.order.map(String) : [];
    const hidden = Array.isArray(settings?.hidden) ? settings.hidden.map(String) : [];
    this._settings = { order, hidden };
    this.requestComponentUpdate('settings');
    this.renderSettingsList();
    return this;
  }

  // The tabs as the person arranged them: in their order, without the hidden
  // ones -- except the active one, which is shown in place while it is active,
  // so a panel never stands without its tab.
  //
  // A tab that carries `devices` (study S-A, Touch screens rule 4) is shown
  // only in the layouts it names -- the layout of the tabs' place, core's
  // word (phone below 600 px) -- and, like a hidden one, stays in place while
  // it is the active tab.
  get displayItems() {
    const hidden = new Set(this._settings.hidden);
    const layout = this.deviceLayout;
    return this.arrangedItems.filter((item) => item.selected
      || ((item.pinned || !hidden.has(item.key)) && inLayout(item, layout)));
  }

  // The layout the tabs are shown for, 'phone' or 'desktop' (core
  // SF.device.layoutOf), followed while connected.
  get deviceLayout() {
    return this._deviceLayout || 'desktop';
  }

  // The arrangement as the settings list shows it: every tab, in order.
  // Pinned tabs stay first, in their declared order, whatever the stored
  // order says: the person arranges the others after them (docs trial 5: a
  // pinned tab could be dragged and overtaken).
  get arrangedItems() {
    const items = this.computedItems;
    const byKey = new Map(items.map((item) => [item.key, item]));
    const ordered = items.filter((item) => item.pinned);
    for (const key of this._settings.order) {
      const item = byKey.get(key);
      if (item && !ordered.includes(item)) ordered.push(item);
    }
    for (const item of items) if (!ordered.includes(item)) ordered.push(item);
    return ordered;
  }

  changeSettings(next, reason) {
    // A pinned tab is never hidden, so it is not said to be.
    const pinned = new Set(this.computedItems.filter((item) => item.pinned).map((item) => item.key));
    this._settings = { order: next.order.map(String), hidden: next.hidden.map(String).filter((key) => !pinned.has(key)) };
    this.requestComponentUpdate('settings');
    this.renderSettingsList();
    this.sfEmit('settings-change', { ...this.settings, reason });
  }

  resetSettings() {
    this._settings = { order: [], hidden: [] };
    this.requestComponentUpdate('settings-reset');
    this.renderSettingsList();
    this.sfEmit('settings-reset', {});
  }

  // ─── «Ещё» ────────────────────────────────────────────────────────────────
  scheduleOverflow() {
    if (this._overflowFrame) return;
    this._overflowFrame = requestAnimationFrame(() => {
      this._overflowFrame = 0;
      this.layoutOverflow();
    });
  }

  // Now, in place of the frame asked for: from the resize observer, whose
  // callback runs before the paint.
  layoutOverflowNow() {
    if (this._overflowFrame) {
      cancelAnimationFrame(this._overflowFrame);
      this._overflowFrame = 0;
    }
    this.layoutOverflow();
  }

  layoutOverflow() {
    this.layoutRow();
    this.syncRowTips();
    this.followSelection();
    this.markRowEdges();
    // The sheet shares a narrow row of two to four tabs by itself, so the
    // printed first frame is the laid row (C96 item 7 by C181 (2)); a narrow
    // row whose tabs keep their own widths says so with data-sf-tabs-own.
    const container = this.tabList?.parentElement;
    if (!container) return;
    if (container.hasAttribute('data-sf-tabs-fit') || !this.narrowPlace()) container.removeAttribute('data-sf-tabs-own');
    else container.setAttribute('data-sf-tabs-own', '');
  }

  // The row is narrow when the sheet says so: below the h1 step of the row's
  // own width (component.tabs, @container sf-tabs-row), not the screen's.
  narrowPlace() {
    const list = this.tabList;
    return Boolean(list) && getComputedStyle(list).getPropertyValue('--sf-tabs--narrow').trim() === '1';
  }

  layoutRow() {
    const list = this.tabList;
    const more = this.querySelector(':scope > .sf-tabs > .sf-tabs-top-container > .sf-tabs-more');
    if (!list) return;
    const hosts = Array.from(list.children).filter((element) => Number.isInteger(tabIndexOf(element)));
    for (const host of hosts) {
      host.classList.remove('sf-tabs-overflowed', 'sf-tabs-squeezed', 'sf-tabs-icon-only', 'sf-tabs-cut-pending');
      // The floor stands on the label box itself: sf-button hands its host's
      // style to its button, so a floor left on the host outlived the layout.
      tabBox(host)?.querySelector(':scope > .sf-button-text-container')?.style.removeProperty('--sf-tabs--squeezed-min');
    }
    this._overflowed = [];
    const container = list.parentElement;
    container?.removeAttribute('data-sf-tabs-more-compact');
    // The tabs are measured at their own widths; fit shares the row after.
    container?.removeAttribute('data-sf-tabs-fit');
    container?.setAttribute('data-sf-tabs-own', '');
    const showMore = (shown) => {
      if (shown) container?.setAttribute('data-sf-tabs-more', '');
      else container?.removeAttribute('data-sf-tabs-more');
    };
    if (this.overflow !== 'more' || this.look === 'vertical') {
      showMore(false);
      this._expectedTabSizes = null;
      return;
    }
    // Layout widths (1.4.7): the room, the text of «Ещё (n)» measured in canvas
    // and the ResizeObserver sizes are layout pixels, so the tabs are too; a
    // screen box inside scale() or rotate() mixed the two (docs hero study
    // 2026-11-19, section 9).
    const width = (host) => layoutWidth(tabBox(host));
    const widths = hosts.map(width);
    // A tab's own width, the label it cuts included (1.5.0, group build 16
    // G12, view record study VRS-2): a tab is at most as wide as the row
    // (max-inline-size 100 %), so a row narrower than the current tab measured
    // it at the row's width -- it "fitted", stayed unshortened, and its label
    // was cut hard («Зака»). With the cut added back it does not fit: it is
    // the shortened one, with an ellipsis, or the row takes others instead.
    const cut = (host) => {
      const text = tabBox(host)?.querySelector(':scope > .sf-button-text-container');
      return text ? Math.max(0, text.scrollWidth - text.clientWidth) : 0;
    };
    const own = widths.map((value, at) => value + cut(hosts[at]));
    const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    // The row's arithmetic is the shared row engine (core/js/overflow-row.js,
    // taken out of these tabs for sf-contents' bar): the tabs in their order
    // up to the first that does not fit, each whole in the row or in «Ещё»
    // (owner decision C54); the room is the row's content box in fractional
    // pixels (rowRoom: clientWidth is a whole pixel, C54 return), before any
    // transform (layoutRowRoom).
    const room = () => layoutRowRoom(list);
    showMore(false);
    this.syncMoreErrors(more, 0);
    let kept = fitInOrder(own, gap, room());
    // A shared row gives the first and the last tab back the padding of their
    // outer edges, which a row of their own widths leaves off (owner decision
    // C99, TS-5 and TS-7): the tabs share the row only when they fit with it.
    const edgesBack = () => {
      const first = tabBox(hosts[0]);
      const last = tabBox(hosts[hosts.length - 1]);
      if (!first || !last || first === last) return 0;
      const start = getComputedStyle(first);
      const end = getComputedStyle(last);
      const back = (style, outer, inner) => Math.max(0, (parseFloat(style[inner]) || 0) - (parseFloat(style[outer]) || 0));
      return back(start, 'paddingInlineStart', 'paddingInlineEnd') + back(end, 'paddingInlineEnd', 'paddingInlineStart');
    };
    if (!kept && this.fitsEqually(hosts.length) && !fitInOrder(own, gap, room() - edgesBack())) {
      // Every tab fits: they share the row, each at least its own width. The
      // shared widths are what the observer will report, not a change.
      container?.setAttribute('data-sf-tabs-fit', '');
      this.expectTabSizes(hosts, hosts.map(width), null);
    } else if (!kept) this.expectTabSizes(hosts, widths, null);
    if (kept) {
      showMore(true);
      const items = this.computedItems;
      // The pinned tabs and the current one always stay in the row (docs
      // trial 5; the C54 return D1: a pinned tab gives way to the current one,
      // the last pinned first).
      const must = hosts.map((host, at) => at).filter((at) => {
        const index = tabIndexOf(hosts[at]);
        return index === this.activeIndex || items[index]?.pinned === true;
      });
      const current = hosts.findIndex((host) => tabIndexOf(host) === this.activeIndex);
      // «Ещё (n)» draws its new count a task later, and the digits are not of
      // one width (C54 return D2): the room is taken with the width the
      // trigger will have with the count it gets, measured in its text face.
      const label = (count) => `${this.text('more')} (${count})`;
      const textBox = more?.querySelector(':scope > button .sf-button-text-container');
      const place = () => {
        const laid = fitBesideMore({widths: own, gap, room: room(), must, current, extra: triggerExtra(textBox, label)});
        this._overflowed = hosts.filter((_, at) => !laid.kept.includes(at)).map((host) => tabIndexOf(host));
        return laid;
      };
      let laid = place();
      // The errors of the tabs «Ещё» holds are summed on it (owner decision
      // C96 item 6): a badge after its label widens the trigger, so the row
      // is laid out once more with it drawn, in the same task -- the observer
      // sees one layout, not an echo. Less room only moves more tabs into
      // «Ещё», so the sum stays above 0 and a third pass is not needed.
      if (this.syncMoreErrors(more, this.errorsOf(this._overflowed))) {
        laid = place();
        this.syncMoreErrors(more, this.errorsOf(this._overflowed));
      }
      kept = laid.kept;
      // The current tab alone is wider than the row: it alone may be
      // shortened, with an ellipsis; every other tab is whole or in «Ещё».
      hosts.forEach((host, at) => {
        // A class, not a data attribute: sf-button moves its data attributes
        // to the button inside it, and only class and style stay on the host.
        if (!kept.includes(at)) host.classList.add('sf-tabs-overflowed');
      });
      // Measured once the tabs «Ещё» holds have left the row (GB16-5): with
      // them still in it, the label's room read the room of four tabs, and
      // the current one went to its icon with its whole name fitting.
      if (laid.squeezed >= 0) {
        hosts[laid.squeezed].classList.add('sf-tabs-squeezed');
        const extraFor = triggerExtra(textBox, label);
        this.squeezeCurrent(hosts[laid.squeezed], list, more, extraFor ? extraFor(this._overflowed.length) : 0);
      }
      this.expectTabSizes(hosts, widths, kept);
      if (more) {
        const text = label(this._overflowed.length);
        const errors = this.errorsOf(this._overflowed);
        more.setAttribute('text', text);
        // The badge is aria-hidden: the name says the errors, as a tab does
        // («Ещё (3), 2 ошибки»).
        more.setAttribute('aria-label', errors ? `${text}, ${this.errorWords(errors)}` : text);
      }
    }
  }

  // The current tab alone beside «Ещё» and wider than the row gives way by
  // the tightest-row rule (squeezeStep, group build 16 returns GB16-1 and
  // GB16-2): at least two letters before the ellipsis, else its icon alone,
  // else «Ещё» draws its glyph alone too; a tab of words keeps two letters.
  // Measured in this task, before the trigger draws its new count: extra is
  // how much wider the trigger will be.
  squeezeCurrent(host, list, more, extra = 0) {
    const box = tabBox(host);
    const text = box?.querySelector(':scope > .sf-button-text-container');
    if (!box || !text) return;
    const name = Array.from(((text.querySelector('.sf-tabs-name') ?? text).textContent || '').trim());
    const widthOfText = textWidth(text);
    if (!widthOfText || !name.length) return;
    const twoLetters = widthOfText(name.length > 2 ? `${name.slice(0, 2).join('')}\u2026` : name.join(''));
    // The label's own width as laid out now (its content box).
    const labelWidth = () => {
      const style = getComputedStyle(text);
      const inner = parseFloat(style.width) || 0;
      const sides = ['paddingInlineStart', 'paddingInlineEnd', 'borderInlineStartWidth', 'borderInlineEndWidth']
        .reduce((sum, edge) => sum + (parseFloat(style[edge]) || 0), 0);
      return style.boxSizing === 'border-box' ? inner - sides : inner;
    };
    const textRoom = labelWidth() - extra;
    const tabRoom = layoutRowRoom(list) - extra;
    let iconOnly = null;
    if (box.querySelector(':scope > sf-icon, :scope > .sf-icon')) {
      host.classList.replace('sf-tabs-squeezed', 'sf-tabs-icon-only');
      iconOnly = layoutWidth(box);
      host.classList.replace('sf-tabs-icon-only', 'sf-tabs-squeezed');
    }
    const container = list.parentElement;
    const trigger = more?.querySelector(':scope > button');
    let moreGain = 0;
    let compactTextRoom = null;
    if (container && trigger) {
      const full = layoutWidth(trigger) + extra;
      container.setAttribute('data-sf-tabs-more-compact', '');
      moreGain = full - layoutWidth(trigger);
      // The label beside the glyph-alone trigger, as it will stand (GB16-5):
      // the room the trigger gives back is decided on, not left empty.
      compactTextRoom = labelWidth();
      container.removeAttribute('data-sf-tabs-more-compact');
    }
    const step = squeezeStep({tabRoom, textRoom, twoLetters, iconOnly, moreGain, compactTextRoom});
    if (step.icon) host.classList.replace('sf-tabs-squeezed', 'sf-tabs-icon-only');
    else text.style.setProperty('--sf-tabs--squeezed-min', `${twoLetters}px`);
    if (step.compact) container?.setAttribute('data-sf-tabs-more-compact', '');
  }

  // The names the tightest row hides (group build 16 return GB16-6): the
  // trigger drawn as its glyph alone and the current tab drawn as its icon
  // alone keep their words out of sight, as their accessible names; a mouse
  // and a keyboard get them as the Framework's tooltip (component.tooltip,
  // C59, C160 (1)), not a browser title -- the surface is a .sf-tooltip in
  // the row's container that the button names by data-tooltip, and the
  // tooltip controller, asked for here only when a name is hidden, links it
  // and shows it on hover, keyboard focus and a long press. A name the row
  // draws again loses its tooltip. The controller does not describe the
  // button with a tooltip that repeats its name.
  syncRowTips() {
    const container = this.tabList?.parentElement;
    const wanted = new Map();
    if (container) {
      const trigger = container.hasAttribute('data-sf-tabs-more-compact')
        ? container.querySelector(':scope > .sf-tabs-more > button') : null;
      const words = trigger ? String(trigger.closest('.sf-tabs-more')?.getAttribute('aria-label') || trigger.getAttribute('aria-label') || '').trim() : '';
      if (trigger && words) wanted.set('more', {button: trigger, words});
      const host = Array.from(this.tabList.children).find((element) => element.classList.contains('sf-tabs-icon-only'));
      const button = host && !isTag(host, 'sf-button-icon') ? tabBox(host) : null;
      const label = button ? String(this.computedItems[tabIndexOf(host)]?.label ?? '').trim() : '';
      if (button && label) wanted.set('tab', {button, words: label});
    }
    this._rowTips ??= new Map();
    for (const [part, tip] of this._rowTips) {
      const next = wanted.get(part);
      // A surface still standing in the row is kept, even when the button
      // that names it was drawn anew: a surface put in again is a new node
      // the Loader scans, and that scan woke every row again (step-0 probe).
      if (next && tip.surface.isConnected && tip.surface.parentElement === container) {
        if (next.button !== tip.button && tip.button.getAttribute('data-tooltip') === tip.surface.id) tip.button.removeAttribute('data-tooltip');
        tip.button = next.button;
        continue;
      }
      if (tip.button.getAttribute('data-tooltip') === tip.surface.id) tip.button.removeAttribute('data-tooltip');
      tip.surface.remove();
      this._rowTips.delete(part);
    }
    if (!wanted.size) return;
    // Asked for once a page: the Loader's ensurePlugin rescans the page until
    // the plugin is there, and a row laid out on every rescan asked again --
    // a 248-row page laid every row out for ever (step-0 probe). A Loader not
    // ready yet (false) is asked again by the next layout.
    if (!rowTipsAsked) rowTipsAsked = globalThis.SF?.Loader?.ensurePlugin?.('tooltip') === true;
    for (const [part, next] of wanted) {
      // A tooltip the page linked itself stays its own.
      const linked = next.button.getAttribute('data-tooltip');
      let tip = this._rowTips.get(part);
      if (linked && linked !== tip?.surface.id) continue;
      if (!tip) {
        const surface = document.createElement('span');
        surface.className = 'sf-tooltip sf-tooltip--dark sf-tooltip--size-1/3 sf-tabs-tooltip';
        surface.id = `${this.tabsId}--${part}-tooltip`;
        surface.hidden = true;
        const content = document.createElement('span');
        content.className = 'sf-tooltip-content';
        const text = document.createElement('span');
        text.className = 'sf-tooltip-text';
        content.append(text);
        surface.append(content);
        container.append(surface);
        tip = {button: next.button, surface};
        this._rowTips.set(part, tip);
      }
      const text = tip.surface.querySelector('.sf-tooltip-text');
      if (text && text.textContent !== next.words) text.textContent = next.words;
      if (next.button.getAttribute('data-tooltip') !== tip.surface.id) next.button.setAttribute('data-tooltip', tip.surface.id);
    }
  }

  // The errors of some tabs, by index: what «Ещё» sums.
  errorsOf(indices = []) {
    const items = this.computedItems;
    return indices.reduce((sum, index) => sum + (items[index]?.errors || 0), 0);
  }

  // The errors badge after the «Ещё» label (C96 item 6): the class form of
  // sf-badge line="text" (component.badges, C95 point 6), so it is drawn and
  // measured at once. Written into the trigger's button, after its text box,
  // outside the button's own drawn parts. Says whether its width changed.
  syncMoreErrors(more, errors) {
    const button = more?.querySelector(':scope > button');
    if (!button) return false;
    let badge = button.querySelector(':scope > .sf-tabs-more-errors');
    const before = badge ? badge.getBoundingClientRect().width : 0;
    if (!errors) {
      badge?.remove();
      return before > 0;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.setAttribute('aria-hidden', 'true');
      badge.append(document.createElement('span'));
      badge.firstChild.className = 'sf-badge-text-container flex items-center';
      badge.firstChild.append(document.createElement('span'));
      badge.firstChild.firstChild.className = 'sf-badge-text';
      const text = button.querySelector(':scope > .sf-button-text-container');
      if (text) text.after(badge);
      else button.append(badge);
    }
    badge.className = `${errorBadgeClasses(errors)} sf-tabs-more-errors`;
    badge.querySelector('.sf-badge-text').textContent = String(errors);
    return badge.getBoundingClientRect().width !== before;
  }

  async openMore(anchor) {
    const items = this.computedItems;
    const entries = (this._overflowed ?? []).map((index) => items[index]).filter(Boolean).map((item) => ({
      id: String(item.index), text: item.label, icon: item.icon || undefined, disabled: item.disabled,
      value: item.count === null || item.count === undefined ? undefined : String(item.count),
    }));
    if (!entries.length) return;
    // The page's one menu (core SF.menu.open, owner decision C184 (4)); a
    // second press on «Ещё» closes it.
    const choice = await menuOpen({anchor, entries, label: this.text('more'), size: this.menuSize()});
    if (choice?.id != null && this.isConnected) this.activate(Number(choice.id), null, { person: true });
  }

  // ─── a scrolling row (overflow="scroll") ─────────────────────────────────
  // The row is the tabs' own scroll box: a selection made anywhere -- a press,
  // a key, «Ещё», the page -- brings the selected tab whole into the row's
  // view, so a tab half under the row's edge is not left there after a press
  // (r22 record sections, owner R47 / R48). Only the row scrolls, never the
  // page around it. The row's scroll-padding is kept clear (the edge fade's
  // width when the fade is on).
  scrollRow() {
    if (this.overflow !== 'scroll' || this.look === 'vertical') return null;
    const list = this.tabList;
    return list && list.getAttribute('aria-orientation') !== 'vertical' ? list : null;
  }

  keepSelectedInView({ instant = false } = {}) {
    const list = this.scrollRow();
    if (!list) return;
    const target = this.tabTargets[this.activeIndex];
    if (!target || !target.getClientRects().length) return;
    // The selection this row has answered: followSelection asks once for each.
    this._keptRow = list;
    this._keptKey = this.selected;
    this.keepTabInView(list, target, { instant });
  }

  // One tab brought whole into the row's view: the selected one, or the one
  // the arrows moved the focus to (manual activation). The row is moved to an
  // absolute place, worked out from where it stands now, so a press made while
  // the previous movement is still in flight lands where it should (1.7.3: a
  // relative scrollBy over a movement in flight, and the browser's own
  // focus scroll that cancelled it, left the selected tab cut at the edge,
  // GB28 acceptance N1.1). While a smooth movement runs, the tab is measured
  // where the row is going, not where it stands: two presses in one frame
  // (End then Home) found the tab in view before the first movement had
  // started and left the row to finish it, the selected tab out of view
  // (1.7.3 round 2, desk return R1).
  keepTabInView(list, target, { instant = false } = {}) {
    if (list.scrollWidth <= list.clientWidth + 1) {
      this.stopRow();
      return;
    }
    const style = getComputedStyle(list);
    const rtl = style.direction === 'rtl';
    const padStart = parseFloat(style.scrollPaddingInlineStart) || 0;
    const padEnd = parseFloat(style.scrollPaddingInlineEnd) || 0;
    const row = list.getBoundingClientRect();
    const now = target.getBoundingClientRect();
    // Where the row is going: the place its running movement was sent to;
    // the tab stands that much further along there.
    const goal = this.rowGoal(list);
    const from = goal ?? list.scrollLeft;
    const shift = from - list.scrollLeft;
    const box = {left: now.left - shift, right: now.right - shift, width: now.width};
    const left = row.left + (rtl ? padEnd : padStart);
    const right = row.right - (rtl ? padStart : padEnd);
    let delta = 0;
    // A tab wider than the room stands at the row's start.
    if (box.width > right - left) delta = rtl ? box.right - right : box.left - left;
    else if (box.left < left) delta = box.left - left;
    else if (box.right > right) delta = box.right - right;
    if (Math.abs(delta) < 0.5) return;
    const room = list.scrollWidth - list.clientWidth;
    // ltr scrolls 0..room, rtl -room..0.
    const place = Math.min(rtl ? 0 : room, Math.max(rtl ? -room : 0, from + delta));
    const still = instant || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    this.slideRow(list, place, still ? 0 : this.rowDuration(list, '--sf-duration-slow', 500));
  }

  // The row's own movement (1.7.4 round 2): sf-tabs moves the row itself, a
  // frame at a time, with the motion system's clock (--sf-duration-slow, a
  // wheel step --sf-duration-fast) and curve (--sf-ease-move, ease-in-out
  // cubic). The browser's smooth scroll is not used: an engine runs it where
  // the page cannot stop it cleanly (Chrome's compositor drew the stopped
  // slide on for a frame or more after a press -- at 390 the row jumped
  // +1415 px and back under the pressed tab, desk return of 1.7.4; Firefox
  // ran on when sent to the place the row held), and each engine wanted its
  // own repair.
  // A movement of sf-tabs stops with the next frame it does not write: the
  // row stands where the person saw it. A new movement starts from where the
  // row stands; a zero duration places the row at once.
  slideRow(list, place, duration) {
    this.stopRow();
    const from = list.scrollLeft;
    if (!(duration > 0) || Math.abs(place - from) <= 1) {
      if (place !== from) list.scrollTo({left: place, behavior: 'instant'});
      return;
    }
    const goal = {list, left: place, frame: 0};
    this._rowGoal = goal;
    this.watchRowTake(list);
    let start = null;
    const step = (time) => {
      if (this._rowGoal !== goal) return;
      if (!list.isConnected) {
        this.stopRow();
        return;
      }
      start ??= time;
      const t = Math.min(1, (time - start) / duration);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - ((2 - 2 * t) ** 3) / 2;
      // instant, not auto: auto follows the row's scroll-behavior.
      list.scrollTo({left: t < 1 ? from + (place - from) * eased : place, behavior: 'instant'});
      if (t < 1) goal.frame = requestAnimationFrame(step);
      else this.stopRow();
    };
    goal.frame = requestAnimationFrame(step);
  }

  // The running movement stops where the row stands: no frame of it is
  // written after this.
  stopRow() {
    const goal = this._rowGoal;
    this._rowGoal = null;
    if (goal?.frame) cancelAnimationFrame(goal.frame);
    this.watchRowTake(null);
  }

  // A motion clock in milliseconds from the theme (0.5S, 300ms).
  rowDuration(list, name, fallback) {
    const value = getComputedStyle(list).getPropertyValue(name).trim();
    const number = parseFloat(value);
    if (!Number.isFinite(number)) return fallback;
    return /ms$/iu.test(value) ? number : number * 1000;
  }

  // A person takes the row while its own movement runs -- a press on a tab, a
  // touch: the movement stops where the row stands, so the pressed tab stays
  // under the pointer and a finger moves the row from there (1.7.4, desk
  // remark M1 on 1.7.3). A sideways wheel stops it in the row's wheel
  // handler (rowWheel), which moves the row by it.
  takeRow() {
    if (this._rowGoal) this.stopRow();
  }

  watchRowTake(list) {
    if (this._takeWatched === list) return;
    for (const type of ['touchstart', 'pointerdown']) this._takeWatched?.removeEventListener(type, this._onRowTaken);
    this._takeWatched = list;
    if (!list) return;
    this._onRowTaken ??= () => this.takeRow();
    for (const type of ['touchstart', 'pointerdown']) list.addEventListener(type, this._onRowTaken, {passive: true});
  }

  // The wheel over a scrolling row (1.7.4 round 2). A wheel with a sideways
  // part (deltaX, or Shift with a vertical wheel, as the browsers read it)
  // over a row at rest is the browser's. During the row's own movement it
  // stops the movement and sf-tabs moves the row by it from where it stands
  // (WebKit let a wheel given while the row was being written drop: the row
  // stayed where it stopped, 5 of 12 views). A wheel that only turns up and down (a
  // mouse with one wheel) moves the row along, down to the row's end and up
  // to its start, only when the page would not scroll anyway: no box around
  // the row, the page included, can scroll that way (the page is at its end,
  // or does not scroll), and the row can still move that way. Otherwise the
  // page scrolls as always and the row stays (GB29 desk follow-up: a
  // vertical-wheel-only mouse could not move the row). Ctrl with the wheel
  // is the browser's zoom and is left alone. A step of a fine wheel (a
  // touchpad, under 40 px) moves the row at once, a notch slides over
  // --sf-duration-fast.
  rowWheel(event) {
    const list = event.currentTarget;
    if (!list || event.ctrlKey || event.defaultPrevented) return;
    if (event.deltaX || event.shiftKey) {
      if (!this._rowGoal) return;
      this.stopRow();
      const room = list.scrollWidth - list.clientWidth;
      const rtl = getComputedStyle(list).direction === 'rtl';
      const amount = this.wheelPixels(event.deltaX || event.deltaY, event.deltaMode, list);
      list.scrollTo({left: Math.min(rtl ? 0 : room, Math.max(rtl ? -room : 0, list.scrollLeft + amount)), behavior: 'instant'});
      event.preventDefault();
      return;
    }
    if (!event.deltaY || list.scrollWidth <= list.clientWidth + 1) return;
    const sign = Math.sign(event.deltaY);
    if (this.pageScrolls(list, sign)) return;
    const rtl = getComputedStyle(list).direction === 'rtl';
    const room = list.scrollWidth - list.clientWidth;
    const amount = this.wheelPixels(event.deltaY, event.deltaMode, list);
    const from = this.rowGoal(list) ?? list.scrollLeft;
    const place = Math.min(rtl ? 0 : room, Math.max(rtl ? -room : 0, from + (rtl ? -amount : amount)));
    // At its end that way the row has nothing to give: the wheel is left to
    // the browser (nothing moves).
    if (Math.abs(place - list.scrollLeft) <= 1) return;
    event.preventDefault();
    const fine = event.deltaMode === 0 && Math.abs(event.deltaY) < 40;
    const still = fine || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    this.slideRow(list, place, still ? 0 : this.rowDuration(list, '--sf-duration-fast', 100));
  }

  // A wheel's delta in pixels: lines and pages as the row measures them.
  wheelPixels(delta, mode, list) {
    if (mode === 1) return delta * (parseFloat(getComputedStyle(list).lineHeight) || 16);
    if (mode === 2) return delta * list.clientWidth;
    return delta;
  }

  // Would a vertical wheel over the row scroll something around it? The
  // boxes around the row are asked outwards, through shadow roots, as the
  // browser chains a wheel: one that scrolls up and down and has room that
  // way takes it; a scroll container that stops the chain
  // (overscroll-behavior) ends the walk -- on a box that does not scroll the
  // browsers ignore it; the page is asked last. Round 3 (desk B1 on round 2):
  // the body is a box of its own when the root's overflow is not visible (an
  // app shell whose body scrolls: the body's overflow is then not the
  // viewport's), and a row in a frame leaves the wheel to the page: the
  // browser chains it to the parent document, which sf-tabs may not read.
  pageScrolls(list, sign) {
    const room = (box) => (sign > 0 ? box.scrollHeight - box.clientHeight - box.scrollTop > 1 : box.scrollTop > 1);
    const fixed = (overflow) => /^(visible|clip)$/u.test(overflow);
    const root = document.documentElement;
    const page = document.scrollingElement ?? root;
    const rootOverflow = getComputedStyle(root).overflowY;
    const bodyOwn = !fixed(rootOverflow);
    for (let box = list.assignedSlot ?? list.parentElement ?? list.getRootNode()?.host; box; box = box.assignedSlot ?? box.parentElement ?? box.getRootNode()?.host) {
      if (box === root || (box === document.body && !bodyOwn) || (box === page && box !== document.body)) break;
      const style = getComputedStyle(box);
      if (/^(auto|scroll|overlay)$/u.test(style.overflowY) && box.scrollHeight > box.clientHeight + 1 && room(box)) return true;
      if (!fixed(style.overflowY) && style.overscrollBehaviorY && style.overscrollBehaviorY !== 'auto') return false;
    }
    // The viewport takes the root's overflow, or the body's when the root's
    // is visible.
    const viewport = bodyOwn ? rootOverflow : (document.body ? getComputedStyle(document.body).overflowY : 'visible');
    if (!/^(hidden|clip)$/u.test(viewport) && room(page)) return true;
    const view = list.ownerDocument?.defaultView;
    return Boolean(view && (view.frameElement || (view.parent && view.parent !== view)));
  }

  // The place the row's own movement is heading for, or null when none runs.
  rowGoal(list) {
    const goal = this._rowGoal;
    return goal && goal.list === list ? goal.left : null;
  }

  // A selection the page wrote (active-index, selected, new items with their
  // selection in the same write) is brought into view as one made by a press
  // is (1.7.1, View round 28: only selectTab asked, so a written index left
  // its tab past the row's edge). Asked after the row is laid out, when the
  // tabs have their widths, and once for each selection: a row the person
  // scrolled away from the selected tab stays where they left it. The first
  // drawing stands there at once, without a movement.
  followSelection() {
    const list = this.scrollRow();
    if (!list) {
      this._keptRow = null;
      return;
    }
    if (this._keptRow === list && this._keptKey === this.selected) return;
    this.keepSelectedInView({ instant: !this._keptRow });
  }

  // The edges past which tabs are hidden (data-sf-tabs-edge: start, end or
  // both), for the edge fade, which is off by default (.sf-tabs--edge-fade on
  // the element or its tabs; a new look waiting for the owner's, C292).
  edgeFade() {
    return this.classList.contains('sf-tabs--edge-fade')
      || Boolean(this.querySelector(':scope > .sf-tabs.sf-tabs--edge-fade'));
  }

  markRowEdges() {
    const list = this.tabList;
    if (!list) return;
    const row = this.scrollRow();
    let edge = '';
    if (row && this.edgeFade() && row.scrollWidth > row.clientWidth + 1) {
      // A row of fractional width ends on a whole pixel: in rtl Chrome stops
      // the row one pixel short of scrollWidth - clientWidth at its end (and
      // at 1, not 0, back at its start), so a pixel of rounding is not a
      // hidden tab (1.7.3, GB28 acceptance N1.3: the mark stayed «both»).
      const offset = Math.abs(row.scrollLeft);
      const start = offset > 1;
      const end = offset + row.clientWidth < row.scrollWidth - 1;
      edge = start && end ? 'both' : start ? 'start' : end ? 'end' : '';
    }
    if (edge) {
      if (list.getAttribute('data-sf-tabs-edge') !== edge) list.setAttribute('data-sf-tabs-edge', edge);
    } else if (list.hasAttribute('data-sf-tabs-edge')) list.removeAttribute('data-sf-tabs-edge');
  }

  // The scroll (edge marks) and the wheel (rowWheel) of a scrolling row. The
  // wheel listener cannot be passive: a vertical wheel the row takes is not
  // the page's.
  watchRowScroll(list) {
    if (this._scrollWatched === list) return;
    this._scrollWatched?.removeEventListener('scroll', this._onRowScroll);
    this._scrollWatched?.removeEventListener('wheel', this._onRowWheel);
    this._scrollWatched = list || null;
    if (!list) return;
    this._onRowWheel ??= (event) => this.rowWheel(event);
    list.addEventListener('wheel', this._onRowWheel, {passive: false});
    this._onRowScroll ??= () => {
      if (this._edgeFrame) return;
      this._edgeFrame = requestAnimationFrame(() => {
        this._edgeFrame = 0;
        this.markRowEdges();
      });
    };
    list.addEventListener('scroll', this._onRowScroll, {passive: true});
  }


  // The standard menu «Ещё» and the settings open (core/js/overflow-row.js).
  standardMenu(field, select) {
    return standardMenu(this, field, select);
  }


  // A tab chosen anywhere -- its own button, «Ещё» -- is activated the same
  // way; a tab that is a link goes to its address.
  activate(index, event = null, { person = true } = {}) {
    const item = this.computedItems[index];
    if (!item || item.disabled) return;
    // A link of the strip pressed by the person: the browser follows it (and
    // opens it in a new tab with a modifier); the strip only marks it current.
    if (item.href && event?.target?.closest?.('a[href]') && this.links) {
      if (!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) this.selectTab(index, { person });
      return;
    }
    if (item.href) {
      if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1)) {
        globalThis.open?.(item.href, '_blank', 'noopener');
        return;
      }
      this.selectTab(index, { person });
      if (globalThis.location && item.href !== globalThis.location.href) globalThis.location.assign(item.href);
      return;
    }
    this.selectTab(index, { person });
  }

  // ─── the settings ─────────────────────────────────────────────────────────
  async openSettings(anchor) {
    const menu = await this.settingsMenu();
    menu.setAttribute('size', this.menuSize());
    followDensity(menu, this);
    this.renderSettingsList();
    menu.toggleFor(anchor, {width: 'content'});
  }

  async settingsMenu() {
    if (this._settingsMenu?.isConnected) return this._settingsMenu;
    // The list's elements are asked for now, not waited for: the Loader also
    // finds them in the menu once it is drawn.
    globalThis.SF?.Loader?.ensure?.(['sf-sortable', 'sf-checkbox'], {press: true});
    // A press opens the settings: the wait goes on while the menu's code is
    // on its way (SF.Loader.ensure press, GB18 L2; GB19).
    await globalThis.SF?.Loader?.ensure?.(['sf-menu-context'], {press: true});
    const menu = document.createElement('sf-menu-context');
    menu.setAttribute('popup', '');
    menu.setAttribute('aria-label', this.text('customize'));
    menu.setAttribute('role', 'dialog');
    const body = document.createElement('div');
    body.slot = 'content';
    body.className = 'sf-context-menu-body sf-tabs-settings-body';
    const reset = document.createElement('sf-button');
    reset.slot = 'footer';
    reset.setAttribute('appearance', 'outline');
    reset.setAttribute('scheme', 'on-surface');
    reset.setAttribute('size', this.menuSize());
    reset.setAttribute(RELATIVE, '');
    reset.setAttribute('text', this.text('reset'));
    reset.addEventListener('click', () => this.resetSettings());
    menu.append(body, reset);
    (this.closest('dialog[open]') || document.body).append(menu);
    this._settingsMenu = menu;
    this._settingsBody = body;
    return menu;
  }

  renderSettingsList() {
    const body = this._settingsBody;
    if (!body) return;
    const items = this.arrangedItems;
    const hidden = new Set(this._settings.hidden);
    const size = this.menuSize();
    // Only the tabs that are not pinned are sortable items, so the index the
    // list reports counts among them; the pinned ones lead.
    const pinnedKeys = items.filter((entry) => entry.pinned).map((entry) => entry.key);
    const onIntent = (event) => {
      const {item, index} = event.detail ?? {};
      const keys = items.filter((entry) => !entry.pinned).map((entry) => entry.key);
      const from = keys.indexOf(String(item));
      if (from < 0) return;
      keys.splice(from, 1);
      keys.splice(Math.max(0, Math.min(index, keys.length)), 0, String(item));
      this.changeSettings({order: [...pinnedKeys, ...keys], hidden: [...hidden]}, 'order');
    };
    const toggle = (key, shown) => {
      const next = new Set(hidden);
      if (shown) next.delete(key); else next.add(key);
      this.changeSettings({order: items.map((entry) => entry.key), hidden: [...next]}, 'visibility');
    };
    this.drawInto(html`
      <sf-sortable class="sf-tabs-settings-list" group="sf-tabs-settings" label=${this.text('customize')}
                   @sf-sortable-move=${onIntent}>
        ${items.map((item) => html`
          <div class=${item.pinned ? 'sf-tabs-settings-row sf-tabs-settings-row--pinned' : 'sf-tabs-settings-row'}
               data-sf-sortable-item=${item.pinned ? nothing : item.key}>
            ${item.pinned
              ? html`<span class="sf-tabs-settings-handle" aria-hidden="true"></span>`
              : html`<span class="sf-tabs-settings-handle" data-sf-sortable-handle aria-hidden="true"><i class="sf-icon">drag_indicator</i></span>`}
            <span class="sf-tabs-settings-label">${item.label}</span>
            ${item.pinned
              ? html`<i class="sf-icon sf-tabs-settings-pin" title=${this.text('pinned')} aria-label=${this.text('pinned')}>push_pin</i>`
              : html`<sf-checkbox size=${size} .checked=${!hidden.has(item.key)} aria-label=${`${this.text('visible')}: ${item.label}`}
                       @change=${(event) => toggle(item.key, Boolean(event.target?.checked ?? event.detail?.checked))}></sf-checkbox>`}
          </div>`)}
      </sf-sortable>`, body);
  }

  templateContext() {
    const props = this.getPropsContext();
    this.noteRetiredLooks();
    // The open panel is drawn now and kept drawn (lazy).
    const open = this.computedItems[this.activeIndex];
    if (open) this._openedPanels.add(open.key);

    return this.createTemplateContext({
      ...props,
      component: this,
      tabsId: this.tabsId,
      pagePanel: (item, index) => this.pagePanelFor(item, index),
      panelSlot: (item) => this.panelSlotOf(item),
      panelDrawn: (item) => this.panelDrawn(item),
      activeIndex: this.activeIndex,
      displayItems: this.displayItems,
      overflow: this.overflow,
      configurable: this.configurable,
      links: this.links,
      sticky: this.sticky,
      look: this.look,
      // The scheme fills are retired (C96 item 1): the tabs' buttons take one
      // look, and the tabs' sheet draws line, plate or column on it.
      scheme: 'default',
      errorWords: (count) => this.errorWords(count),
      moreText: this.text('more'),
      customizeText: this.text('customize'),
      rootClass: this.getRootClass(),
      items: this.computedItems,
      data: this.getData(),
    });
  }

  template() {
    return renderTabsTemplate(this.templateContext());
  }

  get state() {
    const props = this.getPropsContext();

    return {
      ...props,
      activeIndex: this.activeIndex,
      items: this.items,
      data: this.getData(),
      rootClass: this.getRootClass(),
    };
  }

  setState(nextState = {}) {
    Object.entries(nextState || {}).forEach(([key, value]) => {
      const attr = toAttributeName(key);
      if (!attr) {
        return;
      }

      if (value === false || value === null || value === undefined || value === '') {
        this.removeAttribute(attr);
        return;
      }

      if (Array.isArray(value)) {
        const serialized = value
          .map((item) => {
            if (typeof item === 'string') {
              return item;
            }

            const flags = [];
            if (item?.disabled) {
              flags.push('disabled');
            }
            if (item?.icon) {
              flags.push(`icon=${item.icon}`);
            }
            if (item?.iconLeft) {
              flags.push(`icon-left=${item.iconLeft}`);
            }
            if (item?.iconRight) {
              flags.push(`icon-right=${item.iconRight}`);
            }
            if (item?.iconStart !== undefined && item?.iconStart !== null) {
              flags.push(`icon-start=${item.iconStart}`);
            }
            if (item?.iconEnd !== undefined && item?.iconEnd !== null) {
              flags.push(`icon-end=${item.iconEnd}`);
            }

            return flags.length ? `${item.label}::${flags.join(',')}` : item.label;
          })
          .join('|');
        this.setAttribute(attr, serialized);
        return;
      }

      this.setAttribute(attr, value === true ? '' : String(value));
    });

    return this;
  }

  // The errors in each panel, by entry id ({profile: 0, access: 2}): the
  // tabs show the count and say it with the tab's name (C96 item 6). An id
  // not given keeps the item's own errors.
  setErrors(errors = {}) {
    this._errors = new Map(Object.entries(errors && typeof errors === 'object' ? errors : {})
      .map(([key, value]) => [String(key), Number(value) || 0]));
    this.requestComponentUpdate('errors');
    return this;
  }

  // The action go-to-error (C96 item 6): opens the first tab, in the order
  // the tabs stand, with an error and focuses the first wrong field in its
  // panel, as a form's Save does after a failed check. Not reported (§8).
  goToError() {
    const target = this.arrangedItems.find((item) => item.errors > 0 && !item.disabled);
    if (!target) return { outcome: 'refused', reason: 'no-errors' };
    if (target.index !== this.activeIndex) this.selectTab(target.index, { person: false });
    this.whenPanelDrawn(target, () => {
      const panel = this.drawnPanels().find((one) => Number(one.dataset.sfTabPanel) === target.index);
      const field = panel?.querySelector(INVALID);
      if (!field) return;
      const own = field.matches('input, select, textarea, button, [tabindex], [contenteditable]') ? field
        : field.querySelector('input, select, textarea, [contenteditable], [tabindex]:not([tabindex="-1"])');
      (own ?? field).focus?.();
    });
    return { outcome: 'applied' };
  }

  errorWords(count) {
    return this.sfWord('errors', { count, vars: { n: count } });
  }

  // The action go-to {index} (§4.4): selects the tab and answers an outcome.
  // It reports nothing: `change` is what a person did (§8).
  goTo(index) {
    return this.selectTab(index?.index ?? index, { person: false });
  }

  selectTab(index, { person = false, fromAddress = false } = {}) {
    const items = this.computedItems;
    const requested = toNumber(index, Number.NaN);
    if (!Number.isInteger(requested) || requested < 0 || requested >= items.length) {
      return { outcome: 'refused', reason: 'out-of-range' };
    }
    const item = items[requested];

    if (item.disabled) return { outcome: 'refused', reason: 'disabled' };
    if (requested === this.activeIndex) return { outcome: 'refused', reason: 'current' };

    const previous = this.activeIndex;
    // The attribute the page uses keeps being the one written.
    if (this.hasAttribute('selected')) this.setAttribute('selected', item.key);
    else this.setAttribute('active-index', String(requested));
    // The page sees the new selection in the change's handler: the tabs say
    // aria-selected and the panels are shown or hidden now, not at the next
    // drawing (R184 T12: in the handler the previous tab was still selected
    // and the new panel hidden, so a field in it could not take the focus).
    this.showSelection();
    this.keepSelectedInView();
    if (person && !fromAddress) this.writeAddress(item);
    if (person) {
      const detail = { selected: item.key, previous, current: requested, item, items };
      // A lazy panel opened for the first time is drawn first.
      this.whenPanelDrawn(item, () => this.sfEmit('change', detail));
    }
    return { outcome: 'applied' };
  }

  // The selection written on the drawn tabs and panels at once; the next
  // drawing writes the same.
  showSelection() {
    this.syncTabSemantics();
    const active = this.activeIndex;
    for (const host of Array.from(this.tabList?.children || [])) {
      const index = tabIndexOf(host);
      if (!Number.isInteger(index)) continue;
      const box = tabBox(host);
      box?.classList?.toggle('selected', index === active);
    }
    for (const panel of this.drawnPanels()) {
      const selected = Number(panel.dataset.sfTabPanel) === active;
      panel.hidden = !selected;
      panel.classList.toggle('selected', selected);
    }
  }

  drawnPanels() {
    return Array.from(this.querySelectorAll(':scope > .sf-tabs > .sf-tabs-main-container > [data-sf-tab-panel]'));
  }

  // The old name keeps its old detail (§16.20 split row): the element and its
  // template were in it.
  sfAliasAdapters() {
    return {
      'sf-tab-change': (detail) => ({
        component: this,
        tagName: this.componentTagName,
        template: this.componentTemplateName,
        ...detail,
      }),
    };
  }

  onTabChange(handler, options) {
    if (typeof handler === 'function') {
      this.addEventListener(
        this.sfEventName('change'),
        (event) => {
          handler(event.detail?.current, event.detail, event);
        },
        options,
      );
    }

    return this;
  }

  handleRootClick = (event) => {
    const tool = event.target?.closest?.('.sf-tabs-more, .sf-tabs-settings');
    if (tool && tool.closest('sf-tabs') === this) {
      const anchor = tool.querySelector('button') ?? tool;
      if (tool.classList.contains('sf-tabs-more')) this.openMore(anchor);
      else this.openSettings(anchor);
      return;
    }
    const tab = this.ownedTab(event);
    if (!tab) return;
    this.activate(Number(tab.dataset.sfTabIndex), event);
  };

  // The focus on a tab; with manual activation the tab stop follows it, so Tab
  // leaves from where the person is.
  focusTab(index) {
    const target = this.tabTargets[index];
    if (!target) return;
    // A disabled tab with the focus holds the tab stop too, so Tab leaves the
    // row from it rather than landing on the selected tab after it.
    if (this.manualActivation || this.computedItems[index]?.disabled) {
      for (const tab of this.tabTargets) if (tab) tab.tabIndex = tab === target ? 0 : -1;
    }
    // A scrolling row is moved by sf-tabs alone: the browser's focus scroll
    // stops the row's smooth movement and leaves a tab half under the edge
    // in view as it is (1.7.3, GB28 acceptance N1.1).
    const list = this.scrollRow();
    if (!list) {
      target.focus();
      return;
    }
    target.focus({ preventScroll: true });
    if (target.getClientRects().length) this.keepTabInView(list, target);
  }

  // «Ещё», when it stands: the arrows reach it after the last tab in the row
  // and leave it back to the tabs (docs trial 5: only Tab reached it).
  get moreTarget() {
    const more = this.querySelector('.sf-tabs-more');
    if (!more || more.closest('sf-tabs') !== this || more.hidden) return null;
    // sf-button's host is display: contents and has no box: the button is
    // what stands, or not.
    const button = more.querySelector('button');
    return button && button.getClientRects().length ? button : null;
  }

  handleRootKeyDown = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    // A strip of links is walked with Tab and followed with Enter, as links are.
    if (this.links) return;
    const more = this.moreTarget;
    if (more && (event.target === more || more.contains(event.target)) && this.tabList.getAttribute('aria-orientation') !== 'vertical') {
      const rtl = getComputedStyle(this.tabList).direction === 'rtl';
      const back = event.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || event.key === 'End';
      const forward = event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || event.key === 'Home';
      if (!back && !forward) return;
      const overflowed = new Set(this._overflowed ?? []);
      const shown = this.displayItems.filter((item) => !overflowed.has(item.index));
      const target = back ? shown[shown.length - 1] : shown[0];
      if (!target) return;
      event.preventDefault();
      if (!this.manualActivation) this.selectTab(target.index, { person: true });
      this.syncTabSemantics();
      this.focusTab(target.index);
      return;
    }
    const tab = this.ownedTab(event);
    // A custom tab descriptor may contain its own input/widget. Its keys are
    // not navigation commands for this tab list.
    if (!tab || event.target !== tab) return;
    const vertical = this.tabList.getAttribute('aria-orientation') === 'vertical';
    const arrows = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (!['Enter', ' ', 'Home', 'End', ...arrows].includes(event.key)) return;

    event.preventDefault();

    if (event.key === 'Enter' || event.key === ' ') {
      this.selectTab(tab.dataset.sfTabIndex, { person: true });
      return;
    }

    let direction = event.key === arrows[0] ? -1 : 1;
    if (!vertical && getComputedStyle(this.tabList).direction === 'rtl') direction *= -1;
    // The arrows walk the tabs in the order they stand, past the ones in
    // «Ещё» and the hidden ones. A disabled tab is reached and selects
    // nothing (R184 T9), so the person hears it and its hint.
    const overflowed = new Set(this._overflowed ?? []);
    const enabledItems = this.displayItems.filter((item) => !overflowed.has(item.index));
    if (!enabledItems.length) {
      return;
    }

    const currentEnabledIndex = enabledItems.findIndex(
      (item) => item.index === Number(tab.dataset.sfTabIndex),
    );
    // Past the last tab in the row, forward, is «Ещё» when it stands.
    if (more && arrows.includes(event.key) && direction === 1 && currentEnabledIndex === enabledItems.length - 1) {
      more.focus();
      return;
    }
    const nextEnabledIndex = event.key === 'Home' ? 0
      : event.key === 'End' ? enabledItems.length - 1
        : (currentEnabledIndex + direction + enabledItems.length) % enabledItems.length;
    const nextIndex = enabledItems[nextEnabledIndex].index;
    // Over deferred panels the arrows only move the focus (§7.2.1).
    const automatic = !this.manualActivation;
    if (automatic) this.selectTab(nextIndex, { person: true });
    this.syncTabSemantics();
    // A page that answered the change by selecting another tab in the same
    // task (goTo in its handler) has the last word: the focus follows its
    // selection, which the row keeps in view, rather than leaving the focus
    // and the row on a tab that is no longer selected (1.7.3 round 2). A
    // disabled tab selects nothing and keeps the focus (R184 T9).
    const after = this.activeIndex;
    const answered = automatic && after !== nextIndex && !this.computedItems[nextIndex]?.disabled;
    this.focusTab(answered ? after : nextIndex);
  };
}

SfTabs.define('sf-tabs');
