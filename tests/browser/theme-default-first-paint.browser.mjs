#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/build/output [/absolute/path/to/report.json]
//
// SF_BOOT_CONFIG.themeDefault at the first paint, on the built bytes (Larena
// letter msg-a4c03fd2, GB27). The device is light; every page links core.css
// and has no theme class in its markup. Each page is loaded three times in a
// fresh context, and the root's class and colour scheme are read in the first
// animation frame (before the first paint) and when the Loader is ready:
//   a. themeDefault 'dark', no cookie, core.js in <head>: theme-dark from
//      frame one, never theme-light;
//   b. the same with a deferred core.js and the head script of
//      docs/developer/theme-first-paint.md: theme-dark from frame one;
//   c. a cookie sf-theme=light wins over themeDefault 'dark' from frame one;
//   d. an invalid themeDefault ('auto') is the device's: theme-light;
//   e. the visitor's SF.Loader.setTheme('system') on a 'dark' site turns the
//      page light at once, and the next load is light from frame one.
// Script responses are held SCRIPT_DELAY ms so a late class would show.
import {createServer} from 'node:http';
import {readFile, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const reportPath = process.argv[3] ? resolve(process.argv[3]) : null;
const SCRIPT_DELAY = Number(process.env.SCRIPT_DELAY || 300);
const LOADS = 3;

const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
for (const path of [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')]) {
  if (!existsSync(path)) throw new Error(`asset not found: ${path}`);
}

const HEAD_SCRIPT = `<script>
  (function () {
    var m = document.cookie.match(/(?:^|; )sf-theme=(light|dark|system)(?:;|$)/);
    var d = (window.SF_BOOT_CONFIG || {}).themeDefault;
    var t = m ? m[1] : d;
    if (t === 'light' || t === 'dark') document.documentElement.classList.add('theme-' + t);
  })();
</script>`;
const page = ({themeDefault, defer = false, headScript = false}) => `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>theme default</title>
<link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.SF_BOOT_CONFIG=${JSON.stringify({
  cacheVersion: 'theme-default-probe', pluginListVersion: 'theme-default-probe',
  preloader: {enabled: false}, icons: {enabled: false},
  ...(themeDefault === undefined ? {} : {themeDefault}),
})};</script>
${headScript ? HEAD_SCRIPT : ''}
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"${defer ? ' defer' : ''}></script>
</head><body><main style="padding:16px"><h1>Тема сайта</h1><p>Текст страницы.</p></main></body></html>`;

const pages = {
  '/dark.html': page({themeDefault: 'dark'}),
  '/dark-deferred.html': page({themeDefault: 'dark', defer: true, headScript: true}),
  '/invalid.html': page({themeDefault: 'auto'}),
};

const types = new Map([['.js', 'text/javascript'], ['.css', 'text/css'], ['.json', 'application/json'], ['.woff2', 'font/woff2'], ['.svg', 'image/svg+xml']]);
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  try {
    if (pages[url.pathname]) {
      response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
      response.end(pages[url.pathname]);
      return;
    }
    const mount = mounts.find(([prefix]) => url.pathname.startsWith(prefix));
    if (!mount) throw new Error('not served');
    const file = resolve(mount[1], decodeURIComponent(url.pathname.slice(mount[0].length)));
    if (!file.startsWith(mount[1] + sep)) throw new Error('path escape');
    const bytes = await readFile(file);
    if (file.endsWith('.js') && SCRIPT_DELAY) await new Promise((settle) => setTimeout(settle, SCRIPT_DELAY));
    response.writeHead(200, {'Content-Type': `${types.get(file.slice(file.lastIndexOf('.'))) ?? 'application/octet-stream'}; charset=utf-8`, 'Content-Length': bytes.length});
    response.end(bytes);
  } catch {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

// Installed before the document parses: the root's class and scheme in each
// animation frame (a frame's rAF runs before that frame paints).
const WATCH = `(() => {
  window.__frames = [];
  window.__events = [];
  window.addEventListener('sf-loader-ready', () => { window.__ready = true; }, {once: true});
  window.addEventListener('sf-theme-change', (e) => window.__events.push(e.detail));
  const tick = () => {
    const root = document.documentElement;
    window.__frames.push({
      t: Math.round(performance.now()),
      cls: root.className,
      scheme: getComputedStyle(root).colorScheme,
      body: document.body ? getComputedStyle(document.body).backgroundColor : null,
    });
    if (window.__frames.length < 120) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();`;

const failures = [];
const report = {scriptDelayMs: SCRIPT_DELAY, loads: LOADS, cases: {}};
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };
const themeOf = (cls) => (/\btheme-dark\b/u.test(cls) ? 'dark' : /\btheme-light\b/u.test(cls) ? 'light' : 'none');

const browser = await chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']});
async function load(path, {cookie} = {}) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}, colorScheme: 'light', reducedMotion: 'reduce'});
  if (cookie) await context.addCookies([{name: 'sf-theme', value: cookie, url: origin}]);
  await context.addInitScript(WATCH);
  const tab = await context.newPage();
  const console = [];
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type())) console.push(`${message.type()}: ${message.text()}`); });
  tab.on('pageerror', (error) => console.push(`pageerror: ${error.message}`));
  await tab.goto(`${origin}${path}`);
  await tab.waitForFunction(() => window.__ready === true, null, {timeout: 20000});
  await tab.waitForTimeout(300);
  const state = await tab.evaluate(() => ({frames: window.__frames, events: window.__events, cls: document.documentElement.className, preference: window.SF?.Loader?.themePreference, theme: window.SF?.Loader?.theme}));
  return {context, tab, console, ...state};
}

function expectTheme(name, run, expected) {
  const first = run.frames[0];
  const seen = [...new Set(run.frames.map((frame) => themeOf(frame.cls)))];
  check(`${name}: frame one is ${expected}`, first && themeOf(first.cls) === expected, {first});
  check(`${name}: every frame is ${expected}`, seen.length === 1 && seen[0] === expected, {seen});
  check(`${name}: ready is ${expected}`, themeOf(run.cls) === expected && run.theme === expected, {cls: run.cls, theme: run.theme});
  check(`${name}: console clean`, run.console.length === 0, {console: run.console});
  return {first, frames: run.frames.length, seen, ready: run.cls, preference: run.preference, events: run.events, console: run.console};
}

try {
  for (let i = 1; i <= LOADS; i++) {
    const record = (key, value) => { (report.cases[key] ||= []).push(value); };

    let run = await load('/dark.html');
    record('a-dark-default-no-cookie', expectTheme(`a load ${i}`, run, 'dark'));
    check(`a load ${i}: preference is the site default`, run.preference === 'dark', {preference: run.preference});
    await run.context.close();

    run = await load('/dark-deferred.html');
    record('b-dark-default-deferred-head-script', expectTheme(`b load ${i}`, run, 'dark'));
    await run.context.close();

    run = await load('/dark.html', {cookie: 'light'});
    record('c-cookie-light-over-dark-default', expectTheme(`c load ${i}`, run, 'light'));
    check(`c load ${i}: preference is the cookie`, run.preference === 'light', {preference: run.preference});
    await run.context.close();

    run = await load('/invalid.html');
    record('d-invalid-default-is-device', expectTheme(`d load ${i}`, run, 'light'));
    check(`d load ${i}: preference is system`, run.preference === 'system', {preference: run.preference});
    await run.context.close();

    // e: the visitor chooses the device's theme on a dark-default site.
    run = await load('/dark.html');
    const after = await run.tab.evaluate(() => {
      window.SF.Loader.setTheme('system');
      return {cls: document.documentElement.className, preference: window.SF.Loader.themePreference, cookie: document.cookie, last: window.__events.at(-1)};
    });
    check(`e load ${i}: setTheme('system') is light at once`, themeOf(after.cls) === 'light' && after.preference === 'system', after);
    check(`e load ${i}: sf-theme-change says system`, after.last?.preference === 'system' && after.last?.theme === 'light', after);
    check(`e load ${i}: kept as sf-theme=system`, /(?:^|; )sf-theme=system(?:;|$)/u.test(after.cookie), after);
    await run.tab.reload();
    await run.tab.waitForFunction(() => window.__ready === true, null, {timeout: 20000});
    await run.tab.waitForTimeout(300);
    const next = await run.tab.evaluate(() => ({frames: window.__frames, cls: document.documentElement.className, preference: window.SF.Loader.themePreference, theme: window.SF.Loader.theme, events: window.__events}));
    record('e-setTheme-system-then-reload', {after, next: expectTheme(`e load ${i} reload`, {...next, console: run.console}, 'light')});
    check(`e load ${i} reload: preference system`, next.preference === 'system', {preference: next.preference});
    await run.context.close();
  }
} finally {
  await browser.close();
  server.close();
}

report.failures = failures;
report.passed = failures.length === 0;
const text = JSON.stringify(report, null, 2);
if (reportPath) await writeFile(reportPath, `${text}\n`);
console.log(JSON.stringify({passed: report.passed, failures}, null, 2));
process.exit(failures.length ? 1 : 0);
