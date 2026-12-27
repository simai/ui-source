import SfBaseElement, {
  toAttributeName,
} from "../../core/js/smart-base";
import { elementFromManifest } from "../../core/js/element-manifest";
import { noteDeprecated } from "../../core/js/deprecations";
import { breakpointMedia } from "../../core/js/breakpoints.js";
import { textWidth } from "../../core/js/overflow-row.js";
import { EDGE_MARGIN, scrollerOf, watchEdge } from "../../core/js/reading-position.js";
import { renderPaginationTemplate } from "./js/templates/default";
import { isDestructiveAction } from "./js/actions.js";
import {connectDeclared, followData, followFor} from "../../core/js/data/follow.mjs";
import {paginationData, paginationFollower} from "./data.mjs";
import manifest from "./component.json";
import aliases from "./aliases.json";
import {files as languageFiles} from "./lang/index.mjs";
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).
const en = languageFiles.en;

// sf-pagination from its component.json (standard simai.smart-component 1.3.8
// §3, §4, §8, §11): its settings are attributes and properties made by
// core/js/element-manifest.js, every word it says is lang/<locale>.json (an
// English page used to read «Всего:» under a list that had switched, owner
// 2026-10-10), and its events take the vocabulary's names; the old ones --
// sf-page-change, sf-show-more, … -- follow with their old detail until
// 2026-12-01 (aliases.json).
//
// Its words had camelCase keys before the language files (totalLabel, …); a
// product that registered its own words under them through
// SF.language.register keeps them until 2026-12-01, each old key noted once
// in SF.deprecations (change journal option-pagination-word-keys-camel-to-kebab).
const camelKey = (key) => String(key).replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase());
// Words added after the rename never had a camelCase key, so they have no
// former key either (title-page, 1.4.0; the appearances' words, 1.5.0).
const LATER_WORDS = new Set([
  "title-page", "of-pages", "range", "range-many", "page-size-text", "previous-text", "next-text",
  "cursor-next-text", "show-more-count", "shown",
]);

// The appearances of decision C97 (2026-11-12). An element written without
// appearance draws the compatible footer (range, page size, field, Show more,
// band) until FOOTER_UNTIL: those parts belong to the list that owns them.
const APPEARANCES = ["field", "numbers", "arrows", "cursor", "more"];
const FOOTER_SINCE = "2026-11-12";
const FOOTER_UNTIL = "2027-01-01";
// How the more appearance asks for the next portion (C167 (1)).
const LOADS = ["button", "auto"];

// Is the button within watchEdge's margin of the box that scrolls it (or of
// the window)? Read once, on the scroll that arms the watch.
const EDGE_REACH = parseFloat(EDGE_MARGIN) || 0;
function inReach(node, root) {
  const at = node.getBoundingClientRect();
  const view = node.ownerDocument.defaultView;
  const box = root ? root.getBoundingClientRect() : { top: 0, bottom: view?.innerHeight ?? 0 };
  return at.top <= box.bottom + EDGE_REACH && at.bottom >= box.top - EDGE_REACH;
}
// Places of numbers: seven, five below the sm step of the ladder
// (core/js/breakpoints.js, the sheets' media-breakpoint-down) and wherever
// the pagination's own box has no room for seven (RG-NV 12: a 30rem column
// on a wide screen; the element decides by its own width, as the footer does
// by its container, C181 (2)).

// The page window of numbers (USWDS, GOV.UK; prototype pagination-study.html):
// at most `slots` places, the first and the last page always, a gap where
// pages are left out. Exactly `slots` places once there are more pages than
// that, so the row keeps its width while a person pages.
export function pageWindow(current, count, slots) {
  if (count <= slots) return Array.from({length: Math.max(0, count)}, (_, index) => index + 1);
  const side = slots - 2;
  const inner = side - 2;
  let start = Math.max(2, current - Math.floor((inner - 1) / 2));
  let end = start + inner - 1;
  if (end > count - 1) {
    end = count - 1;
    start = end - inner + 1;
  }
  if (start <= 3) {
    start = 2;
    end = side;
  } else if (end >= count - 2) {
    end = count - 1;
    start = count - side + 1;
  }
  const places = [1];
  if (start > 2) places.push("gap");
  for (let page = start; page <= end; page += 1) places.push(page);
  if (end < count - 1) places.push("gap");
  places.push(count);
  return places;
}
const PaginationElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: "ru",
  aliases,
  formerWords: {
    since: "2026-10-27",
    remove_after: "2026-12-01",
    words: Object.fromEntries(Object.keys(en.runtime).filter((key) => !LATER_WORDS.has(key)).map((key) => [key, camelKey(key)])),
  },
});

// A word's key in the language files: pagesLabel → pages-label.
const wordKey = (key) => String(key).replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

// An old event's detail (§16.20 split rows): the camelCase fields it had.
const camelDetail = (detail) => Object.fromEntries(
  Object.entries(detail).map(([key, value]) => [key.replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase()), value]),
);

function parsePageSizes(value, fallback = [10, 20, 30, 40]) {
  const valid = (size) => Number.isInteger(size) && size > 0;
  if (Array.isArray(value)) {
    const sizes = value.map(Number).filter(valid);

    return sizes.length ? sizes : fallback;
  }

  // An absent attribute used to answer with a single size of zero rather than
  // the default: splitting "" yields one empty segment, Number("") is 0, and 0
  // is finite, so the list was never empty and the fallback was never reached.
  // A page size has to be a positive whole number, which is also what rules out
  // "20.5" and "-1".
  const parsed = String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "")
    .map(Number)
    .filter(valid);

  return parsed.length ? parsed : fallback;
}

function parseActions(value, fallback = []) {
  if (Array.isArray(value)) {
    return value.filter(Boolean);
  }

  const parsed = String(value || "")
    .split("|")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [valueTextPart, flagsPart = ""] = entry.split("::");
      const [rawValue, ...rawText] = valueTextPart.split(":");
      const value = String(rawValue || "").trim();
      const text = rawText.join(":").trim() || value;
      const flags = flagsPart
        .split(",")
        .map((flag) => flag.trim().toLowerCase())
        .filter(Boolean);

      return {
        value,
        text,
        disabled: flags.includes("disabled"),
        selected: flags.includes("selected"),
        danger: flags.includes("danger"),
      };
    })
    .filter((item) => item.value || item.text)
    .map((item, index) => ({
      ...item,
      value: item.value || `action-${index + 1}`,
    }));

  return parsed.length ? parsed : fallback;
}

// The boolean settings that are on by default (component.json).
const DEFAULT_ON = new Set(
  Object.entries(manifest.settings)
    .filter(([, spec]) => spec.type === "boolean" && spec.default === true)
    .map(([name]) => name),
);


// «[3] из 12»: the field stands where the word says {page} («{page} из
// {count}»), so a language may put the count first. The text around the
// field, trimmed: {before, after}. A word without {page} (a product's word
// from before 1.7.x) is all after the field, as it was.
export function ofPagesParts(word) {
  const text = String(word ?? "");
  const at = text.indexOf("{page}");
  if (at < 0) return {before: "", after: text.trim()};
  return {before: text.slice(0, at).trim(), after: text.slice(at + "{page}".length).trim()};
}

// The attributes a page of records writes (an sf.data source among them):
// one changing ends a failure of the first read.
const PAGE_ATTRIBUTES = new Set(["total", "has-next", "count-known", "current", "page-size"]);

class SfPagination extends PaginationElement {
  static get props() {
    return {
      ...super.props,
      templateName: { attribute: "template", default: "default" },
      // The step of the size ladder its controls and labels take: 1, or the
      // dense 1/2 of an admin, where a page row stands beside 32px controls.
      size: { default: "1", values: ["1/2", "1"] },
      top: { type: Boolean, default: true },
      middle: { type: Boolean, default: true },
      bottom: { type: Boolean, default: true },
      topClass: { default: "" },
      mainClass: { default: "" },
      bottomClass: { default: "" },
      ariaLabel: {
        attribute: "aria-label",
        default: "",
      },
      pagesLabel: { attribute: "pages-label", default: "" },
      pageLabel: { attribute: "page-label", default: "" },
      previousLabel: {
        attribute: "previous-label",
        default: "",
      },
      nextLabel: {
        attribute: "next-label",
        default: "",
      },
      lastLabel: { attribute: "last-label", default: "" },
      firstLabel: { attribute: "first-label", default: "" },
      pageFieldLabel: { attribute: "page-field-label", default: "" },
      totalLabel: { attribute: "total-label", default: "" },
      selectedLabel: { attribute: "selected-label", default: "" },
      selectedCount: {
        attribute: "selected-count",
        type: Number,
        default: 0,
      },
      showMoreText: { attribute: "show-more-text", default: "" },
      countKnown: { attribute: "count-known", type: Boolean, default: true },
      totalExact: { attribute: "total-exact", type: Boolean, default: true },
      canCount: { attribute: "can-count", type: Boolean, default: false },
      counting: { type: Boolean, default: false },
      hasNextPage: { attribute: "has-next", type: Boolean, default: false },
      showCountLabel: {
        attribute: "show-count-label",
        default: "",
      },
      countingLabel: { attribute: "counting-label", default: "" },
      showMoreBusy: { attribute: "show-more-busy", type: Boolean, default: false },
      shownLabel: { attribute: "shown-label", default: "" },
      load: { default: "button", values: LOADS },
      current: { type: Number, default: 1 },
      total: { type: Number, default: 10 },
      pageSize: { attribute: "page-size", type: Number, default: 10 },
      pageSizes: {
        attribute: "page-sizes",
        default: [10, 20, 30, 40],
        parser(value, defaultValue) {
          return parsePageSizes(value, defaultValue);
        },
      },
      showPageSize: {
        attribute: "show-page-size",
        type: Boolean,
        default: true,
      },
      pageSizeLabel: {
        attribute: "page-size-label",
        default: "",
      },
      showActions: { attribute: "show-actions", type: Boolean, default: true },
      actions: {
        default: [],
        parser(value, defaultValue) {
          return parseActions(value, defaultValue);
        },
      },
      action: { default: "" },
      actionApplyText: { attribute: "action-apply-text", default: "" },
      showActionForAll: {
        attribute: "show-action-for-all",
        type: Boolean,
        default: false,
      },
      actionForAll: {
        attribute: "action-for-all",
        type: Boolean,
        default: false,
      },
      actionForAllLabel: {
        attribute: "action-for-all-label",
        default: "",
      },
      actionChooseLabel: {
        attribute: "action-choose-label",
        default: "",
      },
      actionsRegionLabel: {
        attribute: "actions-region-label",
        default: "",
      },
      clearSelectionLabel: {
        attribute: "clear-selection-label",
        default: "",
      },
      actionsLabel: {
        attribute: "actions-label",
        default: "",
      },
      appearance: { default: "field", values: APPEARANCES },
      href: { default: "" },
      pageParam: { attribute: "page-param", default: "" },
      pageInTitle: { attribute: "page-in-title", type: Boolean, default: false },
    };
  }

  // Show more of the compatible footer (until 2027-01-01) only where an
  // author wrote top: «Показать ещё» is an appearance of its own (C97 (1),
  // C167 (1)), and a footer written without appearance drew it above its
  // page row by default -- at 390 a list showed «Показать ещё» and «из 3»
  // at once (Larena LF-11). Written, top keeps it, noted in SF.deprecations.
  get top() {
    return this.hasAttribute("top") && this.getBooleanAttr("top", true);
  }

  get middle() {
    return this.getBooleanAttr("middle", true);
  }

  get bottom() {
    return this.getBooleanAttr("bottom", true);
  }

  get topClass() {
    return this.getAttribute("top-class") || "";
  }

  get mainClass() {
    return this.getAttribute("main-class") || "";
  }

  get bottomClass() {
    return this.getAttribute("bottom-class") || "";
  }

  get showMoreText() {
    return this.getAttribute("show-more-text") || this.sfWord("show-more-text");
  }

  get ariaLabel() {
    return this.getAttribute("aria-label") || this.sfWord("aria-label");
  }

  get pagesLabel() {
    return this.getAttribute("pages-label") || this.sfWord("pages-label");
  }

  // The appearance (C97): field, numbers, arrows, cursor or more.
  get appearance() {
    const value = this.getAttribute("appearance");
    return APPEARANCES.includes(value) ? value : "field";
  }

  // No appearance written: the compatible footer of 1.4 and before, in the
  // look of C97 (range, «По 20 ▾», field «из 12»), until 2027-01-01.
  get footer() {
    return !this.hasAttribute("appearance");
  }

  get pageLabel() {
    return this.getAttribute("page-label") || this.sfWord("page-label");
  }

  get previousLabel() {
    return this.getAttribute("previous-label") || this.sfWord("previous-label");
  }

  get nextLabel() {
    return this.getAttribute("next-label") || this.sfWord("next-label");
  }

  get firstLabel() {
    return this.getAttribute("first-label") || this.sfWord("first-label");
  }

  get pageFieldLabel() {
    return this.getAttribute("page-field-label") || this.sfWord("page-field-label");
  }

  get lastLabel() {
    return this.getAttribute("last-label") || this.sfWord("last-label");
  }

  get totalLabel() {
    return this.getAttribute("total-label") || this.sfWord("total-label");
  }

  get selectedLabel() {
    return this.getAttribute("selected-label") || this.sfWord("selected-label");
  }

  // How many rows are marked. It is capped by the total only when there is a
  // total: with the count unknown the cap was zero, so a marked row read as
  // none and the panel of bulk controls never appeared at all.
  get selectedCount() {
    const parsed = Math.trunc(this.getNumberAttr("selected-count", 0));
    if (!Number.isFinite(parsed)) {
      return 0;
    }
    const atLeastNone = Math.max(parsed, 0);

    return this.countKnown && this.totalExact ? Math.min(atLeastNone, this.total) : atLeastNone;
  }

  get total() {
    const parsed = Math.trunc(this.getNumberAttr("total", 10));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10;
  }

  // The first page on its way (1.11.0): the pagination draws no pages -- a
  // guess from its defaults («1 2» of total 10) would be pages that are not
  // there -- and its nav says aria-busy. Setting it either way ends a failure
  // (load-failed): the host is reading again, or has answered.
  get loading() {
    return this.getBooleanAttr("loading", false);
  }

  set loading(value) {
    this._failure = null;
    const on = Boolean(value);
    if (on !== this.hasAttribute("loading")) this.toggleAttribute("loading", on);
    this.requestComponentUpdate?.("loading");
  }

  /**
   * The first read failed and nothing is shown (1.11.0): the pagination draws
   * no pages, not busy. When following another component, that component
   * shows the failure and its retry action. kind error | no-access | refused, as sf-list takes it. A
   * page the host writes (total, has-next, count-known, current or
   * page-size changing), or the setting loading, takes it away.
   */
  loadFailed(first = {}, second = undefined) {
    const params = typeof first === "string" ? {kind: first, text: second} : (first ?? {});
    const kind = ["error", "no-access", "refused"].includes(params.kind) ? params.kind : "error";
    const said = typeof params.text === "string" && params.text.trim() ? params.text.trim() : "";
    if (this.hasAttribute("loading")) this.toggleAttribute("loading", false);
    this._failure = {kind, text: said};
    this.requestComponentUpdate?.("failure");
    return {outcome: "applied"};
  }

  onStateAction(event) {
    event.stopPropagation();
    if (event.detail?.id !== "retry" || this._failure?.kind !== "error") return;
    if (this.sfEmit("retry", {})) this.loading = true;
  }

  // Whether the pagination knows no page yet: its first page on its way, or
  // its first read failed.
  get pending() {
    return this.loading || Boolean(this._failure);
  }

  // Whether the number of records is known at all. A host that does not count
  // every answer says so, and then the view shows a link in place of the number
  // and asks what is behind it only when someone wants it.
  get countKnown() {
    return this.getBooleanAttr("count-known", true);
  }

  // Whether the total is the number itself or an estimate (vocabulary 1.1.5
  // total-exact; standard 1.3.8 gate 29). sf-view says false from the
  // port's `total_exact`: the row then reads «~N», and neither the last page
  // nor the page count is offered as a fact; the count link asks for the
  // number when the host can count.
  get totalExact() {
    return this.getBooleanAttr("total-exact", true);
  }

  // The number is known and exact: the only case in which the view derives a
  // last page and a page count from it.
  get exactCount() {
    return this.countKnown && this.totalExact;
  }

  // The total as it is shown: «~450» for an estimate.
  get shownTotal() {
    return this.totalExact ? String(this.total) : `~${this.total}`;
  }

  // Whether the host can count when asked. Without it the view offers nothing:
  // a link that answers "unavailable" is worse than no link.
  get canCount() {
    return this.getBooleanAttr("can-count", false);
  }

  get counting() {
    return this.getBooleanAttr("counting", false);
  }

  // Said by the host when it sends no total. It is the only thing that moves
  // forward and Show more then, so the view never derives a page count it was
  // not given.
  get hasNextPage() {
    return this.getBooleanAttr("has-next", false);
  }

  // With an estimate the estimated page count says there is more, and so does
  // has_next: the estimate may be short of the truth.
  get hasNext() {
    if (this.exactCount) return this.current < this.pageCount;
    if (this.countKnown) return this.current < this.pageCount || this.hasNextPage;
    return this.hasNextPage;
  }

  get showCountLabel() {
    return this.getAttribute("show-count-label") || this.sfWord("show-count-label");
  }

  // The next portion is on its way. It is answered inside the button that asked
  // for it, not by a loader over the whole table: the rows on screen are not
  // going anywhere.
  get showMoreBusy() {
    return this.getBooleanAttr("show-more-busy", false);
  }

  // button (default) or auto: auto also asks when a person's scroll brings
  // the more button within reach (C167 (1)).
  get load() {
    const value = this.getAttribute("load");
    return LOADS.includes(value) ? value : "button";
  }

  // The line under the more button, {shown} and {total} filled in: an
  // author's shown-label, else the language word.
  get shownText() {
    if (!this.countKnown) return "";
    const vars = { shown: this.shown, total: this.shownTotal };
    const own = this.getAttribute("shown-label");
    return own
      ? own.replace(/\{(shown|total)\}/gu, (_, name) => String(vars[name]))
      : this.sfWord("shown", { vars });
  }

  get countingLabel() {
    return this.getAttribute("counting-label") || this.sfWord("counting-label");
  }

  get pageSize() {
    const parsed = Math.trunc(this.getNumberAttr("page-size", 10));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
  }

  set pageSize(value) {
    this.setAttribute("page-size", String(Math.trunc(Number(value)) || 10));
  }

  get pageCount() {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  get pageSizes() {
    return parsePageSizes(this.getAttribute("page-sizes"), [10, 20, 30, 40]);
  }

  get showPageSize() {
    return this.getBooleanAttr("show-page-size", true);
  }

  get pageSizeLabel() {
    return this.getAttribute("page-size-label") || this.sfWord("page-size-label");
  }

  get showActions() {
    return this.getBooleanAttr("show-actions", true);
  }

  get actions() {
    return parseActions(this.getAttribute("actions"), []);
  }

  // No action until one is chosen. This used to fall through to the first
  // enabled action in the list, which made Apply pressable the moment a row was
  // marked — and the first action in a host's list is as likely to be "delete
  // for ever" as anything else. A host that does want a starting action says so
  // with the attribute or by marking one selected.
  get action() {
    const attrValue = this.getAttribute("action") || "";
    if (attrValue) {
      return attrValue;
    }

    return this.actions.find((item) => item.selected && !item.disabled)?.value || "";
  }

  get actionApplyText() {
    return this.getAttribute("action-apply-text") || this.sfWord("action-apply-text");
  }

  get showActionForAll() {
    return this.getBooleanAttr("show-action-for-all", false);
  }

  get actionForAll() {
    return this.getBooleanAttr("action-for-all", false);
  }

  get actionForAllLabel() {
    return this.getAttribute("action-for-all-label") || this.sfWord("action-for-all-label");
  }

  get actionsLabel() {
    return this.getAttribute("actions-label") || this.sfWord("actions-label");
  }

  // The labels are read through getters, like every other word this component
  // shows: the template context is built from `this.<name>`, so a declared prop
  // without a getter reaches the template as undefined. The first attempt at
  // the panel left the list's placeholder empty for exactly that reason.
  get actionChooseLabel() {
    return this.getAttribute("action-choose-label") || this.sfWord("action-choose-label");
  }

  get actionsRegionLabel() {
    return this.getAttribute("actions-region-label") || this.sfWord("actions-region-label");
  }

  get clearSelectionLabel() {
    return this.getAttribute("clear-selection-label") || this.sfWord("clear-selection-label");
  }

  // The address of a page, as a template: «?page={page}» or
  // «/news/page/{page}/», with {page-size} for the page size (PG-10). Set,
  // the arrows are links with rel prev/next and a page typed in the field is
  // opened by its address; empty, they are buttons, as before 1.4.0.
  get href() {
    return (this.getAttribute("href") || "").trim();
  }

  // The name of the address's query parameter that holds the page («page»):
  // the page is read from it when the element is placed and on Back and
  // Forward, and written to it (a new history entry) when a person moves.
  // Page 1 is the address without it. Empty: the address is not touched.
  get pageParam() {
    return (this.getAttribute("page-param") || "").trim();
  }

  // Whether the page number joins the document title («Новости — Страница
  // 3»), as search results and catalogues do; page 1 keeps the title as it
  // was. One pagination of a document says it, not every list on the page.
  get pageInTitle() {
    return this.getBooleanAttr("page-in-title", false);
  }

  // The address of one page from the template, or "" without a template or a
  // page to name (the last page of an estimate).
  pageHref(page) {
    const template = this.href;
    const number = Number.parseInt(String(page ?? ""), 10);
    if (!template || !Number.isFinite(number) || number < 1) return "";

    return template
      .replace(/\{page\}/gu, String(number))
      .replace(/\{page-size\}/gu, String(this.pageSize));
  }

  // A press on an arrow link. A plain press moves here and reports it; a host
  // that takes the move in place (it loads the rows itself) cancels
  // sf-pagination-change, and the link is not followed. A press with a
  // modifier (a new tab, a new window) is the browser's alone.
  // The address is read before the move: the move draws the arrows of the
  // new page at once, and the browser reads a link's href only after the
  // press is handled, so «next» showing page 4 opened page 5 (PG-10). A
  // followed link is therefore opened here, by the address it showed.
  followLink(event, page) {
    if (event?.defaultPrevented) return this;
    if (event && (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return this;
    const address = this.pageHref(page);
    const outcome = this.goToPage(page, { link: true });
    if (outcome.outcome !== "applied") return this;
    event?.preventDefault?.();
    if (!outcome.taken && address) globalThis.location?.assign?.(address);

    return this;
  }

  // The page being read. It is held inside the page count only when there is a
  // count: without one the count is one page, and that clamp pinned every page
  // to the first — the switcher showed a single place on page three, and
  // nothing else could move.
  get current() {
    const parsed = Math.trunc(this.getNumberAttr("current", 1));
    if (!Number.isFinite(parsed)) {
      return 1;
    }
    const atLeastFirst = Math.max(parsed, 1);

    return this.exactCount ? Math.min(atLeastFirst, this.pageCount) : atLeastFirst;
  }

  // The page as a setting (§4.3): written from outside it is not reported (§8).
  set current(value) {
    this.setAttribute("current", String(Math.trunc(Number(value)) || 1));
  }

  // How many pages there are, when that is known at all. Said out loud rather
  // than reported as one page, so a host is not told a count the view does not
  // have.
  // An estimate gives no page count either: a count derived from «~450» would
  // be reported to the host as fact.
  get knownPageCount() {
    return this.exactCount ? this.pageCount : null;
  }

  // A window of at most five numbers around the page being read, the current one
  // in the middle where there is room for it.
  //
  // The scheme before this one showed 1, 2, a gap and the two pages behind the
  // current one, and the gap jumped into the middle of what it hid. The
  // consumer's owner replaced it on 2026-10-04: the ends are reached by the
  // first and last buttons, any page by the number field, and a window around
  // the current page is what a person actually reads. Pages ahead are shown only
  // when they exist — with a count that is arithmetic, and without one only the
  // next page is known to be there, from `has_next`.
  get pageItems() {
    // Without a count there is no empty-set case to answer: the host has said
    // there are records and whether more follow, and the window is built from
    // the page being read, so the row is the same in both modes.
    if (this.exactCount && this.total === 0) {
      return [];
    }

    const window = 5;
    const current = this.current;
    // The last page a number may name: the last one there is when it is known,
    // and otherwise the next one, which `has_next` says exists.
    // With an estimate, as far as the estimate reaches or the next page.
    const furthest = this.exactCount
      ? this.pageCount
      : this.countKnown
        ? Math.max(this.pageCount, current + (this.hasNextPage ? 1 : 0))
        : current + (this.hasNextPage ? 1 : 0);
    const start = Math.max(1, Math.min(current - 2, furthest - window + 1));
    const end = Math.min(furthest, start + window - 1);

    return Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => ({
      type: "page",
      value: start + index,
      selected: start + index === current,
      edge: start + index === 1 || start + index === furthest,
    }));
  }

  // Whether numbers shows five places in place of seven: on a narrow screen
  // (below the sm step, C97 (6)) and wherever its own box has no room for
  // seven (fitPlaces).
  get narrow() {
    return Boolean(this._sfNarrow?.matches) || this._sfCramped === true;
  }

  // Seven places or five by the pagination's own room (RG-NV 12). Seven
  // places that do not fit their box fall to five, and the width seven need
  // is kept; five go back to seven once the box is that wide again. Started
  // at five, the width of seven is the row's own plus two places and their
  // gaps. Read after each drawing and whenever the box changes size.
  fitPlaces() {
    const nav = this.querySelector(":scope > nav.sf-pagination");
    if (nav !== this._sfFitNav) {
      this._sfFitObserver?.disconnect();
      this._sfFitNav = nav;
      if (nav && typeof ResizeObserver === "function") {
        this._sfFitObserver = new ResizeObserver(() => this.fitPlaces());
        this._sfFitObserver.observe(nav);
      }
    }
    if (!nav || this.appearance !== "numbers" || this.footer || this._sfNarrow?.matches) return;
    const list = nav.querySelector(":scope > .sf-pagination-list");
    const room = nav.clientWidth;
    if (!list || !(room > 0)) return;
    this.noteFigures(list);
    const need = list.scrollWidth;
    let cramped = this._sfCramped === true;
    // Seven may take room themselves: a scrollbar that five do not need. Then
    // the room five have is no room for seven, and five stay, the ones that
    // fit for sure, until there is more of it or other figures.
    const places = `${list.getAttribute("style")} ${this._sfFitFrom?.drawn?.font}`;
    if (!cramped && need > room + 0.5) {
      this._sfWideNeed = need;
      if (this._sfSevenFrom) this._sfSevenFailed = { places, room: this._sfSevenFrom };
      this._sfSevenFrom = 0;
      cramped = true;
    } else if (!cramped) {
      this._sfSevenFrom = 0;
    } else {
      if (!(this._sfWideNeed > 0)) {
        const slot = list.querySelector(":scope > .sf-pagination-slot");
        const gap = Number.parseFloat(globalThis.getComputedStyle?.(list)?.columnGap) || 0;
        this._sfWideNeed = need + 2 * ((slot?.getBoundingClientRect().width || 0) + gap);
      }
      const failed = this._sfSevenFailed?.places === places && room <= this._sfSevenFailed.room + 0.5;
      if (room >= this._sfWideNeed - 0.5 && !failed) {
        this._sfSevenFrom = room;
        cramped = false;
      }
    }
    if (cramped === (this._sfCramped === true)) return;
    this._sfCramped = cramped;
    this.refresh("narrow");
  }

  // The width of figures in the face the places draw theirs in (with 0: a
  // place is counted in ch); null where nothing can be measured.
  figuresIn(text, list = this.querySelector(":scope > nav.sf-pagination > .sf-pagination-list")) {
    const page = list?.querySelector(":scope > .sf-pagination-slot > .sf-pagination-page");
    const widthOf = page ? textWidth(page) : null;
    return widthOf ? { font: globalThis.getComputedStyle(page).font, width: widthOf(`0${text}`) } : null;
  }

  // The figures the fit is made with and their width. Another width in the
  // same font is a face that has come and is not told yet: the first note
  // stays, and facesLoaded finds the difference.
  noteFigures(list) {
    const from = this._sfFitFrom;
    const now = from?.drawn ? this.figuresIn(from.text, list) : null;
    if (now && now.font === from.drawn.font && now.width !== from.drawn.width) return;
    const text = [...list.querySelectorAll(":scope > .sf-pagination-slot")].map((slot) => slot.textContent.trim()).join("");
    this._sfFitFrom = { text, drawn: this.figuresIn(text, list) };
  }

  // A face that comes after the fit changes the figures and not the box, so
  // no observer tells: the places are fitted again from seven, and the width
  // seven needed in the old face is forgotten. An icon's face leaves the
  // figures as wide as they were, and the drawn row alone.
  facesLoaded() {
    const from = this._sfFitFrom;
    if (!from) return;
    const now = this.figuresIn(from.text);
    if (now && now.width === from.drawn?.width) return;
    this._sfFitFrom = null;
    this._sfWideNeed = 0;
    this._sfSevenFrom = 0;
    this._sfSevenFailed = null;
    if (this._sfCramped !== true) {
      this.fitPlaces();
      return;
    }
    this._sfCramped = false;
    this.refresh("narrow");
  }

  // The places of numbers: page numbers and gaps, at most seven (five on a
  // narrow screen). Without an exact count the row reaches the page has_next
  // promises and ends in a gap while more follow: there is no last page to
  // name (USWDS «unbounded»).
  get pageSlots() {
    if (this.exactCount && this.total === 0) return [];
    const slots = this.narrow ? 5 : 7;
    const current = this.current;
    const unbounded = !this.exactCount && this.hasNextPage;
    const count = this.exactCount
      ? this.pageCount
      : Math.max(this.countKnown ? this.pageCount : 0, current + (this.hasNextPage ? 1 : 0));
    const places = pageWindow(current, count, unbounded ? slots - 1 : slots);
    if (unbounded) places.push("gap");

    return places.map((place) => (place === "gap"
      ? {type: "gap"}
      : {type: "page", value: place, selected: place === current}));
  }

  // The first and the last row of the range part: «41–60».
  get range() {
    const from = (this.current - 1) * this.pageSize + 1;
    const to = this.exactCount ? Math.min(this.total, this.current * this.pageSize) : this.current * this.pageSize;
    return {from, to};
  }

  // The range part's line (C97 point 2): «41–60 из 240», «41–60 из ~450»,
  // «41–60 из многих». A total-label the author wrote keeps the line of 1.4
  // («Всего: 240») until 2027-01-01.
  get rangeText() {
    if (this.hasAttribute("total-label")) {
      return this.countKnown || this.counting || this.canCount ? `${this.totalLabel} ${this.countKnown ? this.shownTotal : ""}`.trim() : "";
    }
    if (this.exactCount && this.total === 0) return "";
    const {from, to} = this.range;
    return this.countKnown
      ? this.sfWord("range", {vars: {from, to, total: this.shownTotal}})
      : this.sfWord("range-many", {vars: {from, to}});
  }

  // How many rows more shows: every portion up to the current one.
  get shown() {
    return this.exactCount ? Math.min(this.total, this.current * this.pageSize) : this.current * this.pageSize;
  }

  firstPage() {
    return this.goToPage(1);
  }

  // The field takes any page and is held to what exists: a number outside the
  // range is brought back to it rather than refused, because a person typing 99
  // into a view of twelve pages means the end.
  goToTypedPage(value) {
    const parsed = Number.parseInt(String(value ?? "").trim(), 10);
    if (!Number.isFinite(parsed)) {
      return this;
    }
    const furthest = this.exactCount ? this.pageCount : parsed;
    const page = Math.min(Math.max(parsed, 1), Math.max(1, furthest));
    // With an address template the typed page is opened by its address, as
    // the arrows are, unless the host takes the move in place.
    if (this.href) {
      const outcome = this.goToPage(page, { link: true });
      if (outcome.outcome === "applied" && !outcome.taken) {
        globalThis.location?.assign?.(this.pageHref(page));
      }
      return outcome;
    }

    return this.goToPage(page);
  }

  // The field grows with the number being typed. It is done to the element
  // rather than through the state on purpose: a re-render on every keystroke
  // would take the caret with it, which is a defect this component has had.
  fitPageField(input) {
    const field = input?.closest?.(".sf-pagination-page-field");
    if (!field) return this;
    const digits = String(input.value ?? "").replace(/\D/gu, "").length;
    field.style.setProperty("--sf-pagination-page-input--digits", String(Math.max(digits, 1)));

    return this;
  }

  /**
   * One of this pagination's words, in the page's language. An attribute wins
   * over both: a consumer who names a word has named it.
   */
  text(key, attribute) {
    return (attribute && this.getAttribute(attribute)) || this.sfWord(wordKey(key));
  }

  templateContext() {
    const props = this.getPropsContext();

    return this.createTemplateContext({
      ...props,
      component: this,

      rootClass: this.getRootClass(),
      appearance: this.appearance,
      footer: this.footer,
      top: this.top,
      topClass: this.topClass,
      mainClass: this.mainClass,
      bottomClass: this.bottomClass,
      // A label only an author's own pages-label still draws (until
      // 2027-01-01): the row says what it is without it.
      pagesLabelShown: this.hasAttribute("pages-label"),
      fieldDigits: Math.max(String(this.current).length, this.exactCount ? String(this.pageCount).length : 1, 1),
      ofPages: this.countKnown
        ? ofPagesParts(this.sfWord("of-pages", {vars: {count: this.totalExact ? this.pageCount : `~${this.pageCount}`}}))
        : null,
      pageSlots: this.appearance === "numbers" ? this.pageSlots : [],
      slotDigits: String(this.exactCount ? this.pageCount : this.current + 1).length,
      previousText: this.sfWord("previous-text"),
      nextText: this.sfWord("next-text"),
      cursorNextText: this.sfWord("cursor-next-text"),
      placeText: this.sfWord("title-page", {vars: {page: this.current}}),
      showMoreCountText: this.getAttribute("show-more-text")
        || (this.exactCount
          ? this.sfWord("show-more-count", {vars: {count: Math.min(this.pageSize, Math.max(0, this.total - this.shown))}})
          : this.showMoreText),
      shownText: this.shownText,
      shownPercent: this.exactCount && this.total > 0 ? Math.round((this.shown / this.total) * 100) : null,
      rangeText: this.rangeText,
      pageSizeText: this.sfWord("page-size-text", {vars: {size: this.pageSize}}),
      ariaLabel: this.ariaLabel,
      pagesLabel: this.pagesLabel,
      pageLabel: this.pageLabel,
      previousLabel: this.previousLabel,
      nextLabel: this.nextLabel,
      lastLabel: this.lastLabel,
      firstLabel: this.firstLabel,
      pageFieldLabel: this.pageFieldLabel,
      totalLabel: this.totalLabel,
      selectedLabel: this.selectedLabel,
      selectedCount: this.selectedCount,
      showMoreText: this.showMoreText,
      current: this.current,
      total: this.total,
      pageCount: this.knownPageCount,
      hasPrev: this.current > 1,
      hasNext: this.hasNext,
      // Everything fits one page (C97, C167 (1), Larena LF-11): no page to
      // go to either way, so the page navigation is not drawn.
      singlePage: this.current <= 1 && !this.hasNext,
      // No page known yet (1.11.0): the first page on its way, or its read
      // failed. Drawn as a single page is -- the nav hidden -- busy while
      // loading.
      pending: this.pending,
      busy: this.loading,
      ownState: !this.getAttribute("data-sf-for") || this.hasAttribute("data-sf-source"),
      failure: this._failure,
      countKnown: this.countKnown,
      totalExact: this.totalExact,
      shownTotal: this.shownTotal,
      // The last page is a jump to a number: offered when the number is
      // exact, or when the host can count it first (the button asks for the
      // count). A host that cannot count (a cursor list) has no last page
      // (PG-11).
      canJumpToLast: this.exactCount || this.canCount,
      exactCount: this.exactCount,
      href: this.href,
      canCount: this.canCount,
      counting: this.counting,
      showCountLabel: this.showCountLabel,
      countingLabel: this.countingLabel,
      showMoreBusy: this.showMoreBusy,
      pageItems: this.pageItems,
      pageSize: this.pageSize,
      pageSizes: this.pageSizes,
      showPageSize: this.showPageSize,
      pageSizeLabel: this.pageSizeLabel,
      showActions: this.showActions,
      actions: this.actions,
      action: this.action,
      actionApplyText: this.actionApplyText,
      showActionForAll: this.showActionForAll,
      actionForAll: this.actionForAll,
      actionForAllLabel: this.actionForAllLabel,
      actionsLabel: this.actionsLabel,
      actionChooseLabel: this.actionChooseLabel,
      actionsRegionLabel: this.actionsRegionLabel,
      clearSelectionLabel: this.clearSelectionLabel,
      bulkActions: this.bulkActions,
      bulkPageCount: this.bulkPageCount,
      bulkCountText: this.bulkCountText,
    });
  }

  template() {
    return renderPaginationTemplate(this.templateContext());
  }

  getTopSection() {
    return this.querySelector(".sf-pagination-top");
  }

  getMainSection() {
    return this.querySelector(".sf-pagination-main");
  }

  getBottomSection() {
    return this.querySelector(".sf-pagination-bottom");
  }

  // The action go-to-page {page} (§4.4): answers an outcome. A page the person
  // asked for (a number, an arrow, the field) or a host finishing what a
  // person started (the last page once the count arrives) is reported as
  // sf-pagination-change.
  // A second argument is the element's own: {link} for a press on an arrow
  // link or a page typed with an address template (sf-pagination-change is
  // then cancelable, and a cancel means "taken in place, do not follow"),
  // {address} for a page read from the address (not written back to it).
  goToPage(page, { link = false, address = false } = {}) {
    if (this.exactCount && this.total === 0) {
      return { outcome: "refused", reason: "empty" };
    }

    const parsed = Number.parseInt(String(page?.page ?? page ?? ""), 10);
    if (!Number.isFinite(parsed)) {
      return { outcome: "refused", reason: "invalid" };
    }

    const previous = this.current;
    // With no count there is no last page to clamp against. The host answers a
    // page that has run out with no records, which is honest; clamping to a
    // page count derived from nothing would not be.
    const next = this.exactCount
      ? Math.min(Math.max(parsed, 1), this.pageCount)
      : Math.max(parsed, 1);

    if (next === previous) {
      return { outcome: "refused", reason: "current" };
    }

    this.setState({ current: next });

    const followed = this.sfEmit("change", {
      previous,
      current: next,
      total: this.total,
      "page-count": this.knownPageCount,
      "page-size": this.pageSize,
    }, link ? { cancelable: true } : {});
    const taken = link && followed === false;

    // The address follows a move made here; a link that is followed writes
    // its own address, and a page read from the address is already in it.
    if (!address && (!link || taken)) this.writeAddress(next);
    this.applyTitle();

    return taken ? { outcome: "applied", taken: true } : { outcome: "applied" };
  }

  // The page the address names (page-param), or null when it names none.
  addressPage() {
    if (!this.pageParam || !globalThis.location) return null;
    const value = new URLSearchParams(globalThis.location.search).get(this.pageParam);
    if (value === null) return 1;
    const page = Number.parseInt(value, 10);

    return Number.isFinite(page) && page >= 1 ? page : null;
  }

  // The page written to the address as a new history entry, so Back returns
  // to the page before; page 1 is the address without the parameter.
  writeAddress(page) {
    if (!this.pageParam || !globalThis.history?.pushState || !globalThis.location) return;
    const url = new URL(globalThis.location.href);
    if (page > 1) url.searchParams.set(this.pageParam, String(page));
    else url.searchParams.delete(this.pageParam);
    if (url.href === globalThis.location.href) return;
    globalThis.history.pushState(globalThis.history.state, "", url.href);
  }

  // The address moved (placed on it, Back, Forward): the page follows it and
  // is reported like any move, so the host loads it.
  followAddress() {
    const page = this.addressPage();
    if (page !== null && page !== this.current) this.goToPage(page, { address: true });
  }

  // The document title with the page in it (page-in-title). The title the
  // page had is kept and comes back on page 1 and when the element leaves.
  applyTitle() {
    if (!globalThis.document) return;
    if (!this.pageInTitle) {
      this.restoreTitle();
      return;
    }
    if (this._sfTitle === undefined || (document.title !== this._sfTitleShown)) {
      this._sfTitle = document.title;
    }
    const shown = this.current > 1
      ? `${this._sfTitle} — ${this.sfWord("title-page", { vars: { page: this.current } })}`
      : this._sfTitle;
    this._sfTitleShown = shown;
    if (document.title !== shown) document.title = shown;
  }

  restoreTitle() {
    if (this._sfTitle === undefined || !globalThis.document) return;
    if (document.title === this._sfTitleShown) document.title = this._sfTitle;
    this._sfTitle = undefined;
    this._sfTitleShown = undefined;
  }

  // An sf.data source named by data-sf-source (migration plan step D3,
  // core/js/data/follow.mjs): the records reach the pagination through
  // its own attributes (total, current, has-next), a page change reads that page; the properties path stays as it was.
  onDataConnected(binding, context) {
      followData(this, binding, context, paginationData);
  }

  onConnected() {
    super.onConnected?.();
    if (!this.__sfDataFollow && (this.hasAttribute("data-sf-source") || this.getAttribute("data-sf-for"))) {
      this.loading = true;
    }
    connectDeclared(this);
    // Without its own data-sf-source, the binding of the element data-sf-for
    // names (design D3, "After the build"); followFor ignores it otherwise.
    followFor(this, paginationFollower);
    this._sfNarrow = breakpointMedia("sm", { below: true });
    if (this._sfNarrow) {
      this._sfNarrow.addEventListener?.("change", () => {
        if (this.appearance === "numbers" && !this.footer) this.refresh("narrow");
      }, { signal: this.sfScope });
    }
    globalThis.document?.fonts?.addEventListener?.("loadingdone", () => this.facesLoaded(), { signal: this.sfScope });
    this.sfScope?.addEventListener?.("abort", () => {
      this._sfFitObserver?.disconnect();
      this._sfFitObserver = null;
      this._sfFitNav = null;
    }, { once: true });
    if (this.pageParam && globalThis.addEventListener) {
      globalThis.addEventListener("popstate", () => this.followAddress(), { signal: this.sfScope });
      // After the page's own listeners are on: a host that appends the
      // element and then listens still hears the page the address names.
      queueMicrotask(() => {
        if (this.isConnected) this.followAddress();
      });
    }
  }

  onDisconnected() {
    this.restoreTitle();
    this.unwatchMore();
    super.onDisconnected?.();
  }

  // The title follows the page whoever set it: a person, the host, the address.
  afterRender(changed) {
    const result = super.afterRender(changed);
    if (typeof changed !== "function") {
      this.applyTitle();
      this.noteFooterParts();
      this.keepMoreFocus();
      this.watchMore();
      this.fitPlaces();
    }

    return result;
  }

  // What this element still draws for compatibility (C97, until 2027-01-01),
  // each noted once in SF.deprecations: the footer parts a list now composes
  // itself, Show more beside the pages, the band of bulk controls and the
  // words of the 1.4 footer an author wrote.
  noteFooterParts() {
    const note = (kind, from, to, attribute = "") => noteDeprecated({
      component: "sf-pagination",
      tag: "sf-pagination",
      kind,
      attribute,
      from,
      to,
      since: FOOTER_SINCE,
      remove_after: FOOTER_UNTIL,
    });
    if (this.footer) note("value", "(none)", "field", "appearance");
    if (this.footer && this.top && this.hasNext) note("setting", "top", 'appearance="more"');
    if (this.footer && this.bottom && this.showActions && this.actions.length && this.selectedCount > 0) {
      note("setting", "actions", "sf-view");
    }
    for (const attribute of ["total-label", "pages-label"]) {
      if (this.hasAttribute(attribute)) note("attribute", attribute, null);
    }
  }

  // One of the events of the parts that leave for the list (C97 points 3
  // and 5), noted once as it is sent.
  noteFooterEvent(name) {
    noteDeprecated({
      component: "sf-pagination",
      tag: "sf-pagination",
      kind: "event",
      from: `sf-pagination-${name}`,
      to: "sf-view",
      since: FOOTER_SINCE,
      remove_after: FOOTER_UNTIL,
    });
  }

  // The page-size menu (C97 point 3): radio rows of the sizes offered, opened
  // from the quiet button. The button's host is display: contents, so the
  // menu is placed against the button it draws.
  togglePageSizeMenu(button) {
    const menu = this.querySelector(".sf-pagination-size-menu");
    if (!menu) return this;
    menu.entries = this.pageSizes.map((size) => ({
      id: String(size),
      text: this.sfWord("page-size-text", {vars: {size}}),
      kind: "radio",
      checked: size === this.pageSize,
    }));
    const anchor = button?.querySelector?.("button") ?? button;
    if (typeof menu.toggleFor === "function") menu.toggleFor(anchor, {align: "end", width: "content"});
    else menu.openFor?.(anchor, {align: "end"});

    return this;
  }

  choosePageSize(event) {
    const size = Number.parseInt(String(event?.detail?.id ?? event?.detail?.entry?.id ?? ""), 10);
    if (Number.isFinite(size)) this.setPageSize(size);
    event?.currentTarget?.close?.();

    return this;
  }

  // The last page needs a number, and without a count nobody has one yet. So
  // the number is asked for, and the jump happens when it arrives — which is
  // why the request carries the reason. Counting on every answer instead is
  // exactly what this mode exists to avoid.
  // An estimate is no number to jump to either: the jump waits for the count.
  lastPage() {
    if (!this.exactCount) {
      return this.requestCount("last-page");
    }

    return this.goToPage(this.pageCount);
  }

  // Asked when there is no number, or only an estimate of it.
  requestCount(reason = "total") {
    if (this.exactCount || !this.canCount || this.counting) {
      return this;
    }

    this.setState({ counting: true });
    this.sfEmit("count", {
      reason,
      current: this.current,
      "page-size": this.pageSize,
    });

    return this;
  }

  // The panel's cross drops the selection. The pagination does not hold it —
  // the rows do — so this is an announcement, not a mutation, and the view
  // passes it to the table.
  clearSelection() {
    this.noteFooterEvent("selection-clear");
    this.sfEmit("selection-clear", {
      "selected-count": this.selectedCount,
      total: this.total,
    });

    return this;
  }

  // The more button's own control: sf-button's host is display: contents (no
  // box to observe or focus), so the native button it draws inside.
  moreButton() {
    return this.querySelector(".sf-pagination-more .sf-pagination-more-button")?.querySelector("button, a") ?? null;
  }

  // load="auto": the more button asks for the next portion when a person
  // brings it within reach (core/js/reading-position.js watchEdge), not when
  // it is there already -- a short list whose button shows on load waits for
  // the press or for the first scroll (study LF-8: the next page was asked for
  // on load). The first scroll of the box that scrolls the button arms the
  // watch; if the button is in reach then, that scroll brought it there. The
  // button stays for the keyboard and for a browser without IntersectionObserver.
  watchMore() {
    const button = this.appearance === "more" && !this.footer && this.load === "auto" ? this.moreButton() : null;
    if (!button) {
      this.unwatchMore();
      return;
    }
    if (this._moreEdge === button && this._stopMore) return;
    this.unwatchMore();
    this._moreEdge = button;
    const root = scrollerOf(button);
    const scroller = root ?? this.ownerDocument;
    let moved = false;
    let reached = false;
    const ask = () => {
      if (!this.isConnected || this.showMoreBusy || !this.hasNext) return;
      this.showMore(null);
    };
    const onScroll = () => {
      moved = true;
      scroller.removeEventListener("scroll", onScroll);
      if (reached && inReach(button, root)) ask();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    const stopEdge = watchEdge(button, () => {
      if (moved) ask();
      else reached = true;
    }, { root });
    this._stopMore = () => {
      stopEdge();
      scroller.removeEventListener("scroll", onScroll);
    };
  }

  unwatchMore() {
    this._stopMore?.();
    this._stopMore = null;
    this._moreEdge = null;
  }

  // The focus a person left on the more button stays with it: the button is
  // disabled while the portion loads (the browser drops the focus of a
  // disabled control), so it takes the focus back when the portion arrives,
  // and when the last portion removes the button the focus goes to the
  // «Показано» line rather than to the page.
  keepMoreFocus() {
    if (!this._moreFocus || this.showMoreBusy) return;
    const active = this.ownerDocument.activeElement;
    if (active && active !== this.ownerDocument.body && !this.contains(active)) {
      this._moreFocus = false;
      return;
    }
    const button = this.moreButton();
    const line = this.querySelector(".sf-pagination-more .sf-pagination-shown");
    if (button && !button.disabled) {
      this._moreFocus = false;
      if (active !== button) button.focus({ preventScroll: true });
    } else if (!button && line) {
      this._moreFocus = false;
      line.focus({ preventScroll: true });
    } else if (button) {
      // sf-button draws its enabled state a frame after this element: ask
      // again then, a few frames at most.
      this._moreFocusTries = (this._moreFocusTries ?? 0) + 1;
      if (this._moreFocusTries > 10) {
        this._moreFocus = false;
        this._moreFocusTries = 0;
        return;
      }
      globalThis.requestAnimationFrame?.(() => this.keepMoreFocus());
      return;
    }
    this._moreFocusTries = 0;
  }

  // The action show-more (§4.4), vocabulary §5 load-more {direction: after}.
  // The button the person pressed was `item`; it is no data (§8), so only
  // the old name sf-show-more still carries it.
  showMore(item = null) {
    this._showMoreItem = item;
    // A press of the more button keeps its focus (keepMoreFocus).
    if (item && this.appearance === "more" && item.contains?.(this.ownerDocument.activeElement)) this._moreFocus = true;
    try {
      this.sfEmit("load-more", {
        direction: "after",
        current: this.current,
        total: this.total,
        "page-size": this.pageSize,
        "page-count": this.knownPageCount,
        "has-next": this.hasNext,
      });
    } finally {
      this._showMoreItem = null;
    }

    return { outcome: "applied" };
  }

  setPageSize(size) {
    const parsed = Math.trunc(Number(size));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return this;
    }

    const previous = this.pageSize;
    if (parsed === previous) {
      return this;
    }

    const pageCount = Math.max(1, Math.ceil(this.total / parsed));
    const current = this.exactCount ? Math.min(this.current, pageCount) : this.current;
    const moved = current !== this.current;

    this.setState({
      pageSize: parsed,
      current,
    });
    if (moved) this.writeAddress(current);

    this.noteFooterEvent("size-change");
    this.sfEmit("size-change", {
      previous,
      "page-size": parsed,
      current,
      total: this.total,
      "page-count": this.exactCount ? pageCount : null,
    });

    return this;
  }

  setAction(action) {
    const previous = this.action;
    const value = String(action || "").trim();
    // An empty value is the choice at the top of the list, so it has to be able
    // to put the chooser back where it started and take Apply out of reach
    // again; before, it was ignored and a chosen action could not be undone.
    if (value === previous) {
      return this;
    }

    this.setState({ action: value });
    this.noteFooterEvent("action-change");
    this.sfEmit("action-change", {
      previous,
      action: value,
    });

    return this;
  }

  setActionForAll(value) {
    const previous = this.actionForAll;
    const next = Boolean(value);
    if (next === previous) {
      return this;
    }

    this.setState({ actionForAll: next });
    this.noteFooterEvent("action-for-all-change");
    this.sfEmit("action-for-all-change", {
      previous,
      "action-for-all": next,
    });
    // An action under the filter is applied against a confirmed total, so
    // marking the box is the moment the number is needed. Asking for it here
    // and not at Apply means the person sees what they are about to touch
    // before they press anything.
    if (next) {
      this.requestCount("action-for-all");
    }

    return this;
  }

  // The band is sf-bulk-actions (C295, 1.9.0): the actions in its shape. The
  // danger is the bar's one rule (BA-1); the band asked no question before,
  // and a host that asks its own keeps doing so, so the band's actions say
  // confirm false.
  get bulkActions() {
    return this.actions.map((item) => ({
      id: item.value,
      text: item.text,
      disabled: Boolean(item.disabled),
      status: isDestructiveAction(item) ? "danger" : "",
      confirm: false,
    }));
  }

  // A host's own count word (selected-label) stays its line; otherwise the
  // bar's words: «Выбрано N», «Выбраны все N».
  get bulkCountText() {
    return this.hasAttribute("selected-label") ? `${this.selectedLabel} ${this.selectedCount}`.trim() : "";
  }

  // The rows on the page, for the bar's «Выбрать все N»: the page size, or
  // what is left on the last page when the count is exact.
  get bulkPageCount() {
    if (!this.exactCount) return this.pageSize;
    const left = this.total - (this.current - 1) * this.pageSize;
    return Math.max(0, Math.min(this.pageSize, left));
  }

  // The bar's action: the band's chosen action and its scope, then Apply, so
  // the host hears sf-pagination-action-change, -action-for-all-change and
  // -apply as before.
  applyBulkAction(event) {
    const detail = event?.detail ?? {};
    if (!detail.id) return this;
    this.setAction(detail.id);
    this.setActionForAll(detail.scope === "all");
    return this.applyAction();
  }

  // BA-3: «for all» lasts while the selection does. A changed count takes it
  // back, so a second action after a change no longer goes to all N.
  attributeChangedCallback(name, oldValue, newValue) {
    super.attributeChangedCallback?.(name, oldValue, newValue);
    // A page the host writes answers the first read: its failure goes.
    if (this._failure && oldValue !== newValue && PAGE_ATTRIBUTES.has(name)) {
      this._failure = null;
      this.requestComponentUpdate?.("failure");
    }
    if (name === "selected-count" && this.isConnected && oldValue !== null && oldValue !== newValue && this.actionForAll) {
      this.setActionForAll(false);
    }
    if (name === "selected-count" || name === "show-action-for-all") {
      queueMicrotask(() => this.askCountForAll());
    }
  }

  // The bar offers «Выбрать все N» once the whole page is selected, and N is
  // the number the action would go to: without an exact count the old «для
  // всех» box asked for it when marked. The bar has no box, so the count is
  // asked for when the whole page is selected (reason action-for-all, as
  // before) and the offer appears with the answer.
  askCountForAll() {
    if (!this.isConnected || !this.showActionForAll || this.exactCount || !this.canCount || this.counting) {
      return this;
    }
    if (this.selectedCount > 0 && this.selectedCount >= this.bulkPageCount) {
      this.requestCount("action-for-all");
    }
    return this;
  }

  applyAction() {
    if (!this.action) {
      return this;
    }

    // vocabulary §5 apply: the scope is the marked rows, or everything under
    // the filter when «for all» is on.
    this.noteFooterEvent("apply");
    this.sfEmit("apply", {
      action: this.action,
      scope: this.actionForAll ? "filter" : "selection",
      current: this.current,
      total: this.total,
      "page-size": this.pageSize,
      "page-count": this.knownPageCount,
    });

    return this;
  }

  get state() {
    return {
      topClass: this.topClass,
      mainClass: this.mainClass,
      bottomClass: this.bottomClass,
      top: this.top,
      middle: this.middle,
      bottom: this.bottom,
      rootClass: this.getRootClass(),
      ariaLabel: this.ariaLabel,
      pagesLabel: this.pagesLabel,
      pageLabel: this.pageLabel,
      previousLabel: this.previousLabel,
      nextLabel: this.nextLabel,
      lastLabel: this.lastLabel,
      totalLabel: this.totalLabel,
      selectedLabel: this.selectedLabel,
      selectedCount: this.selectedCount,
      showMoreText: this.showMoreText,
      current: this.current,
      total: this.total,
      totalExact: this.totalExact,
      pageCount: this.knownPageCount,
      pageSize: this.pageSize,
      pageSizes: this.pageSizes,
      showPageSize: this.showPageSize,
      pageSizeLabel: this.pageSizeLabel,
      showActions: this.showActions,
      actions: this.actions,
      action: this.action,
      actionApplyText: this.actionApplyText,
      showActionForAll: this.showActionForAll,
      actionForAll: this.actionForAll,
      actionForAllLabel: this.actionForAllLabel,
      actionsLabel: this.actionsLabel,
    };
  }

  setState(nextState = {}) {
    Object.entries(nextState || {}).forEach(([key, value]) => {
      const attr = toAttributeName(key);
      if (!attr) {
        return;
      }

      // Off for a boolean that is on by default is written, not removed:
      // without the attribute it reads as on again. sf-view sends
      // countKnown and totalExact false this way.
      if (value === false && DEFAULT_ON.has(attr)) {
        this.setAttribute(attr, "false");
        return;
      }

      if (
        value === false ||
        value === null ||
        value === undefined ||
        value === ""
      ) {
        this.removeAttribute(attr);
        return;
      }

      if (value === true) {
        this.setAttribute(attr, "");
        return;
      }

      this.setAttribute(attr, String(value));
    });

    return this;
  }

  // The old names keep their old detail (§16.20 split rows): the element, its
  // template and the camelCase fields were in it.
  sfAliasAdapters() {
    const old = (detail) => ({
      component: this,
      tagName: this.componentTagName,
      template: this.componentTemplateName,
      ...camelDetail(detail),
    });
    return {
      "sf-page-change": old,
      "sf-page-size-change": old,
      "sf-count-request": old,
      "sf-selection-clear": old,
      "sf-action-change": old,
      "sf-action-for-all-change": old,
      "sf-action-apply": (detail) => ({ ...old(detail), actionForAll: detail.scope === "filter" }),
      "sf-show-more": (detail) => ({ ...old(detail), item: this._showMoreItem ?? null }),
    };
  }

  onPageChange(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener(
        this.sfEventName("change"),
        // The new detail, with the camelCase names a handler of the old one
        // read (pageSize, pageCount) beside the vocabulary's.
        (event) => {
          handler(event.detail?.current, { ...camelDetail(event.detail ?? {}), ...event.detail }, event);
        },
        options,
      );
    }

    return this;
  }

  onShowMore(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener(
        this.sfEventName("load-more"),
        (event) => {
          handler({ ...camelDetail(event.detail ?? {}), ...event.detail }, event);
        },
        options,
      );
    }

    return this;
  }
}

SfPagination.define("sf-pagination");
