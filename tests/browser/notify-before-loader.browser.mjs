#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads 3] [--record file.json]
//
// SF.notify said while the page opens, before SF.Loader is there (Larena,
// 2026-12-24): right after core.js in <head>, with the Loader's script held for
// 0, 1500 and 6500 ms (past the five seconds the toast is looked for) and never
// answered. Every notice shows once, in the order it was said, with no later
// notice to bring it; the same one said twice is counted; a fifth waits its
// turn; one closed before it showed stays closed.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

let delay = 0;
let held = 0;
let script = '';
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<script>window.loaderThen=typeof SF.Loader;${script}</script></head><body><p>Страница</p></body></html>`);
  }
  if (/\/core-loader(?:\.min)?\.js$/u.test(path)) {
    held += 1;
    if (delay < 0) return undefined;
    if (delay) await new Promise((done) => { setTimeout(done, delay); });
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const asset = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!asset || !existsSync(asset) || statSync(asset).isDirectory()) { response.writeHead(path === '/favicon.ico' ? 204 : 404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(asset)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store'});
  return response.end(readFileSync(asset));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

const failures = [];
const seen = {};
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };
const say = (title) => `SF.notify({status:'error',title:'${title}'});`;
const cases = {
  'one notice': [say('Раз'), ['Раз']],
  'three, one of them twice': [say('Раз') + say('Два') + say('Два') + say('Три'), ['Раз', 'Два', 'Три']],
  'five': [['Раз', 'Два', 'Три', 'Четыре', 'Пять'].map(say).join(''), ['Раз', 'Два', 'Три', 'Четыре']],
  'one closed before it showed': [`${say('Раз')}SF.notify({status:'error',title:'Лишнее'}).close();`, ['Раз']],
};
const browser = await playwright.chromium.launch({headless: true, channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']});
try {
  for (const late of [0, 1500, 6500, -1]) for (const [name, [code, want]] of Object.entries(cases)) for (let load = 1; load <= loads; load += 1) {
    view = `Loader late ${late}: ${name} #${load}`;
    delay = late;
    held = 0;
    script = code;
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    const tab = await context.newPage();
    // Not written in the page: the Loader reads the page for class names, and a
    // toast's class in a script there brought the toast by itself.
    await tab.addInitScript(() => {
      window.told=[];window.order=[];
      document.addEventListener('sf-notification',(event)=>told.push(event.detail.title));
      new MutationObserver((list)=>{for(const one of list)for(const node of one.addedNodes)if(node.classList?.contains('sf-toast'))order.push(node.querySelector('.sf-toast-text')?.textContent);}).observe(document,{childList:true,subtree:true});
    });
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    await tab.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'commit'});
    const shown = () => tab.evaluate(() => ({order: window.order, told: window.told, loader: window.loaderThen, now: [...document.querySelectorAll('.sf-notifications .sf-toast')].filter((node) => node.checkVisibility({visibilityProperty: true})).map((node) => node.querySelector('.sf-toast-text').textContent)}));
    if (late < 0) {
      await tab.waitForTimeout(6500);
      const got = await shown();
      check('without the Loader nothing is drawn, and the event told it', !got.order.length && got.told.length > 0 && !errors.length, {...got, errors});
    } else {
      await tab.waitForFunction((count) => [...document.querySelectorAll('.sf-notifications .sf-toast')].filter((node) => node.checkVisibility({visibilityProperty: true})).length >= count, Math.min(3, want.length), {timeout: late + 9000}).catch(() => {});
      await tab.waitForTimeout(400);
      const got = await shown();
      check('the notices were said before the Loader', held > 0 && got.loader === 'undefined', got);
      check('each is drawn once, in the order said', JSON.stringify(got.order) === JSON.stringify(want), got);
      // A stack has three on view, the fourth hidden behind them (C50).
      check('and stands on view', got.now.length === Math.min(3, want.length), got);
      if (name.startsWith('three')) check('the repeated one is counted', await tab.evaluate(() => [...document.querySelectorAll('.sf-notifications .sf-toast')].map((node) => node.dataset.count ?? '').sort().join()) === ',,2', got);
      if (name === 'five') {
        await tab.locator('.sf-notifications .sf-toast [data-close]').first().click();
        await tab.waitForFunction(() => window.order.length === 5, null, {timeout: 4000}).catch(() => {});
        check('the fifth takes the free place', (await shown()).order.join() === 'Раз,Два,Три,Четыре,Пять', await shown());
      }
      check('no error on the page', !errors.length, errors);
      if (load === 1) seen[view] = got;
    }
    await context.close();
  }
} catch (error) {
  failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
} finally {
  await browser.close();
  server.closeAllConnections?.();
  server.close();
}
if (record) writeFileSync(record, `${JSON.stringify({loads, checks, failures, seen}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 30)}, null, 1));
  process.exit(1);
}
console.log(`NOTIFY_BEFORE_LOADER_OK ${checks} checks, ${loads} loads`);
