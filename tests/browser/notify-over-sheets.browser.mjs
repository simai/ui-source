#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--browsers chromium,webkit,firefox] [--loads 3] [--record file.json] [--shots folder]
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright, as other probes allow.)
//
// SF.notify beside an open sheet or side panel (owner decision q-edc17386ff,
// variant A): the message stands on the sheet's top edge, or a gap above its
// row of buttons where there is no room above it, and «Сохранить» always takes
// the press. Pressed with the mouse at the button's middle, at 1440 and 390,
// light, dark and right-to-left:
// - a short sheet, a sheet of the whole height, a side panel, a window (a
//   sheet on a phone), a menu (a sheet on a phone), a short and a full sheet
//   without buttons; the message before the sheet and after it;
// - on its way in a message never passes over the buttons (every frame);
// - the sheet closed under a standing message: its own corner again, and the
//   panel keeps none of the room it was given;
// - the sheet grows, almost to the whole window, and shrinks back;
// - two messages, closed and open under the pointer;
// - what the message covers scrolls clear of it;
// - a phone's keyboard. A browser on a computer has none: visualViewport is
//   replaced by one a keyboard shorter. A real phone is not proven by this.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : fallback; };
const engines = option('--browsers', 'chromium').split(',');
const loads = Number(option('--loads', '3'));
const record = option('--record', '');
const shots = option('--shots', '');
if (shots) mkdirSync(shots, {recursive: true});
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

const fields = (count) => Array.from({length: count}, (_, at) => `<sf-input label="Поле ${at + 1}"></sf-input>`).join('');
const lines = (count) => Array.from({length: count}, (_, at) => `<p class="page-line">Строка ${at + 1}</p>`).join('');
const foot = '<div slot="footer"><sf-button data-save text="Сохранить"></sf-button><sf-button data-cancel text="Отмена" appearance="ghost" scheme="on-surface"></sf-button></div>';
const body = (look) => `<!doctype html><html lang="ru" dir="${look === 'rtl' ? 'rtl' : 'ltr'}" class="theme-${look === 'dark' ? 'dark' : 'light'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={theme:false,preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/lang/ru.js"></script><script src="/distr/core/js/core.js"></script>
<style>.page-fields{display:flex;flex-direction:column;gap:16px}.page-line{margin:0;padding-block:8px}</style></head>
<body style="margin:0;padding:16px;background:var(--sf-surface-page)">
<sf-button id="from" text="Открыть"></sf-button>
<sf-drawer id="short" placement="bottom" heading="Доставка"><div class="page-fields" id="grows">${fields(2)}</div>${foot}</sf-drawer>
<sf-drawer id="long" placement="bottom" snap="full" heading="Заказ"><div class="page-fields">${fields(14)}</div>${foot}</sf-drawer>
<sf-drawer id="side" placement="inline-end" heading="Доставка"><div class="page-fields">${fields(14)}</div>${foot}</sf-drawer>
<sf-modal id="window" modal-id="window" heading="Отправить заказ?" size="question"><p slot="content">Курьер заберёт посылку до 18:00.</p>
<sf-button slot="footer" data-save text="Отправить"></sf-button><sf-button slot="footer" data-cancel text="Отмена" appearance="ghost" scheme="on-surface"></sf-button></sf-modal>
<sf-menu-context id="menu" popup submenu="drill" width="form" aria-label="Действия"></sf-menu-context>
<sf-drawer id="plain" placement="bottom" heading="Состав"><div>${lines(4)}</div></sf-drawer>
<sf-drawer id="plainlong" placement="bottom" snap="full" heading="История"><div>${lines(60)}</div></sf-drawer>
<script>window.presses=0;document.addEventListener('click',(event)=>{if(event.composedPath().some((node)=>node.matches?.('[data-save]')))presses+=1;});
document.addEventListener('sf-menu-context-select',(event)=>{if(event.detail.id==='archive')presses+=1;});</script></body></html>`;

let theme = 'light';
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(body(theme));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(path === '/favicon.ico' ? 204 : 404); return response.end(); }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => { server.once('listening', settle); });

const failures = [];
let checks = 0;
let view = '';
const check = (label, got, want = true) => { checks += 1; if (JSON.stringify(got) !== JSON.stringify(want)) failures.push({view, label, got, want}); };
const near = (label, got, want) => { checks += 1; if (!(Math.abs(got - want) <= 1.5)) failures.push({view, label, got, want}); };

// Where a message stands in each scene, on a phone and on a computer.
const SCENES = {
  short: {phone: 'over', wide: 'over', save: true},
  long: {phone: 'row', wide: 'row', save: true, scrolls: true},
  side: {phone: 'row', wide: 'row', save: true, scrolls: true},
  window: {phone: 'over', wide: 'home', save: true},
  menu: {phone: 'over', wide: 'home', save: true},
  plain: {phone: 'over', wide: 'over'},
  plainlong: {phone: 'home', wide: 'home', scrolls: true},
};

// In the page: the messages, the panel, its buttons, the button to press.
const helpers = () => {
  const shown = (node) => Boolean(node) && node.getBoundingClientRect().height > 0 && getComputedStyle(node).visibility !== 'hidden';
  const box = (node) => { if (!node) return null; const {left, right, top, bottom} = node.getBoundingClientRect(); return {left, right, top, bottom}; };
  window.probe = {
    save: () => {
      const hosts = [...document.querySelectorAll('[data-save]')].flatMap((node) => (node.localName === 'button' ? [node] : [...node.querySelectorAll('button')]));
      const rows = [...document.querySelectorAll('.sf-context-menu--open [role^="menuitem"]')].filter((node) => node.textContent.includes('В архив'));
      return [...hosts, ...rows].filter(shown).at(-1) ?? null;
    },
    panel: () => [...document.querySelectorAll('.sf-drawer.is-open [data-sf-drawer-panel], [data-sf-modal-surface], .sf-context-menu--open')].filter(shown).at(-1) ?? null,
    foot: () => [...document.querySelectorAll('.sf-drawer.is-open [data-sf-drawer-foot], .sf-modal-footer')].filter(shown).at(-1) ?? null,
    toasts: () => [...document.querySelectorAll('.sf-notifications .sf-toast:not(.closing)')].filter(shown),
    read: () => {
      const area = document.querySelector('.sf-notifications');
      const save = probe.save();
      const at = box(save);
      const hit = at && document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
      const toasts = probe.toasts().map(box);
      return {area: box(area), panel: box(probe.panel()), foot: box(probe.foot()), save: at, free: at ? Boolean(hit && (save.contains(hit) || hit.contains(save) && !hit.closest('.sf-notifications'))) : null,
        toasts, gap: parseFloat(getComputedStyle(area).columnGap) || 0, home: innerHeight - parseFloat(getComputedStyle(area).insetInlineEnd), height: innerHeight,
        room: [...document.querySelectorAll('[data-sf-drawer-foot], .sf-modal-footer, [data-sf-drawer-body], .sf-context-menu-content')].filter((node) => node.style.marginBlockStart || node.style.paddingBlockEnd).length};
    },
    // Whether a message was over the button in any frame while it came in.
    watch: (ms) => new Promise((done) => {
      const until = performance.now() + ms;
      let covered = 0;
      let frames = 0;
      const step = () => {
        const at = box(probe.save());
        if (at && probe.toasts().length) {
          frames += 1;
          const hit = document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2);
          if (hit?.closest('.sf-notifications')) covered += 1;
        }
        if (performance.now() < until) requestAnimationFrame(step); else done({covered, seen: frames > 0});
      };
      step();
    }),
  };
};

for (const engine of engines) {
  const browser = await playwright[engine].launch({headless: true, ...(engine === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {})});
  try {
    for (const [width, height] of [[1440, 900], [390, 844]]) for (const look of ['light', 'dark', 'rtl']) for (let load = 1; load <= loads; load += 1) {
      const where = `${engine} ${width} ${look} #${load}`;
      theme = look;
      const context = await browser.newContext({viewport: {width, height}});
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      const said = [];
      page.on('console', (message) => { if (['warning', 'error'].includes(message.type()) && !message.text().startsWith('SFLoader icon subset font fallback')) said.push(message.text()); });
      page.on('pageerror', (error) => said.push(error.message));
      await page.addInitScript(() => {
        // The keyboard stands in: the seen part of the window gets shorter.
        const real = window.visualViewport;
        const stand = new EventTarget();
        let keyboard = 0;
        for (const name of ['width', 'height', 'offsetTop', 'offsetLeft', 'pageTop', 'pageLeft', 'scale']) Object.defineProperty(stand, name, {get: () => real[name] - (name === 'height' ? keyboard : 0)});
        real.addEventListener('resize', () => stand.dispatchEvent(new Event('resize')));
        Object.defineProperty(window, 'visualViewport', {value: stand, configurable: true});
        window.keyboardUp = (size) => { keyboard = size; stand.dispatchEvent(new Event('resize')); };
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/`, {waitUntil: 'load'});
      await page.waitForFunction(() => window.SF?.notify && ['sf-drawer', 'sf-modal', 'sf-menu-context', 'sf-button', 'sf-input'].every((tag) => customElements.get(tag)) && document.querySelector('#from button'));
      await page.evaluate(helpers);
      await page.evaluate(() => {
        document.getElementById('menu').entries = [{id: 'rename', text: 'Переименовать', icon: 'edit'}, {id: 'copy', text: 'Создать копию', icon: 'content_copy'}, {id: 'archive', text: 'В архив', icon: 'archive'}];
      });
      view = where;
      check('the view is drawn in its theme', await page.evaluate(() => document.documentElement.classList.contains('theme-dark')), look === 'dark');

      const rest = () => page.waitForTimeout(450);
      const open = (id) => page.evaluate((name) => { const node = document.getElementById(name); if (name === 'menu') node.openFor(document.getElementById('from')); else node.open(); }, id);
      const close = (id) => page.evaluate((name) => { document.getElementById(name).close(); }, id);
      let told = 0;
      const say = () => { told += 1; return page.evaluate((at) => { SF.notify({status: 'warning', title: `Заказ изменил другой человек ${at}`, text: 'Проверьте адрес перед сохранением.'}); }, told); };
      const hush = async () => {
        await page.evaluate(() => { for (const toast of probe.toasts()) SF.Toast.dismiss(toast); });
        await page.waitForFunction(() => !document.querySelector('.sf-notifications:popover-open'));
      };
      const heard = () => page.waitForFunction(() => probe.toasts().length > 0 && getComputedStyle(document.querySelector('.sf-notifications')).visibility === 'visible');
      const read = () => page.evaluate(() => probe.read());
      const press = async (label) => {
        const before = await page.evaluate(() => window.presses);
        const {save} = await read();
        if (!save) { check(`${label}: there is a button to press`, false); return; }
        await page.mouse.click((save.left + save.right) / 2, (save.top + save.bottom) / 2);
        await page.waitForTimeout(80);
        check(`${label}: the press lands`, await page.evaluate(() => window.presses), before + 1);
      };
      const stands = (label, now, place) => {
        const bottom = Math.max(...now.toasts.map((one) => one.bottom));
        const top = Math.min(...now.toasts.map((one) => one.top));
        if (place === 'over') near(`${label}: on the sheet's edge`, bottom, now.panel.top - now.gap);
        if (place === 'row') near(`${label}: a gap above the buttons`, bottom, now.foot.top - now.gap);
        if (place === 'home') near(`${label}: in its own corner`, bottom, now.home);
        check(`${label}: whole in the window`, top >= 0);
        if (now.save) check(`${label}: the button is free`, now.free);
      };

      for (const [id, scene] of Object.entries(SCENES)) {
        const place = width === 390 ? scene.phone : scene.wide;
        view = `${where} ${id}`;
        // The sheet, then the message.
        await open(id);
        await rest();
        await say();
        const way = await page.evaluate(() => probe.watch(900));
        if (scene.save && place !== 'home') check('on its way in the message is never over the button', way, {covered: 0, seen: true});
        await heard();
        await rest();
        stands('the sheet first', await read(), place);
        if (shots && load === 1) await page.screenshot({path: join(shots, `${engine}-${width}-${look}-${id}.png`)});
        if (scene.scrolls) {
          const clear = await page.evaluate(() => {
            const body = probe.panel().querySelector('[data-sf-drawer-body]');
            for (let node = body; node && !node.matches('.sf-drawer'); node = node.parentElement) node.scrollTop = node.scrollHeight;
            const last = [...body.querySelectorAll('sf-input input, .page-line')].at(-1).getBoundingClientRect();
            return last.bottom <= Math.min(...probe.toasts().map((toast) => toast.getBoundingClientRect().top)) + 0.5;
          });
          check('the last of the content scrolls clear of the message', clear);
        }
        if (scene.save && id !== 'menu') await press('the sheet first');
        // The sheet closes under a standing message.
        await close(id);
        await page.waitForTimeout(700);
        const after = await read();
        stands('the sheet closed', {...after, save: null}, 'home');
        check('the panel keeps none of the room', after.room, 0);
        // The message, then the sheet.
        await open(id);
        await page.waitForTimeout(700);
        stands('the message first', await read(), place);
        if (scene.save) await press('the message first');
        await close(id);
        await hush();
        await rest();
      }

      view = `${where} height`;
      const grow = (count) => page.evaluate((total) => {
        const holder = document.getElementById('grows') ?? probe.panel().querySelector('.page-fields');
        while (holder.children.length > total) holder.lastElementChild.remove();
        while (holder.children.length < total) { const one = document.createElement('sf-input'); one.setAttribute('label', 'Ещё'); holder.append(one); }
      }, count);
      await open('short');
      await rest();
      await say();
      await heard();
      await rest();
      for (const [count, place, label] of [[4, 'over', 'grown'], [16, 'row', 'grown to the whole window'], [2, 'over', 'back to its first height']]) {
        await grow(count);
        await page.waitForTimeout(700);
        stands(label, await read(), place);
        await press(label);
      }

      view = `${where} two`;
      await say();
      await page.waitForTimeout(900);
      const two = await read();
      check('two messages', two.toasts.length, 2);
      stands('two messages', two, 'over');
      await press('two messages');
      if (width === 1440) {
        const front = two.toasts.reduce((low, one) => (one.bottom > low.bottom ? one : low));
        await page.mouse.move((front.left + front.right) / 2, (front.top + front.bottom) / 2);
        await page.waitForTimeout(700);
        const opened = await read();
        check('open under the pointer: the button is free', opened.free);
        check('open under the pointer: whole in the window', Math.min(...opened.toasts.map((one) => one.top)) >= 0);
        await page.waitForTimeout(400);
        check('open under the pointer: it does not walk', (await read()).toasts, opened.toasts);
        await press('from an open stack');
      }
      await hush();
      await close('short');
      await rest();

      if (width === 390) {
        view = `${where} keyboard`;
        for (const id of ['short', 'long']) {
          await open(id);
          await rest();
          await say();
          await heard();
          await page.evaluate(() => window.keyboardUp(336));
          await page.waitForTimeout(700);
          const typing = await read();
          check(`${id}: not behind the keyboard`, Math.max(...typing.toasts.map((one) => one.bottom)) <= typing.height - 336);
          check(`${id}: whole in the seen part`, Math.min(...typing.toasts.map((one) => one.top)) >= 0);
          await page.evaluate(() => window.keyboardUp(0));
          await page.waitForTimeout(700);
          stands(`${id}: the keyboard is gone`, await read(), SCENES[id].phone);
          await press(`${id}: the keyboard is gone`);
          await hush();
          await close(id);
          await rest();
        }
      }
      view = where;
      check('the console is clean', said, []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
server.close();
if (record) writeFileSync(record, `${JSON.stringify({checks, failures}, null, 1)}\n`);
console.log(`notify-over-sheets: ${checks} checks, ${failures.length} failed`);
for (const failure of failures.slice(0, 40)) console.log(JSON.stringify(failure));
if (failures.length) process.exit(1);
console.log('NOTIFY_OVER_SHEETS_OK');
