#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads=3] [--channel=chrome]
//        [--record=file.json] [--shots=dir] [--mutant=always]
//
// A word wider than its button breaks with a hyphen (component.buttons 1.25.0,
// sf-button 1.20.0; owner decision 2026-12-10, option B: hyphenate only labels
// whose longest word is wider than the button). Measured on the built bytes
// through the loader at 1440, 768 and 390, LTR and RTL, light and dark, three
// loads each, with Russian, German and English labels (a long compound word
// among them) and an Arabic one on the right-to-left page:
//   - the page asks the browser which languages it can hyphenate (a reference
//     block with hyphens: auto per language), so the expectation follows the
//     browser's dictionaries, not this file;
//   - a label that stands alone and whose widest word is wider than its room
//     (measured here with a ruler of the label's own font) carries
//     sf-button--hyphens; every other label does not;
//   - a forced word in a language the browser can hyphenate shows a hyphen
//     (Chrome draws it as a rect of its own in the label's client rects); a
//     forced word in a language it cannot breaks as before, without one;
//   - no hyphen anywhere else: normal labels, a phrase that fits, rows that do
//     not fit, a group's halves whose words fit, a label beside an icon, a cut
//     label, a page with no lang;
//   - nothing leaves the button (a label that stands alone), rows of buttons
//     as wide as their content keep their width and one line;
//   - the console stays clean.
// --record writes every button's geometry, to compare a base run with a
// candidate run (unforced rows unchanged). --browser=webkit|firefox: no
// calc-size() there, so nothing may be hyphenated and no class written.
// --mutant=always turns hyphens on for
// every label (what option B must not do) and must go red.
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => (process.argv.find((arg) => arg.startsWith(`--${name}=`)) ?? `--${name}=${fallback}`).slice(name.length + 3);
const loads = Number(option('loads', '3')) || 3;
const channel = option('channel', '');
const record = option('record', '');
const shots = option('shots', '');
const mutant = option('mutant', '');
const engine = option('browser', 'chromium');
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const absent = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')]
  .filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);

const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2'};

// One long word per language (a compound in German), a normal word, a phrase
// whose words fit.
const LABELS = {
  ru: {long: 'Переподключиться', normal: 'Отмена', other: 'Сохранить', phrase: 'Сохранить всё'},
  de: {long: 'Datenschutzeinstellungen', normal: 'Abbrechen', other: 'Speichern', phrase: 'Alle speichern'},
  en: {long: 'Internationalization', normal: 'Cancel', other: 'Save', phrase: 'Save all'},
  ar: {long: 'بالاستراتيجيات', normal: 'إلغاء', other: 'حفظ', phrase: 'حفظ الكل'},
};
const PLACES = [136, 108, 60];
const SIZES = ['1/3', '1', '3'];
const esc = (text) => String(text).replace(/[&<>"]/gu, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const btn = (kind, text, extra = '') => `<sf-button data-case="${kind}" text="${esc(text)}"${extra}></sf-button>`;

const pageOf = (theme, dir) => {
  const langs = dir === 'rtl' ? ['ar', 'ru', 'de', 'en'] : ['ru', 'de', 'en'];
  const scenes = langs.map((lang) => {
    const words = LABELS[lang];
    const forced = PLACES.map((place) => `<div class="page-col" data-place="${place}" style="inline-size:${place}px">${
      SIZES.map((size) => btn('forced', words.long, ` size="${size}" data-size="${size}" appearance="outline" scheme="on-surface"`)).join('')
    }${btn('forced-phrase', words.phrase)}${btn('forced-normal', words.normal)}${btn('forced-icon', words.long, ' icon-start="edit"')}${btn('forced-truncate', words.long, ' overflow="truncate"')}</div>`).join('');
    return `<section class="page-scene" lang="${lang}" data-lang="${lang}">
  <div class="page-row" data-group="auto">${SIZES.map((size) => btn('auto', words.long, ` size="${size}" data-size="${size}"`)).join('')}${btn('auto', words.normal)}${btn('auto', words.phrase)}${btn('auto-icon', words.other, ' icon-start="save"')}</div>
  <div class="page-cols" data-group="forced">${forced}</div>
  <div class="page-tight" data-group="tight">${btn('tight', words.normal, ' appearance="outline" scheme="on-surface"')}${btn('tight', words.other)}${btn('tight', words.long)}</div>
  <div class="page-halves" data-group="halves">${btn('halves', words.long, ' appearance="outline" scheme="on-surface"')}${btn('halves', words.normal)}</div>
  <div class="page-toolbar" data-group="toolbar">${btn('toolbar', words.other)}${btn('toolbar', words.normal, ' appearance="ghost"')}${btn('toolbar', words.phrase, ' appearance="tonal"')}</div>
</section>`;
  }).join('');
  // A page part with no language: the browser has no dictionary to take.
  const nolang = `<section class="page-scene" lang="" data-lang=""><div class="page-cols" data-group="forced"><div class="page-col" data-place="108" style="inline-size:108px">${btn('forced', LABELS.ru.long)}${btn('forced', LABELS.de.long)}</div></div></section>`;
  const references = ['ru', 'de', 'en', 'ar'].map((lang) => `<div class="page-ref" lang="${lang}" data-ref="${lang}">${LABELS[lang].long}</div>`).join('');
  return `<!doctype html><html lang="${langs[0]}" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  .page-scene { margin: 8px; padding-block-end: 8px; border-block-end: 1px dashed var(--sf-outline-variant); }
  .page-row, .page-toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; align-items: flex-start; }
  .page-cols { display: flex; flex-wrap: wrap; gap: 16px; margin: 8px 0; align-items: flex-start; }
  .page-col { display: flex; flex-direction: column; gap: 8px; align-items: stretch; }
  .page-col > sf-button > button, .page-halves > sf-button > button { inline-size: 100%; min-inline-size: 0; }
  .page-tight { display: flex; flex-wrap: nowrap; gap: 8px; inline-size: 200px; margin: 8px 0; }
  .page-halves { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; inline-size: 240px; margin: 8px 0; }
  .page-refs { position: absolute; inset-block-start: 0; inset-inline-start: -2000px; }
  .page-ref { inline-size: 40px; -webkit-hyphens: auto; hyphens: auto; overflow-wrap: break-word; font: 16px sans-serif; }
</style>
${mutant === 'always' ? '<style>.sf-button-text-container { -webkit-hyphens: auto !important; hyphens: auto !important; }</style>' : ''}
<script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = {icons: {enabled: false}};</script>
<script src="/distr/core/js/core.js"></script></head><body style="margin:0">
${scenes}${nolang}
<div class="page-refs" aria-hidden="true">${references}</div>
</body></html>`;
};

const pages = {};
for (const theme of ['light', 'dark']) for (const dir of ['ltr', 'rtl']) pages[`/${theme}-${dir}.html`] = pageOf(theme, dir);
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (pages[path]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(pages[path]);
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream'});
    response.end(body);
  } catch {
    response.writeHead(404); response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

// Everything the checks read, measured in the page.
const measure = () => {
  // A block's lines and its hyphens: Chrome gives the hyphen it draws at a
  // line's end a client rect of its own, so a block has more rects than lines.
  const lineInfo = (element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
    const lines = new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2))).size;
    return {rects, lines, hyphens: Math.max(0, rects.length - lines)};
  };
  // The room rule needs calc-size(): without it the button never hyphenates
  // (acceptance return R1, WebKit) and breaks as 1.24.0 did.
  const calcSize = CSS.supports('min-inline-size', 'calc-size(min-content, size)');
  const dictionaries = {};
  for (const ref of document.querySelectorAll('[data-ref]')) dictionaries[ref.dataset.ref] = lineInfo(ref).hyphens > 0;

  // An independent ruler: the widest word of a label in its own font.
  const ruler = document.createElement('span');
  ruler.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;inset-inline-start:-9999px;top:0';
  document.body.append(ruler);
  const widest = (label) => {
    const style = getComputedStyle(label);
    for (const name of ['fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontStretch', 'letterSpacing', 'textTransform', 'fontFeatureSettings', 'fontVariationSettings']) ruler.style[name] = style[name];
    let w = 0;
    for (const word of label.textContent.trim().split(/\s+/u)) {
      ruler.textContent = word;
      w = Math.max(w, ruler.getBoundingClientRect().width);
    }
    return w;
  };
  const num = (value) => Number.parseFloat(value) || 0;
  const box = (rect) => ({left: rect.left, right: rect.right, width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom});
  const buttons = [...document.querySelectorAll('sf-button')].map((host, index) => {
    const button = host.querySelector(':scope > button, :scope > .sf-button-split > button');
    const data = host.dataset.case ? host.dataset : button.dataset;
    const label = button.querySelector(':scope > .sf-button-text-container');
    const style = getComputedStyle(label);
    const info = lineInfo(label);
    const alone = [...button.children].every((child) => child === label || child.classList.contains('sf-button-spinner--overlay'));
    const room = label.getBoundingClientRect().width - num(style.paddingInlineStart) - num(style.paddingInlineEnd);
    const word = widest(label);
    const scene = host.closest('[data-lang]');
    return {
      index,
      kind: data.case,
      size: data.size ?? '1',
      place: host.closest('[data-place]')?.dataset.place ?? '',
      group: host.closest('[data-group]')?.dataset.group ?? '',
      lang: scene?.dataset.lang ?? '',
      text: label.textContent.trim(),
      alone,
      cut: button.classList.contains('sf-button--truncate'),
      hasClass: button.classList.contains('sf-button--hyphens'),
      cssHyphens: style.hyphens,
      word: Math.round(word * 100) / 100,
      room: Math.round(room * 100) / 100,
      lines: info.lines,
      // A cut label's ellipsis is a rect of its own too: it has no hyphen.
      hyphens: button.classList.contains('sf-button--truncate') ? 0 : info.hyphens,
      button: box(button.getBoundingClientRect()),
      label: box(label.getBoundingClientRect()),
      text_left: Math.min(...info.rects.map((rect) => rect.left)),
      text_right: Math.max(...info.rects.map((rect) => rect.right)),
      text_top: Math.min(...info.rects.map((rect) => rect.top)),
      text_bottom: Math.max(...info.rects.map((rect) => rect.bottom)),
    };
  });
  ruler.remove();
  return {dictionaries, buttons, calcSize};
};

const failures = [];
const report = {views: 0, buttons: 0, forced: 0, hyphenated: 0, forcedWithoutDictionary: 0, forcedNoBreakPoint: 0, unforced: 0, dictionaries: null};
const recorded = {};
const GRAIN = 0.5;
const browser = await playwright[engine].launch(engine === 'chromium' ? {...(channel ? {channel} : {}), ignoreDefaultArgs: ['--hide-scrollbars']} : {});
if (shots) await mkdir(shots, {recursive: true});
try {
  for (let load = 1; load <= loads; load += 1) {
    for (const width of [1440, 768, 390]) {
      for (const theme of ['light', 'dark']) {
        for (const dir of ['ltr', 'rtl']) {
          const view = `${width} ${theme} ${dir}`;
          const where = `load ${load} ${view}`;
          const page = await browser.newPage({viewport: {width, height: 1000}, colorScheme: theme});
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          await page.goto(`${base}/${theme}-${dir}.html`);
          await page.waitForFunction(() => customElements.get('sf-button')
            && [...document.querySelectorAll('sf-button')].every((host) => host.querySelector('button .sf-button-text-container')), null, {timeout: 20000});
          await page.evaluate(() => document.fonts.ready);
          await page.waitForFunction(() => getComputedStyle(document.querySelector('sf-button button')).paddingInlineStart !== '0px', null, {timeout: 20000});
          // Settled: the classes and the boxes stay the same for three frames.
          await page.evaluate(() => new Promise((done) => {
            const snap = () => [...document.querySelectorAll('sf-button > button')].map((b) => `${b.className}|${b.getBoundingClientRect().height}`).join(';');
            let last = snap(); let same = 0; let frames = 0;
            const tick = () => {
              const now = snap(); same = now === last ? same + 1 : 0; last = now; frames += 1;
              if (same >= 3 || frames > 120) done(); else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }));
          const {dictionaries, buttons, calcSize} = await page.evaluate(measure);
          report.calcSize = calcSize;
          report.dictionaries = dictionaries;
          report.views += 1;
          report.buttons += buttons.length;
          if (record) recorded[`load ${load} ${view}`] = buttons;

          for (const item of buttons) {
            const forced = calcSize && item.alone && !item.cut && item.lines >= 2 && item.word > item.room + GRAIN;
            const dictionary = Boolean(dictionaries[item.lang]);
            if (forced) report.forced += 1; else report.unforced += 1;
            // The class says the measure: on a forced label alone, never elsewhere.
            if (item.hasClass !== forced && mutant !== 'always') failures.push({where, check: forced ? 'a forced label carries sf-button--hyphens' : 'a label that is not forced carries no sf-button--hyphens', item});
            if (item.hyphens > 0 && !item.hasClass && mutant !== 'always' && engine === 'chromium') failures.push({where, check: 'a hyphen only under sf-button--hyphens', item});
            if (!forced && item.hyphens > 0 && engine === 'chromium') failures.push({where, check: 'no hyphen on a label that is not forced', item});
            if (!forced && item.cssHyphens === 'auto') failures.push({where, check: 'hyphenation is off on a label that is not forced', item});
            // The component's part: hyphenation is on for a forced label. Where
            // the browser then puts a hyphen is its dictionary's: a piece of at
            // least three letters must fit the room, and the English dictionary
            // of Chrome on macOS offers few points. The study's own cases --
            // Russian and German words at size 1 in 136 and 108 -- must show it.
            if (forced && item.cssHyphens !== 'auto' && mutant !== 'always') failures.push({where, check: 'hyphenation is on for a forced label', item});
            if (forced && dictionary) {
              if (item.hyphens > 0) report.hyphenated += 1; else report.forcedNoBreakPoint += 1;
              const study = ['ru', 'de'].includes(item.lang) && item.size === '1' && ['136', '108'].includes(item.place) && item.text === LABELS[item.lang].long;
              if (study && item.hyphens < 1) failures.push({where, check: 'a forced Russian or German word at size 1 breaks with a hyphen', item});
            }
            if (forced && !dictionary) {
              report.forcedWithoutDictionary += 1;
              if (item.hyphens > 0) failures.push({where, check: 'no hyphen where the browser has no dictionary for the language', item});
            }
            // Nothing leaves a button whose label stands alone.
            if (item.alone && !item.cut) {
              const out = Math.max(0, item.button.left - item.text_left, item.text_right - item.button.right, item.button.top - item.text_top, item.text_bottom - item.button.bottom);
              if (out > GRAIN) failures.push({where, check: 'no glyph or hyphen outside the button', item, out});
            }
          }
          // The cases this page is built for (so a silent page cannot pass).
          for (const lang of calcSize ? ['ru', 'de'] : []) {
            if (!buttons.some((item) => item.lang === lang && item.kind === 'forced' && item.word > item.room + GRAIN)) failures.push({where, check: `the page forces a ${lang} word`});
          }
          for (const item of buttons.filter((entry) => ['auto', 'auto-icon', 'tight', 'toolbar'].includes(entry.kind))) {
            if (item.lines !== 1) failures.push({where, check: 'a button as wide as its content, in a row that does not fit or in a toolbar keeps one line', item});
          }
          for (const item of buttons.filter((entry) => entry.kind === 'halves' && entry.text === LABELS[entry.lang]?.normal)) {
            if (item.lines !== 1 || item.hyphens) failures.push({where, check: 'the short half of a group stays one whole line', item});
          }
          for (const item of buttons.filter((entry) => entry.kind === 'forced-icon' || entry.kind === 'forced-truncate' || entry.kind === 'auto-icon')) {
            if (item.hasClass || item.hyphens) failures.push({where, check: 'a label beside an icon or a cut label is never hyphenated', item});
          }
          for (const item of buttons.filter((entry) => entry.lang === '')) {
            if (item.hyphens) failures.push({where, check: 'a page part without lang draws no hyphen', item});
          }

          if (shots && load === 1) await page.screenshot({path: join(shots, `${width}-${theme}-${dir}.png`), fullPage: true});
          if (errors.length) failures.push({where, check: 'console clean', errors});
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

if (record) await writeFile(record, JSON.stringify(recorded));
const byCheck = {};
for (const failure of failures) byCheck[failure.check] = (byCheck[failure.check] ?? 0) + 1;
console.log(JSON.stringify({browser: channel || 'chromium', mutant: mutant || null, report, failure_count: failures.length, by_check: byCheck, failures: failures.slice(0, 40)}, null, 1));
if (failures.length) {
  console.error(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('BUTTON_FORCED_HYPHEN_OK');
