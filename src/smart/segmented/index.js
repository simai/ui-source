import SfBaseElement from '../../core/js/smart-base';
import { elementFromManifest } from '../../core/js/element-manifest';
import { renderButtonGroupTemplate } from './js/templates/default';
import { resolveControlSpacing } from '../../core/js/control-spacing';
import { noteDeprecated } from '../../core/js/deprecations.js';
import { bindFormReset } from '../../component/form-reset-helper';
import { FormField } from '../helpers/form-field';
import { instancePath, partId } from '../../core/js/instance-path.js';
import { preloadControlIcons } from '../helpers/cycle';
import { layoutHeight, layoutWidth } from '../../core/js/overflow-row.js';
import { onFacesReady } from '../../core/js/faces-ready.js';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// The theme switch's own words -- the three Loader preferences, and the
// group's name when the page gives none -- are lang/<locale>.json runtime.
const THEME_PREFERENCES = ['system', 'light', 'dark'];
// The system item is a monitor, desktop_windows (owner decision D11c, docs
// review R037): brightness_auto is automatic screen brightness on Android.
const THEME_ICONS = { system: 'desktop_windows', light: 'light_mode', dark: 'dark_mode' };

// A theme switch whose choice cannot move the theme says why, once per
// element (R076, as sf-button's theme-cycle): a host that draws the theme
// itself (the Loader started with theme: false, as a Docara page and its
// examples are), or no Loader. Nothing is selected and no change is sent.
function warnThemeNotOwned(host) {
  if (host.__sfThemeWarned) return;
  host.__sfThemeWarned = true;
  const reason = globalThis.SF?.Loader
    ? 'the page\'s theme belongs to its host (the Loader runs with theme: false); a host that hands the theme to the Loader makes it work (a Docara example: theme_switch=true)'
    : 'SF.Loader is absent';
  globalThis.console?.warn?.(`[SIMAI Framework] ${host.localName} theme-switch: the choice changes nothing: ${reason}.`);
}

// The Loader's theme preference: what the person chose, not the theme drawn,
// so system stays selected while the system is dark.
function themePreference() {
  const preference = globalThis.SF?.Loader?.themePreference;
  return THEME_PREFERENCES.includes(preference) ? preference : 'system';
}

// height (1.5.0, decision C27): the size's tightness steps, as on sf-button.
// A value outside the list reads as default and is said once per group.
const HEIGHTS = new Set(['low', 'default', 'high', 'highest']);
function groupHeight(host) {
  const raw = host.getAttribute('height');
  if (raw === null || raw === '') return 'default';
  const value = raw.trim().toLowerCase();
  if (HEIGHTS.has(value)) return value;
  if (!host.__sfHeightWarned) {
    host.__sfHeightWarned = true;
    globalThis.console?.warn?.(`[SIMAI Framework] sf-segmented: height="${raw}" is not a height; write low, default, high or highest (the size's steps). Read as default.`);
  }
  return 'default';
}

// spacing is deprecated (1.5.0, decision C27; journal
// attribute-segmented-spacing-to-height), as on sf-button: it keeps drawing
// the side padding until 2027-01-01 and is not turned into a height. Noted in
// SF.deprecations and said once per page in the console.
function noteSpacing(host) {
  if (!host.hasAttribute('spacing')) return;
  noteDeprecated({component: 'sf-segmented', kind: 'attribute', from: 'spacing', to: 'height', since: '2026-11-10', remove_after: '2027-01-01'});
  const root = globalThis.SF = globalThis.SF || {};
  if (root.__sfSegmentedSpacingWarned) return;
  Object.defineProperty(root, '__sfSegmentedSpacingWarned', {value: true, configurable: true});
  globalThis.console?.warn?.('[SIMAI Framework] sf-segmented: spacing is deprecated until 2027-01-01 and draws the side padding only; write height="low|default|high|highest" for the control height. See contracts/changes/journal.json (attribute-segmented-spacing-to-height).');
}

// The sizes sf-dropdown has: a track of another size keeps scrolling inside
// itself when its labels do not fit (C47 C folds only where the field can be
// as tall as the track).
const FOLD_SIZES = new Set(['1/2', '1', '2']);

function parseItems(value = []) {
  if (Array.isArray(value)) return value;

  const source = String(value || '').trim();
  if (!source) return [];

  if (source.startsWith('[')) {
    try {
      const parsed = JSON.parse(source);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  return source.split('|').map((entry) => {
    const [valuePart, labelPart, flagsPart = ''] = entry.split('::');
    const flags = flagsPart.split(',').map((flag) => flag.trim()).filter(Boolean);
    const iconFlag = flags.find((flag) => flag.startsWith('icon='));

    return {
      value: valuePart.trim(),
      label: (labelPart || valuePart).trim(),
      disabled: flags.includes('disabled'),
      loading: flags.includes('loading'),
      icon: iconFlag ? iconFlag.slice('icon='.length) : '',
    };
  });
}

function normalizeItems(items = []) {
  const seen = new Set();

  return parseItems(items)
    .map((item, index) => {
      const source = typeof item === 'string' ? { value: item, label: item } : item;
      if (!source || typeof source !== 'object') return null;

      const value = String(source.value ?? source.id ?? index).trim();
      if (!value || seen.has(value)) return null;
      seen.add(value);

      return {
        id: String(source.id || value),
        value,
        label: String(source.label ?? source.text ?? value),
        icon: String(source.icon || ''),
        ariaLabel: String(source.ariaLabel || source['aria-label'] || ''),
        // The language the label is written in (a language picker names each
        // language in itself): the segment carries it as lang.
        lang: String(source.lang || '').trim(),
        // A number shown after the label in the segmented appearance; 0 is a
        // count, an absent or empty one is not.
        count: source.count === null || typeof source.count === 'undefined' ? '' : String(source.count).trim(),
        // Only an icon can stand alone; the label stays as the accessible name.
        iconOnly: Boolean((source.iconOnly ?? source['icon-only']) && source.icon),
        // An option's colour (owner decision C308 FO-4): the label is drawn
        // as a tonal badge in it, as everywhere an option's colour is shown.
        color: String(source.color || '').trim(),
        // A loading item shows the spinner and is disabled while it works, as
        // a loading button is (simai/ui-source#10).
        loading: Boolean(source.loading),
        disabled: Boolean(source.disabled || source.loading),
      };
    })
    .filter(Boolean);
}

// sf-segmented from its component.json (standard simai.smart-component
// 1.3.8 §3, §4, §4.4, §8, §16.20, §17.1): the settings are attributes and
// properties made by core/js/element-manifest.js, select and clear are its
// actions and answer an outcome, change is sent once through sfEmit (the shim
// sends sf-button-group-change after it), and the host is the form control
// through ElementInternals.
const ButtonGroupElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
  actions: {
    select({ value: nextValue } = {}) {
      const value = String(nextValue ?? '');
      const item = this.normalizedItems.find((candidate) => candidate.value === value);
      if (!item) return 'unknown';
      if (item.disabled || this.disabled) return 'disabled';
      if (value === this.value) return 'unchanged';
      const previous = this.value;
      // A theme switch sets the Loader's preference first, so a listener of
      // change already finds the page in the theme it chose; a Loader that
      // cannot change the theme (absent, or SF_BOOT_CONFIG.theme false)
      // selects nothing.
      if (this.themeSwitch && globalThis.SF?.Loader?.setTheme?.(value) !== true) {
        warnThemeNotOwned(this);
        return 'theme';
      }
      this.value = value;
      this.emitValueChange({ previous, value, item });
      return 'applied';
    },
    clear() {
      // A theme preference is never empty.
      if (this.themeSwitch) return 'theme';
      if (this.disabled) return 'disabled';
      if (!this.value) return 'unchanged';
      const previous = this.value;
      this.value = '';
      this.emitValueChange({ previous, value: '', item: null });
      return 'applied';
    },
  },
});

// The offset box of an element from a positioned ancestor's padding edge,
// walking offsetParent: layout pixels, before any transform. null as the stop
// walks to the page's origin.
// A ResizeObserver entry of an element that is laid out: one inside
// display: none reports a box of 0 by 0.
function hasBox(entry) {
  const box = Array.isArray(entry?.borderBoxSize) ? entry.borderBoxSize[0] : entry?.borderBoxSize;
  if (box) return box.inlineSize > 0 || box.blockSize > 0;
  return (entry?.contentRect?.width ?? 0) > 0 || (entry?.contentRect?.height ?? 0) > 0;
}

function offsetWithin(element, stop) {
  let x = 0;
  let y = 0;
  let node = element;
  while (node && node !== stop) {
    x += node.offsetLeft;
    y += node.offsetTop;
    const parent = node.offsetParent;
    if (parent && parent !== stop) {
      x += parent.clientLeft;
      y += parent.clientTop;
    }
    node = parent;
  }
  if (node === stop) return {x, y};
  // The stop is not on the element's offsetParent chain (a track that is not
  // positioned): both from the page's origin.
  const element0 = offsetWithin(element, null);
  const stop0 = offsetWithin(stop, null);
  return {x: element0.x - stop0.x - stop.clientLeft, y: element0.y - stop0.y - stop.clientTop};
}

// Where the plate goes (1.8.1): the selected segment's box in the track's own
// layout coordinates, from its padding edge at the inline start (a
// right-to-left track starts at its right edge), the scroll included -- the
// plate is laid out inside the track and scrolls with the segments.
// getBoundingClientRect gives screen boxes, and under a scale, rotate or
// perspective ancestor their difference is not a layout distance: inside
// rotate(-14deg) the plate stood 21 px below its segment, inside scale(.7) at
// 70 % of its size (docs hero study 2026-11-19, section 9). The offset box is
// the layout's own, in whole pixels for its place; the screen boxes keep their
// fractions where they agree with it within a pixel -- nothing transformed
// between the track and the screen, the common case, where the plate stands
// exactly where 1.8.0 put it.
function segmentPlace(root, active) {
  const width = layoutWidth(active);
  const height = layoutHeight(active);
  if (!width || !height) return null;
  const style = getComputedStyle(root);
  const rtl = style.direction === 'rtl';
  const borderStart = parseFloat(style.borderLeftWidth) || 0;
  const borderEnd = parseFloat(style.borderRightWidth) || 0;
  const offset = offsetWithin(active, root);
  const layout = {
    x: rtl ? offset.x + width - (layoutWidth(root) - borderStart - borderEnd) : offset.x,
    y: offset.y,
    width,
    height,
  };
  const box = root.getBoundingClientRect();
  const rect = active.getBoundingClientRect();
  const screen = {
    x: rtl ? rect.right - (box.right - borderEnd) + root.scrollLeft : rect.left - box.left - root.clientLeft + root.scrollLeft,
    y: rect.top - box.top - root.clientTop + root.scrollTop,
    width: rect.width,
    height: rect.height,
  };
  const agree = ['x', 'y', 'width', 'height'].every((key) => Math.abs(screen[key] - layout[key]) <= 1);
  return agree ? screen : layout;
}

class SfButtonGroup extends FormField(ButtonGroupElement) {
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: 'template', default: 'default' },
      // The attribute takes JSON or value::label::flags|...; the property a list.
      items: { type: Array, default: [], parser: parseItems },
      // No default: control-spacing reads the attribute and tightness.
      spacing: {type: String, default: null},
      ariaLabel: { attribute: 'aria-label', default: '' },
      rootClass: { attribute: 'root-class', default: '' },
    };
  }

  // spacing and tightness, the two former names of the side padding, read
  // each other (core/js/control-spacing.js) as the template draws them, so
  // the properties say what is drawn (template-context probe). The base puts
  // its setters back beside them.
  get spacing() {
    return resolveControlSpacing({spacing: this.getAttribute('spacing'), tightness: this.getAttribute('tightness')}).spacing;
  }

  get tightness() {
    return resolveControlSpacing({spacing: this.getAttribute('spacing'), tightness: this.getAttribute('tightness')}).tightness;
  }

  constructor() {
    super();
    this.addEventListener('click', this.handleClick);
    this.addEventListener('keydown', this.handleKeyDown);
    this.addEventListener('sf-after-render', (event) => {
      // A nested Smart button may finish after its parent or render again later.
      if (event.target !== this && event.target.parentElement === this.querySelector('.sf-button-group')) {
        this.syncButtonSemantics();
      }
    });
  }

  get themeItems() {
    return THEME_PREFERENCES.map((value) => ({
      value,
      label: this.sfWord(value),
      icon: THEME_ICONS[value],
      iconOnly: true,
    }));
  }

  // items is a list setting (§4.2) whose attribute keeps its JSON and
  // value::label::flags forms: read through the prop's parser, and a list set
  // as a property stays the instance's own, as it was before the manifest.
  get items() {
    return this.getProp('items');
  }

  set items(value) {
    Object.defineProperty(this, 'items', {configurable: true, enumerable: true, writable: true, value});
    this.requestComponentUpdate?.('items');
  }

  get normalizedItems() {
    const items = normalizeItems(this.themeSwitch ? this.themeItems : this.getProp('items'));
    const firstEnabledIndex = items.findIndex((item) => !item.disabled);

    return items.map((item, index) => ({
      ...item,
      firstEnabled: index === firstEnabledIndex,
    }));
  }

  get value() {
    return this.getAttribute('value') || '';
  }

  set value(nextValue) {
    if (nextValue === null || typeof nextValue === 'undefined' || nextValue === '') {
      this.removeAttribute('value');
    } else {
      this.setAttribute('value', String(nextValue));
    }
    this.sfSyncFormState();
  }

  // What the form gets (§17.1): the selected value, nothing while disabled.
  sfFormValue() {
    if (this.disabled) return null;
    return this.value;
  }

  // form.reset(): the value the group was written with, without events; a
  // theme switch keeps the preference (§17.1 item 4).
  fieldReset() {
    if (this.themeSwitch) return;
    this.value = this._resetValue;
  }

  connectedCallback() {
    // A printed JSON island first (standard 1.3.8 §5.4): what is read below may be in it.
    this.sfReadIsland();
    // The value a form reset returns to: the one the group was written with.
    if (!Object.prototype.hasOwnProperty.call(this, '_resetValue')) this._resetValue = this.value;
    super.connectedCallback();
  }

  onConnected() {
    window.addEventListener('sf-theme-change', this.handleThemeChange);
    globalThis.document?.fonts?.addEventListener?.('loadingdone', this.handleFacesLoaded);
    this.syncThemePreference();
  }

  onDisconnected() {
    window.removeEventListener('sf-theme-change', this.handleThemeChange);
    globalThis.document?.fonts?.removeEventListener?.('loadingdone', this.handleFacesLoaded);
    this._back = null;
    this._torn = null;
    this._plateObserver?.disconnect();
    this._plateObserver = null;
    this._fitObserver?.disconnect();
    this._fitObserver = null;
    if (this._fitFrame) cancelAnimationFrame(this._fitFrame);
    this._fitFrame = 0;
    this._plateFor = null;
    this._noBox = undefined;
    this._unmeasured = false;
    clearTimeout(this._plateTimer);
    cancelAnimationFrame(this._plateShow);
    this._plateShow = 0;
    this._releaseReset?.();
    this._releaseReset = null;
    this._resetInput = null;
    super.onDisconnected();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    super.attributeChangedCallback(name, oldValue, newValue);
    if (name === 'theme-switch' && oldValue !== newValue && this._isMounted) this.syncThemePreference();
  }

  // A theme switch shows the preference wherever it was set: here, another
  // switch, a Theme component button or SF.Loader.setTheme itself.
  syncThemePreference() {
    if (!this.themeSwitch) return;
    const preference = themePreference();
    if (this.value !== preference) this.value = preference;
  }

  handleThemeChange = () => this.syncThemePreference();

  templateContext() {
    return this.createTemplateContext({
      ...this.getPropsContext(),
      ariaLabel: this.getAttribute('aria-label') || (this.themeSwitch ? this.sfWord('group') : ''),
      ...resolveControlSpacing({spacing: this.getAttribute('spacing'), tightness: this.getAttribute('tightness')}),
      height: groupHeight(this),
      component: this,
      // The entries drawn: normalised, numbered and flagged; items stays the
      // setting as given (the template-context probe compares the two).
      entries: this.normalizedItems,
      value: this.value,
      disabled: this.disabled,
      // The host is the form control where the browser has ElementInternals;
      // the hidden input is drawn only without them (§17.1 item 6).
      hiddenName: this.sfInternals ? '' : this.name,
      folded: this.folded,
      foldedSize: this.size,
      foldedOptions: this.folded ? this.foldedOptions() : [],
    });
  }

  // C47 (owner decision 2026-11-10): the track is as wide as its labels (A),
  // and when they do not fit on one line in the place it has, the element
  // draws an sf-dropdown of the same size that shows the chosen value (C).
  // It measures itself -- no breakpoint for the author to pick: the track's
  // one-line width against the width it is given, again whenever either
  // changes (ResizeObserver), so a wider screen or a shorter label brings the
  // track back.
  get folded() {
    return Boolean(this._folded) && this.foldable;
  }

  get foldable() {
    return this.appearance !== 'buttons' && this.orientation !== 'vertical' && FOLD_SIZES.has(String(this.size));
  }

  foldedOptions() {
    return this.normalizedItems.map((item) => ({
      type: 'text',
      size: this.size,
      label: item.count !== '' ? `${item.label} · ${item.count}` : item.label,
      value: item.value,
      disabled: item.disabled,
      selected: item.value === this.value,
    }));
  }

  // What the labels need on one line and what the element is given: a shown
  // track is measured at its one-line width for a moment (data-sf-measure, in
  // the same task, never painted); a folded one is laid out at that width all
  // along, and the dropdown's place is what a track would get.
  measureFit() {
    const root = this.querySelector(':scope > .sf-button-group');
    if (!root) return null;
    if (this.folded) {
      // The dropdown's place, read as a track would get it (1.8.4, FL-1):
      // the narrow is laid out for a moment at the track's one-line width
      // (its inline size, so its flex basis), so it shrinks beside its
      // neighbours as the track would. Read at its own full width, it got
      // the row's spare room (508 px where the track had 462 for 491): the
      // element unfolded, the track was squeezed and folded again, 25
      // flips in a frame.
      const narrow = this.querySelector(':scope > .sf-button-group-narrow');
      const need = layoutWidth(root);
      if (!narrow) return {need, room: 0};
      const own = narrow.getAttribute('style');
      narrow.style.inlineSize = `${need}px`;
      narrow.style.maxInlineSize = '100%';
      const room = layoutWidth(narrow);
      if (own === null) narrow.removeAttribute('style');
      else narrow.setAttribute('style', own);
      return {need, room};
    }
    // Layout widths (1.8.1): inside rotate() a screen box is the rotated
    // bounding box, and need and room grew by different amounts.
    const room = layoutWidth(root);
    root.setAttribute('data-sf-measure', '');
    const need = layoutWidth(root);
    root.removeAttribute('data-sf-measure');
    return {need, room};
  }

  // Hidden on the host, or seen without a box by the fit observer (inside a
  // hidden ancestor, a closed details, an inactive panel): there is nothing
  // to place or fold, and measuring it forced a style pass on every render
  // and every observer delivery (1.8.7; nine hidden tracks made 142 of a
  // page's 242 forced passes). Neither answer reads a style. The observer
  // is the one that knows: the hidden attribute stands in only until its
  // first delivery, so a host a page's sheet shows in spite of the attribute
  // is measured from that delivery on.
  withoutBox() {
    if (typeof ResizeObserver === 'undefined') return false;
    return this._noBox === true || (this.hidden && this._noBox !== false);
  }

  // A track its author lets wrap (root-class flex-wrap, as the field
  // renderers' choice buttons do) takes more lines instead of folding: it
  // was asked to show every option, and a dropdown in its place is another
  // control (C302: the template is the administrator's choice; FW-2).
  wrapsLines() {
    const root = this.querySelector(':scope > .sf-button-group');
    return Boolean(root) && globalThis.getComputedStyle?.(root)?.flexWrap === 'wrap';
  }

  // A face that comes after the fit changes the labels and not the box of a
  // full-width track, so the observer does not tell. Measured again, a track
  // whose labels are as wide as they were (an icon's face) stays as drawn.
  handleFacesLoaded = () => this.checkFit();

  checkFit() {
    if (!this.isConnected || this.withoutBox()) return;
    if (!this.foldable || this.wrapsLines()) {
      if (this._folded) {
        this._folded = false;
        this.toggleAttribute('data-sf-folded', false);
        this.requestComponentUpdate?.('fit');
      }
      return;
    }
    const fit = this.measureFit();
    if (!fit || !fit.need || !fit.room) return;
    // A pixel of slack: a track that fits exactly is a track.
    // The track can take room itself: on a line of its own under its
    // neighbours it makes the page taller, and a classic scrollbar comes that
    // the dropdown does not need. Taken back and folded again at once, it stays
    // folded until there is more room or the labels need less.
    const torn = Boolean(this._folded && this._torn) && fit.need >= this._torn.need - 0.5 && fit.room <= this._torn.room + 0.5;
    const fold = fit.need > fit.room + 1 || torn;
    if (fold === Boolean(this._folded)) {
      this._back = null;
      return;
    }
    if (fold) this._torn = this._back;
    this._back = fold ? null : fit;
    this._folded = fold;
    this.toggleAttribute('data-sf-folded', fold);
    this.requestComponentUpdate?.('fit');
  }

  scheduleFit() {
    if (this._fitFrame) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.measureShown();
      return;
    }
    this._fitFrame = requestAnimationFrame(() => {
      this._fitFrame = 0;
      this.measureShown();
    });
  }

  // The frame's answer to a change of place. A track that was drawn without
  // a box gets its plate here too (1.8.7), out of the observer's callback as
  // the fold is: placed inside it, the plate's own observer started there
  // and the browser reported a ResizeObserver loop.
  measureShown() {
    if (this._unmeasured && this.isConnected && !this.withoutBox()) {
      this._unmeasured = false;
      this.placePlate();
    }
    this.checkFit();
  }

  observeFit() {
    if (typeof ResizeObserver === 'undefined') return;
    if (!this._fitObserver) {
      // A change of place is answered in the next frame (1.8.4, FL-1): a
      // fold made inside the observer changes boxes the observer has
      // already delivered, and the browser reports a ResizeObserver loop.
      // The first drawing still folds at once (afterRender).
      this._fitObserver = new ResizeObserver((entries) => {
        // The observer's own sizes say whether the track has a box, with
        // no style read (1.8.7): without one there is nothing to answer.
        this._noBox = !entries.some(hasBox);
        if (this._noBox) return;
        this.scheduleFit();
      });
    }
    this._fitObserver.disconnect();
    const root = this.querySelector(':scope > .sf-button-group');
    const narrow = this.querySelector(':scope > .sf-button-group-narrow');
    if (root) this._fitObserver.observe(root);
    if (narrow) this._fitObserver.observe(narrow);
  }

  // The dropdown's change is the host's: the dropdown's own event stops here
  // and the host sends change once, as a segment press does.
  handleFoldedChange(event) {
    event.stopPropagation();
    const next = event.detail?.value ?? event.target?.value;
    if (next === undefined || next === null) return;
    this.select(String(next));
  }

  template() {
    noteSpacing(this);
    const context = this.templateContext();
    // Every item's icon, asked for when the group is drawn, as a cycle's are
    // (R074): a segment drawn later (out of loading, items set afresh) finds
    // its glyph in the page's font instead of asking for a grown one.
    preloadControlIcons(this, context.entries.filter((item) => item.icon).map((item) => ({icon: item.icon, filled: false})));
    // The error line's id (error-message, FO-1).
    return renderButtonGroupTemplate({...context, messageId: partId(instancePath(this, {kind: 'sf-segmented'}), 'error')});
  }

  // Every form value control reports a committed change as `change` on its
  // host, once, under its native name and without the element in its detail
  // (§8, §17.3); the shim sends the legacy sf-button-group-change after it with
  // the same detail (aliases.json).
  emitValueChange(detail) {
    this.sfEmit('change', detail);
  }

  afterRender() {
    this.syncButtonSemantics();
    this.bindReset();
    this.sfSyncFormState();
    // A track without a box is not measured (1.8.7): the fit observer
    // measures it when it gets one.
    if (this.withoutBox()) {
      this._unmeasured = true;
      // The plate of an earlier drawing is let go: shown again, the selected
      // option paints itself until the plate is placed, as on a first paint.
      this.querySelector(':scope > .sf-button-group')?.removeAttribute('data-plate');
      this._plateFor = null;
      this.observeFit();
      return;
    }
    this._unmeasured = false;
    this.placePlate();
    this.observeFit();
    this.checkFit();
    onFacesReady(this, this.handleFacesLoaded);
  }

  // The plate of the track (1.4.0, owner decision D11c): one element under
  // the selected option, measured after each render and moved there. A new
  // choice slides it in 0.2 s (data-plate="moving" turns the transition on;
  // the sheet takes it off under prefers-reduced-motion); a resize, a font
  // that arrives or the first placement move it at once. Without a selected,
  // enabled option the option paints itself (data-plate is removed), as it
  // does in the printed first paint.
  // 1.6.1: the plate's first placement (no data-plate yet: the first render,
  // the printed first paint taken over) is measured at once and shown a frame
  // later, at its place: shown in the frame it was first moved, the browser
  // counted it as a layout shift (0.0009 at 1440, 0.0035 at 390 on every
  // hydration). Until then the option paints the plate itself, the same fill.
  placePlate() {
    const root = this.querySelector(':scope > .sf-button-group');
    const plate = root?.querySelector(':scope > .sf-button-group-plate');
    if (!root || !plate) {
      this._plateObserver?.disconnect();
      this._plateObserver = null;
      this._plateFor = null;
      return;
    }
    const active = root.querySelector(':scope > .sf-button-group-segment.active');
    if (!active || active.disabled) {
      cancelAnimationFrame(this._plateShow);
      this._plateShow = 0;
      root.removeAttribute('data-plate');
      this._plateFor = null;
      return;
    }
    const moving = Boolean(this._plateFor && this._plateFor !== active && this._plateRoot === root && root.hasAttribute('data-plate'));
    this.measurePlate(root, plate, active, moving);
    this._plateFor = active;
    this._plateRoot = root;
    if (typeof ResizeObserver === 'undefined') return;
    if (!this._plateObserver) {
      this._plateObserver = new ResizeObserver((entries) => {
        if (!entries.some(hasBox)) return;
        const current = this._plateFor;
        if (current?.isConnected && this._plateRoot?.isConnected) {
          this.measurePlate(this._plateRoot, this._plateRoot.querySelector(':scope > .sf-button-group-plate'), current, false);
        }
      });
    }
    this._plateObserver.disconnect();
    this._plateObserver.observe(root);
    this._plateObserver.observe(active);
  }

  measurePlate(root, plate, active, moving) {
    if (!plate) return;
    const place = segmentPlace(root, active);
    if (!place) return;
    const {x, y, width, height} = place;
    // A render that follows the choice (the value echoed back, a form sync)
    // measures again while the plate slides: it keeps the slide and its timer.
    const sliding = !moving && root.getAttribute('data-plate') === 'moving';
    const first = !root.hasAttribute('data-plate');
    if (!sliding && !first) {
      clearTimeout(this._plateTimer);
      root.setAttribute('data-plate', moving ? 'moving' : 'placed');
    }
    plate.style.setProperty('--sf-button-group--plate-x', `${x}px`);
    plate.style.setProperty('--sf-button-group--plate-y', `${y}px`);
    plate.style.setProperty('--sf-button-group--plate-inline-size', `${width}px`);
    plate.style.setProperty('--sf-button-group--plate-block-size', `${height}px`);
    if (first) {
      cancelAnimationFrame(this._plateShow);
      this._plateShow = requestAnimationFrame(() => {
        this._plateShow = 0;
        if (root.isConnected && !root.hasAttribute('data-plate') && root.querySelector(':scope > .sf-button-group-segment.active')) root.setAttribute('data-plate', 'placed');
      });
    }
    if (moving) {
      this._plateTimer = setTimeout(() => {
        if (root.getAttribute('data-plate') === 'moving') root.setAttribute('data-plate', 'placed');
      }, 260);
    }
  }

  // Without ElementInternals the hidden input carries the name and value (and
  // is disabled with the group), and a form reset brings back the value the
  // group was written with.
  bindReset() {
    const input = this.querySelector(':scope > .sf-button-group-input');
    if (this._resetInput === input) return;
    this._releaseReset?.();
    this._resetInput = input;
    this._releaseReset = input ? bindFormReset(input, () => {
      if (this.themeSwitch) return;
      this.value = this._resetValue;
    }) : null;
  }

  syncButtonSemantics() {
    const root = this.querySelector('.sf-button-group');
    if (!root) return;
    const items = this.normalizedItems;
    const available = this.disabled ? [] : items.filter(item => !item.disabled);
    const tabStop = available.find(item => item.value === this.value) || available[0];
    // A segmented group draws native buttons; the default one draws Smart buttons.
    root.querySelectorAll(':scope > sf-button, :scope > button').forEach((host, index) => {
      const button = host.matches('button') ? host : host.querySelector('button'), item = items[index];
      if (!button || !item) return;
      const selected = item.value === this.value;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', selected ? 'true' : 'false');
      button.tabIndex = item === tabStop ? 0 : -1;
    });
  }

  focus(options) {
    if (this.folded) {
      // sf-dropdown's host draws no box (display: contents); its trigger
      // is the focus stop that owns the dropdown keyboard.
      const trigger = this.querySelector(':scope > .sf-button-group-narrow [aria-haspopup="listbox"]');
      trigger?.focus?.(options);
      return this;
    }
    const button = this.querySelector('button[role="radio"][tabindex="0"]:not(:disabled)');
    button?.focus?.(options);

    return this;
  }

  handleClick = (event) => {
    if (event.target?.closest?.('.sf-button-group-narrow')) return;
    const target = event.target?.closest?.('[data-sf-button-group-value]');
    if (!target || !this.contains(target)) return;
    this.select(target.getAttribute('data-sf-button-group-value'));
  };

  handleKeyDown = (event) => {
    // The dropdown keeps its own keys (sf-dropdown standard).
    if (event.target?.closest?.('.sf-button-group-narrow')) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;

    const enabled = this.normalizedItems.filter((item) => !item.disabled);
    if (!enabled.length || this.disabled) return;

    // A vertical group answers Up and Down only, as core/js/roving.js does
    // for a vertical list (1.8.9): Left and Right are left to the page.
    if (this.orientation === 'vertical' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;

    const currentIndex = Math.max(0, enabled.findIndex((item) => item.value === this.value));
    // The arrows move the way they point (1.8.8; WAI-ARIA radio group, as
    // core/js/roving.js and sf-tabs): under dir="rtl" the first option stands
    // on the right, so ArrowRight goes to the previous one and ArrowLeft to
    // the next. Up and Down, Home and End keep the logical order.
    const track = this.querySelector(':scope > .sf-button-group') || this;
    const rtl = (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && getComputedStyle(track).direction === 'rtl';
    const back = rtl ? ['ArrowRight', 'ArrowUp'] : ['ArrowLeft', 'ArrowUp'];
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? enabled.length - 1
          : back.includes(event.key)
            ? (currentIndex - 1 + enabled.length) % enabled.length
            : (currentIndex + 1) % enabled.length;

    event.preventDefault();
    const previous = this.value;
    this.select(enabled[nextIndex].value);

    if (this.value !== previous) {
      this.addEventListener('sf-after-render', () => this.focus(), { once: true });
    }
  };
}

SfButtonGroup.define('sf-segmented');

export { normalizeItems, parseItems };
