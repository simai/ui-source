import SfBaseElement from '../../core/js/smart-base';
import { elementFromManifest } from '../../core/js/element-manifest';
import { fieldSize } from '../../component/field-size';
import { breaksWord, createHyphenWatch } from '../../core/js/word-break.js';
import {
  BADGE_MAIN_TONAL,
  BADGE_SCHEMES,
  BADGE_SIZES,
  isRetiredMain,
  normalizeBadgeContract,
} from '../../component/badges/js/contract';
import { noteDeprecated } from '../../core/js/deprecations.js';
import { renderBadgeTemplate } from './js/templates/default';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).


const BADGE_COLOUR_ROLES = ['neutral', 'primary', 'secondary', 'tertiary', 'on-surface'];
const BADGE_STATUSES = ['', 'info', 'success', 'warning', 'error'];
const BADGE_STATUS_LEGACY = {error: 'danger'};

// What each run state draws. A spinner has no icon name; the words are in
// lang/ (runtime activity-*). The role is the colour class, the same classes a
// status or a colour role paints with, so every appearance holds for it.
const BADGE_ACTIVITIES = {
  running: {role: 'neutral', spinner: true, word: 'activity-running'},
  waiting: {role: 'warning', icon: 'pending_actions', word: 'activity-waiting'},
  done: {role: 'success', icon: 'check_circle', word: 'activity-done'},
  stopped: {role: 'neutral', icon: 'stop_circle', word: 'activity-stopped'},
  failed: {role: 'error', icon: 'error', word: 'activity-failed'},
  // 1.4.0 (C34): a run that stopped and will go on is a warning, a run in a
  // queue is neutral with a clock (waiting stays "needs your input").
  paused: {role: 'warning', icon: 'pause_circle', word: 'activity-paused'},
  queued: {role: 'neutral', icon: 'schedule', word: 'activity-queued'},
};

const normalizeName = (value) => String(value ?? '').trim().toLowerCase();

function resolveBadgeScheme(element, raw, fallback) {
  const requested = normalizeName(raw) || normalizeName(element?.getAttribute?.('scheme'));

  return BADGE_COLOUR_ROLES.includes(requested) ? requested : fallback;
}

// A status may arrive as `status`, or as the legacy `scheme` that carried both
// colour roles and status words in one list. `danger` remains accepted.
function resolveBadgeStatus(element, raw, fallback) {
  const canonical = (value) => {
    const name = normalizeName(value);
    for (const [status, legacy] of Object.entries(BADGE_STATUS_LEGACY)) {
      if (name === legacy) {
        return status;
      }
    }

    return BADGE_STATUSES.includes(name) && name !== '' ? name : '';
  };

  return canonical(raw) || canonical(element?.getAttribute?.('scheme')) || fallback;
}

// sf-badge from its component.json (standard simai.smart-component 1.3.8 §3,
// §4): the settings are the attributes and properties
// core/js/element-manifest.js makes from the manifest; type, icon-left and
// icon-right, and the values danger, left and right, are dated aliases
// (aliases.json, until 2026-12-01). scheme and status keep their parsers: a
// status word written as a scheme still reaches the status axis
// (journal attribute-badge-scheme-to-status), and scheme stays the colour role.
const BadgeElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: 'ru',
  aliases,
});

class SfBadge extends BadgeElement {
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: 'template', default: 'default' },
      scheme: {
        default: 'neutral',
        values: BADGE_COLOUR_ROLES,
        parser: (raw, fallback, element) => resolveBadgeScheme(element, raw, fallback),
      },
      status: {
        default: '',
        values: BADGE_STATUSES,
        parser: (raw, fallback, element) => resolveBadgeStatus(element, raw, fallback),
      },
    };
  }

  get templateName() {
    return this.getAttribute('template') || 'default';
  }

  // In a row or a table cell the element takes the text line of a form size,
  // so the row keeps its control height; text takes the line of the text it
  // stands beside, its size and line inherited (C95 point 6).
  get line() {
    const line = (this.getAttribute('line') || '').trim().toLowerCase();
    if (line === 'text') return 'text';
    return line ? fieldSize(line, 'sf-badge line') : '';
  }


  // appearance="main" is the attention count's (owner decision C140 (4)): with
  // any colour but error it draws tonal, and the spelling is noted once per
  // badge until 2027-01-01 (journal value-badge-appearance-main-to-tonal).
  noteRetiredMain() {
    if (this._sfMainNoted || !isRetiredMain({type: this.getProp('appearance'), scheme: this.paintedScheme})) return;
    this._sfMainNoted = true;
    noteDeprecated({component: 'sf-badge', tag: 'sf-badge', kind: 'value', attribute: 'appearance', from: 'main', to: 'tonal', ...BADGE_MAIN_TONAL});
  }

  get appearance() {
    return normalizeBadgeContract({
      type: this.getProp('appearance'),
      scheme: this.paintedScheme,
      size: this.getEnumAttr('size', BADGE_SIZES, '1/3'),
    }).type;
  }

  get scheme() {
    return this.getProp('scheme');
  }

  get status() {
    return this.getProp('status');
  }

  // What the run state draws, null without one.
  get activityMark() {
    return BADGE_ACTIVITIES[this.activity] ?? null;
  }

  // One colour name reaches the class list, because the styles are written that
  // way: the run state's role when one is set, then the status, then the colour
  // role. status and scheme stay as the host set them.
  get paintedScheme() {
    return this.activityMark?.role || this.status || this.scheme;
  }

  // The text the badge draws: the host's, else the run state's word.
  get drawnText() {
    const mark = this.activityMark;
    return this.text || (mark ? this.sfWord(mark.word) : '');
  }

  // The icon shortcut the badge draws: the host's, else the run state's.
  get drawnIcon() {
    return this.icon || this.activityMark?.icon || '';
  }

  // The spinner stands in the icon's place only while the host gave no icon.
  get activitySpinner() {
    return Boolean(this.activityMark?.spinner && !this.icon);
  }

  // Null when the attribute is not there, '' when it is there and empty: an
  // empty icon-start suppresses the icon shortcut, an absent one lets it
  // through. icon-left and icon-right write these through the dated aliases.
  get iconStart() {
    return this.getAttribute('icon-start');
  }

  set iconStart(value) {
    super.iconStart = value;
  }

  get iconEnd() {
    return this.getAttribute('icon-end');
  }

  set iconEnd(value) {
    super.iconEnd = value;
  }

  // ─── overflow="wrap" (1.10.0, owner decision 2026-12-26) ───────
  // The drawn text while the badge wraps, else null. A name and value badge
  // never wraps (C317), nor an icon alone or a figure: the template leaves
  // the class out there.
  wrappedText() {
    return this.querySelector(':scope > .sf-badge--wrap > .sf-badge-text-container > .sf-badge-text');
  }

  // A word wider than the badge breaks with a hyphen, by the button's
  // measure (core/js/word-break.js). A badge that does not
  // wrap is not measured.
  watchHyphens() {
    if (!this._sfHyphens && !this.wrappedText()) return;
    this._sfHyphens ||= createHyphenWatch({
      label: () => this.wrappedText(),
      breaks: (text) => breaksWord(text),
      changed: () => this.requestComponentUpdate('hyphens'),
    });
    this._sfHyphens.follow();
  }

  afterRender(changed) {
    const result = super.afterRender(changed);
    this.watchHyphens();
    return result;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._sfHyphens?.disconnect();
  }

  templateContext() {
    this.noteRetiredMain();
    const props = this.getPropsContext();
    const variant = normalizeBadgeContract(props);

    return this.createTemplateContext({
      ...props,
      // Resolved names the template reads (contracts/template-context.json).
      iconStart: this.iconStart,
      iconEnd: this.iconEnd,
      ...variant,
      appearance: this.appearance,
      paintedScheme: this.paintedScheme,
      drawnText: this.drawnText,
      drawnIcon: this.drawnIcon,
      activitySpinner: this.activitySpinner,
      ariaLabel: this.getAttribute('aria-label') || '',
      // Name and value (C317): the second text and the word said before it.
      // The property value is the state object, so the template reads the
      // attribute through the props context.
      valueText: props.value ?? '',
      valueLabel: props.valueLabel || this.sfWord('value-label'),
      hyphens: Boolean(this._sfHyphens?.on),
      component: this,
    });
  }

  template() {
    return renderBadgeTemplate(this.templateContext());
  }

  get value() {
    return {
      template: this.templateName,
      size: this.size,
      line: this.line,
      appearance: this.appearance,
      type: this.appearance,
      scheme: this.scheme,
      status: this.status,
      hue: this.hue,
      activity: this.activity,
      iconOnly: this.iconOnly,
      tight: this.tight,
      overflow: this.overflow,
      text: this.text,
      icon: this.icon,
      iconLeft: this.iconStart ?? '',
      iconRight: this.iconEnd ?? '',
      iconStart: this.iconStart,
      iconEnd: this.iconEnd,
      iconPosition: this.iconPosition,
      ariaLabel: this.getAttribute('aria-label') || '',
      value: this.getAttribute('value') || '',
      valueLabel: this.getAttribute('value-label') || '',
    };
  }

  // An object writes its keys as attributes (value and valueLabel among
  // them); a string is the second text, the attribute value (C317).
  set value(nextValue) {
    if (nextValue === null || nextValue === undefined || typeof nextValue !== 'object') {
      this.setAttributeValue('value', nextValue);
      return;
    }
    this.setValueAttributes(nextValue);
  }
}

SfBadge.define('sf-badge');
