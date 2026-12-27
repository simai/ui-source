#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads N] [--record file.json]
//
// A long value with overflow="wrap" before its element's code arrives (owner
// decision C494; first-paint gate 24b): core.css alone holds its place on as
// many lines as it takes, so the text below does not move when the code comes.
// GB41's first candidate held one line: 20 before, 40 drawn at 390.
//
// sf-reference-link in every form its attributes give (card, plain, each size
// and line, with and without its icon and its route) and sf-tag in each size,
// at 390 and 1440, ltr and rtl. The box core.css holds is measured with
// scripts off, the box the element draws with them on. The same tags without
// the setting and with overflow="truncate" are measured too: they hold one
// box, as they did.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';
import {measuredFonts} from '../../scripts/first-paint-lib.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? null : process.argv[at + 1]; };
const LOADS = Number(option('loads') || 1);
const LONG = 'Согласование закупочной документации с региональным представительством';
const SHORT = 'Договор';
const TOLERANCE = 0.5;
// A tag stands on the baseline of its line, not in a block of its own: the line
// box around it is up to 1.1 px off with or without the setting (the default
// tag on a line 4-6), which the gate does not count for sf-tag either.
const TAG_TOLERANCE = 1.1;

const link = (more) => ({tag: 'sf-reference-link', name: 'label', more: `href="/contracts/1042" ${more}`});
const tag = (more) => ({tag: 'sf-tag', name: 'text', more});
const FORMS = [
  link(''), link('icon=""'), link('text="Договор 1042"'), link('icon="" text="Договор 1042"'),
  link('appearance="plain"'), link('appearance="plain" icon=""'), link('appearance="plain" line="1" icon=""'),
  ...['1/2', '1', '2'].flatMap((step) => [link(`line="${step}"`), link(`line="${step}" icon=""`), link(`size="${step}"`), link(`size="${step}" icon=""`), link(`appearance="plain" size="${step}"`)]),
  link('appearance="inline"'),
  ...['1/3', '1/2', '1', '2', '3'].map((size) => tag(`size="${size}"`)), tag('line="1"'), tag('kind="default"'), tag('status="info"'),
];
const MODES = ['overflow="wrap"', 'overflow="truncate"', ''];
const cells = FORMS.flatMap((form) => MODES.flatMap((mode) => [LONG, SHORT].map((words) => ({...form, mode, words}))));

const body = cells.map(({tag: name, name: attribute, more, mode, words}, index) => `<div class="cell" id="c${index}"><${name} ${attribute}="${words}" ${more} ${mode}></${name}></div>`).join('\n');
const page = (dir) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>.cell{inline-size:min(100%,320px);display:flow-root;margin-block-end:8px}</style>
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head><body>${body}</body></html>`;

const roots = {core: 'core/core', rule: 'core/rule', component: 'component/component', smart: 'smart/smart', utility: 'utility/utility'};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2'};
const extra = process.env.WRAP_EXTRA_CSS ? readFileSync(process.env.WRAP_EXTRA_CSS, 'utf8') : '';
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/page') { response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}); response.end(page(url.searchParams.get('dir'))); return; }
  const [kind, ...rest] = decodeURIComponent(url.pathname).replace(/^\/distr\//u, '').split('/');
  const file = join(out, roots[kind] ?? kind, ...rest);
  if (!url.pathname.startsWith('/distr/') || !existsSync(file) || !statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream'});
  // Both boxes in the face the page is designed in, as the gate measures them.
  const bytes = readFileSync(file);
  response.end(extname(file) === '.css' ? measuredFonts(`${bytes}${url.pathname === '/distr/core/css/core.css' ? extra : ''}`) : bytes);
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;

const measure = (tab) => tab.evaluate(() => [...document.querySelectorAll('.cell')].map((cell) => {
  const host = cell.firstElementChild;
  const box = (getComputedStyle(host).display === 'contents' ? host.firstElementChild : host)?.getBoundingClientRect();
  return {height: cell.getBoundingClientRect().height, width: box?.width ?? 0};
}));
const failures = [];
const seen = [];
const sheets = new Map();
let checks = 0;
const browser = await chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']});
try {
  for (const width of [390, 1440]) for (const dir of ['ltr', 'rtl']) for (let load = 0; load < LOADS; load += 1) {
    const at = `${width} ${dir} #${load}`;
    const open = async (javaScriptEnabled) => {
      const context = await browser.newContext({viewport: {width, height: 900}, javaScriptEnabled, reducedMotion: 'reduce'});
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      await tab.goto(`${origin}/page?dir=${dir}`, {waitUntil: 'load'});
      if (javaScriptEnabled) {
        await tab.waitForFunction(() => [...document.querySelectorAll('.cell > *')].every((host) => host.isRendered && host.firstElementChild), null, {timeout: 20000});
        await tab.waitForLoadState('networkidle');
        await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      await tab.evaluate(() => document.fonts.ready);
      const boxes = await measure(tab);
      await context.close();
      if (errors.length) failures.push(`${at}: ${errors[0]}`);
      return boxes;
    };
    const before = await open(false);
    const after = await open(true);
    cells.forEach((cell, index) => {
      const name = `${cell.tag} ${cell.more} ${cell.mode || 'default'} ${cell.words === LONG ? 'long' : 'short'}`;
      const [held, drawn] = [before[index], after[index]];
      const moved = Math.round((drawn.height - held.height) * 100) / 100;
      seen.push({at, name, held: held.height, drawn: drawn.height, moved, heldWidth: held.width, drawnWidth: drawn.width});
      if (cell.mode === MODES[0]) {
        checks += 1;
        if (Math.abs(moved) > (cell.tag === 'sf-tag' ? TAG_TOLERANCE : TOLERANCE)) failures.push(`${at}: ${name}: held ${held.height}, drawn ${drawn.height}`);
      } else {
        // Without the setting nothing changes: the default and truncate hold one box.
        const other = `${at} ${cell.tag} ${cell.more} ${cell.words}`;
        const key = `${held.height} ${held.width}`;
        if (!sheets.has(other)) sheets.set(other, key);
        else { checks += 1; if (sheets.get(other) !== key) failures.push(`${at}: ${name}: the default holds ${sheets.get(other)}, truncate ${key}`); }
      }
    });
  }
} finally {
  await browser.close();
  server.close();
}
if (option('record')) writeFileSync(option('record'), JSON.stringify({checks, failures, seen}, null, 1));
console.log(failures.map((words) => `FAIL ${words}`).join('\n') || `${checks} checks: a wrapping value holds its lines before its code`);
process.exit(failures.length ? 1 : 0);
