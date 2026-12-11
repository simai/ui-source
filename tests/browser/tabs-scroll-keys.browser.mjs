#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [loads] [concurrency]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// A scrolling row (sf-tabs overflow="scroll") walked with real key presses
// (sf-tabs 1.7.3, GB28 acceptance N1.1 and N1.3):
//
// - After every arrow, Home and End press the selected tab is the expected
//   one, holds the focus and stands whole in the row's view (1 px of
//   rounding allowed). Before 1.7.3 a tab half under the far edge stayed cut:
//   the row's smooth scrollBy was stopped by the browser's own focus scroll,
//   which leaves a partly shown element as it is (3 of 39 cases at 1440,
//   12 of 39 at 390 in the acceptance probe).
// - Ten presses without a pause, then the row comes to rest with the last
//   selected tab whole in view.
// - With the edge fade (.sf-tabs--edge-fade) the selected tab never stands
//   under a fade that is drawn, and the edge mark reads «start» at the row's
//   end and «end» back at its start, in rtl as in ltr (before 1.7.3 rtl
//   stopped the row one pixel short of its end and the mark stayed «both»),
//   after the keys and after a written index.
//
// 1440, 768 and 390; ltr and rtl; light and dark; three loads. A clean console.
import {chromium} from 'playwright';
import {serveBuild, russianPage, launchBrowser, watchConsole, results} from '../support/build-pages.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const LOADS = Number(process.argv[3]) || 3;
const CONCURRENCY = Number(process.argv[4]) || 3;
const server = await serveBuild(process.argv[2]);
const browser = await launchBrowser(chromium);
const {ok, report} = results();

const MANY = Array.from({length: 40}, (_, at) => `Раздел ${at + 1}`);
const MIXED = ['Обзор', 'Заказы', 'Клиенты и контрагенты', 'Доставка', 'История изменений', 'Документы', 'Платежи',
  'Склад', 'Аналитика продаж', 'Настройки', 'Журнал', 'Интеграции', 'Права доступа'];
const items = (labels) => JSON.stringify(labels.map((label, at) => ({id: `t${at}`, label})));
const ROWS = [
  {id: 'many', labels: MANY, box: '100%'},
  {id: 'mixed', labels: MIXED, box: 'min(100%, 560px)'},
  {id: 'fade', labels: MIXED, box: 'min(100%, 560px)', fade: true},
  {id: 'fadew', labels: MIXED, box: 'min(100%, 560px)', fade: true},
  {id: 'fadewmany', labels: MANY, box: '100%', fade: true},
];
const body = (dir) => `<main dir="${dir}" style="display:flex;flex-direction:column;gap:24px">${ROWS.map((row) => `<div style="inline-size:${row.box}"><sf-tabs id="${row.id}" overflow="scroll"${row.fade ? ' class="sf-tabs--edge-fade"' : ''} active-index="0" aria-label="Разделы" items='${items(row.labels)}'></sf-tabs></div>`).join('')}</main>`;

const READ = (id) => {
  const row = document.querySelector(`#${id} .sf-tabs-top`);
  const tab = row.querySelector('[role="tab"][aria-selected="true"]');
  const style = getComputedStyle(row);
  const rtl = style.direction === 'rtl';
  const rb = row.getBoundingClientRect();
  const tb = tab.getBoundingClientRect();
  const edge = row.getAttribute('data-sf-tabs-edge') ?? '';
  const pad = parseFloat(style.scrollPaddingInlineStart) || 0;
  const fadeLeft = edge === 'both' || edge === (rtl ? 'end' : 'start');
  const fadeRight = edge === 'both' || edge === (rtl ? 'start' : 'end');
  return {
    selected: tab.textContent.trim(),
    focused: document.activeElement === tab,
    inView: tb.left >= rb.left - 1 && tb.right <= rb.right + 1,
    out: [Math.round((rb.left - tb.left) * 10) / 10, Math.round((tb.right - rb.right) * 10) / 10],
    clearOfFade: (!fadeLeft || tb.left >= rb.left + pad - 1) && (!fadeRight || tb.right <= rb.right - pad + 1),
    scroll: row.scrollLeft,
    max: row.scrollWidth - row.clientWidth,
    edge,
  };
};
const settle = async (tab, id) => {
  let last = null;
  let still = 0;
  for (let at = 0; at < 150 && still < 6; at += 1) {
    await tab.waitForTimeout(40);
    const now = await tab.evaluate((key) => document.querySelector(`#${key} .sf-tabs-top`).scrollLeft, id);
    still = now === last ? still + 1 : 0;
    last = now;
  }
};
const clickFirst = async (tab, id) => {
  const at = await tab.evaluate((key) => {
    const box = document.querySelector(`#${key} [role="tab"]`).getBoundingClientRect();
    return {x: box.left + box.width / 2, y: box.top + box.height / 2};
  }, id);
  await tab.mouse.click(at.x, at.y);
  await settle(tab, id);
};

const CASES = [1440, 768, 390].flatMap((width) => ['ltr', 'rtl'].flatMap((dir) => ['light', 'dark'].map((theme) => ({width, dir, theme}))));
const VIEWS = CASES.flatMap((one) => Array.from({length: LOADS}, (_, at) => ({...one, load: at + 1})));
const evidence = {};

async function view({width, dir, theme, load}) {
  const at = `${width} ${dir} ${theme} #${load}`;
  const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: 'ru-RU'});
  const tab = await context.newPage();
  const errors = watchConsole(tab);
  await tab.goto(server.page(russianPage({theme, body: body(dir)})));
  await tab.waitForFunction((ids) => customElements.get('sf-tabs') && ids.every((id) => document.querySelector(`#${id} [role="tab"][aria-selected="true"]`)), ROWS.map((row) => row.id), {timeout: 20_000});
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(500);
  const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  const record = {walks: {}, marks: {}};
  const overflows = await tab.evaluate((ids) => ids.every((id) => {
    const row = document.querySelector(`#${id} .sf-tabs-top`);
    return row.scrollWidth > row.clientWidth + 1;
  }), ROWS.map((row) => row.id));
  ok(`${at}: every row overflows`, overflows);

  const press = async (id, key, expected, fade, bad, steps) => {
    await tab.keyboard.press(key);
    await settle(tab, id);
    const read = await tab.evaluate(READ, id);
    steps.count += 1;
    const good = read.selected === expected && read.focused && read.inView && (!fade || read.clearOfFade);
    if (!good) bad.push({key, expected, ...read});
    return read;
  };

  for (const row of ROWS.filter((one) => !one.id.startsWith('fadew'))) {
    const {id, labels, fade} = row;
    await tab.evaluate((key) => document.getElementById(key).scrollIntoView({block: 'center'}), id);
    await clickFirst(tab, id);
    const bad = [];
    const steps = {count: 0};
    for (let to = 1; to < labels.length; to += 1) await press(id, forward, labels[to], fade, bad, steps);
    for (let to = labels.length - 2; to >= 0; to -= 1) await press(id, back, labels[to], fade, bad, steps);
    const end = await press(id, 'End', labels.at(-1), fade, bad, steps);
    const home = await press(id, 'Home', labels[0], fade, bad, steps);
    // Ten presses with no pause: the row comes to rest on the last one.
    for (let count = 0; count < 10; count += 1) await tab.keyboard.press(forward);
    await settle(tab, id);
    const burst = await tab.evaluate(READ, id);
    ok(`${at} ${id}: after each of ${steps.count} arrow / Home / End presses the selected tab is whole in view and focused${fade ? ', clear of a drawn fade' : ''}`, bad.length === 0, bad.slice(0, 4));
    ok(`${at} ${id}: ten presses without a pause rest on «${labels[10]}» whole in view`, burst.selected === labels[10] && burst.focused && burst.inView && (!fade || burst.clearOfFade), burst);
    record.walks[id] = {presses: steps.count, bad: bad.length, first: bad.slice(0, 2), burst: [burst.selected, burst.out]};
    if (fade) {
      ok(`${at} ${id}: the edge mark reads «start» at the row's end after End`, end.edge === 'start', end);
      ok(`${at} ${id}: the edge mark reads «end» back at the row's start after Home`, home.edge === 'end', home);
      record.marks.keys = {end: [end.edge, end.scroll, end.max], home: [home.edge, home.scroll]};
    }
  }

  // A written index on a faded row: the marks at both ends (a row of 13
  // tabs of mixed widths and one of 40).
  for (const [id, labels] of [['fadew', MIXED], ['fadewmany', MANY]]) {
    const written = async (index) => {
      await tab.evaluate(([key, value]) => document.getElementById(key).setAttribute('active-index', String(value)), [id, index]);
      await settle(tab, id);
      return tab.evaluate(READ, id);
    };
    await tab.evaluate((key) => document.getElementById(key).scrollIntoView({block: 'center'}), id);
    const wend = await written(labels.length - 1);
    const wmid = await written(Math.floor(labels.length / 2));
    const whome = await written(0);
    ok(`${at} ${id}: a written last index stands whole in view, mark «start»`, wend.inView && wend.edge === 'start', wend);
    ok(`${at} ${id}: a written middle index stands clear of the fades, mark «both»`, wmid.inView && wmid.clearOfFade && wmid.edge === 'both', wmid);
    ok(`${at} ${id}: a written first index stands whole in view, mark «end»`, whome.inView && whome.edge === 'end', whome);
    record.marks[id] = {end: [wend.edge, wend.scroll, wend.max], middle: [wmid.edge, wmid.scroll], home: [whome.edge, whome.scroll]};
  }
  ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
  evidence[at] = record;
  await context.close();
}

const queue = [...VIEWS];
await Promise.all(Array.from({length: CONCURRENCY}, async () => {
  while (queue.length) await view(queue.shift());
}));
await browser.close();
await server.close();
console.log(JSON.stringify(evidence));
report();
