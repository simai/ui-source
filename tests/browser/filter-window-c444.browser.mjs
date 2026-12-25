#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [loads] [widths, e.g. 1440,768,390]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// The filter window by the filter standard (owner decision C444, remark R36;
// draft ui-control control/standards/view-filtering-1.0-draft.md §6; group
// build 23 F1, VL-130..147, R43, R51), by real presses: a page of filter
// field buttons, one per field kind of the polygon, each opening
// SF.fieldRenderers.filterWindow.open. Every window is opened by a press (a
// tap on the phone), its band menu by a press, its fields typed into, its
// rows pressed, «Применить» pressed; the answer and the button's words are
// read back. Checks (§6): FC-1 no former control, FC-2 the band and its
// conditions, FC-3 frames of 3:1, FC-4 heights, FC-5 units in labels, FC-6
// insets, FC-7 names (swatch + name, file kinds), FC-8 boolean, FC-9 secret,
// FC-10 the answer's shape, FC-11 words, FC-12 no technical text, FC-13 the
// phone sheet and keyboards; R51 the person's circle at the cell's line.
// 1440, 768 and 390, light and dark, three loads; the keyboard path once per
// load at the desktop widths.
import {chromium} from 'playwright';
import {serveBuild, russianPage, launchBrowser, watchConsole, results} from '../support/build-pages.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const LOADS = Number(process.argv[3]) || 3;
const WIDTHS = (process.argv[4] || '1440,768,390').split(',').map(Number);
const server = await serveBuild(process.argv[2]);
const browser = await launchBrowser(chromium);
const {ok, report} = results();

const HEAD = '<script type="module" src="/distr/smart/field-renderers/js/field-renderers.js"></script>';
const people = ['Анна Смирнова', 'Борис Орлов', 'Вера Лебедева'].map((label, at) => ({value: `u${at + 1}`, label}));
// The polygon's field kinds (draft §2): key, field, what the press does, what the answer is.
const FIELDS = [
  {key: 'comment', field: {label: 'Комментарий', propertyType: 'string'}, search: 'text', type: ['двор'], want: {operator: 'contains', value: 'двор'}},
  {key: 'descr', field: {label: 'Описание', propertyType: 'text'}, search: 'text', pick: 'не содержит', type: ['срочно'], want: {operator: 'not_contains', value: 'срочно'}},
  {key: 'widget', field: {label: 'Код виджета', propertyType: 'include'}, search: 'code', type: ['<div'], want: {operator: 'contains', value: '<div'}},
  {key: 'inn', field: {label: 'ИНН', propertyType: 'ru.inn'}, search: 'identifier', pick: 'любой из', type: ['7707083893, 7728168971'], want: {operator: 'in', values: ['7707083893', '7728168971']}, inputmode: 'numeric'},
  {key: 'phone', field: {label: 'Телефон', propertyType: 'phone'}, search: 'phone', type: ['4567'], want: {operator: 'contains', value: '4567'}, inputmode: 'tel'},
  {key: 'email', field: {label: 'Почта клиента', propertyType: 'email'}, search: 'email', pick: 'домен', type: ['example.ru'], want: {operator: 'domain', value: 'example.ru'}, inputmode: 'email'},
  {key: 'site', field: {label: 'Сайт клиента', propertyType: 'url'}, search: 'url', pick: 'домен', type: ['client.ru'], want: {operator: 'domain', value: 'client.ru'}, inputmode: 'url'},
  {key: 'track', field: {label: 'Отслеживание', propertyType: 'link'}, search: 'url', type: ['cdek'], want: {operator: 'contains', value: 'cdek'}, inputmode: 'url'},
  {key: 'seats', field: {label: 'Мест', propertyType: 'number', unit: 'шт'}, search: 'number', type: ['2', '5'], labels: ['От, шт', 'До, шт'], want: {operator: 'between', value: ['2', '5']}},
  {key: 'discount', field: {label: 'Скидка', propertyType: 'percent'}, search: 'number', pick: 'больше', type: ['10'], labels: ['Значение, %'], want: {operator: 'gt', value: '10'}},
  {key: 'amount', field: {label: 'Сумма', propertyType: 'money', currency: 'RUB'}, search: 'money', type: ['10000', '50000'], labels: ['От, ₽', 'До, ₽'], want: {operator: 'between', value: ['10000', '50000']}, words: 'от 10 000 до 50 000 ₽'},
  {key: 'prepay', field: {label: 'Предоплата', propertyType: 'money', currencies: ['RUB', 'USD', 'EUR']}, search: 'money', type: ['100', ''], labels: ['Валюта', 'От, ₽', 'До, ₽'], want: {operator: 'between', value: ['100', ''], currency: 'RUB'}},
  {key: 'delivery', field: {label: 'Доставка', propertyType: 'date'}, search: 'date', pick: 'Эта неделя', want: {operator: 'period', value: 'this-week'}, words: 'на этой неделе'},
  {key: 'due', field: {label: 'Оплатить до', propertyType: 'date', filter: {future: true}}, search: 'date', pick: 'Следующие N дней', want: {operator: 'next_days', value: 30}},
  {key: 'changed', field: {label: 'Изменён', propertyType: 'datetime'}, search: 'datetime', pick: 'Не пусто', want: {operator: 'not_empty', value: true}},
  {key: 'window', field: {label: 'Окно доставки', propertyType: 'time'}, search: 'time', pick: 'Пусто', want: {operator: 'empty', value: true}},
  {key: 'paid', field: {label: 'Оплачен', propertyType: 'boolean'}, search: 'boolean', rows: ['Нет', 'Не задано'], want: {operator: 'in', values: [false, null]}, words: 'нет или не задано'},
  {key: 'state', field: {label: 'Состояние', propertyType: 'choice', filter: {options: [{value: 'new', label: 'Новый'}, {value: 'wait', label: 'Ждёт оплаты'}, {value: 'done', label: 'Выполнен'}]}}, search: 'option', rows: ['Новый', 'Ждёт оплаты'], want: {operator: 'in', values: ['new', 'wait']}, words: 'любой из Новый, Ждёт оплаты'},
  {key: 'tags', field: {label: 'Метки', propertyType: 'choices', filter: {options: [{value: 'a', label: 'Важно'}, {value: 'b', label: 'Повтор'}]}}, search: 'options', pick: 'все из', rows: ['Важно'], want: {operator: 'all', values: ['a']}},
  {key: 'manager', field: {label: 'Менеджер', propertyType: 'user', filter: {options: people}}, search: 'reference', rows: ['Я'], want: {operator: 'in', values: ['@me']}},
  {key: 'order', field: {label: 'Связан с заказом', propertyType: 'record', filter: {options: [{value: 'o1', label: 'Заказ 101'}, {value: 'o2', label: 'Заказ 102'}]}}, search: 'reference', pick: 'ни один из', rows: ['Заказ 102'], want: {operator: 'not_in', values: ['o2']}},
  {key: 'invoice', field: {label: 'Счёт', propertyType: 'file', filter: {options: [{value: 'invoice-101.pdf', label: 'invoice-101.pdf'}]}}, search: 'file', rows: ['Изображения', 'Таблицы'], want: {operator: 'kind_in', values: ['image', 'table']}},
  {key: 'colour', field: {label: 'Цвет метки', propertyType: 'color', swatches: [{value: '#2E7D32', label: 'Зелёный'}, {value: '#1565C0', label: 'Синий'}]}, search: 'colour', rows: ['Синий'], want: {operator: 'in', values: ['#1565C0']}},
  {key: 'colour2', field: {label: 'Цвет без имён', propertyType: 'color', swatches: ['#C62828', '#F9A825']}, search: 'colour', rows: ['Цвет 2'], want: {operator: 'in', values: ['#F9A825']}, hostError: true},
  {key: 'items', field: {label: 'Позиции', propertyType: 'items'}, search: 'rows', pick: 'есть строки', want: {operator: 'not_empty'}},
  {key: 'secret', field: {label: 'Пароль кабинета', propertyType: 'password'}, search: 'secret', none: true},
  {key: 'secret2', field: {label: 'Пароль задан', propertyType: 'password', filter: {presence: true}}, search: 'secret', rows: ['Не задан'], want: {operator: 'empty'}},
  {key: 'requisites', field: {label: 'Реквизиты', propertyType: 'ru.requisites'}, search: 'none', none: true},
];
const SNAKE = /^[a-z]+(_[a-z0-9]+)*$/u;

const BODY = `<main style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start">${FIELDS.map(({key, field}) => `<sf-button id="b-${key}" size="1" appearance="outline" scheme="on-surface" text="${field.label}"></sf-button>`).join('')}<div data-sf-density="compact"><sf-button id="b-compact" size="1" appearance="outline" scheme="on-surface" text="Мест (compact)"></sf-button></div></main>`;

// Everything about the open window, in the page.
const READ = () => {
  const host = document.querySelector('[data-sf-filter-window]');
  if (!host) return null;
  const sheet = host.localName === 'sf-drawer';
  const scope = sheet ? host.getDrawerRoot?.() ?? host : host;
  const surface = sheet ? scope.querySelector('[data-sf-drawer-panel]') : scope.querySelector('.sf-filter-window');
  const r = (node) => node?.getBoundingClientRect();
  const visible = (node) => { const b = r(node); return b && b.width > 0 && b.height > 0; };
  const bandField = scope.querySelector('.sf-filter-window-condition .sf-dropdown-field');
  const area = scope.querySelector('.sf-filter-window-value');
  const back = (node) => {
    for (let at = node; at; at = at.parentElement) {
      const c = getComputedStyle(at).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)' && !/,\s*0\)$/u.test(c)) return c;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  const rgb = (c) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const lum = (v) => { const [a, b, c] = v.map((x) => { const y = x / 255; return y <= 0.04045 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a + 0.7152 * b + 0.0722 * c; };
  const contrast = (x, y) => { const [p, q] = [lum(rgb(x)), lum(rgb(y))].sort((m, n) => n - m); return Math.round(((p + 0.05) / (q + 0.05)) * 100) / 100; };
  // The value fields: each native input in the value area, its framed box.
  const fields = [...(area?.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio])') ?? [])].filter(visible).map((input) => {
    let box = input;
    for (let at = input; at && at !== area; at = at.parentElement) {
      const s = getComputedStyle(at);
      if (parseFloat(s.borderTopWidth) >= 1 && parseFloat(s.borderLeftWidth) >= 1) { box = at; break; }
    }
    const s = getComputedStyle(box);
    const host = input.closest('sf-input, sf-input-date, sf-dropdown, sf-input-quantity');
    const label = host?.querySelector('label, .sf-input-label, .sf-dropdown-label, [class*="label"]')?.textContent?.trim() ?? '';
    return {height: Math.round(r(box).height), border: parseFloat(s.borderTopWidth), contrast: contrast(s.borderTopColor, back(box.parentElement ?? box)),
      left: Math.round(r(box).left - r(surface).left), placeholder: input.placeholder || '', inputmode: input.inputMode || input.getAttribute('inputmode') || '',
      label: host?.getAttribute('label') || label, appearance: host?.getAttribute('appearance') || ''};
  });
  const rows = [...scope.querySelectorAll('.sf-choice-row')].filter(visible).map((row) => ({text: row.querySelector('.sf-checkbox-label, .sf-radio-label')?.textContent?.trim() ?? row.textContent.trim(),
    swatch: Boolean(row.querySelector('.sf-choice-swatch')), avatar: (() => { const a = row.querySelector('.sf-choice-avatar'); return a ? Math.round(r(a.querySelector('.sf-avatar, [class*="avatar"]') ?? a).height) : 0; })(),
    checkEnd: Math.round(r(surface).right - r(row.querySelector('input[type=checkbox], .sf-checkbox-box, .sf-checkbox-input') ?? row).right),
    radio: Boolean(row.querySelector('input[type=radio]'))}));
  const foot = sheet ? scope.querySelector('[data-sf-drawer-foot]') ?? host.querySelector('[slot="footer"]') : scope.querySelector('.sf-filter-window-foot');
  const text = (surface?.innerText ?? '') + ' ' + (sheet ? host.getAttribute('heading') ?? '' : '');
  return {
    sheet, heading: sheet ? host.getAttribute('heading') : host.getAttribute('label'),
    width: Math.round(r(surface)?.width ?? 0),
    band: bandField && visible(bandField) ? {height: Math.round(r(bandField).height), text: scope.querySelector('.sf-filter-window-condition input')?.value ?? ''} : null,
    old: scope.querySelectorAll('.sf-filter-operator-inputs, [data-sf-filter-part], sf-input[appearance="filled"], sf-input[appearance="plain"]').length,
    areaInset: area ? Math.round(r(area).left - r(surface).left + parseFloat(getComputedStyle(area).paddingLeft)) : null,
    fields, rows, footer: Boolean(foot && foot.querySelector('[data-action="apply"]')),
    note: scope.querySelector('.sf-filter-window-note')?.textContent?.trim() ?? '',
    technical: [/[A-Z][a-z]+\/[A-Z][a-z_]+/u, /#[0-9a-f]{6}\b/iu, /\b(not_in|not_empty|starts_with|kind_in|startsWith|not-empty)\b/u].filter((re) => re.test(text)).map(String),
    text: text.slice(0, 300),
  };
};

const surfaceSpot = (selector) => {
  const host = document.querySelector('[data-sf-filter-window]');
  const scope = host?.localName === 'sf-drawer' ? host.getDrawerRoot?.() ?? host : host;
  const node = selector === 'apply' ? [scope, host].map((one) => one?.querySelector('[data-action="apply"] > button, [data-action="apply"]')).find(Boolean)
    : scope?.querySelector(selector);
  const b = node?.getBoundingClientRect();
  return b && b.width ? [b.left + b.width / 2, b.top + b.height / 2] : null;
};
const rowSpot = (name) => {
  const host = document.querySelector('[data-sf-filter-window]');
  const scope = host?.localName === 'sf-drawer' ? host.getDrawerRoot?.() ?? host : host;
  const row = [...(scope?.querySelectorAll('.sf-choice-row') ?? [])].find((one) => (one.querySelector('.sf-checkbox-label')?.textContent ?? one.textContent).trim() === name);
  row?.scrollIntoView({block: 'nearest'});
  const b = row?.getBoundingClientRect();
  return b && b.width ? [b.left + b.width / 2, b.top + b.height / 2] : null;
};
const optionSpot = (name) => {
  const node = [...document.querySelectorAll('[role="listbox"] [role="option"]')].filter((one) => one.getBoundingClientRect().height > 0)
    .find((one) => one.textContent.trim() === name);
  node?.scrollIntoView({block: 'nearest'});
  const b = node?.getBoundingClientRect();
  return b ? [b.left + b.width / 2, b.top + b.height / 2] : null;
};
const optionTexts = () => [...document.querySelectorAll('[role="listbox"] [role="option"]')].filter((one) => one.getBoundingClientRect().height > 0).map((one) => one.textContent.trim());
const inputSpots = () => {
  const host = document.querySelector('[data-sf-filter-window]');
  const scope = host?.localName === 'sf-drawer' ? host.getDrawerRoot?.() ?? host : host;
  return [...(scope?.querySelectorAll('.sf-filter-window-value input:not([type=hidden]):not([type=checkbox])') ?? [])]
    .filter((one) => one.getBoundingClientRect().width > 0 && !one.closest('sf-dropdown')).map((one) => { const b = one.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
};

const evidence = {};
for (const width of WIDTHS) {
  for (const theme of ['light', 'dark']) {
    for (let load = 1; load <= LOADS; load += 1) {
      const at = `${width} ${theme} #${load}`;
      const phone = width < 600;
      // The size ladder takes its touch step below 60rem (core _sf_css__size.scss): 768 has the phone's heights in a popover.
      const touch = width < 960;
      const context = await browser.newContext({viewport: {width, height: phone ? 800 : 900}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce', hasTouch: phone});
      const tab = await context.newPage();
      const errors = watchConsole(tab);
      await tab.goto(server.page(russianPage({theme, head: HEAD, body: BODY})));
      await tab.waitForFunction((count) => window.SF?.fieldRenderers?.filterWindow?.open && document.querySelectorAll('sf-button > button').length >= count, FIELDS.length + 1, {timeout: 30_000});
      await tab.evaluate((fields) => {
        window.__answers = {};
        const list = [...fields, {key: 'compact', field: {label: 'Мест', propertyType: 'number', unit: 'шт'}}];
        for (const {key, field} of list) {
          const one = {key, ...field};
          document.querySelector(`#b-${key} > button`).addEventListener('click', (event) => {
            window.SF.fieldRenderers.filterWindow.open({anchor: event.currentTarget, field: one, value: {}}).then((answer) => {
              window.__answers[key] = {answer, summary: answer?.value ? window.SF.fieldRenderers.filterWindow.summary(one, answer.value, document.body) : null,
                offered: (window.SF.fieldRenderers.filterWindow.offered?.(one) ?? "absent")};
            });
          });
        }
      }, FIELDS);
      await tab.evaluate(() => document.fonts.ready);
      const press = async (spot) => {
        if (!spot) return false;
        if (phone) await tab.touchscreen.tap(spot[0], spot[1]);
        else await tab.mouse.click(spot[0], spot[1]);
        return true;
      };
      const open = async (key) => {
        // A window left open by a failed step is closed first, so one fault stays one fault.
        if (await tab.evaluate(() => Boolean(document.querySelector('[data-sf-filter-window]')))) {
          await tab.keyboard.press('Escape');
          await tab.waitForFunction(() => !document.querySelector('[data-sf-filter-window]'), null, {timeout: 5000}).catch(() => {});
        }
        const b = await tab.evaluate((id) => { const n = document.querySelector(`#b-${id} > button`); n.scrollIntoView({block: 'center'}); const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, key);
        await press(b);
        await tab.waitForFunction(() => {
          const host = document.querySelector('[data-sf-filter-window]');
          const scope = host?.localName === 'sf-drawer' ? host.getDrawerRoot?.() ?? host : host;
          // The page's first window also fetches the dropdown of its band: 210 to 350 ms, on the released pair too.
          return Boolean(scope?.querySelector('.sf-filter-window-fields')) && [...scope.querySelectorAll('sf-dropdown')].every((node) => node.querySelector('.sf-dropdown-field'));
        }, null, {timeout: 10_000}).catch(() => {});
        await tab.waitForTimeout(phone ? 450 : 250);
      };
      const closed = () => tab.waitForFunction(() => !document.querySelector('[data-sf-filter-window]'), null, {timeout: 5000}).catch(() => false);
      const record = {};
      for (const one of FIELDS) {
        const label = `${at} ${one.key} (${one.search})`;
        await open(one.key);
        const first = await tab.evaluate(READ);
        record[one.key] = {first};
        if (!first) { ok(`${label}: the window opens by a press`, false, 'no window'); continue; }
        ok(`${label}: FC-1 no former per-type control in the window`, first.old === 0, first);
        const banded = !['boolean', 'secret', 'none'].includes(one.search);
        ok(`${label}: FC-2 ${banded ? 'a band' : 'no band'}`, banded ? Boolean(first.band) : !first.band, first.band);
        if (banded && first.band) {
          ok(`${label}: FC-4 band ${first.band.height} = the search row (${touch ? 44 : 48})`, first.band.height === (touch ? 44 : 48), first.band);
          await press(await tab.evaluate(surfaceSpot, '.sf-filter-window-condition .sf-dropdown-field'));
          await tab.waitForFunction(() => [...document.querySelectorAll('[role="listbox"] [role="option"]')].some((node) => node.getBoundingClientRect().height > 0), null, {timeout: 5000}).catch(() => {});
          await tab.waitForTimeout(200);
          const menu = await tab.evaluate(optionTexts);
          const want = await tab.evaluate((field) => window.SF.fieldRenderers.filterWindow.conditions(field).length, {key: one.key, ...one.field});
          record[one.key].menu = menu;
          ok(`${label}: FC-2 the band's menu lists the search type's ${want} conditions (${menu.length})`, menu.length === want, menu);
          ok(`${label}: FC-12 no operator id in the menu`, menu.every((text) => !SNAKE.test(text) || /^[а-яё ]+$/u.test(text)), menu);
          const pick = one.pick && menu.includes(one.pick) ? one.pick : menu[0];
          await press(await tab.evaluate(optionSpot, pick));
          await tab.waitForTimeout(300);
        }
        const now = await tab.evaluate(READ);
        record[one.key].now = now;
        // FC-3, FC-4, FC-5, FC-6, FC-13 on the value fields.
        if (now.fields.length) {
          const height = touch ? 36 : 40;
          ok(`${label}: FC-3 every value field framed, ≥ 3:1`, now.fields.every((f) => f.border >= 1 && f.contrast >= 3), now.fields);
          ok(`${label}: FC-4 value fields ${height} px`, now.fields.every((f) => f.height === height), now.fields.map((f) => f.height));
          ok(`${label}: FC-5 no unit or sign as a placeholder`, now.fields.every((f) => !/[₽$€%]|^(шт|кг)$/u.test(f.placeholder)), now.fields.map((f) => f.placeholder));
          ok(`${label}: FC-6 the fields start at the window's inset (${now.areaInset})`, now.areaInset >= 12 && now.fields.every((f) => Math.abs(f.left - now.areaInset) <= 1 || f.left > now.areaInset + 40), {inset: now.areaInset, left: now.fields.map((f) => f.left)});
          if (one.labels) ok(`${label}: FC-5 the unit in the labels (${one.labels.join(' · ')})`, one.labels.every((text) => now.fields.some((f) => f.label === text) || now.text.includes(text)), now.fields.map((f) => f.label));
          if (one.inputmode) ok(`${label}: FC-13 the ${one.inputmode} keyboard`, now.fields.every((f) => f.inputmode === one.inputmode), now.fields.map((f) => f.inputmode));
        }
        ok(`${label}: FC-12 no zone id, hex code or operator id in the window`, now.technical.length === 0, now);
        if (phone) ok(`${label}: FC-13 a bottom sheet named by the field`, now.sheet && now.heading === one.field.label, {sheet: now.sheet, heading: now.heading});
        if (one.none) {
          ok(`${label}: FC-9 nothing to search -- words, no field, no footer`, now.note && !now.fields.length && !now.rows.length && !now.footer, now);
          const offered = await tab.evaluate((field) => (window.SF.fieldRenderers.filterWindow.offered?.(field) ?? "absent"), {key: one.key, ...one.field});
          ok(`${label}: FC-9 the field is not offered in a list's filter fields`, offered === false, offered);
          await tab.keyboard.press('Escape');
          await closed();
          continue;
        }
        ok(`${label}: the footer's «Применить»`, now.footer, now.footer);
        if (one.search === 'boolean') ok(`${label}: FC-8 three rows with checks, no radio`, now.rows.length === 3 && now.rows.every((row) => !row.radio), now.rows);
        if (one.search === 'secret') ok(`${label}: FC-9 two rows, no input`, now.rows.length === 2 && !now.fields.length, now.rows);
        if (one.search === 'colour') ok(`${label}: FC-7 colour rows: a swatch and a name, never a code`, now.rows.length > 0 && now.rows.every((row) => row.swatch && !/^#/u.test(row.text)), now.rows);
        if (one.search === 'file') ok(`${label}: FC-7 file rows are the kinds, never file names`, now.rows.length === 5 && now.rows.every((row) => !/\.pdf$/u.test(row.text)), now.rows.map((row) => row.text));
        if (one.key === 'manager') {
          ok(`${label}: R43 «Я» first`, now.rows[0]?.text === 'Я', now.rows.map((row) => row.text));
          ok(`${label}: R51 every person has a circle at the cell's line (${phone ? 'phone' : '20'} px)`, now.rows.every((row) => row.avatar > 0 && row.avatar <= 20), now.rows.map((row) => row.avatar));
        }
        if (now.rows.length > 1) {
          const ends = now.rows.map((row) => row.checkEnd);
          ok(`${label}: FC-7b the checks at one distance from the end (${Math.min(...ends)}–${Math.max(...ends)})`, Math.max(...ends) - Math.min(...ends) <= 0.5, ends);
        }
        // The value: rows pressed, fields typed into.
        for (const name of one.rows ?? []) await press(await tab.evaluate(rowSpot, name));
        if (one.type) {
          const spots = await tab.evaluate(inputSpots);
          for (const [index, text] of one.type.entries()) {
            if (!spots[index] || !text) continue;
            await press(spots[index]);
            await tab.keyboard.type(text);
          }
          if (one.key === 'prepay') {
            // «Валюта» chosen by a press.
            await press(await tab.evaluate(surfaceSpot, '.sf-filter-window-currency .sf-dropdown-field'));
            await tab.waitForTimeout(250);
            await press(await tab.evaluate(optionSpot, (await tab.evaluate(optionTexts)).find((text) => /^RUB/u.test(text))));
            await tab.waitForTimeout(250);
          }
        }
        await tab.waitForTimeout(150);
        await press(await tab.evaluate(surfaceSpot, 'apply'));
        await closed();
        await tab.waitForTimeout(150);
        const got = await tab.evaluate((key) => window.__answers[key] ?? null, one.key);
        record[one.key].answer = got;
        ok(`${label}: FC-10 «Применить» answers ${JSON.stringify(one.want)}`, got?.answer?.action === 'apply' && JSON.stringify(got.answer.value) === JSON.stringify(one.want), got);
        ok(`${label}: FC-10 snake_case operator only`, SNAKE.test(got?.answer?.value?.operator ?? ''), got?.answer?.value);
        if (one.words) ok(`${label}: FC-11 the button's words «${one.words}»`, got?.summary?.words?.replace(/[\u00a0\u202f]/gu, ' ') === one.words, got?.summary);
        // Reopen shows it again (FC-10).
        if (['comment', 'paid', 'state'].includes(one.key)) {
          await tab.evaluate(({key, field, value}) => {
            const anchor = document.querySelector(`#b-${key} > button`);
            window.SF.fieldRenderers.filterWindow.open({anchor, field: {key, ...field}, value});
          }, {key: one.key, field: one.field, value: one.want});
          await tab.waitForTimeout(phone ? 600 : 400);
          const again = await tab.evaluate(() => {
            const host = document.querySelector('[data-sf-filter-window]');
            const scope = host?.localName === 'sf-drawer' ? host.getDrawerRoot?.() ?? host : host;
            return {input: scope?.querySelector('.sf-filter-window-value input')?.value ?? null,
              checked: [...(scope?.querySelectorAll('.sf-choice-row') ?? [])].filter((row) => row.querySelector('input:checked')).map((row) => row.textContent.trim())};
          });
          ok(`${label}: FC-10 reopening shows the condition again`, one.key === 'comment' ? again.input === 'двор' : again.checked.length === one.want.values.length, again);
          await tab.keyboard.press('Escape');
          await closed();
        }
      }
      // Compact density (FC-4): 32 fields, a 40 band.
      if (!phone) {
        await open('compact');
        const c = await tab.evaluate(READ);
        ok(`${at} compact: FC-4 value fields 32, band 40`, c?.band?.height === 40 && c.fields.length === 2 && c.fields.every((f) => f.height === 32), c);
        await tab.keyboard.press('Escape');
        await closed();
        // The keyboard path: Tab into the field, type, Enter, Tab to «Применить», Enter.
        await open('comment');
        let focused = '';
        for (let step = 0; step < 8 && focused !== 'value'; step += 1) {
          await tab.keyboard.press('Tab');
          focused = await tab.evaluate(() => (document.activeElement?.closest?.('.sf-filter-window-value') ? 'value' : document.activeElement?.localName ?? ''));
        }
        await tab.keyboard.type('отчёт');
        await tab.keyboard.press('Enter');
        let onApply = false;
        for (let step = 0; step < 6 && !onApply; step += 1) {
          await tab.keyboard.press('Tab');
          onApply = await tab.evaluate(() => Boolean(document.activeElement?.closest?.('[data-action="apply"]')));
        }
        await tab.keyboard.press('Enter');
        await closed();
        await tab.waitForTimeout(150);
        const kb = await tab.evaluate(() => window.__answers.comment ?? null);
        ok(`${at} keyboard: Tab into the field, type, Tab to «Применить», Enter`, focused === 'value' && onApply && JSON.stringify(kb?.answer?.value) === JSON.stringify({operator: 'contains', value: 'отчёт'}), {focused, onApply, kb});
      }
      evidence[at] = record;
      const own = errors.filter((text) => !/palette of «colour2» has colours without names/u.test(text));
      const hostError = errors.filter((text) => /palette of «colour2» has colours without names/u.test(text));
      ok(`${at}: console clean (the unnamed palette reported once: ${hostError.length})`, own.length === 0 && hostError.length === 1, errors.join(' | '));
      await context.close();
    }
  }
}
await browser.close();
await server.close();
if (process.env.FILTER_C444_EVIDENCE) {
  const {writeFileSync} = await import('node:fs');
  writeFileSync(process.env.FILTER_C444_EVIDENCE, JSON.stringify(evidence, null, 1));
}
report();
