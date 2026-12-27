#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [screenshot folder] [loads] [--measure-only]
// Build output root is required: the directory holding core/, smart/,
// component/, utility/ (a build's out, or a distribution's distr/).
//
// Owner decision C32 (2026-11-09; research ui-control
// control/research/2026-11-09-dropdown-widths.md, prototype
// prototypes/view-presets.html): the popup widths by what a popup holds, on
// the built bytes with the real Loader, at desktop normal density (1280),
// desktop compact density (1280, data-sf-density="compact") and on a phone
// (390, with the compact attribute too: the phone keeps the normal widths),
// light and dark, `loads` fresh loads each (3 by default).
//
// Cases (the width of .sf-context-menu-content, or the list's box):
//   menu-short   sf-menu-context, three short commands: the menu's minimum
//   menu-long    long commands: the menu's maximum
//   list-narrow  width="list" from a 8rem trigger, long options: the list's step
//   list-wide    width="list" from a 25rem trigger, short options: the trigger
//   panel-narrow width="panel" (search + rows) from a 8rem trigger: the panel's step
//   panel-wide   width="panel" from a 25rem trigger: the trigger
//   tabs         a panel with tabs: the panel's step
//   form         width="form": the form's step; on the phone a sheet, the screen's width
//   form-wide    width="form-wide": the wide form's step; on the phone a sheet
//   dropdown-narrow / dropdown-wide  sf-dropdown at a 10rem / 26rem field
//   lookup-narrow / lookup-wide      sf-input-lookup at a 10rem / 26rem frame
//   inplace-start / inplace-end      sf-dropdown portal="false" at a 10rem field,
//                                    at the start and at the inline end of the screen
// The list rule: at least the field, no wider than max(field, the list's step).
// Every popup stays inside the screen. The console stays clean.
//
// The acceptance fixes (DEV, 2026-11-09):
//   - an in-place list widens past its field, and near the inline end hangs
//     from the field's end (data-sf-align="end");
//   - form, wide form and panel opened with the default focus put the focus
//     inside (the form's first field, the panel's search) and close on Escape,
//     the focus back on the trigger -- popup and phone sheet alike;
//   - Tab inside a form stays in it (a sheet takes it round);
//   - a form opened wide becomes the sheet when the window narrows to a phone,
//     and is anchored again when it widens;
//   - the sheet keeps clear of the safe area (env(safe-area-inset-bottom));
//   - a 768 tablet (md up to lg) keeps the anchored form at its step.
//
// --measure-only records the numbers without asserting (the base pair's
// "before" column): the menus open without a kind there, as a page opened
// them before the kinds existed (content, the default). With a screenshot folder each case is saved as a PNG on
// the first load, and the numbers as numbers.json.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join} from 'node:path';
import {chromium} from 'playwright';

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const MEASURE_ONLY = process.argv.includes('--measure-only');
if (!args[0]) throw new Error('Build output root is required');
const out = args[0];
const shots = args[1] || '';
const LOADS = Number(args[2]) || 3;
if (shots) mkdirSync(shots, {recursive: true});
// A build lays core/core, core/rule, component/component...; a distribution
// lays core, rule, component... side by side.
const built = existsSync(join(out, 'core', 'core'));
const parts = built
  ? {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')}
  : {core: join(out, 'core'), rule: join(out, 'rule'), component: join(out, 'component'), smart: join(out, 'smart'), utility: join(out, 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};
let page = '';
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (path === '/page') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page);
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

const j = (value) => JSON.stringify(value).replace(/'/gu, '&#39;');
const SHORT = [{id: 'edit', text: 'Изменить', icon: 'edit'}, {id: 'copy', text: 'Копировать', icon: 'content_copy'}, {id: 'delete', text: 'Удалить', icon: 'delete', status: 'danger'}];
const LONG = [
  {id: 'a', text: 'Сделать личную копию этого представления для всей команды', icon: 'content_copy'},
  {id: 'b', text: 'По умолчанию для всех сотрудников отдела продаж и склада', icon: 'star'},
  {id: 'c', text: 'Удалить', icon: 'delete', status: 'danger'}];
const OPTIONS = [
  {id: 'o1', text: 'Ожидает подтверждения склада и оплаты покупателем', kind: 'radio', checked: true},
  {id: 'o2', text: 'Передан в службу доставки по договору', kind: 'radio'},
  {id: 'o3', text: 'Отменён', kind: 'radio'}];
const FEW = [{id: 's1', text: 'Новый', kind: 'radio', checked: true}, {id: 's2', text: 'В работе', kind: 'radio'}, {id: 's3', text: 'Готов', kind: 'radio'}];
const DD_LONG = [
  {value: 'a', text: 'Ожидает подтверждения склада и оплаты покупателем'},
  {value: 'b', text: 'Передан в службу доставки по договору'},
  {value: 'c', text: 'Отменён'}];
const DD_SHORT = [{value: 'a', text: 'Новый'}, {value: 'b', text: 'В работе'}, {value: 'c', text: 'Готов'}];
const LK_LONG = [
  {value: 'u1', label: 'Анна Петрова-Водкина, руководитель отдела продаж', caption: 'Москва'},
  {value: 'u2', label: 'Борис Иванов', caption: 'Разработка'},
  {value: 'u3', label: 'Вера Смирнова', caption: 'Поддержка'}];
const LK_SHORT = [{value: 'u1', label: 'Анна', caption: 'Дизайн'}, {value: 'u2', label: 'Борис', caption: 'Код'}];

const PANEL = `<div class="sf-context-menu-body" style="display:flex;flex-direction:column">
  <label class="sf-context-menu-search"><i class="sf-icon sf-context-menu-search-icon" aria-hidden="true">search</i><input class="sf-context-menu-search-input" placeholder="Найти представление" aria-label="Найти представление"></label>
  <button class="sf-context-menu-item" role="menuitem" type="button"><span class="sf-context-menu-item-label">Все заказы</span></button>
  <button class="sf-context-menu-item" role="menuitem" type="button"><span class="sf-context-menu-item-label">Мои отгрузки</span></button>
  <button class="sf-context-menu-item" role="menuitem" type="button"><span class="sf-context-menu-item-label">Просроченные</span></button>
</div>`;
const FORM = `<form class="c32-form"><sf-input label="Название" name="title" value="Мои отгрузки"></sf-input>
  <div class="c32-actions"><sf-button appearance="ghost" scheme="on-surface" text="Отмена"></sf-button><sf-button text="Создать"></sf-button></div></form>`;

const shell = (theme, density) => `<!doctype html><html lang="ru" class="theme-${theme}"${density === 'compact' ? ' data-sf-density="compact"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>
<style>body{margin:0;background:var(--sf-surface-0);color:var(--sf-on-surface)}
main{display:flex;flex-direction:column;align-items:flex-start;gap:var(--sf-space-1);padding:var(--sf-space-1);box-sizing:border-box;max-inline-size:100%}
.t{box-sizing:border-box;block-size:var(--sf-ui-1--control-height);padding-inline:var(--sf-space-1\\/2);border:var(--sf-px) solid var(--sf-outline-variant);border-radius:var(--sf-radius--ui);background:var(--sf-surface-1);color:inherit;font:inherit;text-align:start}
.t8{inline-size:var(--sf-f0);max-inline-size:100%}.t25{inline-size:min(100%,var(--sf-g6))}
.f10{inline-size:var(--sf-f0)}.f26{inline-size:min(100%,var(--sf-g6))}
.c32-form{display:flex;flex-direction:column;gap:var(--sf-space-1\\/2);padding:var(--sf-space-1\\/2)}
.c32-actions{display:flex;justify-content:flex-end;gap:var(--sf-space-1\\/3)}</style></head>
<body><main>
  <button class="t" id="t-menu" type="button">Ещё</button>
  <button class="t t8" id="t-narrow" type="button">Представления</button>
  <button class="t t25" id="t-wide" type="button">Заказы: все представления</button>
  <div class="f10"><sf-dropdown id="dd-narrow" label="Статус" name="s1" options='${j(DD_LONG)}'></sf-dropdown></div>
  <div class="f26"><sf-dropdown id="dd-wide" label="Статус" name="s2" options='${j(DD_SHORT)}'></sf-dropdown></div>
  <div class="f10"><sf-input-lookup id="lk-narrow" label="Сотрудник" name="u1" min-length="0"></sf-input-lookup></div>
  <div class="f26"><sf-input-lookup id="lk-wide" label="Сотрудник" name="u2" min-length="0"></sf-input-lookup></div>
  <div class="f10"><sf-dropdown id="ip-start" portal="false" label="Статус" name="s3" options='${j(DD_LONG)}'></sf-dropdown></div>
  <div class="f10" style="align-self:flex-end"><sf-dropdown id="ip-end" portal="false" label="Статус" name="s4" options='${j(DD_LONG)}'></sf-dropdown></div>
</main>
<sf-menu-context id="m-short" popup aria-label="Действия" entries='${j(SHORT)}'></sf-menu-context>
<sf-menu-context id="m-long" popup aria-label="Действия" entries='${j(LONG)}'></sf-menu-context>
<sf-menu-context id="m-list" popup width="list" aria-label="Статус" entries='${j(OPTIONS)}'></sf-menu-context>
<sf-menu-context id="m-list-short" popup width="list" aria-label="Статус" entries='${j(FEW)}'></sf-menu-context>
<sf-menu-context id="m-panel" popup width="panel" role="dialog" aria-label="Представления"><div slot="content">${PANEL}</div></sf-menu-context>
<sf-menu-context id="m-tabs" popup tabs="Поля|Вид" closable role="dialog" aria-label="Настройки"><div slot="content">${PANEL}</div></sf-menu-context>
<sf-menu-context id="m-form" popup width="form" role="dialog" aria-label="Новое представление"><div slot="content">${FORM}</div></sf-menu-context>
<sf-menu-context id="m-form-wide" popup width="form-wide" role="dialog" aria-label="Новое представление"><div slot="content">${FORM}</div></sf-menu-context>
</body></html>`;

// [case, menu id, trigger id, openFor width] or a field for the lists.
const MENUS = [
  ['menu-short', 'm-short', 't-menu'], ['menu-long', 'm-long', 't-menu'],
  ['list-narrow', 'm-list', 't-narrow'], ['list-wide', 'm-list-short', 't-wide'],
  ['panel-narrow', 'm-panel', 't-narrow'], ['panel-wide', 'm-panel', 't-wide'],
  ['tabs', 'm-tabs', 't-narrow'], ['form', 'm-form', 't-narrow'], ['form-wide', 'm-form-wide', 't-narrow']];
const FIELDS = [['dropdown-narrow', 'dd-narrow'], ['dropdown-wide', 'dd-wide'], ['lookup-narrow', 'lk-narrow'], ['lookup-wide', 'lk-wide'],
  ['inplace-start', 'ip-start'], ['inplace-end', 'ip-end']];
// [case, menu id, what takes the focus]
const FOCUSED = [['form', 'm-form', 'input'], ['form-wide', 'm-form-wide', 'input'], ['panel', 'm-panel', '.sf-context-menu-search-input']];

// The C32 roles on the width ladder in characters (owner decision C396,
// 2026-11-19, which replaced C32's px table and its compact table): a role
// is N x --sf-measure--char, the char half the body text the region draws --
// the region's text size 1: 16 on a desktop (8: 160 / 288 / 352 / 352 / 352 / 416), 14 in a compact
// region, on a tablet and on a phone (7). The char is read from the page and
// asserted to be half the body text, so a role off its ladder step still fails.
const LADDER = {menuMin: 20, menuMax: 36, listMax: 44, panel: 44, form: 44, formWide: 52};
async function stepsOf(tab) {
  const {char, text} = await tab.evaluate(() => {
    const probe = document.createElement('p');
    probe.style.cssText = 'position:absolute;visibility:hidden;margin:0;inline-size:var(--sf-measure--char);font-size:var(--sf-text--size-1)';
    probe.textContent = 'x';
    document.querySelector('main').append(probe);
    const read = {char: probe.getBoundingClientRect().width, text: parseFloat(getComputedStyle(probe).fontSize)};
    probe.remove();
    return read;
  });
  ok(`the measure char ${char} is half the body text ${text} (C396)`, near(char * 2, text, 0.1));
  return Object.fromEntries(Object.entries(LADDER).map(([role, n]) => [role, n * char]));
}

const results = [];
const ok = (name, pass, detail = '') => { results.push({name, pass: Boolean(pass), detail}); };
const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance;
const browser = await chromium.launch();
const numbers = {};

async function open({width, theme, density}) {
  page = shell(theme, density);
  if (MEASURE_ONLY) page = page.replace(/ width="(?:list|panel|form|form-wide)"/gu, '');
  const context = await browser.newContext({viewport: {width, height: 900}, locale: 'ru-RU', colorScheme: theme, reducedMotion: 'reduce'});
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => { if (['error', 'warning'].includes(message.type())) errors.push(`${message.type()}: ${message.text()}`); });
  tab.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await tab.goto(`${base}/page`);
  await tab.waitForFunction(() => ['sf-menu-context', 'sf-dropdown', 'sf-input-lookup', 'sf-input', 'sf-button'].every((tag) => customElements.get(tag))
    && document.querySelectorAll('sf-menu-context .sf-context-menu').length === 8
    && document.querySelector('#dd-narrow .sf-dropdown-field') && document.querySelector('#lk-narrow .sf-lookup-frame'), null, {timeout: 20000});
  await tab.waitForLoadState('networkidle', {timeout: 15000}).catch(() => null);
  await tab.evaluate(() => document.fonts.ready);
  // A lookup's short list is a property (or the settings island).
  await tab.evaluate(([long, short]) => {
    document.getElementById('lk-narrow').options = long;
    document.getElementById('lk-wide').options = short;
  }, [LK_LONG, LK_SHORT]);
  await tab.waitForTimeout(300);
  return {tab, context, errors};
}

const frames = (tab) => tab.evaluate(() => new Promise((settle) => requestAnimationFrame(() => requestAnimationFrame(settle))));

async function measureMenu(tab, menu, trigger) {
  await tab.evaluate(async ([menuId, triggerId]) => {
    const host = document.getElementById(menuId);
    await host.openFor(document.getElementById(triggerId), {focus: 'none'});
  }, [menu, trigger]);
  await frames(tab);
  await tab.waitForTimeout(150);
  return tab.evaluate(([menuId, triggerId]) => {
    const host = document.getElementById(menuId);
    const surface = host.querySelector(':scope > .sf-context-menu');
    const content = host.querySelector('.sf-context-menu-content');
    const r = (el) => el.getBoundingClientRect();
    const c = r(content); const s = r(surface); const t = r(document.getElementById(triggerId));
    return {
      width: Math.round(c.width * 10) / 10, surface: [s.left, s.top, s.width, s.height].map((v) => Math.round(v)),
      trigger: Math.round(t.width * 10) / 10, kind: content.getAttribute('data-sf-width') || '',
      sheet: surface.hasAttribute('data-sf-sheet'), viewport: [innerWidth, innerHeight],
      inside: s.left >= -0.5 && s.right <= document.documentElement.clientWidth + 0.5,
      triggerVar: getComputedStyle(surface).getPropertyValue('--sf-context-menu-trigger-inline-size').trim(),
      text: parseFloat(getComputedStyle(content).fontSize),
    };
  }, [menu, trigger]);
}

async function closeMenu(tab, menu) {
  await tab.evaluate((menuId) => document.getElementById(menuId).close({restoreFocus: false}), menu);
  await frames(tab);
}

async function measureField(tab, id) {
  await tab.evaluate((fieldId) => {
    const host = document.getElementById(fieldId);
    if (host.tagName === 'SF-DROPDOWN') host.openDropdown();
    else host.search('');
  }, id);
  await frames(tab);
  await tab.waitForTimeout(250);
  const value = await tab.evaluate((fieldId) => {
    const host = document.getElementById(fieldId);
    const lookup = host.tagName !== 'SF-DROPDOWN';
    const list = lookup ? host.querySelector('.sf-lookup-panel') : (host.__sfDropdownPortalList || host.querySelector('.sf-list'));
    const field = lookup ? host.querySelector('.sf-lookup-frame') : host.querySelector('.sf-dropdown-field');
    const l = list.getBoundingClientRect(); const f = field.getBoundingClientRect();
    const option = list.querySelector('[role="option"]');
    return {width: Math.round(l.width * 10) / 10, field: Math.round(f.width * 10) / 10, shown: l.width > 0 && l.height > 0,
      inside: l.left >= -0.5 && l.right <= document.documentElement.clientWidth + 0.5,
      portal: list.hasAttribute('data-sf-portal'), align: list.getAttribute('data-sf-align') || '',
      endGap: Math.round(Math.abs(l.right - f.right)), startGap: Math.round(Math.abs(l.left - f.left)),
      row: option ? Math.round(option.getBoundingClientRect().height) : 0};
  }, id);
  return value;
}

async function closeField(tab, id) {
  await tab.evaluate((fieldId) => {
    const host = document.getElementById(fieldId);
    if (host.tagName === 'SF-DROPDOWN') host.closeDropdown?.();
    else host.close();
  }, id);
  await tab.keyboard.press('Escape').catch(() => null);
  await frames(tab);
}

const scenes = [];
for (const theme of ['light', 'dark']) {
  scenes.push({theme, width: 1280, density: 'normal', label: 'normal'});
  scenes.push({theme, width: 1280, density: 'compact', label: 'compact'});
  scenes.push({theme, width: 390, density: 'compact', label: 'phone'});
  scenes.push({theme, width: 768, density: 'compact', label: 'tablet'});
}

// Default focus, Escape, Tab: opened as a page opens it, by the trigger.
async function focusAndEscape(tab, tag, label) {
  for (const [name, menu, target] of FOCUSED) {
    const state = await tab.evaluate(async ([menuId, selector]) => {
      const host = document.getElementById(menuId);
      const trigger = document.getElementById('t-narrow');
      trigger.focus();
      await host.openFor(trigger);
      await new Promise((settle) => requestAnimationFrame(() => requestAnimationFrame(settle)));
      const active = document.activeElement;
      return {inside: host.contains(active), matches: Boolean(active?.matches?.(selector)), tag: active?.tagName,
        sheet: host.querySelector(':scope > .sf-context-menu').hasAttribute('data-sf-sheet')};
    }, [menu, target]);
    ok(`${tag} ${name}: opening puts the focus inside (${target})`, state.inside && state.matches, JSON.stringify(state));
    if (name.startsWith('form')) {
      // Tab from the field goes on inside the form, never closing it.
      await tab.keyboard.press('Tab');
      const afterTab = await tab.evaluate((menuId) => {
        const host = document.getElementById(menuId);
        return {open: host.querySelector(':scope > .sf-context-menu').classList.contains('sf-context-menu--open'), inside: host.contains(document.activeElement)};
      }, menu);
      ok(`${tag} ${name}: Tab walks the form`, afterTab.open && afterTab.inside, JSON.stringify(afterTab));
      if (state.sheet) {
        // From the last control round to the first.
        await tab.keyboard.press('Tab');
        await tab.keyboard.press('Tab');
        const wrapped = await tab.evaluate((menuId) => {
          const host = document.getElementById(menuId);
          return {open: host.querySelector(':scope > .sf-context-menu').classList.contains('sf-context-menu--open'), inside: host.contains(document.activeElement)};
        }, menu);
        ok(`${tag} ${name}: a sheet keeps Tab inside`, wrapped.open && wrapped.inside, JSON.stringify(wrapped));
      }
    }
    await tab.keyboard.press('Escape');
    await frames(tab);
    const closed = await tab.evaluate((menuId) => {
      const host = document.getElementById(menuId);
      return {open: host.querySelector(':scope > .sf-context-menu').classList.contains('sf-context-menu--open'), back: document.activeElement?.id};
    }, menu);
    ok(`${tag} ${name}: Escape closes it, the focus back on the trigger`, !closed.open && closed.back === 't-narrow', JSON.stringify(closed));
    if (closed.open) await closeMenu(tab, menu);
  }
}

// A form opened wide, the window narrowed to a phone and widened again.
async function narrowAndWiden(tab, tag, width) {
  const read = () => tab.evaluate(() => {
    const surface = document.querySelector('#m-form > .sf-context-menu');
    const r = surface.getBoundingClientRect();
    return {sheet: surface.hasAttribute('data-sf-sheet'), left: Math.round(r.left), width: Math.round(r.width), bottom: Math.round(r.bottom), screen: innerWidth, height: innerHeight};
  });
  await tab.evaluate(async () => document.getElementById('m-form').openFor(document.getElementById('t-narrow'), {focus: 'none'}));
  await frames(tab);
  const wide = await read();
  await tab.setViewportSize({width: 390, height: 900});
  await tab.waitForTimeout(200);
  const narrow = await read();
  await tab.setViewportSize({width, height: 900});
  await tab.waitForTimeout(200);
  const again = await read();
  ok(`${tag} form: anchored wide, a sheet once narrowed, anchored once widened`,
    !wide.sheet && narrow.sheet && narrow.left === 0 && near(narrow.width, 390) && near(narrow.bottom, narrow.height) && !again.sheet && near(again.width, wide.width),
    JSON.stringify({wide, narrow, again}));
  await closeMenu(tab, 'm-form');
}

// The sheet's content adds the safe area to its bottom inset.
async function safeArea(tab, tag) {
  const found = await tab.evaluate(() => {
    const walk = (rules) => Array.from(rules).some((rule) => (rule.cssRules && walk(rule.cssRules))
      || (rule.selectorText?.includes('data-sf-sheet') && rule.style?.getPropertyValue('padding-bottom').includes('safe-area-inset-bottom')));
    return Array.from(document.styleSheets).some((sheet) => { try { return walk(sheet.cssRules); } catch { return false; } });
  });
  ok(`${tag} sheet: bottom inset reads env(safe-area-inset-bottom)`, found);
}

for (const scene of scenes) {
  for (let load = 1; load <= LOADS; load++) {
    const {tab, context, errors} = await open(scene);
    const steps = await stepsOf(tab);
    const key = `${scene.label}-${scene.theme}`;
    const tag = `${key} load ${load}`;
    const record = numbers[key] ||= {};
    for (const [name, menu, trigger] of MENUS) {
      const m = await measureMenu(tab, menu, trigger);
      if (load === 1) {
        record[name] = m;
        if (shots) await tab.screenshot({path: join(shots, `${key}-${name}.png`)});
      }
      if (!MEASURE_ONLY) {
        const screen = m.viewport[0];
        ok(`${tag} ${name}: inside the screen`, m.inside, JSON.stringify(m.surface));
        const want = {
          'menu-short': steps.menuMin, 'menu-long': steps.menuMax, 'list-narrow': steps.listMax, 'list-wide': m.trigger,
          'panel-narrow': steps.panel, 'panel-wide': Math.max(m.trigger, steps.panel), tabs: steps.panel,
          form: steps.form, 'form-wide': steps.formWide,
        }[name];
        // A form, and a plain button's menu since sf-menu-context 1.30.0 (owner decision q-13415b28ec).
        const phoneSheet = scene.label === 'phone' && (name.startsWith('form') || name.startsWith('menu'));
        if (phoneSheet) {
          ok(`${tag} ${name}: a sheet on the phone, the screen's width, at the bottom`, m.sheet && near(m.surface[2], screen) && m.surface[0] === 0
            && near(m.surface[1] + m.surface[3], m.viewport[1]), JSON.stringify(m));
        } else {
          const capped = Math.min(want, screen - 16);
          ok(`${tag} ${name}: ${m.width} = ${capped}`, near(m.width, capped), JSON.stringify(m));
          ok(`${tag} ${name}: not a sheet`, !m.sheet);
        }
        if (name.startsWith('list')) ok(`${tag} ${name}: at least the trigger`, m.width >= Math.min(m.trigger, screen - 16) - 1, `${m.width} vs ${m.trigger}`);
        if (['list-narrow', 'list-wide', 'panel-narrow', 'panel-wide', 'form', 'form-wide'].includes(name)) {
          ok(`${tag} ${name}: the trigger's width is published`, near(parseFloat(m.triggerVar), m.trigger, 0.6), m.triggerVar);
        }
      }
      await closeMenu(tab, menu);
    }
    let anchoredRow = 0;
    for (const [name, id] of FIELDS) {
      const f = await measureField(tab, id);
      if (name === 'dropdown-narrow') anchoredRow = f.row;
      if (load === 1) {
        record[name] = f;
        if (shots) await tab.screenshot({path: join(shots, `${key}-${name}.png`)});
      }
      if (!MEASURE_ONLY) {
        ok(`${tag} ${name}: shown, inside the screen`, f.shown && f.inside, JSON.stringify(f));
        ok(`${tag} ${name}: at least the field (${f.width} >= ${f.field})`, f.width >= f.field - 0.6);
        ok(`${tag} ${name}: at most max(field, ${steps.listMax}) (${f.width})`, f.width <= Math.max(f.field, steps.listMax) + 0.6);
        if (name.endsWith('-narrow') && !name.startsWith('inplace')) ok(`${tag} ${name}: long options widen it past the field (${f.width} > ${f.field})`, f.width > f.field + 8);
        if (name.endsWith('-wide')) ok(`${tag} ${name}: short options keep the field (${f.width} = ${f.field})`, near(f.width, f.field));
        if (name.startsWith('inplace')) {
          ok(`${tag} ${name}: stays in place`, !f.portal, JSON.stringify(f));
          ok(`${tag} ${name}: long options widen it past the field (${f.width} > ${f.field})`, f.width > f.field + 8, JSON.stringify(f));
          // The same rows as the anchored list of the same options: no wrapping
          // the field's width forced (it was 3-5 lines, 112-136 px).
          ok(`${tag} ${name}: rows as tall as the anchored list's (${f.row} <= ${anchoredRow})`, f.row > 0 && f.row <= anchoredRow + 1, JSON.stringify(f));
          if (name === 'inplace-end') ok(`${tag} ${name}: hangs from the field's end`, f.align === 'end' && f.endGap <= 1, JSON.stringify(f));
          else ok(`${tag} ${name}: hangs from the field's start`, f.align === '' && f.startGap <= 1, JSON.stringify(f));
        }
      }
      await closeField(tab, id);
    }
    if (!MEASURE_ONLY) {
      await focusAndEscape(tab, tag, scene.label);
      if (scene.width === 1280 && load === 1) await narrowAndWiden(tab, tag, scene.width);
      if (load === 1) await safeArea(tab, tag);
    }
    const overflow = await tab.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    if (!MEASURE_ONLY) ok(`${tag}: no sideways scroll`, !overflow);
    ok(`${tag}: console clean`, errors.length === 0, errors.join(' | '));
    await context.close();
  }
}

await browser.close();
server.close();
if (shots) writeFileSync(join(shots, 'numbers.json'), `${JSON.stringify(numbers, null, 2)}\n`);
const failed = results.filter((one) => !one.pass);
for (const one of failed) process.stdout.write(`FAIL ${one.name} ${one.detail}\n`);
process.stdout.write(`${MEASURE_ONLY ? 'measured' : 'C32_DROPDOWN_WIDTHS'} ${results.length - failed.length}/${results.length}\n`);
if (failed.length) process.exitCode = 1;
