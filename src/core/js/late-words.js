// A word written once by a part a script makes: a notice's close button, a
// class window's heading. The bundles hold English only (owner decision C282);
// on a page that has nothing else of the kind the part is the first to ask for
// its words, so they come after it is written, and a word written once stayed
// English for the part's life (Larena, 2026-12-24; sf-gallery 1.6.1 has the
// same rule in its viewer).
//
// keepWord writes the word and keeps it: nothing is said while the page
// language's words are on the way, as in a Smart element (sfWord), and it is
// written again when they come, when the page's language changes, and by
// sayAgain(root) when a part has found its place, whose [lang] counts. Only
// the attribute or the text is written: focus, timers and the rest stand.
// What someone else wrote there meanwhile is theirs and is left alone.
import { followLanguage, language, pageLocale, pageWord } from './page-language.js';

// Held weakly: a notice that closed and a window never placed are not kept
// alive by their words.
const KEPT = new Set();
const WORDS_OF = new WeakMap();
let listening = false;

// SF_BOOT_CONFIG.languageWait, as page-language.js and the Loader read it (not
// exported there: the shared runtime's exports are a contract).
function languageWaitLimit() {
  const configured = Number(globalThis.SF_BOOT_CONFIG?.languageWait);
  return Number.isFinite(configured) && configured >= 0 ? configured : 800;
}

function write(kept) {
  const node = kept.from?.() ?? kept.element;
  const locale = pageLocale(node);
  // Another language is another wait.
  if (kept.locale !== locale) {
    kept.locale = locale;
    kept.until = null;
  }
  const word = (wait) => kept.compose(pageWord(kept.words, kept.key, node, { component: kept.component, wait }));
  let said = word(true);
  if (said === '') {
    const limit = languageWaitLimit();
    const now = Date.now();
    if (kept.until === null) {
      kept.until = now + limit;
      // The part's own end of the wait. The shared one starts anew with every
      // file asked for later and ends with none when the file it was for is
      // joined by another; a button must not stay without a name for that.
      const element = new WeakRef(kept.element);
      setTimeout(() => { if (element.deref()) write(kept); }, limit + 1);
    }
    if (now >= kept.until) said = word(false);
  } else {
    kept.until = null;
  }
  const { element, attribute } = kept;
  const shown = attribute ? element.getAttribute(attribute) : element.textContent;
  if (kept.said !== null && shown !== kept.said) {
    WORDS_OF.get(element)?.delete(attribute);
    return;
  }
  if (kept.said === said) return;
  kept.said = said;
  if (attribute) element.setAttribute(attribute, said);
  else element.textContent = said;
  kept.after?.();
}

function sayAll() {
  for (const ref of [...KEPT]) {
    const element = ref.deref();
    if (!element) KEPT.delete(ref);
    else for (const kept of [...(WORDS_OF.get(element)?.values() ?? [])]) write(kept);
  }
}

/**
 * Writes `key` of `words` into `element` and keeps it in the language of its
 * place. `attribute` names where; without it the word is the element's text.
 * `from()` answers the node whose language counts (the element by default),
 * `compose(word)` what is written, `after()` runs after each writing.
 */
export function keepWord(element, { words, key, component, attribute = '', from = null, compose = (word) => word, after = null }) {
  if (!listening) {
    listening = true;
    language.onChange(sayAll);
    // <html lang> changed by hand: a node just below it, no element's own.
    followLanguage({ ownerDocument: document, parentNode: document.documentElement }, sayAll);
  }
  if (!WORDS_OF.has(element)) {
    WORDS_OF.set(element, new Map());
    KEPT.add(new WeakRef(element));
  }
  const kept = { element, words, key, component, attribute, from, compose, after, said: null, until: null, locale: null };
  WORDS_OF.get(element).set(attribute, kept);
  write(kept);
  // Made and placed in one step, as a script does: the place is known now.
  if (!element.isConnected) queueMicrotask(() => { if (WORDS_OF.get(element)?.get(attribute) === kept) write(kept); });
  return element;
}

/** Writes the kept words of `root` and below it again: it has found its place. */
export function sayAgain(root) {
  if (!root) return;
  for (const element of [root, ...(root.querySelectorAll?.('*') ?? [])]) {
    for (const kept of [...(WORDS_OF.get(element)?.values() ?? [])]) write(kept);
  }
}
