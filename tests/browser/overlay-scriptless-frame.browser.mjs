#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output   (ENGINES=chromium,firefox,webkit by default)
// sf-editor-overlay 1.12.15 over a framed canvas whose frame runs no script
// (sandbox="allow-same-origin", as sf-mail-canvas writes it), with the real mouse
// and keys in each engine. WebKit runs no listener in such a document, the host
// page's included (found by ui-mail, ui-control evidence
// 2026-12-14-mail-webkit-preview): the overlay must still
// - choose a block by a click in the frame, and show the hover frame;
// - send each action's shortcut for the chosen block (⌥↑, ⌘D, ⌫);
// - never go back in history on Backspace, chosen block or not;
// - leave its clicks to what the page lays over the frame (a cover over block c);
// - a frame that scrolls inside itself scrolls under the wheel, the page around it does not, and a click
//   then chooses the block under the pointer (desk B1 on 0695f2de7: the page moved instead);
// - a right-to-left letter wider than the frame scrolls sideways under the wheel (desk R1 on e17933f2f);
// - with scrollbars on both axes a small wheel step near the end still scrolls the frame (desk R2);
// - after the page moves the frame, the pointer finds it where it is now (desk N1);
// - the page's blocking wheel listener exists only while a frame runs no script (desk N2);
// - in a frame that runs script, keep listening in the frame (no shield).
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import * as playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const types = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
const parts = {core: join(out, 'core', 'core'), smart: join(out, 'smart', 'smart'), component: join(out, 'component', 'component'), utility: join(out, 'utility', 'utility')};
for (const [name, path] of Object.entries(parts)) if (!existsSync(path)) throw new Error(`the output has no ${name}: ${path}`);

// Variants: '' (fits), 'scrolls' (taller than its 140 px frame), 'rtl' (right to left, wider than the
// frame), 'both' (wider and taller, with 14 px scrollbars that take room).
const letterFor = (variant) => `<!doctype html><html${variant === 'rtl' ? ' dir=rtl' : ''}><head><meta charset=utf-8><style>body{margin:0;font:16px/24px sans-serif}div{padding:16px;min-height:48px;border-bottom:1px solid #ccc}`
  + (variant === 'rtl' || variant === 'both' ? 'div{width:1400px}' : '')
  + (variant === 'both' ? '::-webkit-scrollbar{width:14px;height:14px;background:#ddd}::-webkit-scrollbar-thumb{background:#888}' : '')
  + '</style></head><body>' + ['a', 'b', 'c'].map((id) => `<div data-block=${id}>Block ${id}</div>`).join('') + '</body></html>';
const letter = letterFor('');
const page = (sandbox, variant = '') => { const scrolls = variant === 'scrolls' || variant === 'both'; return `<!doctype html><html lang="en" class="theme-light"><head><meta charset="utf-8">
<link rel="stylesheet" href="/distr/core/css/core.css">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<script src="/distr/core/js/core.js"></script>
<style>html,body{margin:0;height:100%}#well{height:560px;overflow:auto;padding:56px 24px 24px;background:#f4f4f8}iframe{display:block;width:600px;height:${scrolls ? 140 : 360}px;margin-inline:auto;border:0;background:#fff}#tail{height:${scrolls ? 1600 : 0}px}</style>
</head><body><section id="well">
<sf-editor-overlay id="ov" frame="letter" label="Letter"></sf-editor-overlay>
<iframe id="letter" ${sandbox ? `sandbox="${sandbox}"` : ''} tabindex="-1" title="Letter"></iframe><div id="tail"></div>
</section><button id="cover" type="button" style="position:fixed;z-index:200;left:0;top:0;width:10px;height:10px" onclick="window.coverClicks=(window.coverClicks||0)+1">cover</button><script>
window.applied = [];
window.selected = [];
customElements.whenDefined('sf-editor-overlay').then(() => {
  const ov = document.getElementById('ov');
  const frame = document.getElementById('letter');
  ov.addEventListener('sf-editor-overlay-apply', (e) => applied.push([e.detail.action, e.detail.ids[0]]));
  ov.addEventListener('sf-editor-overlay-select', (e) => selected.push(e.detail.id ?? null));
  ov.setActions([{id: 'up', label: 'Up', shortcut: '⌥↑'}, {id: 'duplicate', label: 'Duplicate', shortcut: '⌘D'}, {id: 'remove', label: 'Delete', shortcut: '⌫'}]);
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    ov.setNodes(['a', 'b', 'c'].map((id) => ({id, kind: 'block', label: 'Block ' + id, element: doc.querySelector('[data-block="' + id + '"]')})));
    window.ready = true;
  });
  frame.srcdoc = ${JSON.stringify(letterFor(variant))};
});
</script></body></html>`; };

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/before') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end('<!doctype html><meta charset="utf-8"><title>before</title><p>before');
  }
  if (path === '/editor') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page(url.searchParams.get('sandbox') ?? 'allow-same-origin', url.searchParams.get('scrolls') === '1' ? 'scrolls' : url.searchParams.get('variant') ?? ''));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, {'content-type': `${types[extname(file)] ?? 'application/octet-stream'}; charset=utf-8`, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const report = {};
const check = (value, name, details = null) => { if (!value) failures.push({name, details}); };
const settle = (tab) => tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const mod = 'ControlOrMeta';

for (const engine of (process.env.ENGINES || 'chromium,firefox,webkit').split(',')) {
  const browser = await playwright[engine].launch(engine === 'chromium' ? {headless: true, ignoreDefaultArgs: ['--hide-scrollbars']} : {headless: true});
  try {
    for (const sandbox of ['allow-same-origin', 'allow-same-origin allow-scripts']) {
      const view = `${engine} [${sandbox}]`;
      const tab = await browser.newPage({viewport: {width: 1000, height: 700}});
      const errors = [];
      tab.on('pageerror', (error) => errors.push(String(error)));
      const r = report[view] = {};
      // A page before the editor: Backspace that goes back would land on it.
      await tab.goto(`${base}/before`);
      await tab.goto(`${base}/editor?sandbox=${encodeURIComponent(sandbox)}`);
      await tab.waitForFunction(() => window.ready === true, null, {timeout: 20000});
      await settle(tab);
      r.mode = await tab.evaluate(() => document.getElementById('ov').getAttribute('data-sf-overlay-frame'));
      const scriptless = engine === 'webkit' && !sandbox.includes('allow-scripts');
      check(r.mode === (scriptless ? 'scriptless' : null), `${view}: frame mode`, r.mode);
      const point = (id, dx = 0.5) => tab.evaluate(([block, x]) => {
        const frame = document.getElementById('letter');
        const box = frame.contentDocument.querySelector(`[data-block="${block}"]`).getBoundingClientRect();
        const outer = frame.getBoundingClientRect();
        return {x: outer.left + box.left + box.width * x, y: outer.top + box.top + box.height / 2};
      }, [id, dx]);
      const atB = await point('b');
      await tab.mouse.move(atB.x, atB.y);
      await settle(tab);
      r.hover = await tab.evaluate(() => !document.querySelector('#ov .sf-composition-overlay-frame--hover').hidden);
      check(r.hover, `${view}: the pointer over a block shows the hover frame`);
      await tab.mouse.click(atB.x, atB.y);
      await settle(tab);
      r.selected = await tab.evaluate(() => [document.getElementById('ov').selectedId, [...selected]]);
      check(r.selected[0] === 'b', `${view}: a click in the frame chooses the block`, r.selected);
      const press = async (key) => {
        await tab.evaluate(() => { applied.length = 0; });
        await tab.keyboard.press(key);
        await tab.waitForTimeout(150);
        return {url: tab.url(), applied: await tab.evaluate(() => [...applied]).catch(() => 'page gone')};
      };
      r.keys = {};
      for (const [key, action] of [['Alt+ArrowUp', 'up'], [`${mod}+d`, 'duplicate'], ['Backspace', 'remove'], ['Delete', 'remove']]) {
        const got = r.keys[key] = await press(key);
        check(got.url.endsWith('/editor?sandbox=' + encodeURIComponent(sandbox)) && Array.isArray(got.applied) && got.applied.length === 1 && got.applied[0][0] === action && got.applied[0][1] === 'b', `${view}: ${key} sends ${action} for the chosen block`, got);
        if (!Array.isArray(got.applied)) break;
      }
      // The rest needs the editor: a key that went back in history has failed above.
      const onEditor = tab.url().includes('/editor') && await tab.evaluate(() => window.ready === true).catch(() => false);
      check(onEditor, `${view}: still on the editor after the keys`, tab.url());
      if (!onEditor) {
        await tab.close();
        continue;
      }
      // A part of the page over the frame keeps its own click (here over block c).
      const atC = await point('c');
      await tab.evaluate(({x, y}) => Object.assign(document.getElementById('cover').style, {left: `${x - 40}px`, top: `${y - 15}px`, width: '80px', height: '30px'}), atC);
      await tab.mouse.click(atC.x, atC.y);
      await settle(tab);
      r.cover = await tab.evaluate(() => [window.coverClicks || 0, document.getElementById('ov').selectedId]);
      check(r.cover[0] === 1 && r.cover[1] === 'b', `${view}: a cover over the frame keeps its click; the choice stays`, r.cover);
      await tab.evaluate(() => Object.assign(document.getElementById('cover').style, {left: '0px', top: '0px', width: '10px', height: '10px'}));
      // A click on no block goes back to no selection; Backspace still stays on the page.
      if (Array.isArray(r.keys.Delete?.applied)) {
        const empty = await tab.evaluate(() => { const frame = document.getElementById('letter').getBoundingClientRect(); return {x: frame.left + 300, y: frame.bottom - 20}; });
        await tab.mouse.click(empty.x, empty.y);
        await settle(tab);
        r.none = await tab.evaluate(() => document.getElementById('ov').selectedId ?? null);
        check(r.none === null, `${view}: a click on no block chooses nothing`, r.none);
        r.backspaceNone = await press('Backspace');
        check(r.backspaceNone.url.includes('/editor') && Array.isArray(r.backspaceNone.applied) && r.backspaceNone.applied.length === 0, `${view}: Backspace with nothing chosen stays on the page`, r.backspaceNone);
      }
      check(errors.length === 0, `${view}: no page errors`, errors);
      await tab.close();
    }
    // A frame that scrolls inside itself (140 px tall, its letter about 270), in a page that scrolls too.
    for (const sandbox of ['allow-same-origin', 'allow-same-origin allow-scripts']) {
      const view = `${engine} [${sandbox}] scrolling frame`;
      const tab = await browser.newPage({viewport: {width: 1000, height: 700}});
      const errors = [];
      tab.on('pageerror', (error) => errors.push(String(error)));
      const r = report[view] = {};
      await tab.goto(`${base}/editor?scrolls=1&sandbox=${encodeURIComponent(sandbox)}`);
      await tab.waitForFunction(() => window.ready === true, null, {timeout: 20000});
      await settle(tab);
      const inFrame = await tab.evaluate(() => { const box = document.getElementById('letter').getBoundingClientRect(); return {x: box.left + box.width / 2, y: box.top + box.height / 2}; });
      await tab.mouse.move(inFrame.x, inFrame.y);
      await tab.mouse.wheel(0, 120);
      await tab.waitForTimeout(400);
      r.after = await tab.evaluate(() => ({frame: document.getElementById('letter').contentWindow.scrollY, page: document.getElementById('well').scrollTop}));
      check(r.after.frame > 0, `${view}: the wheel scrolls the frame`, r.after);
      check(r.after.page === 0, `${view}: the page around the frame stays`, r.after);
      // The block now under the pointer is the one a click chooses.
      const under = await tab.evaluate(({x, y}) => { const frame = document.getElementById('letter'); const box = frame.getBoundingClientRect(); return frame.contentDocument.elementFromPoint(x - box.left, y - box.top)?.closest('[data-block]')?.dataset.block ?? null; }, inFrame);
      await tab.mouse.click(inFrame.x, inFrame.y);
      await settle(tab);
      r.chosen = await tab.evaluate(() => document.getElementById('ov').selectedId ?? null);
      check(under !== null && r.chosen === under, `${view}: a click after the wheel chooses the block under the pointer`, {under, chosen: r.chosen});
      check(errors.length === 0, `${view}: no page errors`, errors);
      await tab.close();
    }
    const open = async (variant, sandbox, init = null) => {
      const tab = await browser.newPage({viewport: {width: 1000, height: 700}});
      if (init) await tab.addInitScript(init);
      const errors = [];
      tab.on('pageerror', (error) => errors.push(String(error)));
      await tab.goto(`${base}/editor?variant=${variant}&sandbox=${encodeURIComponent(sandbox)}`);
      await tab.waitForFunction(() => window.ready === true, null, {timeout: 20000});
      await settle(tab);
      return {tab, errors};
    };
    const frameState = (tab) => tab.evaluate(() => {
      const win = document.getElementById('letter').contentWindow;
      const box = win.document.scrollingElement;
      const well = document.getElementById('well');
      return {x: win.scrollX, y: win.scrollY, maxX: box.scrollWidth - box.clientWidth, maxY: box.scrollHeight - box.clientHeight, pageX: well.scrollLeft, pageY: well.scrollTop, windowY: window.scrollY};
    });
    const centre = (tab) => tab.evaluate(() => { const box = document.getElementById('letter').getBoundingClientRect(); return {x: box.left + box.width / 2, y: box.top + box.height / 2, top: box.top}; });
    for (const sandbox of ['allow-same-origin', 'allow-same-origin allow-scripts']) {
      // R1: a right-to-left letter wider than the frame scrolls sideways (scrollLeft runs negative there).
      {
        const view = `${engine} [${sandbox}] rtl sideways`;
        const {tab, errors} = await open('rtl', sandbox);
        const r = report[view] = {};
        const at = await centre(tab);
        r.before = await frameState(tab);
        await tab.mouse.move(at.x, at.y);
        await tab.mouse.wheel(-120, 0);
        await tab.waitForTimeout(400);
        r.after = await frameState(tab);
        check(r.before.maxX > 100 && r.after.x !== r.before.x, `${view}: the wheel scrolls the letter sideways`, r);
        check(errors.length === 0, `${view}: no page errors`, errors);
        await tab.close();
      }
      // R2: scrollbars on both axes; 10 px short of the end, a 6 px step still scrolls the frame and not the page.
      {
        const view = `${engine} [${sandbox}] both axes near the end`;
        const {tab, errors} = await open('both', sandbox);
        const r = report[view] = {};
        await tab.evaluate(() => { const win = document.getElementById('letter').contentWindow; const box = win.document.scrollingElement; win.scrollTo(0, box.scrollHeight - box.clientHeight - 10); });
        await settle(tab);
        const at = await centre(tab);
        r.before = await frameState(tab);
        await tab.mouse.move(at.x, at.y);
        await tab.mouse.wheel(0, 6);
        await tab.waitForTimeout(400);
        r.after = await frameState(tab);
        check(r.after.y > r.before.y, `${view}: a small step scrolls the frame`, r);
        check(r.after.pageY === 0 && r.after.windowY === 0, `${view}: the page around the frame stays`, r);
        check(errors.length === 0, `${view}: no page errors`, errors);
        await tab.close();
      }
      // N1: choose a block, let the page move the frame 30 px up, then click where only the moved frame is.
      {
        const view = `${engine} [${sandbox}] frame moved by the page`;
        const {tab, errors} = await open('scrolls', sandbox);
        const r = report[view] = {};
        const first = await centre(tab);
        await tab.mouse.click(first.x, first.y + 40);
        await settle(tab);
        r.first = await tab.evaluate(() => document.getElementById('ov').selectedId ?? null);
        await tab.evaluate(() => { document.getElementById('well').scrollTop = 30; });
        await settle(tab);
        const moved = await centre(tab);
        const y = moved.top + 15;
        const under = await tab.evaluate(([x, py]) => { const frame = document.getElementById('letter'); const box = frame.getBoundingClientRect(); return frame.contentDocument.elementFromPoint(x - box.left, py - box.top)?.closest('[data-block]')?.dataset.block ?? null; }, [moved.x, y]);
        await tab.mouse.move(moved.x, y);
        await settle(tab);
        r.hover = await tab.evaluate(() => !document.querySelector('#ov .sf-composition-overlay-frame--hover').hidden);
        await tab.mouse.click(moved.x, y);
        await settle(tab);
        r.chosen = await tab.evaluate(() => document.getElementById('ov').selectedId ?? null);
        r.under = under;
        check(r.first !== null && under !== null && under !== r.first, `${view}: the probe points at another block than the first`, r);
        check(r.hover, `${view}: hover finds the moved frame`, r);
        check(r.chosen === under, `${view}: a click finds the moved frame`, r);
        check(errors.length === 0, `${view}: no page errors`, errors);
        await tab.close();
      }
      // N2: a blocking (passive:false) wheel listener on the page only while the frame runs no script.
      {
        const view = `${engine} [${sandbox}] blocking wheel listener`;
        const record = () => {
          if (window.top !== window) return;
          window.blockingWheel = [];
          const add = EventTarget.prototype.addEventListener;
          EventTarget.prototype.addEventListener = function (type, listener, options) {
            if (this === document && type === 'wheel' && options && typeof options === 'object' && options.passive === false) window.blockingWheel.push(options.signal ?? null);
            return add.call(this, type, listener, options);
          };
        };
        const {tab, errors} = await open('', sandbox, record);
        const r = report[view] = {};
        r.live = await tab.evaluate(() => window.blockingWheel.filter((signal) => !signal?.aborted).length);
        const scriptless = engine === 'webkit' && !sandbox.includes('allow-scripts');
        check(r.live === (scriptless ? 1 : 0), `${view}: ${scriptless ? 'one' : 'no'} blocking wheel listener`, r);
        // The count again after the frame turns to the other sandbox with a new letter, after it turns
        // back, and after the overlay is removed: a listener that is never taken away shows here (desk MN2a).
        const live = () => tab.evaluate(() => window.blockingWheel.filter((signal) => !signal?.aborted).length);
        const swap = (to) => tab.evaluate((to) => new Promise((done) => {
          const frame = document.getElementById('letter');
          frame.addEventListener('load', () => setTimeout(done, 200), {once: true});
          frame.setAttribute('sandbox', to);
          frame.srcdoc = frame.srcdoc.replace('Block a', 'Block a ');
        }), to);
        const other = sandbox.includes('allow-scripts') ? 'allow-same-origin' : 'allow-same-origin allow-scripts';
        await swap(other);
        r.toggled = await live();
        const otherScriptless = engine === 'webkit' && !other.includes('allow-scripts');
        check(r.toggled === (otherScriptless ? 1 : 0), `${view}: after a sandbox toggle, ${otherScriptless ? 'one' : 'no'} blocking wheel listener`, r);
        await swap(sandbox);
        r.back = await live();
        check(r.back === (scriptless ? 1 : 0), `${view}: back to its own sandbox, ${scriptless ? 'one' : 'no'} blocking wheel listener`, r);
        await tab.evaluate(() => document.getElementById('ov').remove());
        await tab.waitForTimeout(200);
        r.unbound = await live();
        check(r.unbound === 0, `${view}: no blocking wheel listener once the overlay is removed`, r);
        check(errors.length === 0, `${view}: no page errors`, errors);
        await tab.close();
      }
    }
  } finally {
    await browser.close();
  }
}
server.close();

console.log(JSON.stringify(report));
if (failures.length) {
  console.error(JSON.stringify({failures}, null, 1));
  process.exit(1);
}
console.log('OVERLAY_SCRIPTLESS_FRAME_OK');
