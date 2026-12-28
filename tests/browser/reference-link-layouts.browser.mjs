#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json]
//
// How many times the browser lays a page of references out while each asks
// whether its name is cut (Larena 1.7.145: 20 rows, 78 layouts, 0.87 s on the
// list). A table of 20 and of 200 rows, two references a row, long and short
// names, ltr and rtl; on the page when it opens, and drawn into a page whose
// code is there. Chromium counts its own layouts (Performance.getMetrics):
//   - 200 rows take no more of them than 20 do, give or take a few frames;
//   - narrowed, so that the short names are cut too, the same.
// Counted and said, not held: 20 and 200 long names that wrap. The ruler of
// core/js/word-break.js is written and read word by word for each of them, so
// Chromium's count may follow the rows there (desk note N2 on GB42); it was so
// before the one pass. The line WRAPPED_LAYOUTS gives both counts and what one
// row more costs.
// In every browser:
//   - from the first frame that shows it, a reference never moves;
//   - each cut name, and no other, has its whole words in a tooltip, shown under the
//     pointer and on the keyboard's focus;
//   - drawn and given the focus by the page in one task, before the frame that
//     reads its name, a reference shows the whole of it too (desk note N1);
//   - overflow="wrap" wraps, has no tooltip, and its long word its hyphen;
//   - no error reaches the page («ResizeObserver loop», GB41).
// Red on a build without core/js/measure-pass.js: by the counts, and by them
// alone. The record holds the counts and the time of both, to be compared.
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

// 180 rows more may take a few frames more to draw; one layout a row is 180.
const SPARE = 20;
const LONG = 'Согласование закупочной документации с региональным представительством';
const SHORT = 'Договор поставки';
const rowsOf = (count) => Array.from({length: count}, (_, at) => `<tr><td><sf-reference-link line="1" href="#long-${at}" label="${LONG} ${at}"></sf-reference-link></td><td><sf-reference-link line="1" href="#short-${at}" label="${SHORT}"></sf-reference-link></td></tr>`).join('');
const wrapsOf = (count) => Array.from({length: count}, (_, at) => `<tr><td><sf-reference-link overflow="wrap" href="#wrap-${at}" label="${LONG} ${at}"></sf-reference-link></td><td></td></tr>`).join('');
const WRAP = '<sf-reference-link overflow="wrap" href="#wrap" label="Высокопревосходительствующему"></sf-reference-link>';
const page = (dir, count) => `<!doctype html><html lang="ru" dir="${dir}"><head><meta charset="utf-8"><link rel="icon" href="data:,">
<style>body{margin:0;padding:16px}table{inline-size:560px;table-layout:fixed}td{padding:8px;overflow:hidden}#wrap{inline-size:120px}</style>
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.told=[];addEventListener('error',(event)=>told.push(event.message));</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body><div id="wrap">${WRAP}</div><table><tbody id="rows">${rowsOf(count)}</tbody></table></body></html>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(page(url.searchParams.get('dir') || 'ltr', Number(url.searchParams.get('rows'))));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

// In the page: do one thing, then so many frames; with watch, the boxes of the
// first ten references in each frame once all of them are drawn.
const acted = async ({act, value, frames, watch}) => {
  const rows = document.getElementById('rows');
  if (act === 'draw') rows.innerHTML = value;
  if (act === 'width') rows.closest('table').style.inlineSize = `${value}px`;
  const drawn = () => new Promise((done) => { requestAnimationFrame(() => { const channel = new MessageChannel(); channel.port1.onmessage = done; channel.port2.postMessage(0); }); });
  const seen = [];
  for (let at = 0; at < frames; at += 1) {
    await drawn();
    if (!watch) continue;
    const links = [...rows.querySelectorAll('.sf-reference-link')].slice(0, 10);
    if (links.length === 10) seen.push(links.map((one) => { const box = one.getBoundingClientRect(); return [box.x, box.y, box.width, box.height].map((side) => Math.round(side * 64) / 64).join(' '); }).join('|'));
  }
  return seen;
};
const names = () => [...document.querySelectorAll('#rows sf-reference-link')].map((host) => {
  const link = host.querySelector('a.sf-reference-link__link');
  const id = link?.getAttribute('data-tooltip');
  return {
    drawn: Boolean(link),
    cut: Boolean(link) && (link.scrollWidth > link.clientWidth + 1 || link.scrollHeight > link.clientHeight + 1),
    said: id ? document.getElementById(id)?.querySelector('.sf-tooltip-text')?.textContent ?? 'no surface' : null,
    label: host.getAttribute('label'), id,
  };
});

const failures = [];
const counts = [];
let checks = 0;
let view = '';
const check = (label, ok, got) => { checks += 1; if (!ok) failures.push({view, label, got}); };

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true});
  try {
    for (const dir of ['ltr', 'rtl']) for (let load = 1; load <= loads; load += 1) {
      const taken = {};
      for (const rows of [20, 200]) {
        view = `${engine} ${dir} ${rows} rows #${load}`;
        const tab = await browser.newPage({viewport: {width: 1350, height: 940}});
        tab.setDefaultTimeout(30000);
        const client = engine === 'chromium' ? await tab.context().newCDPSession(tab) : null;
        await client?.send('Performance.enable');
        const read = async () => (client ? Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(({name, value}) => [name, value])) : {});
        const counted = async (what, work) => {
          const before = await read();
          const answer = await work();
          const after = await read();
          if (client) taken[`${what} ${rows}`] = {layouts: after.LayoutCount - before.LayoutCount, styles: after.RecalcStyleCount - before.RecalcStyleCount, ms: Math.round((after.LayoutDuration + after.RecalcStyleDuration - before.LayoutDuration - before.RecalcStyleDuration) * 1000)};
          return answer;
        };
        const settled = async () => {
          await tab.waitForFunction((count) => document.querySelectorAll('#rows a.sf-reference-link__link').length === count, rows * 2);
          await tab.evaluate(acted, {act: 'wait', frames: 12});
        };
        const said = async (what) => {
          const all = await tab.evaluate(names);
          check(`${what}: all are drawn`, all.length === rows * 2 && all.every((one) => one.drawn), all.length);
          check(`${what}: a cut name has its words, one that fits none`, all.every((one) => one.said === (one.cut ? one.label : null)), all.filter((one) => one.said !== (one.cut ? one.label : null)).slice(0, 3));
          const ids = all.map((one) => one.id).filter(Boolean);
          check(`${what}: every tooltip has an id of its own`, new Set(ids).size === ids.length, ids.length);
          return all;
        };
        await counted('opened', async () => {
          await tab.goto(`http://127.0.0.1:${server.address().port}/?dir=${dir}&rows=${rows}`);
          await settled();
          await tab.evaluate(() => document.fonts.ready.then(() => new Promise((done) => { setTimeout(done, 500); })));
        });
        const opened = await said('opened');
        check('opened: the long names are cut and the short are not', opened.every((one) => one.cut === (one.label !== SHORT)), opened.filter((one) => one.cut === (one.label === SHORT)).slice(0, 3));

        await tab.evaluate(acted, {act: 'draw', value: '', frames: 4});
        await counted('drawn', async () => {
          await tab.evaluate(acted, {act: 'draw', value: rowsOf(rows), frames: 20});
          await settled();
        });
        await said('drawn');
        await counted('narrowed', () => tab.evaluate(acted, {act: 'width', value: 170, frames: 12}));
        const narrow = await said('narrowed');
        check('narrowed: the short names are cut too', narrow.every((one) => one.cut), narrow.filter((one) => !one.cut).length);
        await tab.evaluate(acted, {act: 'width', value: 560, frames: 12});
        await said('widened again');

        // Long names that wrap: every one is measured by the ruler.
        await tab.evaluate(acted, {act: 'draw', value: '', frames: 4});
        await counted('wrapped', async () => {
          await tab.evaluate(acted, {act: 'draw', value: wrapsOf(rows), frames: 20});
          await tab.waitForFunction((count) => document.querySelectorAll('#rows a.sf-reference-link__link').length === count, rows);
          await tab.evaluate(acted, {act: 'wait', frames: 12});
        });
        const wrapped = await tab.evaluate(() => [...document.querySelectorAll('#rows .sf-reference-link')].map((root) => {
          const link = root.querySelector('a.sf-reference-link__link');
          return {wraps: /--wrap\b/u.test(root.className), lines: Math.round(link.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(link).lineHeight)), tip: Boolean(root.parentElement.querySelector('[data-tooltip], .sf-tooltip'))};
        }));
        check('wrapped: every long name stands on two lines or more, with no tooltip', wrapped.length === rows && wrapped.every((one) => one.wraps && one.lines >= 2 && !one.tip), wrapped.filter((one) => !one.wraps || !(one.lines >= 2) || one.tip).slice(0, 3));

        // Not counted: reading the boxes each frame lays the page out itself.
        await tab.evaluate(acted, {act: 'draw', value: '', frames: 4});
        const boxes = await tab.evaluate(acted, {act: 'draw', value: rowsOf(rows), frames: 20, watch: true});
        check('no reference moves from the first frame that shows it', boxes.length > 5 && new Set(boxes).size === 1, [...new Set(boxes)].slice(0, 2));
        await settled();

        const shown = () => tab.evaluate(() => { const link = document.querySelector('#rows a.sf-reference-link__link'); const box = document.getElementById(link.getAttribute('data-tooltip'))?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); });
        const appears = async (how) => {
          let ok = false;
          for (let at = 0; at < 30 && !ok; at += 1) { await tab.waitForTimeout(100); ok = await shown(); }
          check(`the whole name is shown ${how}`, ok, ok);
        };
        await tab.mouse.move(5, 5);
        await tab.locator('#rows a.sf-reference-link__link').first().hover();
        await appears('under the pointer');
        await tab.mouse.move(1300, 900);
        await tab.waitForTimeout(600);
        check('it goes with the pointer', !(await shown()), true);
        await tab.locator('#wrap a').focus();
        await tab.keyboard.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
        const at = await tab.evaluate(() => document.activeElement?.getAttribute('href'));
        check('Tab comes to the first reference', at === '#long-0', at);
        await appears('on the focus');

        // The focus shows (it came by the keyboard just now), so the one the
        // page gives next does too.
        const early = await tab.evaluate(async () => {
          const one = document.createElement('sf-reference-link');
          one.setAttribute('line', '1');
          one.setAttribute('href', '#new');
          one.setAttribute('label', document.querySelector('#rows sf-reference-link').getAttribute('label'));
          const cell = document.querySelector('#rows td');
          cell.replaceChildren(one);
          one.focus();
          for (let at = 0; at < 60 && !one.querySelector('.sf-tooltip'); at += 1) await new Promise((done) => { requestAnimationFrame(done); });
          return {focused: document.activeElement?.getAttribute('href'), linked: Boolean(one.querySelector('a[data-tooltip]'))};
        });
        check('a new reference has the focus the page gave it', early.focused === '#new' && early.linked, early);
        await appears('when the page draws it and focuses it in one task');

        const wrap = await tab.evaluate(() => { const root = document.querySelector('#wrap .sf-reference-link'); return {name: root.className, tip: Boolean(root.parentElement.querySelector('[data-tooltip], .sf-tooltip'))}; });
        check('the wrapping one has its hyphen and no tooltip', /--wrap\b/u.test(wrap.name) && /--hyphens\b/u.test(wrap.name) && !wrap.tip, wrap);
        const told = await tab.evaluate(() => window.told);
        check('no error reaches the page', told.length === 0, told.slice(0, 3));
        await tab.close();
      }
      if (engine !== 'chromium') continue;
      view = `${engine} ${dir} #${load}`;
      counts.push({view, ...taken});
      {
        const [few, many] = [taken['wrapped 20'], taken['wrapped 200']];
        console.log(`WRAPPED_LAYOUTS ${view}: 20 rows ${few.layouts} (${few.ms} ms), 200 rows ${many.layouts} (${many.ms} ms), one row more ${((many.layouts - few.layouts) / 180).toFixed(2)}`);
      }
      for (const what of ['opened', 'drawn', 'narrowed']) {
        const [few, many] = [taken[`${what} 20`], taken[`${what} 200`]];
        check(`${what}: the layouts do not follow the rows`, many.layouts <= few.layouts + SPARE, {20: few, 200: many});
      }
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
if (!checks) failures.push({view: 'all', label: 'something was checked', got: 0});
if (record) writeFileSync(record, `${JSON.stringify({loads, checks, by_check: byCheck, counts, failures}, null, 1)}\n`);
for (const one of counts) console.log(JSON.stringify(one));
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, by_check: byCheck, failures: failures.slice(0, 30)}, null, 1));
  process.exit(1);
}
console.log(`REFERENCE_LINK_LAYOUTS_OK ${checks} checks, ${loads} loads`);
