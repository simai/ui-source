#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// The first frame of sf-header-site before any script runs: its printed markup
// (src/smart/header-site/static) with the built sheets it names, scripts off.
// A narrow page is not wider than its screen, whatever the bar holds, and the
// printed row holds no state that only a measure gives.
//
// Each printed example at 390 and 320, ltr and rtl, as it is and with tools
// wider than the screen in its row. A control without the sheet's clip shows
// that those tools do widen the page, so the check cannot pass on nothing.
import {createServer} from 'node:http';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const folder = join(dirname(fileURLToPath(import.meta.url)), '../../src/smart/header-site/static');
const {sheets} = JSON.parse(readFileSync(join(folder, 'sheets.json'), 'utf8'));
const examples = readdirSync(join(folder, 'default')).filter((name) => name.endsWith('.html')).map((name) => name.slice(0, -5));
const roots = {core: 'core/core', component: 'component/component', smart: 'smart/smart', utility: 'utility/utility'};
const fileOf = (path) => { const [kind, ...rest] = path.split('/'); return join(out, roots[kind] ?? kind, ...rest); };
const TOOLS = '<div class="sf-site-header-tools"><span style="white-space:nowrap">Константинопольская Александра Викторовна, читательский зал</span><span style="display:block;flex:none;inline-size:200px;block-size:36px"></span></div>';
const ROW = /(<div class="sf-site-header-row [^>]*>)/u;

function page(name, dir, tools, clip) {
  const printed = readFileSync(join(folder, 'default', `${name}.html`), 'utf8');
  if (!ROW.test(printed)) throw new Error(`${name}: no printed row`);
  const markup = tools ? printed.replace(ROW, `$1${TOOLS}`) : printed;
  return `<!doctype html><html lang="ru" dir="${dir}" class="theme-light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${sheets.map((sheet) => `<link rel="stylesheet" href="/distr/${sheet}">`).join('\n')}
<style>body{margin:0}${clip ? '' : '.sf-site-header .sf-site-header-row{overflow-x:visible !important}'}</style></head><body>${markup}<main><p>Страница</p></main></body></html>`;
}

const missing = [];
const types = {'.css': 'text/css', '.woff2': 'font/woff2'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/page') {
    const get = (key) => url.searchParams.get(key);
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    response.end(page(get('name'), get('dir'), get('tools') === '1', get('clip') === '1'));
    return;
  }
  const file = fileOf(decodeURIComponent(url.pathname.replace(/^\/distr\//u, '')));
  if (!url.pathname.startsWith('/distr/') || !existsSync(file) || !statSync(file).isFile()) {
    if (url.pathname.endsWith('.css')) missing.push(url.pathname);
    response.writeHead(404); response.end(); return;
  }
  response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream'});
  response.end(readFileSync(file));
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const origin = `http://127.0.0.1:${server.address().port}`;

const failures = [];
let checks = 0;
const browser = await chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']});
try {
  const context = await browser.newContext({javaScriptEnabled: false});
  const tab = await context.newPage();
  for (const name of examples) for (const dir of ['ltr', 'rtl']) for (const width of [390, 320]) for (const [tools, clip] of [[0, 1], [1, 1], [1, 0]]) {
    await tab.setViewportSize({width, height: 700});
    await tab.goto(`${origin}/page?name=${name}&dir=${dir}&tools=${tools}&clip=${clip}`, {waitUntil: 'load'});
    const got = await tab.evaluate(() => {
      const root = document.documentElement;
      const row = document.querySelector('.sf-site-header-row');
      return {wide: root.scrollWidth - root.clientWidth, height: row.getBoundingClientRect().height, classes: row.className, collapsed: getComputedStyle(row).getPropertyValue('--sf-site-header--collapsed').trim(), upgraded: Boolean(window.SF)};
    });
    const at = `${name} ${dir} ${width}${tools ? ' with wide tools' : ''}${clip ? '' : ' control'}`;
    checks += 1;
    if (got.upgraded) failures.push(`${at}: a script ran`);
    if (!(got.height > 0)) failures.push(`${at}: the row is not drawn`);
    if (/sf-site-header-row--/u.test(got.classes)) failures.push(`${at}: the printed row says ${got.classes}`);
    if (clip && got.wide !== 0) failures.push(`${at}: the page is ${got.wide} px wider than the screen`);
    if (!clip && !(got.wide > 0)) failures.push(`${at}: without the clip the page is not wider, the check proves nothing`);
  }
} finally {
  await browser.close();
  server.close();
}
for (const path of new Set(missing)) failures.push(`the sheet ${path} is not in the build`);
console.log(failures.map((words) => `FAIL ${words}`).join('\n') || `${checks} checks: the printed first frame is no wider than its screen`);
process.exit(failures.length ? 1 : 0);
