#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/build-output [--loads 3] [--record file.json]
// Real typing into a highlighted code block that can be edited (component.highlight
// 1.11.4). sf-editor 1.10.0 lost the caret on every key: the highlighter saw the
// block's text change and wrote its markup anew while it had focus, so the caret
// went to the block's start and the next keys landed in the wrong place. The
// probe clicks into the block, types with the keyboard, moves the caret with the
// arrow keys and types again, and checks after every step that the text is the
// typed text in the typed order and the caret stands right after the last key.
// When focus (or, in an editing host, the caret) leaves the block it must be
// coloured again, once, with the typed text. Three cases: a contenteditable
// code block, a code block in a contenteditable host (an editor canvas), and an
// editable block that starts empty. A read-only block on the same page is
// highlighted as before. The build output is a sf-build output (core/core,
// component/component, ...) or a ui checkout (distr/core, distr/component, ...).
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const LOADS = Number(option('--loads', '3'));
const RECORD = option('--record', '');
const built = existsSync(join(out, 'core', 'core'));
const part = (name, sub) => (built ? join(out, sub, name) : join(out, 'distr', name));
const parts = {core: part('core', 'core'), rule: part('rule', 'core'), component: part('component', 'component'), smart: part('smart', 'smart'), utility: part('utility', 'utility')};
const head = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script></head><body class="p-4">`;
const readOnly = `<pre><code id="ro" data-lang="js" class="language-js">const fixed = 1;</code></pre><button id="away" type="button">away</button>`;
const cases = {
  editable: {
    html: `<pre><code id="c" data-lang="js" class="language-js" contenteditable="true">const a = 1;</code></pre>${readOnly}`,
    start: 'const a = 1;',
    leave: 'button',
    token: 'hljs-comment:// ok',
  },
  host: {
    html: `<div id="host" contenteditable="true"><p id="p">Text before.</p><pre><code id="c" data-lang="js" class="language-js">let x = 2;</code></pre></div>${readOnly}`,
    start: 'let x = 2;',
    leave: 'paragraph',
    token: 'hljs-comment:// ok',
  },
  empty: {
    html: `<pre><code id="c" data-lang="js" class="language-js" contenteditable="true"></code></pre>${readOnly}`,
    start: '',
    leave: 'button',
    token: 'hljs-keyword:if',
  },
};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  const name = path.slice(1);
  if (cases[name]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(`${head}${cases[name].html}</body></html>`);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}${extname(file) === '.js' || extname(file) === '.css' ? '; charset=utf-8' : ''}`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));

// The block's text, the caret's offset in it (null when the caret is not in
// the block), whether it is coloured, and what has focus.
const state = (tab) => tab.evaluate(() => {
  const code = document.getElementById('c');
  if (!code) return {text: null, caret: null, collapsed: false, spans: 0, highlighted: false, active: null, readOnlySpans: 0};
  const selection = document.getSelection();
  let caret = null;
  if (selection.rangeCount && code.contains(selection.focusNode)) {
    const range = document.createRange();
    range.setStart(code, 0);
    range.setEnd(selection.focusNode, selection.focusOffset);
    caret = range.toString().length;
  }
  return {
    text: code.textContent,
    caret,
    collapsed: selection.isCollapsed,
    spans: code.querySelectorAll('span[class^="hljs-"]').length,
    tokens: [...code.querySelectorAll('span[class^="hljs-"]')].map((span) => `${span.className}:${span.textContent}`),
    highlighted: code.dataset.highlighted === 'yes',
    active: document.activeElement?.id || document.activeElement?.tagName || null,
    readOnlySpans: document.getElementById('ro').querySelectorAll('span[class^="hljs-"]').length,
  };
});
const settle = (tab) => tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 60))));

const browser = await chromium.launch({ignoreDefaultArgs: ['--hide-scrollbars']});
const failures = [];
const record = [];
try {
  for (const width of [1440, 768, 390]) {
    for (const [name, spec] of Object.entries(cases)) {
      for (let load = 1; load <= LOADS; load++) {
        const view = `${name}@${width}#${load}`;
        const tab = await browser.newPage({viewport: {width, height: 900}});
        const errors = [];
        tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        tab.on('pageerror', (error) => errors.push(String(error)));
        const steps = [];
        const fail = (what) => failures.push(`${view}: ${what}`);
        const check = async (step, text, caret) => {
          await settle(tab);
          const seen = await state(tab);
          steps.push({step, want: {text, caret}, seen});
          if (seen.text !== text) fail(`${step}: text ${JSON.stringify(seen.text)}, want ${JSON.stringify(text)}`);
          if (seen.caret !== caret || !seen.collapsed) fail(`${step}: caret ${seen.caret}${seen.collapsed ? '' : ' (range)'}, want ${caret}`);
          return seen;
        };
        try {
          await tab.goto(`http://127.0.0.1:${server.address().port}/${name}`);
          await tab.waitForFunction(() => document.getElementById('ro')?.querySelector('span[class^="hljs-"]'), null, {timeout: 8000});
          if (spec.start) {
            await tab.waitForFunction(() => document.getElementById('c')?.dataset.highlighted === 'yes', null, {timeout: 8000});
          }
          // Click into the block and go to the end.
          // An empty inline block has no box to click: it takes focus the way
          // a keyboard user reaches it.
          const box = await tab.locator('#c').boundingBox();
          if (spec.start) await tab.mouse.click(box.x + Math.min(box.width - 2, 40), box.y + box.height / 2);
          else await tab.locator('#c').focus();
          await tab.keyboard.press('End');
          let text = spec.start;
          await check('click', text, text.length);
          // Type at the end, key by key.
          const tail = spec.start ? ' // ok' : 'if (a) { b(); }';
          for (const key of tail) {
            await tab.keyboard.type(key);
            await new Promise((done) => setTimeout(done, 25));
          }
          text += tail;
          await check('type at the end', text, text.length);
          // Back to the start of the line, six keys right, type in the middle.
          await tab.keyboard.press('Home');
          for (let index = 0; index < 4; index++) await tab.keyboard.press('ArrowRight');
          await tab.keyboard.type('XY', {delay: 25});
          text = `${text.slice(0, 4)}XY${text.slice(4)}`;
          await check('type in the middle', text, 6);
          // Delete one character back and type one.
          await tab.keyboard.press('Backspace');
          await tab.keyboard.type('Z');
          text = `${text.slice(0, 5)}Z${text.slice(6)}`;
          const editing = await check('backspace and type', text, 6);
          // Leave: the block is coloured again, once, with the typed text.
          if (spec.leave === 'button') await tab.locator('#away').click();
          else await tab.mouse.click(...await tab.locator('#p').boundingBox().then((b) => [b.x + 4, b.y + b.height / 2]));
          await tab.waitForFunction((want) => {
            const code = document.getElementById('c');
            return code.textContent === want && code.querySelector('span.hljs-comment, span.hljs-keyword');
          }, text.trim(), {timeout: 4000}).catch(() => {});
          // While the user typed, the block was left as typed: the typed
          // token is not coloured yet. After leaving it is.
          await settle(tab);
          const left = await state(tab);
          steps.push({step: 'leave', want: {text: text.trim()}, seen: left, whileEditing: editing});
          if (left.text !== text.trim()) fail(`leave: text ${JSON.stringify(left.text)}, want ${JSON.stringify(text.trim())}`);
          if (editing.tokens.includes(spec.token)) fail(`while editing: ${spec.token} already coloured (the block was drawn under the caret)`);
          if (!left.highlighted || !left.tokens.includes(spec.token)) fail(`leave: not coloured again (${JSON.stringify(left.tokens)}, want ${spec.token})`);
          if (!left.readOnlySpans) fail('read-only block not highlighted');
        } catch (error) {
          fail(`threw ${String(error).split('\n')[0]}`);
        }
        if (errors.length) fail(`console: ${errors.join(' | ')}`);
        record.push({view, steps, errors});
        await tab.close();
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

if (RECORD) writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
const views = record.length;
if (failures.length) {
  console.error(failures.join('\n'));
  console.log(`highlight-editing-caret: ${failures.length} failures in ${views} views`);
  process.exit(1);
}
console.log(`highlight-editing-caret: ok, ${views} views`);
