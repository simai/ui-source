#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
//
// The full-screen viewer in the page's language (Larena, 2026-12-24: «1 of 1»
// in a Russian admin). English is the only language in the bundles (C282); the
// others are files core fetches when a component first asks for a word. A page
// that opens the viewer from sf-file-preview or by SF.Gallery.view has no
// sf-gallery element, so the gallery's words are first asked for by the viewer
// itself, already open: it has to write them again when they come.
// Every word of the viewer is read, the visible counter and the names of the
// dialog, the buttons and the document's frame, against the language file.
// Cases: opened from sf-file-preview with a real click; by SF.Gallery.view;
// from a section with a [lang] of its own, whose opener is a function; the
// page's language changed while the viewer is open; an English page; no
// language file at all. The files come at once, after 400 ms (inside the wait
// of 800) and after 1500 (past it, English is said first).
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
const shots = option('--shots', '');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const words = Object.fromEntries(['en', 'ru', 'ar'].map((code) => [code, JSON.parse(readFileSync(new URL(`../../src/smart/gallery/lang/${code}.json`, import.meta.url), 'utf8')).runtime]));

let page = {lang: 'ru', theme: 'light', delay: 0, missing: false};
let held = 0;
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#8ab"/></svg>';
const file = (name, src) => `<sf-file-preview file-name="${name}" file-size="184320" href="${src}"></sf-file-preview>`;
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="${page.lang}" class="theme-${page.theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
// Every counter the person was shown, frame by frame.
window.counters=[];(function look(){const text=document.querySelector('dialog[open] .sf-gallery-viewer-count')?.textContent.trim();if(text!==undefined&&window.counters.at(-1)!==text)window.counters.push(text);requestAnimationFrame(look);})();</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)">
<div><div><div id="one">${file('Photo.svg', '/file/one.svg')}</div></div></div>
<div id="many">${file('First.svg', '/file/a.svg')}${file('Second.svg', '/file/b.svg')}${file('Third.svg', '/file/c.svg')}</div>
<section id="arabic" lang="ar" dir="rtl"><button id="opener" type="button">opener</button></section>
<div id="place"></div></body></html>`);
  }
  if (/\/lang\/(?:ru|ar)(?:[./]|$)/u.test(path)) {
    if (page.missing) { response.writeHead(404); return response.end(); }
    // Only the gallery's own part is late: the page around it is ready.
    if (page.delay && /gallery\.json/u.test(path)) { held += 1; await new Promise((done) => { setTimeout(done, page.delay); }); }
  }
  if (path.startsWith('/file/')) { response.writeHead(200, {'content-type': 'image/svg+xml', 'cache-control': 'no-store'}); return response.end(picture); }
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
const say = (code, key, vars = {}) => words[code][key].replace(/\{(\w+)\}/gu, (whole, name) => vars[name] ?? whole);

const read = (tab) => tab.evaluate(() => {
  const dialog = document.querySelector('dialog.sf-gallery-viewer[open]');
  if (!dialog) return null;
  const name = (part) => {
    // sf-button-icon hands its data attributes to the button it draws.
    const drawn = dialog.querySelector(`button[data-sf-gallery-viewer-${part}], a[data-sf-gallery-viewer-${part}], [data-sf-gallery-viewer-${part}] button`);
    return drawn?.getAttribute('aria-label') ?? null;
  };
  return {
    label: dialog.getAttribute('aria-label'), count: dialog.querySelector('.sf-gallery-viewer-count')?.textContent.trim(),
    'zoom-in': name('zoom'), download: name('download'), 'open-tab': name('open'), close: name('close'), previous: name('previous'), next: name('next'),
    frame: dialog.querySelector('iframe')?.title ?? null,
  };
});
// The counter is in the language: its word between the numbers (the close
// button says a word of its own while the viewer has none, so it tells nothing).
const settle = (tab, code) => tab.waitForFunction((word) => document.querySelector('dialog.sf-gallery-viewer[open] .sf-gallery-viewer-count')?.textContent.includes(word),
  words[code]['viewer-count-words'].replace(/\{\w+\}/gu, ''), {timeout: 4000}).catch(() => {}).then(() => tab.waitForTimeout(100));

// Every word of the viewer in `code`; `mine` are the names the caller gave.
const spoken = (got, code, expected, mine = {}) => {
  check('the viewer is open', Boolean(got), got);
  if (!got) return;
  for (const [key, vars] of Object.entries({label: {}, 'zoom-in': {}, close: {}, ...expected})) {
    if (key === 'count') continue;
    const word = mine[key] ?? (key === 'frame' ? say(code, 'viewer-document') : say(code, `viewer-${key}`, vars).trim());
    check(`${key} in ${code}`, got[key] === word, {got: got[key], want: word});
  }
  check(`the counter in ${code}`, got.count === expected.count, {got: got.count, want: expected.count});
};
const view3 = `const items=['a','b','c'].map((name)=>({src:'/file/'+name+'.svg',name,download:true,open:true}));`;

const cases = {
  async 'one file from sf-file-preview'(tab, code) {
    await tab.locator('#one .sf-file-preview-name').click();
    await settle(tab, code);
    const got = await read(tab);
    spoken(got, code, {count: `SVG · ${got?.count?.split(' · ')[1]} · ${say(code, 'viewer-count-words', {n: 1, total: 1})}`, 'open-tab': {}});
    return got;
  },
  async 'three files from sf-file-preview'(tab, code) {
    await tab.locator('#many .sf-file-preview-name').nth(1).click();
    await settle(tab, code);
    await tab.keyboard.press('ArrowRight');
    const got = await read(tab);
    check('the counter pages, in words', got?.count?.endsWith(say(code, 'viewer-count-words', {n: 3, total: 3})), got?.count);
    await tab.keyboard.press('Escape');
    await tab.waitForTimeout(100);
    const back = await tab.evaluate(() => ({open: Boolean(document.querySelector('dialog[open]')), focus: document.activeElement?.closest('sf-file-preview')?.getAttribute('file-name')}));
    check('Escape closes and the focus is on the file shown last', !back.open && back.focus === 'Third.svg', back);
    return got;
  },
  async 'SF.Gallery.view, no element'(tab, code) {
    await tab.evaluate(`(async()=>{await SF.Loader.ensure(['sf-gallery']);${view3}SF.Gallery.view(items,{start:2,counter:'words'});})()`);
    await settle(tab, code);
    const got = await read(tab);
    spoken(got, code, {count: say(code, 'viewer-count-words', {n: 2, total: 3}), previous: {}, next: {}, download: {name: 'b'}, 'open-tab': {}});
    return got;
  },
  async 'a document without a name'(tab, code) {
    await tab.evaluate(`(async()=>{await SF.Loader.ensure(['sf-gallery']);SF.Gallery.view([{src:'about:blank',type:'pdf'}],{label:'Mine',counter:'words'});})()`);
    await settle(tab, code);
    const got = await read(tab);
    check('the frame is named', got?.frame === say(code, 'viewer-document'), got?.frame);
    check('the caller\'s own label stays', got?.label === 'Mine', got?.label);
    return got;
  },
  async 'a section with its own language, opener a function'(tab) {
    await tab.evaluate(`(async()=>{await SF.Loader.ensure(['sf-gallery']);${view3}SF.Gallery.view(items,{start:2,counter:'words',opener:()=>document.getElementById('opener')});})()`);
    await settle(tab, 'ar');
    const got = await read(tab);
    spoken(got, 'ar', {count: say('ar', 'viewer-count-words', {n: 2, total: 3}), previous: {}, next: {}, download: {name: 'b'}, 'open-tab': {}});
    return got;
  },
  async 'the language changed while open'(tab) {
    await tab.evaluate(`(async()=>{await SF.Loader.ensure(['sf-gallery']);${view3}SF.Gallery.view(items,{start:2,counter:'words'});})()`);
    await settle(tab, page.lang);
    await tab.locator('button[data-sf-gallery-viewer-zoom]').click();
    const scale = () => tab.evaluate(() => getComputedStyle(document.querySelector('.sf-gallery-viewer-media img')).transform);
    await tab.waitForTimeout(400);
    const before = await scale();
    await tab.evaluate(() => { SF.language.use('ar'); });
    await settle(tab, 'ar');
    const got = await read(tab);
    check('the counter is in Arabic', got?.count === say('ar', 'viewer-count-words', {n: 2, total: 3}), got?.count);
    check('the zoomed picture\'s button too', got?.['zoom-in'] === say('ar', 'viewer-zoom-out'), got?.['zoom-in']);
    const after = await scale();
    check('the zoom stays', before !== 'none' && before === after, {before, after});
    await tab.evaluate(() => { SF.Gallery.close(); SF.language.use('ru'); });
    check('a closed viewer stays closed', await tab.evaluate(() => !document.querySelector('dialog[open]')), '');
    return got;
  },
};

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  const flashes = {};
  const open = async (width, theme, run) => {
    const context = await browser.newContext({viewport: {width, height: 900}});
    const tab = await context.newPage();
    const said = [];
    tab.on('console', (message) => { if (['warning', 'error'].includes(message.type())) said.push(message.text()); });
    tab.on('pageerror', (error) => said.push(error.message));
    held = 0;
    try {
      await tab.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
      await tab.waitForFunction(() => window.SF?.Loader?.ensure && document.querySelectorAll('.sf-file-preview-name').length === 4, null, {timeout: 15000});
      await tab.waitForTimeout(300);
      await run(tab, said);
    } catch (error) {
      failures.push({view, label: 'the case stopped', got: String(error?.message || error).slice(0, 400)});
    } finally {
      await context.close();
    }
  };
  try {
    // Every delay at 1440 light; the other views, whose words are the same,
    // with the files late.
    const views = [[1440, 'light', 0], [1440, 'light', 400], [1440, 'light', 1500], [1440, 'dark', 400], [768, 'light', 400], [768, 'dark', 400], [390, 'light', 400], [390, 'dark', 400]];
    for (const [width, theme, delay] of views) for (const [name, run] of Object.entries(cases)) for (let load = 1; load <= loads; load += 1) {
      view = `${engine} ${width} ${theme} late ${delay}: ${name} #${load}`;
      page = {lang: 'ru', theme, delay, missing: false};
      await open(width, theme, async (tab, said) => {
        const got = await run(tab, 'ru');
        if (delay) check('the gallery\'s words were held', held > 0, held);
        const counters = await tab.evaluate(() => window.counters);
        // English is never shown while the words are inside the wait.
        if (delay < 800) check('no English counter on the way', !counters.some((text) => /\bof\b/u.test(text)), counters);
        check('no loose separator', !counters.some((text) => /·\s*$/u.test(text)), counters);
        check('nothing in the console', said.length === 0, said.slice(0, 3));
        (flashes[`${name}, late ${delay}`] ??= []).push(counters);
        if (shots && load === 1 && name.startsWith('one file') && got) await tab.screenshot({path: join(shots, `one-file-${width}-${theme}-${delay}.png`)});
      });
    }
    for (const [name, lang, missing] of [['an English page', 'en', false], ['no language file', 'ru', true]]) for (let load = 1; load <= loads; load += 1) {
      view = `${engine} ${name} #${load}`;
      page = {lang, theme: 'light', delay: 0, missing};
      await open(1440, 'light', async (tab) => { await cases['one file from sf-file-preview'](tab, 'en'); });
    }
    seen[engine] = flashes;
  } catch (error) {
    failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({engines, loads, checks, failures, seen}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 30)}, null, 1));
  process.exit(1);
}
console.log(`GALLERY_VIEWER_LANGUAGE_OK ${checks} checks, ${engines.join(', ')}, ${loads} loads`);
