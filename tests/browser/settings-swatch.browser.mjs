#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [screenshot folder]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// sf-settings 1.13.0 (group build 22; owner remark 2026-11-28 via DEV,
// msg-c13782cf26484519b8da): a choice's option carries swatch -- one CSS
// colour or {light, dark} -- drawn as a circle before its name. On the built
// bytes with the real Loader, by real presses, in the drill, rows and panel
// looks at 1440, 768 and 390, light and dark:
//
// - the circles stand where the options say: {light, dark} paints the
//   theme's colour, one colour paints itself, an icon with a swatch shows
//   the circle, an invalid swatch shows the option's icon (drill, rows) or
//   keeps the circle's place empty (panel);
// - each circle is decorative (aria-hidden) and the option keeps its name;
// - the ring is the outline hairline (--sf-outline-variant, 1 px);
// - geometry: the circle is the icon's place less a quarter step, square;
//   in the drill level it shares the icons' lead column (its centre on the
//   icon's); its centre is on the label's line centre; in the panel the
//   names of rows with and without a circle start on one line;
// - the theme switched while the popup is open repaints {light, dark} at
//   once and the popup stays open;
// - a press on an option chooses it (the value is its id);
// - no page errors, no 404, no sideways scroll.
//
// sf-settings 1.13.1 (GB22 integration; DEV msg-bac72305d4b442618943,
// Docara reader preferences): the panel look draws option icons and setting
// icons in the circle's slot. The panel in an sf-modal window, opened by a
// press, with the theme choice {system: computer, light: light_mode, dark:
// dark_mode} under a setting icon, an accent list mixing circles, an icon and
// a row with neither, and switches with and without an icon, at 1440, 768 and
// 390, light and dark: every icon stands in the slot (the row's line square)
// on the label's line, a list's names start on one line with and without
// icon or circle, the icons and circles of all lists share one column, the
// label's icon stands in that column and keeps the label's height, the icon
// is a step paler than its name and the chosen row's ink, and presses on an
// option and a switch work.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync} from 'node:fs';
import {extname, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = process.argv[2];
const shots = process.argv[3] || '';
if (shots) mkdirSync(shots, {recursive: true});
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};
const pages = new Map();
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (pages.has(path)) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(pages.get(path));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  const type = types[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const BLUE = {light: '#2563eb', dark: '#93c5fd'};
const RGB = {'#2563eb': 'rgb(37, 99, 235)', '#93c5fd': 'rgb(147, 197, 253)', '#16a34a': 'rgb(22, 163, 74)', '#dc2626': 'rgb(220, 38, 38)'};
const OPTIONS = [
  {id: 'blue', text: 'Синий', swatch: BLUE},
  {id: 'green', text: 'Зелёный', swatch: '#16a34a'},
  {id: 'red', text: 'Красный', icon: 'palette', swatch: '#dc2626'},
  {id: 'odd', text: 'Другой', icon: 'tune', swatch: 'red; background: url(x)'},
];
const ITEMS = [
  {id: 'theme', type: 'choice', text: 'Тема', value: 'light', options: [{id: 'light', text: 'Светлая', icon: 'light_mode'}, {id: 'dark', text: 'Тёмная', icon: 'dark_mode'}]},
  {id: 'accent', type: 'choice', text: 'Акцент', value: 'blue', options: OPTIONS},
];
// The rows look draws a choice beside its name only when its options fit
// there (C176 (3)): the accent with its three circles alone.
const ROWS_ITEMS = [{id: 'accent', type: 'choice', text: 'Акцент', value: 'blue', options: OPTIONS.slice(0, 3)}];
const island = (items) => `<script type="application/json" data-sf-settings>${JSON.stringify({items}).replace(/</gu, '\\u003c')}</script>`;
const LOOKS = ['drill', 'rows', 'panel'];
// The panel in a page's window (Docara reader preferences, DEV msg-bac72305).
const ICON_ITEMS = [
  {id: 'theme', type: 'choice', text: 'Тема', icon: 'contrast', value: 'system', options: [
    {id: 'system', text: 'Как в системе', icon: 'computer'}, {id: 'light', text: 'Светлая', icon: 'light_mode'}, {id: 'dark', text: 'Тёмная', icon: 'dark_mode'}]},
  {id: 'accent', type: 'choice', text: 'Акцент', value: 'blue', options: [
    {id: 'blue', text: 'Синий', swatch: BLUE}, {id: 'own', text: 'Свой', icon: 'tune'}, {id: 'plain', text: 'Обычный'}]},
  {id: 'size', type: 'choice', text: 'Размер текста', value: 'm', options: [{id: 's', text: 'Мелкий'}, {id: 'm', text: 'Обычный'}]},
  {id: 'hyphens', type: 'switch', text: 'Переносы', icon: 'wrap_text', value: false},
  {id: 'large', type: 'switch', text: 'Крупный шрифт', value: false},
];

const head = (theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>body{margin:0;background:var(--sf-surface);color:var(--sf-on-surface);font-family:var(--sf-font-family, system-ui)}main{padding:16px;display:flex;flex-direction:column;gap:16px;align-items:flex-start;box-sizing:border-box}</style></head>`;
for (const look of LOOKS) {
  for (const theme of ['light', 'dark']) {
    pages.set(`/${look}-${theme}`, `${head(theme)}<body><main>
<sf-settings id="s" look="${look}" label="Настройки чтения"><sf-button-icon id="open" icon="tune" aria-label="Настройки чтения"></sf-button-icon>${island(look === 'rows' ? ROWS_ITEMS : ITEMS)}</sf-settings>
<p>После</p></main>
<script>window.__changed=[];document.addEventListener('sf-settings-changed',(e)=>window.__changed.push(e.detail));</script></body></html>`);
  }
}

for (const theme of ['light', 'dark']) {
  pages.set(`/icons-modal-${theme}`, `${head(theme)}<body><main>
<button id="open-win" type="button" data-sf-modal-open="win">Настройки чтения</button>
<sf-modal modal-id="win" show-header="false" show-footer="false"><div slot="content"><sf-settings id="m" look="panel" label="Настройки чтения" close-label="Закрыть">${island(ICON_ITEMS)}</sf-settings></div></sf-modal>
<p>После</p></main>
<script>window.__changed=[];document.addEventListener('sf-settings-changed',(e)=>window.__changed.push(e.detail));</script></body></html>`);
}

if (process.env.PROBE_SERVE_ONLY) {
  console.log(`serving ${base}/<look>-<theme>: ${[...pages.keys()].join(' ')}`);
  await new Promise(() => {});
}

const results = [];
const ok = (name, pass, detail = '') => { results.push({name, pass: Boolean(pass), detail}); };
const browser = await chromium.launch();

async function newTab({width, theme}) {
  const context = await browser.newContext({viewport: {width, height: 900}, locale: 'ru-RU', colorScheme: theme, reducedMotion: 'reduce'});
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  tab.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${new URL(r.url()).pathname}`); });
  return {context, tab, errors};
}

async function load(tab, url) {
  await tab.goto(url);
  await tab.waitForFunction(() => customElements.get('sf-settings') && document.querySelector('#open button'), null, {timeout: 30000});
  await tab.waitForLoadState('networkidle', {timeout: 15000}).catch(() => null);
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(300);
}

// The option rows of the accent choice as each look draws them: the menu's
// (drill level rows, rows-look quiet options) anywhere in the document (a
// popup may stand in a portal), or the panel's rows.
const COLLECT = (look) => {
  // The ring's colour and the ladder's sizes where the rows stand: the outline
  // hairline, the row's line (the icon's place) and the quarter step.
  const REFS = (host, line) => {
    const ring = document.createElement('span');
    ring.style.cssText = 'position:absolute;box-sizing:content-box;border:1px solid var(--sf-outline-variant)';
    const size = document.createElement('span');
    size.style.cssText = `position:absolute;display:block;box-sizing:content-box;padding:0;border:0;inline-size:var(${line});block-size:var(--sf-space-1\\/4)`;
    host.append(ring, size);
    const out = {ring: getComputedStyle(ring).borderTopColor, line: size.getBoundingClientRect().width, quarter: size.getBoundingClientRect().height};
    ring.remove(); size.remove();
    return out;
  };
  const visible = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const box = (el) => { const r = el.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2}; };
  const names = {blue: 'Синий', green: 'Зелёный', red: 'Красный', odd: 'Другой'};
  const rows = {};
  if (look === 'panel') {
    for (const id of Object.keys(names)) {
      const main = document.querySelector(`#s .sf-settings-row-main[data-sf-setting="accent"][data-sf-option="${id}"]`);
      if (!visible(main)) continue;
      const swatch = main.querySelector('.sf-settings-row-swatch');
      const place = main.querySelector('.sf-settings-row-swatch-place');
      const label = main.querySelector('.sf-settings-row-label');
      rows[id] = {name: label.textContent.trim(), role: main.getAttribute('role'), checked: main.getAttribute('aria-checked'),
        swatch: swatch && {box: box(swatch), hidden: swatch.getAttribute('aria-hidden'), bg: getComputedStyle(swatch).backgroundColor, ring: getComputedStyle(swatch).borderTopColor, ringWidth: getComputedStyle(swatch).borderTopWidth, styleAttr: swatch.getAttribute('style') || ''},
        place: place && box(place), icon: Boolean(main.querySelector('.sf-icon')),
        slot: main.querySelector('.sf-settings-row-icon') && {box: box(main.querySelector('.sf-settings-row-icon')), text: main.querySelector('.sf-settings-row-icon').textContent.trim()},
        label: box(label), lineHeight: parseFloat(getComputedStyle(label).lineHeight)};
    }
    const panel = document.querySelector('#s .sf-settings-panel');
    return {rows, refs: REFS(panel, '--sf-settings-panel--line')};
  }
  const items = [...document.querySelectorAll('.sf-context-menu-item')].filter(visible);
  for (const [id, name] of Object.entries(names)) {
    const row = items.find((el) => (el.getAttribute('aria-label') ?? '').trim() === name || el.querySelector('.sf-context-menu-item-label')?.textContent.trim() === name);
    if (!row) continue;
    const swatch = row.querySelector('.sf-context-menu-item-swatch');
    const icon = row.querySelector('.sf-icon');
    const label = row.querySelector('.sf-context-menu-item-label');
    rows[id] = {name: (label?.textContent ?? row.getAttribute('aria-label') ?? '').trim(), role: row.getAttribute('role'), checked: row.getAttribute('aria-checked'),
      tooltip: row.dataset.tooltip ? document.getElementById(row.dataset.tooltip)?.textContent.trim() ?? '' : '',
      swatch: swatch && {box: box(swatch), hidden: swatch.getAttribute('aria-hidden'), bg: getComputedStyle(swatch).backgroundColor, ring: getComputedStyle(swatch).borderTopColor, ringWidth: getComputedStyle(swatch).borderTopWidth, styleAttr: swatch.getAttribute('style') || ''},
      icon: icon && {box: box(icon), text: icon.textContent.trim()},
      label: label && box(label), lineHeight: label ? parseFloat(getComputedStyle(label).lineHeight) : null, row: box(row)};
  }
  // The theme row's icons: the icon place the circles stand beside (rows look).
  const themeIcons = items.filter((el) => ['Светлая', 'Тёмная'].includes((el.getAttribute('aria-label') ?? '').trim())).map((el) => el.querySelector('.sf-icon')).filter(Boolean).map(box);
  const accentName = [...document.querySelectorAll('.sf-context-menu-item-label')].find((el) => visible(el) && el.textContent.trim() === 'Акцент');
  const accentLabel = accentName ? box(accentName) : null;
  return {rows, refs: REFS(items[0] ?? document.body, '--sf-context-menu--line'), themeIcons, accentLabel};
};

const openState = () => {
  const s = document.getElementById('s');
  const panel = s.querySelector('.sf-settings-panel');
  if (panel) return !panel.hidden && panel.getBoundingClientRect().width > 0;
  return [...document.querySelectorAll('.sf-context-menu-item')].some((el) => el.getClientRects().length > 0);
};

// Opens the popup by a press on the trigger; the drill look then presses the accent row.
async function open(tab, look) {
  await tab.click('#open button');
  await tab.waitForFunction(openState, null, {timeout: 15000});
  await tab.waitForTimeout(400);
  if (look === 'drill') {
    const row = tab.locator('.sf-context-menu-item', {hasText: 'Акцент'}).filter({visible: true}).first();
    await row.click();
    await tab.waitForFunction(() => [...document.querySelectorAll('.sf-context-menu-item')].some((el) => el.getClientRects().length > 0 && el.textContent.includes('Зелёный')), null, {timeout: 10000});
    await tab.waitForTimeout(400);
  }
}

const near = (a, b, d = 0.75) => a !== null && b !== null && Math.abs(a - b) <= d;

function check(label, look, theme, m) {
  const {rows, refs} = m;
  const want = {blue: RGB[theme === 'dark' ? BLUE.dark : BLUE.light], green: RGB['#16a34a'], red: RGB['#dc2626']};
  ok(`${label}: ${look === 'rows' ? 'three' : 'four'} options drawn`, Object.keys(rows).length === (look === 'rows' ? 3 : 4), JSON.stringify(Object.keys(rows)));
  for (const id of ['blue', 'green', 'red']) {
    const row = rows[id];
    ok(`${label}: ${id} draws its circle in ${theme === 'dark' && id === 'blue' ? 'the dark' : 'its'} colour`, row?.swatch && row.swatch.bg === want[id], JSON.stringify(row?.swatch));
    ok(`${label}: ${id}'s circle is decorative, the option keeps its name`, row?.swatch?.hidden === 'true' && row.name, JSON.stringify({name: row?.name, hidden: row?.swatch?.hidden}));
    ok(`${label}: ${id}'s ring is the outline hairline`, row?.swatch && row.swatch.ring === refs.ring && row.swatch.ringWidth === '1px', JSON.stringify({ring: row?.swatch?.ring, want: refs.ring, width: row?.swatch?.ringWidth}));
    const size = refs.line - refs.quarter;
    ok(`${label}: ${id}'s circle is the icon place less a quarter step (${size}), square`, row?.swatch && near(row.swatch.box.w, size, 0.5) && near(row.swatch.box.h, size, 0.5), JSON.stringify({box: row?.swatch?.box, refs}));
    if (row?.label) ok(`${label}: ${id}'s circle stands on the label's line (centres)`, row.swatch && near(row.swatch.box.cy, row.label.y + row.lineHeight / 2), JSON.stringify({swatch: row.swatch?.box, label: row.label, line: row.lineHeight}));
    if (look !== 'panel') ok(`${label}: ${id}'s colour is set on the circle as a custom property (no other declaration)`, row?.swatch && /^--sf-context-menu-swatch: [^;]+;?$/u.test(row.swatch.styleAttr.trim()), row?.swatch?.styleAttr);
    else ok(`${label}: ${id}'s colour is set on the circle as a custom property (no other declaration)`, row?.swatch && /^--sf-settings-row--swatch: [^;]+;?$/u.test(row.swatch.styleAttr.trim()), row?.swatch?.styleAttr);
  }
  if (look === 'panel') {
    ok(`${label}: red (icon and swatch) shows the circle, no icon`, rows.red?.swatch && !rows.red.icon, JSON.stringify(rows.red));
    // 1.13.1: an invalid swatch shows the option's icon in the circle's slot, as the drill look does.
    ok(`${label}: odd (an invalid swatch) draws no circle and shows its icon in the circle's slot`, rows.odd && !rows.odd.swatch && rows.odd.slot?.text === 'tune' && near(rows.odd.slot.box.w, refs.line, 0.5)
      && ['blue', 'green', 'red'].every((id) => near(rows[id]?.swatch?.box.cx, rows.odd.slot.box.cx)), JSON.stringify(rows.odd));
    const starts = Object.values(rows).map((row) => Math.round(row.label.x * 2) / 2);
    ok(`${label}: the names start on one line`, new Set(starts).size === 1, JSON.stringify(starts));
  } else {
    ok(`${label}: red (icon and swatch) shows the circle, no icon`, rows.red?.swatch && !rows.red.icon, JSON.stringify(rows.red));
    if (look === 'drill') ok(`${label}: odd (an invalid swatch) shows its icon, no circle`, rows.odd && !rows.odd.swatch && rows.odd.icon?.text === 'tune', JSON.stringify(rows.odd));
    if (look === 'drill') {
      ok(`${label}: the circles share the icons' lead column (centre on the icon's)`, ['blue', 'green', 'red'].every((id) => near(rows[id]?.swatch?.box.cx, rows.odd?.icon?.box.cx)), JSON.stringify(['blue', 'green', 'red', 'odd'].map((id) => rows[id]?.swatch?.box.cx ?? rows[id]?.icon?.box.cx)));
      ok(`${label}: the names start on one line`, new Set(Object.values(rows).map((row) => Math.round(row.label.x * 2) / 2)).size === 1, JSON.stringify(Object.values(rows).map((row) => row.label?.x)));
      ok(`${label}: the circle and the icon stand on the same line centre`, near(rows.blue?.swatch?.box.cy - rows.blue?.row.cy, rows.odd?.icon?.box.cy - rows.odd?.row.cy), JSON.stringify({blue: rows.blue?.swatch?.box, odd: rows.odd?.icon?.box}));
    } else {
      // rows: the circle alone in a quiet option; its name is the option's label and its tooltip.
      ok(`${label}: each quiet option names itself (aria-label and tooltip)`, ['blue', 'green', 'red'].every((id) => rows[id]?.name && rows[id]?.tooltip === rows[id].name), JSON.stringify(['blue', 'green', 'red'].map((id) => [rows[id]?.name, rows[id]?.tooltip])));
      ok(`${label}: each circle stands in the middle of its quiet option`, ['blue', 'green', 'red'].every((id) => near(rows[id]?.swatch?.box.cy, rows[id]?.row.cy) && near(rows[id]?.swatch?.box.cx, rows[id]?.row.cx)), JSON.stringify(['blue', 'green', 'red'].map((id) => [rows[id]?.swatch?.box, rows[id]?.row])));
      const name = m.accentLabel;
      ok(`${label}: the circles stand on the line of the setting's name (centres)`, name && ['blue', 'green', 'red'].every((id) => near(rows[id]?.swatch?.box.cy, name.cy, 1)), JSON.stringify({name, blue: rows.blue?.swatch?.box}));
    }
  }
  ok(`${label}: the chosen option is blue`, rows.blue?.checked === 'true', JSON.stringify(rows.blue?.checked));
}

for (const width of [1440, 768, 390]) {
  for (const theme of ['light', 'dark']) {
    for (const look of LOOKS) {
      const label = `${look} ${width} ${theme}`;
      const {context, tab, errors} = await newTab({width, theme});
      try {
        await load(tab, `${base}/${look}-${theme}`);
        await open(tab, look);
        const m = await tab.evaluate(COLLECT, look);
        check(label, look, theme, m);
        if (shots && (width !== 768)) await tab.screenshot({path: join(shots, `${look}-${width}-${theme}.png`)});
        // The theme switched while open: {light, dark} repaints, the popup stays.
        const other = theme === 'light' ? 'dark' : 'light';
        await tab.evaluate((t) => { document.documentElement.classList.remove('theme-light', 'theme-dark'); document.documentElement.classList.add(`theme-${t}`); }, other);
        await tab.waitForTimeout(200);
        const after = await tab.evaluate(COLLECT, look);
        const still = await tab.evaluate(openState);
        ok(`${label}: switched to ${other} while open, blue repaints at once (${RGB[BLUE[other]]}) and the popup stays open`, still && after.rows.blue?.swatch?.bg === RGB[BLUE[other]], JSON.stringify({still, bg: after.rows.blue?.swatch?.bg}));
        ok(`${label}: switched to ${other}, the ring follows the outline hairline`, after.rows.blue?.swatch?.ring === after.refs.ring, JSON.stringify({ring: after.rows.blue?.swatch?.ring, want: after.refs.ring}));
        await tab.evaluate((t) => { document.documentElement.classList.remove('theme-light', 'theme-dark'); document.documentElement.classList.add(`theme-${t}`); }, theme);
        await tab.waitForTimeout(200);
        // A real press on green chooses it.
        if (look === 'panel') await tab.click('#s .sf-settings-row-main[data-sf-setting="accent"][data-sf-option="green"]');
        else if (look === 'rows') await tab.locator('.sf-context-menu-choice-option[aria-label="Зелёный"]').filter({visible: true}).first().click();
        else await tab.locator('.sf-context-menu-item', {hasText: 'Зелёный'}).filter({visible: true}).first().click();
        await tab.waitForTimeout(400);
        const chosen = await tab.evaluate(() => ({value: document.getElementById('s').values?.accent, changed: window.__changed.map((d) => d && (d.value ?? d.id))}));
        ok(`${label}: a press on green chooses it (value green, changed sent)`, chosen.value === 'green' && chosen.changed.length >= 1, JSON.stringify(chosen));
        const sideways = await tab.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
        ok(`${label}: no sideways scroll`, !sideways);
        ok(`${label}: no page errors, no 404`, !errors.length, errors.join(' | '));
      } catch (error) {
        ok(`${label}: the case ran to its end`, false, error.message.split('\n')[0]);
      }
      await context.close();
    }
  }
}

// ── the panel in an sf-modal window: option and setting icons (1.13.1) ──
const ICONS = () => {
  const panel = document.querySelector('#m .sf-settings-panel');
  const visible = (el) => el && el.getClientRects().length > 0;
  const box = (el) => { const r = el.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2}; };
  const ref = (css) => { const el = document.createElement('span'); el.style.cssText = css; panel.append(el); const out = el; return out; };
  const lineEl = ref('position:absolute;display:block;inline-size:var(--sf-settings-panel--line);block-size:var(--sf-text-height-1\\/2)');
  const variant = ref('position:absolute;color:var(--sf-on-surface-variant)');
  const onChosen = ref('position:absolute;color:var(--sf-on-primary-container)');
  const refs = {line: box(lineEl).w, labelLine: box(lineEl).h, variant: getComputedStyle(variant).color, chosen: getComputedStyle(onChosen).color};
  lineEl.remove(); variant.remove(); onChosen.remove();
  const rows = {};
  for (const main of panel.querySelectorAll('.sf-settings-row-main')) {
    if (!visible(main)) continue;
    const key = `${main.dataset.sfSetting}:${main.dataset.sfOption ?? ''}`;
    const slotEl = main.querySelector('.sf-settings-row-icon');
    const glyph = slotEl?.querySelector('.sf-icon');
    const swatch = main.querySelector('.sf-settings-row-swatch');
    const place = main.querySelector('.sf-settings-row-swatch-place');
    const label = main.querySelector('.sf-settings-row-label');
    rows[key] = {setting: main.dataset.sfSetting, checked: main.getAttribute('aria-checked'), name: label.textContent.trim(),
      slot: slotEl && {box: box(slotEl), text: slotEl.textContent.trim(), hidden: slotEl.getAttribute('aria-hidden'), color: getComputedStyle(glyph).color, glyph: box(glyph)},
      swatch: swatch && box(swatch), place: place && box(place), label: box(label), line: parseFloat(getComputedStyle(label).lineHeight)};
  }
  const labels = {};
  for (const el of panel.querySelectorAll('.sf-settings-panel-label')) {
    if (!visible(el)) continue;
    const icon = el.querySelector('.sf-settings-panel-label-icon');
    const range = document.createRange();
    const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    let textBox = null;
    if (text) { range.selectNodeContents(text); const r = range.getBoundingClientRect(); textBox = {x: r.x, w: r.width}; }
    labels[el.textContent.trim()] = {box: box(el), icon: icon && {box: box(icon), text: icon.textContent.trim(), hidden: icon.getAttribute('aria-hidden')}, text: textBox};
  }
  return {rows, labels, refs, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    open: Boolean(document.querySelector('sf-modal').openState) && visible(panel)};
};

function checkIcons(label, m) {
  const {rows, labels, refs} = m;
  const r = (k) => rows[k];
  ok(`${label}: the panel stands open in the window`, m.open, JSON.stringify({open: m.open}));
  const want = {'theme:system': 'computer', 'theme:light': 'light_mode', 'theme:dark': 'dark_mode', 'accent:own': 'tune', 'hyphens:': 'wrap_text'};
  for (const [key, glyph] of Object.entries(want)) {
    const row = r(key);
    ok(`${label}: ${key} draws its icon ${glyph}, decorative`, row?.slot?.text === glyph && row.slot.hidden === 'true', JSON.stringify(row?.slot));
    ok(`${label}: ${key}'s icon slot is the row's line square (${refs.line})`, row?.slot && near(row.slot.box.w, refs.line, 0.5) && near(row.slot.box.h, refs.line, 0.5), JSON.stringify({slot: row?.slot?.box, refs}));
    ok(`${label}: ${key}'s icon stands on the label's line (centres)`, row?.slot && near(row.slot.box.cy, row.label.y + row.line / 2), JSON.stringify({slot: row?.slot?.box, label: row?.label, line: row?.line}));
  }
  ok(`${label}: the circle wins and a row with neither keeps the slot (accent)`, r('accent:blue')?.swatch && !r('accent:blue').slot && r('accent:plain')?.place && !r('accent:plain').slot, JSON.stringify({blue: r('accent:blue'), plain: r('accent:plain')}));
  ok(`${label}: a switch without an icon among switches with one keeps the slot`, r('large:')?.place && !r('large:').slot, JSON.stringify(r('large:')));
  ok(`${label}: a list where no row has an icon or a circle keeps no slot (size)`, r('size:s') && !r('size:s').place && !r('size:s').slot && !r('size:m').place, JSON.stringify({s: r('size:s'), m: r('size:m')}));
  for (const list of ['theme', 'accent', 'hyphens|large']) {
    const keys = Object.keys(rows).filter((k) => list.split('|').includes(rows[k].setting));
    const starts = keys.map((k) => Math.round(rows[k].label.x * 2) / 2);
    ok(`${label}: ${list}: the names start on one line with and without icon or circle`, keys.length >= 2 && new Set(starts).size === 1, JSON.stringify(keys.map((k, i) => [k, starts[i]])));
  }
  const column = ['theme:system', 'theme:light', 'theme:dark', 'accent:own', 'hyphens:'].map((k) => r(k)?.slot?.box.cx)
    .concat([r('accent:blue')?.swatch?.cx, r('accent:plain')?.place?.cx, r('large:')?.place?.cx]);
  ok(`${label}: icons, circles and kept slots of every list share one column`, column.every((x) => near(x, column[0])), JSON.stringify(column));
  const iconNames = ['theme:system', 'accent:blue', 'hyphens:'].map((k) => Math.round(r(k)?.label.x * 2) / 2);
  ok(`${label}: the names of every list with icons start on one line`, new Set(iconNames).size === 1, JSON.stringify(iconNames));
  const theme = labels['contrastТема'] ?? Object.entries(labels).find(([k]) => k.endsWith('Тема'))?.[1];
  const plain = Object.entries(labels).find(([k]) => k === 'Размер текста')?.[1];
  ok(`${label}: the choice's setting icon (contrast) stands before its label, decorative`, theme?.icon?.text === 'contrast' && theme.icon.hidden === 'true', JSON.stringify(theme));
  ok(`${label}: the label's icon stands in the options' icon column`, theme?.icon && near(theme.icon.box.cx, r('theme:system')?.slot?.box.cx), JSON.stringify({label: theme?.icon?.box, option: r('theme:system')?.slot?.box}));
  ok(`${label}: the label's text starts where the option names start`, theme?.text && near(theme.text.x, r('theme:system')?.label.x), JSON.stringify({text: theme?.text, name: r('theme:system')?.label}));
  ok(`${label}: the label keeps its height with the icon (as a label without one)`, theme && plain && near(theme.box.h, plain.box.h, 0.5), JSON.stringify({icon: theme?.box.h, plain: plain?.box.h}));
  ok(`${label}: an unchosen row's icon is a step paler than its name (on-surface-variant)`, r('theme:light')?.slot?.color === refs.variant, JSON.stringify({got: r('theme:light')?.slot?.color, want: refs.variant}));
  ok(`${label}: the chosen row's icon takes its ink (on-primary-container)`, r('theme:system')?.checked === 'true' && r('theme:system').slot?.color === refs.chosen, JSON.stringify({got: r('theme:system')?.slot?.color, want: refs.chosen}));
  ok(`${label}: no sideways scroll`, !m.sideways);
}

for (const width of [1440, 768, 390]) {
  for (const theme of ['light', 'dark']) {
    const label = `icons-modal ${width} ${theme}`;
    const {context, tab, errors} = await newTab({width, theme});
    try {
      await tab.goto(`${base}/icons-modal-${theme}`);
      await tab.waitForFunction(() => customElements.get('sf-modal') && document.getElementById('open-win'), null, {timeout: 30000});
      await tab.waitForLoadState('networkidle', {timeout: 15000}).catch(() => null);
      await tab.evaluate(() => document.fonts.ready);
      await tab.waitForTimeout(300);
      await tab.click('#open-win');
      await tab.waitForFunction(() => { const p = document.querySelector('#m .sf-settings-panel'); return p && p.getBoundingClientRect().width > 0 && document.querySelector('sf-modal').openState; }, null, {timeout: 20000});
      await tab.waitForTimeout(400);
      const m = await tab.evaluate(ICONS);
      checkIcons(label, m);
      if (shots && width !== 768) await tab.screenshot({path: join(shots, `icons-modal-${width}-${theme}.png`)});
      // A real press on «Тёмная» chooses it; its icon takes the chosen ink.
      await tab.click('#m .sf-settings-row-main[data-sf-setting="theme"][data-sf-option="dark"]');
      await tab.waitForTimeout(300);
      const after = await tab.evaluate(ICONS);
      const value = await tab.evaluate(() => document.getElementById('m').values?.theme);
      ok(`${label}: a press on «Тёмная» chooses it, its icon takes the chosen ink`, value === 'dark' && after.rows['theme:dark']?.checked === 'true' && after.rows['theme:dark'].slot?.color === after.refs.chosen
        && after.rows['theme:system']?.slot?.color === after.refs.variant, JSON.stringify({value, dark: after.rows['theme:dark']?.slot?.color, system: after.rows['theme:system']?.slot?.color, refs: after.refs}));
      // A real press on the switch with an icon turns it on.
      await tab.click('#m .sf-settings-row-main[data-sf-setting="hyphens"]');
      await tab.waitForTimeout(300);
      const on = await tab.evaluate(() => document.getElementById('m').values?.hyphens);
      ok(`${label}: a press on «Переносы» turns it on`, on === true, JSON.stringify(on));
      ok(`${label}: no page errors, no 404`, !errors.length, errors.join(' | '));
    } catch (error) {
      ok(`${label}: the case ran to its end`, false, error.message.split('\n')[0]);
    }
    await context.close();
  }
}

await browser.close();
server.close();
for (const one of results) console.log(`${one.pass ? 'PASS' : 'FAIL'} ${one.name}${one.pass ? '' : `  ${one.detail}`}`);
console.log(`${results.filter((one) => one.pass).length}/${results.length} passed`);
if (results.some((one) => !one.pass)) process.exitCode = 1;
