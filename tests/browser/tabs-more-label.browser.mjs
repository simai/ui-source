#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
//
// sf-tabs' «Ещё» on an Arabic page (component.buttons 1.25.2, found by the View
// probe property-view-rtl-phone at 1440): while the Arabic words are fetched the
// button stands without its word, and the console said, once and for good, that
// it needs aria-label. On a page that is Arabic from the start the Loader holds
// the scripts for those words, so the button never stands without its word: the
// page here is English, sf-tabs is there and drawn, and an Arabic part comes
// into it, whose words are only then asked for. The files come at once, late by
// 400 ms (inside the wait of 800) and by 1500 (past it, English is said first);
// a row whose tabs all fit and one that holds some in «Ещё», at 1440 and 390,
// light and dark. Checked: in every late view the empty word was really seen,
// nothing is said of it, the button is
// named in Arabic afterwards and opens its menu, and a button the page itself
// left without a name is still told so.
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
const MORE = JSON.parse(readFileSync(new URL('../../src/smart/tabs/lang/ar.json', import.meta.url), 'utf8')).runtime.more;

let theme = 'light';
let delay = 0;
let slowed = 0;
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="en" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.emptyMore=0;new MutationObserver(()=>{document.querySelectorAll('[lang="ar"] .sf-tabs-more > button').forEach((button)=>{if(!button.querySelector('.sf-button-text-container')?.textContent.trim())window.emptyMore+=1;});}).observe(document,{childList:true,subtree:true});</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)"><sf-tabs id="first" aria-label="first"></sf-tabs>
<sf-button id="nameless" icon-start="add"></sf-button>
<script>customElements.whenDefined('sf-tabs').then(()=>{document.getElementById('first').items=[{label:'One'},{label:'Two'}];});
window.arabic=()=>{const part=document.createElement('div');part.lang='ar';part.dir='rtl';for(const [id,count] of [['few',2],['many',24]]){const one=document.createElement('sf-tabs');one.id=id;one.setAttribute('aria-label',id);one.items=Array.from({length:count},(_,at)=>({label:'Section number '+(at+1)}));part.append(one);}document.body.prepend(part);};</script></body></html>`);
  }
  if (delay && /\/lang\/ar(?:[./]|$)/u.test(path)) { slowed += 1; await new Promise((done) => { setTimeout(done, delay); }); }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(path === '/favicon.ico' ? 204 : 404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-store'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

const failures = [];
const seen = {};
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  try {
    for (const [width, height] of [[1440, 900], [390, 844]]) for (const look of ['light', 'dark']) for (const late of [0, 400, 1500]) for (let load = 1; load <= loads; load += 1) {
      view = `${engine} ${width} ${look} late ${late} #${load}`;
      theme = look;
      delay = late;
      slowed = 0;
      const context = await browser.newContext({viewport: {width, height}});
      const page = await context.newPage();
      const said = [];
      page.on('console', (message) => { if (['warning', 'error'].includes(message.type())) said.push(message.text()); });
      page.on('pageerror', (error) => said.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
      await page.waitForFunction(() => document.querySelector('#first .sf-tabs-more > button .sf-button-text-container')?.textContent.trim() && document.querySelector('#nameless > button'), null, {timeout: 15000});
      await page.waitForTimeout(300);
      await page.evaluate(() => window.arabic());
      await page.waitForFunction((word) => document.querySelector('#many .sf-tabs-more')?.getAttribute('aria-label')?.includes(word), MORE, {timeout: 15000}).catch(() => {});
      await page.waitForTimeout(1200);
      const names = await page.evaluate(() => Object.fromEntries(['few', 'many'].map((id) => {
        const button = document.querySelector(`#${id} .sf-tabs-more > button`);
        return [id, {text: button?.querySelector('.sf-button-text-container')?.textContent.trim() ?? '', label: button?.getAttribute('aria-label') ?? ''}];
      })));
      const nameless = said.filter((text) => /needs aria-label/u.test(text));
      const empty = await page.evaluate(() => window.emptyMore);
      // Else the view proves nothing: the word was never missing.
      seen[view] = empty;
      if (late) check('«Ещё» stood without its word while the Arabic was on its way', empty > 0, empty);
      if (late) check('the Arabic files were held', slowed > 0, slowed);
      check('the row that holds tabs names «Ещё» in Arabic', names.many.label.startsWith(MORE) && names.many.text.startsWith(MORE), names);
      check('the row that fits has the word too', names.few.text.startsWith(MORE), names);
      check('only the button the page left without a name is told', nameless.length === 1 && !nameless[0].includes('expand_more'), nameless);
      await page.locator('#many .sf-tabs-more > button').click();
      await page.waitForFunction(() => [...document.querySelectorAll('[role="menu"], [role="menuitem"], [role="menuitemradio"]')].some((node) => node.checkVisibility?.()), null, {timeout: 5000}).then(() => check('«Ещё» opens', true), () => check('«Ещё» opens', false, ''));
      await context.close();
    }
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, checks, failures, seen}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 60)}, null, 1));
  process.exit(1);
}
console.log(`TABS_MORE_LABEL_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
