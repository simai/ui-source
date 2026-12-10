#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads=3]
//
// A label wider than its button (component.buttons 1.24.0, owner decision
// 2026-12-10 «D + B», ui-control study 2026-12-08-button-long-label), measured
// on the built bytes through the loader at 1440 and 390, LTR and RTL, light
// and dark, three loads each:
//   - D: a button made narrower than its words (the page sets its width, or
//     an answer takes half a row: inline-size 100%, min-inline-size 0 on the
//     inner button) keeps a label that fits within the label's own inset on
//     one line, in the middle: the two insets are equal and neither is below
//     the label's inset (--sf-ui-<size>--text-space-x);
//   - B: a word wider than that wraps onto a second line inside the button;
//     the button grows in height; no glyph stands outside the button or
//     nearer its edge than the label's inset;
//   - unchanged: a button as wide as its content is as wide as its label and
//     its two insets and as tall as its size, on one line; a row that does
//     not fit keeps every word whole; a label beside an icon or keys keeps
//     its start; a cut label (overflow="truncate") stays one line with an
//     ellipsis;
//   - a wrapped button is pressed by a real click on its second line: one
//     sf-button-press;
//   - the console stays clean.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const loads = Number((process.argv.find((arg) => arg.startsWith('--loads=')) ?? '--loads=3').split('=')[1]) || 3;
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

// Russian answers of the study (sf-confirm's narrow halves), and an Arabic
// one for the right-to-left page.
const WORDS = {
  ltr: ['Удалить', 'Отмена', 'Сохранить', 'Восстановить', 'Опубликовать', 'Переименовать', 'Переопределить', 'Не восстанавливать'],
  rtl: ['حذف', 'إلغاء', 'بالاستراتيجيات', 'المستخدمين الجدد'],
};
// The widths a page gives: the study's 136 (a stacked answer at 200) and
// 108 (a half at 288), and one far below every word.
const PLACES = [136, 108, 60];
const SIZES = ['1/3', '1', '3'];

const pageOf = (theme, dir) => {
  const lang = dir === 'rtl' ? 'ar' : 'ru';
  const words = WORDS[dir];
  const forced = PLACES.map((place) => `<div data-place="${place}" class="page-col" style="inline-size:${place}px">${
    SIZES.flatMap((size) => words.map((text) => `<sf-button data-case="forced" data-size="${size}" size="${size}" appearance="outline" scheme="on-surface" text="${text}"></sf-button>`)).join('')
  }<sf-button data-case="forced-start" text-position="start" text="${words.at(-2)}"></sf-button><sf-button data-case="forced-loading" loading text="${words.at(-2)}"></sf-button></div>`).join('');
  const auto = SIZES.flatMap((size) => words.map((text) => `<sf-button data-case="auto" data-size="${size}" size="${size}" text="${text}"></sf-button>`)).join('');
  return `<!doctype html><html lang="${lang}" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  .page-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px; align-items: flex-start; }
  .page-cols { display: flex; gap: 16px; margin: 8px; align-items: flex-start; }
  .page-col { display: flex; flex-direction: column; gap: 8px; align-items: stretch; }
  .page-col > sf-button > button { inline-size: 100%; min-inline-size: 0; }
  .page-tight { display: flex; flex-wrap: nowrap; gap: 8px; inline-size: 160px; margin: 8px; }
</style>
<script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = {icons: {enabled: false}};</script>
<script src="/distr/core/js/core.js"></script></head><body style="margin:0">
<div class="page-row" data-group="auto">${auto}</div>
<div class="page-cols" data-group="forced">${forced}</div>
<div class="page-tight" data-group="tight"><sf-button data-case="tight" text="${words[1]}"></sf-button><sf-button data-case="tight" text="${words[2]}"></sf-button></div>
<div class="page-tight" data-group="tight-phrase"><sf-button data-case="tight-phrase" text="${words[1]}"></sf-button><sf-button data-case="tight-phrase" text="${words.at(-1)}"></sf-button></div>
<div class="page-col" data-group="beside" style="inline-size:136px;margin:8px">
  <sf-button data-case="beside-icon" icon-start="edit" text="${words[5] ?? words[2]}"></sf-button>
  <sf-button data-case="beside-keys" shortcut="Mod+S" text="${words[5] ?? words[2]}"></sf-button>
  <sf-button data-case="truncate" overflow="truncate" text="${words[6] ?? words[2]}"></sf-button>
</div>
<div class="page-col" data-group="click" style="inline-size:60px;margin:8px"><sf-button data-case="click" text="${words[6] ?? words[2]}"></sf-button></div>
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
  const box = (rect) => ({left: rect.left, right: rect.right, width: rect.width, height: rect.height, top: rect.top});
  // sf-button moves the host's data-* onto its inner button.
  return [...document.querySelectorAll('sf-button')].map((host, index) => {
    const button = host.querySelector(':scope > button, :scope > .sf-button-split > button');
    const data = host.dataset.case ? host.dataset : button.dataset;
    const label = button.querySelector(':scope > .sf-button-text-container');
    const range = document.createRange();
    range.selectNodeContents(label);
    const glyphs = [...range.getClientRects()].filter((rect) => rect.width > 0);
    const style = getComputedStyle(label);
    const buttonStyle = getComputedStyle(button);
    return {
      index,
      kind: data.case,
      size: data.size ?? '1',
      place: host.closest('[data-place]')?.dataset.place ?? '',
      text: label.textContent.trim(),
      button: box(button.getBoundingClientRect()),
      label: box(label.getBoundingClientRect()),
      text_left: Math.min(...glyphs.map((rect) => rect.left)),
      text_right: Math.max(...glyphs.map((rect) => rect.right)),
      lines: new Set(glyphs.map((rect) => Math.round(rect.top))).size,
      inset: Number.parseFloat(style.paddingInlineStart),
      side: Number.parseFloat(buttonStyle.paddingInlineStart) + Number.parseFloat(buttonStyle.borderInlineStartWidth),
      cut: label.scrollWidth - label.clientWidth > 0.5,
      ellipsis: style.textOverflow,
    };
  });
};

const failures = [];
const report = {views: 0, buttons: 0, wrapped: 0, centred: 0, presses: 0};
const GRAIN = 0.5;
const browser = await chromium.launch();
try {
  for (let load = 1; load <= loads; load += 1) {
    for (const width of [1440, 390]) {
      for (const theme of ['light', 'dark']) {
        for (const dir of ['ltr', 'rtl']) {
          const where = `load ${load} ${width} ${theme} ${dir}`;
          const page = await browser.newPage({viewport: {width, height: 1200}, colorScheme: theme});
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
          await page.goto(`${base}/${theme}-${dir}.html`);
          await page.waitForFunction(() => customElements.get('sf-button')
            && [...document.querySelectorAll('sf-button')].every((host) => host.querySelector('button .sf-button-text-container')), null, {timeout: 20000});
          await page.evaluate(() => document.fonts.ready);
          // The sheet is in when a button stands at its size's height.
          await page.waitForFunction(() => getComputedStyle(document.querySelector('sf-button button')).paddingInlineStart !== '0px', null, {timeout: 20000});
          await page.waitForTimeout(300);
          const all = await page.evaluate(measure);
          report.views += 1;
          report.buttons += all.length;

          // The one-line height and the label width of each word at each
          // size, from the buttons as wide as their content.
          const twin = new Map(all.filter((item) => item.kind === 'auto').map((item) => [`${item.size}|${item.text}`, item]));
          for (const item of all.filter((entry) => entry.kind === 'auto')) {
            const want = item.text_right - item.text_left + 2 * (item.side + item.inset);
            if (Math.abs(item.button.width - want) > 1) failures.push({where, check: 'a button as wide as its content: its label and both insets', item, want});
            if (item.lines !== 1) failures.push({where, check: 'a button as wide as its content stands on one line', item});
            const startInset = dir === 'rtl' ? item.button.right - item.text_right : item.text_left - item.button.left;
            if (Math.abs(startInset - (item.side + item.inset)) > 1) failures.push({where, check: 'a button as wide as its content keeps its start inset', item, startInset});
          }

          for (const item of all.filter((entry) => entry.kind.startsWith('forced'))) {
            const word = twin.get(`${item.size}|${item.text}`) ?? twin.get(`1|${item.text}`);
            const one = word?.button.height;
            const startInset = item.text_left - item.button.left;
            const endInset = item.button.right - item.text_right;
            if (startInset < item.inset - GRAIN || endInset < item.inset - GRAIN) {
              failures.push({where, check: 'no glyph nearer the edge than the label inset, none outside the button', item, startInset, endInset});
            }
            if (!word) continue;
            // The label's own width with its two insets: what it needs on one line.
            const need = word.label.width;
            // D is for a word: a phrase wraps between its words at the
            // button's own inset, as it did; only its longest word may take
            // the padding.
            const oneWord = !/\s/u.test(item.text);
            if (oneWord && need <= item.button.width + GRAIN) {
              if (item.lines !== 1) failures.push({where, check: 'D: a label that fits within its inset stays on one line', item, need});
              if (Math.abs(item.button.height - one) > GRAIN) failures.push({where, check: 'D: one line keeps the height of the size', item, one});
              if (item.kind !== 'forced-start' && Math.abs(startInset - endInset) > 1) failures.push({where, check: 'D: the label stands in the middle', item, startInset, endInset});
              report.centred += 1;
            } else if (oneWord) {
              if (!(item.lines >= 2)) failures.push({where, check: 'B: a word wider than the button wraps onto a second line', item, need});
              if (!(item.button.height > one + GRAIN)) failures.push({where, check: 'B: the button grows in height', item, one});
              report.wrapped += 1;
            }
          }

          // A row that does not fit keeps every word whole, as before.
          for (const item of all.filter((entry) => entry.kind === 'tight')) {
            if (item.lines !== 1) failures.push({where, check: 'a row that does not fit keeps each word on one line', item});
            const word = twin.get(`1|${item.text}`);
            if (word && Math.abs(item.button.width - word.button.width) > GRAIN) failures.push({where, check: 'a row that does not fit does not narrow its buttons', item, own: word.button.width});
          }
          // A phrase in a row that does not fit wraps between its words, as
          // before: the button keeps its width and its words stay whole.
          for (const item of all.filter((entry) => entry.kind === 'tight-phrase')) {
            if (!/\s/u.test(item.text)) continue;
            if (item.lines < 2) failures.push({where, check: 'a phrase in a row that does not fit wraps between its words', item});
            const startInset = item.text_left - item.button.left;
            const endInset = item.button.right - item.text_right;
            if (Math.min(startInset, endInset) < item.side + item.inset - 1) failures.push({where, check: 'a phrase in a row that does not fit keeps the button inset', item, startInset, endInset});
          }
          // Beside an icon or keys the label keeps its place: one line.
          for (const item of all.filter((entry) => entry.kind === 'beside-icon' || entry.kind === 'beside-keys')) {
            if (item.lines !== 1) failures.push({where, check: 'a label beside an icon or keys keeps one line', item});
          }
          for (const item of all.filter((entry) => entry.kind === 'truncate')) {
            if (item.lines !== 1 || item.ellipsis !== 'ellipsis') failures.push({where, check: 'overflow="truncate" stays one line with an ellipsis', item});
          }

          // A real click on the second line of a wrapped button presses it once.
          const click = all.find((entry) => entry.kind === 'click');
          if (click.lines >= 2) {
            await page.evaluate(() => {
              window.__presses = 0;
              document.querySelector('[data-case="click"]').closest('sf-button').addEventListener('sf-button-press', () => { window.__presses += 1; });
            });
            const host = page.locator('sf-button:has([data-case="click"])');
            await host.locator('button').scrollIntoViewIfNeeded();
            const rect = await host.locator('button').boundingBox();
            // The last line of the label: below the middle of a button two or more lines tall.
            await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height - 12);
            await page.waitForTimeout(100);
            const presses = await page.evaluate(() => window.__presses);
            if (presses !== 1) failures.push({where, check: 'a click on the second line presses the button once', presses});
            else report.presses += 1;
          } else {
            failures.push({where, check: 'the click case wraps (its word is wider than 60)', click});
          }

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

console.log(JSON.stringify({report, failures: failures.slice(0, 60), failure_count: failures.length}, null, 1));
if (failures.length) {
  console.error(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('BUTTON_LONG_LABEL_OK');
