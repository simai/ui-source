#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
//
// sf-wizard finds a field by the name it submits under (1.5.6): sf-input-date
// names its form entry with input-name, which wins over name (1.18.3). The
// wizard kept the answer under the entry's name and looked the field up by its
// name attribute, so with two different names the kept date did not come back
// after a reload; outside a form it missed a field with input-name alone.
//
// name | input-name | the same twice | two different, inside a form and
// outside one, date, date-time and time typed with the keyboard: the answers in
// value and in the submit event, back and next, the review, a reload; a draft
// that holds the answer under the name attribute (GB38 wrote it so); a period;
// a required field's name in the invalid event; crossed names, a date with name
// x and input-name i beside a text field named x: neither gets the other's
// answer. Beside them the fields that have one name (text, textarea, checkbox,
// switch, native controls) keep and return what they did.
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

const NAMES = {
  name: {attrs: 'name="n-*"', gets: 'n'},
  input: {attrs: 'input-name="i-*"', gets: 'i'},
  same: {attrs: 'name="s-*" input-name="s-*"', gets: 's'},
  both: {attrs: 'name="m-*" input-name="b-*"', gets: 'b'},
};
const MODES = {
  date: {attrs: '', typed: '15.12.2026', value: '2026-12-15'},
  datetime: {attrs: 'mode="datetime"', typed: '15.12.2026 10:30', value: '2026-12-15T10:30'},
  time: {attrs: 'mode="time"', typed: '10:30', value: '10:30'},
};
const fields = (place) => Object.entries(NAMES).flatMap(([names, n]) => Object.entries(MODES).map(([mode, m]) => ({
  id: `${place}-${names}-${mode}`, names, mode, place, key: `${n.gets}-${names}-${mode}`, value: m.value, typed: m.typed,
  tag: `<sf-input-date id="${place}-${names}-${mode}" aria-label="Дата" ${m.attrs} ${n.attrs.replaceAll('*', `${names}-${mode}`)}></sf-input-date>`,
})));
const others = (place) => `<sf-input id="${place}-text" name="text" label="Текст"></sf-input>
  <sf-checkbox id="${place}-check" name="check" value="yes" label="Да"></sf-checkbox>
  <label><input id="${place}-r1" type="radio" name="radio" value="one"> раз</label><label><input id="${place}-r2" type="radio" name="radio" value="two"> два</label>
  <label>Заметка <textarea id="${place}-note" name="note"></textarea></label>`;
const OTHERS = {text: 'Привет', check: 'yes', radio: 'two', note: 'строка'};
const inside = fields('in');
const outside = fields('out');
const wizard = `<sf-wizard id="w" remember="names" navigation="free" heading="Мастер">
<sf-wizard-step name="in" label="В форме" type="form"><form>${inside.map((f) => f.tag).join('')}${others('in')}</form></sf-wizard-step>
<sf-wizard-step name="out" label="Без формы" type="form">${outside.map((f) => f.tag).join('')}${others('out')}</sf-wizard-step>
<sf-wizard-step name="check" label="Проверка" type="review"><p>Сводка</p></sf-wizard-step>
</sf-wizard>`;
const range = (attrs, id) => `<sf-input-date id="${id}" aria-label="Период" range min-date="2026-12-01" max-date="2026-12-31" ${attrs}></sf-input-date>`;
const periods = `<sf-wizard id="w" remember="periods" navigation="free" heading="Периоды">
<sf-wizard-step name="in" label="В форме" type="form"><form>${range('name="rn"', 'in-rn')}${range('name="rm" input-name="rb"', 'in-rb')}</form></sf-wizard-step>
<sf-wizard-step name="out" label="Без формы" type="form">${range('name="rn"', 'out-rn')}${range('input-name="ri"', 'out-ri')}</sf-wizard-step>
</sf-wizard>`;
const must = `<sf-wizard id="w" heading="Обязательные"><sf-wizard-step name="in" label="В форме" type="form"><form>
<sf-input-date aria-label="Дата" required name="n"></sf-input-date><sf-input-date aria-label="Дата" required input-name="i"></sf-input-date>
<sf-input-date aria-label="Дата" required name="m" input-name="b"></sf-input-date><sf-input name="text" label="Текст" required></sf-input></form></sf-wizard-step>
<sf-wizard-step name="end" label="Итог" type="review"></sf-wizard-step></sf-wizard>`;

const crossed = (place) => `<sf-input-date id="${place}-date" aria-label="Дата" name="x" input-name="i"></sf-input-date><sf-input id="${place}-text" name="x" label="Текст"></sf-input>`;
const swapped = (place) => `<sf-input-date id="${place}-ab" aria-label="Первая" name="a" input-name="b"></sf-input-date><sf-input-date id="${place}-ba" aria-label="Вторая" name="b" input-name="a"></sf-input-date>`;
const swap = `<sf-wizard id="w" remember="swap" navigation="free" heading="Накрест"><sf-wizard-step name="in" label="В форме" type="form"><form>${swapped('in')}</form></sf-wizard-step>
<sf-wizard-step name="out" label="Без формы" type="form">${swapped('out')}</sf-wizard-step></sf-wizard>`;
const cross = `<sf-wizard id="w" remember="cross" navigation="free" heading="Имена"><sf-wizard-step name="in" label="В форме" type="form"><form>${crossed('in')}</form></sf-wizard-step>
<sf-wizard-step name="out" label="Без формы" type="form">${crossed('out')}</sf-wizard-step></sf-wizard>`;
const rest = (place) => `<sf-input id="${place}-a" name="a" label="Текст"></sf-input><sf-input-textarea id="${place}-b" name="b" label="Текст"></sf-input-textarea>
<sf-checkbox id="${place}-c" name="c" value="yes" label="Да"></sf-checkbox><sf-switch id="${place}-d" name="d" value="on" label="Да"></sf-switch>
<input id="${place}-e" name="e" aria-label="e"><textarea id="${place}-f" name="f" aria-label="f"></textarea>
<select id="${place}-g" name="g" aria-label="g"><option value="1">1</option><option value="2">2</option></select><input id="${place}-h" type="checkbox" name="h" value="yes" aria-label="h">`;
const single = `<sf-wizard id="w" remember="single" navigation="free" heading="Поля"><sf-wizard-step name="in" label="В форме" type="form"><form>${rest('in')}</form></sf-wizard-step>
<sf-wizard-step name="out" label="Без формы" type="form">${rest('out')}</sf-wizard-step></sf-wizard>`;

const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const pages = {'/names': wizard, '/periods': periods, '/must': must, '/cross': cross, '/swap': swap, '/single': single};
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (pages[path]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(`<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},icons:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/lang/ru.js"></script><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)">${pages[path]}</body></html>`);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(path === '/favicon.ico' ? 204 : 404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const kept = {};
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STORE = 'sf-pref:sf-wizard/names';

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true});
  try {
    for (let load = 1; load <= loads; load += 1) {
      view = `${engine} #${load}`;
      const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
      context.setDefaultTimeout(60000);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60)))));
      const ready = async () => {
        await page.waitForFunction(() => customElements.get('sf-wizard') && document.querySelector('#w .sf-wizard')
          && [...document.querySelectorAll('sf-input-date, sf-input, sf-input-textarea, sf-checkbox, sf-switch')].every((node) => node.querySelector('input, textarea')));
        await settle();
      };
      const open = async (path) => { await page.goto(`${base}${path}`, {waitUntil: 'load'}); await ready(); };
      const step = async (name) => { await page.evaluate((to) => document.getElementById('w').goToStep({name: to}), name); await settle(); };
      const answers = () => page.evaluate(() => document.getElementById('w').value);
      const held = (ids) => page.evaluate((list) => Object.fromEntries(list.map((id) => [id, document.getElementById(id).value])), ids);
      const otherFields = (place) => page.evaluate((at) => ({
        text: document.getElementById(`${at}-text`).value, check: document.getElementById(`${at}-check`).checked === true ? 'yes' : '',
        radio: document.querySelector(`#${at}-r1`).checked ? 'one' : document.querySelector(`#${at}-r2`).checked ? 'two' : '', note: document.getElementById(`${at}-note`).value,
      }), place);
      const expected = (list) => ({...Object.fromEntries(list.map((f) => [f.key, f.value])), ...OTHERS});
      const compare = (label, got, list, reloaded = false) => {
        for (const f of list) check(`${label}: ${f.id}`, got?.[f.key] === f.value, {got: got?.[f.key] ?? null, value: f.value});
        for (const [name, value] of Object.entries(OTHERS)) if (!reloaded || name !== 'check') check(`${label}: ${list[0].place} ${name}`, got?.[name] === value, got?.[name] ?? null);
        const known = Object.keys(expected(list));
        const extra = Object.keys(got ?? {}).filter((key) => !known.includes(key));
        check(`${label}: ${list[0].place} no other name`, extra.length === 0, extra);
      };
      // A reload does not put a sf-checkbox or a period back, whatever their
      // names (1.5.5 as well): recorded, not checked.
      const shown = async (label, reloaded = false, due = (list) => list) => {
        for (const list of [inside, outside].map(due)) {
          const values = await held(list.map((f) => f.id));
          for (const f of list) check(`${label}: ${f.id}`, values[f.id] === f.value, {got: values[f.id], value: f.value});
          const rest = await otherFields(list[0].place);
          const others = reloaded ? {...OTHERS, check: rest.check} : OTHERS;
          check(`${label}: ${list[0].place} the other fields`, same(rest, others), rest);
          if (reloaded) kept[`${engine} sf-checkbox after a reload`] = rest.check;
        }
      };

      // Fill both steps by hand.
      await open('/names');
      await page.evaluate(() => {
        window.sent = [];
        document.getElementById('w').addEventListener('sf-wizard-submit', (event) => { if (event.detail?.step) window.sent.push(JSON.parse(JSON.stringify({step: event.detail.step, values: event.detail.values}))); });
      });
      for (const [place, list] of [['in', inside], ['out', outside]]) {
        await step(place);
        for (const f of list) {
          const box = page.locator(`#${f.id} input`);
          await box.click(); await box.press('ControlOrMeta+a'); await box.pressSequentially(f.typed); await box.press('Tab');
          await page.keyboard.press('Escape'); await settle();
        }
        await page.locator(`#${place}-text input`).fill(OTHERS.text);
        await page.locator(`#${place}-check input`).check({force: true});
        await page.locator(`#${place}-r2`).check();
        await page.locator(`#${place}-note`).fill(OTHERS.note);
        await settle();
        await page.evaluate(() => document.getElementById('w').next());
        await settle();
      }
      const value = await answers();
      compare('value at the review', value.in, inside);
      compare('value at the review', value.out, outside);
      const sent = await page.evaluate(() => window.sent);
      compare('the submit event', sent.find((one) => one.step === 'in')?.values, inside);
      compare('the submit event', sent.find((one) => one.step === 'out')?.values, outside);

      // Back and next.
      await step('in'); await step('out'); await step('check');
      await shown('back and next');

      // A reload.
      await page.waitForTimeout(600);
      const stored = await page.evaluate((key) => localStorage.getItem(key), STORE);
      check('the draft is kept', typeof stored === 'string', stored);
      await open('/names');
      await shown('after a reload', true);
      const again = await answers();
      check('after a reload: the review step is open', await page.evaluate(() => document.getElementById('w').current) === 'check', '');
      compare('after a reload, value', again.in, inside, true);
      compare('after a reload, value', again.out, outside, true);
      kept[engine] = Object.fromEntries(Object.entries(again.in ?? {}).filter(([key]) => /^(n-|s-|text|check|radio|note)/u.test(key)));

      // A draft GB38 wrote: the answer of a field with two names is under its name attribute.
      // It never held one of a field with input-name alone (1.5.5 found no answer there), so that field stays empty.
      const old = JSON.parse(stored);
      old.v = 1;
      for (const place of Object.keys(old.value)) old.value[place] = Object.fromEntries(Object.entries(old.value[place]).filter(([key]) => !key.startsWith('i-')).map(([key, one]) => [key.replace(/^b-both-/u, 'm-both-'), one]));
      const before = JSON.stringify(old);
      const dueOld = (list) => list.map((f) => (f.names === 'input' ? {...f, value: ''} : f));
      check('the old draft differs', before !== stored, '');
      await page.evaluate(([key, text]) => localStorage.setItem(key, text), [STORE, before]);
      await open('/names');
      await shown('a draft under the name attribute', true, dueOld);
      const renewed = await answers();
      compare('a draft under the name attribute, value', renewed.in, dueOld(inside), true);

      // Periods, picked with the mouse.
      await open('/periods');
      for (const [place, ids] of [['in', ['in-rn', 'in-rb']], ['out', ['out-rn', 'out-ri']]]) {
        await step(place);
        for (const id of ids) {
          await page.locator(`#${id} input`).click();
          for (const day of ['2026-12-17', '2026-12-22']) { await page.locator(`#${id} .sf-datepicker-day[data-date="${day}"]:visible`).first().click(); await settle(); }
          await page.keyboard.press('Escape'); await settle();
        }
      }
      const period = await answers();
      check('a period in a form, by name', period.in?.rn === '2026-12-17/2026-12-22', period.in);
      check('a period in a form, two names', period.in?.rb === '2026-12-17/2026-12-22', period.in);
      check('a period outside a form, by name', same(period.out?.rn, ['2026-12-17', '2026-12-22']), period.out);
      check('a period outside a form, input-name alone', same(period.out?.ri, ['2026-12-17', '2026-12-22']), period.out);
      await page.waitForTimeout(600);
      await open('/periods');
      kept[`${engine} periods after a reload`] = await held(['in-rn', 'in-rb', 'out-rn', 'out-ri']);

      // Crossed names.
      const typeDate = async (id, typed) => {
        const box = page.locator(`#${id} input`);
        await box.click(); await box.press('ControlOrMeta+a'); await box.pressSequentially(typed); await box.press('Tab');
        await page.keyboard.press('Escape'); await settle();
      };
      const pair = {i: '2026-12-15', x: 'Привет'};
      const crossHeld = () => held(['in-date', 'in-text', 'out-date', 'out-text']);
      const drawn = {'in-date': pair.i, 'in-text': pair.x, 'out-date': pair.i, 'out-text': pair.x};
      const putDraft = (key, step1, step2, v = 1) => page.evaluate(([name, a, b, version]) => {
        const draft = JSON.parse(localStorage.getItem(name));
        draft.value = {in: a, out: b};
        draft.v = version;
        localStorage.setItem(name, JSON.stringify(draft));
      }, [key, step1, step2, v]);
      await open('/cross');
      for (const place of ['in', 'out']) { await step(place); await typeDate(`${place}-date`, '15.12.2026'); await page.locator(`#${place}-text input`).fill(pair.x); await settle(); }
      const crossValue = await answers();
      check('crossed names in a form', crossValue.in?.i === pair.i && crossValue.in?.x === pair.x, crossValue.in);
      check('crossed names outside a form', crossValue.out?.i === pair.i && crossValue.out?.x === pair.x, crossValue.out);
      await page.waitForTimeout(600);
      await open('/cross');
      let now = await crossHeld();
      check('crossed names after a reload', same(now, drawn), now);
      const CROSS = 'sf-pref:sf-wizard/cross';
      // GB38 merged the two under x: neither can be told, neither is written.
      await putDraft(CROSS, {x: [pair.i, pair.x]}, {x: [pair.i, pair.x]});
      await open('/cross');
      now = await crossHeld();
      check('crossed names, a merged old draft', Object.values(now).every((one) => one === ''), now);
      // An answer under x is the text field's, the date does not get it.
      await putDraft(CROSS, {x: pair.x}, {x: pair.x}, 2);
      await open('/cross');
      now = await crossHeld();
      check('crossed names, x goes to the text field alone', same(now, {'in-date': '', 'in-text': pair.x, 'out-date': '', 'out-text': pair.x}), now);

      // The same in an old draft (one of the two was disabled): whose it is cannot be told.
      await putDraft(CROSS, {x: pair.x}, {x: pair.x});
      await open('/cross');
      now = await crossHeld();
      check('crossed names, an old answer nobody can place', Object.values(now).every((one) => one === ''), now);

      // Two dates whose names are crossed: never swapped, new draft or old.
      await open('/swap');
      for (const place of ['in', 'out']) { await step(place); await typeDate(`${place}-ab`, '15.12.2026'); await typeDate(`${place}-ba`, '20.12.2026'); }
      const swapIds = ['in-ab', 'in-ba', 'out-ab', 'out-ba'];
      const dates = {'in-ab': '2026-12-15', 'in-ba': '2026-12-20', 'out-ab': '2026-12-15', 'out-ba': '2026-12-20'};
      await page.waitForTimeout(600);
      await open('/swap');
      now = await held(swapIds);
      check('two dates crossed, after a reload', same(now, dates), now);
      const byName = {a: '2026-12-15', b: '2026-12-20'};
      await putDraft('sf-pref:sf-wizard/swap', byName, byName);
      await open('/swap');
      now = await held(swapIds);
      check('two dates crossed, an old draft', same(now, dates), now);

      // The fields with one name; what a reload puts back is recorded.
      await open('/single');
      for (const place of ['in', 'out']) {
        await step(place);
        await page.locator(`#${place}-a input`).fill('a1'); await page.locator(`#${place}-b textarea`).first().fill('b1');
        await page.locator(`#${place}-c input`).check({force: true}); await page.locator(`#${place}-d input`).check({force: true});
        await page.locator(`#${place}-e`).fill('e1'); await page.locator(`#${place}-f`).fill('f1');
        await page.locator(`#${place}-g`).selectOption('2'); await page.locator(`#${place}-h`).check(); await settle();
      }
      const singleValue = await answers();
      const all = {a: 'a1', b: 'b1', c: 'yes', d: 'on', e: 'e1', f: 'f1', g: '2', h: 'yes'};
      check('fields with one name in a form', Object.entries(all).every(([key, one]) => singleValue.in?.[key] === one), singleValue.in);
      check('fields with one name outside a form', Object.entries(all).every(([key, one]) => singleValue.out?.[key] === one), singleValue.out);
      await page.waitForTimeout(600);
      await open('/single');
      const back = await page.evaluate(() => Object.fromEntries(['in', 'out'].flatMap((place) => [...'abcdefgh'].map((key) => {
        const node = document.getElementById(`${place}-${key}`);
        return [`${place}-${key}`, 'cdh'.includes(key) ? node.checked === true : node.value];
      }))));
      kept[`${engine} fields with one name after a reload`] = back;
      for (const place of ['in', 'out']) {
        const got = ['a', 'b', 'e', 'f', 'g', 'h'].map((key) => back[`${place}-${key}`]);
        check(`fields with one name after a reload: ${place}`, same(got, ['a1', 'b1', 'e1', 'f1', '2', true]), got);
      }

      // The invalid event names the fields as they submit.
      await open('/must');
      const wrong = await page.evaluate(async () => {
        const w = document.getElementById('w');
        const said = new Promise((done) => { w.addEventListener('sf-wizard-invalid', (event) => { if (event.detail?.fields) done(event.detail.fields); }); setTimeout(() => done(null), 2000); });
        w.next();
        return said;
      });
      check('the invalid event', same(wrong, ['n', 'i', 'b', 'text']), wrong);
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
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, checks, failures, kept}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 60)}, null, 1));
  process.exit(1);
}
console.log(`WIZARD_FIELD_NAMES_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
