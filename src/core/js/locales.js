// The SIMAI language registry for applications: SF.locales.
//
// SIMAI localization standard 1.0 §3 keeps one registry of languages
// (core/contracts/language-registry.v1.json, decision L4), and §7 says how an
// application picks a language: the one the person chose, else the system's
// (the «System language» option), else English. This module answers the
// second step from the browser's languages, through the registry alone, so
// no product lists languages or maps browser codes by hand:
//
//   en-*, ru-*, es-*, de-*, fr-*, it-*, ja-*, ko-*, ar-*  the language itself;
//   pt-BR                                                  pt-BR;
//   pt-PT, pt (a region the registry does not name)        pt-BR, offered but
//                                                          not the same language;
//   zh-CN, zh-SG, zh-Hans*                                 zh-Hans;
//   zh-TW, zh-HK, zh-MO, zh-Hant*                          nothing: Traditional
//                                                          Chinese is never
//                                                          turned into Simplified;
//   anything else                                          nothing.
//
// A browser lists languages in the person's order; the first one the registry
// answers wins, and with none the answer is English. Core alone carries the
// registry and publishes SF.locales: a Smart bundle never needs it.
import LANGUAGE_REGISTRY from '../contracts/language-registry.mjs';

const FALLBACK = 'en';

// A BCP 47 tag in parts, lower case: {language, script, region}. Extensions
// and variants are not read. Null for something that is not a tag.
function parts(tag) {
  const pieces = String(tag ?? '').trim().replace(/_/gu, '-').toLowerCase().split('-').filter(Boolean);
  const language = pieces.shift() ?? '';
  if (!/^[a-z]{2,3}$/u.test(language)) return null;
  let script = '';
  let region = '';
  if (/^[a-z]{4}$/u.test(pieces[0] ?? '')) script = pieces.shift();
  if (/^([a-z]{2}|\d{3})$/u.test(pieces[0] ?? '')) region = pieces.shift();
  return {language, script, region};
}

const recordsOf = (registry) => (Array.isArray(registry?.languages) ? registry.languages : []);

const copy = (record) => Object.freeze({...record, aliases: Object.freeze([...(record.aliases ?? [])])});

/**
 * Which registry language a browser language `tag` takes, and whether it is
 * that language: {record, exact} or null. A registry language without a
 * script or region takes every region of its language (de-AT: de). One with
 * a script (zh-Hans) takes that script, and a tag without a script only
 * through its aliases: a region it names (zh-CN, zh-SG) is the language, a
 * bare alias (zh) is offered; any other script or region is not it. One with
 * a region (pt-BR) is that region; the same language with another region or
 * none (pt-PT, pt) is offered.
 */
export function matchLocale(tag, registry = LANGUAGE_REGISTRY) {
  const asked = parts(tag);
  if (!asked) return null;
  for (const record of recordsOf(registry)) {
    const own = parts(record.locale);
    if (!own || own.language !== asked.language) continue;
    if (!own.script && !own.region) return {record, exact: true};
    const aliases = (record.aliases ?? []).map(parts).filter(Boolean);
    if (own.script) {
      if (asked.script) {
        if (asked.script === own.script) return {record, exact: true};
        continue;
      }
      if (asked.region) {
        if (aliases.some((one) => one.language === asked.language && one.region === asked.region && !one.script)) return {record, exact: true};
        continue;
      }
      if (aliases.some((one) => one.language === asked.language && !one.script && !one.region)) return {record, exact: false};
      continue;
    }
    // A registry language with a region and no script.
    if (asked.script) continue;
    return {record, exact: asked.region === own.region};
  }
  return null;
}

/**
 * The language an application takes from the system (standard §7, «System
 * language»): the first of `languages` (the browser's, navigator.languages,
 * in the person's order; one tag is a list of one) that the registry answers.
 * {locale, exact, source}: locale is the registry code, exact whether it is
 * the language asked (false for pt-PT offered as pt-BR), source the browser
 * tag it came from. With none it is {locale: 'en', exact: false, source:
 * null}. A language the person chose is the application's to prefer: this
 * never overrides it.
 */
export function systemLocale(languages, registry = LANGUAGE_REGISTRY) {
  const list = languages === undefined ? browserLanguages() : [].concat(languages ?? []);
  for (const tag of list) {
    const found = matchLocale(tag, registry);
    if (found) return Object.freeze({locale: found.record.locale, exact: found.exact, source: String(tag)});
  }
  return Object.freeze({locale: FALLBACK, exact: false, source: null});
}

function browserLanguages() {
  const nav = globalThis.navigator;
  if (Array.isArray(nav?.languages) && nav.languages.length) return [...nav.languages];
  return nav?.language ? [nav.language] : [];
}

/** Every registry language, in switcher order. */
export function localeList(registry = LANGUAGE_REGISTRY) {
  return recordsOf(registry).slice().sort((a, b) => a.order - b.order).map(copy);
}

/**
 * The registry record of a code, any case: its locale (zh-Hans), slug
 * (zh-hans) or an alias (zh-CN). Null for a language the registry does not
 * hold.
 */
export function localeRecord(code, registry = LANGUAGE_REGISTRY) {
  const wanted = String(code ?? '').trim().replace(/_/gu, '-').toLowerCase();
  if (!wanted) return null;
  const record = recordsOf(registry).find((one) => [one.locale, one.slug, ...(one.aliases ?? [])].some((name) => String(name).toLowerCase() === wanted));
  return record ? copy(record) : null;
}

export const locales = Object.freeze({
  /** Every registry language, in switcher order. */
  list: () => localeList(),
  /** The registry record of a locale, slug or alias; null if it holds none. */
  get: (code) => localeRecord(code),
  /** The language the system asks for (§7): {locale, exact, source}. */
  fromSystem: (languages) => systemLocale(languages),
});

if (typeof window !== 'undefined') {
  window.SF = window.SF || {};
  window.SF.locales = locales;
}
