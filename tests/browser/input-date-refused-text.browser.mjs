#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json] [--shots folder]
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright, as other probes allow.)
//
// sf-input-date 1.19.0 (Larena servers, msg-5ca1b463a6414cc4934f): typed text
// the field cannot take stays, is marked with what is wrong and holds the form.
// Typed with the keyboard and pressed with the mouse, at 1440 and 390, light
// and dark:
// - a day that does not exist, a day past the bound, a time outside its bounds
//   and off the step, over an empty field and over a stored value: the text,
//   the line under the field, aria-invalid, value, FormData, no change event;
// - nothing is marked while typing; the error goes while it is corrected;
// - «Сохранить» pressed straight from the field: the press lands on the button,
//   no form is sent, the field takes the focus; corrected, the form goes with
//   the new date;
// - the calendar opened over a refused text, closed with Escape, a day chosen;
// - input-name alone and over name (1.18.3): no entry while refused, one entry
//   under it once corrected;
// - emptied after a refused text: the error goes, a required field asks;
// - the error is the box's aria-errormessage and in its description, the box
//   keeps its label; a bound in English on an English field;
// - a masked field, the page's own error, form reset, a period.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const engines = option('--browsers', 'chromium').split(',');
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const shots = option('--shots', '');
if (shots) mkdirSync(shots, {recursive: true});
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

// id: the field; typed: what is refused; right: what is taken after it.
const FIELDS = {
  day: {attrs: '', held: '2027-01-15', typed: '31.02.2027', says: 'Такой даты нет: 31.02.2027.', right: '01.02.2027', iso: '2027-02-01'},
  bound: {attrs: 'max-date="2027-12-31"', held: '2027-01-15', typed: '01.01.2030', says: 'Дата не позже 31.12.2027.', right: '30.12.2027', iso: '2027-12-30'},
  time: {attrs: 'mode="time" min-time="09:00" max-time="18:00"', held: '10:00', typed: '08:30', says: 'Время не раньше 09:00.', right: '09:30', iso: '09:30'},
  step: {attrs: 'mode="time" minute-step="15"', held: '10:00', typed: '10:20', says: 'Минуты — с шагом 15.', right: '10:30', iso: '10:30'},
  moment: {attrs: 'mode="datetime" max-date="2027-12-31T18:00"', held: '2027-01-15T10:00', typed: '31.12.2027 19:00', says: 'Время не позже 18:00.', right: '31.12.2027 17:00', iso: '2027-12-31T17:00'},
};
const form = (id, inner) => `<form id="f-${id}" action="/sent" style="display:flex;flex-direction:column;align-items:flex-start;gap:16px;max-width:320px;margin-bottom:24px">${inner}
<sf-button id="s-${id}" native-type="submit" text="Сохранить"></sf-button></form>`;
const body = (theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={theme:false,preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/lang/ru.js"></script><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)">
${Object.entries(FIELDS).flatMap(([id, one]) => ['', 'held'].map((kind) => form(`${id}${kind}`, `<sf-input-date id="${id}${kind}" name="until" label="Срок" ${one.attrs} ${kind ? `value="${one.held}"` : ''}></sf-input-date>`))).join('\n')}
${form('mask', '<sf-input-date id="mask" name="until" label="С маской" mask></sf-input-date>')}
${form('page', '<sf-input-date id="page" name="until" label="Ошибка страницы" invalid error-message="Срок занят"></sf-input-date>')}
${form('alone', '<sf-input-date id="alone" input-name="coupon[until]" label="Действует до" max-date="2027-12-31"></sf-input-date>')}
${form('both', '<sf-input-date id="both" input-name="coupon[until]" name="until" label="Действует до" max-date="2027-12-31" value="2027-01-15"></sf-input-date>')}
${form('free', '<sf-input-date id="free" name="until" label="Действует до"></sf-input-date>')}
${form('asks', '<sf-input-date id="asks" name="until" label="Действует до" required></sf-input-date>')}
${form('english', '<sf-input-date id="english" lang="en" name="until" label="Valid until" max-date="2027-12-31"></sf-input-date>')}
${form('range', '<sf-input-date id="range" name="until" label="Период" range start-value="2027-01-10" end-value="2027-01-12"></sf-input-date>')}
<script>window.changes=[];document.addEventListener('change',(event)=>{if(event.target.matches('sf-input-date'))changes.push([event.target.id,event.detail?.value]);});
window.presses=[];document.addEventListener('submit',(event)=>{event.preventDefault();presses.push([event.target.id,[...new FormData(event.target)]]);});</script></body></html>`;

let theme = 'light';
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(body(theme));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(path === '/favicon.ico' ? 204 : 404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

const failures = [];
let checks = 0;
let view = '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (label, got, want = true) => { checks += 1; if (!same(got, want)) failures.push({view, label, got, want}); };

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  try {
    for (const [width, height] of [[1440, 900], [390, 844]]) for (const look of ['light', 'dark']) for (let load = 1; load <= loads; load += 1) {
      view = `${engine} ${width} ${look} #${load}`;
      theme = look;
      const context = await browser.newContext({viewport: {width, height}});
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const said = [];
      // The Loader's note that the icon service was slow is of the network, not of the field.
      page.on('console', (message) => { if (['warning', 'error'].includes(message.type()) && !message.text().startsWith('SFLoader icon subset font fallback')) said.push(message.text()); });
      page.on('pageerror', (error) => said.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
      await page.waitForFunction(() => [...document.querySelectorAll('sf-input-date')].every((node) => node.querySelector('input')) && [...document.querySelectorAll('sf-button')].every((node) => node.querySelector('button')));
      const settle = () => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60))); }));
      await settle();
      check('the view is drawn in its theme', await page.evaluate(() => document.documentElement.classList.contains('theme-dark')), look === 'dark');
      const box = (id) => page.locator(`#${id} input`);
      const type = async (id, text) => {
        await box(id).focus();
        await box(id).press('ControlOrMeta+a');
        await box(id).pressSequentially(text);
        await settle();
      };
      const state = (id) => page.evaluate((name) => {
        const host = document.getElementById(name);
        const input = host.querySelector('input');
        const described = (input.getAttribute('aria-describedby') || '').split(/\s+/u).filter(Boolean).map((one) => document.getElementById(one)).filter((one) => one?.checkVisibility()).map((one) => one.textContent.trim()).join(' ');
        const message = input.getAttribute('aria-errormessage');
        const told = message ? document.getElementById(message)?.textContent.trim() ?? '' : '';
        const label = [...(input.labels ?? [])].map((one) => one.textContent.trim()).join(' ') || input.getAttribute('aria-label') || '';
        return {told, label, entries: [...new FormData(host.closest('form'))], text: input.value, wrong: input.getAttribute('aria-invalid') === 'true', line: described, value: host.value, valid: host.checkValidity === undefined ? null : host.validity.valid,
          sent: [...new FormData(host.closest('form'))].map(([, value]) => value), changes: window.changes.filter(([at]) => at === name).map(([, value]) => value)};
      }, id);

      for (const [name, one] of Object.entries(FIELDS)) for (const kind of ['', 'held']) {
        const id = `${name}${kind}`;
        const former = kind ? one.held : '';
        await type(id, one.typed);
        const typing = await state(id);
        check(`${id}: nothing is marked while typing`, [typing.wrong, typing.valid], [false, true]);
        // Straight from the field to the button: leaving commits the text, and
        // the line under the field must not take the button from the pointer.
        await page.locator(`#s-${id} button`).click();
        await settle();
        const refused = await state(id);
        check(`${id}: refused`, [refused.text, refused.wrong, refused.valid, refused.value, refused.sent, refused.changes], [one.typed, true, false, former, [], []]);
        check(`${id}: says what is wrong`, refused.line.includes(one.says), true);
        check(`${id}: the message is tied to the box, the label stays`, [refused.told.includes(one.says), refused.label.includes('Срок')], [true, true]);
        check(`${id}: no form is sent`, await page.evaluate((at) => window.presses.some(([form]) => form === `f-${at}`), id), false);
        check(`${id}: the field takes the focus`, await page.evaluate((at) => document.getElementById(at).contains(document.activeElement), id));
        if (shots && load === 1) await page.locator(`#f-${id}`).screenshot({path: join(shots, `${engine}-${width}-${look}-${id}.png`)});
        await page.keyboard.press('Escape');
        await type(id, one.right);
        const corrected = await state(id);
        check(`${id}: the error goes when the text is right`, [corrected.wrong, corrected.valid, corrected.text], [false, true, one.right]);
        await page.locator(`#s-${id} button`).click();
        await settle();
        check(`${id}: the form goes with the new value`, await page.evaluate((at) => window.presses.filter(([form]) => form === `f-${at}`), id), [[`f-${id}`, [['until', one.iso]]]]);
        check(`${id}: one change`, (await state(id)).changes, [one.iso]);
      }

      for (const id of ['alone', 'both']) {
        for (const text of ['31.02.2027', '01.01.2030']) {
          await type(id, text);
          await box(id).press('Tab');
          await settle();
          const named = await state(id);
          check(`${id}: ${text} is no entry`, [named.text, named.wrong, named.entries], [text, true, []]);
        }
        await type(id, '01.02.2027');
        await page.locator(`#s-${id} button`).click();
        await settle();
        check(`${id}: corrected, one entry under input-name`, await page.evaluate((at) => window.presses.filter(([form]) => form === `f-${at}`), id), [[`f-${id}`, [['coupon[until]', '2027-02-01']]]]);
      }

      for (const [id, wrong] of [['free', false], ['asks', true]]) {
        await type(id, '31.02.2027');
        await box(id).press('Tab');
        await settle();
        check(`${id}: refused first`, (await state(id)).wrong, true);
        await box(id).focus();
        await box(id).press('ControlOrMeta+a');
        await box(id).press('Backspace');
        await settle();
        const emptied = await state(id);
        check(`${id}: emptied by the person`, [emptied.text, emptied.wrong, emptied.valid, emptied.told.includes('Выберите дату')], ['', wrong, !wrong, wrong]);
        await page.keyboard.press('Escape');
        await page.locator(`#s-${id} button`).click();
        await settle();
        const left = await state(id);
        check(`${id}: and left`, [left.text, left.wrong, left.valid, left.line.includes('Такой даты нет')], ['', wrong, !wrong, false]);
        check(`${id}: the form ${wrong ? 'waits' : 'goes'}`, await page.evaluate((at) => window.presses.some(([form]) => form === `f-${at}`), id), !wrong);
      }

      await type('english', '01/01/2030');
      await box('english').press('Tab');
      await settle();
      const english = await state('english');
      check('an English field writes the bound the English way', [english.wrong, english.told.includes('12/31/2027')], [true, true]);

      // Escape before the text is committed closes the calendar and keeps it.
      await box('day').click();
      await settle();
      await type('day', '31.02.2027');
      await page.keyboard.press('Escape');
      await settle();
      check('Escape while typing keeps the text, unjudged', await state('day').then(({text, wrong}) => [text, wrong]), ['31.02.2027', false]);

      // The calendar over a refused text.
      await type('day', '31.02.2027');
      await box('day').press('Tab');
      await settle();
      await box('day').click();
      await settle();
      await page.keyboard.press('Escape');
      await settle();
      let now = await state('day');
      check('the calendar opened and closed keeps the refused text', [now.text, now.wrong], ['31.02.2027', true]);
      await box('day').click();
      await settle();
      const day = page.locator('.sf-datepicker-day:not([disabled]):not(.disabled):visible').nth(12);
      const chosen = await day.getAttribute('data-date');
      await day.click();
      await settle();
      now = await state('day');
      check('a day chosen takes its place', [now.wrong, now.valid, now.value, now.sent], [false, true, chosen, [chosen]]);
      await page.keyboard.press('Escape');

      await type('mask', '31022027');
      await box('mask').press('Enter');
      await settle();
      now = await state('mask');
      check('a masked field', [now.text, now.wrong, now.valid], ['31.02.2027', true, false]);
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.getElementById('f-mask').reset());
      await settle();
      now = await state('mask');
      check('form.reset() takes the text and the error away', [now.wrong, now.valid, now.value, now.text.replace(/[_.]/gu, '')], [false, true, '', '']);

      await type('page', '31.02.2027');
      await box('page').press('Tab');
      await settle();
      now = await state('page');
      check('the page\'s own words win', [now.line.includes('Срок занят'), now.line.includes('Такой даты нет'), now.valid], [true, false, false]);

      await box('range').focus();
      await page.keyboard.type('31');
      now = await state('range');
      check('a period takes no typing', [now.text, now.wrong, now.sent], ['10.01.2027 – 12.01.2027', false, ['2027-01-10/2027-01-12']]);
      check('the console is clean', said, []);
      await context.close();
    }
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, checks, failures}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 60)}, null, 1));
  process.exit(1);
}
console.log(`INPUT_DATE_REFUSED_TEXT_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
