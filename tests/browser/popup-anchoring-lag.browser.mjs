#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [shots-dir]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// Pair gate C452 (owner decision 2026-11-29, ui-control control/docs-review/
// decisions.md): every Framework popup is moved by the browser (CSS anchor
// positioning) or lives inside the scrolling container; the script engine
// (SF.Position) is only a fallback for browsers without CSS anchoring, and no
// per-frame script moves a popup on scroll. Owner remark R42: on the View list
// a filter window jerked and caught up with its chip while the page scrolled
// (study ui-control control/evidence/2026-11-29-study-framework-performance,
// section 1: float-anchor read a sticky chip row one frame stale, took the
// read for a covered trigger and handed the window to the script until it
// closed, a frame late on every wheel step and several frames under load).
//
// Every popup kind opens on a long page, and the filter window -- sf-popover
// at a chip, as SF.fieldRenderers.filterWindow opens it -- at a chip of a
// sticky chip row inside a scroll area (the study's stand). With a 50 ms load
// on the main thread in every animation frame (as the View table's re-render
// on row hover was), the page or the area is scrolled by real wheel steps
// (8 x 20 px down, 8 x 20 px up, twice). Compositor frames are recorded (CDP
// screencast) with the anchor outlined red and the panel blue, and in every
// frame the panel's distance from its anchor is measured. The gate, per kind:
//
//   - 0 frames off (the distance never differs from the one at rest by more
//     than 1 px) and 0 px off, and the panel is in every frame;
//   - the browser places it: CSS anchoring (position-anchor on the panel)
//     after the opening, all through the scroll (the panel's style watched:
//     no inline left/top in px, the script's mark) and after it;
//   - still open after the scroll, console clean.
//
// Headless Chrome only (the pair route's browser). SF_LAG_LOAD (ms, 50),
// SF_LAG_KINDS (comma separated) narrow a run; SF_LAG_REPORT=1 prints the
// numbers and never fails (the "before" run on a pair that still had the
// script).
import {readFileSync, existsSync, mkdirSync, statSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const shots = process.argv[3] ? resolve(process.argv[3]) : '';
if (shots) mkdirSync(shots, {recursive: true});
const LOAD = Number(process.env.SF_LAG_LOAD ?? 50);
const REPORT = process.env.SF_LAG_REPORT === '1';
const required = ['core/core/js/core.js', 'core/core/css/core.css', 'component/component/tooltip/css/tooltip.css'];
const absent = required.filter((path) => !existsSync(join(out, path)));
if (absent.length) throw new Error(`asset(s) not found under ${out}: ${absent.join(', ')}`);

const CITIES = ['Москва', 'Казань', 'Пермь', 'Самара', 'Омск', 'Уфа'];
const island = (data, attr) => `<script type="application/json" ${attr}>${JSON.stringify(data).replace(/</gu, '\\u003c')}</script>`;

// id -> markup, how it opens, its anchor and its panel. scroll: 'page' (the
// document) or a selector of the scroll area the wheel goes to.
const KINDS = {
  'filter-window': {
    html: `<div id="area" style="block-size:420px;overflow:auto;border:1px solid var(--sf-outline-variant);overscroll-behavior:contain">
      ${'<div style="block-size:30px;border-block-end:1px solid var(--sf-outline-variant)">Сводка</div>'.repeat(3)}
      <div id="chips" style="position:sticky;top:0;z-index:2;display:flex;gap:4px;padding:8px;background:var(--sf-surface-page, Canvas)">
        ${['Состояние', 'Менеджер', 'Город', 'Канал'].map((name, index) => `<button type="button" class="sf-button sf-button--size-1/2 sf-button--tonal" id="chip-${index}">${name}</button>`).join('')}
      </div>
      ${Array.from({length: 120}, (_, index) => `<div style="block-size:30px;border-block-end:1px solid var(--sf-outline-variant)">Заказ №${2000 + index}</div>`).join('')}
    </div>
    <sf-popover id="fw" placement="bottom-start" label="Город" width="256px">
      <div slot="content" id="fw-content" style="padding:8px">${CITIES.map((city) => `<label style="display:block;block-size:28px"><input type="checkbox"> ${city}</label>`).join('')}</div>
    </sf-popover>`,
    tags: ['sf-popover'],
    open: (page) => page.evaluate(() => {
      const popover = document.getElementById('fw');
      popover.anchor = document.getElementById('chip-2');
      popover.show();
    }),
    anchor: '#chip-2',
    panel: '#fw-content',
    scroll: '#area',
  },
  popover: {
    html: `<sf-popover id="p" placement="bottom-start" label="Уведомления" width="320px">
      <button slot="trigger" id="p-trigger" type="button" style="inline-size:120px">Уведомления</button>
      <div slot="content" id="p-content" style="padding:8px">Панель шириной 320px</div></sf-popover>`,
    tags: ['sf-popover'],
    open: (page) => page.click('#p-trigger'),
    anchor: '#p-trigger',
    panel: '#p-content',
  },
  dropdown: {
    html: `<sf-dropdown id="dropdown" label="Город" value="kazan" style="inline-size:280px">
      ${CITIES.map((city, index) => `<sf-list-item value="c${index}" text="${city}"></sf-list-item>`).join('')}</sf-dropdown>`,
    tags: ['sf-dropdown'],
    open: (page) => page.click('#dropdown .sf-dropdown-field'),
    anchor: '#dropdown .sf-dropdown-field',
    panel: () => document.querySelector('#dropdown .sf-dropdown')?.__sfDropdownPortalList,
  },
  datepicker: {
    html: '<sf-input-date id="date" label="Дата" value="2026-09-15" style="inline-size:280px"></sf-input-date>',
    tags: ['sf-input-date'],
    open: (page) => page.click('#date input'),
    anchor: '#date .sf-input-field',
    panel: '#date .sf-datepicker',
  },
  country: {
    html: '<sf-input-country id="country" label="Телефон" value="+7 999 123-45-67" style="inline-size:280px"></sf-input-country>',
    tags: ['sf-input-country'],
    open: (page) => page.click('#country .sf-country-code-left'),
    anchor: '#country .sf-country-code-field',
    panel: '#country .sf-country-code-list',
  },
  lookup: {
    html: `<sf-input-lookup id="lookup" label="Сотрудник" name="person" style="inline-size:280px">${island({options: CITIES.map((city, index) => ({value: `u${index}`, label: city}))}, 'data-sf-lookup')}</sf-input-lookup>`,
    tags: ['sf-input-lookup'],
    open: async (page) => {
      await page.click('#lookup .sf-lookup-input');
      await page.keyboard.type('а');
    },
    anchor: '#lookup .sf-lookup-frame',
    panel: '#lookup .sf-lookup-panel',
  },
  color: {
    html: '<sf-input-color id="color" name="c" label="Фирменный цвет" value="#1d9367" style="inline-size:280px"></sf-input-color>',
    tags: ['sf-input-color'],
    open: (page) => page.evaluate(() => document.getElementById('color').openPicker({view: 'own'})),
    anchor: '#color :is(.sf-color-frame, .sf-color-dot)',
    panel: '#color .sf-color-window',
  },
  tooltip: {
    html: `<span class="sf-tooltip-anchor" id="tooltip">
      <button id="tooltip-button" class="sf-icon-button sf-icon-button--size-1" type="button" data-tooltip="tooltip-tip" aria-label="Перетащить" style="inline-size:40px;block-size:40px">i</button>
      <span id="tooltip-tip" class="sf-tooltip sf-tooltip--dark sf-tooltip--size-1 sf-tooltip--arrow-top-center" hidden>
        <span class="sf-tooltip-content"><span class="sf-tooltip-text">Перетащить блок</span><span class="sf-tooltip-tail"></span></span>
      </span></span>`,
    tags: [],
    ready: '#tooltip-tip[role="tooltip"]',
    open: (page) => page.focus('#tooltip-button'),
    anchor: '#tooltip-button',
    panel: '#tooltip-tip',
  },
  help: {
    html: '<sf-help-mark id="help" label="Подробнее" text="Уникальное имя модуля латиницей." placement="bottom"></sf-help-mark>',
    tags: ['sf-help-mark'],
    open: (page) => page.click('#help .sf-help-mark-button'),
    anchor: '#help .sf-help-mark-button > button',
    panel: '#help .sf-help-mark-panel',
  },
  'context-menu': {
    html: `<button id="menu-button" type="button" style="block-size:40px">Действия</button>
      <sf-menu-context id="menu" popup aria-label="Действия" entries='[{"id":"edit","text":"Изменить"},{"id":"copy","text":"Копировать"},{"id":"delete","text":"Удалить"}]'></sf-menu-context>`,
    tags: ['sf-menu-context'],
    open: (page) => page.evaluate(() => document.getElementById('menu').openFor(document.getElementById('menu-button'), {focus: 'first'})),
    anchor: '#menu-button',
    panel: '#menu > .sf-context-menu',
  },
  menu: {
    html: `<sf-menu id="flyout" label="Разделы" orientation="horizontal" open-on="click"
      items='[{"id":"about","label":"О компании","href":"#about"},{"id":"catalog","label":"Каталог","children":[{"id":"solutions","label":"Решения","href":"#solutions"},{"id":"products","label":"Продукты","href":"#products"}]}]'></sf-menu>`,
    tags: ['sf-menu'],
    ready: '#flyout [data-sf-menu-item="catalog"]',
    open: (page) => page.click('#flyout [data-sf-menu-item="catalog"] > :is(a, button, .sf-menu-link, .sf-menu-item-link)'),
    anchor: '#flyout [data-sf-menu-item="catalog"]',
    panel: '#flyout [data-sf-menu-item="catalog"] > ul.sf-menu',
  },
  profile: {
    html: '<div style="inline-size:260px"><sf-profile-picker id="profile" label="Профиль" resettable></sf-profile-picker></div>',
    tags: ['sf-profile-picker'],
    open: (page) => page.click('#profile .sf-profile-picker-trigger > button'),
    anchor: '#profile .sf-profile-picker-trigger > button',
    panel: '#profile .sf-profile-picker-panel',
  },
  settings: {
    html: `<sf-settings id="settings" look="panel" label="Настройки чтения" reset-label="Как было"><sf-button-icon id="settings-open" icon="tune" aria-label="Настройки чтения"></sf-button-icon>${island({items: [
      {id: 'size', type: 'choice', text: 'Размер текста', value: 'm', options: [{id: 's', text: 'Мелкий'}, {id: 'm', text: 'Обычный'}, {id: 'l', text: 'Крупный'}]},
      {id: 'hyphens', type: 'switch', text: 'Переносы', value: false}]}, 'data-sf-settings')}</sf-settings>`,
    tags: ['sf-settings'],
    open: (page) => page.click('#settings-open > button'),
    anchor: '#settings-open > button',
    panel: '#settings > .sf-settings-parts > .sf-settings-panel',
  },
};

const failures = [];
const note = (detail) => failures.push(detail);
const results = {};

const serve = (page, body, theme) => page.route('http://probe.test/**', (route) => {
  const url = new URL(route.request().url());
  if (url.pathname === '/') {
    return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">
      <link rel="stylesheet" href="/distr/core/css/core.css">
      <link rel="stylesheet" href="/distr/component/tooltip/css/tooltip.css">
      <link rel="stylesheet" href="/distr/component/buttons/css/buttons.min.css">
      <script>window.sfPath = '/distr/'; window.sfSmartPath = '/distr/'; window.SF_BOOT_CONFIG = {cacheVersion: 'lag', preloader: {enabled: false}, icons: {enabled: false}, theme: false};</script></head>
      <body style="margin:0;background:var(--sf-surface-page, Canvas)">
      <header style="block-size:300px"></header>
      <main style="margin-inline-start:320px;padding:4px;inline-size:600px">${body}</main>
      <div style="block-size:2400px"></div>
      <script src="/distr/core/js/core.js"></script></body></html>`});
  }
  if (url.pathname === '/favicon.ico') return route.fulfill({status: 204, body: ''});
  const [product, ...rest] = url.pathname.replace(/^\/distr\//u, '').split('/');
  const file = product === 'rule' ? join(out, 'core', 'rule', ...rest) : join(out, product, product, ...rest);
  const type = file.endsWith('.css') ? 'text/css; charset=utf-8' : file.endsWith('.json') ? 'application/json; charset=utf-8'
    : file.endsWith('.woff2') ? 'font/woff2' : 'text/javascript; charset=utf-8';
  return existsSync(file) && statSync(file).isFile() ? route.fulfill({status: 200, contentType: type, body: readFileSync(file)}) : route.fulfill({status: 404, body: ''});
});

const find = (selector) => (typeof selector === 'function' ? `(${selector.toString()})()` : `document.querySelector(${JSON.stringify(selector)})`);

const browser = await chromium.launch();
try {
  for (const [kind, spec] of Object.entries(KINDS).filter(([name]) => !process.env.SF_LAG_KINDS || process.env.SF_LAG_KINDS.split(',').includes(name))) {
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await serve(page, spec.html, 'light');
    await page.goto('http://probe.test/');
    try {
      if (spec.tags.length) await page.waitForFunction((tags) => tags.every((tag) => customElements.get(tag)), spec.tags, {timeout: 20000});
      if (spec.ready) await page.waitForSelector(spec.ready, {timeout: 20000, state: 'attached'});
    } catch {
      note({kind, case: 'renders', errors});
      await context.close();
      continue;
    }
    await page.waitForTimeout(600);
    await spec.open(page);
    await page.waitForTimeout(500);
    const state = (where) => page.evaluate(({anchor, panel}) => {
      const a = (0, eval)(anchor);
      const p = (0, eval)(panel);
      if (!a || !p) return {found: false, anchor: Boolean(a), panel: Boolean(p)};
      const ar = a.getBoundingClientRect();
      const pr = p.getBoundingClientRect();
      return {found: true, shown: pr.width > 0 && pr.height > 0 && getComputedStyle(p).visibility !== 'hidden',
        css: Boolean(p.style.getPropertyValue('position-anchor')), left: p.style.left, top: p.style.top,
        anchor: [ar.left, ar.top, ar.width, ar.height].map(Math.round), panel: [pr.left, pr.top, pr.width, pr.height].map(Math.round)};
    }, {anchor: find(spec.anchor), panel: find(spec.panel)}).then((value) => ({where, ...value}));
    const opened = await state('opened');
    if (!opened.found || !opened.shown) {
      note({kind, case: 'opens', opened, errors});
      await context.close();
      continue;
    }
    // The marks, the load and the watch on the panel's style.
    await page.evaluate(({anchor, panel, load}) => {
      const a = (0, eval)(anchor);
      const p = (0, eval)(panel);
      a.style.setProperty('outline', '3px solid rgb(255, 0, 0)', 'important');
      a.style.setProperty('outline-offset', '0px', 'important');
      p.style.setProperty('outline', '3px solid rgb(0, 0, 255)', 'important');
      p.style.setProperty('outline-offset', '0px', 'important');
      window.__script = [];
      new MutationObserver(() => {
        if (!p.style.getPropertyValue('position-anchor') && /px$/u.test(p.style.left || '')) window.__script.push(p.style.left);
      }).observe(p, {attributes: true, attributeFilter: ['style']});
      if (load > 0) {
        const busy = () => {
          const start = performance.now();
          while (performance.now() - start < load) { /* the page is busy */ }
          requestAnimationFrame(busy);
        };
        requestAnimationFrame(busy);
      }
    }, {anchor: find(spec.anchor), panel: find(spec.panel), load: LOAD});
    await page.waitForTimeout(300);
    const columns = await page.evaluate(({anchor, panel}) => {
      const a = (0, eval)(anchor).getBoundingClientRect();
      const p = (0, eval)(panel).getBoundingClientRect();
      return {anchor: Math.round(a.left + a.width / 2), panel: Math.round(p.left + Math.min(16, p.width / 2))};
    }, {anchor: find(spec.anchor), panel: find(spec.panel)});
    // The wheel goes to the scroll area, or to the page aside from the popup.
    if (spec.scroll) {
      const area = await page.locator(spec.scroll).boundingBox();
      await page.mouse.move(area.x + 40, area.y + area.height - 30);
    } else {
      await page.mouse.move(40, 860);
    }
    const cdp = await context.newCDPSession(page);
    const frames = [];
    cdp.on('Page.screencastFrame', (frame) => {
      frames.push(frame.data);
      cdp.send('Page.screencastFrameAck', {sessionId: frame.sessionId}).catch(() => {});
    });
    await cdp.send('Page.startScreencast', {format: 'png', everyNthFrame: 1});
    await page.waitForTimeout(300);
    for (let round = 0; round < 2; round += 1) {
      for (let step = 0; step < 8; step += 1) { await page.mouse.wheel(0, 20); await page.waitForTimeout(16); }
      for (let step = 0; step < 8; step += 1) { await page.mouse.wheel(0, -20); await page.waitForTimeout(16); }
    }
    await page.waitForTimeout(700);
    await cdp.send('Page.stopScreencast');
    const measured = await page.evaluate(async ({frames, columns}) => {
      const rows = [];
      for (const data of frames) {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const first = (x, test) => {
          const pixels = context.getImageData(Math.min(image.width - 1, x), 0, 1, image.height).data;
          for (let y = 0; y < image.height; y += 1) if (test(pixels[y * 4], pixels[y * 4 + 1], pixels[y * 4 + 2])) return y;
          return null;
        };
        const red = first(columns.anchor, (r, g, b) => r > 220 && g < 40 && b < 40);
        const blue = first(columns.panel, (r, g, b) => b > 220 && r < 40 && g < 40);
        rows.push(red === null || blue === null ? null : blue - red);
      }
      return rows;
    }, {frames, columns});
    const scale = 1;
    const seen = measured.filter((value) => value !== null);
    const rest = seen.length ? seen.slice().sort((x, y) => x - y)[seen.length >> 1] : null;
    const off = seen.map((value) => Math.abs(value - rest) * scale);
    const after = await state('after');
    const script = await page.evaluate(() => window.__script.length);
    const result = {
      frames: measured.length, measured: seen.length, missing: measured.length - seen.length,
      framesOff: off.filter((value) => value > 1).length, maxPx: off.length ? Math.max(...off) : null,
      engineOpened: opened.css ? 'css' : 'script', engineAfter: after.css ? 'css' : 'script', scriptWrites: script,
      openAfter: Boolean(after.found && after.shown), errors: errors.length,
    };
    results[kind] = result;
    console.log(JSON.stringify({kind, load: LOAD, ...result, ...(REPORT ? {series: measured} : {})}));
    if (shots) await page.screenshot({path: join(shots, `lag-${kind}.png`)});
    if (!REPORT) {
      if (result.framesOff || result.maxPx) note({kind, case: '0 frames and 0 px off its anchor while scrolling', result});
      if (result.missing) note({kind, case: 'the panel and its anchor in every frame', result});
      if (result.engineOpened !== 'css' || result.engineAfter !== 'css' || result.scriptWrites) note({kind, case: 'placed by the browser (CSS anchoring), no script fallback', result});
      if (!result.openAfter) note({kind, case: 'still open after the scroll', after});
      if (errors.length) note({kind, case: 'console clean', errors});
    }
    await context.close();
  }
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(JSON.stringify({failures}, null, 1));
  process.exit(1);
}
console.log(`POPUP_ANCHORING_LAG_OK ${Object.keys(results).length} kinds, load ${LOAD} ms per frame`);
