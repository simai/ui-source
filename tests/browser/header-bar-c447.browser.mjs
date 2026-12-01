#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [json-report]
//
// The header bar of a container (owner decision C447, 2026-11-29; study
// 2026-11-29-study-tabs-in-header, variant B) and the scrolling tab row
// (r22 record sections, R47 / R48). Over the built bytes, at 1440 / 1024 /
// 768 / 390, light and dark, three loads, by real presses (mouse, keyboard
// and touch):
//
// - bar cases: a popover's surface with tabs and ×, a card header with a
//   title and an action, a card with tabs, an sf-modal header (header-class
//   sf-bar) with tabs, a minimisable sf-modal (header-class sf-bar,
//   minimizable: minimise and close at its end), and class markup whose top container is the bar (a docs
//   example block). Each draws one line, across the container's whole width;
//   the selected line lies on it (0 px); the label stands in the bar's middle
//   (<= 0.5 px); the end buttons stand one gap from the top and from the line
//   (|top - bottom| <= 1, both >= 4; each one gap, 8 px, C447); the bar is
//   the control plus two gaps;
//   a press on another tab (mouse, then a key, then a touch) keeps all that.
// - keep-in-view: sf-tabs overflow="scroll" at a width that cuts a tab; a
//   press (mouse, touch) on the cut tab, and goTo, bring it whole into the
//   row; the page does not scroll.
// - edge fade: off by default (no mark, no mask); on with sf-tabs--edge-fade,
//   the row marks end / both / start as it scrolls and masks those edges.
import {readFileSync, existsSync, statSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const reportFile = process.argv[3] ? resolve(process.argv[3]) : null;
const failures = [];
const results = [];
const note = (detail) => failures.push(detail);
const types = {js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', woff2: 'font/woff2'};
const widths = (process.env.SF_BAR_WIDTHS || '1440,1024,768,390').split(',').map(Number);
const themes = (process.env.SF_BAR_THEMES || 'light,dark').split(',');
const loads = Number(process.env.SF_BAR_LOADS || 3);

async function open(context, body, theme) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.route('http://probe.test/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') {
      return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <link rel="stylesheet" href="/distr/core/css/core.css">
        <script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = {cacheVersion: 'probe', pluginListVersion: 'probe', preloader: {enabled: false}, icons: {enabled: false}, theme: false};</script></head>
        <body style="margin:0;padding:16px;background:var(--sf-surface-page)">${body}<script src="/distr/core/js/core.js"></script></body></html>`});
    }
    const [product, ...rest] = url.pathname.replace(/^\/distr\//u, '').split('/');
    const file = product === 'rule' ? join(out, 'core', 'rule', ...rest) : join(out, product, product, ...rest);
    if (existsSync(file) && statSync(file).isFile()) return route.fulfill({status: 200, contentType: types[file.split('.').pop()] || 'application/octet-stream', body: readFileSync(file)});
    return route.fulfill({status: 404, body: ''});
  });
  page.errors = errors;
  await page.goto('http://probe.test/');
  return page;
}

const TABS2 = `items='[{"id":"desk","label":"Компьютер"},{"id":"phone","label":"Телефон"}]'`;
const TABS3 = `items='[{"id":"saved","label":"Сохранённые"},{"id":"fields","label":"Поля"},{"id":"more","label":"Ещё поля"}]'`;
const close = (size = '1/2') => `<sf-button-icon data-m="action" size="${size}" appearance="ghost" scheme="on-surface" icon="close" aria-label="Закрыть"></sf-button-icon>`;

const BAR_PAGE = `
<div style="display:grid;gap:24px;max-inline-size:640px">
  <sf-popover id="pop" placement="bottom-start" width="360px" label="Поля">
    <button slot="trigger" id="pop-t" style="block-size:40px">Окно</button>
    <div slot="content" id="pop-c" data-case="popover" data-m="box">
      <div class="sf-bar" data-m="bar"><sf-tabs size="1/2" aria-label="Устройство" ${TABS2}></sf-tabs>${close()}</div>
      <p style="margin:0;padding:12px">Заказ · Состояние · Клиент</p>
    </div>
  </sf-popover>
  <div class="sf-card" data-case="card-title" data-m="box">
    <div class="sf-card-header sf-bar" data-m="bar"><h3>Заказ 1024</h3>${close()}</div>
    <p style="margin:0">Тело карточки</p>
  </div>
  <div class="sf-card" data-case="card-tabs" data-m="box">
    <div class="sf-bar" data-m="bar"><sf-tabs size="1/2" aria-label="Разделы" ${TABS3}></sf-tabs>${close()}</div>
    <p style="margin:0">Тело карточки</p>
  </div>
  <div class="sf-tabs sf-tabs--underline sf-tabs--size-1" data-case="class-bar" data-m="box" style="border:1px solid var(--sf-outline-variant);border-radius:var(--sf-radius--surface)">
    <div class="sf-tabs-top-container sf-bar" data-m="bar">
      <div class="sf-tabs-top flex" role="tablist" aria-label="Пример">
        <button type="button" class="sf-button sf-button--size-1 sf-button--ghost sf-button--on-surface selected" role="tab"><span class="sf-button-text-container">Пример</span></button>
        <button type="button" class="sf-button sf-button--size-1 sf-button--ghost sf-button--on-surface" role="tab"><span class="sf-button-text-container">HTML</span></button>
      </div>
      <div style="display:flex;gap:8px">${close('1')}</div>
    </div>
    <div class="sf-tabs-main-container"><div class="sf-tabs-main-tab selected">Пример</div><div class="sf-tabs-main-tab">HTML</div></div>
  </div>
  <button id="modal-t" type="button" style="block-size:40px" onclick="document.querySelector('#modal').open()">Окно с вкладками</button>
  <sf-modal id="modal" header-class="sf-bar" size="1/2">
    <div slot="header"><sf-tabs size="1/2" aria-label="Режим" ${TABS2}></sf-tabs></div>
    <p>Содержимое окна</p>
  </sf-modal>
  <button id="modal-min-t" type="button" style="block-size:40px" onclick="document.querySelector('#modal-min').open()">Сворачиваемое окно</button>
  <sf-modal id="modal-min" header-class="sf-bar" heading="Сворачиваемое окно" minimizable>
    <p>Содержимое окна</p>
  </sf-modal>
</div>`;

// One bar measured: the lines across its header, the selected line, the
// label's centre, the end buttons' gaps and the bar's height.
async function measureBar(page, selector) {
  return page.evaluate((selector) => {
    const box = document.querySelector(selector);
    const bar = box.matches('[data-m="bar"], .sf-bar') ? box : box.querySelector('[data-m="bar"]');
    if (!bar) return {missing: true};
    const r = (el) => el.getBoundingClientRect();
    const b = r(bar);
    const cs = getComputedStyle(bar);
    const line = parseFloat(cs.borderBottomWidth) || 0;
    // The container's inner width: the box the line must span.
    const container = box.matches('[data-case="popover"]') ? box
      : box.closest('[data-sf-modal-surface]') || box;
    const c = r(container);
    const ccs = getComputedStyle(container);
    const inner = {left: c.left + parseFloat(ccs.borderLeftWidth), right: c.right - parseFloat(ccs.borderRightWidth)};
    // Every horizontal line drawn in the bar's area: bottom borders of the bar
    // and of anything inside it 1+ px tall at its bottom.
    const lines = [];
    for (const el of [bar, ...bar.querySelectorAll('*')]) {
      const s = getComputedStyle(el);
      const w = parseFloat(s.borderBottomWidth);
      if (w > 0 && s.borderBottomStyle !== 'none' && s.borderBottomColor !== 'rgba(0, 0, 0, 0)' && !el.matches('button, .sf-button, .sf-icon-button')) {
        const e = r(el);
        if (e.width > 0) lines.push({el: el.className || el.tagName, bottom: e.bottom, width: e.width, left: e.left, right: e.right});
      }
    }
    const tab = bar.querySelector('[role="tab"].selected, .sf-tabs-top .selected');
    let indicator = null; let label = null;
    if (tab) {
      const text = tab.querySelector('.sf-button-text-container');
      const after = text ? getComputedStyle(text, '::after') : null;
      const t = r(text || tab);
      if (after && after.content !== 'none') {
        const drop = parseFloat(after.bottom); // inset-block-end (negative)
        const h = parseFloat(after.borderBottomWidth);
        indicator = {bottom: t.bottom - drop, height: h};
      }
      label = {centre: (t.top + t.bottom) / 2, tabTop: r(tab).top, tabBottom: r(tab).bottom};
    }
    const title = bar.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6)');
    const actions = [...bar.querySelectorAll('[data-m="action"], .sf-modal-header-action')].map((a) => {
      const btn = a.querySelector('button') || a;
      const e = r(btn);
      return {top: e.top - b.top, bottom: (b.bottom - line) - e.bottom, height: e.height};
    });
    const moreSel = bar.querySelector('.sf-tabs-more > button');
    return {
      top: b.top, bottom: b.bottom, height: b.height, line,
      lineLeft: b.left, lineRight: b.right, inner,
      lines, indicator, label,
      titleCentre: title ? (r(title).top + r(title).bottom) / 2 : null,
      actions,
      middle: (b.top + b.bottom - line) / 2,
      gap: parseFloat(cs.paddingTop),
      more: moreSel && moreSel.getClientRects().length ? (() => { const e = r(moreSel); return {top: e.top - b.top, bottom: (b.bottom - line) - e.bottom}; })() : null,
      selectedKey: tab ? tab.textContent.trim() : null,
    };
  }, selector);
}

function judgeBar(m, where) {
  const checks = {};
  if (m.missing) { checks.present = false; note({...where, check: 'present'}); return checks; }
  // One line: the bar's own; no other bottom border in the bar's area.
  const others = m.lines.filter((l) => !(Math.abs(l.bottom - m.bottom) < 0.6 && Math.abs(l.width - (m.lineRight - m.lineLeft)) < 0.6));
  checks.oneLine = m.line > 0 && others.length === 0;
  // The line spans the container's inner width.
  checks.fullWidth = Math.abs(m.lineLeft - m.inner.left) <= 0.6 && Math.abs(m.lineRight - m.inner.right) <= 0.6;
  if (m.indicator) {
    // The selected line lies on the bar's line: its bottom on the line's bottom.
    checks.indicatorOnLine = Math.abs(m.indicator.bottom - m.bottom) <= 0.6;
    // The label in the bar's middle (above the line).
    checks.labelCentred = Math.abs(m.label.centre - m.middle) <= 0.6;
    // The tab reaches the bar's top.
    checks.tabFillsBar = Math.abs(m.label.tabTop - m.top) <= 0.6;
  }
  if (m.titleCentre !== null) checks.titleCentred = Math.abs(m.titleCentre - m.middle) <= 0.6;
  checks.actionsCentred = m.actions.every((a) => Math.abs(a.top - a.bottom) <= 1 && a.top >= 4 && a.bottom >= 4);
  // One gap exactly, 8 px (C447: «8 px сверху и до линии»): the gap is the
  // bar's own (--sf-space-1/3) and every end button stands that far from the
  // top and from the line -- centred is not enough (sf-modal's 28 px close
  // stood 10 / 10 in a 48 bar, GB23 acceptance).
  checks.actionsOneGap = Math.abs(m.gap - 8) <= 0.5
    && m.actions.every((a) => Math.abs(a.top - m.gap) <= 0.6 && Math.abs(a.bottom - m.gap) <= 0.6);
  // The bar: the tallest control plus one gap above and below.
  const tallest = Math.max(...m.actions.map((a) => a.height), m.label ? m.label.tabBottom - m.label.tabTop - m.line - 2 * m.gap : 0);
  checks.height = Math.abs((m.height - m.line) - (tallest + 2 * m.gap)) <= 1;
  if (m.more) checks.moreCentred = Math.abs(m.more.top - m.more.bottom) <= 1;
  for (const [k, v] of Object.entries(checks)) if (!v) note({...where, check: k, m});
  return checks;
}

const SCROLL_PAGE = `
<div id="rowbox" style="inline-size:290px">
  <sf-tabs id="row" overflow="scroll" size="1" aria-label="Разделы" items='[{"id":"a","label":"Основное"},{"id":"b","label":"Подробности"},{"id":"c","label":"Доставка"},{"id":"d","label":"Оплата"},{"id":"e","label":"История"},{"id":"f","label":"Файлы"}]'></sf-tabs>
</div>
<div id="fadebox" style="inline-size:300px;margin-block-start:24px">
  <sf-tabs id="fade" class="sf-tabs--edge-fade" overflow="scroll" size="1" aria-label="Разделы" items='[{"id":"a","label":"Основное"},{"id":"b","label":"Подробности"},{"id":"c","label":"Доставка"},{"id":"d","label":"Оплата"},{"id":"e","label":"История"},{"id":"f","label":"Файлы"}]'></sf-tabs>
</div>
<div style="block-size:1200px"></div>`;

const rowState = (page, id) => page.evaluate((id) => {
  const el = document.getElementById(id);
  const list = el.querySelector(':scope > .sf-tabs > .sf-tabs-top-container > .sf-tabs-top');
  const l = list.getBoundingClientRect();
  const tabs = [...list.querySelectorAll('[role="tab"]')].map((t) => { const r = t.getBoundingClientRect(); return {left: r.left, right: r.right, selected: t.getAttribute('aria-selected') === 'true', text: t.textContent.trim()}; });
  const s = getComputedStyle(list);
  return {left: l.left, right: l.right, scrollLeft: list.scrollLeft, scrollWidth: list.scrollWidth, clientWidth: list.clientWidth,
    edge: list.getAttribute('data-sf-tabs-edge'), mask: s.maskImage || s.webkitMaskImage, pageScroll: scrollY, tabs};
}, id);

const whole = (state, text) => {
  const t = state.tabs.find((x) => x.text === text);
  return t && t.left >= state.left - 0.6 && t.right <= state.right + 0.6;
};
const cutTab = (state) => state.tabs.find((t) => t.left < state.right - 1 && t.right > state.right + 1);

const browser = await chromium.launch();
try {
  for (let load = 1; load <= loads; load++) {
    for (const width of widths) {
      for (const theme of themes) {
        const touch = width <= 390;
        const context = await browser.newContext({viewport: {width, height: 900}, hasTouch: touch, isMobile: false});
        // ---------- bars ----------
        const page = await open(context, BAR_PAGE, theme);
        await page.waitForFunction(() => ['sf-tabs', 'sf-popover', 'sf-modal', 'sf-button-icon'].every((t) => customElements.get(t)), null, {timeout: 20000});
        await page.waitForTimeout(700);
        await page.click('#pop-t');
        await page.waitForTimeout(500);
        const cases = [['popover', '#pop-c'], ['card-title', '[data-case="card-title"]'], ['card-tabs', '[data-case="card-tabs"]'], ['class-bar', '[data-case="class-bar"]']];
        for (const [name, selector] of cases) {
          const where = {load, width, theme, case: name, step: 'open'};
          const m = await measureBar(page, selector);
          results.push({...where, checks: judgeBar(m, where), m});
          // Another tab by a press: mouse, then a key back, then a touch.
          const second = await page.$(`${selector} [role="tab"]:not(.selected)`);
          if (second) {
            try { await second.click({timeout: 4000}); } catch (error) { note({...where, step: 'mouse', check: 'the other tab takes a press', error: String(error).slice(0, 160)}); }
            await page.waitForTimeout(250);
            const m2 = await measureBar(page, selector);
            results.push({...where, step: 'mouse', checks: judgeBar(m2, {...where, step: 'mouse'}), m: m2});
            await page.keyboard.press('ArrowLeft');
            await page.waitForTimeout(250);
            const m3 = await measureBar(page, selector);
            results.push({...where, step: 'key', checks: judgeBar(m3, {...where, step: 'key'}), m: m3});
            if (name !== 'class-bar' && m3.selectedKey === m2.selectedKey) note({...where, step: 'key', check: 'ArrowLeft moved the selection'});
            if (touch) {
              const other = await page.$(`${selector} [role="tab"]:not(.selected)`);
              if (other) { try { await other.tap({timeout: 4000}); } catch (error) { note({...where, step: 'touch', check: 'the other tab takes a tap', error: String(error).slice(0, 160)}); } await page.waitForTimeout(250); }
              const m4 = await measureBar(page, selector);
              results.push({...where, step: 'touch', checks: judgeBar(m4, {...where, step: 'touch'}), m: m4});
            }
          }
          if (name === 'popover') { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
        }
        // The window: opened by a press on its button.
        await page.click('#modal-t');
        await page.waitForTimeout(700);
        {
          const where = {load, width, theme, case: 'modal', step: 'open'};
          const m = await measureBar(page, '.sf-modal-header:has(sf-tabs)');
          results.push({...where, checks: judgeBar(m, where), m});
          const second = await page.$('.sf-modal-header:has(sf-tabs) [role="tab"]:not(.selected)');
          if (second) {
            try { await second.click({timeout: 4000}); } catch (error) { note({...where, step: 'mouse', check: 'the other tab takes a press', error: String(error).slice(0, 160)}); }
            await page.waitForTimeout(250);
            const m2 = await measureBar(page, '.sf-modal-header:has(sf-tabs)');
            results.push({...where, step: 'mouse', checks: judgeBar(m2, {...where, step: 'mouse'}), m: m2});
          }
        }
        // The minimisable window: both end buttons (minimise and close) one
        // gap from the top and from the line, at the bar's rung.
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
        await page.click('#modal-min-t');
        await page.waitForTimeout(700);
        {
          const where = {load, width, theme, case: 'modal-minimizable', step: 'open'};
          const m = await measureBar(page, '.sf-modal-header:has(.sf-modal-hide-button)');
          const checks = judgeBar(m, where);
          checks.twoEndButtons = !m.missing && m.actions.length === 2;
          checks.endButtonsOneSize = !m.missing && m.actions.every((a) => Math.abs(a.height - m.actions[0].height) <= 0.5);
          for (const k of ['twoEndButtons', 'endButtonsOneSize']) if (!checks[k]) note({...where, check: k, m});
          results.push({...where, checks, m});
        }
        if (page.errors.length) note({load, width, theme, case: 'bars', check: 'console clean', errors: page.errors});
        await page.close();

        // ---------- the scrolling row ----------
        const row = await open(context, SCROLL_PAGE, theme);
        await row.waitForFunction(() => customElements.get('sf-tabs'), null, {timeout: 20000});
        await row.waitForTimeout(700);
        {
          const where = {load, width, theme, case: 'keep-in-view'};
          const before = await rowState(row, 'row');
          const cut = cutTab(before);
          if (!cut) note({...where, check: 'a tab is cut at the row edge', before});
          else {
            const tabs = await row.$$('#row [role="tab"]');
            const target = tabs[before.tabs.indexOf(cut)];
            // Press on the visible part of the cut tab.
            const x = (cut.left + Math.min(cut.right, before.right)) / 2;
            const y = (await target.boundingBox()).y + 10;
            if (touch) await row.touchscreen.tap(x, y); else await row.mouse.click(x, y);
            await row.waitForTimeout(700);
            const after = await rowState(row, 'row');
            const ok = whole(after, cut.text) && after.tabs.find((t) => t.text === cut.text)?.selected && after.pageScroll === before.pageScroll;
            results.push({...where, step: touch ? 'touch' : 'mouse', ok, cut: cut.text, before: {scrollLeft: before.scrollLeft}, after: {scrollLeft: after.scrollLeft}});
            if (!ok) note({...where, step: touch ? 'touch' : 'mouse', check: 'the pressed cut tab is whole in the row, the page still', cut, after});
          }
          // goTo from the page: the last tab, then the first.
          await row.evaluate(() => document.getElementById('row').goTo(5));
          await row.waitForTimeout(700);
          const last = await rowState(row, 'row');
          const okLast = whole(last, 'Файлы');
          await row.evaluate(() => document.getElementById('row').goTo(0));
          await row.waitForTimeout(700);
          const first = await rowState(row, 'row');
          const okFirst = whole(first, 'Основное');
          results.push({...where, step: 'goTo', ok: okLast && okFirst});
          if (!okLast || !okFirst) note({...where, step: 'goTo', check: 'goTo brings the tab whole into the row', last, first});
          // Keys: End, then Home (focus and selection move; the tab is whole).
          await row.focus('#row [role="tab"][aria-selected="true"]');
          await row.keyboard.press('End');
          await row.waitForTimeout(700);
          const end = await rowState(row, 'row');
          results.push({...where, step: 'key', ok: whole(end, 'Файлы')});
          if (!whole(end, 'Файлы')) note({...where, step: 'key', check: 'End brings the last tab whole into the row', end});
        }
        {
          const where = {load, width, theme, case: 'edge-fade'};
          // Off by default: no mark, no mask (the row above has no class).
          await row.evaluate(() => { const l = document.querySelector('#row .sf-tabs-top'); l.scrollLeft = 0; });
          await row.waitForTimeout(200);
          const off = await rowState(row, 'row');
          const okOff = !off.edge && (!off.mask || off.mask === 'none');
          const start = await rowState(row, 'fade');
          // Real wheel over the row: shift+wheel scrolls it sideways.
          const fb = await row.$('#fade .sf-tabs-top');
          const bb = await fb.boundingBox();
          await row.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
          await row.mouse.wheel(60, 0);
          await row.waitForTimeout(400);
          const mid = await rowState(row, 'fade');
          await row.mouse.wheel(4000, 0);
          await row.waitForTimeout(400);
          const endState = await rowState(row, 'fade');
          const ok = okOff && start.edge === 'end' && mid.edge === 'both' && endState.edge === 'start'
            && [start, mid, endState].every((s) => s.mask && s.mask !== 'none');
          results.push({...where, ok, off: {edge: off.edge, mask: off.mask}, start: start.edge, mid: mid.edge, end: endState.edge});
          if (!ok) note({...where, check: 'fade off by default; on, the row marks end / both / start and masks them', off: {edge: off.edge, mask: off.mask}, start: [start.edge, start.mask], mid: [mid.edge, mid.scrollLeft], end: [endState.edge, endState.scrollLeft]});
        }
        if (row.errors.length) note({load, width, theme, case: 'row', check: 'console clean', errors: row.errors});
        await row.close();
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}

const summary = {checks: results.length, failures: failures.length};
if (reportFile) writeFileSync(reportFile, JSON.stringify({summary, failures, results}, null, 1));
if (failures.length) {
  console.error(JSON.stringify(failures.slice(0, 40), null, 1));
  console.error(`HEADER_BAR_C447_FAIL ${failures.length} of ${results.length} measurements`);
  process.exit(1);
}
console.log(`HEADER_BAR_C447_OK ${results.length} measurements, ${widths.length} widths x ${themes.length} themes x ${loads} loads`);
