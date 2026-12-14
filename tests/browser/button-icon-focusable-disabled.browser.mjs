#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// (FD_ENGINES=chromium,firefox,webkit picks the engines; FD_LOADS the loads.)
//
// sf-button-icon 1.15.0, focusable-disabled (WAI-ARIA APG «Focusability of
// disabled controls»; desk N2 on sf-editor 1.13, ui-control c239fd41c): with
// disabled, the button stays in the tab order and says aria-disabled="true";
// its tooltip shows on keyboard focus and on hover and is its description;
// Enter, Space and a real click reach no listener of the page and send no
// form; it wears the look of a natively disabled one (rest and hover) and its
// focus ring. A plain disabled one still leaves the tab order (default
// unchanged). Measured on the built bytes in Chromium, Firefox and WebKit, at
// 1440 and 390, light and dark, three loads each; the console stays clean.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const REASON = 'Добавить вкладку: не больше 8 вкладок';
const page = (theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.__hits={host:0,doc:0,submit:0};
document.addEventListener('click',(e)=>{if(e.target.closest&&e.target.closest('#off,#sub'))window.__hits.doc++;});
</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head><body style="margin:40px" class="bg-surface">
  <div style="display:flex;gap:8px;align-items:center">
    <button id="before" type="button">before</button>
    <sf-button-icon id="off" icon="add" appearance="outline" scheme="on-surface-variant" disabled focusable-disabled aria-label="Добавить вкладку" title="${REASON}"></sf-button-icon>
    <sf-button-icon id="ref" icon="add" appearance="outline" scheme="on-surface-variant" disabled aria-label="Добавить вкладку" title="${REASON}"></sf-button-icon>
    <form id="form" onsubmit="event.preventDefault();window.__hits.submit++;" style="display:contents">
      <sf-button-icon id="sub" icon="send" native-type="submit" disabled focusable-disabled aria-label="Отправить" title="Отправить: заполните тему"></sf-button-icon>
    </form>
    <button id="after" type="button">after</button>
  </div>
  <script>for (const id of ['off','sub']) document.getElementById(id).addEventListener('click',()=>window.__hits.host++);</script>
</body></html>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  if (path === '/page') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(url.searchParams.get('theme') === 'dark' ? 'dark' : 'light'));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  const type = types[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));

const engines = (process.env.FD_ENGINES || 'chromium,firefox,webkit').split(',');
const loads = Number(process.env.FD_LOADS || 3);
const failures = [];
const rows = [];

// The visible tooltips: their text and whether they stand by the button.
const visibleTips = (pw) => pw.evaluate(() => [...document.querySelectorAll('.sf-tooltip')].filter((t) => {
  const r = t.getBoundingClientRect();
  return !t.hidden && r.width > 0 && getComputedStyle(t).visibility !== 'hidden' && Number(getComputedStyle(t).opacity) > 0;
}).map((t) => ({id: t.id, text: t.textContent.trim(), role: t.getAttribute('role')})));
// What a reader takes as the description: aria-describedby's text, else aria-description.
const described = (pw, id) => pw.evaluate((host) => {
  const b = document.querySelector(`#${host} .sf-icon-button`);
  const ids = (b.getAttribute('aria-describedby') || '').split(/\s+/u).filter(Boolean);
  return ids.map((x) => document.getElementById(x)?.textContent.trim()).join(' ') || b.getAttribute('aria-description') || '';
}, id);
const state = (pw, id) => pw.evaluate((host) => {
  const b = document.querySelector(`#${host} .sf-icon-button`);
  const icon = b.querySelector('sf-icon, .sf-icon');
  const cs = getComputedStyle(b);
  return {
    disabled: b.disabled, ariaDisabled: b.getAttribute('aria-disabled'), tabIndex: b.tabIndex,
    bg: cs.backgroundColor, border: cs.borderTopColor, cursor: cs.cursor, opacity: cs.opacity,
    ink: icon ? getComputedStyle(icon).color : '', outline: cs.outlineStyle, outlineWidth: cs.outlineWidth,
  };
}, id);
const active = (pw) => pw.evaluate(() => {
  const a = document.activeElement;
  return a?.closest?.('sf-button-icon')?.id || a?.id || a?.localName || '';
});
const hits = (pw) => pw.evaluate(() => ({...window.__hits}));
// Firefox computes a natively disabled button's cursor as auto, which draws
// the arrow over a button as default does: the two are one look.
const look = (s) => `${s.bg}|${s.border}|${s.ink}|${s.cursor === 'auto' ? 'default' : s.cursor}|${s.opacity}`;

for (const name of engines) {
  const browser = await playwright[name].launch(name === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
  try {
    for (const width of [1440, 390]) {
      for (const theme of ['light', 'dark']) {
        for (let load = 1; load <= loads; load += 1) {
          const at = `${name} ${width} ${theme} load ${load}`;
          const context = await browser.newContext({viewport: {width, height: 700}});
          const pw = await context.newPage();
          const errors = [];
          pw.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
          pw.on('pageerror', (e) => errors.push(String(e)));
          const fail = (what, got) => failures.push({at, what, got});
          await pw.goto(`http://127.0.0.1:${server.address().port}/page?theme=${theme}`);
          await pw.waitForFunction(() => ['off', 'ref', 'sub'].every((id) => document.querySelector(`#${id} .sf-icon-button sf-icon`)));
          await pw.waitForTimeout(400);
          // WebKit moves Tab to buttons only with Alt (macOS «tab to links»).
          const tab = name === 'webkit' ? 'Alt+Tab' : 'Tab';

          const off = await state(pw, 'off');
          const ref = await state(pw, 'ref');
          if (off.disabled !== false || off.ariaDisabled !== 'true' || off.tabIndex < 0) fail('focusable-disabled: aria-disabled, not native disabled, focusable', off);
          if (ref.disabled !== true || ref.ariaDisabled === 'true') fail('plain disabled unchanged: native disabled', ref);
          if (look(off) !== look(ref)) fail('same look as disabled at rest', {off: look(off), ref: look(ref)});

          // Tab: before -> off -> sub -> after; ref (plain disabled) is skipped.
          await pw.focus('#before');
          const order = [];
          for (let i = 0; i < 3; i += 1) { await pw.keyboard.press(tab); order.push(await active(pw)); }
          if (order.join(',') !== 'off,sub,after') fail('Tab reaches the focusable-disabled buttons and skips a disabled one', order);

          // Focus on #off: the tooltip shows at once and is its description; the ring is drawn.
          await pw.focus('#before');
          await pw.keyboard.press(tab);
          await pw.waitForTimeout(300);
          const focusTips = await visibleTips(pw);
          const focusDesc = await described(pw, 'off');
          const ring = await state(pw, 'off');
          if (!focusTips.some((t) => t.text === REASON && t.role === 'tooltip')) fail('tooltip visible on keyboard focus', focusTips);
          if (focusDesc !== REASON) fail('tooltip announced: the reason is the description', focusDesc);
          if (ring.outline === 'none' || ring.outlineWidth === '0px') fail('focus ring drawn', ring);
          let axDescription = '';
          if (name === 'chromium') {
            const cdp = await context.newCDPSession(pw);
            await cdp.send('Accessibility.enable');
            const ax = await cdp.send('Accessibility.getFullAXTree');
            const own = ax.nodes.find((n) => n.role?.value === 'button' && n.name?.value === 'Добавить вкладку' && (n.properties || []).some((p) => p.name === 'focused' && p.value?.value === true));
            axDescription = own?.description?.value || '';
            const disabledProp = (own?.properties || []).find((p) => p.name === 'disabled')?.value?.value;
            if (axDescription !== REASON || own?.name?.value !== 'Добавить вкладку' || disabledProp !== true || own?.role?.value !== 'button') fail('accessibility tree: button, name, the reason as description, disabled', {role: own?.role?.value, name: own?.name?.value, description: axDescription, disabled: disabledProp});
          }

          // Enter and Space on #off, then on #sub (a submit): nothing heard, no form sent.
          await pw.keyboard.press('Enter');
          await pw.keyboard.press('Space');
          await pw.keyboard.press(tab);
          if (await active(pw) !== 'sub') fail('Tab to the submit button', await active(pw));
          await pw.keyboard.press('Enter');
          await pw.keyboard.press('Space');
          await pw.waitForTimeout(100);
          const keyHits = await hits(pw);
          if (keyHits.host || keyHits.doc || keyHits.submit) fail('Enter and Space do nothing', keyHits);
          if (await active(pw) !== 'sub') fail('focus stays on the button after the keys', await active(pw));

          // The pointer: hover shows the tooltip and no hover fill; a real click does nothing.
          await pw.mouse.move(5, 650);
          await pw.locator('#after').focus();
          await pw.waitForTimeout(400);
          const box = await pw.locator('#off .sf-icon-button').boundingBox();
          await pw.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await pw.waitForTimeout(900);
          const hoverTips = await visibleTips(pw);
          const hovered = await state(pw, 'off');
          if (!hoverTips.some((t) => t.text === REASON)) fail('tooltip visible on hover', hoverTips);
          if (look(hovered) !== look(ref)) fail('no hover fill: the disabled look under the pointer', {hovered: look(hovered), ref: look(ref)});
          await pw.mouse.down();
          await pw.mouse.up();
          const subBox = await pw.locator('#sub .sf-icon-button').boundingBox();
          await pw.mouse.click(subBox.x + subBox.width / 2, subBox.y + subBox.height / 2);
          await pw.waitForTimeout(150);
          const clickHits = await hits(pw);
          if (clickHits.host || clickHits.doc || clickHits.submit) fail('a click does nothing', clickHits);

          // Turned on again: a native button, no aria-disabled, the click heard.
          await pw.evaluate(() => document.getElementById('off').removeAttribute('disabled'));
          await pw.waitForTimeout(150);
          const on = await state(pw, 'off');
          await pw.locator('#off .sf-icon-button').click();
          const onHits = await hits(pw);
          if (on.disabled || on.ariaDisabled === 'true' || onHits.host !== 1) fail('enabled again: no aria-disabled and the click heard', {on, onHits});
          if (errors.length) fail('console clean', errors);
          rows.push({at, order: order.join(','), focusTip: focusTips.map((t) => t.text).join(' / '), described: focusDesc, axDescription, hoverTip: hoverTips.map((t) => t.text).join(' / '), keys: keyHits, clicks: clickHits, look: look(off), ring: `${ring.outline} ${ring.outlineWidth}`});
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
server.close();
for (const row of rows) console.log(JSON.stringify(row));
if (failures.length) {
  console.error(JSON.stringify({failures: failures.slice(0, 40), count: failures.length}, null, 1));
  console.log(`button-icon-focusable-disabled: RED, ${failures.length} failure(s) over ${rows.length} view(s)`);
  process.exit(1);
}
console.log(`button-icon-focusable-disabled: ok, ${rows.length} views (${engines.join('/')} x 1440/390 x light/dark x ${loads} loads)`);
