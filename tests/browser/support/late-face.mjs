// A component whose fit depends on the width of its words, drawn while their
// face is on time, late or never there: what it shows at the end is what a new
// one in the same room shows, also after the room grew. Used by
// pagination-late-face.browser.mjs and bulk-actions-late-face.browser.mjs.
//
// The words' face comes two ways: a face of the page's own that is swapped in
// when it arrives, and the Framework's Inter (font-display: optional). A room
// is a box of a fixed width; draw and reads run in the page.
//
// A form with density is also asked after a live change of the page's density,
// to compact and back: it shows what a new one shows in each.
//
// A form with bars is asked once more on a page with classic scrollbars: what
// is drawn in the state named by tall is higher than its box, whose bar takes
// the room the other state gives back. It settles in a few drawings, in one of
// the two states, and stays so when a face has come.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

const TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const WAITS = [0, 30, 400, 1500, -1]; // ms; -1: the face never comes
const attribute = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;'); // a form's name may hold quotes

/**
 * forms: {name: {rooms, widths, grow, folds, draw: (box) => void, reads: (box) => string, density: true, bars: {rooms, tall}}}
 * -- widths: the viewports it is asked at; folds: a sample both kinds of
 * which must be seen, or the rooms ask nothing.
 */
export async function lateFace({name: probe, out, asserting, forms}) {
  if (!out) throw new Error('Build output root is required');
  const root = resolve(out);
  const parts = Object.fromEntries([['core', 'core'], ['core', 'rule'], ['component', 'component'], ['smart', 'smart'], ['utility', 'utility']].map(([pack, part]) => [part, join(root, pack, part)]));
  const faces = (readFileSync(join(parts.core, 'css', 'core.css'), 'utf8').match(/@font-face\s*\{[^}]*\}/gu) ?? []).filter((face) => /Inter Variable/u.test(face));
  const fileOf = (face) => face?.match(/url\(["']?\.\.\/([\w.-]+\.woff2)/u)?.[1];
  const inter = new Set(faces.map(fileOf).filter(Boolean));
  const latin = fileOf(faces.find((face) => /font-style:\s*normal/u.test(face) && /U\+0{0,4}-0{0,2}FF/iu.test(face)));
  if (!latin) throw new Error('the Latin face of Inter is not in core.css');

  const page = ({theme, own, width}) => `<!doctype html><html lang="en" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>@font-face{font-family:Late;font-display:swap;font-weight:100 900;src:url(/late.woff2) format("woff2")}${own ? 'body{font-family:Late,monospace}' : ''}</style>
</head><body style="margin:0" class="bg-surface">
${Object.entries(forms).filter(([, form]) => form.widths.includes(width)).flatMap(([key, form]) => form.rooms.map((room) => `<div data-room="${room}" data-form="${attribute(key)}" style="width:${room}px"></div>`)).join('\n')}
<script>
  const FORMS = {${Object.entries(forms).map(([key, form]) => `${JSON.stringify(key)}: {draw: ${form.draw}, reads: ${form.reads}, grow: ${form.grow}}`).join(',')}};
  const boxes = () => [...document.querySelectorAll('[data-room]')];
  const reads = (box) => FORMS[box.dataset.form].reads(box);
  const draw = () => { for (const box of boxes()) { box.replaceChildren(); FORMS[box.dataset.form].draw(box); } };
  const grow = () => { for (const box of boxes()) box.style.width = Number(box.dataset.room) + FORMS[box.dataset.form].grow + 'px'; };
  // Read once nothing has changed for twenty frames.
  const quiet = async () => { let last = ''; for (let same = 0, n = 0; same < 20 && n < 600; n += 1) { await new Promise(requestAnimationFrame); const all = boxes().map(reads); const next = all.join('|'); same = next === last && all.every(Boolean) ? same + 1 : 0; last = next; } return boxes().map(reads); };
  // Every frame: what each shows, and how many times a face has come.
  const frames = []; let come = 0; document.fonts.addEventListener('loadingdone', () => { come += 1; });
  let watching = true;
  const look = () => { frames.push({come, all: boxes().map(reads)}); if (watching) requestAnimationFrame(look); };
  draw(); requestAnimationFrame(look);
</script></body></html>`;

  const barred = Object.entries(forms).filter(([, form]) => form.bars);
  const barsPage = () => `<!doctype html><html lang="en" class="theme-light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>.page-bar::-webkit-scrollbar{width:15px;background:#ddd}.page-bar::-webkit-scrollbar-thumb{background:#888}.page-bar{overflow-x:hidden;overflow-y:auto;height:300px}
.page-more{height:1px}${barred.map(([, form]) => form.bars.tall.map((state) => `.page-bar:has(${state})>.page-more`).join(',')).join(',')}{height:600px}</style>
</head><body style="margin:0" class="bg-surface">
<div class="page-bar" id="sample" style="width:100px"><div style="height:600px"></div></div>
${barred.flatMap(([key, form]) => form.bars.rooms.map((room) => `<div class="page-bar" data-form="${attribute(key)}" style="width:${room}px"><div class="page-place"></div><div class="page-more"></div></div>`)).join('\n')}
<script>
  const FORMS = {${barred.map(([key, form]) => `${JSON.stringify(key)}: {draw: ${form.draw}, reads: ${form.reads}}`).join(',')}};
  const boxes = () => [...document.querySelectorAll('[data-form]')];
  const reads = () => boxes().map((box) => FORMS[box.dataset.form].reads(box));
  const drawings = new Map();
  document.addEventListener('sf-updated', (event) => { drawings.set(event.target, (drawings.get(event.target) ?? 0) + 1); }, true);
  const counts = () => boxes().map((box) => drawings.get(box.querySelector('.page-place').firstElementChild) ?? 0);
  const frames = async (count) => { for (let n = 0; n < count; n += 1) await new Promise(requestAnimationFrame); };
  const start = async () => {
    const sample = document.getElementById('sample');
    for (const box of boxes()) FORMS[box.dataset.form].draw(box.querySelector('.page-place'));
    for (let n = 0; n < 600 && !reads().every(Boolean); n += 1) await frames(1);
    await document.fonts.ready; await frames(60);
    const first = reads(); const drawn = counts();
    await frames(60);
    const rest = counts().map((count, index) => count - drawn[index]);
    document.fonts.dispatchEvent(new Event('loadingdone')); await frames(60);
    return {bar: sample.offsetWidth - sample.clientWidth, names: boxes().map((box) => box.dataset.form + ' in ' + box.style.width), forms: boxes().map((box) => box.dataset.form), first, drawn, rest, after: reads()};
  };
</script></body></html>`;

  let wait = 0;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    if (path === '/page') {
      response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return response.end(page({theme: url.searchParams.get('theme'), own: url.searchParams.has('own'), width: Number(url.searchParams.get('width'))}));
    }
    if (path === '/bars') {
      response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      return response.end(barsPage());
    }
    if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
    const words = path === '/late.woff2' || inter.has(path.split('/').at(-1));
    // Never: the request hangs until the page goes; an error would be a red
    // line in the console.
    if (words && wait < 0) return undefined;
    if (words && wait) await new Promise((done) => { setTimeout(done, wait); });
    const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
    const at = path === '/late.woff2' ? join(parts.core, latin) : match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
    if (!at || !existsSync(at) || statSync(at).isDirectory()) { response.writeHead(404); return response.end(); }
    const type = TYPES[extname(at)] ?? 'application/octet-stream';
    response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*', 'cache-control': 'no-store'});
    return response.end(readFileSync(at));
  }).listen(0, '127.0.0.1');
  await new Promise((done) => { server.once('listening', done); });

  const engines = (process.env.LF_ENGINES || 'chromium,firefox,webkit').split(',');
  const loads = Number(process.env.LF_LOADS || 3);
  const failures = [];
  const seenForms = Object.fromEntries(Object.keys(forms).map((key) => [key, new Set()]));
  let checks = 0;
  let views = 0;
  for (const engine of engines) {
    const browser = await playwright[engine].launch({chromium: {ignoreDefaultArgs: ['--hide-scrollbars']}, firefox: {firefoxUserPrefs: {'ui.useOverlayScrollbars': 0}}}[engine] ?? {});
    try {
      wait = 0;
      for (let load = 1; barred.length && load <= loads; load += 1) {
        const pw = await browser.newPage({viewport: {width: 1440, height: 900}});
        const errors = [];
        pw.on('console', (message) => ['error', 'warning'].includes(message.type()) && errors.push(message.text()));
        pw.on('pageerror', (error) => errors.push(String(error)));
        await pw.goto(`http://127.0.0.1:${server.address().port}/bars`, {waitUntil: 'load'});
        const seen = await pw.evaluate(() => start());
        const check = (ok, what, got) => { checks += 1; if (!ok) failures.push({at: `${engine} scrollbars load ${load}`, what, got}); };
        check(seen.bar >= 8, 'the page has classic scrollbars', seen.bar);
        for (const [key] of barred) {
          const shown = new Set(seen.first.filter((_, index) => seen.forms[index] === key));
          check(shown.size > 1, `${key}: both states stand`, [...shown]);
        }
        seen.names.forEach((name, index) => {
          check(Boolean(seen.first[index]) && seen.drawn[index] <= 12 && seen.rest[index] === 0, `${name}: settles`, {reads: seen.first[index], drawings: seen.drawn[index], after: seen.rest[index]});
          check(seen.after[index] === seen.first[index], `${name}: a face starts nothing`, {first: seen.first[index], after: seen.after[index]});
        });
        check(!errors.length, 'console clean', errors);
        views += 1;
        await pw.close();
      }
      for (const width of [...new Set(Object.values(forms).flatMap((form) => form.widths))]) for (const own of [true, false]) for (const late of WAITS) for (let load = 1; load <= loads; load += 1) {
        wait = late;
        const theme = load % 2 ? 'light' : 'dark';
        const at = `${engine} ${width} ${own ? 'own face' : 'Inter'} ${late < 0 ? 'absent' : `${late} ms`} ${theme} load ${load}`;
        const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme});
        const pw = await context.newPage();
        const errors = [];
        pw.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
        pw.on('pageerror', (error) => errors.push(String(error)));
        const check = (ok, what, got) => { checks += 1; if (!ok) failures.push({at, what, got}); };
        // commit: a hanging face must not hold the visit's own start.
        await pw.goto(`http://127.0.0.1:${server.address().port}/page?theme=${theme}&width=${width}${own ? '&own' : ''}`, {waitUntil: 'commit'});
        // Asked again and again: WebKit's waitForFunction never answers while a
        // face hangs, though every box is drawn.
        const until = Date.now() + 30_000;
        while (!await pw.evaluate(() => typeof boxes === 'function' && boxes().length > 0 && boxes().every((box) => Boolean(reads(box))))) {
          if (Date.now() > until) throw new Error(`${at}: not every box is drawn in 30 s`);
          await pw.waitForTimeout(50);
        }
        await pw.waitForTimeout(Math.max(late, 0) + 700);
        const seen = await pw.evaluate(async () => {
          const names = boxes().map((box) => ({form: box.dataset.form, room: box.dataset.room}));
          const first = await quiet();
          watching = false;
          grow();
          const grown = await quiet();
          // The same, new, in the grown rooms and then in the first ones.
          draw();
          const freshGrown = await quiet();
          for (const box of boxes()) box.style.width = `${box.dataset.room}px`;
          draw();
          const fresh = await quiet();
          document.documentElement.setAttribute('data-sf-density', 'compact');
          const dense = await quiet();
          draw();
          const freshDense = await quiet();
          document.documentElement.removeAttribute('data-sf-density');
          return {names, first, grown, freshGrown, fresh, dense, freshDense, normal: await quiet(), frames};
        });
        seen.names.forEach(({form, room}, index) => {
          const what = `${form} in ${room}`;
          seenForms[form].add(seen.first[index]);
          check(seen.first[index] === seen.fresh[index], `${what}: shows what a new one shows`, {got: seen.first[index], fresh: seen.fresh[index]});
          check(seen.grown[index] === seen.freshGrown[index], `${what}: and after the room grew`, {got: seen.grown[index], fresh: seen.freshGrown[index]});
          if (forms[form].density) {
            check(seen.dense[index] === seen.freshDense[index], `${what}: a live change to the compact density`, {got: seen.dense[index], fresh: seen.freshDense[index]});
            check(seen.normal[index] === seen.fresh[index], `${what}: and back to the normal one`, {got: seen.normal[index], fresh: seen.fresh[index]});
          }
          // Once drawn it changes with a face, once, and never back and forth.
          const drawn = seen.frames.map((frame) => ({come: frame.come, reads: frame.all[index]})).filter((frame) => frame.reads);
          const changes = drawn.flatMap((frame, n) => (n && frame.reads !== drawn[n - 1].reads ? [{from: drawn[n - 1].reads, to: frame.reads, come: frame.come}] : []));
          const back = changes.some((change, n) => changes.slice(0, n).some((before) => before.from === change.to));
          check(!back, `${what}: no frame of another fit and back`, changes);
        });
        check(!errors.length, 'console clean', errors);
        views += 1;
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }
  server.closeAllConnections?.();
  server.close();
  // Rooms on both sides of a fold, or nothing was asked.
  for (const [form, shown] of Object.entries(seenForms)) if (shown.size < 2) failures.push({at: 'all', what: `${form}: the rooms do not reach two fits`, got: [...shown]});
  // All of them, to lay two builds side by side.
  if (process.env.PROBE_RECORD) writeFileSync(process.env.PROBE_RECORD, JSON.stringify({checks, failures}));
  if ((asserting && failures.length) || !checks) {
    console.error(JSON.stringify({failures: failures.slice(0, 40), count: failures.length}, null, 1));
    console.log(`${probe}: RED, ${failures.length} failure(s) of ${checks} check(s) over ${views} view(s)`);
    process.exit(1);
  }
  console.log(`${probe}: ${asserting ? 'ok' : `recorded, ${failures.length} failure(s)`}, ${checks} checks over ${views} views`);
}
