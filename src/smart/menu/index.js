// sf-menu: site navigation built from data -- a site's sections, a cabinet's
// pages, a documentation tree -- drawn as the class menu (src/component/menu),
// so its styles apply and nothing of them is forked (owner, 2026-10-25). The
// items come from `items` (an array, or the same as JSON) or from a nested
// <ul><li><a> written inside the element.
//
// It is the WAI-ARIA disclosure navigation pattern, not an application menu:
// native links in a named <nav>, a branch's button with aria-expanded and
// aria-controls, the current page marked aria-current="page". Tab walks the
// links and the buttons; Enter and Space are the button's; Escape closes the
// innermost open panel only and gives the focus back to its button.
//
// The element draws the class markup and keeps its state itself: open
// branches, the current page, the panel a row that does not fit becomes. The
// markup carries data-sf-menu-owned, so the class runtime -- loaded beside it
// for the sheet -- leaves it alone and two owners never toggle one branch.
import SfBaseElement from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {instancePath, partId} from '../../core/js/instance-path';
import BundledPosition from '../../core/js/position.js';
import {holdOpenSurfaceMark, isTopOpenSurface} from '../../core/js/open-surface-mark';
import {BREAKPOINTS, breakpointMedia} from '../../core/js/breakpoints.js';
import {layoutRowRoom, layoutWidth} from '../../core/js/overflow-row.js';
import {noteDeprecated} from '../../core/js/deprecations.js';
import {liftToTopLayer} from '../../core/js/position.js';
import {anchorFloating} from '../../core/js/float-anchor.js';
import {closeLayer, focusablesIn, openLayer, returnLayerFocus} from '../../core/js/layer-stack.js';
import {
  MENU_ADAPT,
  MENU_BRANCHES,
  MENU_CLOSE_GRACE,
  MENU_FIRST_LEVELS,
  MENU_PANELS,
  MENU_REST_DELAY,
  MENU_SIDES,
  menuStep,
  noteMenuResolution,
  readMenuMemory,
  reflectMenuView,
  registerMenuShortcut,
  resolveMenuView,
  sameMenuView,
  watchMenuStep,
  watchRestIntent,
  watchPointerKind,
  writeMenuMemory,
} from '../../core/js/menu-view.js';
// The icon buttons' shared name tooltip: a rail row (data-sf-name-tip) shows
// its name beside it on hover, keyboard focus and a long press (group build
// 21). One listener set per page, whatever bundles carry the file.
import '../../component/icon-buttons/js/_name-tooltip.js';
import {renderMenuTemplate} from './js/templates/default';
import {preloadControlIcons} from '../helpers/cycle.js';
import {
  HOVER_CLOSE_DELAY,
  HOVER_OPEN_DELAY,
  HOVER_REGION_OPEN_DELAY,
  MENU_INDICATORS,
  MENU_APPEARANCES,
  MENU_COLLAPSE,
  MENU_OPEN_ON,
  MENU_ORIENTATIONS,
  MENU_OVERFLOW,
  MORE_ID,
  ROW_APPEARANCES,
  currentItemId,
  filterItems,
  findItem,
  foldWords,
  fitRow,
  itemsFromList,
  normaliseItems,
  onItemAlias,
  openBranches,
  pathTo,
  walkItems,
  withoutGroups,
} from './items.mjs';

// An item spelled the first release's way (key, text, title) is noted on the
// page's deprecation list until the date it leaves (journal record
// sf-menu-item-field-aliases).
onItemAlias((from, to) => noteDeprecated({component: 'sf-menu', kind: 'property', attribute: 'items', from, to, remove_after: '2027-01-01'}));
import './scss/index.scss';
import {connectDeclared, followData} from '../../core/js/data/follow.mjs';
import {menuData} from './data.mjs';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// Prefer the helper Core published; an isolated bundle uses its own copy.
const positioning = () => globalThis.SF?.Position || BundledPosition;

// From its component.json (standard simai.smart-component 1.3.8 §3, §4, §8,
// §11): the settings are attributes and properties made by
// core/js/element-manifest.js, the button's word is lang/<locale>.json, the
// actions answer outcomes, and the old event names sf-menu:navigate and
// sf-menu:toggle are dated aliases of sf-menu-navigate and sf-menu-toggle.
const MenuElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
});

// open('catalog') and open({id: 'catalog'}) both name an item (§4.4).
// How many levels of panels an item opens: 0 for a leaf.
const panelDepth = (item) => (item?.children?.length ? 1 + Math.max(...item.children.map(panelDepth)) : 0);

const itemArgument = (value) => (value && typeof value === 'object' ? value.id : value);

class SfSmartMenu extends MenuElement {
  static get props() {
    return {
      ...super.props,
      templateName: {attribute: 'template', default: 'default'},
      items: {default: []},
      loading: {type: Boolean, default: false},
      orientation: {default: 'vertical', values: MENU_ORIENTATIONS},
      appearance: {default: 'default', values: MENU_APPEARANCES},
      current: {default: ''},
      currentFromLocation: {attribute: 'current-from-location', type: Boolean, default: false},
      collapse: {default: 'auto', values: MENU_COLLAPSE},
      overflow: {default: 'collapse', values: MENU_OVERFLOW},
      moreLabel: {attribute: 'more-label', default: ''},
      keepCurrent: {attribute: 'keep-current', type: Boolean, default: true},
      openOn: {attribute: 'open-on', default: 'hover', values: MENU_OPEN_ON},
      indicator: {default: 'line', values: MENU_INDICATORS},
      label: {default: ''},
      toggleLabel: {attribute: 'toggle-label', default: ''},
      sticky: {type: Boolean, default: false},
      bordered: {type: Boolean, default: false},
      search: {type: Boolean, default: false},
      searchPlaceholder: {attribute: 'search-placeholder', default: ''},
      rootClass: {default: ''},
      // The universal menu (owner decision C436, menu-c436.md section 3).
      firstLevel: {attribute: 'first-level', default: 'expanded', values: MENU_FIRST_LEVELS},
      panels: {default: 'one', values: MENU_PANELS},
      branches: {default: 'inline', values: MENU_BRANCHES},
      side: {default: 'start', values: MENU_SIDES},
      adapt: {default: 'auto', values: MENU_ADAPT},
      remember: {default: ''},
    };
  }

  constructor() {
    super();
    // undefined: follow the attribute. Set by the property; an attribute
    // written later takes over again.
    this._items = undefined;
    this._childItems = [];
    this._childLabel = '';
    // The first read failed with nothing shown (loadFailed): {kind, text}.
    this._failure = null;
    // What the person or the host opened and closed, by item id, over the
    // open flag each item carries.
    this._openState = new Map();
    this._panelOpen = false;
    // A row that did not fit, and the width it needed: it comes back as a row
    // only when that width is there again, so it never flickers between both.
    this._autoCollapsed = false;
    this._neededWidth = 0;
    this._mode = '';
    this._domIds = new Map();
    this._anchors = new Map();
    this._holding = false;
    this._escapeTaken = false;
    // Under the md breakpoint (a phone), for collapse narrow.
    this._narrow = false;
    // overflow more: the ids of the first-level items that left the row for
    // «Ещё», in their order.
    this._overflowHidden = [];
    // open-on hover: the timers of the branches the pointer rests on or left.
    this._hoverTimers = new Map();
    // A region's template, stamped once per name, so a render keeps its nodes.
    this._regionNodes = new Map();
    // search: what the field holds, and the ranges this element lays in the
    // shared sf-menu-match highlight.
    this._query = '';
    this._matchRanges = [];
    // The universal menu (C436): the width step, the input in use (touch acts
    // on the overlay as the rail, R14), Cmd/Ctrl+B's other form (undefined
    // until the kept preference is read, before the first paint), the open
    // layers and the root a drill went inside.
    this._step = menuStep();
    this._touch = false;
    this._pinned = undefined;
    this._pinnedFrom = undefined;
    this._overlayOpen = false;
    this._overlayHold = false;
    this._flyoutId = '';
    this._flyRestHold = '';
    this._drillId = '';
    this._view = null;
    this._layoutSource = '';
    this._layers = new Map();
    // A value set as a property before the element was defined is an own
    // property that would hide the accessor; it is taken through it.
    if (Object.prototype.hasOwnProperty.call(this, 'items')) {
      const early = this.items;
      delete this.items;
      this._items = normaliseItems(early);
    }
    this.addEventListener('click', this.onClick);
    this.addEventListener('focusin', this.onFocusChange);
    this.addEventListener('focusout', this.onFocusOut);
    this.addEventListener('keydown', this.onKeydown);
    this.addEventListener('pointerover', this.onPointerOver);
    this.addEventListener('pointerout', this.onPointerOut);
    this.addEventListener('input', this.onSearchInput);
  }

  attributeChangedCallback(name, previous, next) {
    if (name === 'items' && previous !== next) {
      this._items = undefined;
      this._autoCollapsed = false;
    }
    super.attributeChangedCallback(name, previous, next);
  }

  // A list written inside the element is the menu too: a <ul> (or a <nav>
  // holding one) of <li> with a link and, for a branch, a nested <ul>. Read
  // once, as slots are, and taken out of the light DOM; without the script it
  // stays a working list of links.
  captureSlotTemplates() {
    const first = !this._slotTemplatesCaptured;
    super.captureSlotTemplates();
    if (!first) return;
    // Static markup is a picture of the menu, not its items (§5.4).
    const children = Array.from(this.children).filter((child) => !child.hasAttribute('data-sf-static'));
    const nav = children.find((child) => child.localName === 'nav');
    const list = children.find((child) => child.localName === 'ul') || nav?.querySelector(':scope > ul');
    if (!list) return;
    this._childItems = normaliseItems(itemsFromList(list));
    this._childLabel = nav?.getAttribute('aria-label') || list.getAttribute('aria-label') || '';
    (list.parentElement === nav ? nav : list).remove();
  }

  // An sf.data source named by data-sf-source (migration plan step D3,
  // core/js/data/follow.mjs): the records reach the menu through
  // its items, read whole and nested by parent; the properties path stays as it was.
  onDataConnected(binding, context) {
      followData(this, binding, context, menuData);
  }

  onConnected() {
    connectDeclared(this);
    this._onLocation = () => {
      if (this.currentFromLocation) this.requestComponentUpdate('location');
    };
    window.addEventListener('popstate', this._onLocation);
    window.addEventListener('hashchange', this._onLocation);
    // The phone's width, as the sheets switch on it (core/js/breakpoints).
    // Inside sf-header-site the bar's own width stands for the window's (see
    // readNarrow), so the bar and its row read one width (C104, C181 (2)).
    this._narrowMedia = breakpointMedia('md', {below: true});
    this._narrow = this.readNarrow();
    this._onNarrow = () => {
      const narrow = this.readNarrow();
      if (narrow === this._narrow) return;
      this._narrow = narrow;
      if (this.collapse === 'narrow') this.requestComponentUpdate('narrow');
      // A row's deeper levels open in place below md and to the side above
      // it: the open chain is placed again for the width it now has.
      else if (this.flyouts) this.syncAnchors();
      // The default row (collapse auto, overflow collapse) is «Ещё» above md
      // and the «Меню» button below it: crossing md it is measured anew.
      if (this.collapseOnPhone) {
        this._autoCollapsed = false;
        this.requestComponentUpdate('narrow');
      }
    };
    this._narrowMedia?.addEventListener?.('change', this._onNarrow);
    this.watchFrame();
    // The words of a row change their width when the font arrives: «Ещё» is
    // measured again then.
    this._onFonts = () => this.measureFit();
    document.fonts?.addEventListener?.('loadingdone', this._onFonts);
    document.fonts?.ready?.then?.(() => this.isConnected && this.measureFit());
    // The width step (phone, tablet, desktop) the view resolves at (C436).
    this._step = menuStep();
    this._stopStep = watchMenuStep((step) => {
      this._step = step;
      this._layoutSource = this._layoutSource || 'adapt';
      this.closeLayers('adapt');
      this.requestComponentUpdate('step');
    });
    // Cmd/Ctrl+B: one menu of the document reacts (section 6).
    this._leaveShortcut = registerMenuShortcut(this, {
      priority: 0,
      accepts: () => !this.horizontal,
      toggle: () => this.toggleCollapsedBy('user'),
    });
    // The input in use, per pointer event (R14): a touch or a pen makes the
    // overlay act as the rail, a mouse brings the overlay back.
    this._stopPointerKind = watchPointerKind(this, (touch) => {
      if (touch === this._touch) return;
      this._touch = touch;
      if (this.writtenView().firstLevel === 'overlay' || this._view?.firstLevel === 'overlay' || this._view?.resolved?.includes('R14')) {
        this._layoutSource = this._layoutSource || 'adapt';
        if (touch) this.setOverlayOpen(false, 'user');
        this.requestComponentUpdate('pointer');
      }
    });
    // The overlay opens on a mouse resting 300 ms on the rail and closes
    // 150 ms after it left the rail and the overlay (section 7).
    this._overlayRest = watchRestIntent({
      roots: () => [this.railList(), this.overlayLayer()].filter(Boolean),
      allowed: () => this._view?.firstLevel === 'overlay' && !this._touch,
      isOpen: () => this._overlayOpen,
      open: () => this.setOverlayOpen(true, 'user'),
      close: () => {
        if (!this.overlayLayer()?.contains(document.activeElement)) this.setOverlayOpen(false, 'user');
      },
      delay: MENU_REST_DELAY,
      grace: MENU_CLOSE_GRACE.overlay,
    });
  }

  onDisconnected() {
    super.onDisconnected();
    window.removeEventListener('popstate', this._onLocation);
    window.removeEventListener('hashchange', this._onLocation);
    this._narrowMedia?.removeEventListener?.('change', this._onNarrow);
    this._narrowMedia = null;
    this._frameObserver?.disconnect();
    this._frameObserver = null;
    this._frame = null;
    document.fonts?.removeEventListener?.('loadingdone', this._onFonts);
    for (const timer of this._hoverTimers.values()) clearTimeout(timer);
    this._hoverTimers.clear();
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._observed = null;
    for (const submenu of [...this._anchors.keys()]) this.releaseAnchor(submenu);
    this.holdSurface(false);
    this._scrollObserver?.disconnect();
    this._scrollObserver = null;
    this._scrollWatched = null;
    this.setMatchRanges([]);
    this._stopStep?.();
    this._leaveShortcut?.();
    this._overlayRest?.destroy();
    this._stopPointerKind?.();
    for (const owner of [...this._layers.keys()]) this.leaveLayer(owner);
    this._overlayOpen = false;
    clearTimeout(this._flyRestTimer);
    clearTimeout(this._flyCloseTimer);
    this._flyRestTimer = 0;
    this._flyCloseTimer = 0;
    this._flyRestHold = '';
    this._flyoutId = '';
    this._panelOpen = false;
  }

  // The items, from the property or the attribute, else from the markup.
  get items() {
    if (this._items !== undefined) return this._items;
    return normaliseItems(this.getAttribute('items'));
  }

  set items(next) {
    this._items = normaliseItems(next);
    this._autoCollapsed = false;
    // Items given (an empty list too) answer the first read: its loading
    // sign or its failure goes.
    this._failure = null;
    if (this.loading) this.loading = false;
    this.requestComponentUpdate('items');
  }

  /**
   * The menu could not be loaded and shows nothing (1.18.0): in place of the
   * rows, one line of failure, as sf-search shows it (sf-empty-state inline,
   * C120 (3), (5)). kind error: the source is unavailable, «Повторить» asks
   * again (retry); no-access: forbidden; any other refusal: the host's
   * sentence (text), nothing to press. The next items takes it away.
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

  // «Повторить» of the failure line: retry, cancellable; the menu shows its
  // loading line until the host answers with items or load-failed.
  onStateAction(event) {
    event.stopPropagation();
    if (event.detail?.id !== 'retry' || !this._failure) return;
    if (!this.sfEmit('retry', {})) return;
    this._failure = null;
    this.loading = true;
    this.requestComponentUpdate('failure');
  }

  // A menu with no items is its first read on its way (loading: one line,
  // the spinner and «Загружаю меню»), that read failed (loadFailed: the
  // error line) or simply empty (drawn as before). Null while it has items
  // or is none of the first two.
  blankState(all) {
    if (all.length) return null;
    if (this.loading === true) return {loading: true, kind: 'processing', line: this.sfWord('loading-text')};
    const failure = this._failure;
    if (!failure) return null;
    const kind = failure.kind === 'no-access' ? 'no-access' : 'error';
    return {
      loading: false,
      kind,
      // The inline form has no heading: its line is the host's sentence,
      // else the menu's own («Не удалось загрузить меню»), else no access.
      line: failure.text || (kind === 'error' ? this.sfWord('error-text') : ''),
      actions: failure.kind === 'error' ? undefined : [],
    };
  }

  get menuItems() {
    const items = this.items;
    return items.length ? items : this._childItems;
  }

  // A row with overflow more: the items that left the row stand under the
  // trailing «Ещё» branch.
  get moreActive() {
    return (this.overflow === 'more' || (this.collapseOnPhone && !this._narrow)) && this.flyouts;
  }

  // The default row (collapse auto, overflow collapse; C30, OV-4): above md
  // the items that do not fit leave for «Ещё» as with overflow more, the ones
  // that fit stay; below md (a phone) the whole row that does not fit becomes
  // the «Меню» button, as before.
  get collapseOnPhone() {
    return this.collapse === 'auto' && this.overflow === 'collapse' && this.horizontal;
  }

  // The tree the open panels, the current path and the keys walk: the items,
  // or -- in a row with overflow more -- the row's items with the ones that
  // left it under «Ещё».
  get treeItems() {
    const items = this.menuItems;
    if (!this.moreActive) return items;
    const row = withoutGroups(items);
    const hidden = new Set(this._overflowHidden);
    return [...row.filter((item) => !hidden.has(item.id)), this.moreItem(row.filter((item) => hidden.has(item.id)))];
  }

  // «Ещё» -- the more-label words -- or «Меню» when no item stays in the row.
  moreItem(children = []) {
    const none = children.length > 0 && children.length === withoutGroups(this.menuItems).length;
    const label = none
      ? this.getAttribute('toggle-label') || this.sfWord('toggle-label')
      : this.getAttribute('more-label') || this.sfWord('more-label');
    return {id: MORE_ID, label, href: '', icon: '', badge: '', status: '', current: false, disabled: false, open: false, region: '', children};
  }

  // The ids of the first-level items that left the row for «Ещё».
  get overflowHidden() {
    return this.moreActive ? [...this._overflowHidden] : [];
  }

  // orientation, appearance, collapse, current-from-location and the words are
  // the manifest's accessors (attribute and property).

  // The documentation tree and the rail are columns; the default and
  // the navigation can be a row.
  get horizontal() {
    return this.orientation === 'horizontal' && ROW_APPEARANCES.includes(this.appearance);
  }

  // The menu is a «Меню» button: the drawer (R11, R13), or -- in a layer
  // that hosts it -- the former button over the same links in place.
  get collapsed() {
    if (this.hosted) return this.rowCollapsed;
    return this.drawnView.firstLevel === 'drawer';
  }

  // Branches open as panels beside the row: a row that is shown as a row.
  get flyouts() {
    return this.horizontal && !this.collapsed;
  }

  // Groups are drawn with their headings in a column; a row and the
  // rail draw their items in the group's place.
  get groupsDrawn() {
    return !this.flyouts && !this.railDrawn;
  }

  get panelOpen() {
    return this.collapsed && this._panelOpen;
  }

  // --- The universal menu (owner decision C436, menu-c436.md) -------------

  // A menu a layer hosts -- a site header's bar and its panel, a drawer, a
  // window, any dialog -- draws its content in place: the header's drawer is the one
  // that opens on a phone, never a second one (resolved ambiguity 3).
  get hosted() {
    return Boolean(this.parentElement?.closest?.('.sf-site-header, .sf-site-header-panel, [data-sf-drawer-panel], [data-sf-modal-panel], dialog, [role="dialog"]'));
  }

  // The former button form (C30): collapse always, narrow under md, or a row
  // that did not fit on a phone. Outside a hosting layer it is the drawer now.
  get rowCollapsed() {
    if (this.collapse === 'always') return true;
    if (this.collapse === 'narrow') return this._narrow;
    return this.collapseOnPhone && this._narrow && this._autoCollapsed;
  }

  // appearance="rail" without first-level: the dated alias of
  // first-level="rail" until 2027-01-01 (journal
  // value-menu-appearance-rail-to-first-level).
  get legacyRail() {
    return this.appearance === 'rail' && !this.hasAttribute('first-level');
  }

  // What the menu was written with, in the base's vocabulary.
  writtenView() {
    const legacy = this.legacyRail;
    if (legacy && !this._legacyNoted) {
      this._legacyNoted = true;
      noteDeprecated({component: 'sf-menu', tag: 'sf-menu', kind: 'value', attribute: 'appearance', from: 'rail', to: 'first-level="rail"', since: '2026-11-28', remove_after: '2027-01-01'});
    }
    const firstLevel = this.hasAttribute('first-level') ? this.firstLevel : legacy ? 'rail' : 'expanded';
    return {
      tag: 'sf-menu',
      firstLevel,
      panels: this.panels,
      branches: this.branches,
      side: this.side,
      orientation: this.orientation === 'horizontal' && ROW_APPEARANCES.includes(this.appearance) ? 'horizontal' : 'vertical',
      adapt: this.adapt,
      collapse: this.collapse,
      appearance: legacy ? 'navigation' : this.appearance,
      written: {firstLevel: this.hasAttribute('first-level'), branches: this.hasAttribute('branches'), side: this.hasAttribute('side')},
    };
  }

  // Cmd/Ctrl+B's other form, read from the kept preference before the first
  // paint (section 6). A kept value of another written first level is dropped.
  pinnedState(from) {
    if (this._pinned === undefined || this._pinnedFrom !== from) {
      this._pinnedFrom = from;
      this._pinned = this.remember ? readMenuMemory(this.remember, from) === true : false;
    }
    return this._pinned;
  }

  // The view the menu draws now (section 4), or at another step.
  currentView(step = this._step) {
    const written = this.writtenView();
    const tops = withoutGroups(this.menuItems);
    return resolveMenuView(written, {
      step,
      touch: this._touch,
      hosted: this.hosted,
      collapsed: this.pinnedState(written.firstLevel),
      rowCollapsed: this.rowCollapsed,
      rowIcons: written.orientation === 'horizontal' && tops.some((item) => item.icon),
      iconless: tops.some((item) => !item.icon),
    });
  }

  get drawnView() {
    return this._view || this.currentView();
  }

  // The rail stands in the flow: the rail view, and the overlay's.
  get railDrawn() {
    const level = this.drawnView.firstLevel;
    return level === 'rail' || level === 'overlay';
  }

  get railFlyouts() {
    return this.drawnView.firstLevel === 'rail' && this.drawnView.branches === 'flyout';
  }

  get drillActive() {
    return this.drawnView.branches === 'drill';
  }

  // The pin button: a menu that names its first-level view, drawn as a
  // vertical menu in the page (not a drawer, not a hosted column, not the
  // documentation tree).
  get pinShown() {
    const view = this.drawnView;
    return this.hasAttribute('first-level') && !this.horizontal && view.firstLevel !== 'drawer' && !this.hosted
      && this.appearance !== 'documentation-tree';
  }

  // The steps the view changes at (R10, R11), printed on the <nav> for the
  // static markup's media rules (section 10).
  adaptSteps(view) {
    if (this.horizontal || this.hosted || view.firstLevel === 'drawer') return [];
    const steps = [];
    const written = this.writtenView();
    if (written.firstLevel === 'expanded' && this.adapt === 'auto' && this.appearance !== 'documentation-tree' && !view.collapsed && this._step !== 'tablet') steps.push('tablet');
    if (this.collapse !== 'none') steps.push('phone');
    return steps;
  }

  // The glyphs this menu may draw later than its first drawing: the drill's
  // «Назад», the pin button's other form, and the rows a closed layer draws
  // only when it opens -- the phone's drawer, an overlay, a flyout, a panel:
  // every item's icon, the branch and the external-link glyphs. The phone's
  // drawer drew its root icons as their names for 350-450 ms after its first
  // opening when they were asked only then (GB31 return R1).
  laterGlyphs() {
    const glyphs = new Set(['arrow_back']);
    if (this.pinShown) glyphs.add('left_panel_close').add('left_panel_open');
    const walk = (items) => {
      for (const item of items) {
        if (item.icon) glyphs.add(item.icon);
        if (item.external) glyphs.add('arrow_outward');
        if (item.children?.length) {
          glyphs.add('chevron_right').add('keyboard_arrow_down').add('keyboard_arrow_up');
          walk(item.children);
        }
      }
    };
    walk(this.menuItems);
    return [...glyphs].map((icon) => ({icon}));
  }

  // What the element draws at the tablet step (R10) in place of its column:
  // the rail of the view resolved for that step, its items without groups,
  // its pin button. Drawn only for the first-paint snapshot (printStandIns);
  // only the static markup's tablet rule shows it (GB22 return R1).
  tabletRail(all, view) {
    const tablet = this.currentView('tablet');
    if (tablet.firstLevel !== 'rail' && tablet.firstLevel !== 'overlay') return null;
    return {
      items: withoutGroups(all),
      letters: tablet.letters,
      rowIcons: tablet.icons,
      pin: this.pinShown ? {pressed: tablet.collapsed, expanded: false, label: this.sfWord('pin-expand')} : null,
      bordered: this.bordered,
      side: tablet.side ?? view.side,
    };
  }

  railList() {
    return this.railDrawn ? this.querySelector(':scope > nav > ul.sf-menu[data-sf-menu-rail]') : null;
  }

  overlayLayer() {
    return this.querySelector(':scope > nav > [data-sf-menu-overlay]');
  }

  flyoutLayer(id) {
    return id ? this.querySelector(`:scope > nav > [data-sf-menu-flyout="${CSS.escape(id)}"]`) : null;
  }

  drawerLayer() {
    return this.querySelector(':scope > nav > [data-sf-menu-drawer]');
  }

  // Cmd/Ctrl+B and the pin button for this element (section 6); the same as
  // toggleCollapsed() with another source.
  toggleCollapsedBy(source) {
    const view = this.currentView();
    if (view.firstLevel === 'drawer') return {outcome: 'refused', reason: 'drawer'};
    if (this.horizontal) return {outcome: 'refused', reason: 'row'};
    if (this.appearance === 'documentation-tree') return {outcome: 'refused', reason: 'fixed'};
    const from = this.writtenView().firstLevel;
    this._pinned = !this.pinnedState(from);
    this._pinnedFrom = from;
    if (this.remember) writeMenuMemory(this.remember, this._pinned, from);
    this._layoutSource = source;
    this.closeLayers(source);
    // Drawn in the same frame as the press (section 10): the reflected state
    // now, the rows in the update the press asked for.
    this._view = this.currentView();
    reflectMenuView(this, this._view);
    this.requestComponentUpdate('collapsed');
    return {outcome: 'applied'};
  }

  toggleCollapsed() {
    return this.toggleCollapsedBy('method');
  }

  // sf-menu-toggle for a layer that names no branch (section 8).
  emitLayer(layer, open, source, item = null) {
    this.sfEmit('toggle', {id: item ? item.id : null, open, source, item, layer});
  }

  enterLayer(owner, options) {
    if (!owner) return;
    this._layers.set(owner, options.kind || 'surface');
    openLayer(owner, options);
  }

  leaveLayer(owner, {restoreFocus = false} = {}) {
    if (!owner || !this._layers.has(owner)) return false;
    this._layers.delete(owner);
    return closeLayer(owner, {restoreFocus});
  }

  // Every open layer closes: a change of the view starts from closed layers.
  closeLayers(source = 'adapt') {
    if (this._overlayOpen) this.setOverlayOpen(false, source);
    if (this._flyoutId) this.setFlyout('', source);
    if (this._panelOpen && this.drawnView.firstLevel === 'drawer') this.setPanelOpen(false, source);
  }

  // The overlay (first-level="overlay"): the expanded first level drawn over
  // the content, in the top layer, over the rail's own area (section 10).
  setOverlayOpen(open, source = 'method') {
    const next = Boolean(open) && this.drawnView.firstLevel === 'overlay';
    if (next === this._overlayOpen) return false;
    this._overlayOpen = next;
    this._overlayRest?.cancel();
    this.requestComponentUpdate('overlay');
    this.emitLayer('overlay', next, source);
    return true;
  }

  // A rail root's flyout (R7): one open at a time; the neighbour switches at once.
  setFlyout(id, source = 'method') {
    const next = id && this.railFlyouts ? String(id) : '';
    if (next === this._flyoutId) return false;
    // Any decision on the flyout (a press, a key, a method, a rest or a grace
    // that ran) drops the rest and the grace still pending: a flyout a press
    // closed under a resting mouse stays closed (GB31 return R2), as a branch
    // does (setOpen).
    clearTimeout(this._flyRestTimer);
    clearTimeout(this._flyCloseTimer);
    this._flyRestTimer = 0;
    this._flyCloseTimer = 0;
    const before = this._flyoutId ? this.item(this._flyoutId) : null;
    this._flyoutId = next;
    this.requestComponentUpdate('flyout');
    if (before) this.sfEmit('toggle', {id: before.id, open: false, source, item: before, layer: 'flyout'});
    if (next) this.sfEmit('toggle', {id: next, open: true, source, item: this.item(next), layer: 'flyout'});
    return true;
  }

  // Drill (branches="drill"): going inside a root; «Назад» comes back.
  setDrill(id, source = 'user') {
    const next = id ? String(id) : '';
    if (next === this._drillId) return false;
    const before = this._drillId;
    this._drillId = next;
    this.requestComponentUpdate('drill');
    const item = this.item(next || before);
    if (item) this.sfEmit('toggle', {id: item.id, open: Boolean(next), source, item, layer: 'inline'});
    return true;
  }

  // The rail rests closed after Escape until the focus has left it.
  focusRailItem(id) {
    const rail = this.railList();
    const target = (id && rail?.querySelector(`[data-sf-menu-item="${CSS.escape(id)}"] > .sf-menu-element`)) || rail?.querySelector('.sf-menu-element');
    target?.focus();
  }

  // The layers are placed after each drawing: the overlay over the rail, a
  // flyout beside its root, the drawer at its edge.
  syncLayers() {
    const view = this.drawnView;
    const overlay = this.overlayLayer();
    if (overlay && this._overlayOpen && view.firstLevel === 'overlay') {
      if (!this._layers.has(overlay)) {
        this._overlayLift = liftToTopLayer(overlay);
        this.enterLayer(overlay, {
          kind: 'surface',
          root: () => this,
          onEscape: () => this.overlayEscape(),
          onOutsidePress: () => this.setOverlayOpen(false, 'user'),
        });
        this._onOverlayPlace = () => this.placeOverlay();
        globalThis.addEventListener('scroll', this._onOverlayPlace, true);
        globalThis.addEventListener('resize', this._onOverlayPlace);
      }
      this.placeOverlay();
    } else {
      this.releaseOverlay();
    }
    // Flyouts.
    const flyId = this.railFlyouts ? this._flyoutId : '';
    for (const panel of this.querySelectorAll(':scope > nav > [data-sf-menu-flyout]')) {
      const id = panel.dataset.sfMenuFlyout;
      if (id === flyId && !panel.hidden) {
        if (!this._layers.has(panel)) {
          const row = this.railList()?.querySelector(`[data-sf-menu-item="${CSS.escape(id)}"]`);
          if (!row) continue;
          const end = view.side === 'end';
          const anchor = anchorFloating(row, panel, {
            side: end ? 'inline-start' : 'inline-end',
            align: 'start',
            offset: 'var(--sf-space-1\\/4)',
            fitHeight: true,
          });
          this._flyoutAnchor = anchor;
          this.enterLayer(panel, {
            kind: 'surface',
            root: () => this,
            onEscape: () => this.flyoutEscape(),
            onOutsidePress: () => this.setFlyout('', 'user'),
          });
        } else {
          this._flyoutAnchor?.update();
        }
      } else if (this._layers.has(panel)) {
        this.releaseFlyout(panel);
      }
    }
    // The drawer.
    const drawer = this.drawerLayer();
    if (drawer && this._panelOpen && view.firstLevel === 'drawer') {
      if (!this._layers.has(drawer)) {
        this._drawerLift = liftToTopLayer(drawer);
        this._drawerReturn = this.querySelector(':scope > nav > [data-sf-menu-panel-toggle]');
        this.enterLayer(drawer, {
          kind: 'panel',
          locksPage: true,
          trapsFocus: true,
          returnTo: this._drawerReturn,
          root: () => drawer.querySelector('.sf-smart-menu-drawer-panel'),
          focusIn: () => this.focusDrawer(),
          onEscape: () => this.drawerEscape(),
          onTab: (event) => this.drawerTab(event),
        });
        const settle = () => this.focusDrawer();
        if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(settle);
        else settle();
      }
    } else {
      this.releaseDrawer();
    }
  }

  placeOverlay() {
    const overlay = this.overlayLayer();
    const rail = this.railList();
    if (!overlay || !rail) return;
    const box = rail.getBoundingClientRect();
    const rtl = getComputedStyle(this.querySelector(':scope > nav') || this).direction === 'rtl';
    const atLeft = (this.drawnView.side === 'start') !== rtl;
    const width = overlay.getBoundingClientRect().width;
    const left = atLeft ? box.left : box.right - width;
    const room = Math.max(box.height, document.documentElement.clientHeight - Math.max(box.top, 0));
    const set = (name, value) => {
      if (overlay.style.getPropertyValue(name) !== value) overlay.style.setProperty(name, value);
    };
    set('left', `${Math.round(left)}px`);
    set('top', `${Math.round(box.top)}px`);
    set('min-height', `${Math.round(box.height)}px`);
    set('max-height', `${Math.round(room)}px`);
  }

  releaseOverlay() {
    const overlay = [...this._layers.entries()].find(([owner]) => owner.matches?.('[data-sf-menu-overlay]'))?.[0];
    if (this._onOverlayPlace) {
      globalThis.removeEventListener('scroll', this._onOverlayPlace, true);
      globalThis.removeEventListener('resize', this._onOverlayPlace);
      this._onOverlayPlace = null;
    }
    this._overlayLift?.();
    this._overlayLift = null;
    if (overlay) this.leaveLayer(overlay);
  }

  releaseFlyout(panel) {
    this._flyoutAnchor?.stop();
    this._flyoutAnchor = null;
    this.leaveLayer(panel);
  }

  releaseDrawer() {
    const drawer = [...this._layers.keys()].find((owner) => owner.matches?.('[data-sf-menu-drawer]'));
    if (!drawer) return;
    const wasTop = this.leaveLayer(drawer);
    this._drawerLift?.();
    this._drawerLift = null;
    if (this._drawerFocusBack) {
      this._drawerFocusBack = false;
      const button = this.querySelector(':scope > nav > [data-sf-menu-panel-toggle]');
      returnLayerFocus(wasTop, button?.getClientRects().length ? button : this._drawerReturn, []);
    }
  }

  overlayEscape() {
    if (!this._overlayOpen) return false;
    const focused = document.activeElement?.closest?.('[data-sf-menu-item]')?.dataset.sfMenuItem;
    const root = focused ? (pathTo(this.menuItems, focused) || [])[0] || focused : '';
    this._overlayHold = true;
    this.setOverlayOpen(false, 'user');
    this.whenRendered(() => this.focusRailItem(root), {next: true});
    return true;
  }

  flyoutEscape() {
    if (!this._flyoutId) return false;
    const id = this._flyoutId;
    this.setFlyout('', 'user');
    this.holdRailRest(id);
    this.whenRendered(() => this.focusRailItem(id), {next: true});
    return true;
  }

  drawerEscape() {
    if (!this._panelOpen) return false;
    if (this._drillId) {
      this.drillBack();
      return true;
    }
    this._drawerFocusBack = true;
    this.setPanelOpen(false, 'user');
    return true;
  }

  drawerTab(event) {
    const panel = this.drawerLayer()?.querySelector('.sf-smart-menu-drawer-panel');
    const items = focusablesIn(panel);
    if (!items.length) {
      event.preventDefault();
      panel?.focus();
      return;
    }
    const at = items.indexOf(document.activeElement);
    if (event.shiftKey && at <= 0) {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (!event.shiftKey && at === items.length - 1) {
      event.preventDefault();
      items[0].focus();
    }
  }

  focusDrawer() {
    const panel = this.drawerLayer()?.querySelector('.sf-smart-menu-drawer-panel');
    if (!panel || !this._panelOpen) return;
    if (panel.contains(document.activeElement)) return;
    const current = panel.querySelector('[aria-current="page"]');
    (current || focusablesIn(panel)[0] || panel).focus({preventScroll: true});
  }

  drillBack() {
    const id = this._drillId;
    if (!id) return false;
    this.setDrill('', 'user');
    this.focusAfterRender(`[data-sf-menu-drill="${CSS.escape(id)}"]`);
    return true;
  }

  // After each drawing: the reflected state, the rules' console lines and
  // sf-menu-layout for a change that is not the first drawing (section 8).
  syncView() {
    const view = this._view;
    if (!view) return;
    reflectMenuView(this, view);
    noteMenuResolution(this, view.resolved, 'sf-menu');
    const before = this._reportedView;
    this._reportedView = view;
    const source = this._layoutSource || 'adapt';
    this._layoutSource = '';
    if (!before || sameMenuView(before, view)) return;
    this.sfEmit('layout', {
      firstLevel: view.firstLevel,
      branches: view.branches,
      panels: view.panels,
      side: view.side,
      collapsed: view.collapsed,
      resolved: [...view.resolved],
      source,
    });
  }

  // The id of the item that is the current page, or null.
  get currentId() {
    const here = globalThis.location;
    return currentItemId(this.menuItems, {
      current: this.getProp('current'),
      pathname: here?.pathname || '',
      hash: here?.hash || '',
      base: here?.href || '',
      fromLocation: this.currentFromLocation,
    });
  }

  // The ids of the open branches, outermost first.
  get openIds() {
    this.syncMode();
    return [...openBranches(this.treeItems, this._openState, this.currentId, !this.flyouts)];
  }

  isOpen(id) {
    return this.openIds.includes(String(id));
  }

  item(id) {
    return findItem(this.treeItems, id);
  }

  // The actions open, close and toggle {id} and close-all (§4.4): each
  // answers an outcome, applied or refused with a reason.
  open(id) {
    return this.setOpen(itemArgument(id), true, 'method');
  }

  close(id) {
    return this.setOpen(itemArgument(id), false, 'method');
  }

  toggle(id) {
    const key = itemArgument(id);
    return this.setOpen(key, !this.isOpen(key), 'method');
  }

  // Closes every open panel of a row and the panel of a collapsed menu; the
  // groups of a column keep their state.
  closeAll() {
    const flyouts = this.flyouts ? this.closeFlyouts('method') : false;
    const panel = this.setPanelOpen(false, 'method');
    return flyouts || panel ? {outcome: 'applied'} : {outcome: 'refused', reason: 'already'};
  }

  // A row's open panels are one chain: opening a branch closes every panel
  // that is not above it, closing one closes the panels inside it. A column's
  // groups open and close each on its own. A disabled branch is not opened or
  // closed by the person. Answers an outcome: applied, or refused with
  // unknown (no such branch), disabled, fixed or already; a rail root opens
  // its flyout instead (C436 R7).
  setOpen(id, open, source = 'method') {
    const item = this.item(id);
    if (!item || !item.children.length) return {outcome: 'refused', reason: 'unknown'};
    // A rail root opens its flyout (R7; appearance="rail" opened none before).
    if (this.railFlyouts && this.menuItems.some((top) => top.id === item.id)) {
      if (Boolean(open) === (this._flyoutId === item.id)) return {outcome: 'refused', reason: 'already'};
      this.setFlyout(open ? item.id : '', source);
      return {outcome: 'applied'};
    }
    // A group that is not collapsible, or a group a row does not draw, stays
    // as it is.
    if (item.group && (!item.collapsible || !this.groupsDrawn)) return {outcome: 'refused', reason: 'fixed'};
    if (item.disabled && source === 'user') return {outcome: 'refused', reason: 'disabled'};
    // Any decision on a branch (a press, a key, a method or a rest that ran)
    // drops the rests still pending on it: a branch Escape closed under a
    // resting mouse stays closed until the pointer comes back.
    this.clearHoverTimer(`open\u0000${item.id}`);
    this.clearHoverTimer(`close\u0000${item.id}`);
    const before = new Set(this.openIds);
    if (before.has(item.id) === Boolean(open)) return {outcome: 'refused', reason: 'already'};
    const after = new Set(before);
    if (this.flyouts) {
      const above = new Set(pathTo(this.treeItems, item.id) || []);
      for (const other of before) if (!above.has(other)) after.delete(other);
      if (open) after.add(item.id);
    } else if (open) {
      after.add(item.id);
    } else {
      after.delete(item.id);
    }
    return this.applyOpen(before, after, source, item.id)
      ? {outcome: 'applied'}
      : {outcome: 'refused', reason: 'already'};
  }

  closeFlyouts(source) {
    const before = new Set(this.openIds);
    if (!before.size) return false;
    return this.applyOpen(before, new Set(), source, null);
  }

  applyOpen(before, after, source, asked) {
    const changed = [];
    walkItems(this.treeItems, (one) => {
      if (one.children.length && before.has(one.id) !== after.has(one.id)) changed.push(one);
    });
    if (!changed.length) return false;
    for (const one of changed) this._openState.set(one.id, after.has(one.id));
    this.requestComponentUpdate('open');
    // The branch asked for first, then the ones it closed, innermost first.
    const depth = (one) => (pathTo(this.treeItems, one.id) || []).length;
    changed.sort((a, b) => (a.id === asked ? -1 : b.id === asked ? 1 : depth(b) - depth(a)));
    // sf-menu-toggle, then its old name sf-menu:toggle with the same detail
    // (aliases.json, until 2026-12-01).
    const layer = this.flyouts ? 'panel' : 'inline';
    for (const one of changed) {
      this.sfEmit('toggle', {id: one.id, open: after.has(one.id), source, item: one, layer});
    }
    return true;
  }

  // The panel of a menu shown as a button. Its event names no item: id null.
  setPanelOpen(open, source = 'method') {
    if (!this.collapsed || this._panelOpen === Boolean(open)) return false;
    this._panelOpen = Boolean(open);
    if (!this._panelOpen) this._drillId = '';
    this.requestComponentUpdate('panel');
    this.sfEmit('toggle', {id: null, open: this._panelOpen, source, item: null, layer: this.drawnView.firstLevel === 'drawer' ? 'drawer' : 'panel'});
    return true;
  }

  // A change between a row, a column and a button starts from closed panels:
  // a panel opened beside a row is not a group to keep open in a column.
  syncMode() {
    const mode = this.collapsed ? 'collapsed' : this.flyouts ? 'row' : 'column';
    if (mode === this._mode) return;
    if (this._mode) {
      this._openState.clear();
      this._panelOpen = false;
      this._drillId = '';
    }
    this._mode = mode;
  }

  // A stable element id for each item, whatever its own id holds.
  domId(id) {
    if (!this._domIds.has(id)) this._domIds.set(id, this._domIds.size + 1);
    return this._domIds.get(id);
  }

  ownControl(target, selector) {
    const control = target?.closest?.(selector);
    return control && control.closest('sf-menu') === this ? control : null;
  }

  rowItem(control) {
    return this.item(control?.closest('[data-sf-menu-item]')?.dataset.sfMenuItem);
  }

  onClick = (event) => {
    const pin = this.ownControl(event.target, '[data-sf-menu-pin]');
    if (pin) {
      this.toggleCollapsedBy('user');
      return;
    }
    if (this.ownControl(event.target, '[data-sf-menu-scrim]')) {
      this._drawerFocusBack = true;
      this.setPanelOpen(false, 'user');
      return;
    }
    const back = this.ownControl(event.target, '[data-sf-menu-back]');
    if (back) {
      this.drillBack();
      return;
    }
    const drill = this.ownControl(event.target, '[data-sf-menu-drill]');
    if (drill) {
      const id = drill.dataset.sfMenuDrill;
      this.setDrill(id, 'user');
      this.focusAfterRender('[data-sf-menu-back]');
      return;
    }
    // A rail root with children: in the rail its flyout; in the overlay the
    // overlay, with the focus on that root's row.
    const railRoot = this.ownControl(event.target, '[data-sf-menu-rail-root]');
    if (railRoot) {
      const id = railRoot.dataset.sfMenuRailRoot;
      if (this.railFlyouts) {
        const closing = this._flyoutId === id;
        this.setFlyout(closing ? '' : id, 'user');
        this.holdRailRest(closing ? id : '');
      } else if (this.drawnView.firstLevel === 'overlay') {
        this._overlayHold = false;
        this.setOverlayOpen(true, 'user');
        this.whenRendered(() => this.focusOverlayItem(id), {next: true});
      }
      return;
    }
    const panelToggle = this.ownControl(event.target, '[data-sf-menu-panel-toggle]');
    if (panelToggle) {
      this.setPanelOpen(!this._panelOpen, 'user');
      return;
    }
    const toggle = this.ownControl(event.target, '[data-sf-menu-toggle]');
    if (toggle) {
      if (!toggle.disabled) this.setOpen(toggle.dataset.sfMenuToggle, !this.isOpen(toggle.dataset.sfMenuToggle), 'user');
      return;
    }
    const link = this.ownControl(event.target, 'a[data-sf-menu-link]');
    if (link) {
      this.onNavigate(event, link);
      return;
    }
    // A link of a region's own template is the host's: following it closes
    // the region, as a menu link does.
    const regionLink = this.ownControl(event.target, '.sf-menu-region a[href]');
    if (regionLink && this.flyouts && !event.defaultPrevented) this.closeFlyouts('user');
  };

  // open-on hover (C30, the default of a row): a mouse resting on a row's
  // branch opens it after 300 ms (a region after 500 ms); once it has been
  // outside a branch and its panel for 500 ms the branch closes. Touch, a pen
  // and the keyboard go through the branch's chevron, which a press opens
  // and closes.
  hoverOpens(event) {
    return this.openOn === 'hover' && this.flyouts && event.pointerType === 'mouse';
  }

  // A first-level branch of a row that opens a region rather than a panel.
  flyoutRegion(item) {
    return Boolean(item?.region) && this.flyouts && this.menuItems.some((top) => top.id === item.id);
  }

  // The ids of the items whose rows or panels hold a node, innermost first.
  itemChain(node) {
    const chain = [];
    for (let li = node?.closest?.('[data-sf-menu-item]'); li && this.contains(li); li = li.parentElement?.closest('[data-sf-menu-item]')) {
      chain.push(li.dataset.sfMenuItem);
    }
    return chain;
  }

  hoverTimer(key, delay, run) {
    if (this._hoverTimers.has(key)) return;
    this._hoverTimers.set(key, setTimeout(() => {
      this._hoverTimers.delete(key);
      if (this.isConnected && this.flyouts) run();
    }, delay));
  }

  clearHoverTimer(key) {
    const timer = this._hoverTimers.get(key);
    if (timer === undefined) return;
    clearTimeout(timer);
    this._hoverTimers.delete(key);
  }

  // A root whose flyout a press or Escape closed while the mouse is on it
  // rests closed until the pointer has left it (GB31 return R2): the mouse
  // that stays, or moves inside the root, does not reopen what was closed.
  // A root the mouse is not on is not held.
  holdRailRest(id) {
    const root = id ? this.railList()?.querySelector(`[data-sf-menu-rail-root="${CSS.escape(id)}"]`) : null;
    this._flyRestHold = root?.matches(':hover') ? id : '';
  }

  // A rail root's flyout by a resting mouse (C436 sections 5, 7): 300 ms on
  // the root opens it, a neighbour root switches at once while one is open,
  // 300 ms outside the root and its flyout closes it. Touch and a pen never.
  railRest(event, over) {
    if (!this.railFlyouts || event.pointerType !== 'mouse') return false;
    const open = this._flyoutId;
    const inOpen = (node) => node instanceof Node && open && (this.flyoutLayer(open)?.contains(node)
      || this.railList()?.querySelector(`[data-sf-menu-rail-root="${CSS.escape(open)}"]`)?.contains(node));
    clearTimeout(this._flyRestTimer);
    this._flyRestTimer = 0;
    if (over) {
      if (inOpen(event.target)) {
        clearTimeout(this._flyCloseTimer);
        this._flyCloseTimer = 0;
        return true;
      }
      const root = event.target?.closest?.('[data-sf-menu-rail-root]');
      if (!root || !this.railList()?.contains(root) || root.disabled) return true;
      const id = root.dataset.sfMenuRailRoot;
      // A root whose flyout a press or Escape closed under the mouse rests
      // closed until the pointer has left it (GB31 return R2).
      if (!open && id === this._flyRestHold) return true;
      if (open) {
        clearTimeout(this._flyCloseTimer);
        this._flyCloseTimer = 0;
        this.setFlyout(id, 'user');
        return true;
      }
      this._flyRestTimer = setTimeout(() => {
        this._flyRestTimer = 0;
        if (this.isConnected && this.railFlyouts) this.setFlyout(id, 'user');
      }, MENU_REST_DELAY);
      return true;
    }
    if (this._flyRestHold) {
      const held = this.railList()?.querySelector(`[data-sf-menu-rail-root="${CSS.escape(this._flyRestHold)}"]`);
      if (!(event.relatedTarget instanceof Node && held?.contains(event.relatedTarget))) this._flyRestHold = '';
    }
    if (open && !inOpen(event.relatedTarget) && !this._flyCloseTimer) {
      this._flyCloseTimer = setTimeout(() => {
        this._flyCloseTimer = 0;
        const panel = this.flyoutLayer(this._flyoutId);
        if (panel?.contains(document.activeElement)) return;
        this.setFlyout('', 'user');
      }, MENU_CLOSE_GRACE.flyout);
    }
    return true;
  }

  onPointerOver = (event) => {
    if (this.railRest(event, true)) return;
    if (!this.hoverOpens(event)) return;
    const chain = new Set(this.itemChain(event.target));
    for (const key of [...this._hoverTimers.keys()]) {
      const [kind, id] = key.split('\u0000');
      if ((kind === 'close' && chain.has(id)) || (kind === 'open' && !chain.has(id))) this.clearHoverTimer(key);
    }
    const [id] = chain;
    const item = id ? this.item(id) : null;
    if (!item?.children.length || item.disabled || this.isOpen(id)) return;
    const delay = this.flyoutRegion(item) ? HOVER_REGION_OPEN_DELAY : HOVER_OPEN_DELAY;
    this.hoverTimer(`open\u0000${id}`, delay, () => this.setOpen(id, true, 'user'));
  };

  onPointerOut = (event) => {
    if (this.railRest(event, false)) return;
    if (!this.hoverOpens(event)) return;
    const next = event.relatedTarget instanceof Node && this.contains(event.relatedTarget) ? new Set(this.itemChain(event.relatedTarget)) : new Set();
    for (const key of [...this._hoverTimers.keys()]) {
      const [kind, id] = key.split('\u0000');
      if (kind === 'open' && !next.has(id)) this.clearHoverTimer(key);
    }
    for (const id of this.openIds) {
      if (next.has(id)) continue;
      this.hoverTimer(`close\u0000${id}`, HOVER_CLOSE_DELAY, () => {
        if (this.isOpen(id)) this.setOpen(id, false, 'user');
      });
    }
  };

  // The arrows of a row (WAI-ARIA disclosure navigation, the optional keys):
  // Left and Right walk the row's first level, Home and End go to its ends,
  // Down and Up open a branch and enter its panel at the first or the last
  // row; in a panel Down and Up walk its rows, Home and End go to its ends,
  // Right opens a side panel and enters it, Left closes the side panel the
  // focus is in and gives the focus back to its branch; in a region Down and
  // Up walk its links and Left and Right its columns. Tab, Enter, Space and
  // Escape are as before. A column has no arrows: it is not a tree widget.
  onKeydown = (event) => {
    if (this.searchActive && this.searchKey(event)) return;
    if (this.viewKey(event)) return;
    if (!this.flyouts || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
    const li = event.target?.closest?.('[data-sf-menu-item]');
    if (!li || !this.contains(li)) return;
    const region = event.target.closest('.sf-menu-region');
    const handled = region && li.contains(region)
      ? this.regionKey(region, event.target, key)
      : li.dataset.sfMenuLevel === '1' ? this.rowKey(li, key) : this.panelKey(li, event.target, key);
    if (handled) event.preventDefault();
  };

  // The keys of the C436 views (section 6): a rail root's flyout opens
  // inward and closes outward; a drill goes back by ArrowLeft and Escape.
  viewKey(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return false;
    const key = event.key;
    const rtl = getComputedStyle(this.querySelector(':scope > nav') || this).direction === 'rtl';
    const inward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const outward = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (this.railFlyouts) {
      const root = event.target?.closest?.('[data-sf-menu-rail-root]');
      if (root && key === inward && this.railList()?.contains(root)) {
        const id = root.dataset.sfMenuRailRoot;
        this.setFlyout(id, 'user');
        this.whenRendered(() => {
          const panel = this.flyoutLayer(id);
          panel?.querySelector('a[href], button:not(:disabled)')?.focus();
        }, {next: true});
        event.preventDefault();
        return true;
      }
      const panel = event.target?.closest?.('[data-sf-menu-flyout]');
      if (panel && this.contains(panel)) {
        if (key === outward) {
          event.preventDefault();
          this.flyoutEscape();
          return true;
        }
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          const controls = [...panel.querySelectorAll('a[href], button:not(:disabled)')].filter((node) => node.getClientRects().length && !node.closest('[hidden]'));
          const at = controls.indexOf(event.target.closest('a[href], button'));
          if (at >= 0) {
            event.preventDefault();
            controls[(at + (key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length].focus();
            return true;
          }
        }
      }
    }
    if (this._drillId && (key === outward || (key === 'Escape' && this.drawnView.firstLevel !== 'drawer'))) {
      if (event.target?.closest?.('input, textarea')) return false;
      event.preventDefault();
      if (key === 'Escape') event.stopPropagation();
      this.drillBack();
      return true;
    }
    return false;
  }

  // The control a row's item is reached by: its link, or its branch button.
  rowControl(li) {
    const row = li?.querySelector(':scope > .sf-menu-element');
    if (!row) return null;
    const control = row.matches('a[href], button') ? row : row.querySelector(':scope > a[href], :scope > button');
    return control && !control.disabled ? control : null;
  }

  // The items of one list that can be reached, in order.
  reachable(list) {
    return Array.from(list?.children || []).filter((li) => li.matches('[data-sf-menu-item]:not([hidden])') && this.rowControl(li));
  }

  // Opens a branch if it is closed, then gives the focus to the first or the
  // last control of its panel.
  enterBranch(li, last = false) {
    const id = li.dataset.sfMenuItem;
    const focusInside = () => {
      const panel = li.querySelector(':scope > .sf-menu, :scope > .sf-menu-region');
      if (!panel) return;
      const controls = panel.matches('.sf-menu-region')
        ? this.regionControls(panel)
        : this.reachable(panel).map((one) => this.rowControl(one));
      (last ? controls[controls.length - 1] : controls[0])?.focus();
    };
    if (this.isOpen(id)) {
      focusInside();
      return true;
    }
    const outcome = this.setOpen(id, true, 'user');
    if (outcome.outcome !== 'applied') return false;
    this.whenRendered(focusInside, {next: true});
    return true;
  }

  rowKey(li, key) {
    const items = this.reachable(li.parentElement);
    const at = items.indexOf(li);
    if (at < 0) return false;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      // The arrows move the way they point (1.18.1; as core/js/roving.js and
      // sf-segmented): under dir="rtl" the row's first item stands on the
      // right, so ArrowLeft goes to the next item and ArrowRight to the
      // previous one. Home and End keep the logical order.
      const rtl = getComputedStyle(this.querySelector(':scope > nav') || this).direction === 'rtl';
      const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
      this.rowControl(items[(at + (key === forward ? 1 : -1) + items.length) % items.length])?.focus();
      return true;
    }
    if (key === 'Home' || key === 'End') {
      this.rowControl(items[key === 'Home' ? 0 : items.length - 1])?.focus();
      return true;
    }
    if (!li.matches('.sf-menu-item--has-submenu')) return false;
    return this.enterBranch(li, key === 'ArrowUp');
  }

  panelKey(li, target, key) {
    const items = this.reachable(li.parentElement);
    const at = items.indexOf(li);
    if (at < 0) return false;
    // Inside the vertical-to-horizontal sense of the row: the side a panel
    // opens to is the row's inline end, mirrored in RTL.
    const rtl = getComputedStyle(this.querySelector(':scope > nav') || this).direction === 'rtl';
    const inward = rtl ? 'ArrowLeft' : 'ArrowRight';
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      this.rowControl(items[(at + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length])?.focus();
      return true;
    }
    if (key === 'Home' || key === 'End') {
      this.rowControl(items[key === 'Home' ? 0 : items.length - 1])?.focus();
      return true;
    }
    if (key === inward) {
      if (!li.matches('.sf-menu-item--has-submenu')) return false;
      return this.enterBranch(li);
    }
    // Outward from a side panel: it closes and its branch takes the focus.
    const owner = li.parentElement?.closest('[data-sf-menu-item]');
    if (!owner || owner.dataset.sfMenuLevel === '1') return false;
    this.setOpen(owner.dataset.sfMenuItem, false, 'user');
    this.focusAfterRender(`[data-sf-menu-item="${CSS.escape(owner.dataset.sfMenuItem)}"] > .sf-menu-element [data-sf-menu-toggle], [data-sf-menu-item="${CSS.escape(owner.dataset.sfMenuItem)}"] > [data-sf-menu-toggle]`);
    return true;
  }

  regionControls(region) {
    return Array.from(region.querySelectorAll('a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])'))
      .filter((node) => node.getClientRects().length > 0);
  }

  regionKey(region, target, key) {
    const controls = this.regionControls(region);
    const at = controls.indexOf(target.closest('a[href], button, [tabindex]'));
    if (at < 0 || !controls.length) return false;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      controls[(at + (key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length].focus();
      return true;
    }
    if (key === 'Home' || key === 'End') {
      controls[key === 'Home' ? 0 : controls.length - 1].focus();
      return true;
    }
    // A column is a child of the region (or of its columns' grid) that holds
    // controls: Left and Right go to the first control of the one beside.
    const columns = Array.from(region.querySelectorAll(':scope > *, :scope > .sf-menu-region-columns > *'))
      .filter((column) => !column.matches('.sf-menu-region-columns') && this.regionControls(column).length);
    const column = columns.findIndex((one) => one.contains(target));
    if (column < 0) return false;
    const rtl = getComputedStyle(region).direction === 'rtl';
    const step = (key === 'ArrowRight') !== rtl ? 1 : -1;
    this.regionControls(columns[(column + step + columns.length) % columns.length])[0]?.focus();
    return true;
  }

  // A link's own press: a cancellable sf-menu-navigate first (and its old name
  // sf-menu:navigate, one cancel for both), so a host that routes the page
  // itself prevents it and the browser does not go. A press that opens
  // another tab or window is the browser's alone.
  onNavigate(event, link) {
    if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ((link.getAttribute('target') || '_self') !== '_self') return;
    const item = this.item(link.dataset.sfMenuLink);
    if (!item) return;
    const allowed = this.sfEmit('navigate', {id: item.id, href: item.href, item});
    if (!allowed) event.preventDefault();
    // Gone to the page: nothing stays open over it.
    if (this.flyouts) this.closeFlyouts('user');
    if (this.drawnView.firstLevel === 'drawer' && this._panelOpen) this._drawerFocusBack = true;
    this.setPanelOpen(false, 'user');
    this.setOverlayOpen(false, 'user');
    this.setFlyout('', 'user');
  }

  // The row of an item in the overlay, or its first row.
  focusOverlayItem(id) {
    const overlay = this.overlayLayer();
    if (!overlay) return;
    const li = id ? overlay.querySelector(`[data-sf-menu-item="${CSS.escape(id)}"]`) : null;
    const target = (li && this.rowControl(li)) || overlay.querySelector('a[href], button:not(:disabled)');
    target?.focus();
  }

  onFocusChange = (event) => {
    this.syncSurface();
    if (this.drawnView.firstLevel !== 'overlay') return;
    const rail = this.railList();
    if (!rail?.contains(event.target)) return;
    if (this._overlayHold || this._overlayOpen) return;
    // Keyboard focus only: a mouse press opens it by its own click.
    if (!event.target.matches?.(':focus-visible')) return;
    const id = event.target.closest('[data-sf-menu-item]')?.dataset.sfMenuItem || '';
    this.setOverlayOpen(true, 'user');
    this.whenRendered(() => this.focusOverlayItem(id), {next: true});
  };

  // Focus that leaves the element closes a row's panels (WAI-ARIA disclosure
  // navigation); focus that leaves the page keeps them.
  onFocusOut = (event) => {
    const next = event.relatedTarget;
    if (next instanceof Node && !this.contains(next) && this.flyouts) this.closeFlyouts('user');
    // The overlay closes when the focus leaves it (Tab out of the menu, or
    // back to the rail); the rail stays closed until the focus has left it.
    const overlay = this.overlayLayer();
    const rail = this.railList();
    if (this._overlayOpen && overlay?.contains(event.target) && !(next instanceof Node && overlay.contains(next))) {
      // A press that only moved focus to the overlay's own body keeps it.
      if (!(next === null && overlay.matches(':hover'))) {
        if (next instanceof Node && rail?.contains(next)) this._overlayHold = true;
        this.setOverlayOpen(false, 'user');
      }
    }
    if (rail?.contains(event.target) && !(next instanceof Node && (rail.contains(next) || overlay?.contains(next)))) this._overlayHold = false;
    if (this._flyoutId && !(next instanceof Node && this.contains(next)) && next !== null) this.setFlyout('', 'user');
    queueMicrotask(() => this.syncSurface());
  };

  // A row's open panel is a surface over the page; the panel of a button is
  // one while the focus is in it. Either holds the shared open-surface mark,
  // so a drawer or a modal behind it stands back on Escape, and takes Escape
  // only as the innermost open layer.
  syncSurface() {
    const flyoutOpen = this.flyouts && this.openIds.length > 0;
    // The phone's drawer is a layer of the stack itself (C436): the button's
    // panel mark is not held over it.
    const panel = this.panelOpen && this.drawnView.firstLevel !== 'drawer' && this.contains(document.activeElement);
    this.holdSurface(this.isConnected && (flyoutOpen || panel || this._escapeTaken));
  }

  holdSurface(hold) {
    if (hold === this._holding) return;
    this._holding = hold;
    // A press outside comes from the layer stack's one listener, while the
    // menu is the top layer (§19.3).
    holdOpenSurfaceMark(this, hold, {onOutsidePress: this.onOutsidePress});
    if (hold) {
      document.addEventListener('keydown', this.onDocumentKeydown, true);
    } else {
      document.removeEventListener('keydown', this.onDocumentKeydown, true);
    }
  }

  // Escape closes the innermost open panel only -- the deepest open panel of
  // a row, the one the focus is in first, else the panel of the button -- and
  // gives the focus back to the button that opened it.
  onDocumentKeydown = (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !isTopOpenSurface(this)) return;
    // The drawer is a layer of the stack: its Escape steps back out of a
    // drill first, then closes it (C436 section 9).
    if (this.drawnView.firstLevel === 'drawer') return;
    // The mark stays up until the press has reached every listener: the
    // re-render after closing runs between two of them, and a drawer reading
    // only the mark would otherwise close on the press that closed the panel.
    this._escapeTaken = true;
    setTimeout(() => {
      this._escapeTaken = false;
      this.syncSurface();
    });
    const innermost = this.innermostOpen();
    if (innermost) {
      event.preventDefault();
      event.stopPropagation();
      this.setOpen(innermost.id, false, 'user');
      this.focusAfterRender(`[data-sf-menu-toggle="${CSS.escape(innermost.id)}"]`);
      return;
    }
    if (this.panelOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.setPanelOpen(false, 'user');
      this.focusAfterRender('[data-sf-menu-panel-toggle]');
    }
  };

  // Outside the menu: the stack has checked that already.
  onOutsidePress = () => {
    if (this.flyouts) this.closeFlyouts('user');
  };

  innermostOpen() {
    if (!this.flyouts) return null;
    const open = new Set(this.openIds);
    if (!open.size) return null;
    const depth = (id) => (pathTo(this.treeItems, id) || []).length;
    const focused = document.activeElement;
    const ids = [...open].sort((a, b) => depth(b) - depth(a));
    const withFocus = ids.find((id) => this.querySelector(`[data-sf-menu-item="${CSS.escape(id)}"]`)?.contains(focused));
    // The deepest open panel the focus is in or under, else the deepest.
    const deepest = ids[0];
    const chosen = withFocus && depth(withFocus) >= depth(deepest) ? withFocus : deepest;
    return this.item(chosen);
  }

  focusAfterRender(selector) {
    this.whenRendered(() => this.querySelector(selector)?.focus(), {next: true});
  }

  focusDelegate() {
    return this.querySelector('[data-sf-menu-panel-toggle], a[href], button:not(:disabled)');
  }

  // search (C30 amended 2026-11-09, R071 a): a column only -- a row keeps a
  // search button in its header.
  get searchActive() {
    return Boolean(this.search) && !this.flyouts && !this.railDrawn;
  }

  get searchQuery() {
    return this.searchActive ? this._query.trim() : '';
  }

  // The items the field leaves, or null while it is empty.
  searchResult() {
    const query = this.searchQuery;
    if (!query) return null;
    const all = this.menuItems;
    return filterItems(this.groupsDrawn ? all : withoutGroups(all), query);
  }

  searchField() {
    return this.querySelector('[data-sf-menu-search] input');
  }

  onSearchInput = (event) => {
    const field = event.target;
    if (!this.searchActive || field?.localName !== 'input' || !field.closest?.('[data-sf-menu-search]')) return;
    if (field.value === this._query) return;
    this._query = field.value;
    this.requestComponentUpdate('search');
    const result = this.searchResult();
    this.sfEmit('search', {query: this.searchQuery, count: result ? result.count : 0});
  };

  setQuery(value) {
    const field = this.searchField();
    if (field) field.value = value;
    if (value === this._query) return;
    this._query = value;
    this.requestComponentUpdate('search');
    const result = this.searchResult();
    this.sfEmit('search', {query: this.searchQuery, count: result ? result.count : 0});
  }

  // The rows a person walks with the arrows from the field: each row's own
  // control -- its link, its branch button, a group's heading button -- not
  // a split row's chevron.
  searchRows() {
    const list = this.querySelector(':scope > nav > ul.sf-menu');
    if (!list || list.hidden) return [];
    return [...list.querySelectorAll('.sf-menu-element:is(a[href], button), .sf-menu-element > a.sf-menu-element-wrap[href], button.sf-menu-group-heading')]
      .filter((control) => !control.disabled && !control.closest('[hidden]'));
  }

  // Down from the field enters the first result, Down and Up walk the
  // results, Up from the first gives the focus back to the field; Escape in
  // the field clears it, in the results goes back to the field.
  searchKey(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return false;
    const key = event.key;
    if (!['ArrowDown', 'ArrowUp', 'Escape'].includes(key)) return false;
    const field = this.searchField();
    if (!field) return false;
    const inField = event.target === field;
    if (inField) {
      if (key === 'Escape') {
        if (!field.value) return false;
        event.preventDefault();
        event.stopPropagation();
        this.setQuery('');
        return true;
      }
      if (key === 'ArrowDown') {
        const first = this.searchRows()[0];
        if (!first) return false;
        event.preventDefault();
        first.focus();
        return true;
      }
      return false;
    }
    const rows = this.searchRows();
    const at = rows.indexOf(event.target);
    if (at === -1) return false;
    event.preventDefault();
    if (key === 'Escape') {
      event.stopPropagation();
      field.focus();
    } else if (key === 'ArrowDown') {
      rows[Math.min(at + 1, rows.length - 1)].focus();
    } else if (at === 0) {
      field.focus();
    } else {
      rows[at - 1].focus();
    }
    return true;
  }

  // The words that match, highlighted without touching the markup (the CSS
  // Custom Highlight API): ::highlight(sf-menu-match) draws them with the
  // Framework's mark colour. The highlight is shared by every sf-menu on the
  // page; each keeps its own ranges in it.
  syncSearchHighlight() {
    const query = foldWords(this.searchQuery).trim();
    const ranges = [];
    if (query) {
      for (const node of this.querySelectorAll(':scope > nav > ul.sf-menu :is(.sf-menu-element-text, .sf-menu-group-label)')) {
        // The words are a text node between the template's markers.
        for (const words of node.childNodes) {
          if (words.nodeType !== 3) continue;
          const folded = foldWords(words.data);
          let at = folded.indexOf(query);
          while (at !== -1) {
            const range = document.createRange();
            range.setStart(words, at);
            range.setEnd(words, at + query.length);
            ranges.push(range);
            at = folded.indexOf(query, at + query.length);
          }
        }
      }
    }
    this.setMatchRanges(ranges);
  }

  setMatchRanges(ranges) {
    const registry = globalThis.CSS?.highlights;
    const Kind = globalThis.Highlight;
    if (!registry || typeof Kind !== 'function') return;
    let highlight = registry.get('sf-menu-match');
    if (!highlight && ranges.length) {
      highlight = new Kind();
      registry.set('sf-menu-match', highlight);
    }
    if (!highlight) return;
    for (const range of this._matchRanges) highlight.delete(range);
    for (const range of ranges) highlight.add(range);
    this._matchRanges = ranges;
    if (!highlight.size) registry.delete('sf-menu-match');
  }

  // A box that scrolls says so with sf-menu--scroll -- a box with a border
  // draws the path's line one pixel inside it then, as the border area is
  // clipped (R084) -- and with sf-menu--scrollbar when its scrollbar takes
  // room: a column gives the scrollbar its end padding back (C07). A row's panel scrolls only when it does not fit; else nothing
  // clips the line on its border.
  syncScroll(box, panel = false) {
    if (!box?.isConnected) return;
    if (panel) box.style.overflowY = 'visible';
    const over = box.scrollHeight > box.clientHeight + 1;
    if (panel) box.style.overflowY = over ? 'auto' : 'visible';
    const style = getComputedStyle(box);
    const scrolls = over && (panel || ['auto', 'scroll'].includes(style.overflowY));
    const bar = box.offsetWidth - box.clientWidth - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
    box.classList.toggle('sf-menu--scroll', scrolls);
    box.classList.toggle('sf-menu--scrollbar', scrolls && bar > 0.5);
  }

  watchColumnScroll() {
    const list = this.flyouts ? null : this.querySelector(':scope > nav > ul.sf-menu');
    if (this._scrollWatched === list) {
      if (list) this.syncScroll(list);
      return;
    }
    this._scrollObserver?.disconnect();
    this._scrollWatched = list;
    if (!list || typeof ResizeObserver === 'undefined') return;
    this._scrollObserver = new ResizeObserver(() => this.syncScroll(list));
    this._scrollObserver.observe(list);
    this.syncScroll(list);
  }

  // A row's panels are placed by the Framework's geometry, as the class menu
  // places them: the first level below its item, deeper ones to the inline
  // end; both flip and shift inside the viewport instead of overflowing it.
  // Below md (a phone, R179) a row has no room for side panels: the levels
  // under the first panel open in place inside it, as a column's do (C30:
  // the phone's tree, no drill-in), so nothing stands outside the viewport
  // or over its own chain.
  syncAnchors() {
    const wanted = new Set();
    const inPlace = this._narrow;
    if (this.flyouts) {
      for (const id of this.openIds) {
        const row = this.querySelector(`[data-sf-menu-item="${CSS.escape(id)}"]`);
        const submenu = row?.querySelector(':scope > ul.sf-menu, :scope > .sf-menu-region');
        if (!submenu || submenu.hidden) continue;
        const side = row.dataset.sfMenuLevel !== '1' && !submenu.matches('.sf-menu-region');
        if (side && inPlace) {
          if (this._anchors.has(submenu)) this.releaseAnchor(submenu);
          submenu.setAttribute('data-sf-menu-in-place', '');
          delete submenu.dataset.sfSide;
          continue;
        }
        submenu.removeAttribute('data-sf-menu-in-place');
        wanted.add(submenu);
        const current = this._anchors.get(submenu);
        if (current) {
          current.anchor.update();
          this.syncScroll(submenu, true);
          continue;
        }
        const saved = ['min-width', 'overflow-y'].map((name) => [name, submenu.style.getPropertyValue(name), submenu.style.getPropertyPriority(name)]);
        submenu.style.overflowY = 'auto';
        let anchor;
        if (submenu.matches('.sf-menu-region')) {
          // A region is as wide as the header the row stands in -- else the
          // row's own nav -- and opens under it.
          const header = this.closest('.sf-site-header, header') || this.querySelector(':scope > nav') || row;
          anchor = anchorFloating(header, submenu, {side: 'block-end', align: 'start', offset: 0, matchWidth: true, fitHeight: true, onPosition: () => this.syncScroll(submenu, true)});
        } else if (row.dataset.sfMenuLevel === '1') {
          // min-inline-size: 100% would resolve against the viewport once fixed.
          submenu.style.minWidth = `${row.getBoundingClientRect().width}px`;
          // It stands the gap under the header's edge, not under the row:
          // sf-header-site says how far its edge is below the row
          // (--sf-site-header--edge), so the current section's line on that
          // edge stays in sight while the panel is open (C30, R060).
          anchor = anchorFloating(row, submenu, {side: 'block-end', align: 'start', offset: 'calc(var(--sf-site-header--edge, calc(var(--sf-px) * 0)) + var(--sf-space-1\\/4))', fitHeight: true,
            onPosition: () => this.syncScroll(submenu, true)});
        } else {
          // A side panel stands beside the panel its row is in, not over it:
          // past that panel's own edge (its padding and border) by the gap
          // between panels, its first row level with the row that opened it.
          // Its side is the chain's: the first side level takes the side
          // with room for every level still under it, and the levels under
          // it keep that side, so no level opens back over its own chain
          // (no zig-zag at the window's edge). Only a level that has no room
          // on that side at all turns over. The chevron stays › (R059).
          const panel = row.parentElement;
          submenu.style.minWidth = `${row.getBoundingClientRect().width}px`;
          const outer = panel.getBoundingClientRect();
          const box = row.getBoundingClientRect();
          const own = getComputedStyle(submenu);
          const gap = positioning().resolveLength('var(--sf-space-1\\/4)', this);
          const inherited = panel.dataset.sfSide;
          let side = 'inline-end';
          if (inherited === 'inline-start' || inherited === 'inline-end') {
            side = inherited;
          } else {
            const width = submenu.getBoundingClientRect().width + gap;
            const needed = width * panelDepth(this.item(id));
            const rtl = getComputedStyle(this).direction === 'rtl';
            const right = document.documentElement.clientWidth - outer.right;
            const left = outer.left;
            const [after, before] = rtl ? [left, right] : [right, left];
            side = after >= needed || after >= before ? 'inline-end' : 'inline-start';
          }
          submenu.dataset.sfSide = side;
          anchor = anchorFloating(row, submenu, {
            side, align: 'start', fitHeight: true,
            offset: Math.max(outer.right - box.right, box.left - outer.left) + gap,
            alignmentOffset: -((parseFloat(own.paddingTop) || 0) + (parseFloat(own.borderTopWidth) || 0)),
            // The height it is given is known once placed: a panel cut to
            // the window scrolls, and its path line steps inside (R084).
            onPosition: () => this.syncScroll(submenu, true),
          });
        }
        this._anchors.set(submenu, {anchor, saved});
        this.syncScroll(submenu, true);
      }
    }
    for (const submenu of [...this._anchors.keys()]) if (!wanted.has(submenu)) this.releaseAnchor(submenu);
    if (!inPlace || !this.flyouts) {
      for (const submenu of this.querySelectorAll('ul.sf-menu[data-sf-menu-in-place]')) submenu.removeAttribute('data-sf-menu-in-place');
    }
  }

  releaseAnchor(submenu) {
    const current = this._anchors.get(submenu);
    if (!current) return;
    current.anchor.stop();
    for (const [name, value, priority] of current.saved) {
      if (value) submenu.style.setProperty(name, value, priority);
      else submenu.style.removeProperty(name);
    }
    this._anchors.delete(submenu);
  }

  // A row that does not fit the width it is given becomes the button; it is
  // a row again once the width it needed is there.
  // The width the phone's step is read on. A row in sf-header-site reads the
  // bar's own width: the bar collapses on it (a container condition), and a
  // row that read the window instead stayed a wide row of «Ещё» in a bar
  // narrower than the window -- a column, a card, an example frame -- where
  // its «Меню» branch ran over the bar's actions (C104). Elsewhere the window.
  readNarrow() {
    const frame = this.closest?.('.sf-site-header');
    const width = frame?.getBoundingClientRect?.().width;
    if (frame && width > 0) {
      const rem = Number.parseFloat(globalThis.getComputedStyle?.(document.documentElement).fontSize) || 16;
      return width < Number.parseFloat(BREAKPOINTS.md) * rem;
    }
    return this._narrowMedia?.matches === true;
  }

  // The bar the row stands in, watched while it is there: the menu is placed
  // into the bar's nav after the bar draws, so each drawing looks again.
  watchFrame() {
    const frame = this.closest?.('.sf-site-header') || null;
    if (frame === this._frame) return;
    this._frameObserver?.disconnect();
    this._frameObserver = null;
    this._frame = frame;
    if (frame && typeof ResizeObserver !== 'undefined') {
      this._frameObserver = new ResizeObserver(() => this._onNarrow?.());
      this._frameObserver.observe(frame);
    }
    this._onNarrow?.();
  }

  observeWidth() {
    this.watchFrame();
    const nav = this.querySelector(':scope > nav.sf-smart-menu');
    if (!nav || typeof ResizeObserver === 'undefined') return;
    if (this._observed !== nav) {
      this._resizeObserver?.disconnect();
      this._resizeObserver = new ResizeObserver(() => this.measureFit());
      this._resizeObserver.observe(nav);
      this._observed = nav;
    }
    this.measureFit();
  }

  // The bar the row stands in, when it lays the row out itself: an
  // sf-header-site with collapse auto (C371, C372) measures its own row and
  // gives way in its order -- tools, then this row's items into «Ещё», then
  // the menu button -- so the row's measure goes through it, and it asks the
  // row back with the room it has decided (measureFit({driven: true})). One
  // decision, before the paint, in the observer that saw the width change.
  rowHost() {
    const host = this._frame?.parentElement;
    return host && typeof host.drivesRow === 'function' && host.drivesRow(this) ? host : null;
  }

  measureFit({driven = false} = {}) {
    const nav = this._observed;
    if (!nav?.isConnected) return;
    if (this.moreActive) {
      const host = driven ? null : this.rowHost();
      if (host) {
        host.fitRow();
        return;
      }
      this.measureOverflow(nav, {driven});
      return;
    }
    if (this._overflowHidden.length) this.setOverflowHidden([]);
    if (!this.collapseOnPhone || !this._narrow) {
      if (this._autoCollapsed) {
        this._autoCollapsed = false;
        this.requestComponentUpdate('collapse');
      }
      return;
    }
    const width = nav.clientWidth;
    if (!this._autoCollapsed) {
      const list = nav.querySelector(':scope > ul.sf-menu');
      const needed = list ? list.scrollWidth : 0;
      if (needed > width + 1) {
        this._neededWidth = needed;
        this._autoCollapsed = true;
        this.requestComponentUpdate('collapse');
      }
    } else if (width >= this._neededWidth) {
      this._autoCollapsed = false;
      this.requestComponentUpdate('collapse');
    }
  }

  // The row as it would be drawn whole: each first-level item's width --
  // every item and «Ещё» shown for the measure, in the same task, so nothing
  // is painted -- the gap, the room, the item that must stay (the section
  // that holds the current page, unless keep-current is false) and the
  // width of the whole row with the nav's own edges. null when the row has
  // no list or no «Ещё» yet.
  measureRow(nav) {
    const list = nav?.querySelector(':scope > ul.sf-menu');
    const more = list?.querySelector(':scope > .sf-menu-item--more');
    if (!list || !more) return null;
    const tops = Array.from(list.children).filter((li) => li !== more && li.matches('[data-sf-menu-item], [data-sf-menu-placeholder]'));
    const was = [...tops, more].map((li) => li.hidden);
    for (const li of [...tops, more]) li.hidden = false;
    // Layout boxes (layoutWidth): a row under a transformed ancestor (a
    // scaled preview) reads the widths it is laid out at, not its screen's.
    const widths = tops.map((li) => layoutWidth(li));
    const moreWidth = layoutWidth(more);
    [...tops, more].forEach((li, at) => {
      li.hidden = was[at];
    });
    const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    const ids = tops.map((li) => li.dataset.sfMenuItem || li.dataset.sfMenuPlaceholder);
    const currentId = this.currentId;
    const above = currentId ? [currentId, ...(pathTo(this.menuItems, currentId) || [])] : [];
    // keep-current false: the current section leaves the row in its turn,
    // and «Ещё» holding it says so (its mark and its name).
    const keep = this.keepCurrent === false ? -1 : ids.findIndex((id) => above.includes(id));
    // The room in fractional pixels (the row engine's rowRoom; clientWidth
    // is a whole pixel, the C54 return), the arithmetic the shared engine's
    // (fitRow, owner decision C155 (1)).
    const room = layoutRowRoom(nav);
    const edges = layoutWidth(nav) - room;
    const whole = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1) + edges;
    // The narrowest row that still is a row: the item that stays (the
    // current section, else the first) beside «Ещё», with the nav's edges.
    // Narrower than that, nothing but «Ещё» is left: the bar's menu button
    // is the place then (sf-header-site collapse auto, C371).
    const first = widths.length ? widths[keep >= 0 ? keep : 0] : 0;
    const least = widths.length > 1 ? first + gap + moreWidth + edges : whole;
    return {widths, moreWidth, gap, ids, keep, room, whole, least};
  }

  // What the row asks of the place it stands in: whole, the width of every
  // item side by side; least, the narrowest row with one item and «Ещё». The
  // bar that lays the row out (rowHost) reads it, in the same task as its
  // own measure. null while the row is not drawn as a row with «Ещё».
  rowNeeds() {
    const nav = this._observed;
    if (!this.moreActive || !nav?.isConnected) return null;
    const row = this.measureRow(nav);
    return row ? {whole: row.whole, least: row.least} : null;
  }

  // overflow more (priority+, C30, C371): the items that do not fit leave
  // the row from its end; the section that holds the current page stays
  // while it fits beside «Ещё» -- it changes places with the last shown one.
  // sf-menu-overflow says which left, and whether any item is left (fits),
  // each time that changes.
  measureOverflow(nav, {driven = false} = {}) {
    const row = this.measureRow(nav);
    if (!row) return;
    const {widths, moreWidth, gap, ids, keep, room, whole} = row;
    // The width of the whole row, every item shown and no «Ещё», with the
    // nav's own edges: the room the row asks. The nav's width is the room it
    // is given (contain: inline-size), so as content it is nothing; a place
    // that sizes the nav from its content -- sf-header-site's centred nav --
    // reads this instead (--sf-menu--row-size) and gives the row that much
    // while it fits. It does not change with the items that left, so the
    // row's own measure stays the room it is given (Docara, 2026-11-18).
    const rowSize = `${Math.ceil(whole)}px`;
    if (nav.style.getPropertyValue('--sf-menu--row-size') !== rowSize) nav.style.setProperty('--sf-menu--row-size', rowSize);
    const stays = new Set(fitRow(widths, moreWidth, room, gap, keep));
    this.setOverflowHidden(ids.filter((_, at) => !stays.has(at)), nav.clientWidth, driven);
  }

  setOverflowHidden(hidden, width, driven = false) {
    if (hidden.length === this._overflowHidden.length && hidden.every((id, at) => id === this._overflowHidden[at])) return;
    // A row in a box that takes its width from its content (a header not yet
    // drawn, a shrink-to-fit cell) gets wider when items leave it and
    // narrower when they come back: going straight back to the set it just
    // left, sooner than a frame or two, is that loop -- the row keeps the
    // set with more items under «Ещё» until its width changes on its own.
    // A row its bar lays out (driven) is given its room by the bar's own
    // decision, never by its content: no loop to guard, and the guard would
    // keep a set the bar has already left.
    const key = hidden.join('\u0000');
    const now = typeof performance === 'undefined' ? Date.now() : performance.now();
    const flip = this._overflowFlip;
    if (!driven && flip && flip.back === key && now - flip.at < 100 && hidden.length < this._overflowHidden.length) return;
    // The other way round: a set with fewer items under «Ещё» that bounced
    // straight back (the row narrowed once they were shown) does not hold at
    // the width it was measured at; a later measure at that same width (a
    // panel opening re-draws the row) keeps the row as it is, and the open
    // panel stays.
    const loop = this._overflowLoop;
    if (!driven && loop && loop.key === key && width !== undefined && loop.width === width) return;
    if (!driven && flip && flip.back === key && now - flip.at < 100 && hidden.length > this._overflowHidden.length) {
      this._overflowLoop = {key: this._overflowHidden.join('\u0000'), width: flip.width};
    }
    this._overflowFlip = {back: this._overflowHidden.join('\u0000'), at: now, width};
    // A panel open over the row was placed for the row as it was.
    if (this.flyouts) this.closeFlyouts('method');
    this._overflowHidden = hidden;
    this.requestComponentUpdate('overflow');
    const all = withoutGroups(this.menuItems).length;
    this.sfEmit('overflow', {hidden: [...hidden], fits: hidden.length < all || all === 0});
  }

  afterRender(callback) {
    if (typeof callback === 'function') return super.afterRender(callback);
    this.syncAnchors();
    this.observeWidth();
    this.syncSurface();
    this.watchColumnScroll();
    this.syncSearchHighlight();
    this.syncLayers();
    this.syncView();
    return undefined;
  }

  templateContext() {
    const props = this.getPropsContext();
    // The view first (C436 section 4), reflected before the paint so the
    // sheet draws the same frame the template does.
    const view = this.currentView();
    this._view = view;
    reflectMenuView(this, view);
    if (view.firstLevel !== 'overlay') this._overlayOpen = false;
    if (!(view.firstLevel === 'rail' && view.branches === 'flyout')) this._flyoutId = '';
    if (view.branches !== 'drill') this._drillId = '';
    this.syncMode();
    const all = this.menuItems;
    const result = this.searchResult();
    const items = result ? result.items : this.groupsDrawn ? all : withoutGroups(all);
    const currentId = this.currentId;
    const tree = this.treeItems;
    const moreActive = this.moreActive;
    const selector = this.collapse === 'narrow' && this.collapsed;
    const adapts = this.adaptSteps(view);
    // The glyphs a later state draws -- the drill's «Назад», the pin
    // button's other form -- are asked of the icon subset with the first
    // drawing, among the page's first icons, so the font holds them when
    // that state is drawn: asked when the row appeared, the glyph came a
    // third of a second after it (GB22 acceptance note N3).
    preloadControlIcons(this, this.laterGlyphs());
    return this.createTemplateContext({
      ...props,
      component: this,
      // The host's path id (§7.1.1, simai/ui-source#41): <path>--list and
      // <path>--menu-<n>, n the item's place in this element's own map.
      id: partId(instancePath(this, {kind: 'sf-menu'})),
      items,
      // While the field holds words, the branches that lead to a match are
      // open and the others closed, whatever the person had opened.
      open: result ? result.open : new Set(this.openIds),
      currentId,
      // The branches above the current page: a closed one draws the bar (C23).
      holding: new Set(currentId ? pathTo(tree, currentId) || [] : []),
      // overflow more: the first-level items that left the row (drawn there
      // as placeholders) and the «Ещё» branch that holds them.
      hidden: new Set(moreActive ? this._overflowHidden : []),
      moreItem: moreActive ? tree[tree.length - 1] : null,
      moreShown: moreActive && this._overflowHidden.length > 0,
      moreId: MORE_ID,
      // «Ещё» holding the current page says so in its name (C371, with
      // keep-current false or a current section too wide to stay).
      holdsCurrentName: (label) => `${label}, ${this.sfWord('holds-current')}`,
      regionContent: (name) => this.regionNodes(name),
      // collapse narrow: the button is a selector showing the current item.
      selector,
      selectedItem: selector && currentId ? findItem(all, currentId) : null,
      statusWord: (status) => this.sfWord(`status-${status}`),
      // A split row's chevron is named after its section: «Каталог: подразделы».
      subsectionsName: (label) => `${label}: ${this.sfWord('subsections')}`,
      indicator: this.indicator,
      bordered: this.bordered,
      search: this.searchActive,
      searchPlaceholder: this.getAttribute('search-placeholder') || this.sfWord('search-placeholder'),
      searchEmpty: Boolean(result) && result.items.length === 0,
      searchEmptyWords: this.sfWord('search-empty'),
      // No items yet: the loading line or the failure of the first read.
      blankState: this.blankState(all),
      searchStatus: result ? (result.items.length ? this.sfWord('search-found', {count: result.count}) : this.sfWord('search-empty')) : '',
      newTabWords: this.sfWord('new-tab'),
      flyouts: this.flyouts,
      collapsed: this.collapsed,
      panelOpen: this.panelOpen,
      rail: this.railDrawn,
      appearance: this.legacyRail ? 'navigation' : this.appearance,
      legacyRail: this.legacyRail,
      view,
      // The column an overlay or a drawer draws: every item, groups too.
      columnItems: result ? result.items : all,
      hosted: this.hosted,
      overlay: view.firstLevel === 'overlay',
      overlayOpen: this._overlayOpen,
      railFlyouts: view.firstLevel === 'rail' && view.branches === 'flyout',
      nameTips: view.firstLevel === 'rail',
      flyoutId: this._flyoutId,
      drill: view.branches === 'drill',
      drillId: this._drillId,
      drillItem: this._drillId ? findItem(all, this._drillId) : null,
      drawer: view.firstLevel === 'drawer' && !this.hosted,
      rowIcons: view.icons,
      letters: view.letters,
      backWords: this.sfWord('back'),
      pin: this.pinShown ? {
        pressed: view.collapsed,
        expanded: view.firstLevel === 'expanded',
        label: this.sfWord(view.firstLevel === 'expanded' ? 'pin-collapse' : 'pin-expand'),
      } : null,
      side: view.side,
      adapts,
      // A column that becomes the overlay rail at the tablet step (R10)
      // prints that rail for the static markup's tablet rule (section 10):
      // the rows and the pin as the element draws them at that step.
      // Printed only: the snapshot's boot asks for it (printStandIns), a live
      // page never does, so the live element's rows are its own alone.
      tablet: adapts.includes('tablet') && globalThis.SF_BOOT_CONFIG?.printStandIns === true ? this.tabletRail(all, view) : null,
      label: this.getAttribute('aria-label') || this.getProp('label') || this._childLabel,
      toggleLabel: this.getAttribute('toggle-label') || this.sfWord('toggle-label'),
      domId: (id) => this.domId(id),
      rootClass: this.getRootClass(),
    });
  }

  // A region's template (<template slot="region-<name>">), stamped once: the
  // region keeps its nodes from one render to the next.
  regionNodes(name) {
    if (!name) return null;
    if (this._regionNodes.has(name)) return this._regionNodes.get(name);
    const nodes = this._slotTemplates.get(`region-${name}`) || [];
    if (!nodes.length) return null;
    const stamped = nodes.map((node) => node.cloneNode(true));
    this._regionNodes.set(name, stamped);
    return stamped;
  }

  template() {
    return renderMenuTemplate(this.templateContext());
  }
}

SfSmartMenu.define('sf-menu');

export {SfSmartMenu};
