#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--card required] [--delay 25] [--record file.json]
//
// sf-input-quantity 1.13.4: a number typed with real keys stays as typed when
// the page writes it back on every input. Before, 500 went out as 50 and 12,5
// as 1. Two places: the field on its own page (alone, and with a page that
// writes the attribute or the property back), and the record card of the View
// package (sf-view-properties, fields with the variant stepper), where the
// number is read from the save the card sends. The card needs an output the View
// package is laid into; without it that half is skipped and said, or fails
// with --card required. Russian and English, 1440, 768 and 390, light and dark.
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
// Milliseconds between keys; 0 is a run without pauses, several keys to a frame.
const delay = Number(option('--delay', '25'));
const shots = process.env.PROBE_SHOTS || '';
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const card = existsSync(join(parts.smart, 'view-properties'));
if (!card && option('--card', '') === 'required') throw new Error(`the View package is not laid into ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

let look = {theme: 'light', lang: 'ru'};
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="${look.lang}" class="theme-${look.theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>number typing</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/distr/core/css/core.css">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}${card ? ",packages:{view:{base:'/distr/smart/'}}" : ''}};</script>
<script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)"></body></html>`);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

// What is typed over the former number: the keys, the number, the text after leaving.
const TYPED = {
  ru: [['500', 500, '500,00'], ['12,5', 12.5, '12,50'], ['0,05', 0.05, '0,05'], ['12.5', 12.5, '12,50'], ['1000,25', 1000.25, '1 000,25'], ['-3,5', -3.5, '-3,50']],
  en: [['500', 500, '500.00'], ['12.5', 12.5, '12.50'], ['1000.25', 1000.25, '1,000.25']],
};
const FIELDS = [
  {key: 'plain', label: 'No step', propertyType: 'number', variant: 'stepper', value: 7},
  {key: 'two', label: 'Two digits', propertyType: 'number', variant: 'stepper', decimals: 2, value: 7},
  {key: 'half', label: 'Step a half', propertyType: 'number', variant: 'stepper', step: 0.5, decimals: 2, value: 7},
  {key: 'whole', label: 'Whole', propertyType: 'number', variant: 'stepper', step: 1, decimals: 0, value: 7},
];
const plain = (text) => String(text).replace(/[\u00a0\u202f]/gu, ' ').replace(/\u2212/gu, '-');

const failures = [];
const seen = [];
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  const open = async (width, height) => {
    const context = await browser.newContext({viewport: {width, height}});
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (error) => failures.push({view, label: 'page error', got: error.message}));
    page.on('console', (message) => { if (message.type() === 'error') failures.push({view, label: 'console error', got: message.text()}); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
    return page;
  };
  try {
    for (const [width, height, theme, lang] of [[1440, 900, 'light', 'ru'], [768, 1024, 'dark', 'ru'], [390, 844, 'light', 'ru'], [390, 844, 'dark', 'ru'], [1440, 900, 'dark', 'en']]) for (let load = 1; load <= loads; load += 1) {
      look = {theme, lang};
      const at = `${engine} ${width} ${theme} ${lang} #${load}`;
      view = `${at} field`;
      let page = await open(width, height);
      await page.evaluate(async () => {
        const answers = {alone: null, attribute: (host, value) => host.setAttribute('value', value ?? ''), property: (host, value) => { host.value = value; },
          // A redraw at the next frame writes the number the page holds by then.
          frame: (host, value) => { host.held = value; requestAnimationFrame(() => host.setAttribute('value', host.held ?? '')); }};
        window.heard = {};
        for (const [name, answer] of Object.entries(answers)) {
          const host = document.createElement('sf-input-quantity');
          for (const [key, value] of Object.entries({id: name, name, label: name, value: '7', precision: '2', step: '0.01'})) host.setAttribute(key, value);
          window.heard[name] = {input: [], change: []};
          for (const type of ['input', 'change']) host.addEventListener(type, (event) => { window.heard[name][type].push(event.detail?.value); answer?.(host, event.detail?.value); });
          document.body.append(host);
        }
        // Somewhere for Tab to go: from the last field of a page Firefox does not
        // leave, and neither a plain input nor the element says `change`.
        document.body.append(Object.assign(document.createElement('button'), {type: 'button', textContent: 'after'}));
        await window.SF?.Loader?.ensure?.(['sf-input-quantity']);
      });
      for (const name of ['alone', 'attribute', 'property', 'frame']) {
        const box = page.locator(`#${name} .sf-quantity-wrap input[type="text"], #${name} .sf-quantity-wrap input[role="spinbutton"]`).first();
        await box.waitFor();
        const text = () => box.inputValue().then(plain);
        for (const [keys, number, left] of TYPED[lang]) {
          view = `${at} field ${name} ${keys}`;
          await box.focus();
          await box.selectText();
          await page.evaluate((id) => { window.heard[id].input.length = 0; window.heard[id].change.length = 0; }, name);
          await page.keyboard.type(keys, {delay});
          await page.waitForTimeout(60);
          const typed = await text();
          await page.keyboard.press('Tab');
          await page.waitForTimeout(60);
          const got = {typed, left: await text(), ...(await page.evaluate((id) => ({value: document.getElementById(id).value, ...structuredClone(window.heard[id])}), name))};
          if (load === 1 && width === 1440) seen.push({view, ...got});
          check('the text stays as typed', got.typed === keys, got);
          check('the number is the typed one', got.value === number && got.input.at(-1) === number, got);
          check('left, the field writes it in the page\'s language', got.left === left, got);
          check('one change', got.change.length === 1 && got.change[0] === number, got);
        }
        view = `${at} field ${name} middle`;
        await box.focus();
        await box.selectText();
        await page.keyboard.type('1500', {delay});
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.type('23', {delay});
        const middle = {text: await text(), caret: await box.evaluate((input) => input.selectionStart)};
        check('typing in the middle keeps the caret', middle.text === '152300' && middle.caret === 4, middle);
        await page.keyboard.press('Tab');
        view = `${at} field ${name} stepper`;
        await box.focus();
        await box.selectText();
        await page.keyboard.type('500', {delay});
        await page.locator(`#${name} .sf-quantity-count`).last().click();
        await page.waitForTimeout(60);
        const stepped = await page.evaluate((id) => document.getElementById(id).value, name);
        check('+ steps from the typed number', stepped === 500.01, stepped);
      }
      // A native form: held for a number off a step the page gave, not for one
      // off the default step.
      await page.evaluate(() => {
        window.submits = [];
        for (const [name, step] of [['free', null], ['ones', '1']]) {
          const form = document.createElement('form');
          form.id = `form-${name}`;
          const host = document.createElement('sf-input-quantity');
          for (const [key, value] of Object.entries({id: name, name, label: name, precision: '2', ...(step ? {step} : {})})) host.setAttribute(key, value);
          const send = document.createElement('button');
          send.textContent = 'Send';
          form.append(host, send);
          form.addEventListener('submit', (event) => { event.preventDefault(); window.submits.push(Object.fromEntries(new FormData(form))); });
          document.body.append(form);
        }
      });
      for (const name of ['free', 'ones']) {
        view = `${at} form ${name}`;
        const box = page.locator(`#${name} .sf-quantity-wrap input[role="spinbutton"]`);
        await box.click();
        await page.keyboard.type(lang === 'en' ? '12.5' : '12,5', {delay});
        const send = page.locator(`#form-${name} > button`);
        // Off the step the line moves the button: left first there.
        if (name === 'ones') await page.keyboard.press('Tab');
        await page.waitForTimeout(100);
        await send.click();
        await page.waitForTimeout(150);
        const got = await page.evaluate((id) => {
          const host = document.getElementById(id);
          return {submits: window.submits.filter((one) => id in one), valid: host.checkValidity(), mismatch: host.validity.stepMismatch, invalid: host.querySelector('input[role="spinbutton"]').getAttribute('aria-invalid') === 'true'};
        }, name);
        if (load === 1 && width === 1440) seen.push({view, ...got});
        if (name === 'free') check('without a step the form sends 12.50', got.valid && !got.mismatch && !got.invalid && got.submits.length === 1 && got.submits[0].free === '12.50', got);
        else check('with step 1 the form is held and the field says so', !got.valid && got.mismatch && got.invalid && !got.submits.length, got);
      }
      await page.context().close();

      if (!card) continue;
      for (const [keys, number] of TYPED[lang].filter(([typed]) => !typed.startsWith('-'))) {
        view = `${at} card ${keys}`;
        page = await open(width, height);
        await page.evaluate(async (fields) => {
          await window.SF?.Loader?.ensure?.(['sf-view-properties', 'sf-input-quantity']);
          await customElements.whenDefined('sf-view-properties');
          const host = document.createElement('sf-view-properties');
          for (const [name, value] of Object.entries({'record-id': 'r1', collection: 'c', mode: 'edit'})) host.setAttribute(name, value);
          host.style.display = 'block';
          document.body.append(host);
          const held = {record_id: 'r1', revision: '1', actions: ['record.edit'], sections: [{key: 'm', label: 'Main', groups: [{key: 'g', label: 'Group', columns: 1, fields}]}]};
          window.saves = [];
          host.setHostPort({version: '1.23.0', capabilities: [], async raise(intent, payload) {
            if (intent === 'record.load') return {answer: 'applied', record: held};
            if (/save/u.test(intent)) { window.saves.push(JSON.parse(JSON.stringify(payload ?? null))); return {answer: 'applied', record: {...held, revision: '2'}}; }
            return {answer: 'applied', items: []};
          }});
        }, FIELDS);
        const typed = {};
        for (const {key} of FIELDS) {
          const whole = key === 'whole';
          if (whole && !/^\d+$/u.test(keys)) continue;
          // Off its step the card rightly refuses the whole save.
          if (key === 'half' && number % 0.5) continue;
          const box = page.locator(`[data-field="${key}"] .sf-quantity-wrap input`).first();
          await box.waitFor();
          await box.click();
          await box.selectText();
          await page.keyboard.type(keys, {delay});
          await page.waitForTimeout(60);
          typed[key] = plain(await box.inputValue());
          check(`${key}: the text stays as typed`, typed[key] === keys, typed[key]);
        }
        if (shots && load === 1) await page.screenshot({path: join(shots, `card-${width}-${theme}-${lang}-${keys}.png`)});
        // Pressed straight from the field, once: a line that appears under the
        // field as it is left moves Save away and the press is lost.
        const refused = () => page.evaluate(() => [...document.querySelectorAll('[data-field] .sf-quantity-wrap input[aria-invalid="true"]')].map((node) => node.closest('[data-field]').dataset.field));
        const before = await refused();
        await page.locator('[data-action="save"]:visible').last().click();
        await page.waitForTimeout(500);
        const sent = await page.evaluate(() => window.saves);
        check('no field calls the number wrong', before.length === 0 && (await refused()).length === 0, before);
        if (load === 1 && width === 1440) seen.push({view, typed, sent});
        for (const key of Object.keys(typed)) {
          const said = JSON.stringify(sent);
          check(`${key}: the save carries the typed number`, sent.length === 1 && new RegExp(`"${key}":(?:\\{"value":)?"?${String(number).replace('.', '\\.')}"?[,}]`, 'u').test(said), said);
        }
        await page.context().close();
      }
    }
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, card, checks, failures, seen}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 40)}, null, 1));
  process.exit(1);
}
console.log(`INPUT_QUANTITY_TYPING_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads, record card ${card ? 'checked' : 'SKIPPED: no View package in the output'}`);
