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
//
// F5 (core.runtime 1.84.0): the paragraph and the heading are marked as their
// text; a real click in a paragraph gives a caret, and Enter's split there
// (enter: split) makes two valid blocks whose texts join back to the stored
// one, the new block starting with its fields by kind; every shipped editor
// manifest marks 3-5 quick fields (or all below 3) and validates clean
// against the registered types; the six text blocks convert into each other
// both ways (26 entries) with losses stated; a broken quick or conversion
// declaration is refused by name; every quick field, set on a block holding
// its required data and the rest of its gear, changes the published drawing
// (a choice of one aside).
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
        {id: 'hd', type: 'content.heading', data: {level: 2, content: text('Prices')}},
        {id: 'pp', type: 'content.paragraph', data: {content: [{type: 'text', value: 'Bold', marks: ['strong']}, {type: 'text', value: ' words here'}]}},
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
      // F5: the heading's and the paragraph's text lead to their values.
      result.headingText = canvas.querySelector('[data-sf-composition-id="hd"][data-sf-composition-field="content"]')?.textContent;
      result.paragraphHtml = canvas.querySelector('[data-sf-composition-id="pp"][data-sf-composition-field="content"]')?.innerHTML;
      // F5: quick fields and conversions of every shipped editor manifest.
      const types = C.createRegistry().types;
      const manifests = C.BUILTIN_EDITOR_MANIFESTS;
      result.manifests = manifests.length;
      result.manifestProblems = manifests.flatMap((manifest) => {
        const checked = C.validateEditorManifest(manifest, types.get(manifest.type), {types});
        return [...checked.diagnostics, ...checked.warnings].map(({code}) => `${manifest.type}:${code}`);
      }).filter((entry) => entry !== 'form.form:editor_executable_or_secret_field_forbidden');
      result.quickOff = manifests.filter((manifest) => {
        const quick = manifest.fields.filter((field) => field.quick === true).length;
        // A value per column (each, core.runtime 1.88.0) is edited with the table, not in the gear.
        const gear = manifest.fields.filter((field) => !C.inPlaceKind(field) && field.visibility !== 'hidden' && field.each === undefined).length;
        return quick > C.QUICK_MAX || quick < Math.min(C.QUICK_MIN, gear);
      }).map(({type}) => type);
      result.quickCount = manifests.reduce((sum, manifest) => sum + manifest.fields.filter((field) => field.quick === true).length, 0);
      const six = ['content.paragraph', 'content.heading', 'content.quote', 'content.list', 'content.alert', 'content.code'];
      const pairs = manifests.filter(({type}) => six.includes(type)).flatMap((manifest) => (manifest.converts_to || []).map((entry) => `${manifest.type}>${entry.type}`));
      result.pairs = pairs.length;
      result.oneWay = pairs.filter((pair) => !pairs.includes(pair.split('>').reverse().join('>')));
      result.askFirst = manifests.flatMap((manifest) => (manifest.converts_to || []).filter((entry) => entry.content_lost).map((entry) => `${manifest.type}>${entry.type}`)).length;
      const editorOf = (type) => JSON.parse(JSON.stringify(manifests.find((entry) => entry.type === type)));
      const codesOf = (manifest) => [...new Set(C.validateEditorManifest(manifest, types.get(manifest.type), {types}).diagnostics.map(({code}) => code))].sort().join('+');
      const tooMany = editorOf('element.button');
      for (const field of tooMany.fields) field.quick = true;
      const silent = editorOf('content.paragraph');
      silent.converts_to.find((entry) => entry.type === 'content.code').content_lost = false;
      const nowhere = editorOf('content.paragraph');
      nowhere.converts_to[0].type = 'content.nowhere';
      const unstated = editorOf('content.heading');
      unstated.converts_to[0].losses = [];
      result.refusedDeclarations = [codesOf(tooMany), codesOf(silent), codesOf(nowhere), codesOf(unstated)];
      // F5: every quick field changes the published drawing. Each kind is
      // placed with its required data (a tab in tabs, a region in regions) and
      // the rest of its gear filled; the field is then set to a value other than
      // its default, and the published HTML must differ and stay valid. The
      // math and diagram blocks draw through a host renderer: the stand-ins
      // draw what a host gets (the label, the title).
      const quickRegistry = C.extendRegistry([], {
        'content.math': ({node}) => `<div class="math"><svg data-source="${esc(node.data.source)}"${node.props?.label ? ` aria-label="${esc(node.props.label)}"` : ''}></svg></div>`,
        'content.diagram': ({node}) => `<figure class="diagram"><svg data-source="${esc(node.data.source)}"></svg>${node.props?.title ? `<figcaption>${esc(node.props.title)}</figcaption>` : ''}</figure>`,
      });
      const branch = (schema) => {
        if (!schema) return {};
        const any = schema.oneOf || schema.anyOf;
        return Array.isArray(any) ? any.find((entry) => entry.type !== 'object') || any[0] : schema;
      };
      const sample = (field, schema, avoid) => {
        const s = branch(schema);
        const options = field.choices || s.enum;
        if (options) return options.map((entry) => (typeof entry === 'object' ? entry.id ?? entry.value : entry)).find((entry) => entry !== avoid && entry !== field.default && entry !== s.default) ?? null;
        const kind = Array.isArray(s.type) ? s.type.find((entry) => entry !== 'null') : s.type;
        if (kind === 'boolean') return field.default !== true;
        if (kind === 'integer' || kind === 'number') {
          const low = s.minimum ?? 1;
          for (let value = low; value <= (s.maximum ?? low + 3); value += 1) if (value !== field.default && value !== s.default && value !== avoid) return value;
          return null;
        }
        const pick = (...values) => values.find((value) => JSON.stringify(value) !== JSON.stringify(avoid) && value !== s.default);
        if (kind === 'array') return pick(text('Sample words'), text('Other words'));
        if (/href|url|action$|src/u.test(field.key)) return pick('https://example.com/sample', 'https://example.com/other');
        if (s.pattern && s.pattern.startsWith('^[a-z0-9]')) return pick('star', 'heart');
        if (s.pattern) return null;
        return pick('Sample words', 'Other words');
      };
      const minimal = (typeName, id) => {
        const type = types.get(typeName);
        const node = typeName === 'layout.region' ? {id, type: typeName, props: {name: 'aside', landmark: 'complementary'}} : {id, type: typeName};
        for (const [plane, schema] of [['data', type.data_schema], ['props', type.props_schema]]) {
          for (const key of schema?.required || []) {
            if (node[plane]?.[key] !== undefined) continue;
            const value = key === 'rows' ? [[text('Cell')]] : sample({key}, schema.properties[key]);
            if (value !== null) node[plane] = {...node[plane], [key]: value};
          }
        }
        for (const [name, slot] of Object.entries(type.slots || {})) {
          if (slot.min) node.slots = {...node.slots, [name]: [minimal(slot.types ? slot.types[0] : 'content.paragraph', `${id}-${name}`)]};
        }
        return node;
      };
      const placed = (node) => doc({id: 'root', type: 'layout.page', slots: {default: [
        node.type === 'content.tab' ? {id: 'tabs', type: 'content.tabs', slots: {tabs: [node]}}
          : node.type === 'content.step' ? {id: 'steps', type: 'content.steps', slots: {steps: [node]}}
          : node.type === 'layout.region' ? {id: 'regions', type: 'layout.regions', slots: {regions: [node]}} : node,
      ]}}, 'ui-layout');
      const drawPublished = async (node) => {
        const document = placed(node);
        return {valid: C.validate(document, quickRegistry).valid, html: (await C.render(document, {registry: quickRegistry})).html};
      };
      const schemaOf = (type, field) => (field.plane === 'props' ? type.props_schema : field.plane === 'data' ? type.data_schema : null)?.properties?.[field.target];
      const put = (node, field, value) => { node[field.plane] = {...node[field.plane], [field.target]: value}; };
      result.quickDrawing = [];
      for (const manifest of manifests) {
        const quick = manifest.fields.filter((field) => field.quick === true);
        const type = types.get(manifest.type);
        for (const field of quick) {
          const before = minimal(manifest.type, 'q');
          for (const other of quick) if (other !== field) {
            const value = sample(other, schemaOf(type, other));
            if (value !== null) put(before, other, value);
          }
          const value = sample(field, schemaOf(type, field), before[field.plane]?.[field.target]);
          const row = {field: `${manifest.type} ${field.plane}.${field.target}`, value, single: value === null};
          if (value !== null) {
            const after = JSON.parse(JSON.stringify(before));
            put(after, field, value);
            const [a, b] = [await drawPublished(before), await drawPublished(after)];
            Object.assign(row, {valid: a.valid && b.valid, changed: a.html !== b.html});
          }
          result.quickDrawing.push(row);
        }
      }
      result.paragraphEnter = manifests.find((entry) => entry.type === 'content.paragraph').fields.find((field) => field.key === 'content')?.constraints?.enter;
      result.headingEnter = manifests.find((entry) => entry.type === 'content.heading').fields.find((field) => field.key === 'content')?.constraints?.enter;
      return result;
    });
    // F5 Enter split: a real click in the paragraph's text gives the caret;
    // the split there makes two valid blocks that join back to the stored text.
    // The point of the caret between "wo" and "rds": the middle of the letter "r" leans left or right, so a point just left of it.
    const point = await page.evaluate(() => {
      const text = document.querySelector('[data-sf-composition-id="pp"]').lastChild;
      const range = document.createRange();
      range.setStart(text, 3);
      range.setEnd(text, 4);
      const rect = range.getBoundingClientRect();
      return {x: rect.left + 1, y: rect.top + rect.height / 2};
    });
    await page.mouse.click(point.x, point.y);
    const split = await page.evaluate(async () => {
      const C = window.SF.Composition;
      const element = document.querySelector('[data-sf-composition-id="pp"][data-sf-composition-field="content"]');
      const selection = window.getSelection();
      if (!selection.rangeCount || !element.contains(selection.anchorNode)) return {caret: false};
      const offset = C.textOffset(element, selection.anchorNode, selection.anchorOffset);
      const content = [{type: 'text', value: 'Bold', marks: ['strong']}, {type: 'text', value: ' words here'}];
      const manifest = C.BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.paragraph');
      const field = manifest.fields.find((entry) => entry.key === 'content');
      // The new block starts with its fields by kind, the split one holding the text after the caret.
      const fresh = {id: 'pp2', type: 'content.paragraph', data: Object.fromEntries(manifest.fields.filter((entry) => C.inPlaceKind(entry)).map((entry) => [entry.target, C.emptyFieldValue(entry)]))};
      const empty = JSON.stringify(fresh.data);
      fresh.data[field.target] = C.sliceInline(content, offset, C.inlineLength(content));
      const before = {id: 'pp', type: 'content.paragraph', data: {content: C.sliceInline(content, 0, offset)}};
      const two = {schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content', root: {id: 'root', type: 'content.document', slots: {default: [before, fresh]}}};
      const drawn = await C.render(two, {options: {editing: true}});
      const host = document.createElement('div');
      host.innerHTML = drawn.html;
      return {
        caret: true,
        offset,
        enter: field.constraints.enter,
        empty,
        valid: C.validate(two).valid,
        check: C.checkMarks(drawn.html, two).valid,
        texts: [...host.querySelectorAll('[data-sf-composition-field="content"]')].map((node) => node.textContent),
      };
    });
    const fail = (said) => failures.push({load, said});
    if (!seen.validGood) fail('the good Documents do not validate');
    if (seen.renderDiagnostics.length) fail(`render diagnostics ${seen.renderDiagnostics}`);
    if (seen.publishedMarks !== 0) fail(`the published drawing carries ${seen.publishedMarks} marks`);
    const expected = ['c1:field=content', 'c2:field=content', 'cd:field=code', 'cols:slot=columns', 'hd:field=content', 'li1:field=content', 'li1:slot=default', 'li2:field=content', 'li2:slot=default', 'ls:slot=items', 'mt:field=source', 'pa:field=content', 'pp:field=content', 's1:field=heading', 's1:field=items.0.title', 's1:field=items.1.title', 's1:item=items.0', 's1:item=items.1', 'tab1:slot=default', 'tabs:field=label', 'tabs:slot=tabs', 'tb:field=caption', 'tb:table=rows'];
    if (JSON.stringify(seen.marks) !== JSON.stringify(expected)) fail(`marks ${JSON.stringify(seen.marks)}`);
    if (JSON.stringify(seen.cells) !== JSON.stringify(['Price', 'Pro', '10 & more', 'Team'])) fail(`cells ${JSON.stringify(seen.cells)}`);
    if (seen.code !== 'if (a < b) {\n  return "x";\n}') fail(`code ${JSON.stringify(seen.code)}`);
    if (seen.math !== 'source') fail(`math mark ${seen.math}`);
    if (seen.itemTitle !== 'Pay') fail(`item title ${seen.itemTitle}`);
    if (seen.tabPlace !== 'default') fail(`tab place ${seen.tabPlace}`);
    for (const [name, check] of [['page', seen.checkPage], ['layout', seen.checkLayout]]) if (!check.valid || check.warnings.length) fail(`checkMarks ${name} ${JSON.stringify(check)}`);
    for (const entry of seen.bad) if (entry.valid || !entry.codes.includes(entry.expected) || entry.html !== '') fail(`bad ${entry.expected}: ${JSON.stringify(entry)}`);
    // F5.
    if (seen.headingText !== 'Prices') fail(`heading text ${seen.headingText}`);
    if (seen.paragraphHtml !== '<strong>Bold</strong> words here') fail(`paragraph ${seen.paragraphHtml}`);
    if (seen.paragraphEnter !== 'split' || seen.headingEnter !== 'split') fail(`enter ${seen.paragraphEnter} ${seen.headingEnter}`);
    if (seen.manifestProblems.length) fail(`manifests ${JSON.stringify(seen.manifestProblems)}`);
    if (seen.quickOff.length) fail(`quick off ${seen.quickOff}`);
    if (seen.pairs !== 26 || seen.oneWay.length) fail(`conversions ${seen.pairs} one way ${seen.oneWay}`);
    // The only quick field that cannot change is a choice of one (the diagram's engine).
    for (const row of seen.quickDrawing) if (row.single ? row.field !== 'content.diagram props.engine' : !(row.valid && row.changed)) fail(`quick field draws nothing: ${JSON.stringify(row)}`);
    const refusals = ['field_quick_in_place+field_quick_too_many', 'conversion_content_lost_missing', 'conversion_target_unknown', 'conversion_loss_unlisted'];
    if (JSON.stringify(seen.refusedDeclarations) !== JSON.stringify(refusals)) fail(`declarations ${JSON.stringify(seen.refusedDeclarations)}`);
    if (!split.caret) fail('no caret after the click in the paragraph');
    else {
      if (split.offset !== 7) fail(`split offset ${split.offset}, the click was before "rds"`);
      if (!split.valid || !split.check || split.empty !== '{"content":[]}') fail(`split ${JSON.stringify(split)}`);
      if (split.texts.length !== 2 || split.texts.join('') !== 'Bold words here') fail(`split texts ${JSON.stringify(split.texts)}`);
    }
    for (const error of errors) fail(`page error: ${error}`);
    console.log(`load ${load}: marks ${seen.marks.length}/${expected.length}, cells ${seen.cells.join(' | ')}, checkMarks page ${seen.checkPage.valid} layout ${seen.checkLayout.valid}, published marks ${seen.publishedMarks}, refused ${seen.bad.filter((entry) => !entry.valid && entry.codes.includes(entry.expected) && entry.html === '').length}/${seen.bad.length} (${seen.bad.map((entry) => entry.codes.join('+')).join(', ')}), quick ${seen.quickCount} on ${seen.manifests} manifests (off ${seen.quickOff.length}, changing the published drawing ${seen.quickDrawing.filter((row) => row.valid && row.changed).length}/${seen.quickDrawing.filter((row) => !row.single).length}, single choice ${seen.quickDrawing.filter((row) => row.single).map((row) => row.field).join(',')}), conversions ${seen.pairs} both ways (ask first ${seen.askFirst}), refused declarations ${seen.refusedDeclarations.join(', ')}, click split at ${split.offset}: ${JSON.stringify(split.texts)} valid ${split.valid} marks ${split.check}, page errors ${errors.length}, console errors ${consoleErrors.length}`);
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
console.log('composition-block-standard: 3 loads, every mark found and leading to its value, checkMarks clean, bad Documents refused by name and drawn as nothing; F5 quick fields (each changing the published drawing), conversions both ways and a clicked Enter split hold; 0 page errors');
