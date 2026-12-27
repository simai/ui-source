#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [loads] [--report]
//
// sf-header-site 1.18.0 on the built bytes (owner decision q-cc03c96cb8,
// 2026-12-26, «лишнее в меню»): a collapsed bar is one line, what does not fit
// stands in the panel of its menu button. On 1.17.1 the reader shapes at
// 320-390 are red (the page wider than the screen).
//
// The bar is Larena's documentation header (collapse md, fit). Shapes:
//   larena     one page wrapper: search (shrink="icon"), reading settings, a
//              name and «Выйти», a form's submit; Larena's own logo markup
//   shared     the larena wrapper with the language in it: search stays in the
//              bar, the language stands in the panel, and in its own place of
//              the wrapper when the bar is wide
//   finder     sf-search whose button has another glyph, in a crowd: it stays
//   nameless   the larena wrapper with two icons without a name: they stay,
//              the menu button is whole on the screen, both sides
//   direct     every tool its own slotted node, with the language, a name of 40
//   content    a name, a link in words, a link with a picture; no search
//   hidden     the name hidden by the page's own class: it stays hidden
//   crowd      search, four plain icons, a pressed one and a profile that opens
//              its own menu, in one wrapper
//   nonav      the crowd with no nav, collapse auto
//   plain      the larena shape with collapse md and no fit
// Each at 320, 360, 390, 768 and 1440, ltr and rtl, text at 100% and 200%, the
// light and the real dark theme (the runtime's own, checked by the ground):
//   - the page is not wider than the screen, the bar is one line (its height is
//     its control and padding), nothing lies over anything or leaves the screen
//     (what cannot leave and is wider than the bar scrolls beside the menu);
//   - the logo is drawn whole or not at all; a cut name has room for a letter;
//   - the order: a name leaves only after the logo, a control only after the
//     name; menu and search always stand in the bar;
//   - every control not in the bar has a named row in the opened panel; the
//     keyboard reaches each action in the bar or the panel, and Enter on a row
//     answers as the control does; a cut or gone name is there whole, a hidden
//     logo is there as a link; the panel does not scroll sideways;
//   - the console is clean.
// Then: the first paint (no frame wider than the screen, no shift above the
// budget), the screen turned with the panel open (320x800 to 800x320 and back,
// and to 1440, where it closes), focus on a control that leaves, a profile
// chosen in the panel (it stands in the bar with its menu open and named).
import {createServer} from 'node:http';
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const LOADS = Number(process.argv.slice(3).find((value) => /^\d+$/u.test(value)) || 3);
const reportOnly = process.argv.includes('--report');
const only = process.argv.find((value) => value.startsWith('--only='))?.slice(7).split(',');
const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const WIDTHS = [320, 360, 390, 768, 1440];
const NAME = 'Константинопольская Александра Викторовна'.slice(0, 40);
const SHIFT_BUDGET = 0.015;

const logo = `<img alt="Larena" width="140" height="32" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="32"><rect width="140" height="32" rx="4" fill="#2563eb"/></svg>')}">`;
const search = (slot = '') => `<sf-button data-act="search" ${slot} size="1" appearance="outline" scheme="on-surface" icon-start="search" text="Поиск" shrink="icon"></sf-button>`;
const language = (slot = '') => `<sf-language ${slot} languages="ru en" mode="menu" size="1" value="ru" apply="none" shrink="code" label="Язык"></sf-language>`;
const settings = (slot = '') => `<sf-button-icon data-act="settings" ${slot} size="1" icon="tune" appearance="ghost" scheme="on-surface" aria-label="Настройки чтения"></sf-button-icon>`;
const signOut = (slot = '') => `<form ${slot} method="post" action="#out"><input type="hidden" name="_token" value="probe"><sf-button data-act="out" native-type="submit" text="Выйти" appearance="ghost" scheme="on-surface"></sf-button></form>`;
const reader = (cls = '', name = NAME) => `<div class="flex flex-wrap items-cross-center gap-1"><span class="page-name ${cls}" title="${name}">${name}</span>${signOut()}</div>`;
const wrap = (inner) => `<div slot="tools" class="flex items-cross-center gap-1/3">${inner}</div>`;
const plain = (act, glyph, name, more = '') => `<sf-button-icon data-act="${act}" size="1" icon="${glyph}" appearance="ghost" scheme="on-surface" aria-label="${name}" ${more}></sf-button-icon>`;
const nameless = (act) => `<sf-button-icon data-act="${act}" size="1" icon="tune" appearance="ghost" scheme="on-surface"></sf-button-icon>`;
const PROFILE = `<button type="button" class="page-profile" data-act="profile" aria-haspopup="menu" aria-expanded="false" aria-label="Профиль" style="inline-size:36px;block-size:36px;flex:none">АК</button>`;
const larenaLogo = logo.replace('<img ', '<img class="max-w-full object-contain" ');
const crowd = wrap(search() + plain('help', 'help', 'Справка') + plain('bell', 'notifications', 'Уведомления') + plain('mark', 'bookmark', 'Закладки', 'pressed="true"') + plain('settings', 'tune', 'Настройки чтения') + plain('mail', 'mail', 'Почта') + PROFILE);
const CROWD = ['search', 'help', 'bell', 'mark', 'settings', 'mail', 'profile'];
const SHAPES = {
  larena: {tools: wrap(search() + settings() + reader('', 'Александра Викторовна')), acts: ['search', 'settings', 'out'], name: 'Александра Викторовна', logo: larenaLogo},
  shared: {tools: wrap(search() + language() + settings() + reader('', 'Александра Викторовна')), acts: ['search', 'settings', 'out'], name: 'Александра Викторовна', logo: larenaLogo, language: true},
  finder: {tools: crowd.replace(search(), `<sf-search shortcut="">${plain('search', 'explore', 'Найти')}</sf-search>`), acts: CROWD},
  nameless: {tools: wrap(search() + nameless('one') + nameless('two') + reader('', 'Александра Викторовна')), acts: ['search', 'one', 'two', 'out'], name: 'Александра Викторовна', attrs: 'collapse="md" fit menu-placement="inline-end"', fixed: true},
  direct: {tools: search('slot="tools"') + language('slot="tools"') + settings('slot="tools"') + `<span slot="tools" class="page-name" title="${NAME}">${NAME}</span>` + signOut('slot="tools"'), acts: ['search', 'settings', 'out'], name: NAME},
  content: {tools: `<span slot="tools" class="page-name">${NAME}</span><a slot="tools" data-act="words" href="#account">Личный кабинет читателя</a><a slot="tools" data-act="picture" href="#help" aria-label="Справка"><svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg></a>`, acts: ['words', 'picture'], name: NAME},
  hidden: {tools: wrap(search() + settings() + reader('hidden')), acts: ['search', 'settings', 'out'], hidden: true},
  crowd: {tools: crowd, acts: CROWD},
  nonav: {tools: crowd, acts: CROWD, nonav: true, attrs: 'collapse="auto"'},
  plain: {tools: wrap(search() + settings() + reader('', 'Александра Викторовна')), acts: ['search', 'settings', 'out'], name: 'Александра Викторовна', attrs: 'collapse="md"'},
};
const NAMES = {search: 'Поиск', settings: 'Настройки чтения', out: 'Выйти', words: 'Личный кабинет читателя', picture: 'Справка', help: 'Справка', bell: 'Уведомления', mark: 'Закладки', mail: 'Почта', profile: 'Профиль'};

const page = ({shape, dir, scale, theme}) => `<!doctype html><html lang="ru" dir="${dir}" class="${theme}"${scale === 200 ? ' data-sf-text-scale="200"' : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false},theme:false,themeDefault:'${theme === 'theme-dark' ? 'dark' : 'light'}'};window.__shift=0;window.__wide=0;window.__said=[];
new PerformanceObserver((list)=>{for(const entry of list.getEntries())if(!entry.hadRecentInput)window.__shift+=entry.value;}).observe({type:'layout-shift',buffered:true});
(function frame(){const root=document.documentElement;window.__wide=Math.max(window.__wide,root.scrollWidth-root.clientWidth);requestAnimationFrame(frame);})();
document.addEventListener('submit',(event)=>{event.preventDefault();window.__said.push('out');});
document.addEventListener('click',(event)=>{const act=event.target.closest?.('[data-act]')?.dataset.act;if(!act||act==='out')return;window.__said.push(act);if(event.target.closest('a'))event.preventDefault();if(act==='profile')event.target.closest('button').setAttribute('aria-expanded','true');});</script>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script src="/distr/core/js/core.js"></script></head><body class="bg-surface">
<sf-header-site id="h" ${SHAPES[shape].attrs ?? 'collapse="md" fit'} label="Навигация">
<div slot="brand" class="flex items-cross-center gap-1"><a href="#home">${SHAPES[shape].logo ?? logo}</a></div>
${SHAPES[shape].nonav ? '' : `<sf-menu orientation="horizontal" overflow="more" collapse="none" appearance="navigation" aria-label="Главное"><ul><li><a href="#a">Руководство</a></li><li><a href="#b">Компоненты</a></li></ul></sf-menu>`}
${SHAPES[shape].tools}
</sf-header-site>
<main><p>Страница</p></main></body></html>`;

const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2'};
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://probe');
  const path = decodeURIComponent(url.pathname);
  if (path === '/favicon.ico') {
    response.writeHead(204);
    return response.end();
  }
  if (path === '/page') {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(page({shape: url.searchParams.get('shape'), dir: url.searchParams.get('dir'), scale: Number(url.searchParams.get('scale')), theme: url.searchParams.get('theme')}));
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) {
    response.writeHead(404);
    return response.end();
  }
  const type = types[extname(file)] ?? 'application/octet-stream';
  response.writeHead(200, {'content-type': /^(text|application\/json)/u.test(type) ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*'});
  return response.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const origin = `http://127.0.0.1:${server.address().port}`;

// Whether the whole control stands in the row's window: after a swipe over it
// towards the end it leaves by, and after Tab has reached it.
const inSight = (tab, act) => tab.evaluate((name) => {
  const control = document.querySelector(`#h :is(button, a)[data-act="${name}"]`).getBoundingClientRect();
  const window_ = document.querySelector('#h .sf-site-header-row > .sf-site-header-tools').getBoundingClientRect();
  const {clientWidth} = document.documentElement;
  return {whole: control.left >= Math.max(0, window_.left) - 0.5 && control.right <= Math.min(clientWidth, window_.right) + 0.5,
    focused: document.activeElement?.closest?.('[data-act]')?.getAttribute('data-act') === name || document.activeElement?.getAttribute?.('data-act') === name,
    x: (Math.max(control.left, window_.left) + Math.min(control.right, window_.right)) / 2, y: (control.top + control.bottom) / 2, start: control.left < window_.left};
}, act);
const reach = async (tab, act) => {
  const before = await inSight(tab, act);
  const session = await tab.context().newCDPSession(tab);
  await session.send('Input.synthesizeScrollGesture', {x: before.x, y: before.y, xDistance: before.start ? 80 : -80, yDistance: 0, gestureSourceType: 'touch', speed: 400});
  await settle(tab);
  const touch = (await inSight(tab, act)).whole;
  await tab.evaluate(() => { document.querySelector('#h .sf-site-header-row > .sf-site-header-tools').scrollLeft = 0; document.activeElement?.blur?.(); });
  let key = false;
  for (let step = 0; step < 12 && !key; step += 1) {
    await tab.keyboard.press('Tab');
    await settle(tab);
    const now = await inSight(tab, act);
    if (now.focused) { key = now.whole; break; }
  }
  await tab.evaluate(() => { document.querySelector('#h .sf-site-header-row > .sf-site-header-tools').scrollLeft = 0; document.activeElement?.blur?.(); });
  return {touch, key};
};

const measure = (tab) => tab.evaluate(() => {
  const root = document.documentElement;
  const round = (value) => Math.round(value * 10) / 10;
  const box = (element) => {
    const rect = element?.getBoundingClientRect();
    return rect && rect.width && rect.height ? {l: round(rect.left), r: round(rect.right), t: round(rect.top), b: round(rect.bottom), w: round(rect.width)} : null;
  };
  const bar = document.querySelector('#h .sf-site-header-row');
  // What cannot leave is wider than the bar: the tools scroll beside the menu.
  const tools = bar.querySelector(':scope > .sf-site-header-tools');
  const scrolls = bar.classList.contains('sf-site-header-row--over') && getComputedStyle(tools).overflowX === 'auto' && tools.scrollWidth > tools.clientWidth && box(tools).l >= -0.5 && box(tools).r <= document.documentElement.clientWidth + 0.5;
  const style = getComputedStyle(bar);
  const all = [...bar.querySelectorAll('.sf-site-header-tools :is(button, a)[data-act]')].map((element) => ({act: element.dataset.act, box: box(element)}));
  const menu = document.querySelector('#h .sf-site-header-menu-button > button');
  const name = document.querySelector('#h .page-name');
  const tallest = Math.max(0, ...[menu, ...bar.querySelectorAll('.sf-site-header-tools :is(button, a), .sf-site-header-brand img')].map((element) => element?.getBoundingClientRect().height ?? 0));
  return {
    sideways: root.scrollWidth - root.clientWidth, width: root.clientWidth, scrolls, shift: window.__shift, wide: window.__wide,
    dark: getComputedStyle(document.querySelector('#h .sf-site-header')).backgroundColor,
    collapsed: Boolean(box(menu)), menu: box(menu), logo: box(document.querySelector('#h .sf-site-header-brand img')),
    controls: all.filter((one) => one.box), gone: all.filter((one) => !one.box).map((one) => one.act),
    height: round(bar.getBoundingClientRect().height), line: round(Math.max(parseFloat(style.minHeight) || 0, tallest + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom))),
    name: name ? {box: box(name), cut: name.scrollWidth > name.clientWidth + 1} : null,
  };
});
const panelRows = (tab) => tab.evaluate(() => {
  const panel = document.querySelector('#h .sf-site-header-panel');
  return {
    over: panel.scrollWidth - panel.clientWidth, open: panel.getClientRects().length > 0,
    group: panel.querySelector('.sf-site-header-moved')?.getAttribute('aria-label') ?? '',
    words: [...panel.querySelectorAll('.sf-site-header-moved-words')].map((element) => element.textContent.trim()),
    rows: [...panel.querySelectorAll('.sf-site-header-moved-row > :is(button, a)')].map((element) => ({name: (element.getAttribute('aria-label') || element.querySelector('.sf-button-text-container')?.textContent || element.textContent).trim(), link: element.localName === 'a', pressed: element.getAttribute('aria-pressed')})),
    inside: panel.contains(document.activeElement),
  };
});
const settle = (tab) => tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100)))));
const active = (tab) => tab.evaluate(() => {
  const element = document.activeElement;
  const row = element?.closest('.sf-site-header-moved-row');
  return {act: element?.closest('[data-act]')?.dataset.act ?? null, row: row ? (element.getAttribute('aria-label') || row.getAttribute('text')) : null, menu: Boolean(element?.closest('.sf-site-header-menu-button')), seen: Boolean(element?.getClientRects().length)};
});
async function walk(tab, limit) {
  const reached = {acts: new Set(), rows: new Set()};
  for (let index = 0; index < limit; index += 1) {
    await tab.keyboard.press('Tab');
    const now = await active(tab);
    if (now.act && now.seen) reached.acts.add(now.act);
    if (now.row) reached.rows.add(now.row);
  }
  return reached;
}
const openPanel = async (tab) => { await tab.focus('#h .sf-site-header-menu-button > button'); await tab.keyboard.press('Enter'); await settle(tab); };
const crosses = (a, b) => a && b && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5;

const failures = [];
const seen = [];
const browser = await chromium.launch({headless: true, ignoreDefaultArgs: ['--hide-scrollbars']});
try {
  for (const shape of Object.keys(SHAPES).filter((name) => !only || only.includes(name))) for (const dir of ['ltr', 'rtl']) for (const scale of [100, 200]) for (const width of WIDTHS) for (let load = 0; load < LOADS; load += 1) {
    const theme = load % 2 ? 'theme-dark' : 'theme-light';
    const at = `${shape} ${dir} ${scale}% ${width} #${load}`;
    const spec = SHAPES[shape];
    const tab = await browser.newPage({viewport: {width, height: 800}});
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    tab.on('console', (message) => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()); });
    await tab.goto(`${origin}/page?shape=${shape}&dir=${dir}&scale=${scale}&theme=${theme}`);
    try {
      await tab.waitForFunction((acts) => document.fonts.status === 'loaded' && document.querySelector('#h .sf-site-header-row')
        && acts.every((act) => document.querySelector(`#h :is(button, a)[data-act="${act}"]`))
        && document.querySelector('#h .sf-site-header-menu-button > button'), spec.acts, {timeout: 20000});
    } catch {
      failures.push(`${at}: the header never drew`);
      await tab.close();
      continue;
    }
    await settle(tab);
    if (load === 0) console.error(at);
    const m = await measure(tab);
    seen.push({at, sideways: m.sideways, height: m.height, collapsed: m.collapsed, logo: m.logo?.w ?? 0, name: m.name?.box?.w ?? 0, gone: m.gone.join(' '), shift: Math.round(m.shift * 1e4) / 1e4, wide: m.wide});
    const fail = (words) => failures.push(`${at}: ${words}`);
    if (m.sideways !== 0) fail(`the page is ${m.sideways} px wider than the screen`);
    if (m.wide > 0) fail(`a frame of the first paint was ${m.wide} px wider than the screen`);
    if (m.shift > SHIFT_BUDGET) fail(`the page moved while it loaded, ${m.shift}`);
    if (m.height > m.line + 1) fail(`the bar is ${m.height} px high, one line is ${m.line}`);
    const ground = m.dark.match(/[\d.]+/gu).slice(0, 3).map(Number).reduce((sum, value) => sum + value, 0);
    if ((theme === 'theme-dark') !== (ground < 384)) fail(`the ${theme} ground is ${m.dark}`);
    if (m.logo && m.logo.w < 122) fail(`the logo is squeezed to ${m.logo.w} px`);
    // Wider than the bar and unable to leave: good only if a finger and the Tab
    // key bring each such control whole into sight.
    if (m.scrolls) for (const act of spec.fixed ? [] : m.controls.filter(({box}) => box && (box.l < -0.5 || box.r > m.width + 0.5)).map((one) => one.act)) {
      const {touch, key} = await reach(tab, act);
      if (!touch) fail(`${act} is wider than the bar and a finger does not scroll it into sight`);
      if (!key) fail(`${act} is wider than the bar and Tab does not bring it into sight`);
    }
    const boxes = [{act: 'logo', box: m.logo}, {act: 'menu', box: m.menu}, {act: 'name', box: m.name?.box}, ...m.controls].filter((one) => one.box);
    if (m.menu && (m.menu.l < -0.5 || m.menu.r > m.width + 0.5 || m.menu.w < 35)) fail(`the menu button is not whole on the screen (${m.menu.l}-${m.menu.r})`);
    if (spec.fixed && (m.gone.includes('one') || m.gone.includes('two'))) fail('a button without a name left the bar');
    if (spec.language) {
      const place = await tab.evaluate(() => { const element = document.querySelector('#h sf-language'); return {panel: Boolean(element.closest('.sf-site-header-settings')), after: element.previousElementSibling?.getAttribute('icon-start') ?? null, count: document.querySelectorAll('#h sf-language').length}; });
      if (place.count !== 1 || place.panel !== m.collapsed || (!m.collapsed && place.after !== 'search')) fail(`the language stands ${JSON.stringify(place)}`);
    }
    for (const {act, box} of spec.fixed ? [] : boxes) if (!(m.scrolls && spec.acts.includes(act)) && (box.l < -0.5 || box.r > m.width + 0.5)) fail(`${act} leaves the screen (${box.l}-${box.r} of ${m.width})`);
    if (!spec.fixed) boxes.forEach((one, index) => boxes.slice(index + 1).forEach((two) => { if (crosses(one.box, two.box)) fail(`${one.act} lies over ${two.act}`); }));
    if (spec.hidden && m.name?.box) fail('the name the page hid is drawn');
    if (spec.acts.includes('search') && m.gone.includes('search')) fail('search left the bar');
    if (width <= 390 && !m.collapsed) fail('the bar did not collapse');
    if (spec.name) {
      if (m.logo && !m.name.box) fail('the name left before the logo');
      if (m.gone.length && m.name.box) fail(`${m.gone.join(', ')} left before the name`);
      if (m.name.box && m.name.box.w < 12) fail(`the name is a sliver of ${m.name.box.w} px`);
    }
    if (m.gone.length && m.logo) fail(`${m.gone.join(', ')} left before the logo`);
    if (shape === 'larena' && scale === 100 && width === 390 && m.gone.length) fail(`the usual bar at 390 gave up ${m.gone.join(', ')}`);

    // The keyboard and the panel, once for each case.
    if (load === 0) {
      const bar = await walk(tab, spec.acts.length + 8);
      const unreached = spec.acts.filter((act) => !m.gone.includes(act) && !bar.acts.has(act));
      if (unreached.length) fail(`the keyboard does not reach ${unreached.join(', ')} in the bar`);
      if (m.collapsed) {
        await openPanel(tab);
        const held = await panelRows(tab);
        if (!held.open || !held.inside) fail('the panel did not open with the focus in it');
        if (held.over > 0) fail(`the panel scrolls sideways by ${held.over}`);
        const names = held.rows.map((row) => row.name);
        for (const act of m.gone) if (!names.includes(NAMES[act])) fail(`${act} is neither in the bar nor in the panel (${names.join(', ')})`);
        if (names.length !== m.gone.length + (m.logo ? 0 : 1)) fail(`the panel holds ${names.join(', ')} for ${m.gone.join(', ')}`);
        if (!m.logo && !held.rows.some((row) => row.name === 'Larena' && row.link)) fail('the logo that left is no link in the panel');
        if (held.rows.length && !held.group) fail('the rows have no group name');
        if (spec.name && (!m.name.box || m.name.cut) && !held.words.includes(spec.name)) fail('the cut name does not stand whole in the panel');
        if (m.gone.includes('mark') && held.rows.find((row) => row.name === NAMES.mark)?.pressed !== 'true') fail('the pressed control is not said to be pressed in the panel');
        const inPanel = await walk(tab, names.length + 14);
        for (const act of m.gone) if (!inPanel.rows.has(NAMES[act])) fail(`the keyboard does not reach ${act} in the panel`);
        for (const act of m.gone) {
          if (!NAMES[act]) continue; // no name, no row: said above
          if (!(await panelRows(tab)).open) await openPanel(tab);
          await tab.evaluate(() => { window.__said = []; });
          await tab.focus(`#h .sf-site-header-moved-row[text="${NAMES[act]}"] > :is(button, a)`);
          await tab.keyboard.press('Enter');
          await settle(tab);
          const said = await tab.evaluate(() => window.__said);
          if (said.join() !== act) fail(`${act} pressed in the panel answered ${said.join() || 'nothing'}`);
          if ((await panelRows(tab)).open) fail(`the panel stayed open after ${act}`);
          if (act === 'profile') {
            const now = await active(tab);
            if (now.act !== 'profile' || !now.seen) fail('the chosen profile does not stand in the bar with the focus');
            if ((await measure(tab)).sideways) fail('the page is wider with the profile back in the bar');
          }
        }
      }
    }
    if (errors.length) failures.push(`${at}: ${errors.join(' | ').slice(0, 300)}`);
    await tab.close();
  }
  // The screen turned with the panel open, and a control that leaves with the focus on it.
  if (!only || only.includes('turn')) {
    const tab = await browser.newPage({viewport: {width: 320, height: 800}});
    await tab.goto(`${origin}/page?shape=crowd&dir=ltr&scale=100&theme=theme-light`);
    await tab.waitForSelector('#h .sf-site-header-tools button[data-act="search"]');
    await settle(tab);
    await openPanel(tab);
    const small = await panelRows(tab);
    await tab.focus('#h .sf-site-header-moved-row:last-child > :is(button, a)');
    for (const [width, height] of [[600, 320], [320, 600]]) {
      await tab.setViewportSize({width, height});
      await settle(tab);
      const now = await panelRows(tab);
      if (!now.open || !now.inside) failures.push(`turn ${width}: the panel lost its place or the focus`);
      if (width === 600 && now.rows.length >= small.rows.length) failures.push('turn 600: the rows that fit again still stand in the panel');
      if (width === 320 && now.rows.length !== small.rows.length) failures.push('turn 320: the rows did not come back');
      if ((await measure(tab)).sideways) failures.push(`turn ${width}: the page is wider than the screen`);
    }
    await tab.setViewportSize({width: 1440, height: 800});
    await settle(tab);
    const wide = await measure(tab);
    if (wide.collapsed || wide.gone.length || !wide.logo) failures.push(`turn 1440: the bar is not whole (${wide.gone.join(', ')})`);
    if (await tab.evaluate(() => document.querySelector('#h').hasAttribute('data-open'))) failures.push('turn 1440: the panel stayed open');
    await tab.focus('#h button[data-act="mail"]');
    await tab.setViewportSize({width: 320, height: 800});
    await settle(tab);
    if (!(await active(tab)).menu) failures.push('turn: the focus of a control that left is not on the menu button');
    await tab.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({seen, failures}, null, 1));
if (failures.length && !reportOnly) process.exit(1);
if (!failures.length) console.log('HEADER_SITE_TOOLS_TO_MENU_OK');
