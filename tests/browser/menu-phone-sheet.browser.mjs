#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engine chromium|webkit|firefox]
//        [--channel chrome] [--loads 3] [--quick] [--shots <dir>] [--json <file>]
//
// sf-menu-context 1.30.0 on the built bytes (owner decision q-13415b28ec,
// 2026-12-26; ui-control prototypes/menu-phone-questions.html):
//
//   button   390: a page's button and sf-button's own menu open the bottom
//            sheet; the submenu is a level in it; keys, Escape, the focus back
//            on the button; the same button closes it; a swipe down closes it
//   head     390, 30 rows: the way back and the title stand on the sheet's top
//            however far the level is scrolled, nothing shows above them, and
//            a row reached by the keys or come back to is not under them
//   inside   390: a menu opened in a dialog and in an sf-drawer sheet stands
//            over it; Escape closes the menu alone; opened from a field's side
//            with the focus in the field, the focus comes back to the field
//   beside   390: SF.menu.open, sf-tabs «Ещё», a list, a menu of the trigger's
//            width and a language list of three stay beside their control
//   wide     768 and 1440: anchored, the submenu beside, the head not sticky
//
// Light and dark, ltr and rtl, text 100 % and 200 %, reduced motion on the
// second load; three loads; the console is read. A phone's real keyboard is
// not proven here.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback = '') => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const engine = option('engine', 'chromium');
const loads = Number(option('loads', '3'));
const shots = option('shots');
const quick = process.argv.includes('--quick');
if (shots) mkdirSync(shots, {recursive: true});
const local = (path) => {
  const [part, ...rest] = path.split('/');
  return part === 'rule' ? join(out, 'core', 'rule', ...rest) : join(out, part, part, ...rest);
};
if (!existsSync(local('smart/menu-context/js/menu-context.js'))) throw new Error(`sf-menu-context is not built under ${out}`);

const FOLDERS = Array.from({length: 30}, (_, at) => ({id: `f${at}`, text: `Папка ${at + 1}`, ...(at === 14 ? {submenu: [{id: 'deep', text: 'Внутри'}]} : {})}));
const ENTRIES = [
  {id: 'open', text: 'Открыть', icon: 'open_in_new'},
  {id: 'move', text: 'Переместить в папку', icon: 'drive_file_move', submenu: FOLDERS},
  {id: 'export', text: 'Скачать как', icon: 'download', submenu: [{id: 'pdf', text: 'PDF'}, {id: 'docx', text: 'Word'}]},
];
const page = ({theme, dir, text}) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"${text ? ` style="font-size:${text}%"` : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;min-block-size:100vh">
<p><sf-button id="page" appearance="outline">Действия</sf-button> <sf-button id="own" text="Ещё"></sf-button></p>
<p><input id="field" aria-label="Имя"> <button id="near" type="button">Вставить</button></p>
<p><button id="shared" type="button">Общее</button> <button id="list" type="button">Список</button> <button id="trigger" type="button">По кнопке</button></p>
<sf-language id="language" languages="ru en de" value="ru" apply="none"></sf-language>
<div style="inline-size:220px"><sf-tabs id="tabs" overflow="more" items="Обзор|Документы|История|Настройки|Участники"></sf-tabs></div>
<sf-menu-context id="menu" popup aria-label="Действия"></sf-menu-context>
<dialog id="dialog" aria-label="Окно"><button id="in-dialog" type="button">В окне</button><sf-menu-context id="dialog-menu" popup aria-label="В окне"></sf-menu-context></dialog>
<sf-drawer id="drawer" placement="bottom" heading="Лист"><button id="in-drawer" type="button">В листе</button><sf-menu-context id="drawer-menu" popup aria-label="В листе"></sf-menu-context></sf-drawer>
<script>
window.chosen = [];
const entries = ${JSON.stringify(ENTRIES)};
const at = (id) => document.getElementById(id);
Promise.all(['sf-menu-context', 'sf-button', 'sf-drawer', 'sf-tabs', 'sf-language'].map((tag) => customElements.whenDefined(tag))).then(() => {
  for (const id of ['menu', 'dialog-menu', 'drawer-menu']) {
    at(id).entries = entries;
    at(id).addEventListener('sf-menu-context-select', (event) => chosen.push(event.detail.id));
  }
  at('own').menu = entries;
  at('own').addEventListener('sf-button-select', (event) => chosen.push(event.detail.id));
  at('page').addEventListener('click', () => at('menu').toggleFor(at('page')));
  at('near').addEventListener('mousedown', (event) => event.preventDefault());
  at('near').addEventListener('click', () => at('menu').toggleFor(at('near')));
  at('list').addEventListener('click', () => at('menu').toggleFor(at('list'), {width: 'list'}));
  at('trigger').addEventListener('click', () => at('menu').toggleFor(at('trigger'), {width: 'trigger'}));
  at('shared').addEventListener('click', () => SF.menu.open({anchor: at('shared'), entries, label: 'Общее'}));
  at('in-dialog').addEventListener('click', () => at('dialog-menu').toggleFor(at('in-dialog')));
  at('in-drawer').addEventListener('click', () => at('drawer-menu').toggleFor(at('in-drawer')));
  window.ready = true;
});
</script></body></html>`;

const TYPES = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  if (url.pathname === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(Object.fromEntries(url.searchParams)));
  }
  const file = url.pathname.startsWith('/distr/') ? local(decodeURIComponent(url.pathname.slice(7))) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': TYPES[extname(file)] ?? 'application/octet-stream'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const origin = `http://127.0.0.1:${server.address().port}`;

let measured = 0;
let where = '';
const failures = [];
const check = (name, ok, detail) => { measured += 1; if (!ok) failures.push({where, name, detail}); };

const look = (tab) => tab.evaluate(() => {
  const open = [...document.querySelectorAll('.sf-context-menu--open')];
  const last = open.at(-1);
  const content = last?.querySelector('.sf-context-menu-content');
  const head = last?.querySelector('.sf-context-menu-drill-head');
  const box = last?.getBoundingClientRect();
  const active = document.activeElement;
  const row = active?.closest?.('.sf-context-menu-item');
  const headBox = head?.getBoundingClientRect();
  const seen = content?.getBoundingClientRect();
  const hit = (x, y) => document.elementFromPoint(x, y);
  return {
    surfaces: open.length, sheet: Boolean(last?.hasAttribute('data-sf-sheet')), title: last?.querySelector('.sf-context-menu-level-title')?.textContent ?? null,
    bottom: box ? Math.round(innerHeight - box.bottom) : null, width: box ? Math.round(box.width) : null, screen: innerWidth,
    scrolled: Math.round(content?.scrollTop ?? 0), long: content ? content.scrollHeight > content.clientHeight + 1 : false,
    head: headBox ? {top: Math.round(headBox.top - seen.top), sticky: getComputedStyle(head).position === 'sticky',
      painted: getComputedStyle(head).backgroundColor, panel: getComputedStyle(content).backgroundColor,
      // Along its middle and right above it nothing but the head and the panel.
      own: [0.1, 0.5, 0.9].every((part) => head.contains(hit(headBox.left + headBox.width * part, headBox.top + headBox.height / 2))),
      above: ![0.1, 0.5, 0.9].some((part) => hit(headBox.left + headBox.width * part, seen.top + 1)?.closest('.sf-context-menu-item'))} : null,
    focus: row ? row.querySelector('.sf-context-menu-item-label')?.textContent.trim() : active?.closest?.('sf-button')?.id || active?.id || active?.localName,
    clear: row && headBox && getComputedStyle(head).position === 'sticky' ? row.getBoundingClientRect().top >= headBox.bottom - 1 : true,
  };
});
const settle = (tab, ms = 300) => tab.waitForTimeout(ms);
const press = async (tab, locator, touch) => {
  try {
    if (touch) await locator.tap({timeout: 1500}); else await locator.click({timeout: 1500});
  } catch (error) { check('the control can be pressed', false, String(error.message).split('\n')[0]); }
  await settle(tab);
};
const row = (tab, text) => tab.locator('.sf-context-menu--open .sf-context-menu-item', {hasText: text}).last();
const back = (tab) => tab.locator('.sf-context-menu--open .sf-context-menu-back button').last();
const isSheet = (state) => state.surfaces === 1 && state.sheet && state.bottom === 0 && state.width === state.screen;

const base = {channel: option('channel') || undefined};
const browser = await playwright[engine].launch(engine === 'chromium' ? {...base, ignoreDefaultArgs: ['--hide-scrollbars']} : {});
async function open(name, {width, theme, dir, text = '', touch = false, reduced = false}) {
  where = name;
  const context = await browser.newContext({viewport: {width, height: 740}, hasTouch: touch, reducedMotion: reduced ? 'reduce' : 'no-preference',
    ...(touch && engine !== 'firefox' ? {isMobile: true} : {})});
  const tab = await context.newPage();
  const said = [];
  tab.on('pageerror', (error) => said.push(`pageerror ${error.message}`));
  // Firefox says of the page's own preloads that they were early.
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !/preloaded with link preload was not used/u.test(message.text())) said.push(`${message.type()} ${message.text()}`); });
  await tab.goto(`${origin}/?theme=${theme}&dir=${dir}&text=${text}`);
  await tab.waitForFunction(() => window.ready && document.querySelector('#own .sf-button') && document.querySelector('#menu .sf-context-menu-item'), null, {timeout: 30000});
  await settle(tab);
  return {tab, shot: async (label) => { if (shots) await tab.screenshot({path: join(shots, `${name.replace(/\W+/gu, '-')}-${label}.png`)}); },
    end: async () => { check('the console is clean', said.length === 0, said.slice(0, 4)); await context.close(); }};
}

async function phone(name, options) {
  const {tab, shot, end} = await open(name, {width: 390, ...options});
  const {touch, dir} = options;
  let state;
  for (const id of ['page', 'own']) {
    const button = tab.locator(`#${id} button`).first();
    await press(tab, button, touch);
    state = await look(tab);
    check(`${id}: the menu is the bottom sheet`, isSheet(state) && !state.title, state);
    if (id === 'page') await shot('1-sheet');
    await press(tab, row(tab, 'Скачать как'), touch);
    state = await look(tab);
    check(`${id}: the submenu is a level of it`, isSheet(state) && state.title === 'Скачать как' && state.focus === 'PDF', state);
    await tab.keyboard.press('Escape');
    await settle(tab);
    state = await look(tab);
    check(`${id}: Escape leads one level back`, isSheet(state) && !state.title && state.focus === 'Скачать как', state);
    await tab.keyboard.press(dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
    await settle(tab);
    check(`${id}: the inward arrow opens the level`, (await look(tab)).title === 'Скачать как', null);
    await press(tab, row(tab, 'Word'), touch);
    state = await look(tab);
    check(`${id}: a choice closes it, the focus back on the button`, state.surfaces === 0 && state.focus === id
      && (await tab.evaluate(() => window.chosen.splice(0).join())) === 'docx', state);
    await button.focus();
    await tab.keyboard.press('Enter');
    await settle(tab);
    check(`${id}: opened by a key`, isSheet(await look(tab)), null);
    await tab.keyboard.press('Escape');
    await settle(tab);
    state = await look(tab);
    check(`${id}: Escape closes it, the focus back on the button`, state.surfaces === 0 && state.focus === id, state);
  }
  // The same button closes it, and a swipe from its handle row does.
  await press(tab, tab.locator('#page button'), touch);
  await press(tab, tab.locator('#page button'), touch);
  check('the same button closes it', (await look(tab)).surfaces === 0, null);
  await press(tab, tab.locator('#page button'), touch);
  const box = await tab.locator('.sf-context-menu--open').boundingBox();
  await tab.mouse.move(195, box.y + 10);
  await tab.mouse.down();
  await tab.mouse.move(195, box.y + 60, {steps: 4});
  await tab.mouse.move(195, box.y + box.height * 0.6, {steps: 4});
  await tab.mouse.up();
  // The mouse of the swipe goes away: a finger has none, and an anchored menu
  // opened under it later would open the submenu it rests on.
  await tab.mouse.move(0, 0);
  await settle(tab);
  check('a swipe down closes it', (await look(tab)).surfaces === 0, null);

  // The head of a long level.
  await press(tab, tab.locator('#page button'), touch);
  await press(tab, row(tab, 'Переместить'), touch);
  state = await look(tab);
  check('the level is long and starts at its top', state.long && state.scrolled === 0 && state.title === 'Переместить в папку' && state.head.sticky, state);
  for (const part of [0.1, 0.5, 1]) {
    await tab.evaluate((share) => { const list = document.querySelector('.sf-context-menu--open .sf-context-menu-content'); list.scrollTop = share * (list.scrollHeight - list.clientHeight); }, part);
    await settle(tab, 100);
    state = await look(tab);
    check(`scrolled to ${part}: the head stands on top, painted, no row over or above it`, state.scrolled > 0 && Math.abs(state.head.top) <= 1
      && state.head.own && state.head.above && state.head.painted === state.head.panel, state);
    if (part === 0.5) await shot('2-head');
  }
  await tab.keyboard.press('End');
  for (let at = 0; at < 29; at += 1) {
    await tab.keyboard.press('ArrowUp');
    state = await look(tab);
    if (!state.clear) break;
  }
  check('a row reached by the keys is not under the head', state.clear && state.focus === 'Папка 1', state);
  // Into a deeper level from a row right under the head, and back.
  await tab.evaluate(() => {
    const list = document.querySelector('.sf-context-menu--open .sf-context-menu-content');
    const one = [...list.querySelectorAll('.sf-context-menu-item')].find((item) => item.textContent.includes('Папка 15'));
    list.scrollTop += one.getBoundingClientRect().top - list.getBoundingClientRect().top;
    one.click();
  });
  await settle(tab);
  check('a deeper level has its own head', (await look(tab)).title === 'Папка 15', null);
  await press(tab, back(tab), touch);
  state = await look(tab);
  check('the row come back to is not under the head', state.title === 'Переместить в папку' && state.focus === 'Папка 15' && state.clear, state);
  await press(tab, back(tab), touch);
  check('the way back works from a scrolled level', !(await look(tab)).title, null);
  await tab.keyboard.press('Escape');
  await settle(tab);

  // Beside a field that holds the focus (a phone's keyboard is up then).
  await tab.locator('#field').focus();
  await press(tab, tab.locator('#near'), touch);
  state = await look(tab);
  check('opened with the focus in a field: the sheet takes it', isSheet(state) && state.focus === 'Открыть', state);
  await tab.keyboard.press('Escape');
  await settle(tab);
  check('and gives it back to the field', (await look(tab)).focus === 'field', null);

  // Over a dialog and over a sheet.
  for (const [id, show, shown] of [['in-dialog', () => document.getElementById('dialog').showModal(), () => document.getElementById('dialog').open],
    ['in-drawer', () => document.getElementById('drawer').open(), () => Boolean(document.getElementById('in-drawer')?.getClientRects().length)]]) {
    await tab.evaluate(show);
    await settle(tab, 600);
    await press(tab, tab.locator(`#${id}`), touch);
    state = await look(tab);
    check(`${id}: the menu's sheet stands over it`, isSheet(state) && await row(tab, 'Открыть').evaluate((one) => {
      const rect = one.getBoundingClientRect();
      return one.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }), state);
    await tab.keyboard.press('Escape');
    await settle(tab);
    // Safari gives a pressed button no focus: it was, and comes back, on the
    // window around it.
    const around = (one) => one === id || (engine === 'webkit' && ['dialog', 'section'].includes(one));
    check(`${id}: Escape closes the menu alone`, (await look(tab)).surfaces === 0 && await tab.evaluate(shown) && around((await look(tab)).focus), await look(tab));
    await tab.keyboard.press('Escape');
    await settle(tab, 600);
  }

  // What stays beside its control.
  const more = tab.locator('#tabs .sf-tabs-more button, #tabs button.sf-tabs-more').first();
  for (const [what, control] of [['SF.menu.open', tab.locator('#shared')], ['a list', tab.locator('#list')], ['the trigger\'s width', tab.locator('#trigger')],
    ['three languages', tab.locator('#language button').first()], ['tabs «Ещё»', more]]) {
    // Escape left the focus on the control before, and its hint stands over the
    // next one; a finger leaves none.
    await tab.evaluate(() => document.activeElement?.blur?.());
    await settle(tab);
    await press(tab, control, touch);
    state = await look(tab);
    check(`${what}: beside its control, as before`, state.surfaces === 1 && !state.sheet, state);
    await tab.keyboard.press('Escape');
    await settle(tab);
  }

  // A window widened and narrowed with the menu open.
  if (!touch) {
    await press(tab, tab.locator('#page button'));
    await tab.setViewportSize({width: 1000, height: 740});
    await settle(tab, 400);
    check('widened: anchored', !(await look(tab)).sheet && (await look(tab)).surfaces === 1, null);
    await tab.setViewportSize({width: 390, height: 740});
    await settle(tab, 400);
    check('narrowed: the sheet again', isSheet(await look(tab)), null);
  }
  await end();
}

async function wide(name, options) {
  const {tab, end} = await open(name, options);
  for (const id of ['page', 'own']) {
    await press(tab, tab.locator(`#${id} button`).first(), options.touch);
    let state = await look(tab);
    check(`${id}: anchored`, state.surfaces === 1 && !state.sheet, state);
    await press(tab, row(tab, 'Скачать как'), options.touch);
    state = await look(tab);
    check(`${id}: the submenu stands beside`, state.surfaces === 2 && !state.title, state);
    await tab.keyboard.press('Escape');
    await tab.keyboard.press('Escape');
    await settle(tab);
  }
  await tab.evaluate(() => document.getElementById('menu').setAttribute('submenu', 'drill'));
  await press(tab, tab.locator('#page button'), options.touch);
  await press(tab, row(tab, 'Переместить'), options.touch);
  const state = await look(tab);
  check('an anchored level: its head is as it was', state.title === 'Переместить в папку' && !state.head.sticky, state);
  await end();
}

try {
  const looks = quick ? [['light', 'ltr', '']] : [['light', 'ltr', ''], ['dark', 'rtl', ''], ['light', 'ltr', '200'], ['dark', 'rtl', '200']];
  for (let load = 1; load <= (quick ? 1 : loads); load += 1) {
    for (const [theme, dir, text] of looks) {
      const id = `${theme} ${dir} ${text || 100} load ${load}`;
      await phone(`phone touch ${id}`, {touch: true, theme, dir, text, reduced: load === 2});
      await phone(`phone mouse ${id}`, {touch: false, theme, dir, text, reduced: load === 2});
      if (text) continue;
      await wide(`768 touch ${id}`, {width: 768, touch: true, theme, dir});
      await wide(`1440 mouse ${id}`, {width: 1440, theme, dir});
    }
  }
} finally {
  await browser.close();
  server.close();
}
const byName = {};
for (const one of failures) byName[one.name] = (byName[one.name] ?? 0) + 1;
if (!measured) failures.push({name: 'nothing was measured'});
const result = {status: failures.length ? 'FAIL' : 'PASS', engine, measured, failed: failures.length, byName, failures: failures.slice(0, 12)};
if (option('json')) writeFileSync(option('json'), `${JSON.stringify({...result, failures}, null, 1)}\n`);
console.log(JSON.stringify(result, null, 1));
if (failures.length) process.exitCode = 1;
