#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--no-assert]
// (BF_ENGINES=chromium,firefox,webkit picks the engines; BF_LOADS the loads.)
//
// sf-breadcrumbs 1.2.13 and component.breadcrumbs 1.3.8 (Larena 1.7.142 on
// GB40): at 390 one path was whole on one load and behind «…» on the next. The
// fold depends on the final room and words alone. A page draws one path in
// rooms from 200 to 360 px, eight apart, so some stand at the edge of the
// fold, in four forms: item elements in sf-header-page's path, item elements
// alone, the items attribute, the class markup. The face of its text is on
// time, late by 30 to 1500 ms, or never comes, in two ways: a face of the
// page's own that is swapped in when it arrives, and the Framework's own Inter
// (font-display: optional). When all is quiet every path is compared with a
// new one of the same words put in the same room, and the loads with one
// another where the words have the same width. After its first frame a path
// changes at most once, and never in a frame before its face arrived. The
// console stays clean. Last, a page with classic scrollbars: a box one line
// high, where the whole trail's second line brings a bar that takes the room the
// fold gives back. The trail settles there, folded or whole as a new one, in a
// few drawings. The unit half is
// tests/breadcrumbs-fold-order.contract.test.mjs.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const asserting = !process.argv.includes('--no-assert');
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

// The Latin face of Inter, under its hashed name in the built sheet.
const sheet = readFileSync(join(parts.core, 'css', 'core.css'), 'utf8');
const latin = (sheet.match(/@font-face\s*\{[^}]*\}/gu) ?? []).find((face) => /Inter Variable/u.test(face) && /font-style:\s*normal/u.test(face) && /U\+0{0,4}-0{0,2}FF/iu.test(face));
const file = latin?.match(/url\(["']?\.\.\/([\w.-]+\.woff2)/u)?.[1];
if (!file) throw new Error('the Latin face of Inter is not in core.css');
const interFiles = new Set((sheet.match(/@font-face\s*\{[^}]*\}/gu) ?? []).filter((face) => /Inter Variable/u.test(face)).map((face) => face.match(/url\(["']?\.\.\/([\w.-]+\.woff2)/u)?.[1]).filter(Boolean));

const NAMES = ['example.com', 'Settings', 'Mailboxes', 'Delivery'];
const ROOMS = Array.from({length: 21}, (_, at) => 200 + at * 8);
const items = NAMES.map((name) => `<sf-breadcrumbs-item href="#">${name}</sf-breadcrumbs-item>`).join('');
const FORMS = {
  header: `<sf-header-page heading="Rules"><sf-breadcrumbs slot="path">${items}</sf-breadcrumbs></sf-header-page>`,
  elements: `<sf-breadcrumbs>${items}</sf-breadcrumbs>`,
  attribute: `<sf-breadcrumbs items='${JSON.stringify(NAMES.map((label) => ({label, href: '#'})))}'></sf-breadcrumbs>`,
  markup: `<nav class="sf-breadcrumbs" aria-label="Path"><ol>${NAMES.map((name, at) => `<li>${at ? '<div class="sf-breadcrumbs-item sf-breadcrumbs-item--separator" aria-hidden="true"><span class="sf-breadcrumbs-item-container"><i class="sf-icon">chevron_right</i></span></div>' : ''}<a class="sf-breadcrumbs-item sf-breadcrumbs-item--link" href="#"><span class="sf-breadcrumbs-item-container"><span>${name}</span></span></a></li>`).join('')}</ol></nav>`,
};
const page = ({theme, own}) => `<!doctype html><html lang="en" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};window.FORMS=${JSON.stringify(FORMS).replaceAll('<', '\\u003c')};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>@font-face{font-family:Late;font-display:swap;font-weight:100 900;src:url(/late.woff2) format("woff2")}${own ? 'body{font-family:Late,monospace}' : ''}</style>
</head><body style="margin:0" class="bg-surface">
<script>
  // Every frame: how each path reads, and whether its face is in.
  window.frames_ = [];
  window.reads = (box) => { const row = box.querySelector('.sf-breadcrumbs > ol'); return row ? [...row.children].filter((one) => !one.hidden && one.getBoundingClientRect().width > 0).map((one) => (one.querySelector('.sf-breadcrumbs-item:not(.sf-breadcrumbs-item--separator)')?.textContent ?? '').trim()).join(' > ') : ''; };
  let faces = 0; document.fonts.addEventListener('loadingdone', () => { faces += 1; });
  const look = () => { window.frames_.push({faces, all: [...document.querySelectorAll('[data-room]')].map(window.reads)}); requestAnimationFrame(look); };
  requestAnimationFrame(look);
</script>
${Object.entries(FORMS).map(([form, html]) => ROOMS.map((room) => `<div data-room="${room}" data-form="${form}" style="width:${room}px">${html}</div>`).join('')).join('\n')}
</body></html>`;

// A box one line high for every width: the page's own name has several words,
// so it goes to a second line, and then the box has a bar of 15 px.
const LONG = ['example.com', 'Settings', 'Mailboxes', 'Delivery of the letters'];
const BARS = Array.from({length: 75}, (_, at) => 180 + at * 4);
const bars = `<!doctype html><html lang="en" class="theme-light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>.page-bar::-webkit-scrollbar{width:15px;background:#ddd}.page-bar::-webkit-scrollbar-thumb{background:#888}.page-bar{overflow-x:hidden;overflow-y:auto}</style>
</head><body style="margin:0" class="bg-surface">
<div class="page-bar" id="sample" style="width:100px;height:40px"><div style="height:80px"></div></div>
<div id="line" style="width:900px"></div><div id="all"></div>
<script>
  const LONG = ${JSON.stringify(LONG)}; const BARS = ${JSON.stringify(BARS)};
  const make = (into, names) => { const trail = document.createElement('sf-breadcrumbs'); trail.setAttribute('items', JSON.stringify(names.map((label) => ({label, href: '#'})))); into.append(trail); return trail; };
  const row = (box) => box.querySelector('.sf-breadcrumbs > ol');
  const reads = (box) => (row(box) ? [...row(box).children].map((one) => (one.querySelector('.sf-breadcrumbs-item:not(.sf-breadcrumbs-item--separator)')?.textContent ?? '').trim()).join(' > ') : '');
  const drawings = new Map();
  document.addEventListener('sf-updated', (event) => { drawings.set(event.target, (drawings.get(event.target) ?? 0) + 1); }, true);
  const boxes = () => [...document.querySelectorAll('#all > .page-bar')];
  const place = () => { drawings.clear(); for (const box of boxes()) { box.firstElementChild.replaceChildren(); make(box.firstElementChild, LONG); } };
  const quiet = async () => { let last = ''; for (let same = 0, n = 0; same < 20 && n < 600; n += 1) { await new Promise(requestAnimationFrame); const all = boxes().map(reads); const next = all.join('|'); same = next === last && all.every(Boolean) ? same + 1 : 0; last = next; } return boxes().map(reads); };
  const start = async () => {
    const line = document.querySelector('#line'); make(line, LONG);
    for (let n = 0; n < 600 && !row(line); n += 1) await new Promise(requestAnimationFrame);
    await document.fonts.ready; await new Promise((done) => setTimeout(done, 300));
    const height = Math.ceil(line.getBoundingClientRect().height);
    for (const width of BARS) { const box = document.createElement('div'); box.className = 'page-bar'; box.style.cssText = 'width:' + width + 'px;height:' + height + 'px'; box.append(document.createElement('div')); document.querySelector('#all').append(box); }
    const sample = document.querySelector('#sample');
    place(); const first = await quiet(); const counts = boxes().map((box) => drawings.get(box.querySelector('sf-breadcrumbs')) ?? 0);
    await new Promise((done) => setTimeout(done, 500));
    const rest = boxes().map((box, at) => (drawings.get(box.querySelector('sf-breadcrumbs')) ?? 0) - counts[at]);
    place(); return {bar: sample.offsetWidth - sample.clientWidth, first, counts, rest, fresh: await quiet()};
  };
</script></body></html>`;

let wait = 0; // ms; -1: the face never comes
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (path === '/page') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page({theme: url.searchParams.get('theme') === 'dark' ? 'dark' : 'light', own: url.searchParams.has('own')}));
  }
  if (path === '/bars') { response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}); return response.end(bars); }
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const text = path === '/late.woff2' || interFiles.has(path.split('/').at(-1));
  // Never: the request hangs until the page goes; an error would be a red line
  // in the console, and a page behind a dead font server waits like this.
  if (text && wait < 0) return undefined;
  if (text && wait) await new Promise((done) => setTimeout(done, wait));
  const at = path === '/late.woff2' ? join(parts.core, file) : match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!at || !existsSync(at) || statSync(at).isDirectory()) { response.writeHead(404); return response.end(); }
  const type = types[extname(at)] ?? 'application/octet-stream';
  response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*', 'cache-control': 'no-store'});
  return response.end(readFileSync(at));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));

const engines = (process.env.BF_ENGINES || 'chromium,firefox,webkit').split(',');
const loads = Number(process.env.BF_LOADS || 3);
const WAITS = [0, 30, 120, 400, 1500, -1];
const failures = [];
let checks = 0;
let views = 0;
let folded = 0;
let whole = 0;
for (const name of engines) {
  const browser = await playwright[name].launch({chromium: {ignoreDefaultArgs: ['--hide-scrollbars']}, firefox: {firefoxUserPrefs: {'ui.useOverlayScrollbars': 0}}}[name] ?? {});
  try {
    wait = 0;
    for (let load = 1; load <= loads; load += 1) {
      const pw = await browser.newPage({viewport: {width: 1440, height: 900}});
      const said = [];
      pw.on('console', (m) => ['error', 'warning'].includes(m.type()) && said.push(m.text()));
      pw.on('pageerror', (e) => said.push(String(e)));
      await pw.goto(`http://127.0.0.1:${server.address().port}/bars`, {waitUntil: 'load'});
      const seen = await pw.evaluate(() => start());
      const at = `${name} scrollbars load ${load}`;
      const check = (ok, what, got) => { checks += 1; if (!ok) failures.push({at, what, got}); };
      check(seen.bar >= 8, 'the page has classic scrollbars', seen.bar);
      check(new Set(seen.first).size > 1, 'whole and folded both stand', [...new Set(seen.first)]);
      BARS.forEach((width, index) => {
        check(seen.counts[index] <= 12 && seen.rest[index] === 0, `${width}: settles`, {drawings: seen.counts[index], after: seen.rest[index]});
        check(seen.first[index] && seen.first[index] === seen.fresh[index], `${width}: reads as a new one`, {got: seen.first[index], fresh: seen.fresh[index]});
      });
      check(!said.length, 'console clean', said);
      views += 1;
      await pw.close();
    }
    for (const width of [390, 1440]) for (const own of [true, false]) {
      // Two loads whose words are as wide read the same, whatever the wait.
      const byWords = new Map();
      for (const late of WAITS) for (let load = 1; load <= loads; load += 1) {
        wait = late;
        const theme = load % 2 ? 'light' : 'dark';
        const at = `${name} ${width} ${own ? 'own face' : 'Inter'} ${late < 0 ? 'absent' : `${late} ms`} ${theme} load ${load}`;
        const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme});
        const pw = await context.newPage();
        const errors = [];
        pw.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
        pw.on('pageerror', (e) => errors.push(String(e)));
        const check = (ok, what, got) => { checks += 1; if (!ok) failures.push({at, what, got}); };
        // commit: a hanging face must not hold the visit's own start.
        await pw.goto(`http://127.0.0.1:${server.address().port}/page?theme=${theme}${own ? '&own' : ''}`, {waitUntil: 'commit'});
        await pw.waitForFunction((count) => { const all = [...document.querySelectorAll('[data-room]')]; return all.length === count && all.every((box) => window.reads(box)); }, ROOMS.length * Object.keys(FORMS).length, {timeout: 30_000});
        await pw.waitForTimeout(Math.max(late, 0) + 700);
        const seen = await pw.evaluate(async () => {
          const boxes = [...document.querySelectorAll('[data-room]')];
          const read = boxes.map((box) => ({form: box.dataset.form, room: box.dataset.room, reads: window.reads(box)}));
          const frames = window.frames_.slice();
          // The words' width in the face drawn now.
          const probe = document.createElement('span');
          probe.style.cssText = 'position:absolute;white-space:nowrap;font-size:14px';
          probe.textContent = 'example.com Settings Mailboxes Delivery';
          document.body.append(probe);
          const words = probe.getBoundingClientRect().width.toFixed(2);
          probe.remove();
          // The same paths, new, in the same rooms.
          for (const box of boxes) box.innerHTML = window.FORMS[box.dataset.form];
          const quiet = async () => { let last = ''; for (let same = 0; same < 20;) { await new Promise(requestAnimationFrame); const next = boxes.map(window.reads).join('|'); same = next === last && boxes.every(window.reads) ? same + 1 : 0; last = next; } };
          await Promise.race([quiet(), new Promise((done) => setTimeout(done, 8000))]);
          return {read, frames, words, fresh: boxes.map(window.reads)};
        });
        seen.read.forEach((one, index) => {
          const what = `${one.form} in ${one.room}`;
          if (one.reads.includes('…')) folded += 1; else whole += 1;
          check(one.reads === seen.fresh[index], `${what}: reads as a new one`, {got: one.reads, fresh: seen.fresh[index]});
          const key = `${one.form} ${one.room} ${seen.words}`;
          const before = byWords.get(key);
          if (before) check(before.reads === one.reads, `${what}: reads as on another load with the same words`, {got: one.reads, before});
          else byWords.set(key, {reads: one.reads, at});
          // The frames: one change at most, and only once a face has come. The
          // class markup is on the page, whole, before its script folds it.
          if (one.form === 'markup') return;
          const drawn = seen.frames.map((frame) => ({faces: frame.faces, reads: frame.all[index] ?? ''})).filter((frame) => frame.reads);
          const changes = drawn.flatMap((frame, n) => (n && frame.reads !== drawn[n - 1].reads ? [{from: drawn[n - 1].reads, to: frame.reads, faces: frame.faces}] : []));
          check(changes.length <= 1 && changes.every((change) => change.faces > 0), `${what}: no jump but the face's own`, changes);
        });
        check(!errors.length, 'console clean', errors);
        views += 1;
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
server.closeAllConnections?.();
server.close();
// Rooms on both sides of the fold, or nothing was asked.
if (!folded || !whole) failures.push({at: 'all', what: 'the rooms do not reach both a whole and a folded path', got: {folded, whole}});
// All of them, to lay two builds side by side.
if (process.env.PROBE_RECORD) writeFileSync(process.env.PROBE_RECORD, JSON.stringify({checks, failures}));
if ((asserting && failures.length) || !checks) {
  console.error(JSON.stringify({failures: failures.slice(0, 40), count: failures.length}, null, 1));
  console.log(`breadcrumbs-fold-order: RED, ${failures.length} failure(s) of ${checks} check(s) over ${views} view(s)`);
  process.exit(1);
}
console.log(`breadcrumbs-fold-order: ${asserting ? 'ok' : `recorded, ${failures.length} failure(s)`}, ${checks} checks over ${views} views (${folded} folded, ${whole} whole)`);
