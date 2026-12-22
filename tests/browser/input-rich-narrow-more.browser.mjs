#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright; PROBE_BROWSER=firefox|webkit another engine.)
//
// sf-input-rich in a narrow field (Larena: a record card's side panel, a field
// of 192 px): the toolbar stays inside the field's frame, «Ещё» with it.
// C141 (4): the tools stand by importance, what does not fit is in «Ещё»
// everywhere; C155 (3), (4): whole groups leave from the end; the text levels
// never leave, and too wide beside «Ещё» alone their word is shortened (C54).
// - fields of 600 to 160 px at every size, normal and compact density, left to
//   right and right to left, resized live: every shown tool is whole inside the
//   frame, the levels are shown, «Ещё» is shown exactly when something left,
//   the tools that left are the groups from the end, no tool is lost;
// - at 192 px, pressed for real: «Ещё» lists bold, italic and link; bold is
//   applied to the selection; the link editor opens beside «Ещё», inside the
//   window, with the focus in the address, adds the link, and Escape gives the
//   text the focus back; Mod+K opens the same editor;
// - with the link editor open the field is widened and narrowed: the editor
//   stays open and beside the button that opens it, and the row inside.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

if (!process.argv[2]) throw new Error('Build output root is required');
const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engineName = process.env.PROBE_BROWSER || 'chromium';
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const SIZES = ['1/3', '1/2', '1', '2', '3'];
const ORDER = ['levels', 'bold', 'italic', 'link', 'bulleted-list', 'numbered-list', 'quote', 'undo', 'redo'];
const ROWS = [1, 4, 7, 9].map((count) => ORDER.slice(0, count).join());
const document$ = ({dir, density, theme, sizes}) => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8"><title>narrow rich text</title>
<link rel="icon" href="data:,"><link rel="stylesheet" href="/distr/core/css/core.css">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<script src="/distr/core/lang/ru.js"></script><script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px"${density ? ` data-sf-density="${density}"` : ''}>${sizes.map((size) => `<div class="page-box" style="width:320px;margin-block-end:12px"><sf-input-rich size="${size}" rows="2" aria-label="Текст" value="&lt;p&gt;слово&lt;/p&gt;"></sf-input-rich></div>`).join('')}</body></html>`;
let current = '';
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(current);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));

const failures = [];
let checks = 0;
const browser = await playwright[engineName].launch({headless: true,
  ...(engineName === 'chromium' ? {channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']} : {})});

const open = async (settings, viewport) => {
  current = document$({dir: 'ltr', density: '', theme: 'light', sizes: ['1'], ...settings});
  const page = await browser.newPage({viewport});
  page.on('pageerror', (error) => failures.push(`page error ${error.message}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const count = settings.sizes?.length ?? 1;
  await page.waitForFunction((count) => document.querySelectorAll('.sf-rich-text-toolbar[data-sf-row-laid]').length === count, count, {timeout: 60000});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  return page;
};
// The fields at a width, once their rows are laid out.
const at = (page, width) => page.evaluate(async (width) => {
  for (const box of document.querySelectorAll('.page-box')) box.style.width = `${width}px`;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0))));
  return [...document.querySelectorAll('sf-input-rich')].map((host) => {
    const frame = host.querySelector('.sf-rich-text-frame').getBoundingClientRect();
    const shown = [...host.querySelectorAll('.sf-rich-text-toolbar button.sf-rich-text-tool')].filter((node) => node.getClientRects().length);
    const boxes = shown.map((node) => node.getBoundingClientRect());
    return {size: host.getAttribute('size'), frame: [frame.left, frame.right], tools: shown.map((node) => node.dataset.sfTool),
      over: Math.max(...boxes.map((box) => Math.max(frame.left - box.left, box.right - frame.right))),
      narrow: Math.min(...boxes.map((box) => box.width - box.height)),
      lap: Math.max(-1, ...boxes.slice(1).map((box, n) => Math.min(box.right, boxes[n].right) - Math.max(box.left, boxes[n].left)))};
  });
}, width);

for (const width of [1440, 390]) for (const dir of ['ltr', 'rtl']) for (const density of ['', 'compact']) {
  const name = `${width} ${dir} ${density || 'normal'}`;
  const page = await open({dir, density, sizes: SIZES, theme: width === 390 ? 'dark' : 'light'}, {width, height: 1000});
  const wrong = [];
  const widths = [];
  for (let room = width === 390 ? 356 : 600; room >= 160; room -= 20) widths.push(room);
  for (const room of [...widths, 192, 600 > width ? 356 : 600]) for (const row of await at(page, room)) {
    checks += 1;
    const kept = row.tools.filter((tool) => tool !== 'more');
    const reasons = [
      row.over > 0.5 && `${Math.round(row.over)} px past the frame`,
      row.lap > 0.5 && `tools overlap by ${row.lap}`,
      row.narrow < -0.5 && 'a tool narrower than its square',
      !ROWS.includes(kept.join()) && `kept ${kept}`,
      row.tools.includes('more') !== (kept.length < ORDER.length) && `«Ещё» shown ${row.tools.includes('more')} with ${kept.length} kept`,
    ].filter(Boolean);
    if (reasons.length) wrong.push(`size ${row.size} at ${room}: ${reasons.join(', ')}`);
  }
  if (wrong.length) failures.push(`${name}: ${wrong.length} rows wrong; ${wrong.slice(0, 4).join('; ')}`);
  await page.close();
}

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
for (const [viewport, dir, theme] of [[1440, 'ltr', 'light'], [768, 'rtl', 'dark'], [390, 'ltr', 'light']]) {
  const name = `${viewport} ${dir} pressed`;
  const check = (what, ok, got) => {
    checks += 1;
    if (!ok) failures.push(`${name}: ${what} -- ${JSON.stringify(got)}`);
  };
  const page = await open({dir, theme}, {width: viewport, height: 900});
  const value = () => page.evaluate(() => document.querySelector('sf-input-rich').value);
  const more = page.locator('sf-input-rich button[data-sf-tool="more"]');
  const items = () => page.evaluate(() => [...document.querySelectorAll('sf-menu-context [role^="menuitem"]')].filter((node) => node.getClientRects().length).map((node) => node.textContent.replace(/\s+/gu, ' ').trim()));
  const choose = async (word) => {
    await more.click({timeout: 5000});
    await page.waitForFunction(() => [...document.querySelectorAll('sf-menu-context [role^="menuitem"]')].some((node) => node.getClientRects().length), null, {timeout: 10000});
    const listed = await items();
    await page.locator('sf-menu-context [role^="menuitem"]', {hasText: word}).first().click({timeout: 5000});
    await page.waitForTimeout(400);
    return listed;
  };
  const editor = () => page.evaluate(() => {
    const host = document.querySelector('sf-input-rich');
    const surface = host.querySelector('.sf-rich-text-link > [slot="content"]');
    const box = surface.getBoundingClientRect();
    const from = host.querySelector('button[data-sf-tool="link"]').getClientRects().length ? 'link' : 'more';
    const button = host.querySelector(`button[data-sf-tool="${from}"]`).getBoundingClientRect();
    return {open: host.querySelector('.sf-rich-text-link').hasAttribute('open') && surface.getClientRects().length > 0, from,
      inside: box.left >= -0.5 && box.right <= innerWidth + 0.5 && box.top >= -0.5 && box.bottom <= innerHeight + 0.5,
      beside: surface.hasAttribute('data-sf-sheet') || (box.top >= button.bottom - 1 && box.top - button.bottom <= 16 && box.left <= button.right && box.right >= button.left),
      focus: surface.contains(document.activeElement) && document.activeElement.localName === 'input'};
  });
  try {
    await at(page, 192);
    const text = page.locator('sf-input-rich [contenteditable="true"]');
    const select = async () => {
      await text.click();
      await page.keyboard.press(`${mod}+a`);
    };
    await select();
    const listed = await choose('Полужирный');
    check('«Ещё» lists the group that left first', listed.slice(0, 3).join().match(/Полужирный.*Курсив.*Ссылка/u) !== null && listed.length === 8, listed);
    check('bold from «Ещё» is applied', (await value()) === '<p><strong>слово</strong></p>', await value());
    await select();
    await choose('Ссылка');
    const first = await editor();
    check('the link editor opens beside «Ещё», in the window, on the address', first.open && first.from === 'more' && first.inside && first.beside && first.focus, first);
    const row = (await at(page, 192))[0];
    check('the row stands still while the editor is open', row.over <= 0.5 && row.tools.join() === 'levels,more', row);
    if (viewport !== 390) {
      await at(page, 600);
      const wide = await editor();
      check('the field widened: the editor is beside the link button', wide.open && wide.from === 'link' && wide.beside, wide);
      await at(page, 192);
      const again = await editor();
      check('the field narrowed: the editor is beside «Ещё» again', again.open && again.from === 'more' && again.beside && again.focus, again);
    }
    await page.keyboard.type('https://example.com');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    check('the link is added', /<a href="https:\/\/example\.com\/?">/u.test(await value()), await value());
    await select();
    await page.keyboard.press(`${mod}+k`);
    await page.waitForTimeout(400);
    const keyed = await editor();
    check('Mod+K opens the same editor', keyed.open && keyed.from === 'more' && keyed.beside && keyed.focus, keyed);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    check('Escape closes it and the text has the focus', await page.evaluate(() => !document.querySelector('.sf-rich-text-link').hasAttribute('open') && document.activeElement?.getAttribute('role') === 'textbox'), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 90)));
  } catch (error) {
    failures.push(`${name}: ${error.message.split('\n')[0]}`);
  }
  await page.close();
}
await browser.close();
server.close();
console.log(JSON.stringify({engine: engineName, checks, failed: failures.length}));
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
