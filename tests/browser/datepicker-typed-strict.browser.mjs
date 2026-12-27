#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// Typed dates are read whole (ui-admin, 2026-10-22: «20.11.202630.10.2026», two
// dates glued by a paste, was stored as the date 202630-11-20). On the built
// bytes, in a DD.MM.YYYY field holding 20.11.2026:
// - a glued pair, a five-digit year, a year below 1000, a date with something
//   after it, a day the month does not have and a half-typed masked date are not
//   dates. Since sf-input-date 1.19.0 (owner decision q-4b40e91cbd, 2026-12-26)
//   the text stays, the field is marked and says why, the value stays
//   2026-11-20, no change is said, the form's data has no entry for the field
//   and the form is not sent, by Enter and by its button;
// - 05.12.2026, 6.1.2026, 07/12/2026 and 2026-12-08 are read as dates, each said once,
//   and take the error away; the form then goes with the date;
// - a YYYY-MM-DD field reads its own format the same way;
// - a range keeps two values apart: start and end set as two dates stay two,
//   and a start-value holding two glued dates is not a date.
import {resolve, join} from 'node:path';
import {existsSync, readFileSync} from 'node:fs';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const styles = ['core/core/css/core.css', 'core/core/css/utility.full.css', 'component/component/inputs/css/inputs.css',
  'component/component/buttons/css/buttons.css', 'component/component/icon-buttons/css/icon-buttons.css',
  'component/component/datepicker/css/datepicker.css', 'smart/smart/input-date/css/input-date.css'];
const modules = ['core/core/js/core.js', 'core/core/js/smart-base.js', 'smart/smart/icon/js/icon.js', 'smart/smart/button/js/button.js',
  'smart/smart/button-icon/js/button-icon.js', 'smart/smart/input/js/input.js', 'smart/smart/input-date/js/input-date.js'];

const failures = [];
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 1000, height: 900}});
  const origin = 'http://probe.test';
  await page.route(`${origin}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="ru"><head><meta charset="utf-8"></head><body></body></html>'});
    const path = join(out, url.pathname);
    return existsSync(path)
      ? route.fulfill({status: 200, contentType: path.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', body: readFileSync(path)})
      : route.fulfill({status: 404, body: ''});
  });
  page.on('pageerror', (error) => failures.push({name: 'page error', said: error.message}));
  await page.goto(`${origin}/`);
  await page.setContent(`<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"></head><body style="margin:20px">
    <form id="form"><sf-input-date id="typed" name="until" value="2026-11-20" aria-label="Дата"></sf-input-date><button id="send">Сохранить</button></form>
    <p><sf-input-date id="iso" format="YYYY-MM-DD" aria-label="Дата"></sf-input-date></p>
    <p><sf-input-date id="masked" mask aria-label="Дата"></sf-input-date></p>
    <p><sf-input-date id="range" range aria-label="Период"></sf-input-date></p>
  </body></html>`);
  for (const path of styles) await page.addStyleTag({url: `${origin}/${path}`}).catch(() => {});
  for (const path of modules) await page.addScriptTag({url: `${origin}/${path}`, type: 'module'});
  await page.waitForFunction(() => customElements.get('sf-input-date') && document.querySelector('#typed input') && document.querySelector('#masked input'), null, {timeout: 8000});
  await page.waitForTimeout(400);

  await page.evaluate(() => {
    window.said = {};
    window.sent = [];
    document.getElementById('form').addEventListener('submit', (event) => { event.preventDefault(); window.sent.push([...new FormData(event.target)]); });
    for (const node of document.querySelectorAll('sf-input-date')) {
      window.said[node.id] = [];
      node.addEventListener('change', (event) => { if (event.target === node) window.said[node.id].push(event.detail?.value); });
    }
  });
  const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const type = async (id, text, key = 'Enter') => {
    await page.fill(`#${id} input`, text);
    await page.press(`#${id} input`, key);
    await settle();
    return page.evaluate((id) => {
      const node = document.getElementById(id);
      const input = node.querySelector('input');
      const told = document.getElementById(input.getAttribute('aria-errormessage'));
      return {value: node.value, field: input.value, said: window.said[id].splice(0), marked: input.getAttribute('aria-invalid') === 'true',
        why: told?.checkVisibility() ? told.textContent.trim() : '', valid: node.validity.valid, entries: node.form ? [...new FormData(node.form)] : null, sent: window.sent.splice(0)};
    }, id);
  };

  // A date written whole that is none is told as such; anything else is told the form.
  const WHY = (text) => (/^\d\d\.\d\d\.\d{4}$/u.test(text) ? `Такой даты нет: ${text}.` : 'Введите дату в виде ДД.ММ.ГГГГ.');
  for (const wrong of ['20.11.202630.10.2026', '20.11.2026 30.10.2026', '20.11.20263', '20.11.0999', '20.11.2026x', '31.11.2026', '2026', '20.11']) {
    for (const key of ['Enter', 'Tab']) {
      const got = await type('typed', wrong, key);
      check(`«${wrong}» (${key}) is not a date: the text stays, the value too, no change is said`,
        got.value === '2026-11-20' && got.field === wrong && got.said.length === 0, {wrong, got});
      check(`«${wrong}» (${key}) is marked and says why`, got.marked && got.why === WHY(wrong) && !got.valid, {wrong, got});
      await page.click('#send');
      await settle();
      const sent = await page.evaluate(() => window.sent.splice(0));
      check(`«${wrong}» (${key}) holds the form and is no entry of it`, !got.entries.length && !got.sent.length && !sent.length, {wrong, got, sent});
    }
  }
  for (const [text, iso] of [['05.12.2026', '2026-12-05'], ['6.1.2026', '2026-01-06'], ['07/12/2026', '2026-12-07'], ['2026-12-08', '2026-12-08'], ['07.12.1000', '1000-12-07'], ['08.12.9999', '9999-12-08']]) {
    const got = await type('typed', text);
    check(`«${text}» is ${iso}, said once`, got.value === iso && got.said.length === 1 && got.said[0] === iso, {text, got});
    check(`«${text}» takes the error away`, !got.marked && !got.why && got.valid, {text, got});
  }

  await page.click('#send');
  await settle();
  const gone = await page.evaluate(() => window.sent.splice(0));
  check('the corrected form goes with the date', JSON.stringify(gone.at(-1)) === '[["until","9999-12-08"]]', {gone});

  // The field's own format.
  await type('iso', '2026-02-03');
  for (const wrong of ['2026-02-0304.05.2026', '20260-02-03', '03.02.2026x']) {
    const got = await type('iso', wrong);
    check(`YYYY-MM-DD: «${wrong}» is not a date`, got.value === '2026-02-03' && got.said.length === 0, {wrong, got});
  }
  const own = await type('iso', '2026/02/09');
  check('YYYY-MM-DD reads its own format', own.value === '2026-02-09', own);

  // A masked field: a half-typed date is not a date.
  await type('masked', '03.04.2026');
  const half = await type('masked', '04.05.20');
  check('a half-typed masked date is not a date', half.value === '2026-04-03' && half.said.length === 0, half);

  // A range keeps two dates apart, and a glued start is not a date.
  const range = await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const node = document.getElementById('range');
    node.value = ['2026-11-20', '2026-11-30'];
    await frame();
    const two = {value: node.value, field: node.querySelector('input').value};
    node.value = ['20.11.202630.11.2026', ''];
    await frame();
    const glued = {value: node.value, start: node.startDate, field: node.querySelector('input').value};
    node.value = ['20.11.2026', '30.11.2026'];
    await frame();
    const formatted = {start: node.startDate?.getFullYear(), end: node.endDate?.getDate(), field: node.querySelector('input').value};
    return {two, glued, formatted};
  });
  check('a range shows its two dates', range.two.field === '20.11.2026 – 30.11.2026', range);
  check('a glued start is not a date', range.glued.start === null && range.glued.field === '', range);
  check('a range in the display format keeps its two dates', range.formatted.start === 2026 && range.formatted.end === 30
    && range.formatted.field === '20.11.2026 – 30.11.2026', range);
} finally {
  await browser.close();
}

if (failures.length) { console.error(JSON.stringify({failures}, null, 1)); process.exit(1); }
console.log('DATEPICKER_TYPED_STRICT_OK');
