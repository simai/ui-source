import SfBaseElement from "../../core/js/smart-base";
import { elementFromManifest } from "../../core/js/element-manifest";
import { renderButtonTemplate } from "./js/templates/default";
import { html } from "lit";
import { resolveControlSpacing } from '../../core/js/control-spacing';
import { noteDeprecated } from "../../core/js/deprecations.js";
import { warnUnknownControlStatus } from "../helpers/control-status";
import { buttonSetLook, sayButtonSetFormers } from "../helpers/button-set";
import { tagSelector } from "../../core/js/tag-aliases.js";
import { instancePath, partId } from "../../core/js/instance-path.js";
import {
  ariaKeyShortcuts,
  isCommandShortcut,
  isApplePlatform,
  isEditableTarget,
  matchesShortcut,
  parseShortcut,
  shortcutCaps,
} from "../../component/kbd/js/shortcut";
import { cycleState, hasCycle, parseCycle, preloadSwitchIcons, pressCycle, themeCycleFollow, warnCycleToggle } from "../helpers/cycle";
import { unlinkNameTip } from "../../component/icon-buttons/js/_name-tooltip.js";
import { forcesWord } from "../../component/buttons/js/label-hyphens.js";
import manifest from "./component.json";
import aliases from "./aliases.json";
import {files as languageFiles} from "./lang/index.mjs";
// Only the words on screen ship in the bundle, English only (owner decision
// C282): Russian and every other language come from a language file. The
// title, settings and events stay in the language files for the Studio and the
// docs (localization study LC-2).

// The id each listening button registers under in SF.shortcuts, and the
// page's counter of them, shared by every bundle's copy of this file.
const SHORTCUT_IDS = new WeakMap();
const SHORTCUT_SEQUENCE = Symbol.for("simai.sf.button.shortcutSequence");

const COMPONENT_ATTRIBUTES = new Set([
  "template",
  "size",
  "height",
  "appearance",
  "type",
  "scheme",
  "status",
  "text",
  "icon",
  "icon-start",
  "icon-end",
  "icon-left",
  "icon-right",
  "icon-position",
  "text-position",
  "spacing",
  "tightness",
  "radius",
  "full-width",
  "overflow",
  "max-width",
  // title is the button's own (1.17.0): the native button's title, or, on a
  // cut label, the text of its tooltip (syncTitle).
  "title",
  "root-class",
  "loading",
  "segment",
  "disabled",
  "native-type",
  "form",
  "name",
  "value",
  "href",
  "target",
  "rel",
  "expanded",
  "pressed",
  "text-pressed",
  "cycle",
  "theme-cycle",
  "menu",
  "split",
  "shortcut",
  "shortcut-listen",
  "shrink",
  // The bar's state on the host (C370): the sheet and the name tooltip read
  // it there, so it is not moved onto the inner button as data-* are.
  "data-shrunk",
  "aria-label",
  "class",
  "style",
  "id",
  "slot",
]);

// height (1.10.0, decision C27): the size's tightness steps. A value outside
// the list reads as default and is said once per button.
const HEIGHTS = new Set(["low", "default", "high", "highest"]);
function buttonHeight(host) {
  const raw = host.getAttribute("height");
  if (raw === null || raw === "") return "default";
  const value = raw.trim().toLowerCase();
  if (HEIGHTS.has(value)) return value;
  if (!host.__sfHeightWarned) {
    host.__sfHeightWarned = true;
    globalThis.console?.warn?.(`[SIMAI Framework] sf-button: height="${raw}" is not a height; write low, default, high or highest (the size's steps). Read as default.`);
  }
  return "default";
}

// spacing is deprecated (1.10.0, decision C27; journal
// attribute-button-spacing-to-height): it keeps drawing the side padding
// until 2027-01-01 and is not turned into a height. It is noted in
// SF.deprecations and said once per page in the console -- the decision asks
// for the warning whether or not the page opted in to them.
function noteSpacing(host) {
  if (!host.hasAttribute("spacing")) return;
  noteDeprecated({component: "sf-button", kind: "attribute", from: "spacing", to: "height", since: "2026-11-09", remove_after: "2027-01-01"});
  const root = globalThis.SF = globalThis.SF || {};
  if (root.__sfButtonSpacingWarned) return;
  Object.defineProperty(root, "__sfButtonSpacingWarned", {value: true, configurable: true});
  globalThis.console?.warn?.("[SIMAI Framework] sf-button: spacing is deprecated until 2027-01-01 and draws the side padding only; write height=\"low|default|high|highest\" for the control height. See contracts/changes/journal.json (attribute-button-spacing-to-height).");
}

// The button set (1.14.0, owner decision C116; helpers/button-set.js):
// scheme="secondary" draws as on-surface, appearance="surface" as the soft grey
// button (tonal + on-surface, C113), and a danger button that asks for tonal or
// surface draws as outline. Each is a former name until 2027-01-01, noted in
// SF.deprecations and said once per page (change journal
// value-button-set-c116). surface with on-surface-variant, retired in 1.11.0
// (value-button-surface-quiet-scheme), is part of the retired surface now and
// draws the same soft grey button. Words of two settings, so the component
// reads them itself rather than through value aliases.
function setLook(host) {
  return buttonSetLook({
    appearance: host.getAttribute("appearance") ?? host.getAttribute("type"),
    scheme: host.getAttribute("scheme"),
    status: host.getAttribute("status"),
  });
}

// menu and split (1.15.0, owner decision C119; ui-control research
// 2026-11-13-buttons-system R206). menu is a list of sf-menu-context entries;
// the attribute takes JSON, the property a list. With menu alone the button is
// a menu button: the whole button opens the menu and draws its own arrow. With
// split as well it is a split button: the label part acts (press) and a square
// arrow part of the same height opens the menu, two tab stops, joined like a
// button group. A split button is the main (default primary) or the regular
// (outline) look only; another look, or a danger one, draws as a menu button
// and says so once per page.
function parseMenu(value) {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === "") return [];
  if (typeof value === "string") {
    try {
      const list = JSON.parse(value);
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  return [];
}

function menuEntries(host) {
  const list = host.getProp?.("menu");
  return Array.isArray(list) ? list.filter((entry) => entry && typeof entry === "object") : [];
}

// Said once per page for each reason (every bundle carries its own copy of
// this module, so the set lives on the shared global, as BS-1's does).
function sayMenuOnce(key, message) {
  const root = globalThis.SF = globalThis.SF || {};
  if (!(root.__sfButtonMenuWarned instanceof Set)) {
    Object.defineProperty(root, "__sfButtonMenuWarned", {value: new Set(), configurable: true});
  }
  if (root.__sfButtonMenuWarned.has(key)) return;
  root.__sfButtonMenuWarned.add(key);
  globalThis.console?.warn?.(`[SIMAI Framework] sf-button: ${message}`);
}

// overflow="truncate" (1.17.0, FW-LH-1, owner decision C301 (2)): the label
// stays on one line and is cut with an ellipsis at max-width, or at the width
// its container gives. max-width is a CSS length (22rem, 40vw, min(22rem,
// 40vw), var(--sf-...)); a value that could close the declaration is dropped.
function maxWidthStyle(value) {
  const width = String(value ?? "").trim();
  if (!width || /[;{}<>"\\]/u.test(width)) return "";
  return `--sf-button--max-width: ${width}`;
}

// The menu element the template draws, by its current and its former tag.
const MENU_ELEMENT = `:scope > ${tagSelector("sf-menu-context")}`;

const SPLIT_ANSWERS = Object.freeze({menu: "menu", split: "split"});

// What the button is: null (a plain button), "menu" or "split".
function menuMode(host, {appearance, scheme, status, text}) {
  const entries = menuEntries(host);
  const split = host.hasAttribute("split") && host.getAttribute("split") !== "false";
  if (!entries.length) {
    if (split) sayMenuOnce("split-empty", "split without menu entries is a plain button; give menu its entries (C119).");
    return null;
  }
  if (hasCycle(host)) {
    sayMenuOnce("menu-cycle", "menu and cycle cannot share a button; the cycle is kept and the menu is left out.");
    return null;
  }
  if (host.getAttribute("href")) {
    sayMenuOnce("menu-href", "menu on a link (href) is left out; a link opens a page, not a menu.");
    return null;
  }
  const label = String(text || "").trim().toLowerCase();
  if (split && label && entries.some((entry) => String(entry.text ?? "").trim().toLowerCase() === label)) {
    sayMenuOnce("split-repeat", `the main action «${text}» is repeated in the menu of a split button; the menu holds the other actions only (C119).`);
  }
  if (!split) return SPLIT_ANSWERS.menu;
  const danger = status === "danger" || status === "error";
  const main = appearance === "default" && scheme === "primary";
  if (!danger && (main || appearance === "outline")) return SPLIT_ANSWERS.split;
  sayMenuOnce(`split-look|${appearance}|${scheme}|${danger ? "danger" : ""}`, `split is the main (default primary) or the regular (outline) look only (C119); appearance="${appearance}" scheme="${scheme}"${danger ? " status=\"danger\"" : ""} draws as a menu button.`);
  return SPLIT_ANSWERS.menu;
}

// href (1.4.0) takes the addresses a link may follow: a relative one, a
// fragment, http(s), mailto and tel. Any other scheme (javascript:, data:)
// draws the button as a button.
const SAFE_HREF = /^(?:[^:/?#]*(?:[/?#]|$)|https?:|mailto:|tel:)/iu;
function linkAddress(value) {
  const href = String(value || "").trim();
  return href && SAFE_HREF.test(href) ? href : "";
}

// A link that opens a new tab says noopener noreferrer unless the page wrote
// its own rel (1.7.0): the opened page cannot reach window.opener.
function linkRelation(target, rel) {
  const own = String(rel || "").trim();
  if (own) return own;
  return String(target || "").trim().toLowerCase() === "_blank" ? "noopener noreferrer" : "";
}

function applyButtonAttributes(host, button) {
  host?.forwardHostAttributes(button, {
    exclude: COMPONENT_ATTRIBUTES,
    transferDataAttributes: true,
    storageKey: "__sfButtonForwardedDataAttributes",
    targetStorageKey: "__sfButtonAttributeKeys",
  });
}

// sf-button from its component.json (standard simai.smart-component 1.3.8 §3,
// §4, §8): the settings are the attributes and properties
// core/js/element-manifest.js makes from the manifest. The legacy names --
// type, icon-left, icon-right, tightness -- and the legacy values -- ghost,
// danger, critical, tightness's words, left and right -- are dated aliases
// (aliases.json, until 2026-12-01): the shim writes the new attribute and
// notes the use, so a value outside a list reads as the default here.
const ButtonElement = elementFromManifest(manifest, {
  base: SfBaseElement,
  lang: languageFiles,
  source: "ru",
  aliases,
});

class SfButton extends ButtonElement {
  static get props() {
    return {
      ...super.props,
      // The attribute takes JSON or value::label::flags|…; the property a list.
      cycle: {type: Array, default: [], parser: parseCycle},
      // The menu's entries (1.15.0, C119): JSON on the attribute, a list as
      // the property, shaped as sf-menu-context's entries.
      menu: {type: Array, default: [], parser: parseMenu},
    };
  }

  get menu() {
    return this.getProp("menu");
  }

  set menu(value) {
    Object.defineProperty(this, "menu", {configurable: true, enumerable: true, writable: true, value});
    this.requestComponentUpdate?.("menu");
  }

  // cycle is a list setting (§4.2) whose attribute keeps its JSON form, as
  // sf-segmented's items: a list set as a property stays the instance's own.
  get cycle() {
    return this.getProp("cycle");
  }

  set cycle(value) {
    Object.defineProperty(this, "cycle", {configurable: true, enumerable: true, writable: true, value});
    this.requestComponentUpdate?.("cycle");
  }

  // The cycle (D11d): null when the button is not one. Its name is the
  // button's aria-label, or none: then the current label is the text and the name.
  cycleState() {
    if (!hasCycle(this)) return null;
    return cycleState(this, {
      base: this.getAttribute("aria-label") || "",
      words: (key, options) => this.sfWord(key, options),
    });
  }

  // aria-label is the host's (§3.1), not a setting, so the manifest makes no
  // observed attribute of it, and the forwarder leaves it out (it is in
  // COMPONENT_ATTRIBUTES): a name changed after the first drawing never reached
  // the inner button. sf-input-image's «Заменить изображение «photo.png»» kept
  // the first file's name after a new drop (1.14.0); sf-button-icon watched it
  // since 2026-11-06. A change now draws the button again with the new name.
  // title: a cut label's tooltip says it in place of the label (1.17.0).
  static get observedAttributes() {
    return [...new Set([...super.observedAttributes, "aria-label", "title", "data-shrunk"])];
  }

  // shrink="icon" (owner decision C370, 2026-11-19): the bar the button stands
  // in (sf-header-site collapse auto) asks it to give way by its host state
  // data-shrunk; then it draws its glyph only, ghost, with its name, its
  // aria-keyshortcuts and the Framework's tooltip «Поиск ⌘K» (C160). The
  // sheet draws the glyph's square at once (component.buttons), so the bar
  // measures the row it decided in the same task.
  get shrunk() {
    return this.getAttribute("shrink") === "icon" && this.getAttribute("data-shrunk") === "true";
  }

  constructor() {
    super();
    this._attributeObserver = null;
    this._textFromChildren = "";
    this._shortcutListener = null;
  }

  // appearance and scheme: the set's former words read as their successors
  // (C116): surface as tonal, a danger tonal or surface as outline.
  get appearance() {
    const look = setLook(this);
    return look.formers.some((former) => former.attribute === "appearance") ? look.appearance : super.appearance;
  }

  set appearance(value) {
    super.appearance = value;
  }

  // secondary, and the scheme the retired surface brings, read as on-surface.
  get scheme() {
    const look = setLook(this);
    return look.formers.some((former) => former.attribute === "scheme" || former.from === "surface" && former.to === "tonal") ? look.scheme : super.scheme;
  }

  set scheme(value) {
    super.scheme = value;
  }

  get templateName() {
    return this.getAttribute("template") || "default";
  }

  // A text attribute, even an empty one, is the label: emptying it empties
  // the button. Before, an empty attribute fell through to the text captured
  // from children, and a toolbar that cleared a label kept the old one
  // (simai.main, Main's isolated toolbar on ui-36116c01a792, 2026-10-28).
  get text() {
    if (this.hasAttribute("text")) return this.getAttribute("text") || "";
    return this._textFromChildren || "";
  }

  set text(value) {
    super.text = value;
  }

  // The label a button written in JavaScript carries, the way every element
  // carries one: createElement('sf-button') with textContent = 'Добавить', and
  // <sf-button>Добавить</sf-button> in HTML. The text attribute and the text
  // slot still come first. Before, an unslotted text child was left where it
  // was: the button rendered empty and the text stood beside it as a second,
  // unstyled label (consumer case ui-mail.button-text-content, 2026-10-21).
  captureTextChildren() {
    if (this.hasSlotContent?.("text")) return;

    const nodes = Array.from(this.childNodes).filter(
      (node) => node.nodeType === 3 && String(node.textContent).trim() !== "",
    );
    if (!nodes.length) return;

    this._textFromChildren = nodes
      .map((node) => String(node.textContent).trim())
      .join(" ");
    nodes.forEach((node) => node.remove());
  }

  // Null when the attribute is not there, and '' only when it is there and
  // empty. The template tells those apart on purpose: an empty icon-start is a
  // consumer saying «no icon here», and it suppresses the `icon` shortcut,
  // while an absent one lets the shortcut through. Both answered '' before, so
  // «never written» read as «deliberately emptied» and `icon="add"` on a button
  // drew nothing at all (owner, 2026-10-09). The old names icon-left and
  // icon-right write these attributes through the dated aliases.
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

  get rootClass() {
    return this.getAttribute("root-class") || "";
  }

  // expanded is optional (§4.2): absent says nothing, so aria-expanded is
  // written only while the attribute is there.
  get expanded() {
    return this.hasAttribute("expanded") ? super.expanded : undefined;
  }

  set expanded(value) {
    if (value === undefined || value === null) this.removeAttribute("expanded");
    else this.setAttribute("expanded", value ? "" : "false");
  }

  // pressed is optional too: absent, the button is not a toggle and says
  // nothing; present, aria-pressed and the selected look follow it.
  get pressed() {
    // A cycle is not a toggle: pressed is ignored beside it.
    if (hasCycle(this)) return undefined;
    return this.hasAttribute("pressed") ? super.pressed : undefined;
  }

  set pressed(value) {
    if (value === undefined || value === null) this.removeAttribute("pressed");
    else this.setAttribute("pressed", value ? "" : "false");
  }

  templateContext() {
    // A child parsed after connectedCallback is still the label.
    this.captureTextChildren?.();
    const props = this.getPropsContext();
    const cycle = this.cycleState();
    if (cycle) warnCycleToggle(this, ["pressed", "text-pressed"]);
    noteSpacing(this);
    // success, warning, info: no such buttons (C13, BS-1); said once per page.
    warnUnknownControlStatus("sf-button", this.getAttribute("status"));
    // secondary, surface, a danger tonal or surface (C116); said once per page.
    sayButtonSetFormers("sf-button", setLook(this).formers);
    const mode = menuMode(this, {appearance: this.appearance, scheme: this.scheme, status: this.status, text: this.text});
    this._menuMode = mode;
    const announce = Boolean(cycle && this.__sfCycleAnnounce);
    this.__sfCycleAnnounce = false;
    // A cycle with an icon shows the item's icon in place of the start icon;
    // one without shows the item's label as its text.
    const cycleIcon = cycle?.item.icon || "";
    // The icons a press can show, asked for before the press (R074).
    preloadSwitchIcons(this, {
      icons: [this.iconStart, this.iconEnd, ...["icon", "icon-left", "icon-right"].map((name) => this.getAttribute(name))],
    });

    // shrink="icon": the name stays the same whole and as a glyph (the text,
    // unless the page named it), so a screen reader hears no change; as a
    // glyph the look is ghost and the tooltip says the text and the keys.
    const shrinks = this.getAttribute("shrink") === "icon";
    const shrunk = this.shrunk;
    const caps = shortcutCaps(parseShortcut(this.shortcut));
    const shrinkName = shrinks ? (this.getAttribute("aria-label") || String(this.text || "").trim()) : "";
    // The tooltip says what the glyph stands for as the whole button showed
    // it: its text and its keys («Поиск ⌘K»), the name when it has no text.
    const shrinkWords = String(this.text || "").trim() || shrinkName;
    return this.createTemplateContext({
      ...props,
      // Through the getter: the props context knows only the text attribute,
      // and a button whose label is a text child has none.
      text: this.text,
      shrunk,
      shrinkTip: shrunk && shrinkWords ? [shrinkWords, caps.map((cap) => cap.text).join(isApplePlatform() ? "" : "+")].filter(Boolean).join(" ") : "",
      // Resolved names the template reads (contracts/template-context.json).
      iconStart: this.iconStart,
      iconEnd: this.iconEnd,
      // A menu button draws its arrow at the end unless the page wrote an end icon.
      menuArrow: mode === "menu" && this.iconEnd === null ? "expand_more" : "",
      appearance: shrunk ? "ghost" : this.appearance,
      type: this.appearance,
      status: this.status,
      scheme: this.scheme,
      size: this.size,
      iconPosition: this.iconPosition,
      nativeType: this.nativeType,
      // A native button's own words (1.5.0): the form it submits, and the
      // name and value it submits under.
      formId: this.getAttribute("form") || "",
      submitName: this.getAttribute("name") || "",
      submitValue: cycle && !cycle.theme ? cycle.item.value : this.getAttribute("value") ?? "",
      href: linkAddress(this.getAttribute("href")),
      // Where the link opens and its relation (1.7.0, Larena after sf-wizard):
      // a new tab with no rel is noopener noreferrer.
      linkTarget: this.getAttribute("target") || "",
      linkRel: linkRelation(this.getAttribute("target"), this.getAttribute("rel")),
      radius: this.radius,
      // A cycle's name says its current value; without an aria-label the
      // shown label is the name.
      ariaLabel: cycle ? (this.getAttribute("aria-label") || (cycleIcon && !this.text) ? cycle.name : "") : this.getAttribute("aria-label") || shrinkName || "",
      // A menu button says it has a menu and whether it is open; the menu
      // writes aria-expanded while it is open.
      expanded: mode === "menu" ? Boolean(this.expanded) : this.expanded,
      hasPopup: mode === "menu" ? "menu" : "",
      // The split button (C119): the arrow part's name and the menu's entries.
      menuMode: mode,
      menuEntries: mode ? menuEntries(this) : [],
      splitLabel: mode === "split" ? this.sfWord("split-more", {vars: {label: this.text || this.getAttribute("aria-label") || ""}}) : "",
      pressed: cycle ? undefined : this.pressed,
      textPressed: cycle ? "" : this.textPressed,
      // The cycle's item: its icon in place of the start icon, or, without
      // one, its label in place of the text.
      // cycleView, not cycle: `cycle` is the setting (the list of items).
      cycleView: cycle ? {
        icon: cycleIcon,
        label: cycleIcon ? '' : cycle.item.label,
        pressedLook: cycle.item.pressed,
        name: cycle.name,
        tooltip: cycle.tooltip,
        announcement: announce ? cycle.name : "",
      } : null,
      // The shortcut's key caps and its aria-keyshortcuts, in this platform's
      // words (component/kbd/js/shortcut.js).
      shortcutCaps: shortcutCaps(parseShortcut(this.shortcut)),
      // Words join with + where the platform spells its modifiers (the kbd
      // sheet shows the join only where keys are plain glyphs).
      shortcutJoin: !isApplePlatform(),
      ariaKeyShortcuts: ariaKeyShortcuts(parseShortcut(this.shortcut)),
      ...resolveControlSpacing({spacing: this.getAttribute('spacing')}),
      height: buttonHeight(this),
      // overflow="truncate" (1.17.0, FW-LH-1): the width it is cut at, and
      // a cut label's tooltip (the Framework's plain tooltip, as sf-tag's).
      overflow: this.truncates() ? "truncate" : "wrap",
      rootStyle: [this.getRootStyle(), this.truncates() ? maxWidthStyle(this.getAttribute("max-width")) : ""].filter(Boolean).join("; "),
      cutTooltipId: this._sfCut ? partId(instancePath(this, {kind: "sf-button"}), "tooltip") : "",
      cutText: this._sfCut ? this.cutText() : "",
      // A word wider than the button breaks with a hyphen (1.20.0, owner
      // option B; component.buttons 1.25.0): measured, see measureHyphens.
      hyphens: Boolean(this._sfHyphens),
      component: this,
    });
  }

  // ─── overflow="truncate" (1.17.0, FW-LH-1, owner decision C301 (2)) ───────
  truncates() {
    return String(this.getAttribute("overflow") || "").trim().toLowerCase() === "truncate";
  }

  // What the tooltip of a cut label says: the host's title when the page wrote
  // one, else the whole label as drawn (a cycle's or a pressed toggle's label
  // included).
  cutText() {
    const title = String(this.getAttribute("title") || "").trim();
    if (title) return title;
    const label = this.querySelector(":scope > .sf-button > .sf-button-text-container, :scope > .sf-button-split > .sf-button > .sf-button-text-container");
    return String(label?.textContent ?? this.text ?? "").replace(/\s+/gu, " ").trim();
  }

  // Whether the drawn label is cut: read from the label, since the width the
  // container gives, the font and the row decide it, not the text's length.
  measureCut() {
    const label = this.truncates()
      ? this.querySelector(":scope > .sf-button > .sf-button-text-container, :scope > .sf-button-split > .sf-button > .sf-button-text-container")
      : null;
    const cut = Boolean(label && label.scrollWidth - label.clientWidth > 0.5);
    if (cut) {
      // The tooltip controller, fetched once a label is cut (a lazy relation).
      globalThis.SF?.Loader?.ensurePlugin?.("tooltip");
    }
    const text = cut ? this.cutText() : "";
    if (cut === Boolean(this._sfCut) && text === (this._sfCutText || "")) return;
    this._sfCut = cut;
    this._sfCutText = text;
    this.requestComponentUpdate("cut");
  }

  // The native button's title: the cycle's tooltip (the current and the next
  // value); else the host's title, except on a cut label, whose Framework
  // tooltip says it, so the browser draws none over it (as sf-button-icon's,
  // C160 (1)). An empty title on the button keeps the host's (an ancestor's)
  // from showing.
  syncTitle() {
    const button = this.querySelector(".sf-button");
    if (!button) return;
    const cycle = this.cycleState();
    if (cycle) button.setAttribute("title", cycle.tooltip);
    else if (!this.hasAttribute("title")) button.removeAttribute("title");
    else button.setAttribute("title", this._sfCut ? "" : this.getAttribute("title"));
  }

  watchCut() {
    const label = this.truncates()
      ? this.querySelector(":scope > .sf-button > .sf-button-text-container, :scope > .sf-button-split > .sf-button > .sf-button-text-container")
      : null;
    if (this._sfCutLabel === label) return;
    this._sfCutObserver?.disconnect();
    this._sfCutObserver = null;
    this._sfCutLabel = label;
    if (!label || typeof ResizeObserver === "undefined") return;
    this._sfCutObserver = new ResizeObserver(() => this.measureCut());
    this._sfCutObserver.observe(label);
  }

  // ─── a word wider than the button (1.20.0, owner decision 2026-12-10, option B) ───
  // The label that stands alone in the inner button (the D + B rule's label of
  // component.buttons 1.24.0), or null: a cut label is never hyphenated.
  hyphenLabel() {
    if (this.truncates()) return null;
    return this.querySelector(":scope > .sf-button > .sf-button-text-container, :scope > .sf-button-split > .sf-button > .sf-button-text-container");
  }

  // Hyphens only while the label's longest word is wider than the room the
  // button gives it, read from the drawn label: the width the page or the row
  // gives decides it, not the text. The browser's dictionary for the lang of
  // the button or the page sets the hyphens; without one the word breaks as
  // before. A label that fits, on one or more lines, is left as it is.
  // At most one change a frame: a second one asked in the same frame (the
  // label's box moved again after the first) waits for the next frame, so the
  // observer is never fed a write in the frame it delivers.
  measureHyphens() {
    const on = forcesWord(this.hyphenLabel());
    if (on === Boolean(this._sfHyphens)) return;
    if (this._sfHyphenChanged) {
      if (!this._sfHyphenFrame) {
        this._sfHyphenFrame = requestAnimationFrame(() => {
          this._sfHyphenFrame = 0;
          this.measureHyphens();
        });
      }
      return;
    }
    this._sfHyphenChanged = true;
    requestAnimationFrame(() => { this._sfHyphenChanged = false; });
    this._sfHyphens = on;
    this.requestComponentUpdate("hyphens");
  }

  watchHyphens() {
    const label = this.hyphenLabel();
    if (this._sfHyphenLabel === label) {
      // The same label with other words may keep its box: read it again in
      // the next frame, as the observer would.
      const words = label?.textContent ?? "";
      if (label && words !== this._sfHyphenWords && !this._sfHyphenFrame) {
        this._sfHyphenFrame = requestAnimationFrame(() => {
          this._sfHyphenFrame = 0;
          this.measureHyphens();
        });
      }
      this._sfHyphenWords = words;
      return;
    }
    this._sfHyphenWords = label?.textContent ?? "";
    if (!label && this._sfHyphens) {
      // No label to hyphenate any more (cut, or an icon came beside it).
      this._sfHyphens = false;
      this.requestComponentUpdate("hyphens");
    }
    this._sfHyphenObserver?.disconnect();
    this._sfHyphenObserver = null;
    this._sfHyphenLabel = label;
    if (!label || typeof ResizeObserver === "undefined") return;
    // The label's box follows the width given, the font arriving and the
    // words: each may make a word fit or not.
    this._sfHyphenObserver = new ResizeObserver(() => this.measureHyphens());
    this._sfHyphenObserver.observe(label);
  }

  template() {
    return renderButtonTemplate(this.templateContext());
  }

  resolveUpdateMode() {
    return "lit";
  }

  // ─── the menu (1.15.0, C119) ───────────────────────────────────────────────
  get menuElement() {
    return this.querySelector(MENU_ELEMENT);
  }

  // The control that opens the menu: the arrow part's native button on a
  // split button, the button itself on a menu button.
  menuAnchor() {
    if (this._menuMode === "split") {
      const arrow = this.querySelector(":scope > .sf-button-split > .sf-button-split-arrow");
      return arrow?.querySelector("button") ?? null;
    }
    if (this._menuMode === "menu") return this.querySelector(".sf-button");
    return null;
  }

  /** Opens or closes the menu; focus "first" or "last" picks the row it lands on. */
  toggleMenu({focus = "first", open = false} = {}) {
    const menu = this.menuElement;
    const anchor = this.menuAnchor();
    if (!menu || !anchor || anchor.disabled) return;
    const align = this._menuMode === "split" ? "end" : "start";
    customElements.whenDefined("sf-menu-context").then(() => {
      if (open) {
        if (menu._owned?.anchor === anchor) return;
        menu.openFor(anchor, {align, focus});
      } else {
        menu.toggleFor(anchor, {align, focus});
      }
    });
  }

  // ArrowDown and ArrowUp on the control that opens the menu open it on the
  // first and the last row; Enter and Space press the native button, whose
  // click toggles it.
  onMenuKey(event) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    this.toggleMenu({focus: event.key === "ArrowUp" ? "last" : "first", open: true});
  }

  // A row was chosen: the menu closes itself and returns focus to the control
  // that opened it; the page hears sf-button-select, not the menu's event.
  onMenuSelect(event) {
    event.stopPropagation();
    const id = event.detail?.id ?? null;
    this.sfEmit("select", {id, entry: event.detail?.entry ?? null});
  }

  onConnected() {
    this.captureTextChildren();
    if (!this._offGuard) {
      // A button that says aria-disabled="true" (the page wrote it on the
      // host, or a link that is off) does nothing when pressed, as a natively
      // disabled one: the click -- a pointer's, or Enter's and Space's on the
      // native button -- is stopped on the host in capture, before the
      // page's listeners on the host, the press and the cycle hear it, and
      // its default is prevented (no form is sent, no link followed). Until
      // 1.20.1 only the press was skipped and a click listener on the host
      // still ran (desk N1 of GB35). sf-button-icon's focusable-disabled
      // guard is the same.
      this._offGuard = (event) => {
        if (!(event.target instanceof Element)) return;
        const control = event.target.closest(".sf-button");
        if (!control || !this.contains(control) || control.getAttribute("aria-disabled") !== "true") return;
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      this.addEventListener("click", this._offGuard, true);
    }
    if (!this._pressListener) {
      this._pressListener = (event) => this.handlePress(event);
      this.addEventListener("click", this._pressListener);
    }
    this.syncShortcutListener();
    if (!this._cycleTheme) {
      // A theme cycle follows the theme wherever it was set.
      this._cycleTheme = () => themeCycleFollow(this);
      globalThis.addEventListener?.("sf-theme-change", this._cycleTheme);
    }
    super.onConnected?.();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    super.attributeChangedCallback?.(name, oldValue, newValue);
    if ((name === "shortcut" || name === "shortcut-listen") && oldValue !== newValue && this.isConnected) {
      this.syncShortcutListener();
    }
    // A cut label's tooltip says the host's title (overflow="truncate").
    if (name === "title" && oldValue !== newValue && this.isConnected) {
      if (this.truncates()) this.measureCut();
      this.syncTitle();
    }
    if ((name === "data-shrunk" || name === "shrink") && oldValue !== newValue && this._isMounted) {
      // Whole again: the name tooltip made for the glyph leaves with it.
      if (!this.shrunk) unlinkNameTip(this.querySelector(":scope > .sf-button"));
      this.requestComponentUpdate("shrink");
    }
  }

  // shortcut-listen: the combination presses the native button -- a click,
  // so the press event follows as for a person's click -- unless a listener
  // before it took the key, the button is disabled, loading or not drawn, or
  // the combination types a character and focus is in a field. Since 1.20.0
  // through the page's one registry (SF.shortcuts, core.runtime 1.82.0): one
  // document listener for every button, and of two buttons listening for the
  // same keys only one is pressed -- the later one that can be -- while the
  // console says the conflict once. A shortcut that names a registered
  // action ("block.duplicate") is only drawn: the action's own entry hears
  // the keys. Under a core without the registry the button keeps a listener
  // of its own, as before.
  syncShortcutListener() {
    const registry = globalThis.SF?.shortcuts;
    const named = Boolean(registry?.get?.(String(this.shortcut ?? '').trim()));
    const wanted = Boolean(this.shortcutListen) && Boolean(parseShortcut(this.shortcut)) && !named;
    const keys = wanted ? String(this.shortcut).trim() : "";
    if (this._shortcutListener && this._shortcutListener.keys === keys) return;
    this.dropShortcutListener();
    if (!wanted) return;
    if (typeof registry?.register === "function") {
      SHORTCUT_IDS.set(this, SHORTCUT_IDS.get(this) ?? `sf-button:${(globalThis[SHORTCUT_SEQUENCE] = (globalThis[SHORTCUT_SEQUENCE] ?? 0) + 1)}`);
      const stop = registry.register(SHORTCUT_IDS.get(this), keys, () => this.pressFromShortcut(), {
        label: this.getAttribute("aria-label") || String(this.text || "").trim(),
        when: () => this.canPressFromShortcut(),
        // The page chose the keys in its markup: a browser action they take
        // over is meant.
        overrides: "browser",
      });
      this._shortcutListener = {keys, stop};
      return;
    }
    const listener = (event) => this.handleShortcut(event);
    globalThis.document?.addEventListener("keydown", listener);
    this._shortcutListener = {keys, stop: () => globalThis.document?.removeEventListener("keydown", listener)};
  }

  dropShortcutListener() {
    this._shortcutListener?.stop?.();
    this._shortcutListener = null;
  }

  canPressFromShortcut() {
    const button = this.querySelector(".sf-button");
    return Boolean(button) && !button.disabled && button.getAttribute("aria-disabled") !== "true" && button.getClientRects().length > 0;
  }

  pressFromShortcut() {
    if (!this.canPressFromShortcut()) return false;
    this.querySelector(".sf-button").click();
    return true;
  }

  // The button's own listener, under a core without SF.shortcuts.
  handleShortcut(event) {
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    const parsed = parseShortcut(this.shortcut);
    if (!matchesShortcut(event, parsed)) return;
    const target = event.composedPath?.()[0] ?? event.target;
    if (!isCommandShortcut(parsed) && isEditableTarget(target)) return;
    if (!this.canPressFromShortcut()) return;
    event.preventDefault();
    this.pressFromShortcut();
  }

  // §8: a person's press of the native button, sent once as sf-button-press.
  // A disabled or loading button never gets the click, and a click on the host
  // outside the native button (there is no such box: the host is
  // display:contents) is not a press.
  handlePress(event) {
    const button = this.querySelector(".sf-button");
    if (!button || !(event.target instanceof Node) || !button.contains(event.target)) return;
    // A link that is off (href, disabled or loading: 1.4.0) is not pressed either.
    if (button.disabled || button.getAttribute("aria-disabled") === "true") return;
    // A menu button's press opens its menu (C119); it is not an action.
    if (this._menuMode === "menu") {
      this.toggleMenu();
      return;
    }
    this.sfEmit("press", {});
    // A cycle moves to its next value after the press (D11d).
    pressCycle(this, this.cycleState());
  }

  afterRender() {
    const button = this.querySelector(".sf-button");
    applyButtonAttributes(this, button);
    // The cycle's tooltip names the current and the next value.
    this.syncTitle();
    // A cut label (overflow="truncate"): its tooltip says the whole label.
    this.watchCut();
    this.measureCut();
    // A word wider than the button breaks with a hyphen (option B): read
    // after layout, by the observer, so a page of buttons is not laid out once
    // for each.
    this.watchHyphens();

    if (!this._attributeObserver) {
      this._attributeObserver = this.observeForwardedHostAttributes(
        () => this.querySelector(".sf-button"),
        {
          exclude: COMPONENT_ATTRIBUTES,
          transferDataAttributes: true,
          storageKey: "__sfButtonForwardedDataAttributes",
          targetStorageKey: "__sfButtonAttributeKeys",
        },
      )._forwardHostAttributeObserver;
    }
  }

  // The native button is what takes focus: the host lays out as
  // display:contents and takes none, so focus() on the host did nothing and
  // left document.activeElement where it was. A product that holds the host --
  // from querySelector('sf-button'), or from closest('sf-button') on a data-* match --
  // focuses it and reaches the control through this.
  focusDelegate() {
    return this.querySelector(".sf-button");
  }

  get value() {
    return {
      template: this.templateName,
      size: this.size,
      height: buttonHeight(this),
      appearance: this.appearance,
      type: this.appearance,
      scheme: this.scheme,
      status: this.status,
      text: this.text,
      icon: this.icon,
      iconLeft: this.iconStart,
      iconRight: this.iconEnd,
      iconStart: this.iconStart,
      iconEnd: this.iconEnd,
      iconPosition: this.iconPosition,
      tightness: resolveControlSpacing({spacing: this.getAttribute('spacing')}).tightness,
      spacing: this.spacing,
      radius: this.radius,
      fullWidth: this.fullWidth,
      overflow: this.truncates() ? "truncate" : "wrap",
      maxWidth: this.getAttribute("max-width") || "",
      rootClass: this.rootClass,
      loading: this.loading,
      disabled: this.disabled,
      nativeType: this.nativeType,
      form: this.getAttribute("form") || "",
      name: this.getAttribute("name") || "",
      value: this.getAttribute("value") || "",
      href: this.getAttribute("href") || "",
      target: this.getAttribute("target") || "",
      rel: this.getAttribute("rel") || "",
      shortcut: this.shortcut,
      shortcutListen: this.shortcutListen,
      menu: menuEntries(this),
      split: this.hasAttribute("split") && this.getAttribute("split") !== "false",
      ariaLabel: this.getAttribute("aria-label") || "",
    };
  }

  onClick(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener("click", handler, options);
    }
    return this;
  }

  onFocus(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener("focusin", handler, options);
    }
    return this;
  }

  onBlur(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener("focusout", handler, options);
    }
    return this;
  }

  onMouseEnter(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener("mouseenter", handler, options);
    }
    return this;
  }

  onMouseLeave(handler, options) {
    if (typeof handler === "function") {
      this.addEventListener("mouseleave", handler, options);
    }
    return this;
  }

  setDisabled(nextValue = true) {
    if (nextValue) {
      this.setAttribute("disabled", "");
    } else {
      this.removeAttribute("disabled");
    }

    return this;
  }

  // No weight is written (1.16.0, owner decision C151 point 4): the icon takes
  // its label's, medium beside a label (component.buttons), regular alone.
  // A pressed toggle draws its icons filled (1.6.0, rule C12): the filled
  // attribute, not the sheet's FILL alone, so the Loader's icon subset holds
  // the filled glyph -- a FILL set by a rule drew the outlined one from it.
  createIcon(name, filled = false) {
    if (!name) return "";
    return html`<sf-icon icon="${name}" ?filled=${filled} root-class="pointer-events-none" aria-hidden="true"></sf-icon>`;
  }

  set value(nextValue) {
    this.setValueAttributes(nextValue);
  }

  onDisconnected() {
    if (this._pressListener) {
      this.removeEventListener("click", this._pressListener);
      this._pressListener = null;
    }
    this.dropShortcutListener();
    if (this._cycleTheme) {
      globalThis.removeEventListener?.("sf-theme-change", this._cycleTheme);
      this._cycleTheme = null;
    }
    this._sfCutObserver?.disconnect();
    this._sfCutObserver = null;
    this._sfCutLabel = null;
    this._sfHyphenObserver?.disconnect();
    this._sfHyphenObserver = null;
    this._sfHyphenLabel = null;
    if (this._sfHyphenFrame) cancelAnimationFrame(this._sfHyphenFrame);
    this._sfHyphenFrame = 0;
    this.disconnectForwardedHostAttributes();
    this._attributeObserver = null;
    super.onDisconnected?.();
  }
}

SfButton.define("sf-button");
