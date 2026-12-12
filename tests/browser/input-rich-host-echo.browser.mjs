#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/build-output [--engines=chromium,firefox,webkit] [--loads=3] [--record=file.json]
// (PLAYWRIGHT_MODULE=/abs/module.mjs picks another Playwright, as other probes allow.)
//
// sf-input-rich under a host that keeps its value (Larena msg-1a0594c4,
// sf-input-rich 1.11.2). sf-property-view's html edit (renderHtmlEdit in
// src/smart/field-renderers) writes value=${value} from the field's own input,
// so the field's value attribute follows every key. Up to 1.11.1 the next
// redraw of the element loaded that attribute again: the surface was written
// anew, the history began again and the caret went to the start, so x, y, z
// typed with pauses read "zyx".
//
// Built bytes, loaded by the real Loader. Real key presses with pauses longer
// than the typing group (1000 ms), so every key is its own history step. Three
// hosts, each in Chromium, Firefox and WebKit, three loads:
// - echo: a page script writes el.setAttribute('value', el.value) on every
//   input, the reproduction from the letter;
// - form: sf-form editing an html field, which draws sf-input-rich through
//   renderHtmlEdit and writes the value back through host.setFieldValue, the
//   same renderer sf-property-view uses;
// - text: the echo host over "Старый текст abc", the caret at the end, 1 2 3.
// Each asserts the value, the caret at the end of the typed text, and undo:
// one undo takes the last key only, the caret stays at the end.
// Then a different value still loads: an attribute from outside, and a value
// set from code, each replace the text and start the history again; the field's
// own value given back through the setter (el.value = el.value) keeps the
// caret and the history.
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const target = args.find((arg) => !arg.startsWith('--'));
if (!target) throw new Error('Build output root is required');
const out = resolve(target);
const engines = option('engines', 'chromium,firefox,webkit').split(',');
const loads = Number(option('loads', '3'));
const record = option('record', '');
const PAUSE = 1100;

const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`${name} not found under ${out}`);

const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};
const page = `<!doctype html><html lang="ru" class="light"><head><meta charset="utf-8">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},icons:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/lang/ru.js"></script>
<script src="/distr/core/js/core.js"></script></head>
<body style="margin:0;padding:16px;display:grid;gap:16px;inline-size:min(100%,48rem);background:var(--sf-surface-0)">
<sf-input-rich id="echo" value="" aria-label="Echo"></sf-input-rich>
<sf-input-rich id="text" value="<p>Старый текст abc</p>" aria-label="Text"></sf-input-rich>
<sf-form id="form" label="Блок «Текст»"></sf-form>
<script>
for (const id of ['echo', 'text']) {
  const el = document.getElementById(id);
  el.addEventListener('input', () => el.setAttribute('value', el.value));
}
const form = document.getElementById('form');
form.fields = [{key: 'body', label: 'Текст', propertyType: 'html'}];
form.value = {body: ''};
</script>
</body></html>`;

const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://probe').pathname);
  if (path === '/probe') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page);
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  const charset = ['.js', '.mjs', '.css', '.json', '.svg', '.html'].includes(extname(file)) ? '; charset=utf-8' : '';
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}${charset}`});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const passes = [];
const rows = [];
const check = (where, name, pass, detail = {}) => {
  (pass ? passes : failures).push({where, name, ...detail});
};

const SELECTOR = {echo: '#echo', text: '#text', form: '#form sf-input-rich'};

// The field's value, its text, and the caret as a character offset in the
// text with the text's length, read in the page.
const read = (tab, host) => tab.evaluate(([selector, isForm]) => {
  const el = document.querySelector(selector);
  const editor = el?.querySelector('.sf-rich-text-editor');
  const selection = getSelection();
  let caret = null;
  if (editor && selection.rangeCount && editor.contains(selection.anchorNode)) {
    const range = document.createRange();
    range.selectNodeContents(editor);
    // A reload under the caret can leave WebKit's selection past its node's
    // end: that is a lost caret, read as -1, not a crash of the probe.
    try {
      range.setEnd(selection.anchorNode, selection.anchorOffset);
      caret = range.toString().length;
    } catch {
      caret = -1;
    }
  }
  const undo = el?.querySelector('[data-sf-tool="undo"]');
  return {
    value: el?.value ?? null,
    attribute: el?.getAttribute('value') ?? null,
    text: editor?.textContent ?? null,
    caret,
    collapsed: selection.rangeCount ? selection.isCollapsed : null,
    focused: Boolean(editor && editor.contains(document.activeElement) || document.activeElement === editor),
    canUndo: Boolean(el?._state?.canUndo),
    undoDisabled: undo ? (undo.disabled || undo.getAttribute('aria-disabled') === 'true' || undo.hasAttribute('disabled')) : null,
    formValue: isForm ? document.getElementById('form').value?.body ?? null : undefined,
  };
}, [SELECTOR[host], host === 'form']);

// The caret at the end of the text, by a real click on the last line's end
// and End, as a person puts it there.
async function caretToEnd(tab, host) {
  const editor = tab.locator(`${SELECTOR[host]} .sf-rich-text-editor`);
  await editor.click();
  await tab.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await tab.keyboard.press('End');
  await tab.waitForTimeout(150);
}

async function typeKeys(tab, keys) {
  for (const key of keys) {
    await tab.keyboard.press(key);
    await tab.waitForTimeout(PAUSE);
  }
}

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function scenario(tab, where, host, keys, before, expectedValue, expectedAfterUndo) {
  await caretToEnd(tab, host);
  const start = await read(tab, host);
  check(where, `${host}: starts as ${JSON.stringify(before)}`, start.value === before, {got: start.value});
  await typeKeys(tab, keys);
  const typed = await read(tab, host);
  const text = expectedValue.replace(/<[^>]+>/gu, '');
  check(where, `${host}: typed value`, typed.value === expectedValue, {expected: expectedValue, got: typed.value});
  check(where, `${host}: caret at the end of the typed text`, typed.caret === text.length && typed.collapsed === true, {expected: text.length, got: typed.caret, text: typed.text});
  check(where, `${host}: focus stays in the field`, typed.focused === true);
  check(where, `${host}: undo available`, typed.canUndo === true && typed.undoDisabled !== true, {canUndo: typed.canUndo, undoDisabled: typed.undoDisabled});
  if (host === 'form') check(where, 'form: the form holds the typed value', typed.formValue === expectedValue, {got: typed.formValue});
  await tab.keyboard.press(`${mod}+z`);
  await tab.waitForTimeout(400);
  const undone = await read(tab, host);
  const undoneText = expectedAfterUndo.replace(/<[^>]+>/gu, '');
  check(where, `${host}: one undo takes the last key only`, undone.value === expectedAfterUndo, {expected: expectedAfterUndo, got: undone.value});
  check(where, `${host}: caret after undo at the end`, undone.caret === undoneText.length, {expected: undoneText.length, got: undone.caret});
  rows.push({where, host, start, typed, undone});
  return {typed, undone};
}

// A value that differs still loads: from an attribute set outside the field,
// and from code; the field's own value given back through the setter keeps
// the history and the caret.
async function externalValues(tab, where) {
  await caretToEnd(tab, 'echo');
  await typeKeys(tab, ['q']);
  const before = await read(tab, 'echo');
  await tab.evaluate(() => { const el = document.getElementById('echo'); el.value = el.value; });
  await tab.waitForTimeout(300);
  const same = await read(tab, 'echo');
  check(where, 'setter given its own value: value kept', same.value === before.value, {before: before.value, got: same.value});
  check(where, 'setter given its own value: caret kept', same.caret === before.caret, {before: before.caret, got: same.caret});
  check(where, 'setter given its own value: history kept', same.canUndo === true);

  await tab.evaluate(() => document.getElementById('echo').setAttribute('value', '<p>Другое значение</p>'));
  await tab.waitForFunction(() => document.querySelector('#echo .sf-rich-text-editor')?.textContent === 'Другое значение', null, {timeout: 5000}).catch(() => {});
  const attr = await read(tab, 'echo');
  check(where, 'a different attribute from outside loads', attr.value === '<p>Другое значение</p>' && attr.text === 'Другое значение', {got: attr.value});
  check(where, 'a different attribute starts the history again', attr.canUndo === false, {canUndo: attr.canUndo});

  await tab.evaluate(() => { document.getElementById('echo').value = '<p>Из кода</p>'; });
  await tab.waitForTimeout(300);
  const code = await read(tab, 'echo');
  check(where, 'a different value from code loads', code.value === '<p>Из кода</p>' && code.text === 'Из кода', {got: code.value});
  check(where, 'a value from code starts the history again', code.canUndo === false, {canUndo: code.canUndo});

  // The form: a value set from code is the saved state, drawn anew.
  await tab.evaluate(() => { document.getElementById('form').value = {body: '<p>Сохранено</p>'}; });
  await tab.waitForFunction(() => document.querySelector('#form sf-input-rich .sf-rich-text-editor')?.textContent === 'Сохранено', null, {timeout: 5000}).catch(() => {});
  const form = await read(tab, 'form');
  check(where, 'form: a value set from code loads into the field', form.value === '<p>Сохранено</p>', {got: form.value});
  rows.push({where, host: 'external', before, same, attr, code, form});
}

for (const engine of engines) {
  const browser = await playwright[engine].launch(engine === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
  for (let load = 1; load <= loads; load += 1) {
    const where = `${engine} load ${load}`;
    const context = await browser.newContext({viewport: {width: 1440, height: 900}});
    const tab = await context.newPage();
    const errors = [];
    tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    tab.on('pageerror', (error) => errors.push(String(error)));
    await tab.goto(`${base}/probe`, {waitUntil: 'load'});
    await tab.waitForFunction(() => customElements.get('sf-input-rich') && customElements.get('sf-form')
      && ['#echo', '#text', '#form sf-input-rich'].every((selector) => document.querySelector(`${selector} .sf-rich-text-editor`)
        && document.querySelector(`${selector} .sf-rich-text-toolbar[data-sf-row-laid]`)), null, {timeout: 30000});
    await tab.waitForTimeout(300);
    await scenario(tab, where, 'echo', ['x', 'y', 'z'], '', '<p>xyz</p>', '<p>xy</p>');
    await scenario(tab, where, 'form', ['x', 'y', 'z'], '', '<p>xyz</p>', '<p>xy</p>');
    await scenario(tab, where, 'text', ['1', '2', '3'], '<p>Старый текст abc</p>', '<p>Старый текст abc123</p>', '<p>Старый текст abc12</p>');
    await externalValues(tab, where);
    check(where, 'no console errors', errors.length === 0, {errors});
    console.log(`${where}: ${failures.filter((f) => f.where === where).length} red, ${passes.filter((p) => p.where === where).length} green;`
      + ` echo ${JSON.stringify(rows.find((r) => r.where === where && r.host === 'echo')?.typed.value)}`
      + ` form ${JSON.stringify(rows.find((r) => r.where === where && r.host === 'form')?.typed.value)}`
      + ` text ${JSON.stringify(rows.find((r) => r.where === where && r.host === 'text')?.typed.value)}`);
    await context.close();
  }
  await browser.close();
}
server.close();

if (record) writeFileSync(record, `${JSON.stringify({out, engines, loads, pause: PAUSE, failures, passes: passes.length, rows}, null, 2)}\n`);
for (const failure of failures) console.log(`RED ${JSON.stringify(failure)}`);
console.log(failures.length
  ? `input-rich-host-echo: ${failures.length} failures, ${passes.length} pass`
  : `input-rich-host-echo: ok, ${passes.length} pass`);
process.exit(failures.length ? 1 : 0);
