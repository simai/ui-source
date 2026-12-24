#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads 3] [--record file.json] [--shots dir]
//
// Parts a script makes, on a Russian page that has none of them (2026-12-24,
// after sf-gallery 1.6.1): the part asks for its words first, so they come
// after it. The first notice's close button stayed «Close message», an untitled
// class window was headed «Dialog», and the same in the class Fab, Spinner,
// Quantity and FileUpload. The language files come at once, after 400 ms
// (inside the wait of 800), after 1500 (past it) and never (the server does not
// answer). Checked: no English inside the wait, no button without a name past
// it, the language afterwards; the focus, a notice's timer and a caller's own
// words stay; a section's [lang] counts.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const shots = option('--shots', '');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const lang = (component, code) => JSON.parse(readFileSync(new URL(`../../src/component/${component}/lang/${code}.json`, import.meta.url), 'utf8')).runtime;
const NEVER = -1;

let page = {theme: 'light', delay: 0};
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(`<!doctype html><html lang="ru" class="theme-${page.theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
// What a word was, frame by frame, from the frame it is first there.
window.watch=(get)=>{const seen=[];const from=performance.now();(function look(){const said=get();if(said!==undefined&&said!==null&&seen.at(-1)?.said!==said)seen.push({at:Math.round(performance.now()-from),said});requestAnimationFrame(look);})();return seen;};
// The class bundle by default; 'ensure' brings the element's bundle, which carries the same class.
window.made=async(plugin,name,param,way='ensurePlugin')=>{if(way==='ensure')await SF.Loader.ensure([plugin]);else SF.Loader.ensurePlugin(plugin);for(let i=0;i<100&&!SF.Loader.ComponentRegistry?.[name];i++)await new Promise((r)=>setTimeout(r,50));return new SF.Loader.ComponentRegistry[name]({param});};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-0)"><button id="opener" type="button">открыть</button>
<section id="arabic" lang="ar" dir="rtl"><button id="arabic-opener" type="button">فتح</button><div id="arabic-place"></div></section><main id="place"></main></body></html>`);
  }
  if (page.delay && /\/lang\/(?:ru|ar)\//u.test(path) && !path.endsWith('/core.json')) {
    if (page.delay === NEVER) return undefined;
    await new Promise((done) => { setTimeout(done, page.delay); });
  }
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

// A part: how a script makes it, and its words: name -> [reader, component, key].
const NOTICE = {close: ["document.querySelector('.sf-notifications .sf-toast [data-close]')?.getAttribute('aria-label')", 'toast', 'close']};
const cases = {
  'SF.notify': {make: "SF.notify({status:'error',title:'Ошибка',text:'Файл не сохранён'})", words: NOTICE},
  'SF.Toast.create': {make: "await SF.Loader.ensure(['toast']);place.append(SF.Toast.create({title:'Сохранено'}))", words: {close: ["place.querySelector('[data-close]')?.getAttribute('aria-label')", 'toast', 'close']}},
  'class window': {
    make: "opener.focus();const w=await made('modal','Modal',{text:'Текст'});w.render();w.open();",
    words: {title: ["document.querySelector('.sf-modal-title')?.textContent", 'modal', 'title'], close: ["document.querySelector('.sf-modal-close-button')?.getAttribute('aria-label')", 'modal', 'close']},
  },
  'class window with its own head': {
    make: "const h=document.createElement('b');h.textContent='Шапка';const w=await made('modal','Modal',{text:'Текст',headerNodes:[h]});w.render();w.open();",
    words: {name: ["document.querySelector('.sf-modal')?.getAttribute('aria-label')", 'modal', 'title']},
  },
  fab: {make: "place.append((await made('fab','Fab',{})).render())", words: {name: ["place.querySelector('.sf-fab')?.getAttribute('aria-label')", 'fab', 'top']}},
  'spinner of the element\'s bundle': {make: "place.append((await made('spinner','Spinner',{delay:0},'ensure')).render())", words: {label: ["place.querySelector('.sf-loader-container')&&(place.querySelector('.sf-loader--text')?.textContent??'')", 'spinner', 'label']}},
  'file upload of the element\'s bundle': {make: "place.append((await made('file-upload','FileUpload',{},'ensure')).render())", words: {link: ["place.querySelector('.sf-file-upload-link')?.textContent", 'file-upload', 'linkText'], drag: ["place.querySelector('.sf-file-upload-drag')?.textContent", 'file-upload', 'text']}},
  spinner: {make: "place.append((await made('spinner','Spinner',{delay:0})).render())", words: {label: ["place.querySelector('.sf-loader-container')&&(place.querySelector('.sf-loader--text')?.textContent??'')", 'spinner', 'label']}},
  quantity: {make: "place.append((await made('quantity','Quantity',{label:'Количество'})).render())", words: {less: ["place.querySelectorAll('.sf-quantity-count')[0]?.getAttribute('aria-label')", 'quantity', 'decrement'], more: ["place.querySelectorAll('.sf-quantity-count')[1]?.getAttribute('aria-label')", 'quantity', 'increment']}},
  'file upload': {make: "place.append((await made('file-upload','FileUpload',{})).render())", words: {link: ["place.querySelector('.sf-file-upload-link')?.textContent", 'file-upload', 'linkText'], drag: ["place.querySelector('.sf-file-upload-drag')?.textContent", 'file-upload', 'text']}},
  'notice placed in an Arabic section': {code: 'ar', make: "await SF.Loader.ensure(['toast']);document.getElementById('arabic-place').append(SF.Toast.create({title:'تم'}))", words: {close: ["document.querySelector('#arabic-place [data-close]')?.getAttribute('aria-label')", 'toast', 'close']}},
  'class window opened from an Arabic section': {
    code: 'ar', make: "document.getElementById('arabic-opener').focus();const w=await made('modal','Modal',{text:'نص'});w.render();w.open();",
    words: {title: ["document.querySelector('.sf-modal')?.classList.contains('flex')?document.querySelector('.sf-modal-title')?.textContent:undefined", 'modal', 'title'], close: ["document.querySelector('.sf-modal')?.classList.contains('flex')?document.querySelector('.sf-modal-close-button')?.getAttribute('aria-label'):undefined", 'modal', 'close']},
  },
};

const browser = await playwright.chromium.launch({headless: true, channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']});
const open = async (width, run) => {
  const context = await browser.newContext({viewport: {width, height: 900}});
  const tab = await context.newPage();
  const said = [];
  tab.on('console', (message) => { if (['warning', 'error'].includes(message.type())) said.push(message.text()); });
  tab.on('pageerror', (error) => said.push(error.message));
  try {
    await tab.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
    await tab.waitForFunction(() => window.SF?.Loader?.ensure && window.SF?.notify, null, {timeout: 15000});
    await tab.waitForTimeout(400);
    await run(tab, said);
  } catch (error) {
    failures.push({view, label: 'the case stopped', got: String(error?.message || error).slice(0, 400)});
  } finally {
    await context.close();
  }
};
const until = (tab, expression, want, timeout = 5000) => tab.waitForFunction(`(()=>{const place=document.getElementById('place');return (${expression})===${JSON.stringify(want)}})()`, null, {timeout}).then(() => true, () => false);

try {
  const views = [[1440, 'light', 0], [1440, 'light', 400], [1440, 'light', 1500], [1440, 'light', NEVER], [1440, 'dark', 400], [768, 'light', 400], [390, 'light', 400], [390, 'dark', 1500]];
  for (const [width, theme, delay] of views) for (const [name, one] of Object.entries(cases)) for (let load = 1; load <= loads; load += 1) {
    view = `${width} ${theme} late ${delay}: ${name} #${load}`;
    page = {theme, delay};
    const code = one.code ?? 'ru';
    await open(width, async (tab, said) => {
      await tab.evaluate(`(async()=>{const place=document.getElementById('place');const opener=document.getElementById('opener');window.seen={};${Object.entries(one.words).map(([key, [get]]) => `window.seen.${key}=watch(()=>${get});`).join('')}${one.make}})()`);
      for (const [key, [get, component, word]] of Object.entries(one.words)) {
        const want = lang(component, delay === NEVER ? 'en' : code)[word];
        check(`${key} is «${want}»`, await until(tab, get, want), await tab.evaluate((name_) => window.seen[name_], key));
      }
      await tab.waitForTimeout(100);
      const steps = await tab.evaluate(() => window.seen);
      for (const [key, [, component, word]] of Object.entries(one.words)) {
        const english = lang(component, 'en')[word];
        const list = steps[key];
        if (delay >= 0 && delay < 800) check(`${key}: no English inside the wait`, !list.some((step) => step.said === english), list);
        const empty = list.findIndex((step) => step.said === '');
        // 800 of the wait, a frame or two and a busy machine.
        if (empty >= 0) check(`${key}: named after the wait at the latest`, list[empty + 1] && list[empty + 1].at - list[empty].at < 1100, list);
      }
      if (delay !== NEVER) check('nothing in the console', said.length === 0, said.slice(0, 3));
      if (load === 1) seen[`${name}, ${width} ${theme}, late ${delay}`] = steps;
      if (shots && load === 1 && name === 'class window') await tab.screenshot({path: join(shots, `window-${width}-${theme}-${delay}.png`)});
    });
  }
  // What stands while the words come.
  page = {theme: 'light', delay: 1500};
  for (let load = 1; load <= loads; load += 1) {
    view = `what stands #${load}`;
    await open(1440, async (tab) => {
      const ru = lang('toast', 'ru').close;
      const close = "document.querySelector('.sf-notifications .sf-toast [data-close]')";
      await tab.evaluate("SF.notify({status:'error',title:'Ошибка'})");
      await tab.waitForFunction(`${close}?.checkVisibility({visibilityProperty:true})`);
      await tab.evaluate(`window.node=${close};window.node.focus()`);
      check('the notice speaks Russian', await until(tab, `${close}.getAttribute('aria-label')`, ru), '');
      check('the same button, the focus in it', await tab.evaluate(`document.activeElement===window.node&&window.node===${close}`), await tab.evaluate('document.activeElement?.outerHTML.slice(0,120)'));
      await tab.locator('.sf-notifications .sf-toast [data-close]').click();
      check('and it closes the notice', await tab.waitForFunction("!document.querySelector('.sf-notifications .sf-toast')", null, {timeout: 3000}).then(() => true, () => false), '');
    });
    await open(1440, async (tab) => {
      const life = await tab.evaluate(`(async()=>{await SF.Loader.ensure(['toast']);const place=document.getElementById('place');const t=SF.Toast.create({title:'Т',duration:2500});const from=performance.now();place.append(t);while(t.isConnected&&!t.classList.contains('closing')&&performance.now()-from<6000)await new Promise((r)=>setTimeout(r,20));return {life:Math.round(performance.now()-from),name:t.querySelector('[data-close]').getAttribute('aria-label')}})()`);
      check('a notice\'s timer is not started again', life.life > 2300 && life.life < 3300, life);
      check('its button was renamed on the way', life.name === lang('toast', 'ru').close, life);
    });
    await open(1440, async (tab) => {
      await tab.evaluate(`(async()=>{const place=document.getElementById('place');const w=await made('modal','Modal',{title:'Моё окно',text:'Т'});w.render();w.open();
        const v=await made('modal','Modal',{text:'Т'});v.render();window.v=v;v.template.querySelector('.sf-modal-title').textContent='Вписано';
        place.append(SF.Toast?.create?SF.Toast.create({title:'Т',closeLabel:'Убрать'}):(await SF.Loader.ensure(['toast']),SF.Toast.create({title:'Т',closeLabel:'Убрать'})));
        place.append((await made('fab','Fab',{})).render());})()`);
      await tab.waitForTimeout(2200);
      const got = await tab.evaluate(() => ({title: document.querySelector('.sf-modal-title').textContent, close: document.querySelector('.sf-modal-close-button').getAttribute('aria-label'), typed: window.v.template.querySelector('.sf-modal-title').textContent, toast: document.querySelector('#place [data-close]').getAttribute('aria-label')}));
      check('the caller\'s words stay', got.title === 'Моё окно' && got.typed === 'Вписано' && got.toast === 'Убрать' && got.close === lang('modal', 'ru').close, got);
      await tab.locator('.sf-modal-close-button').first().click();
      check('the window closes', await tab.waitForFunction("document.querySelector('.sf-modal').classList.contains('hidden')", null, {timeout: 3000}).then(() => true, () => false), '');
    });
  }
} catch (error) {
  failures.push({view, label: 'the probe stopped', got: String(error?.stack || error).slice(0, 900)});
} finally {
  await browser.close();
  server.closeAllConnections?.();
  server.close();
}
if (record) writeFileSync(record, `${JSON.stringify({loads, checks, failures, seen}, null, 1)}\n`);
if (failures.length) {
  console.error(JSON.stringify({checks, failed: failures.length, failures: failures.slice(0, 30)}, null, 1));
  process.exit(1);
}
console.log(`LATE_WORDS_OK ${checks} checks, ${loads} loads`);
