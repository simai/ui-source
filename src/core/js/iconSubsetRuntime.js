import pageStorage from './page-storage.js';
import {
  clampIconAxisValue,
  ICON_AXIS_BOUNDS,
  ICON_AXIS_PARAMS,
  ICON_FILL_AXIS,
  iconAxisNumbers,
  iconAxisRequestRange,
  iconManifestFontFamily,
  iconManifestType,
  iconSubsetCssFromManifest,
  iconSubsetHostOrigin,
  iconSubsetSelector,
  isIconSubsetRemembered,
  isRememberedIconSubsetUsable,
  normalizeIconFontLoadWeight,
  publicIconFillAxis,
} from './icon-subset-memory.js';
import { checkIconGlyph, markCustomGlyph, markMirrorGlyph, registeredIcon } from "./icon-glyphs.js";

// The Loader's private icon-face state -- what it waits for, asks for and
// holds while icon faces and subsets load (the local face waits, demand and
// idle families, the page's icon faces and their watch, the first request's
// hold, subset generations and requests, the fallback face loads, adopted
// icons waiting). Each part is created when it is first needed, which depends
// on the page and on font timing, so it lives in one non-enumerable holder on
// the Loader: SF.Loader's enumerable keys, the public JS API contract's
// surface, are the same on every load (desk return B1, 2026-12-13). Nothing
// outside this module reads it. The holder is an own property, not a module
// WeakMap, because each bundle carries its own copy of this module.
const ICON_FACE_STATE = "__sfIconFaceState";

export function iconFaceState(loader) {
  const own = Object.getOwnPropertyDescriptor(loader, ICON_FACE_STATE);
  if (own) return own.value;
  const state = {};
  Object.defineProperty(loader, ICON_FACE_STATE, {
    value: state,
    configurable: true,
    enumerable: false,
    writable: false,
  });
  return state;
}

export function initIconSubsetState(loader) {
  loader.iconFontReady = false;
  loader.iconSubsetPending = false;
  loader.loadedIcons = new Set();
  loader.iconDescriptorStates = new Map();
  loader.iconSubsetReady = false;
  loader.iconSubsetPromise = null;
  loader.iconSubsetNeedsReload = false;
  loader.iconSubsetManifest = null;
  loader.iconSubsetHash = "";
  loader.iconManifestStorageKey = "SF_ICON_SUBSET_MANIFEST";
  loader.iconSubsetManifests = new Map();
  loader.iconSubsetHashes = new Map();
  loader.iconSubsetWarnings = new Set();
  loader.pendingIconScanCount = 0;
  loader.pendingIconFlushQueued = false;
  loader.isSyncingStaticIconState = false;
  loader.staticIconDescriptorKeys = new WeakMap();
  iconFaceState(loader);
  return loader;
}

// Re-exported: the weight a font loads at is shared with the boot-time
// re-apply of a remembered subset (icon-subset-memory.js).
export { normalizeIconFontLoadWeight };

export function installIconSubsetRuntime(
  SFLoaderPlugin,
  { safeSetItem, safeRemoveItem } = {},
) {
  const normalizeConfigList = (value = []) => {
    if (Array.isArray(value)) {
      return value;
    }

    if (typeof value === "string") {
      return value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    }

    if (value == null || value === false) {
      return [];
    }

    return [value];
  };

  const iconWeightClassMap = new Map([
    ["sf-icon--weight-thin", "100"],
    ["sf-icon-thin", "100"],
    ["sf-icon--weight-extra-light", "200"],
    ["sf-icon-extra-light", "200"],
    ["sf-icon--weight-light", "300"],
    ["sf-icon-light", "300"],
    ["sf-icon--weight-regular", "400"],
    ["sf-icon-regular", "400"],
    ["sf-icon--weight-medium", "500"],
    ["sf-icon-medium", "500"],
    ["sf-icon--weight-semi-bold", "600"],
    ["sf-icon-semi-bold", "600"],
    ["sf-icon--weight-bold", "700"],
    ["sf-icon-bold", "700"],
  ]);
  const defaultIconWeight = "400";
  // An icon without a weight of its own draws at the weight of the label
  // beside it (owner decision C151 point 4: the icons sheet lets it inherit
  // font-weight): regular text and medium labels (buttons, tabs, headings).
  // The medium face comes in the same request as the regular one, so an icon
  // by a medium label never waits for a second font. A heavier label draws
  // the nearest face, medium.
  const labelIconWeight = "500";
  const withLabelWeight = (weights) => {
    const list = [...weights].map(String);
    if (list.includes(defaultIconWeight) && !list.includes(labelIconWeight)) {
      list.push(labelIconWeight);
    }
    return list;
  };
  const iconTypeClassMap = new Map([
    ["sf-icon--rounded", "rounded"],
    ["sf-icon-rounded", "rounded"],
    ["sf-icon--sharp", "sharp"],
    ["sf-icon-shape", "sharp"],
  ]);
  const iconFallbackFontFiles = Object.freeze({
    outlined: {
      family: "Material Symbols Outlined",
      file: "MaterialSymbols-Outlined.woff2",
      format: "woff2",
      weight: "100 700",
    },
    rounded: {
      family: "Material Icons Round",
      file: "MaterialIconsRound-Regular.otf",
      format: "opentype",
      weight: "400",
    },
    sharp: {
      family: "Material Icons Sharp",
      file: "MaterialIconsSharp-Regular.otf",
      format: "opentype",
      weight: "400",
    },
  });
  const isTruthyIconFlag = (value, fallback = false) => {
    if (value === "" || value === true) return true;
    if (value === false || value == null) return fallback;

    const normalized = String(value).trim().toLowerCase();

    if (!normalized) return true;

    return !["0", "false", "no", "off", "none"].includes(normalized);
  };

  SFLoaderPlugin.prototype.normalizeIconType = function (type = "") {
    const normalized = String(type || "")
      .trim()
      .toLowerCase();

    if (!normalized || normalized === "outlined" || normalized === "outline") {
      return "outlined";
    }

    if (normalized === "shape") {
      return "sharp";
    }

    if (normalized === "rounded" || normalized === "sharp") {
      return normalized;
    }

    return "outlined";
  };

  // The core runtime sets data-sf-icons="subset-pending" so icons wait in the
  // subset family instead of fetching the full font; lifted here once a font
  // that draws them -- the subset or the full-font fallback -- is in place.
  SFLoaderPlugin.prototype.liftIconSubsetPending = function () {
    const root = document.documentElement;
    if (root?.getAttribute("data-sf-icons") === "subset-pending") {
      root.removeAttribute("data-sf-icons");
    }
  };

  SFLoaderPlugin.prototype.isIconSubsetEnabled = function () {
    const configValue = window.SF_BOOT_CONFIG?.icons?.enabled;
    const globalValue = window.SF_ICON_SUBSET_ENABLED;

    if (typeof configValue === "boolean") {
      return configValue;
    }

    if (typeof globalValue === "boolean") {
      return globalValue;
    }

    return true;
  };

  // With the subset disabled the icons stylesheet draws from the full local
  // font, and nothing ever marked an icon loaded: every readiness signal came
  // from the subset path, so `.sf-icon:not(.sf-icon-loaded)` kept each icon at
  // font-size 0 while the font sat loaded (ui-chat, 2026-10-22). An icon is
  // loaded once the family it is drawn in is ready -- the same promise the
  // subset path keeps, so the ligature text still never flashes.
  const localIconFontFamilies = Object.freeze({
    outlined: "Material Symbols Outlined",
    rounded: "Material Symbols Rounded",
    sharp: "Material Symbols Sharp",
  });

  SFLoaderPlugin.prototype.getLocalIconFontFaces = function (type = "") {
    const family =
      localIconFontFamilies[this.normalizeIconType(type)] ||
      localIconFontFamilies.outlined;
    const faces = [];
    document.fonts?.forEach?.((face) => {
      if (String(face.family || "").replace(/["']/g, "").trim() === family) {
        faces.push(face);
      }
    });
    return faces;
  };

  // Ready means a face of the family is declared and has loaded (or failed,
  // which settles it too). A family that is not declared yet is not ready:
  // the icons stylesheet arrives after the first scan, and asking the browser
  // before it does answered «nothing to load» -- the ligature text then drew in
  // a system font until the face arrived.
  SFLoaderPlugin.prototype.isLocalIconFontReady = function (type = "") {
    const normalizedType = this.normalizeIconType(type);
    if (!iconFaceState(this).localIconFontsReady) iconFaceState(this).localIconFontsReady = new Set();
    if (iconFaceState(this).localIconFontsReady.has(normalizedType)) return true;
    if (!document.fonts?.forEach) return true;

    const settled = this.getLocalIconFontFaces(normalizedType).some(
      (face) => face.status === "loaded" || face.status === "error",
    );
    if (settled) {
      iconFaceState(this).localIconFontsReady.add(normalizedType);
      return true;
    }

    // Left unasked (below): the wait starts again with the first icon that
    // is set in the family (demandLocalIconFont).
    if (iconFaceState(this).localIconFontIdle?.has(normalizedType)) return false;

    this.waitForLocalIconFont(normalizedType);
    return false;
  };

  // The local face is asked for only when an icon of the page is set in its
  // family. With the subset off the Loader used to load every face of the
  // default family the icons sheet declares, whoever drew the icons: a page
  // that brings its own faces (Docara: 127 icons of 127 in its subset family)
  // fetched the whole font, 409 KB, on every page and drew nothing with it
  // (ui-control control/evidence/2026-12-07-speed-docara-io). An icon not
  // marked yet whose own first family is the local one wants it.
  SFLoaderPlugin.prototype.isLocalIconFaceWanted = function (type = "") {
    const family =
      localIconFontFamilies[this.normalizeIconType(type)] ||
      localIconFontFamilies.outlined;
    const glyphs = globalThis.document?.getElementsByClassName?.("sf-icon");
    if (!glyphs?.length || typeof globalThis.getComputedStyle !== "function") {
      return false;
    }
    for (let index = 0; index < glyphs.length; index++) {
      const el = glyphs[index];
      if (el.classList.contains("sf-icon-loaded")) continue;
      if (iconFamilyName(globalThis.getComputedStyle(el).fontFamily) === family) {
        return true;
      }
    }
    return false;
  };

  // The page declares an icon face of its own: a family of the icon fonts
  // that is neither the Loader's local family nor one of its subset families,
  // in any state but failed. Only such a page can leave the local face
  // unasked (acceptance 2026-12-08, R1 and R2): a page in a family the Loader
  // does not know ("Acme Glyphs") and a page in the default family both get
  // the face at once, and a page whose own face answered 404 falls back to it.
  SFLoaderPlugin.prototype.hasDeclaredPageIconFace = function () {
    const fonts = globalThis.document?.fonts;
    if (!fonts?.forEach) return false;
    const own = this.getLoaderIconSubsetFamilies();
    const local = new Set(Object.values(localIconFontFamilies));
    let declared = false;
    fonts.forEach((face) => {
      if (declared || face.status === "error") return;
      const family = iconFamilyName(face.family);
      if (iconFacePattern.test(family) && !own.has(family) && !local.has(family)) {
        declared = true;
      }
    });
    return declared;
  };

  // While the local face is left unasked: an icon whose own first family is
  // not a family of the icon fonts at all. A family of the icon fonts still
  // loading keeps waiting for its face (watchPageIconFaces).
  SFLoaderPlugin.prototype.isIconOutsideIconFaces = function (type = "", el = null) {
    if (!iconFaceState(this).localIconFontIdle?.has(this.normalizeIconType(type))) return false;
    if (!el || typeof globalThis.getComputedStyle !== "function") return false;
    const family = iconFamilyName(globalThis.getComputedStyle(el).fontFamily);
    if (!family || iconFacePattern.test(family)) return false;
    // Before the icons sheet is in, an icon of the default family still reads
    // the text font: only with the sheet in is another family the page's own
    // choice. The sheet declares one local face, the outlined one, so that
    // face answers for an icon of any type -- asked of the icon's own type, a
    // rounded or sharp icon in a foreign family was never marked.
    if (!this.getLocalIconFontFaces("outlined").length) return false;
    // A face of that family on its way: the icon is marked when it settles,
    // not before -- marked early it would show its name until then.
    let pending = false;
    globalThis.document?.fonts?.forEach?.((face) => {
      if (face.status !== "loading" || iconFamilyName(face.family) !== family) return;
      pending = true;
      if (!iconFaceState(this).foreignIconFaceWaits) iconFaceState(this).foreignIconFaceWaits = new WeakSet();
      if (iconFaceState(this).foreignIconFaceWaits.has(face)) return;
      iconFaceState(this).foreignIconFaceWaits.add(face);
      const again = () => this.markPageFaceIcons();
      face.loaded.then(again, again);
    });
    return !pending;
  };

  // An icon set in the local family after the wait was left unasked (added
  // later, or its stylesheet came late): the face is asked for now.
  SFLoaderPlugin.prototype.demandLocalIconFont = function (type = "", el = null) {
    const normalizedType = this.normalizeIconType(type);
    if (!iconFaceState(this).localIconFontIdle?.has(normalizedType)) return false;
    if (!el || typeof globalThis.getComputedStyle !== "function") return false;
    const family =
      localIconFontFamilies[normalizedType] || localIconFontFamilies.outlined;
    if (iconFamilyName(globalThis.getComputedStyle(el).fontFamily) !== family) {
      return false;
    }
    iconFaceState(this).localIconFontIdle.delete(normalizedType);
    if (!iconFaceState(this).localIconFontDemand) iconFaceState(this).localIconFontDemand = new Set();
    iconFaceState(this).localIconFontDemand.add(normalizedType);
    this.waitForLocalIconFont(normalizedType);
    return true;
  };

  // An icon drawn in a face the page brought itself. A Docara example frame
  // (data-docara-example-frame) runs the Loader with the subset off and gets
  // its icon faces from the shell -- its own subset family ("Material Symbols
  // Outlined Subset 1923885bcfbd"), "Material Symbols Outlined Full", the
  // catalogue families, Rounded and Sharp -- and marks the icons it draws
  // sf-icon-loaded. The Loader knew only the faces of the plain family (subset
  // off) or of its own subset requests (subset on), so it took the class away
  // on every scan and Docara put it back (about every 104 ms; decision with
  // Docara 2026-11-11, core.runtime 1.54.1). An icon is loaded when the first family of its computed
  // font-family has a loaded face in document.fonts and is not a subset
  // family of the Loader's own: those draw only the names their manifest
  // lists, and the manifest path answers for them. A full face of the icon
  // family the Loader left in document.fonts after a fallback does not count
  // while the icon is drawn in the subset family.
  // Only a family of the icon fonts counts ("Material Symbols Outlined",
  // "Material Symbols Outlined Full", "Docara Symbols Rounded Filled …"):
  // an icon whose own stylesheet is not in yet inherits the text font, and a
  // loaded Inter face must not mark it loaded -- it would spell its name.
  const iconFacePattern = /\bSymbols (Outlined|Rounded|Sharp)\b/;
  const iconFamilyName = (value) =>
    String(value || "")
      .split(",")[0]
      .replace(/["']/g, "")
      .trim();

  SFLoaderPlugin.prototype.getLoaderIconSubsetFamilies = function () {
    const families = new Set(
      Object.values(localIconFontFamilies).map((family) => `${family} Subset`),
    );
    document
      .querySelectorAll?.("style[data-sf-icons-subset-family]")
      ?.forEach?.((style) => {
        const text = style.textContent || "";
        const pattern = /font-family:\s*(["'])([^"']+)\1/g;
        let match = pattern.exec(text);
        while (match) {
          families.add(match[2].trim());
          match = pattern.exec(text);
        }
      });
    return families;
  };

  // The families with a loaded face that are not the Loader's subset
  // families; read once per task, every icon of a scan shares it.
  SFLoaderPlugin.prototype.getPageIconFaceFamilies = function () {
    if (iconFaceState(this).pageIconFaceFamilies) return iconFaceState(this).pageIconFaceFamilies;
    const fonts = globalThis.document?.fonts;
    const families = new Set();
    if (fonts?.forEach) {
      const own = this.getLoaderIconSubsetFamilies();
      fonts.forEach((face) => {
        if (face.status !== "loaded") return;
        const family = iconFamilyName(face.family);
        if (iconFacePattern.test(family) && !own.has(family)) {
          families.add(family);
        }
      });
    }
    iconFaceState(this).pageIconFaceFamilies = families;
    const forget = () => {
      iconFaceState(this).pageIconFaceFamilies = null;
    };
    if (typeof queueMicrotask === "function") queueMicrotask(forget);
    else Promise.resolve().then(forget);
    return families;
  };

  SFLoaderPlugin.prototype.isIconDrawnByPageFace = function (el) {
    if (!el || typeof globalThis.getComputedStyle !== "function") return false;
    const families = this.getPageIconFaceFamilies();
    if (!families.size) return false;
    const family = iconFamilyName(globalThis.getComputedStyle(el).fontFamily);
    return Boolean(family) && families.has(family);
  };

  // Once: when a page face loads later (loadingdone), or is
  // added already loaded (no font event; looked for every 100 ms for 10 s),
  // the static icons are synced, so an icon drawn in it gets the class once
  // and keeps it. A full sync runs only when the set of page faces grew.
  // Between those, an icon still unmarked whose own font turned into a page
  // face is marked on the next look (markPageFaceIcons): in a Docara example
  // frame the icon is scanned in the plain family, and Docara's stylesheet
  // gives it its subset family a few tens of ms later, while that family was
  // already loaded -- the set did not grow, nothing looked again, and the
  // icon waited at font-size 0 for the plain family's 6 s timer (GB20,
  // admin-menu rail on ui-doc.test and ui.simai.io: 6.8 s).
  SFLoaderPlugin.prototype.watchPageIconFaces = function () {
    const fonts = globalThis.document?.fonts;
    if (!fonts?.forEach || iconFaceState(this).pageIconFaceWatch) return;
    iconFaceState(this).pageIconFaceWatch = true;
    let seen = this.getPageIconFaceFamilies().size;
    const check = () => {
      iconFaceState(this).pageIconFaceFamilies = null;
      const size = this.getPageIconFaceFamilies().size;
      if (size <= seen) {
        if (size) this.markPageFaceIcons();
        return;
      }
      seen = size;
      this.syncStaticIconLoadedState();
    };
    fonts.addEventListener?.("loadingdone", check);
    const poll = setInterval(check, 100);
    setTimeout(() => clearInterval(poll), 10000);
  };

  // The class-markup icons not marked yet that a page face now draws: read
  // every one first, then set the classes (as syncStaticIconLoadedState).
  // Only adds the class; an icon handed over by adoptStaticIcons leaves its
  // pending set. Answers the number of class-markup icons marked; every
  // <sf-icon> whose glyph is not marked is asked to check itself.
  SFLoaderPlugin.prototype.markPageFaceIcons = function () {
    const glyphs = globalThis.document?.getElementsByClassName?.("sf-icon");
    if (!glyphs?.length) return 0;
    const shown = [];
    for (let index = 0; index < glyphs.length; index++) {
      const el = glyphs[index];
      if (el.classList.contains("sf-icon-loaded")) continue;
      if (el.tagName?.toLowerCase?.() === "sf-icon" || el.closest?.("sf-icon")) continue;
      const tracked = this.getTrackedStaticIconAttrs(el);
      if (!tracked) continue;
      if (
        this.isIconDrawnByPageFace(el) ||
        this.isIconOutsideIconFaces(this.getIconLoadAttrs(tracked.attrs).type, el)
      ) {
        shown.push(el);
      }
    }
    shown.forEach((el) => {
      el.classList.add("sf-icon-loaded");
      checkIconGlyph(el);
      iconFaceState(this).adoptedIconsPending?.delete?.(el);
    });
    // An <sf-icon> answers for its own glyph: it is asked to look again
    // (smart.icon syncLoadedState reads the glyph's font through the Loader).
    const elements = globalThis.document?.getElementsByTagName?.("sf-icon") || [];
    for (let index = 0; index < elements.length; index++) {
      const element = elements[index];
      const glyph = element.querySelector?.(":scope > i.sf-icon, :scope > .sf-badge-anchor > i.sf-icon");
      if (!glyph || glyph.classList.contains("sf-icon-loaded")) continue;
      element.syncLoadedState?.();
    }
    return shown.length;
  };

  SFLoaderPlugin.prototype.waitForLocalIconFont = function (type = "") {
    const normalizedType = this.normalizeIconType(type);
    if (!iconFaceState(this).localIconFontWaits) iconFaceState(this).localIconFontWaits = new Map();
    if (iconFaceState(this).localIconFontWaits.has(normalizedType)) {
      return iconFaceState(this).localIconFontWaits.get(normalizedType);
    }

    const fonts = document.fonts;
    if (!iconFaceState(this).localIconFontDemand) iconFaceState(this).localIconFontDemand = new Set();
    if (!iconFaceState(this).localIconFontIdle) iconFaceState(this).localIconFontIdle = new Set();
    const demand = iconFaceState(this).localIconFontDemand;
    // Set when the wait ends with the face left unasked: no icon is set in the
    // family. The family is then not ready, only idle.
    let unasked = false;
    const wait = new Promise((resolve) => {
      let done = false;
      let poll = 0;
      let timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(poll);
        clearTimeout(timer);
        fonts.removeEventListener?.("loadingdone", check);
        fonts.removeEventListener?.("loadingerror", check);
        resolve();
      };
      const check = () => {
        const faces = this.getLocalIconFontFaces(normalizedType);
        if (faces.some((face) => face.status === "loaded" || face.status === "error")) {
          finish();
          return;
        }
        // The face is asked for once an icon is set in its family. While
        // none is and the page draws its icons with faces of its own, the
        // wait ends here and the face is not fetched.
        if (!demand.has(normalizedType)) {
          if (this.isLocalIconFaceWanted(normalizedType)) {
            demand.add(normalizedType);
          } else if (this.hasDeclaredPageIconFace()) {
            // Held only while the page declares icon faces of its own; once
            // one of them is loaded the wait ends with the face unasked.
            iconFaceState(this).pageIconFaceFamilies = null;
            if (this.getPageIconFaceFamilies().size) {
              unasked = true;
              finish();
            }
            return;
          }
          // No icon face of the page's own: the face is asked for as soon as
          // the sheet declares it, as before 1.79.1 -- an icon added later
          // (a dialog, a script) finds it loaded, and an icon in a family the
          // Loader does not know is still marked once this face settles.
        }
        // An icon at font-size 0 may not make the browser fetch the face, so
        // the face is asked for as soon as a stylesheet declares it.
        faces.forEach((face) => {
          if (face.status === "unloaded") face.load().then(check, check);
        });
      };
      fonts.addEventListener?.("loadingdone", check);
      fonts.addEventListener?.("loadingerror", check);
      // A stylesheet that declares the face sends no font event; look for it.
      poll = setInterval(check, 50);
      // A family no stylesheet ever declares (a rounded or sharp icon with no
      // fallback face) still settles, the way subset-pending lifts on its
      // timer: the icon then shows as it would with no Framework at all,
      // instead of staying zero-sized for good.
      timer = setTimeout(() => {
        // No icon ever wanted the face: it stays unasked, so an icon set in
        // the family later still waits for it instead of spelling its name.
        if (!demand.has(normalizedType) && this.hasDeclaredPageIconFace()) {
          unasked = true;
        }
        finish();
      }, 6000);
      check();
    }).then(() => {
      if (unasked) {
        iconFaceState(this).localIconFontWaits.delete(normalizedType);
        iconFaceState(this).localIconFontIdle.add(normalizedType);
      } else {
        iconFaceState(this).localIconFontsReady.add(normalizedType);
      }
      this.iconFontReady = true;
      document.body?.classList?.add("sf-icons-loaded");
      this.syncStaticIconLoadedState();
      window.dispatchEvent(
        new CustomEvent("sf-icons-subset:ready", {
          detail: {
            icons: new Set(),
            all: true,
            local: true,
            types: [normalizedType],
            loader: this,
          },
        }),
      );
      return true;
    });

    iconFaceState(this).localIconFontWaits.set(normalizedType, wait);
    return wait;
  };

  SFLoaderPlugin.prototype.getDefaultIconType = function () {
    return this.normalizeIconType(
      window.SF_BOOT_CONFIG?.icons?.type || window.SF_ICON_TYPE || "outlined",
    );
  };

  SFLoaderPlugin.prototype.getIconManifestStorageKey = function (type = "") {
    const normalizedType = this.normalizeIconType(type);
    return normalizedType === "outlined"
      ? this.iconManifestStorageKey
      : `${this.iconManifestStorageKey}:${normalizedType}`;
  };

  SFLoaderPlugin.prototype.getIconManifestForType = function (type = "") {
    const normalizedType = this.normalizeIconType(type);
    return (
      this.iconSubsetManifests?.get(normalizedType) ||
      (this.iconSubsetManifest &&
      this.getIconManifestType(this.iconSubsetManifest) === normalizedType
        ? this.iconSubsetManifest
        : null)
    );
  };

  SFLoaderPlugin.prototype.setIconManifestForType = function (
    type = "",
    manifest = null,
  ) {
    const normalizedType = this.normalizeIconType(type);
    if (!this.iconSubsetManifests) {
      this.iconSubsetManifests = new Map();
    }
    if (!this.iconSubsetHashes) {
      this.iconSubsetHashes = new Map();
    }

    if (!manifest) {
      this.iconSubsetManifests.delete(normalizedType);
      this.iconSubsetHashes.delete(normalizedType);
    } else {
      this.iconSubsetManifests.set(normalizedType, manifest);
      this.iconSubsetHashes.set(
        normalizedType,
        manifest.hash || manifest.packet_sha256 || "",
      );
    }

    if (normalizedType === this.getDefaultIconType()) {
      this.iconSubsetManifest = manifest;
      this.iconSubsetHash = manifest?.hash || manifest?.packet_sha256 || "";
    }
  };

  SFLoaderPlugin.prototype.getConfiguredIconSubsetConfig = function () {
    const rawConfig =
      window.SF_BOOT_CONFIG?.icons?.staticSubset ||
      window.SF_ICON_STATIC_SUBSET;

    if (!rawConfig || typeof rawConfig !== "object") {
      return null;
    }

    const icons = Array.from(
      new Set(
        normalizeConfigList(rawConfig.icons || rawConfig.icon_names).map(
          (icon) => String(icon || "").trim(),
        ),
      ),
    ).filter(Boolean);

    if (!icons.length) {
      return null;
    }

    const weights = new Set(
      normalizeConfigList(rawConfig.weights || rawConfig.weight).map((item) =>
        String(item).trim(),
      ),
    );
    const fills = new Set(
      normalizeConfigList(rawConfig.fill ?? rawConfig.filled).map((item) =>
        String(item).trim(),
      ),
    );
    const grades = new Set(
      normalizeConfigList(rawConfig.grade).map((item) => String(item).trim()),
    );
    const opticalSizes = new Set(
      normalizeConfigList(
        rawConfig.optical_size ?? rawConfig.opticalSize ?? rawConfig.opsz,
      ).map((item) => String(item).trim()),
    );
    const defaultType = this.normalizeIconType(
      rawConfig.type || this.getDefaultIconType(),
    );
    const types = new Set(
      normalizeConfigList(rawConfig.type || defaultType).map((item) =>
        this.normalizeIconType(item),
      ),
    );

    return {
      icons,
      weights,
      fills,
      grades,
      opticalSizes,
      types,
      fill: fills.size > 0,
      grade: grades.size ? [...grades].join(",") : "",
      opticalSize: opticalSizes.size ? [...opticalSizes].join(",") : "",
      defaultType,
    };
  };

  SFLoaderPlugin.prototype.hasConfiguredIconSubset = function () {
    return Boolean(this.getConfiguredIconSubsetConfig());
  };

  SFLoaderPlugin.prototype.ensureConfiguredIconSubsetState = function (
    options = {},
  ) {
    const config = this.getConfiguredIconSubsetConfig();
    if (!config) {
      return false;
    }

    const { forceLoaded = false } = options;

    config.icons.forEach((icon) => {
      const iconAttrs = this.uniqueIcons.has(icon)
        ? this.uniqueIcons.get(icon)
        : new Map();

      if (config.weights.size) {
        iconAttrs.set("weight", new Set(config.weights));
      }

      if (config.fills.size) {
        iconAttrs.set("filled", new Set(config.fills));
      }

      if (config.grades.size) {
        iconAttrs.set("grade", new Set(config.grades));
      }

      if (config.opticalSizes.size) {
        iconAttrs.set("optical-size", new Set(config.opticalSizes));
      }

      if (config.types.size) {
        iconAttrs.set("type", new Set(config.types));
      }

      if (forceLoaded) {
        iconAttrs.set("loading", true);
      } else if (iconAttrs.get("loading") !== true) {
        iconAttrs.set("loading", false);
      }

      this.uniqueIcons.set(icon, iconAttrs);
    });

    return true;
  };

  SFLoaderPlugin.prototype.getManifestAxisValue = function (
    manifest = {},
    axisName = "",
  ) {
    if (!manifest || !axisName) return "";

    const axes = manifest.axes || {};
    const axis =
      axes[axisName] ||
      axes[axisName.toLowerCase()] ||
      axes[axisName.toUpperCase()];

    if (axis == null) {
      return "";
    }

    if (typeof axis === "object") {
      if (typeof axis.value !== "undefined" && axis.value !== null) {
        return String(axis.value).trim();
      }
      if (typeof axis.raw !== "undefined" && axis.raw !== null) {
        return String(axis.raw).trim();
      }
    }

    return String(axis).trim();
  };

  SFLoaderPlugin.prototype.getManifestAxis = function (
    manifest = {},
    axisName = "",
  ) {
    if (!manifest || !axisName) return null;

    const axes = manifest.axes || {};
    return (
      axes[axisName] ||
      axes[axisName.toLowerCase()] ||
      axes[axisName.toUpperCase()] ||
      null
    );
  };

  SFLoaderPlugin.prototype.manifestAxisIncludesValue = function (
    manifest = {},
    axisName = "",
    value = "",
  ) {
    const normalizedValue = String(value ?? "").trim();
    if (!normalizedValue) return true;

    // Grade and optical size: a value past the font's design space is the
    // bound it is clamped to; a list or a range ("-25,0", "20..48") is covered
    // when every number it names is.
    const boundsAxis = Object.keys(ICON_AXIS_BOUNDS).find(
      (axis) => axis.toLowerCase() === String(axisName).toLowerCase(),
    );
    if (boundsAxis) {
      const numbers = iconAxisNumbers(normalizedValue).map((number) =>
        clampIconAxisValue(boundsAxis, number),
      );
      if (!numbers.length) return true;
      if (
        numbers.length > 1 ||
        /,|\.\./u.test(normalizedValue) ||
        String(numbers[0]) !== normalizedValue
      ) {
        return numbers.every((number) =>
          this.manifestAxisIncludesValue(manifest, axisName, String(number)),
        );
      }
    }

    const axis = this.getManifestAxis(manifest, axisName);
    if (axis == null) return true;

    if (typeof axis !== "object") {
      return String(axis).trim() === normalizedValue;
    }

    if (
      typeof axis.value !== "undefined" &&
      axis.value !== null &&
      String(axis.value).trim()
    ) {
      return String(axis.value).trim() === normalizedValue;
    }

    if (Array.isArray(axis.values)) {
      return axis.values
        .map((item) => String(item).trim())
        .includes(normalizedValue);
    }

    const min =
      typeof axis.min !== "undefined" && axis.min !== null
        ? Number(axis.min)
        : null;
    const max =
      typeof axis.max !== "undefined" && axis.max !== null
        ? Number(axis.max)
        : null;
    const numericValue = Number(normalizedValue);

    if (
      min !== null &&
      max !== null &&
      !Number.isNaN(min) &&
      !Number.isNaN(max) &&
      !Number.isNaN(numericValue)
    ) {
      return numericValue >= min && numericValue <= max;
    }

    if (typeof axis.raw !== "undefined" && axis.raw !== null) {
      const raw = String(axis.raw).trim();
      if (!raw) return true;

      if (raw.includes(",")) {
        return raw
          .split(",")
          .map((item) => item.trim())
          .includes(normalizedValue);
      }

      return raw === normalizedValue;
    }

    return true;
  };

  SFLoaderPlugin.prototype.isIconCoveredByManifest = function (
    icon = "",
    attrs = {},
  ) {
    const attrType = this.normalizeIconType(
      attrs.type || this.getDefaultIconType(),
    );
    const manifest = this.getIconManifestForType(attrType);
    if (!manifest || typeof manifest !== "object") return false;

    const manifestIcons = Array.isArray(manifest.icons) ? manifest.icons : [];
    if (!manifestIcons.includes(icon)) return false;

    const manifestType = this.getIconManifestType(manifest);
    if (manifestType !== attrType) {
      return false;
    }

    if (
      attrs.weight &&
      !this.manifestAxisIncludesValue(manifest, "wght", attrs.weight)
    ) {
      return false;
    }

    if (
      attrs.filled &&
      (!this.getManifestAxis(manifest, "FILL") ||
        !this.manifestAxisIncludesValue(manifest, "FILL", attrs.filled))
    ) {
      return false;
    }

    if (
      attrs.grade &&
      !this.manifestAxisIncludesValue(manifest, "GRAD", attrs.grade)
    ) {
      return false;
    }

    if (
      attrs["optical-size"] &&
      !this.manifestAxisIncludesValue(
        manifest,
        "opsz",
        attrs["optical-size"],
      )
    ) {
      return false;
    }

    return true;
  };

  SFLoaderPlugin.prototype.isManifestCoveredByConfiguredSubset = function (
    manifest = {},
  ) {
    const config = this.getConfiguredIconSubsetConfig();
    if (!config) return true;

    const manifestIcons = Array.isArray(manifest.icons) ? manifest.icons : [];
    if (!config.icons.every((icon) => manifestIcons.includes(icon))) {
      return false;
    }

    const manifestType = this.getIconManifestType(manifest);
    if ([...config.types].some((type) => type !== manifestType)) {
      return false;
    }

    if (
      [...config.weights].some(
        (weight) => !this.manifestAxisIncludesValue(manifest, "wght", weight),
      )
    ) {
      return false;
    }

    if (
      [...config.fills].some(
        (fill) =>
          !this.getManifestAxis(manifest, "FILL") ||
          !this.manifestAxisIncludesValue(manifest, "FILL", fill),
      )
    ) {
      return false;
    }

    if (
      [...config.grades].some(
        (grade) => !this.manifestAxisIncludesValue(manifest, "GRAD", grade),
      )
    ) {
      return false;
    }

    if (
      [...config.opticalSizes].some(
        (size) => !this.manifestAxisIncludesValue(manifest, "opsz", size),
      )
    ) {
      return false;
    }

    return true;
  };

  // A disclosure swaps its glyph when it opens or closes (the menus' ⌄ / ⌃,
  // a column's › / ⌄). The glyph it swaps to goes in the same font request
  // as the one drawn, so the swap never waits for a second font with the
  // icon blank: each name here brings its partners along, with the same
  // weight, fill, grade, size and style.
  const iconSwapPartners = Object.freeze({
    keyboard_arrow_down: ["keyboard_arrow_up", "chevron_right"],
    keyboard_arrow_up: ["keyboard_arrow_down"],
    chevron_right: ["keyboard_arrow_down"],
    expand_more: ["expand_less"],
    expand_less: ["expand_more"],
    arrow_drop_down: ["arrow_drop_up"],
    arrow_drop_up: ["arrow_drop_down"],
  });

  SFLoaderPlugin.prototype.trackIconDescriptor = function (
    icon = "",
    attrs = {},
  ) {
    const normalizedIcon = String(icon || "").trim();
    let added = this.trackIconDescriptorOnly(normalizedIcon, attrs);
    const partners = Object.hasOwn(iconSwapPartners, normalizedIcon)
      ? iconSwapPartners[normalizedIcon]
      : [];
    partners.forEach((partner) => {
      added += this.trackIconDescriptorOnly(partner, attrs);
    });
    return added;
  };

  SFLoaderPlugin.prototype.trackIconDescriptorOnly = function (
    icon = "",
    attrs = {},
  ) {
    if (!this.isIconSubsetEnabled()) return 0;
    if (this.hasConfiguredIconSubset()) return 0;

    const normalizedIcon = String(icon || "").trim();
    if (!normalizedIcon) return 0;
    // A registered glyph (SF.icons.register, C151 point 6) is drawn from its
    // SVG; its name never goes to the font.
    if (registeredIcon(normalizedIcon)) return 0;

    const loadAttrs = this.getIconLoadAttrs(attrs);
    const descriptorKey = this.getLoadedIconDescriptorKey(
      normalizedIcon,
      loadAttrs,
    );
    if (!this.iconDescriptorStates) {
      this.iconDescriptorStates = new Map();
    }
    const knownDescriptor = this.iconDescriptorStates.get(descriptorKey);
    if (
      knownDescriptor ||
      this.loadedIcons.has(descriptorKey) ||
      this.isIconCoveredByManifest(normalizedIcon, loadAttrs)
    ) {
      return 0;
    }
    this.iconDescriptorStates.set(descriptorKey, {
      attrs: loadAttrs,
      icon: normalizedIcon,
      loading: false,
    });

    const isNewIcon = !this.uniqueIcons.has(normalizedIcon);
    const iconAttrs = isNewIcon
      ? new Map()
      : this.uniqueIcons.get(normalizedIcon);
    let hasNewAttrs = false;

    // The family goes in as the load key has it, the default one too: a name
    // drawn outlined and rounded on one page was held as rounded alone (an
    // unset type added nothing to the name's families), the outlined request
    // left it out and the outlined glyph drew its letters, reported as "no
    // icon" (content study Z1, 2026-11-16).
    Object.entries({ ...attrs, type: loadAttrs.type }).forEach(([key, value]) => {
      if (value == null || value === "") return;

      const normalizedValue = String(value).trim();
      if (!normalizedValue) return;

      if (!iconAttrs.has(key)) {
        iconAttrs.set(key, new Set());
        hasNewAttrs = true;
      }

      if (!iconAttrs.get(key).has(normalizedValue)) {
        iconAttrs.get(key).add(normalizedValue);
        hasNewAttrs = true;
      }
    });

    if (this.isIconCoveredByManifest(normalizedIcon, loadAttrs)) {
      iconAttrs.set("loading", true);
      this.uniqueIcons.set(normalizedIcon, iconAttrs);
      return 0;
    }

    if (!isNewIcon && !hasNewAttrs) {
      return 0;
    }

    iconAttrs.set("loading", false);
    this.uniqueIcons.set(normalizedIcon, iconAttrs);
    return 1;
  };

  // Icons a page knows it will draw before it draws them: the ones that come
  // with data, after the first request has gone. Each request returns one
  // whole accumulated font, so an icon found late costs a second font; one
  // declared here goes in the first request, tracked exactly as a scanned one
  // so the scan that finds it later sees it already asked for. Entries are
  // names or {icon, weight, filled, grade, opticalSize, type}.
  const normalizeIconPreloadEntries = (value) =>
    normalizeConfigList(value)
      .map((entry) => {
        if (typeof entry === "string") {
          return { icon: entry.trim(), attrs: {} };
        }
        if (!entry || typeof entry !== "object") return null;
        return {
          icon: String(entry.icon || entry.name || "").trim(),
          attrs: {
            weight: entry.weight,
            filled: isTruthyIconFlag(entry.filled ?? entry.fill)
              ? "1"
              : undefined,
            grade: entry.grade,
            "optical-size": entry.opticalSize ?? entry["optical-size"],
            type: entry.type,
          },
        };
      })
      .filter((entry) => entry?.icon);

  SFLoaderPlugin.prototype.trackIconPreload = function (entries = []) {
    let added = 0;
    normalizeIconPreloadEntries(entries).forEach(({ icon, attrs }) => {
      added += this.trackIconDescriptor(icon, {
        ...attrs,
        weight: attrs.weight ?? defaultIconWeight,
        type: this.normalizeIconType(attrs.type || this.getDefaultIconType()),
      });
    });
    return added;
  };

  SFLoaderPlugin.prototype.preloadIcons = function (entries = []) {
    if (!this.isIconSubsetEnabled()) return 0;

    const added = this.trackIconPreload(entries);
    if (added) {
      this.pendingIconScanCount += added;
      this.flushPendingIconScan();
    }
    return added;
  };

  SFLoaderPlugin.prototype.preloadConfiguredIcons = function () {
    if (iconFaceState(this).iconPreloadApplied) return 0;
    iconFaceState(this).iconPreloadApplied = true;

    return this.trackIconPreload(
      window.SF_BOOT_CONFIG?.icons?.preload ?? window.SF_ICON_PRELOAD,
    );
  };

  SFLoaderPlugin.prototype.getStaticIconDescriptorKey = function (
    icon = "",
    attrs = {},
  ) {
    const normalizedAttrs = Object.entries(attrs)
      .filter(([, value]) => value != null && value !== "")
      .map(([key, value]) => [key, String(value).trim()])
      .sort(([a], [b]) => a.localeCompare(b));

    return JSON.stringify([String(icon || "").trim(), normalizedAttrs]);
  };

  SFLoaderPlugin.prototype.getIconLoadAttrs = function (attrs = {}) {
    const normalized = {};

    ["weight", "filled", "grade", "optical-size", "type"].forEach((key) => {
      const value = attrs?.[key];
      if (value == null || value === "") {
        return;
      }

      normalized[key] = String(value).trim();
    });

    if (!normalized.weight) {
      normalized.weight = defaultIconWeight;
    }

    if (!normalized.type) {
      normalized.type = this.getDefaultIconType();
    }

    return normalized;
  };

  SFLoaderPlugin.prototype.getLoadedIconDescriptorKey = function (
    icon = "",
    attrs = {},
  ) {
    return this.getStaticIconDescriptorKey(icon, this.getIconLoadAttrs(attrs));
  };

  SFLoaderPlugin.prototype.getLoadedDescriptorKeysForIconState = function (
    icon = "",
    iconAttrs = new Map(),
  ) {
    const iconName = String(icon || "").trim();
    if (!iconName) {
      return [];
    }

    const weights = iconAttrs.get("weight");
    const fills = iconAttrs.get("filled");
    const grades = iconAttrs.get("grade");
    const types = iconAttrs.get("type");

    const weightValues =
      weights instanceof Set && weights.size
        ? [...weights].map((value) => String(value).trim()).filter(Boolean)
        : [defaultIconWeight];
    const fillValues =
      fills instanceof Set && fills.size
        ? [...fills].map((value) => String(value).trim()).filter(Boolean)
        : [""];
    const gradeValues =
      grades instanceof Set && grades.size
        ? [...grades].map((value) => String(value).trim()).filter(Boolean)
        : [""];
    const typeValues =
      types instanceof Set && types.size
        ? [...types]
            .map((value) => this.normalizeIconType(value))
            .filter(Boolean)
        : [this.getDefaultIconType()];

    const keys = new Set();

    weightValues.forEach((weight) => {
      fillValues.forEach((filled) => {
        gradeValues.forEach((grade) => {
          typeValues.forEach((type) => {
            keys.add(
              this.getLoadedIconDescriptorKey(iconName, {
                weight,
                filled,
                grade,
                type,
              }),
            );
          });
        });
      });
    });

    return [...keys];
  };

  SFLoaderPlugin.prototype.isTrackedIconLoaded = function (tracked, el = null) {
    if (!tracked?.icon) {
      return false;
    }
    if (registeredIcon(tracked.icon)) return true;

    const loadAttrs = this.getIconLoadAttrs(tracked.attrs);

    // An icon drawn in a face the page brought itself (a Docara example
    // frame) is loaded once that face is: see isIconDrawnByPageFace.
    if (!this.isIconSubsetEnabled()) {
      if (this.isLocalIconFontReady(loadAttrs.type)) return true;
      if (!el) return false;
      if (this.isIconDrawnByPageFace(el)) return true;
      // The local face was left unasked and this icon is set in a family
      // that is not an icon font the Loader can watch ("Acme Glyphs" beside
      // the page's own icon face): nothing more will settle for it, so it is
      // marked now, as it was when the local face settled (acceptance
      // 2026-12-08, round 2).
      if (this.isIconOutsideIconFaces(loadAttrs.type, el)) return true;
      this.demandLocalIconFont(loadAttrs.type, el);
      this.watchPageIconFaces();
      return false;
    }

    if (this.isIconCoveredByManifest(tracked.icon, loadAttrs)) {
      return true;
    }

    if (el && this.isIconDrawnByPageFace(el)) {
      return true;
    }
    if (el) this.watchPageIconFaces();

    const descriptorKey = this.getLoadedIconDescriptorKey(
      tracked.icon,
      tracked.attrs,
    );

    return this.loadedIcons.has(descriptorKey);
  };

  SFLoaderPlugin.prototype.getStaticIconElement = function (node) {
    const host =
      node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement || null;
    const iconElement = host?.classList?.contains("sf-icon")
      ? host
      : host?.closest?.(".sf-icon") || null;

    if (!iconElement || iconElement.nodeType !== Node.ELEMENT_NODE) return null;
    if (iconElement.tagName?.toLowerCase?.() === "sf-icon") return null;
    if (!iconElement.classList?.contains("sf-icon")) return null;
    if (iconElement.closest?.("sf-icon")) return null;
    if (this.shouldSkipNode(iconElement)) return null;

    return iconElement;
  };

  SFLoaderPlugin.prototype.isStaticIconLoadedStateCurrent = function (
    el,
    tracked,
  ) {
    if (!el || !tracked) return false;

    return (
      el.classList.contains("sf-icon-loaded") ===
      this.isTrackedIconLoaded(tracked, el)
    );
  };

  SFLoaderPlugin.prototype.syncTrackedStaticIconElement = function (
    el,
    tracked,
  ) {
    if (!el || !tracked || !this.staticIconDescriptorKeys) return;

    const nextKey = this.getLoadedIconDescriptorKey(
      tracked.icon,
      tracked.attrs,
    );

    const prevKey = this.staticIconDescriptorKeys.get(el);

    if (prevKey && prevKey !== nextKey && !this.isTrackedIconLoaded(tracked, el)) {
      el.classList.remove("sf-icon-loaded");
    }

    this.staticIconDescriptorKeys.set(el, nextKey);
    return prevKey !== nextKey;
  };

  SFLoaderPlugin.prototype.getTrackedIconAttrs = function (el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;

    const icon = String(el.getAttribute("icon") || "").trim();
    if (!icon) return null;

    const attrs = {};
    ["weight", "size", "grade", "optical-size", "type"].forEach((attr) => {
      const value = el.getAttribute(attr);
      if (value != null) {
        attrs[attr] = String(value).trim();
      }
    });

    if (el.hasAttribute("filled")) {
      const value = el.getAttribute("filled");
      if (isTruthyIconFlag(value)) {
        attrs.filled = "1";
      }
    }

    // sf-icon draws one family, outlined (smart.icon 1.2.0, icons study IC-4):
    // its type rounded and sharp are dated aliases of outlined, and the page
    // is scanned before the element upgrades and rewrites the attribute. Asked
    // for here, those families had no font to load and fell back to the old
    // Material Icons font with a console warning on every load. The class
    // markup families (.sf-icon-rounded, .sf-icon-shape) are untouched: a host
    // that ships their fonts (Docara) still draws them.
    attrs.type =
      el.localName === "sf-icon"
        ? "outlined"
        : this.normalizeIconType(attrs.type || this.getDefaultIconType());

    return { icon, attrs };
  };

  SFLoaderPlugin.prototype.getTrackedStaticIconAttrs = function (el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return null;
    if (!el.classList?.contains("sf-icon")) return null;
    if (el.closest?.("sf-icon")) return null;

    const icon = String(
      el.getAttribute("data-icon") || el.textContent || "",
    ).trim();
    markCustomGlyph(el, icon);
    markMirrorGlyph(el, icon);
    if (!icon) return null;

    const attrs = {
      weight: defaultIconWeight,
    };

    const sizeClass = Array.from(el.classList).find((className) =>
      className.startsWith("sf-icon--size-"),
    );
    if (sizeClass) {
      attrs.size = sizeClass.replace("sf-icon--size-", "").trim();
    }

    for (const [className, weight] of iconWeightClassMap.entries()) {
      if (el.classList.contains(className)) {
        attrs.weight = weight;
        break;
      }
    }

    for (const [className, type] of iconTypeClassMap.entries()) {
      if (el.classList.contains(className)) {
        attrs.type = type;
        break;
      }
    }

    const attrWeight =
      el.getAttribute("data-weight") ||
      el.getAttribute("weight") ||
      el.style?.getPropertyValue?.("--sf-icon--weight");
    if (attrWeight) {
      attrs.weight = String(attrWeight).trim();
    }

    const styleFill = String(
      el.style?.getPropertyValue?.("--sf-icon--fill") || "",
    ).trim();
    const isFilled =
      el.classList.contains("sf-icon--filled") ||
      el.classList.contains("sf-icon-filled") ||
      (el.hasAttribute("data-filled") &&
        isTruthyIconFlag(el.getAttribute("data-filled"))) ||
      (el.hasAttribute("filled") &&
        isTruthyIconFlag(el.getAttribute("filled"))) ||
      // An unset --sf-icon--fill reads as "", which the flag parser takes for
      // a bare attribute -- true -- so every static icon was tracked as
      // filled and the subset was asked for the FILL axis it never drew.
      (styleFill !== "" && isTruthyIconFlag(styleFill, false));

    if (isFilled) {
      attrs.filled = "1";
    }

    const attrType =
      el.getAttribute("data-type") ||
      el.getAttribute("type") ||
      el.style?.getPropertyValue?.("--sf-icon--type");
    if (attrType) {
      attrs.type = this.normalizeIconType(attrType);
    }

    return { icon, attrs };
  };

  SFLoaderPlugin.prototype.trackIconComponent = function (el) {
    if (!this.isIconSubsetEnabled()) return 0;

    const tracked = this.getTrackedStaticIconAttrs(el);
    if (!tracked) return 0;

    const didDescriptorChange = this.syncTrackedStaticIconElement(el, tracked);
    if (
      !didDescriptorChange &&
      this.isStaticIconLoadedStateCurrent(el, tracked)
    ) {
      return 0;
    }

    return this.trackIconDescriptor(tracked.icon, tracked.attrs);
  };

  SFLoaderPlugin.prototype.processStaticIconMutation = function (
    node,
    autoLoad = true,
  ) {
    if (!this.isIconSubsetEnabled()) {
      const localIcon = this.getStaticIconElement(node);
      if (!localIcon) return { handled: false, iconCount: 0 };
      this.syncStaticIconLoadedState(localIcon);
      return { handled: true, iconCount: 0 };
    }

    const iconElement = this.getStaticIconElement(node);
    if (!iconElement) {
      return { handled: false, iconCount: 0 };
    }

    const tracked = this.getTrackedStaticIconAttrs(iconElement);
    if (!tracked) {
      this.staticIconDescriptorKeys?.delete?.(iconElement);
      iconElement.classList.remove("sf-icon-loaded");
      return { handled: true, iconCount: 0 };
    }

    const iconCount = this.trackIconComponent(iconElement);

    if (autoLoad && iconCount > 0) {
      this.mutate(() => this.loadFonts());
      return { handled: true, iconCount };
    }

    this.syncStaticIconLoadedState(iconElement);

    return { handled: true, iconCount };
  };

  // Called straight from the mutation observer, ahead of its debounce: an
  // icon whose new name is not drawn by the font in place stops being marked
  // loaded, so it waits invisibly instead of spelling its name out.
  SFLoaderPlugin.prototype.holdChangedStaticIcon = function (node) {
    const el = this.getStaticIconElement(node);
    if (!el || !el.classList.contains("sf-icon-loaded")) return;
    const tracked = this.getTrackedStaticIconAttrs(el);
    if (!tracked || !this.isTrackedIconLoaded(tracked, el)) {
      el.classList.remove("sf-icon-loaded");
    }
  };

  // The other half, also straight from the observer (group build 17 L1,
  // View list register LV2-5): a class-markup icon that comes into the page,
  // or whose name changes, to a name the font in place already draws is
  // marked loaded at once. It waited for the observer's 100 ms debounce
  // unseen (a checked box's tick in sf-view-table: 102-126 ms measured, so
  // the table handed its ticks over with adoptStaticIcons to show them).
  // Only names the font is known to draw -- registered, in the manifest, in
  // the loaded descriptors, the local font in: nothing here reads a computed
  // style; any other name waits for the debounced scan as before.
  SFLoaderPlugin.prototype.isTrackedIconKnownDrawn = function (tracked) {
    if (!tracked?.icon) return false;
    if (registeredIcon(tracked.icon)) return true;
    const loadAttrs = this.getIconLoadAttrs(tracked.attrs);
    if (!this.isIconSubsetEnabled()) return this.isLocalIconFontReady(loadAttrs.type);
    if (this.isIconCoveredByManifest(tracked.icon, loadAttrs)) return true;
    return this.loadedIcons.has(this.getLoadedIconDescriptorKey(tracked.icon, tracked.attrs));
  };

  SFLoaderPlugin.prototype.showDrawnStaticIcon = function (node) {
    const el = this.getStaticIconElement(node);
    if (!el || el.classList.contains("sf-icon-loaded")) return false;
    const tracked = this.getTrackedStaticIconAttrs(el);
    if (!tracked || !this.isTrackedIconKnownDrawn(tracked)) return false;
    el.classList.add("sf-icon-loaded");
    checkIconGlyph(el);
    return true;
  };

  // The icons of an added subtree, the same way: the node itself when it is
  // one, else the glyphs below it (a live list by class, no selector walk).
  SFLoaderPlugin.prototype.showDrawnStaticIconsIn = function (node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return 0;
    if (node.classList?.contains("sf-icon")) return this.showDrawnStaticIcon(node) ? 1 : 0;
    const glyphs = node.getElementsByClassName?.("sf-icon");
    if (!glyphs?.length) return 0;
    let shown = 0;
    for (let index = 0; index < glyphs.length; index++) {
      if (this.showDrawnStaticIcon(glyphs[index])) shown += 1;
    }
    return shown;
  };

  SFLoaderPlugin.prototype.syncStaticIconLoadedState = function (root = null) {
    const host = root || document.body;
    if (!host) return;

    const updateLoadedClass = (el, shouldBeLoaded) => {
      const hasLoadedClass = el.classList.contains("sf-icon-loaded");
      if (hasLoadedClass === shouldBeLoaded) {
        return;
      }

      if (shouldBeLoaded) {
        el.classList.add("sf-icon-loaded");
        checkIconGlyph(el);
      } else {
        el.classList.remove("sf-icon-loaded");
      }
    };

    // Every icon is read first, then every class is set (DF-9): a read of an
    // icon's computed font (isIconDrawnByPageFace) after the class of the one
    // before it changed made the browser work out the page's styles again for
    // each icon of the scan.
    const decisions = [];
    const processNode = (el) => {
      if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
      if (el.tagName?.toLowerCase?.() === "sf-icon") return;
      if (el.closest?.("sf-icon")) return;
      if (!el.classList?.contains("sf-icon")) return;

      const tracked = this.getTrackedStaticIconAttrs(el);
      if (!tracked) {
        decisions.push([el, false]);
        return;
      }

      decisions.push([el, this.isTrackedIconLoaded(tracked, el)]);
    };

    this.isSyncingStaticIconState = true;
    try {
      if (host.nodeType === Node.ELEMENT_NODE) {
        processNode(host);
      }

      if (host.querySelectorAll) {
        host.querySelectorAll(".sf-icon").forEach(processNode);
      }

      decisions.forEach(([el, shouldBeLoaded]) => updateLoadedClass(el, shouldBeLoaded));
    } finally {
      this.isSyncingStaticIconState = false;
    }
  };

  // The class-markup glyphs a Smart element drew inside a
  // data-sf-observer="ignore" region (2026-11-11). The page scan and the
  // mutation observer pass such a region by, so a bare <i class="sf-icon">
  // there was never asked for and never marked sf-icon-loaded: it waited at
  // font-size 0 for good (an accordion's marker, a menu's icons, a badge's
  // glyph in a documentation example or a loader wrap). The element hands
  // them over after each drawing (smart-base); they are asked for like any
  // static icon and marked when their font is in, now or on the next
  // sf-icons-subset:ready. A glyph of an sf-icon element is its own.
  // Answers the number of new names asked for.
  SFLoaderPlugin.prototype.adoptStaticIcons = function (root = null) {
    if (!root?.querySelectorAll) return 0;
    const glyphs = [];
    const take = (el) => {
      if (!el || el.nodeType !== Node.ELEMENT_NODE) return;
      if (el.tagName?.toLowerCase?.() === "sf-icon") return;
      if (!el.classList?.contains("sf-icon")) return;
      if (el.closest?.("sf-icon")) return;
      glyphs.push(el);
    };
    take(root);
    root.querySelectorAll(".sf-icon").forEach(take);
    if (!glyphs.length) return 0;

    if (!iconFaceState(this).adoptedIconsPending) {
      iconFaceState(this).adoptedIconsPending = new Set();
      const settle = () => {
        const loaded = [];
        iconFaceState(this).adoptedIconsPending.forEach((el) => {
          if (!el.isConnected) {
            iconFaceState(this).adoptedIconsPending.delete(el);
            return;
          }
          const tracked = this.getTrackedStaticIconAttrs(el);
          if (!tracked) {
            iconFaceState(this).adoptedIconsPending.delete(el);
            return;
          }
          if (this.isTrackedIconLoaded(tracked, el)) loaded.push(el);
        });
        loaded.forEach((el) => {
          el.classList.add("sf-icon-loaded");
          checkIconGlyph(el);
          iconFaceState(this).adoptedIconsPending.delete(el);
        });
      };
      window.addEventListener("sf-icons-subset:ready", settle);
    }

    // Read every glyph, then set the classes (as syncStaticIconLoadedState).
    let added = 0;
    const states = glyphs.map((el) => {
      const tracked = this.getTrackedStaticIconAttrs(el);
      if (!tracked) return null;
      if (this.isIconSubsetEnabled()) {
        added += this.trackIconDescriptor(tracked.icon, tracked.attrs);
      }
      return this.isTrackedIconLoaded(tracked, el);
    });
    glyphs.forEach((el, index) => {
      const loaded = states[index];
      if (loaded === null) {
        el.classList.remove("sf-icon-loaded");
        iconFaceState(this).adoptedIconsPending.delete(el);
      } else if (loaded) {
        el.classList.add("sf-icon-loaded");
        checkIconGlyph(el);
        iconFaceState(this).adoptedIconsPending.delete(el);
      } else {
        // A glyph whose new name the font in place does not draw waits
        // unseen, as holdChangedStaticIcon makes a page icon wait.
        el.classList.remove("sf-icon-loaded");
        iconFaceState(this).adoptedIconsPending.add(el);
      }
    });
    if (added > 0) this.mutate(() => this.loadFonts());
    return added;
  };

  SFLoaderPlugin.prototype.scanStaticIcons = function (
    root = null,
    autoLoad = true,
  ) {
    const host =
      root?.nodeType === Node.ELEMENT_NODE
        ? root
        : root?.parentElement || document.body;

    if (!host) {
      return { iconCount: 0 };
    }

    if (this.shouldSkipNode(host)) {
      return { iconCount: 0 };
    }

    if (!this.isIconSubsetEnabled()) {
      // Ask for the default family now: an <sf-icon> drawn before this scan
      // waits on the ready event this wait sends.
      this.isLocalIconFontReady(this.getDefaultIconType());
      this.syncStaticIconLoadedState(host);
      return { iconCount: 0 };
    }

    if (this.hasConfiguredIconSubset()) {
      this.syncStaticIconLoadedState(host);
      return { iconCount: 0 };
    }

    let iconItemCount = 0;
    const processNode = (el) => {
      if (!el || el.nodeType !== Node.ELEMENT_NODE || this.shouldSkipNode(el)) {
        return;
      }
      iconItemCount += this.trackIconComponent(el);
    };

    if (host.nodeType === Node.ELEMENT_NODE) {
      processNode(host);
    }

    if (host.querySelectorAll) {
      host.querySelectorAll(".sf-icon").forEach(processNode);
    }
    const result = { iconCount: iconItemCount };

    if (autoLoad && iconItemCount > 0) {
      this.mutate(() => this.loadFonts());
      return result;
    }

    this.syncStaticIconLoadedState(host);

    return result;
  };

  SFLoaderPlugin.prototype.trackIconElement = function (el) {
    if (!this.isIconSubsetEnabled()) return 0;

    const tracked = this.getTrackedIconAttrs(el);
    if (!tracked) return 0;

    return this.trackIconDescriptor(tracked.icon, tracked.attrs);
  };

  SFLoaderPlugin.prototype.trackPendingIconScan = function (scanResult = {}) {
    if (!this.isIconSubsetEnabled()) return 0;

    const iconCount = Number(scanResult.iconCount || 0);
    if (iconCount > 0) {
      this.pendingIconScanCount += iconCount;
    }
    return iconCount;
  };

  SFLoaderPlugin.prototype.markManifestIconsAsLoaded = function (
    manifest = {},
  ) {
    if (!manifest || typeof manifest !== "object") return false;

    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    if (!icons.length) return false;

    const loadedDescriptorKeys = new Set(this.loadedIcons);
    const manifestType = this.getIconManifestType(manifest);
    const weightAxis = this.getManifestAxis(manifest, "wght");
    const fillAxis = this.getManifestAxis(manifest, "FILL");

    const weights = Array.isArray(weightAxis?.values)
      ? weightAxis.values
      : weightAxis?.value
        ? [weightAxis.value]
        : [400];
    const fills = Array.isArray(fillAxis?.values)
      ? fillAxis.values
      : fillAxis?.value
        ? [fillAxis.value]
        : [""];

    icons.forEach((icon) => {
      weights.forEach((weight) => {
        fills.forEach((filled) => {
          loadedDescriptorKeys.add(
            this.getLoadedIconDescriptorKey(icon, {
              weight,
              filled,
              type: manifestType,
            }),
          );
        });
      });
    });

    this.loadedIcons = loadedDescriptorKeys;
    return true;
  };

  SFLoaderPlugin.prototype.flushPendingIconScan = function ({
    defer = false,
  } = {}) {
    if (!this.isIconSubsetEnabled()) return false;

    const iconCount = this.pendingIconScanCount;

    if (!iconCount) {
      return false;
    }

    if (defer) {
      // Deferred, not dropped. The caller defers when the same batch of
      // mutations also loads modules, so the fetch waits for them -- but the
      // count stayed pending and nothing flushed it afterwards, so a glyph that
      // appeared alongside a new component never arrived at all. Entering a mode
      // that draws both at once is exactly that: the handles, the eyes and the
      // arrows stayed blank squares until some later, unrelated mutation
      // happened to flush them, and usually none did.
      if (!this.pendingIconFlushQueued) {
        this.pendingIconFlushQueued = true;
        this.mutate(() => {
          this.pendingIconFlushQueued = false;
          this.flushPendingIconScan();
        });
      }
      return false;
    }

    this.pendingIconScanCount = 0;
    this.mutate(() => this.loadFonts());
    return true;
  };

  SFLoaderPlugin.prototype.handleCustomElementScanResult = function (
    scanResult = {},
    autoLoad = true,
  ) {
    const normalized = {
      ...scanResult,
      keys: Array.isArray(scanResult.keys) ? scanResult.keys : [],
      count: Number(scanResult.count || 0),
      iconCount: Number(scanResult.iconCount || 0),
    };

    if (!autoLoad) {
      return normalized;
    }

    if (normalized.count > 0) {
      this.mutate(() => this.getLoader(this.module, true));
    }

    if (this.isIconSubsetEnabled() && normalized.iconCount > 0) {
      this.mutate(() => this.loadFonts());
    }

    return normalized;
  };

  SFLoaderPlugin.prototype.getIconSubsetHost = function () {
    return (
      window.SF_BOOT_CONFIG?.icons?.subsetHost ||
      window.SF_ICON_SUBSET_HOST ||
      "https://icons.simai.io"
      // 'http://127.0.0.1:3189'
    );
  };

  SFLoaderPlugin.prototype.decodeIconManifestHeader = function (
    manifestRaw = "",
  ) {
    if (!manifestRaw) return null;

    try {
      return JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(
            atob(manifestRaw.replace(/-/g, "+").replace(/_/g, "/")),
            (char) => char.charCodeAt(0),
          ),
        ),
      );
    } catch (error) {
      console.warn("SFLoader icon manifest decode failed", error);
      return null;
    }
  };

  SFLoaderPlugin.prototype.getStoredIconManifest = function (type = "") {
    const raw = pageStorage().getItem(this.getIconManifestStorageKey(type));

    if (!raw) return null;

    try {
      const manifest = JSON.parse(raw);
      return manifest && typeof manifest === "object" ? manifest : null;
    } catch (error) {
      console.warn("SFLoader icon manifest cache parse failed", error);
      return null;
    }
  };

  SFLoaderPlugin.prototype.getIconManifestFontFamily = function (
    manifest = {},
  ) {
    return iconManifestFontFamily(manifest);
  };

  SFLoaderPlugin.prototype.getIconManifestType = function (manifest = {}) {
    return this.normalizeIconType(iconManifestType(manifest));
  };

  SFLoaderPlugin.prototype.getIconSubsetSelector = function (manifest = {}) {
    return iconSubsetSelector(this.getIconManifestType(manifest));
  };

  SFLoaderPlugin.prototype.getIconFallbackFontUrl = function (type = "") {
    const fallbackFonts =
      window.SF_BOOT_CONFIG?.icons?.fallbackFonts ||
      window.SF_ICON_FALLBACK_FONTS ||
      {};
    const normalizedType = this.normalizeIconType(type);
    const configuredUrl =
      fallbackFonts[normalizedType] ||
      fallbackFonts.outlined ||
      window.SF_BOOT_CONFIG?.icons?.fallbackFontUrl ||
      window.SF_ICON_FALLBACK_FONT_URL;

    if (configuredUrl) {
      return configuredUrl;
    }

    const file = iconFallbackFontFiles[normalizedType]?.file;
    const root = String(window.sfPath || "").replace(/\/+$/, "");
    if (!file || !root) {
      return "";
    }

    return `${root}/component/icons/fonts/${file}`;
  };

  SFLoaderPlugin.prototype.buildIconFallbackCss = function (options = {}) {
    const type = this.normalizeIconType(
      options.type || this.getDefaultIconType(),
    );
    const url = this.getIconFallbackFontUrl(type);
    const fallbackFont = iconFallbackFontFiles[type];
    if (!url || !fallbackFont) {
      return "";
    }
    const selector = this.getIconSubsetSelector({
      type,
      family: fallbackFont.family,
    });

    return (
      `@font-face {\n` +
      `  font-family: '${fallbackFont.family}';\n` +
      `  src: url('${url}') format('${fallbackFont.format}');\n` +
      `  font-style: normal;\n` +
      `  font-weight: ${fallbackFont.weight};\n` +
      `  font-display: block;\n` +
      `}\n\n` +
      `${selector} {\n` +
      `  --sf-icon--font-family: '${fallbackFont.family}';\n` +
      `  font-family: '${fallbackFont.family}';\n` +
      `  font-feature-settings: 'liga';\n` +
      `  font-variation-settings: ` +
      `${ICON_FILL_AXIS}, ` +
      `'GRAD' var(--sf-icon--grade, 0), ` +
      `'opsz' var(--sf-icon--optical-size, 24);\n` +
      `}\n`
    );
  };

  // R074 D-A: the full font is loaded off to the side before its stylesheet
  // goes in. The fallback rule sets every icon of the family in the full
  // face; put in while that face was still on its way, it blanked every icon
  // the subset already drew (font-display: block) until the ~420 KB file
  // arrived, 2.3 s on a slow network. The face is fetched with the FontFace
  // API, joins document.fonts once its file is in, and the stylesheet that
  // follows carries no @font-face of its own. One load per family, shared by
  // the prefetch (loadIconSubsetFamily) and every fallback; a failed load is
  // forgotten, so the next fallback tries again (and the CSS face meanwhile).
  SFLoaderPlugin.prototype.loadIconFallbackFace = function (type = "") {
    const normalizedType = this.normalizeIconType(
      type || this.getDefaultIconType(),
    );
    if (!iconFaceState(this).iconFallbackFaceLoads) iconFaceState(this).iconFallbackFaceLoads = new Map();
    if (iconFaceState(this).iconFallbackFaceLoads.has(normalizedType)) {
      return iconFaceState(this).iconFallbackFaceLoads.get(normalizedType);
    }
    if (!this.canPreloadIconFontFaces()) return Promise.resolve(null);
    const cssText = this.buildIconFallbackCss({ type: normalizedType });
    const parsed = this.parseIconFontFaceBlocks(cssText);
    if (!parsed.length) return Promise.resolve(null);
    const faces = parsed.map(
      ({ family, src, descriptors }) =>
        new window.FontFace(family, src, descriptors),
    );
    const load = Promise.all(faces.map((face) => face.load()))
      .then(() => ({
        faces,
        url: this.getIconFallbackFontUrl(normalizedType),
        cssText: cssText.replace(/@font-face\s*{[^}]*}\s*/gim, "").trim(),
      }))
      .catch((error) => {
        iconFaceState(this).iconFallbackFaceLoads?.delete(normalizedType);
        console.warn("SFLoader icon fallback font failed to load", error);
        return null;
      });
    iconFaceState(this).iconFallbackFaceLoads.set(normalizedType, load);
    return load;
  };

  SFLoaderPlugin.prototype.applyIconFontFallback = async function (
    options = {},
  ) {
    const icons = Array.isArray(options.icons) ? options.icons : [];
    const type = this.normalizeIconType(
      options.type || this.getDefaultIconType(),
    );
    const fallbackStyle = () =>
      document.querySelector(`style[data-sf-icons-fallback="${type}"]`);
    let prev = fallbackStyle();
    let preloaded = null;
    if (!prev) {
      preloaded = await this.loadIconFallbackFace(type);
      prev = fallbackStyle();
      // The request that timed out answered while the full font was on its
      // way: its subset draws every name, the full font is not needed.
      const generation = Number(options.generation) || 0;
      if (
        !prev &&
        generation &&
        (iconFaceState(this).iconSubsetAppliedGenerations?.get(type) || 0) >= generation
      ) {
        return true;
      }
    }
    if (prev) {
      // The full font already draws this family: it stays as it is. Writing
      // its stylesheet again would make a new face, and every icon it draws
      // would go blank until that face loaded (R074: each name that turns up
      // while the service is slow comes here).
      if (icons.length) {
        const named = new Set(
          String(prev.getAttribute("data-sf-icons-fallback-icons") || "")
            .split(",")
            .filter(Boolean),
        );
        icons.forEach((icon) => named.add(icon));
        prev.setAttribute("data-sf-icons-fallback-icons", [...named].join(","));
      }
    } else {
      const style = document.createElement("style");
      style.setAttribute("data-sf-icons-fallback", type);
      if (icons.length) {
        style.setAttribute("data-sf-icons-fallback-icons", icons.join(","));
      }
      style.setAttribute(
        "data-sf-icons-fallback-url",
        this.getIconFallbackFontUrl(type),
      );
      const family = iconFallbackFontFiles[type]?.family;
      if (preloaded) {
        preloaded.faces.forEach((face) => document.fonts.add(face));
        // The faces stay in document.fonts when the subset takes over
        // (the style alone leaves): a later fallback reuses them as they are.
        style.textContent = preloaded.cssText;
        // The face the browser matches for the family is the loaded one; a
        // same-URL CSS face (the icons stylesheet declares one) is loaded too,
        // from the cache, so no icon waits on it after the rule goes in.
        if (family && icons.length) {
          await Promise.resolve(
            document.fonts?.load?.(`400 16px "${family}"`, icons.join(" ")),
          ).catch(() => {});
        }
        if (fallbackStyle()) return this.applyIconFontFallback(options);
      } else {
        style.textContent = this.buildIconFallbackCss({ type });
      }
      if (!style.textContent) {
        return false;
      }
      document.head.appendChild(style);
      // No FontFace API, or the face failed: the CSS face is asked for at
      // once (an icon at font-size 0 may not make the browser fetch it).
      if (!preloaded && family && icons.length) {
        document.fonts
          ?.load?.(`400 16px "${family}"`, icons.join(" "))
          ?.catch?.(() => {});
      }
    }

    const loadedDescriptorKeys = new Set(this.loadedIcons);
    icons.forEach((icon) => {
      const iconAttrs = this.uniqueIcons.has(icon)
        ? this.uniqueIcons.get(icon)
        : new Map();
      iconAttrs.set("loading", true);
      this.uniqueIcons.set(icon, iconAttrs);
      this.getLoadedDescriptorKeysForIconState(icon, iconAttrs).forEach((key) =>
        loadedDescriptorKeys.add(key),
      );
    });
    this.loadedIcons = loadedDescriptorKeys;
    this.iconSubsetPending = false;
    this.iconSubsetReady = true;
    this.iconFontReady = true;
    this.liftIconSubsetPending();
    document.body?.classList?.add("sf-icons-loaded");
    this.syncStaticIconLoadedState();

    const warningKey = `fallback:${type}`;
    if (!this.iconSubsetWarnings?.has(warningKey)) {
      this.iconSubsetWarnings?.add(warningKey);
      console.warn("SFLoader icon subset font fallback applied", {
        type,
        icons,
        reason: options.reason || null,
        url: this.getIconFallbackFontUrl(type),
      });
    }

    window.dispatchEvent(
      new CustomEvent("sf-icons-subset:ready", {
        detail: {
          icons: new Set(icons),
          weights: [],
          loader: this,
          fallback: true,
        },
      }),
    );

    return true;
  };

  SFLoaderPlugin.prototype.buildIconSubsetCssFromManifest = function (
    manifest = {},
  ) {
    const { cssText, family, weights } = iconSubsetCssFromManifest(manifest);
    return cssText ? { cssText, weights } : { cssText: "", family, weights };
  };

  SFLoaderPlugin.prototype.applyIconManifest = function (
    manifest = {},
    options = {},
  ) {
    if (!this.isIconSubsetEnabled()) return false;

    if (!manifest || typeof manifest !== "object") return false;
    const { cssText: builtCssText, weights } =
      this.buildIconSubsetCssFromManifest(manifest);
    // A stylesheet handed in reads the public fill first too (DEV TG-2).
    const cssText = publicIconFillAxis(options.cssText || builtCssText);
    if (!cssText) return false;

    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    const type = this.getIconManifestType(manifest);
    let prev = document.querySelector(
      `style[data-sf-icons-subset-family="${type}"]`,
    );
    // The core runtime already wrote this manifest's stylesheet at boot
    // (icon-subset-memory.js): it is adopted as it stands, so its face, loaded
    // or on its way, is the one the page keeps drawing with.
    const adopted =
      options.fromCache &&
      prev?.hasAttribute("data-sf-icons-remembered") &&
      prev.getAttribute("data-sf-icons-subset-hash") ===
        String(manifest.hash || "") &&
      prev.getAttribute("data-sf-icons-subset") === icons.join(",")
        ? prev
        : null;
    if (adopted) prev = null;
    const style = adopted || document.createElement("style");
    style.setAttribute("data-sf-icons-subset", icons.join(","));
    style.setAttribute("data-sf-icons-subset-family", type);
    if (manifest.hash) {
      style.setAttribute("data-sf-icons-subset-hash", manifest.hash);
    }
    this.setIconManifestForType(type, manifest);
    this.markManifestIconsAsLoaded(manifest);
    this.iconSubsetPending = true;
    this.iconSubsetReady = false;

    const verify = () =>
      Array.isArray(manifest.fonts) && manifest.fonts.length
        ? this.verifyIconManifestFonts(manifest, { icons, weights })
        : this.verifyIconCssFonts(cssText, { icons });
    let fontVerification;
    if (adopted) {
      // R078: the core runtime fetches a remembered face off the document's
      // load (icon-subset-memory.js) and hands its promise over on the
      // style. It is awaited before the check, and, like a subset request,
      // for no longer than the deadline: a held icon host then draws from the
      // full font instead of leaving every icon blank until it answers.
      const ready = adopted.sfIconFacesReady;
      if (ready && typeof ready.then === "function") {
        const deadlineMs = Math.max(0, Number(this.iconSubsetDeadlineMs) || 0);
        let timer = 0;
        fontVerification = Promise.race([
          ready,
          new Promise((resolve, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  new Error(
                    `remembered icon subset font not loaded after ${deadlineMs} ms`,
                  ),
                ),
              deadlineMs,
            );
          }),
        ])
          .finally(() => clearTimeout(timer))
          .then(verify);
      } else {
        fontVerification = verify();
      }
    } else if (prev && this.canPreloadIconFontFaces()) {
      // A subset that already drew: load the grown face first, then swap.
      fontVerification = this.preloadIconFontFaces(cssText).then(
        (preloaded) => {
          style.textContent = preloaded ? preloaded.cssText : cssText;
          if (preloaded) style.sfIconFontFaces = preloaded.faces;
          document.head.appendChild(style);
          return verify();
        },
      );
    } else {
      style.textContent = cssText;
      document.head.appendChild(style);
      fontVerification = verify();
    }
    this.iconSubsetPromise = fontVerification
      .then(async () => {
        this.ensureConfiguredIconSubsetState({ forceLoaded: true });
        icons.forEach((icon) => {
          const iconAttrs = this.uniqueIcons.has(icon)
            ? this.uniqueIcons.get(icon)
            : new Map();
          const keepDirtyState = iconAttrs.get("loading") === false;

          if (!keepDirtyState) {
            iconAttrs.set("loading", true);
          }

          if (weights.length) {
            if (!iconAttrs.has("weight")) {
              iconAttrs.set("weight", new Set());
            }

            weights.forEach((weight) => {
              iconAttrs.get("weight").add(String(weight));
            });
          }

          this.uniqueIcons.set(icon, iconAttrs);
        });

        const loadedDescriptorKeys = new Set(this.loadedIcons);
        icons.forEach((icon) => {
          const iconAttrs = this.uniqueIcons.get(icon);
          this.getLoadedDescriptorKeysForIconState(icon, iconAttrs).forEach(
            (key) => loadedDescriptorKeys.add(key),
          );
        });
        this.loadedIcons = loadedDescriptorKeys;
        this.iconSubsetPending = false;
        this.iconSubsetReady = true;
        this.liftIconSubsetPending();

        await new Promise((resolve) => requestAnimationFrame(resolve));
        await new Promise((resolve) => requestAnimationFrame(resolve));

        if (prev) {
          this.retireIconSubsetStyle(prev);
        }

        window.dispatchEvent(
          new CustomEvent("sf-icons-subset:ready", {
            detail: {
              icons: new Set(icons),
              weights,
              loader: this,
              fromCache: !!options.fromCache,
            },
          }),
        );
        this.syncStaticIconLoadedState();
      })
      .catch((error) => {
        this.iconSubsetPending = false;
        this.iconSubsetReady = false;
        this.setIconManifestForType(type, null);
        this.retireIconSubsetStyle(style);
        safeRemoveItem?.(this.getIconManifestStorageKey(type));
        console.warn("SFLoader cached icon manifest failed", error);
        this.applyIconFontFallback({
          icons,
          type: this.getIconManifestType(manifest),
          reason: error,
        });
        if (!options.fromCache) {
          void this.loadFonts();
        }
      })
      .finally(() => {
        const needsReload = this.iconSubsetNeedsReload;
        this.iconSubsetNeedsReload = false;
        this.iconSubsetPromise = null;

        if (needsReload) {
          void this.loadFonts();
        }
      });

    return true;
  };

  SFLoaderPlugin.prototype.verifyIconManifestFonts = async function (
    manifest = {},
    options = {},
  ) {
    if (!this.isIconSubsetEnabled()) {
      return false;
    }

    const icons =
      options.icons || (Array.isArray(manifest.icons) ? manifest.icons : []);
    const fonts = Array.isArray(manifest.fonts) ? manifest.fonts : [];

    if (!icons.length || !fonts.length) {
      throw new Error("Icon manifest has no icons or fonts");
    }

    if (!document.fonts?.load) {
      return true;
    }

    const family = this.getIconManifestFontFamily(manifest);
    const sampleText = icons.join(" ");

    await new Promise((resolve) => requestAnimationFrame(resolve));

    const results = await Promise.all(
      fonts.map((font) => {
        const weight = normalizeIconFontLoadWeight(
          font.weight || manifest.axes?.wght?.value || defaultIconWeight,
        );
        return document.fonts.load(`${weight} 16px "${family}"`, sampleText);
      }),
    );

    const loadedCount = results.reduce(
      (sum, fontFaces) => sum + fontFaces.length,
      0,
    );

    if (!loadedCount) {
      throw new Error("Icon manifest fonts were not loaded");
    }

    // The face is loaded (document.fonts.load above); document.fonts.ready
    // would wait for every other font of the page as well (R074).
    return true;
  };

  SFLoaderPlugin.prototype.extractIconFontFacesFromCss = function (
    cssText = "",
  ) {
    const fontFaces = [];
    const blocks = String(cssText || "").match(/@font-face\s*{[^}]*}/gim) || [];

    blocks.forEach((block) => {
      const familyMatch = block.match(
        /font-family\s*:\s*['"]?([^;'"}]+)['"]?/i,
      );
      const weightMatch = block.match(/font-weight\s*:\s*([^;]+)/i);
      const family = familyMatch?.[1]?.trim();

      if (!family) {
        return;
      }

      fontFaces.push({
        family,
        weight: weightMatch?.[1]?.trim() || defaultIconWeight,
      });
    });

    return fontFaces;
  };

  SFLoaderPlugin.prototype.extractIconFontFaceCss = function (cssText = "") {
    return (String(cssText || "").match(/@font-face\s*{[^}]*}/gim) || []).join(
      "\n",
    );
  };

  // A grown subset replaces the face every icon on the page draws with. Put
  // in as a CSS rule, the new face shadows the old one while its file is on
  // the way, and with font-display: block every icon that already showed goes
  // blank until it arrives. The grown face is loaded off to the side with the
  // FontFace API first and joins document.fonts only once its file is in; the
  // stylesheet that follows carries no @font-face of its own. The faces ride
  // on the style element, a DOM node every bundle's copy of this module sees,
  // so whoever retires the style retires its faces too.
  SFLoaderPlugin.prototype.parseIconFontFaceBlocks = function (cssText = "") {
    const blocks = String(cssText || "").match(/@font-face\s*{[^}]*}/gim) || [];
    return blocks
      .map((block) => {
        const read = (name) =>
          block.match(new RegExp(`(?:^|[;{\\s])${name}\\s*:\\s*([^;}]+)`, "i"))?.[1]?.trim() || "";
        const family = read("font-family").replace(/^['"]|['"]$/g, "");
        const src = read("src");
        if (!family || !src) return null;
        const descriptors = {};
        const weight = read("font-weight");
        const style = read("font-style");
        const display = read("font-display");
        const unicodeRange = read("unicode-range");
        if (weight) descriptors.weight = weight;
        if (style) descriptors.style = style;
        if (display) descriptors.display = display;
        if (unicodeRange) descriptors.unicodeRange = unicodeRange;
        return { family, src, descriptors };
      })
      .filter(Boolean);
  };

  SFLoaderPlugin.prototype.canPreloadIconFontFaces = function () {
    return (
      typeof window.FontFace === "function" &&
      typeof document.fonts?.add === "function"
    );
  };

  // Loads every @font-face of cssText as a FontFace, adds the loaded faces to
  // document.fonts and returns the stylesheet without its @font-face blocks.
  // Returns null when there is nothing to preload or no FontFace API; throws
  // when a face fails to load, as the CSS face would have.
  SFLoaderPlugin.prototype.preloadIconFontFaces = async function (
    cssText = "",
  ) {
    if (!this.canPreloadIconFontFaces()) return null;
    const parsed = this.parseIconFontFaceBlocks(cssText);
    if (!parsed.length) return null;
    const faces = parsed.map(
      ({ family, src, descriptors }) =>
        new window.FontFace(family, src, descriptors),
    );
    await Promise.all(faces.map((face) => face.load()));
    faces.forEach((face) => document.fonts.add(face));
    return {
      faces,
      cssText: String(cssText || "")
        .replace(/@font-face\s*{[^}]*}\s*/gim, "")
        .trim(),
    };
  };

  SFLoaderPlugin.prototype.retireIconSubsetStyle = function (style) {
    if (!style) return;
    const faces = Array.isArray(style.sfIconFontFaces)
      ? style.sfIconFontFaces
      : [];
    faces.forEach((face) => document.fonts?.delete?.(face));
    style.sfIconFontFaces = null;
    style.remove?.();
  };

  SFLoaderPlugin.prototype.verifyIconCssFonts = async function (
    cssText = "",
    options = {},
  ) {
    if (!this.isIconSubsetEnabled()) {
      return false;
    }

    if (!document.fonts?.load) {
      return true;
    }

    const icons = options.icons || [];
    const sampleText = Array.isArray(icons)
      ? icons.join(" ")
      : String(icons || "");
    const fontFaces = this.extractIconFontFacesFromCss(cssText);

    if (!fontFaces.length || !sampleText) {
      return true;
    }

    await new Promise((resolve) => requestAnimationFrame(resolve));

    const results = await Promise.all(
      fontFaces.map(({ family, weight }) =>
        document.fonts.load(
          `${normalizeIconFontLoadWeight(weight)} 16px "${family}"`,
          sampleText,
        ),
      ),
    );

    const loadedCount = results.reduce(
      (sum, fontFaceList) => sum + fontFaceList.length,
      0,
    );

    if (!loadedCount) {
      throw new Error("Icon subset CSS fonts were not loaded");
    }

    // The face is loaded (document.fonts.load above); document.fonts.ready
    // would wait for every other font of the page as well (R074).
    return true;
  };

  SFLoaderPlugin.prototype.isIconSubsetRemembered = function () {
    return isIconSubsetRemembered(window.SF_BOOT_CONFIG);
  };

  SFLoaderPlugin.prototype.restoreIconManifestFromCache = function () {
    if (!this.isIconSubsetEnabled()) return false;
    if (!this.isIconSubsetRemembered()) {
      ["outlined", "rounded", "sharp"].forEach((type) =>
        safeRemoveItem?.(this.getIconManifestStorageKey(type)),
      );
      return false;
    }

    const currentDefaultType = this.getIconSubsetRequestConfig().defaultType;
    const manifest = this.getStoredIconManifest(currentDefaultType);
    if (!manifest) return false;

    // Only a manifest whose font files are on the configured subset host,
    // with plain icon names, is used again (icon-subset-memory.js).
    const manifestType = this.getIconManifestType(manifest);
    if (
      manifestType !== currentDefaultType ||
      !isRememberedIconSubsetUsable(manifest, {
        hostOrigin: iconSubsetHostOrigin(
          this.getIconSubsetHost(),
          document.baseURI,
        ),
        type: currentDefaultType,
      }) ||
      !this.isManifestCoveredByConfiguredSubset(manifest)
    ) {
      safeRemoveItem?.(this.getIconManifestStorageKey(currentDefaultType));
      this.setIconManifestForType(currentDefaultType, null);
      return false;
    }

    return this.applyIconManifest(manifest, { fromCache: true });
  };

  SFLoaderPlugin.prototype.getIconSubsetRequestConfig = function () {
    const accumulate = window.SF_BOOT_CONFIG?.icons?.accumulate === true;

    if (!this.isIconSubsetEnabled()) {
      return {
        icons: [],
        weights: new Set(),
        fill: false,
        types: new Set(),
        defaultType: this.getDefaultIconType(),
        accumulate,
      };
    }

    const configured = this.getConfiguredIconSubsetConfig();
    if (configured) {
      this.ensureConfiguredIconSubsetState();
      return {
        icons: configured.icons,
        weights: configured.weights,
        fill: configured.fill,
        grade: configured.grade,
        opticalSize: configured.opticalSize,
        types: configured.types,
        defaultType: configured.defaultType,
        accumulate,
      };
    }

    const icons = [...this.uniqueIcons.keys()];
    const weights = new Set();
    const types = new Set();
    let fill = false;
    const grades = new Set();
    const opticalSizes = new Set();
    const defaultType = this.getDefaultIconType();

    this.uniqueIcons.forEach((attrs) => {
      const weight = attrs.get("weight");
      const filled = attrs.get("filled");
      const grade = attrs.get("grade");
      const opticalSize = attrs.get("optical-size");
      const type = attrs.get("type");

      if (filled) {
        fill = true;
      }

      if (type) {
        const normalizedTypes =
          type instanceof Set || Array.isArray(type) ? type : [type];

        normalizedTypes.forEach((item) => {
          const normalizedType = this.normalizeIconType(item);
          if (normalizedType !== defaultType) {
            types.add(normalizedType);
          }
        });
      }

      if (!weight) {
        if (grade instanceof Set || Array.isArray(grade)) {
          grade.forEach((item) => grades.add(String(item)));
        } else if (grade) {
          grades.add(String(grade));
        }
        if (opticalSize instanceof Set || Array.isArray(opticalSize)) {
          opticalSize.forEach((item) => opticalSizes.add(String(item)));
        } else if (opticalSize) {
          opticalSizes.add(String(opticalSize));
        }
        return;
      }

      if (weight instanceof Set || Array.isArray(weight)) {
        weight.forEach((item) => weights.add(String(item)));
      } else {
        weights.add(String(weight));
      }

      if (grade instanceof Set || Array.isArray(grade)) {
        grade.forEach((item) => grades.add(String(item)));
      } else if (grade) {
        grades.add(String(grade));
      }
      if (opticalSize instanceof Set || Array.isArray(opticalSize)) {
        opticalSize.forEach((item) => opticalSizes.add(String(item)));
      } else if (opticalSize) {
        opticalSizes.add(String(opticalSize));
      }
    });

    return {
      icons,
      weights,
      fill,
      grade: grades.size ? [...grades].join(",") : "",
      opticalSize: opticalSizes.size ? [...opticalSizes].join(",") : "",
      types,
      defaultType,
      accumulate,
    };
  };

  SFLoaderPlugin.prototype.bootstrapConfiguredIconSubset = function () {
    if (!this.isIconSubsetEnabled()) return false;
    if (!this.hasConfiguredIconSubset()) return false;

    this.ensureConfiguredIconSubsetState();

    if (
      this.iconSubsetPending ||
      this.iconSubsetReady ||
      this.iconSubsetPromise
    ) {
      return true;
    }

    this.mutate(() => this.loadFonts());
    return true;
  };

  SFLoaderPlugin.prototype.getIconSubsetRequestConfigs = function () {
    const baseConfig = this.getIconSubsetRequestConfig();
    const configs = new Map();
    const getConfig = (type) => {
      const normalizedType = this.normalizeIconType(type);
      if (!configs.has(normalizedType)) {
        configs.set(normalizedType, {
          accumulate: baseConfig.accumulate,
          defaultType: normalizedType,
          fill: false,
          grade: new Set(),
          opticalSize: new Set(),
          icons: new Set(),
          weights: new Set(),
        });
      }
      return configs.get(normalizedType);
    };

    this.uniqueIcons.forEach((attrs, icon) => {
      const rawTypes = attrs.get("type");
      const types = rawTypes instanceof Set || Array.isArray(rawTypes)
        ? [...rawTypes]
        : [rawTypes || baseConfig.defaultType];
      const rawWeights = attrs.get("weight");
      const weights = rawWeights instanceof Set || Array.isArray(rawWeights)
        ? [...rawWeights]
        : rawWeights ? [rawWeights] : [];
      const rawGrades = attrs.get("grade");
      const grades = rawGrades instanceof Set || Array.isArray(rawGrades)
        ? [...rawGrades]
        : rawGrades ? [rawGrades] : [];
      const rawOpticalSizes = attrs.get("optical-size");
      const opticalSizes =
        rawOpticalSizes instanceof Set || Array.isArray(rawOpticalSizes)
          ? [...rawOpticalSizes]
          : rawOpticalSizes
            ? [rawOpticalSizes]
            : [];

      types.forEach((type) => {
        const config = getConfig(type);
        config.icons.add(icon);
        weights.forEach((weight) => config.weights.add(String(weight)));
        grades.forEach((grade) => config.grade.add(String(grade)));
        opticalSizes.forEach((size) => config.opticalSize.add(String(size)));
        if (attrs.get("filled")) {
          config.fill = true;
        }
      });
    });

    if (!configs.size && baseConfig.icons.length) {
      const types = baseConfig.types?.size
        ? [...baseConfig.types]
        : [baseConfig.defaultType];
      types.forEach((type) => {
        const config = getConfig(type);
        baseConfig.icons.forEach((icon) => config.icons.add(icon));
        baseConfig.weights.forEach((weight) => config.weights.add(weight));
        String(baseConfig.grade || "")
          .split(",")
          .filter(Boolean)
          .forEach((grade) => config.grade.add(grade));
        String(baseConfig.opticalSize || "")
          .split(",")
          .filter(Boolean)
          .forEach((size) => config.opticalSize.add(size));
        config.fill = baseConfig.fill;
      });
    }

    return [...configs.values()]
      .map((config) => ({
        ...config,
        grade: [...config.grade].sort().join(","),
        opticalSize: [...config.opticalSize].sort().join(","),
        icons: [...config.icons].sort(),
      }))
      .sort((left, right) =>
        left.defaultType.localeCompare(right.defaultType),
      );
  };

  // R074: how long a page waits for the subset service before it draws the
  // names it asked for from the full font. Every request returns a font built
  // for its own list, and the service builds the lists it has not seen one
  // after another: a click that needed a grown subset waited for every list
  // ahead of it, up to ~30 s, with the icon blank all that time and nothing
  // giving up (a slow answer is not an error, so the fallback never ran).
  // After the deadline the full font draws those names and the subset keeps
  // growing in the background; it takes over when it arrives and holds every
  // name the page draws. The background request gives up at the cap.
  SFLoaderPlugin.prototype.iconSubsetDeadlineMs = 3000;
  SFLoaderPlugin.prototype.iconSubsetBackgroundCapMs = 60000;
  // When a subset request still unanswered starts fetching the full font, so
  // that it is in by the deadline (R074 F1). 0 fetches it with the request.
  SFLoaderPlugin.prototype.iconFallbackPrefetchMs = 1000;

  SFLoaderPlugin.prototype.isIconFallbackActive = function (type = "") {
    const normalizedType = this.normalizeIconType(
      type || this.getDefaultIconType(),
    );
    return Boolean(
      document.querySelector(
        `style[data-sf-icons-fallback="${normalizedType}"]`,
      ),
    );
  };

  // Whether a subset answer holds every name the page draws in that family
  // now (and the filled form when one is drawn): only then may it take over
  // from the full font, whose rule it overrides for every icon of the family.
  SFLoaderPlugin.prototype.isIconSubsetAnswerComplete = function (
    type = "",
    icons = [],
    fill = false,
  ) {
    const held = new Set(icons);
    const current = this.getIconSubsetRequestConfigs().find(
      (config) => config.defaultType === type,
    );
    if (!current) return true;
    if (current.fill && !fill) return false;
    return current.icons.every((icon) => held.has(icon));
  };

  SFLoaderPlugin.prototype.loadIconSubsetFamily = async function (
    requestConfig,
  ) {
    const { defaultType: type, icons } = requestConfig;
    if (!icons.length) return false;

    if (!iconFaceState(this).iconSubsetGenerations) iconFaceState(this).iconSubsetGenerations = new Map();
    if (!iconFaceState(this).iconSubsetRequests) iconFaceState(this).iconSubsetRequests = new Map();
    const generation = (iconFaceState(this).iconSubsetGenerations.get(type) || 0) + 1;
    iconFaceState(this).iconSubsetGenerations.set(type, generation);
    const request = {
      type,
      generation,
      timedOut: false,
      controller:
        typeof AbortController === "function" ? new AbortController() : null,
    };
    if (!iconFaceState(this).iconSubsetRequests.has(type)) {
      iconFaceState(this).iconSubsetRequests.set(type, new Set());
    }
    iconFaceState(this).iconSubsetRequests.get(type).add(request);

    const work = this.requestIconSubsetFamily(requestConfig, request).finally(
      () => iconFaceState(this).iconSubsetRequests.get(type)?.delete(request),
    );
    // With the full font already drawing this family, a new name draws from
    // it at once; the grown subset follows in the background.
    const deadlineMs = this.isIconFallbackActive(type)
      ? 0
      : Math.max(0, Number(this.iconSubsetDeadlineMs) || 0);
    const timedOut = Symbol("timed-out");
    let timer = 0;
    // R074 F1: the full font is fetched before the deadline, so the fallback
    // draws at the deadline and not a whole download after it. Not at once:
    // a healthy service answers well inside the prefetch point, and a page
    // that never falls back must not pay ~420 KB for the full font.
    const prefetchMs = Math.min(
      deadlineMs,
      Math.max(0, Number(this.iconFallbackPrefetchMs) || 0),
    );
    // R-1 (re-acceptance of 0c2898a5): the timer stops when the service
    // answers, not when the answer's own font is in -- a healthy service on
    // a slow line answers in milliseconds, and its small font then took more
    // than a second, which fetched the full font for nothing.
    const prefetch = deadlineMs
      ? setTimeout(() => {
          if (!request.answered) void this.loadIconFallbackFace(type);
        }, prefetchMs)
      : 0;
    request.onAnswered = () => clearTimeout(prefetch);
    const first = await Promise.race([
      work,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(timedOut), deadlineMs);
      }),
    ]);
    clearTimeout(timer);
    clearTimeout(prefetch);
    if (first !== timedOut) return first;

    request.timedOut = true;
    const cap = setTimeout(
      () => request.controller?.abort(),
      Math.max(deadlineMs, Number(this.iconSubsetBackgroundCapMs) || 0),
    );
    work.finally(() => clearTimeout(cap));
    return this.applyIconFontFallback({
      icons,
      type,
      generation,
      reason: new Error(
        deadlineMs
          ? `icon subset request timed out after ${deadlineMs} ms; the full font draws these icons while the subset grows`
          : "the full font already draws this family; the subset grows in the background",
      ),
    });
  };

  // The stylesheet a subset answer is drawn with. The service's stylesheet
  // names every family 'Material Symbols Outlined Subset' and sets it on every
  // .sf-icon, while its manifest says the family it sent (Rounded, Sharp): put
  // in as it came, a rounded subset redeclared the outlined family's faces and
  // the face the manifest names was never declared, so the check found no
  // font, Rounded and Sharp fell back to the old Material Icons files on every
  // load (no axes, favorite drawn filled) and outlined glyphs were judged
  // missing (content study Z1, 2026-11-16). When the stylesheet does not
  // declare the manifest's family, the sheet is written from the manifest, as
  // a remembered manifest is: the family it names, scoped to its own icons,
  // which draw in it even under the outlined answer's .sf-icon family.
  SFLoaderPlugin.prototype.iconSubsetSheetText = function (
    cssText = "",
    manifest = null,
  ) {
    // The service's rule outranks the sheet's .sf-icon and names only the
    // private --sf-icon--fill: the public --sf-icon-fill is put first in it,
    // whichever stylesheet goes in (DEV TG-2).
    if (!manifest || !Array.isArray(manifest.fonts) || !manifest.fonts.length) {
      return publicIconFillAxis(cssText);
    }
    const family = this.getIconManifestFontFamily(manifest);
    const text = String(cssText || "");
    if (text.includes(`'${family}'`) || text.includes(`"${family}"`)) {
      return publicIconFillAxis(cssText);
    }
    const rebuilt = iconSubsetCssFromManifest(manifest).cssText;
    if (!rebuilt) return cssText;
    // The outlined answer sets its family on every .sf-icon itself, not
    // through --sf-icon--font-family; the family's own selector is more
    // specific and takes the face back for its icons.
    return (
      rebuilt +
      `\n${this.getIconSubsetSelector(manifest)} {\n` +
      `  font-family: var(--sf-icon--font-family);\n` +
      `}\n`
    );
  };

  // One subset request: fetch the stylesheet, load its face, swap it in.
  // Resolves true when the subset draws, false when it was dropped (outrun
  // by a newer request, or arriving behind the full font without every name
  // the page draws); an error before the deadline falls back to the full font.
  SFLoaderPlugin.prototype.requestIconSubsetFamily = async function (
    requestConfig,
    request,
  ) {
    const { defaultType: type, icons } = requestConfig;
    const host = this.getIconSubsetHost();
    const query = new URLSearchParams({
      icon_names: icons.join(","),
      type,
    });
    const requestWeights = withLabelWeight(requestConfig.weights);
    if (requestWeights.length) {
      query.set("weight", requestWeights.sort().join(","));
    }
    if (requestConfig.fill) query.set("fill", "1");
    // Grade and optical size as the service names them, each a range kept as
    // a variable axis: the page's range, widened to the icons' own values.
    query.set(ICON_AXIS_PARAMS.GRAD, iconAxisRequestRange("GRAD", requestConfig.grade));
    query.set(ICON_AXIS_PARAMS.opsz, iconAxisRequestRange("opsz", requestConfig.opticalSize));
    if (requestConfig.accumulate) query.set("accumulate", "true");

    if (!iconFaceState(this).iconSubsetAppliedGenerations) {
      iconFaceState(this).iconSubsetAppliedGenerations = new Map();
    }
    const outrun = () =>
      (iconFaceState(this).iconSubsetAppliedGenerations.get(type) || 0) > request.generation;

    let manifest = null;
    let priorManifest = null;
    let appliedStyle = null;
    try {
      // No cache: "reload": the list is the cache key, and the service marks
      // the stylesheet max-age=3600, so a list asked for again (the next page
      // of the origin, a reload) is answered by the browser.
      const response = await fetch(`${host}/ms/css?${query.toString()}`, {
        signal: request.controller?.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      request.answered = true;
      request.onAnswered?.();
      manifest = this.decodeIconManifestHeader(
        response.headers.get("X-SIMAI-Font-Manifest"),
      );
      const cssText = this.iconSubsetSheetText(await response.text(), manifest);
      const manifestType = manifest
        ? this.getIconManifestType(manifest)
        : type;
      if (manifest && manifestType !== type) {
        throw new Error(
          `Icon subset family mismatch: requested ${type}, received ${manifestType}`,
        );
      }

      const heldIcons =
        Array.isArray(manifest?.icons) && manifest.icons.length
          ? manifest.icons
          : icons;
      const behindFallback = () => this.isIconFallbackActive(type);
      const dropped = () =>
        outrun() ||
        (behindFallback() &&
          !this.isIconSubsetAnswerComplete(
            type,
            heldIcons,
            Boolean(requestConfig.fill),
          ));
      if (dropped()) return false;

      const previous = document.querySelector(
        `style[data-sf-icons-subset-family="${type}"]`,
      );
      const style = document.createElement("style");
      style.setAttribute("data-sf-icons-subset", icons.join(","));
      style.setAttribute("data-sf-icons-subset-family", type);
      // Growing a subset that already drew, or taking over from the full
      // font: the icons on the page keep their glyphs while the face loads;
      // only the new names wait for it.
      const preloaded =
        previous || behindFallback()
          ? await this.preloadIconFontFaces(cssText)
          : null;
      if (dropped()) {
        preloaded?.faces?.forEach((face) => document.fonts?.delete?.(face));
        return false;
      }
      style.textContent = preloaded ? preloaded.cssText : cssText;
      if (preloaded) style.sfIconFontFaces = preloaded.faces;
      document.head.appendChild(style);
      appliedStyle = style;
      iconFaceState(this).iconSubsetAppliedGenerations.set(type, request.generation);
      // Older requests still on their way are outrun now.
      iconFaceState(this).iconSubsetRequests?.get(type)?.forEach((other) => {
        if (other.generation < request.generation) other.controller?.abort();
      });

      if (manifest) {
        if (this.isIconSubsetRemembered()) {
          safeSetItem?.(
            this.getIconManifestStorageKey(type),
            JSON.stringify(manifest),
          );
        }
        priorManifest = this.getIconManifestForType(type);
        this.setIconManifestForType(type, manifest);
        this.markManifestIconsAsLoaded(manifest);
        if (Array.isArray(manifest.fonts) && manifest.fonts.length) {
          await this.verifyIconManifestFonts(manifest, { icons });
        } else {
          await this.verifyIconCssFonts(cssText, { icons });
        }
      } else {
        await this.verifyIconCssFonts(cssText, { icons });
      }
      // Its face is in, but the page may have moved on while it loaded: a
      // request asked before the deadline (only the header's menu) answered
      // after the full font took over (chevrons and all) and then took the
      // fallback away, so every name it does not hold drew in a system font,
      // still marked loaded, until the grown subset came (the font held 6 s:
      // «ar» of keyboard_arrow_down for 2.6 s, icon-ready 2026-11-19). The
      // same rule as before its face: an answer that is outrun, or behind the
      // full font without every name the page draws, goes, and the full font
      // keeps drawing.
      if (dropped()) {
        this.retireIconSubsetStyle(appliedStyle);
        if (manifest) this.setIconManifestForType(type, priorManifest);
        return false;
      }
      // Not document.fonts.ready: it waits for every font of the page, the
      // text faces too; the face this request loads is awaited above.
      this.liftIconSubsetPending();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      this.retireIconSubsetStyle(previous);

      if (request.timedOut) {
        // The subset that grew in the background takes over from the full
        // font: it holds every name drawn, and its face is loaded.
        const fallback = document.querySelector(
          `style[data-sf-icons-fallback="${type}"]`,
        );
        fallback?.remove();
        const loadedDescriptorKeys = new Set(this.loadedIcons);
        heldIcons.forEach((icon) => {
          const iconAttrs = this.uniqueIcons.get(icon);
          if (!iconAttrs) return;
          this.getLoadedDescriptorKeysForIconState(icon, iconAttrs).forEach(
            (key) => loadedDescriptorKeys.add(key),
          );
        });
        this.loadedIcons = loadedDescriptorKeys;
        window.dispatchEvent(
          new CustomEvent("sf-icons-subset:ready", {
            detail: {
              icons: new Set(heldIcons),
              loader: this,
              types: [type],
              background: true,
            },
          }),
        );
        this.syncStaticIconLoadedState();
      }

      return true;
    } catch (error) {
      this.retireIconSubsetStyle(appliedStyle);
      // After the deadline the full font already draws these names: a
      // background request that fails or is outrun changes nothing.
      if (request.timedOut || outrun()) return false;
      this.setIconManifestForType(type, null);
      safeRemoveItem?.(this.getIconManifestStorageKey(type));
      return this.applyIconFontFallback({ icons, reason: error, type });
    }
  };

  // Resolves when the page's first icon request may go: after sf-loader-ready,
  // then a frame after every Smart tag the Loader asked for and still holds is
  // defined (a tag drawn by one just defined is waited for in the next round).
  // A page slow to become ready lets it go at budgetMs -- unless a Smart tag
  // the Loader asked for is still on the way: the elements that draw the
  // page's other icons are not there yet, and a request sent now holds a few
  // names and costs a second whole font a moment later (probe tag-icon-glyph
  // under load: the button's search alone at 2.5 s, the tags' names at 3 s).
  // Then it waits for those tags, up to capMs.
  SFLoaderPlugin.prototype.holdFirstIconRequest = async function (
    budgetMs = 2500,
    capMs = 8000,
  ) {
    const started = Date.now();
    const capLeft = () => Math.max(0, started + capMs - Date.now());
    // Waits for the promise or what is left of the cap, whichever comes
    // first, and clears the cap's timer when the promise wins: a pending 8 s
    // timer left behind by every round showed as a leak in a page's instance
    // scope (pair-next sweep, progress-run).
    const withinCap = (promise) => {
      let timer = 0;
      const cap = new Promise((resolve) => { timer = setTimeout(resolve, capLeft()); });
      return Promise.race([promise, cap]).finally(() => clearTimeout(timer));
    };
    const frame = () =>
      withinCap(new Promise((resolve) =>
        typeof requestAnimationFrame === "function"
          ? requestAnimationFrame(() => setTimeout(resolve, 0))
          : setTimeout(resolve, 16),
      ));
    const registry = window.customElements;
    // Asked for and not defined yet. A store installed by an older bundle has
    // no asked(); its held() also lists the tags Core held while parsing.
    const onTheWay = () => {
      const pending = window.SF?.__internal?.pendingTags;
      const tags = pending?.asked?.() || pending?.held?.() || [];
      return registry ? tags.filter((tag) => !registry.get(tag)) : [];
    };

    // Asked for only after ready (the page's icons met on the frame that
    // dispatched it), there is no ready to wait for: the frame and the tags on
    // the way are still waited for below.
    if (!this.eventSend) await new Promise((resolve) => {
      let timer = 0;
      const release = () => {
        window.removeEventListener("sf-loader-ready", release);
        clearTimeout(timer);
        resolve();
      };
      const check = () => {
        const elapsed = Date.now() - started;
        if (elapsed >= capMs || (elapsed >= budgetMs && !onTheWay().length)) {
          release();
          return;
        }
        timer = setTimeout(check, Math.max(50, budgetMs - elapsed));
      };
      window.addEventListener("sf-loader-ready", release);
      timer = setTimeout(check, budgetMs);
    });

    // Defined and connected, not drawn yet. A Smart element defined a frame
    // before the hold looks draws its icons a moment later; the first request
    // must carry them (menu-chevron-swap). Such an element is waited for until
    // it has drawn once, for at most drawCapMs from the first time one is
    // seen: one that waits for its data, or never draws, does not hold the
    // page's icons longer than that (a drawing takes tens of milliseconds
    // after the definition; a second font costs ten times more). An element
    // inside another's printed first paint draws with that one.
    const drawCapMs = 600;
    let drawSeen = 0;
    const undrawn = () => {
      if (drawSeen && Date.now() - drawSeen >= drawCapMs) return [];
      const page = globalThis.document;
      if (typeof page?.querySelectorAll !== "function" || typeof page.addEventListener !== "function") return [];
      const found = [];
      for (const el of page.querySelectorAll("*")) {
        if (!el.localName.startsWith("sf-") || el.isRendered !== false) continue;
        if (el.closest("[data-sf-static]") || el.sfAwaitingData?.() === true) continue;
        found.push(el);
      }
      if (found.length && !drawSeen) drawSeen = Date.now();
      return found;
    };
    const drawn = (elements) => {
      let timer = 0;
      let done = null;
      const left = () => elements.filter((el) => el.isConnected && el.isRendered === false);
      return new Promise((resolve) => {
        done = () => {
          if (left().length) return;
          resolve();
        };
        document.addEventListener("sf-after-render", done);
        timer = setTimeout(resolve, Math.max(0, Math.min(capLeft(), drawSeen + drawCapMs - Date.now())));
        done();
      }).finally(() => {
        clearTimeout(timer);
        document.removeEventListener("sf-after-render", done);
      });
    };

    for (let round = 0; round < 8 && capLeft() > 0; round += 1) {
      await frame();
      const waiting = onTheWay();
      const drawing = undrawn();
      if (!waiting.length && !drawing.length) return;
      // Defined or failed: a tag whose module failed to load is let go at
      // once (D2: an aborted sf-tag held the first request for the whole cap).
      const pending = window.SF?.__internal?.pendingTags;
      await withinCap(
        Promise.all([
          ...waiting.map((tag) => pending?.settled?.(tag) || registry.whenDefined(tag)),
          ...(drawing.length ? [drawn(drawing)] : []),
        ]),
      );
    }
  };

  SFLoaderPlugin.prototype.loadFonts = async function () {
    if (!this.isIconSubsetEnabled()) {
      return false;
    }

    // The first request waits for the page's first ready. Sent with the first
    // icon scanned, it asked for one glyph; the page's other icons, scanned a
    // moment later, then waited for that font to arrive before they could be
    // asked for, and every request returns a whole font -- two fonts in a row
    // before the page showed its icons. A frame after ready, the elements have
    // drawn theirs and one request carries them all. A page that is slow to
    // become ready sends it on the timer.
    //
    // Ready is not yet every element drawn: it is dispatched when the Smart
    // bundles' scripts have run, and a bundle whose element is defined a
    // moment later (sf-tag after sf-button) draws its sf-icon after the frame
    // that followed ready. Under load the first request then held the
    // button's search alone and the tags' names went in a second request,
    // their glyphs blank until a second font came back (probe tag-icon-glyph,
    // pair 1110). So the hold also waits for the Smart tags the Loader still
    // holds -- asked for, not yet defined -- and a frame after they are
    // (holdFirstIconRequest).
    // Held whether it is first asked for before ready or after it: the scan
    // runs at DOMContentLoaded (R078), and a page whose icons are first
    // flushed on the frame that dispatched ready sent its first request with
    // sf-tag still on the way, the tag's glyph in a second font (F3).
    if (!iconFaceState(this).iconFirstRequestReleased) {
      if (!iconFaceState(this).iconFirstRequestHeld) {
        iconFaceState(this).iconFirstRequestHeld = this.holdFirstIconRequest().then(() => {
          iconFaceState(this).iconFirstRequestReleased = true;
          iconFaceState(this).iconFirstRequestHeld = null;
          // What the elements drew while the hold lasted is on the page, but
          // the Loader's observer may still keep those records (until its
          // search ends, then a debounce): sf-menu's chevrons, drawn before
          // the hold let go, were tracked only after the first request had
          // left with the header's menu glyph alone, and came in a second
          // whole font 600-700 ms later (menu-chevron-swap). One scan of the
          // page now tracks every drawn glyph without loading, so the first
          // request carries them all; the observer's later records find them
          // tracked and ask for nothing new.
          if (globalThis.document?.body) this.scanStaticIcons(globalThis.document.body, false);
          return this.loadFonts();
        });
      }
      return iconFaceState(this).iconFirstRequestHeld;
    }

    this.ensureConfiguredIconSubsetState();
    this.preloadConfiguredIcons();

    if (this.iconSubsetPending && this.iconSubsetPromise) {
      this.iconSubsetNeedsReload = true;
      return this.iconSubsetPromise;
    }

    const unloadedIcons = Array.from(this.uniqueIcons).filter(
      ([, attrs]) => attrs.get("loading") === false,
    );
    const unloadedDescriptors = Array.from(
      this.iconDescriptorStates || new Map(),
    ).filter(([, descriptor]) => descriptor.loading === false);
    if (!unloadedIcons.length && !unloadedDescriptors.length) {
      return this.iconSubsetPromise || false;
    }

    unloadedIcons.forEach(([, attrs]) => attrs.set("loading", true));
    unloadedDescriptors.forEach(([, descriptor]) => {
      descriptor.loading = true;
    });
    this.iconSubsetPending = true;
    this.iconSubsetReady = false;
    const requestConfigs = this.getIconSubsetRequestConfigs();
    this.iconSubsetPromise = Promise.all(
      requestConfigs.map((config) => this.loadIconSubsetFamily(config)),
    )
      .then((results) => {
        const loadedDescriptorKeys = new Set(this.loadedIcons);
        if (unloadedDescriptors.length) {
          unloadedDescriptors.forEach(([key]) => loadedDescriptorKeys.add(key));
        } else {
          unloadedIcons.forEach(([icon, attrs]) => {
            this.getLoadedDescriptorKeysForIconState(icon, attrs).forEach(
              (key) => loadedDescriptorKeys.add(key),
            );
          });
        }
        this.loadedIcons = loadedDescriptorKeys;
        this.iconSubsetPending = false;
        this.iconSubsetReady = results.every(Boolean);
        window.dispatchEvent?.(
          new CustomEvent("sf-icons-subset:ready", {
            detail: {
              icons: new Set([
                ...unloadedIcons.map(([icon]) => icon),
                ...unloadedDescriptors.map(([, descriptor]) => descriptor.icon),
              ]),
              loader: this,
              types: requestConfigs.map((config) => config.defaultType),
            },
          }),
        );
        this.syncStaticIconLoadedState();
        return this.iconSubsetReady;
      })
      .finally(() => {
        const needsReload = this.iconSubsetNeedsReload;
        this.iconSubsetNeedsReload = false;
        this.iconSubsetPromise = null;
        if (needsReload) void this.loadFonts();
      });

    return this.iconSubsetPromise;
  };
}
