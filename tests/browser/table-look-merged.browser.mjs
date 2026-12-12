#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--record=file.json]
//
// The table look round (owner 2026-12-12, C467): every look of a table with
// merged cells, measured on the built bytes in Chromium, Firefox and WebKit,
// at 1440, 768 and 390, light and dark, three loads each, the console read.
// The tables are the Composition renderer's markup for content.table 1.4.0
// (merged cells are marked: data-sf-cell first/last/even/bottom, and a tbody
// per band of rows a row span ties together), plus a hand-written table with
// the align attribute Docara writes. What a unit cannot see:
//   - the caption stands outside the frame, not inside the bordered box, and
//     its words start where the cells' words start, in every look;
//   - the head row has a light fill of its own;
//   - stripes colour whole bands: a merged cell and every row it spans share
//     one fill, and the bands alternate;
//   - no gridline doubles at the frame's edge and none goes missing inside:
//     a cell draws its end line unless it touches the table's end edge, and
//     its bottom line is unpainted exactly when it reaches the last row;
//   - only the cells at the start edge take the edge inset (and, in a frame,
//     stand still while the rest scroll);
//   - a column's alignment (the text-end class, the align attribute) wins
//     over the head's and the frame's start alignment.
import {resolve, join} from 'node:path';
import {writeFileSync} from 'node:fs';
import {chromium, firefox, webkit} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const record = process.argv.find((arg) => arg.startsWith('--record='))?.slice('--record='.length);
const SHEETS = ['core/core/css/core.css', 'core/core/css/utility.full.css'];

const caption = '<caption>Тарифы и цены</caption>';
const head = '<thead><tr><th scope="col" data-sf-cell="first">Тариф</th><th scope="col" class="text-end" data-sf-cell="even">Цена, ₽</th><th scope="col" data-sf-cell="last">Поддержка</th></tr></thead>';
const body = (lead) => {
  const name = (text, extra = '') => (lead === 'th' ? `<th scope="row"${extra}>${text}</th>` : `<td${extra}>${text}</td>`);
  return '<tbody data-sf-band="odd"><tr>' + name('Старт', ' data-sf-cell="first"') + '<td class="text-end" data-sf-cell="even">990</td><td data-sf-cell="last">почта</td></tr></tbody>'
    + '<tbody data-sf-band="even"><tr>' + name('Команда', ' rowspan="2" data-sf-cell="first"') + '<td class="text-end" data-sf-cell="even">3 490</td><td rowspan="2" data-sf-cell="last">чат</td></tr><tr><td class="text-end" data-sf-cell="even">4 990</td></tr></tbody>'
    + '<tbody data-sf-band="odd"><tr>' + name('Бизнес', ' data-sf-cell="first bottom"') + '<td colspan="2" class="text-end" data-sf-cell="last even bottom">по запросу</td></tr></tbody>';
};
// The align attribute, as Docara writes it for a ---: column.
const aligned = (html) => html.replaceAll(' class="text-end"', ' align="right"');
const SCENES = {
  frame: `<div class="table-frame"><table class="table">${caption}${head}${body('td')}</table></div>`,
  'frame-header-both': `<div class="table-frame"><table class="table">${caption}${head}${body('th')}</table></div>`,
  stripe: `<div class="overflow-x-auto"><table class="table table-stripe m-0">${caption}${head}${body('td')}</table></div>`,
  plain: `<table class="table">${caption}${aligned(head)}${aligned(body('td'))}</table>`,
};
const page_html = Object.entries(SCENES).map(([name, html]) => `<section data-scene="${name}" style="margin-block-end:24px">${html}</section>`).join('\n');

const BROWSERS = {chromium, firefox, webkit};
const WIDTHS = [1440, 768, 390];
const THEMES = ['theme-light', 'theme-dark'];
const LOADS = 3;

const failures = [];
const runs = [];
const check = (where, name, pass, detail = {}) => { if (!pass) failures.push({where, name, ...detail}); };
// The alpha of a computed colour: rgb() is opaque, rgba() and color() carry it last.
const alpha = (colour) => { if (colour === 'transparent') return 0; const parts = colour.match(/[\d.]+/gu) || []; return /rgba|\//u.test(colour) && parts.length >= 4 ? Number(parts[parts.length - 1]) : 1; };

const measure = () => {
  const px = (value) => Number.parseFloat(value) || 0;
  const textLeft = (node) => {
    const range = document.createRange();
    const text = [...node.childNodes].find((child) => child.nodeType === 3 && child.textContent.trim());
    range.selectNodeContents(text || node);
    return range.getBoundingClientRect().left;
  };
  const resolved = (node, value) => {
    const probe = document.createElement('span');
    probe.style.cssText = `position:absolute;background-color:${value}`;
    node.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  };
  const scenes = {};
  for (const section of document.querySelectorAll('[data-scene]')) {
    const table = section.querySelector('table');
    const wrapper = table.parentElement.matches('section') ? null : table.parentElement;
    const cap = table.caption;
    const rows = [...table.rows];
    const gridTop = rows[0].getBoundingClientRect().top;
    const gridRect = (() => {
      const boxes = rows.map((row) => row.getBoundingClientRect());
      return {left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)), top: gridTop, bottom: Math.max(...boxes.map((box) => box.bottom))};
    })();
    const ts = getComputedStyle(table);
    const ws = wrapper ? getComputedStyle(wrapper) : null;
    const drawer = ws && px(ws.borderTopWidth) > 0 ? 'wrapper' : px(ts.borderTopWidth) > 0 ? 'table' : 'none';
    const capRect = cap.getBoundingClientRect();
    const firstHead = table.tHead.rows[0].cells[0];
    const cells = [...table.querySelectorAll('tbody > tr > *, thead > tr > *')].map((cell) => {
      const box = cell.getBoundingClientRect();
      const cs = getComputedStyle(cell);
      return {
        text: cell.textContent.trim(),
        band: cell.closest('tbody')?.dataset.sfBand ?? 'head',
        head: cell.closest('thead') !== null,
        rowspan: cell.rowSpan,
        startEdge: Math.abs(box.left - gridRect.left) <= 1,
        endEdge: Math.abs(box.right - gridRect.right) <= 1,
        bottomEdge: Math.abs(box.bottom - gridRect.bottom) <= 1,
        endWidth: px(cs.borderRightWidth),
        bottomWidth: px(cs.borderBottomWidth),
        bottomColour: cs.borderBottomColor,
        paddingStart: px(cs.paddingLeft),
        position: cs.position,
        align: cs.textAlign,
        alignAsked: cell.classList.contains('text-end') ? 'end' : cell.getAttribute('align') || null,
        fill: resolved(cell, 'var(--sf-table-accent-bg)'),
        image: cs.backgroundImage,
      };
    });
    scenes[section.dataset.scene] = {
      drawer,
      wrapperBorder: ws ? px(ws.borderTopWidth) : 0,
      tableBorder: px(ts.borderTopWidth),
      captionOutsideWrapper: wrapper ? (capRect.bottom <= wrapper.getBoundingClientRect().top + 0.5 || capRect.top >= wrapper.getBoundingClientRect().bottom - 0.5) : true,
      // The caption (caption-side bottom) lies outside the table's border box, above or below it.
      captionOutsideGrid: capRect.top >= gridRect.bottom + px(ts.borderBottomWidth) - 0.5 || capRect.bottom <= gridRect.top - px(ts.borderTopWidth) + 0.5,
      captionText: textLeft(cap),
      headText: textLeft(firstHead),
      hairline: (() => { const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;inline-size:var(--sf-px)'; document.body.append(probe); const width = probe.getBoundingClientRect().width; probe.remove(); return width; })(),
      cells,
    };
  }
  return {scenes, pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth};
};

for (const [browserName, type] of Object.entries(BROWSERS)) {
  const browser = await type.launch({headless: true});
  try {
    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        for (let load = 1; load <= LOADS; load += 1) {
          const where = `${browserName} ${width} ${theme} load ${load}`;
          const page = await browser.newPage({viewport: {width, height: 900}, colorScheme: theme === 'theme-dark' ? 'dark' : 'light'});
          const consoleErrors = [];
          page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
          page.on('pageerror', (error) => consoleErrors.push(error.message));
          await page.setContent(`<!doctype html><html lang="ru" class="${theme}"><head><meta charset="utf-8"></head><body style="margin:16px">${page_html}</body></html>`);
          for (const sheet of SHEETS) await page.addStyleTag({path: join(out, sheet)});
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
          const seen = await page.evaluate(measure);
          runs.push({where, seen});
          check(where, 'the console is clean', consoleErrors.length === 0, {consoleErrors});
          for (const [scene, data] of Object.entries(seen.scenes)) {
            const at = `${where} ${scene}`;
            const framed = scene.startsWith('frame');
            // The caption stands outside the bordered box: a frame drawn by the
            // wrapper holds the caption inside it (the defect, screenshots 45, 47).
            if (framed) {
              check(at, 'the frame is drawn once, by the table', data.drawer === 'table' && data.wrapperBorder === 0, {drawer: data.drawer, wrapper: data.wrapperBorder, table: data.tableBorder});
              check(at, 'the caption stands outside the frame', data.drawer === 'wrapper' ? data.captionOutsideWrapper : data.captionOutsideGrid, {drawer: data.drawer, outsideWrapper: data.captionOutsideWrapper, outsideGrid: data.captionOutsideGrid});
            }
            check(at, 'the caption\'s words start where the cells\' words start', Math.abs(data.captionText - data.headText) <= 1, {caption: data.captionText, head: data.headText});
            const headCells = data.cells.filter((cell) => cell.head);
            const bodyCells = data.cells.filter((cell) => !cell.head);
            check(at, 'the head row has a light fill of its own', headCells.every((cell) => alpha(cell.fill) > 0), {fills: headCells.map(({text, fill}) => `${text}: ${fill}`)});
            // Stripes colour whole bands, the merged cells with them.
            if (scene === 'stripe') {
              const fillOf = (band) => [...new Set(bodyCells.filter((cell) => cell.band === band).map((cell) => cell.fill))];
              const odd = fillOf('odd');
              const even = fillOf('even');
              check(at, 'every cell of a band, a merged one too, has the band\'s one fill', odd.length === 1 && even.length === 1, {odd, even, cells: bodyCells.map(({text, band, fill}) => `${text} ${band} ${fill}`)});
              check(at, 'the bands alternate: odd striped, even not', odd.length === 1 && even.length === 1 && alpha(odd[0]) > 0 && alpha(even[0]) === 0, {odd, even});
            }
            // Lines: a cell draws its end line unless it touches the end edge
            // (a frame draws that edge; no double, none missing inside).
            if (framed) {
              for (const cell of data.cells) {
                const endOk = cell.endEdge ? cell.endWidth === 0 : Math.abs(cell.endWidth - data.hairline) <= 0.01;
                check(at, `a line after "${cell.text}" exactly when it does not touch the frame's end`, endOk, {cell});
                const transparentBottom = alpha(cell.bottomColour) === 0;
                check(at, `"${cell.text}" leaves its bottom line to the frame exactly when it reaches the last row`, cell.bottomEdge === transparentBottom, {cell});
                check(at, `"${cell.text}" stands still exactly when it is at the start edge`, (cell.position === 'sticky') === cell.startEdge, {cell});
              }
            }
            // The edge inset only at the start edge.
            // In a frame the start cells hold the frame's line inside the inset
            // (one hairline less than the others); without a frame they take the
            // edge inset, wider than an inner cell's padding.
            const starts = data.cells.filter((cell) => cell.startEdge).map((cell) => cell.paddingStart);
            const inner = data.cells.filter((cell) => !cell.startEdge).map((cell) => cell.paddingStart);
            const insetOk = new Set(starts).size === 1 && new Set(inner).size === 1
              && (framed ? Math.abs(starts[0] + data.hairline - inner[0]) <= 0.01 : starts[0] > inner[0]);
            check(at, 'only the cells at the start edge take the edge inset', insetOk, {starts, inner});
            // A column's alignment wins.
            for (const cell of data.cells.filter((entry) => entry.alignAsked)) {
              check(at, `"${cell.text}" keeps its column's alignment (${cell.alignAsked})`, cell.align === cell.alignAsked, {asked: cell.alignAsked, got: cell.align});
            }
          }
          if (width === 390) check(where, 'the page does not scroll sideways', seen.pageScroll <= 0, {pageScroll: seen.pageScroll});
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}

const summary = {probe: 'table-look-merged', output: out, passed: failures.length === 0, loads: runs.length, failures: failures.length, distinct: [...new Set(failures.map(({name}) => name.replace(/"[^"]*"/gu, '"…"')))]};
if (record) writeFileSync(record, `${JSON.stringify({...summary, failures, runs: runs.slice(0, 2)}, null, 2)}\n`);
console.log(JSON.stringify({...summary, firstFailures: failures.slice(0, 12)}, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
