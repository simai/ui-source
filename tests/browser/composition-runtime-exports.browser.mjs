#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// Block standard F5 (core.runtime 1.80.0) on the built bytes: the core runtime
// alone (core.js, no Smart component) puts the nine helpers sf-editor takes
// from it on window.SF.Composition -- isComposed, textFields,
// isBreakpointValue, isResponsive, inlineLength, sliceInline, readInlineDom,
// renderInlineDom, textOffset -- and each answers on a real page: inline
// content drawn into a paragraph reads back the same, a DOM position counts
// its characters, a slice keeps its marks. Three loads, page errors fail.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const NINE = ['isComposed', 'textFields', 'readInlineDom', 'renderInlineDom', 'textOffset', 'isBreakpointValue', 'isResponsive', 'inlineLength', 'sliceInline'];

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script></head><body><p id="text"></p></body></html>`;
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
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${origin}/`);
    await page.waitForFunction(() => Boolean(window.SF?.Composition), null, {timeout: 15000});
    const seen = await page.evaluate((nine) => {
      const C = window.SF.Composition;
      const kinds = Object.fromEntries(nine.map((name) => [name, typeof C[name]]));
      const content = [{type: 'text', value: 'Hello '}, {type: 'text', value: 'world', marks: ['strong']}, {type: 'break'}, {type: 'link', href: 'https://example.com/', children: [{type: 'text', value: 'link'}]}];
      const element = document.getElementById('text');
      element.replaceChildren(C.renderInlineDom(document, content));
      const strong = element.querySelector('strong');
      return {
        kinds,
        inlineEditor: typeof window.SF.InlineEditor,
        html: element.innerHTML,
        roundTrip: JSON.stringify(C.readInlineDom(element)) === JSON.stringify(C.normalizeInline(content)),
        offset: C.textOffset(element, strong.firstChild, 2),
        length: C.inlineLength(content),
        slice: C.sliceInline(content, 4, 8),
        composed: [C.isComposed({type: 'site.x', composed: {root: {id: 'r', type: 'layout.section'}}}), C.isComposed({type: 'content.paragraph'})],
        textFields: C.textFields(C.BUILTIN_TYPE_MANIFESTS.find((manifest) => manifest.type === 'content.paragraph')),
        breakpoint: [C.isBreakpointValue({xs: 1, md: 2}), C.isBreakpointValue({wide: 1})],
        responsive: [C.isResponsive({type: 'string', 'x-simai-utility': {class: 'gap-{value}', responsive: true}}), C.isResponsive({type: 'string'})],
      };
    }, NINE);
    const fail = (said) => failures.push({load, said});
    for (const name of NINE) if (seen.kinds[name] !== 'function') fail(`SF.Composition.${name} is ${seen.kinds[name]}`);
    if (!seen.roundTrip) fail(`renderInlineDom then readInlineDom does not give the content back: ${seen.html}`);
    if (seen.offset !== 8) fail(`textOffset inside <strong> at 2 is ${seen.offset}, not 8`);
    if (seen.length !== 16) fail(`inlineLength is ${seen.length}, not 16`);
    if (JSON.stringify(seen.slice) !== JSON.stringify([{type: 'text', value: 'o '}, {type: 'text', value: 'wo', marks: ['strong']}])) fail(`sliceInline(4, 8) is ${JSON.stringify(seen.slice)}`);
    if (JSON.stringify(seen.composed) !== '[true,false]') fail(`isComposed ${JSON.stringify(seen.composed)}`);
    if (!seen.textFields.includes('content')) fail(`textFields(content.paragraph) ${JSON.stringify(seen.textFields)}`);
    if (JSON.stringify(seen.breakpoint) !== '[true,false]') fail(`isBreakpointValue ${JSON.stringify(seen.breakpoint)}`);
    if (JSON.stringify(seen.responsive) !== '[true,false]') fail(`isResponsive ${JSON.stringify(seen.responsive)}`);
    for (const error of errors) fail(`page error: ${error}`);
    console.log(`load ${load}: nine ${NINE.filter((name) => seen.kinds[name] === 'function').length}/9 functions, SF.InlineEditor ${seen.inlineEditor} (no Smart component loaded), html ${seen.html}, offset ${seen.offset}, length ${seen.length}, page errors ${errors.length}`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (failures.length) {
  console.log(JSON.stringify(failures, null, 2));
  console.log(`composition-runtime-exports: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log('composition-runtime-exports: 3 loads, the nine helpers on SF.Composition answer, 0 failures');
