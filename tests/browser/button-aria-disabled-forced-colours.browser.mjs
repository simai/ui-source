#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// (BFC_ENGINES=chromium,firefox,webkit picks the engines; BFC_LOADS the loads;
// BFC_SHOTS=<dir> saves a screenshot of every view, normal and forced, so two
// builds can be compared pixel for pixel.)
//
// component.buttons 1.25.1: in forced colours an sf-button that says
// aria-disabled="true" draws its label, glyph and frame in GrayText, as the
// browser draws a natively disabled button by itself; before, it kept
// ButtonText and looked as live as the enabled button beside it. sf-button
// hands aria-disabled written on its host to its native button (the host's
// aria-* pass through), so the rule reaches the Smart element as well as
// hand-written class markup.
//
// Every look has three twins: enabled (#en-*), natively disabled (#dis-*) and
// aria-disabled (#aria-*). With forcedColors 'active':
//   - Chromium (forces frame and ink): the aria twin's text colour, label,
//     glyph, shortcut caps and four border sides equal the disabled twin's, and
//     its ink differs from the enabled twin's;
//   - Firefox (forces the ink; leaves a natively disabled frame as a live
//     one's): the label and glyph equal the disabled twin's and differ from the
//     enabled one; the frame is recorded;
//   - WebKit answers the media query but draws the page's own colours (Safari
//     has no forced-colours mode): recorded only.
// At runtime: aria-disabled taken off the host leaves the native button live
// (ButtonText); written again, GrayText. A keyboard-focused aria twin draws
// a ring: in Chromium the system's focus colour, the same as its enabled
// twin's (the browser forces the outline colour); in Firefox currentColor,
// GrayText. Loading (C36) keeps its look: a loading button with
// aria-disabled equals the same loading button without it (colour, frame,
// label, spinner), and a loading link -- sf-button href says aria-disabled
// while it loads -- does not turn GrayText; in Firefox its label stays
// transparent under the spinner (default, tonal, plain). Disabled and
// loading -- a disabled loading link and class markup
// .disabled.sf-button-state-loading[aria-disabled] -- wear the disabled ink
// of their natively disabled twins, and Firefox keeps their label
// transparent under the spinner. Without forced colours nothing is asserted here beyond a
// clean console: the screenshots (BFC_SHOTS) are compared between builds.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

// The looks: every appearance, two schemes, the danger status, an icon-only
// button and one with shortcut caps.
const LOOKS = [];
for (const appearance of ['default', 'tonal', 'outline', 'ghost', 'plain']) {
  for (const scheme of ['primary', 'on-surface']) LOOKS.push({key: `${appearance}-${scheme}`, attrs: `appearance="${appearance}" scheme="${scheme}" text="Сохранить" icon-start="save"`});
}
LOOKS.push({key: 'default-danger', attrs: 'appearance="default" status="danger" text="Удалить" icon-start="delete"'});
LOOKS.push({key: 'outline-danger', attrs: 'appearance="outline" status="danger" text="Удалить" icon-start="delete"'});
LOOKS.push({key: 'icon-only', attrs: 'appearance="outline" scheme="on-surface" icon="edit" aria-label="Изменить"'});
LOOKS.push({key: 'shortcut', attrs: 'appearance="outline" scheme="primary" text="Найти" shortcut="mod+shift+f"'});
const twins = (look) => [
  `<sf-button id="en-${look.key}" ${look.attrs}></sf-button>`,
  `<sf-button id="dis-${look.key}" ${look.attrs} disabled></sf-button>`,
  `<sf-button id="aria-${look.key}" ${look.attrs} aria-disabled="true"></sf-button>`,
].join('');
// Hand-written class markup: the rule is the class's, not the element's.
const MARKUP = ['en', 'dis', 'aria'].map((twin) => `<button type="button" id="${twin}-markup" class="sf-button sf-button--outline sf-button--primary sf-button--size-1"${twin === 'dis' ? ' disabled' : twin === 'aria' ? ' aria-disabled="true"' : ''}><span class="sf-button-text-container">Разметка</span></button>`).join('');
// Loading (C36: a loading button keeps its look): a loading button, the same
// loading button with aria-disabled, and a loading link (sf-button href says
// aria-disabled itself while it loads), text only so the spinner lies over the
// label, in default, tonal and plain. Every disabled-look rule of the sheet
// skips a loading button that is not also .disabled, the forced one included.
const LOADING = [];
for (const appearance of ['default', 'tonal', 'plain']) {
  const attrs = `appearance="${appearance}" scheme="primary" text="Сохранить"`;
  LOADING.push(`<sf-button id="ld-${appearance}" ${attrs} loading></sf-button>`);
  LOADING.push(`<sf-button id="lda-${appearance}" ${attrs} loading aria-disabled="true"></sf-button>`);
  LOADING.push(`<sf-button id="ldh-${appearance}" ${attrs} href="/docs" loading></sf-button>`);
}
// Disabled and loading (desk round 2): a disabled loading button (native
// disabled), a disabled loading link (sf-button href: .disabled and
// aria-disabled on the <a>), and class markup .disabled.sf-button-state-loading
// with native disabled and with aria-disabled. The loading label stays
// transparent under the spinner whatever the disabled state.
const spinnerMarkup = '<span class="sf-loader-container sf-loader--infinite sf-button-spinner sf-button-spinner--overlay" data-infinite="true" aria-hidden="true"></span>';
for (const appearance of ['default', 'tonal', 'plain']) {
  const attrs = `appearance="${appearance}" scheme="primary" text="Сохранить"`;
  const look = appearance === 'plain' ? 'sf-button--ghost sf-button--plain' : `sf-button--${appearance}`;
  const cls = `sf-button ${look} sf-button--primary sf-button--size-1 loading sf-button-state-loading disabled`;
  LOADING.push(`<sf-button id="ldd-${appearance}" ${attrs} loading disabled></sf-button>`);
  LOADING.push(`<sf-button id="lddh-${appearance}" ${attrs} href="/docs" loading disabled></sf-button>`);
  LOADING.push(`<button type="button" id="ldmn-${appearance}" class="${cls}" disabled aria-busy="true">${spinnerMarkup}<span class="sf-button-text-container">Сохранить</span></button>`);
  LOADING.push(`<button type="button" id="ldm-${appearance}" class="${cls}" aria-disabled="true" aria-busy="true">${spinnerMarkup}<span class="sf-button-text-container">Сохранить</span></button>`);
}
const LOAD_IDS = LOADING.map((tag) => tag.match(/id="([^"]+)"/u)[1]);
const page = (theme) => `<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script></head><body style="margin:24px" class="bg-surface">
  <button id="before" type="button">before</button>
  <div id="grid" style="display:grid;grid-template-columns:repeat(3,max-content);gap:8px;align-items:center;margin-top:8px">
    ${LOOKS.map(twins).join('\n    ')}
    ${MARKUP}
    ${LOADING.join('')}
  </div>
</body></html>`;
const IDS = [...LOOKS.map((look) => look.key), 'markup'];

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

const engines = (process.env.BFC_ENGINES || 'chromium,firefox,webkit').split(',');
const loads = Number(process.env.BFC_LOADS || 3);
const shots = process.env.BFC_SHOTS ? resolve(process.env.BFC_SHOTS) : '';
if (shots) mkdirSync(shots, {recursive: true});
const failures = [];
const rows = [];

// The native control of a twin: the Smart host's button (or link), or the markup button itself.
const read = (pw) => pw.evaluate(([ids, extra]) => {
  const control = (id) => { const el = document.getElementById(id); return el?.matches('.sf-button') ? el : el?.querySelector('.sf-button'); };
  const colour = (el) => (el ? getComputedStyle(el).color : '');
  const result = {};
  for (const id of [...ids.flatMap((key) => ['en', 'dis', 'aria'].map((twin) => `${twin}-${key}`)), ...extra]) {
    const b = control(id);
    if (!b) { result[id] = null; continue; }
    const cs = getComputedStyle(b);
    const caps = b.querySelector('.sf-button-shortcut kbd:not(.sf-kbd--group), .sf-button-shortcut .sf-kbd');
    const spinner = b.querySelector('.sf-button-spinner');
    result[id] = {
      loading: b.classList.contains('sf-button-state-loading'),
      spinner: spinner ? `${getComputedStyle(spinner).color} ${getComputedStyle(spinner).visibility}` : '',
      tag: b.localName, disabled: Boolean(b.disabled), ariaDisabled: b.getAttribute('aria-disabled'),
      color: cs.color, frame: ['Top', 'Right', 'Bottom', 'Left'].map((side) => cs[`border${side}Color`]).join(' '),
      frameWidth: cs.borderTopWidth, bg: cs.backgroundColor,
      label: colour(b.querySelector('.sf-button-text-container')),
      glyph: colour(b.querySelector('.sf-icon')),
      shortcut: colour(b.querySelector('.sf-button-shortcut')),
      caps: caps ? `${getComputedStyle(caps).color} / ${getComputedStyle(caps).borderTopColor}` : '',
    };
  }
  return result;
}, [IDS, LOAD_IDS]);
const themeOf = (pw) => pw.evaluate(() => ({cls: document.documentElement.className, body: getComputedStyle(document.body).backgroundColor}));
const luma = (rgb) => { const [r, g, b] = (rgb.match(/\d+(\.\d+)?/gu) || []).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const ready = (pw) => pw.waitForFunction(([ids, extra]) => [...ids.flatMap((key) => ['en', 'dis', 'aria'].map((twin) => `${twin}-${key}`)), ...extra].every((id) => {
  const el = document.getElementById(id);
  return el?.matches('.sf-button') || el?.querySelector('.sf-button');
}), [IDS, LOAD_IDS]);

for (const name of engines) {
  const browser = await playwright[name].launch(name === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
  try {
    for (const forcedColors of ['none', 'active']) {
      for (const width of [1440, 390]) {
        for (const theme of ['light', 'dark']) {
          for (let load = 1; load <= loads; load += 1) {
            const at = `${name} ${forcedColors === 'active' ? 'forced' : 'normal'} ${width} ${theme} load ${load}`;
            const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, forcedColors});
            const pw = await context.newPage();
            const errors = [];
            pw.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
            pw.on('pageerror', (e) => errors.push(String(e)));
            const fail = (what, got) => failures.push({at, what, got});
            await pw.goto(`http://127.0.0.1:${server.address().port}/page?theme=${theme}`);
            await ready(pw);
            await pw.evaluate(() => document.fonts.ready);
            await pw.waitForTimeout(400);
            const scheme = await themeOf(pw);
            const forced = await pw.evaluate(() => matchMedia('(forced-colors: active)').matches);
            if (!scheme.cls.split(/\s+/u).includes(`theme-${theme}`)) fail(`the view is really ${theme}`, scheme);
            if (forcedColors === 'none' && !(theme === 'dark' ? luma(scheme.body) < 0.3 : luma(scheme.body) > 0.7)) fail(`the body is really ${theme}`, scheme);
            const mode = forcedColors === 'none' ? 'normal' : name === 'chromium' ? 'frame and ink' : name === 'firefox' ? 'ink' : 'record';
            if (forcedColors === 'active' && mode !== 'record' && !forced) fail(`${name} emulates forced colours`, forced);
            const got = await read(pw);
            // sf-button hands the host's aria-disabled to its native button.
            for (const key of IDS) {
              const aria = got[`aria-${key}`];
              const dis = got[`dis-${key}`];
              if (!aria || aria.ariaDisabled !== 'true' || aria.disabled) fail(`#aria-${key}: the native control says aria-disabled and is not natively disabled`, aria);
              if (!dis || !dis.disabled) fail(`#dis-${key}: natively disabled`, dis);
            }
            if (shots && load === 1) {
              writeFileSync(join(shots, `${name}-${forcedColors === 'active' ? 'forced' : 'normal'}-${width}-${theme}.png`), await pw.screenshot({fullPage: true, animations: 'disabled'}));
            }
            const asserted = [];
            if (mode === 'frame and ink' || mode === 'ink') {
              for (const key of IDS) {
                const aria = got[`aria-${key}`];
                const dis = got[`dis-${key}`];
                const en = got[`en-${key}`];
                if (!aria || !dis || !en) continue;
                const fields = mode === 'frame and ink' ? ['color', 'frame', 'label', 'glyph', 'shortcut', 'caps'] : ['label', 'glyph'];
                for (const field of fields) {
                  if (aria[field] !== dis[field]) fail(`forced: #aria-${key} ${field} equals the disabled twin (${mode})`, {aria: aria[field], dis: dis[field]});
                }
                const ink = aria.label || aria.glyph || aria.color;
                const live = en.label || en.glyph || en.color;
                if (ink === live) fail(`forced: #aria-${key} ink differs from the enabled twin (${mode})`, {aria: ink, en: live});
                asserted.push(key);
              }
              // Loading keeps its look (C36): aria-disabled on a loading button
              // changes nothing, and a loading link (which says aria-disabled
              // itself) does not turn GrayText; in Firefox its label stays
              // transparent under the spinner.
              const grey = got['dis-default-primary'].color;
              for (const appearance of ['default', 'tonal', 'plain']) {
                const ld = got[`ld-${appearance}`];
                const lda = got[`lda-${appearance}`];
                const ldh = got[`ldh-${appearance}`];
                if (!ld?.loading || !lda?.loading || !ldh?.loading || ldh.tag !== 'a' || ldh.ariaDisabled !== 'true') { fail(`loading ${appearance}: three loading twins, the link says aria-disabled`, {ld, lda, ldh}); continue; }
                for (const field of ['color', 'frame', 'label', 'spinner']) {
                  if (lda[field] !== ld[field]) fail(`forced: loading ${appearance} with aria-disabled keeps the loading look, ${field} (${mode})`, {lda: lda[field], ld: ld[field]});
                }
                for (const field of ['color', 'label', 'spinner']) {
                  if (ldh[field] === grey) fail(`forced: loading link ${appearance} does not turn GrayText, ${field} (${mode})`, {ldh: ldh[field], grey});
                }
                if (ldh.frame.split(' ').includes(grey)) fail(`forced: loading link ${appearance} frame is not GrayText (${mode})`, {ldh: ldh.frame, grey});
                if (mode === 'ink' && ldh.label !== ld.label) fail(`forced: Firefox keeps the loading link ${appearance} label transparent under the spinner`, {ldh: ldh.label, ld: ld.label});
                // Disabled and loading: the link and the aria-disabled markup
                // wear the disabled ink (colour; Chromium the frame too) of
                // their natively disabled twins, and in Firefox keep the label
                // transparent under a drawn spinner, as those twins do.
                // Chromium shows a loading label anyway (pre-existing), so its
                // label is recorded, not asserted.
                for (const [own, ref] of [[`lddh-${appearance}`, `ldd-${appearance}`], [`ldm-${appearance}`, `ldmn-${appearance}`]]) {
                  const a = got[own];
                  const b = got[ref];
                  if (!a?.loading || !b?.loading || a.ariaDisabled !== 'true' || !b.disabled) { fail(`disabled loading ${own}: loading, aria-disabled, against a natively disabled loading twin`, {a, b}); continue; }
                  if (a.color !== b.color) fail(`forced: disabled loading ${own} colour equals ${ref} (${mode})`, {own: a.color, ref: b.color});
                  if (mode === 'frame and ink' && a.frame !== b.frame) fail(`forced: disabled loading ${own} frame equals ${ref}`, {own: a.frame, ref: b.frame});
                  if (mode === 'ink' && (a.label !== b.label || a.label !== 'rgba(0, 0, 0, 0)')) fail(`forced: Firefox keeps the disabled loading ${own} label transparent under the spinner, as ${ref}`, {own: a.label, ref: b.label});
                  if (!/ visible$/u.test(a.spinner)) fail(`forced: disabled loading ${own} draws its spinner`, a.spinner);
                }
              }
            }
            let toggle = '';
            let ring = '';
            if (forcedColors === 'active') {
              // At runtime: off and on again, through the host.
              const ink = () => pw.evaluate(() => { const b = document.querySelector('#aria-outline-primary .sf-button'); return `${b.getAttribute('aria-disabled')}|${getComputedStyle(b.querySelector('.sf-button-text-container')).color}`; });
              const before = await ink();
              await pw.evaluate(() => document.getElementById('aria-outline-primary').removeAttribute('aria-disabled'));
              await pw.waitForTimeout(150);
              const off = await ink();
              await pw.evaluate(() => document.getElementById('aria-outline-primary').setAttribute('aria-disabled', 'true'));
              await pw.waitForTimeout(150);
              const again = await ink();
              const enInk = got['en-outline-primary'].label;
              const disInk = got['dis-outline-primary'].label;
              toggle = `${before} -> ${off} -> ${again}`;
              if (!off.startsWith('null|') || !again.startsWith('true|')) fail('runtime: aria-disabled follows the host', toggle);
              if (mode !== 'record' && (off.split('|')[1] !== enInk || again.split('|')[1] !== disInk)) fail(`runtime: live ink when taken off, disabled ink when written again (${mode})`, {toggle, enInk, disInk});
              // The ring on a keyboard-focused aria twin and on its enabled
              // twin: Chromium forces the outline colour (the system's focus
              // colour, as on a live button); Firefox draws currentColor, so
              // GrayText. WebKit recorded.
              const ringOf = async (id) => {
                await pw.focus('#before');
                await pw.evaluate((host) => { const b = document.querySelector(`#${host} .sf-button`); b.focus({focusVisible: true}); }, id);
                await pw.keyboard.press('Shift');
                await pw.waitForTimeout(150);
                return pw.evaluate((host) => { const b = document.querySelector(`#${host} .sf-button`); const cs = getComputedStyle(b); return {focused: document.activeElement === b, style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor}; }, id);
              };
              const ariaRing = await ringOf('aria-outline-primary');
              const enRing = await ringOf('en-outline-primary');
              ring = `${ariaRing.style} ${ariaRing.width} ${ariaRing.color} (enabled: ${enRing.color})`;
              if (!ariaRing.focused || ariaRing.style === 'none' || ariaRing.width === '0px') fail('forced: the aria twin takes focus and draws a ring', ariaRing);
              if (mode === 'frame and ink' && ariaRing.color !== enRing.color) fail('forced: Chromium draws the aria twin\'s ring in the system focus colour, as the enabled twin\'s', {ariaRing, enRing});
              if (mode === 'ink' && ariaRing.color !== disInk) fail('forced: Firefox draws the aria twin\'s ring in currentColor, GrayText', {ariaRing, disInk});
            }
            if (errors.length) fail('console clean', errors);
            rows.push({at, forced, mode, theme: `${scheme.cls.match(/theme-\w+/u)?.[0]} ${scheme.body}`, asserted: asserted.length, toggle, ring,
              sample: Object.fromEntries(['en', 'dis', 'aria'].map((twin) => [twin, got[`${twin}-outline-primary`]])),
              ...(load === 1 ? {all: got} : {})});
            await context.close();
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
}
server.close();
for (const row of rows) { const {all, ...rest} = row; console.log(JSON.stringify(rest)); }
if (process.env.BFC_DUMP) writeFileSync(resolve(process.env.BFC_DUMP), JSON.stringify(rows, null, 1));
const forcedAsserted = rows.filter((row) => row.at.includes(' forced ') && row.mode !== 'record').length;
if (failures.length) {
  console.error(JSON.stringify({failures: failures.slice(0, 40), count: failures.length}, null, 1));
  console.log(`button-aria-disabled-forced-colours: RED, ${failures.length} failure(s) over ${rows.length} view(s)`);
  process.exit(1);
}
console.log(`button-aria-disabled-forced-colours: ok, ${rows.length} views (${engines.join('/')} x normal/forced x 1440/390 x light/dark x ${loads} loads), ${forcedAsserted} forced views asserted (Chromium frame and ink, Firefox ink, WebKit recorded), ${LOOKS.length + 1} looks x 3 twins, ${LOAD_IDS.length} loading twins`);
