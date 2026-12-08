#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--report] [--only a,b] [--loads 3]
//
// Group build 23, block F4 (controls, menus and core words; r22 owner batch),
// on the built bytes over the Loader, at 1440, 768 and 390 (a touch phone),
// light and dark, three loads each, by real presses: the mouse, the keyboard
// and, at 390, the touch screen.
//
//   r14     sf-segmented's track has a button's radius (the system one); the
//           segments and the plate are concentric inside it, never under a2;
//           radius="square" is square throughout (VL-113).
//   c439    a pressed outline toggle (sf-button-icon and sf-button): the
//           primary-container plate, a primary frame, the glyph outlined;
//           off, the outline frame; a ghost toggle keeps its filled glyph.
//   c440    a popup's trigger whose window is open (aria-expanded="true")
//           wears its appearance's pressed look -- the same paint as a twin
//           marked .active -- in every appearance of sf-button and
//           sf-button-icon; closed, the rest look again (R17).
//   c458    sf-settings' pin is plain: no plate under the pointer; a pinned
//           pin's glyph is in --sf-primary (R39).
//   c449    sf-language without a search is as wide as its rows (C32's
//           160-288), kept while open; with a search, the panel's width.
//   search  SF.menu.open({search}) opens the shared menu with its field on
//           the first frame; typing narrows the rows.
//   l10n    the skip link follows <html lang> to a built-in language
//           (L10N-F1).
//   stand   the same on the real host: the r22 polygon's record in edit mode,
//           section «Подробности» (View 1.20.1 on the stand), with the stand's
//           Framework replaced by this build (STAND_URL to change it; skipped
//           when the stand does not answer). No sf-input said span hangs
//           below the window and the page does not grow by them.
//   said    an sf-input's said lines (count, Caps Lock) far down a scrolling
//           area, with nothing positioned up to the page, do not grow the
//           page's scroll (on the r22 stand the record in edit mode grew the
//           page from 1000 to 2915).
//
// --report prints the measurements and exits 0 whatever they say.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const reportOnly = process.argv.includes('--report');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const ONLY = new Set(String(arg('--only', '')).split(',').filter(Boolean));
const LOADS = Number(arg('--loads', 3));
const WIDTHS = String(arg('--widths', '1440,768,390')).split(',').map(Number);
const THEMES = String(arg('--themes', 'light,dark')).split(',');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};

const APPEARANCES = ['default', 'tonal', 'outline', 'ghost', 'plain'];
const ICON_APPEARANCES = ['default', 'tonal', 'outline', 'ghost', 'plain', 'toggle'];

const SCENES = {
  r14: () => `
<div class="row"><sf-button id="btn" size="1" appearance="outline" scheme="on-surface" text="Кнопка"></sf-button>
<sf-segmented id="seg" size="1" aria-label="Вид" value="a" items='[{"value":"a","label":"Список"},{"value":"b","label":"Таблица"},{"value":"c","label":"Доска"}]'></sf-segmented></div>
<div class="row"><sf-segmented id="seg-sq" size="1" radius="square" aria-label="Вид" value="a" items='[{"value":"a","label":"Список"},{"value":"b","label":"Таблица"}]'></sf-segmented>
<sf-segmented id="seg-r" size="1" radius="rounded" aria-label="Вид" value="a" items='[{"value":"a","label":"Список"},{"value":"b","label":"Таблица"}]'></sf-segmented></div>
<span id="a2" style="display:block;inline-size:var(--sf-a2)"></span>`,
  c439: () => `
<div class="row">
<sf-button-icon id="ti" appearance="outline" scheme="on-surface" icon="view_quilt" aria-label="Представление" pressed="false"></sf-button-icon>
<sf-button id="tb" appearance="outline" scheme="on-surface" icon-start="format_bold" text="Жирный" pressed="false"></sf-button>
<sf-button-icon id="tg" appearance="ghost" scheme="on-surface" icon="star" aria-label="Избранное" pressed="false"></sf-button-icon>
</div>
<span id="ref-primary" style="color:var(--sf-primary)">x</span><span id="ref-pc" style="color:var(--sf-primary-container)">x</span><span id="ref-outline" style="color:var(--sf-outline)">x</span>
<script>for (const id of ['ti', 'tb', 'tg']) document.getElementById(id).addEventListener('click', (e) => { const h = e.currentTarget; h.pressed = !(h.pressed === true || h.getAttribute('pressed') === '' || h.getAttribute('pressed') === 'true'); h.setAttribute('pressed', h.pressed ? 'true' : 'false'); });</script>`,
  c440: () => `
${APPEARANCES.map((a) => `<div class="row" data-k="b-${a}">
<sf-popover label="Окно ${a}" placement="bottom-start" id="pop-b-${a}"><sf-button slot="trigger" appearance="${a}" scheme="on-surface" text="Фильтр ${a}" id="b-${a}-trig"></sf-button><div slot="content"><p class="p-2">Окно</p></div></sf-popover>
<sf-button appearance="${a}" scheme="on-surface" text="Фильтр ${a}" id="b-${a}-twin"></sf-button>
<sf-button appearance="${a}" scheme="on-surface" text="Фильтр ${a}" id="b-${a}-rest"></sf-button></div>`).join('\n')}
${ICON_APPEARANCES.map((a) => `<div class="row" data-k="i-${a}">
<sf-popover label="Окно ${a}" placement="bottom-start" id="pop-i-${a}"><sf-button-icon slot="trigger" appearance="${a}" scheme="on-surface" icon="tune" aria-label="Настройки ${a}" id="i-${a}-trig"></sf-button-icon><div slot="content"><p class="p-2">Окно</p></div></sf-popover>
<sf-button-icon appearance="${a}" scheme="on-surface" icon="tune" aria-label="Двойник ${a}" id="i-${a}-twin"></sf-button-icon>
<sf-button-icon appearance="${a}" scheme="on-surface" icon="tune" aria-label="Покой ${a}" id="i-${a}-rest"></sf-button-icon></div>`).join('\n')}`,
  c458: () => `<div style="max-inline-size:360px"><sf-settings id="set" look="panel" size="1" label="Колонки"></sf-settings></div>
<span id="ref-primary" style="color:var(--sf-primary)">x</span>
<script>const s=document.getElementById('set'); s.items=[{id:'columns',type:'fields',text:'Колонки',sortable:true,pinnable:true,options:[{id:'c0',text:'Название',checked:true,pinned:true},{id:'c1',text:'Статус',checked:true},{id:'c2',text:'Срок',checked:true},{id:'c3',text:'Клиент'}]}];</script>`,
  c449: () => `<div class="row"><sf-language id="two" languages="ru en" value="ru"></sf-language>
<sf-language id="many" languages="ru en de fr es it ja ko zh-hans pt-br ar" value="ru"></sf-language></div>
<span id="panel-w" style="display:block;inline-size:var(--sf-popup-panel-width)"></span>`,
  search: () => `<div class="row"><sf-button id="jump" appearance="outline" scheme="on-surface" text="Разделы"></sf-button></div>
<script>window.__answer = 'none'; document.getElementById('jump').addEventListener('click', async (e) => {
  const entries = ['Основное', 'Сумма', 'Клиент', 'Сроки', 'Файлы'].map((text, i) => ({id: 's' + i, text}));
  const choice = await SF.menu.open({anchor: e.currentTarget.querySelector('button') || e.currentTarget, entries, label: 'Разделы', search: {placeholder: 'Найти поле'}});
  window.__answer = choice ? choice.id : 'null';
});</script>`,
  l10n: () => `<main id="m"><p>Содержимое</p><div class="row"><sf-button id="to-en" appearance="outline" scheme="on-surface" text="English"></sf-button><sf-button id="to-ru" appearance="outline" scheme="on-surface" text="Русский"></sf-button></div></main>
<script>document.getElementById('to-en').addEventListener('click', () => { document.documentElement.lang = 'en'; });
document.getElementById('to-ru').addEventListener('click', () => { document.documentElement.lang = 'ru'; });</script>`,
  said: () => `<div id="panel" style="block-size:100vh;display:flex;flex-direction:column" class="bg-surface">
<div id="scroll" style="flex:1 1 auto;min-block-size:0;overflow:auto">
<div style="block-size:3000px">Начало</div>
<sf-input id="cnt" label="Комментарий" maxlength="20" counter></sf-input>
<sf-input id="pwd" label="Пароль" input-type="password"></sf-input>
<div style="block-size:40px"></div>
</div></div>`,
};

const page = (scene, theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>.row{display:flex;flex-wrap:wrap;align-items:flex-start;gap:12px;margin:12px 16px}</style>
<script src="/distr/core/js/core.js"></script></head><body class="bg-surface">${SCENES[scene]()}</body></html>`;

const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(url.searchParams.get('s'), url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}${/\.(js|mjs|css|json)$/u.test(file) ? '; charset=utf-8' : ''}`, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({headless: true});
const results = [];
const failures = [];
const note = (conf, scene, name, ok, data) => {
  results.push({conf, scene, name, ok, data});
  if (!ok) failures.push(`${conf} ${scene} ${name} ${JSON.stringify(data)}`);
};

const settle = (page, ms = 250) => page.waitForTimeout(ms);
const press = async (page, touch, locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('no box to press');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
};
const away = async (page, touch) => { if (!touch) await page.mouse.move(2, 2); };
const px = (value) => Math.round(parseFloat(value) * 100) / 100;

const RUN = {
  async r14(page, touch, conf) {
    const m = await page.evaluate(() => {
      const r = (el) => el && getComputedStyle(el).borderTopLeftRadius;
      const track = (id) => document.querySelector(`#${id} .sf-button-group--segmented`);
      const seg = (id) => document.querySelector(`#${id} .sf-button-group-segment`);
      const t = track('seg');
      return {
        button: r(document.querySelector('#btn .sf-button')), track: r(t), segment: r(seg('seg')),
        pad: t && getComputedStyle(t).paddingTop, a2: getComputedStyle(document.getElementById('a2')).inlineSize,
        sqTrack: r(track('seg-sq')), sqSeg: r(seg('seg-sq')), rTrack: r(track('seg-r')), rSeg: r(seg('seg-r')),
        trackH: t && t.getBoundingClientRect().height, buttonH: document.querySelector('#btn .sf-button')?.getBoundingClientRect().height,
      };
    });
    const segments = page.locator('#seg .sf-button-group-segment');
    await press(page, touch, segments.nth(1));
    await settle(page, 450);
    await away(page, touch);
    const after = await page.evaluate(() => {
      const plate = document.querySelector('#seg .sf-button-group-plate');
      return {plate: plate && getComputedStyle(plate).borderTopLeftRadius, plateShown: plate && getComputedStyle(plate).display, value: document.getElementById('seg').value};
    });
    const inner = Math.max(px(m.a2), px(m.track) - px(m.pad));
    note(conf, 'r14', 'track radius = button radius (system)', px(m.track) === px(m.button), m);
    note(conf, 'r14', 'segment radius = max(a2, track - padding)', Math.abs(px(m.segment) - inner) < 0.01, {segment: m.segment, inner});
    note(conf, 'r14', 'plate concentric after a press', after.value === 'b' && (after.plateShown === 'none' || Math.abs(px(after.plate) - inner) < 0.01), after);
    note(conf, 'r14', 'square: track and segments 0', px(m.sqTrack) === 0 && px(m.sqSeg) === 0, {sqTrack: m.sqTrack, sqSeg: m.sqSeg});
    note(conf, 'r14', 'rounded: pills', px(m.rTrack) >= px(m.trackH) / 2 && px(m.rSeg) > 8, {rTrack: m.rTrack, rSeg: m.rSeg});
    note(conf, 'r14', 'track as tall as the button', Math.abs(m.trackH - m.buttonH) < 0.5, {trackH: m.trackH, buttonH: m.buttonH});
  },
  async c439(page, touch, conf) {
    const read = () => page.evaluate(() => {
      const c = (id) => getComputedStyle(document.getElementById(id)).color;
      const one = (sel) => {
        const b = document.querySelector(sel);
        const glyph = b.querySelector('.sf-icon');
        return {pressed: b.getAttribute('aria-pressed'), border: getComputedStyle(b).borderTopColor, bg: getComputedStyle(b).backgroundColor, width: getComputedStyle(b).borderTopWidth, fill: glyph && getComputedStyle(glyph).fontVariationSettings, h: b.getBoundingClientRect().height};
      };
      return {primary: c('ref-primary'), pc: c('ref-pc'), outline: c('ref-outline'), ti: one('#ti .sf-icon-button'), tb: one('#tb .sf-button'), tg: one('#tg .sf-icon-button')};
    });
    const off = await read();
    for (const id of ['ti', 'tb', 'tg']) await press(page, touch, page.locator(`#${id}`).locator('button'));
    await settle(page);
    await away(page, touch);
    const on = await read();
    const filled = (fv) => /"FILL" 1\b/u.test(String(fv));
    for (const k of ['ti', 'tb']) {
      note(conf, 'c439', `${k} off: outline frame, glyph outlined`, off[k].pressed === 'false' && off[k].border === off.outline && !filled(off[k].fill), off[k]);
      note(conf, 'c439', `${k} on: primary frame over primary-container, glyph outlined`, on[k].pressed === 'true' && on[k].border === on.primary && on[k].bg === on.pc && !filled(on[k].fill) && on[k].h === off[k].h, on[k]);
    }
    note(conf, 'c439', 'ghost toggle on keeps its filled glyph', on.tg.pressed === 'true' && filled(on.tg.fill), on.tg);
    if (!touch) {
      await page.locator('#ti button').hover();
      await settle(page, 150);
      const hover = await read();
      note(conf, 'c439', 'ti on under the pointer keeps the primary frame', hover.ti.border === hover.primary, hover.ti);
    }
  },
  async c440(page, touch, conf) {
    const paint = (row, which) => page.evaluate(([row, which]) => {
      const host = document.getElementById(`${row}-${which}`);
      const b = host.querySelector('button');
      const glyph = b.querySelector('.sf-icon');
      const text = b.querySelector('.sf-button-text-container');
      const cs = getComputedStyle(b);
      return {expanded: b.getAttribute('aria-expanded'), bg: cs.backgroundColor, border: cs.borderTopColor, ink: glyph ? getComputedStyle(glyph).color : cs.color, text: text ? getComputedStyle(text).color : '', line: text ? getComputedStyle(text).textDecorationLine : ''};
    }, [row, which]);
    const rows = [...APPEARANCES.map((a) => `b-${a}`), ...ICON_APPEARANCES.map((a) => `i-${a}`)];
    for (const row of rows) {
      // The twin wears .active on its native button: the pressed look the
      // open trigger must match.
      await page.evaluate((row) => document.querySelector(`#${row}-twin button`).classList.add('active'), row);
      const trigger = page.locator(`#${row}-trig button`);
      await press(page, touch, trigger);
      await settle(page, 300);
      await away(page, touch);
      await settle(page, 100);
      const open = await paint(row, 'trig');
      const twin = await paint(row, 'twin');
      const rest = await paint(row, 'rest');
      const same = (a, b) => a.bg === b.bg && a.border === b.border && a.ink === b.ink && a.text === b.text && a.line === b.line;
      note(conf, 'c440', `${row} open = pressed look`, open.expanded === 'true' && same(open, twin) && !same(open, rest), {open, twin, rest});
      await page.keyboard.press('Escape');
      await settle(page, 300);
      await away(page, touch);
      // A finger that pressed the trigger leaves it hovered until it lands elsewhere: tap the empty corner.
      if (touch) await page.touchscreen.tap(2, page.viewportSize().height - 2);
      if (touch) await settle(page, 400);
      await page.evaluate(() => document.activeElement?.blur?.());
      await settle(page, 100);
      const closed = await paint(row, 'trig');
      note(conf, 'c440', `${row} closed = rest look`, closed.expanded === 'false' && same(closed, rest), {closed, rest});
    }
  },
  async c458(page, touch, conf) {
    await page.waitForFunction(() => document.querySelectorAll('#set .sf-settings-row-pin .sf-icon-button').length >= 2, null, {timeout: 15000});
    const pins = page.locator('#set .sf-settings-row-pin .sf-icon-button');
    const read = (i) => page.evaluate((i) => {
      const b = document.querySelectorAll('#set .sf-settings-row-pin .sf-icon-button')[i];
      const g = b.querySelector('.sf-icon');
      return {plain: b.classList.contains('sf-icon-button--plain'), bg: getComputedStyle(b).backgroundColor, ink: getComputedStyle(g).color, label: b.getAttribute('aria-label'), primary: getComputedStyle(document.getElementById('ref-primary')).color};
    }, i);
    const transparent = (c) => c === 'rgba(0, 0, 0, 0)' || /\/ 0\)$|, 0\)$/u.test(c);
    for (const [i, kind] of [[0, 'pinned'], [1, 'not pinned']]) {
      if (touch) {
        const rest = await read(i);
        note(conf, 'c458', `${kind} pin plain, no plate`, rest.plain && transparent(rest.bg) && (i !== 0 || rest.ink === rest.primary), rest);
      } else {
        await pins.nth(i).hover();
        await settle(page, 200);
        const hover = await read(i);
        note(conf, 'c458', `${kind} pin under the pointer: plain, no plate`, hover.plain && transparent(hover.bg), hover);
        if (i === 0) note(conf, 'c458', 'pinned pin in --sf-primary under the pointer', hover.ink === hover.primary, hover);
      }
    }
    // A real press on a pin still pins: «Открепить» unpins the first row.
    await press(page, touch, pins.nth(0));
    await settle(page, 300);
    const after = await page.evaluate(() => document.querySelector('#set .sf-settings-row[data-pinned]') ? 'pinned' : 'none');
    note(conf, 'c458', 'a press on «Открепить» unpins', after === 'none', {after});
  },
  async c449(page, touch, conf) {
    const measure = (id) => page.evaluate((id) => {
      const menu = document.querySelector(`#${id} sf-menu-context`);
      const surface = menu?.querySelector('.sf-context-menu');
      const box = surface?.getBoundingClientRect();
      // The menu's own clamps (C32: --sf-popup-menu-min/max-width, 160-288 at 1440, smaller steps on narrower screens).
      const clamps = [surface, surface?.querySelector('.sf-context-menu-content')].filter(Boolean).map((e) => getComputedStyle(e));
      const min = Math.max(0, ...clamps.map((c) => parseFloat(c.minInlineSize) || 0));
      const max = Math.min(...clamps.map((c) => parseFloat(c.maxInlineSize) || Infinity));
      return {open: Boolean(menu?.isOpen), width: box ? Math.round(box.width * 100) / 100 : 0, min: Math.round(min * 100) / 100, max: Math.round(max * 100) / 100, rem: parseFloat(getComputedStyle(document.documentElement).fontSize), panel: Math.round(parseFloat(getComputedStyle(document.getElementById('panel-w')).inlineSize) * 100) / 100, vw: innerWidth};
    }, id);
    for (const id of ['two', 'many']) {
      await press(page, touch, page.locator(`#${id} button`).first());
      await page.waitForFunction((id) => document.querySelector(`#${id} sf-menu-context`)?.isOpen, id, {timeout: 15000}).catch(() => {});
      await settle(page, 300);
      const a = await measure(id);
      await settle(page, 400);
      const b = await measure(id);
      const sheet = id === 'many' && conf.startsWith('390');
      if (id === 'two') note(conf, 'c449', 'two languages: as wide as the rows, inside the menu clamps (C32: 160-288 at 1440), not the panel', a.open && a.min > 0 && a.max < a.panel && a.width >= a.min - 0.5 && a.width <= a.max + 0.5 && a.width < a.panel - 1 && a.width === b.width, {a, b});
      else note(conf, 'c449', 'search menu: the panel width (a sheet on a phone)', a.open && (sheet || Math.abs(a.width - a.panel) < 1.5) && a.width === b.width, {a, b, sheet});
      await page.keyboard.press('Escape');
      await settle(page, 300);
    }
  },
  async search(page, touch, conf) {
    await press(page, touch, page.locator('#jump button'));
    await page.waitForFunction(() => document.querySelector('[data-sf-menu-shared]')?.isOpen, null, {timeout: 15000}).catch(() => {});
    const first = await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => {
      const menu = document.querySelector('[data-sf-menu-shared]');
      const field = menu?.querySelector('.sf-context-menu-search-input');
      done({open: Boolean(menu?.isOpen), field: Boolean(field && field.getClientRects().length), placeholder: field?.getAttribute('placeholder') || '', rows: menu ? [...menu.querySelectorAll('[role^="menuitem"]')].filter((r) => r.getClientRects().length).length : 0});
    })));
    note(conf, 'search', 'the field is there on the first frame', first.open && first.field && first.placeholder === 'Найти поле' && first.rows === 5, first);
    if (first.field) {
      await page.locator('[data-sf-menu-shared] .sf-context-menu-search-input').focus();
      await page.keyboard.type('Сум');
      await settle(page, 300);
      const narrowed = await page.evaluate(() => [...document.querySelectorAll('[data-sf-menu-shared] [role^="menuitem"]')].filter((r) => r.getClientRects().length).map((r) => r.textContent.trim()));
      note(conf, 'search', 'typing narrows the rows', narrowed.length === 1 && narrowed[0].includes('Сумма'), {narrowed});
      await page.keyboard.press('Enter');
      await settle(page, 300);
      const answer = await page.evaluate(() => window.__answer);
      note(conf, 'search', 'Enter chooses the row left', answer === 's1', {answer});
    }
    // Without search, no field (as before).
    const plain = await page.evaluate(async () => {
      const anchor = document.querySelector('#jump button');
      const pending = SF.menu.open({anchor, entries: [{id: 'x', text: 'Один'}], label: 'Без поиска'});
      await new Promise((r) => setTimeout(r, 400));
      const menu = document.querySelector('[data-sf-menu-shared]');
      const has = Boolean(menu?.querySelector('.sf-context-menu-search-input')?.getClientRects().length);
      menu?.close?.({reason: 'api'});
      await pending;
      return has;
    });
    note(conf, 'search', 'left out: no field', plain === false, {plain});
  },
  async l10n(page, touch, conf) {
    await page.waitForSelector('a.sf-skip-link', {state: 'attached', timeout: 15000});
    const text = () => page.evaluate(() => document.querySelector('a.sf-skip-link').textContent.trim());
    const ru = await text();
    await press(page, touch, page.locator('#to-en button'));
    await settle(page, 400);
    const en = await text();
    await press(page, touch, page.locator('#to-ru button'));
    await settle(page, 400);
    const back = await text();
    note(conf, 'l10n', 'skip link follows lang ru -> en -> ru', /[а-я]/iu.test(ru) && !/[а-я]/iu.test(en) && en.length > 3 && back === ru, {ru, en, back});
  },
  async said(page, touch, conf) {
    await page.waitForFunction(() => document.querySelector('#cnt .sf-input-count-said') && document.querySelector('#pwd .sf-input-caps-said'), null, {timeout: 15000}).catch(() => {});
    const measure = () => page.evaluate(() => {
      const p = document.documentElement;
      const sc = document.getElementById('scroll');
      const content = [...sc.children].reduce((sum, e) => sum + e.getBoundingClientRect().height, 0);
      return {scroller: sc.scrollHeight, content: Math.round(content), scrollTop: Math.round(sc.scrollTop), count: document.querySelectorAll('#panel .sf-input-count-said').length, caps: document.querySelectorAll('#panel .sf-input-caps-said').length, scrollHeight: p.scrollHeight, clientHeight: innerHeight, said: document.querySelector('#cnt .sf-input-count-said')?.textContent || '', spans: [...document.querySelectorAll('#panel .sf-input-count-said, #panel .sf-input-caps-said')].map((e) => ({cls: e.className, pos: getComputedStyle(e).position, top: Math.round(e.getBoundingClientRect().top), parent: e.offsetParent?.id || e.offsetParent?.className || ''}))};
    });
    const atRest = await measure();
    const inside = (m) => m.count === 1 && m.scrollHeight <= m.clientHeight + 1 && m.spans.every((e) => e.top >= -2 && e.top <= m.clientHeight);
    note(conf, 'said', 'at rest: said spans stay inside the window', inside(atRest), atRest);
    const scroller = page.locator('#scroll');
    const box = await scroller.boundingBox();
    if (touch) await page.evaluate(() => document.getElementById('scroll').scrollTo(0, 99999));
    else {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let i = 0; i < 40; i += 1) await page.mouse.wheel(0, 120);
    }
    await settle(page, 300);
    await press(page, touch, page.locator('#cnt input'));
    await page.keyboard.type('Пример');
    await settle(page, 300);
    await press(page, touch, page.locator('#pwd input'));
    await page.keyboard.type('x');
    await settle(page, 300);
    const typed = await measure();
    note(conf, 'said', 'scrolled and typed: said spans stay inside the window', inside(typed), typed);
  },
};

const STAND = process.env.STAND_URL || 'https://ui-doc.test/proto/view-polygon-r22/record.html?id=o2001&mode=edit';
let routed = 0;
const standRoute = async (context) => {
  await context.route(/\/view-r22-stand\/fw\/distr\/(core|component|smart|utility|rule)\/(.+?)(\?.*)?$/u, (route) => {
    const m = route.request().url().match(/\/view-r22-stand\/fw\/distr\/(core|component|smart|utility|rule)\/(.+?)(\?.*)?$/u);
    const file = join(parts[m[1]], decodeURIComponent(m[2]));
    if (!existsSync(file) || statSync(file).isDirectory()) return route.fulfill({status: 404, body: ''});
    routed += 1;
    return route.fulfill({status: 200, headers: {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}${/\.(js|mjs|css|json)$/u.test(file) ? '; charset=utf-8' : ''}`, 'access-control-allow-origin': '*'}, body: readFileSync(file)});
  });
};
RUN.stand = async (page, touch, conf) => {
  const tab = page.getByRole('tab', {name: 'Подробности'});
  await tab.first().waitFor({timeout: 20000});
  await press(page, touch, tab.first());
  await settle(page, 1500);
  const m = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.sf-input-count-said, .sf-input-caps-said')].filter((e) => e.getClientRects().length);
    const below = spans.filter((e) => e.getBoundingClientRect().top > innerHeight + 1).length;
    const preview = [...document.querySelectorAll('.sf-file-preview-said')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().top > innerHeight + 1).length;
    return {spans: spans.length, below, previewBelow: preview, doc: document.documentElement.scrollHeight, window: innerHeight, };
  });
  m.routed = routed;
  note(conf, 'stand', 'record edit «Подробности»: no input said span below the window', m.routed > 20 && m.spans > 0 && m.below === 0, m);
};
let standUp = false;
try { standUp = (await fetch(STAND.replace(/\?.*$/u, ''), {method: 'HEAD'})).ok; } catch { standUp = false; }
const scenes = Object.keys(RUN).filter((s) => (!ONLY.size || ONLY.has(s)) && (s !== 'stand' || standUp));
for (const width of WIDTHS) {
  const touch = width < 768;
  for (const theme of THEMES) {
    for (let load = 1; load <= LOADS; load += 1) {
      const conf = `${width}-${theme}-${load}`;
      const context = await browser.newContext({viewport: {width, height: touch ? 812 : 900}, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, colorScheme: theme, ignoreHTTPSErrors: true});
      await standRoute(context);
      for (const scene of scenes) {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e.message || e)));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        try {
          await page.goto(scene === 'stand' ? `${STAND}${theme === 'dark' ? '&t=dark' : ''}` : `${origin}/?s=${scene}&theme=${theme}`, {waitUntil: 'load'});
          await page.evaluate(() => (document.fonts ? document.fonts.ready : null));
          await page.waitForFunction(() => [...document.querySelectorAll(':not(:defined)')].filter((e) => e.tagName.startsWith('SF-')).length === 0, null, {timeout: 20000}).catch(() => {});
          await settle(page, 400);
          await RUN[scene](page, touch, conf);
        } catch (error) {
          note(conf, scene, 'ran', false, {error: String(error.message || error).slice(0, 300)});
        }
        note(conf, scene, 'no page errors', errors.length === 0, {errors: errors.slice(0, 3)});
        await page.close();
      }
      await context.close();
    }
  }
}
await browser.close();
server.close();

const by = {};
for (const r of results) {
  const key = `${r.scene} | ${r.name}`;
  by[key] = by[key] || {pass: 0, fail: 0};
  by[key][r.ok ? 'pass' : 'fail'] += 1;
}
for (const [key, v] of Object.entries(by)) console.log(`${v.fail ? 'FAIL' : 'ok  '} ${key}: ${v.pass}/${v.pass + v.fail}`);
const passed = results.filter((r) => r.ok).length;
console.log(`gb23-f4: ${passed}/${results.length} checks pass`);
if (failures.length) console.log(failures.slice(0, 40).join('\n'));
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
process.exit(reportOnly || !failures.length ? 0 : 1);
