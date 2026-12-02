#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [loads] [shots-dir]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// Group build 25, in a browser, at 1440 and 390, light and dark, three loads,
// by real presses:
// 1. sf-settings (C08): a checked field row of a fields list takes no fill --
//    the check is the mark -- before and after a press on a row; the chosen
//    option of a choice of one keeps the light fill; a checked unavailable row
//    has the unavailable ink and its check is dimmed; the selected tab's line
//    lies on the head's line (0 px).
// 2. sf-form (C165 (3), FK-11): a choice of two short options is the row of
//    radios (a press chooses), a choice of four is the dropdown. FK-11 (owner
//    ruling 2026-12-02): two and three short options stay one line at every
//    width, 390 too; a row that does not fit (a 10rem box) wraps, nothing
//    stands outside the box, and the options never fold to a column.
// 3. sf-bulk-actions place="row" (C441): after a press on «Выбрать все 48»
//    the row never overflows its bar; where it does not fit one line (390) it
//    wraps onto a second line, the line between count and actions not drawn;
//    at 1440 it stays one line.
// 4. G-35: the inline editor's toolbar stands inside the <main> that holds
//    the edited text (not loose in body), drawn at the same place as before.
// 6. G-34: the shared sf-menu-context host is named while open, unnamed when
//    closed, named again on the next opening (real presses, Escape).
// 7. sf-segmented folded: the dropdown's options are {value, label}.
// 5. The first-paint platform pin: a page that says it is Linux, opened as
//    the first-paint tools open one (freezeClock), reports the Mac's platform,
//    and a <kbd data-sf-shortcut> prints ⌘ (component.kbd, isApplePlatform).
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {serveBuild, russianPage, launchBrowser, watchConsole, CASES, results} from '../support/build-pages.mjs';
import {freezeClock} from '../../scripts/first-paint-lib.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const LOADS = Number(process.argv[3]) || 3;
const SHOTS = process.argv[4] || '';
if (SHOTS) mkdirSync(SHOTS, {recursive: true});
const server = await serveBuild(process.argv[2]);
const browser = await launchBrowser(chromium);
const {ok, report} = results();
const evidence = {};
const transparent = (colour) => colour === 'rgba(0, 0, 0, 0)' || colour === 'transparent';

const ink = (tab, token) => tab.evaluate((name) => {
  const probe = document.createElement('i');
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}, token);

// 1. sf-settings ---------------------------------------------------------------
const SETTINGS = {items: [
  {type: 'group', text: 'Компьютер', items: [{id: 'cols', type: 'fields', text: 'Колонки', options: [
    {id: 'c0', text: 'Заказ', checked: true}, {id: 'c1', text: 'Состояние', checked: true, disabled: true},
    {id: 'c2', text: 'Клиент', checked: true}, {id: 'c3', text: 'Сумма'}, {id: 'c4', text: 'Доставка'},
  ]}]},
  {type: 'group', text: 'Вид', items: [{id: 'density', type: 'choice', text: 'Плотность', value: 'normal', options: [{id: 'compact', text: 'Плотно'}, {id: 'normal', text: 'Обычно'}]}]},
]};
const SETTINGS_BODY = `<main><sf-settings id="s" look="panel" size="1" search label="Колонки">
  <sf-button-icon slot="trigger" id="open" icon="view_column" appearance="outline" scheme="on-surface" aria-label="Колонки"></sf-button-icon>
  <script type="application/json" data-sf-settings>${JSON.stringify(SETTINGS)}</script></sf-settings></main>`;

const settingsRead = (tab) => tab.evaluate(() => {
  const rows = [...document.querySelectorAll('.sf-settings-panel .sf-settings-row')].filter((row) => row.getBoundingClientRect().height > 0);
  const head = document.querySelector('.sf-settings-panel-head');
  const label = head?.querySelector('.sf-button.selected > .sf-button-text-container');
  const after = label ? getComputedStyle(label, '::after') : null;
  return {
    rows: rows.map((row) => ({
      text: row.querySelector('.sf-settings-row-label')?.textContent.trim(),
      field: row.classList.contains('sf-settings-row--field'),
      option: row.classList.contains('sf-settings-row--option'),
      checked: row.hasAttribute('data-checked'),
      disabled: row.hasAttribute('data-disabled'),
      fill: getComputedStyle(row).backgroundColor,
      color: getComputedStyle(row).color,
      check: (() => { const check = row.querySelector('.sf-settings-row-check'); if (!check) return null; const probe = document.createElement('i'); probe.style.color = 'var(--sf-icon--color)'; check.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; })(),
    })),
    lineGap: label && head ? Math.round((head.getBoundingClientRect().bottom - (label.getBoundingClientRect().bottom - Number.parseFloat(after.bottom))) * 100) / 100 : null,
  };
});

for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const at = `settings ${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    await tab.goto(server.page(russianPage({theme, body: SETTINGS_BODY})));
    await tab.waitForFunction(() => customElements.get('sf-settings') && document.querySelector('#open > button'), null, {timeout: 20_000});
    await tab.evaluate(() => document.fonts.ready);
    await tab.click('#open > button');
    await tab.waitForFunction(() => document.querySelectorAll('.sf-settings-panel .sf-settings-row--field').length >= 5, null, {timeout: 10_000}).catch(() => {});
    await tab.waitForTimeout(300);
    const disabledInk = await ink(tab, '--sf-on-surface-disabled');
    const before = await settingsRead(tab);
    // A real press on «Сумма» checks it.
    await tab.locator('.sf-settings-panel .sf-settings-row--field', {hasText: 'Сумма'}).locator('.sf-settings-row-main').click();
    // The pointer leaves: the hover's state layer (8) is not the selection fill.
    await tab.mouse.move(1, 1);
    await tab.waitForTimeout(250);
    const pressed = await settingsRead(tab);
    if (SHOTS && load === 1) await tab.locator('.sf-settings-panel').first().screenshot({path: join(SHOTS, `settings-fields-${width}-${theme}.png`)}).catch(() => {});
    const checkedFields = pressed.rows.filter((row) => row.field && row.checked);
    ok(`${at}: a press on a field row checks it`, pressed.rows.find((row) => row.text === 'Сумма')?.checked === true, pressed.rows);
    const filled = [...before.rows, ...pressed.rows].filter((row) => row.field && row.checked && !transparent(row.fill));
    ok(`${at}: no checked field row is filled (C08), before and after the press`, filled.length === 0 && checkedFields.length === 4, {filled, checked: checkedFields.length});
    const off = pressed.rows.find((row) => row.disabled && row.checked);
    ok(`${at}: the checked unavailable row takes the unavailable ink and its check is dimmed`, off && off.color === disabledInk && off.check === disabledInk, {off, disabledInk});
    ok(`${at}: the selected tab's line lies on the head's line`, pressed.lineGap !== null && Math.abs(pressed.lineGap) <= 0.5, pressed.lineGap);
    // The choice of one keeps the fill on its chosen option.
    await tab.locator('.sf-settings-panel-head [role="tab"]', {hasText: 'Вид'}).click();
    await tab.waitForTimeout(300);
    const view = await settingsRead(tab);
    const chosen = view.rows.find((row) => row.option && row.checked);
    const primaryContainer = await tab.evaluate(() => { const probe = document.createElement('i'); probe.style.backgroundColor = 'var(--sf-primary-container)'; document.body.append(probe); const value = getComputedStyle(probe).backgroundColor; probe.remove(); return value; });
    ok(`${at}: the chosen option of a choice of one keeps the light fill`, chosen && chosen.fill === primaryContainer, {chosen, primaryContainer});
    if (SHOTS && load === 1) await tab.locator('.sf-settings-panel').first().screenshot({path: join(SHOTS, `settings-choice-${width}-${theme}.png`)}).catch(() => {});
    ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
    evidence[at] = {before, pressed, chosen};
    await context.close();
  }
}

// 2. sf-form -----------------------------------------------------------------------
const FORM_FIELDS = [
  {key: 'urgency', label: 'Срочность', propertyType: 'choice', options: [{value: 'normal', label: 'Обычная'}, {value: 'urgent', label: 'Срочно'}]},
  {key: 'channel', label: 'Канал', propertyType: 'choice', options: [{value: 'site', label: 'Сайт'}, {value: 'phone', label: 'Телефон'}, {value: 'mail', label: 'Почта'}, {value: 'shop', label: 'Магазин'}]},
  {key: 'delivery', label: 'Доставка', propertyType: 'choice', options: [{value: 'courier', label: 'Курьер'}, {value: 'post', label: 'Почта'}, {value: 'pickup', label: 'Самовывоз'}]},
];
const NARROW_ITEMS = JSON.stringify([{value: 'courier', label: 'Курьер'}, {value: 'post', label: 'Почта'}, {value: 'pickup', label: 'Самовывоз'}]);
for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const at = `form ${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    await tab.goto(server.page(russianPage({theme, body: `<main style="inline-size:min(100%,40rem)"><sf-form id="form" label="Заказ"></sf-form><div id="narrow" style="inline-size:10rem"><sf-input-choice appearance="list" flow="row" label="Доставка" name="narrow" value="courier" items='${NARROW_ITEMS}'></sf-input-choice></div></main>`})));
    await tab.waitForFunction(() => customElements.get('sf-form'), null, {timeout: 20_000});
    await tab.evaluate((fields) => { const form = document.getElementById('form'); form.fields = fields; form.value = {urgency: 'normal', channel: 'site', delivery: 'courier'}; }, FORM_FIELDS);
    await tab.waitForFunction(() => document.querySelector('#form .sf-form-field[data-key="channel"]') && document.querySelector('#form .sf-form-field[data-key="urgency"] input[value="urgent"]') && document.querySelector('#form .sf-form-field[data-key="delivery"] input[value="pickup"]') && document.querySelectorAll('#narrow input[type="radio"]').length === 3, null, {timeout: 20_000}).catch(() => {});
    await tab.waitForTimeout(300);
    const read = () => tab.evaluate(() => {
      const field = (key) => document.querySelector(`#form .sf-form-field[data-key="${key}"]`);
      const radios = [...(field('urgency')?.querySelectorAll('input[type="radio"]') ?? [])].map((input) => input.getBoundingClientRect());
      return {
        urgencyList: Boolean(field('urgency')?.querySelector('sf-input-choice[appearance="list"]')),
        urgencyRow: radios.length === 2 && Math.abs(radios[0].top - radios[1].top) < 1,
        urgencyChecked: field('urgency')?.querySelector('input[type="radio"]:checked')?.value ?? null,
        channelList: Boolean(field('channel')?.querySelector('sf-input-choice[appearance="list"]')),
        channelDropdown: Boolean(field('channel')?.querySelector('sf-dropdown, .sf-dropdown')),
        value: document.getElementById('form').value,
        // FK-11: the row of a field, and of the narrow 10rem box: tops of the radios, the options box, the direction.
        rows: Object.fromEntries([['urgency', field('urgency')], ['delivery', field('delivery')], ['narrow', document.getElementById('narrow')]].map(([key, host]) => {
          const box = host?.querySelector('.sf-choice-options');
          const rect = box?.getBoundingClientRect();
          const tops = [...(host?.querySelectorAll('input[type="radio"]') ?? [])].map((input) => Math.round(input.getBoundingClientRect().top));
          const rows = [...(box?.children ?? [])].map((row) => row.getBoundingClientRect());
          return [key, {
            count: tops.length,
            lines: new Set(tops).size,
            direction: box ? getComputedStyle(box).flexDirection : null,
            box: rect ? Math.round(rect.width) : 0,
            // The options' natural one-line width: their widths and the gaps between them.
            need: rows.length ? Math.round(rows.reduce((sum, r) => sum + r.width, 0) + (rows.length - 1) * (parseFloat(getComputedStyle(box).columnGap) || 0)) : 0,
            inside: rect ? rows.every((r) => r.left >= rect.left - 0.5 && r.right <= rect.right + 0.5) : false,
          }];
        })),
      };
    });
    const first = await read();
    await tab.locator('#form .sf-form-field[data-key="urgency"] label, #form .sf-form-field[data-key="urgency"] .sf-choice-row', {hasText: 'Срочно'}).first().click();
    await tab.waitForTimeout(200);
    const after = await read();
    if (SHOTS && load === 1) await tab.locator('main').screenshot({path: join(SHOTS, `form-choice-${width}-${theme}.png`)}).catch(() => {});
    ok(`${at}: two short options are the list of radios`, first.urgencyList, first);
    ok(`${at}: ... in one row`, first.urgencyRow, first);
    // FK-11 (owner ruling 2026-12-02): a short row stays one line wherever it fits, at every width.
    for (const key of ['urgency', 'delivery']) {
      const row = first.rows[key];
      ok(`${at}: FK-11 ${key}: ${row.count} short options fit (${row.need} <= ${row.box}) and stand on one line, direction row`, row.count >= 2 && row.need <= row.box && row.lines === 1 && row.direction === 'row', row);
    }
    const narrow = first.rows.narrow;
    ok(`${at}: FK-11 narrow: a row that does not fit (${narrow.need} > ${narrow.box}) wraps, stays a row, nothing outside the box`, narrow.count === 3 && narrow.need > narrow.box && narrow.lines >= 2 && narrow.direction === 'row' && narrow.inside, narrow);
    ok(`${at}: a press chooses «Срочно»`, after.urgencyChecked === 'urgent' && after.value?.urgency === 'urgent', after);
    ok(`${at}: four options are the dropdown, not a list`, !first.channelList && first.channelDropdown, first);
    ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
    evidence[at] = {first, after};
    await context.close();
  }
}

// 3. sf-bulk-actions place="row" -----------------------------------------------------
const BULK = {count: 10, 'page-count': 10, total: 48, place: 'row', size: '1', actions: [
  {id: 'paid', text: 'Отметить оплаченными', icon: 'payments'}, {id: 'manager', text: 'Передать менеджеру', icon: 'person'},
  {id: 'export', text: 'Выгрузить', icon: 'download'}, {id: 'delete', text: 'Удалить', icon: 'delete'},
]};
const bulkRead = (tab) => tab.evaluate(() => {
  const root = document.querySelector('#bulk > .sf-bulk-actions');
  const parts = [...root.querySelectorAll('.sf-bulk-actions__clear > button, .sf-bulk-actions__count, .sf-bulk-actions__offer > button, .sf-bulk-actions__actions > * > button, .sf-bulk-actions__more > button')]
    .map((part) => part.getBoundingClientRect()).filter((box) => box.height > 0);
  const tops = [...new Set(parts.map((box) => Math.round(box.top + box.height / 2)))];
  const line = root.querySelector('.sf-bulk-actions__line');
  return {
    text: root.querySelector('.sf-bulk-actions__count')?.textContent.trim(),
    offer: root.querySelector('.sf-bulk-actions__offer > button')?.textContent.trim() ?? null,
    scrollWidth: root.scrollWidth, clientWidth: root.clientWidth,
    height: Math.round(root.getBoundingClientRect().height),
    lines: tops.length,
    rightmost: Math.round(Math.max(...parts.map((box) => box.right))), barRight: Math.round(root.getBoundingClientRect().right),
    wrap: root.classList.contains('sf-bulk-actions--wrap'), held: root.classList.contains('sf-bulk-actions--held'),
    lineShown: line ? getComputedStyle(line).display !== 'none' : null,
    controlHeight: Math.round(root.querySelector('.sf-bulk-actions__clear > button')?.getBoundingClientRect().height ?? 0),
  };
});
for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const at = `bulk row ${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 700}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    const attrs = Object.entries(BULK).filter(([key]) => key !== 'actions').map(([key, value]) => `${key}="${value}"`).join(' ');
    await tab.goto(server.page(russianPage({theme, body: `<main><div class="sf-card" style="padding:0;overflow:hidden"><sf-bulk-actions id="bulk" ${attrs}></sf-bulk-actions></div></main>`})));
    await tab.waitForFunction(() => customElements.get('sf-bulk-actions'), null, {timeout: 20_000});
    await tab.evaluate((actions) => {
      const bulk = document.getElementById('bulk');
      bulk.actions = actions;
      // The host owns the selection: on the bar's clear it empties it, as a table does.
      bulk.addEventListener('sf-bulk-actions-clear', () => bulk.setAttribute('count', '0'));
    }, BULK.actions);
    await tab.waitForFunction(() => document.querySelector('#bulk .sf-bulk-actions__offer > button'), null, {timeout: 10_000}).catch(() => {});
    await tab.waitForTimeout(400);
    const start = await bulkRead(tab);
    await tab.locator('#bulk .sf-bulk-actions__offer > button').click();
    await tab.waitForTimeout(500);
    const all = await bulkRead(tab);
    if (SHOTS && load === 1) await tab.locator('main .sf-card').screenshot({path: join(SHOTS, `bulk-row-all-${width}-${theme}.png`)}).catch(() => {});
    ok(`${at}: a press on «Выбрать все 48» selects all`, /48/u.test(all.text || ''), all);
    ok(`${at}: the row never overflows its bar, before and after`, start.scrollWidth <= start.clientWidth && all.scrollWidth <= all.clientWidth && all.rightmost <= all.barRight, {start, all});
    if (width >= 768) ok(`${at}: one line at a desktop width`, all.lines === 1 && !all.wrap, all);
    else ok(`${at}: at 390 the row wraps onto a second line, the line not drawn, control height kept`, all.wrap && !all.held && all.lines === 2 && all.lineShown === false && all.controlHeight > 0, all);
    // Clear by a real press on ×: the row hides; the offer comes back on a new selection.
    await tab.locator('#bulk .sf-bulk-actions__clear > button').click();
    await tab.waitForTimeout(300);
    const cleared = await tab.evaluate(() => { const bar = document.querySelector('#bulk > .sf-bulk-actions'); return bar ? {hidden: bar.hidden, display: getComputedStyle(bar).display, count: bar.querySelector('.sf-bulk-actions__count')?.textContent.trim(), html: bar.outerHTML.slice(0, 300)} : 'no bar'; });
    ok(`${at}: × clears and hides the row`, cleared?.hidden === true || cleared?.display === 'none', cleared);
    ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
    evidence[at] = {start, all};
    await context.close();
  }
}

// 4. G-35 inline toolbar ---------------------------------------------------------
const INLINE_BODY = '<main><p id="para" data-sf-composition-id="body">Первый абзац текста для правки на месте</p></main><sf-editor-inline></sf-editor-inline>';
for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const at = `inline toolbar ${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 800}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    await tab.goto(server.page(russianPage({theme, body: INLINE_BODY})));
    await tab.waitForFunction(() => customElements.get('sf-editor-inline') && window.SF?.InlineEditor?.startInlineEdit, null, {timeout: 20_000});
    await tab.evaluate(() => {
      window.edit = window.SF.Composition.startInlineEdit(document.getElementById('para'), {content: [{type: 'text', value: 'Первый абзац текста для правки на месте'}], nodeId: 'body', label: 'Абзац', toolbar: 'session'});
    });
    await tab.click('#para');
    await tab.keyboard.press('End');
    await tab.keyboard.type(' ещё');
    await tab.waitForTimeout(300);
    const state = await tab.evaluate(() => {
      const bar = document.querySelector('.sf-inline-editor-toolbar');
      const box = bar?.getBoundingClientRect();
      return {
        parent: bar?.parentElement?.localName ?? null,
        inMain: Boolean(bar?.closest('main')),
        shown: Boolean(bar) && !bar.hidden && box.width > 0,
        position: bar ? getComputedStyle(bar).position : null,
        box: box ? {top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width), height: Math.round(box.height)} : null,
        para: (() => { const p = document.getElementById('para').getBoundingClientRect(); return {top: Math.round(p.top), left: Math.round(p.left)}; })(),
        link: document.querySelector('.sf-inline-editor-link')?.parentElement?.localName ?? null,
      };
    });
    if (SHOTS && load === 1) await tab.screenshot({path: join(SHOTS, `inline-toolbar-${width}-${theme}.png`), clip: {x: 0, y: 0, width, height: 260}}).catch(() => {});
    ok(`${at}: the toolbar shows while typing`, state.shown, state);
    ok(`${at}: it stands inside <main>, not loose in body (G-35)`, state.inMain && state.parent === 'main', state);
    ok(`${at}: the link window stands there too`, state.link === 'main', state);
    ok(`${at}: still position: fixed`, state.position === 'fixed', state);
    // A press on Bold with the text selected applies the mark (the toolbar works where it stands).
    await tab.keyboard.press('Home');
    await tab.keyboard.press('Shift+End');
    await tab.locator('.sf-inline-editor-button--strong').click();
    await tab.waitForTimeout(150);
    const strong = await tab.evaluate(() => Boolean(document.querySelector('#para strong')));
    ok(`${at}: a press on Bold marks the text`, strong, strong);
    await tab.keyboard.press('Escape');
    ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
    evidence[at] = state;
    await context.close();
  }
}

// 5. The first-paint platform pin ------------------------------------------------
{
  const context = await browser.newContext({viewport: {width: 800, height: 400}});
  // The page says it is Linux, as a Linux runner's Chrome does.
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'platform', {get: () => 'Linux x86_64', configurable: true});
    if (navigator.userAgentData) Object.defineProperty(Object.getPrototypeOf(navigator.userAgentData), 'platform', {get: () => 'Linux', configurable: true});
  });
  const plain = await context.newPage();
  await plain.goto(server.page(russianPage({body: '<main><p>Отменить: <kbd id="k" data-sf-shortcut="mod+z"></kbd></p></main>'})));
  await plain.waitForFunction(() => document.getElementById('k').textContent.trim().length > 0, null, {timeout: 20_000}).catch(() => {});
  await plain.waitForTimeout(300);
  const linux = await plain.evaluate(() => ({platform: navigator.platform, text: document.getElementById('k').textContent.trim()}));
  const pinned = await context.newPage();
  await freezeClock(pinned, {name: 'platform'});
  await pinned.goto(server.page(russianPage({body: '<main><p>Отменить: <kbd id="k" data-sf-shortcut="mod+z"></kbd></p></main>'})));
  await pinned.waitForFunction(() => document.getElementById('k').textContent.trim().length > 0, null, {timeout: 20_000}).catch(() => {});
  await pinned.waitForTimeout(300);
  const mac = await pinned.evaluate(() => ({platform: navigator.platform, uaData: navigator.userAgentData?.platform ?? null, text: document.getElementById('k').textContent.trim()}));
  ok('platform: a Linux page names Ctrl', /Linux/u.test(linux.platform) && /Ctrl/u.test(linux.text), linux);
  ok('platform: the same page opened as the first-paint tools open it is the Mac\'s and prints ⌘', mac.platform === 'MacIntel' && (mac.uaData === null || mac.uaData === 'macOS') && /⌘/u.test(mac.text), mac);
  evidence.platform = {linux, mac};
  await context.close();
}

// 6. G-34: the shared menu host is named only while open ------------------------
for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const at = `shared menu ${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 700}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    await tab.goto(server.page(russianPage({theme, body: '<main><button id="more" class="sf-button" type="button">Ещё</button></main>'})));
    await tab.waitForFunction(() => typeof window.SF?.menu?.open === 'function', null, {timeout: 20_000}).catch(() => {});
    await tab.evaluate(() => {
      const button = document.getElementById('more');
      button.addEventListener('click', () => { window.choice = window.SF.menu.open({anchor: button, label: 'Ещё', entries: [{id: 'a', text: 'Первый'}, {id: 'b', text: 'Второй'}]}); });
    });
    await tab.click('#more');
    await tab.waitForFunction(() => document.querySelector('[data-sf-menu-shared]')?.isOpen === true, null, {timeout: 10_000}).catch(() => {});
    const open = await tab.evaluate(() => ({label: document.querySelector('[data-sf-menu-shared]')?.getAttribute('aria-label') ?? null}));
    await tab.keyboard.press('Escape');
    await tab.waitForFunction(() => document.querySelector('[data-sf-menu-shared]')?.isOpen === false, null, {timeout: 10_000}).catch(() => {});
    await tab.waitForTimeout(200);
    const closed = await tab.evaluate(() => { const host = document.querySelector('[data-sf-menu-shared]'); return {exists: Boolean(host), open: host?.isOpen ?? null, label: host?.getAttribute('aria-label') ?? null}; });
    // A second opening names it again.
    await tab.click('#more');
    await tab.waitForFunction(() => document.querySelector('[data-sf-menu-shared]')?.isOpen === true, null, {timeout: 10_000}).catch(() => {});
    const again = await tab.evaluate(() => document.querySelector('[data-sf-menu-shared]')?.getAttribute('aria-label') ?? null);
    await tab.keyboard.press('Escape');
    ok(`${at}: open, the shared host is named by its control`, open.label === 'Ещё', open);
    ok(`${at}: closed, the shared host carries no name (G-34)`, closed.exists && closed.open === false && closed.label === null, closed);
    ok(`${at}: the next opening names it again`, again === 'Ещё', again);
    ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
    evidence[at] = {open, closed, again};
    await context.close();
  }
}

// 7. sf-segmented folded: the dropdown's options are {value, label} --------------
for (const {width, theme} of CASES) {
  for (let load = 1; load <= LOADS; load += 1) {
    const at = `segmented folded ${width} ${theme} #${load}`;
    const context = await browser.newContext({viewport: {width, height: 500}, colorScheme: theme, locale: 'ru-RU', reducedMotion: 'reduce'});
    const tab = await context.newPage();
    const errors = watchConsole(tab);
    const items = JSON.stringify({items: [{value: 'd', label: 'Сегодняшний день'}, {value: 'w', label: 'Текущая неделя'}, {value: 'm', label: 'Весь этот месяц', count: 12}, {value: 'y', label: 'Весь год'}]});
    await tab.goto(server.page(russianPage({theme, body: `<main><div style="inline-size:12rem"><sf-segmented id="seg" aria-label="Период" size="1" value="w"><script type="application/json" data-sf-settings>${items}</script></sf-segmented></div></main>`})));
    await tab.waitForFunction(() => document.querySelector('#seg sf-dropdown'), null, {timeout: 20_000}).catch(() => {});
    await tab.waitForTimeout(400);
    const read = await tab.evaluate(() => {
      const seg = document.getElementById('seg');
      const dropdown = document.querySelector('#seg sf-dropdown');
      // What the element hands its dropdown (the dropdown's own options getter is its normalized list).
      const options = dropdown && typeof seg.foldedOptions === 'function' ? seg.foldedOptions().map((option) => ({...option})) : null;
      const noted = (window.SF?.deprecations?.list?.() ?? []).filter((entry) => entry?.component === 'sf-dropdown' && entry?.from === 'text').map((entry) => ({component: entry.component, from: entry.from, to: entry.to}));
      return {folded: Boolean(dropdown), options, noted};
    });
    ok(`${at}: a narrow sf-segmented folds into the dropdown`, read.folded, read);
    ok(`${at}: every option is {value, label}, none carries the dated text`, Array.isArray(read.options) && read.options.length === 4 && read.options.every((option) => typeof option.label === 'string' && !('text' in option)) && read.options[2].label === 'Весь этот месяц · 12', read.options);
    ok(`${at}: sf-dropdown notes no dated option text`, read.noted.length === 0, read.noted);
    if (SHOTS && load === 1) await tab.locator('main').screenshot({path: join(SHOTS, `segmented-folded-${width}-${theme}.png`)}).catch(() => {});
    ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
    evidence[at] = read;
    await context.close();
  }
}

await browser.close();
await server.close();
console.log(JSON.stringify(evidence));
report();
