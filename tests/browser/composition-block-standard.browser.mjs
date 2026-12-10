#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// Block standard F1-F4 (core.runtime 1.81.0) on the built bytes: the core
// runtime alone (core.js, no Smart component) draws the converted blocks
// (content.table, content.code, content.math with a host renderer,
// content.list and its items, content.tabs, layout.columns and a product
// block with a list) for editing into a real page; every mark is found in the
// DOM and leads to its value (a cell by row and column, the code's text, an
// item's title); checkMarks reads the drawing clean; a published drawing has
// no mark; good Documents validate, bad ones are refused with their named
// reason and draw nothing, with no page error. Three loads.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script></head><body><main id="canvas"></main><div id="published"></div></body></html>`;
const types = {'.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2'};
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(PAGE);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const origin = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const browser = await chromium.launch({channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars']}).catch(() => chromium.launch());
try {
  for (let load = 1; load <= 3; load += 1) {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    const errors = [];
    const consoleErrors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    await page.goto(`${origin}/`);
    await page.waitForFunction(() => Boolean(window.SF?.Composition?.checkMarks), null, {timeout: 15000});
    const seen = await page.evaluate(async () => {
      const C = window.SF.Composition;
      const text = (value) => [{type: 'text', value}];
      const esc = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
      const schemaFields = (schema) => ({schema, schema_version: 1});
      const doc = (root, profile = 'structured-content') => ({...schemaFields('simai.composition.document'), id: 'd', profile, root});
      const stepsType = {
        ...schemaFields('simai.composition.type-manifest'), type: 'acme.steps', version: '1.0.0', category: 'content', mode: 'leaf', profiles: ['structured-content'],
        data_schema: {type: 'object', additionalProperties: false, required: ['items'], properties: {heading: {type: 'string', maxLength: 200}, items: {type: 'array', minItems: 1, maxItems: 20, items: {type: 'object', additionalProperties: false, properties: {id: {type: 'string'}, title: {type: 'string'}}}}}},
        props_schema: {type: 'object', additionalProperties: false, properties: {}}, presentation: {views: ['default'], presets: [], modifiers: []},
        slots: {}, renderer: {kind: 'registered', name: 'acme.steps'}, assets: [], capabilities: ['html'],
      };
      const stepsEditor = {...schemaFields('simai.composition.editor-manifest'), type: 'acme.steps', type_version: '1.0.0', fields: [
        {key: 'heading', plane: 'data', target: 'heading', property: {type: 'text', version: 1}, constraints: {inline: 'plain'}, group: 'basic', visibility: 'visible', label_key: 'acme.steps.heading', owner: 'acme/blocks'},
        {key: 'items', plane: 'data', target: 'items', property: {type: 'list', version: 1}, constraints: {min: 1, max: 3}, group: 'basic', visibility: 'visible', label_key: 'acme.steps.items', owner: 'acme/blocks',
          item: {fields: [{key: 'title', property: {type: 'text', version: 1}, constraints: {inline: 'plain', required: true}}]}},
      ]};
      const registry = C.extendRegistry([stepsType], {
        'acme.steps': ({node, marks}) => `<section data-sf-composition-id="${esc(node.id)}"><h3${marks.field('heading')}>${esc(node.data.heading ?? '')}</h3><ol>${node.data.items.map((item, index) => `<li${marks.item(`items.${index}`)}><b${marks.field(`items.${index}.title`)}>${esc(item.title)}</b></li>`).join('')}</ol></section>`,
        'content.math': ({node}) => `<div class="math" data-sf-composition-id="${esc(node.id)}"><svg width="40" height="16" aria-label="${esc(node.data.source)}"></svg></div>`,
      });
      const options = {editorManifests: [stepsEditor]};
      const rows = [[text('Plan'), text('Price')], [[{type: 'text', value: 'Pro', marks: ['strong']}], text('10 & more')], [text('Team'), text('20')]];
      const page = doc({id: 'root', type: 'content.document', slots: {default: [
        {id: 'tb', type: 'content.table', data: {caption: text('Plans'), rows}, props: {header: 'row'}},
        {id: 'cd', type: 'content.code', data: {code: 'if (a < b) {\n  return "x";\n}'}, props: {lang: 'js'}},
        {id: 'mt', type: 'content.math', data: {source: 'E = mc^2'}},
        {id: 'ls', type: 'content.list', slots: {items: [{id: 'li1', type: 'content.list-item', data: {content: text('One')}}, {id: 'li2', type: 'content.list-item', data: {content: text('Two')}}]}},
        {id: 'tabs', type: 'content.tabs', slots: {tabs: [{id: 'tab1', type: 'content.tab', data: {label: 'A'}, slots: {default: [{id: 'pa', type: 'content.paragraph', data: {content: text('a')}}]}}]}},
        {id: 's1', type: 'acme.steps', data: {heading: 'Start', items: [{id: 'a', title: 'Confirm'}, {title: 'Pay'}]}},
      ]}});
      const layout = doc({id: 'pg', type: 'layout.page', slots: {default: [{id: 'cols', type: 'layout.columns', props: {columns: 2}, slots: {columns: [{id: 'c1', type: 'content.paragraph', data: {content: text('left')}}, {id: 'c2', type: 'content.paragraph', data: {content: text('right')}}]}}]}}, 'ui-layout');

      const result = {};
      result.validGood = C.validate(page, registry, options).valid && C.validate(layout).valid;
      const editing = await C.render(page, {registry, options: {editing: true, ...options}});
      const canvas = document.getElementById('canvas');
      canvas.innerHTML = editing.html;
      const editingLayout = await C.render(layout, {options: {editing: true}});
      canvas.insertAdjacentHTML('beforeend', editingLayout.html);
      const published = await C.render(page, {registry});
      document.getElementById('published').innerHTML = published.html;
      result.renderDiagnostics = [...editing.diagnostics, ...editingLayout.diagnostics, ...published.diagnostics].map(({code}) => code);
      result.publishedMarks = document.querySelectorAll('#published [data-sf-composition-field], #published [data-sf-composition-item], #published [data-sf-composition-table], #published [data-sf-composition-slot]').length;
      result.marks = [...canvas.querySelectorAll('[data-sf-composition-field], [data-sf-composition-item], [data-sf-composition-table], [data-sf-composition-slot]')].map((element) => {
        const owner = element.closest('[data-sf-composition-id]').getAttribute('data-sf-composition-id');
        // One element may carry two marks (an item and its place): each is listed.
        return [...element.attributes].filter(({name}) => /^data-sf-composition-(field|item|table|slot)$/u.test(name)).map(({name, value}) => `${owner}:${name.slice(20)}=${value}`);
      }).flat().sort();
      // Each mark leads to its value in the DOM.
      const table = canvas.querySelector('[data-sf-composition-id="tb"] [data-sf-composition-table="rows"]');
      const cell = (row, column) => table.querySelectorAll('tr')[row].querySelectorAll('th, td')[column].textContent;
      result.cells = [cell(0, 1), cell(1, 0), cell(1, 1), cell(2, 0)];
      result.code = canvas.querySelector('[data-sf-composition-id="cd"] [data-sf-composition-field="code"]').textContent;
      result.math = canvas.querySelector('[data-sf-composition-id="mt"]').getAttribute('data-sf-composition-field');
      result.itemTitle = canvas.querySelector('[data-sf-composition-item="items.1"] [data-sf-composition-field="items.1.title"]').textContent;
      result.tabPlace = canvas.querySelector('[data-sf-composition-id="tab1"]').getAttribute('data-sf-composition-slot');
      result.checkPage = C.checkMarks(editing.html, page, registry, options);
      result.checkLayout = C.checkMarks(editingLayout.html, layout);
      // Bad Documents: refused with their reason, nothing drawn, no throw.
      const bad = [
        ['field_list_count', doc({id: 's', type: 'acme.steps', data: {items: [{title: 'a'}, {title: 'b'}, {title: 'c'}, {title: 'd'}]}})],
        ['field_required', doc({id: 's', type: 'acme.steps', data: {items: [{title: ''}]}})],
        ['field_list_item_id_duplicate', doc({id: 's', type: 'acme.steps', data: {items: [{id: 'x', title: 'a'}, {id: 'x', title: 'b'}]}})],
        ['field_text_line_break', doc({id: 's', type: 'acme.steps', data: {heading: 'a\nb', items: [{title: 'a'}]}})],
        ['schema_min_items', doc({id: 'r', type: 'content.document', slots: {default: [{id: 't', type: 'content.table', data: {rows: []}}]}})],
        ['schema_type', doc({id: 'r', type: 'content.document', slots: {default: [{id: 'm', type: 'content.math', data: {source: 42}}]}})],
      ];
      result.bad = [];
      for (const [code, document] of bad) {
        const checked = C.validate(document, registry, options);
        const drawn = await C.render(document, {registry, options: {editing: true, ...options}});
        result.bad.push({expected: code, valid: checked.valid, codes: checked.diagnostics.map((entry) => entry.code), html: drawn.html});
      }
      return result;
    });
    const fail = (said) => failures.push({load, said});
    if (!seen.validGood) fail('the good Documents do not validate');
    if (seen.renderDiagnostics.length) fail(`render diagnostics ${seen.renderDiagnostics}`);
    if (seen.publishedMarks !== 0) fail(`the published drawing carries ${seen.publishedMarks} marks`);
    const expected = ['cd:field=code', 'cols:slot=columns', 'li1:field=content', 'li1:slot=default', 'li2:field=content', 'li2:slot=default', 'ls:slot=items', 'mt:field=source', 's1:field=heading', 's1:field=items.0.title', 's1:field=items.1.title', 's1:item=items.0', 's1:item=items.1', 'tab1:slot=default', 'tabs:slot=tabs', 'tb:field=caption', 'tb:table=rows'];
    if (JSON.stringify(seen.marks) !== JSON.stringify(expected)) fail(`marks ${JSON.stringify(seen.marks)}`);
    if (JSON.stringify(seen.cells) !== JSON.stringify(['Price', 'Pro', '10 & more', 'Team'])) fail(`cells ${JSON.stringify(seen.cells)}`);
    if (seen.code !== 'if (a < b) {\n  return "x";\n}') fail(`code ${JSON.stringify(seen.code)}`);
    if (seen.math !== 'source') fail(`math mark ${seen.math}`);
    if (seen.itemTitle !== 'Pay') fail(`item title ${seen.itemTitle}`);
    if (seen.tabPlace !== 'default') fail(`tab place ${seen.tabPlace}`);
    for (const [name, check] of [['page', seen.checkPage], ['layout', seen.checkLayout]]) if (!check.valid || check.warnings.length) fail(`checkMarks ${name} ${JSON.stringify(check)}`);
    for (const entry of seen.bad) if (entry.valid || !entry.codes.includes(entry.expected) || entry.html !== '') fail(`bad ${entry.expected}: ${JSON.stringify(entry)}`);
    for (const error of errors) fail(`page error: ${error}`);
    console.log(`load ${load}: marks ${seen.marks.length}/${expected.length}, cells ${seen.cells.join(' | ')}, checkMarks page ${seen.checkPage.valid} layout ${seen.checkLayout.valid}, published marks ${seen.publishedMarks}, refused ${seen.bad.filter((entry) => !entry.valid && entry.codes.includes(entry.expected) && entry.html === '').length}/${seen.bad.length} (${seen.bad.map((entry) => entry.codes.join('+')).join(', ')}), page errors ${errors.length}, console errors ${consoleErrors.length}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.log(JSON.stringify(failures, null, 2));
  console.log(`composition-block-standard: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log('composition-block-standard: 3 loads, every mark found and leading to its value, checkMarks clean, bad Documents refused by name and drawn as nothing, 0 page errors');
