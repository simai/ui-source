#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// sf-segmented without a box (1.8.7), measured on the built bytes. A track
// that is not laid out - the host written hidden, or the element inside a
// display: none ancestor, a closed details or a hidden panel - has no plate to
// place and no fold to decide. Until 1.8.7 it measured both on every render,
// on every observer delivery and when the fonts were in: nine hidden tracks
// made 142 of a page's 242 forced style passes at start (speed study
// 2026-12-09). This probe holds:
//   - cost: a host hidden from the start reads no style and no box, at start
//     and on a render while hidden; a track hidden by an ancestor reads
//     nothing after its first render (its second render, its observers).
//     A closed details is not in that list: its content is skipped, not
//     unboxed (content-visibility), the observer delivers nothing for it, so
//     its track is measured on a render as before; its reads are evidence;
//   - shown: when the box comes - the attribute goes, the ancestor is shown,
//     the details opens - the plate stands under the selected option, the one
//     chosen while hidden included, and a track too wide for its place folds;
//   - a track shown from the start is placed and folded as before;
//   - no ResizeObserver notice, no update-loop warning; again at CPU x4.
import {resolve, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);

const SHEETS = ['core/core/css/core.css', 'component/component/icons/css/icons.css', 'component/component/buttons/css/buttons.css', 'component/component/button-group/css/button-group.css'];
const SCRIPTS = ['core/core/js/core.js', 'core/core/js/smart-base.js', 'smart/smart/icon/js/icon.js', 'smart/smart/button/js/button.js',
  'component/component/button-group/js/button-group.js', 'smart/smart/dropdown/js/dropdown.js', 'smart/smart/segmented/js/segmented.js'];

const ITEMS = [{value: 'day', label: 'День'}, {value: 'week', label: 'Неделя'}, {value: 'month', label: 'Месяц'}, {value: 'quarter', label: 'Квартал'}, {value: 'year', label: 'Год'}];
const track = (id, extra = '') => `<sf-segmented id="${id}" size="1" value="week" ${extra} items='${JSON.stringify(ITEMS)}'></sf-segmented>`;

// The hosts and how each is hidden and shown.
const HIDDEN = ['h-host', 'h-narrow', 'h-parent', 'h-details', 'h-panel'];
const UNBOXED = ['h-host', 'h-narrow', 'h-parent', 'h-panel'];
const BY_HOST = ['h-host', 'h-narrow'];
const ALL = [...HIDDEN, 'v-shown'];

const BODY = `<style>
  .wide{inline-size:1200px;box-sizing:border-box;margin-block-end:16px}
  .narrow{inline-size:150px;box-sizing:border-box;margin-block-end:16px}
</style>
<div class="wide">${track('h-host', 'hidden')}</div>
<div class="narrow">${track('h-narrow', 'hidden')}</div>
<div class="wide"><div id="p-parent" style="display:none">${track('h-parent')}</div></div>
<div class="wide"><details id="p-details"><summary>More</summary>${track('h-details')}</details></div>
<div class="wide"><div id="p-panel" hidden>${track('h-panel')}</div></div>
<div class="wide">${track('v-shown')}</div>`;

// Every read that forces style or layout, counted by the track it is made in.
const COUNT_READS = `(() => {
  const reads = window.__reads = {};
  window.__probe = false;
  const note = (element) => {
    if (window.__probe) return;
    const host = element?.closest?.('sf-segmented');
    if (host) reads[host.id] = (reads[host.id] || 0) + 1;
  };
  const style = window.getComputedStyle;
  window.getComputedStyle = function (element, ...rest) { note(element); return style.call(window, element, ...rest); };
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () { note(this); return rect.call(this); };
  for (const [owner, names] of [[HTMLElement.prototype, ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop', 'offsetParent']],
    [Element.prototype, ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight']]]) {
    for (const name of names) {
      const own = Object.getOwnPropertyDescriptor(owner, name);
      if (!own?.get) continue;
      Object.defineProperty(owner, name, {...own, get() { note(this); return own.get.call(this); }});
    }
  }
  window.__ro = 0;
  addEventListener('error', (event) => { if (/ResizeObserver/.test(event.message)) window.__ro += 1; });
})();`;

const failures = [];
const evidence = {};
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };

const browser = await chromium.launch();

// What a track shows now, read with the counter off.
const state = (page, ids) => page.evaluate((ids) => {
  window.__probe = true;
  const result = {};
  for (const id of ids) {
    const host = document.getElementById(id);
    const root = host.querySelector(':scope > .sf-button-group');
    const active = root?.querySelector(':scope > .sf-button-group-segment.active');
    const plate = root?.querySelector(':scope > .sf-button-group-plate');
    const a = active?.getBoundingClientRect(), p = plate?.getBoundingClientRect();
    result[id] = {
      folded: host.hasAttribute('data-sf-folded'),
      plate: root?.getAttribute('data-plate') ?? null,
      active: active?.getAttribute('data-value') ?? active?.value ?? active?.textContent?.trim() ?? null,
      off: a && p ? Math.max(Math.abs(a.left - p.left), Math.abs(a.top - p.top), Math.abs(a.width - p.width), Math.abs(a.height - p.height)) : null,
      laid: Boolean(a && a.width > 0),
    };
  }
  window.__probe = false;
  return result;
}, ids);
const reads = (page) => page.evaluate(() => ({...window.__reads}));
const render = (page, ids, value) => page.evaluate(([ids, value]) => { for (const id of ids) document.getElementById(id).value = value; }, [ids, value]);

try {
  for (const cpu of [1, 4]) {
    const settle = cpu > 1 ? 700 : 350;
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    let loopLimit = 0;
    page.on('console', (message) => { if (/update loop limit/u.test(message.text())) loopLimit += 1; });
    // core.js added as an inline module cannot work out its own address; every
    // probe that adds it this way sees that one error, and it changes nothing here.
    page.on('pageerror', (error) => { if (!/publicPath|ResizeObserver/u.test(error.message)) failures.push({name: 'page error', cpu, said: error.message}); });
    if (cpu > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', {rate: cpu});
    await page.setContent(`<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8">
    <script>${COUNT_READS}</script></head><body style="margin:16px">${BODY}</body></html>`);
    check(`the read counter is in the page (cpu x${cpu})`, await page.evaluate(() => typeof window.__reads === 'object' && window.__ro === 0));
    for (const path of SHEETS) await page.addStyleTag({path: join(out, path)});
    for (const path of SCRIPTS) await page.addScriptTag({path: join(out, path), type: 'module'}).catch(() => {});
    await page.waitForFunction((ids) => ids.every((id) => document.getElementById(id)?.querySelector(':scope > .sf-button-group')), ALL);
    await page.waitForTimeout(settle * 2);

    // Cost at start.
    const atStart = await reads(page);
    for (const id of BY_HOST) check(`${id}: nothing read at start (cpu x${cpu})`, !atStart[id], {reads: atStart[id]});

    // A render while hidden: another option is chosen.
    await render(page, HIDDEN, 'month');
    await page.waitForTimeout(settle);
    const afterRender = await reads(page);
    for (const id of UNBOXED) {
      check(`${id}: nothing read on a render while hidden (cpu x${cpu})`, (afterRender[id] || 0) === (atStart[id] || 0), {before: atStart[id] || 0, after: afterRender[id] || 0});
    }

    // Shown from the start: as before.
    const shown = await state(page, ['v-shown']);
    // The counter counts: a shown track is read.
    check(`v-shown: the counter saw its reads (cpu x${cpu})`, (atStart['v-shown'] || 0) > 0, {reads: atStart['v-shown'] || 0});
    for (const id of ['v-shown']) {
      check(`${id}: plate under the selected option (cpu x${cpu})`, shown[id].plate === 'placed' && shown[id].off !== null && shown[id].off <= 1.5, shown[id]);
      check(`${id}: not folded in a wide place (cpu x${cpu})`, shown[id].folded === false, shown[id]);
    }

    // The box comes.
    await page.evaluate(() => {
      document.getElementById('h-host').removeAttribute('hidden');
      document.getElementById('h-narrow').removeAttribute('hidden');
      document.getElementById('p-parent').style.display = '';
      document.getElementById('p-details').open = true;
      document.getElementById('p-panel').removeAttribute('hidden');
    });
    await page.waitForTimeout(settle);
    const after = await state(page, HIDDEN);
    for (const id of HIDDEN) {
      if (id === 'h-narrow') {
        check(`${id}: folds when shown in a narrow place (cpu x${cpu})`, after[id].folded === true, after[id]);
        continue;
      }
      check(`${id}: laid out when shown (cpu x${cpu})`, after[id].laid, after[id]);
      check(`${id}: not folded in a wide place (cpu x${cpu})`, after[id].folded === false, after[id]);
      check(`${id}: plate under the option chosen while hidden (cpu x${cpu})`, after[id].plate === 'placed' && after[id].off !== null && after[id].off <= 1.5, after[id]);
    }

    // Hidden again, another option, shown again.
    await page.evaluate(() => { document.getElementById('h-host').setAttribute('hidden', ''); document.getElementById('p-parent').style.display = 'none'; });
    await page.waitForTimeout(settle);
    const beforeSecond = await reads(page);
    await render(page, ['h-host', 'h-parent'], 'year');
    await page.waitForTimeout(settle);
    const afterSecond = await reads(page);
    for (const id of ['h-host', 'h-parent']) {
      check(`${id}: nothing read on a render once hidden again (cpu x${cpu})`, (afterSecond[id] || 0) === (beforeSecond[id] || 0), {before: beforeSecond[id] || 0, after: afterSecond[id] || 0});
    }
    await page.evaluate(() => { document.getElementById('h-host').removeAttribute('hidden'); document.getElementById('p-parent').style.display = ''; });
    await page.waitForTimeout(settle);
    const again = await state(page, ['h-host', 'h-parent']);
    for (const id of ['h-host', 'h-parent']) {
      check(`${id}: plate under the new option after the second show (cpu x${cpu})`, again[id].plate !== null && again[id].off !== null && again[id].off <= 1.5, again[id]);
    }

    const notices = await page.evaluate(() => window.__ro);
    check(`no ResizeObserver loop notice (cpu x${cpu})`, notices === 0, {count: notices});
    check(`no update loop limit (cpu x${cpu})`, loopLimit === 0, {warnings: loopLimit});
    evidence[`cpu x${cpu}`] = {readsAtStart: atStart, readsAfterRender: afterRender, shown, afterShow: after, afterSecondShow: again, notices, loopLimit};
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify({evidence, failures}, null, 2));
if (failures.length) {
  console.error(`segmented-without-box: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log('segmented-without-box: ok');
