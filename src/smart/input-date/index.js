import SfBaseElement, {toNumber} from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {noteDeprecated} from '../../core/js/deprecations.js';
import {FIELD_APPEARANCES, FIELD_APPEARANCE_DEFAULT, sayFieldAppearanceFormer} from '../helpers/field-appearance.js';
import {instancePath, partId} from '../../core/js/instance-path';
import {ladderSize} from '../../component/field-size';
import {FormField, ShownValidity, afterPress, syncFieldValidity} from '../helpers/form-field';
import {render} from 'lit';
import {renderDatepickerTemplate} from './js/templates/default';
import {renderDatepickerRibbon} from './js/templates/ribbon.js';
import {formEntry} from './js/form-entry.js';
import {formatPlaceholder, localeDateFormat, localeWeekStart, weekendDays} from './js/locale-calendar.js';
import {anchorFloating} from '../../core/js/float-anchor.js';
import {matchesBreakpoint} from '../../core/js/breakpoints.js';
import {pageLocale} from '../../core/js/page-language';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
import {holdOpenSurfaceMark, isTopOpenSurface} from '../../core/js/open-surface-mark';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Between the two dates of a range in its one field: an en dash with a space
// on each side, «01.09.2026 – 07.09.2026» (owner decision C62).
const RANGE_SEPARATOR = ' \u2013 ';

// The legacy setting names (SM-DP-2): read by the element itself until the
// date, each use noted once per page in SF.deprecations (the alias rows are
// manifest-only, no shim: the canonical name wins when both are set).
function noteLegacyName(from, to) {
    noteDeprecated({component: 'sf-input-date', kind: 'attribute', from, to,
        since: '2026-11-17', remove_after: '2027-01-01'});
}
// The ribbon of months on a phone: how many months it shows before and after
// the one it opens on, and how many it adds as it nears an end.
const RIBBON_BEFORE = 3;
const RIBBON_AFTER = 12;
const RIBBON_STEP = 6;
const YEARS_PAGE_SIZE = 18;
// The kinds of a special day a site passes (owner decision C198).
const HOLIDAY_KINDS = new Set(['holiday', 'day-off', 'working-day']);
// The inks a day mark may take (CL-6); a mark without a known tone is primary.
const MARK_TONES = new Set(['primary', 'error', 'warning', 'success', 'tertiary', 'neutral']);
// A count over this is drawn as «99+» (the screen reader still hears it whole).
const MARK_COUNT_CAP = 99;

// One day's mark as the grid draws it, or null for none (CL-6): a count of 1
// or none is a dot, 2 and more a small number; a count under 1, or one that is
// no number, is no mark. The label is the host's own words for the day.
function readDayMark(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    let count = null;
    if (raw.count !== undefined && raw.count !== null && raw.count !== '') {
        const number = Number(raw.count);
        if (!Number.isFinite(number)) return null;
        count = Math.floor(number);
        if (count < 1) return null;
    }
    const label = typeof raw.label === 'string' ? raw.label.trim() : '';
    const tone = MARK_TONES.has(raw.tone) ? raw.tone : 'primary';
    const text = count !== null && count >= 2 ? (count > MARK_COUNT_CAP ? `${MARK_COUNT_CAP}+` : String(count)) : '';
    return {count, tone, label, text};
}

function padDatePart(value) {
    return String(value).padStart(2, '0');
}

function formatIsoDate(date) {
    return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;
}

// A date, a time of day, or both, in the declared format. `minutes` is the
// time of day as minutes after midnight (0-1439), null for none; HH and mm are
// the hours (00-23) and the minutes (00-59).
function formatDateValue(date, format = 'YYYY.MM.DD', minutes = null) {
    if (!date && minutes === null) {
        return '';
    }

    const tokens = {};
    if (date) {
        Object.assign(tokens, {
            YYYY: String(date.getFullYear()),
            YY: String(date.getFullYear()).slice(-2),
            MM: padDatePart(date.getMonth() + 1),
            DD: padDatePart(date.getDate()),
        });
    }
    if (minutes !== null) {
        Object.assign(tokens, {
            HH: padDatePart(Math.floor(minutes / 60)),
            mm: padDatePart(minutes % 60),
        });
    }

    return String(format || 'YYYY.MM.DD').replace(
        /YYYY|YY|MM|DD|HH|mm/g,
        (token) => tokens[token] || token,
    );
}

// The time of day (mode datetime and time). The value is the wall clock as the
// host wrote it: hh:mm for a time, yyyy-mm-ddThh:mm for a date and a time.
// Seconds, a fraction and a zone are read past (the host owns the time zone)
// and a change writes the minute.
const MODES = ['date', 'datetime', 'time'];
const LAST_MINUTE = 24 * 60 - 1;
const ISO_TIME_RE = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;
const ISO_DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function minutesOf(hours, minutes) {
    if (!Number.isInteger(hours) || hours < 0 || hours > 23) return null;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 59) return null;
    return hours * 60 + minutes;
}

function parseIsoTime(value) {
    const match = String(value ?? '').trim().match(ISO_TIME_RE);
    return match ? minutesOf(Number(match[1]), Number(match[2])) : null;
}

function formatIsoTime(minutes) {
    return `${padDatePart(Math.floor(minutes / 60))}:${padDatePart(minutes % 60)}`;
}

// {day, minutes} of an ISO date or date and time; minutes null for a day alone.
function parseIsoDateTime(value) {
    const match = String(value ?? '').trim().match(ISO_DATE_TIME_RE);
    if (!match) return null;
    const day = parseDate(match[1]);
    if (!day) return null;
    if (match[2] === undefined) return {day, minutes: null};
    const minutes = minutesOf(Number(match[2]), Number(match[3]));
    return minutes === null ? null : {day, minutes};
}

function isValidDate(date) {
    return date instanceof Date && !Number.isNaN(date.getTime());
}

// A year has four digits: 1000 to 9999. Without the bound a glued paste such
// as «20.11.202630.10.2026» read as year 202630 and was stored as a date
// nobody meant.
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;

function calendarDate(year, month, day) {
    if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
        return null;
    }

    const date = new Date(year, month - 1, day);
    // new Date reads years below 100 as 19xx; the bound above keeps them out.
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    return date;
}

function parseDate(value) {
    if (!value) {
        return null;
    }

    const match = String(value).match(ISO_DATE_RE);
    if (!match) {
        return null;
    }

    const [, year, month, day] = match;
    return calendarDate(Number(year), Number(month), Number(day));
}

// The declared format as an anchored pattern: YYYY is four digits, YY two,
// DD and MM one or two, and whatever stands between them in the format is a
// separator -- any of . / - , or a space, so «20/11/2026» lands in a
// DD.MM.YYYY field. The whole text has to be one date: it read every run of
// digits it found and took the first three, so two dates glued together, a
// date with something after it or a five-digit year all made a date.
// A format with a time (HH and mm, hours and minutes) also takes a colon
// between its parts, so «05.11.2026 10:30» lands in DD.MM.YYYY HH:mm. Which
// parts a format must hold depends on the mode: the date's three in date mode,
// those and the time's two in datetime mode, the time's two alone in time mode.
const FORMAT_TOKEN_RE = /YYYY|YY|MM|DD|HH|mm/g;
const TIME_TOKENS = ['HH', 'mm'];
const formatPatterns = new Map();

function formatPattern(format, mode = 'date') {
    const written = String(format || (mode === 'time' ? 'HH:mm' : 'DD.MM.YYYY'));
    const key = `${mode}|${written}`;
    if (formatPatterns.has(key)) return formatPatterns.get(key);
    const tokens = written.match(FORMAT_TOKEN_RE) || [];
    const dateTokens = tokens.filter((token) => !TIME_TOKENS.includes(token));
    const timeTokens = tokens.filter((token) => TIME_TOKENS.includes(token));
    const digits = {YYYY: '(\\d{4})', YY: '(\\d{2})', MM: '(\\d{1,2})', DD: '(\\d{1,2})', HH: '(\\d{1,2})', mm: '(\\d{2})'};
    const separator = timeTokens.length ? '[\\s./,:-]+' : '[\\s./,-]+';
    const source = written
        .split(FORMAT_TOKEN_RE)
        .map((literal) => (literal ? separator : ''))
        .reduce((pattern, literal, index) => pattern + literal + (index < tokens.length ? digits[tokens[index]] : ''), '');
    const hasDate = dateTokens.length === 3
        && dateTokens.includes('MM') && dateTokens.includes('DD')
        && (dateTokens.includes('YYYY') || dateTokens.includes('YY'));
    const hasTime = timeTokens.length === 2 && timeTokens.includes('HH') && timeTokens.includes('mm');
    const usable = mode === 'time'
        ? hasTime && !dateTokens.length
        : mode === 'datetime' ? hasDate && hasTime : hasDate && !timeTokens.length;
    const pattern = usable ? {re: new RegExp(`^${source}$`), tokens} : null;
    formatPatterns.set(key, pattern);
    return pattern;
}

function parseDateValue(value, format = 'DD.MM.YYYY') {
    if (!value) {
        return null;
    }

    if (value instanceof Date) {
        return isValidDate(value)
            ? new Date(value.getFullYear(), value.getMonth(), value.getDate())
            : null;
    }

    const text = String(value).trim();
    if (ISO_DATE_RE.test(text)) {
        return parseDate(text);
    }

    const pattern = formatPattern(format);
    const match = pattern ? text.match(pattern.re) : null;
    if (!match) {
        return null;
    }

    const values = {};
    pattern.tokens.forEach((token, index) => {
        values[token] = Number(match[index + 1]);
    });

    const year = values.YYYY ?? values.YY + 2000;
    return calendarDate(year, values.MM, values.DD);
}

// A value of any mode as {day, minutes}, or null when it is not one: the ISO
// form first, then the declared format, the whole text one value. `typed`
// asks for the whole of it -- a datetime typed without its time is not read
// as midnight; a stored day alone is (the host wrote no time).
function parseModeValue(value, format, mode = 'date', {typed = false} = {}) {
    if (mode === 'date') {
        const day = parseDateValue(value, format);
        return day ? {day, minutes: null} : null;
    }
    const text = String(value ?? '').trim();
    if (!text) return null;
    if (mode === 'time') {
        const iso = parseIsoTime(text);
        if (iso !== null) return {day: null, minutes: iso};
    } else {
        const iso = parseIsoDateTime(text);
        if (iso && !(typed && iso.minutes === null)) return iso;
        if (iso) return null;
    }
    const pattern = formatPattern(format, mode);
    const match = pattern ? text.match(pattern.re) : null;
    if (!match) return null;
    const values = {};
    pattern.tokens.forEach((token, index) => {
        values[token] = Number(match[index + 1]);
    });
    const minutes = minutesOf(values.HH, values.mm);
    if (minutes === null) return null;
    if (mode === 'time') return {day: null, minutes};
    const day = calendarDate(values.YYYY ?? values.YY + 2000, values.MM, values.DD);
    return day ? {day, minutes} : null;
}

// Typed text that is written as the format (or the ISO form) asks and still
// names no day of the calendar: 31.02.2027, the 13th month. It has its own
// word; any other text that is not a value is told the format.
function namesNoDay(text, format, mode) {
    if (mode === 'time') return false;
    const iso = text.match(mode === 'date' ? ISO_DATE_RE : ISO_DATE_TIME_RE);
    if (iso) return !parseDate(mode === 'date' ? text : iso[1]);
    const pattern = formatPattern(format, mode);
    const match = pattern ? text.match(pattern.re) : null;
    if (!match) return false;
    const values = Object.fromEntries(pattern.tokens.map((token, index) => [token, Number(match[index + 1])]));
    if (mode === 'datetime' && minutesOf(values.HH, values.mm) === null) return false;
    return !calendarDate(values.YYYY ?? values.YY + 2000, values.MM, values.DD);
}

function normalizeMonth(value, fallback = 0) {
    const month = toNumber(value, fallback);

    if (!Number.isFinite(month)) {
        return fallback;
    }

    return Math.max(0, Math.min(11, month));
}

function sameDay(first, second) {
    return (
        first &&
        second &&
        first.getFullYear() === second.getFullYear() &&
        first.getMonth() === second.getMonth() &&
        first.getDate() === second.getDate()
    );
}

function compareDates(first, second) {
    if (!first || !second) {
        return 0;
    }

    const firstTime = new Date(
        first.getFullYear(),
        first.getMonth(),
        first.getDate(),
    ).getTime();
    const secondTime = new Date(
        second.getFullYear(),
        second.getMonth(),
        second.getDate(),
    ).getTime();

    return firstTime - secondTime;
}

function shiftDateByMonth(date, direction) {
    const targetMonth = new Date(date.getFullYear(), date.getMonth() + direction, 1);
    const lastDay = new Date(
        targetMonth.getFullYear(),
        targetMonth.getMonth() + 1,
        0,
    ).getDate();

    targetMonth.setDate(Math.min(date.getDate(), lastDay));
    return targetMonth;
}

function isBetweenDates(date, startDate, endDate) {
    if (!date || !startDate || !endDate) {
        return false;
    }

    return compareDates(date, startDate) > 0 && compareDates(date, endDate) < 0;
}

function normalizeLocale(value = '', node = null) {
    const locale = String(value || '').trim();

    if (locale) {
        return locale;
    }

    // The nearest [lang] first, then the document's: the rule every component
    // follows, rather than this one's own reading of it. A date picker inside a
    // region marked `lang="en"` on a Russian page used to name its months in
    // Russian, because only the document was ever consulted.
    //
    // The region is kept -- `pageLocale`, not `pageLanguage` -- because this
    // value also goes to Intl, and `ru-RU` and `en-GB` name months and start
    // weeks differently from `ru` and `en`. Below this there used to be a fall
    // back to the browser's own language and then to `ru-RU`: unreachable
    // wherever a document exists, and a Russian default everywhere else, which
    // is the opposite of the rule (peer session, 2026-10-11).
    return pageLocale(node ?? globalThis.document?.documentElement ?? null);
}

function capitalizeFirstLetter(value = '') {
    const text = String(value || '');

    if (!text) {
        return '';
    }

    return `${text.charAt(0).toLocaleUpperCase()}${text.slice(1)}`;
}

// One formatter per locale and options: a render names 42 days, 12 months,
// 7 weekdays and the month, and made 63 new Intl.DateTimeFormat for it every
// time (datepicker audit 2026-11-11, §4). A locale Intl refuses throws here as
// it threw before, and the callers keep their fall-backs.
const dateFormats = new Map();

function dateFormat(locale, options) {
    const key = `${locale}|${JSON.stringify(options)}`;
    let format = dateFormats.get(key);
    if (!format) {
        format = new Intl.DateTimeFormat(locale, options);
        dateFormats.set(key, format);
    }
    return format;
}

function getMonthLabel(month, locale) {
    try {
        return capitalizeFirstLetter(
            dateFormat(locale, {month: 'long'}).format(
                new Date(2026, month, 1),
            ),
        );
    } catch {
        return String(month + 1);
    }
}

function getDateLabel(date, locale) {
    try {
        return dateFormat(locale, {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
        }).format(date);
    } catch {
        return formatIsoDate(date);
    }
}

function getWeekdays(locale, weekStart = 1, weekday = 'short') {
    const sunday = new Date(2026, 0, 4);
    return Array.from({length: 7}, (_, index) => {
        const day = new Date(sunday);
        day.setDate(sunday.getDate() + ((weekStart + index) % 7));
        try {
            return dateFormat(locale, {weekday}).format(day);
        } catch {
            return String((weekStart + index) % 7);
        }
    });
}

// Quick ranges (owner, 2026-10-15). A relative one is resolved against today
// in the person's own time zone, every time it is drawn, so a host that stores
// «last 7 days» gets the last seven days tomorrow too. Weeks start where the
// grid starts them. The calendar periods are whole (owner decision C293,
// 2026-11-17, DF-5): this week runs to its last day, this month to its last
// day, this year to 31 December; they ended today, so «this week» meant
// Monday to today and said something else than its name. The rolling ones
// (last 7 and 30 days) end today. Last week and this year were missing; a
// deadline's forward periods (tomorrow, next week, next month) are here too.
const RELATIVE_PRESETS = ['today', 'yesterday', 'last-7-days', 'last-30-days', 'this-week', 'last-week', 'this-month', 'last-month',
    'this-year', 'tomorrow', 'next-week', 'next-month'];

function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function resolveRelativePreset(id, today, weekStart = 1) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const weekFirst = addDays(day, -((day.getDay() - weekStart + 7) % 7));
    switch (id) {
        case 'today': return [day, day];
        case 'yesterday': return [addDays(day, -1), addDays(day, -1)];
        case 'tomorrow': return [addDays(day, 1), addDays(day, 1)];
        case 'last-7-days': return [addDays(day, -6), day];
        case 'last-30-days': return [addDays(day, -29), day];
        case 'this-week': return [weekFirst, addDays(weekFirst, 6)];
        case 'last-week': return [addDays(weekFirst, -7), addDays(weekFirst, -1)];
        case 'next-week': return [addDays(weekFirst, 7), addDays(weekFirst, 13)];
        case 'this-month': return [new Date(day.getFullYear(), day.getMonth(), 1), new Date(day.getFullYear(), day.getMonth() + 1, 0)];
        case 'last-month': return [new Date(day.getFullYear(), day.getMonth() - 1, 1), new Date(day.getFullYear(), day.getMonth(), 0)];
        case 'next-month': return [new Date(day.getFullYear(), day.getMonth() + 1, 1), new Date(day.getFullYear(), day.getMonth() + 2, 0)];
        case 'this-year': return [new Date(day.getFullYear(), 0, 1), new Date(day.getFullYear(), 11, 31)];
        default: return null;
    }
}

function presetTextKey(id) {
    return `preset_${String(id).replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase())}`;
}

// Every word this picker says, in the languages it ships with. A product adds
// any other through SF.language.register('sf-input-date', code, words) -- which
// an if/else on «ru» did not allow at all.
// Every word is lang/<locale>.json runtime (standard 1.3.8 §11); the code's
// camelCase keys read as the files' kebab-case ones.
const wordKey = (key) => String(key).replace(/_/gu, '-').replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

function getLabels(node) {
    const keys = ['previousMonth', 'nextMonth', 'previousYears', 'nextYears', 'chooseMonth', 'chooseYear', 'presets', 'customRange',
        'time', 'hours', 'minutes', 'earlierHour', 'laterHour', 'earlierMinute', 'laterMinute', 'timeNotSet',
        'period', 'done', 'chooseStart', 'chooseEnd', 'goToToday', 'close'];
    return Object.fromEntries(keys.map((key) => [key, node.sfWord(wordKey(key))]));
}

// sf-input-date from its component.json (standard simai.smart-component 1.3.8
// §3, §4, §4.4, §7.1.1, §8, §11, §16.20, §17.1). It stays a leaf: the one
// interactive part it places is its own text box. The settings are attributes
// and properties made by core/js/element-manifest.js, the panel actions answer
// an outcome, change leaves once (the shim sends sf-datepicker-change and
// sf-change after it), and the host is the form control through
// ElementInternals.
const DatepickerElement = elementFromManifest(manifest, {
    base: SfBaseElement,
    lang: languageFiles,
    source: 'ru',
    aliases,
    actions: {
        'open-panel'({options} = {}) {
            if (this.disabled) return 'disabled';
            if (this.valueLocked) return 'readonly';
            this._openPanel(options || {});
            return 'applied';
        },
        'close-panel'({options} = {}) {
            if (!this.open && !this._sheetOpen) return 'unchanged';
            this._closePanel(options || {});
            return 'applied';
        },
        'toggle-panel'() {
            const open = this.open || this._sheetOpen;
            if (!open && this.disabled) return 'disabled';
            if (!open && this.valueLocked) return 'readonly';
            this._togglePanel();
            return 'applied';
        },
        'choose-preset'({item} = {}) {
            if (this.disabled) return 'disabled';
            if (this.valueLocked) return 'readonly';
            if (!item || item.disabled || !this.range) return 'unavailable-preset';
            this._choosePreset(item);
            return 'applied';
        },
        // Draw the day marks again (CL-6): for a dayMarks function whose data
        // changed; a new map or attribute draws by itself.
        'refresh'() {
            this.redrawDayMarks();
            return 'applied';
        },
        'choose-custom-range'() {
            if (this.disabled) return 'disabled';
            if (this.valueLocked) return 'readonly';
            if (!this.range) return 'not-a-range';
            if (this._sheetOpen) this.pickRibbonCustomRange();
            else this._chooseCustomRange();
            return 'applied';
        },
    },
});

class SfDatepicker extends ShownValidity(FormField(DatepickerElement)) {
    constructor() {
        super();
        this._input = null;
        this._documentClickHandler = this.handleDocumentClick.bind(this);
        this._documentKeydownHandler = this.handleDocumentKeydown.bind(this);
        this._focusoutHandler = this.handleFocusout.bind(this);
        this.addEventListener('focusout', this._focusoutHandler);
        this._viewportHandler = this.positionPanel.bind(this);
        this._focusCalendarOnOpen = false;
        this._focusDateAfterRender = false;
        // The typed text the field refused, null for none (refuseTyped()).
        this._refused = null;

        this.state = {
            openAbove: false,
            yearPageStart: null,
            activeDate: '',
        }
        this.refs = {
            input: this.createRef(),
            datePickerRoot: this.createRef(),
            datePickerPanel: this.createRef(),
        }
    }

    static get props() {
        // The manifest's settings, read as the component always read them:
        // its own entries win where they keep an attribute's old reading.
        return {
            ...super.props,
            templateName: {attribute: 'template', default: 'default'},
            value: {default: ''},
            date: {default: ''},
            startValue: {attribute: 'start-value', default: ''},
            endValue: {attribute: 'end-value', default: ''},
            maxDate: {default: ''},
            minDate: {default: ''},
            // What is chosen: a date (the default), a date and a time, or a
            // time of day alone; the window of the day and the minute step.
            mode: {default: 'date'},
            minTime: {attribute: 'min-time', default: ''},
            maxTime: {attribute: 'max-time', default: ''},
            minuteStep: {type: Number, attribute: 'minute-step', default: 1},
            range: {type: Boolean, default: false},
            month: {type: Number, default: null},
            year: {type: Number, default: null},
            context: {default: ''},
            // No default: the page's language says it (see get weekStart).
            weekStart: {type: Number, default: null},
            // The days off, drawn red: the locale's when empty, "none", or a
            // list of days 0-7 (see get weekendDays).
            weekend: {default: ''},
            locale: {default: ''},
            // No default: the locale's order and signs (see get format).
            format: {default: ''},
            rootClass: {default: ''},
            closeOnSelect: {type: Boolean, default: true},
            input: {type: Boolean, default: true},
            open: {type: Boolean, default: false},
            portal: {type: Boolean, default: true},
            appearance: {default: FIELD_APPEARANCE_DEFAULT, values: [...FIELD_APPEARANCES]},
            inputType: {attribute: 'input-type', default: ''},
            size: {default: '1'},
            inputSize: {attribute: 'input-size', default: '1'},
            inputName: {attribute: 'input-name', default: ''},
            // Read by inputName after input-name; declared so the manifest names it.
            name: {attribute: 'name', default: ''},
            placeholder: {default: ''},
            label: {default: ''},
            ariaLabel: {attribute: 'aria-label', default: ''},
            // A date can be typed; a host that wants the grid alone says so.
            readonly: {type: Boolean, default: false},
            disabled: {type: Boolean, default: false},
            required: {type: Boolean, default: false},
            // Said by the host and drawn by the field: the red border and
            // aria-invalid on the native input, and the message under it.
            // Removing it puts both back (Larena acceptance, 2026-10-22).
            invalid: {type: Boolean, default: false},
            errorMessage: {attribute: 'error-message', default: ''},
            iconStart: {type: String, attribute: 'icon-start', default: null},
            leftIcon: {attribute: 'left-icon', default: ''},
            inputRootClass: {attribute: 'input-root-class', default: ''},
            mask: {type: Boolean, default: false},
            maskPattern: {attribute: 'mask-pattern', default: ''},
            maskLazy: {attribute: 'mask-lazy', default: false},
            maskPlaceholderChar: {attribute: 'mask-placeholder-char', default: '_'},
            maskOptions: {attribute: 'mask-options', default: ''},
            // Quick ranges, range mode only: built-in ids, comma separated, or
            // the property as [{id, label, relative} | {id, label, range: [from, to]}].
            presets: {default: ''},
            // The chosen quick range. Set by a host, it wins over start-value and
            // end-value: a stored «last-7-days» is resolved when drawn.
            preset: {default: ''},
            // The site's special days (owner decision C198): holidays, moved
            // days off and moved working days, the property as a list or JSON
            // in the attribute (see get holidays).
            holidays: {default: ''},
            // Marks on days (CL-6): a dot or a count of the day's events, the
            // property as a function of the ISO day or a map by ISO day, the
            // attribute as JSON of the map (see get dayMarks).
            dayMarks: {attribute: 'day-marks', default: ''},
        };
    }

    // The panel's id comes from the instance path (§7.1.1), never from a counter.
    get _panelId() {
        return partId(instancePath(this, {kind: 'sf-input-date'}), 'panel');
    }

    connectedCallback() {
        // What a form reset returns to (§17.1 item 4): the value as written.
        if (!this._written) {
            this._written = Object.fromEntries(['date', 'start-value', 'end-value', 'preset']
                .map((name) => [name, this.getAttribute(name)]));
        }
        this.upgradeProperty('value');
        this.upgradeProperty('presets');
        this.upgradeProperty('holidays');
        this.upgradeProperty('dayMarks');
        super.connectedCallback();
    }

    upgradeProperty(name) {
        if (!Object.prototype.hasOwnProperty.call(this, name)) {
            return;
        }

        const value = this[name];
        delete this[name];
        this[name] = value;
    }

    get componentName() {
        return 'datepicker';
    }

    get templateName() {
        return this.getAttribute('template') || 'default';
    }

    // date (the default), datetime or time. A range is a range of dates: it is
    // read in date mode only.
    get mode() {
        return this.getEnumAttr('mode', MODES, 'date');
    }

    get hasTime() {
        return this.mode !== 'date';
    }

    // The stored value read in its mode, {day, minutes}, or null.
    get selectedValue() {
        return parseModeValue(this.date, this.format, this.mode);
    }

    get selectedDate() {
        if (this.mode === 'date') return parseDateValue(this.date, this.format);
        return this.selectedValue?.day ?? null;
    }

    // The chosen time of day in minutes after midnight, or null. A stored day
    // without a time, in datetime mode, reads as midnight.
    get selectedMinutes() {
        if (!this.hasTime) return null;
        const value = this.selectedValue;
        if (!value) return null;
        return value.minutes ?? (value.day ? 0 : null);
    }

    // The time the panel shows: the value's, or one set on the panel before a
    // day was chosen (datetime mode), or none.
    get currentMinutes() {
        return this.selectedMinutes ?? this._draftMinutes ?? null;
    }

    // The value as the component writes it: yyyy-mm-dd, yyyy-mm-ddThh:mm or hh:mm.
    isoOf(value) {
        if (!value) return '';
        if (this.mode === 'time') return value.minutes === null ? '' : formatIsoTime(value.minutes);
        if (!value.day) return '';
        if (this.mode === 'date') return formatIsoDate(value.day);
        return `${formatIsoDate(value.day)}T${formatIsoTime(value.minutes ?? 0)}`;
    }

    get minuteStep() {
        const step = this.getNumberAttr('minute-step', 1);
        return Number.isInteger(step) && step >= 1 && step <= 60 ? step : 1;
    }

    get minTime() {
        return this.getAttribute('min-time') || '';
    }

    get maxTime() {
        return this.getAttribute('max-time') || '';
    }

    // A bound (min-date, max-date) as {day, minutes}: in datetime mode it may
    // carry a time, which holds on its own day.
    readBound(text) {
        if (!text || this.mode === 'time') return null;
        if (this.mode === 'date') {
            const day = parseDateValue(text, this.format);
            return day ? {day, minutes: null} : null;
        }
        return parseIsoDateTime(text) ?? parseModeValue(text, this.format, 'datetime');
    }

    // The times a day allows, in minutes: min-time to max-time, narrowed on the
    // day of a bound that carries a time.
    timeWindow(day = null) {
        let lo = parseIsoTime(this.minTime) ?? 0;
        let hi = parseIsoTime(this.maxTime) ?? LAST_MINUTE;
        if (this.mode === 'datetime' && day) {
            const min = this.readBound(this.minDate);
            const max = this.readBound(this.maxDate);
            if (min?.minutes != null && sameDay(day, min.day)) lo = Math.max(lo, min.minutes);
            if (max?.minutes != null && sameDay(day, max.day)) hi = Math.min(hi, max.minutes);
        }
        return {lo, hi};
    }

    // The allowed time nearest to `minutes` in the direction given: inside the
    // day's window and on the minute step (counted from the hour). Null when
    // the day allows none.
    fitMinutes(minutes, day = null, direction = 1) {
        const {lo, hi} = this.timeWindow(day);
        const step = this.minuteStep;
        const onStep = (value) => (value % 60) % step === 0;
        const seek = (from, by) => {
            for (let value = from; value >= lo && value <= hi; value += by) if (onStep(value)) return value;
            return null;
        };
        if (minutes < lo) return seek(lo, 1);
        if (minutes > hi) return seek(hi, -1);
        const by = direction < 0 ? -1 : 1;
        return seek(minutes, by) ?? seek(minutes, -by);
    }

    timeAllowed(minutes, day = null) {
        const {lo, hi} = this.timeWindow(day);
        return minutes >= lo && minutes <= hi && (minutes % 60) % this.minuteStep === 0;
    }

    get primaryDate() {
        const preset = this.activePreset;
        if (preset) return preset.to;
        return this.selectedDate || this.startDate;
    }

    get presets() {
        return this._presetList ?? (this.getAttribute('presets') || '');
    }

    set presets(next) {
        if (Array.isArray(next)) {
            this._presetList = next;
            this.requestComponentUpdate('presets');
            return;
        }
        this._presetList = null;
        this.setState({presets: next ? String(next) : ''});
    }

    get preset() {
        return this.getAttribute('preset') || '';
    }

    // The special days a site passes (owner decision C198, 2026-11-15,
    // prototype calendar-holidays-and-more-study.html#q-cal-holidays,
    // variant C; closes the open part of C62): [{date: 'YYYY-MM-DD', kind:
    // 'holiday' | 'day-off' | 'working-day', name?}]. The Framework ships no
    // country calendar: the dates change by decree and differ by region and
    // company, so the site gives them. A holiday and a moved day off take the
    // day-off ink; a working day (a moved working Saturday) the weekday's.
    // Set as a property (a list) or as JSON in the attribute; anything else,
    // and any entry without a date or a known kind, is no special day.
    get holidays() {
        if (Array.isArray(this._holidayList)) return this._holidayList;
        const raw = this.getAttribute('holidays');
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    set holidays(next) {
        if (Array.isArray(next)) {
            this._holidayList = next;
            this._holidayMap = null;
            this.requestComponentUpdate('holidays');
            return;
        }
        this._holidayList = null;
        this._holidayMap = null;
        this.setState({holidays: typeof next === 'string' ? next : (next ? JSON.stringify(next) : '')});
    }

    // date -> {kind, name}, read once per list.
    get holidayDays() {
        const list = this.holidays;
        const key = Array.isArray(this._holidayList) ? this._holidayList : this.getAttribute('holidays');
        if (this._holidayMap && this._holidayMapKey === key) return this._holidayMap;
        const map = new Map();
        for (const entry of list) {
            const date = typeof entry?.date === 'string' ? entry.date.trim() : '';
            if (!/^\d{4}-\d{2}-\d{2}$/u.test(date) || !HOLIDAY_KINDS.has(entry?.kind)) continue;
            const name = typeof entry.name === 'string' ? entry.name.trim() : '';
            map.set(date, {kind: entry.kind, name});
        }
        this._holidayMap = map;
        this._holidayMapKey = key;
        return map;
    }

    // A day as the calendar draws it: off or not, and its accessible name --
    // the date, the special day's name, «выходной» for a day off. A day the
    // site listed keeps its mark (the dot under the number, `special`), and
    // its kind wins over the week's days off.
    dayFacts(date, value, daysOff, locale = this.locale) {
        const special = this.holidayDays.get(value) || null;
        const weekend = special ? special.kind !== 'working-day' : daysOff.has(date.getDay());
        const mark = this.dayMarkOf(value);
        const parts = [getDateLabel(date, locale)];
        if (special?.name) parts.push(special.name);
        if (weekend) parts.push(this.sfWord('day-off'));
        // The day's mark (CL-6) is said last: the date, the holiday, then
        // «3 события» or the host's label.
        if (mark) parts.push(this.dayMarkWords(mark));
        return {weekend, special: Boolean(special), specialName: special?.name || '', mark, label: parts.join(', ')};
    }

    // The line under the grid (C198): drawn only when the site gave special
    // days, two text lines high in every month so the panel keeps its size.
    // It names the day under the pointer, else the day with the focus, else
    // the chosen one in the month shown, when that day has a name.
    get dayLine() {
        if (!this.holidayDays.size) return null;
        const isoOf = (date) => (date instanceof Date && !Number.isNaN(date.getTime()) ? formatIsoDate(date) : '');
        // The chosen day only while its month is the one shown.
        const chosen = this.selectedDate || this.startDate;
        const shown = chosen instanceof Date && chosen.getFullYear() === this.year && chosen.getMonth() === this.month;
        const iso = this._lineDay || (this._daysFocused ? isoOf(this.activeDate) : '') || (shown ? isoOf(chosen) : '');
        const special = iso ? this.holidayDays.get(iso) : null;
        if (!special?.name) return {date: '', name: ''};
        const date = parseDate(iso);
        let day = iso;
        try {
            day = dateFormat(this.locale, {day: 'numeric', month: 'long'}).format(date);
        } catch { /* the ISO date stays */ }
        return {date: day, name: special.name};
    }

    noteDaysFocus(focused) {
        if (!this.holidayDays.size || this._daysFocused === focused) return;
        this._daysFocused = focused;
        this.requestComponentUpdate('holidays');
    }

    showDayLine(value) {
        if (!this.holidayDays.size || this._lineDay === value) return;
        this._lineDay = value;
        this.requestComponentUpdate('holidays');
    }

    // Marks on days (CL-6, calendar layout study 2026-11-18, mini month with
    // events): the property as a function (isoDate) -> {count?, tone?, label?}
    // | null, asked for each day drawn, or as a map {isoDate: {...}}; the
    // attribute as JSON of the map. A host whose function reads new data asks
    // for a new drawing with refresh(). Anything else is no marks.
    get dayMarks() {
        if (this._dayMarks) return this._dayMarks;
        const raw = this.getAttribute('day-marks');
        if (!raw) return null;
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
        } catch {
            return null;
        }
    }

    set dayMarks(next) {
        if (typeof next === 'function' || (next && typeof next === 'object' && !Array.isArray(next))) {
            this._dayMarks = next;
            this.redrawDayMarks();
            return;
        }
        this._dayMarks = null;
        this.setState({dayMarks: typeof next === 'string' ? next : ''});
        this.redrawDayMarks();
    }

    // The mark of one ISO day, or null. A function that throws marks nothing
    // and is reported once per drawing, not once per day.
    dayMarkOf(value) {
        const marks = this.dayMarks;
        if (!marks) return null;
        if (typeof marks === 'function') {
            try {
                return readDayMark(marks(value));
            } catch (error) {
                if (!this._dayMarkFailed) {
                    this._dayMarkFailed = true;
                    this.reportComponentError?.(error, 'day-marks');
                    queueMicrotask(() => { this._dayMarkFailed = false; });
                }
                return null;
            }
        }
        return Object.prototype.hasOwnProperty.call(marks, value) ? readDayMark(marks[value]) : null;
    }

    // What a screen reader hears of a mark after the day's name: the host's
    // label, else the count in the page language's plural («3 события»), else
    // that the day has some.
    dayMarkWords(mark) {
        if (!mark) return '';
        if (mark.label) return mark.label;
        if (mark.count !== null) return this.sfWord('mark-count', {count: mark.count});
        return this.sfWord('mark-present');
    }

    // The grid and the open phone ribbon drawn again with the marks as they
    // are now.
    redrawDayMarks() {
        this.requestComponentUpdate('day-marks');
        if (this._sheetOpen && this._ribbon) this.renderRibbon();
    }

    set preset(next) {
        this.setState({preset: next ? String(next) : ''});
    }

    // Each quick range resolved for today: its dates, clamped to min and max,
    // and disabled when nothing of it is left.
    get presetItems() {
        if (!this.range) return [];
        const raw = Array.isArray(this.presets)
            ? this.presets
            : String(this.presets).split(/[\s,]+/).filter(Boolean);
        const today = new Date();
        const min = this.setMinDate();
        const max = this.setMaxDate();
        return raw.map((entry) => {
            const item = typeof entry === 'string' ? {id: entry, relative: entry} : {...entry};
            if (!item?.id) return null;
            let dates = null;
            if (item.relative) dates = resolveRelativePreset(item.relative, today, this.weekStart);
            else if (Array.isArray(item.range)) {
                const from = parseDateValue(item.range[0], this.format);
                const to = parseDateValue(item.range[1], this.format);
                if (from && to) dates = compareDates(from, to) <= 0 ? [from, to] : [to, from];
            }
            if (!dates) return null;
            let [from, to] = dates;
            if (min && compareDates(from, min) < 0) from = min;
            if (max && compareDates(to, max) > 0) to = max;
            const disabled = compareDates(from, to) > 0;
            const label = item.label
                || (RELATIVE_PRESETS.includes(item.id) ? this.sfWord(wordKey(presetTextKey(item.id))) : item.id);
            return {id: String(item.id), label, relative: item.relative || null, from, to, disabled,
                pressed: this.preset === String(item.id)};
        }).filter(Boolean);
    }

    get activePreset() {
        const id = this.preset;
        if (!id || !this.range) return null;
        const item = this.presetItems.find((one) => one.id === id);
        return item && !item.disabled ? item : null;
    }

    get startDate() {
        return parseDateValue(this.startValue, this.format);
    }

    get endDate() {
        return parseDateValue(this.endValue, this.format);
    }

    // `value` is the initial value; `date` is the component's own. The getter
    // read `date || value`, so once a date set by the `value` attribute was
    // cleared -- the person emptied the field, or code set '' -- the attribute
    // came back and the old date with it: the value could not be cleared, and
    // the change said the old date (field renderers' date editor, ui-admin's
    // datetime). A present `date`, even empty, is the value now.
    get date() {
        if (this.hasAttribute('date')) return this.getAttribute('date') || '';
        return this.getAttribute('value') || '';
    }

    // An empty date removes the `date` attribute, which let `value` back in; a
    // cleared value over an initial one is kept as date="".
    setState(nextState = {}, callback = null) {
        super.setState(nextState, callback);
        const has = (key) => nextState && typeof nextState === 'object'
            && Object.prototype.hasOwnProperty.call(nextState, key);
        const clears = has('date') && !nextState.date;
        if (clears && this.hasAttribute('value')) this.setAttribute('date', '');
        // The grid's month written by the component itself (a date chosen, an
        // arrow, the month list), not by a host: the next opening may move it.
        if (has('year') || has('month')) this._gridMoved = true;
        // A value written -- a day chosen, a host's property -- takes the
        // place of a refused text, also when it is the value held before.
        if (has('date')) this.dropRefused();
        return this;
    }

    // The month a value is in, as the state that shows it; nothing for a value
    // that is not a date, so an emptied value leaves the grid where it was.
    monthOf(value) {
        const date = this.mode === 'date'
            ? parseDateValue(value, this.format)
            : parseModeValue(value, this.format, this.mode)?.day;
        return date ? {year: date.getFullYear(), month: date.getMonth()} : {};
    }

    // The day the grid opens on: the value's, or today's when there is none --
    // inside min-date and max-date either way.
    get anchorDate() {
        const candidate = this.primaryDate || new Date();
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        if (minDate && compareDates(candidate, minDate) < 0) return minDate;
        if (maxDate && compareDates(candidate, maxDate) > 0) return maxDate;
        return candidate;
    }

    // The calendar opens on the month of the value it holds (Larena acceptance,
    // 2026-10-22: 15.11.2026 typed, the grid opened on August -- the month it
    // was left on). The grid kept the year and month it was last moved to, and
    // a value set by a property, by the attribute or by typing did not move it
    // unless the change came through the component's own selection path. So on
    // opening: text typed but not yet committed is committed first; then the
    // grid goes to the value's month, or -- with no value -- back to today's
    // when the component had moved it (a month a host set stays). Inside
    // min-date/max-date either way. The focused day follows.
    showValueMonth() {
        this.commitTypedText();
        const primaryDate = this.primaryDate;
        if (primaryDate) {
            const anchor = this.anchorDate;
            this.setState({year: anchor.getFullYear(), month: anchor.getMonth(), context: ''});
        } else if (this._gridMoved) {
            this.setState({year: '', month: '', context: ''});
        }
        this._gridMoved = false;
        this.set({activeDate: formatIsoDate(this.anchorDate)});
        return this;
    }

    // What stands in the field, read as a date if it is one. Opening the
    // calendar without leaving the field (a click on it, ArrowDown) fires no
    // change, so the typed date was not the value yet. Text that is not a date
    // is left as it is: the change on leaving the field decides about it.
    commitTypedText() {
        if (!this.typed || !this._input) return this;
        const text = String(this._input.value ?? '').trim();
        if (!text || text === this.displayValue || !parseModeValue(text, this.format, this.mode, {typed: true})) return this;
        this.handleInputChange({target: this._input});
        return this;
    }

    attributeChangedCallback(name, oldValue, newValue) {
        super.attributeChangedCallback(name, oldValue, newValue);
        if ((name === 'value' || name === 'date') && oldValue !== newValue) this.dropRefused();
        // A host that changes the value attribute moves the grid to it: an
        // inline calendar is never opened, so opening cannot do it there.
        if (name === 'value' && oldValue !== null && oldValue !== newValue && this.primaryDate) {
            const date = this.primaryDate;
            this.setState({year: date.getFullYear(), month: date.getMonth()});
        }
        // A new form name holds at once, as a native control's does; the first
        // names wait for the element to connect and draw.
        if ((name === 'input-name' || name === 'name') && oldValue !== newValue && this._written) this.sfSyncForm();
    }

    get value() {
        return this.range ? [this.startValue, this.endValue] : this.date;
    }

    // The value property takes what its getter gives back (component.json
    // x-registry.inputs.value): an ISO date string, or [start, end] for a range.
    // The object {start|startValue|date, end|endValue} older callers pass is
    // still read as that pair, but it is outside the contract. Anything else is
    // read as text (a number, a boolean) or, for any other object, cleared, and
    // a console warning names the shape once per element.
    set value(nextValue) {
        if (Array.isArray(nextValue)) {
            const [startValue = '', endValue = ''] = nextValue;
            this.setState({
                date: startValue || '',
                startValue: startValue || '',
                endValue: endValue || '',
                ...this.monthOf(startValue || endValue),
            });
            return;
        }

        if (nextValue && typeof nextValue === 'object') {
            const startValue =
                nextValue.start || nextValue.startValue || nextValue.date || '';
            const endValue = nextValue.end || nextValue.endValue || '';
            if (!startValue && !endValue) this.warnValueShape(nextValue);
            this.setState({
                date: nextValue.date || startValue || '',
                startValue,
                endValue,
                ...this.monthOf(nextValue.date || startValue || endValue),
            });
            return;
        }

        if (nextValue != null && typeof nextValue !== 'string') this.warnValueShape(nextValue);
        this.setState({
            date: nextValue ? String(nextValue) : '',
            startValue: '',
            endValue: '',
            ...this.monthOf(nextValue),
        });
    }

    warnValueShape(nextValue) {
        if (this._valueShapeWarned) return;
        this._valueShapeWarned = true;
        const shape = nextValue instanceof Date ? 'Date' : typeof nextValue;
        globalThis.console?.warn?.(`[SIMAI Framework] sf-input-date: value takes an ISO date string or [start, end]; a ${shape} was read as ${shape === 'object' || shape === 'Date' ? 'empty' : 'text'}.`);
    }

    setMaxDate() {
        return this.readBound(this.maxDate)?.day ?? null;
    }

    setMinDate() {
        return this.readBound(this.minDate)?.day ?? null;
    }

    get maxDate() {
        return this.getAttribute('max-date') || '';
    }

    get minDate() {
        return this.getAttribute('min-date') || '';
    }

    set date(nextValue) {
        this.setState({
            date: nextValue ? String(nextValue) : '',
            ...this.monthOf(nextValue),
        })
    }

    get startValue() {
        const preset = this.activePreset;
        if (preset) return formatIsoDate(preset.from);
        return this.getAttribute('start-value') || '';
    }

    set startValue(nextValue) {
        this.setState({
            startValue: nextValue ? String(nextValue) : '',
            ...this.monthOf(nextValue),
        })
    }

    get endValue() {
        const preset = this.activePreset;
        if (preset) return formatIsoDate(preset.to);
        return this.getAttribute('end-value') || '';
    }

    set endValue(nextValue) {
        this.setState({
            endValue: nextValue ? String(nextValue) : '',
        })
    }

    get range() {
        return this.mode === 'date' && this.getBooleanAttr('range', false);
    }

    get input() {
        return this.getBooleanAttr('input', true);
    }

    // A read-only field is never open, even when a host writes `open`: its
    // calendar would offer a choice the field does not take (C62).
    get open() {
        return this.getBooleanAttr('open', false) && !(this.input && this.valueLocked);
    }

    get portal() {
        return this.getBooleanAttr('portal', true);
    }

    // The field's look on the setting every field names it with (1.16.0,
    // dispatcher decision 2026-11-17, helpers/field-appearance.js): bordered
    // or filled. input-type is its legacy name, honoured until 2027-01-01,
    // noted in SF.deprecations and said once per page; appearance wins when
    // both are set, and input-type still passes any look of sf-input on.
    get appearance() {
        if (this.hasAttribute('appearance')) {
            const look = String(this.getAttribute('appearance') || '').trim().toLowerCase();
            return FIELD_APPEARANCES.includes(look) ? look : FIELD_APPEARANCE_DEFAULT;
        }
        if (this.hasAttribute('input-type')) {
            sayFieldAppearanceFormer('sf-input-date', {kind: 'attribute', from: 'input-type', to: 'appearance', since: '2026-11-17', journal: 'attribute-input-date-input-type-to-appearance'});
            return String(this.getAttribute('input-type') || '').trim().toLowerCase() || FIELD_APPEARANCE_DEFAULT;
        }
        return FIELD_APPEARANCE_DEFAULT;
    }

    set appearance(value) {
        if (value === null || value === undefined) this.removeAttribute('appearance');
        else this.setAttribute('appearance', String(value));
    }

    get inputType() {
        return this.appearance;
    }

    // `size` is the canonical name, as on every field; `input-size` is its
    // legacy name, honoured until 2027-01-01 and noted in SF.deprecations
    // (aliases.json, SM-DP-2). The canonical name wins when both are set.
    get size() {
        if (this.hasAttribute('size')) return ladderSize(this.getAttribute('size'));
        if (this.hasAttribute('input-size')) noteLegacyName('input-size', 'size');
        return ladderSize(this.getAttribute('input-size'));
    }

    get inputSize() {
        return this.size;
    }

    get inputName() {
        return this.getAttribute('input-name') || this.getAttribute('name') || '';
    }

    // The hint in an empty field: the host's, or -- where a date is typed --
    // the format in the letters of the locale (ДД.ММ.ГГГГ, MM/DD/YYYY,
    // TT.MM.JJJJ), so the person sees the order the field reads (owner
    // decision C62). A range or a read-only field is not typed: no hint.
    get placeholder() {
        const written = this.getAttribute('placeholder') || '';
        if (written || !this.typed) return written;
        return formatPlaceholder(this.format, this.locale);
    }

    // What the form gets (§17.1): the ISO date, never the display text; a
    // range as start/end (an ISO 8601 interval); nothing while disabled. A
    // refused text sends nothing, never the value held before it.
    sfFormValue() {
        if (this.disabled) return null;
        const typed = this.refusedNow;
        if (typed) return typed.read ? this.isoOf(typed.read) : (typed.flag ? null : '');
        if (!this.range) return this.date || '';
        const {startValue, endValue} = this;
        if (startValue && endValue) return `${startValue}/${endValue}`;
        return startValue || '';
    }

    // The value under input-name when that is not the host's own name
    // (js/form-entry.js). sfFormValue() stays the bare value.
    sfSyncForm() {
        if (!this.sfInternals) return;
        try {
            this.sfInternals.setFormValue(...formEntry(this.sfFormValue(), this.getAttribute('input-name') || '', this.getAttribute('name') || ''));
        } catch (error) {
            this.reportComponentError?.(error, 'form');
        }
    }

    fieldValidity() {
        const typed = this.refusedNow;
        const empty = this.range ? !this.startValue : typed ? !typed.read && !typed.flag : !this.date;
        return {
            valueMissing: this.required && !this.disabled && empty,
            message: this.sfWord(this.hasTime ? `value-missing-${this.mode}` : 'value-missing'),
            anchor: this._input || null,
        };
    }

    // A refused text breaks what a native date field would say of it: bad
    // input, the bounds, the step. The words are the component's own, with the
    // bound as the field writes it; they are not under the words' shared keys
    // (range-overflow, ...), which read min and max as numbers.
    sfSyncValidity() {
        const typed = this.refusedNow;
        if (typed?.flag && !this.disabled) syncFieldValidity(this, this._input, {[typed.flag]: typed.message});
        else super.sfSyncValidity();
    }

    // form.reset(): the value as written, without events (§17.1 item 4).
    fieldReset() {
        this.dropRefused();
        for (const [name, value] of Object.entries(this._written || {})) {
            if (value === null) this.removeAttribute(name);
            else this.setAttribute(name, value);
        }
        this.requestComponentUpdate('reset');
    }

    get label() {
        return this.getAttribute('label') || '';
    }

    get disabled() {
        return this.getBooleanAttr('disabled', false);
    }

    get required() {
        return this.getBooleanAttr('required', false);
    }

    get invalid() {
        return this.getBooleanAttr('invalid', false);
    }

    get errorMessage() {
        return this.getAttribute('error-message') || '';
    }

    get closeOnSelect() {
        return this.getBooleanAttr('close-on-select', true);
    }

    // The start of the field is for an icon that says what the date is (a
    // meaning icon, as search is for a search field): none unless the page
    // gives one. The calendar is the field's indicator at its end (owner
    // decision C197, 2026-11-15); it is not this setting.
    // left-icon is its legacy name, honoured until 2027-01-01 and noted in
    // SF.deprecations (aliases.json, SM-DP-2).
    get leftIcon() {
        if (this.hasAttribute('icon-start')) return this.getAttribute('icon-start');
        if (this.hasAttribute('left-icon')) noteLegacyName('left-icon', 'icon-start');
        return this.getAttribute('left-icon') || '';
    }

    // The indicator at the field's end: a clock in time mode, else a calendar.
    get calendarIcon() {
        return this.mode === 'time' ? 'schedule' : 'calendar_today';
    }

    get iconStart() {
        return this.leftIcon;
    }

    get inputRootClass() {
        return this.getAttribute('input-root-class') || '';
    }

    get mask() {
        return this.getBooleanAttr('mask', false);
    }

    get maskPattern() {
        return this.getAttribute('mask-pattern') || this.formatToMask(this.format);
    }

    get maskLazy() {
        return this.hasAttribute('mask-lazy')
            ? this.getBooleanAttr('mask-lazy', false)
            : false;
    }

    get maskPlaceholderChar() {
        return this.getAttribute('mask-placeholder-char') || '_';
    }

    get maskOptions() {
        return this.getAttribute('mask-options') || '';
    }

    get year() {
        const fallback = this.anchorDate.getFullYear();

        return this.hasAttribute('year') ? this.getNumberAttr('year', fallback) : fallback;
    }

    set year(nextValue) {
        this.setState({
            year:
                nextValue === null || typeof nextValue === 'undefined' || nextValue === ''
                    ? ''
                    : String(toNumber(nextValue, new Date().getFullYear())),
        })
        this._gridMoved = false;
    }

    get month() {
        const fallback = this.anchorDate.getMonth();

        return this.hasAttribute('month')
            ? normalizeMonth(this.getAttribute('month'), fallback)
            : fallback;
    }

    set month(nextValue) {
        this.setState({
            month:
                nextValue === null || typeof nextValue === 'undefined' || nextValue === ''
                    ? ''
                    : String(normalizeMonth(nextValue, new Date().getMonth())),
        })
        this._gridMoved = false;
    }

    get contextMode() {
        return this.getEnumAttr('context', ['month', 'year', ''], '');
    }

    // The week starts where the page's language starts it when the attribute
    // does not say: Monday for ru, Sunday for en-US (docs trial 4: a
    // Sunday-first locale needed a manual attribute).
    // Any day may open the week, 0 Sunday to 6 Saturday: the grid counts from
    // it modulo seven. Only Sunday and Monday were kept, so a Saturday-first
    // locale (ar-EG, fa-IR) got Monday (documentation trial 6, 2026-10-18).
    get weekStart() {
        if (this.hasAttribute('week-start')) {
            const day = this.getNumberAttr('week-start', 1);
            return Number.isInteger(day) && day >= 0 && day <= 7 ? day % 7 : 1;
        }
        return localeWeekStart(this.locale);
    }

    get locale() {
        return normalizeLocale(this.getAttribute('locale'), this);
    }

    get weekend() {
        return this.getAttribute('weekend') || '';
    }

    // The days drawn as days off (owner decision C62): the locale's
    // (Intl.Locale#getWeekInfo, Saturday and Sunday where it does not say),
    // none for weekend="none" -- a product whose weekends are working days --
    // or the days the attribute lists, 0 or 7 Sunday to 6 Saturday. They
    // were Saturday and Sunday for every locale and every product.
    get weekendDays() {
        return weekendDays(this.weekend, this.locale);
    }

    // The display format of the mode. A written format the mode cannot use is
    // completed: datetime adds « HH:mm» to a date format, time takes HH:mm.
    // Without one the date's format is the locale's (owner decision C62): the
    // order of the parts and the signs between them from Intl formatToParts --
    // DD.MM.YYYY in ru and de, MM/DD/YYYY in en-US, YYYY-MM-DD in sv-SE. It was
    // DD.MM.YYYY for every language, so an en-US page showed 03.09.2026 for
    // September 3 and read 09/03/2026 as March 9.
    get format() {
        const written = this.getAttribute('format') || '';
        const mode = this.mode;
        if (mode === 'date') return written || localeDateFormat(this.locale);
        if (mode === 'time') return written && formatPattern(written, 'time') ? written : 'HH:mm';
        if (written && formatPattern(written, 'datetime')) return written;
        return `${written && formatPattern(written, 'date') ? written : localeDateFormat(this.locale)} HH:mm`;
    }

    // The name for a field whose label is drawn outside it -- a record panel
    // prints the label itself, and passing it to the control printed it twice.
    get ariaLabel() {
        return this.getProp('ariaLabel') || '';
    }

    // Not typed: a range is always chosen on the grid (one field holding two
    // dates has no single format to read back), so `range` alone makes the
    // field read-only for typing. It is not read-only to the person: the field
    // opens its calendar and changes, so the field is drawn and named as an
    // ordinary one (RG-DP-5) -- only `valueLocked` makes the text box
    // read-only; a range's text box takes no typing instead (pickOnly).
    get readonly() {
        return this.range || this.getBooleanAttr('readonly', false);
    }

    // The host's `readonly`: the value is shown and submitted, never changed
    // here (owner decision C62: a read-only field does not open the calendar).
    // The field opens no panel, and an inline calendar takes no choice -- its
    // days, quick ranges and time stay readable and can be walked through.
    // `readonly` above also counts a range, which is only "not typed": a range
    // still opens its calendar. It opened for the host's `readonly` too, so a
    // value the page said could not be changed could be changed on the grid.
    get valueLocked() {
        return this.getBooleanAttr('readonly', false);
    }

    // A date can be typed. The field was hard-readonly, so a host that edits a
    // date could only pick one on the grid -- and the mask properties beside it
    // reached a field nobody could type in (Larena storage QA, 2026-10-22).
    // A range is still chosen on the grid -- `readonly` already says so.
    get typed() {
        return !this.readonly && !this.disabled;
    }

    // Chosen on the grid only, and still changeable: a range that is neither
    // locked nor disabled. Its text box is not read-only (the field drew as a
    // read-only one, the pale edge of C80, and a screen reader said «read
    // only» of a field that opens its calendar; RG-DP-5): it opens no
    // on-screen keyboard (inputmode none) and takes no typing, paste or drop
    // (handleInputBeforeInput).
    get pickOnly() {
        return !this.typed && !this.valueLocked && !this.disabled;
    }

    // The popup's name (RG-DP-6): the field's own label, as the phone sheet's
    // is; it was the shown month, which the grid and the live line say
    // already. A field without a label or aria-label: a range is the period,
    // the time panel the time, and a single date keeps the month.
    get dialogLabel() {
        if (this.label || this.ariaLabel) return this.label || this.ariaLabel;
        if (this.mode === 'time') return this.labels.time;
        return this.range ? this.labels.period : this.calendarLabel;
    }

    get formattedValue() {
        if (!this.hasTime) return formatDateValue(this.selectedDate, this.format);
        const minutes = this.selectedMinutes;
        if (minutes === null || (this.mode === 'datetime' && !this.selectedDate)) return '';
        return formatDateValue(this.mode === 'time' ? null : this.selectedDate, this.format, minutes);
    }

    get formattedStartValue() {
        return formatDateValue(this.startDate, this.format);
    }

    get formattedEndValue() {
        return formatDateValue(this.endDate, this.format);
    }

    get displayValue() {
        if (!this.range) {
            return this.formattedValue;
        }

        // One field, «с – по»: the two dates with an en dash between spaces
        // (owner decision C62). It was a hyphen, the sign of a compound word.
        if (this.formattedStartValue && this.formattedEndValue) {
            return `${this.formattedStartValue}${RANGE_SEPARATOR}${this.formattedEndValue}`;
        }

        return this.formattedStartValue || this.formattedEndValue || '';
    }

    // The characters the text box holds (SM-DP-1): the longest of the value,
    // the hint in an empty field and a full value of the format -- two dates
    // with the dash for a period, the time with a date-time -- so a period's
    // second date is never cut. The sheet makes the box at least that many
    // figures wide (1ch each, the figures tabular); the field grows, and a
    // narrower column still holds it at its own width.
    get textChars() {
        const sample = new Date(2000, 11, 28);
        const one = this.mode === 'date'
            ? formatDateValue(sample, this.format)
            : formatDateValue(this.mode === 'time' ? null : sample, this.format, 23 * 60 + 59);
        const full = this.range ? `${one}${RANGE_SEPARATOR}${one}` : one;
        return Math.max(full.length, String(this.displayValue || '').length, String(this.placeholder || '').length);
    }

    get displayDate() {
        return new Date(this.year, this.month, 1);
    }

    get isRtl() {
        return (this.closest('[dir]')?.getAttribute('dir') || document.documentElement?.dir) === 'rtl';
    }

    get labels() {
        return getLabels(this);
    }

    get weekdays() {
        return getWeekdays(this.locale, this.weekStart);
    }

    // Which weekday columns are days off, in the order of the weekday row
    // (owner decision C62 «выходные красным», prototypes/datepicker.html: the
    // headers сб and вс take the days' red too). The same days as the grid's.
    get weekdaysOff() {
        const daysOff = this.weekendDays;
        return Array.from({length: 7}, (_, index) => daysOff.has((this.weekStart + index) % 7));
    }

    get calendarLabel() {
        try {
            return dateFormat(this.locale, {
                month: 'long',
                year: 'numeric',
            }).format(this.displayDate);
        } catch {
            return `${this.month + 1}.${this.year}`;
        }
    }

    get activeDate() {
        const candidate = parseDate(this.state.activeDate) || this.primaryDate || this.displayDate;
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        if (minDate && compareDates(candidate, minDate) < 0) return minDate;
        if (maxDate && compareDates(candidate, maxDate) > 0) return maxDate;
        return candidate;
    }

    get normalizedRange() {
        const startDate = this.startDate;
        const endDate = this.endDate;

        if (!startDate || !endDate) {
            return {startDate, endDate};
        }

        if (compareDates(startDate, endDate) <= 0) {
            return {startDate, endDate};
        }

        return {
            startDate: endDate,
            endDate: startDate,
        };
    }

    get days() {
        const firstDay = new Date(this.year, this.month, 1);
        const firstWeekDay = firstDay.getDay();
        const offset = (firstWeekDay - this.weekStart + 7) % 7;
        const gridStartDate = new Date(this.year, this.month, 1 - offset);
        const {startDate, endDate} = this.normalizedRange;
        const hasRangeEnd = Boolean(this.startValue && this.endValue);
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        const activeDate = this.activeDate;
        const today = new Date();
        const daysOff = this.weekendDays;
        return Array.from({length: 42}).map((_, index) => {
            const date = new Date(
                gridStartDate.getFullYear(),
                gridStartDate.getMonth(),
                gridStartDate.getDate() + index,
            );
            const time = date.getTime();

            // A disabled field disables every day: a panel a host holds open,
            // or the inline one, takes no choice (see panelDisabled).
            const disabled = Boolean(
                this.disabled ||
                (minDate && time < minDate.getTime()) ||
                (maxDate && time > maxDate.getTime()),
            );
            const value = formatIsoDate(date);
            // A day off says so in its name (DP-02): the ink is not the
            // only cue. The ink is the calendar's day-off role
            // (--sf-datepicker-day-off, C67 H2), not the error red. A special
            // day of the site (C198) says its own name too.
            const {weekend, special, mark, label} = this.dayFacts(date, value, daysOff);
            return {
                date,
                value,
                formattedValue: formatDateValue(date, this.format),
                label,
                special,
                mark,
                day: date.getDate(),
                today: sameDay(date, today),
                currentMonth: date.getMonth() === this.month,
                weekend,
                disabled: disabled,
                selected: this.range
                    ? sameDay(date, startDate) || sameDay(date, endDate)
                    : sameDay(date, this.selectedDate),
                rangeStart: this.range && hasRangeEnd && sameDay(date, startDate),
                rangeEnd: this.range && hasRangeEnd && sameDay(date, endDate),
                rangeSelected: this.range && hasRangeEnd && isBetweenDates(date, startDate, endDate),
                tabIndex: !disabled && sameDay(date, activeDate) ? 0 : -1,
            };
        });
    }

    get months() {
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        const minMonth = minDate
            ? new Date(minDate.getFullYear(), minDate.getMonth(), 1)
            : null;
        const maxMonth = maxDate
            ? new Date(maxDate.getFullYear(), maxDate.getMonth(), 1)
            : null;

        return Array.from({length: 12}).map((_, index) => {
            const date = new Date(this.year, index, 1);
            const time = date.getTime();

            const disabled = Boolean(
                this.disabled ||
                (minMonth && time < minMonth.getTime()) ||
                (maxMonth && time > maxMonth.getTime()),
            );
            return {
                index,
                label: getMonthLabel(index, this.locale),
                selected: index === this.month,
                disabled
            }
        });
    }

    get years() {
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        const start = this.yearPageStart;

        return Array.from({length: YEARS_PAGE_SIZE}).map((_, index) => {

            const year = start + index;

            const disabled = Boolean(
                this.disabled ||
                (minDate && year < minDate.getFullYear()) ||
                (maxDate && year > maxDate.getFullYear()),
            );
            return {
                year,
                disabled: disabled,
                selected: year === this.year,
            };
        });
    }

    get yearPageStart() {
        return this.state.yearPageStart ?? this.getYearPageStart(this.year);
    }

    get yearPageEnd() {
        return this.yearPageStart + YEARS_PAGE_SIZE - 1;
    }

    getYearPageStart(year = this.year) {
        const normalizedYear = toNumber(year, new Date().getFullYear());
        return normalizedYear - (normalizedYear % YEARS_PAGE_SIZE);
    }

    formatToMask = (format) => {
        let mask = String(format).replace(/[A-Za-z]/g, '0');
        if (this.range) {
            mask += `${RANGE_SEPARATOR}${mask}`;
        }
        return mask;
    };

    setContext(nextContext = '') {
        this.setState({
            context: nextContext || '',
        })
        return this;
    }

    toggleContext(nextContext) {
        if (this.disabled) return this;
        const nextMode = this.contextMode === nextContext ? '' : nextContext;
        const nextState = {
            context: nextMode,
        };

        if (nextMode === 'year') {
            nextState.yearPageStart = this.getYearPageStart(this.year);
        }

        // The list that opens takes the focus on its chosen month or year; the
        // one that closes gives it back to its toggle (audit S11b: the lists
        // could not be reached by keyboard, and the focus fell to the page).
        if (nextMode) this._focusContextAfterRender = true;
        else this._focusToggleAfterRender = nextContext;
        this.setState(nextState);
        return this;
    }

    // The month or year list is one tab stop (the chosen item, or the first
    // that can be chosen); the arrows move in its three columns, Home and End
    // go to its ends, Enter and Space choose (they are buttons).
    focusContextItem() {
        this._focusContextAfterRender = false;
        const items = [...this.querySelectorAll('.sf-datepicker-context .sf-datepicker-text')];
        (items.find((item) => item.tabIndex === 0) || items.find((item) => !item.disabled))?.focus?.();
    }

    handleContextKeydown(event) {
        const items = [...this.querySelectorAll('.sf-datepicker-context .sf-datepicker-text')];
        const index = items.indexOf(event.target.closest?.('.sf-datepicker-text'));
        if (index < 0) return;
        const horizontal = this.isRtl ? -1 : 1;
        const steps = {ArrowLeft: -horizontal, ArrowRight: horizontal, ArrowUp: -3, ArrowDown: 3};
        let next = -1;
        if (event.key in steps) {
            const step = steps[event.key];
            for (let at = index + step; at >= 0 && at < items.length; at += step) {
                if (!items[at].disabled) { next = at; break; }
            }
        } else if (event.key === 'Home') {
            next = items.findIndex((item) => !item.disabled);
        } else if (event.key === 'End') {
            next = items.findLastIndex((item) => !item.disabled);
        } else {
            return;
        }
        event.preventDefault();
        if (next < 0 || next === index) return;
        items[index].tabIndex = -1;
        items[next].tabIndex = 0;
        items[next].focus();
    }

    shiftYearPage(direction = 1) {
        if (this.disabled) return this;
        this.set({
            yearPageStart: this.yearPageStart + YEARS_PAGE_SIZE * direction,
        });

        return this;
    }

    shiftMonth(direction = 1) {
        if (this.disabled) return this;
        const next = new Date(this.year, this.month + direction, 1);
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        if (minDate && next < new Date(minDate.getFullYear(), minDate.getMonth(), 1)) return this;
        if (maxDate && next > new Date(maxDate.getFullYear(), maxDate.getMonth(), 1)) return this;
        this.setState({
            year: next.getFullYear(),
            month: next.getMonth(),
            context: '',
        });
        this.set({activeDate: formatIsoDate(next)});
        return this;
    }

    setActiveDate(value) {
        const date = parseDate(value);
        if (!date || this.state.activeDate === value) return this;
        this.set({activeDate: formatIsoDate(date)});
        return this;
    }

    moveActiveDate(days) {
        const next = new Date(this.activeDate);
        next.setDate(next.getDate() + days);
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        if (minDate && compareDates(next, minDate) < 0) return this;
        if (maxDate && compareDates(next, maxDate) > 0) return this;
        this._focusDateAfterRender = true;
        this.setState({
            year: next.getFullYear(),
            month: next.getMonth(),
            context: '',
        });
        this.set({activeDate: formatIsoDate(next)});
        return this;
    }

    _openPanel({focusCalendar = false} = {}) {
        if (this.disabled || this.valueLocked) return this;
        if (this._sheetOpen || this.usesRibbon) {
            this._openRibbon();
            return this;
        }
        this._focusCalendarOnOpen = focusCalendar;
        if (!this.open) this.showValueMonth();
        else if (!this.state.activeDate) {
            this.set({activeDate: formatIsoDate(this.activeDate)});
        }
        if (this.open) {
            this.positionPanel();
            return this;
        }
        this.setState({
            open: true
        })
        return this;
    }

    _closePanel({restoreFocus = false} = {}) {
        if (this._sheetOpen) {
            // The sheet gives the focus back to the field itself.
            this._sheet?.close?.({reason: 'api'});
            return this;
        }
        if (!this.open) {
            return this;
        }

        this.setState({
            open: false,
            context: '',
        });
        if (restoreFocus) requestAnimationFrame(() => this._input?.focus?.());
        return this;
    }

    _togglePanel() {
        return this.open || this._sheetOpen ? this._closePanel() : this._openPanel();
    }

    // The period on a phone (owner decision C62, agreed 2026-11-11; ui-control
    // prototypes/datepicker.html#lenta): below the phone step (60rem, the
    // breakpoint lg) a range opens a ribbon of months in the Framework's bottom
    // sheet instead of one month with arrows -- the weekday row pinned, the
    // months one under another, the period and «Готово» at the bottom. A
    // period across months is two taps and one scroll, where the arrows needed
    // a tap per month and never showed the start beside the end. The choice is
    // a draft until «Готово»; closing the sheet any other way (the close
    // button, the scrim, Escape, a swipe down) keeps the value it had.
    get usesRibbon() {
        if (!this.range || !this.input || this._ribbonUnavailable) return false;
        return matchesBreakpoint('lg', {below: true});
    }

    async _openRibbon() {
        if (this._sheetOpen || this._sheetOpening) return;
        this._sheetOpening = true;
        try {
            // The sheet is a lazy relation: asked for when a phone opens a period.
            if (!globalThis.customElements?.get('sf-drawer')) await globalThis.SF?.Loader?.ensure?.(['sf-drawer'], {press: true});
        } catch {
            // The popup below.
        }
        this._sheetOpening = false;
        if (!this.isConnected || this.disabled || this.valueLocked) return;
        if (!globalThis.customElements?.get('sf-drawer')) {
            // No bottom sheet on this page: the popup, as on a wide screen.
            this._ribbonUnavailable = true;
            this._openPanel();
            return;
        }
        const {startDate, endDate} = this.normalizedRange;
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        let anchor = startDate || new Date();
        if (minDate && compareDates(anchor, minDate) < 0) anchor = minDate;
        if (maxDate && compareDates(anchor, maxDate) > 0) anchor = maxDate;
        const first = new Date(anchor.getFullYear(), anchor.getMonth() - RIBBON_BEFORE, 1);
        this._ribbon = {
            start: startDate ? formatIsoDate(startDate) : '',
            end: startDate && endDate ? formatIsoDate(endDate) : '',
            focus: formatIsoDate(anchor),
            anchor: `${anchor.getFullYear()}-${padDatePart(anchor.getMonth() + 1)}`,
            from: this.clampRibbonMonth(first),
            count: 0,
            preset: this.activePreset?.id || '',
        };
        this._ribbon.count = this.ribbonMonthsUntil(new Date(anchor.getFullYear(), anchor.getMonth() + RIBBON_AFTER, 1));
        const sheet = this.ribbonSheet();
        // The sheet's head is the ribbon's own (the title, «К сегодня», the
        // close button, as in #lenta): the drawer's head has no place for a
        // second action. The drawer keeps the name of its dialog.
        this._ribbon.title = this.label || this.ariaLabel || this.sfWord('period');
        sheet.setAttribute('label', this._ribbon.title);
        sheet.setAttribute('panel-style', this.ribbonSheetStyle());
        this._sheetOpen = true;
        this.renderRibbon();
        this.watchRibbonPanelFocus();
        sheet.open();
        this.requestComponentUpdate('sheet');
    }

    // The bottom sheet, made once and kept in the host, so it carries the
    // field's language, direction, theme and variables to its portal.
    ribbonSheet() {
        if (this._sheet?.isConnected && this._sheet.parentNode === this) return this._sheet;
        const sheet = document.createElement('sf-drawer');
        sheet.id = partId(instancePath(this, {kind: 'sf-input-date'}), 'sheet');
        sheet.setAttribute('placement', 'bottom');
        sheet.setAttribute('show-close', 'false');
        const body = document.createElement('div');
        body.className = 'sf-datepicker sf-datepicker--sheet';
        sheet.append(body);
        sheet.addEventListener('sf-drawer-opened', () => this.showRibbonAnchor());
        sheet.addEventListener('sf-drawer-closed', () => this.ribbonClosed());
        this.append(sheet);
        this._sheet = sheet;
        this._sheetBody = body;
        return sheet;
    }

    // How tall the sheet is (#lenta): it stops a step 1 under the field it
    // fills, so the field and its label stay readable through the scrim; it
    // took the whole screen (snap full, intent acceptance 2026-11-12 D3). A
    // field low on the screen still gets half of it. The sheet rests at its
    // content's height (snap auto), held to this.
    ribbonSheetStyle() {
        const box = (this.querySelector('.sf-datepicker-wrap') || this).getBoundingClientRect();
        const top = Math.max(0, Math.round(box.bottom));
        return `max-block-size: max(50%, calc(100% - ${top}px - var(--sf-space-1)));`;
    }

    // «К сегодня» in the sheet's head: the ribbon brings today's month to its
    // top (smoothly, unless the person asked for less motion) and today
    // becomes the ribbon's tab stop; the draft period stays as it is. Today
    // outside min-date and max-date goes to the nearest allowed day.
    ribbonToToday() {
        const ribbon = this._ribbon;
        if (!ribbon) return;
        let today = new Date();
        today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        if (minDate && compareDates(today, minDate) < 0) today = minDate;
        if (maxDate && compareDates(today, maxDate) > 0) today = maxDate;
        const month = new Date(today.getFullYear(), today.getMonth(), 1);
        const last = new Date(ribbon.from.getFullYear(), ribbon.from.getMonth() + ribbon.count - 1, 1);
        // Outside the window: the window starts over around today, as it
        // does around the start when the sheet opens.
        const outside = month < ribbon.from || month > last;
        if (outside) {
            ribbon.from = this.clampRibbonMonth(new Date(month.getFullYear(), month.getMonth() - RIBBON_BEFORE, 1));
            ribbon.count = this.ribbonMonthsUntil(new Date(month.getFullYear(), month.getMonth() + RIBBON_AFTER, 1));
        }
        ribbon.focus = formatIsoDate(today);
        this.renderRibbon();
        const scroller = this.ribbonScroller;
        const target = scroller?.querySelector(`[data-month="${today.getFullYear()}-${padDatePart(today.getMonth() + 1)}"]`);
        if (!scroller || !target) return;
        const smooth = !outside && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!smooth) {
            scroller.scrollTo({top: target.offsetTop, behavior: 'instant'});
            return;
        }
        // The window does not grow while the ribbon glides there: a month put
        // above would move the place it is gliding to.
        ribbon.shown = false;
        const settle = () => {
            if (this._ribbon !== ribbon || ribbon.shown) return;
            ribbon.shown = true;
            this.handleRibbonScroll();
        };
        scroller.addEventListener('scrollend', settle, {once: true});
        setTimeout(settle, 1000);
        scroller.scrollTo({top: target.offsetTop, behavior: 'smooth'});
    }

    // The close button of the sheet's head: as the drawer's own, it keeps the
    // value the field had.
    closeRibbon() {
        this._sheet?.close?.({reason: 'close'});
    }

    ribbonClosed() {
        this.stopRibbonSizeWatch();
        this.stopRibbonPanelFocus();
        this._sheetOpen = false;
        this._ribbon = null;
        this.requestComponentUpdate('sheet');
    }

    // The first month the ribbon may show: min-date's, or any.
    clampRibbonMonth(date) {
        const min = this.setMinDate();
        const floor = min ? new Date(min.getFullYear(), min.getMonth(), 1) : null;
        return floor && date < floor ? floor : date;
    }

    // How many months from the ribbon's first one up to `last` (held to
    // max-date's month).
    ribbonMonthsUntil(last) {
        const max = this.setMaxDate();
        const ceiling = max ? new Date(max.getFullYear(), max.getMonth(), 1) : null;
        const end = ceiling && last > ceiling ? ceiling : last;
        const {from} = this._ribbon;
        return Math.max(1, (end.getFullYear() - from.getFullYear()) * 12 + end.getMonth() - from.getMonth() + 1);
    }

    get ribbonScroller() {
        return this._sheetBody?.querySelector('.sf-datepicker-ribbon') || null;
    }

    // The month the ribbon opens on stands at its top, at once (no animation),
    // and its focused day takes the focus. The sheet has its size only once it
    // is open and laid out -- and on the first open, only once the drawer's
    // own sheet has come: the drawer holds its panel out of view until then,
    // and gives the panel the focus when it shows. Thirty frames of waiting
    // ran out before that on every first open (intent acceptance 2026-11-12,
    // D2: 36 of 36 phone views), so the day was never focused and the panel
    // kept the focus. The ribbon waits for its own size instead, however long
    // the sheet takes, and takes the focus after the drawer has given it.
    showRibbonAnchor() {
        const scroller = this.ribbonScroller;
        if (!this._ribbon || !scroller) return;
        if (!scroller.clientHeight) {
            this.waitForRibbonSize(scroller);
            return;
        }
        const month = scroller.querySelector(`[data-month="${this._ribbon.anchor}"]`);
        if (month) scroller.scrollTo({top: month.offsetTop, behavior: 'instant'});
        this.showRibbonPressedPreset();
        this.focusRibbonDay();
        // The window grows only from here: before, the ribbon stood at its top
        // and would have asked for months it does not show.
        this._ribbon.shown = true;
    }

    // The drawer gives the focus to its panel when it opens, and on the first
    // open again when it shows the panel it held out of view until its sheet
    // came -- after the ribbon had tried to focus its day on a panel that could
    // not take a focus yet (intent acceptance 2026-11-12, D2). The panel
    // taking the focus while the ribbon is open hands it on to the ribbon's
    // day, so the sheet always opens on the start, focused.
    watchRibbonPanelFocus() {
        if (this._ribbonPanelFocus) return;
        this._ribbonPanelFocus = (event) => {
            const panel = this._sheetBody?.closest('[data-sf-drawer-panel]');
            if (!this._sheetOpen || !this._ribbon || !panel || event.target !== panel) return;
            if (!this.ribbonScroller?.clientHeight) return;
            this.focusRibbonDay();
        };
        document.addEventListener('focusin', this._ribbonPanelFocus, true);
    }

    stopRibbonPanelFocus() {
        if (!this._ribbonPanelFocus) return;
        document.removeEventListener('focusin', this._ribbonPanelFocus, true);
        this._ribbonPanelFocus = null;
    }

    waitForRibbonSize(scroller) {
        if (this._ribbonSizeWatch || typeof ResizeObserver !== 'function') return;
        const ribbon = this._ribbon;
        const watch = new ResizeObserver(() => {
            if (this._ribbon !== ribbon || !this._sheetOpen) {
                this.stopRibbonSizeWatch();
                return;
            }
            if (!scroller.clientHeight) return;
            this.stopRibbonSizeWatch();
            this.showRibbonAnchor();
        });
        this._ribbonSizeWatch = watch;
        watch.observe(scroller);
    }

    stopRibbonSizeWatch() {
        this._ribbonSizeWatch?.disconnect();
        this._ribbonSizeWatch = null;
    }

    focusRibbonDay() {
        const scroller = this.ribbonScroller;
        const day = scroller?.querySelector(`.sf-datepicker-day[data-date="${this._ribbon?.focus}"]`);
        if (!day) return;
        day.focus({preventScroll: true});
        // Only the ribbon scrolls, never the page, and the month's title held
        // over the top does not cover the focused row.
        const title = scroller.querySelector('.sf-datepicker-ribbon-title')?.offsetHeight || 0;
        const box = scroller.getBoundingClientRect();
        const cell = day.getBoundingClientRect();
        if (cell.top - box.top < title) scroller.scrollBy({top: cell.top - box.top - title, behavior: 'instant'});
        else if (cell.bottom > box.bottom) scroller.scrollBy({top: cell.bottom - box.bottom, behavior: 'instant'});
    }

    // More months as the ribbon nears an end: a window of them, not every
    // month there is. Months put before keep the ones in view where they were.
    handleRibbonScroll() {
        const scroller = this.ribbonScroller;
        const ribbon = this._ribbon;
        if (!scroller || !ribbon || !ribbon.shown || this._ribbonGrowing) return;
        const room = scroller.clientHeight;
        if (scroller.scrollTop < room) {
            const from = this.clampRibbonMonth(new Date(ribbon.from.getFullYear(), ribbon.from.getMonth() - RIBBON_STEP, 1));
            const added = (ribbon.from.getFullYear() - from.getFullYear()) * 12 + ribbon.from.getMonth() - from.getMonth();
            if (added > 0) {
                const height = scroller.scrollHeight;
                ribbon.from = from;
                ribbon.count += added;
                this._ribbonGrowing = true;
                this.renderRibbon();
                scroller.scrollTo({top: scroller.scrollTop + scroller.scrollHeight - height, behavior: 'instant'});
                this._ribbonGrowing = false;
            }
        }
        if (scroller.scrollHeight - scroller.scrollTop - room < room) {
            const last = new Date(ribbon.from.getFullYear(), ribbon.from.getMonth() + ribbon.count - 1 + RIBBON_STEP, 1);
            const count = this.ribbonMonthsUntil(last);
            if (count > ribbon.count) {
                ribbon.count = count;
                this.renderRibbon();
            }
        }
    }

    // A tap: the first is the start, the second the end; a day before the
    // start, or a tap after both, starts again.
    pickRibbonDay(value) {
        const ribbon = this._ribbon;
        if (!ribbon || this.disabled || this.valueLocked) return;
        if (!ribbon.start || ribbon.end || value < ribbon.start) {
            ribbon.start = value;
            ribbon.end = '';
        } else {
            ribbon.end = value;
        }
        ribbon.preset = '';
        ribbon.focus = value;
        this.renderRibbon();
    }

    // «Готово»: the period chosen is the value, said once, and the sheet closes.
    commitRibbon() {
        const ribbon = this._ribbon;
        if (!ribbon?.start || !ribbon.end) return;
        const end = parseDate(ribbon.end);
        this.setState({
            startValue: ribbon.start,
            endValue: ribbon.end,
            date: ribbon.start,
            preset: '',
            year: end.getFullYear(),
            month: end.getMonth(),
            context: '',
        });
        this.set({activeDate: ribbon.end});
        this.emitChange();
        this._sheet?.close?.({reason: 'close'});
    }

    // A quick range in the sheet (owner decision C189 (9)): the value at once,
    // said once, as the popup's list does (_choosePreset); the sheet closes
    // with it unless close-on-select is off, and then the draft is the range,
    // its start month at the ribbon's top.
    pickRibbonPreset(item) {
        if (!this._ribbon) return;
        this._choosePreset(item);
    }

    // «Свой период» in the sheet: the quick range lets go of the draft and the
    // ribbon takes the focus for two taps. The value stays as it is until
    // «Готово», the sheet's rule (C62); the popup clears it because its grid
    // takes every tap as the value.
    pickRibbonCustomRange() {
        const ribbon = this._ribbon;
        if (!ribbon || this.disabled || this.valueLocked) return;
        if (ribbon.preset) {
            ribbon.start = '';
            ribbon.end = '';
            ribbon.preset = '';
        }
        this.renderRibbon();
        this.focusRibbonDay();
    }

    // The draft follows a quick range chosen while the sheet stays open: its
    // dates, the range pressed, the ribbon on its start month.
    showRibbonPreset(item) {
        const ribbon = this._ribbon;
        if (!ribbon || !item) return;
        const start = item.from;
        ribbon.start = formatIsoDate(start);
        ribbon.end = formatIsoDate(item.to);
        ribbon.preset = item.id;
        ribbon.focus = ribbon.start;
        const month = new Date(start.getFullYear(), start.getMonth(), 1);
        const last = new Date(ribbon.from.getFullYear(), ribbon.from.getMonth() + ribbon.count - 1, 1);
        if (month < ribbon.from || month > last) {
            ribbon.from = this.clampRibbonMonth(new Date(month.getFullYear(), month.getMonth() - RIBBON_BEFORE, 1));
            ribbon.count = this.ribbonMonthsUntil(new Date(month.getFullYear(), month.getMonth() + RIBBON_AFTER, 1));
        }
        this.renderRibbon();
        const scroller = this.ribbonScroller;
        const target = scroller?.querySelector(`[data-month="${month.getFullYear()}-${padDatePart(month.getMonth() + 1)}"]`);
        if (scroller && target) scroller.scrollTo({top: target.offsetTop, behavior: 'instant'});
    }

    // The pressed quick range in view in its row, without moving the page.
    showRibbonPressedPreset() {
        const row = this._sheetBody?.querySelector('.sf-datepicker-sheet-presets');
        const pressed = row?.querySelector('.sf-datepicker-preset[aria-pressed="true"]');
        if (!row || !pressed) return;
        const box = row.getBoundingClientRect();
        const cell = pressed.getBoundingClientRect();
        if (cell.left < box.left) row.scrollBy({left: cell.left - box.left, behavior: 'instant'});
        else if (cell.right > box.right) row.scrollBy({left: cell.right - box.right, behavior: 'instant'});
    }

    // The ribbon's keys are the grid's (APG date picker): the arrows a day and
    // a week across the months' borders, Home and End the week's ends,
    // PageUp and PageDown a month, with Shift a year, all held to min-date and
    // max-date; Enter and Space are the day's own button. The ribbon scrolls
    // to the day.
    handleRibbonKeydown(event, value) {
        const ribbon = this._ribbon;
        const date = parseDate(value);
        if (!ribbon || !date) return;
        const horizontal = this.isRtl ? -1 : 1;
        const steps = {ArrowLeft: -horizontal, ArrowRight: horizontal, ArrowUp: -7, ArrowDown: 7};
        let next = null;
        if (event.key in steps) next = addDays(date, steps[event.key]);
        else if (event.key === 'Home' || event.key === 'End') {
            const offset = (date.getDay() - this.weekStart + 7) % 7;
            next = addDays(date, event.key === 'Home' ? -offset : 6 - offset);
        } else if (event.key === 'PageUp' || event.key === 'PageDown') {
            next = shiftDateByMonth(date, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1));
        } else {
            return;
        }
        event.preventDefault();
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        if (minDate && compareDates(next, minDate) < 0) next = minDate;
        if (maxDate && compareDates(next, maxDate) > 0) next = maxDate;
        const month = new Date(next.getFullYear(), next.getMonth(), 1);
        if (month < ribbon.from) {
            const added = (ribbon.from.getFullYear() - month.getFullYear()) * 12 + ribbon.from.getMonth() - month.getMonth();
            ribbon.from = month;
            ribbon.count += added;
        }
        const last = new Date(ribbon.from.getFullYear(), ribbon.from.getMonth() + ribbon.count - 1, 1);
        if (month > last) ribbon.count = this.ribbonMonthsUntil(month);
        ribbon.focus = formatIsoDate(next);
        this.renderRibbon();
        this.focusRibbonDay();
    }

    // What the ribbon draws: the months of its window, each a list of weeks
    // (null for the days of the weeks outside the month), the draft period,
    // and the line under it.
    ribbonContext() {
        const ribbon = this._ribbon;
        const locale = this.locale;
        const weekStart = this.weekStart;
        const daysOff = this.weekendDays;
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();
        const start = parseDate(ribbon.start);
        const end = parseDate(ribbon.end);
        const today = new Date();
        const months = Array.from({length: ribbon.count}, (_, index) => {
            const first = new Date(ribbon.from.getFullYear(), ribbon.from.getMonth() + index, 1);
            const lead = (first.getDay() - weekStart + 7) % 7;
            const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
            const cells = Array.from({length: Math.ceil((lead + length) / 7) * 7}, (_, at) => {
                const day = at - lead + 1;
                if (day < 1 || day > length) return null;
                const date = new Date(first.getFullYear(), first.getMonth(), day);
                const value = formatIsoDate(date);
                const {weekend, special, mark, label} = this.dayFacts(date, value, daysOff, locale);
                const disabled = Boolean((minDate && compareDates(date, minDate) < 0) || (maxDate && compareDates(date, maxDate) > 0));
                const both = Boolean(start && end);
                return {
                    value,
                    day,
                    weekend,
                    special,
                    mark,
                    disabled,
                    today: sameDay(date, today),
                    label,
                    selected: sameDay(date, start) || sameDay(date, end),
                    rangeStart: both && sameDay(date, start),
                    rangeEnd: both && sameDay(date, end),
                    rangeSelected: both && isBetweenDates(date, start, end),
                    tabIndex: value === ribbon.focus ? 0 : -1,
                };
            });
            const weeks = [];
            for (let at = 0; at < cells.length; at += 7) weeks.push(cells.slice(at, at + 7));
            let label;
            try {
                label = capitalizeFirstLetter(dateFormat(locale, {month: 'long', year: 'numeric'}).format(first));
            } catch {
                label = `${first.getMonth() + 1}.${first.getFullYear()}`;
            }
            return {key: `${first.getFullYear()}-${padDatePart(first.getMonth() + 1)}`, label, weeks};
        });
        return {
            component: this,
            months,
            weekdays: this.weekdays,
            weekdaysOff: this.weekdaysOff,
            weekdayNames: getWeekdays(locale, weekStart, 'long'),
            labels: this.labels,
            title: ribbon.title,
            complete: Boolean(start && end),
            periodSummary: this.ribbonSummary(start, end),
            // The quick ranges (C189 (9)): pressed is the draft's, so a day
            // tapped on the ribbon lets the range go, as on the popup's grid.
            presetItems: this.presetItems.map((item) => ({...item, pressed: Boolean(ribbon.preset) && item.id === ribbon.preset})),
            customPressed: !ribbon.preset && Boolean(ribbon.start),
            disabled: this.disabled,
        };
    }

    // The line over «Готово»: what to do next, or the period and its length,
    // in the page's language (Intl formatRange and a unit of days).
    ribbonSummary(start, end) {
        const locale = this.locale;
        const long = {day: 'numeric', month: 'long', year: 'numeric'};
        if (!start) return {strong: '', note: this.sfWord('choose-start')};
        if (!end) {
            let text;
            try { text = dateFormat(locale, long).format(start); } catch { text = formatIsoDate(start); }
            return {strong: `${text} \u2013`, note: this.sfWord('choose-end')};
        }
        let text;
        let length;
        const days = Math.round((end - start) / 86400000) + 1;
        try { text = dateFormat(locale, long).formatRange(start, end); } catch { text = `${formatIsoDate(start)}${RANGE_SEPARATOR}${formatIsoDate(end)}`; }
        try { length = new Intl.NumberFormat(locale, {style: 'unit', unit: 'day', unitDisplay: 'long'}).format(days); } catch { length = String(days); }
        return {strong: text, note: length};
    }

    renderRibbon() {
        if (!this._sheetBody || !this._ribbon) return;
        render(renderDatepickerRibbon(this.ribbonContext()), this._sheetBody);
    }

    // What typed text is: {read} a value the field takes, {flag, message} what
    // a native date field would call it and the words, {} for an empty one. A
    // mask with nothing typed into it («__.__.____») is empty.
    judgeTyped(text) {
        if (!text || (this.mask && !/\p{Nd}/u.test(text))) return {};
        const {format, mode} = this;
        const read = parseModeValue(text, format, mode, {typed: true});
        if (!read) {
            if (namesNoDay(text, format, mode)) return {flag: 'badInput', message: this.sfWord('no-such-date', {vars: {text}})};
            return {flag: 'badInput', message: this.sfWord(`${mode}-format`, {vars: {format: formatPlaceholder(format, this.locale)}})};
        }
        // The value the field holds already is no new entry, even where the host
        // wrote it past its own bounds: Enter on an untouched field refuses nothing.
        if (this.isoOf(read) === this.isoOf(this.selectedValue)) return {read};
        if (read.day) {
            const min = this.readBound(this.minDate);
            const max = this.readBound(this.maxDate);
            // A bound that carries no time is written without one.
            const words = ({day, minutes}) => formatDateValue(day, minutes === null ? format.replace(/\s*HH\W*mm\s*/u, ' ').trim() : format, minutes);
            if (min && compareDates(read.day, min.day) < 0) return {flag: 'rangeUnderflow', message: this.sfWord('date-too-early', {vars: {min: words(min)}})};
            if (max && compareDates(read.day, max.day) > 0) return {flag: 'rangeOverflow', message: this.sfWord('date-too-late', {vars: {max: words(max)}})};
        }
        if (this.hasTime && !this.timeAllowed(read.minutes, read.day)) {
            const {lo, hi} = this.timeWindow(read.day);
            if (read.minutes < lo) return {flag: 'rangeUnderflow', message: this.sfWord('time-too-early', {vars: {min: formatIsoTime(lo)}})};
            if (read.minutes > hi) return {flag: 'rangeOverflow', message: this.sfWord('time-too-late', {vars: {max: formatIsoTime(hi)}})};
            return {flag: 'stepMismatch', message: this.sfWord('time-off-step', {vars: {step: this.minuteStep}})};
        }
        return {read};
    }

    // The refused text as it is judged now, or null. It is judged on every
    // reading, so a bound the host moves and the page's language count at once.
    // A field that takes no typing holds none; a disabled one keeps the text.
    get refusedNow() {
        return this._refused && !this.readonly ? this.judgeTyped(this._refused.text) : null;
    }

    // What the text box shows: the refused text, or the value.
    get fieldText() {
        return this._refused && !this.readonly ? this._refused.shown : this.displayValue;
    }

    // Text the field cannot take stays as typed, is marked with what is wrong
    // and keeps the form from submitting; `value` stays the last one taken and
    // no change is said. It was put back to that value without a word, and the
    // form went without the date (Larena, msg-5ca1b463). The form's validity
    // holds at once; the line under the field waits for a press to end (FO-4),
    // so the button under the pointer does not move.
    refuseTyped(text) {
        this._refused = {text, shown: text};
        this.sfSyncFormState();
        this.requestComponentUpdate('validity');
        afterPress(() => {
            if (!this.isConnected || !this.refusedNow?.flag) return;
            // The record ShownValidity keeps: the error goes, and changes its
            // words, by its rules from here.
            this.__sfErrorShown = true;
            this.requestComponentUpdate('validity');
        });
    }

    dropRefused() {
        if (!this._refused) return;
        this._refused = null;
        this.sfSyncFormState();
        this.requestComponentUpdate('value');
    }

    // What is typed is read through the declared format, so «14.10.2026» and
    // «2026-10-14» both land; a date and a time, or a time, the same way, the
    // whole text one value. Text that is not one, or one outside the bounds or
    // off the minute step, is refused (refuseTyped). An emptied field clears
    // the value, because deleting the text is how a person says there is no date.
    handleInputChange(event) {
        if (!this.typed) return;
        // The field's own change belongs to the component, not to the page: it
        // carries the display text, and a host reading `event.target.value` on
        // it would store «14.10.2026» where it expects the ISO value. The
        // component says the change itself, once, through emitChange.
        if (event?.type === 'change') event.stopPropagation();
        const field = event?.target;
        const text = String(field?.value ?? '').trim();
        const {read, flag} = this.judgeTyped(text);
        if (flag) {
            this.refuseTyped(text);
            return;
        }

        if (!read) {
            if (!this.date) {
                this.dropRefused();
                return;
            }
            this._draftMinutes = null;
            this.setState({date: '', context: ''});
            this.emitChange();
            return;
        }

        const value = this.isoOf(read);
        if (value === this.isoOf(this.selectedValue)) {
            this.dropRefused();
            const input = field?.querySelector?.('input') || field;
            if (input && 'value' in input) input.value = this.displayValue;
            return;
        }

        this._draftMinutes = null;
        this.setState({
            ...(read.day ? {year: read.day.getFullYear(), month: read.day.getMonth()} : {}),
            date: value,
            context: '',
        });
        if (read.day) this.set({activeDate: formatIsoDate(read.day)});
        this.emitChange();
    }

    // Typing is not a change: the value is read when the field says it changed,
    // so the keystrokes stay inside the component too. A refused text is judged
    // as it is corrected: its error goes the moment it is right.
    handleInputInput(event) {
        if (!this.typed) return;
        event?.stopPropagation?.();
        if (!this._refused) return;
        this._refused.text = String(event?.target?.value ?? '').trim();
        this.sfSyncFormState();
    }

    handleInputClick(event) {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        this._openPanel();
    }

    // A pickOnly field (a range) takes no typing, paste, drop or deletion: the
    // value is chosen on the grid.
    handleInputBeforeInput(event) {
        if (this.pickOnly) event?.preventDefault?.();
    }

    handleInputKeydown(event) {
        // In a field that can be typed in, Enter commits the text and the space
        // bar belongs to the text; ArrowDown still opens the grid.
        if (this.typed) {
            if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
            event.preventDefault();
            if (event.key === 'Enter') {
                this.handleInputChange(event);
                return;
            }
            this._openPanel({focusCalendar: true});
            return;
        }
        if (!['ArrowDown', 'Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        this._openPanel({focusCalendar: true});
    }

    handleDayKeydown(event, day) {
        if (this.disabled) return;
        const horizontal = this.isRtl ? -1 : 1;
        const keySteps = {
            ArrowLeft: -horizontal,
            ArrowRight: horizontal,
            ArrowUp: -7,
            ArrowDown: 7,
        };
        if (Object.prototype.hasOwnProperty.call(keySteps, event.key)) {
            event.preventDefault();
            this.moveActiveDate(keySteps[event.key]);
            return;
        }
        // Home and End take the first and last day of the week, held to the
        // bounds: a week that starts before min-date stops at min-date instead
        // of doing nothing (datepicker audit S05e).
        if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            const date = day?.date || this.activeDate;
            const offset = (date.getDay() - this.weekStart + 7) % 7;
            const next = new Date(date);
            next.setDate(next.getDate() + (event.key === 'Home' ? -offset : 6 - offset));
            const minDate = this.setMinDate();
            const maxDate = this.setMaxDate();
            if (minDate && compareDates(next, minDate) < 0) next.setTime(minDate.getTime());
            if (maxDate && compareDates(next, maxDate) > 0) next.setTime(maxDate.getTime());
            this.moveActiveDate(Math.round((new Date(next.getFullYear(), next.getMonth(), next.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000));
            return;
        }
        // PageUp and PageDown turn a month, with Shift a year (APG date picker
        // dialog; audit S05d).
        if (event.key === 'PageUp' || event.key === 'PageDown') {
            event.preventDefault();
            const direction = (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1);
            let next = shiftDateByMonth(this.activeDate, direction);
            const minDate = this.setMinDate();
            const maxDate = this.setMaxDate();
            if (minDate && compareDates(next, minDate) < 0) next = minDate;
            if (maxDate && compareDates(next, maxDate) > 0) next = maxDate;
            this._focusDateAfterRender = true;
            this.setState({
                year: next.getFullYear(),
                month: next.getMonth(),
            });
            this.set({activeDate: formatIsoDate(next)});
        }
    }

    // The calendar is a non-modal dialog under its field: Tab moves through the
    // field and the panel, and the focus going anywhere else closes the panel,
    // as a click outside does. It stayed open behind the next field (audit
    // S08). The focus is not taken back: the person went where Tab took them.
    // A focus that goes nowhere (a removed button, the window losing focus)
    // keeps the panel.
    handleFocusout(event) {
        if (!this.open || !this.input) return;
        const next = event.relatedTarget;
        if (!next || this.contains(next) || this.refs.datePickerPanel.value?.contains?.(next)) return;
        this._closePanel();
    }

    handlePanelClick(event) {
        event?.stopPropagation?.();
    }

    handleDocumentClick(event) {
        if (!this.open) {
            return;
        }

        const target = event.target;
        if (this.contains(target) || this.refs.datePickerPanel.value?.contains?.(target)) {
            return;
        }
        this._closePanel();
    }

    // An open calendar owns Escape: the press closes the calendar, the focus goes
    // back to the field, and nothing behind it -- a drawer, a modal, a record
    // panel -- sees the press. It listened in the bubble phase and raised no
    // mark, so a drawer listening before it and a record panel listening in
    // capture both closed first, and the date typed into the field went with
    // the panel (Larena admin acceptance, 2026-10-22). Now it listens in capture
    // like every other surface that owns Escape, holds the shared open-surface
    // mark while open, and acts only as the innermost open layer, so a calendar
    // inside a popover closes before the popover does.
    handleDocumentKeydown(event) {
        if (!this.open || event.key !== 'Escape' || event.defaultPrevented) {
            return;
        }
        if (!isTopOpenSurface(this)) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        if (this.contextMode) {
            this._focusToggleAfterRender = this.contextMode;
            this.setContext('');
            return;
        }

        this._closePanel({restoreFocus: true});
    }

    syncOverlayListeners() {
        const open = Boolean(this.input && this.open);
        holdOpenSurfaceMark(this, open);
        if (open) {
            document.addEventListener('click', this._documentClickHandler);
            document.addEventListener('keydown', this._documentKeydownHandler, true);
            return;
        }

        this.removeOverlayListeners();
    }

    removeOverlayListeners() {
        holdOpenSurfaceMark(this, false);
        document.removeEventListener('click', this._documentClickHandler);
        document.removeEventListener('keydown', this._documentKeydownHandler, true);
        this.stopPanelPosition();
        window.removeEventListener('resize', this._viewportHandler);
        document.removeEventListener('scroll', this._viewportHandler, true);
        window.visualViewport?.removeEventListener('resize', this._viewportHandler);
        window.visualViewport?.removeEventListener('scroll', this._viewportHandler);
    }

    positionPanel() {
        const panel = this.refs.datePickerPanel.value;
        // Anchor to the visible field frame, not the bare text input inside it.
        const trigger = this._input?.closest('.sf-input-field') || this._input || this.querySelector('sf-input');
        // A deferred call after disconnect must not start tracking detached nodes.
        if (!this.isConnected || !this.input || !this.portal || !this.open || !panel?.isConnected || !trigger) {
            this.stopPanelPosition();
            return;
        }
        // Shared Framework geometry (SF.Position on Floating UI): below the
        // field, flipped above when it does not fit, shifted and height-limited
        // inside the viewport, following scroll and resize on its own.
        if (!this._panelAnchor || this._panelAnchorPanel !== panel || this._panelAnchorTrigger !== trigger) {
            this.stopPanelPosition();
            Object.assign(panel.style, {overflowY: 'auto', zIndex: 'var(--sf-layer--popover)'});
            this._panelAnchorPanel = panel;
            this._panelAnchorTrigger = trigger;
            this._panelAnchor = anchorFloating(trigger, panel, {
                side: 'block-end',
                align: 'start',
                fitHeight: true,
                onPosition: ({side}) => {
                    const openAbove = side === 'block-start';
                    if (Boolean(this.state.openAbove) !== openAbove) this.set({openAbove});
                },
            });
            return;
        }
        this._panelAnchor.update();
    }

    stopPanelPosition() {
        this._panelAnchor?.stop();
        this._panelAnchor = null;
        this._panelAnchorPanel = null;
        this._panelAnchorTrigger = null;
    }

    selectDate(day) {
        if (this.disabled || this.valueLocked || !day?.date || day.disabled) {
            return this;
        }

        if (this.range) {
            this.selectRangeDate(day);
            return this;
        }

        // A date and a time: the day keeps the time shown (or takes the first
        // the day allows) and the panel stays open on the time, which the
        // focus moves to; Enter there closes it.
        if (this.mode === 'datetime') {
            const minutes = this.fitMinutes(this.currentMinutes ?? this.timeWindow(day.date).lo, day.date, 1);
            if (minutes === null) return this;
            this._draftMinutes = null;
            this._focusTimeAfterRender = 'hours';
            this.setState({
                year: day.date.getFullYear(),
                month: day.date.getMonth(),
                date: `${day.value}T${formatIsoTime(minutes)}`,
                context: '',
            });
            this.set({activeDate: day.value});
            this.emitChange();
            return this;
        }

        this.setState({
            year: day.date.getFullYear(),
            month: day.date.getMonth(),
            date: day.value,
            context: '',
        });
        this.set({activeDate: day.value});
        this.emitChange();
        if (this.closeOnSelect) this._closePanel({restoreFocus: true});
        return this;
    }

    selectRangeDate(day) {
        if (!this.startValue || (this.startValue && this.endValue)) {
            this.setState({
                year: day.date.getFullYear(),
                month: day.date.getMonth(),
                startValue: day.value,
                endValue: '',
                date: day.value,
                context: '',
                preset: '',
            });
            this.set({activeDate: day.value});
            this.emitChange();
            return this;
        }

        const startDate = this.startDate;
        const nextState = {
            year: day.date.getFullYear(),
            month: day.date.getMonth(),
            context: '',
            preset: '',
        };

        if (startDate && compareDates(day.date, startDate) < 0) {
            nextState.startValue = day.value;
            nextState.endValue = this.startValue;
            nextState.date = day.value;
        } else {
            nextState.endValue = day.value;
            nextState.date = this.startValue;
        }

        this.setState(nextState);
        this.set({activeDate: day.value});
        this.emitChange();
        if (this.closeOnSelect) this._closePanel({restoreFocus: true});
        return this;
    }

    // A quick range: its dates, the grid on the month it ends in, and the change
    // said once, by the person's choice -- never by a render.
    _choosePreset(item) {
        if (this.disabled || this.valueLocked || !item || item.disabled) return this;
        const from = formatIsoDate(item.from);
        const to = formatIsoDate(item.to);
        this.setState({
            preset: item.id,
            startValue: from,
            endValue: to,
            date: from,
            year: item.to.getFullYear(),
            month: item.to.getMonth(),
            context: '',
        });
        this.set({activeDate: to});
        this.emitChange();
        if (this.closeOnSelect) this._closePanel({restoreFocus: true});
        else if (this._sheetOpen) this.showRibbonPreset(item);
        return this;
    }

    // «Свой период»: the quick range lets go and the person picks on the grid.
    _chooseCustomRange() {
        if (this.disabled || this.valueLocked) return this;
        if (this.preset) this.setState({preset: '', startValue: '', endValue: '', date: ''});
        this._focusDateAfterRender = true;
        this.requestComponentUpdate('custom-range');
        return this;
    }

    // The list is one tab stop: arrows move along it, Tab goes on to the grid.
    handlePresetKeydown(event) {
        const keys = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1};
        if (!(event.key in keys) && event.key !== 'Home' && event.key !== 'End') return;
        const buttons = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
        if (!buttons.length) return;
        event.preventDefault();
        const index = buttons.indexOf(event.target);
        let next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : index + keys[event.key];
        if (this.isRtl && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) next = index - keys[event.key];
        next = (next + buttons.length) % buttons.length;
        buttons.forEach((button, at) => button.setAttribute('tabindex', at === next ? '0' : '-1'));
        buttons[next].focus();
    }

    selectMonth(month) {
        if (this.disabled || !month || month.disabled) {
            return this;
        }

        this._focusToggleAfterRender = 'month';
        this.setState({
            month: month.index,
            context: '',
        });
        this.set({activeDate: formatIsoDate(new Date(this.year, month.index, 1))});

        return this;
    }

    selectYear(year) {
        if (this.disabled || !year || year.disabled) {
            return this;
        }

        const nextState = {
            year: year.year,
            context: '',
        };

        const nextMonth = this.getClosestEnabledMonth(year.year, this.month);
        if (nextMonth !== this.month) {
            nextState.month = nextMonth;
        }

        this._focusToggleAfterRender = 'year';
        this.setState(nextState);
        this.set({activeDate: formatIsoDate(new Date(year.year, nextMonth, 1))});
        return this;
    }

    getClosestEnabledMonth(year, month) {
        const minDate = this.setMinDate();
        const maxDate = this.setMaxDate();

        if (minDate && year === minDate.getFullYear() && month < minDate.getMonth()) {
            return minDate.getMonth();
        }

        if (maxDate && year === maxDate.getFullYear() && month > maxDate.getMonth()) {
            return maxDate.getMonth();
        }

        return month;
    }

    // The time set on the panel: the value in time mode; in datetime mode the
    // value once a day is chosen, kept for the day until then.
    setTime(minutes) {
        if (this.disabled || this.valueLocked) return this;
        if (this.mode === 'time') {
            this.setState({date: formatIsoTime(minutes)});
            this.emitChange();
            return this;
        }
        const day = this.selectedDate;
        if (!day) {
            this._draftMinutes = minutes;
            this.requestComponentUpdate('time');
            return this;
        }
        this.setState({date: `${formatIsoDate(day)}T${formatIsoTime(minutes)}`});
        this.emitChange();
        return this;
    }

    // The hours or the minutes one step up or down: an hour, or the minute
    // step. Each wraps inside its own part (23 to 00, 55 to 00) as a native
    // time field does, then lands on the nearest time the day allows. Without
    // a time the first step takes the day's first allowed time (up) or its
    // last (down).
    stepTime(part, direction = 1) {
        if (this.disabled || this.valueLocked) return this;
        const day = this.mode === 'datetime' ? this.selectedDate : null;
        const current = this.currentMinutes;
        const {lo, hi} = this.timeWindow(day);
        let next;
        if (current === null) {
            next = direction > 0 ? lo : hi;
        } else if (part === 'hours') {
            next = ((Math.floor(current / 60) + direction + 24) % 24) * 60 + (current % 60);
        } else {
            const step = this.minuteStep;
            const minute = current % 60;
            let moved;
            if (direction > 0) {
                moved = (Math.floor(minute / step) + 1) * step;
                if (moved > 59) moved = 0;
            } else {
                moved = minute % step ? Math.floor(minute / step) * step : minute - step;
                if (moved < 0) moved = Math.floor(59 / step) * step;
            }
            next = Math.floor(current / 60) * 60 + moved;
        }
        const fitted = this.fitMinutes(next, day, direction);
        if (fitted === null || fitted === current) return this;
        return this.setTime(fitted);
    }

    // Keys on a time part (an APG spinbutton): ArrowUp and ArrowDown step it,
    // Home and End take its first and last allowed value, digits type it (two
    // for the hours move on to the minutes), ArrowLeft and ArrowRight move
    // between the parts (the row reads hh:mm left to right), Enter closes the panel.
    handleTimeKeydown(event, part) {
        if (this.disabled) return;
        const key = event.key;
        const day = this.mode === 'datetime' ? this.selectedDate : null;
        if (key === 'ArrowUp' || key === 'ArrowDown') {
            event.preventDefault();
            this._typedTime = null;
            const before = this.currentMinutes;
            this._focusTimeAfterRender = part;
            this.stepTime(part, key === 'ArrowUp' ? 1 : -1);
            if (this.currentMinutes === before) this._focusTimeAfterRender = null;
            return;
        }
        if (key === 'Home' || key === 'End') {
            event.preventDefault();
            this._typedTime = null;
            const {lo, hi} = this.timeWindow(day);
            const current = this.currentMinutes ?? lo;
            const hour = Math.floor(current / 60) * 60;
            const target = part === 'hours'
                ? (key === 'Home' ? Math.floor(lo / 60) * 60 : Math.floor(hi / 60) * 60) + (current % 60)
                : (key === 'Home' ? hour : hour + 59);
            const fitted = this.fitMinutes(target, day, key === 'Home' ? 1 : -1);
            if (fitted !== null && fitted !== this.currentMinutes) {
                this._focusTimeAfterRender = part;
                this.setTime(fitted);
            }
            return;
        }
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
            event.preventDefault();
            // The row is hh:mm left to right in every direction, as a clock reads.
            this.focusTimePart(key === 'ArrowRight' ? 'minutes' : 'hours');
            return;
        }
        if (key === 'Enter') {
            event.preventDefault();
            this._typedTime = null;
            if (this.input) this._closePanel({restoreFocus: true});
            return;
        }
        if (/^\d$/u.test(key)) {
            event.preventDefault();
            const now = Date.now();
            const before = this._typedTime;
            const text = `${before && before.part === part && now - before.at < 1000 ? before.text : ''}${key}`.slice(-2);
            const limit = part === 'hours' ? 23 : 59;
            const typed = Number(text) <= limit ? Number(text) : Number(key);
            const complete = text.length === 2 || Number(text) * 10 > limit;
            this._typedTime = complete ? null : {part, text, at: now};
            const current = this.currentMinutes ?? this.timeWindow(day).lo;
            const target = part === 'hours' ? typed * 60 + (current % 60) : Math.floor(current / 60) * 60 + typed;
            const fitted = this.fitMinutes(target, day, 1);
            const focus = complete && part === 'hours' ? 'minutes' : part;
            if (fitted !== null && fitted !== this.currentMinutes) {
                this._focusTimeAfterRender = focus;
                this.setTime(fitted);
            } else if (focus !== part) {
                this.focusTimePart(focus);
            }
        }
    }

    focusTimePart(part) {
        this._focusTimeAfterRender = null;
        this.querySelector(`.sf-datepicker-time-value[data-time-part="${part}"]`)?.focus?.();
    }

    // What the time row shows: each part's number (null for none), the bounds
    // a spinbutton says, and whether a step is possible.
    get timeParts() {
        if (!this.hasTime) return null;
        const minutes = this.currentMinutes;
        const day = this.mode === 'datetime' ? this.selectedDate : null;
        const {lo, hi} = this.timeWindow(day);
        return {
            set: minutes !== null,
            hours: minutes === null ? null : Math.floor(minutes / 60),
            minutes: minutes === null ? null : minutes % 60,
            hoursMin: Math.floor(lo / 60),
            hoursMax: Math.floor(hi / 60),
            minutesMax: Math.floor(59 / this.minuteStep) * this.minuteStep,
            empty: lo > hi,
        };
    }

    emitChange() {
        // date and isoValue mean one thing in both modes: the ISO value. For a
        // range that is the ISO 8601 interval start/end (the start alone while
        // the end is not chosen); they were the formatted range and the start
        // (docs trial 4).
        const interval = this.startValue && this.endValue ? `${this.startValue}/${this.endValue}` : (this.startValue || '');
        const detail = this.range
            ? {
                value: [this.startValue, this.endValue],
                date: interval,
                startValue: this.startValue,
                endValue: this.endValue,
                formattedValue: this.displayValue,
                formattedStartValue: this.formattedStartValue,
                formattedEndValue: this.formattedEndValue,
                isoValue: interval,
                startIsoValue: this.startValue,
                endIsoValue: this.endValue,
                range: true,
                format: this.format,
                // The quick range chosen, so a host can store «last 7 days»
                // rather than the dates it meant today.
                preset: this.activePreset
                    ? (this.activePreset.relative ? {id: this.activePreset.id, relative: this.activePreset.relative} : {id: this.activePreset.id})
                    : null,
            }
            : {
                value: this.date,
                date: this.date,
                formattedValue: this.formattedValue,
                isoValue: this.date,
                range: false,
                format: this.format,
                mode: this.mode,
                // datetime and time: the time of day alone, hh:mm ('' for none).
                ...(this.hasTime ? {time: this.selectedMinutes === null ? '' : formatIsoTime(this.selectedMinutes)} : {}),
            };

        // Once, under its native name, without the element in its detail (§8);
        // the shim sends sf-datepicker-change and sf-change after it with the
        // same detail (aliases.json).
        this.sfSyncFormState();
        this.sfEmit('change', detail);
    }

    templateContext() {
        const props = this.getPropsContext();

        return this.createTemplateContext({
            ...props,
            component: this,
            date: this.date,
            formattedValue: this.formattedValue,
            displayValue: this.fieldText,
            startValue: this.startValue,
            formattedStartValue: this.formattedStartValue,
            endValue: this.endValue,
            formattedEndValue: this.formattedEndValue,
            range: this.range,
            format: this.format,
            selectedDate: this.selectedDate,
            startDate: this.startDate,
            endDate: this.endDate,
            year: this.year,
            month: this.month,
            monthLabel: getMonthLabel(this.month, this.locale),
            calendarLabel: this.calendarLabel,
            labels: this.labels,
            weekdays: this.weekdays,
            weekdaysOff: this.weekdaysOff,
            // The column headers a screen reader reads: the full names.
            weekdayNames: getWeekdays(this.locale, this.weekStart, 'long'),
            panelId: this._panelId,
            previousIcon: this.isRtl ? 'chevron_right' : 'chevron_left',
            nextIcon: this.isRtl ? 'chevron_left' : 'chevron_right',
            context: this.contextMode,
            locale: this.locale,
            // time mode draws no grid: the time row is the panel.
            days: this.mode === 'time' ? [] : this.days,
            dayLine: this.mode === 'time' ? null : this.dayLine,
            mode: this.mode,
            timeParts: this.timeParts,
            presetItems: this.presetItems,
            months: this.months,
            years: this.years,
            yearPageStart: this.yearPageStart,
            yearPageEnd: this.yearPageEnd,
            rootClass: this.getRootClass(),
            rootStyle: this.getRootStyle(),
            openAbove: Boolean(this.state.openAbove),
            input: this.input,
            open: this.open,
            portal: this.portal,
            inputType: this.inputType,
            inputSize: this.inputSize,
            textChars: this.textChars,
            // The host is the form control where the browser has
            // ElementInternals, so the inner text box carries no name (§17.1
            // item 6); without them it is named, as before.
            inputName: this.inputName,
            boxName: this.sfInternals ? '' : this.inputName,
            placeholder: this.placeholder,
            label: this.label,
            ariaLabel: this.ariaLabel,
            // The text box is read-only only where the value is locked; a range
            // is pickOnly (RG-DP-5).
            readonly: this.valueLocked,
            pickOnly: this.pickOnly,
            dialogLabel: this.dialogLabel,
            valueLocked: this.valueLocked,
            disabled: this.disabled,
            required: this.required,
            // C153 (3): the page's error, or the one the field shows itself (ShownValidity).
            invalid: this.sfShownInvalid(this.invalid),
            errorMessage: this.sfShownMessage(this.invalid, this.errorMessage),
            // The field's own words and marker, as on sf-input: the helper text
            // under the control (which the field reads to it as its
            // description) and the marker at the field's end. The settings
            // themselves come from component.json, so `hint` and `hintIcon`
            // are the manifest's own accessors.
            hint: this.hint,
            leftIcon: this.leftIcon,
            iconStart: this.leftIcon,
            calendarIcon: this.calendarIcon,
            hintIcon: this.hintIcon,
            inputRootClass: this.inputRootClass,
            mask: this.mask,
            maskPattern: this.maskPattern,
            maskLazy: this.maskLazy,
            maskPlaceholderChar: this.maskPlaceholderChar,
            maskOptions: this.maskOptions,
        });
    }

    template() {
        return renderDatepickerTemplate(this.templateContext());
    }


    afterRender() {
        this._input = this.refs.input?.value?.querySelector('input') || null;
        // A read-only field opens nothing, so it names no popup either.
        if (this._input && this.valueLocked) {
            for (const name of ['aria-haspopup', 'aria-expanded', 'aria-controls']) this._input.removeAttribute(name);
        } else if (this._input) {
            this._input.setAttribute('aria-haspopup', 'dialog');
            this._input.setAttribute('aria-expanded', this.open || this._sheetOpen ? 'true' : 'false');
            this._input.setAttribute('aria-controls', this._sheetOpen && this._sheet ? this._sheet.id : this._panelId);
        }
        const monthToggle = this.querySelector('.sf-datepicker-month-toggle button');
        const yearToggle = this.querySelector('.sf-datepicker-year-toggle button');
        monthToggle?.setAttribute('aria-expanded', this.contextMode === 'month' ? 'true' : 'false');
        yearToggle?.setAttribute('aria-expanded', this.contextMode === 'year' ? 'true' : 'false');
        this.syncOverlayListeners();
        this.sfSyncFormState();
        // The panel is placed when it opens, not after every render: SF.Position
        // follows scroll, resize and the panel's own size from then on (Floating
        // UI autoUpdate, its element resize included). A full update after each
        // arrow key, month or render cost 50-180 ms (datepicker audit
        // 2026-11-11, P1).
        const placed = this._panelAnchor && this._panelAnchorPanel === this.refs.datePickerPanel.value;
        requestAnimationFrame(() => {
            if (!placed || !this.open) this.positionPanel();
            if (this._focusContextAfterRender) {
                this.focusContextItem();
            } else if (this._focusToggleAfterRender) {
                this.querySelector(`.sf-datepicker-${this._focusToggleAfterRender}-toggle button`)?.focus?.();
                this._focusToggleAfterRender = '';
            }
            if (this._focusTimeAfterRender || (this._focusCalendarOnOpen && this.mode === 'time')) {
                this.focusTimePart(this._focusTimeAfterRender || 'hours');
                this._focusCalendarOnOpen = false;
                this._focusDateAfterRender = false;
            } else if (this._focusCalendarOnOpen || this._focusDateAfterRender) {
                const active = this.querySelector(`.sf-datepicker-day[data-date="${formatIsoDate(this.activeDate)}"]`);
                active?.focus?.();
                this._focusCalendarOnOpen = false;
                this._focusDateAfterRender = false;
            }
        });
    }


    onDisconnected() {
        this.removeOverlayListeners();
        this.stopRibbonSizeWatch();
        this.stopRibbonPanelFocus();
        super.onDisconnected();
    }

    get data() {
        return {
            value: this.value,
            date: this.date,
            formattedValue: this.formattedValue,
            displayValue: this.displayValue,
            startValue: this.startValue,
            formattedStartValue: this.formattedStartValue,
            endValue: this.endValue,
            formattedEndValue: this.formattedEndValue,
            range: this.range,
            format: this.format,
            year: this.year,
            month: this.month,
            context: this.contextMode,
            maxDate: this.maxDate,
            minDate: this.minDate,
            mode: this.mode,
            minTime: this.minTime,
            maxTime: this.maxTime,
            minuteStep: this.minuteStep,
            locale: this.locale,
            weekend: this.weekend,
            input: this.input,
            open: this.open,
            portal: this.portal,
            mask: this.mask,
            maskPattern: this.maskPattern,
            maskOptions: this.maskOptions,
            presets: this.presetItems.map(({id, label, relative, disabled}) => ({id, label, relative, disabled})),
            preset: this.preset,
        };
    }
}

SfDatepicker.define('sf-input-date');
