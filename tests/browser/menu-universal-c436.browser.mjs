#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--only=<name,...>] [--loads=N]
//
// sf-menu 1.17.0, the universal menu (owner decision C436; ui-control
// control/smart-architecture/standard/menu-c436.md section 12, probes 1-14
// of the Framework part, and the header-plus-menu probe at 390 of resolved
// ambiguity 3). On the built bytes over the Loader: 1440, 1024, 768 and 390;
// light and dark; LTR and RTL; mouse and real CDP touch taps; every switch
// pressed for real, asserted on, pressed off and asserted off; three loads of
// each page; console errors 0.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync, readFileSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const arg = (name, fallback) => process.argv.find((one) => one.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const only = arg('only', '') ? new Set(arg('only', '').split(',')) : null;
const LOADS = Number(arg('loads', 3));
const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const {resolveMenuView, MENU_RULES} = await import(join(repo, 'src/core/js/menu-view.js'));

const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const absent = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')].filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);

const TREE = [
  {id: 'home', label: 'Главная', icon: 'home', href: '#home'},
  {id: 'orders', label: 'Заказы', icon: 'shopping_cart', href: '#orders', badge: '12', children: [
    {id: 'new', label: 'Новые', href: '#new'},
    {id: 'paid', label: 'Оплаченные', href: '#paid', children: [{id: 'paid-week', label: 'За неделю', href: '#paid-week'}]},
  ]},
  {id: 'people', label: 'Люди', icon: 'group', children: [
    {id: 'users', label: 'Пользователи', href: '#users'},
    {id: 'roles', label: 'Роли', href: '#roles'},
  ]},
  {id: 'files', label: 'Файлы', icon: 'folder', href: '#files'},
];
const NOICON = [{id: 'a', label: 'Альфа', href: '#a'}, {id: 'b', label: 'Бета', href: '#b', icon: 'star'}];
const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2'};
const esc = (value) => String(value).replace(/&/gu, '&amp;').replace(/'/gu, '&#39;');
const attrs = (map) => Object.entries(map).filter(([, value]) => value !== undefined && value !== null && value !== '')
  .map(([name, value]) => (value === true ? name : `${name}='${esc(value)}'`)).join(' ');
const head = (theme, dir, extra = '', script = true, links = '') => `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};
window.__shifts=0;window.__events=[];try{new PerformanceObserver((list)=>{for(const entry of list.getEntries()){if(!entry.hadRecentInput){window.__shifts+=entry.value;(window.__shiftSources=window.__shiftSources||[]).push({at:Math.round(entry.startTime),value:entry.value,nodes:(entry.sources||[]).map((one)=>(one.node?.id||one.node?.className||one.node?.nodeName||'')+' '+JSON.stringify(one.previousRect)+'>'+JSON.stringify(one.currentRect))});}}}).observe({type:'layout-shift',buffered:true});}catch(error){}
for(const name of ['sf-menu-toggle','sf-menu-layout'])addEventListener(name,(event)=>window.__events.push({name,target:event.target.id,detail:{...event.detail,item:undefined}}),true);
${extra}</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<link rel="stylesheet" href="/distr/component/menu/css/menu.min.css">
<link rel="stylesheet" href="/distr/smart/menu/css/menu.min.css">
${links}
${script ? '<script src="/distr/core/js/core.js"></script>' : ''}
<style>body{margin:0}.page-row{display:flex;gap:24px;padding:24px;align-items:flex-start}.page-main{flex:1;min-inline-size:0}.page-col{inline-size:256px;flex:none}</style></head>`;
const pageOf = (q) => {
  const theme = q.get('theme') || 'light';
  const dir = q.get('dir') || 'ltr';
  const menu = attrs({
    id: 'm', label: 'Разделы', current: q.get('current') ?? 'users',
    'first-level': q.get('fl'), branches: q.get('br'), side: q.get('side'), orientation: q.get('or'), adapt: q.get('adapt'),
    collapse: q.get('collapse'), remember: q.get('remember'), appearance: q.get('ap'), panels: q.get('panels'),
    items: JSON.stringify(q.get('tree') === 'noicon' ? NOICON : TREE),
  });
  const second = q.get('two') ? `<div class="page-col"><sf-menu id="m2" first-level="expanded" label="Второе" items='${esc(JSON.stringify(TREE))}'></sf-menu></div>` : '';
  const end = q.get('side') === 'end';
  const col = `<div class="${q.get('fl') ? '' : 'page-col'}" id="col"><sf-menu ${menu}></sf-menu></div>`;
  return `${head(theme, dir)}<body class="bg-surface"><button id="top" type="button">Начало</button><div class="page-row">
${end ? '' : col}
<main class="page-main" id="main"><button id="before" type="button">До меню</button><p>Страница с содержимым.</p>
<input id="field" aria-label="Поле"><textarea id="area" aria-label="Текст"></textarea><div id="editable" contenteditable="true">Правка</div>
<button id="after" type="button">Дальше</button></main>
${end ? col : ''}${second}</div></body></html>`;
};
const headerPage = (q) => `${head(q.get('theme') || 'light', 'ltr')}<body class="bg-surface">
<sf-header-site id="h" collapse="auto" label="Навигация" menu-label="Открыть навигацию" close-label="Закрыть навигацию">
<a slot="brand" href="#home" style="display:inline-flex;inline-size:220px;font-weight:600">SIMAI Framework</a>
<sf-menu id="hm" orientation="horizontal" overflow="more" appearance="navigation" aria-label="Разделы" items='${esc(JSON.stringify(TREE))}'></sf-menu>
<sf-button slot="tools" size="1" appearance="outline" scheme="on-surface" icon-start="search" text="Поиск" shrink="icon" aria-label="Открыть поиск"></sf-button>
<sf-button-icon slot="tools" icon="settings" appearance="ghost" scheme="on-surface" size="1" aria-label="Открыть настройки"></sf-button-icon>
</sf-header-site><main><p>Страница</p></main></body></html>`;
// The printed markup of an example, alone (script withheld) or with the script.
const staticPage = (q) => {
  const file = join(repo, 'src/smart/menu/static/default', `${q.get('example')}.html`);
  const markup = readFileSync(file, 'utf8');
  // The sheets its first paint needs, as the snapshot recorded them.
  const sheets = JSON.parse(readFileSync(join(repo, 'src/smart/menu/static/sheets.json'), 'utf8'));
  const links = [...new Set([...(sheets.sheets || []), ...(sheets.examples?.[q.get('example')] || [])])]
    .map((path) => `<link rel="stylesheet" href="/distr/${path}">`).join('');
  return `${head(q.get('theme') || 'light', 'ltr', '', q.get('script') === '1', links)}<body class="bg-surface"><div class="page-row"><div id="col">${markup}</div><main class="page-main" id="main"><p>Страница</p></main></div></body></html>`;
};
// The matrix page: menus made one by one from the page.
const matrixPage = () => `${head('light', 'ltr')}<body class="bg-surface"><div id="host"></div></body></html>`;

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  const html = (body) => {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    response.end(body);
  };
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  if (path === '/menu.html') return html(pageOf(url.searchParams));
  if (path === '/header.html') return html(headerPage(url.searchParams));
  if (path === '/static.html') return html(staticPage(url.searchParams));
  if (path === '/matrix.html') return html(matrixPage());
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream', 'access-control-allow-origin': '*'});
    response.end(body);
  } catch {
    response.writeHead(404); response.end();
  }
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));
const base = `http://127.0.0.1:${server.address().port}`;
// --serve: only the pages and the build, for looking at them by hand.
if (process.argv.includes('--serve')) {
  console.log(`serving ${base}`);
  await new Promise(() => {});
}
const browser = await chromium.launch({headless: true});
const failures = [];
const counts = {pass: 0};
const check = (ok, label, extra) => {
  if (ok) counts.pass += 1;
  else failures.push(extra === undefined ? label : `${label}: ${JSON.stringify(extra)}`);
};
const runs = {};
const wanted = (name) => !only || only.has(name);

async function open(path, {width = 1440, height = 900, theme = 'light', touch = false, reduced = false, storage = null, empty = false} = {}) {
  const context = await browser.newContext({viewport: {width, height}, colorScheme: theme, hasTouch: touch, isMobile: touch && width < 704, reducedMotion: reduced ? 'reduce' : 'no-preference'});
  if (storage) await context.addInitScript((entries) => { for (const [key, value] of entries) localStorage.setItem(key, value); }, Object.entries(storage));
  await context.addInitScript(armScript);
  const page = await context.newPage();
  const errors = [];
  const infos = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.type() === 'info') infos.push(message.text());
  });
  await page.goto(`${base}${path}`);
  await page.waitForFunction((empty) => {
    const menus = [...document.querySelectorAll('sf-menu')];
    if (empty) return Boolean(globalThis.SF) && document.fonts.status === 'loaded';
    return menus.length && menus.every((menu) => menu.hasAttribute('data-first-level') && menu.querySelector(':scope > nav:not([data-sf-static])')) && document.fonts.status === 'loaded';
  }, empty, {timeout: 20000});
  // The page has no printed markup: the drawing after load moves the content
  // once (the printed first paint is probe 11). Wait for the boxes to settle,
  // then count shifts from zero.
  await page.evaluate(() => new Promise((done) => {
    let last = '';
    let still = 0;
    const tick = () => {
      const now = JSON.stringify([...document.querySelectorAll('sf-menu, main')].map((node) => node.getBoundingClientRect()));
      still = now === last ? still + 1 : 0;
      last = now;
      if (still >= 6) done(); else setTimeout(tick, 50);
    };
    tick();
  }));
  await page.evaluate(() => { window.__shifts = 0; window.__shiftSources = []; });
  return {page, context, errors, infos, close: async (label) => {
    check(errors.length === 0, `${label}: console errors`, errors.slice(0, 3));
    await context.close();
  }};
}
function readState(one) {
  const menu = document.getElementById(one);
  const pick = (name) => menu.getAttribute(name);
  return {first: pick('data-first-level'), branches: pick('data-branches'), side: pick('data-side'), collapsed: pick('data-collapsed'), resolved: pick('data-resolved'),
    overlay: Boolean(menu.querySelector('[data-sf-menu-overlay]:not([hidden])')),
    flyout: menu.querySelector('[data-sf-menu-flyout]:not([hidden])')?.dataset.sfMenuFlyout || '',
    drawer: Boolean(menu.querySelector('[data-sf-menu-drawer]:not([hidden])')),
    pin: menu.querySelector('[data-sf-menu-pin]')?.getAttribute('aria-pressed') ?? null,
    active: document.activeElement?.closest?.('[data-sf-menu-overlay]') ? 'overlay' : document.activeElement?.closest?.('[data-sf-menu-flyout]') ? 'flyout'
      : document.activeElement?.closest?.('[data-sf-menu-drawer]') ? 'drawer' : document.activeElement?.closest?.('[data-sf-menu-rail]') ? 'rail'
        : document.activeElement?.id || document.activeElement?.localName};
}
const state = (page, id = 'm') => page.evaluate(readState, id);

// The menu's timings are its own (rest 300 ms, leave grace 150 ms, flyout
// grace 300 ms), and a check that reads «not yet» or «still» at a moment
// between them is a statement about the page's clock. Read from Node, that
// moment was the moment a CDP round trip came back: on a loaded machine
// (load 28-118) the read landed after the menu's own timer, and the probe
// failed in a different timed check on almost every run, on GB27 and GB28
// alike (tooltip at rest, second press, nothing at 150 ms). So such a check is
// armed in the page before the input: a timer started by the input event
// itself, ms after the last one, reads the state there. The page runs timers
// in the order of their deadlines, so it reads before the menu's later timer
// fires however slow the machine is. Where the input itself is a sequence the
// machine can stretch (a press is move, down, up), the gap is measured and a
// stretched sequence is taken again rather than judged.
// Checks that wait for something to happen (open, close, focus moved) poll
// until it did, up to SOON ms, instead of reading once after a fixed wait.
const SOON = 4000;
const INPUTS = ['pointerover', 'pointerout', 'pointermove', 'pointerdown', 'pointerup', 'click', 'keydown', 'keyup', 'touchstart', 'touchend', 'focusin'];
const armScript = `window.__readState = ${readState.toString()};
window.__inputs = [];
for (const name of ${JSON.stringify(INPUTS)}) addEventListener(name, (event) => {
  window.__inputs.push([name, event.timeStamp]);
  if (window.__inputs.length > 200) window.__inputs.splice(0, 100);
  const armed = window.__armed;
  if (!armed || armed.result) return;
  clearTimeout(armed.timer);
  const from = event.timeStamp;
  armed.timer = setTimeout(() => { armed.result = {state: window.__readState(armed.id), late: Math.round(performance.now() - from - armed.ms)}; }, armed.ms);
}, true);
for (const name of ${JSON.stringify(INPUTS)}) addEventListener(name, (event) => {
  const watch = window.__watch;
  if (watch && watch.at === null) watch.from = event.timeStamp;
}, true);
new MutationObserver(() => {
  const watch = window.__watch;
  if (!watch || watch.at !== null || watch.from === null) return;
  if (watch.test()) watch.at = performance.now();
}).observe(document, {subtree: true, childList: true, attributes: true});`;
// Arm a reading ms after the last input to come; then make the input; then armed().
const arm = (page, ms, id = 'm') => page.evaluate(([ms, id]) => { window.__inputs = []; window.__armed = {ms, id, timer: 0, result: null}; }, [ms, id]);
const armed = async (page) => {
  await page.waitForFunction(() => window.__armed?.result, null, {timeout: 20000});
  return page.evaluate(() => { const {result} = window.__armed; window.__armed = null; return {...result.state, late: result.late}; });
};
// How long a transition took, in the page clock: watch(page, test) before the
// input, then took(page). The time runs from the last input event before the
// change to the mutation that made test() true -- a MutationObserver callback,
// so it is the moment the menu changed, not the moment Node asked. Polling
// from Node bounded only the lower side; a menu that opened after 1500 ms
// passed (acceptance A2, 2026-12-10). The menu's timer may fire late on a
// busy machine, so the bound is the standard's time plus TOLERANCE.
const TOLERANCE = 250;
const watch = (page, test, arg = null) => page.evaluate(([src, arg]) => {
  const fn = (0, eval)(`(${src})`);
  window.__watch = {test: () => fn(arg), from: null, at: null};
}, [test.toString(), arg]);
const took = async (page) => {
  await page.waitForFunction(() => window.__watch?.at !== null, null, {timeout: SOON}).catch(() => {});
  return page.evaluate(() => { const {from, at} = window.__watch; window.__watch = null; return {ms: at === null || from === null ? null : Math.round(at - from), from, at}; });
};
const inTime = (t, norm) => t.ms !== null && t.ms >= norm - 20 && t.ms <= norm + TOLERANCE;
// The inputs since the last arm, as [name, page time].
const inputs = (page) => page.evaluate(() => window.__inputs.slice());
const until = async (page, test, id = 'm', within = SOON) => {
  const end = Date.now() + within;
  for (;;) {
    const s = await state(page, id);
    if (test(s) || Date.now() > end) return s;
    await page.waitForTimeout(25);
  }
};
// A layer read for its box once its opening has run: the state says open from
// the first frame of the grow, and a box read inside it is not the layer's.
const landed = (page, selector) => page.evaluate(async (one) => {
  const layer = document.querySelector(one);
  if (layer) await Promise.all(layer.getAnimations({subtree: true}).map((animation) => animation.finished.catch(() => {})));
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
}, selector);
const untilPage = async (page, fn, arg, within = SOON) => page.waitForFunction(fn, arg, {timeout: within, polling: 25}).then((handle) => handle.jsonValue()).catch(() => page.evaluate(fn, arg));
const center = (page, selector) => page.evaluate((one) => {
  const box = document.querySelector(one).getBoundingClientRect();
  return {x: box.left + box.width / 2, y: box.top + box.height / 2};
}, selector);
const mainBox = (page) => page.evaluate(() => JSON.stringify(document.getElementById('main').getBoundingClientRect()));
const events = (page) => page.evaluate(() => window.__events.splice(0));
const META = 'Meta+b';

// 1. Matrix: every written combination at the four widths.
async function matrix() {
  const values = {fl: ['expanded', 'overlay', 'rail'], br: ['inline', 'flyout', 'drill'], side: ['start', 'end'], or: ['vertical', 'horizontal'], adapt: ['auto', 'none'], collapse: ['auto', 'always', 'narrow', 'none'], panels: ['one', 'two']};
  const combos = [];
  for (const fl of values.fl) for (const br of values.br) for (const side of values.side) for (const or of values.or) for (const adapt of values.adapt) for (const collapse of values.collapse) for (const panels of values.panels) {
    combos.push({fl, br, side, or, adapt, collapse, panels});
  }
  const extras = [{fl: 'rail', ap: 'documentation-tree'}, {fl: 'rail', tree: 'noicon'}, {fl: 'overlay', tree: 'noicon'}];
  const reached = new Set();
  let compared = 0;
  for (const width of [1440, 1024, 768, 390]) {
    const {page, close, infos} = await open('/matrix.html?x=1', {width, empty: true}).catch(async (error) => { console.log(String(error).slice(0, 300)); return {}; });
    if (!page) { check(false, `matrix ${width}: page`); continue; }
    const results = await page.evaluate(async ({combos, extras, tree, noicon}) => {
      const host = document.getElementById('host');
      const found = [];
      let n = 0;
      for (const combo of [...combos, ...extras]) {
        const menu = document.createElement('sf-menu');
        menu.id = `x${n += 1}`;
        const map = {fl: 'first-level', br: 'branches', side: 'side', or: 'orientation', adapt: 'adapt', collapse: 'collapse', panels: 'panels', ap: 'appearance'};
        for (const [key, name] of Object.entries(map)) if (combo[key]) menu.setAttribute(name, combo[key]);
        menu.items = combo.tree === 'noicon' ? noicon : tree;
        host.replaceChildren(menu);
        for (let at = 0; at < 150 && !(menu.hasAttribute('data-first-level') && menu.querySelector(':scope > nav')); at++) await new Promise((done) => setTimeout(done, 20));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const collapsedRow = Boolean(menu.querySelector(':scope > nav > [data-sf-menu-panel-toggle]'));
        found.push({combo, id: menu.id, collapsedRow, first: menu.getAttribute('data-first-level'), branches: menu.getAttribute('data-branches'), side: menu.getAttribute('data-side'), panels: menu.getAttribute('data-panels'), resolved: menu.getAttribute('data-resolved')});
      }
      return found;
    }, {combos, extras, tree: TREE, noicon: NOICON});
    const step = width < 704 ? 'phone' : width < 1152 ? 'tablet' : 'desktop';
    for (const one of results) {
      const c = one.combo;
      const written = {tag: 'sf-menu', firstLevel: c.fl, branches: c.br, side: c.side, orientation: c.or, adapt: c.adapt, collapse: c.collapse, panels: c.panels, appearance: c.ap || 'default',
        written: {firstLevel: Boolean(c.fl), branches: Boolean(c.br), side: Boolean(c.side)}};
      const want = resolveMenuView(written, {step, rowCollapsed: c.or === 'horizontal' && one.collapsedRow && step === 'phone' ? true : c.collapse === 'always',
        rowIcons: c.or === 'horizontal', iconless: c.tree === 'noicon'});
      const got = {first: one.first, branches: one.branches, side: one.side, panels: one.panels, resolved: one.resolved};
      const expect = {first: want.firstLevel, branches: want.branches, side: want.side, panels: want.panels, resolved: want.resolved.join(' ')};
      compared += 1;
      check(JSON.stringify(got) === JSON.stringify(expect), `matrix ${width} ${JSON.stringify(c)}`, {got, expect});
      for (const id of (one.resolved || '').split(' ').filter(Boolean)) reached.add(id);
      // One console line per element and rule.
      for (const id of (one.resolved || '').split(' ').filter(Boolean)) {
        const lines = infos.filter((line) => line.startsWith(`sf-menu#${one.id}: ${id},`));
        check(lines.length === 1, `matrix ${width} ${one.id} ${id} console.info once`, lines.length);
      }
    }
    await close(`matrix ${width}`);
  }
  // R2 and R3 are sf-admin-menu's (two panels): the units reach them on the
  // base; R14 needs a touch and is probe 10's.
  for (const id of MENU_RULES.filter((one) => !['R2', 'R3', 'R14'].includes(one))) check(reached.has(id), `matrix reaches ${id}`);
  runs.matrix = {compared, reached: [...reached].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))};
}

// 2-3. Overlay by mouse and keyboard.
async function overlay(theme, dir) {
  const {page, close} = await open(`/menu.html?fl=overlay&theme=${theme}&dir=${dir}`, {theme});
  const label = `overlay ${theme} ${dir}`;
  const box0 = await mainBox(page);
  const rail = await center(page, '#m [data-sf-menu-rail]');
  await page.mouse.move(rail.x + 400, rail.y);
  await watch(page, (id) => window.__readState(id).overlay, 'm');
  await arm(page, 200);
  await page.mouse.move(rail.x, rail.y);
  let s = await armed(page);
  check(!s.overlay, `${label}: closed at 200 ms of rest`, s);
  let t = await took(page);
  s = await state(page);
  check(s.overlay && inTime(t, 300), `${label}: open after 300 ms of rest (within ${TOLERANCE} ms)`, {...s, took: t.ms});
  await landed(page, '#m [data-sf-menu-overlay]');
  const top = await page.evaluate(() => {
    const layer = document.querySelector('#m [data-sf-menu-overlay]').getBoundingClientRect();
    const hit = document.elementFromPoint(layer.left + layer.width / 2, layer.top + 20);
    return Boolean(hit?.closest('[data-sf-menu-overlay]'));
  });
  check(top, `${label}: overlay topmost (elementFromPoint)`);
  check(await mainBox(page) === box0, `${label}: content box unchanged while open`);
  // Leave: closes after 150 ms.
  const away = dir === 'rtl' ? rail.x - 700 : rail.x + 700;
  await watch(page, (id) => !window.__readState(id).overlay, 'm');
  await arm(page, 60);
  await page.mouse.move(away, rail.y + 300);
  s = await armed(page);
  check(s.overlay, `${label}: still open 60 ms after leaving`, s);
  t = await took(page);
  s = await state(page);
  check(!s.overlay && inTime(t, 150), `${label}: closed after the 150 ms grace (within ${TOLERANCE} ms)`, {...s, took: t.ms});
  // A fast sweep opens nothing: read 450 ms after the last move, in the page.
  await arm(page, 450);
  await page.mouse.move(rail.x, rail.y - 40);
  await page.mouse.move(rail.x, rail.y + 40, {steps: 4});
  await page.mouse.move(away, rail.y + 300);
  s = await armed(page);
  check(!s.overlay, `${label}: a sweep under 300 ms opens nothing`, s);
  check(await mainBox(page) === box0, `${label}: content box unchanged after closing`);
  // Keyboard: Tab from the button before the column reaches the rail.
  await page.locator('#top').focus();
  await page.keyboard.press('Tab');
  s = await until(page, (one) => one.overlay && one.active === 'overlay');
  check(s.overlay && s.active === 'overlay', `${label}: focus into the rail opens the overlay and moves focus inside`, s);
  await page.keyboard.press('Escape');
  s = await until(page, (one) => !one.overlay && one.active === 'rail');
  check(!s.overlay && s.active === 'rail', `${label}: Escape closes and returns focus to the rail`, s);
  await arm(page, 300);
  await page.keyboard.press('Tab');
  s = await armed(page);
  check(!s.overlay, `${label}: no reopening until focus leaves the rail`, s);
  // Leave the rail and come back: it opens again; Tab out closes.
  await page.locator('#after').focus();
  await page.locator('#top').focus();
  await page.keyboard.press('Tab');
  s = await until(page, (one) => one.overlay);
  check(s.overlay, `${label}: focus back in opens it again`, s);
  for (let i = 0; i < 12 && (await state(page)).overlay; i++) await page.keyboard.press('Tab');
  s = await until(page, (one) => !one.overlay && !['overlay', 'rail'].includes(one.active));
  check(!s.overlay && !['overlay', 'rail'].includes(s.active), `${label}: Tab out of the menu closes it`, s);
  check(await page.evaluate(() => window.__shifts) === 0, `${label}: CLS 0`, await page.evaluate(() => window.__shiftSources));
  const ev = await events(page);
  check(ev.some((one) => one.name === 'sf-menu-toggle' && one.detail.layer === 'overlay' && one.detail.id === null && one.detail.open === true)
    && ev.some((one) => one.name === 'sf-menu-toggle' && one.detail.layer === 'overlay' && one.detail.open === false), `${label}: sf-menu-toggle layer overlay`, ev.slice(0, 3));
  await close(label);
}

// 4. Rail tooltips.
const tipRead = (selector) => {
  const row = selector ? document.querySelector(selector) : document.activeElement;
  const tip = document.getElementById(row?.getAttribute('data-tooltip') || '');
  return {shown: Boolean(tip && !tip.hidden), text: tip?.textContent?.trim() || ''};
};
// The tooltip keeps sf-tooltip's own timing (C59; standard menu-c436 section
// 7), which names no number for the menu. The bound is the one this probe had
// before the page clock (a read at 900 ms after the rest began); GB28 shows
// the name 556-586 ms after the last move.
const TIP_WITHIN = 900;
const pollPage = async (page, fn, arg, test, within = SOON) => {
  const end = Date.now() + within;
  for (;;) {
    const value = await page.evaluate(fn, arg);
    if (test(value) || Date.now() > end) return value;
    await page.waitForTimeout(25);
  }
};
async function tooltips(theme, dir) {
  const {page, close} = await open(`/menu.html?fl=rail&theme=${theme}&dir=${dir}&current=home`, {theme});
  const label = `tooltip ${theme} ${dir}`;
  const name = await page.evaluate(() => {
    const row = document.querySelector('#m [data-sf-menu-rail-root="orders"]');
    const badge = row.querySelector('.sf-badge');
    const icon = row.querySelector('.sf-menu-element-icon').getBoundingClientRect();
    const b = badge?.getBoundingClientRect();
    const text = row.textContent.replace(/\s+/gu, ' ');
    return {onIcon: Boolean(b && b.left < icon.right + 8 && b.right > icon.left), text};
  });
  check(name.onIcon, `${label}: the count stands on the icon`, name);
  check(/Заказы/u.test(name.text) && /12/u.test(name.text), `${label}: the name carries the count`, name.text);
  const at = await center(page, '#m [data-sf-menu-rail-root="files"], #m [data-sf-menu-link="files"]');
  await watch(page, (selector) => {
    const row = document.querySelector(selector);
    const tip = document.getElementById(row?.getAttribute('data-tooltip') || '');
    return Boolean(tip && !tip.hidden && /Файлы/u.test(tip.textContent));
  }, '#m [data-sf-menu-link="files"]');
  await page.mouse.move(at.x, at.y);
  const shown = await took(page);
  let tip = await page.evaluate(tipRead, '#m [data-sf-menu-link="files"]');
  check(tip.shown && /Файлы/u.test(tip.text) && shown.ms !== null && shown.ms <= TIP_WITHIN, `${label}: rest shows the name (within ${TIP_WITHIN} ms)`, {...tip, took: shown.ms});
  await page.keyboard.press('Escape');
  tip = await pollPage(page, tipRead, '#m [data-sf-menu-link="files"]', (one) => !one.shown);
  check(!tip.shown, `${label}: Escape hides it`, tip);
  await page.mouse.move(5, 880);
  await page.locator('#m [data-sf-menu-link="home"]').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  tip = await pollPage(page, tipRead, '', (one) => one.shown && /Главная/u.test(one.text));
  check(tip.shown && /Главная/u.test(tip.text), `${label}: keyboard focus shows the name`, tip);
  await close(label);
}

// 5. Flyout (rail only).
async function flyout(theme, dir) {
  const {page, close} = await open(`/menu.html?fl=rail&br=flyout&theme=${theme}&dir=${dir}`, {theme});
  const label = `flyout ${theme} ${dir}`;
  const box0 = await mainBox(page);
  const orders = await center(page, '#m [data-sf-menu-rail-root="orders"]');
  const people = await center(page, '#m [data-sf-menu-rail-root="people"]');
  await watch(page, (id) => window.__readState(id).flyout === 'orders', 'm');
  await arm(page, 150);
  await page.mouse.move(orders.x, orders.y);
  let s = await armed(page);
  check(s.flyout === '', `${label}: nothing at 150 ms`, s);
  let t = await took(page);
  s = await state(page);
  check(s.flyout === 'orders' && inTime(t, 300), `${label}: rest opens the root's flyout (300 ms, within ${TOLERANCE} ms)`, {...s, took: t.ms});
  await landed(page, '#m [data-sf-menu-flyout="orders"]');
  const group = await page.evaluate(() => {
    const panel = document.querySelector('#m [data-sf-menu-flyout="orders"]');
    const root = document.querySelector('#m [data-sf-menu-rail-root="orders"]').getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + 12);
    return {role: panel.getAttribute('role'), name: panel.getAttribute('aria-label'), beside: document.dir === 'rtl' ? box.right <= root.left + 1 : box.left >= root.right - 1, top: Boolean(hit?.closest('[data-sf-menu-flyout]')),
      first: panel.querySelector('a')?.getAttribute('href')};
  });
  check(group.role === 'group' && group.name === 'Заказы' && group.beside && group.top && group.first === '#orders', `${label}: a group named by its root, beside it, topmost, its page first`, group);
  await arm(page, 40);
  await page.mouse.move(people.x, people.y);
  s = await armed(page);
  check(s.flyout === 'people', `${label}: the neighbour root switches at once`, s);
  check(await mainBox(page) === box0, `${label}: content box unchanged`);
  await watch(page, (id) => window.__readState(id).flyout === '', 'm');
  await arm(page, 200);
  await page.mouse.move(dir === 'rtl' ? 10 : 1400, 800);
  s = await armed(page);
  check(s.flyout === 'people', `${label}: still open within the 300 ms grace`, s);
  t = await took(page);
  s = await state(page);
  check(s.flyout === '' && inTime(t, 300), `${label}: closes after the grace (300 ms, within ${TOLERANCE} ms)`, {...s, took: t.ms});
  // Keyboard.
  const inward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const outward = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  const rootFocus = () => document.activeElement?.dataset?.sfMenuRailRoot || '';
  await page.locator('#m [data-sf-menu-rail-root="orders"]').focus();
  await page.keyboard.press(inward);
  s = await until(page, (one) => one.flyout === 'orders' && one.active === 'flyout');
  check(s.flyout === 'orders' && s.active === 'flyout', `${label}: ${inward} opens it and moves focus to its first row`, s);
  await page.keyboard.press(outward);
  s = await until(page, (one) => one.flyout === '');
  const focusRoot = await pollPage(page, rootFocus, null, (one) => one === 'orders');
  check(s.flyout === '' && focusRoot === 'orders', `${label}: ${outward} closes it and returns focus to the root`, {s, focusRoot});
  await page.keyboard.press(inward);
  await until(page, (one) => one.flyout === 'orders');
  await page.keyboard.press('Escape');
  s = await until(page, (one) => one.flyout === '');
  const escapeRoot = await pollPage(page, rootFocus, null, (one) => one === 'orders');
  check(s.flyout === '' && escapeRoot === 'orders', `${label}: Escape closes it and returns focus`, {s, escapeRoot});
  // A press opens and a second press closes (the switch on and off), and off
  // stays off. The pair is recorded in the page: every change of the open
  // flyout (a MutationObserver) and every pointer event, on the page's clock.
  // The first press is a real click (it moves the pointer onto the root, which
  // starts the 300 ms rest); the second is a real down and up where the pointer
  // already is, as soon as the first press drew the flyout. Read from the
  // record: the flyout drawn after the first press; closed 100 ms after the
  // second; still closed 450 ms after it, past any rest. A pair whose second
  // press came 200 ms or more after the pointer arrived (the machine, not the
  // menu) is taken again, up to three times: within the rest window is where a
  // pending rest-open and a press meet.
  const peopleRoot = '#m [data-sf-menu-rail-root="people"]';
  const flyoutAt = (log, at) => log.filter(([t]) => t <= at).at(-1)?.[1] ?? '';
  let pair = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await page.mouse.move(dir === 'rtl' ? 10 : 1400, 800);
    await until(page, (one) => one.flyout === '');
    await page.evaluate(() => {
      const menu = document.getElementById('m');
      const now = () => menu.querySelector('[data-sf-menu-flyout]:not([hidden])')?.dataset.sfMenuFlyout || '';
      const record = window.__pair = {flyout: [[performance.now(), now()]], input: []};
      const observer = new MutationObserver(() => { const value = now(); if (value !== record.flyout.at(-1)[1]) record.flyout.push([performance.now(), value]); });
      observer.observe(menu, {subtree: true, attributes: true, childList: true, attributeFilter: ['hidden', 'data-sf-menu-flyout']});
      for (const name of ['pointerover', 'pointerdown', 'pointerup']) addEventListener(name, (event) => record.input.push([name, event.timeStamp, Boolean(event.target?.closest?.('[data-sf-menu-rail-root="people"]'))]), true);
    });
    await page.locator(peopleRoot).click();
    await page.waitForFunction(() => window.__pair.flyout.at(-1)[1] === 'people', null, {timeout: SOON, polling: 'raf'}).catch(() => {});
    await page.mouse.down();
    await page.mouse.up();
    const ended = await page.evaluate(() => performance.now());
    await page.waitForFunction((from) => performance.now() > from + 500, ended, {timeout: 20000, polling: 50});
    const record = await page.evaluate(() => window.__pair);
    const arrived = record.input.find(([name, , onRoot]) => name === 'pointerover' && onRoot)?.[1];
    const downs = record.input.filter(([name]) => name === 'pointerdown').map(([, at]) => at);
    const ups = record.input.filter(([name]) => name === 'pointerup').map(([, at]) => at);
    pair = {attempt, arrivedToSecond: arrived === undefined || downs[1] === undefined ? null : Math.round(downs[1] - arrived),
      afterFirst: flyoutAt(record.flyout, (downs[1] ?? Infinity) - 0.01), at100: flyoutAt(record.flyout, ups[1] + 100), at450: flyoutAt(record.flyout, ups[1] + 450),
      flyout: record.flyout.map(([at, value]) => [Math.round(at - (arrived ?? 0)), value])};
    if (pair.arrivedToSecond !== null && pair.arrivedToSecond < 200) break;
  }
  check(pair.afterFirst === 'people', `${label}: press opens`, pair);
  check(pair.at100 === '', `${label}: second press closes`, pair);
  check(pair.at450 === '', `${label}: off stays off (450 ms after the second press)`, pair);
  const ev = await events(page);
  check(ev.some((one) => one.name === 'sf-menu-toggle' && one.detail.layer === 'flyout' && one.detail.id === 'orders'), `${label}: sf-menu-toggle layer flyout with the root id`);
  check(await page.evaluate(() => window.__shifts) === 0, `${label}: CLS 0`);
  await close(label);
  // R8: flyout written on expanded and overlay is inline.
  for (const fl of ['expanded', 'overlay']) {
    const one = await open(`/menu.html?fl=${fl}&br=flyout`);
    const st = await state(one.page);
    check(st.branches === 'inline' && st.resolved.split(' ').includes('R8'), `flyout R8 ${fl}`, st);
    await one.close(`flyout R8 ${fl}`);
  }
}

// 6. Drill.
async function drill() {
  const {page, close} = await open('/menu.html?fl=expanded&br=drill&current=home');
  const label = 'drill';
  await page.locator('#m [data-sf-menu-drill="orders"]').focus();
  const onBack = () => Boolean(document.activeElement?.hasAttribute('data-sf-menu-back'));
  const onRoot = () => document.activeElement?.dataset?.sfMenuDrill || '';
  await page.keyboard.press('Enter');
  let back = await pollPage(page, onBack, null, Boolean);
  check(back, `${label}: Enter goes in, focus on «Назад»`);
  await page.keyboard.press('Enter');
  check(await pollPage(page, onRoot, null, (one) => one === 'orders') === 'orders', `${label}: «Назад» returns to the root`);
  await page.keyboard.press('Space');
  await pollPage(page, onBack, null, Boolean);
  await page.keyboard.press('Escape');
  check(await pollPage(page, onRoot, null, (one) => one === 'orders') === 'orders', `${label}: Escape returns to the root`);
  await page.keyboard.press('Enter');
  await pollPage(page, onBack, null, Boolean);
  await page.keyboard.press('ArrowLeft');
  check(await pollPage(page, onRoot, null, (one) => one === 'orders') === 'orders', `${label}: ArrowLeft returns to the root`);
  back = await page.evaluate(() => Boolean(document.querySelector('#m [data-sf-menu-back]')));
  check(!back, `${label}: back at the roots`);
  await close(label);
}

// 7. Cmd/Ctrl+B and the pin button; memory.
async function shortcut() {
  const toggles = {expanded: 'rail', rail: 'expanded', overlay: 'expanded'};
  for (const [fl, other] of Object.entries(toggles)) for (const key of [META, 'Control+b']) {
    const {page, close} = await open(`/menu.html?fl=${fl}`);
    const label = `shortcut ${fl} ${key}`;
    await page.locator('#main p').click();
    await page.keyboard.press(key);
    let s = await until(page, (one) => one.first === other && one.collapsed === 'true' && one.pin === 'true');
    check(s.first === other && s.collapsed === 'true' && s.pin === 'true', `${label}: on`, s);
    await page.keyboard.press(key);
    s = await until(page, (one) => one.first === fl && one.collapsed === 'false' && one.pin === 'false');
    check(s.first === fl && s.collapsed === 'false' && s.pin === 'false', `${label}: off`, s);
    const ev = await events(page);
    check(ev.filter((one) => one.name === 'sf-menu-layout' && one.detail.source === 'user').length === 2, `${label}: sf-menu-layout source user twice`, ev.filter((one) => one.name === 'sf-menu-layout'));
    // Pin button.
    await page.locator('#m [data-sf-menu-pin]').click();
    s = await until(page, (one) => one.first === other && one.pin === 'true');
    check(s.first === other && s.pin === 'true', `${label}: pin on`, s);
    await page.locator('#m [data-sf-menu-pin]').click();
    s = await until(page, (one) => one.first === fl && one.pin === 'false');
    check(s.first === fl && s.pin === 'false', `${label}: pin off`, s);
    // In text fields it is bold, not the menu.
    for (const field of ['#field', '#area', '#editable']) {
      await page.locator(field).click();
      await page.keyboard.press(key);
      await page.waitForTimeout(80);
      check((await state(page)).collapsed === 'false', `${label}: ignored in ${field}`);
    }
    await close(label);
  }
  // Memory with remember; without it nothing is kept.
  {
    const {page, context, close} = await open('/menu.html?fl=expanded&remember=c436');
    await page.locator('#main p').click();
    await page.keyboard.press(META);
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('m')?.hasAttribute('data-first-level'));
    const s = await state(page);
    check(s.first === 'rail' && s.collapsed === 'true', 'memory: survives a reload with remember', s);
    const kept = await page.evaluate(() => localStorage.getItem('sf-pref:sf-menu/c436'));
    check(kept === JSON.stringify({v: 1, collapsed: true, from: 'expanded'}), 'memory: {v, collapsed, from} under sf-menu/<remember>', kept);
    void context;
    await close('memory remember');
  }
  {
    const {page, close} = await open('/menu.html?fl=expanded');
    await page.locator('#main p').click();
    await page.keyboard.press(META);
    await page.waitForTimeout(600);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('m')?.hasAttribute('data-first-level'));
    check((await state(page)).collapsed === 'false', 'memory: nothing kept without remember');
    await close('memory none');
  }
  {
    const {page, close} = await open('/menu.html?fl=expanded&remember=c436b', {storage: {'sf-pref:sf-menu/c436b': JSON.stringify({v: 1, collapsed: true, from: 'rail'})}});
    check((await state(page)).collapsed === 'false', 'memory: a kept value with another from is dropped');
    await close('memory from');
  }
  // Two menus: only the first reacts.
  {
    const {page, close} = await open('/menu.html?fl=expanded&two=1');
    await page.locator('#main p').click();
    await page.keyboard.press(META);
    const a = await until(page, (one) => one.collapsed === 'true', 'm');
    const b = await state(page, 'm2');
    check(a.collapsed === 'true' && b.collapsed === 'false', 'two menus: only one reacts', {a, b});
    await close('two menus');
  }
  // First paint with a kept preference: the first drawn frame is the kept view.
  {
    const {page, close} = await open('/menu.html?fl=expanded&remember=c436c', {storage: {'sf-pref:sf-menu/c436c': JSON.stringify({v: 1, collapsed: true, from: 'expanded'})}});
    const firsts = await page.evaluate(() => window.__firstDrawn || null);
    check((await state(page)).first === 'rail', 'memory: kept view drawn', firsts);
    await close('memory first paint');
  }
}

// 8. Phone 390: the drawer.
async function phone(theme, dir, side) {
  const {page, close} = await open(`/menu.html?fl=rail&br=flyout&theme=${theme}&dir=${dir}${side ? `&side=${side}` : ''}`, {width: 390, height: 844, theme});
  const label = `phone ${theme} ${dir} ${side || 'start'}`;
  let s = await state(page);
  check(s.first === 'drawer' && s.branches === 'drill', `${label}: a drawer, flyout becomes drill`, s);
  const button = '#m [data-sf-menu-panel-toggle]';
  await page.locator(button).click();
  s = await until(page, (one) => one.drawer && one.active === 'drawer');
  await page.waitForTimeout(400);
  const edge = await page.evaluate(() => {
    const panel = document.querySelector('#m .sf-smart-menu-drawer-panel').getBoundingClientRect();
    return {left: Math.round(panel.left), right: Math.round(window.innerWidth - panel.right)};
  });
  const atLeft = (side === 'end') === (dir === 'rtl');
  check(s.drawer && s.active === 'drawer' && (atLeft ? edge.left === 0 : edge.right === 0), `${label}: «Меню» opens the drawer from the side edge, focus in`, {s, edge});
  check(await page.evaluate(() => document.querySelector('#m [data-sf-menu-panel-toggle]').getAttribute('aria-expanded')) === 'true', `${label}: aria-expanded on`);
  const onToggle = () => Boolean(document.activeElement?.hasAttribute('data-sf-menu-panel-toggle'));
  await page.keyboard.press('Escape');
  s = await until(page, (one) => !one.drawer);
  check(!s.drawer && await pollPage(page, onToggle, null, Boolean), `${label}: Escape closes, focus back on «Меню»`, s);
  check(await page.evaluate(() => document.querySelector('#m [data-sf-menu-panel-toggle]').getAttribute('aria-expanded')) === 'false', `${label}: aria-expanded off`);
  await page.locator(button).click();
  await until(page, (one) => one.drawer);
  await page.waitForTimeout(400);
  await page.mouse.click(atLeft ? 380 : 10, 400);
  s = await until(page, (one) => !one.drawer);
  check(!s.drawer && await pollPage(page, onToggle, null, Boolean), `${label}: the scrim closes it, focus back`, s);
  await page.locator(button).click();
  await until(page, (one) => one.drawer);
  await page.waitForTimeout(400);
  await page.locator('#m [data-sf-menu-drawer] [data-sf-menu-link="home"]').click();
  s = await until(page, (one) => !one.drawer);
  check(!s.drawer && await pollPage(page, () => location.hash, null, (one) => one === '#home') === '#home', `${label}: a followed link closes it`, s);
  // Drill inside the drawer.
  const inside = () => Boolean(document.querySelector('#m [data-sf-menu-drawer] [data-sf-menu-back]'));
  await page.locator(button).click();
  await until(page, (one) => one.drawer);
  await page.waitForTimeout(400);
  await page.locator('#m [data-sf-menu-drawer] [data-sf-menu-drill="orders"]').click();
  check(await pollPage(page, inside, null, Boolean), `${label}: a root goes inside`);
  await page.keyboard.press('Escape');
  const outside = await pollPage(page, inside, null, (one) => !one);
  s = await state(page);
  check(s.drawer && !outside, `${label}: Escape in a drill returns, the drawer stays`, s);
  await page.keyboard.press('Escape');
  await until(page, (one) => !one.drawer);
  const ev = await events(page);
  check(ev.some((one) => one.name === 'sf-menu-toggle' && one.detail.layer === 'drawer' && one.detail.id === null), `${label}: sf-menu-toggle layer drawer`);
  const answer = await page.evaluate(() => document.getElementById('m').toggleCollapsed());
  check(answer.outcome === 'refused' && answer.reason === 'drawer', `${label}: toggleCollapsed refused on a phone`, answer);
  await close(label);
  // collapse none keeps the column on a phone (resolved ambiguity 1).
  const none = await open('/menu.html?collapse=none', {width: 390, height: 844});
  s = await state(none.page);
  check(s.first === 'expanded', 'phone: collapse none keeps the column', s);
  await none.close('phone collapse none');
}

// 9. Tablet and the exact breakpoints.
async function tablet() {
  for (const [width, auto, none] of [[1024, 'overlay', 'expanded'], [768, 'overlay', 'expanded'], [703, 'drawer', 'drawer'], [704, 'overlay', 'expanded'], [1151, 'overlay', 'expanded'], [1152, 'expanded', 'expanded']]) {
    for (const [adapt, want] of [['auto', auto], ['none', none]]) {
      const {page, close} = await open(`/menu.html?fl=expanded&adapt=${adapt}`, {width});
      const s = await state(page);
      check(s.first === want, `tablet ${width} adapt ${adapt}`, s);
      await close(`tablet ${width} ${adapt}`);
    }
  }
  // The step crossed live fires sf-menu-layout source adapt.
  const {page, close} = await open('/menu.html?fl=expanded');
  await events(page);
  await page.setViewportSize({width: 1024, height: 900});
  await pollPage(page, () => window.__events.some((one) => one.name === 'sf-menu-layout' && one.detail.source === 'adapt'), null, Boolean);
  const ev = await events(page);
  check(ev.some((one) => one.name === 'sf-menu-layout' && one.detail.source === 'adapt' && one.detail.firstLevel === 'overlay'), 'tablet: sf-menu-layout adapt on the step', ev.filter((one) => one.name === 'sf-menu-layout'));
  await close('tablet step');
}

// 10. Touch.
async function touch() {
  const {page, close} = await open('/menu.html?fl=overlay', {width: 1024, touch: true});
  const label = 'touch';
  const files = await center(page, '#m [data-sf-menu-link="files"]');
  await page.touchscreen.tap(files.x, files.y);
  await pollPage(page, () => location.hash, null, (one) => one === '#files');
  await page.waitForTimeout(300);
  let s = await state(page);
  check(!s.overlay && await page.evaluate(() => location.hash) === '#files', `${label}: a tap on a page root navigates, no overlay`, s);
  check(s.first === 'rail' && s.resolved.split(' ').includes('R14'), `${label}: the overlay acts as the rail (R14)`, s);
  const orders = await center(page, '#m [data-sf-menu-rail-root="orders"]');
  await page.touchscreen.tap(orders.x, orders.y);
  s = await until(page, (one) => one.flyout === 'orders');
  await page.waitForTimeout(300);
  s = await state(page);
  check(s.flyout === 'orders' && !s.overlay, `${label}: a tap on a root with children opens its flyout`, s);
  await page.touchscreen.tap(orders.x, orders.y);
  s = await until(page, (one) => one.flyout === '');
  check(s.flyout === '', `${label}: a second tap closes it`, s);
  const pin = await center(page, '#m [data-sf-menu-pin]');
  await page.touchscreen.tap(pin.x, pin.y);
  s = await until(page, (one) => one.pin === 'true' && one.first === 'expanded');
  check(s.pin === 'true' && s.first === 'expanded', `${label}: the pin button by tap: on`, s);
  await page.waitForTimeout(300);
  const pin2 = await center(page, '#m [data-sf-menu-pin]');
  await page.touchscreen.tap(pin2.x, pin2.y);
  s = await until(page, (one) => one.pin === 'false');
  check(s.pin === 'false', `${label}: the pin button by tap: off`, s);
  const rows = await page.evaluate(() => Math.min(...[...document.querySelectorAll('#m [data-sf-menu-rail] .sf-menu-element')].map((row) => row.getBoundingClientRect().height)));
  runs.touchRow = rows;
  check(rows >= 44, `${label}: rows at least 44 px under touch`, rows);
  await close(label);
}

// 11. First paint: the printed markup's in-flow box equals the live one.
async function firstPaint() {
  for (const example of ['view-expanded', 'view-overlay', 'view-rail', 'view-drawer']) {
    for (const width of [1440, 1024, 390]) {
      const ctx = await browser.newContext({viewport: {width, height: 900}});
      const page = await ctx.newPage();
      await page.goto(`${base}/static.html?example=${example}`);
      await page.waitForTimeout(400);
      const printed = await page.evaluate(() => {
        const nav = document.querySelector('#col nav');
        const box = nav.getBoundingClientRect();
        return {w: Math.round(box.width), h: Math.round(box.height), main: Math.round(document.getElementById('main').getBoundingClientRect().left)};
      });
      await page.goto(`${base}/static.html?example=${example}&script=1`);
      await page.waitForFunction(() => document.querySelector('#col sf-menu > nav:not([data-sf-static])'), null, {timeout: 20000});
      await page.waitForTimeout(400);
      const live = await page.evaluate(() => {
        const nav = document.querySelector('#col sf-menu > nav');
        const box = nav.getBoundingClientRect();
        return {w: Math.round(box.width), h: Math.round(box.height), main: Math.round(document.getElementById('main').getBoundingClientRect().left), shifts: window.__shifts};
      });
      check(Math.abs(printed.w - live.w) <= 1 && Math.abs(printed.main - live.main) <= 1, `first paint ${example} ${width}: printed box = live box`, {printed, live});
      check(live.shifts === 0, `first paint ${example} ${width}: CLS 0`, live.shifts);
      runs[`fp-${example}-${width}`] = {printed, live};
      await ctx.close();
    }
  }
}

// 12. Reduced motion.
async function reduced() {
  const {page, close} = await open('/menu.html?fl=overlay', {reduced: true});
  const rail = await center(page, '#m [data-sf-menu-rail]');
  await watch(page, (id) => window.__readState(id).overlay, 'm');
  await arm(page, 200);
  await page.mouse.move(rail.x, rail.y);
  const early = await armed(page);
  check(!early.overlay, 'reduced: the timing stays (closed at 200 ms)', early);
  const t = await took(page);
  check(inTime(t, 300), `reduced: the timing stays (open at 300 ms, within ${TOLERANCE} ms)`, t);
  const anim = await page.evaluate(() => {
    const layer = document.querySelector('#m [data-sf-menu-overlay]:not([hidden])');
    return layer ? getComputedStyle(layer).animationName : 'closed';
  });
  check(anim === 'none', 'reduced: the overlay appears without the grow', anim);
  await close('reduced');
}

// 13. Legacy appearance="rail".
async function legacy() {
  const {page, close} = await open('/menu.html?ap=rail');
  const s = await state(page);
  check(s.first === 'rail' && s.branches === 'flyout', 'legacy: appearance rail draws first-level rail with flyouts', s);
  await page.locator('#m [data-sf-menu-rail-root="orders"]').click();
  const opened = await until(page, (one) => one.flyout === 'orders');
  check(opened.flyout === 'orders', 'legacy: a branch opens as a flyout', opened);
  const notes = await page.evaluate(() => (globalThis.SF?.deprecations?.list?.() || []).filter((note) => note.component === 'sf-menu' && note.attribute === 'appearance' && note.from === 'rail'));
  check(notes.length === 1 && notes[0].count === 1, 'legacy: the deprecation is noted once', notes);
  await close('legacy');
}

// 14. Events and the method.
async function api() {
  const {page, close} = await open('/menu.html?fl=expanded');
  const ev0 = await events(page);
  check(!ev0.some((one) => one.name === 'sf-menu-layout'), 'events: no sf-menu-layout for the first drawing', ev0);
  const answer = await page.evaluate(() => document.getElementById('m').toggleCollapsed());
  await pollPage(page, () => window.__events.some((one) => one.name === 'sf-menu-layout' && one.detail.source === 'method'), null, Boolean);
  const ev = await events(page);
  check(answer.outcome === 'applied' && ev.some((one) => one.name === 'sf-menu-layout' && one.detail.source === 'method' && one.detail.firstLevel === 'rail' && one.detail.collapsed === true), 'events: toggleCollapsed applied, sf-menu-layout method', {answer, ev});
  await page.evaluate(() => document.getElementById('m').toggleCollapsed());
  await page.locator('#m [data-sf-menu-pin]').click();
  await pollPage(page, () => window.__events.some((one) => one.name === 'sf-menu-layout' && one.detail.source === 'user'), null, Boolean);
  const ev2 = await events(page);
  check(ev2.some((one) => one.name === 'sf-menu-layout' && one.detail.source === 'user'), 'events: the pin button fires sf-menu-layout user', ev2);
  await close('events');
}

// Header plus menu at 390: one drawer, the header's (resolved ambiguity 3).
async function header() {
  for (let load = 1; load <= LOADS; load++) {
    const {page, close} = await open('/header.html', {width: 390, height: 844});
    const label = `header+menu 390 load ${load}`;
    const before = await state(page, 'hm');
    check(before.first !== 'drawer', `${label}: the hosted menu is no drawer of its own`, before);
    const button = page.locator('#h .sf-site-header-menu-button button, #h .sf-site-header-menu-button').first();
    await button.click();
    await pollPage(page, () => document.getElementById('h').hasAttribute('data-open'), null, Boolean);
    await page.waitForTimeout(500);
    const open1 = await page.evaluate(() => ({
      header: document.getElementById('h').hasAttribute('data-open'),
      menuDrawers: document.querySelectorAll('#hm [data-sf-menu-drawer]').length,
      menuButtons: [...document.querySelectorAll('#hm [data-sf-menu-panel-toggle]')].filter((node) => node.getClientRects().length).length,
      links: [...document.querySelectorAll('#hm a[data-sf-menu-link]')].filter((node) => node.getClientRects().length).length,
      first: document.getElementById('hm').getAttribute('data-first-level'),
    }));
    check(open1.header && open1.menuDrawers === 0 && open1.menuButtons === 0 && open1.links >= 2 && open1.first !== 'drawer', `${label}: the header's drawer hosts the menu, no second drawer`, open1);
    await page.keyboard.press('Escape');
    check(!(await pollPage(page, () => document.getElementById('h').hasAttribute('data-open'), null, (one) => !one)), `${label}: Escape closes the header drawer`);
    await close(label);
  }
}

try {
  if (wanted('matrix')) await matrix();
  for (let load = 1; load <= LOADS; load++) {
    for (const theme of ['light', 'dark']) for (const dir of ['ltr', 'rtl']) {
      if (wanted('overlay')) await overlay(theme, dir);
      if (wanted('tooltips')) await tooltips(theme, dir);
      if (wanted('flyout')) await flyout(theme, dir);
      if (wanted('phone')) await phone(theme, dir, load === 2 ? 'end' : '');
    }
    if (wanted('drill')) await drill();
    if (wanted('shortcut')) await shortcut();
    if (wanted('tablet')) await tablet();
    if (wanted('touch')) await touch();
    if (wanted('reduced')) await reduced();
    if (wanted('legacy')) await legacy();
    if (wanted('api')) await api();
  }
  if (wanted('first-paint')) await firstPaint();
  if (wanted('header')) await header();
} catch (error) {
  failures.push(`crash: ${error.stack || error.message}`);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({runs}, null, 0).slice(0, 4000));
for (const failure of failures.slice(0, 80)) console.log(`FAIL ${failure}`);
console.log(failures.length ? `menu-universal-c436: ${failures.length} failure(s), ${counts.pass} pass` : `menu-universal-c436: ok, ${counts.pass} pass`);
process.exit(failures.length ? 1 : 0);
