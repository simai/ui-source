#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// sf-segmented 1.8.9: a vertical group answers ArrowUp and ArrowDown only, as
// core/js/roving.js does for a vertical list, measured on the built bytes
// with real keys. ArrowLeft and ArrowRight neither move the selection nor the
// focus, nor send change, in either direction; Up/Down walk the order,
// wrapping; Home and End go to the first and the last option. Until 1.8.9
// ArrowLeft and ArrowRight walked a vertical group too (and since 1.8.8
// swapped under rtl). A horizontal group is segmented-rtl-arrows' matter.
//
// For each engine, direction, width (1440, 390), theme (light, dark) and load
// (tests/fixtures/rtl-arrows-stand.mjs, FD_* narrow it), with the keyboard
// alone (the focus enters by Tab from a button before the group):
//   - the options stand in a column;
//   - every press selects the option the model says, the focus follows it,
//     and one change is sent per move, none otherwise;
//   - no console error and no page error.
import * as playwright from 'playwright';
import {head, listen, matrix, serve, standRoot} from '../fixtures/rtl-arrows-stand.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const root = standRoot(process.argv[2]);
const ORDER = ['a', 'b', 'c', 'd'];
const ITEMS = [{value: 'a', label: 'Альфа'}, {value: 'b', label: 'Бета'}, {value: 'c', label: 'Гамма'}, {value: 'd', label: 'Дельта'}];
const STEPS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'End', 'ArrowLeft', 'Home'];

function expected(key, value) {
  const i = ORDER.indexOf(value), n = ORDER.length;
  if (key === 'Home') return ORDER[0];
  if (key === 'End') return ORDER[n - 1];
  if (key === 'ArrowDown') return ORDER[(i + 1) % n];
  if (key === 'ArrowUp') return ORDER[(i - 1 + n) % n];
  return value;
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
<div style="margin-block:16px"><sf-segmented id="g" size="1" orientation="vertical" value="b" aria-label="Проба" items='${JSON.stringify(ITEMS)}'></sf-segmented></div></body></html>`);
      const ready = await page.waitForFunction(() => document.querySelectorAll('#g button[role="radio"]').length === 4, null, {timeout: 20000}).then(() => true, () => false);
      check(`${tag}: the group draws its four options`, ready);
      if (!ready) { await page.close(); continue; }
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        window.__changes = 0;
        document.getElementById('g').addEventListener('change', () => { window.__changes += 1; });
      });
      const read = () => page.evaluate(() => {
        const host = document.getElementById('g');
        const radio = document.activeElement?.closest?.('[data-sf-button-group-value]');
        const column = [...host.querySelectorAll('button[role="radio"]')].map((one) => Math.round(one.getBoundingClientRect().top));
        return {value: host.value, focus: radio && host.contains(radio) ? radio.getAttribute('data-sf-button-group-value') : null, changes: window.__changes, column};
      });
      await page.focus('#before');
      await page.keyboard.press(name === 'webkit' ? 'Alt+Tab' : 'Tab');
      let state = await read();
      check(`${tag}: Tab enters on the selected option`, state.focus === 'b' && state.value === 'b', state);
      check(`${tag}: the options stand in a column`, state.column.every((top, i) => i === 0 || top > state.column[i - 1]), {column: state.column});
      const steps = [];
      for (const key of STEPS) {
        const want = expected(key, state.value);
        await page.keyboard.press(key);
        presses += 1;
        await page.waitForFunction((value) => document.getElementById('g').value === value && document.activeElement?.closest?.('[data-sf-button-group-value]')?.getAttribute('data-sf-button-group-value') === value, want, {timeout: 1500}).catch(() => {});
        await page.waitForTimeout(40);
        const now = await read();
        const moved = want !== state.value;
        const step = {key, from: state.value, want, value: now.value, focus: now.focus, changes: now.changes - state.changes};
        steps.push(step);
        check(`${tag}: ${key} from ${state.value} selects ${want}`, now.value === want, step);
        check(`${tag}: ${key} from ${state.value} keeps the focus on ${want}`, now.focus === want, step);
        check(`${tag}: ${key} from ${state.value} sends ${moved ? 'one change' : 'no change'}`, step.changes === (moved ? 1 : 0), step);
        state = now;
      }
      check(`${tag}: no console error`, log.errors.length === 0, {errors: log.errors});
      evidence[tag] = {steps, warnings: log.warnings.length};
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

console.log(JSON.stringify({out: root.out, layout: root.layout, engines, dirs, widths, themes, loads, evidence, failures}, null, 2));
if (failures.length) {
  console.error(`segmented-vertical-arrows: ${failures.length} failure(s) over ${presses} presses in ${Object.keys(evidence).length} runs`);
  process.exit(1);
}
console.log(`segmented-vertical-arrows: ok, ${presses} presses in ${Object.keys(evidence).length} runs`);
