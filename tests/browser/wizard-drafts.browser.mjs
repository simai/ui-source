#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
//
// sf-wizard 1.5.7: what the kept draft puts back after a reload. Inside a form
// and outside one: a period (whole, its start alone, one with a preset), a
// sf-checkbox, sf-switch and native checkbox put on and taken off (on by
// default), three sf-checkbox under one name, sf-radio, a file. The answers in
// value and in the submit event; the same draft without its marks and with the
// periods outside a form as lists, as 1.5.6 and earlier wrote it; and a page
// whose fields get their code after the wizard. Pressed with the mouse at
// 1440, 768 and 390, light and dark.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const engines = option('--browsers', 'chromium').split(',');
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);

const PLACES = ['in', 'out'];
const range = (id, attrs) => `<sf-input-date id="${id}" aria-label="Период" range min-date="2026-12-01" max-date="2026-12-31" ${attrs}></sf-input-date>`;
const fields = (place) => `
  ${range(`${place}-period`, 'name="period"')}
  ${range(`${place}-start`, 'name="start"')}
  ${range(`${place}-preset`, 'name="preset" presets="last-7-days" preset="last-7-days"')}
  <sf-checkbox id="${place}-on" name="on" value="yes" label="Включить"></sf-checkbox>
  <sf-checkbox id="${place}-off" name="off" value="yes" label="Выключить" checked></sf-checkbox>
  <sf-switch id="${place}-son" name="son" label="Включить"></sf-switch>
  <sf-switch id="${place}-soff" name="soff" label="Выключить" checked></sf-switch>
  <label><input id="${place}-noff" type="checkbox" name="noff" checked> Выключить</label>
  <sf-checkbox id="${place}-red" name="colour" value="red" label="Красный" checked></sf-checkbox>
  <sf-checkbox id="${place}-green" name="colour" value="green" label="Зелёный"></sf-checkbox>
  <sf-checkbox id="${place}-blue" name="colour" value="blue" label="Синий"></sf-checkbox>
  <sf-radio id="${place}-r1" name="kind" value="one" label="Раз" checked></sf-radio>
  <sf-radio id="${place}-r2" name="kind" value="two" label="Два"></sf-radio>
  <input id="${place}-file" type="file" name="scan" aria-label="Скан">
  <sf-input id="${place}-text" name="text" label="Текст"></sf-input>`;
const wizard = `<sf-wizard id="w" remember="drafts" navigation="free" heading="Мастер">
<sf-wizard-step name="in" label="В форме" type="form"><form>${fields('in')}</form></sf-wizard-step>
<sf-wizard-step name="out" label="Без формы" type="form">${fields('out')}</sf-wizard-step>
<sf-wizard-step name="end" label="Проверка" type="review"><p>Сводка</p></sf-wizard-step></sf-wizard>`;
const BOXES = ['on', 'off', 'son', 'soff', 'noff', 'red', 'green', 'blue', 'r1', 'r2'];
// The person's marks: on what was off, off what was on.
const MARKS = {on: true, off: false, son: true, soff: false, noff: false, red: false, green: true, blue: true, r1: false, r2: true};
// A draft without marks: a name with no answer stays as the page gave it.
const OLD_MARKS = {...MARKS, off: true, soff: true, noff: true};
const PERIOD = ['2026-12-17', '2026-12-22'];
const OWN = ['2026-12-03', '2026-12-09'];
const START = '2026-12-10';

const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const LATE = /^\/distr\/smart\/(?:checkbox|switch|radio|input-date|input)\//u;
let late = false;
// Late fields: their code is held until the page says its wizard is defined (a
// fixed 1200 ms was shorter than a loaded machine needs for the wizard).
let waiting = [];
let theme = 'light';
// Every page has its files at addresses of its own: WebKit takes a script it has
// run before from its memory, no-store or not, and nothing could be held back.
let pages = 0;
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname).replace(/^\/page-\d+\//u, '/');
  if (path === '/drafts') {
    pages += 1;
    const own = `/page-${pages}/distr/`;
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='${own}';window.sfSmartPath='${own}';window.SF_BOOT_CONFIG={preloader:{enabled:false},icons:{enabled:false}};
customElements.whenDefined('sf-wizard').then(()=>{window.fieldsCameLater=!customElements.get('sf-checkbox')&&!customElements.get('sf-input-date');window.wizardIsHere=true;});</script>
<link rel="stylesheet" href="${own}core/css/core.css"><script src="${own}core/lang/ru.js"></script><script src="${own}core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)">${wizard}</body></html>`);
  }
  if (late && LATE.test(path)) await new Promise((done) => { waiting.push(done); setTimeout(done, 20000); });
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(path === '/favicon.ico' ? 204 : 404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STORE = 'sf-pref:sf-wizard/drafts';
const VIEWS = [[1440, 1000], [768, 1000], [390, 844]].flatMap(([width, height]) => ['light', 'dark'].map((look) => ({width, height, look})));

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  try {
    for (const {width, height, look} of VIEWS) for (let load = 1; load <= loads; load += 1) {
      view = `${engine} ${width} ${look} #${load}`;
      theme = look;
      late = false;
      const context = await browser.newContext({viewport: {width, height}});
      context.setDefaultTimeout(60000);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      // At rest: the page does not scroll, no calendar opens, closes or moves.
      // Pressed sooner, a day of a sheet still closing was found, and a click on
      // a moving field made Playwright scroll the page itself (known apart: a
      // calendar opened while the page glides is drawn off its field, GB38 too).
      const settle = () => page.evaluate(() => new Promise((done) => {
        const from = performance.now();
        const look = () => JSON.stringify([scrollX, scrollY, [...document.querySelectorAll('.sf-datepicker')].filter((node) => node.checkVisibility())
          .map((node) => { const box = node.getBoundingClientRect(); return [box.x, box.y, box.width, box.height, getComputedStyle(node).opacity]; })]);
        const moving = () => document.getAnimations().some((one) => one.playState === 'running' && Number.isFinite(one.effect?.getComputedTiming().endTime));
        let last = ''; let still = 0;
        const frame = () => {
          const now = look();
          still = now === last && !moving() ? still + 1 : 0;
          last = now;
          if (still >= 6 || performance.now() - from > 10000) done(); else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }));
      const open = async () => {
        // The probe looks for the wizard itself and lets the files held back go. A word
        // sent by the page waited behind those files in Firefox, and the next page cut it off.
        await page.goto(`${base}/drafts`, {waitUntil: 'commit'});
        await page.waitForFunction(() => window.wizardIsHere === true);
        late = false;
        for (const go of waiting.splice(0)) go();
        await page.waitForLoadState('load');
        await page.waitForFunction(() => customElements.get('sf-wizard') && document.querySelector('#w .sf-wizard')
          && [...document.querySelectorAll('sf-input-date, sf-checkbox, sf-switch, sf-radio, sf-input')].every((node) => node.querySelector('input')));
        await settle();
      };
      const step = async (name) => { await page.evaluate((to) => document.getElementById('w').goToStep({name: to}), name); await settle(); };
      const pick = async (id, days) => {
        await page.locator(`#${id} input`).first().click();
        for (const day of days) { await page.locator(`.sf-datepicker-day[data-date="${day}"]:visible`).first().click(); await settle(); }
        const done = page.locator('.sf-datepicker-sheet-done button:visible');
        if (await done.count()) await done.first().click();
        else await page.keyboard.press('Escape');
        await page.waitForFunction(() => ![...document.querySelectorAll('.sf-datepicker-sheet-done')].some((node) => node.checkVisibility?.()));
        await settle();
      };
      // The field's own state, what it draws and what it submits are one.
      const state = (place) => page.evaluate(([at, boxes]) => {
        const node = (id) => document.getElementById(`${at}-${id}`);
        return {
          periods: ['period', 'start', 'preset'].map((id) => node(id).value),
          drawn: ['period', 'start', 'preset'].map((id) => node(id).querySelector('input').value !== ''),
          marks: Object.fromEntries(boxes.map((id) => [id, node(id).checked === true])),
          pressed: Object.fromEntries(boxes.map((id) => [id, (node(id).matches('input') ? node(id) : node(id).querySelector('input')).checked])),
          own: boxes.filter((id) => !node(id).matches('input')).map((id) => node(id).getAttribute('value')),
          text: node('text').value,
        };
      }, [place, BOXES]);
      const answers = () => page.evaluate(() => document.getElementById('w').value);
      // The start alone can be left in the popup; the phone's sheet wants both.
      let alone = false;
      const expectAnswers = (label, got) => {
        check(`${label}: a period is start/end`, got?.period === PERIOD.join('/') && got?.preset === OWN.join('/'), got);
        check(`${label}: a start alone`, got?.start === (alone ? START : ''), got?.start);
        check(`${label}: the checked boxes`, got?.on === 'yes' && got?.son === 'on' && same(got?.colour, ['green', 'blue']) && got?.kind === 'two', got);
        check(`${label}: a box not checked has no answer`, ['off', 'soff', 'noff'].every((name) => !Object.hasOwn(got ?? {}, name)), got);
      };
      const expectState = async (label, marks) => {
        for (const place of PLACES) {
          const now = await state(place);
          check(`${label}: ${place} the periods`, same(now.periods, [PERIOD, alone ? [START, ''] : ['', ''], OWN]), now.periods);
          check(`${label}: ${place} the periods are drawn`, same(now.drawn, [true, alone, true]), now.drawn);
          check(`${label}: ${place} the marks`, same(now.marks, marks), now.marks);
          check(`${label}: ${place} the marks are drawn`, same(now.pressed, marks), now.pressed);
          check(`${label}: ${place} each box keeps its own value`, same(now.own, ['yes', 'yes', null, null, 'red', 'green', 'blue', 'one', 'two']), now.own);
          check(`${label}: ${place} the text`, now.text === 'Привет', now.text);
        }
      };

      await open();
      await page.evaluate(() => {
        window.sent = [];
        document.getElementById('w').addEventListener('sf-wizard-submit', (event) => { if (event.detail?.step) window.sent.push(JSON.parse(JSON.stringify({step: event.detail.step, values: event.detail.values}))); });
      });
      for (const place of PLACES) {
        await step(place);
        await pick(`${place}-period`, PERIOD);
        await page.locator(`#${place}-start input`).first().click();
        await settle();
        const sheet = await page.locator('.sf-datepicker-sheet-done:visible').count();
        if (sheet) { await page.locator('.sf-datepicker-sheet-close button:visible').first().click(); await settle(); } else {
          alone = true;
          await page.locator(`.sf-datepicker-day[data-date="${START}"]:visible`).first().click();
          await page.keyboard.press('Escape');
          await settle();
        }
        await pick(`${place}-preset`, OWN);
        for (const id of ['on', 'off', 'son', 'soff', 'red', 'green', 'blue', 'r2']) {
          // A forced press asks nobody what lies over the box: the phone's bar of the wizard took it. The box goes to the middle of the window first, and the press has to land in it.
          const box = page.locator(`#${place}-${id} input`).first();
          await box.evaluate((node) => node.scrollIntoView({block: 'center', behavior: 'instant'}));
          await settle();
          const over = await box.evaluate((node, field) => { const b = node.getBoundingClientRect(); const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return top?.closest(field) ? '' : String(top?.className || top?.localName); }, `#${place}-${id}`);
          if (over) throw new Error(`#${place}-${id} lies under ${over}`);
          await box.click({force: true});
          await settle();
        }
        await page.locator(`#${place}-noff`).click();
        await page.locator(`#${place}-file`).setInputFiles({name: 'scan.txt', mimeType: 'text/plain', buffer: Buffer.from('scan')});
        await page.locator(`#${place}-text input`).fill('Привет');
        await settle();
        await page.locator('#w .sf-wizard-primary button').click();
        await settle();
      }
      await expectState('filled', MARKS);
      const value = await answers();
      const sent = await page.evaluate(() => window.sent);
      for (const place of PLACES) {
        expectAnswers(`value, ${place}`, value[place]);
        expectAnswers(`the submit event, ${place}`, sent.find((one) => one.step === place)?.values);
      }
      await page.waitForTimeout(600);
      const stored = await page.evaluate((key) => localStorage.getItem(key), STORE);
      check('the draft keeps the marks', Boolean(JSON.parse(stored)?.checks?.in?.off) && value.checks === undefined, stored);

      for (const time of ['a reload', 'a second reload']) {
        await open();
        await expectState(time, MARKS);
        const again = await answers();
        for (const place of PLACES) expectAnswers(`${time}, value, ${place}`, again[place]);
      }

      late = true;
      await open();
      check('the fields got their code after the wizard', await page.evaluate(() => window.fieldsCameLater) === true, '');
      await expectState('a reload, late fields', MARKS);

      // The draft an earlier version wrote.
      const old = JSON.parse(stored);
      delete old.checks;
      for (const name of ['period', 'start', 'preset']) { const [from, to = ''] = old.value.out[name].split('/'); old.value.out[name] = [from, to]; }
      for (const slow of [false, true]) {
        late = slow;
        await page.evaluate(([key, text]) => localStorage.setItem(key, text), [STORE, JSON.stringify(old)]);
        await open();
        await expectState(`an old draft${slow ? ', late fields' : ''}`, OLD_MARKS);
      }
      check('no console errors', errors.length === 0, errors);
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
console.log(`WIZARD_DRAFTS_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
