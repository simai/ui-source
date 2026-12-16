#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--engines chromium,firefox,webkit] [--loads 3] [--shots <folder>]
// Build output root is required: the directory holding core/, smart/, component/, utility/.
//
// sf-cards (owner decision 2026-12-15, q-c34272f9e5) on the built bytes with
// the real Loader, in Chromium, Firefox and WebKit, at 1440, 768 and 390 px,
// light and dark, left to right (ru) and right to left (ar), each page loaded
// three times. Every state, real clicks only:
//   - grid: one column per least card width (card-size m = --sf-measure-36),
//     the gap the role of related blocks, the picture 16:9 bleeding to the
//     card's top edge, the date row as tall as an sf-badge 1/2, the badge
//     after the date (owner choice 2), a date without a badge on the same
//     line, the meta row at the card's foot;
//   - the whole card opens the record (owner choice 1): a real click on the
//     card's text follows the title link, Enter on the link too; the card
//     shows the link's focus ring and rises under the pointer; a card's own
//     button sends sf-cards-action and does not navigate, its link action
//     opens its own address;
//   - list: the picture at the inline start (the right in rtl), a third of
//     the card at most;
//   - loading (three placeholder cards, aria-busy, 16:9 frames), empty
//     (sf-empty-state with the given heading), failure with «Повторить»
//     (a real click sends retry and shows loading);
//   - sf.data: data-sf-source over this probe's own endpoint, «Показать ещё»
//     (sf-pagination appearance more, data-sf-for) clicked for real appends
//     the next page; a page-fed list appends through appendItems;
//   - the server's printed markup: the first-paint snapshot without script
//     (JavaScript off) draws the same cards at the same places as the
//     element does with script; printed cards without records are read back
//     and more appends to them;
//   - no sideways scroll, colour contrast of the text and the date at least
//     4.5:1 on the card, no page error, no console error, no 404.
//   - the free area of a card's actions row (desk return R1, 2026-12-15):
//     real clicks beside, between and below the buttons, on a row in one
//     line and a wrapped row, open the record and send no action; the
//     buttons still answer for themselves; in Chromium also under forced
//     colours.
// MUTANT=link|badge|ratio injects the alternative the owner did not choose
// (no stretched link; the badge on top; the default ratio 4:3); each must
// turn the probe red. MUTANT=r1 puts back the round-1 actions row that took
// the pointer over its whole box; the free-area checks must turn red.
// FREE_ONLY=1 runs the free-area checks alone.
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, firefox, webkit} from 'playwright';

const args = process.argv.slice(2);
const out = args[0];
if (!out) throw new Error('Build output root is required');
const option = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };
const ENGINES = option('--engines', 'chromium,firefox,webkit').split(',');
const LOADS = Number(option('--loads', '3'));
const WIDTHS = option('--widths', '1440,768,390').split(',').map(Number);
const THEMES = option('--themes', 'light,dark').split(',');
const DIRS = option('--dirs', 'ltr,rtl').split(',');
const SHOTS = option('--shots', '');
const MUTANT = process.env.MUTANT || '';
if (SHOTS) mkdirSync(SHOTS, {recursive: true});
const here = dirname(fileURLToPath(import.meta.url));
const STATIC = resolve(here, '../../src/smart/cards/static');

const parts = {core: join(out, 'core', 'core'), rule: join(out, 'core', 'rule'), component: join(out, 'component', 'component'), smart: join(out, 'smart', 'smart'), utility: join(out, 'utility', 'utility')};
const types = {'.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.html': 'text/html'};

// ------------------------------------------------------------------ records

const svg = (color) => `data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 9%22%3E%3Crect width=%2216%22 height=%229%22 fill=%22%23${color}%22/%3E%3C/svg%3E`;
const COLORS = ['9db7e0', 'a8d5ba', 'f2c38b', 'd7b4e6', 'e6a9a9', 'b9d7d9', 'c9c2a6', 'a6b8c9', 'd9b9c9', 'b0d0b0', 'c0c0e0', 'e0d0b0'];
const record = (i, {badge = true} = {}) => ({
  id: `n${i}`, title: i === 2 ? `Длинный заголовок новости номер ${i}, который переносится на вторую строку карточки` : `Новость ${i}`,
  text: `Короткий текст новости ${i}: одно-два предложения о главном.`, url: `#news-${i}`,
  image: {src: svg(COLORS[(i - 1) % COLORS.length])}, date: `2026-12-${String(20 - i).padStart(2, '0')}`,
  ...(badge && i % 4 !== 0 ? {badge: i % 3 === 0 ? {text: 'Событие', scheme: 'tertiary'} : {text: 'Новое', scheme: 'primary'}} : {}),
});
const NEWS = [1, 2, 3, 4].map((i) => record(i));
const ACTS = [{...record(5), actions: [{id: 'register', text: 'Записаться'}, {id: 'program', text: 'Программа', url: '#program'}]}, record(6)];
const FREE_ONE = [{...record(12), actions: [{id: 'register', text: 'Записаться'}]}, record(13)];
const FREE_WRAP = [{...record(14), actions: [{id: 'register', text: 'Записаться на вебинар'}, {id: 'program', text: 'Программа', url: '#program'}, {id: 'more', text: 'Подробнее'}]}, record(15)];
const PAGE_FED = [7, 8, 9].map((i) => record(i));
const PAGE_MORE = [10, 11].map((i) => record(i));
const SOURCE = Array.from({length: 8}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `Запись ${i + 1}`, summary: `Текст записи ${i + 1}.`,
  link: `#rec-${i + 1}`, published: `2026-11-${String(28 - i).padStart(2, '0')}`, tag: i % 2 ? '' : 'Новое'}));
const attr = (value) => JSON.stringify(value).replace(/&/gu, '&amp;').replace(/'/gu, '&#39;');

// ------------------------------------------------------------------ the server: distribution, pages, sf.data

const MUTANT_CSS = {
  link: '.sf-cards-link::after{content:none!important}',
  badge: '.sf-cards-card{display:flex;flex-direction:column}.sf-cards-meta{order:-1}',
  ratio: '',
  r1: '.sf-cards-card>.sf-cards-actions{pointer-events:auto!important}',
}[MUTANT] ?? '';
const FREE_ONLY = Boolean(process.env.FREE_ONLY);
const pages = new Map();
const dataLog = [];
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (path === '/favicon.ico') { response.writeHead(204); return response.end(); }
  if (pages.has(path)) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(pages.get(path));
  }
  if (path === '/data' && request.method === 'POST') {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const message = JSON.parse(body || '{}');
      dataLog.push(message.op);
      const base = {format: 'sf.data/1.0', sequence: message.sequence};
      let answer;
      if (message.op === 'describe') {
        answer = {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], extensions: [], sources: {news: {label: 'Новости', paging: ['cursor'], max_page_size: 50, extensions: [],
          schema: {revision: 's1', fields: {title: {type: 'string'}, summary: {type: 'text'}, link: {type: 'url'}, published: {type: 'date'}, tag: {type: 'string'}}}}}};
      } else {
        const q = message.query ?? {};
        const size = q.page?.size ?? 3;
        const start = q.page?.after !== undefined ? Number(q.page.after) : 0;
        const end = Math.min(SOURCE.length, start + size);
        const page = {size, has_more: end < SOURCE.length, total: SOURCE.length};
        if (page.has_more) page.next = String(end);
        answer = {...base, answer: 'applied', records: SOURCE.slice(start, end), page, echo: {page: {size}}};
        if (message.known_schema !== 's1') answer.schema = {revision: 's1', fields: {title: {type: 'string'}, summary: {type: 'text'}, link: {type: 'url'}, published: {type: 'date'}, tag: {type: 'string'}}};
      }
      response.writeHead(200, {'content-type': 'application/json; charset=utf-8'});
      response.end(JSON.stringify(answer));
    });
    return undefined;
  }
  const match = path.match(/^\/distr\/([^/]+)\/(.+)$/u);
  const file = match && parts[match[1]] ? join(parts[match[1]], match[2]) : '';
  if (!file || !existsSync(file) || statSync(file).isDirectory()) { response.writeHead(404); return response.end(); }
  const type = types[extname(file)] ?? 'application/octet-stream';
  let bytes = readFileSync(file);
  // The ratio mutant: the cards' bundle defaults to 4:3.
  if (MUTANT === 'ratio' && /smart\/cards\/js\//u.test(path)) bytes = Buffer.from(String(bytes).replaceAll('"16/9"', '"4/3"').replaceAll("'16/9'", "'4/3'"));
  response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type});
  return response.end(bytes);
}).listen(0, '127.0.0.1');
await new Promise((settle) => server.once('listening', settle));
const base = `http://127.0.0.1:${server.address().port}`;

const LANG = {ltr: 'ru', rtl: 'ar'};
const head = (theme, dir, extra = '') => `<!doctype html><html lang="${LANG[dir]}" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="sf-data-endpoint" content="/data">
<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>
<link rel="stylesheet" href="/distr/core/css/core.css"><script src="/distr/core/js/core.js"></script>${extra}
<style>body{margin:0;background:var(--sf-surface);color:var(--sf-on-surface)}main.page-main{box-sizing:border-box;inline-size:min(100%, 80rem);margin-inline:auto;padding:var(--sf-space-2);display:flex;flex-direction:column;gap:var(--sf-space-4)}${MUTANT_CSS}</style></head>`;

function mainPage(theme, dir) {
  return `${head(theme, dir)}
<body><main class="page-main">
<h2>Сетка</h2>
<sf-cards id="grid" label="Новости" items='${attr(NEWS)}'></sf-cards>
<h2>Свои кнопки</h2>
<sf-cards id="acts" label="События" items='${attr(ACTS)}'></sf-cards>
<h2>Списком</h2>
<sf-cards id="list" layout="list" label="Новости" items='${attr(NEWS.slice(0, 2))}'></sf-cards>
<h2>Загрузка</h2>
<sf-cards id="busy" label="Новости" loading></sf-cards>
<h2>Пусто</h2>
<sf-cards id="none" label="Новости" empty-heading="Новостей пока нет" items='[]'></sf-cards>
<h2>Ошибка</h2>
<sf-cards id="fail" label="Новости"></sf-cards>
<h2>Из источника</h2>
<sf-cards id="live" label="Записи" data-sf-source="news"></sf-cards>
<sf-pagination id="live-more" appearance="more" page-size="3" data-sf-for="live"></sf-pagination>
<h2>Страница дочитывает сама</h2>
<sf-cards id="own" label="Новости" items='${attr(PAGE_FED)}'></sf-cards>
<sf-pagination id="own-more" appearance="more" total="5" page-size="3"></sf-pagination>
</main>
<script>
  window.__heard = {action: [], retry: 0};
  document.addEventListener('sf-cards-action', (e) => window.__heard.action.push(e.detail));
  document.addEventListener('sf-cards-retry', () => { window.__heard.retry += 1; });
  customElements.whenDefined('sf-cards').then(() => {
    const fail = document.getElementById('fail');
    const failNow = () => fail.loadFailed({kind: 'error'});
    if (typeof fail.loadFailed === 'function') failNow(); else setTimeout(failNow, 0);
  });
  document.getElementById('own-more').addEventListener('sf-pagination-load-more', () => {
    const own = document.getElementById('own');
    own.appendItems(${JSON.stringify(PAGE_MORE)});
    const more = document.getElementById('own-more');
    more.setAttribute('current', '2'); more.removeAttribute('show-more-busy');
  });
</script></body></html>`;
}

// The free area of the actions row: the desk's example (#acts: wrapped at
// 1440, one line below), one control (one line everywhere), three long
// controls (wrapped everywhere).
function freePage(theme, dir) {
  return `${head(theme, dir)}
<body><main class="page-main">
<sf-cards id="acts" label="События" items='${attr(ACTS)}'></sf-cards>
<sf-cards id="free-one" label="События" items='${attr(FREE_ONE)}'></sf-cards>
<sf-cards id="free-wrap" label="События" items='${attr(FREE_WRAP)}'></sf-cards>
</main>
<script>
  window.__heard = {action: []};
  document.addEventListener('sf-cards-action', (e) => window.__heard.action.push(e.detail));
</script></body></html>`;
}

// The first-paint snapshot of the reference example as a server prints it.
const snapshot = existsSync(join(STATIC, 'default', 'reference.html')) ? readFileSync(join(STATIC, 'default', 'reference.html'), 'utf8').replace(/^<!--[\s\S]*?-->\s*/u, '') : '';
const sheets = existsSync(join(STATIC, 'sheets.json')) ? JSON.parse(readFileSync(join(STATIC, 'sheets.json'), 'utf8')).sheets : ['core/css/core.css'];
function printedPage(theme, dir, {script = true, records = true} = {}) {
  let markup = snapshot.replace('<sf-cards', '<sf-cards id="printed"');
  if (!records) markup = markup.replace(/\s+items='[^']*'/u, '').replace(/<script type="application\/json" data-sf-settings>[\s\S]*?<\/script>/u, '');
  const links = sheets.map((sheet) => `<link rel="stylesheet" href="/distr/${sheet}">`).join('');
  const page = `<!doctype html><html lang="${LANG[dir]}" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${script ? "<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG={preloader:{enabled:false}};</script>" : ''}${links}${script ? '<script src="/distr/core/js/core.js"></script>' : ''}
<style>body{margin:0;background:var(--sf-surface);color:var(--sf-on-surface)}main.page-main{box-sizing:border-box;inline-size:min(100%, 80rem);margin-inline:auto;padding:var(--sf-space-2)}${MUTANT_CSS}</style></head>
<body><main class="page-main">${markup}${records ? '' : '<sf-pagination id="printed-more" appearance="more" total="6" page-size="4"></sf-pagination>'}</main>
${script && !records ? `<script>document.getElementById('printed-more').addEventListener('sf-pagination-load-more', () => document.getElementById('printed').appendItems(${JSON.stringify(PAGE_MORE)}));</script>` : ''}</body></html>`;
  return page;
}

// ------------------------------------------------------------------ measuring in the page

// Lengths of the systems, resolved on probes in this page.
function inPage() {
  const length = (value) => {
    const probe = document.createElement('div');
    probe.style.cssText = `position:absolute;box-sizing:content-box;padding:0;border:0;inline-size:${value}`;
    document.body.append(probe);
    const px = parseFloat(getComputedStyle(probe).inlineSize);
    probe.remove();
    return px;
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const g = canvas.getContext('2d', {willReadFrequently: true});
  const rgb = (color) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = color; g.fillRect(0, 0, 1, 1); const [r, gg, b, a] = g.getImageData(0, 0, 1, 1).data; return [r, gg, b, a]; };
  const lum = ([r, gg, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b); };
  const contrast = (fg, bg) => { const a = lum(rgb(fg)); const b = lum(rgb(bg)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const backgroundOf = (node) => { for (let el = node; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; if (rgb(c)[3] > 0) return c; } return getComputedStyle(document.body).backgroundColor; };
  const box = (node) => { const r = node.getBoundingClientRect(); return {l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height}; };
  return {length, contrast, backgroundOf, box};
}

async function measure(tab) {
  return tab.evaluate(`(() => {
    const {length, contrast, backgroundOf, box} = (${inPage.toString()})();
    const rtl = document.documentElement.dir === 'rtl';
    const grid = document.querySelector('#grid ul.sf-cards');
    const items = [...grid.children];
    const cards = items.map((li) => li.querySelector('article'));
    const firstTop = box(cards[0]).t;
    const columns = cards.filter((card) => Math.abs(box(card).t - firstTop) < 1).length;
    const one = cards[0];
    const fig = one.querySelector('.sf-figure');
    const media = one.querySelector('.sf-figure-media');
    const meta = one.querySelector('.sf-cards-meta');
    const date = meta.querySelector('time');
    const badge = meta.querySelector('sf-badge');
    const badgeBox = badge ? box(badge.querySelector('.sf-badge') ?? badge.firstElementChild ?? badge) : null;
    const plainDate = cards[3].querySelector('time');
    const title = one.querySelector('.sf-cards-title');
    const list = document.querySelector('#list article');
    const listFig = list.querySelector('.sf-figure');
    const cs = (node) => getComputedStyle(node);
    const textNode = one.querySelector('.sf-cards-text');
    const cardBg = backgroundOf(one);
    const busy = document.querySelector('#busy ul');
    const busyFig = busy?.querySelector('.sf-figure-media, .sf-figure');
    return {
      scrollX: document.scrollingElement.scrollWidth - window.innerWidth,
      count: cards.length, columns,
      colWidth: box(cards[0]).w, minWidth: length('var(--sf-measure-36)'),
      gapX: columns > 1 ? Math.abs((rtl ? box(cards[0]).l - box(cards[1]).r : box(cards[1]).l - box(cards[0]).r)) : null,
      gapY: columns < cards.length ? box(cards[columns]).t - box(cards[0]).b : null,
      related: length('var(--sf-content--space-related)'),
      ratio: box(media).w / box(media).h,
      bleedTop: box(fig).t - box(one).t - one.clientTop, bleedSide: Math.abs(box(fig).l - box(one).l - one.clientLeft) + Math.abs(box(one).r - one.clientLeft - box(fig).r),
      metaH: box(meta).h, badgeH: badgeBox ? badgeBox.h : null,
      dateMid: (box(date).t + box(date).b) / 2, badgeMid: badgeBox ? (badgeBox.t + badgeBox.b) / 2 : null,
      badgeAfter: badgeBox ? (rtl ? badgeBox.r <= box(date).l + 0.5 : badgeBox.l >= box(date).r - 0.5) : null,
      badgeGap: badgeBox ? (rtl ? box(date).l - badgeBox.r : badgeBox.l - box(date).r) : null,
      space13: length('var(--sf-space-1\\\\/3)'),
      metaBottom: box(one).b - one.clientTop - box(meta).b, padding: length('var(--sf-space-2)'),
      metaBelowTitle: box(meta).t >= box(title).b,
      rowDatesEqual: Math.abs(box(plainDate).t - box(date).t) < 1 || Math.abs(box(cards[3]).t - box(one).t) > 1,
      sameRowDate: Math.abs(box(cards[3]).t - box(one).t) < 1 ? Math.abs(box(plainDate).t - box(date).t) : (columns > 1 && cards[2] ? Math.abs(box(cards[3].querySelector('time')).t - box(cards[2].querySelector('time')).t) : 0),
      rowHeights: (() => { const rows = new Map(); for (const card of cards) { const t = Math.round(box(card).t); rows.set(t, [...(rows.get(t) ?? []), box(card).h]); } return [...rows.values()].every((h) => Math.max(...h) - Math.min(...h) < 1); })(),
      links: cards.map((card) => card.querySelectorAll('a[href]').length),
      headings: cards.map((card) => card.querySelector('h3 > a.sf-cards-link') ? 1 : 0),
      decorative: one.querySelector('img').getAttribute('alt') === '' && one.querySelector('img').getAttribute('loading') === 'lazy',
      dateText: date.textContent.trim(), datetime: date.getAttribute('datetime'),
      contrastText: contrast(cs(textNode).color, cardBg), contrastMeta: contrast(cs(meta).color, cardBg), contrastTitle: contrast(cs(title.querySelector('a')).color, cardBg),
      listCols: cs(document.querySelector('#list ul')).gridTemplateColumns.split(' ').length,
      listFigStart: rtl ? Math.abs(box(list).r - list.clientLeft - parseFloat(cs(list).paddingRight) - box(listFig).r) : Math.abs(box(listFig).l - box(list).l - list.clientLeft - parseFloat(cs(list).paddingLeft)),
      listFigShare: box(listFig).w / box(list).w, listFigMax: length('var(--sf-f8)'),
      listBeside: rtl ? box(listFig).l >= box(list.querySelector('h3')).r - 0.5 : box(listFig).r <= box(list.querySelector('h3')).l + 0.5,
      busy: busy ? {aria: busy.getAttribute('aria-busy'), n: busy.children.length, hidden: [...busy.children].every((li) => li.getAttribute('aria-hidden') === 'true'),
        status: document.querySelector('#busy [role=status]')?.textContent.trim(), ratio: busyFig ? box(busyFig).w / box(busyFig).h : null, w: box(busy.children[0]).w} : null,
      empty: document.querySelector('#none sf-empty-state h3')?.textContent.trim() ?? null, emptyFlag: document.querySelector('#none').hasAttribute('data-empty'),
      failure: Boolean(document.querySelector('#fail .sf-cards-failure sf-empty-state[kind=error] sf-button button')),
      liveIds: [...document.querySelectorAll('#live li[data-sf-record]')].map((li) => li.dataset.sfRecord),
      liveText: document.querySelector('#live article .sf-cards-text')?.textContent ?? null,
      ownIds: [...document.querySelectorAll('#own li[data-sf-record]')].map((li) => li.dataset.sfRecord),
    };
  })()`);
}

// ------------------------------------------------------------------ the run

const results = [];
const ok = (name, pass, detail = '') => { results.push({name, pass: Boolean(pass), detail: typeof detail === 'string' ? detail : JSON.stringify(detail)}); };
const near = (a, b, tolerance = 0.75) => Math.abs(a - b) <= tolerance;
const LAUNCH = {
  chromium: () => chromium.launch({channel: 'chromium', ignoreDefaultArgs: ['--hide-scrollbars']}),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
};

async function settle(tab, check, ms = 20000) {
  await tab.waitForFunction(check, null, {timeout: ms});
  await tab.waitForLoadState('networkidle', {timeout: 15000}).catch(() => null);
  await tab.evaluate(() => document.fonts.ready);
  await tab.waitForTimeout(300);
}

const clickAt = async (tab, selector, where = 'centre') => {
  await tab.locator(selector).first().scrollIntoViewIfNeeded();
  const r = await tab.locator(selector).first().boundingBox();
  if (!r) throw new Error(`no box for ${selector}`);
  await tab.mouse.click(r.x + (where === 'start' ? 6 : r.width / 2), r.y + r.height / 2);
};

async function runMain(browser, engine, width, theme, dir, load) {
  const id = `${engine} ${width} ${theme} ${dir} #${load}`;
  const path = `/main-${theme}-${dir}`;
  pages.set(path, mainPage(theme, dir));
  const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, reducedMotion: 'reduce', locale: dir === 'rtl' ? 'ar' : 'ru-RU'});
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  tab.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  try {
    await tab.goto(`${base}${path}`);
    await settle(tab, () => document.querySelectorAll('#grid article').length === 4 && document.querySelectorAll('#live article').length === 3
      && document.querySelector('#fail .sf-cards-failure sf-button button') && document.querySelector('#grid sf-badge .sf-badge, #grid sf-badge > *')
      && document.querySelector('#live-more button') && document.querySelector('#own-more button'));
    const m = await measure(tab);
    ok(`${id}: no sideways scroll`, m.scrollX <= 0, m.scrollX);
    const expectCols = Math.max(1, Math.min(4, Math.floor((width - 2 * m.padding + m.related) / (m.minWidth + m.related))));
    ok(`${id}: grid columns follow the least card width (measure-36 = ${m.minWidth}px): ${m.columns}`, m.columns === expectCols && m.colWidth >= Math.min(m.minWidth, width - 2 * m.padding) - 0.5, {columns: m.columns, expectCols, colWidth: m.colWidth});
    if (m.gapX !== null) ok(`${id}: gap across = content related space`, near(m.gapX, m.related), {gapX: m.gapX, related: m.related});
    if (m.gapY !== null) ok(`${id}: gap down = content related space`, near(m.gapY, m.related), {gapY: m.gapY, related: m.related});
    ok(`${id}: cards of a row are one height`, m.rowHeights);
    ok(`${id}: picture 16:9 (owner choice 3)`, near(m.ratio, 16 / 9, 0.02), m.ratio);
    ok(`${id}: picture bleeds to the card's top and sides`, near(m.bleedTop, 0) && m.bleedSide < 1, {top: m.bleedTop, side: m.bleedSide});
    ok(`${id}: the date row is as tall as the badge 1/2`, m.badgeH !== null && near(m.metaH, m.badgeH), {metaH: m.metaH, badgeH: m.badgeH});
    ok(`${id}: badge beside the date, after it, one group apart (owner choice 2)`, m.badgeAfter && near(m.badgeGap, m.space13) && near(m.dateMid, m.badgeMid, 1), {gap: m.badgeGap, space: m.space13, mids: [m.dateMid, m.badgeMid]});
    ok(`${id}: the date row is the card's foot, under the title`, m.metaBelowTitle && near(m.metaBottom, m.padding), {bottom: m.metaBottom, padding: m.padding});
    ok(`${id}: a card without a badge keeps its date on the row's line`, m.sameRowDate < 1, m.sameRowDate);
    ok(`${id}: one link per card, in an h3`, m.links.every((n) => n === 1) && m.headings.every(Boolean), m.links);
    ok(`${id}: decorative lazy picture`, m.decorative);
    const dateRe = dir === 'rtl' ? /2026|٢٠٢٦/u : /19 декабря 2026/u;
    ok(`${id}: date in the page language, datetime kept`, dateRe.test(m.dateText) && m.datetime === '2026-12-19', m.dateText);
    ok(`${id}: contrast text/date/title ≥ 4.5`, m.contrastText >= 4.5 && m.contrastMeta >= 4.5 && m.contrastTitle >= 4.5, [m.contrastText, m.contrastMeta, m.contrastTitle].map((v) => v.toFixed(2)));
    ok(`${id}: list layout one column, picture at the inline start beside the text, ≤ a third and ≤ f8`, m.listCols === 1 && m.listBeside && m.listFigShare <= 0.34 && m.listFigStart < 1, {start: m.listFigStart, share: m.listFigShare});
    ok(`${id}: loading = 3 hidden placeholder cards, aria-busy, status, 16:9 frames`, m.busy && m.busy.aria === 'true' && m.busy.n === 3 && m.busy.hidden && m.busy.status && near(m.busy.ratio, 16 / 9, 0.03) && near(m.busy.w, m.colWidth), m.busy);
    ok(`${id}: empty state with the given heading`, m.empty === 'Новостей пока нет' && m.emptyFlag, m.empty);
    ok(`${id}: failure with Retry`, m.failure);
    ok(`${id}: sf.data first page`, m.liveIds.join() === '1,2,3' && m.liveText === 'Текст записи 1.', m.liveIds);

    // Hover: the card rises.
    const shadowBefore = await tab.evaluate(() => getComputedStyle(document.querySelector('#grid li:nth-child(2) article')).boxShadow);
    const card2 = await tab.locator('#grid li:nth-child(2) article').boundingBox();
    await tab.mouse.move(card2.x + card2.width / 2, card2.y + card2.height - 6);
    await tab.waitForTimeout(150);
    const hovered = await tab.evaluate(() => getComputedStyle(document.querySelector('#grid li:nth-child(2) article')).boxShadow);
    ok(`${id}: the card rises under the pointer`, hovered !== shadowBefore && hovered !== 'none', {before: shadowBefore, after: hovered});

    // The whole card opens the record: real clicks on its text and its date row.
    for (const [part, where] of [['.sf-cards-text', 'centre'], ['.sf-cards-meta', 'start'], ['.sf-figure', 'centre']]) {
      await tab.evaluate(() => history.replaceState(null, '', '#start'));
      await clickAt(tab, `#grid li:nth-child(2) ${part}`, where);
      await tab.waitForTimeout(150);
      const hash = await tab.evaluate(() => location.hash);
      ok(`${id}: a click on the card's ${part} opens the record (owner choice 1)`, hash === '#news-2', hash);
    }
    // Keyboard: Tab reaches the title link, the card shows its focus, Enter opens.
    await tab.evaluate(() => { history.replaceState(null, '', '#start'); document.querySelector('#grid li:nth-child(2) .sf-cards-link').focus(); });
    // WebKit on macOS moves Tab over form controls only; Option+Tab reaches links (the platform's setting).
    await tab.keyboard.press(engine === 'webkit' ? 'Alt+Tab' : 'Tab');
    const focus = await tab.evaluate(() => { const a = document.activeElement; const card = a.closest('article'); return {link: a.matches('.sf-cards-link'), id: a.closest('li')?.dataset.sfRecord, outline: card ? getComputedStyle(card).outlineStyle : 'none', width: card ? getComputedStyle(card).outlineWidth : '0'}; });
    ok(`${id}: Tab goes to the next card's link; the card shows the focus ring`, focus.link && focus.id === 'n3' && focus.outline !== 'none' && parseFloat(focus.width) > 0, focus);
    await tab.keyboard.press('Enter');
    await tab.waitForTimeout(150);
    ok(`${id}: Enter on the link opens the record`, (await tab.evaluate(() => location.hash)) === '#news-3');

    // Nested controls stand above the link.
    await tab.evaluate(() => history.replaceState(null, '', '#start'));
    await clickAt(tab, '#acts li:first-child .sf-cards-action button');
    await tab.waitForTimeout(200);
    const nested = await tab.evaluate(() => ({hash: location.hash, heard: JSON.stringify(window.__heard.action)}));
    ok(`${id}: the card's own button sends action and does not open the record`, nested.hash === '#start' && nested.heard === '[{"id":"register","record":"n5"}]', nested);
    await clickAt(tab, '#acts li:first-child .sf-cards-action a');
    await tab.waitForTimeout(200);
    ok(`${id}: the card's link action opens its own address`, (await tab.evaluate(() => location.hash)) === '#program');

    // Retry.
    await clickAt(tab, '#fail .sf-cards-failure sf-button button');
    await tab.waitForTimeout(200);
    const retry = await tab.evaluate(() => ({n: window.__heard.retry, busy: document.querySelector('#fail ul')?.getAttribute('aria-busy')}));
    ok(`${id}: Retry sends retry and shows loading`, retry.n === 1 && retry.busy === 'true', retry);

    // Show more over sf.data: a real click.
    await tab.locator('#live-more button').first().click();
    await tab.waitForFunction(() => document.querySelectorAll('#live li[data-sf-record]').length === 6, null, {timeout: 10000}).catch(() => null);
    const live = await tab.evaluate(() => [...document.querySelectorAll('#live li[data-sf-record]')].map((li) => li.dataset.sfRecord).join());
    ok(`${id}: Show more (sf.data) appends the next page`, live === '1,2,3,4,5,6', live);
    // Page-fed Show more.
    await tab.locator('#own-more button').first().click();
    await tab.waitForTimeout(300);
    const own = await tab.evaluate(() => [...document.querySelectorAll('#own li[data-sf-record]')].map((li) => li.dataset.sfRecord).join());
    ok(`${id}: Show more (page-fed) appends through appendItems`, own === 'n7,n8,n9,n10,n11', own);

    if (SHOTS && load === 1) await tab.screenshot({path: join(SHOTS, `${engine}-${width}-${theme}-${dir}.png`), fullPage: true});
    ok(`${id}: no page or console error, no failed request`, errors.length === 0, errors.slice(0, 4));
  } catch (error) {
    ok(`${id}: ran`, false, String(error.message).slice(0, 300));
  } finally {
    await context.close();
  }
}

// The free points of a card's actions row: every gap at least 4 px wide
// beside or between the controls of each line, and the space between
// wrapped lines, in viewport coordinates.
const freePoints = (selector) => {
  const row = document.querySelector(selector);
  const r = row.getBoundingClientRect();
  const controls = [...row.querySelectorAll(':scope > * > button, :scope > * > a, :scope > button, :scope > a')].map((e) => e.getBoundingClientRect());
  const lines = [];
  for (const c of controls.sort((a, b) => a.top - b.top || a.left - b.left)) {
    const line = lines.find((l) => Math.abs(l.top - c.top) < 2);
    if (line) line.items.push(c); else lines.push({top: c.top, bottom: c.bottom, items: [c]});
  }
  const points = [];
  lines.forEach((line, index) => {
    const y = (line.top + line.bottom) / 2;
    const items = line.items.sort((a, b) => a.left - b.left);
    let from = r.left;
    for (const c of [...items, {left: r.right, right: r.right}]) {
      if (c.left - from >= 4) points.push({x: Math.round((from + c.left) / 2), y: Math.round(y), kind: `line ${index + 1} ${from === r.left ? 'start' : c.left === r.right ? 'end' : 'between'}`});
      from = Math.max(from, c.right);
    }
    const next = lines[index + 1];
    if (next && next.top - line.bottom >= 4) points.push({x: Math.round(r.left + r.width / 2), y: Math.round((line.bottom + next.top) / 2), kind: `between lines ${index + 1}-${index + 2}`});
  });
  return {lines: lines.length, points: points.map((p) => {
    const hit = document.elementFromPoint(p.x, p.y);
    return {...p, onControl: Boolean(hit?.closest('button, a:not(.sf-cards-link)')), hit: hit ? `${hit.tagName.toLowerCase()}.${[...hit.classList].join('.')}` : null};
  })};
};

async function runFree(browser, engine, width, theme, dir, load, forced) {
  const id = `${engine} ${width} ${theme} ${dir} #${load} free${forced === 'active' ? ' forced' : ''}`;
  const path = `/free-${theme}-${dir}`;
  pages.set(path, freePage(theme, dir));
  const context = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, reducedMotion: 'reduce', forcedColors: forced, locale: dir === 'rtl' ? 'ar' : 'ru-RU'});
  const tab = await context.newPage();
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  try {
    await tab.goto(`${base}${path}`);
    await settle(tab, () => ['#acts', '#free-one', '#free-wrap'].every((s) => document.querySelector(`${s} li:first-child .sf-cards-actions sf-button > *`)));
    // Calibrate the pointer: WebKit under Playwright draws a classic
    // scrollbar at the left in right to left and delivers the mouse that
    // much off its client coordinates (14 px). A narrow gap between two
    // controls needs the true point, so each click is shifted by the
    // measured offset (0 elsewhere).
    await tab.evaluate(() => { window.scrollTo(0, 0); window.__down = []; document.addEventListener('mousedown', (e) => window.__down.push([e.clientX, e.clientY]), true); });
    await tab.mouse.click(Math.round(width / 2), 4);
    const down = await tab.evaluate(() => window.__down.at(-1));
    const dx = down ? Math.round(width / 2) - down[0] : 0;
    const dy = down ? 4 - down[1] : 0;
    ok(`${id}: pointer calibration measured`, Boolean(down) && Math.abs(dy) <= 1, {dx, dy});
    const examples = [['#acts', '#news-5'], ['#free-one', '#news-12'], ['#free-wrap', '#news-14']];
    const shape = {};
    for (const [example, url] of examples) {
      const selector = `${example} li:first-child .sf-cards-actions`;
      await tab.locator(selector).scrollIntoViewIfNeeded();
      await tab.waitForTimeout(50);
      const {lines, points} = await tab.evaluate(freePoints, selector);
      shape[example] = lines;
      ok(`${id}: ${example} actions row has free points (${lines} line${lines > 1 ? 's' : ''})`, points.length > 0 && points.every((p) => !p.onControl), points);
      for (const point of points) {
        await tab.evaluate(() => { history.replaceState(null, '', '#start'); window.__heard.action.length = 0; });
        await tab.mouse.click(point.x + dx, point.y + dy);
        await tab.waitForTimeout(120);
        const after = await tab.evaluate(() => ({hash: location.hash, actions: window.__heard.action.length, down: window.__down.at(-1)}));
        ok(`${id}: ${example} ${lines > 1 ? 'wrapped' : 'one-line'} row, ${point.kind}: a real click on the free area opens the record (R1)`, after.hash === url && after.actions === 0 && after.down?.[0] === point.x && after.down?.[1] === point.y, {...point, ...after, dx, url});
      }
    }
    ok(`${id}: #free-one is one line, #free-wrap wraps`, shape['#free-one'] === 1 && shape['#free-wrap'] > 1, shape);
    // The controls of a wrapped row still answer for themselves.
    await tab.evaluate(() => { history.replaceState(null, '', '#start'); window.__heard.action.length = 0; });
    await clickAt(tab, '#free-wrap li:first-child .sf-cards-action:last-child > *');
    await tab.waitForTimeout(150);
    const own = await tab.evaluate(() => ({hash: location.hash, heard: JSON.stringify(window.__heard.action)}));
    ok(`${id}: a wrapped row's own button sends action and does not open the record`, own.hash === '#start' && own.heard === '[{"id":"more","record":"n14"}]', own);
    await clickAt(tab, '#free-wrap li:first-child .sf-cards-action a');
    await tab.waitForTimeout(150);
    ok(`${id}: a wrapped row's link action opens its own address`, (await tab.evaluate(() => location.hash)) === '#program');
    ok(`${id}: no page or console error`, errors.length === 0, errors.slice(0, 4));
  } catch (error) {
    ok(`${id}: ran`, false, String(error.message).slice(0, 300));
  } finally {
    await context.close();
  }
}

async function runPrinted(browser, engine, width, theme, dir, load) {
  const id = `${engine} ${width} ${theme} ${dir} #${load} printed`;
  if (!snapshot) { ok(`${id}: snapshot present`, false); return; }
  const boxes = async (tab) => tab.evaluate(() => [...document.querySelectorAll('#printed article')].map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
  // Without script: the printed page works.
  pages.set(`/printed-${theme}-${dir}-off`, printedPage(theme, dir, {script: false}));
  const off = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, javaScriptEnabled: false, locale: dir === 'rtl' ? 'ar' : 'ru-RU'});
  const tabOff = await off.newPage();
  await tabOff.goto(`${base}/printed-${theme}-${dir}-off`);
  await tabOff.waitForLoadState('networkidle').catch(() => null);
  const noScript = await tabOff.evaluate(() => ({
    links: [...document.querySelectorAll('#printed article a.sf-cards-link')].map((a) => a.getAttribute('href')),
    ratio: (() => { const m = document.querySelector('#printed .sf-figure-media'); const r = m.getBoundingClientRect(); return r.width / r.height; })(),
    hit: (() => { const t = document.querySelector('#printed li:nth-child(2) .sf-cards-text').getBoundingClientRect(); return document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)?.closest('a')?.getAttribute('href'); })(),
    scrollX: document.scrollingElement.scrollWidth - window.innerWidth,
  }));
  const before = await boxes(tabOff);
  ok(`${id}: without script the printed cards are links, 16:9, the whole card pressable`, noScript.links.length === 4 && noScript.links.every(Boolean) && near(noScript.ratio, 16 / 9, 0.02) && noScript.hit === noScript.links[1] && noScript.scrollX <= 0, noScript);
  await clickAt(tabOff, '#printed li:nth-child(2) .sf-cards-text');
  await tabOff.waitForTimeout(150);
  ok(`${id}: without script a real click on the card's text follows its link`, (await tabOff.evaluate(() => location.hash)) === noScript.links[1]);
  await off.close();
  // With script: the same cards at the same places (no jump).
  pages.set(`/printed-${theme}-${dir}-on`, printedPage(theme, dir, {script: true}));
  const on = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: dir === 'rtl' ? 'ar' : 'ru-RU'});
  const tabOn = await on.newPage();
  const errors = [];
  tabOn.on('pageerror', (error) => errors.push(error.message));
  tabOn.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await tabOn.goto(`${base}/printed-${theme}-${dir}-on`);
  await settle(tabOn, () => customElements.get('sf-cards') && document.querySelector('#printed') && !document.querySelector('#printed [data-sf-static]') && document.querySelectorAll('#printed article').length === 4);
  const after = await boxes(tabOn);
  ok(`${id}: with script the element draws the same cards in place (no jump)`, JSON.stringify(after) === JSON.stringify(before), {before, after});
  ok(`${id}: no error after upgrade`, errors.length === 0, errors.slice(0, 3));
  await on.close();
  // Printed without records: read back, more appends.
  pages.set(`/printed-${theme}-${dir}-adopt`, printedPage(theme, dir, {script: true, records: false}));
  const adopt = await browser.newContext({viewport: {width, height: 900}, colorScheme: theme, locale: dir === 'rtl' ? 'ar' : 'ru-RU'});
  const tabA = await adopt.newPage();
  await tabA.goto(`${base}/printed-${theme}-${dir}-adopt`);
  await settle(tabA, () => customElements.get('sf-cards') && !document.querySelector('#printed [data-sf-static]') && document.querySelector('#printed-more button'));
  const adopted = await boxes(tabA);
  await tabA.locator('#printed-more button').first().click();
  await tabA.waitForTimeout(300);
  const ids = await tabA.evaluate(() => [...document.querySelectorAll('#printed li[data-sf-record]')].map((li) => li.dataset.sfRecord).join());
  ok(`${id}: printed cards without records are read back in place; more appends`, JSON.stringify(adopted) === JSON.stringify(before) && /,n10,n11$/u.test(ids) && ids.split(',').length === 6, {ids});
  await adopt.close();
}

// HOLD=1: serve the pages for a person or a debugger and print the address.
if (process.env.HOLD) {
  pages.set('/main-light-ltr', mainPage('light', 'ltr'));
  pages.set('/main-light-rtl', mainPage('light', 'rtl'));
  pages.set('/free-light-ltr', freePage('light', 'ltr'));
  pages.set('/free-light-rtl', freePage('light', 'rtl'));
  pages.set('/printed-light-ltr-off', printedPage('light', 'ltr', {script: false}));
  pages.set('/printed-light-ltr-on', printedPage('light', 'ltr', {script: true}));
  pages.set('/printed-light-ltr-adopt', printedPage('light', 'ltr', {script: true, records: false}));
  console.log(`serving ${base}`);
  await new Promise(() => {});
}
const started = Date.now();
for (const engine of ENGINES) {
  const browser = await LAUNCH[engine]();
  try {
    for (let load = 1; load <= LOADS; load += 1) {
      for (const width of WIDTHS) for (const theme of THEMES) for (const dir of DIRS) {
        if (!FREE_ONLY) await runMain(browser, engine, width, theme, dir, load);
        await runFree(browser, engine, width, theme, dir, load, 'none');
        if (engine === 'chromium') await runFree(browser, engine, width, theme, dir, load, 'active');
        if (!FREE_ONLY && (load === 1 || process.env.PRINTED_EVERY_LOAD)) await runPrinted(browser, engine, width, theme, dir, load);
      }
    }
  } finally {
    await browser.close();
  }
}
server.close();
const failed = results.filter((one) => !one.pass);
const report = {mutant: MUTANT || null, engines: ENGINES, loads: LOADS, widths: WIDTHS, themes: THEMES, dirs: DIRS, checks: results.length, failed: failed.length, seconds: Math.round((Date.now() - started) / 1000), failures: failed.slice(0, 60), dataOps: dataLog.length};
if (process.env.REPORT) writeFileSync(process.env.REPORT, JSON.stringify({...report, results}, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failed.length ? 1 : 0);
