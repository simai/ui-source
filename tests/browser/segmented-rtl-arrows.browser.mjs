#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// sf-segmented 1.8.8: the arrows move the way they point, measured on the
// built bytes. Under dir="rtl" the first option stands on the right, so
// ArrowRight selects the previous option (the one on its right) and ArrowLeft
// the next; ArrowUp/ArrowDown, Home and End keep the logical order (WAI-ARIA
// radio group; core/js/roving.js and sf-tabs walk the same way). Until 1.8.8
// ArrowRight selected the next option in both directions, which under rtl
// stands on the left.
//
// The output root is either a build workspace (core/core/js/core.js, as
// .artifacts/<name>-ws) or a ui distr folder (core/js/core.js), so the same
// probe reads a candidate and the released pair it is built over.
//
// For each engine (FD_ENGINES, default chromium,firefox,webkit), direction
// (ltr, rtl) and load (FD_LOADS, default 3), with the keyboard alone (the
// focus enters by Tab from a button before the group; no pointer):
//   - every press selects the option the key points to, wrapping at the ends;
//   - the focus follows to the selected radio, and on a press that does not
//     wrap it moves the way the arrow points (its centre's x grows on
//     ArrowRight, shrinks on ArrowLeft);
//   - Home selects the first option, End the last, in both directions;
//   - one change event per press that changes the value, none otherwise;
//   - no page error.
import {existsSync} from 'node:fs';
import {join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const ws = existsSync(join(out, 'core/core/js/core.js'));
// A workspace holds <package>/<package>/<kind>/...; a distr holds <package>/<kind>/...
const at = (path) => join(out, ws ? path : path.split('/').slice(1).join('/'));

const SHEETS = ['core/core/css/core.css', 'component/component/icons/css/icons.css', 'component/component/buttons/css/buttons.css', 'component/component/button-group/css/button-group.css'];
const SCRIPTS = ['core/core/js/core.js', 'core/core/js/smart-base.js', 'smart/smart/icon/js/icon.js', 'smart/smart/button/js/button.js',
  'component/component/button-group/js/button-group.js', 'smart/smart/dropdown/js/dropdown.js', 'smart/smart/segmented/js/segmented.js'];
for (const path of [...SHEETS, ...SCRIPTS]) if (!existsSync(at(path))) throw new Error(`missing ${at(path)}`);

const ORDER = ['a', 'b', 'c', 'd'];
const ITEMS = [{value: 'a', label: 'Alpha'}, {value: 'b', label: 'Beta'}, {value: 'c', label: 'Gamma'}, {value: 'd', label: 'Delta'}];
const STEPS = ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'End', 'Home', 'ArrowDown', 'ArrowUp'];

// What a press selects: the arrows by where they point, Up/Down, Home/End
// by the order of the options.
function expected(dir, key, value) {
  const i = ORDER.indexOf(value), n = ORDER.length;
  if (key === 'Home') return {value: ORDER[0], wraps: false};
  if (key === 'End') return {value: ORDER[n - 1], wraps: false};
  const back = key === 'ArrowUp' || key === (dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft');
  const next = back ? i - 1 : i + 1;
  return {value: ORDER[(next + n) % n], wraps: next < 0 || next >= n};
}

const engines = (process.env.FD_ENGINES || 'chromium,firefox,webkit').split(',');
const loads = Number(process.env.FD_LOADS || 3);
const failures = [];
const evidence = {};
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };

for (const name of engines) {
  const browser = await playwright[name].launch(name === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
  try {
    for (const dir of ['ltr', 'rtl']) {
      for (let load = 1; load <= loads; load += 1) {
        const tag = `${name} ${dir} load ${load}`;
        const page = await browser.newPage({viewport: {width: 1440, height: 900}});
        const errors = [];
        // core.js added as an inline module cannot work out its own address;
        // every probe that adds it this way sees that one error.
        page.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
        await page.setContent(`<!doctype html><html lang="en" dir="${dir}" class="theme-light"><head><meta charset="utf-8"></head>
<body style="margin:16px"><button id="before" type="button">Before</button>
<div style="margin-block:16px"><sf-segmented id="g" size="1" value="b" aria-label="Probe" items='${JSON.stringify(ITEMS)}'></sf-segmented></div></body></html>`);
        for (const path of SHEETS) await page.addStyleTag({path: at(path)});
        for (const path of SCRIPTS) await page.addScriptTag({path: at(path), type: 'module'}).catch(() => {});
        await page.waitForFunction(() => document.querySelectorAll('#g button[role="radio"]').length === 4, null, {timeout: 15000});
        await page.waitForTimeout(150);
        await page.evaluate(() => {
          window.__changes = [];
          document.getElementById('g').addEventListener('change', (event) => window.__changes.push({target: event.target === event.currentTarget ? 'host' : event.target.tagName, value: event.detail?.value ?? null}));
        });
        // The keyboard alone: focus the button before, Tab into the group.
        await page.focus('#before');
        await page.keyboard.press(name === 'webkit' ? 'Alt+Tab' : 'Tab');
        const read = () => page.evaluate(() => {
          const host = document.getElementById('g');
          const radio = document.activeElement?.closest?.('[data-sf-button-group-value]');
          const box = radio && host.contains(radio) ? (radio.matches('button') ? radio : radio.querySelector('button') || radio).getBoundingClientRect() : null;
          const order = [...host.querySelectorAll('button[role="radio"]')].map((one) => ({v: one.closest('[data-sf-button-group-value]')?.getAttribute('data-sf-button-group-value'), x: Math.round(one.getBoundingClientRect().left)}));
          return {value: host.value, focus: radio && host.contains(radio) ? radio.getAttribute('data-sf-button-group-value') : null,
            x: box ? box.left + box.width / 2 : null, changes: window.__changes.length, order};
        });
        let state = await read();
        check(`${tag}: Tab enters on the selected option`, state.focus === 'b' && state.value === 'b', state);
        const firstLeft = state.order[0].x, lastLeft = state.order[3].x;
        check(`${tag}: the first option stands ${dir === 'rtl' ? 'right' : 'left'}`, dir === 'rtl' ? firstLeft > lastLeft : firstLeft < lastLeft, {order: state.order});
        const steps = [];
        for (const key of STEPS) {
          const want = expected(dir, key, state.value);
          await page.keyboard.press(key);
          await page.waitForFunction((value) => {
            const radio = document.activeElement?.closest?.('[data-sf-button-group-value]');
            return document.getElementById('g').value === value && radio?.getAttribute('data-sf-button-group-value') === value;
          }, want.value, {timeout: 2000}).catch(() => {});
          await page.waitForTimeout(30);
          const now = await read();
          const moved = now.value !== state.value;
          const step = {key, from: state.value, want: want.value, value: now.value, focus: now.focus, dx: now.x !== null && state.x !== null ? Math.round(now.x - state.x) : null, changes: now.changes - state.changes};
          steps.push(step);
          check(`${tag}: ${key} from ${state.value} selects ${want.value}`, now.value === want.value, step);
          check(`${tag}: ${key} from ${state.value} puts the focus on ${want.value}`, now.focus === want.value, step);
          check(`${tag}: ${key} from ${state.value} sends ${moved ? 'one change' : 'no change'}`, step.changes === (moved ? 1 : 0), step);
          if ((key === 'ArrowRight' || key === 'ArrowLeft') && !want.wraps) {
            check(`${tag}: ${key} from ${state.value} moves the focus ${key === 'ArrowRight' ? 'right' : 'left'}`, step.dx !== null && (key === 'ArrowRight' ? step.dx > 0 : step.dx < 0), step);
          }
          state = now;
        }
        const changes = await page.evaluate(() => window.__changes);
        check(`${tag}: every change comes from the host`, changes.every((one) => one.target === 'host'), {changes});
        check(`${tag}: no page error`, errors.length === 0, {errors});
        evidence[tag] = {order: state.order, steps, changes: changes.length};
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

console.log(JSON.stringify({out, layout: ws ? 'workspace' : 'distr', engines, loads, evidence, failures}, null, 2));
const total = Object.values(evidence).reduce((sum, one) => sum + one.steps.length, 0);
if (failures.length) {
  console.error(`segmented-rtl-arrows: ${failures.length} failure(s) over ${total} presses`);
  process.exit(1);
}
console.log(`segmented-rtl-arrows: ok, ${total} presses`);
