import SfBaseElement from '../../core/js/smart-base';
import {elementFromManifest} from '../../core/js/element-manifest';
import {holdOpenSurfaceMark, isTopOpenSurface} from '../../core/js/open-surface-mark';
import BundledPosition from '../../core/js/position.js';
import {anchorFloating} from '../../core/js/float-anchor.js';
import {InheritedValueField} from '../helpers/inherited-value';
import {FormField, ShownValidity} from '../helpers/form-field';
import {renderColorTemplate} from './js/templates/default';
import {
    PALETTE, clamp, darkInk, formatColour, hsvToRgb, isPaletteName, normaliseHex, parseColour,
    parseHex, rgbToHsv, statesAlpha, toHex,
} from './js/color-math.js';
import {RECENT_SHOW, onRecentChange, recentColours, rememberColour} from './js/recent.js';
import manifest from './component.json';
import aliases from './aliases.json';
import {files as languageFiles} from './lang/index.mjs';
import {formatNumber} from '../../core/js/format-number.js';
import {registeredWord} from '../../core/js/page-language.js';
import {noteDeprecated} from '../../core/js/deprecations.js';
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// A colour, for anywhere a colour is set: a theme, a site's own look, a label, a
// chart series. It was built because the property set had no colour at all while a
// running Larena site declares fourteen of them, but nothing here is about a
// property view -- it is a control like a switch or a date.
//
// Since 1.7.0 (owner decision C83, 2026-11-12) it is a field of the control
// ladder -- a swatch, the value and a chevron -- that opens the Framework's own
// compact window, never the browser's colour dialog, which looked different in
// every browser (R130). The window shows the static palette first («Палитра»)
// and, unless `custom` is off, «Своё»: a shade area, an eyedropper where the
// browser has one, the hue and alpha strips and, at the bottom, one row: the
// code with its copy action (and the % with `alpha`) and «Применить» (owner
// decision C209, 2026-11-15: the code is always hex, the format menu is gone).
// On a phone it is a sheet at the bottom of the screen.
//
// The value is a palette name (`blue`: one word in every language, painted in
// the tone the theme picks) or the code of an own colour (`#rrggbb`, or
// `#rrggbbaa` with `alpha`). It can be **unset**, which is the state a site
// actually uses: a colour inherited from the theme until somebody chooses one.
//
// Built from its component.json (standard simai.smart-component 1.3.8 §3, §4,
// §11, §16.20, §17.1): the settings are attributes and properties made by
// core/js/element-manifest.js, the words are lang/<locale>.json (the trait's
// words with them), and the host is the form control through ElementInternals.
const ColorElement = elementFromManifest(manifest, {
    base: InheritedValueField(SfBaseElement),
    lang: languageFiles,
    source: "ru",
    aliases,
    actions: {
        // §4.4: an outcome. Nothing to clear is refused, not an error.
        clear() {
            return this.setValue("") ? "applied" : "unchanged";
        },
    },
});

// Core publishes the helper; a bundle loaded without core.js positions with
// its own copy.
const position = () => globalThis.SF?.Position || BundledPosition;

// On a phone -- below the md breakpoint, where core declares
// --sf-breakpoint-md -- the window is a sheet at the bottom of the screen, as
// a form of sf-menu-context and the link editor of sf-input-rich are (C32).
const onPhone = (doc) => !doc.defaultView?.getComputedStyle(doc.documentElement).getPropertyValue('--sf-breakpoint-md').trim();

// How often the theme follows a moving colour: at most once in this many ms
// while it moves, the newest colour each time (GB28, Larena: a debounce of
// the same length restarted on every pointer move, so a preview stood still
// for as long as the drag lasted and changed only when the pointer rested).
const THEME_STEP = 120;
// How long a key held on a strip or in a number field rests before it commits.
const KEY_COMMIT = 400;
// How long the copy action shows its check after the code is copied (C209 (4)).
const COPY_SHOWN = 1200;

// The value: a palette name, or a hex (#rgb and #rgba are read and stored long,
// lowercase; an opaque #rrggbbff is #rrggbb). Anything else is not a colour
// this control will claim to hold.
const normalise = (value) => {
    const text = String(value ?? "").trim();
    if (!text) return "";
    const lower = text.toLowerCase();
    if (isPaletteName(lower)) return lower;
    return normaliseHex(text.startsWith("#") ? text : `#${text}`);
};

class SfColor extends ShownValidity(FormField(ColorElement)) {
    static get props() {
        return {
            ...super.props,
            templateName: {attribute: "template", default: "default"},
            // The trait field-inherit@1 (§20.2): its settings until the build
            // merges a trait's interface.
            inheritedValue: {attribute: "inherited-value", default: ""},
            inheritedText: {attribute: "inherited-text", default: ""},
            resetLabel: {attribute: "reset-label", default: ""},
        };
    }

    static get observedAttributes() {
        return [...(super.observedAttributes ?? []), "value", "inherited-value", "swatches", "disabled", "readonly", "aria-label",
            "palette", "custom", "alpha", "variant", "target"];
    }

    attributeChangedCallback(name, previous, next) {
        super.attributeChangedCallback?.(name, previous, next);
        if (previous === next) return;
        // Another place for the theme, or no theme any more: the page is given
        // back what it had, and the theme goes where it is asked for now.
        if ((name === "target" || name === "variant") && this._restoreTheme) {
            this._restoreTheme();
            this._restoreTheme = null;
            this._appliedColor = undefined;
        }
        if (this.isConnected) this.requestComponentUpdate("attribute");
    }

    get value() {
        return this._accept(normalise(this.getAttribute("value")));
    }

    // Written from code, the value is not a change: no event, as for a native
    // field (§8).
    set value(next) {
        const value = this._accept(normalise(next));
        if (value) this.setAttribute("value", value);
        else this.removeAttribute("value");
        this._committed = value;
        this.requestComponentUpdate("value");
        this.sfSyncFormState();
    }

    // A value the field cannot hold is not its value: without `alpha` a
    // translucent code keeps its colour and drops the alpha, as the window
    // would have drawn it.
    _accept(value) {
        if (!value || isPaletteName(value)) return value;
        return this.takesAlpha ? value : value.slice(0, 7);
    }

    // What the colour falls back to while nothing is chosen. Shown rather than
    // guessed: a control that drew the inherited colour as if it were the value
    // would make «not set» and «set to the same colour» look identical, and only
    // one of them follows the theme when the theme changes.
    get inheritedValue() {
        return normalise(this.getAttribute("inherited-value"));
    }

    get inheritedText() {
        return this.getAttribute("inherited-text") || this.sfWord("inherited");
    }

    // The reset back to the inherited colour is the shared one (simai/ui-source#28):
    // `reset-label` names it, and `clear-label`, its first name, still does.
    get resetLabel() {
        return this.getAttribute("reset-label") || this.getAttribute("clear-label")
            || this.sfWord("reset");
    }

    // What a screen reader hears beside the name while the value is inherited,
    // in the element's language (§11.1).
    inheritedDescription() {
        return this.sfWord("described", {vars: {value: this.inheritedDisplayValue()}});
    }

    // A palette colour reads as its word, an own colour as its code.
    inheritedDisplayValue() {
        return this.colourName(this.inheritedValue);
    }

    /** What a value reads as: the palette colour's word in the element's language, the name the product gave it among its swatches, or the code. */
    colourName(value) {
        if (!value) return "";
        if (isPaletteName(value)) return this.sfWord(`hue-${value}`);
        return this.swatchName(value) || value;
    }

    // The name a product gave a colour of its own among the swatches
    // (`#1565c0|Фирменный синий`), or '': a colour of the set's palette reads as
    // its name, one outside it as its code (owner decision C450, View round 22
    // R28: a record read «#1565c0» for the product's blue).
    swatchName(value) {
        const wanted = this._accept(normalise(value));
        if (!wanted) return "";
        for (const piece of String(this.getAttribute("swatches") || "").split(",")) {
            if (!piece.includes("|")) continue;
            const [color, ...rest] = piece.trim().split("|");
            const name = rest.join("|").trim();
            if (name && this._accept(normalise(color)) === wanted) return name;
        }
        return "";
    }

    // The inherited-value seam: the colour is the value, the field's trigger
    // takes focus and carries the description.
    inheritedOwnValue() {
        return this.value;
    }

    inheritedFocusTarget() {
        return this.querySelector(".sf-color-trigger");
    }

    // clear() says it as input and change, the way a swatch does.
    clearOwnValue() {
        this.clear();
    }

    afterRender() {
        this.syncInheritedState();
        this.sfSyncFormState();
        // A value written from code (a page restoring the colour it kept) takes
        // the theme silently; a drag waits for its next step.
        if (this.buildsTheme && this._themeTimer == null) this._applyTheme();
        if (this._open) this._placeWindow();
    }

    // ------------------------------------------------- variants theme and brand
    //
    // The theme from the colour (owner decision by delegation, 2026-10-28:
    // a variant of sf-input-color, not a separate component; C84, 2026-11-12:
    // the brand colour is a mode of this field, and sf-theme-generator leaves).
    // Two variants build it:
    // - theme: only a circle of the current colour, as a site header holds it;
    //   it opens the same window as the field at its normal size, with no text
    //   and no theme row;
    // - brand: the field itself, for a settings screen («Оформление»), with
    //   the checks of the colour as lines under it.
    // Both store a code (the theme is computed from it), take no alpha, and
    // put the theme -- the four dynamic palettes, never a status (TG-01, C90)
    // -- and the brand fill of a header and a cover (--sf-brand,
    // --sf-on-brand) on `target`, the document's root when it is empty. The
    // theme is SF.ThemePalette, fetched through the Loader the first time such
    // a control draws: it is larger than this control and a field-variant
    // colour has no use for it.

    get isTheme() {
        return this.variant === "theme";
    }

    get isBrand() {
        return this.variant === "brand";
    }

    get buildsTheme() {
        return this.isTheme || this.isBrand;
    }

    // A theme colour is a code with no alpha: a translucent seed is not a theme.
    get takesAlpha() {
        return Boolean(this.alpha) && !this.buildsTheme;
    }

    get themeLabel() {
        return this.label || this.getAttribute("aria-label") || this.sfWord("theme");
    }

    get themeResetLabel() {
        return this.getAttribute("clear-label") || this.sfWord("theme-reset");
    }

    // The brand field's clear returns the product's own colour, SIMAI's,
    // not an inherited one: «Вернуть цвет SIMAI» (DEV, recipe brand-theme,
    // 2026-11-15). clear-label still names it.
    get brandResetLabel() {
        return this.getAttribute("clear-label") || this.sfWord("brand-reset");
    }

    _palette() {
        const palette = globalThis.SF?.ThemePalette;
        if (palette?.applyTheme) return palette;
        if (!this._paletteAsked) {
            this._paletteAsked = true;
            const ready = () => {
                this._applyTheme();
                this.requestComponentUpdate("palette");
            };
            globalThis.addEventListener?.("theme-palette:ready", ready, {once: true});
            globalThis.SF?.Loader?.ensurePlugin?.("theme-palette");
        }
        return null;
    }

    // Where the theme goes: the element `target` names, else the document's
    // root. A selector that names nothing puts the theme nowhere.
    _themeTarget() {
        const doc = this.ownerDocument;
        const selector = String(this.getAttribute("target") || "").trim();
        if (!selector) return doc.documentElement;
        try {
            return doc.querySelector(selector);
        } catch {
            return null;
        }
    }

    // The colour a theme is built from: the value, or -- while nothing is
    // chosen -- the inherited colour or the Framework's own; a palette name
    // written from code is its tone's code.
    _themeSeed(color = this.value) {
        return isPaletteName(color) ? this._paletteHex(color, {seed: true}) : color;
    }

    /** The theme the colour makes now (simai.framework.theme), or null before SF.ThemePalette is there. */
    get theme() {
        const palette = globalThis.SF?.ThemePalette;
        const seed = this._themeSeed(this.themeColor);
        if (!palette?.themeFromColor || !seed || !palette.isThemeColor(seed)) return null;
        if (this._themeOf !== seed) {
            this._themeOf = seed;
            this._theme = palette.themeFromColor(seed);
        }
        return this._theme;
    }

    /** What a person should know about the colour (core themeChecks: contrast, adjusted, close-to-status, grey). */
    get checks() {
        const theme = this.theme;
        return theme && globalThis.SF?.ThemePalette?.themeChecks ? globalThis.SF.ThemePalette.themeChecks(theme) : [];
    }

    // The checks in words, as the brand field draws them under itself.
    checkLines() {
        return this.checks.map((check) => ({...check, text: this._checkText(check)}));
    }

    // The contrast ratio in the page's language (Intl). decimal, the word once
    // put for the decimal point, is a dated alias until 2027-01-01
    // (languages-g1): a product that registered it keeps its sign, noted once.
    _ratioText(ratio) {
        const decimal = registeredWord(this.localName, "decimal", this);
        if (decimal === undefined) return formatNumber(ratio, "number", {node: this});
        noteDeprecated({component: this.localName, tag: this.localName, kind: "word", from: "decimal", to: "Intl.NumberFormat", since: "2026-11-16", remove_after: "2027-01-01"});
        return String(ratio).replace(".", decimal);
    }

    _checkText(check) {
        switch (check.code) {
            case "contrast":
                return this.sfWord("check-contrast", {vars: {
                    scheme: this.sfWord(`scheme-${check.scheme}`),
                    ratio: this._ratioText(check.ratio),
                }});
            case "adjusted":
                return this.sfWord(check.lighter ? "check-adjusted-light" : "check-adjusted-dark", {vars: {from: check.from, to: check.to}});
            case "close-to-status":
                return this.sfWord(`check-status-${check.status}`);
            default:
                return this.sfWord(`check-${check.code}`);
        }
    }

    // The theme's variables and the brand fill, {name: value}.
    _themeVariables(theme) {
        const palette = globalThis.SF?.ThemePalette;
        return {...palette.themeVariables(theme), ...(palette.brandVariables?.(theme) ?? {})};
    }

    // The colour on the target: the previous application is taken off first,
    // so the restore that is kept always returns the target to what it had
    // before this control touched it. An empty value is that restore.
    _applyTheme() {
        const palette = this._palette();
        if (!palette) return;
        const color = this.value;
        if (color === this._appliedColor) return;
        this._restoreTheme?.();
        this._restoreTheme = null;
        const seed = this._themeSeed(color);
        const target = this._themeTarget();
        if (seed && palette.isThemeColor(seed) && target?.style) {
            // The theme through core's applyTheme: an area below the page
            // takes the scheme around it and follows it (C84, RG-S3-31); the
            // brand fill beside it.
            const theme = palette.themeFromColor(seed);
            const undoTheme = palette.applyTheme(theme, target);
            const undoBrand = setVariables(target, palette.brandVariables?.(theme) ?? {});
            this._restoreTheme = () => {
                undoBrand();
                undoTheme();
            };
        }
        this._appliedColor = color;
    }

    // A step pending keeps its time: the moves inside it do not put it off,
    // and it applies the value of the moment it runs, the newest. A commit
    // (delay 0) applies at once and drops the pending step.
    _scheduleTheme(delay) {
        if (!this.buildsTheme) return;
        if (delay && this._themeTimer != null) return;
        clearTimeout(this._themeTimer);
        this._themeTimer = null;
        if (!delay) {
            this._applyTheme();
            return;
        }
        this._themeTimer = setTimeout(() => {
            this._themeTimer = null;
            this._applyTheme();
        }, delay);
    }

    get themeColor() {
        return this.value || this.inheritedValue
            || globalThis.SF?.ThemePalette?.DEFAULT_THEME_COLOR || "";
    }

    disconnectedCallback() {
        super.disconnectedCallback?.();
        // The theme stays: the page chose it. Only the pending work goes.
        clearTimeout(this._themeTimer);
        this._themeTimer = null;
        this._closeQuietly();
        this._recentOff?.();
        this._recentOff = null;
    }

    // The colours a product already has. A comma separated list, each one a hex,
    // optionally `#hex|Name` so a swatch can say what it is. A name may hold
    // spaces («#1f6feb|Brand blue»): splitting on spaces too cut it into a swatch
    // named «Brand» and a word that is not a colour. A piece without a name may
    // still list several colours by spaces, as the first lists did. A palette
    // name is a swatch of its own too (`blue|Фирменный`).
    get swatchList() {
        return String(this.getAttribute("swatches") || "")
            .split(",")
            .flatMap((piece) => (piece.includes("|") ? [piece.trim()] : piece.trim().split(/\s+/u)))
            .filter(Boolean)
            .map((entry) => {
                const [color, ...rest] = entry.split("|");
                const value = this._accept(normalise(color));
                const name = rest.join("|").trim();
                return value ? {value, name: name || this.colourName(value)} : null;
            })
            .filter(Boolean);
    }

    // What is painted now: the value when there is one, the inherited colour when
    // there is not (§4.3). It was `shown`, which is the base value of every
    // element now (§4.1): whether it has a box in an opened container.
    get effectiveValue() {
        return this.value || this.inheritedValue || "";
    }

    // What the form gets (§17.1): the name or the code, empty while the
    // inherited colour applies (§20.2), nothing while disabled.
    sfFormValue() {
        if (this.disabled) return null;
        return this.value;
    }

    // form.reset(): back to the colour the element was written with, without
    // events (§17.1 item 4).
    fieldReset() {
        const initial = this._accept(normalise(this._initialValue));
        if (initial) this.setAttribute("value", initial);
        else this.removeAttribute("value");
        this._committed = initial;
        this.requestComponentUpdate("value");
        this.syncInheritedState();
    }

    get isSet() {
        return Boolean(this.value);
    }

    setValue(next) {
        const changed = this._write(next);
        this._commit();
        return changed;
    }

    // `input` while the value moves (a drag across the shade area), `change`
    // once when it is committed: a change per input was a change per pixel.
    _write(next) {
        const value = this._accept(normalise(next));
        if (value === this.value) return false;
        if (value) this.setAttribute("value", value);
        else this.removeAttribute("value");
        this.requestComponentUpdate("value");
        this.sfSyncFormState();
        this._emit("input");
        this._scheduleTheme(THEME_STEP);
        return true;
    }

    _commit() {
        const value = this.value;
        this._scheduleTheme(0);
        if (value === (this._committed ?? this._accept(normalise(this._initialValue)))) return;
        this._committed = value;
        this._emit("change");
    }

    // The theme variants say what the colour makes as well: the theme, its
    // variables and its CSS (the brand fill with them, for a site's stored
    // stylesheet) and the checks -- the detail sf-theme-generator's events
    // carried, so a page that listened to the generator reads the same names.
    _emit(type) {
        const detail = {value: this.value, name: this.name};
        const theme = this.buildsTheme && this.value ? this.theme : null;
        if (theme) {
            const variables = this._themeVariables(theme);
            const lines = Object.entries(variables).map(([name, value]) => `  ${name}: ${value};`);
            Object.assign(detail, {
                theme: JSON.parse(JSON.stringify(theme)),
                variables,
                css: `:root {\n${lines.join("\n")}\n}\n`,
                checks: globalThis.SF.ThemePalette.themeChecks?.(theme) ?? [],
            });
        }
        this.sfEmit(type, detail);
    }

    connectedCallback() {
        if (this._initialValue === undefined) this._initialValue = this.getAttribute("value") ?? "";
        super.connectedCallback?.();
        this._recentOff ??= onRecentChange(() => {
            if (this._open) this.requestComponentUpdate("recent");
        });
    }

    // ---------------------------------------------------------------- the window

    // The sixteen hues, unless `palette="false"`.
    get showsHues() {
        return this.palette !== false;
    }

    // «Палитра» is there while it has something to choose from: the hues or
    // the product's own colours.
    get offersPalette() {
        return this.showsHues || this.swatchList.length > 0;
    }

    // «Своё» is there unless the product turned it off -- and always when there
    // is no palette to choose from.
    get offersCustom() {
        return this.custom !== false || !this.offersPalette;
    }

    // A palette colour's code, read from the page's own token (the tone the
    // theme paints it in), for «Своё» to start from and for the theme variant,
    // whose value is a code.
    _resolveColour(css) {
        const doc = this.ownerDocument;
        const probe = doc.createElement("span");
        probe.style.cssText = "display:none";
        probe.style.color = css;
        this.append(probe);
        const read = doc.defaultView?.getComputedStyle(probe).color || "";
        probe.remove();
        return cssRgb(read) || this._canvasRgb(read);
    }

    // A computed colour the page keeps in its own space -- oklch(), lab(),
    // color(display-p3 …) stay so in a computed style -- read back as sRGB
    // through a one-pixel canvas, which clips it to the screen's gamut as the
    // page paints it (C209 (1): oklch() typed into the code became nothing).
    _canvasRgb(text) {
        if (!text) return null;
        try {
            const canvas = this.ownerDocument.createElement("canvas");
            canvas.width = 1;
            canvas.height = 1;
            const paint = canvas.getContext("2d", {willReadFrequently: true});
            if (!paint) return null;
            paint.fillStyle = text;
            paint.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
            return {rgb: [r, g, b], a: a / 255};
        } catch {
            return null;
        }
    }

    // The tone the field paints (50 light, 70 dark), or with `seed` tone 50 in
    // either theme: the seed of a page theme must not depend on the theme the
    // page happens to show.
    _paletteHex(name, {seed = false} = {}) {
        // A seed is the static palette's own tone 50 when core's calculation is
        // there: the same hex on every page, whatever its sheets declare (a page
        // whose sheet lacks the hue token would read the probe's inherited text
        // colour instead).
        const fixed = seed ? globalThis.SF?.ThemePalette?.staticPalette?.()?.[name]?.tones?.[50] : "";
        if (fixed) return fixed;
        const rgb = (!seed && this._resolveColour(`light-dark(var(--sf-${name}-50), var(--sf-${name}-70))`))
            || this._resolveColour(`var(--sf-${name}-50)`);
        return rgb ? toHex(rgb.rgb) : "";
    }

    // Any CSS colour a developer pastes (oklch(), a name), asked of the page.
    _cssColour(text) {
        if (!globalThis.CSS?.supports?.("color", text)) return null;
        return this._resolveColour(text);
    }

    // The own colour the window edits: hue, saturation, brightness and alpha.
    _seed(value) {
        let parsed = parseHex(value);
        if (!parsed && isPaletteName(value)) parsed = parseHex(this._paletteHex(value));
        if (!parsed) parsed = parseHex(this._paletteHex("blue")) || {rgb: [0, 91, 190], a: 1};
        const [h, s, v] = rgbToHsv(parsed.rgb);
        // A grey has no hue of its own: the strip keeps the hue it had.
        this._hsv = [s > 0 ? h : (this._hsv?.[0] ?? h), s, v];
        this._alphaValue = this.takesAlpha ? parsed.a : 1;
    }

    get ownColour() {
        const [h, s, v] = this._hsv || [0, 0, 0];
        return toHex(hsvToRgb(h, s, v), this.takesAlpha ? this._alphaValue ?? 1 : 1);
    }

    get isOpen() {
        return Boolean(this._open);
    }

    /**
     * Opens the window, on the view the value comes from, or on `view`
     * ('palette' or 'own') when the caller names one. `anchor` is an element of
     * the page the window is placed against and gives focus back to -- a row of
     * a settings menu (C85) -- instead of the field. Returns whether it is open.
     */
    openPicker({anchor = null, view = ""} = {}) {
        if (this.disabled || this.readonly || this._open) return Boolean(this._open);
        const value = this.value || this.inheritedValue;
        this._seed(value);
        this._codeError = "";
        this._typing = false;
        this._anchor = anchor && typeof anchor.getBoundingClientRect === "function" ? anchor : null;
        const own = this.offersCustom && (!this.offersPalette || (value && !isPaletteName(value)
            && !this.swatchList.some((swatch) => swatch.value === value)));
        this._view = view === "own" && this.offersCustom ? "own"
            : view === "palette" && this.offersPalette ? "palette"
                : own ? "own" : "palette";
        this._open = true;
        holdOpenSurfaceMark(this, true, {
            root: () => this.querySelector(".sf-color-window"),
            onOutsidePress: () => this.closePicker({reason: "outside", restoreFocus: false}),
            onEscape: () => {
                if (!isTopOpenSurface(this)) return false;
                this.closePicker({reason: "escape", restoreFocus: true});
                return true;
            },
        });
        // CF-1: a non-modal window under its field. Tab moves through the field
        // and the window; the focus going anywhere else closes it, as a press
        // outside does, and stays where Tab took it (sf-input-date's calendar,
        // sf-dropdown's list). It stayed open behind the next control. A focus
        // that goes nowhere (the browser window losing focus, the eyedropper)
        // keeps it.
        this._onFocusOut ??= (event) => {
            const next = event.relatedTarget;
            if (!this._open || !next || this.contains(next) || this._anchor?.contains?.(next)) return;
            this.closePicker({reason: "focus", restoreFocus: false});
        };
        this.addEventListener("focusout", this._onFocusOut);
        this._onViewport ??= () => {
            if (this._open && this._sheetMode !== onPhone(this.ownerDocument)) this._placeWindow(true);
        };
        globalThis.addEventListener("resize", this._onViewport);
        this.requestComponentUpdate("open");
        this.whenRendered?.(() => this._focusWindow(), {next: true});
        return true;
    }

    /** Closes the window. Returns whether it is closed. */
    closePicker({reason = "api", restoreFocus = true} = {}) {
        if (!this._open) return true;
        this._closeQuietly();
        this.requestComponentUpdate("open");
        const back = this._anchor?.isConnected ? this._anchor : this.querySelector(".sf-color-trigger");
        this._anchor = null;
        if (restoreFocus) back?.focus?.({preventScroll: true});
        this._lastClose = {reason, at: Date.now()};
        return true;
    }

    togglePicker() {
        return this._open ? !this.closePicker({reason: "close"}) : this.openPicker();
    }

    _closeQuietly() {
        if (!this._open) return;
        this._open = false;
        clearTimeout(this._keyTimer);
        this.removeEventListener("focusout", this._onFocusOut);
        if (this._pendingCommit) this._commitOwn();
        holdOpenSurfaceMark(this, false);
        globalThis.removeEventListener("resize", this._onViewport);
        this._stopPlacing();
    }

    // Anchored under the field on a desktop (core's one positioning contract:
    // flip, shift, never taller than the room it has), lifted into the top
    // layer so no box of the page clips it; on a phone a sheet at the bottom.
    _placeWindow(force = false) {
        const panel = this.querySelector(".sf-color-window");
        const anchor = this._anchor?.isConnected ? this._anchor : this.querySelector(".sf-color-frame, .sf-color-dot");
        if (!panel || !anchor) return;
        const sheet = onPhone(this.ownerDocument);
        if (!force && this._placed?.panel === panel && this._sheetMode === sheet) {
            this._placed.update?.();
            return;
        }
        this._stopPlacing();
        this._sheetMode = sheet;
        if (sheet) {
            panel.setAttribute("data-sf-sheet", "");
            const lower = position().liftToTopLayer?.(panel) ?? null;
            this._placed = {panel, stop: () => lower?.()};
            return;
        }
        panel.removeAttribute("data-sf-sheet");
        const placed = anchorFloating(anchor, panel, {side: "block-end", align: "start", fitHeight: true, autoUpdate: true});
        this._placed = {panel, stop: () => placed.stop(), update: () => placed.update()};
    }

    _stopPlacing() {
        const placed = this._placed;
        this._placed = null;
        placed?.stop?.();
        placed?.panel?.removeAttribute("data-sf-sheet");
        this._sheetMode = undefined;
    }

    _focusWindow() {
        if (!this._open) return;
        const panel = this.querySelector(".sf-color-window");
        const target = this._view === "own"
            ? panel?.querySelector(".sf-color-area")
            : panel?.querySelector('.sf-color-option[aria-checked="true"]')
                || panel?.querySelector('.sf-color-option[tabindex="0"]');
        (target || panel)?.focus?.({preventScroll: true});
    }

    showView(view) {
        if (!this._open || view === this._view || (view === "own" && !this.offersCustom)
            || (view === "palette" && !this.offersPalette)) return;
        this._view = view;
        if (view === "own") this._seed(this.value || this.inheritedValue);
        this.requestComponentUpdate("view");
        this.whenRendered?.(() => {
            if (view === "own") this.querySelector(".sf-color-area")?.focus({preventScroll: true});
        }, {next: true});
    }

    // A palette colour, a product colour or a recent one: chosen and committed
    // at once. A press closes the window; an arrow key moves the choice and
    // keeps it open, as a radio group does.
    pick(value, {close = true, own = false} = {}) {
        let next = normalise(value);
        if (this.buildsTheme && isPaletteName(next)) next = this._paletteHex(next, {seed: true});
        if (own) rememberColour(next);
        this.setValue(next);
        if (close) this.closePicker({reason: "select"});
    }

    // ------------------------------------------------------------ «Своё»

    _moved() {
        this._codeError = "";
        if (this.ownerDocument.activeElement?.classList?.contains("sf-color-code") !== true) this._typing = false;
        this._write(this.ownColour);
        this._pendingCommit = true;
    }

    _commitOwn() {
        this._pendingCommit = false;
        rememberColour(this.value);
        this._commit();
    }

    // The shade area and the strips follow the pointer from the press to the
    // release; the release commits.
    dragOn(event, kind) {
        if (this.disabled || this.readonly || event.button > 0) return;
        const target = event.currentTarget;
        event.preventDefault();
        target.setPointerCapture?.(event.pointerId);
        target.focus?.({preventScroll: true});
        const move = (moved) => {
            const box = target.getBoundingClientRect();
            const x = clamp((moved.clientX - box.left) / (box.width || 1), 0, 1);
            const y = clamp((moved.clientY - box.top) / (box.height || 1), 0, 1);
            const [h, s, v] = this._hsv;
            if (kind === "area") this._hsv = [h, x, 1 - y];
            else if (kind === "hue") this._hsv = [x * 360, s, v];
            else this._alphaValue = Math.round(x * 100) / 100;
            this._moved();
        };
        const up = () => {
            target.removeEventListener("pointermove", move);
            target.removeEventListener("pointerup", up);
            target.removeEventListener("pointercancel", up);
            this._commitOwn();
        };
        move(event);
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
        target.addEventListener("pointercancel", up);
    }

    // Arrows move by one, Shift by ten; the colour commits once the key rests.
    keyOn(event, kind) {
        const step = event.shiftKey ? 10 : 1;
        const delta = {
            ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
            PageUp: [0, 10], PageDown: [0, -10],
        }[event.key];
        if (!delta) return;
        event.preventDefault();
        const [dx, dy] = delta;
        const [h, s, v] = this._hsv;
        if (kind === "area") this._hsv = [h, clamp(s + dx / 100, 0, 1), clamp(v + dy / 100, 0, 1)];
        else if (kind === "hue") this._hsv = [clamp(h + dx + dy, 0, 360), s, v];
        else this._alphaValue = clamp(Math.round(((this._alphaValue ?? 1) + (dx + dy) / 100) * 100) / 100, 0, 1);
        this._moved();
        clearTimeout(this._keyTimer);
        this._keyTimer = setTimeout(() => this._commitOwn(), KEY_COMMIT);
    }

    // The code field (C209 (1)): a hex, or any CSS colour typed or pasted --
    // rgb(), hsl(), oklch(), a name. A colour it reads is the field's at once,
    // as hex, while the text stays as typed; it is committed on Enter, on
    // «Применить» or when the field is left. A colour the field cannot read
    // says so under the row and changes nothing.
    codeOn(event, commit) {
        return this._takeCode(event.currentTarget.value, commit);
    }

    _takeCode(text, commit) {
        const parsed = parseColour(text, "hex", (css) => this._cssColour(css));
        this._codeDraft = text;
        this._typing = !commit || !parsed;
        if (!parsed) {
            this._codeError = String(text ?? "").trim() ? this.sfWord("not-a-colour") : "";
            this.requestComponentUpdate("code");
            return false;
        }
        const [h, s, v] = rgbToHsv(parsed.rgb);
        this._hsv = [s > 0 ? h : this._hsv[0], s, v];
        if (this.takesAlpha && statesAlpha(text)) this._alphaValue = parsed.a;
        this._moved();
        if (commit) this._commitOwn();
        return true;
    }

    /**
     * «Применить» (C209 (2)): the code in the field is applied and the window
     * closes, the focus back on the field. A colour moved by the pointer is
     * already the value, so the press only closes. A code the field cannot
     * read keeps the window open and says so. Returns whether it closed.
     */
    applyCode() {
        if (!this._open) return true;
        const field = this.querySelector(".sf-color-code");
        if (field && this._typing && !this._takeCode(field.value, true)) {
            field.focus({preventScroll: true});
            return false;
        }
        if (this._pendingCommit) this._commitOwn();
        this._typing = false;
        return this.closePicker({reason: "apply", restoreFocus: true});
    }

    // What the copy action copies (C209 (4)): the colour's code as the field
    // shows it, upper case, with its alpha pair while the colour is
    // translucent.
    get copyText() {
        return this.ownColour.toUpperCase();
    }

    alphaOn(event, commit) {
        const field = event.currentTarget;
        const number = parseInt(field.value, 10);
        if (!Number.isFinite(number)) {
            if (commit) field.value = String(Math.round((this._alphaValue ?? 1) * 100));
            return;
        }
        this._alphaValue = clamp(number, 0, 100) / 100;
        this._moved();
        if (commit) {
            field.value = String(Math.round(this._alphaValue * 100));
            this._commitOwn();
        }
    }

    alphaKeyOn(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            this.alphaOn(event, true);
            return;
        }
        const direction = {ArrowUp: 1, ArrowDown: -1}[event.key];
        if (!direction) return;
        event.preventDefault();
        const next = clamp(Math.round((this._alphaValue ?? 1) * 100) + direction * (event.shiftKey ? 10 : 1), 0, 100);
        this._alphaValue = next / 100;
        event.currentTarget.value = String(next);
        this._moved();
        clearTimeout(this._keyTimer);
        this._keyTimer = setTimeout(() => this._commitOwn(), KEY_COMMIT);
    }

    // While a person types, the field keeps what they typed: redrawn from the
    // colour on every key, «#1f» became «#1F0000» under the caret.
    get codeText() {
        if (this._typing) return this._codeDraft ?? "";
        return formatColour(this._hsv || [0, 0, 0], "hex");
    }

    get hasEyeDropper() {
        return typeof globalThis.EyeDropper === "function";
    }

    async eyedrop() {
        if (!this.hasEyeDropper) return;
        try {
            const result = await new globalThis.EyeDropper().open();
            const parsed = parseHex(result.sRGBHex) || this._cssColour(result.sRGBHex);
            if (!parsed) return;
            const [h, s, v] = rgbToHsv(parsed.rgb);
            this._hsv = [s > 0 ? h : this._hsv[0], s, v];
            this._moved();
            this._commitOwn();
        } catch {
            // The person cancelled the eyedropper.
        }
    }

    // ------------------------------------------------------------ palette keys

    // A radio group with one tab stop: arrows move and choose, Home and End go
    // to the ends, the grid's columns are its rows' length.
    optionKey(event) {
        const group = event.currentTarget;
        const items = [...group.querySelectorAll(".sf-color-option")];
        const at = items.indexOf(this.ownerDocument.activeElement);
        if (at < 0) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            items[at].click();
            return;
        }
        const columns = getComputedStyle(group).gridTemplateColumns.split(" ").filter(Boolean).length || items.length;
        const step = {
            ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -at, End: items.length - 1 - at,
        }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        const next = items[clamp(at + step, 0, items.length - 1)];
        next.focus();
        if (next.dataset.value) this.pick(next.dataset.value, {close: false, own: next.dataset.own === "true"});
    }

    // The check inside a chosen swatch: black or white, whichever reads.
    inkFor(value) {
        const parsed = parseHex(value) || (isPaletteName(value) ? parseHex(this._paletteHex(value)) : null);
        if (!parsed) return "";
        return darkInk(parsed.rgb) ? "var(--sf-black)" : "var(--sf-white)";
    }

    // The recent own colours of the window's palette view: the current own
    // colour first and chosen, then the rest, one row of the grid (R153, R168).
    get recentRow() {
        if (!this.offersCustom) return [];
        const own = this.value && !isPaletteName(this.value)
            && !this.swatchList.some((swatch) => swatch.value === this.value) ? [this.value] : [];
        const list = recentColours({alpha: this.takesAlpha}).filter((hex) => hex !== this.value);
        return [...own, ...list].slice(0, RECENT_SHOW);
    }

    templateContext() {
        const open = Boolean(this._open);
        return this.createTemplateContext({
            ...this.getPropsContext(),
            // C153 (3): the page's error, or the one the field shows itself (ShownValidity).
            invalid: this.sfShownInvalid(this.invalid),
            errorMessage: this.sfShownMessage(this.invalid, this.errorMessage),
            component: this,
            value: this.value,
            painted: this.effectiveValue,
            paintedName: this.colourName(this.effectiveValue),
            paintedNamed: Boolean(this.effectiveValue) && this.colourName(this.effectiveValue) !== this.effectiveValue,
            isSet: this.isSet,
            inheritedValue: this.inheritedValue,
            inheritedText: this.inheritedText,
            hasInheritedValue: this.hasInheritedValue,
            chooseLabel: this.chooseLabel,
            clearLabel: this.isBrand ? this.brandResetLabel : this.clearLabel,
            swatchList: this.swatchList,
            clearable: this.clearable,
            disabled: this.disabled,
            readonly: Boolean(this.readonly),
            size: this.size,
            appearance: this.appearance,
            name: this.name,
            // The host is the form control where the browser has
            // ElementInternals; the hidden input is drawn only without them.
            hiddenName: this.sfInternals ? "" : this.name,
            label: this.label,
            // aria-label stays a host attribute read here, never a setting (§3.1).
            ariaLabel: this.getAttribute("aria-label") || "",
            variant: this.variant,
            themeLabel: this.themeLabel,
            themeResetLabel: this.themeResetLabel,
            themeColor: this.themeColor,
            open,
            view: this._view || "palette",
            offersPalette: this.offersPalette,
            offersCustom: this.offersCustom,
            // The sixteen hues of the static palette (C17). Named hues, not
            // palette: the setting palette (a boolean) keeps its own name in the
            // context's readers (GB20 triage, manifest defaults).
            hues: PALETTE,
            alpha: this.takesAlpha,
            brand: this.isBrand,
            checks: this.isBrand ? this.checkLines() : [],
            checksLabel: this.sfWord("checks"),
            brandLabel: this.sfWord("brand"),
            recentRow: open ? this.recentRow : [],
            hsv: this._hsv || [0, 0, 0],
            alphaValue: this._alphaValue ?? 1,
            ownColour: open ? this.ownColour : "",
            codeText: open ? this.codeText : "",
            typing: Boolean(this._typing),
            copyText: open ? this.copyText : "",
            copyShown: COPY_SHOWN,
            codeError: this._codeError || "",
            hasEyeDropper: this.hasEyeDropper,
            word: (key, vars) => this.sfWord(key, vars ? {vars} : undefined),
        });
    }

    template() {
        return renderColorTemplate(this.templateContext());
    }
}

// rgb(r g b / a) or rgba(r, g, b, a), as a computed style gives it.
function cssRgb(text) {
    const match = /rgba?\(([^)]+)\)/u.exec(String(text));
    if (!match) return null;
    const parts = match[1].split(/[\s,/]+/u).filter(Boolean).map((part) => parseFloat(part));
    if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) return null;
    return {rgb: parts.slice(0, 3), a: Number.isFinite(parts[3]) ? parts[3] : 1};
}

// Writes variables on an element's inline style and returns what takes them
// off again, back to the values it had.
function setVariables(target, variables) {
    const before = Object.fromEntries(Object.keys(variables).map((name) => [name, target.style.getPropertyValue(name)]));
    for (const [name, value] of Object.entries(variables)) target.style.setProperty(name, value);
    return () => {
        for (const [name, value] of Object.entries(before)) {
            if (value) target.style.setProperty(name, value);
            else target.style.removeProperty(name);
        }
    };
}

SfColor.define("sf-input-color");

export {SfColor};
