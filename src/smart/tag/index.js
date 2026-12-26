import SfBaseElement from '../../core/js/smart-base';
import { elementFromManifest } from '../../core/js/element-manifest';
import { noteDeprecated } from '../../core/js/deprecations.js';
import { fieldSize } from '../../component/field-size';
import { breaksWord, createHyphenWatch } from '../../core/js/word-break.js';
import { renderTagTemplate } from './js/templates/default';
import { preloadControlIcons } from '../helpers/cycle';
import { instancePath, partId } from '../../core/js/instance-path.js';
import { tagInRow, tagLeftRow } from './js/tag-row.js';
import { OPTION_BADGE_PALETTE, nearestPaletteHue } from '../helpers/option-badge.js';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

const TAG_KINDS = ['checkbox', 'icon', 'default', 'color', 'avatar'];

// The glyphs the template draws in sf-icon: an icon tag's icon (sell when
// none is named) and an avatar tag's placeholder; a slot drawn instead asks
// for nothing. Read from the element, so it can be asked before it draws.
function drawnIcons(host) {
  const slotted = (name) => host.hasSlotContent?.(name);
  // A filter tag's check mark is drawn when it is chosen (C145 (2)); it is
  // asked for with the tag, so a press never shows a blank glyph.
  if (host.type === 'checkbox' && !slotted('leading') && !host.href) return ['check'];
  if (host.type === 'icon' && !slotted('leading')) return [host.icon || 'sell'];
  if (host.type === 'avatar' && !slotted('avatar') && !host.avatarImageUrl && !host.avatarText) return ['person'];
  return [];
}

// Asked for when the tag connects, before it draws (R074 F3, the remedy
// sf-segmented got in 2f588136): the inner sf-icon told the Loader its name
// only once the tag had drawn, a task or more after the tag was defined, and
// the page's first icon request, which waits a frame after the definitions,
// went without it; a second request followed 50-140 ms later, and on a slow
// service the tag's icon was blank until the full font arrived. Asked again
// when it draws (a name set later); one request per distinct list.
const preloadTagIcons = (host) =>
  preloadControlIcons(host, drawnIcons(host).map((icon) => ({icon, filled: false})));

const TAG_STATUSES = ['', 'info', 'success', 'warning', 'error'];

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu;

// The hue of the colour dot (owner decision C145 (7); C140 BG-7): a hue of
// the static palette by name, or the hue nearest a hex colour from data --
// never the raw colour. Anything else: no hue (color-class may still paint).
export function tagHue(value) {
  const color = String(value ?? '').trim();
  if (!color) return '';
  const name = color.toLowerCase();
  if (OPTION_BADGE_PALETTE.includes(name)) return name;
  return HEX_COLOR.test(color) ? nearestPaletteHue(color) : '';
}

// A link's address (owner decision C145 (6)): a relative address, a path, a
// fragment or a query is kept; an address with a scheme only when it is http,
// https, mailto or tel. javascript:, data: and the rest lead nowhere.
const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROLS = /[\u0000- \u007f-\u009f]/gu;

export function tagHref(value) {
  const given = String(value ?? '').trim();
  if (!given) return '';
  const compact = given.replace(CONTROLS, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/iu.exec(compact);
  if (!scheme) return given;
  return SAFE_SCHEMES.has(`${scheme[1].toLowerCase()}:`) ? given : '';
}

const normalize = (value) => String(value ?? '').trim().toLowerCase();

// `type` answered two questions from one list: what the tag carries (kind)
// and what it reports (status). It is not a setting any more and not a dated
// alias either -- an alias names one target and cannot split -- so the routing
// stays here, and each use is noted with the dates of journal
// attribute-tag-type-split. `quantity` was renamed to `default` before either
// axis was named: a dated value alias of kind (aliases.json), still read here
// for type="quantity".
const TYPE_SPLIT = {since: '2026-10-27', remove_after: '2026-12-01'};

function legacyType(element, axis) {
  const legacy = normalize(element?.getAttribute?.('type'));
  if (!legacy) return '';
  const kind = legacy === 'quantity' ? 'default' : legacy;
  const fits = axis === 'kind' ? TAG_KINDS.includes(kind) : TAG_STATUSES.includes(kind);
  if (fits) noteDeprecated({component: 'sf-tag', tag: 'sf-tag', kind: 'attribute', from: 'type', to: axis, ...TYPE_SPLIT});
  return fits ? kind : '';
}

// height (1.4.0, decision C27; docs precheck TG-02): the size's tightness
// steps, as on sf-button. spacing is its former name until 2027-01-01
// (journal attribute-tag-spacing-to-height): compact, comfortable and spacious
// draw as low, high and highest, and height wins when both are given.
const TAG_HEIGHTS = ['low', 'default', 'high', 'highest'];
const SPACING_HEIGHT = Object.freeze({compact: 'low', comfortable: 'high', spacious: 'highest'});

function tagHeight(element) {
  const raw = String(element.getAttribute('height') ?? '').trim().toLowerCase();
  if (raw && raw !== 'default') {
    if (TAG_HEIGHTS.includes(raw)) return raw;
    if (!element._sfHeightWarned) {
      element._sfHeightWarned = true;
      globalThis.console?.warn?.(`[SIMAI Framework] sf-tag: height="${raw}" is not a height; write low, default, high or highest (the size's steps). Read as default.`);
    }
    return 'default';
  }
  if (raw === 'default') return 'default';
  if (!element.hasAttribute('spacing')) return 'default';
  if (!element._sfSpacingNoted) {
    element._sfSpacingNoted = true;
    noteDeprecated({component: 'sf-tag', tag: 'sf-tag', kind: 'attribute', from: 'spacing', to: 'height', since: '2026-11-10', remove_after: '2027-01-01'});
  }
  return SPACING_HEIGHT[String(element.getAttribute('spacing')).trim().toLowerCase()] || 'default';
}

// appearance (1.4.0, docs precheck smart content, applied decision d): the
// faint fill with a hairline edge is outline, a name of C15's vocabulary;
// surface, the word C15 retired, is its former name until 2027-01-01 (journal
// value-tag-appearance-surface-to-outline) and draws the same.
function tagAppearance(element) {
  const raw = String(element.getAttribute('appearance') ?? '').trim().toLowerCase();
  if (raw !== 'surface') return ['default', 'outline', 'ghost'].includes(raw) ? raw : 'default';
  if (!element._sfSurfaceNoted) {
    element._sfSurfaceNoted = true;
    noteDeprecated({component: 'sf-tag', tag: 'sf-tag', kind: 'value', attribute: 'appearance', from: 'surface', to: 'outline', since: '2026-11-10', remove_after: '2027-01-01'});
  }
  return 'outline';
}

// A bare tag is a plain tag (owner decision C280, 2026-11-17; Smart joint
// pass SM-TG-1, prototypes/smart-tags-study.html#q-tag-default): kind default,
// as the class twin starts, and a filter toggle only with kind="checkbox".
// Until 2027-01-01 (journal value-tag-default-kind-plain) a bare tag a page
// still uses as a toggle keeps toggling and is noted in SF.deprecations: one
// whose change the page listens to, one in an sf-tag-group that selects
// (selection one or many, the group's filters), and the copy of either in a
// group's «+N» panel.
const BARE_TOGGLE = {since: '2026-11-17', remove_after: '2027-01-01'};

// interactive written on the host, as the boolean attribute reads it.
function isInteractive(element) {
  return Boolean(element?.hasAttribute?.('interactive')) && normalize(element.getAttribute('interactive')) !== 'false';
}

function bareToggle(element) {
  // An interactive tag opens something (a filter field's menu): its label is
  // a button beside the remove action, never a toggle, in a group that
  // selects or with a change listener (1.12.6, DEV order msg-d56fa72b: an
  // interactive bare tag in such a group drew as a checkbox and toggled).
  if (isInteractive(element)) return false;
  const original = element?._sfOriginal;
  if (original && original !== element) return original.kind === 'checkbox';
  const group = element?.parentElement;
  // A group selects only when asked (its selection defaults to none): a bare
  // tag in a plain group is a plain tag (1.13.0, TG-4).
  const selecting = group?.localName === 'sf-tag-group' && normalize(group.getAttribute('selection') || 'none') !== 'none';
  if (!element?._sfChangeHeard && !selecting) return false;
  if (!element._sfBareToggleNoted) {
    element._sfBareToggleNoted = true;
    noteDeprecated({component: 'sf-tag', tag: 'sf-tag', kind: 'value', attribute: 'kind', from: '(none) as a toggle', to: 'checkbox', ...BARE_TOGGLE});
  }
  return true;
}

function resolveTagKind(element, raw, fallback) {
  const requested = normalize(raw);
  if (requested) {
    return requested === 'quantity' ? 'default' : (TAG_KINDS.includes(requested) ? requested : fallback);
  }
  return legacyType(element, 'kind') || (bareToggle(element) ? 'checkbox' : fallback);
}

function resolveTagStatus(element, raw, fallback) {
  const requested = normalize(raw);
  if (requested) {
    return TAG_STATUSES.includes(requested) ? requested : fallback;
  }
  return legacyType(element, 'status') || fallback;
}

// sf-tag from its component.json (standard simai.smart-component 1.3.8 §3,
// §4, §8): the settings are the attributes and properties
// core/js/element-manifest.js makes from the manifest; kind and status keep
// their parsers for the split of type. change keeps the browser's name with
// {active}; close is sf-tag-close, the old name close its dated alias.
const TagElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
});

class SfTag extends TagElement {
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: 'template', default: 'default' },
      // One closed list used to answer two questions: what the tag carries and
      // what it reports. They are separate axes now, and `type` keeps answering
      // both — see contracts/public-api-axes.json. The routing lives in the prop
      // rather than in a getter, because the template reads the props context.
      kind: {
        default: 'default',
        values: TAG_KINDS,
        parser: (raw, fallback, element) => resolveTagKind(element, raw, fallback),
      },
      status: {
        default: '',
        values: TAG_STATUSES,
        parser: (raw, fallback, element) => resolveTagStatus(element, raw, fallback),
      },
    };
  }


  get componentName() {
    return 'tag';
  }

  get templateName() {
    return this.getAttribute('template') || 'default';
  }

  get kind() {
    return this.getProp('kind');
  }

  // A page that listens to a bare tag's change uses it as a toggle (C280): it
  // keeps toggling until 2027-01-01, noted (bareToggle).
  addEventListener(type, listener, options) {
    if (type === 'change' && !this._sfChangeHeard) {
      this._sfChangeHeard = true;
      if (!this.hasAttribute('kind') && !this.hasAttribute('type')) this.requestComponentUpdate?.('kind');
    }
    return super.addEventListener(type, listener, options);
  }

  set kind(value) {
    super.kind = value;
  }

  get status() {
    return this.getProp('status');
  }

  set status(value) {
    super.status = value;
  }

  // The legacy name, which answered both questions from one list: a status when
  // one is set, the kind otherwise.
  get type() {
    return this.status || this.kind;
  }

  set size(value) {
    super.size = value;
  }

  get size() {
    // On a text line the tag is one size down, the step a dropdown's size 1/2
    // field takes for its tags, so its label sits on the line.
    const line = this.line;
    if (line) return ({ '1/2': '1/3', '1': '1/2', '2': '1' })[line];
    return super.size;
  }

  // The height drawn: height, else the former spacing's step until
  // 2027-01-01 (tagHeight), so the property says what the template draws
  // (template-context probe). The base puts its setter back beside it.
  get height() {
    return tagHeight(this);
  }

  // In a table cell or beside other text the tag takes the text line of a form
  // size, so the row keeps its control height.
  get line() {
    const line = this.getAttribute('line') || '';
    return line ? fieldSize(line, 'sf-tag line') : '';
  }

  set line(value) {
    super.line = value;
  }

  get inline() {
    return Boolean(this.line) || super.inline;
  }

  set inline(value) {
    super.inline = value;
  }

  get rootClass() {
    return this.getRootClass();
  }

  // A checkbox tag removes only when asked: it is the default kind, and a remove
  // action on every filter chip would be a surprise. Asked, it is honoured --
  // it used to be dropped without a word (documentation trial, 2026-10-12).
  set closable(value) {
    super.closable = value;
  }

  get closable() {
    // A link is removed by no one (C145 (6)).
    if (this.href) return false;
    if (this.type === 'checkbox') return this.hasAttribute('closable') && this.getBooleanAttr('closable', true);

    if (this.hasAttribute('closable')) {
      return this.getBooleanAttr('closable', true);
    }

    return ['icon', 'color', 'avatar'].includes(this.type);
  }

  // An interactive tag (for example a filter chip that opens a menu) renders
  // its label as a real button next to the remove action, so both are
  // reachable and operable from the keyboard. Checkbox tags are buttons already.
  get interactive() {
    return this.type !== 'checkbox' && !this.href && super.interactive;
  }

  // The address the tag leads to, made safe (tagHref): empty, it is no link.
  get href() {
    return tagHref(super.href);
  }

  set href(value) {
    super.href = value;
  }

  set interactive(value) {
    super.interactive = value;
  }

  templateContext() {
    const props = this.getPropsContext();

    return this.createTemplateContext({
      ...props,
      // A tag on a line resolves its size and inline mode from the line; the
      // kind is resolved too, so the canonical kind="checkbox" is interactive,
      // not only the legacy type="checkbox".
      kind: this.kind,
      type: this.type,
      size: this.size,
      height: tagHeight(this),
      appearance: tagAppearance(this),
      inline: this.inline,
      line: this.line,
      component: this,
      rootClass: this.rootClass,
      closable: this.closable,
      interactive: this.interactive,
      href: this.href,
      hue: tagHue(this.color),
      closeLabel: this.closeLabel,
      active: this.active,
      ariaLabel: this.getAttribute('aria-label') || '',
      // A name cut with an ellipsis has its whole text as the tag's tooltip
      // (C58; TG-1), the Framework's plain tooltip.
      hyphens: Boolean(this._sfHyphens?.on),
      cutTooltipId: this._sfCut ? partId(instancePath(this, {kind: 'sf-tag'}), 'name') : '',
      cutText: this._sfCut ? this.cutText() : '',
    });
  }

  // The label's whole text, as the tooltip says it.
  cutText() {
    const label = this.querySelector(':scope > .sf-tag .sf-tag-container');
    return String(label?.textContent ?? this.text ?? '').trim();
  }

  // The remove action's name (1.13.0, TG-1): close-label when the page gave
  // one; else «Удалить Москва», the tag's own name in the words of
  // sf-input-lookup's chips, so the crosses of a row are told apart; a tag
  // with no name keeps «Удалить».
  get closeLabel() {
    const given = this.getAttribute('close-label');
    if (given !== null) return given;
    const name = String(this.text || this.getAttribute('aria-label') || '').trim();
    return name ? this.sfWord('remove-named', {vars: {label: name}}) : this.sfWord('remove');
  }

  set closeLabel(value) {
    super.closeLabel = value;
  }

  // The tag's id in a group (sf-tag-group's selected and selected-ids): its
  // key, else its text.
  get groupKey() {
    return String(this.key || this.text || this.textContent || '').trim();
  }

  // Whether the drawn label is cut: read from the label, since the column,
  // the font and the row decide it, not the length of the text.
  measureCut() {
    const label = this.querySelector(':scope > .sf-tag .sf-tag-container');
    // A label that wraps is never cut.
    const cut = Boolean(label && this.overflow !== 'wrap' && label.scrollWidth - label.clientWidth > 0.5);
    if (cut === Boolean(this._sfCut)) return;
    this._sfCut = cut;
    this.requestComponentUpdate('cut');
  }

  // ─── overflow="wrap" (1.14.0, owner decision 2026-12-26) ───────
  // The drawn label while the tag wraps, else null: the tag's own, or that of
  // the badge a plain status tag draws (C140 (6)).
  wrappedText() {
    return this.querySelector(':scope > .sf-tag--wrap .sf-tag-container, :scope > .sf-badge--wrap .sf-badge-text');
  }

  // A word wider than the tag breaks with a hyphen, by the button's
  // measure (core/js/word-break.js). A tag that does not wrap
  // is not measured.
  watchHyphens() {
    if (!this._sfHyphens && !this.wrappedText()) return;
    this._sfHyphens ||= createHyphenWatch({
      label: () => this.wrappedText(),
      breaks: (label) => breaksWord(label),
      changed: () => this.requestComponentUpdate('hyphens'),
    });
    this._sfHyphens.follow();
  }

  watchCut() {
    const label = this.querySelector(':scope > .sf-tag .sf-tag-container');
    if (!label || typeof ResizeObserver === 'undefined') return;
    if (this._sfCutLabel === label) return;
    this._sfCutObserver?.disconnect();
    this._sfCutLabel = label;
    this._sfCutObserver = new ResizeObserver(() => this.measureCut());
    this._sfCutObserver.observe(label);
  }

  afterRender(changed) {
    const result = super.afterRender(changed);
    this.watchCut();
    this.measureCut();
    this.watchHyphens();
    // The row the tag stands in shows what fits and «+N», and walks closable
    // tags in a field by keys (js/tag-row.js).
    if (!this.hasAttribute('data-sf-tag-more')) tagInRow(this);
    // A group's «+N» stands in its popover; its button exists only once it
    // drew, so the group walks it from then on (one Tab stop, C145 (4)).
    else this.closest('sf-tag-group')?.sfTagDrew?.();
    this._sfRow = this.parentElement;
    return result;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._sfCutObserver?.disconnect();
    this._sfCutObserver = null;
    this._sfCutLabel = null;
    this._sfHyphens?.disconnect();
    tagLeftRow(this._sfRow);
    this._sfRow = null;
  }

  onToggle() {
    if (this.disabled || this.type !== 'checkbox' || this.href) return;

    const active = !this.active;
    this.toggleAttribute('active', active);
    // §8: a person's change, under the browser's name, with data only.
    this.sfEmit('change', { active });
  }

  onClose() {
    if (this.disabled || !this.closable) return;

    // sf-tag-close (§8); the shim sends the old name close after it.
    this.sfEmit('close', {});
  }

  connectedCallback() {
    super.connectedCallback();
    // After the base has read the slots and the settings, before the update
    // it requested draws the tag.
    if (this.isConnected) preloadTagIcons(this);
  }

  template() {
    preloadTagIcons(this);
    return renderTagTemplate(this.templateContext());
  }

  get value() {
    return {
      template: this.templateName,
      kind: this.kind,
      status: this.status,
      type: this.type,
      appearance: this.appearance,
      size: this.size,
      spacing: this.spacing,
      inline: this.inline,
      line: this.line,
      overflow: this.overflow,
      text: this.text,
      count: this.count,
      icon: this.icon,
      colorClass: this.colorClass,
      avatarImageUrl: this.avatarImageUrl,
      avatarText: this.avatarText,
      avatarStatus: this.avatarStatus,
      rootClass: this.rootClass,
      active: this.active,
      disabled: this.disabled,
      closable: this.closable,
      href: this.href,
      color: this.color,
      key: this.key,
      ariaLabel: this.getAttribute('aria-label') || '',
      closeLabel: this.closeLabel,
    };
  }

  set value(nextValue) {
    this.setValueAttributes(nextValue);
  }
}

SfTag.define('sf-tag');
