#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [loads]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// Group build 26. At 1440 and 390, light and dark, `loads` fresh loads each
// (3 by default), on the distribution as a site serves it:
//
// 1. Include value (DEV msg-bc450271, the kinds matrix's 12 px jump): an
//    sf-form in view mode shows a JavaScript include value while the Highlight
//    files arrive 1.5 s late (as on a cold load). Every frame from the value's
//    first to 1 s after Highlight has filled the head, the value's box keeps
//    one height (within 1 px), and the block is highlighted in the end (the
//    language in the head, the code tokens coloured).
// 2. sf-list-timeline 1.7.0 (FO-1): loading with no events draws three
//    placeholder rows and says the loading word, never the empty line; once
//    loading is off and still no events, the empty line comes back.
// 3. sf-list-timeline 1.7.0 (FO-2): an event's note stands in the comment's
//    outline (a 1 px edge) under the meta line, on an ordinary event.
// 4. sf-modal 1.11.5: an open window carries sf-modal--position-* and no
//    misspelt sf-modal--positon-* (journal class-modal-positon-to-position).
// A clean console in every load.
import {chromium} from 'playwright';
import {serveBuild, russianPage, launchBrowser, watchConsole, CASES, results} from '../support/build-pages.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const LOADS = Number(process.argv[3]) || 3;
const server = await serveBuild(process.argv[2]);
const browser = await launchBrowser(chromium);
const {ok, report} = results();

const CODE = "window.widget = {id: 1};\n// the second line\nconsole.log('one');";

const page = (theme) => russianPage({theme, body: `
<main style="inline-size:min(100%,40rem)">
  <sf-form id="view" mode="view" label="Запись"></sf-form>
  <sf-list-timeline id="busy" label="История" loading empty-text="Изменений пока нет"></sf-list-timeline>
  <sf-list-timeline id="notes" label="История с причиной" group="none"></sf-list-timeline>
  <sf-modal id="window" heading="Окно" display="inline"><div slot="content"><p>Текст окна</p></div></sf-modal>
</main>`});

for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const key = `${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    // Highlight arrives late, as on a cold load of a record page.
    await tab.route(/\/highlight\//u, async (route) => {
      await new Promise((done) => setTimeout(done, 1500));
      await route.continue();
    });
    await tab.goto(server.page(page(theme)));
    await tab.waitForFunction(() => customElements.get('sf-form') && customElements.get('sf-list-timeline'), null, {timeout: 20_000});

    // 1. Include value: record the box's height every frame.
    await tab.evaluate((code) => {
      window.__heights = [];
      const view = document.getElementById('view');
      view.fields = [{key: 'widget', label: 'Код виджета', propertyType: 'include', templateParams: {language: 'javascript'}}];
      view.value = {widget: code};
      const start = performance.now();
      const tick = () => {
        const box = document.querySelector('#view .sf-field-include-box');
        const frame = box?.firstElementChild;
        if (frame) {
          window.__heights.push({
            t: Math.round(performance.now() - start),
            h: Math.round(frame.getBoundingClientRect().height * 10) / 10,
            filled: Boolean(frame.querySelector('.sf-highlight__language')),
          });
        }
        if (performance.now() - start < 6000) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, CODE);
    await tab.waitForFunction(() => document.querySelector('#view .sf-highlight__language'), null, {timeout: 15_000}).catch(() => {});
    await tab.waitForTimeout(1000);
    const include = await tab.evaluate(() => {
      const heights = window.__heights;
      const values = heights.map((one) => one.h);
      const root = document.querySelector('#view .sf-field-include-box > .sf-highlight');
      return {
        frames: heights.length,
        firstFilled: heights.findIndex((one) => one.filled),
        min: Math.min(...values), max: Math.max(...values),
        first: heights[0], last: heights[heights.length - 1],
        language: root?.querySelector('.sf-highlight__language')?.textContent?.trim() || '',
        tokens: root ? root.querySelectorAll('[class^="hljs-"]').length : 0,
        head: Math.round(root?.querySelector('.sf-highlight__head')?.getBoundingClientRect().height || 0),
      };
    });
    ok(`${key}: include -- the value keeps one height from its first frame to after Highlight (${include.min}..${include.max} over ${include.frames} frames)`,
      include.frames > 10 && include.firstFilled > 0 && include.max - include.min <= 1, include);
    ok(`${key}: include -- highlighted in the end (language in the head, coloured tokens, head ${include.head})`,
      include.language !== '' && include.tokens > 0 && include.head >= 32, include);

    // 2. FO-1: placeholder rows while the first page loads.
    const busy = await tab.evaluate(() => {
      const list = document.querySelector('#busy .sf-list-timeline');
      return {
        rows: list?.querySelectorAll('li[data-placeholder]').length ?? -1,
        quiet: Boolean(list?.querySelector('.sf-list-timeline-quiet')),
        status: list?.querySelector('[role="status"]')?.textContent?.trim() || '',
        busy: list?.getAttribute('aria-busy'),
        bars: list?.querySelectorAll('.sf-first-paint-bar').length ?? 0,
        height: Math.round(list?.getBoundingClientRect().height || 0),
      };
    });
    ok(`${key}: timeline -- loading with no events draws three placeholder rows, says «${busy.status}», no empty line`,
      busy.rows === 3 && !busy.quiet && busy.status !== '' && busy.busy === 'true' && busy.bars === 6 && busy.height > 60, busy);
    await tab.evaluate(() => { document.getElementById('busy').loading = false; });
    await tab.waitForTimeout(200);
    const idle = await tab.evaluate(() => {
      const list = document.querySelector('#busy .sf-list-timeline');
      return {rows: list?.querySelectorAll('li[data-placeholder]').length ?? -1, quiet: list?.querySelector('.sf-list-timeline-quiet')?.textContent?.trim() || '', busy: list?.getAttribute('aria-busy')};
    });
    ok(`${key}: timeline -- not loading and still no events: the empty line, no placeholder`, idle.rows === 0 && idle.quiet === 'Изменений пока нет' && idle.busy === null, idle);

    // 3. FO-2: a note in the outline.
    await tab.evaluate(() => {
      document.getElementById('notes').items = [
        {id: 'r41', title: 'изменила скидку', actor: 'Анна', time: '2026-12-01T10:00:00+03:00', note: 'Скидка по договору от 1 декабря', change: {label: 'Скидка', before: '5', after: '7'}},
        {id: 'r40', title: 'создал запись', actor: {name: 'Система', system: true}, time: '2026-11-30T09:00:00+03:00'},
      ];
    });
    await tab.waitForTimeout(300);
    const note = await tab.evaluate(() => {
      const item = document.querySelector('#notes li[data-id="r41"]');
      const outline = item?.querySelector('.sf-list-timeline-note');
      const meta = item?.querySelector('.sf-list-timeline-meta');
      const style = outline ? getComputedStyle(outline) : null;
      return {
        text: outline?.textContent?.trim() || '',
        edge: style?.borderTopWidth, edgeStyle: style?.borderTopStyle,
        below: outline && meta ? Math.round(outline.getBoundingClientRect().top - meta.getBoundingClientRect().bottom) : null,
        kind: item?.dataset.kind,
        other: document.querySelectorAll('#notes li[data-id="r40"] .sf-list-timeline-note').length,
      };
    });
    ok(`${key}: timeline -- an event's note stands in the outline under its meta line`,
      note.text === 'Скидка по договору от 1 декабря' && note.edge === '1px' && note.edgeStyle === 'solid' && note.below !== null && note.below >= 0 && note.kind === 'event' && note.other === 0, note);

    // 4. sf-modal: no misspelt position class.
    await tab.waitForFunction(() => document.querySelector('#window .sf-modal'), null, {timeout: 10_000}).catch(() => {});
    const modal = await tab.evaluate(() => [...(document.querySelector('#window .sf-modal')?.classList || [])].filter((name) => /^sf-modal--posit/u.test(name)));
    ok(`${key}: modal -- sf-modal--position-* only`, modal.length === 1 && modal[0].startsWith('sf-modal--position-'), modal);

    ok(`${key}: a clean console`, errors.length === 0, errors);
    await context.close();
  }
}

await browser.close();
await server.close();
report();
