#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/build-output [loads]
// SF.shortcuts on the built bytes (core.runtime 1.82.0; owner decision
// 2026-12-10, docs/foundation-keyboard-shortcuts.md), with real keys from a
// headless Chromium, as a Mac and as Windows, each view three loads (a fresh
// page every load):
// - mod is Cmd on the Mac and Ctrl on Windows: the other modifier runs nothing;
// - a German layout (QWERTZ, desk return R1): the key printing z (code KeyY)
//   runs mod+z (undo) and the key printing y (code KeyZ) runs mod+y (redo),
//   through the registry and on two sf-buttons;
// - a Russian layout: the key KeyE typing «у» with the modifier runs mod+e, and
//   «?» typed as Shift+7 opens the help (keys sent through the DevTools
//   protocol with the Russian characters and the physical codes);
// - a field: «?» typed in a focused input stays in the input and opens no
//   help; mod+e (a command) still runs there;
// - a conflict: one combination registered twice warns once on the console,
//   conflicts() lists it, and only the later entry runs;
// - two sf-buttons with shortcut="mod+j" shortcut-listen: one press in all;
// - an action's id as data-sf-shortcut draws its keys (⌘ E / Ctrl E);
// - the help sheet: its chunk is not fetched before it opens; «?» opens an
//   sf-modal listing every entry with filled keys; Escape closes it;
// - dir="rtl": a combination's keys stand left to right in logical order
//   (Ctrl Shift Z, ⇧ ⌘ Z) in an sf-button and in a <kbd data-sf-shortcut>;
// - no page error, no console error.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const LOADS = Number(process.argv[3] || 3);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const head = (dir) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-light"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script>
<style>.page-stage{display:flex;gap:16px;padding:16px;align-items:center}</style></head>`;
const page = (dir = 'ltr') => `${head(dir)}<body>
<div class="page-stage">
  <sf-button id="b1" text="Один" shortcut="mod+j" shortcut-listen></sf-button>
  <sf-button id="b2" text="Два" shortcut="mod+j" shortcut-listen></sf-button>
  <sf-button id="undo" text="Вернуть" shortcut="shift+mod+z"></sf-button>
  <sf-button id="bz" text="Отменить" shortcut="mod+z" shortcut-listen></sf-button>
  <sf-button id="by" text="Повторить" shortcut="mod+y" shortcut-listen></sf-button>
  <kbd id="combo" data-sf-shortcut="shift+mod+z"></kbd>
  <kbd id="byid" data-sf-shortcut="page.save"></kbd>
  <input id="field" type="text" aria-label="Поле">
  <button id="plain" type="button">Кнопка</button>
</div>
</body></html>`;

const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2'};
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/page' || path === '/rtl') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(path === '/rtl' ? 'rtl' : 'ltr'));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream', 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const PLATFORMS = {
  mac: {platform: 'MacIntel', ua: 'macOS', mod: 'Meta', other: 'Control', cdpMod: 4},
  win: {platform: 'Win32', ua: 'Windows', mod: 'Control', other: 'Meta', cdpMod: 2},
};
const failures = [];
const results = [];
const fail = (view, text) => failures.push(`${view}: ${text}`);

async function open(browser, os, path) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  const spec = PLATFORMS[os];
  await context.addInitScript(({platform, ua}) => {
    Object.defineProperty(Navigator.prototype, 'platform', {get: () => platform, configurable: true});
    Object.defineProperty(Navigator.prototype, 'userAgentData', {get: () => ({platform: ua, mobile: false, brands: []}), configurable: true});
    window.__warnings = [];
    const warn = console.warn.bind(console);
    console.warn = (...args) => {
      window.__warnings.push(args.map(String).join(' '));
      warn(...args);
    };
  }, spec);
  const tab = await context.newPage();
  const errors = [];
  const requests = [];
  tab.on('pageerror', (error) => errors.push(`pageerror ${error.message}`));
  tab.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console ${message.text()}`);
  });
  tab.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await tab.goto(`${base}${path}`);
  await tab.waitForFunction(() => window.SF?.shortcuts && customElements.get('sf-button')
    && document.querySelector('#b2 .sf-button') && document.querySelector('#undo .sf-button-shortcut kbd kbd'), null, {timeout: 30000});
  await tab.waitForFunction(() => document.querySelector('#combo > kbd'), null, {timeout: 15000});
  return {context, tab, errors, requests, spec};
}

// A key as the DevTools protocol sends it on a Russian layout: the
// character typed, the physical code, the modifiers.
async function layoutKey(tab, {key, code, keyCode, modifiers = 0, text}) {
  const cdp = await tab.context().newCDPSession(tab);
  await cdp.send('Input.dispatchKeyEvent', {type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers, text, unmodifiedText: text});
  await cdp.send('Input.dispatchKeyEvent', {type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers});
  await cdp.detach();
}

const browser = await chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']});
try {
  for (const os of Object.keys(PLATFORMS)) {
    for (let load = 1; load <= LOADS; load += 1) {
      const view = `${os} load ${load}`;
      const {context, tab, errors, requests, spec} = await open(browser, os, '/page');
      try {
        const seen = {view};
        // Registrations of the page.
        await tab.evaluate(() => {
          window.__ran = [];
          window.__presses = [];
          for (const id of ['b1', 'b2']) document.getElementById(id).addEventListener('sf-button-press', () => window.__presses.push(id));
          SF.shortcuts.register('page.save', 'mod+e', () => { window.__ran.push('save'); }, {label: 'Сохранить', group: 'Страница'});
          SF.shortcuts.register('page.next', 'j', () => { window.__ran.push('next'); }, {label: 'Дальше', group: 'Страница'});
        });
        seen.isApple = await tab.evaluate(() => SF.shortcuts.isApple());
        if (seen.isApple !== (os === 'mac')) fail(view, `isApple ${seen.isApple}`);

        // mod: the platform's modifier runs, the other does not.
        await tab.locator('#plain').focus();
        await tab.keyboard.press(`${spec.other}+KeyE`);
        await tab.keyboard.press(`${spec.mod}+KeyE`);
        seen.platform = await tab.evaluate(() => window.__ran.slice());
        if (JSON.stringify(seen.platform) !== '["save"]') fail(view, `mod+e ran ${JSON.stringify(seen.platform)} (want one save, by ${spec.mod} only)`);

        // A Russian layout: the key KeyE types «у».
        await tab.evaluate(() => { window.__ran.length = 0; });
        await layoutKey(tab, {key: 'у', code: 'KeyE', keyCode: 69, modifiers: spec.cdpMod});
        seen.russian = await tab.evaluate(() => window.__ran.slice());
        if (JSON.stringify(seen.russian) !== '["save"]') fail(view, `mod+e on a Russian layout ran ${JSON.stringify(seen.russian)}`);

        // QWERTZ: z and y swap places; the printed key decides.
        await tab.evaluate(() => {
          window.__ran.length = 0;
          window.__zy = [];
          for (const id of ['bz', 'by']) document.getElementById(id).addEventListener('sf-button-press', () => window.__zy.push(id));
          SF.shortcuts.register('edit.undo', 'mod+z', () => { window.__ran.push('undo'); }, {scope: 'region', element: document.getElementById('field').parentElement});
          SF.shortcuts.register('edit.redo', 'mod+y', () => { window.__ran.push('redo'); }, {scope: 'region', element: document.getElementById('field').parentElement});
        });
        await layoutKey(tab, {key: 'z', code: 'KeyY', keyCode: 90, modifiers: spec.cdpMod});
        await layoutKey(tab, {key: 'y', code: 'KeyZ', keyCode: 89, modifiers: spec.cdpMod});
        seen.qwertz = await tab.evaluate(() => window.__ran.slice());
        if (JSON.stringify(seen.qwertz) !== '["undo","redo"]') fail(view, `QWERTZ mod+z, mod+y ran ${JSON.stringify(seen.qwertz)}`);
        // The buttons alone: the region entries leave.
        await tab.evaluate(() => { SF.shortcuts.unregister('edit.undo'); SF.shortcuts.unregister('edit.redo'); });
        await layoutKey(tab, {key: 'z', code: 'KeyY', keyCode: 90, modifiers: spec.cdpMod});
        await layoutKey(tab, {key: 'y', code: 'KeyZ', keyCode: 89, modifiers: spec.cdpMod});
        await tab.waitForTimeout(150);
        seen.qwertzButtons = await tab.evaluate(() => window.__zy.slice());
        if (JSON.stringify(seen.qwertzButtons) !== '["bz","by"]') fail(view, `QWERTZ on two sf-buttons pressed ${JSON.stringify(seen.qwertzButtons)}`);
        await tab.evaluate(() => { window.__ran.length = 0; });

        // The display reads the registry: an id draws its keys.
        seen.byId = await tab.evaluate(() => [...document.querySelectorAll('#byid > kbd')].map((cap) => cap.textContent));
        const wantById = os === 'mac' ? ['⌘', 'E'] : ['Ctrl', 'E'];
        if (JSON.stringify(seen.byId) !== JSON.stringify(wantById)) fail(view, `data-sf-shortcut="page.save" draws ${JSON.stringify(seen.byId)}`);
        seen.format = await tab.evaluate(() => [SF.shortcuts.format('page.save'), SF.shortcuts.format('shift+mod+z')]);
        const wantFormat = os === 'mac' ? ['⌘E', '⇧⌘Z'] : ['Ctrl+E', 'Ctrl+Shift+Z'];
        if (JSON.stringify(seen.format) !== JSON.stringify(wantFormat)) fail(view, `format ${JSON.stringify(seen.format)}`);

        // A field: «?» and j type; mod+e is a command and runs.
        await tab.evaluate(() => { window.__ran.length = 0; SF.shortcuts.enableHelp(); });
        await tab.locator('#field').focus();
        await tab.keyboard.press('Shift+Slash');
        await tab.keyboard.press('KeyJ');
        await tab.keyboard.press(`${spec.mod}+KeyE`);
        await tab.waitForTimeout(300);
        seen.field = await tab.evaluate(() => ({
          value: document.getElementById('field').value,
          ran: window.__ran.slice(),
          help: Boolean(document.querySelector('sf-modal[data-sf-shortcuts-help]')),
        }));
        if (seen.field.value !== '?j') fail(view, `the field holds ${JSON.stringify(seen.field.value)}, not ?j`);
        if (JSON.stringify(seen.field.ran) !== '["save"]') fail(view, `in the field ran ${JSON.stringify(seen.field.ran)}`);
        if (seen.field.help) fail(view, '«?» in a field made the help sheet');
        seen.chunkBeforeOpen = requests.some((path) => /core-shortcuts-help/u.test(path));
        if (seen.chunkBeforeOpen) fail(view, 'the help chunk was fetched before the help opened');

        // Outside the field: j runs, «?» opens the help.
        await tab.locator('#plain').focus();
        await tab.keyboard.press('KeyJ');
        if (os === 'win') {
          // «?» on a Russian layout is Shift+7.
          await layoutKey(tab, {key: '?', code: 'Digit7', keyCode: 55, modifiers: 8, text: '?'});
        } else {
          await tab.keyboard.press('Shift+Slash');
        }
        await tab.waitForFunction(() => {
          const modal = document.querySelector('sf-modal[data-sf-shortcuts-help]');
          return modal?.openState && document.querySelectorAll('[data-sf-shortcuts-list] [data-sf-shortcut-id] kbd > kbd').length;
        }, null, {timeout: 15000}).catch(() => fail(view, 'the help sheet did not open on «?»'));
        await tab.waitForTimeout(400);
        seen.help = await tab.evaluate(() => {
          const modal = document.querySelector('sf-modal[data-sf-shortcuts-help]');
          const rows = [...document.querySelectorAll('[data-sf-shortcuts-list] [data-sf-shortcut-id]')];
          return {
            open: Boolean(modal.openState),
            rows: rows.map((row) => [row.dataset.sfShortcutId, [...row.querySelectorAll('kbd > kbd')].map((cap) => cap.textContent).join(' ')]),
            entries: SF.shortcuts.list().length,
            groups: [...document.querySelectorAll('[data-sf-shortcuts-list] h3')].map((one) => one.textContent),
            heading: modal.getAttribute('heading'),
            visible: document.querySelector('[data-sf-shortcuts-list] [data-sf-shortcut-id]')?.getClientRects().length > 0,
          };
        });
        seen.chunkAfterOpen = requests.filter((path) => /core-shortcuts-help/u.test(path));
        if (!seen.help.open || !seen.help.visible) fail(view, 'the help sheet is not open and drawn');
        if (seen.help.rows.length !== seen.help.entries) fail(view, `the help lists ${seen.help.rows.length} rows for ${seen.help.entries} entries`);
        if (!seen.help.rows.every(([, caps]) => caps)) fail(view, `a help row has no keys: ${JSON.stringify(seen.help.rows)}`);
        if (!seen.chunkAfterOpen.length) fail(view, 'the help chunk was never fetched');
        if (seen.help.heading !== 'Сочетания клавиш') fail(view, `heading ${seen.help.heading}`);
        await tab.keyboard.press('Escape');
        await tab.waitForTimeout(700);
        seen.helpAfterEscape = await tab.evaluate(() => Boolean(document.querySelector('sf-modal[data-sf-shortcuts-help]')?.openState));
        if (seen.helpAfterEscape) fail(view, 'Escape did not close the help sheet');
        seen.ranOutside = await tab.evaluate(() => window.__ran.slice());
        if (JSON.stringify(seen.ranOutside) !== '["save","next"]') fail(view, `outside the field ran ${JSON.stringify(seen.ranOutside)}`);

        // A conflict: warned once, listed, the later one runs.
        await tab.evaluate(() => {
          window.__ran.length = 0;
          SF.shortcuts.register('page.first', 'alt+shift+e', () => { window.__ran.push('first'); });
          SF.shortcuts.register('page.second', 'alt+shift+e', () => { window.__ran.push('second'); });
        });
        await tab.keyboard.press('Alt+Shift+KeyE');
        seen.conflict = await tab.evaluate(() => ({
          ran: window.__ran.slice(),
          warnings: window.__warnings.filter((text) => /SF\.shortcuts: .*registered twice/u.test(text)),
          listed: SF.shortcuts.conflicts().filter((one) => one.kind === 'duplicate').map((one) => one.ids.join(',')),
        }));
        if (JSON.stringify(seen.conflict.ran) !== '["second"]') fail(view, `the conflict ran ${JSON.stringify(seen.conflict.ran)}`);
        if (!seen.conflict.warnings.some((text) => /page\.first, page\.second/u.test(text))) fail(view, `no warning for the conflict: ${JSON.stringify(seen.conflict.warnings)}`);
        if (!seen.conflict.listed.includes('page.first,page.second')) fail(view, `conflicts() lists ${JSON.stringify(seen.conflict.listed)}`);

        // Two sf-buttons with one combination: one press in all.
        await tab.keyboard.press(`${spec.mod}+KeyJ`);
        await tab.waitForTimeout(200);
        seen.buttons = await tab.evaluate(() => ({
          presses: window.__presses.slice(),
          warned: window.__warnings.filter((text) => /registered twice in the global scope \(sf-button:/u.test(text)).length,
        }));
        if (seen.buttons.presses.length !== 1) fail(view, `two buttons with mod+j: ${seen.buttons.presses.length} presses (${seen.buttons.presses})`);
        if (seen.buttons.warned !== 1) fail(view, `the buttons' conflict was said ${seen.buttons.warned} times`);
        if (errors.length) fail(view, `errors: ${errors.join(' | ')}`);
        seen.errors = errors;
        results.push(seen);
      } finally {
        await context.close();
      }
    }
  }

  // dir="rtl": the keys keep their logical order.
  for (const os of Object.keys(PLATFORMS)) {
    for (let load = 1; load <= LOADS; load += 1) {
      const view = `${os} rtl load ${load}`;
      const {context, tab, errors} = await open(browser, os, '/rtl');
      try {
        await tab.waitForFunction(() => [...document.styleSheets].some((sheet) => /\/kbd\//u.test(sheet.href || '')), null, {timeout: 15000})
          .catch(() => fail(view, 'the kbd sheet never arrived'));
        await tab.waitForTimeout(300);
        const order = await tab.evaluate(() => {
          const read = (caps) => caps.map((cap) => ({text: cap.textContent, x: cap.getBoundingClientRect().left}))
            .sort((a, b) => a.x - b.x).map((cap) => cap.text);
          return {
            button: read([...document.querySelectorAll('#undo .sf-button-shortcut .sf-kbd--group > kbd')]),
            text: read([...document.querySelectorAll('#combo > kbd')]),
            direction: getComputedStyle(document.querySelector('#combo')).direction,
          };
        });
        const want = os === 'mac' ? ['⇧', '⌘', 'Z'] : ['Ctrl', 'Shift', 'Z'];
        if (JSON.stringify(order.button) !== JSON.stringify(want)) fail(view, `sf-button reads ${order.button.join(' ')} left to right`);
        if (JSON.stringify(order.text) !== JSON.stringify(want)) fail(view, `kbd reads ${order.text.join(' ')} left to right`);
        if (errors.length) fail(view, `errors: ${errors.join(' | ')}`);
        results.push({view, rtl: order});
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(results, null, 1));
if (failures.length) {
  console.log(`shortcuts-registry: ${failures.length} failure(s)`);
  for (const one of failures) console.log(`  ${one}`);
  process.exitCode = 1;
} else {
  console.log(`shortcuts-registry: ok, ${results.length} views (${LOADS} loads each)`);
}
