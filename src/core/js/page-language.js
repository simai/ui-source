// What language a component speaks, and how a product adds one.
//
// The Framework speaks English by default and whatever the page says otherwise:
// the language is the nearest [lang] above the node, else the document's, else
// English. One rule for every component, so a page never mixes two because two
// components looked in different places.
//
// Until 2026-10-10 that was the whole of it, and every component carried a
// dictionary of exactly two languages written into its source. Adding a third
// meant editing sixteen files, and a product that needed one could not add it
// at all. There will be many more than two (owner, 2026-10-11), so the
// dictionaries a component ships are now a FLOOR rather than the whole set:
// anything can be registered beside them, for any language, including one the
// Framework has never heard of.
//
// Where a word comes from, in order:
//
//   1. the component's own attribute — a consumer who names a word has named
//      it, and no language changes it;
//   2. a word registered for the resolved language;
//   3. the word the component ships for that language;
//   4. the same two again for the language without its region (`pt-BR` → `pt`);
//   5. the same two again for English;
//   6. the same two again for Russian, the language the content is written
//      in (SIMAI localization standard 1.0 §8: requested, without region,
//      en, ru), so a word a product registered only in Russian is still said;
//   7. the key itself, which is a visible defect rather than a blank.
//
// Registering is additive and reversible, and it does not require the
// Framework to know the language exists.

// The state is shared between every copy of this module, which there are
// several of: core, each smart component and each composite are separate
// bundles, and each one carries its own copy of this file. With the registry
// in module scope the page had as many registries as bundles -- `SF.language`
// was published from core's copy, the table read its own, and registering a
// language changed nothing on screen. Only a browser shows that, and it did
// (2026-10-11).
import {canonicalTag} from './tag-aliases.js';
// The languages built into the bundles (owner decision C282): English; every
// other language, Russian too, is a language file (core/js/language-packs.js).
import BUILT_IN_LANGUAGES from '../lang/built-in.mjs';

const STORE = (() => {
  const root = typeof globalThis !== 'undefined' ? globalThis : {};
  const key = '__sfPageLanguage';
  if (!root[key]) {
    root[key] = { listeners: new Set(), registered: new Map(), chosen: null };
  }
  return root[key];
})();

const LISTENERS = STORE.listeners;
const REGISTERED = STORE.registered;

// Language packs (owner decision C177, 2026-11-14; C282, 2026-11-17): every
// language but English, the one built in, is one file per language and
// delivery, fetched only by a page that speaks it (or included before core as
// its script form, core/lang/<code>.js). A pack's words go into the same registry as words registered one
// by one -- so a bundle built before packs existed reads them too -- a
// Framework pack's beneath what is there, any other pack's over it: a product
// overrides a Framework word whichever arrived first. The fetching is core's
// (core/js/language-packs.js); each bundle only asks for a language. A STORE
// made by an older bundle has no packs yet: they are added here.
const PACKS = (STORE.packs ??= {
  loaded: new Map(), pending: new Map(), request: null,
});
// The languages built into the bundles: English, and in a rollback build Russian
// too (src/core/lang/built-in.json, C282).
// Which registered words came from a Framework pack and nothing has said over
// since: name -> code -> Set of keys. A Framework pack is the Framework's own
// words in a file, so for a component that names itself by a dated alias of
// its record's tag (sf-message-log, the heir of sf-list-feed, both under
// sf-list-feed's record) they are the successor's words, not its own: the
// words that component ships win over them (ui-control evidence
// 2026-11-18-pro-over-1ed6: «Лента» instead of «Переписка» once the ru pack
// was fetched). A word a product registers, or a product pack, is still over
// everything. Kept beside the words, not instead of them, so a copy of this
// module from before it reads the registry as it did. A STORE made by an older
// bundle has none yet: added here.
const FLOOR = (STORE.floor ??= (
  new Map()
));
const floorOf = (name, code) => {
  if (!FLOOR.has(name)) FLOOR.set(name, new Map());
  const byLanguage = FLOOR.get(name);
  if (!byLanguage.has(code)) byLanguage.set(code, new Set());
  return byLanguage.get(code);
};
const notFloor = (name, code, keys) => {
  const marked = FLOOR.get(name)?.get(code);
  if (!marked) return;
  for (const key of keys) marked.delete(key);
};

// Whether the word registered for `key` stands for the successor of the
// component asking, so that its own shipped word is said instead: the asker
// names a dated alias (its tag is not its record's), and the registered word
// is a Framework pack's that no product has said over.
function successorWord(owner, candidate, key) {
  if (!owner) return false;
  const name = normalise(owner);
  const record = canonicalTag(name);
  return record !== name && Boolean(FLOOR.get(record)?.get(candidate)?.has(key));
}

const isBuiltIn = (code) => code === 'en' || (BUILT_IN_LANGUAGES?.built_in ?? []).includes(code);

/**
 * Ask core for the pack of a language this page speaks (nothing for a
 * built-in language), and for the part that holds `component`'s words: the Framework's pack
 * comes in parts by family (core/js/language-packs.js). A core from before
 * parts takes the language alone.
 */
function needPack(code, component) {
  const wanted = normalise(code);
  const base = wanted.split('-')[0];
  if (!base || isBuiltIn(base)) return;
  const name = component ? canonicalTag(component) : undefined;
  if (typeof PACKS.request !== 'function') {
    // Core has not run yet: a Smart bundle placed before core.js (a Docara
    // page and its example frames load core last) draws before anyone can
    // fetch. The ask is kept and core makes it when it starts
    // (core/js/language-packs.js), so the family's part still comes.
    const early = (PACKS.early ??= new Map());
    const named = aliasOf(wanted);
    for (const one of new Set([base, wanted, ...(named ? [named] : [])])) {
      if (!early.has(one)) early.set(one, new Set());
      early.get(one).add(name ?? '');
    }
    return;
  }
  PACKS.request(base, name);
  if (wanted !== base) PACKS.request(wanted, name);
  const named = aliasOf(wanted);
  if (named && named !== wanted && named !== base) PACKS.request(named, name);
}

// Words are kept under a component's current tag: a product that registered
// them for a renamed tag (sf-datepicker, now sf-input-date) keeps its words
// while the old tag is a dated alias, whichever name the element was written
// with (core/js/tag-aliases.js).
const wordsOf = (component) => REGISTERED.get(canonicalTag(component));

function normalise(value) {
  return String(value ?? '').trim().toLowerCase().replace('_', '-');
}

// The pack a page language takes. Two tables, both from the localization
// registry (C278) and both on the shared store, so a bundle carries neither:
// core/lang/index.json `aliases` (the shipped packs: zh-cn, zh-sg and zh take
// zh-hans, pt takes pt-br; PACKS.aliases, set by core) and the registry's
// second names of every language (STORE.aliases, core/js/language-packs.js).
// A word registered for the alias itself still comes first; any other code
// is its own.
function packOf(code) {
  const one = PACKS?.aliases?.[code] ?? STORE?.aliases?.[code];
  return typeof one === 'string' && one ? one : code;
}

function aliasOf(code) {
  const named = packOf(code);
  return named !== code ? named : null;
}

// The fallback languages after the page's own, in order (SIMAI localization
// standard 1.0 §2 and §8): English, which more readers understand, then
// Russian, the language SIMAI content is written in. Until 2026-12-04 the
// chain stopped at English.
const FALLBACKS = Object.freeze(['en', 'ru']);

/**
 * The languages to try, most specific first, then the fallbacks: the
 * language, the pack it is an alias of, the language without its region and
 * that one's pack, English, Russian. zh-CN: zh-cn, zh-hans, zh, en, ru;
 * zh-TW: zh-tw, zh, zh-hans, en, ru; pt-PT: pt-pt, pt, pt-br, en, ru; ru-RU:
 * ru-ru, ru, en. Until 2026-11-18 a zh-CN or pt page found no pack and spoke
 * English.
 */
const chain = (language) => {
  const wanted = normalise(language);
  const base = wanted.split('-')[0];
  const order = [];
  for (const candidate of [wanted, packOf(wanted), base, packOf(base), ...FALLBACKS]) {
    if (candidate && !order.includes(candidate)) order.push(candidate);
  }
  return order;
};

// Whether `candidate` is a fallback for a page in `order[0]`'s language: a
// word found there is said for want of one in the page's own language.
const isFallback = (candidate, order) => {
  if (!FALLBACKS.includes(candidate)) return false;
  const own = order[0] ?? '';
  const base = own.split('-')[0];
  return candidate !== own && candidate !== base && candidate !== packOf(own) && candidate !== packOf(base);
};

/** Which component a node belongs to, for words registered against one. */
const componentOf = (node) => {
  const tag = node?.tagName;
  return typeof tag === 'string' ? tag.toLowerCase() : null;
};

// A layer drawn in a portal carries a copy of its host's language, stamped by
// carryLayerOrigin (§19.1). When that copy came from the page itself, it has
// to follow the page before the listeners draw: a word read inside a drawer
// during SF.language.use() answered the language the page had just left, and
// the portal was carried again only later, with nothing to draw it again
// (simai/ui-source#55, found by ui-mail). A portal whose host sits in a
// section with a language of its own is not touched: that section means it.
const carryPageLanguage = () => {
  const doc = globalThis.document;
  if (!doc?.querySelectorAll) return;
  const lang = doc.documentElement?.getAttribute('lang') || '';
  for (const portal of doc.querySelectorAll('[data-sf-layer-lang="page"]')) {
    if (lang) portal.setAttribute('lang', lang);
    else portal.removeAttribute('lang');
  }
};

const announce = () => {
  carryPageLanguage();
  for (const listener of [...LISTENERS]) {
    try {
      listener();
    } catch {
      // A listener that throws is not allowed to stop the others: a page that
      // half-changed language would be worse than one that did not change.
    }
  }
};

// The nearest element that says its language, looking past shadow roots: a
// pagination drawn inside a data view's shadow root found no [lang] there,
// fell back to <html lang> and spoke English inside a Russian admin whose
// language was set on the shell around it.
function langOwner(node) {
  let current = node;
  while (current) {
    const owner = typeof current.closest === 'function' ? current.closest('[lang]') : null;
    if (owner) return owner;
    const root = typeof current.getRootNode === 'function' ? current.getRootNode() : null;
    current = root && root !== current && root.host ? root.host : null;
  }
  return null;
}

// The language of a part of the page wins over the language chosen for the
// whole page (owner, 2026-10-26; standard simai.smart-component 1.3.8 §11.1):
//   1. a word given on the element itself (the component's own attribute);
//   2. the nearest [lang] below <html>;
//   3. the page's choice, SF.language.use(), which also sets <html lang>;
//   4. <html lang>;
//   5. English.
// Until 2026-10-27 the choice won over a section's [lang], so an English
// section inside a Russian page that had called use('ru') spoke Russian.
function languageSource(node) {
  const owner = langOwner(node);
  const root = globalThis.document?.documentElement ?? null;
  if (owner && owner !== root) return owner.getAttribute('lang');
  if (STORE.chosen) return STORE.chosen;
  return owner?.getAttribute('lang') || root?.lang || 'en';
}

/**
 * The page's language for this node: the nearest [lang] below <html>, else
 * the language the page chose, else <html lang>, else English.
 */
export function pageLanguage(node) {
  // The language without its region, whichever way it was set: a page that
  // chose 'pt-BR' is a Portuguese page, as a page whose markup says
  // lang="pt-BR" is. The chosen value kept its region and answered 'pt-br',
  // which matched no dictionary keyed by language and made isRussianPage false
  // on a page that chose 'ru-RU'. The region stays in pageLocale.
  return normalise(languageSource(node)).split('-')[0] || 'en';
}

/** The page's language with its region kept, which is what formatting wants. */
export function pageLocale(node) {
  return normalise(languageSource(node)) || 'en';
}

/**
 * Follows `lang` in the document (§11.1 «changes are followed»): one observer
 * for the page, whichever bundle starts it, and the elements under a changed
 * [lang] draw again. `element.requestComponentUpdate('language')` is what a
 * Smart element does; anything else passes its own `redraw`. Returns the way
 * to stop following.
 */
export function followLanguage(element, redraw = () => element.requestComponentUpdate?.('language')) {
  const root = typeof globalThis !== 'undefined' ? globalThis : {};
  const doc = element?.ownerDocument ?? root.document;
  const Observer = doc?.defaultView?.MutationObserver ?? root.MutationObserver;
  if (!doc?.documentElement || typeof Observer !== 'function') return () => {};
  if (!root.__sfLanguageWatch || root.__sfLanguageWatch.document !== doc) {
    const watch = {document: doc, elements: new Map(), observer: null};
    watch.observer = new Observer((records) => {
      const changed = [...new Set(records.map((record) => record.target))];
      for (const [one, again] of [...watch.elements]) {
        if (changed.some((target) => within(target, one))) {
          try {
            again();
          } catch {
            // One element that fails to draw does not keep the others in the
            // old language.
          }
        }
      }
    });
    watch.observer.observe(doc.documentElement, {attributes: true, attributeFilter: ['lang'], subtree: true});
    root.__sfLanguageWatch = watch;
  }
  const watch = root.__sfLanguageWatch;
  watch.elements.set(element, redraw);
  return () => watch.elements.delete(element);
}

// Whether `node` is `target` or below it, across shadow roots.
function within(target, node) {
  for (let current = node; current; ) {
    if (current === target) return true;
    current = current.parentNode || current.host || null;
  }
  return false;
}

/**
 * Tell the page's components that words changed without a registration: the
 * composition editor words arrive in a chunk of their own (LC-1) and the
 * forms drawn before them draw again.
 */
export function refreshLanguage() {
  announce();
}

export function isRussianPage(node) {
  return pageLanguage(node) === 'ru';
}

/**
 * Text for `key` in the page's language.
 *
 * `dictionary` is what the component ships; `component` names it for the
 * registry and defaults to the node's own tag, so a component calling with
 * `this` identifies itself without saying so twice.
 */
export function pageText(dictionary, key, node, component) {
  return localeText(dictionary, key, pageLocale(node), component ?? componentOf(node));
}

/**
 * Text for `key` in a named language, with no node to read it from: a server
 * fallback or a form drawn before it is placed. The same order as pageText --
 * words registered for `component`, then the shipped ones, for the language,
 * the language without its region and English -- and the key last.
 */
export function localeText(dictionary, key, locale, component) {
  const order = chain(locale || 'en');
  needPack(order[0], component);
  for (const candidate of order) {
    let added = component ? wordsOf(component)?.get(candidate)?.[key] : undefined;
    if (added !== undefined && dictionary?.[candidate]?.[key] !== undefined && successorWord(component, candidate, key)) added = undefined;
    if (added !== undefined) {
      if (isFallback(candidate, order) && added !== '') warnFallback(order, component, key, candidate);
      return added;
    }
    const shipped = dictionary?.[candidate]?.[key];
    if (shipped !== undefined) {
      if (isFallback(candidate, order) && shipped !== '') warnFallback(order, component, key, candidate);
      return shipped;
    }
  }
  return key;
}

// A language the Framework does not ship (owner decision C177 (4)) may come
// partly translated: a word it lacks is said in the fallback language,
// English, and that is shown, not silent (localization study LC-6). One
// warning per page and language (de-AT and de are one), naming the first word
// missed; every word missed is kept by language for SF.language.missing(),
// and the language files' coverage is scripts/language-coverage.mjs. Kept on
// the shared global, because every bundle carries this module.
function warnFallback(order, owner, key, said = 'en') {
  const wanted = packOf(String(order[0] || '').split('-')[0]);
  // While its pack is on its way the English is a moment, not a gap (the
  // registry name's pack too: zh-hans for a zh-CN page). Before core runs
  // nothing can be on its way yet: the word is asked again when the pack core
  // fetches arrives, and only a word still missing then is one (ui-view
  // example frames reported sf-pagination "of-pages", which the ru pack holds,
  // on loads where the bundle ran before core).
  if (!wanted || wanted === said || typeof PACKS.request !== 'function' || order.some((code) => code !== 'en' && PACKS.pending.has(code))) return;
  const root = globalThis;
  if (!(root.__sfMissingWords instanceof Map)) root.__sfMissingWords = new Map();
  const seen = root.__sfMissingWords;
  if (!seen.has(wanted)) {
    seen.set(wanted, new Set());
    root.console?.warn?.(`[SIMAI Framework] "${wanted}": words missing, said in ${said === 'ru' ? 'Russian' : 'English'} (first: ${owner || 'component'} "${key}"); SF.language.missing('${wanted}') lists them`);
  }
  seen.get(wanted).add(`${owner || 'component'}|${key}`);
}

// While the page language's words are on their way, a component says none
// in another language (owner decision C282: the language file comes before
// the first drawing, with no flash of English). The Loader holds the scripts
// it adds while the pack is fetched (core/js/loader.js languageHold), but a
// bundle that runs before core -- a Docara example frame loads core last --
// draws before anyone can fetch, and drew English for 1-8 frames before the
// Russian came (ui-control evidence 2026-12-14-sf-data-first-paint-accept,
// N1). A Smart element's word (sfWord) that would be said in a fallback
// language is said as nothing meanwhile: the element keeps its look (the
// loading sign, a button's shape) and its words come with the pack, which
// draws every Smart element again. The wait is the Loader's: at most
// SF_BOOT_CONFIG.languageWait ms (800 by default, 0 never waits); past it
// the fallback is said, as before. On their way means: core has not run and
// no script form of the language came before it (core fetches the words
// when it starts), or core is fetching a pack of the language now.
const LANGUAGE_WAIT_MS = 800;

/** How long a component waits for the page language's words, in ms (SF_BOOT_CONFIG.languageWait; 0 never waits). */
function languageWaitLimit() {
  const configured = Number(globalThis.SF_BOOT_CONFIG?.languageWait);
  return Number.isFinite(configured) && configured >= 0 ? configured : LANGUAGE_WAIT_MS;
}

// When the wait for a pack fetch began, by the fetch (its pending promise),
// shared with the Loader (core/js/loader.js languageHold): a word does not
// wait again for a fetch the Loader already waited for to its limit
// (ui-control evidence 2026-12-14-sf-data-loading-words-accept, N8). Kept on
// the store, as every bundle carries this module.
const WAIT_SINCE = (STORE.waitSince ??= (
  new WeakMap()
));
// The wait of each page language now: {since, on}, `on` the pending fetch
// it is for (null before core). A fetch asked later -- a family part a
// component asks at its first word -- is another wait with its own start
// (same evidence, B1: a start kept from an earlier fetch let English through
// at once). Read by probes as `waiting.size`.
const WAITING = (STORE.waiting ??= (
  new Map()
));

/**
 * Forget the waits whose fetch has settled (its words are registered now),
 * and, once core runs, a wait from before core with nothing of its language
 * on the way.
 */
function forgetSettledWaits() {
  const pending = new Set(PACKS.pending.values());
  const core = typeof PACKS.request === 'function';
  for (const [key, entry] of WAITING) {
    if (entry.on === null ? core && !PACKS.pending.has(key) : !pending.has(entry.on)) WAITING.delete(key);
  }
}

/**
 * Whether the words of the page language that `order` (chain) starts with are
 * on their way: true while core has not run and no script form of the
 * language was included, or while core fetches one of its packs, and for no
 * longer than languageWaitLimit() since that fetch began to be waited for
 * (by a word or by the Loader). The wait before core runs goes on into the
 * first fetch core makes; a later fetch waits from its own start. A built-in
 * language waits for nothing.
 */
function wordsOnTheirWay(order) {
  const own = order.filter((code) => !isFallback(code, order));
  if (!own.length || own.every((code) => isBuiltIn(code.split('-')[0]))) return false;
  const limit = languageWaitLimit();
  const key = own[0];
  let waiting;
  let on = null;
  if (typeof PACKS.request !== 'function') {
    // Before core: the words are here only as a script form, which marks
    // its pack whole (core/lang/<code>.js, C282).
    waiting = !own.some((code) => (PACKS.loaded.get(code) ?? []).some((info) => info?.whole));
  } else {
    on = own.map((code) => PACKS.pending.get(code)).find(Boolean) ?? null;
    waiting = on !== null;
  }
  if (!waiting || !limit) {
    WAITING.delete(key);
    return false;
  }
  const now = globalThis.performance?.now?.() ?? Date.now();
  let entry = WAITING.get(key);
  if (!entry || entry.on !== on) {
    // Core's first fetch goes on from the wait before core; any other fetch
    // from when it was first waited for, here or by the Loader.
    const since = (on && WAIT_SINCE.get(on)) ?? (entry && entry.on === null ? entry.since : now);
    if (on && !WAIT_SINCE.has(on)) WAIT_SINCE.set(on, since);
    entry = { since, on };
    WAITING.set(key, entry);
    // Past the limit the fallback is said: the components draw again then,
    // unless the words came first (their arrival draws them).
    if (typeof globalThis.setTimeout === 'function' && now - since <= limit) {
      const mine = entry;
      globalThis.setTimeout(() => {
        if (WAITING.get(key) !== mine) return;
        if (mine.on !== null && ![...PACKS.pending.values()].includes(mine.on)) return;
        if (mine.on === null && typeof PACKS.request === 'function') return;
        announce();
      }, Math.max(0, limit - (now - since)) + 1);
    }
  }
  return now - entry.since <= limit;
}

// Missing words are said once per component, word and language: a page that
// draws a hundred rows must not print a hundred warnings. The marks are kept on
// the shared global, because every bundle carries this module.
function warnWord(owner, key, locale, said) {
  const root = typeof globalThis !== 'undefined' ? globalThis : {};
  if (!(root.__sfWordWarnings instanceof Set)) root.__sfWordWarnings = new Set();
  const mark = `${owner}|${key}|${locale}|${said}`;
  if (root.__sfWordWarnings.has(mark)) return;
  root.__sfWordWarnings.add(mark);
  globalThis.console?.warn?.(`[SIMAI Framework] ${owner || 'component'}: no word "${key}" for ${locale}${said === 'key' ? '; the key is shown' : `; said in ${said}`}`);
}

function fill(text, locale, count, vars) {
  return String(text).replace(/\{([a-z][\w-]*)\}/giu, (whole, name) => {
    if (name === 'n' && count !== undefined) {
      try {
        return new Intl.NumberFormat(locale).format(count);
      } catch {
        return String(count);
      }
    }
    return vars && Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole;
  });
}

/**
 * A component's own word (standard simai.smart-component 1.3.8 §11, §11.1).
 *
 * `dictionary` is `{<locale>: {<key>: word}}` from the component's language
 * files. A word given on the element itself is the caller's to prefer; this
 * resolves the rest: words registered for the element's language, then the
 * shipped ones, the language without its region, English, the component's
 * source language and, last, the key. The last two warn once. A word that
 * takes a number is an object of plural forms chosen by Intl.PluralRules of
 * the language the word was found in; `{n}` is the number in that language's
 * format and `{name}` takes `vars.name`.
 *
 * `former` names the key the same word had before a rename (one key or a
 * list): a product that registered its words under the old key keeps them
 * until the alias's day. For each language the word registered under the new
 * key wins, then one registered under an old key, then the shipped one; a
 * word taken by an old key is reported to `onFormer(oldKey)`, which notes the
 * deprecation.
 *
 * `wait` (a Smart element's word, sfWord): while the page language's words
 * are on their way, a word that would be said in a fallback language is ''
 * (wordsOnTheirWay); the element draws again when they come.
 */
export function pageWord(dictionary, key, node, {component, source = '', count, vars, former, onFormer, wait = false} = {}) {
  const owner = component ?? componentOf(node);
  const locale = pageLocale(node);
  const order = chain(locale);
  const sourceLanguage = normalise(source);
  if (sourceLanguage && !order.includes(sourceLanguage)) order.push(sourceLanguage);
  const formerKeys = former === undefined || former === null ? [] : [].concat(former);
  needPack(locale, owner);
  for (const candidate of order) {
    const registered = owner ? wordsOf(owner)?.get(candidate) : undefined;
    let added = registered?.[key];
    if (added !== undefined && dictionary?.[candidate]?.[key] !== undefined && successorWord(owner, candidate, key)) added = undefined;
    if (added === undefined && registered) {
      const old = formerKeys.find((name) => registered[name] !== undefined && registered[name] !== null);
      if (old !== undefined) {
        added = registered[old];
        onFormer?.(old);
      }
    }
    const word = added !== undefined ? added : dictionary?.[candidate]?.[key];
    if (word === undefined || word === null) continue;
    // `wait`: a word of a fallback language is said as nothing while the
    // page language's words are on their way (wordsOnTheirWay).
    if (wait && isFallback(candidate, order) && word !== '' && wordsOnTheirWay(chain(locale))) return '';
    // A word said in the source language or in Russian, the last fallback,
    // is named once per word, also before core runs.
    if ((candidate === sourceLanguage && !chain(locale).includes(candidate)) || (candidate === 'ru' && isFallback(candidate, order))) warnWord(owner, key, locale, candidate);
    if (isFallback(candidate, order) && word !== '') warnFallback(chain(locale), owner, key, candidate);
    if (typeof word === 'object') {
      let form = 'other';
      if (count !== undefined) {
        try {
          form = new Intl.PluralRules(candidate).select(Number(count));
        } catch {
          form = 'other';
        }
      }
      const picked = word[form] ?? word.other;
      if (picked === undefined) continue;
      return fill(picked, candidate, count, vars);
    }
    return fill(word, candidate, count, vars);
  }
  warnWord(owner, key, locale, 'key');
  return key;
}

/**
 * The words of the node's language that are still on their way (C177): asks
 * for the parts that hold `components`' words (the node's own component when
 * none is named) and answers a promise that settles once every pack of that
 * language core is fetching has been taken -- fetched or failed, its words
 * registered -- or null when nothing is on its way (English and any built-in
 * language, a pack already here, core not started yet). A state drawn once,
 * such as a reader's failure, waits for it so its first frame is in the page's
 * language, not English for a frame until the pack lands (desk N3 of GB35:
 * a frame reader whose core-data chunk failed said «The list could not be
 * loaded» before «Не удалось загрузить список»). The fallbacks (English,
 * Russian) are not waited for.
 */
export function wordsComing(node, components = []) {
  const locale = pageLocale(node);
  const order = chain(locale);
  const own = order.filter((candidate) => !isFallback(candidate, order) && !isBuiltIn(candidate.split('-')[0]));
  if (!own.length) return null;
  const names = [].concat(components).filter(Boolean);
  for (const component of names.length ? names : [componentOf(node)]) needPack(locale, component ?? undefined);
  const coming = [...new Set(own.map((candidate) => PACKS.pending.get(candidate)).filter(Boolean))];
  if (!coming.length) return null;
  return Promise.all(coming).then(() => undefined, () => undefined);
}

/**
 * The word a product registered (SF.language.register, or a product pack)
 * under `key` for the node's language, its base language, English or Russian; the
 * words a component ships are not read. Undefined when none is registered.
 * A removed word key kept as a dated alias reads this: the old phrase is
 * said only while a product still writes the old key.
 */
export function registeredWord(component, key, node) {
  const byLanguage = wordsOf(component ?? componentOf(node));
  if (!byLanguage) return undefined;
  for (const candidate of chain(pageLocale(node))) {
    const word = byLanguage.get(candidate)?.[key];
    if (word !== undefined && word !== null) return word;
  }
  return undefined;
}

export const language = {
  /** What the page resolves to for this node, region and all. */
  current(node = globalThis.document?.documentElement ?? null) {
    return pageLocale(node);
  },

  /**
   * Choose a language for the whole page, whatever its markup says. `null`
   * returns to following the document, which is the default and what a
   * server-rendered page wants.
   */
  use(value) {
    const next = value === null || value === undefined ? null : normalise(value);
    if (next === STORE.chosen) return STORE.chosen;
    STORE.chosen = next;
    if (next) needPack(next);
    // The choice is the page's language: <html lang> says it too (§11.1), so
    // the browser, a screen reader and CSS :lang() agree with the words.
    // use(null) gives the markup's own language back.
    const root = globalThis.document?.documentElement;
    if (root) {
      const holder = globalThis;
      if (next) {
        if (holder.__sfMarkupLanguage === undefined) holder.__sfMarkupLanguage = root.getAttribute('lang');
        if (root.getAttribute('lang') !== next) root.setAttribute('lang', next);
      } else if (holder.__sfMarkupLanguage !== undefined) {
        if (holder.__sfMarkupLanguage === null) root.removeAttribute('lang');
        else root.setAttribute('lang', holder.__sfMarkupLanguage);
        holder.__sfMarkupLanguage = undefined;
      }
    }
    announce();
    return STORE.chosen;
  },

  /**
   * Add or replace one component's words for one language.
   *
   * The words are merged, so a product can correct a single label without
   * restating the rest, and `null` removes what it added.
   */
  register(component, value, words) {
    const name = canonicalTag(component ?? '');
    const code = normalise(value);
    if (!name || !code) throw new TypeError('a component and a language are required');
    if (!REGISTERED.has(name)) REGISTERED.set(name, new Map());
    const byLanguage = REGISTERED.get(name);
    if (words === null) {
      byLanguage.delete(code);
      FLOOR.get(name)?.delete(code);
    } else {
      byLanguage.set(code, { ...(byLanguage.get(code) ?? {}), ...words });
      notFloor(name, code, Object.keys(words ?? {}));
    }
    announce();
    return this;
  },

  /**
   * A language pack (schema simai.language-pack, schema_version 1; schema
   * core/contracts/language-pack.v1.schema.json): every word of one language
   * for one delivery, by component. A Framework pack's words go beneath the
   * words already registered, any other pack's over them, as register() does.
   * The page draws again once. Answers what was taken, or null for something
   * that is not a pack.
   */
  registerPack(pack, url = null) {
    const code = normalise(pack?.lang);
    if (pack?.schema !== 'simai.language-pack' || pack.schema_version !== 1 || !code || !pack.words || typeof pack.words !== 'object') {
      globalThis.console?.warn?.(`[SIMAI Framework] not a language pack (simai.language-pack, schema_version 1)${url ? `: ${url}` : ''}`);
      return null;
    }
    const under = (pack.delivery ?? 'framework') === 'framework';
    let words = 0;
    for (const [component, byKey] of Object.entries(pack.words)) {
      if (!byKey || typeof byKey !== 'object') continue;
      const name = canonicalTag(component);
      if (!REGISTERED.has(name)) REGISTERED.set(name, new Map());
      const byLanguage = REGISTERED.get(name);
      const now = byLanguage.get(code) ?? {};
      byLanguage.set(code, under ? { ...byKey, ...now } : { ...now, ...byKey });
      if (under) {
        const marked = floorOf(name, code);
        for (const key of Object.keys(byKey)) if (!Object.prototype.hasOwnProperty.call(now, key) || marked.has(key)) marked.add(key);
      } else {
        notFloor(name, code, Object.keys(byKey));
      }
      words += Object.keys(byKey).length;
    }
    const info = { lang: code, delivery: pack.delivery ?? 'framework', status: pack.status ?? null, coverage: pack.coverage ?? null, words, url };
    PACKS.loaded.set(code, [...(PACKS.loaded.get(code) ?? []), info]);
    forgetSettledWaits();
    // Core registers the parts that arrived together and draws once
    // (PACKS.quiet while it does).
    if (!PACKS.quiet) announce();
    return info;
  },

  /**
   * Name a pack file to fetch when the page needs its language: one line for
   * a product or a page (also SF_BOOT_CONFIG.languages = {code: url}). Core
   * fetches it once, with the Framework's own pack of that language.
   */
  addPack(value, url) {
    return PACKS.add ? PACKS.add(normalise(value), url) : false;
  },

  /** Fetch the packs of a language now; resolves when they are registered. */
  load(value) {
    return PACKS.load ? PACKS.load(normalise(value)) : Promise.resolve([]);
  },

  /** The packs on the page: {code: [{lang, delivery, status, coverage, words, url}]}. */
  packs() {
    return Object.fromEntries([...PACKS.loaded].map(([code, list]) => [code, list.map((info) => ({ ...info }))]));
  },

  /** One language across many components: `{ 'sf-input-date': {...}, ... }`. */
  registerAll(value, byComponent = {}) {
    for (const [component, words] of Object.entries(byComponent)) {
      this.register(component, value, words);
    }
    return this;
  },

  /** The languages something has registered words for. */
  known(component) {
    return [...(wordsOf(component ?? '')?.keys() ?? [])];
  },

  /**
   * The words the page has said in English so far for want of one in
   * `value` (C177 (4): a language may ship partly; what it lacks is visible).
   * `['sf-pagination|pages-label', ...]`; every language's when none is named.
   */
  missing(value) {
    const seen = globalThis.__sfMissingWords instanceof Map ? globalThis.__sfMissingWords : new Map();
    if (value === undefined) return Object.fromEntries([...seen].map(([code, words]) => [code, [...words]]));
    return [...(seen.get(packOf(normalise(value).split('-')[0])) ?? [])];
  },

  /** Every component something has been registered for. */
  components() {
    return [...REGISTERED.keys()];
  },

  /**
   * Called whenever the chosen language or the registered words change, so a
   * component can draw itself again. Returns the way to stop listening.
   */
  onChange(listener) {
    if (typeof listener !== 'function') return () => {};
    LISTENERS.add(listener);
    return () => LISTENERS.delete(listener);
  },

  /** Everything registered is forgotten. For tests, and for a product reset. */
  forget() {
    REGISTERED.clear();
    FLOOR.clear();
    PACKS.loaded.clear();
    // The asks kept before core ran go too: they were for the words forgotten.
    PACKS.early?.clear?.();
    STORE.chosen = null;
    announce();
    return this;
  },
};

// Reachable by a consumer, which it was not: `sf-admin-menu` had written its
// own reading of the rule because the shared one was an internal module, and
// the two then disagreed about a region that names its own language. A product
// composing its own elements gets the same rule here.
if (typeof window !== 'undefined') {
    window.SF = window.SF || {};
    // Every bundle publishes its copy; they share one store, so any copy
    // answers alike -- except that a bundle built before language packs
    // (an older package on the page) has no registerPack, addPack, load or
    // packs. Once a copy with them is published, an older one does not
    // replace it (C177).
    const holder = window.SF;
    if (!Object.getOwnPropertyDescriptor(holder, 'language')?.set) {
      let published = holder.language;
      Object.defineProperty(holder, 'language', {
        configurable: true,
        enumerable: true,
        get: () => published,
        set: (value) => {
          if (typeof value?.registerPack === 'function' || typeof published?.registerPack !== 'function') published = value;
        },
      });
    }
    holder.language = language;
    window.SF.pageLanguage = pageLanguage;
    window.SF.pageText = pageText;
}
