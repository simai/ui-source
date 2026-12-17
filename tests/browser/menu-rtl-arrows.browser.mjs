#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// sf-menu 1.18.1: the arrows of the row move the way they point, measured on
// the built bytes with real keys. Under dir="rtl" the row's first item stands
// on the right, so ArrowLeft moves the focus to the next item and ArrowRight
// to the previous one, wrapping at the ends; Home and End go to the first and
// the last item by order; ArrowDown on a branch still opens it and enters its
// panel. Until 1.18.1 ArrowRight went to the next item in both directions,
// which under rtl stands on the left. Left to right nothing changes.
//
// For each engine, direction, width (1440, 390), theme (light, dark) and load
// (tests/fixtures/rtl-arrows-stand.mjs, FD_* narrow it), with the keyboard
// alone (the focus enters by Tab from a button before the menu):
//   - the row is a row (not folded) and its first item stands on the side the
//     direction starts from;
//   - every press puts the focus on the item the key points to;
//   - a press that does not wrap moves the focus the way the arrow points
//     (its centre's x grows on ArrowRight, shrinks on ArrowLeft);
//   - ArrowDown on the branch opens it and the focus goes into its panel;
//   - no console error and no page error.
import * as playwright from 'playwright';
import {head, listen, matrix, serve, standRoot} from '../fixtures/rtl-arrows-stand.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const root = standRoot(process.argv[2]);
const ORDER = ['one', 'two', 'three', 'four'];
const ITEMS = [
  {id: 'one', label: 'Один', href: '#one'},
  {id: 'two', label: 'Два', children: [{id: 'two-a', label: 'Два А', href: '#two-a'}, {id: 'two-b', label: 'Два Б', href: '#two-b'}]},
  {id: 'three', label: 'Три', href: '#three'},
  {id: 'four', label: 'Четыре', href: '#four'},
];
const STEPS = ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'End', 'Home', 'ArrowLeft', 'ArrowRight', 'ArrowRight'];

function expected(dir, key, at) {
  const n = ORDER.length;
  const i = ORDER.indexOf(at);
  if (key === 'Home') return {focus: ORDER[0], wraps: false};
  if (key === 'End') return {focus: ORDER[n - 1], wraps: false};
  const forward = key === (dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
  const next = forward ? i + 1 : i - 1;
  return {focus: ORDER[(next + n) % n], wraps: next < 0 || next >= n};
}

const {engines, dirs, widths, themes, loads} = matrix();
const failures = [];
const evidence = {};
let presses = 0;
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };

for (const name of engines) {
  const browser = await playwright[name].launch(name === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
  try {
    for (const dir of dirs) for (const width of widths) for (const theme of themes) for (let load = 1; load <= loads; load += 1) {
      const tag = `${name} ${dir} ${width} ${theme} load ${load}`;
      const page = await browser.newPage({viewport: {width, height: 800}});
      const log = listen(page);
      await serve(page, root, `${head({dir, theme})}<body><button id="before" type="button">До</button>
<div style="margin-block:16px"><sf-menu id="m" label="Разделы" orientation="horizontal" collapse="none" overflow="none" open-on="click" items='${JSON.stringify(ITEMS)}'></sf-menu></div>
<p><button id="after" type="button">После</button></p></body></html>`);
      const ready = await page.waitForFunction(() => {
        const items = document.querySelectorAll('#m [data-sf-menu-level="1"][data-sf-menu-item]');
        return items.length === 4 && [...items].every((li) => li.getClientRects().length);
      }, null, {timeout: 20000}).then(() => true, () => false);
      check(`${tag}: the menu draws its four items`, ready);
      if (!ready) { await page.close(); continue; }
      await page.waitForTimeout(150);
      const read = () => page.evaluate(() => {
        const host = document.getElementById('m');
        const active = document.activeElement;
        const li = active && host.contains(active) ? active.closest('[data-sf-menu-item]') : null;
        const box = li && active.getBoundingClientRect();
        const row = [...host.querySelectorAll('[data-sf-menu-level="1"][data-sf-menu-item]')].map((one) => ({id: one.dataset.sfMenuItem, x: Math.round(one.getBoundingClientRect().left), y: Math.round(one.getBoundingClientRect().top)}));
        return {focus: li ? li.dataset.sfMenuItem : null, level: li ? li.dataset.sfMenuLevel : null, x: box ? box.left + box.width / 2 : null, row,
          collapsed: host.hasAttribute('data-collapsed') || !!host.querySelector('[data-sf-menu-collapse-toggle]:not([hidden])'), direction: getComputedStyle(host.querySelector(':scope > nav') || host).direction};
      });
      await page.focus('#before');
      await page.keyboard.press(name === 'webkit' ? 'Alt+Tab' : 'Tab');
      let state = await read();
      check(`${tag}: Tab enters on the first item`, state.focus === 'one', state);
      check(`${tag}: the menu reads ${dir}`, state.direction === dir, {direction: state.direction});
      check(`${tag}: the four items stand in one row`, new Set(state.row.map((one) => one.y)).size === 1, {row: state.row});
      const first = state.row[0].x, last = state.row[3].x;
      check(`${tag}: the first item stands ${dir === 'rtl' ? 'right' : 'left'}`, dir === 'rtl' ? first > last : first < last, {row: state.row});
      const steps = [];
      for (const key of STEPS) {
        const want = expected(dir, key, state.focus);
        await page.keyboard.press(key);
        presses += 1;
        await page.waitForFunction((id) => document.activeElement?.closest?.('[data-sf-menu-item]')?.dataset.sfMenuItem === id, want.focus, {timeout: 1500}).catch(() => {});
        const now = await read();
        const step = {key, from: state.focus, want: want.focus, focus: now.focus, dx: now.x !== null && state.x !== null ? Math.round(now.x - state.x) : null};
        steps.push(step);
        check(`${tag}: ${key} from ${state.focus} puts the focus on ${want.focus}`, now.focus === want.focus, step);
        if ((key === 'ArrowRight' || key === 'ArrowLeft') && !want.wraps) {
          check(`${tag}: ${key} from ${state.focus} moves the focus ${key === 'ArrowRight' ? 'right' : 'left'}`, step.dx !== null && (key === 'ArrowRight' ? step.dx > 0 : step.dx < 0), step);
        }
        state = now;
      }
      // Down on the branch: it opens and the focus enters its panel.
      await page.keyboard.press('Home');
      const toBranch = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.press(toBranch);
      await page.waitForTimeout(60);
      const onBranch = await read();
      check(`${tag}: ${toBranch} from one reaches the branch`, onBranch.focus === 'two', onBranch);
      await page.keyboard.press('ArrowDown');
      presses += 3;
      await page.waitForFunction(() => document.activeElement?.closest?.('[data-sf-menu-item]')?.dataset.sfMenuItem === 'two-a', null, {timeout: 2000}).catch(() => {});
      const inPanel = await read();
      check(`${tag}: ArrowDown on the branch enters its panel at the first row`, inPanel.focus === 'two-a' && inPanel.level !== '1', inPanel);
      check(`${tag}: no console error`, log.errors.length === 0, {errors: log.errors});
      evidence[tag] = {row: state.row, steps, panel: inPanel.focus, warnings: log.warnings.length};
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

console.log(JSON.stringify({out: root.out, layout: root.layout, engines, dirs, widths, themes, loads, evidence, failures}, null, 2));
if (failures.length) {
  console.error(`menu-rtl-arrows: ${failures.length} failure(s) over ${presses} presses in ${Object.keys(evidence).length} runs`);
  process.exit(1);
}
console.log(`menu-rtl-arrows: ok, ${presses} presses in ${Object.keys(evidence).length} runs`);
