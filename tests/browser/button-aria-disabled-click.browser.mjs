#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--record file.json]
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright, as other probes allow.)
//
// An sf-button that says aria-disabled="true" does nothing when pressed
// (sf-button 1.20.1, desk N1 of GB35): until then only its press event was
// skipped, and a click listener on the host still ran on a real click, Enter
// or Space. Per view (1440 and 390, light and dark, three loads), with real
// clicks and keys:
// - aria-disabled on the host: no click reaches a listener on the host or
//   on the page, no sf-button-press, a submit button sends no form; Tab still
//   reaches it;
// - an aria-disabled submit button: the form is not sent;
// - a live button beside it: click and sf-button-press once per press, as
//   before;
// - after aria-disabled is taken away, the same button presses again.
// The console has no errors.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const recordAt = process.argv.indexOf('--record');
const record = recordAt > 0 ? process.argv[recordAt + 1] : '';
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);

const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};
let current = '';
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/probe') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(current);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  const charset = ['.js', '.mjs', '.css', '.json', '.svg', '.html'].includes(extname(file)) ? '; charset=utf-8' : '';
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}${charset}`, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const shell = (theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},icons:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/lang/ru.js"></script>
<script src="/distr/core/js/core.js"></script></head><body style="margin:0;padding:16px;background:var(--sf-surface-0)">
<form id="f" action="javascript:void 0" style="display:flex;gap:8px;flex-wrap:wrap">
  <button id="before" type="button">До</button>
  <sf-button id="off" text="Сохранить" aria-disabled="true"></sf-button>
  <sf-button id="offsubmit" text="Отправить" native-type="submit" aria-disabled="true"></sf-button>
  <sf-button id="live" text="Готово"></sf-button>
</form>
</body></html>`;

const failures = [];
const runs = [];
const browser = await chromium.launch({headless: true});
try {
  for (const width of [1440, 390]) {
    for (const theme of ['light', 'dark']) {
      for (let load = 1; load <= 3; load += 1) {
        const view = `${width} ${theme} #${load}`;
        const page = await browser.newPage({viewport: {width, height: 700}});
        const errors = [];
        page.on('pageerror', (error) => errors.push(String(error.message)));
        page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        current = shell(theme);
        await page.goto(`${base}/probe`, {waitUntil: 'load'});
        await page.waitForFunction(() => ['off', 'offsubmit', 'live'].every((id) => document.querySelector(`#${id} > .sf-button`)), null, {timeout: 20000});
        await page.waitForTimeout(200);
        await page.evaluate(() => {
          window.__log = [];
          for (const id of ['off', 'offsubmit', 'live']) {
            const host = document.getElementById(id);
            host.addEventListener('click', () => window.__log.push(`${id}:click`));
            host.addEventListener('sf-button-press', () => window.__log.push(`${id}:press`));
          }
          document.addEventListener('click', (event) => { const host = event.target.closest?.('sf-button'); if (host) window.__log.push(`${host.id}:page-click`); });
          document.getElementById('f').addEventListener('submit', (event) => { event.preventDefault(); window.__log.push('submit'); });
        });
        const log = async () => page.evaluate(() => window.__log.splice(0));
        // A real mouse press at the button's middle (Playwright's own click
        // waits for an enabled control, and aria-disabled is not one).
        const press = async (selector) => {
          const box = await page.locator(selector).boundingBox();
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForTimeout(50);
        };
        const run = {view, steps: {}};
        const fail = (what, detail = {}) => failures.push({view, what, ...detail});
        // Real presses on the button that is off.
        for (const id of ['off', 'offsubmit']) {
          await press(`#${id} > .sf-button`);
          const click = await log();
          await page.focus('#before');
          await page.keyboard.press('Tab');
          if (id === 'offsubmit') await page.keyboard.press('Tab');
          const focused = await page.evaluate((one) => document.activeElement === document.querySelector(`#${one} > .sf-button`), id);
          await page.keyboard.press('Enter');
          await page.waitForTimeout(50);
          const enter = await log();
          await page.keyboard.press('Space');
          await page.waitForTimeout(50);
          const space = await log();
          run.steps[id] = {click, focused, enter, space};
          if (click.length) fail(`${id}: a mouse click reached listeners`, {got: click});
          if (!focused) fail(`${id}: Tab does not reach it`);
          if (enter.length) fail(`${id}: Enter reached listeners`, {got: enter});
          if (space.length) fail(`${id}: Space reached listeners`, {got: space});
        }
        // A live button presses once per press.
        await press('#live > .sf-button');
        const live = await log();
        run.steps.live = live;
        if (live.join() !== 'live:press,live:click,live:page-click' && live.slice().sort().join() !== ['live:click', 'live:page-click', 'live:press'].join()) fail('live: one click and one press', {got: live});
        // Off no more: it presses again.
        await page.evaluate(() => document.getElementById('off').removeAttribute('aria-disabled'));
        await page.waitForTimeout(100);
        await press('#off > .sf-button');
        const again = await log();
        run.steps.again = again;
        if (!again.includes('off:click') || !again.includes('off:press')) fail('off: after aria-disabled is gone it presses again', {got: again});
        run.errors = errors;
        if (errors.length) fail('console errors', {errors});
        runs.push(run);
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

if (record) writeFileSync(record, JSON.stringify({runs, failures}, null, 1));
if (failures.length) {
  console.error(JSON.stringify({failures}, null, 1));
  console.error(`button-aria-disabled-click: ${failures.length} failures in ${runs.length} views`);
  process.exit(1);
}
console.log(`button-aria-disabled-click: ok, ${runs.length} views`);
