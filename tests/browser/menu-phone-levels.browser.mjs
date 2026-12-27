#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engine chromium|webkit|firefox]
//        [--channel chrome] [--loads 3] [--quick] [--shots <dir>] [--json <file>]
//
// sf-menu-context 1.29.2 on the built bytes (owner decisions C157 (6), C164
// (6)): the menu of an object is the bottom sheet on a phone, and its submenus
// open as levels inside that sheet. Before, the submenu opened beside the
// sheet, off a 390 screen (Larena, a table's row menu).
//
//   phone    390, touch and mouse: levels, the way back, a hit test of every
//            row, the choice event's detail, the keyboard, a search level, a
//            form menu (the other sheet), no panel opened by a resting pointer
//   turn     1440 -> 390 -> 1440 with submenus open: they become levels, the
//            level stays, the way back leads to a menu that opens beside again
//   wide     768 and 1440: the submenu stands beside the row, as before, and
//            the choice event has the same detail
//
// Light and dark, ltr and rtl, three loads each; the console is read.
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

const LANGUAGES = [['ru', 'Русский'], ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français']].map(([id, text]) => ({id, text, kind: 'radio', checked: id === 'ru'}));
const ENTRIES = [
  {id: 'open', text: 'Открыть', icon: 'open_in_new'},
  {id: 'publish', text: 'Публикация', icon: 'publish', value: 'Черновик', submenu: [
    {id: 'now', text: 'Опубликовать сейчас'},
    {id: 'language', text: 'Язык', width: 'panel', search: {placeholder: 'Найти язык', empty: 'Ничего не найдено'}, submenu: LANGUAGES},
    {id: 'notify', text: 'Сообщить подписчикам', kind: 'check', checked: true},
  ]},
  {id: 'schedule', text: 'Расписание', icon: 'schedule', submenu: [{id: 'tomorrow', text: 'Завтра'}, {id: 'week', text: 'Через неделю'}]},
  {type: 'separator'},
  {id: 'archive', text: 'Архив', icon: 'archive', submenu: [{id: 'move', text: 'Перенести в архив'}]},
];
const page = (theme, dir) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;min-block-size:100vh"><table id="area" style="inline-size:100%"><tbody>
<tr id="r1"><td>Запись 1</td><td style="text-align:end"><button id="more" type="button" style="min-inline-size:44px;min-block-size:44px">⋯</button></td></tr>
<tr id="r2"><td>Запись 2</td><td></td></tr></tbody></table>
<p><button id="form" type="button" style="min-block-size:44px">Форма</button> <button id="plain" type="button" style="min-block-size:44px">Меню</button></p>
<sf-menu-context id="menu" popup for="area" aria-label="Действия"></sf-menu-context>
<sf-menu-context id="other" popup aria-label="Меню"></sf-menu-context>
<script>
window.chosen = [];
const entries = ${JSON.stringify(ENTRIES)};
customElements.whenDefined('sf-menu-context').then(() => {
  const menu = document.getElementById('menu'), other = document.getElementById('other');
  for (const one of [menu, other]) {
    one.entries = entries;
    one.addEventListener('sf-menu-context-select', (event) => chosen.push({target: event.target.id, id: event.detail.id, entry: event.detail.entry.id, text: event.detail.entry.text, checked: event.detail.checked, keys: Object.keys(event.detail).sort().join()}));
  }
  document.getElementById('more').addEventListener('click', (event) => menu.toggleFor(event.currentTarget));
  document.getElementById('form').addEventListener('click', (event) => other.toggleFor(event.currentTarget, {width: 'form'}));
  document.getElementById('plain').addEventListener('click', (event) => other.toggleFor(event.currentTarget));
  window.ready = true;
});
</script></body></html>`;

const TYPES = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  if (url.pathname === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(url.searchParams.get('theme'), url.searchParams.get('dir')));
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
const failures = [];
let where = '';
const check = (name, ok, detail) => { measured += 1; if (!ok) failures.push({where, name, detail}); };

// What is on screen: every open menu surface, the level on top, its rows and
// whether each can be pressed (the hit test finds the row at its centre).
const look = (tab) => tab.evaluate(() => {
  const open = [...document.querySelectorAll('.sf-context-menu--open')];
  const last = open[open.length - 1];
  const rows = last ? [...last.querySelectorAll('.sf-context-menu-item')] : [];
  const box = last?.querySelector('.sf-context-menu-content')?.getBoundingClientRect();
  const active = document.activeElement;
  const back = last?.querySelector('.sf-context-menu-back button')?.getBoundingClientRect();
  return {
    surfaces: open.length, sheet: Boolean(last?.hasAttribute('data-sf-sheet')),
    title: last?.querySelector('.sf-context-menu-level-title')?.textContent ?? null,
    rows: rows.map((row) => row.querySelector('.sf-context-menu-item-label')?.textContent.trim()),
    unreachable: rows.filter((row) => {
      const rect = row.getBoundingClientRect();
      return !row.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }).map((row) => row.textContent.trim()),
    box: box && [box.left, box.top, box.right, box.bottom].map(Math.round),
    inside: Boolean(box && box.left >= -1 && box.right <= innerWidth + 1 && box.top >= -1 && box.bottom <= innerHeight + 1),
    back: back ? [Math.round(back.width), Math.round(back.height)] : null,
    focus: active?.closest?.('.sf-context-menu--open') ? (active.querySelector('.sf-context-menu-item-label')?.textContent.trim() ?? active.className) : active?.id || active?.localName,
    popup: last ? rows.filter((row) => row.getAttribute('aria-haspopup')).map((row) => row.getAttribute('aria-expanded')) : [],
  };
});
const row = (tab, text) => tab.locator('.sf-context-menu--open .sf-context-menu-item', {hasText: text}).last();
const settle = (tab, ms = 300) => tab.waitForTimeout(ms);
const press = async (tab, locator, touch) => {
  try {
    if (touch) await locator.tap({timeout: 1500});
    else await locator.click({timeout: 1500});
  } catch (error) {
    check('the control can be pressed', false, String(error.message).split('\n')[0]);
  }
  await settle(tab);
};

const base = {channel: option('channel') || undefined};
const browser = await playwright[engine].launch(engine === 'chromium' ? {...base, ignoreDefaultArgs: ['--hide-scrollbars']} : {});
async function open(name, {width, theme = 'light', dir = 'ltr', touch = false, reduced = false}) {
  where = name;
  const context = await browser.newContext({viewport: {width, height: 844}, hasTouch: touch, reducedMotion: reduced ? 'reduce' : 'no-preference',
    ...(touch && engine !== 'firefox' ? {isMobile: true} : {})});
  const tab = await context.newPage();
  const said = [];
  tab.on('pageerror', (error) => said.push(`pageerror ${error.message}`));
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type())) said.push(`${message.type()} ${message.text()}`); });
  await tab.goto(`${origin}/?theme=${theme}&dir=${dir}`);
  await tab.waitForFunction(() => window.ready && document.querySelector('#menu .sf-context-menu-item'), null, {timeout: 30000});
  await settle(tab);
  return {tab, shot: async (label) => { if (shots) await tab.screenshot({path: join(shots, `${name.replace(/\W+/gu, '-')}-${label}.png`)}); },
    end: async () => { check('the console is clean', said.length === 0, said.slice(0, 4)); await context.close(); }};
}
const chosen = (tab) => tab.evaluate(() => window.chosen.splice(0));
const level = (state, title, rows) => state.surfaces === 1 && state.sheet && state.title === title && state.inside
  && state.unreachable.length === 0 && JSON.stringify(state.rows) === JSON.stringify(rows);
const TOP = ['Открыть', 'Публикация', 'Расписание', 'Архив'];
const PUBLISH = ['Опубликовать сейчас', 'Язык', 'Сообщить подписчикам'];
const NAMES = LANGUAGES.map((one) => one.text);

async function phone(name, {touch, shoot, ...options}) {
  const {tab, shot, end} = await open(name, {width: 390, touch, ...options});
  const rtl = options.dir === 'rtl';
  await press(tab, tab.locator('#more'), touch);
  let state = await look(tab);
  check('the menu is the sheet', state.surfaces === 1 && state.sheet && JSON.stringify(state.rows) === JSON.stringify(TOP) && !state.title, state);
  if (shoot) await shot('1-top');
  if (!touch) {
    await row(tab, 'Публикация').hover({timeout: 1500});
    await settle(tab, 400);
    state = await look(tab);
    check('a resting pointer opens nothing beside the sheet', state.surfaces === 1 && !state.title, state);
  }
  await press(tab, row(tab, 'Публикация'), touch);
  state = await look(tab);
  check('the submenu is a level of the sheet', level(state, 'Публикация', PUBLISH), state);
  check('the focus is in the level', state.focus === PUBLISH[0], state.focus);
  if (shoot) await shot('2-level');
  await press(tab, row(tab, 'Язык'), touch);
  state = await look(tab);
  check('a deeper submenu is a level too, with its search', level(state, 'Язык', NAMES) && /search-input/u.test(state.focus), state);
  if (shoot) await shot('3-search-level');
  await tab.keyboard.type('Deu');
  await settle(tab);
  state = await look(tab);
  check('the level\'s search narrows its rows', JSON.stringify(state.rows) === '["Deutsch"]', state.rows);
  await press(tab, tab.locator('.sf-context-menu--open .sf-context-menu-back button').last(), touch);
  state = await look(tab);
  check('back leads one level up, to the row it came from', level(state, 'Публикация', PUBLISH) && state.focus === 'Язык', state);
  await press(tab, row(tab, 'Язык'), touch);
  state = await look(tab);
  check('the level opens again unnarrowed', level(state, 'Язык', NAMES), state);
  await press(tab, row(tab, 'English'), touch);
  state = await look(tab);
  const facts = await chosen(tab);
  check('a choice closes the sheet and is announced once by the menu', state.surfaces === 0 && facts.length === 1
    && JSON.stringify(facts[0]) === JSON.stringify({target: 'menu', id: 'en', entry: 'en', text: 'English', checked: true, keys: 'checked,entry,id'}), {facts, surfaces: state.surfaces});
  check('the focus goes back to the control', (await look(tab)).focus === 'more', state.focus);

  // The keyboard, from a menu that starts at the top again.
  await tab.locator('#more').focus();
  await tab.keyboard.press('Enter');
  await settle(tab);
  state = await look(tab);
  check('the next opening starts at the top', state.surfaces === 1 && !state.title && state.focus === 'Открыть', state);
  await tab.keyboard.press('ArrowDown');
  await tab.keyboard.press(rtl ? 'ArrowLeft' : 'ArrowRight');
  await settle(tab);
  state = await look(tab);
  check('the inward arrow opens the level', level(state, 'Публикация', PUBLISH) && state.focus === PUBLISH[0], state);
  await tab.keyboard.press(rtl ? 'ArrowRight' : 'ArrowLeft');
  await settle(tab);
  state = await look(tab);
  check('the outward arrow leads back to the row', state.surfaces === 1 && !state.title && state.focus === 'Публикация', state);
  await tab.keyboard.press('Enter');
  await settle(tab);
  await tab.keyboard.press('Escape');
  await settle(tab);
  state = await look(tab);
  check('Escape leads one level back', state.surfaces === 1 && !state.title && state.focus === 'Публикация', state);
  await tab.keyboard.press('Escape');
  await settle(tab);
  state = await look(tab);
  check('Escape at the top closes, the focus back on the control', state.surfaces === 0 && state.focus === 'more', state);

  // The other sheet: a form.
  await press(tab, tab.locator('#form'), touch);
  await press(tab, row(tab, 'Архив'), touch);
  state = await look(tab);
  check('a form that is a sheet opens a level too', level(state, 'Архив', ['Перенести в архив']), state);
  await press(tab, row(tab, 'Перенести'), touch);
  check('its choice is announced', (await chosen(tab)).map((one) => `${one.target}:${one.id}:${one.checked}`).join() === 'other:move:null', null);
  await end();
}

async function turn(name, options) {
  const {tab, shot, end} = await open(name, {width: 1440, ...options});
  await press(tab, tab.locator('#more'));
  await press(tab, row(tab, 'Публикация'));
  await press(tab, row(tab, 'Язык'));
  await tab.keyboard.type('Fr');
  await settle(tab);
  let state = await look(tab);
  check('wide: three panels, the last a search', state.surfaces === 3 && JSON.stringify(state.rows) === '["Français"]', state);
  await tab.setViewportSize({width: 390, height: 844});
  await settle(tab, 500);
  state = await look(tab);
  check('narrowed: the panels are levels of one sheet, the query and the focus kept', level(state, 'Язык', ['Français']) && /search-input/u.test(state.focus)
    && await tab.evaluate(() => document.querySelectorAll('sf-menu-context').length === 2), state);
  await shot('1-narrowed');
  await tab.keyboard.press('Escape');
  await settle(tab);
  state = await look(tab);
  check('narrowed: the way back leads one level up', level(state, 'Публикация', PUBLISH), state);
  await tab.setViewportSize({width: 1440, height: 844});
  await settle(tab, 500);
  state = await look(tab);
  check('widened: the level stays on show in the anchored menu', state.surfaces === 1 && !state.sheet && state.title === 'Публикация' && state.inside
    && state.unreachable.length === 0 && state.focus === 'Язык', state);
  await shot('2-widened');
  await tab.keyboard.press('Escape');
  await settle(tab);
  state = await look(tab);
  check('widened: back at the top', state.surfaces === 1 && !state.title && state.rows.length === 4, state);
  await tab.mouse.move(5, 700);
  await row(tab, 'Расписание').hover({timeout: 1500});
  await settle(tab, 500);
  state = await look(tab);
  check('widened: submenus open beside again', state.surfaces === 2 && JSON.stringify(state.rows) === '["Завтра","Через неделю"]' && state.inside, state);
  await tab.setViewportSize({width: 390, height: 844});
  await settle(tab, 500);
  state = await look(tab);
  check('narrowed from a resting pointer: the level, the focus in it', level(state, 'Расписание', ['Завтра', 'Через неделю']) && state.focus === 'Завтра', state);
  await press(tab, row(tab, 'Завтра'));
  check('narrowed: the choice is announced', (await chosen(tab)).map((one) => `${one.target}:${one.id}`).join() === 'menu:tomorrow', null);
  await end();
}

async function wide(name, {width, touch = false, ...options}) {
  const {tab, shot, end} = await open(name, {width, touch, ...options});
  await press(tab, tab.locator('#more'), touch);
  let state = await look(tab);
  const parent = state.box;
  check('the menu is anchored', state.surfaces === 1 && !state.sheet, state);
  if (touch) await press(tab, row(tab, 'Публикация'), true);
  else { await row(tab, 'Публикация').hover(); await settle(tab, 500); }
  state = await look(tab);
  check('the submenu stands beside the menu', state.surfaces === 2 && !state.title && JSON.stringify(state.rows) === JSON.stringify(PUBLISH)
    && state.inside && state.unreachable.length === 0 && (state.box[0] >= parent[2] - 8 || state.box[2] <= parent[0] + 8), {state, parent});
  await shot('beside');
  await press(tab, row(tab, 'Язык'), touch);
  await press(tab, row(tab, 'English'), touch);
  const facts = await chosen(tab);
  check('the choice has the same detail', facts.length === 1
    && JSON.stringify(facts[0]) === JSON.stringify({target: 'menu', id: 'en', entry: 'en', text: 'English', checked: true, keys: 'checked,entry,id'}), facts);
  check('the choice closes the chain', (await look(tab)).surfaces === 0, null);
  await end();
}

// Not a check: a plain button's menu, the sheet too since 1.30.0 (menu-phone-sheet.browser.mjs), measured.
async function plain() {
  const {tab, end} = await open('plain 390', {width: 390, touch: true});
  await press(tab, tab.locator('#plain'), true);
  const top = await look(tab);
  await tab.evaluate(() => document.querySelectorAll('#other .sf-context-menu-item')[1].click());
  await settle(tab);
  const state = await look(tab);
  await end();
  return {sheet: top.sheet, menu: top.box, submenu: state.box, surfaces: state.surfaces, inside: state.inside, unreachable: state.unreachable};
}

let anchored = null;
try {
  const looks = quick ? [['light', 'ltr']] : [['light', 'ltr'], ['dark', 'rtl'], ['dark', 'ltr'], ['light', 'rtl']];
  for (let load = 1; load <= (quick ? 1 : loads); load += 1) {
    for (const [theme, dir] of looks) {
      const id = `${theme} ${dir} load ${load}`;
      await phone(`phone touch ${id}`, {touch: true, theme, dir, shoot: load === 1});
      await phone(`phone mouse ${id}`, {touch: false, theme, dir, reduced: load === 2});
      await turn(`turn ${id}`, {theme, dir});
      await wide(`768 touch ${id}`, {width: 768, touch: true, theme, dir});
      await wide(`768 mouse ${id}`, {width: 768, theme, dir});
      await wide(`1440 mouse ${id}`, {width: 1440, theme, dir});
    }
  }
  anchored = await plain();
} finally {
  await browser.close();
  server.close();
}
const byName = {};
for (const one of failures) byName[one.name] = (byName[one.name] ?? 0) + 1;
const result = {status: failures.length ? 'FAIL' : 'PASS', engine, measured, failed: failures.length, byName, anchoredMenuAt390: anchored, failures: failures.slice(0, 12)};
if (option('json')) writeFileSync(option('json'), `${JSON.stringify({...result, failures}, null, 1)}\n`);
console.log(JSON.stringify(result, null, 1));
if (failures.length) process.exitCode = 1;
