#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// sf-language 1.10.5: the arrows of the switch (mode="inline") move the way
// they point, measured on the built bytes with real keys. Under dir="rtl"
// the first language stands on the right, so ArrowLeft moves the focus to the
// next language and ArrowRight to the previous one, wrapping at the ends;
// ArrowUp/ArrowDown, Home and End keep the order. Walking chooses nothing
// (C142 (4)): the value stays and no change is sent. Until 1.10.5 ArrowRight
// went to the next language in both directions, which under rtl stands on
// the left. Left to right nothing changes.
//
// For each engine, direction, width (1440, 390), theme (light, dark) and load
// (tests/fixtures/rtl-arrows-stand.mjs, FD_* narrow it), with the keyboard
// alone (the focus enters by Tab from a button before the switch):
//   - the switch is a track (not folded) and its first language stands on the
//     side the direction starts from;
//   - every press puts the focus on the language the key points to;
//   - a press that does not wrap moves the focus the way the arrow points;
//   - the value stays and no change event is sent while walking;
//   - no console error and no page error.
import * as playwright from 'playwright';
import {head, listen, matrix, serve, standRoot} from '../fixtures/rtl-arrows-stand.mjs';

if (!process.argv[2]) throw new Error('Build output root is required');
const root = standRoot(process.argv[2]);
const ORDER = ['ru', 'en', 'de', 'fr'];
const STEPS = ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'End', 'Home', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowUp'];

function expected(dir, key, at) {
  const n = ORDER.length;
  const i = ORDER.indexOf(at);
  if (key === 'Home') return {focus: ORDER[0], wraps: false};
  if (key === 'End') return {focus: ORDER[n - 1], wraps: false};
  const back = key === 'ArrowUp' || key === (dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft');
  const next = back ? i - 1 : i + 1;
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
<div style="margin-block:16px"><sf-language id="l" languages="${ORDER.join(' ')}" value="en" mode="inline" labels="code" apply="none"></sf-language></div>
<p><button id="after" type="button">После</button></p></body></html>`);
      const ready = await page.waitForFunction(() => {
        const radios = document.querySelectorAll('#l button[role="radio"]');
        return radios.length === 4 && [...radios].every((one) => one.getClientRects().length);
      }, null, {timeout: 20000}).then(() => true, () => false);
      check(`${tag}: the switch draws its four languages`, ready);
      if (!ready) { await page.close(); continue; }
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        window.__changes = 0;
        document.getElementById('l').addEventListener('change', () => { window.__changes += 1; });
      });
      const read = () => page.evaluate(() => {
        const host = document.getElementById('l');
        const active = document.activeElement;
        const radio = active && host.contains(active) ? active.closest('[data-sf-button-group-value]') : null;
        const box = radio && active.getBoundingClientRect();
        const track = [...host.querySelectorAll('button[role="radio"]')].map((one) => ({v: one.closest('[data-sf-button-group-value]')?.getAttribute('data-sf-button-group-value'), x: Math.round(one.getBoundingClientRect().left)}));
        return {focus: radio ? radio.getAttribute('data-sf-button-group-value') : null, x: box ? box.left + box.width / 2 : null, value: host.value, changes: window.__changes, track,
          direction: active ? getComputedStyle(active).direction : null};
      });
      await page.focus('#before');
      await page.keyboard.press(name === 'webkit' ? 'Alt+Tab' : 'Tab');
      let state = await read();
      check(`${tag}: Tab enters on the chosen language`, state.focus === 'en' && state.value === 'en', state);
      check(`${tag}: the switch reads ${dir}`, state.direction === dir, {direction: state.direction});
      const first = state.track[0].x, last = state.track[3].x;
      check(`${tag}: the first language stands ${dir === 'rtl' ? 'right' : 'left'}`, dir === 'rtl' ? first > last : first < last, {track: state.track});
      const steps = [];
      for (const key of STEPS) {
        const want = expected(dir, key, state.focus);
        await page.keyboard.press(key);
        presses += 1;
        await page.waitForFunction((code) => document.activeElement?.closest?.('[data-sf-button-group-value]')?.getAttribute('data-sf-button-group-value') === code, want.focus, {timeout: 1500}).catch(() => {});
        await page.waitForTimeout(30);
        const now = await read();
        const step = {key, from: state.focus, want: want.focus, focus: now.focus, dx: now.x !== null && state.x !== null ? Math.round(now.x - state.x) : null, value: now.value, changes: now.changes};
        steps.push(step);
        check(`${tag}: ${key} from ${state.focus} puts the focus on ${want.focus}`, now.focus === want.focus, step);
        check(`${tag}: ${key} from ${state.focus} chooses nothing`, now.value === 'en' && now.changes === 0, step);
        if ((key === 'ArrowRight' || key === 'ArrowLeft') && !want.wraps) {
          check(`${tag}: ${key} from ${state.focus} moves the focus ${key === 'ArrowRight' ? 'right' : 'left'}`, step.dx !== null && (key === 'ArrowRight' ? step.dx > 0 : step.dx < 0), step);
        }
        state = now;
      }
      check(`${tag}: no console error`, log.errors.length === 0, {errors: log.errors});
      evidence[tag] = {track: state.track, steps, warnings: log.warnings.length};
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

console.log(JSON.stringify({out: root.out, layout: root.layout, engines, dirs, widths, themes, loads, evidence, failures}, null, 2));
if (failures.length) {
  console.error(`language-rtl-arrows: ${failures.length} failure(s) over ${presses} presses in ${Object.keys(evidence).length} runs`);
  process.exit(1);
}
console.log(`language-rtl-arrows: ok, ${presses} presses in ${Object.keys(evidence).length} runs`);
