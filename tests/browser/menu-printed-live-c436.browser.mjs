#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--examples=<name,...>] [--widths=1440,1024,768,390] [--themes=light,dark] [--hold=1500]
//
// sf-menu (owner decision C436, section 10): the printed markup draws what
// the live element draws first, at every step. Each printed example of
// src/smart/menu/static/default is served with its recorded sheets and the
// Loader held back (`hold` ms); from the first frame every animation frame
// records what the menu shows -- each visible row, icon glyph, word, count,
// current-page plate and path line, with its box and colours -- before the
// script (printed) and after it (live). Checked, per example, width and
// theme: the printed frames do not change once the fonts are in, the first
// live frame equals the last printed one (geometry, glyphs, words, counts,
// current marks), the live frames do not change after it, the content beside
// the menu keeps its place and the layout shift is 0; and a screenshot of the
// menu printed equals one of it live, pixel for pixel. Console errors 0.
// GB22 return R1 (DEV msg-ee043f65): the printed tablet rail of a column that
// becomes the overlay rail at the tablet step.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const staticDir = join(repo, 'src/smart/menu/static/default');
// The vertical menus: the first-level views of C436 (a row's printed «Ещё»
// is the snapshot width's, a matter of the host's width, not of a view).
const allExamples = readdirSync(staticDir).filter((name) => name.endsWith('.html') && !name.endsWith('.skeleton.html'))
  .filter((name) => !/data-orientation="horizontal"/u.test(readFileSync(join(staticDir, name), 'utf8')))
  .map((name) => name.slice(0, -5)).sort();
const examples = arg('examples', '') ? arg('examples', '').split(',') : allExamples;
const widths = arg('widths', '1440,1024,768,390').split(',').map(Number);
// The four first-level views in both themes, the other examples in light.
const themesOf = (example) => (arg('themes', '') ? arg('themes', '').split(',') : example.startsWith('view-') ? ['light', 'dark'] : ['light']);
const HOLD = Number(arg('hold', 1500));
const AFTER = 1500;
// --shots=<dir>: the printed and the live screenshot of every case that differs
// (of every case with --shots-all).
const shots = arg('shots', '');
if (shots) mkdirSync(shots, {recursive: true});

const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const absent = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')].filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);
const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2'};

// What the menu shows in one frame: every drawn part of it, by its box, its
// glyph or words and its colours, in reading order (the printed and the live
// markup are not the same nodes, so parts are compared by what they draw).
const recorder = () => {
  const round = (value) => Math.round(value);
  const part = (kind, node, extra = {}) => {
    const box = node.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || !node.getClientRects().length) return null;
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
    return {kind, x: round(box.left), y: round(box.top), w: round(box.width), h: round(box.height), ...extra};
  };
  const visibleText = (node) => {
    const style = getComputedStyle(node);
    // Words clipped out of sight (the rail's names) are not drawn.
    return style.clipPath === 'inset(50%)' || style.clip === 'rect(0px, 0px, 0px, 0px)' ? null : (node.textContent || '').trim().replace(/\s+/gu, ' ');
  };
  window.__sfMenuFrame = () => {
    const menu = document.querySelector('#col sf-menu');
    const nav = menu?.querySelector(':scope > nav');
    if (!nav) return {printed: false, parts: []};
    const parts = [];
    const navPart = part('nav', nav);
    if (navPart) parts.push(navPart);
    for (const node of nav.querySelectorAll('.sf-menu-element, .sf-icon, .sf-menu-element-text, .sf-badge, .sf-smart-menu-letter, .sf-dot')) {
      let one = null;
      if (node.matches('.sf-menu-element')) {
        const style = getComputedStyle(node);
        const before = getComputedStyle(node, '::before');
        one = part('row', node, {
          bg: style.backgroundColor, ink: style.color, weight: style.fontWeight,
          line: before.content !== 'none' && before.content !== 'normal' ? `${before.backgroundColor} ${before.width} ${before.height}` : '',
        });
      } else if (node.matches('.sf-icon, .sf-smart-menu-letter')) {
        // The glyph's name, box and ink; its font face is the icon runtime's
        // (the full font of the printed page, the subset once the Loader ran),
        // the same for every component, so it is not compared.
        one = part('glyph', node, {text: (node.textContent || '').trim(), ink: getComputedStyle(node).color});
      } else if (node.matches('.sf-badge')) {
        const style = getComputedStyle(node);
        one = part('count', node, {text: (node.textContent || '').trim() || getComputedStyle(node, '::after').content, bg: style.backgroundColor, ink: style.color});
      } else if (node.matches('.sf-dot')) {
        one = part('dot', node);
      } else {
        const text = visibleText(node);
        one = text ? part('words', node, {text, ink: getComputedStyle(node).color}) : null;
      }
      if (one) parts.push(one);
    }
    parts.sort((a, b) => a.y - b.y || a.x - b.x || a.kind.localeCompare(b.kind) || a.w - b.w);
    return {printed: nav.hasAttribute('data-sf-static'), parts};
  };
  window.__frames = [];
  const tick = () => {
    try {
      // Not while the probe takes its glyphless screenshot.
      if (window.__sfMenuShot) { requestAnimationFrame(tick); return; }
      const frame = window.__sfMenuFrame();
      window.__frames.push({t: Math.round(performance.now()), fonts: document.fonts.status, main: Math.round(document.getElementById('main')?.getBoundingClientRect().left ?? -1), ...frame});
    } catch (error) {
      window.__frames.push({t: Math.round(performance.now()), error: String(error)});
    }
    if (window.__frames.length < 2000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const page = (q) => {
  const example = q.get('example');
  const markup = readFileSync(join(staticDir, `${example}.html`), 'utf8');
  const sheets = JSON.parse(readFileSync(join(repo, 'src/smart/menu/static/sheets.json'), 'utf8'));
  const links = [...new Set([...(sheets.sheets || []), ...(sheets.examples?.[example] || [])])]
    .map((path) => `<link rel="stylesheet" href="/distr/${path}">`).join('');
  return `<!doctype html><html lang="ru" dir="ltr" class="theme-${q.get('theme') || 'light'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.__shifts=0;try{new PerformanceObserver((list)=>{for(const entry of list.getEntries()){if(!entry.hadRecentInput)window.__shifts+=entry.value;}}).observe({type:'layout-shift',buffered:true});}catch(error){}
(${recorder.toString()})();</script>
${links}
<script async src="/distr/core/js/core.js?hold=${Number(q.get('hold') || 0)}"></script>
<style>/* The page's own surface is not the menu's: a fixed ground, so the pixels compare the menu alone. */html,body{background:#808080}body{margin:0}.page-row{display:flex;gap:24px;padding:24px;align-items:flex-start}.page-main{flex:1;min-inline-size:0}</style></head>
${/data-orientation="horizontal"/u.test(markup)
    // A row is the page's bar: the width of the page, the content under it.
    ? `<body><div id="col" style="padding:24px">${markup}</div><main id="main"><p>Страница с содержимым.</p></main></body></html>`
    : `<body><div class="page-row"><div id="col">${markup}</div><main class="page-main" id="main"><p>Страница с содержимым.</p></main></div></body></html>`}`;
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  if (path === '/static.html') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(page(url.searchParams));
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  // The Loader held back: the printed markup is all the page has meanwhile.
  const hold = Number(url.searchParams.get('hold') || 0);
  if (hold) await new Promise((done) => setTimeout(done, hold));
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'no-store'});
    response.end(body);
  } catch {
    response.writeHead(404); response.end();
  }
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const counts = {pass: 0};
const results = {};
const check = (ok, label, detail) => {
  if (ok) counts.pass += 1;
  else failures.push(`${label}${detail === undefined ? '' : ` ${JSON.stringify(detail).slice(0, 1600)}`}`);
};
const keyOf = (one) => `${one.kind} ${one.text ?? ''} ${one.bg ?? ''} ${one.ink ?? ''} ${one.weight ?? ''} ${one.line ?? ''}`;
// Two frames draw the same: the same parts, each within a pixel.
const difference = (a, b) => {
  if (a.parts.length !== b.parts.length) return {parts: [a.parts.length, b.parts.length], a: a.parts, b: b.parts};
  for (let index = 0; index < a.parts.length; index++) {
    const one = a.parts[index];
    const two = b.parts[index];
    if (keyOf(one) !== keyOf(two) || ['x', 'y', 'w', 'h'].some((name) => Math.abs(one[name] - two[name]) > 1)) return {at: index, printed: one, live: two};
  }
  return null;
};

const browser = await chromium.launch({headless: true});
// Pixels of two screenshots, compared on a page of their own.
const pixels = await browser.newPage();
const pixelDiff = (one, two) => pixels.evaluate(async ([a, b]) => {
  const load = (data) => new Promise((done) => { const img = new Image(); img.onload = () => done(img); img.src = `data:image/png;base64,${data}`; });
  const [x0, y0] = await Promise.all([load(a), load(b)]);
  if (x0.width !== y0.width || x0.height !== y0.height) return {size: [x0.width, x0.height, y0.width, y0.height]};
  const read = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };
  const p = read(x0); const q = read(y0);
  let differ = 0;
  const box = [Infinity, Infinity, -1, -1];
  for (let i = 0; i < p.length; i += 4) {
    if (Math.abs(p[i] - q[i]) > 8 || Math.abs(p[i + 1] - q[i + 1]) > 8 || Math.abs(p[i + 2] - q[i + 2]) > 8) {
      differ += 1;
      const x = (i / 4) % x0.width; const y = Math.floor(i / 4 / x0.width);
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
  }
  return differ ? {differ, total: p.length / 4, box} : {differ, total: p.length / 4};
}, [one.toString('base64'), two.toString('base64')]);

try {
  for (const example of examples) {
    for (const width of widths) {
      for (const theme of themesOf(example)) {
        const label = `${example} ${width} ${theme}`;
        // The theme is the system's (the Framework writes the page's theme
        // class from the preference at boot), so dark is asked of the system.
        const ctx = await browser.newContext({viewport: {width, height: 800}, reducedMotion: 'reduce', colorScheme: theme});
        const tab = await ctx.newPage();
        const errors = [];
        tab.on('pageerror', (error) => errors.push(String(error)));
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        await tab.goto(`${base}/static.html?example=${example}&theme=${theme}&hold=${HOLD}`, {waitUntil: 'commit'});
        await tab.waitForFunction(() => document.fonts.status === 'loaded' && document.querySelector('#col nav[data-sf-static]'), null, {timeout: 20000});
        await tab.waitForTimeout(Math.max(200, HOLD - 900));
        const clip = await tab.evaluate(() => {
          const box = document.getElementById('col').getBoundingClientRect();
          return {x: 0, y: 0, width: Math.ceil(Math.min(innerWidth, box.right + 24)), height: Math.ceil(Math.min(innerHeight, Math.max(box.bottom, 360) + 24))};
        });
        const stillPrinted = await tab.evaluate(() => Boolean(document.querySelector('#col nav[data-sf-static]')));
        // Pixels of the menu without the glyph outlines (their font face changes
        // from the full font to the subset when the Loader runs, for every
        // component alike); the glyphs are compared above by name, box and ink.
        const hideGlyphs = `#col .sf-icon{color:transparent!important}`;
        const glyphless = async () => {
          await tab.evaluate(() => { window.__sfMenuShot = true; });
          const style = await tab.addStyleTag({content: hideGlyphs});
          const shot = await tab.screenshot({clip});
          await style.evaluate((node) => node.remove());
          await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => { window.__sfMenuShot = false; done(); })));
          return shot;
        };
        const shotPrinted = await glyphless();
        await tab.waitForFunction(() => document.querySelector('#col sf-menu > nav:not([data-sf-static])'), null, {timeout: 20000});
        await tab.waitForTimeout(AFTER);
        const shotLive = await glyphless();
        const {frames, shifts} = await tab.evaluate(() => ({frames: window.__frames, shifts: window.__shifts}));
        await ctx.close();

        const broken = frames.filter((frame) => frame.error);
        const printed = frames.filter((frame) => frame.printed && frame.fonts === 'loaded' && frame.parts.length);
        const live = frames.filter((frame) => !frame.printed && frame.parts.length);
        check(stillPrinted && printed.length >= 5, `${label}: printed frames recorded with the script held back`, {stillPrinted, printed: printed.length});
        check(live.length >= 5, `${label}: live frames recorded`, live.length);
        check(!broken.length, `${label}: every frame read`, broken[0]);
        if (printed.length < 1 || live.length < 1) continue;
        const lastPrinted = printed[printed.length - 1];
        const firstLive = live[0];
        const lastLive = live[live.length - 1];
        const unsteadyPrinted = printed.map((frame) => difference(frame, lastPrinted)).find(Boolean);
        check(!unsteadyPrinted, `${label}: the printed frames do not change`, unsteadyPrinted);
        const jump = difference(lastPrinted, firstLive);
        check(!jump, `${label}: the first live frame draws what the printed one drew (geometry, glyphs, words, counts, current marks)`, jump);
        const unsteadyLive = live.map((frame) => difference(lastLive, frame)).find(Boolean);
        check(!unsteadyLive, `${label}: the live frames do not change after the first`, unsteadyLive);
        const mains = new Set(frames.filter((frame) => frame.main >= 0 && frame.fonts === 'loaded').map((frame) => frame.main));
        check(mains.size === 1, `${label}: the content beside the menu keeps its place`, [...mains]);
        check(shifts === 0, `${label}: layout shift 0`, shifts);
        const diff = await pixelDiff(shotPrinted, shotLive);
        check(diff.differ === 0, `${label}: the printed menu and the live one are the same pixels`, diff);
        if (shots && (diff.differ || jump || process.argv.includes('--shots-all'))) {
          writeFileSync(join(shots, `${example}-${width}-${theme}-printed.png`), shotPrinted);
          writeFileSync(join(shots, `${example}-${width}-${theme}-live.png`), shotLive);
        }
        check(!errors.length, `${label}: console clean`, errors);
        results[label] = {printedFrames: printed.length, liveFrames: live.length, jump: Boolean(jump), pixelsDiffer: diff.differ, parts: lastPrinted.parts.length};
      }
    }
  }
} catch (error) {
  failures.push(`crash: ${error.stack || error.message}`);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(results));
for (const failure of failures.slice(0, 120)) console.log(`FAIL ${failure}`);
console.log(failures.length ? `menu-printed-live-c436: ${failures.length} failure(s), ${counts.pass} pass` : `menu-printed-live-c436: ok, ${counts.pass} pass`);
process.exit(failures.length ? 1 : 0);
