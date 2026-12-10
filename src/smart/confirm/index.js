// A question put to a person in place, before something happens: a delete
// asked in its row, a member removed from a conversation, a view reset to the
// host's. What will happen, two answers, a pending state while the answer is
// applied, the outcome, and an optional time the question runs out.
//
// The block confirm of SIMAI Framework (owner decision 2026-11-03, component
// sets, point 13; duplication audit 2026-11-03 A-5): the chat and view
// components asked this five times by hand, each with its own buttons, busy
// state and focus. sf-confirm is the block's main member; sf-confirm-change is
// the same surface over values as they were and as they will be. Both take
// their behaviour from ../helpers/confirm-surface.js: the element never
// applies anything, a press moves it to pending and reports the answer, the
// host sets the outcome. An assembly's `ask` opens it and waits (§19.4).
//
// From its component.json (standard simai.smart-component 1.3.8 §3, §4, §8,
// §11): the settings are attributes and properties made by
// core/js/element-manifest.js, its words are lang/<locale>.json, the actions
// answer outcomes, and the answer is the vocabulary's `answer {id, accepted}`.
// It renders into its own light DOM, like every Smart component.
import SfBaseElement from "../../core/js/smart-base";
import {elementFromManifest, refused} from "../../core/js/element-manifest";
import {confirmSurface} from "../helpers/confirm-surface.js";
import {noteDeprecated} from "../../core/js/deprecations";
import {matchesBreakpoint} from "../../core/js/breakpoints.js";
import {renderConfirmTemplate} from "./js/templates/default.js";
import manifest from "./component.json";
import {files as languageFiles} from "./lang/index.mjs";
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

const ConfirmElement = elementFromManifest(manifest, {
    base: SfBaseElement,
    lang: languageFiles,
    source: "ru",
});

const APPEARANCES = ["inline", "card", "window"];
// Below sm, or in a place their row does not fit, the two answers share the
// row in halves (default.css); a label that does not fit its half stacks
// them. The step is core/js/breakpoints.js.

const ConfirmSurface = confirmSurface(ConfirmElement, {
    kind: "sf-confirm",
    block: "sf-confirm",
    answerId: "confirmId",
});


// The label «Чтобы подтвердить, введите DELETE»: the text before and after
// {name} in the word, the name drawn between them. A word without {name} (a
// product's word from before 1.4.0) is followed by the name, as it was.
export function requireParts(word) {
    const text = String(word ?? "");
    const at = text.indexOf("{name}");
    if (at < 0) return {before: `${text.trim()} `, after: ""};
    return {before: text.slice(0, at), after: text.slice(at + "{name}".length)};
}

// The layout keeps lengths in sixty-fourths of a pixel: two widths closer
// than one of them are the same width.
const WIDTH_GRAIN = 1 / 64;

// The width an element is laid out at, with its fraction; a transform on
// the place (a window that opens scaled) does not change it.
function usedInlineSize(element, view) {
    if (!element || !view) return 0;
    return Number.parseFloat(view.getComputedStyle(element).inlineSize) || 0;
}

// What the room the answers need depends on: their words, and the size and
// gap the density and the ladder give them.
function answersMeasure(actions, view) {
    const buttons = [...actions.querySelectorAll("button")];
    const style = view.getComputedStyle(actions);
    const first = buttons[0] ? view.getComputedStyle(buttons[0]) : null;
    return [style.columnGap, first?.fontSize, first?.paddingInlineStart, ...buttons.map((button) => button.textContent.trim())].join("\n");
}

// The width of an element's border box and of its content box, laid out,
// with their fractions (a transform does not change them).
function inlineBoxes(element, view) {
    const style = view.getComputedStyle(element);
    const sides = ["paddingInlineStart", "paddingInlineEnd", "borderInlineStartWidth", "borderInlineEndWidth"]
        .reduce((sum, side) => sum + (Number.parseFloat(style[side]) || 0), 0);
    const size = usedInlineSize(element, view);
    return style.boxSizing === "border-box" ? {border: size, content: size - sides} : {border: size + sides, content: size};
}

function answersForm(actions) {
    return `${actions.hasAttribute("data-narrow")}${actions.hasAttribute("data-stacked")}`;
}

class SfConfirm extends ConfirmSurface {
    static get props() {
        return {
            ...super.props,
            templateName: {attribute: "template", default: "default"},
        };
    }

    constructor() {
        super();
        this._onKeydown = (event) => this.onKeydown(event);
        this._onInput = (event) => this.onInput(event);
        this._requireShown = false;
    }

    get appearance() {
        const value = this.getProp("appearance");
        return APPEARANCES.includes(value) ? value : "inline";
    }

    // The name the person types before the acceptance works (window form,
    // decision C39, R069): empty is none.
    get requiredName() {
        return this.appearance === "window" ? String(this.getProp("require") || "").trim() : "";
    }

    get requireField() {
        return this.querySelector(".sf-confirm__field");
    }

    get requireMet() {
        const name = this.requiredName;
        if (!name) return true;
        const input = this.requireField?.querySelector("input");
        return (input?.value ?? "").trim() === name;
    }

    // What the acceptance does (decision C13): status="danger" for a delete or
    // anything that cannot be undone. destructive is its former name: read as
    // danger and noted once, until 2027-01-01 (change journal
    // setting-confirm-destructive-to-status-danger).
    get danger() {
        if (this.getAttribute("status") === "danger") return true;
        if (!this.getProp("destructive")) return false;
        if (!this._destructiveNoted) {
            this._destructiveNoted = true;
            noteDeprecated({component: "sf-confirm", tag: "sf-confirm", kind: "setting", attribute: "destructive",
                from: "destructive", to: "status=\"danger\"", since: "2026-11-09", remove_after: "2027-01-01"});
        }
        return true;
    }

    templateContext() {
        const question = this.getProp("question") || "";
        return {
            ...this.confirmContext(),
            question,
            questionLabel: this.sfWord("question-label"),
            appearance: this.appearance,
            danger: this.danger,
            consequence: this.appearance === "window" ? this.getProp("consequence") || "" : "",
            hasOptions: this.appearance === "window" && this.hasSlotContent("options"),
            optionsContent: this.appearance === "window" && this.hasSlotContent("options") ? this.getSlotContent("options") : null,
            require: this.requiredName,
            // One phrase with the name in it ({name}): the label draws the name
            // as code where the phrase says it (C177 follow-up), the field's
            // name is the same phrase as text.
            requireText: this.sfWord("require-text", {vars: {name: this.requiredName}}),
            requireParts: requireParts(this.sfWord("require-text")),
            requireError: this.sfWord("require-error", {vars: {name: this.requiredName}}),
            requireInvalid: this._requireShown,
        };
    }

    template() {
        return renderConfirmTemplate(this.templateContext());
    }

    // The acceptance waits for the name (R064): an early press -- the button,
    // Enter in the field, or the action called -- puts the focus in the field
    // and says under it what to type; the button stays filled and pressable.
    answer(params = {}) {
        if (params?.accepted === true && this.shownState === "open" && !this.getProp("disabled") && !this.requireMet) {
            this.explainRequire();
            return refused("required");
        }
        return super.answer(params);
    }

    explainRequire() {
        this._requireShown = true;
        this.requestComponentUpdate("require");
        this.whenRendered(() => this.requireField?.querySelector("input")?.focus({preventScroll: true}), {next: true});
    }

    // Typing the name takes the explanation away.
    onInput(event) {
        if (!this._requireShown || !this.requireField?.contains(event.target)) return;
        if (!this.requireMet) return;
        this._requireShown = false;
        this.requestComponentUpdate("require");
    }

    // Put again, the question starts afresh: no name typed, nothing said.
    open(...args) {
        this.clearRequire();
        return super.open(...args);
    }

    // The name typed so far and the explanation go: a window opened or
    // closed without an answer must not keep a typed name, or the next
    // opening would delete on one press (R069; C39 acceptance D1).
    clearRequire() {
        if (!this.requiredName) return;
        const shown = this._requireShown;
        this._requireShown = false;
        const field = this.requireField;
        if (field && "value" in field) field.value = "";
        const input = field?.querySelector("input");
        if (input) input.value = "";
        if (shown) this.requestComponentUpdate("require");
    }

    afterRender(changed) {
        super.afterRender?.(changed);
        this.watchAnswers();
    }

    // The answers in a narrow place, in every form (C166, R245): two equal
    // halves while each label fits its half, one under the other when one
    // does not. Narrow is the screen below sm (the sheet's media query) or,
    // on any screen, a place the answers' row does not fit (data-narrow,
    // sf-confirm 1.6.1): the row is measured against the room it stands in,
    // so a question in a small window on a wide screen takes the form it has
    // on a phone, and a row that fits stays the row it was.
    watchAnswers() {
        const actions = this.querySelector(".sf-confirm__actions");
        if (actions !== this._watchedActions) {
            this._answersObserver?.disconnect();
            this._watchedActions = actions;
            this._answersNeed = null;
            this._answersMeasure = null;
            if (!actions || typeof ResizeObserver !== "function") return;
            const observer = new ResizeObserver(() => {
                const form = answersForm(actions);
                this.fitAnswers();
                if (answersForm(actions) === form) return;
                // The new form resizes what is watched inside its own
                // notice, which the browser reports to the page as an error
                // (a resize loop). The watch is put again on the next frame
                // instead: it starts with the sizes as they are then.
                observer.disconnect();
                this.ownerDocument.defaultView.requestAnimationFrame(() => {
                    if (this._answersObserver === observer && this._watchedActions === actions) this.observeAnswers();
                });
            });
            this._answersObserver = observer;
            this.observeAnswers();
            // The first measure is taken as soon as the answers are drawn,
            // ahead of the watch's first notice, so the form is chosen before
            // anything else on the page is told of a size.
            const view = this.ownerDocument.defaultView;
            const buttons = [...actions.querySelectorAll("sf-button")];
            view.customElements.whenDefined("sf-button")
                .then(() => Promise.all(buttons.map((button) => button.whenRendered?.())))
                .then(() => {
                    if (this._watchedActions === actions && this._answersObserver === observer) this.fitAnswers();
                });
            return;
        }
        this.fitAnswers();
    }

    // The answers and their place. The room is the footer's: a row already
    // at its least width does not change when its place gets narrower still,
    // so the place is watched too.
    observeAnswers() {
        const actions = this._watchedActions;
        if (!actions || !this._answersObserver) return;
        this._answersObserver.observe(actions);
        if (actions.parentElement) this._answersObserver.observe(actions.parentElement);
    }

    fitAnswers() {
        const actions = this._watchedActions;
        if (!actions?.isConnected || actions.hidden) return;
        const view = this.ownerDocument.defaultView;
        // Other words or another density need other room: the measure
        // starts afresh, from the row.
        const drawn = answersMeasure(actions, view);
        if (this._answersMeasure !== drawn) {
            this._answersMeasure = drawn;
            this._answersNeed = null;
            actions.removeAttribute("data-narrow");
            actions.removeAttribute("data-stacked");
        }
        if (matchesBreakpoint("sm", {below: true, view})) {
            // The screen's own narrow form: the sheet draws it.
            actions.removeAttribute("data-narrow");
            this._answersNeed = null;
        } else if (!this.fitsRow(actions, view)) {
            actions.setAttribute("data-narrow", "");
        } else {
            actions.removeAttribute("data-narrow");
            actions.removeAttribute("data-stacked");
            this._answersNeed = null;
            return;
        }
        if (actions.hasAttribute("data-stacked")) return;
        // A label that does not fit its half either overflows or breaks onto
        // a second line: either stands the answers one under the other. One
        // word has nothing to break at and its own box grows with it, so in
        // the form taken by the place it is asked against its button: a word
        // that runs out of the button does not fit the half (below sm the
        // halves are the screen's and stay as they were). A label wider than
        // its button (sf-button 1.24.0) gives up the button's side padding
        // first and then wraps onto a second line: either is a label that
        // does not fit its half at the button's own padding (1.6.2), asked as
        // the label's box against the button's content box, to the same grain.
        const byPlace = actions.hasAttribute("data-narrow");
        const over = [...actions.querySelectorAll("button")].some((button) => {
            const text = button.querySelector(".sf-button-text-container") || button;
            if (text.scrollWidth > text.clientWidth + 1) return true;
            const range = this.ownerDocument.createRange();
            range.selectNodeContents(text);
            const drawn = [...range.getClientRects()].filter((rect) => rect.width > 0);
            if (new Set(drawn.map((rect) => Math.round(rect.top))).size > 1) return true;
            if (!byPlace) return false;
            if (text !== button && inlineBoxes(text, view).border > inlineBoxes(button, view).content + WIDTH_GRAIN) return true;
            const half = button.getBoundingClientRect();
            return drawn.some((rect) => rect.left < half.left - WIDTH_GRAIN || rect.right > half.right + WIDTH_GRAIN);
        });
        if (over) actions.setAttribute("data-stacked", "");
    }

    // Whether the answers' row fits the room it stands in. A row shrinks to
    // its broken labels and no further: wider than its place, it does not
    // fit, and that width is the room it needs -- kept while the narrow form
    // is on, to go back to a row once the place has it again.
    fitsRow(actions, view) {
        const room = usedInlineSize(actions.parentElement, view);
        if (!(room > 0)) return !actions.hasAttribute("data-narrow");
        if (actions.hasAttribute("data-narrow") && this._answersNeed !== null) {
            return room + WIDTH_GRAIN >= this._answersNeed;
        }
        const need = usedInlineSize(actions, view);
        if (need <= room + WIDTH_GRAIN) return true;
        this._answersNeed = need;
        return false;
    }

    onConnected() {
        super.onConnected?.();
        this.addEventListener("keydown", this._onKeydown);
        this.addEventListener("input", this._onInput);
        // The question put in place of what was pressed (a row's delete): the
        // pressed control is gone, so the focus fell to the page. It goes to
        // the safe answer once the answers are drawn (decision C25). A
        // question printed with the page, before the person did anything,
        // takes nothing.
        if (this.shownState === "open" && focusWasLost(this.ownerDocument)) {
            this.whenRendered(() => {
                if (focusWasLost(this.ownerDocument)) this.focusSafeAnswer();
            });
        }
    }

    onDisconnected() {
        this.removeEventListener("keydown", this._onKeydown);
        this.removeEventListener("input", this._onInput);
        this._answersObserver?.disconnect();
        this._answersObserver = null;
        this._watchedActions = null;
        super.onDisconnected?.();
    }

    // Escape takes the question back, as the declining answer does. In a page
    // the key goes no further, so a drawer around the row stays open. In a
    // window (sf-modal) the question is the window's: the decline is reported
    // and the key goes on to the window, which closes -- a host that never sets
    // an outcome no longer leaves the window standing with its answers greyed
    // (recipes gaps acceptance D4, 2026-11-10). A host that refuses the answer
    // (cancels the answer event) keeps both: the question stands.
    onKeydown(event) {
        // Enter in the name's field accepts once the name is typed, and
        // explains when it is not.
        if (event.key === "Enter" && !event.defaultPrevented && this.requireField?.contains(event.target)) {
            event.preventDefault();
            this.confirm();
            return;
        }
        if (event.key !== "Escape" || event.defaultPrevented) return;
        // Escape is the declining answer, which disabled never holds (LF-5).
        if (this.shownState !== "open") return;
        const result = this.cancel();
        if (result?.outcome === "applied" && inWindow(this)) return;
        event.preventDefault();
        event.stopPropagation();
    }
}

// The nearest surface around the question is a window's panel (sf-modal draws
// it in a portal at the end of the body; the Modal class in place), not a
// drawer, a popover or a list inside the window, whose Escape is their own,
// and not an inline window, which takes no Escape.
const SURFACES = "[data-sf-modal-panel], .sf-drawer-panel, sf-drawer, sf-popover, sf-dropdown";
function inWindow(node) {
    const surface = node.parentElement?.closest(SURFACES);
    return Boolean(surface?.matches("[data-sf-modal-panel]") && !surface.closest('[data-sf-modal-display="inline"]'));
}

// The focus is nowhere -- on the page itself -- after the person has acted on
// it: the control they pressed left the page.
function focusWasLost(document) {
    const active = document?.activeElement;
    const nowhere = !active || active === document.body || active === document.documentElement;
    return nowhere && globalThis.navigator?.userActivation?.hasBeenActive === true;
}

SfConfirm.define("sf-confirm");
