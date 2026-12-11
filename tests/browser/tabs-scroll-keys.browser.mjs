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
// - Two presses in one frame, both ways (1.7.3 round 2, desk return R1: the
//   second press found its tab in view before the first movement had started
//   and the row finished the first movement, the selected tab out of view):
//   End then Home, Home then End, the back arrow from the first tab (wrap to
//   the last) then forward (wrap to the first), and forward from the last
//   then back. A page that answers a key's change with goTo in the same task
//   (End answered with the first tab, Home with the last). The row comes to
//   rest with the selected tab whole, clear of a drawn fade, and clamped at
//   the row's start or end.
// - The person takes the row during its own movement (sf-tabs 1.7.4, desk
//   remark M1 on 1.7.3: End's slide ran on about a second in Chrome and
//   carried a pressed tab out of view; a wheel or a swipe given during it was
//   lost). End (or Home from the end) starts the slide on the row of 40; once
//   it is caught mid-way (10 % gone, 30 % left) a real input lands: a mouse
//   press on the tab at the row's middle, a touch tap there, a sideways wheel
//   against the slide, a touch swipe against it. At rest and 1.2 s later (past
//   the 1 s fallback) a pressed or tapped tab is selected, focused and whole
//   with the row stopped short of its end; a wheel or swipe left the row moved
//   back from where it stood when the input came. A page with touch.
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
    // Two presses in one frame: sent from the page in one task, as real
    // trusted key events cannot be, and through the keyboard back to back.
    const rest = async (expected, clamp) => {
      await settle(tab, id);
      const read = await tab.evaluate(READ, id);
      const clamped = clamp === 'start' ? Math.abs(read.scroll) <= 1 : Math.abs(Math.abs(read.scroll) - read.max) <= 1;
      return {...read, good: read.selected === expected && read.focused && read.inView && (!fade || read.clearOfFade) && clamped};
    };
    const flips = {};
    const flip = async (name, first, second, expected, clamp, setup) => {
      await tab.keyboard.press(setup); await settle(tab, id);
      await tab.keyboard.press(first);
      await tab.keyboard.press(second);
      const read = await rest(expected, clamp);
      flips[name] = read;
      ok(`${at} ${id}: ${name} with no pause rests on «${expected}» whole${fade ? ', clear of a drawn fade' : ''}, the row at its ${clamp}`, read.good, read);
    };
    await flip('End then Home', 'End', 'Home', labels[0], 'start', 'Home');
    await flip('Home then End', 'Home', 'End', labels.at(-1), 'end', 'End');
    await flip('back from the first then forward', back, forward, labels[0], 'start', 'Home');
    await flip('forward from the last then back', forward, back, labels.at(-1), 'end', 'End');
    // One task: two key events dispatched on the focused tab together.
    await tab.keyboard.press('Home'); await settle(tab, id);
    await tab.evaluate(() => {
      const target = document.activeElement;
      for (const key of ['End', 'Home']) target.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    });
    const task = await rest(labels[0], 'start');
    flips['End and Home in one task'] = task;
    ok(`${at} ${id}: End and Home in one task rest on «${labels[0]}» whole, the row at its start`, task.good, task);
    // A page answering the key's change with goTo in the same task.
    for (const [key, answer, clamp, setup] of [['End', 0, 'start', 'Home'], ['Home', labels.length - 1, 'end', 'End']]) {
      await tab.keyboard.press(setup); await settle(tab, id);
      await tab.evaluate(([key, value]) => {
        const element = document.getElementById(key);
        element.addEventListener('sf-tabs-change', () => element.goTo(value), {once: true});
      }, [id, answer]);
      await tab.keyboard.press(key);
      const read = await rest(labels[answer], clamp);
      flips[`${key} answered with goTo(${answer})`] = read;
      ok(`${at} ${id}: ${key} answered by the page with goTo(${answer}) in the same task rests on «${labels[answer]}» whole, the row at its ${clamp}`, read.good, read);
    }
    record.walks[id].flips = Object.fromEntries(Object.entries(flips).map(([name, read]) => [name, [read.selected, read.scroll, read.max, read.out, read.edge]]));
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
  record.takes = await takes({width, dir, theme, at});
}

// The take cases (1.7.4) on their own page with touch.
async function takes({width, dir, theme, at}) {
  const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: 'ru-RU', hasTouch: true});
  const tab = await context.newPage();
  const errors = watchConsole(tab);
  await tab.goto(server.page(russianPage({theme, body: body(dir)})));
  await tab.waitForFunction(() => customElements.get('sf-tabs') && document.querySelector('#many [role="tab"][aria-selected="true"]'), null, {timeout: 20_000});
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(500);
  const id = 'many';
  await clickFirst(tab, id);
  // Arm a watcher, press the key, wait until the slide is caught mid-way.
  const slide = async (key) => {
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      await tab.keyboard.press(key === 'End' ? 'Home' : 'End');
      await settle(tab, id);
      await tab.evaluate((toEnd) => {
        const row = document.querySelector('#many .sf-tabs-top');
        const room = row.scrollWidth - row.clientWidth;
        const goal = toEnd ? (getComputedStyle(row).direction === 'rtl' ? -room : room) : 0;
        const from = row.scrollLeft;
        window.__seen = {};
        for (const type of ['pointerdown', 'touchstart', 'wheel']) {
          row.addEventListener(type, (event) => {
            window.__seen[type] ??= {scroll: row.scrollLeft, tab: event.target.closest?.('[role="tab"]')?.textContent.trim() ?? null};
          }, {capture: true});
        }
        // The farthest the row gets towards the old goal from the input on
        // (where the input read it, or a frame Chrome draws past that).
        const toGoal = Math.sign(goal - from);
        const since = performance.now();
        const arm = window.__arm = (window.__arm ?? 0) + 1;
        window.__peak = null;
        const peak = () => {
          if (window.__arm !== arm) return;
          const first = Object.values(window.__seen)[0];
          if (first) {
            window.__peak ??= first.scroll;
            const now = row.scrollLeft;
            if ((now - window.__peak) * toGoal > 0) window.__peak = now;
          }
          if (performance.now() - since < 5000) requestAnimationFrame(peak);
        };
        requestAnimationFrame(peak);
        window.__caught = new Promise((done) => {
          const started = performance.now();
          const look = () => {
            const now = row.scrollLeft;
            if (Math.abs(now - from) >= 0.1 * room && Math.abs(goal - now) >= 0.3 * room) {
              const box = row.getBoundingClientRect();
              const middle = box.left + box.width / 2;
              const hit = [...row.querySelectorAll('[role="tab"]')].find((one) => {
                const b = one.getBoundingClientRect();
                return b.left <= middle && b.right >= middle;
              }).getBoundingClientRect();
              return done({caught: true, now, x: hit.left + hit.width / 2, y: hit.top + hit.height / 2});
            }
            if (Math.abs(goal - now) <= 1 || performance.now() - started > 3000) return done({caught: false, now});
            requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
      }, key === 'End');
      await tab.keyboard.press(key);
      const caught = await tab.evaluate(() => window.__caught);
      if (caught.caught) return {...caught, attempt};
      await settle(tab, id);
    }
    return null;
  };
  const cases = [['End', 'press'], ['Home', 'press'], ['End', 'tap'], ['End', 'wheel'], ['Home', 'wheel'], ['End', 'swipe']];
  const out = {};
  for (const [key, how] of cases) {
    const name = `${at} take: ${key}, then a ${how} during the slide`;
    const caught = await slide(key);
    if (!caught) {
      out[`${key} ${how}`] = 'not caught';
      ok(`${name}: the slide was caught mid-way in six tries`, false, 'the slide ended before it was caught');
      continue;
    }
    // Against the slide: End goes to the row's end (ltr +, rtl -), Home to 0.
    const sign = (key === 'End') === (dir === 'ltr') ? -1 : 1;
    if (how === 'press') await tab.mouse.click(caught.x, caught.y);
    if (how === 'tap') await tab.touchscreen.tap(caught.x, caught.y);
    if (how === 'wheel') {
      await tab.mouse.move(caught.x, caught.y);
      await tab.mouse.wheel(400 * sign, 0);
    }
    if (how === 'swipe') {
      await (await context.newCDPSession(tab)).send('Input.synthesizeScrollGesture', {
        // From the row's leading side, so the finger travels far enough at 390.
        x: Math.round(sign < 0 ? Math.max(caught.x - width * 0.2, 8) : Math.min(caught.x + width * 0.2, width - 8)), y: Math.round(caught.y),
        xDistance: -Math.round(Math.min(300, width * 0.5)) * sign, yDistance: 0,
        gestureSourceType: 'touch', speed: 1500,
      });
    }
    await settle(tab, id);
    await tab.waitForTimeout(1200);
    const first = await tab.evaluate(READ, id);
    await tab.waitForTimeout(300);
    const read = await tab.evaluate(READ, id);
    const seen = await tab.evaluate(() => window.__seen);
    const farthest = await tab.evaluate(() => window.__peak);
    const ranOn = Math.abs(read.scroll) <= 1 || Math.abs(Math.abs(read.scroll) - read.max) <= 1;
    const fails = [];
    if (how === 'press' || how === 'tap') {
      const pressed = seen.pointerdown?.tab ?? seen.touchstart?.tab;
      if (read.selected !== pressed) fails.push(`selected ${read.selected}, pressed ${pressed}`);
      if (!read.focused) fails.push('not focused');
      if (!read.inView) fails.push(`cut ${JSON.stringify(read.out)} at ${read.scroll}/${read.max}`);
      if (ranOn) fails.push(`the slide ran on to ${read.scroll}`);
    } else {
      const from = (how === 'wheel' ? seen.wheel : seen.touchstart)?.scroll;
      if (from === undefined || farthest === null) fails.push(`no ${how} reached the row`);
      else if ((read.scroll - farthest) * sign < (how === 'wheel' ? 100 : 30)) fails.push(`not moved back: ${Math.round(from)} at the ${how}, farthest ${Math.round(farthest)}, ${read.scroll} at rest of ${read.max}`);
      if (ranOn) fails.push(`the slide ran on to ${read.scroll}`);
    }
    if (read.scroll !== first.scroll) fails.push('the row still moved 1.2 s after rest');
    out[`${key} ${how}`] = [read.selected, Math.round(read.scroll), read.max, caught.attempt];
    ok(name, fails.length === 0, fails.join('; '));
  }
  ok(`${at} take: console clean`, errors.length === 0, errors.join(' | '));
  await context.close();
  return out;
}

const queue = [...VIEWS];
await Promise.all(Array.from({length: CONCURRENCY}, async () => {
  while (queue.length) await view(queue.shift());
}));
await browser.close();
await server.close();
console.log(JSON.stringify(evidence));
report();
