#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
//
// The watch that hyphenates a word wider than its place (core/js/word-break.js;
// sf-badge, sf-tag and sf-reference-link with overflow="wrap", sf-button) while
// the place changes. GB41, 2026-12-27: on a wrapping tag made narrower the
// observer changed the label's box while it delivered, and WebKit told the page
// «ResizeObserver loop completed with undelivered notifications» in
// window.onerror. Each element alone on its page, long text and long word, ltr
// and rtl, every frame read:
//   - made narrower, wider, narrower by one pixel at a time, hidden and shown
//     again: no error reaches the page;
//   - after each change the hyphens change once at most, within two frames, and
//     the box then stands still: no blink, no swing of the width, no circle;
//   - drawn into a page whose code is there, it has its hyphens in the first
//     frame that shows it, and its box does not change after it;
//   - drawn in a hidden block that is shown later, or inside a frame callback,
//     it is the last word from the second frame that shows it: one wrong frame
//     is the price of the first point (desk note N1 on GB41), two are a fault.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const engines = option('--browsers', 'chromium,webkit,firefox').split(',');
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

const LONG = 'Согласование закупочной документации с региональным представительством';
const WORD = 'Высокопревосходительствующему';
const PARTS = {
  badge: (words) => `<sf-badge overflow="wrap" text="${words}"></sf-badge>`,
  tag: (words) => `<sf-tag overflow="wrap" text="${words}"></sf-tag>`,
  'reference-link': (words) => `<sf-reference-link overflow="wrap" href="#a" label="${words}"></sf-reference-link>`,
  button: (words) => `<sf-button text="${words}"></sf-button>`,
};
const page = (dir) => `<!doctype html><html lang="ru" dir="${dir}"><head><meta charset="utf-8"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.told=[];addEventListener('error',(event)=>told.push(event.message));</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px"><div id="warm">${Object.values(PARTS).map((draw) => draw('Новый')).join('')}</div><div id="place" style="inline-size:600px"></div></body></html>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(page(url.searchParams.get('dir') || 'ltr'));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

// In the page: do one thing, then read so many frames, each when it is drawn.
const watched = async ({act, value, frames}) => {
  const place = document.getElementById('place');
  const read = () => {
    const root = place.querySelector('.sf-badge, .sf-tag, .sf-reference-link, .sf-button');
    if (!root) return null;
    const box = root.getBoundingClientRect();
    return {on: /--hyphens(?:\s|$)/u.test(root.className), width: Math.round(box.width * 64) / 64, height: Math.round(box.height * 64) / 64};
  };
  // After the frame's own callbacks and layout, before the next one.
  const drawn = () => new Promise((done) => { requestAnimationFrame(() => { const channel = new MessageChannel(); channel.port1.onmessage = () => done(read()); channel.port2.postMessage(0); }); });
  const before = window.told.length;
  if (act === 'draw') place.innerHTML = value;
  // Not awaited: the first reading below is of the very frame that draws it.
  if (act === 'draw in a frame') requestAnimationFrame(() => { place.innerHTML = value; });
  if (act === 'width') place.style.inlineSize = `${value}px`;
  if (act === 'hide') place.style.display = value ? 'none' : '';
  const seen = [];
  for (let at = 0; at < frames; at += 1) seen.push(await drawn());
  return {seen, told: window.told.slice(before)};
};

const failures = [];
const states = {};
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };
const key = (one) => JSON.stringify(one);

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true});
  try {
    for (const dir of ['ltr', 'rtl']) for (let load = 1; load <= loads; load += 1) {
      const tab = await browser.newPage({viewport: {width: 900, height: 700}});
      tab.setDefaultTimeout(20000);
      await tab.goto(`http://127.0.0.1:${server.address().port}/?dir=${dir}`);
      await tab.waitForFunction((count) => document.querySelectorAll('#warm :is(.sf-badge, .sf-tag, .sf-reference-link, .sf-button)').length >= count, Object.keys(PARTS).length);
      await tab.evaluate(() => document.fonts.ready.then(() => new Promise((done) => { setTimeout(done, 500); })));
      for (const [name, draw] of Object.entries(PARTS)) for (const [kind, words] of [['long', LONG], ['word', WORD]]) {
        const at = (what) => { view = `${engine} ${dir} ${name} ${kind} #${load}: ${what}`; };
        const go = async (act, value, frames = 8) => {
          const {seen, told} = await tab.evaluate(watched, {act, value, frames});
          check('no error reaches the page', told.length === 0, told);
          return seen;
        };
        const still = (seen, from) => {
          const turns = seen.slice(1).filter((one, index) => one && seen[index] && one.on !== seen[index].on).length;
          check('the hyphens change once at most', turns <= 1, seen);
          check('the box stands still after two frames', seen.slice(from).every((one) => key(one) === key(seen.at(-1))), seen);
        };
        // Drawn narrow: its hyphens are in the first frame that shows it.
        at('drawn at 150');
        await tab.evaluate(() => { const place = document.getElementById('place'); place.innerHTML = ''; place.style.inlineSize = '150px'; });
        const first = (await go('draw', draw(words), 14)).filter(Boolean);
        check('it is drawn', first.length > 6, first);
        check('the first frame that shows it is the last word', first.every((one) => key(one) === key(first.at(-1))), first);
        const narrow = first.at(-1);
        states[`${engine} ${dir} ${name} ${kind}`] ??= {150: narrow};
        at('widened to 640');
        const wide = await go('width', 640);
        still(wide, 2);
        check('wide it has no hyphens', wide.at(-1).on === false, wide.at(-1));
        at('narrowed to 150');
        const back = await go('width', 150);
        still(back, 2);
        check('narrow again it is as drawn', key(back.at(-1)) === key(narrow), [back.at(-1), narrow]);
        at('hidden and shown');
        await go('hide', true, 3);
        const shown = await go('hide', false);
        check('shown again it is as it was, from the first frame', shown.every((one) => key(one) === key(narrow)), shown);
        // The two ways a label misses the start of the frame that shows it.
        const late = (seen) => {
          const shownFrames = seen.filter(Boolean);
          check('it is drawn', shownFrames.length > 6, shownFrames);
          check('one wrong frame at most', shownFrames.slice(1).every((one) => key(one) === key(shownFrames.at(-1))), shownFrames);
          check('late or not, it ends as drawn by a task', key(shownFrames.at(-1)) === key(narrow), [shownFrames.at(-1), narrow]);
        };
        const empty = (hidden) => tab.evaluate((none) => { const place = document.getElementById('place'); place.innerHTML = ''; place.style.display = none ? 'none' : ''; }, hidden);
        at('drawn hidden, then shown');
        await empty(true);
        await go('draw', draw(words), 4);
        late(await go('hide', false, 14));
        at('drawn inside a frame callback');
        await empty(false);
        late(await go('draw in a frame', draw(words), 14));
        // A pixel a frame through the width where the word stops fitting.
        for (const [way, from, to] of [['narrower', 330, 90], ['wider', 90, 330]]) {
          at(`${way}, three pixels a frame`);
          await go('width', from);
          const run = await tab.evaluate(async ({from, to, read}) => {
            const step = new Function(`return ${read}`)();
            const all = []; const told = [];
            for (let width = from; from < to ? width <= to : width >= to; width += from < to ? 3 : -3) { const {seen, told: said} = await step({act: 'width', value: width, frames: 1}); all.push(seen[0]); told.push(...said); }
            return {all, told};
          }, {from, to, read: watched.toString()});
          check('no error reaches the page', run.told.length === 0, run.told.slice(0, 2));
          const turns = run.all.slice(1).filter((one, index) => one.on !== run.all[index].on).length;
          check('the hyphens turn once at most on the way', turns <= 1, {turns});
          check('the width never goes against the way', run.all.slice(1).every((one, index) => (way === 'narrower' ? one.width <= run.all[index].width + 1 : one.width >= run.all[index].width - 1)),
            run.all.slice(1).map((one, index) => [run.all[index].width, one.width]).filter(([a, b]) => (way === 'narrower' ? b > a + 1 : b < a - 1)).slice(0, 5));
          at(`${way}, at its end`);
          still(await go('width', to), 2);
        }
      }
      await tab.close();
    }
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
const byCheck = {};
for (const one of failures) byCheck[one.label] = (byCheck[one.label] ?? 0) + 1;
// A word that does not fit has to be hyphenated somewhere, or nothing was watched.
if (!Object.values(states).some((one) => one[150].on)) failures.push({view: 'all', label: 'a word was hyphenated', got: states});
if (record) writeFileSync(record, `${JSON.stringify({loads, checks, by_check: byCheck, failures, states}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, by_check: byCheck, failures: failures.slice(0, 30)}, null, 1));
  process.exit(1);
}
console.log(`WORD_BREAK_WATCH_OK ${checks} checks, ${loads} loads`);
