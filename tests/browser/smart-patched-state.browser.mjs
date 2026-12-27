#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// (PS_ENGINES=chromium,firefox,webkit picks the engines; PS_LOADS the loads.)
//
// sf-button-icon 1.15.1, sf-avatar 1.8.9, sf-list-item 1.7.3,
// sf-progress-scale 1.5.3, sf-slider 1.5.1, sf-slider-range 1.8.2: a value
// that leaves alone and comes back together with a setting that draws the whole
// template is drawn. sf-button-icon 1.15.0 drew a disabled host with a button
// that took the press. A real press is made at the button's middle before and
// after; every other case is compared with a new element of the same settings.
// The focus stays on a button whose name and glyph change. An aria-label
// changed alone is drawn, a title taken off the host leaves the button
// (tooltip off), and a value, class or style set 0 to 7 microtasks into a
// drawing of a slider is not lost to it; the value caught up sends the page no
// change, under the new name or the old. The unit half is
// tests/smart-patched-state.contract.test.mjs. Built bytes, 1440 and 390, light
// and dark, three loads each; the console stays clean.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

// id: tag, settings, what goes away and comes back, what comes with it, and
// what is read inside the host.
const CASES = {
  name: ['sf-button-icon', {icon: 'add', 'aria-label': 'Add'}, ['aria-label', 'Add', 'Take'], {scheme: 'on-surface'}, 'button', ['aria-label']],
  glyph: ['sf-button-icon', {icon: 'add', 'aria-label': 'Add'}, ['icon', 'add', 'close'], {scheme: 'on-surface'}, 'button > sf-icon', ['icon', 'text']],
  soft: ['sf-button-icon', {icon: 'add', 'aria-label': 'Add', 'focusable-disabled': ''}, ['disabled', '', null], {scheme: 'on-surface'}, 'button', ['disabled', 'aria-disabled']],
  title: ['sf-button-icon', {icon: 'add', 'aria-label': 'Add', tooltip: 'off'}, ['title', 'Why', null], {scheme: 'on-surface'}, 'button', ['title']],
  avatarname: ['sf-avatar', {text: 'AB'}, ['aria-label', 'Anna', 'Boris'], {size: '2'}, '.sf-avatar', ['aria-label']],
  rowname: ['sf-list-item', {text: 'Row', interactive: ''}, ['aria-label', 'One', 'Two'], {'root-class': 'own'}, '.sf-list-item', ['aria-label']],
  scalename: ['sf-progress-scale', {value: '40'}, ['aria-label', 'One', 'Two'], {size: '2'}, '.sf-progress-scale', ['aria-label']],
  avatar: ['sf-avatar', {text: 'AB', 'aria-label': 'Anna', 'aria-haspopup': 'menu'}, ['disabled', '', null], {size: '2'}, 'button', ['disabled']],
  text: ['sf-list-item', {text: 'Row'}, ['text', 'Row', 'Line'], {'root-class': 'own'}, '.sf-list-item', ['text', 'class']],
  mark: ['sf-list-item', {text: 'Row', kind: 'checkbox'}, ['checked', '', null], {'root-class': 'own'}, 'input', ['checked']],
  rowoff: ['sf-list-item', {text: 'Row', kind: 'checkbox'}, ['disabled', '', null], {'root-class': 'own'}, 'input', ['disabled']],
  scale: ['sf-progress-scale', {value: '40', 'show-text': ''}, ['value', '40', '60'], {size: '2'}, '.sf-progress-scale', ['aria-valuenow', 'class', 'text']],
  status: ['sf-progress-scale', {value: '40'}, ['status', 'error', null], {size: '2'}, '.sf-progress-scale', ['class']],
  slider: ['sf-slider', {}, ['root-style', 'opacity: 0.5', 'opacity: 1'], {arrows: 'false'}, '.sf-slider', ['style']],
  range: ['sf-slider-range', {value: '40'}, ['root-style', 'opacity: 0.5', 'opacity: 1'], {size: '2'}, '.sf-range-slider-group', ['style']],
};
const markup = (id, tag, settings) => `<${tag} id="${id}" ${Object.entries(settings).map(([name, value]) => `${name}="${value}"`).join(' ')}></${tag}>`;
const page = (theme) => `<!doctype html><html lang="en" class="theme-${theme}"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head><body style="margin:40px" class="bg-surface">
<p>${markup('press', 'sf-button-icon', {icon: 'add', 'aria-label': 'Add', disabled: ''})}</p>
${Object.entries(CASES).map(([id, [tag, settings, [name, first], along]]) => {
    const start = {...settings, [name]: first};
    return `<div>${markup(id, tag, start)}${markup(`${id}-fresh`, tag, {...start, ...along})}</div>`;
  }).join('\n')}
<div>${markup('race-range', 'sf-slider-range', {value: '40'})}${markup('race-slider', 'sf-slider', {'root-style': 'opacity: 0.5'})}</div>
<script>window.__presses=0;document.getElementById('press').addEventListener('click',()=>window.__presses++);</script>
</body></html>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (path === '/page') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'));
  }
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  const type = types[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));

const engines = (process.env.PS_ENGINES || 'chromium,firefox,webkit').split(',');
const loads = Number(process.env.PS_LOADS || 3);
const failures = [];
let views = 0;
let checks = 0;
const write = (pw, id, settings) => pw.evaluate(([host, all]) => {
  const element = document.getElementById(host);
  for (const [name, value] of Object.entries(all)) {
    if (value === null) element.removeAttribute(name); else element.setAttribute(name, value);
  }
}, [id, settings]);
const read = (pw, id, selector, what) => pw.evaluate(([host, inside, names]) => {
  const node = document.getElementById(host).querySelector(inside);
  if (!node) return null;
  return Object.fromEntries(names.map((name) => [name, name === 'text' ? node.textContent.trim()
    : name === 'class' ? [...node.classList].sort().join(' ')
      : name === 'disabled' || name === 'checked' ? node[name] : node.getAttribute(name)]));
}, [id, selector, what]);
// Two changes of one element, the second a number of microtasks after the first.
const race = (pw, id, first, turns, second) => pw.evaluate(async ([host, before, wait, after]) => {
  const element = document.getElementById(host);
  const put = (all) => { for (const [name, value] of Object.entries(all)) { if (value === null) element.removeAttribute(name); else element.setAttribute(name, value); } };
  put(before);
  for (let turn = 0; turn < wait; turn += 1) await null;
  put(after);
}, [id, first, turns, second]);
async function press(pw) {
  const box = await pw.locator('#press .sf-icon-button').boundingBox();
  await pw.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await pw.waitForTimeout(50);
  return pw.evaluate(() => window.__presses);
}

for (const name of engines) {
  const browser = await playwright[name].launch(name === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
  try {
    for (const width of [1440, 390]) {
      for (const theme of ['light', 'dark']) {
        for (let load = 1; load <= loads; load += 1) {
          const at = `${name} ${width} ${theme} load ${load}`;
          const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme});
          const pw = await context.newPage();
          const errors = [];
          pw.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
          pw.on('pageerror', (e) => errors.push(String(e)));
          const check = (ok, what, got) => { checks += 1; if (!ok) failures.push({at, what, got}); };
          await pw.goto(`http://127.0.0.1:${server.address().port}/page?theme=${theme}`);
          await pw.waitForFunction((all) => all.every(([id, inside]) => document.getElementById(id)?.querySelector(inside) && document.getElementById(`${id}-fresh`)?.querySelector(inside)), Object.entries(CASES).map(([id, one]) => [id, one[4]]));
          await pw.waitForFunction(() => document.querySelector('#press .sf-icon-button') && document.querySelector('#race-range [role="slider"]') && document.querySelector('#race-slider .sf-slider'));
          await pw.waitForTimeout(400);

          check(await press(pw) === 0, 'disabled at first: no press', null);
          await write(pw, 'press', {disabled: null});
          await pw.waitForTimeout(100);
          check(await press(pw) === 1, 'on: the press is heard', null);
          await write(pw, 'press', {disabled: '', scheme: 'on-surface'});
          await pw.waitForTimeout(100);
          const presses = await press(pw);
          check(presses === 1, 'disabled again together with scheme: no press', presses);

          for (const [id, [, , [attribute, first, second], along, inside, what]] of Object.entries(CASES)) {
            const start = await read(pw, id, inside, what);
            await write(pw, id, {[attribute]: second});
            await pw.waitForTimeout(100);
            const between = await read(pw, id, inside, what);
            check(JSON.stringify(between) !== JSON.stringify(start), `${id}: the change alone is drawn`, {start, between});
            await write(pw, id, {[attribute]: first, ...along});
            await pw.waitForTimeout(150);
            const [got, fresh] = [await read(pw, id, inside, what), await read(pw, `${id}-fresh`, inside, what)];
            check(got && JSON.stringify(got) === JSON.stringify(fresh), `${id}: back together with ${Object.keys(along)}, drawn as a new one`, {got, fresh});
          }

          await pw.evaluate(() => {
            window.__heard = [];
            for (const type of ['change', 'sf-range-slider-change', 'onSliderChange', 'sf-range-slider-set']) document.getElementById('race-range').addEventListener(type, () => window.__heard.push(type));
          });
          for (let turns = 0; turns < 8; turns += 1) {
            await write(pw, 'race-range', {disabled: null, value: '40'});
            await write(pw, 'race-slider', {arrows: null, 'root-style': 'opacity: 0.5'});
            await pw.waitForTimeout(100);
            await pw.evaluate(() => { window.__heard.length = 0; });
            await race(pw, 'race-range', {disabled: ''}, turns, {value: '60'});
            await race(pw, 'race-slider', {arrows: 'false', 'root-style': 'opacity: 0.6'}, turns, {'root-style': 'opacity: 0.7'});
            await pw.waitForTimeout(150);
            const handle = await read(pw, 'race-range', '[role="slider"]', ['aria-valuenow']);
            check(handle?.['aria-valuenow'] === '60', `range: a value set ${turns} microtasks after disabled is on the handle`, handle);
            const heard = await pw.evaluate(() => [...window.__heard]);
            check(!heard.some((type) => type !== 'sf-range-slider-set'), `range: that value (${turns}) sends no change`, heard);
            // From one microtask on the value is written into the engine, which
            // says so: the silence above is not a dead listener.
            if (turns) check(heard.includes('sf-range-slider-set'), `range: that value (${turns}) is written into the engine`, heard);
            const late = await read(pw, 'race-slider', '.sf-slider', ['style']);
            check(/^opacity: 0\.7;?$/u.test(late?.style ?? ''), `slider: a style set ${turns} microtasks into a drawing is drawn`, late);
            // Back to the value that drawing brought, with another drawing.
            await write(pw, 'race-slider', {arrows: null, 'root-style': 'opacity: 0.6'});
            await pw.waitForTimeout(100);
            const back = await read(pw, 'race-slider', '.sf-slider', ['style']);
            check(/^opacity: 0\.6;?$/u.test(back?.style ?? ''), `slider: the style of that drawing (${turns}) comes back`, back);
          }

          await pw.locator('#name .sf-icon-button').focus();
          await write(pw, 'name', {'aria-label': 'Other', icon: 'close'});
          await pw.waitForTimeout(100);
          check(await pw.evaluate(() => document.activeElement === document.querySelector('#name .sf-icon-button')), 'the focus stays on the button', null);
          check(!errors.length, 'console clean', errors);
          views += 1;
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
server.close();
if (failures.length || !checks) {
  console.error(JSON.stringify({failures: failures.slice(0, 40), count: failures.length}, null, 1));
  console.log(`smart-patched-state: RED, ${failures.length} failure(s) of ${checks} check(s) over ${views} view(s)`);
  process.exit(1);
}
console.log(`smart-patched-state: ok, ${checks} checks over ${views} views (${engines.join('/')} x 1440/390 x light/dark x ${loads} loads)`);
