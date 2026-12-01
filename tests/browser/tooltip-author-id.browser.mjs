#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// An id the author gave a tooltip is part of the host contract (coordinator
// decision 2026-12-01 on C160; Figma UI Kit thread msg-a25c792880ac41d4b9ff):
// the page's aria-describedby and anchors may point to it. Four Smart
// tooltips, each read settled and again after the first opening by Tab:
//   - author-id: an id on sf-tooltip is kept and linked;
//   - authored-repeat: the words repeat the trigger's name and the author
//     wrote the tooltip's id into aria-describedby beside another token: both
//     stay (before, the controller took the author's reference away);
//   - repeat: the same words, no reference written by the author: the
//     controller adds none, the author's other token stays;
//   - no-id: an id is made only when none is set.
// Loaded three times.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const absent = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')]
  .filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);

const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2'};
const pageOf = (body, {theme = 'theme-light', boot = '{icons: {enabled: false}}'} = {}) => `<!doctype html><html lang="ru" class="${theme}"><head><meta charset="utf-8">
<link rel="stylesheet" href="/distr/core/css/core.css">
<script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = ${boot};</script>
<script src="/distr/core/js/core.js"></script></head><body>${body}</body></html>`;
const serve = (pages) => createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (pages[path]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(pages[path]);
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream'});
    response.end(body);
  } catch {
    response.writeHead(404); response.end();
  }
});

const sfTip = (attrs, text) => `<sf-tooltip ${attrs} text="${text}"></sf-tooltip>`;
const pages = {
  '/tooltip.html': pageOf(`<div style="padding:80px;display:flex;gap:80px">
    <button id="before" type="button">before</button>
    <span class="sf-tooltip-anchor"><button id="t-author" type="button" data-tooltip aria-label="Сохранить">S</button>${sfTip('id="author-tip"', 'Сохранить черновик')}</span>
    <span class="sf-tooltip-anchor"><button id="t-authored" type="button" data-tooltip="share-tip" aria-label="Share project" aria-describedby="existing-description share-tip">P</button>${sfTip('id="share-tip"', 'Share project')}</span>
    <span class="sf-tooltip-anchor"><button id="t-repeat" type="button" data-tooltip="share-tip-2" aria-label="Share project" aria-describedby="existing-description">Q</button>${sfTip('id="share-tip-2"', 'Share project')}</span>
    <span class="sf-tooltip-anchor"><button id="t-noid" type="button" data-tooltip aria-label="Удалить">D</button>${sfTip('', 'Удалить навсегда')}</span>
    <span id="existing-description" hidden>Shared with the team</span></div>`),
};
const expected = {
  't-author': {id: 'author-tip', describedBy: 'author-tip'},
  't-authored': {id: 'share-tip', describedBy: 'existing-description share-tip'},
  't-repeat': {id: 'share-tip-2', describedBy: 'existing-description'},
  't-noid': {id: 'page-t-noid--tooltip', describedBy: 'page-t-noid--tooltip'},
};

const LOADS = 3;
const failures = [];
const server = serve(pages);
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
let reads = 0;
try {
  for (let load = 0; load < LOADS; load += 1) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
    await page.goto(`${base}/tooltip.html`);
    await page.waitForFunction(() => document.querySelectorAll('sf-tooltip[role="tooltip"]').length === 4, null, {timeout: 15000});
    const read = () => page.evaluate((ids) => Object.fromEntries(ids.map((id) => {
      const trigger = document.getElementById(id);
      const surface = trigger.closest('.sf-tooltip-anchor').querySelector('sf-tooltip');
      return [id, {id: surface.id, linked: trigger.getAttribute('data-tooltip'), describedBy: trigger.getAttribute('aria-describedby'), hidden: surface.hidden}];
    })), Object.keys(expected));
    const check = (label, got, open) => {
      for (const [trigger, want] of Object.entries(expected)) {
        reads += 1;
        const seen = got[trigger];
        if (seen.id !== want.id || seen.linked !== want.id || seen.describedBy !== want.describedBy) {
          failures.push({load, label, trigger, want, seen});
        }
        if (open === trigger && seen.hidden) failures.push({load, label, trigger, problem: 'did not open by Tab'});
      }
    };
    check('settled', await read());
    await page.focus('#before');
    for (const trigger of Object.keys(expected)) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(700);
      check(`open ${trigger}`, await read(), trigger);
    }
    if (errors.length) failures.push({load, errors});
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.error(JSON.stringify(failures, null, 2));
  console.log(`TOOLTIP_AUTHOR_ID_FAIL ${failures.length} of ${reads}`);
  process.exit(1);
}
console.log(`TOOLTIP_AUTHOR_ID_OK ${reads} reads, ${LOADS} loads`);
