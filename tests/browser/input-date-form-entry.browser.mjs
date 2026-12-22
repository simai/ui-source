#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright, as other probes allow.)
//
// What a form gets from sf-input-date, and under which name (1.18.3, Larena on
// pair GB38): input-name is the form name and wins over name, but the browser
// named the entry after the host's own name attribute, so input-name alone
// sent nothing and both sent name.
// - every mode (date, datetime, time, a period, half a period, a calendar in
//   the page, a read-only field) x name | input-name | both | the same twice |
//   neither x empty and written in markup: exactly one entry under the right
//   name, none without a name;
// - typed with the keyboard and picked with the mouse;
// - the query string a real GET submit sends to a server;
// - form reset, disabled on the element and by a fieldset, required, names
//   changed after connection, a value cleared, the property inputName, the
//   former tag sf-datepicker, a field outside its form (form="id").
// The rows whose name is `name` are recorded apart (--record), so two builds
// can be compared: what they send must not move by a byte.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const engines = option('--browsers', 'chromium').split(',');
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);

const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};
let current = '';
let sent = [];
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/probe' || path === '/sent') {
    if (path === '/sent') sent.push(request.url.replace(/^\/sent\??/u, ''));
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(path === '/sent' ? '<!doctype html><title>sent</title><p id="sent">sent</p>' : current);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(path === '/favicon.ico' ? 204 : 404);
    return response.end();
  }
  const charset = ['.js', '.mjs', '.css', '.json', '.svg', '.html'].includes(extname(file)) ? '; charset=utf-8' : '';
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}${charset}`, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const shell = (body) => `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},icons:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/lang/ru.js"></script>
<script src="/distr/core/js/core.js"></script></head><body style="margin:0;padding:16px;background:var(--sf-surface-0)">
${body}
</body></html>`;

// The tag's former name, written on purpose: old pages still carry it.
const FORMER = 'sf-datepicker';

const NAMES = {
  name: {attrs: 'name="n"', gets: 'n'},
  input: {attrs: 'input-name="i"', gets: 'i'},
  both: {attrs: 'name="n" input-name="i"', gets: 'i'},
  same: {attrs: 'name="n" input-name="n"', gets: 'n'},
  neither: {attrs: '', gets: ''},
};
const MODES = {
  date: {attrs: '', written: 'date="2026-12-15"', value: '2026-12-15'},
  value: {attrs: '', written: 'value="2026-12-15"', value: '2026-12-15'},
  datetime: {attrs: 'mode="datetime"', written: 'date="2026-12-15T10:30"', value: '2026-12-15T10:30'},
  time: {attrs: 'mode="time"', written: 'date="10:30"', value: '10:30'},
  range: {attrs: 'range', written: 'start-value="2026-12-15" end-value="2026-12-20"', value: '2026-12-15/2026-12-20'},
  half: {attrs: 'range', written: 'start-value="2026-12-15"', value: '2026-12-15'},
  inline: {attrs: 'input="false"', written: 'date="2026-12-15"', value: '2026-12-15'},
  readonly: {attrs: 'readonly', written: 'date="2026-12-15"', value: '2026-12-15'},
};
const matrix = [];
for (const [mode, m] of Object.entries(MODES)) {
  for (const [names, n] of Object.entries(NAMES)) {
    for (const filled of [false, true]) {
      if (!filled && ['value', 'half'].includes(mode)) continue;
      matrix.push({id: `m-${mode}-${names}-${filled ? 'written' : 'empty'}`, tag: `<sf-input-date aria-label="Дата" ${m.attrs} ${n.attrs} ${filled ? m.written : ''}></sf-input-date>`,
        expect: n.gets ? [[n.gets, filled ? m.value : '']] : []});
    }
  }
}

const failures = [];
const kept = {};
let checks = 0;
let view = '';
const check = (label, ok, got) => {
  checks += 1;
  if (!ok) failures.push({view, label, got});
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true});
  kept[engine] = {};
  // What a field named by `name` sends, for the comparison of two builds.
  const keep = (key, value) => {
    if (kept[engine][key] !== undefined && !same(kept[engine][key], value)) failures.push({view, label: `${key} differs between loads`, got: [kept[engine][key], value]});
    kept[engine][key] = value;
  };
  try {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    context.setDefaultTimeout(60000);
    const open = async (body) => {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error.message)));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      current = shell(body);
      await page.goto(`${base}/probe`, {waitUntil: 'load'});
      await page.waitForFunction((former) => [...document.querySelectorAll(`sf-input-date, ${former}`)].every((node) => node.querySelector('input, .sf-datepicker-day')), FORMER, {timeout: 60000});
      const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))));
      await settle();
      const entries = (id) => page.evaluate((form) => [...new FormData(document.getElementById(form))], id);
      const type = async (id, text) => {
        const box = page.locator(`#${id} input`);
        await box.click();
        await box.press('ControlOrMeta+a');
        if (text) await box.pressSequentially(text);
        else await box.press('Delete');
        await box.press('Tab');
        await settle();
        // The calendar the click opened would cover the next field.
        await page.keyboard.press('Escape');
        await settle();
      };
      // The calendar opens on a click on the field; the days are pressed with the mouse.
      const pick = async (id, days) => {
        await page.locator(`#${id} input`).click();
        for (const day of days) {
          await page.locator(`#${id} .sf-datepicker-day[data-date="${day}"]:visible`).first().click();
          await settle();
        }
        await page.keyboard.press('Escape');
        await settle();
      };
      const done = async () => {
        check('no console errors', errors.length === 0, errors);
        await page.close();
      };
      return {page, settle, entries, type, pick, done};
    };

    for (let load = 1; load <= loads; load += 1) {
      view = `${engine} #${load}`;

      // Every mode by every pair of names, empty and written in markup.
      {
        const {entries, done} = await open(matrix.map((one) => `<form id="${one.id}">${one.tag}</form>`).join('\n'));
        for (const one of matrix) {
          const got = await entries(one.id);
          check(one.id, same(got, one.expect), {got, expect: one.expect});
          if (one.id.includes('-name-')) keep(one.id, got);
        }
        await done();
      }

      // Typed and picked, by each pair of names.
      for (const [names, n] of Object.entries(NAMES)) {
        const field = (id, attrs) => `<form id="f-${id}"><sf-input-date id="${id}" aria-label="Дата" ${attrs} ${n.attrs}></sf-input-date></form>`;
        const {page, entries, type, pick, settle, done} = await open([
          field('t-date', ''), field('t-datetime', 'mode="datetime"'), field('t-time', 'mode="time"'),
          field('p-date', 'min-date="2026-12-01" max-date="2026-12-31"'),
          field('p-datetime', 'mode="datetime" min-date="2026-12-01" max-date="2026-12-31"'),
          field('p-range', 'range min-date="2026-12-01" max-date="2026-12-31"'),
          field('p-inline', 'input="false" min-date="2026-12-01" max-date="2026-12-31"'),
          field('p-time', 'mode="time" date="10:30"'),
        ].join('\n'));
        const say = async (id, value) => {
          const got = await entries(`f-${id}`);
          check(`${names}: ${id}`, same(got, n.gets ? [[n.gets, value]] : []), {got, value});
          if (names === 'name') keep(`act-${id}-${value || 'cleared'}`, got);
        };
        await type('t-date', '15.12.2026'); await say('t-date', '2026-12-15');
        await type('t-date', ''); await say('t-date', '');
        await type('t-datetime', '15.12.2026 10:30'); await say('t-datetime', '2026-12-15T10:30');
        await type('t-time', '10:30'); await say('t-time', '10:30');
        await pick('p-date', ['2026-12-17']); await say('p-date', '2026-12-17');
        await pick('p-range', ['2026-12-17', '2026-12-22']); await say('p-range', '2026-12-17/2026-12-22');
        await page.locator('#p-inline .sf-datepicker-day[data-date="2026-12-17"]').first().click(); await settle();
        await say('p-inline', '2026-12-17');
        // A day picked in datetime mode takes a time of its own: the entry is the value the element holds.
        await pick('p-datetime', ['2026-12-17']);
        const held = await page.evaluate(() => document.getElementById('p-datetime').value);
        check(`${names}: p-datetime holds the day picked`, held.startsWith('2026-12-17T'), held);
        const day = await entries('f-p-datetime');
        check(`${names}: p-datetime`, same(day, n.gets ? [[n.gets, held]] : []), {day, held});
        // The hours spinbutton, by the arrow key.
        await page.locator('#p-time input').first().click();
        await page.locator('#p-time [data-time-part="hours"]').click();
        await page.keyboard.press('ArrowUp'); await settle();
        await say('p-time', '11:30');
        await done();
      }

      // A real submit: what reaches the server, byte for byte.
      for (const [names, n] of Object.entries(NAMES)) {
        const group = n.attrs.replaceAll('"n"', '"n[]"').replaceAll('"i"', '"i[]"');
        const {page, pick, done} = await open(`<form id="f" action="/sent" method="get">
          <input name="before" value="1">
          <sf-input-date id="one" aria-label="Дата" min-date="2026-12-01" max-date="2026-12-31" ${n.attrs}></sf-input-date>
          <sf-input-date aria-label="Срок" mode="datetime" date="2026-12-15T10:30" ${group}></sf-input-date>
          <sf-input-date aria-label="Период" range start-value="2026-12-15" end-value="2026-12-20" ${group}></sf-input-date>
          <sf-input-date aria-label="Пусто" ${n.attrs}></sf-input-date>
          <input name="after" value="2"><button id="go">Отправить</button></form>`);
        await pick('one', ['2026-12-18']);
        sent = [];
        await page.locator('#go').click();
        await page.waitForSelector('#sent');
        const list = n.gets ? [[n.gets, '2026-12-18'], [`${n.gets}[]`, '2026-12-15T10:30'], [`${n.gets}[]`, '2026-12-15/2026-12-20'], [n.gets, '']] : [];
        const expect = new URLSearchParams([['before', '1'], ...list, ['after', '2']]).toString();
        check(`${names}: the submitted query`, same(sent, [expect]), {sent, expect});
        if (names === 'name') keep('submit', sent);
        await done();
      }

      // Life of a field: reset, disabled, required, names changed, cleared, made by a script.
      for (const names of ['name', 'input', 'both']) {
        const n = NAMES[names];
        const {page, entries, type, pick, settle, done} = await open(`
          <form id="f-reset"><sf-input-date id="reset" aria-label="Дата" date="2026-12-15" ${n.attrs}></sf-input-date><button type="reset" id="undo">Сбросить</button></form>
          <form id="f-reset0"><sf-input-date id="reset0" aria-label="Дата" ${n.attrs}></sf-input-date><button type="reset" id="undo0">Сбросить</button></form>
          <form id="f-off"><sf-input-date id="off" aria-label="Дата" date="2026-12-15" disabled ${n.attrs}></sf-input-date></form>
          <form id="f-set"><fieldset id="set" disabled><sf-input-date id="inset" aria-label="Дата" date="2026-12-15" ${n.attrs}></sf-input-date></fieldset></form>
          <form id="f-must" action="/sent"><sf-input-date id="must" aria-label="Дата" required min-date="2026-12-01" max-date="2026-12-31" ${n.attrs}></sf-input-date><button id="send">Отправить</button></form>
          <form id="f-former"><${FORMER} aria-label="Дата" date="2026-12-15" ${n.attrs}></${FORMER}></form>
          <form id="f-away"></form><sf-input-date form="f-away" aria-label="Дата" date="2026-12-15" ${n.attrs}></sf-input-date>
          <form id="f-made"></form>`);
        const say = async (label, form, expect) => {
          const got = await entries(form);
          check(`${names}: ${label}`, same(got, expect), {got, expect});
          if (names === 'name') keep(`life-${label}`, got);
        };
        await type('reset', '20.12.2026');
        await say('changed before a reset', 'f-reset', [[n.gets, '2026-12-20']]);
        await page.locator('#undo').click(); await settle();
        await say('reset puts the written value back', 'f-reset', [[n.gets, '2026-12-15']]);
        await type('reset0', '20.12.2026');
        await page.locator('#undo0').click(); await settle();
        await say('reset empties a field written empty', 'f-reset0', [[n.gets, '']]);

        await say('disabled sends nothing', 'f-off', []);
        await page.evaluate(() => document.getElementById('off').removeAttribute('disabled')); await settle();
        await say('enabled again', 'f-off', [[n.gets, '2026-12-15']]);
        await page.evaluate(() => document.getElementById('off').setAttribute('disabled', '')); await settle();
        await say('disabled again', 'f-off', []);
        await say('a disabled fieldset sends nothing', 'f-set', []);
        await page.evaluate(() => { document.getElementById('set').disabled = false; }); await settle();
        await say('its fieldset enabled', 'f-set', [[n.gets, '2026-12-15']]);

        const validity = () => page.evaluate(() => ({form: document.getElementById('f-must').checkValidity(), missing: document.getElementById('must').validity.valueMissing}));
        const empty = await validity();
        check(`${names}: required and empty is value-missing`, empty.form === false && empty.missing === true, empty);
        sent = [];
        await page.locator('#send').click(); await settle();
        check(`${names}: a required empty field keeps the form from submitting`, sent.length === 0, sent);
        await page.keyboard.press('Escape');
        await pick('must', ['2026-12-18']);
        const full = await validity();
        check(`${names}: required and picked is valid`, full.form === true && full.missing === false, full);
        await say('required, picked', 'f-must', [[n.gets, '2026-12-18']]);

        await say('the former tag', 'f-former', [[n.gets, '2026-12-15']]);
        await say('outside its form', 'f-away', [[n.gets, '2026-12-15']]);
        await page.evaluate((which) => {
          const node = document.createElement('sf-input-date');
          node.setAttribute('aria-label', 'Дата');
          if (which !== 'name') node.inputName = 'i';
          if (which !== 'input') node.setAttribute('name', 'n');
          node.value = '2026-12-15';
          document.getElementById('f-made').append(node);
        }, names);
        await settle();
        await say('made by a script', 'f-made', [[n.gets, '2026-12-15']]);

        if (names === 'name') {
          // Names changed after connection: they hold at once, with no frame between.
          const steps = await page.evaluate(() => {
            const node = document.getElementById('inset');
            const read = () => [...new FormData(document.getElementById('f-set'))].map(([name, value]) => `${name}=${value}`).join('&');
            const seen = [read()];
            for (const [attribute, value] of [['input-name', 'i'], ['input-name', 'j'], ['name', 'm'], ['name', null], ['input-name', null], ['input-name', 'k'], ['name', 'k'], ['input-name', ''], ['name', 'z']]) {
              if (value === null) node.removeAttribute(attribute);
              else node.setAttribute(attribute, value);
              seen.push(read());
            }
            return seen;
          });
          const day = '=2026-12-15';
          const expect = [`n${day}`, `i${day}`, `j${day}`, `j${day}`, `j${day}`, '', `k${day}`, `k${day}`, `k${day}`, `z${day}`];
          check('names changed after connection', same(steps, expect), {steps, expect});
        }
        await done();
      }
    }

    // The phone sheet (390): a day picked in it reaches the form too.
    view = `${engine} 390`;
    await context.close();
    const phone = await browser.newContext({viewport: {width: 390, height: 844}});
    phone.setDefaultTimeout(60000);
    const page = await phone.newPage();
    current = shell('<form id="f"><sf-input-date id="one" input-name="at" aria-label="Дата" min-date="2026-12-01" max-date="2026-12-31"></sf-input-date></form>');
    await page.goto(`${base}/probe`, {waitUntil: 'load'});
    await page.waitForSelector('#one input');
    await page.locator('#one input').click();
    await page.locator('.sf-datepicker-day[data-date="2026-12-18"]:visible').first().click();
    await page.waitForFunction(() => document.getElementById('one').value === '2026-12-18');
    const got = await page.evaluate(() => [...new FormData(document.getElementById('f'))]);
    check('input-name: a day picked on a phone', same(got, [['at', '2026-12-18']]), got);
    await phone.close();
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, checks, failures, name_only: kept}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 60)}, null, 1));
  process.exit(1);
}
console.log(`INPUT_DATE_FORM_ENTRY_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
