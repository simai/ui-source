#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright, as other probes allow.)
//
// sf-input-quantity 1.13.5, the remove mode of a cart line: «0» and Enter ask
// for removal and the person says no. The field comes back to its number; a
// page that wrote the 0 down as it was typed held 0 beside a field that shows
// 5, and is told 5 now. Real keys, over a page that only listens and pages that
// write the attribute, the property, or the attribute at the next frame:
// - no: the field, the page, FormData and the buttons all say 5, no change, no
//   form is sent, and the next number typed is one change;
// - yes, the line removed at once: nothing is said after the request; the same
//   for the trash pressed over a typed 0, and over the bound typed, whose change
//   comes before the request;
// - the page answers with a question that takes the focus: no change of 0;
// - the request cancelled: the 0 stays with its error.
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
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

let theme = 'light';
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>cart</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/distr/core/css/core.css">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={theme:false,preloader:{enabled:false}};</script>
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

const PAGES = ['alone', 'attribute', 'property', 'frame'];
const failures = [];
const seen = [];
const views = [];
let checks = 0;
let view = '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (label, got, want) => { checks += 1; if (!same(got, want)) failures.push({view, label, got, want}); };

// The pointer left on a button names it in a tooltip over the next line, and a
// press there waited until the time ran out. As a person does: the pointer
// goes to the empty edge of the page, and the tooltip goes with it.
const moveAway = async (page) => {
  await page.mouse.move(1, 1);
  await page.waitForFunction(() => ![...document.querySelectorAll('.sf-tooltip, [role="tooltip"]')].some((tip) => tip.checkVisibility({opacityProperty: true, visibilityProperty: true})));
};

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  try {
    // A view that stops is red, and the others are still looked at.
    const look = async (width, height, tone, load) => {
      theme = tone;
      const at = `${engine} ${width} ${tone} #${load}`;
      view = at;
      const context = await browser.newContext({viewport: {width, height}});
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (error) => failures.push({view, label: 'page error', got: error.message}));
      page.on('console', (message) => { if (message.type() === 'error') failures.push({view, label: 'console error', got: message.text()}); });
      await page.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
      await page.evaluate(async (pages) => {
        const writes = {
          alone: null,
          attribute: (host, value) => host.setAttribute('value', value ?? ''),
          property: (host, value) => { host.value = value; },
          frame: (host) => requestAnimationFrame(() => { if (host.isConnected) host.setAttribute('value', window.cart[host.id].held ?? ''); }),
        };
        window.cart = {};
        window.submits = [];
        document.body.append(Object.assign(document.createElement('button'), {id: 'question', type: 'button', textContent: 'Нет'}));
        for (const how of pages) for (const answer of ['no', 'yes', 'yes-trash', 'yes-bound', 'ask', 'cancel']) {
          const form = document.createElement('form');
          form.addEventListener('submit', (event) => { event.preventDefault(); window.submits.push(event.target.dataset.line); });
          const host = document.createElement('sf-input-quantity');
          const id = `${how}-${answer}`;
          form.dataset.line = id;
          for (const [key, value] of Object.entries({id, name: 'count', 'aria-label': 'Количество', value: '5', min: '1', max: '99', removable: '', 'remove-label': 'Удалить из корзины'})) host.setAttribute(key, value);
          // What the page holds, and all it heard, in order.
          const line = window.cart[id] = {held: 5, log: []};
          for (const type of ['input', 'change']) host.addEventListener(type, (event) => {
            line.log.push(`${type} ${event.detail?.value}`);
            line.held = event.detail?.value;
            if (type === 'input') writes[how]?.(host, line.held);
          });
          host.addEventListener('sf-input-quantity-remove', (event) => {
            line.log.push(`remove ${event.detail.value} ${event.detail.source}`);
            if (answer.startsWith('yes')) form.remove();
            if (answer === 'ask') document.getElementById('question').focus();
            if (answer === 'cancel') event.preventDefault();
          });
          form.append(host);
          document.body.append(form);
        }
        await window.SF?.Loader?.ensure?.(['sf-input-quantity']);
      }, PAGES);
      check('the view is drawn in its theme', await page.evaluate(() => document.documentElement.classList.contains('theme-dark')), tone === 'dark');
      const box = (id) => page.locator(`#${id} input[role="spinbutton"]`);
      const type = async (id, keys) => {
        await box(id).focus();
        await box(id).selectText();
        await page.keyboard.type(keys, {delay: 25});
        // The page that writes at the next frame has written.
        await page.waitForTimeout(80);
      };
      const state = (id) => page.evaluate((name) => {
        const host = document.getElementById(name);
        const {held, log} = window.cart[name];
        if (!host) return {gone: true, log: [...log]};
        const input = host.querySelector('input[role="spinbutton"]');
        return {text: input.value, value: host.value, held, sent: new FormData(host.closest('form')).get('count'), wrong: input.getAttribute('aria-invalid') === 'true', log: [...log]};
      }, id);

      for (const how of PAGES) {
        const writes = how !== 'alone';
        let id = `${how}-no`;
        view = `${at} ${id}`;
        await box(id).waitFor();
        await type(id, '0');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        const kept = await state(id);
        if (load === 1 && width === 1440) seen.push({view, ...kept});
        check('no: the field is back to 5, without an error', [kept.text, kept.value, kept.sent, kept.wrong], ['5', 5, '5', false]);
        check('no: the page hears the request, then the number that is back', kept.log, ['input 0', 'remove 0 typing', ...(writes ? ['input 5'] : [])]);
        if (writes) check('no: the page holds what the field shows', kept.held, 5);
        await page.keyboard.press('Tab');
        await page.waitForTimeout(80);
        check('no: leaving the field says nothing', (await state(id)).log, kept.log);
        await page.locator(`#${id} .sf-quantity-count`).last().click();
        await page.waitForTimeout(80);
        await moveAway(page);
        const stepped = await state(id);
        check('no: + goes on from 5', [stepped.text, stepped.value, stepped.held, stepped.log.filter((one) => one.startsWith('change'))], ['6', 6, 6, ['change 6']]);
        await type(id, '8');
        await page.keyboard.press('Tab');
        await page.waitForTimeout(80);
        const next = await state(id);
        check('no: the next number is one change', [next.text, next.value, next.held, next.log.filter((one) => one.startsWith('change'))], ['8', 8, 8, ['change 6', 'change 8']]);

        id = `${how}-yes`;
        view = `${at} ${id}`;
        await type(id, '0');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        check('yes: the line is gone and nothing is said after the request', await state(id), {gone: true, log: ['input 0', 'remove 0 typing']});

        for (const [name, keys, log] of [['yes-trash', '0', ['input 0', 'remove 0 button']], ['yes-bound', '1', ['input 1', 'change 1', 'remove 1 button']]]) {
          id = `${how}-${name}`;
          view = `${at} ${id}`;
          await type(id, keys);
          await page.locator(`#${id} .sf-quantity-count`).first().click();
          await page.waitForTimeout(80);
          await moveAway(page);
          check('the trash over typed text: the line is gone and nothing is said after the request', await state(id), {gone: true, log});
        }

        id = `${how}-ask`;
        view = `${at} ${id}`;
        await type(id, '0');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        const asked = await state(id);
        check('a question takes the focus: the field is back to 5 and no change is said', [asked.text, asked.value, asked.held, asked.log], ['5', 5, writes ? 5 : 0, ['input 0', 'remove 0 typing', ...(writes ? ['input 5'] : [])]]);

        id = `${how}-cancel`;
        view = `${at} ${id}`;
        await type(id, '0');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(80);
        const refused = await state(id);
        check('cancelled: the 0 stays with its error', [refused.text, refused.value, refused.held, refused.wrong, refused.log], ['0', 0, 0, true, ['input 0', 'remove 0 typing', 'change 0']]);
      }
      view = at;
      check('Enter on the 0 sends no form', await page.evaluate(() => window.submits), []);
    };
    for (const [width, height, tone] of [[1440, 900, 'light'], [768, 1024, 'dark'], [390, 844, 'light'], [390, 844, 'dark']]) for (let load = 1; load <= loads; load += 1) {
      const [done, red] = [checks, failures.length];
      let stopped = false;
      try {
        await look(width, height, tone, load);
      } catch (error) {
        stopped = true;
        failures.push({view, label: 'the view stopped', got: String(error?.stack || error).slice(0, 900)});
      }
      for (const context of browser.contexts()) await context.close();
      views.push({view: `${engine} ${width} ${tone} #${load}`, checks: checks - done, failed: failures.length - red, stopped});
    }
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, checks, views, seen, failures}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, views, failures: failures.slice(0, 40)}, null, 1));
  process.exit(1);
}
console.log(`INPUT_QUANTITY_REMOVE_NO_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
