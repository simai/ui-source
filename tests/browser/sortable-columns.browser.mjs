#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// SF.Sortable.attach in the column mode: a table's heading cells move with the
// cells under them. While a heading is dragged, the column is dimmed in every
// row and an outline the width of the column and the height of the table
// stands where it will go; the drop reports the place among its group, and the
// click a drop ends with does not reach the heading -- a click without a drag
// does (owner, 2026-10-13). In a right-to-left page the same head row runs from
// the right: dragged past C the column goes after it, dragged back before it,
// with the outline and with the line; a horizontal sf-sortable answers alike.
import {resolve, join} from 'node:path';
import {existsSync, readFileSync} from 'node:fs';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const styles = ['core/core/css/core.css', 'smart/smart/sortable/css/sortable.css'];
const modules = ['core/core/js/core.js', 'smart/smart/sortable/js/sortable.js'];
const absent = [...styles, ...modules].filter((path) => !existsSync(join(out, path)));
if (absent.length) throw new Error(`${absent.length} build asset(s) not found under ${out}: ${absent.join(', ')}`);

const failures = [];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  const origin = 'http://probe.test';
  await page.route(`${origin}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({status: 200, contentType: 'text/html', body: '<!doctype html><html lang="ru"><body></body></html>'});
    const path = join(out, url.pathname);
    if (!existsSync(path)) return route.fulfill({status: 404, body: ''});
    return route.fulfill({status: 200, contentType: path.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', body: readFileSync(path)});
  });
  await page.goto(`${origin}/`);
  await page.setContent('<!doctype html><html lang="ru"><body style="margin:40px">'
    + '<table id="t" style="border-collapse:collapse"><thead><tr>'
    + ['A', 'B', 'C', 'D'].map((key) => `<th data-sf-sortable-item="${key}" style="width:100px;height:30px;border:1px solid #888"><button type="button">${key}</button></th>`).join('')
    + '</tr></thead><tbody>'
    + [1, 2, 3].map((row) => `<tr>${['A', 'B', 'C', 'D'].map((key) => `<td style="height:30px;border:1px solid #ccc">${key}${row}</td>`).join('')}</tr>`).join('')
    + '</tbody></table></body></html>');
  for (const path of styles) await page.addStyleTag({url: `${origin}/${path}`}).catch(() => {});
  for (const path of modules) await page.addScriptTag({url: `${origin}/${path}`, type: 'module'});
  page.on('pageerror', (error) => console.error('pageerror', error.message));
  await page.waitForFunction(() => customElements.get('sf-sortable'), null, {timeout: 8000});
  await page.evaluate(() => {
    window.intents = [];
    window.clicks = 0;
    const table = document.getElementById('t');
    const row = table.tHead.rows[0];
    for (const button of row.querySelectorAll('button')) button.addEventListener('click', () => { window.clicks += 1; });
    window.SF.Sortable.attach(row, {
      items: 'th[data-sf-sortable-item]',
      extent: table,
      label: 'Колонки',
      cellsOf: (th) => [...table.rows].map((tr) => tr.cells[th.cellIndex]),
      onIntent: (detail) => window.intents.push(detail),
    });
  });
  const a = await page.locator('th[data-sf-sortable-item="A"] button').boundingBox();
  const c = await page.locator('th[data-sf-sortable-item="C"]').boundingBox();
  await page.mouse.click(a.x + 5, a.y + 5);
  await page.mouse.move(a.x + 5, a.y + 5);
  await page.mouse.down();
  await page.mouse.move(a.x + 30, a.y + 5, {steps: 4});
  await page.mouse.move(c.x + c.width * 0.75, a.y + 5, {steps: 10});
  const during = await page.evaluate(() => {
    const outline = document.querySelector('.sf-sortable-column-outline')?.getBoundingClientRect();
    const table = document.getElementById('t').getBoundingClientRect();
    const c = document.querySelector('th[data-sf-sortable-item="C"]').getBoundingClientRect();
    return {outline: outline ? {left: Math.round(outline.left), height: Math.round(outline.height), right: Math.round(outline.right)} : null,
      table: Math.round(table.height), cRight: Math.round(c.right),
      dimmed: document.querySelectorAll('[data-sf-sortable-column-source]').length, ghost: Boolean(document.querySelector('.sf-sortable-ghost'))};
  });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const after = await page.evaluate(() => ({intents: window.intents, clicks: window.clicks,
    left: Boolean(document.querySelector('.sf-sortable-column-outline')), dimmed: document.querySelectorAll('[data-sf-sortable-column-source]').length}));
  await page.mouse.click(a.x + 5, a.y + 5);
  const clicksLater = await page.evaluate(() => window.clicks);
  console.log(JSON.stringify({during, after, clicksLater}, null, 1));
  if (!during.outline || during.outline.height !== during.table || Math.abs(during.outline.right - during.cRight) > 1 || during.dimmed !== 4 || !during.ghost) {
    failures.push('while dragging, the column is dimmed in every row and an outline the height of the table ends where C ends');
  }
  if (after.intents.length !== 1 || after.intents[0].item !== 'A' || after.intents[0].index !== 2 || after.left || after.dimmed) {
    failures.push('the drop asks for the place after C and leaves nothing behind');
  }
  if (after.clicks !== 1 || clicksLater !== 2) failures.push('the click a drop ends with is swallowed; a plain click is not');

  // Right to left: A stands at the right end of the head row, D at its left.
  await page.evaluate(() => {
    document.documentElement.dir = 'rtl';
    window.intents.length = 0;
    const table = document.getElementById('t');
    const line = table.cloneNode(true);
    line.id = 'line';
    table.after(line);
    window.SF.Sortable.attach(line.tHead.rows[0], {items: 'th[data-sf-sortable-item]', extent: line, label: 'Колонки', preview: 'line', onIntent: (detail) => window.intents.push(detail)});
    const list = document.createElement('sf-sortable');
    list.id = 'across';
    list.setAttribute('group', 'across');
    list.setAttribute('orientation', 'horizontal');
    list.setAttribute('label', 'Ряд');
    list.style.cssText = 'display:flex;inline-size:400px;margin-block-start:20px';
    list.innerHTML = ['A', 'B', 'C', 'D'].map((key) => `<div data-sf-sortable-item="${key}" style="inline-size:100px;block-size:30px;box-sizing:border-box;flex:none">${key}</div>`).join('');
    line.after(list);
    list.addEventListener('sf-sortable-move', ({detail}) => window.intents.push({item: detail.item, index: detail.index}));
  });
  await page.waitForTimeout(100);
  // Takes the item and lets it go a quarter from the far side of another one:
  // its left quarter on the way to the end of the row, its right one on the way back.
  const dragRtl = async (root, item, over, toEnd) => {
    const from = await page.locator(`${root} [data-sf-sortable-item="${item}"]`).boundingBox();
    const to = await page.locator(`${root} [data-sf-sortable-item="${over}"]`).boundingBox();
    const y = from.y + from.height / 2;
    await page.evaluate(() => { window.intents.length = 0; });
    await page.mouse.move(from.x + from.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + (toEnd ? -10 : 10), y, {steps: 3});
    await page.mouse.move(to.x + to.width * (toEnd ? 0.25 : 0.75), y, {steps: 10});
    const drawn = await page.evaluate(() => {
      const box = document.querySelector('.sf-sortable-column-outline, .sf-sortable-indicator:not([hidden])')?.getBoundingClientRect();
      return box ? {left: Math.round(box.left), right: Math.round(box.right)} : null;
    });
    await page.mouse.up();
    await page.waitForTimeout(50);
    return {drawn, over: {left: Math.round(to.x), right: Math.round(to.x + to.width)}, intents: await page.evaluate(() => window.intents.map(({item: moved, index}) => [moved, index]))};
  };
  for (const root of ['#t', '#line', '#across']) {
    const forth = await dragRtl(root, 'A', 'C', true);
    const back = await dragRtl(root, 'C', 'A', false);
    console.log(JSON.stringify({rtl: root, forth, back}));
    if (JSON.stringify([forth.intents, back.intents]) !== '[[["A",2]],[["C",0]]]') failures.push(`${root}, right to left: A dragged past C goes after it, C dragged past A before it`);
    if (root === '#t' && (Math.abs(forth.drawn?.left - forth.over.left) > 1 || Math.abs(back.drawn?.right - back.over.right) > 1)) failures.push('right to left the outline ends where C ends, on its left, and starts where A starts, on its right');
    if (root === '#line' && (Math.abs(forth.drawn?.left + 1 - forth.over.left) > 1 || Math.abs(back.drawn?.right - 1 - back.over.right) > 1)) failures.push('right to left the line stands on the left of C, and on the right of A');
  }
} finally {
  await browser.close();
}
if (failures.length) { console.error(JSON.stringify({failures}, null, 1)); process.exit(1); }
console.log('SORTABLE_COLUMNS_OK');
