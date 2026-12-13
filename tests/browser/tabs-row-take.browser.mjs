#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/root [loads] [engines] [concurrency]
// root: a build output (core/core, smart/smart, ...) or a distribution folder
// (distr/core, distr/smart, ...). engines: chrome,firefox,webkit (default all).
//
// sf-tabs 1.7.4 round 2: a scrolling row (overflow="scroll") driven with real
// presses, taps, keys and wheels in three engines, 1440 / 768 / 390, ltr and
// rtl, light and dark, three loads.
//
// - No excursion (desk return of 1.7.4): End slides the row of 40 tabs; a
//   mouse press and a touch tap land on the tab under the row's middle while
//   it moves. In every frame from the input until 700 ms on the row stands
//   within 2 px of where the input found it and the pressed tab stays under
//   the pointer (Chrome drew the stopped slide on: +1415 px and back at 390).
//   At rest the pressed tab is selected, focused and whole, the row short of
//   its end.
// - A sideways wheel against the slide stops it and moves the row back from
//   where it stood; a vertical wheel while the page can scroll scrolls the
//   page and the slide runs to its end.
// - A vertical-wheel-only mouse: over a row at rest, a wheel down while the
//   page can scroll down scrolls the page and leaves the row; a wheel down
//   with the page at its end moves the row towards its end, and a wheel up
//   with the page at its top moves the row towards its start; the page does
//   not move then.
// - Keys: every arrow, Home and End on a faded row of 13 tabs leaves the
//   selected tab whole and clear of a drawn fade (GB29 follow-up: 3 of 39
//   presses cut at 1440, 12 of 39 at 390, closed in 1.7.3); the edge mark
//   reads «start» at the row's end and «end» at its start, rtl as ltr (rtl
//   was a pixel short).
// - A clean console.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join} from 'node:path';
import {chromium, firefox, webkit} from 'playwright';

const ROOT = process.argv[2];
if (!ROOT) throw new Error('A build output or distribution root is required');
const LOADS = Number(process.argv[3]) || 3;
const ENGINES = (process.argv[4] || 'chrome,firefox,webkit').split(',');
const CONCURRENCY = Number(process.argv[5]) || 2;
const ONLY = (process.env.TABS_CASES || '').split(',').filter(Boolean);

const build = existsSync(join(ROOT, 'core', 'core'));
const PARTS = Object.fromEntries(['core', 'rule', 'component', 'smart', 'utility'].map((part) => [part,
  build ? join(ROOT, part === 'rule' ? 'core' : part, part) : join(ROOT, part)]));
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

const MANY = Array.from({length: 40}, (_, at) => `Раздел ${at + 1}`);
const MIXED = ['Обзор', 'Заказы', 'Клиенты и контрагенты', 'Доставка', 'История изменений', 'Документы', 'Платежи',
  'Склад', 'Аналитика продаж', 'Настройки', 'Журнал', 'Интеграции', 'Права доступа'];
const items = (labels) => JSON.stringify(labels.map((label, at) => ({id: `t${at}`, label})));
const page = ({theme, dir}) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/lang/ru.js"></script>
<script src="/distr/core/js/core.js"></script>
<style>body{margin:0;background:var(--sf-surface-0);color:var(--sf-on-surface)}main{box-sizing:border-box;padding:16px;min-block-size:2400px}
.page-head{position:sticky;inset-block-start:0;display:flex;flex-direction:column;gap:24px;background:var(--sf-surface-0)}</style>
</head><body><main dir="${dir}"><div class="page-head">
<div style="inline-size:100%"><sf-tabs id="many" overflow="scroll" active-index="0" aria-label="Разделы" items='${items(MANY)}'></sf-tabs></div>
<div style="inline-size:min(100%, 560px)"><sf-tabs id="fade" class="sf-tabs--edge-fade" overflow="scroll" active-index="0" aria-label="Разделы" items='${items(MIXED)}'></sf-tabs></div>
</div><p>Текст страницы.</p></main></body></html>`;

// Round 3 (desk B1 on round 2): hosts in which the browser scrolls something
// sf-tabs once failed to see; a vertical wheel over the row must scroll it.
const HEAD = (theme) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/lang/ru.js"></script><script src="/distr/core/js/core.js"></script>`;
const ROW = `<sf-tabs id="many" overflow="scroll" active-index="0" aria-label="Разделы" items='${items(MANY)}'></sf-tabs>`;
const LONG = '<div style="block-size:2400px">Текст страницы.</div>';
const HOSTS = {
  // (a) a row in a frame that does not scroll, on a long page (a docs example frame).
  frame: ({theme, dir}) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"><head>${HEAD(theme)}<style>html,body{margin:0;overflow:hidden}</style></head><body><div style="padding:8px">${ROW}</div></body></html>`,
  // (b) an app shell: html overflow hidden, the body scrolls.
  shell: ({theme, dir}) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"><head>${HEAD(theme)}<style>html{overflow:hidden;block-size:100%}body{margin:0;block-size:100%;overflow:auto}</style></head><body><div style="padding:8px">${ROW}</div>${LONG}</body></html>`,
  // (c) overscroll-behavior on a wrapper that does not scroll.
  contain: ({theme, dir}) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"><head>${HEAD(theme)}<style>body{margin:0}</style></head><body><div style="overscroll-behavior:contain;padding:8px">${ROW}</div>${LONG}</body></html>`,
};

const pages = new Map();
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (path === '/favicon.ico') return response.writeHead(204).end();
  if (pages.has(path)) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(pages.get(path));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && PARTS[match[1]] ? join(PARTS[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) return response.writeHead(404).end();
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const BASE = `http://127.0.0.1:${server.address().port}`;
let counter = 0;
const url = (html) => {
  counter += 1;
  pages.set(`/p${counter}`, html);
  return `${BASE}/p${counter}`;
};

const list = [];
const ok = (name, pass, detail = '') => list.push({name, pass: Boolean(pass), detail: typeof detail === 'string' ? detail : JSON.stringify(detail)});
const evidence = {};

const LAUNCH = {
  chrome: () => chromium.launch({headless: true, channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars']}),
  firefox: () => firefox.launch({headless: true}),
  webkit: () => webkit.launch({headless: true}),
};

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
    clearOfFade: (!fadeLeft || tb.left >= rb.left + pad - 1) && (!fadeRight || tb.right <= rb.right - pad + 1),
    scroll: row.scrollLeft,
    max: row.scrollWidth - row.clientWidth,
    pageY: Math.round(scrollY),
    edge,
  };
};

async function settle(tab, id) {
  let last = null;
  let still = 0;
  for (let at = 0; at < 150 && still < 6; at += 1) {
    await tab.waitForTimeout(40);
    const now = await tab.evaluate((key) => [document.querySelector(`#${key} .sf-tabs-top`).scrollLeft, scrollY].join(), id);
    still = now === last ? still + 1 : 0;
    last = now;
  }
}

async function view(browser, engine, {width, dir, theme, load}) {
  const at = `${engine} ${width} ${dir} ${theme} #${load}`;
  const touch = true;
  const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: 'ru-RU', hasTouch: touch});
  const tab = await context.newPage();
  const errors = [];
  const notes = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => {
    // The Loader preloads lazy relations a page may never draw: Chrome's and
    // Firefox's notes about an unused preload are not the page's errors.
    if (/was preloaded using link preload but not used|preloaded with link preload was not used/u.test(message.text())) {
      notes.push(message.text().slice(0, 80));
      return;
    }
    if (['error', 'warning'].includes(message.type())) errors.push(`${message.type()}: ${message.text()}`);
  });
  tab.on('response', (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  await tab.goto(url(page({theme, dir})));
  await tab.waitForFunction(() => customElements.get('sf-tabs') && ['many', 'fade'].every((id) => document.querySelector(`#${id} [role="tab"][aria-selected="true"]`)), null, {timeout: 20_000});
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(400);
  const record = {};
  const want = (name) => !ONLY.length || ONLY.includes(name);
  const center = (id, index) => tab.evaluate(([key, at]) => {
    const box = document.querySelectorAll(`#${key} [role="tab"]`)[at].getBoundingClientRect();
    return {x: box.left + box.width / 2, y: box.top + box.height / 2};
  }, [id, index]);
  const clickTab = async (id, index) => {
    // Set-up, not under test: a first tab to press is brought back into the
    // row's view at once (a previous case may have left the row at its end).
    if (index === 0) await tab.evaluate((key) => document.querySelector(`#${key} .sf-tabs-top`).scrollTo({left: 0, behavior: 'instant'}), id);
    const point = await center(id, index);
    await tab.mouse.click(point.x, point.y);
    await settle(tab, id);
  };
  const overflows = await tab.evaluate(() => ['many', 'fade'].every((id) => {
    const row = document.querySelector(`#${id} .sf-tabs-top`);
    return row.scrollWidth > row.clientWidth + 1;
  }));
  ok(`${at}: both rows overflow`, overflows);

  // ── keys on the faded row (B1, B2) ──
  if (want('keys')) {
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    await clickTab('fade', 0);
    const bad = [];
    let count = 0;
    const press = async (key, expected) => {
      await tab.keyboard.press(key);
      await settle(tab, 'fade');
      const read = await tab.evaluate(READ, 'fade');
      count += 1;
      if (!(read.selected === expected && read.focused && read.inView && read.clearOfFade)) bad.push({key, expected, ...read});
      return read;
    };
    for (let to = 1; to < MIXED.length; to += 1) await press(forward, MIXED[to]);
    for (let to = MIXED.length - 2; to >= 0; to -= 1) await press(back, MIXED[to]);
    const end = await press('End', MIXED.at(-1));
    const home = await press('Home', MIXED[0]);
    ok(`${at} keys: after each of ${count} arrow / Home / End presses the selected tab is whole, focused, clear of a drawn fade`, bad.length === 0, bad.slice(0, 3));
    ok(`${at} keys: the edge mark reads «start» at the row's end`, end.edge === 'start', end);
    ok(`${at} keys: the edge mark reads «end» back at the row's start`, home.edge === 'end', home);
    record.keys = {bad: bad.length, end: [end.edge, end.scroll, end.max], home: [home.edge, home.scroll]};
  }

  // ── the person takes the sliding row (A) ──
  // Home, then End; the page watches every frame from the first input on.
  const slide = async () => {
    await tab.evaluate(() => window.scrollTo(0, 0));
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      // Set-up, not under test: the row back at its start, so the first tab
      // can be pressed (a previous case left the row stopped mid-way).
      await tab.evaluate(() => document.querySelector('#many .sf-tabs-top').scrollTo({left: 0, behavior: 'instant'}));
      await clickTab('many', 0);
      await tab.evaluate(() => {
        const row = document.querySelector('#many .sf-tabs-top');
        const room = row.scrollWidth - row.clientWidth;
        const goal = getComputedStyle(row).direction === 'rtl' ? -room : room;
        const trace = window.__trace = {room, goal, from: row.scrollLeft, input: null, frames: [], arm: (window.__trace?.arm ?? 0) + 1};
        const box = row.getBoundingClientRect();
        const middle = {x: box.left + box.width / 2, y: box.top + box.height / 2};
        const under = () => document.elementFromPoint(middle.x, middle.y)?.closest('[role="tab"]') ?? null;
        for (const type of ['pointerdown', 'touchstart', 'wheel']) {
          row.addEventListener(type, (event) => {
            if (window.__trace !== trace || trace.input) return;
            trace.input = {type, at: performance.now(), scroll: row.scrollLeft, tab: under()?.textContent.trim() ?? null, trusted: event.isTrusted};
            trace.pressed = under();
          }, {capture: true});
        }
        const sample = (time) => {
          if (window.__trace !== trace) return;
          if (trace.input && time - trace.input.at > 1500) return;
          if (trace.input) trace.frames.push({ms: Math.round(time - trace.input.at), scroll: row.scrollLeft, hit: under() === trace.pressed, y: Math.round(scrollY)});
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
        window.__caught = new Promise((done) => {
          const started = performance.now();
          const look = () => {
            const now = row.scrollLeft;
            const gone = Math.abs(now - trace.from) / room;
            if (gone >= 0.04) return done({caught: true, x: middle.x, y: middle.y, gone});
            if (performance.now() - started > 3000) return done({caught: false});
            requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
      });
      await tab.keyboard.press('End');
      const caught = await tab.evaluate(() => window.__caught);
      if (caught.caught) return {...caught, attempt};
      await settle(tab, 'many');
    }
    return null;
  };
  // The input must find the row in flight: 3 % gone and 15 % still ahead.
  const inFlight = (trace) => trace.input && Math.abs(trace.input.scroll - trace.from) >= 0.03 * trace.room && Math.abs(trace.goal - trace.input.scroll) >= 0.15 * trace.room;
  const take = async (how) => {
    for (let round = 1; round <= 4; round += 1) {
      const caught = await slide();
      if (!caught) return {missed: 'the slide was never caught'};
      const sign = dir === 'ltr' ? -1 : 1; // against End
      if (how === 'press') {
        await tab.mouse.move(caught.x, caught.y);
        await tab.mouse.down();
        await tab.waitForTimeout(120);
        await tab.mouse.up();
      }
      if (how === 'tap') await tab.touchscreen.tap(caught.x, caught.y);
      if (how === 'hwheel') {
        await tab.mouse.move(caught.x, caught.y);
        await tab.mouse.wheel(300 * sign, 0);
      }
      if (how === 'vwheel') {
        await tab.mouse.move(caught.x, caught.y);
        await tab.mouse.wheel(0, 100);
      }
      await tab.waitForTimeout(800);
      await settle(tab, 'many');
      const trace = await tab.evaluate(() => window.__trace);
      if (!inFlight(trace)) {
        await settle(tab, 'many');
        continue;
      }
      const read = await tab.evaluate(READ, 'many');
      await tab.waitForTimeout(400);
      const later = await tab.evaluate(READ, 'many');
      return {trace, read, later, round, sign};
    }
    return {missed: 'no input found the row in flight in four rounds'};
  };
  const atEnd = (read) => Math.abs(Math.abs(read.scroll) - read.max) <= 1;
  for (const how of ['press', 'tap', 'hwheel', 'vwheel']) {
    if (!want(how)) continue;
    const name = `${at} take: End, then a ${how} while the row slides`;
    const got = await take(how);
    if (got.missed) {
      ok(name, false, got.missed);
      record[how] = got.missed;
      continue;
    }
    const {trace, read, later, sign} = got;
    const fails = [];
    const window700 = trace.frames.filter((frame) => frame.ms <= 700);
    if (how === 'press' || how === 'tap') {
      const far = window700.reduce((worst, frame) => Math.max(worst, Math.abs(frame.scroll - trace.input.scroll)), 0);
      const lost = window700.filter((frame) => !frame.hit);
      if (far > 2) fails.push(`the row went ${Math.round(far)} px from where the ${how} found it (${window700.slice(0, 4).map((frame) => `${frame.ms}ms:${Math.round(frame.scroll)}`).join(' ')})`);
      if (lost.length) fails.push(`the pressed tab left the pointer in ${lost.length} of ${window700.length} frames`);
      if (read.selected !== trace.input.tab) fails.push(`selected ${read.selected}, pressed ${trace.input.tab}`);
      if (!read.focused) fails.push('not focused');
      if (!read.inView) fails.push('the pressed tab is cut');
      if (atEnd(read)) fails.push('the slide ran on to the end');
    }
    if (how === 'hwheel') {
      if ((read.scroll - trace.input.scroll) * sign < 100) fails.push(`not moved back: ${Math.round(trace.input.scroll)} at the wheel, ${Math.round(read.scroll)} at rest`);
      if (atEnd(read)) fails.push('the slide ran on to the end');
    }
    if (how === 'vwheel') {
      if (!atEnd(read)) fails.push(`the slide did not finish: ${Math.round(read.scroll)} of ${read.max}`);
      if (read.pageY <= 0) fails.push('the page did not scroll');
    }
    if (later.scroll !== read.scroll) fails.push('the row moved again after rest');
    record[how] = {input: Math.round(trace.input.scroll), rest: Math.round(read.scroll), max: read.max, frames: window700.slice(0, 3).map((frame) => [frame.ms, Math.round(frame.scroll), frame.hit])};
    ok(name, fails.length === 0, fails.join('; '));
  }

  // ── a vertical-wheel-only mouse over a row at rest (B3) ──
  if (want('vertical')) {
    const middle = await tab.evaluate(() => {
      const box = document.querySelector('#many .sf-tabs-top').getBoundingClientRect();
      return {x: box.left + box.width / 2, y: box.top + box.height / 2};
    });
    const wheel = async (deltaY) => {
      await tab.mouse.move(middle.x, middle.y);
      const before = await tab.evaluate(READ, 'many');
      await tab.mouse.wheel(0, deltaY);
      await tab.waitForTimeout(300);
      await settle(tab, 'many');
      const after = await tab.evaluate(READ, 'many');
      // Towards the row's end: ltr +, rtl -.
      return {before, after, along: (after.scroll - before.scroll) * (dir === 'rtl' ? -1 : 1)};
    };
    await tab.evaluate(() => window.scrollTo(0, 0));
    await clickTab('many', 0);
    const scrolls = await wheel(200);
    ok(`${at} vertical: a wheel down while the page can scroll scrolls the page and leaves the row`, scrolls.after.pageY > scrolls.before.pageY && Math.abs(scrolls.along) <= 1, scrolls);
    await tab.evaluate(() => window.scrollTo(0, document.scrollingElement.scrollHeight));
    await settle(tab, 'many');
    const down = await wheel(200);
    ok(`${at} vertical: a wheel down with the page at its end moves the row towards its end, the page stays`, down.along >= 50 && down.after.pageY === down.before.pageY, down);
    await tab.keyboard.press('End');
    await settle(tab, 'many');
    await tab.evaluate(() => window.scrollTo(0, 0));
    await settle(tab, 'many');
    const up = await wheel(-200);
    ok(`${at} vertical: a wheel up with the page at its top moves the row towards its start, the page stays`, up.along <= -50 && up.after.pageY === 0, up);
    record.vertical = {page: [scrolls.before.pageY, scrolls.after.pageY, Math.round(scrolls.along)], down: [Math.round(down.along), down.after.pageY], up: [Math.round(up.along), up.after.pageY]};
  }

  // ── round 3: the page's wheel in three hosts (desk B1) ──
  if (want('hosts')) {
    record.hosts = {};
    for (const host of ['frame', 'shell', 'contain']) {
      const one = await context.newPage();
      one.on('pageerror', (error) => errors.push(`${host}: ${error.message}`));
      const inner = url(HOSTS[host]({theme, dir}));
      const outer = host === 'frame'
        ? url(`<!doctype html><html lang="ru" dir="${dir}"><head><meta charset="utf-8"></head><body style="margin:0"><iframe id="f" src="${inner}" style="inline-size:100%;block-size:220px;border:0"></iframe>${LONG}</body></html>`)
        : inner;
      await one.goto(outer);
      const frame = host === 'frame' ? await (await one.$('#f')).contentFrame() : one.mainFrame();
      await frame.waitForFunction(() => customElements.get('sf-tabs') && document.querySelector('#many [role="tab"][aria-selected="true"]'), null, {timeout: 20_000});
      await frame.evaluate(() => document.fonts.ready);
      await one.waitForTimeout(300);
      const offset = host === 'frame' ? await one.evaluate(() => { const b = document.getElementById('f').getBoundingClientRect(); return {x: b.left, y: b.top}; }) : {x: 0, y: 0};
      const at2 = await frame.evaluate(() => {
        const row = document.querySelector('#many .sf-tabs-top');
        const b = row.getBoundingClientRect();
        return {x: b.left + b.width / 2, y: b.top + b.height / 2, overflow: row.scrollWidth > row.clientWidth + 1};
      });
      const read = async () => ({
        row: await frame.evaluate(() => document.querySelector('#many .sf-tabs-top').scrollLeft),
        page: await one.evaluate(() => Math.round(document.scrollingElement.scrollTop)),
        body: await one.evaluate(() => Math.round(document.body.scrollTop)),
      });
      const before = await read();
      await one.mouse.move(offset.x + at2.x, offset.y + at2.y);
      await one.mouse.wheel(0, 100);
      await one.waitForTimeout(500);
      const after = await read();
      const scrolled = host === 'shell' ? after.body - before.body : after.page - before.page;
      const moved = Math.abs(after.row - before.row);
      record.hosts[host] = {scrolled, moved};
      ok(`${at} hosts: ${host} - a vertical wheel over the row scrolls the ${host === 'shell' ? 'body' : 'page'}, the row stays`, at2.overflow && scrolled > 0 && moved <= 1, {overflow: at2.overflow, before, after});
      await one.close();
    }
  }

  ok(`${at}: console clean`, errors.length === 0, errors.join(' | '));
  if (notes.length) record.preloadNotes = notes.length;
  evidence[at] = record;
  await context.close();
}

const CASES = [1440, 768, 390].flatMap((width) => ['ltr', 'rtl'].flatMap((dir) => ['light', 'dark'].map((theme) => ({width, dir, theme}))));
for (const engine of ENGINES) {
  const browser = await LAUNCH[engine]();
  const queue = CASES.flatMap((one) => Array.from({length: LOADS}, (_, at) => ({...one, load: at + 1})));
  await Promise.all(Array.from({length: CONCURRENCY}, async () => {
    while (queue.length) {
      const one = queue.shift();
      try {
        await view(browser, engine, one);
      } catch (error) {
        ok(`${engine} ${one.width} ${one.dir} ${one.theme} #${one.load}: the view ran`, false, error.message.split('\n')[0]);
      }
    }
  }));
  await browser.close();
}
server.close();
console.log(JSON.stringify(evidence));
for (const one of list) console.log(`${one.pass ? 'PASS' : 'FAIL'} ${one.name}${one.pass ? '' : `  ${one.detail}`}`);
console.log(`${list.filter((one) => one.pass).length}/${list.length} passed`);
if (list.some((one) => !one.pass)) process.exitCode = 1;
