#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--loads=3] [--channel=chrome]
//        [--browser=chromium|firefox|webkit|all] [--shots=dir] [--mutant=<name>]
//
// overflow="wrap" of sf-badge, sf-tag and sf-reference-link (owner decision
// 2026-12-26, q-69d8f898b2, option B: a long value in a record's field wraps
// inside its badge, the corner the round end of one line). Measured on the
// built bytes through the loader at 1440, 768 and 390 and at 390 with the text
// at 200 %, LTR and RTL, light and dark (the page's own theme), three loads:
//   - a short badge or tag with overflow="wrap" is the one without it: the same
//     box and the same pixels (4 steps of 255 aside), every size, line and look, two thin letters too;
//   - a long one wraps inside its box: two lines or more, nothing outside, not
//     wider than its place, its height the lines and the one-line rest;
//   - a wrapped badge's corner is half the height of its one-line twin;
//   - ordinary words stay whole in a label where every word fits; a word wider
//     than the room breaks (read from the browser itself, hyphens off), the class
//     --hyphens stands on that label alone, and a hyphen is drawn where the
//     browser has a dictionary for the language;
//   - a name and value badge (C317) stays one line;
//   - the picture and the cross of a tag stay on its centre;
//   - a row that does not wrap squeezes no word of a wrapping badge;
//   - the class --hyphens follows the width: narrow, wide, narrow again;
//   - a record's fields wrap, the same values in a table's cells keep one line;
//   - a wrapped tag or reference has no tooltip of a cut name;
//   - the console stays clean.
// Firefox and WebKit are held to the same boxes, corners and whole words; the
// drawn hyphen is counted in Chromium alone, the one that gives it a rect of
// its own, elsewhere the computed hyphens: auto is read.
// Mutants, each must go red: circle (the old corner), step (a ladder corner),
// nowrap (the sheet without the wrap), always (hyphens on every label),
// anywhere (words broken at any letter).
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const option = (name, fallback) => (process.argv.find((arg) => arg.startsWith(`--${name}=`)) ?? `--${name}=${fallback}`).slice(name.length + 3);
const loads = Number(option('loads', '3')) || 3;
const channel = option('channel', '');
const shots = option('shots', '');
const asked = option('browser', 'chromium');
const engines = asked === 'all' ? ['chromium', 'firefox', 'webkit'] : [asked];
if (!engines.every((name) => ['chromium', 'firefox', 'webkit'].includes(name))) throw new Error('--browser: chromium, firefox, webkit or all');
const mutant = option('mutant', '');
const MUTANTS = {
  circle: '.sf-badge.sf-badge--wrap { border-radius: var(--sf-radius-circle) !important; }',
  step: '.sf-badge.sf-badge--wrap { border-radius: var(--sf-radius-1) !important; }',
  nowrap: ':is(.sf-badge--wrap .sf-badge-text, .sf-tag--wrap .sf-tag-container, .sf-reference-link--wrap .sf-reference-link__link) { white-space: nowrap !important; }',
  always: ':is(.sf-badge-text, .sf-tag-container, .sf-reference-link__label) { -webkit-hyphens: auto !important; hyphens: auto !important; }',
  anywhere: ':is(.sf-badge--wrap .sf-badge-text, .sf-tag--wrap .sf-tag-container, .sf-reference-link--wrap .sf-reference-link__link) { word-break: break-all !important; }',
};
if (mutant && !MUTANTS[mutant]) throw new Error(`--mutant: one of ${Object.keys(MUTANTS).join(', ')}`);
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', join(out, 'smart', 'smart')],
];
const needed = [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css'), join(out, 'smart', 'smart', 'field-renderers', 'js', 'field-renderers.js')];
const absent = needed.filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);
const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2'};

const LONG = 'Согласование закупочной документации с региональным представительством и бухгалтерией';
const WORD = 'Высокопревосходительствующему';
const SHORT = 'Новый';
// Two thin letters: narrower than a size's round minimum leaves for the text.
const THIN = 'il';
const esc = (text) => String(text).replace(/[&<>"]/gu, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const element = (tagName, attributes) => `<${tagName} ${Object.entries(attributes).map(([key, value]) => (value === true ? key : `${key}="${esc(value)}"`)).join(' ')}></${tagName}>`;

// Each form with its settings but the words: name -> [tag, attributes].
const FORMS = {
  'badge-1/3': ['sf-badge', {size: '1/3'}],
  'badge-1/2': ['sf-badge', {size: '1/2', scheme: 'primary'}],
  'badge-1': ['sf-badge', {size: '1', status: 'warning'}],
  'badge-line-1': ['sf-badge', {line: '1', hue: 'teal'}],
  'badge-text': ['sf-badge', {line: 'text', hue: 'violet', 'root-style': '--sf-badge-padding-inline: var(--sf-space-1\\/2)'}],
  'badge-outline': ['sf-badge', {size: '1/2', appearance: 'outline', scheme: 'on-surface'}],
  'badge-outline-text': ['sf-badge', {line: 'text', appearance: 'outline', scheme: 'on-surface'}],
  'badge-icon': ['sf-badge', {size: '1/2', icon: 'check', status: 'success'}],
  'badge-tight': ['sf-badge', {size: '1', tight: true}],
  'tag': ['sf-tag', {kind: 'default', size: '1'}],
  'tag-inline': ['sf-tag', {kind: 'default', size: '1', inline: true, 'root-class': 'flex-none'}],
  'tag-close': ['sf-tag', {kind: 'default', size: '1', closable: true}],
  'tag-avatar': ['sf-tag', {kind: 'avatar', size: '1', 'avatar-text': 'АБ', closable: true}],
  'tag-icon': ['sf-tag', {kind: 'icon', size: '1/2', icon: 'sell', closable: false}],
  'tag-outline': ['sf-tag', {kind: 'default', size: '1/2', appearance: 'outline'}],
  'tag-status': ['sf-tag', {status: 'success', size: '1'}],
  'tag-filter': ['sf-tag', {kind: 'checkbox', size: '1', active: true}],
  'ref-line': ['sf-reference-link', {line: '1', appearance: 'plain', icon: '', href: '#a'}],
  'ref-size': ['sf-reference-link', {size: '1', href: '#a'}],
  'ref-card': ['sf-reference-link', {href: '#a'}],
};
const wordsOf = (name) => (FORMS[name][0] === 'sf-reference-link' ? 'label' : 'text');
const draw = (name, words, extra = {}) => element(FORMS[name][0], {...FORMS[name][1], [wordsOf(name)]: words, ...extra});

const pageOf = (theme, dir, zoom) => {
  const shorts = Object.keys(FORMS).flatMap((name) => [[name, SHORT], [`${name} thin`, THIN]].map(([key, words]) => ['truncate', 'wrap'].map((overflow) => `<div class="page-cell" data-short="${key}" data-overflow="${overflow}">${draw(name, words, overflow === 'wrap' ? {overflow} : {})}</div>`).join(''))).join('');
  const longs = Object.keys(FORMS).map((name) => [['long', LONG], ['word', WORD]].map(([kind, words]) => `<div class="page-place" data-form="${name}" data-kind="${kind}">${draw(name, words, {overflow: 'wrap'})}</div>`).join('')).join('');
  return `<!doctype html><html lang="ru" dir="${dir}" class="theme-${theme}" style="${zoom ? 'font-size: 200%' : ''}"><head><meta charset="utf-8">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/distr/core/css/core.css">
<style>
  .page-shorts { display: grid; grid-template-columns: repeat(2, 320px); }
  .page-cell { block-size: 96px; inline-size: 320px; overflow: hidden; padding: 8px; box-sizing: border-box; }
  .page-place { inline-size: ${zoom ? 340 : 200}px; margin: 8px; }
  .page-row { display: flex; flex-wrap: nowrap; gap: 8px; inline-size: 240px; margin: 8px; }
  .page-field { inline-size: ${zoom ? 340 : 220}px; margin: 8px; }
  .page-ref { position: absolute; inset-inline-start: -4000px; inline-size: 60px; -webkit-hyphens: auto; hyphens: auto; overflow-wrap: break-word; font: 16px sans-serif; }
</style>
${mutant ? `<style>${MUTANTS[mutant]}</style>` : ''}
<script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = {icons: {enabled: false}};</script>
<script src="/distr/core/js/core.js"></script></head><body style="margin:0">
<div class="page-shorts">${shorts}</div>
<div class="page-longs">${longs}</div>
<div class="page-place" data-pair>${element('sf-badge', {text: 'sf-wizard', value: '1.5.3', size: '1/2', appearance: 'outline', overflow: 'wrap'})}</div>
<div class="page-place" data-pair-plain>${element('sf-badge', {text: 'sf-wizard', value: '1.5.3', size: '1/2', appearance: 'outline'})}</div>
<div class="page-row" data-row>${element('sf-badge', {text: 'Согласование документации', overflow: 'wrap'})}<span style="flex: 0 1 200px">Соседний текст строки, который забирает место</span></div>
<div data-live style="inline-size: 120px; margin: 8px">${element('sf-badge', {text: WORD, overflow: 'wrap'})}</div>
<div data-fields></div>
<div class="page-ref" aria-hidden="true">${WORD}</div>
<script type="module" src="/distr/smart/field-renderers/js/field-renderers.js"></script>
</body></html>`;
};

const pages = {};
for (const theme of ['light', 'dark']) for (const dir of ['ltr', 'rtl']) for (const zoom of ['', '-200']) pages[`/${theme}-${dir}${zoom}.html`] = pageOf(theme, dir, Boolean(zoom));
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (pages[path]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
    return response.end(pages[path]);
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream'});
    return response.end(body);
  } catch {
    response.writeHead(404);
    return response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

// The farthest two pictures of one size stand apart in any channel, of 255.
const farthest = async (list) => {
  const data = await Promise.all(list.map(async (bytes) => {
    const image = new Image();
    image.src = `data:image/png;base64,${bytes}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const drawing = canvas.getContext('2d');
    drawing.drawImage(image, 0, 0);
    return {size: `${image.width}x${image.height}`, pixels: drawing.getImageData(0, 0, image.width, image.height).data};
  }));
  if (data[0].size !== data[1].size) return 255;
  return data[0].pixels.reduce((most, value, index) => Math.max(most, Math.abs(value - data[1].pixels[index])), 0);
};

// The page's own hands: read a drawn element, draw the fields.
const tools = () => {
  const num = (value) => Number.parseFloat(value) || 0;
  const ROOT = '.sf-badge, .sf-tag, .sf-reference-link';
  const WORDS = '.sf-badge-text, .sf-tag-container, .sf-reference-link__label';
  const rectOf = (one) => { const r = one.getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height}; };
  const linesOf = (rects) => {
    const tops = rects.map((rect) => rect.top + rect.height / 2).sort((a, b) => a - b);
    return tops.filter((top, index) => index === 0 || top - tops[index - 1] > 4).length;
  };
  window.probeRead = (place) => {
    const root = place.querySelector(ROOT);
    const words = root.querySelector(WORDS);
    const range = document.createRange();
    range.selectNodeContents(words);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
    const box = rectOf(root);
    const style = getComputedStyle(root);
    // A word that stands on more than one line is broken.
    const brokenWords = () => {
      const found = [];
      const walker = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of node.data.matchAll(/\S+/gu)) {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          if (linesOf([...range.getClientRects()].filter((rect) => rect.width > 0)) > 1) found.push(match[0]);
        }
      }
      return found;
    };
    const broken = brokenWords();
    // The browser's own answer to which words do not fit: with no hyphens at
    // all only a word wider than the room breaks.
    words.style.setProperty('hyphens', 'manual', 'important');
    const wide = brokenWords();
    words.style.removeProperty('hyphens');
    if (!words.getAttribute('style')) words.removeAttribute('style');
    const lines = linesOf(rects);
    const centre = (one) => { const r = one.getBoundingClientRect(); return (r.top + r.bottom) / 2 - (box.top + box.bottom) / 2; };
    return {
      box, lines, broken, wide,
      place: rectOf(place).width,
      radius: ['borderStartStartRadius', 'borderStartEndRadius', 'borderEndStartRadius', 'borderEndEndRadius'].map((name) => num(style[name])),
      line: num(getComputedStyle(words).lineHeight),
      hyphens: /--hyphens\b/u.test(root.className),
      wraps: /--wrap\b/u.test(root.className),
      css: getComputedStyle(words).hyphens,
      // Chrome gives a drawn hyphen a rect of its own.
      signs: rects.length - lines,
      outside: Math.max(0, ...rects.map((rect) => Math.max(box.left - rect.left, rect.right - box.right, box.top - rect.top, rect.bottom - box.bottom))),
      cut: words.scrollWidth - words.clientWidth > 1 && getComputedStyle(words).overflowX === 'hidden',
      tooltip: Boolean(place.querySelector('.sf-tag-tooltip, .sf-reference-link__name-tooltip')),
      parts: [...root.querySelectorAll('.sf-avatar, .sf-icon-button--close, :scope > .sf-icon, :scope > sf-icon > .sf-icon')].filter((one) => one.getBoundingClientRect().height > 0).map(centre),
    };
  };
  window.probeFields = async (long, word) => {
    const set = window.SF.fieldRenderers;
    const {render} = window.SF;
    const options = [{value: 'a', label: long}, {value: 'b', label: word}];
    const cases = {
      choice: [{key: 'choice', propertyType: 'choice', options}, 'a'],
      choices: [{key: 'choices', propertyType: 'choices', options}, ['a', 'b']],
      badges: [{key: 'badges', propertyType: 'choices', template: 'badges', options}, ['a', 'b']],
      user: [{key: 'user', propertyType: 'user'}, {label: long, avatarText: 'АБ', href: '#u'}],
      record: [{key: 'record', propertyType: 'record'}, {label: long, href: '#r'}],
      lookup: [{key: 'lookup', propertyType: 'lookup', multiple: true, options}, ['a', 'b']],
    };
    const holder = document.querySelector('[data-fields]');
    for (const [name, [field, value]] of Object.entries(cases)) {
      for (const mode of ['view', 'cell']) {
        const box = document.createElement('div');
        box.className = 'page-field';
        box.dataset.field = name;
        box.dataset.mode = mode;
        holder.append(box);
        const drawn = mode === 'view' ? set.renderViewField(field, value, {}) : set.renderCellField(field, value);
        if (typeof drawn === 'string') box.innerHTML = drawn;
        else if (drawn) render(drawn, box);
      }
    }
  };
  window.probeSettled = () => new Promise((done) => {
    const snap = () => [...document.querySelectorAll('.sf-badge, .sf-tag, .sf-reference-link')].map((one) => { const r = one.getBoundingClientRect(); return `${one.className}|${r.width}|${r.height}`; }).join(';');
    let last = snap(); let same = 0; let frames = 0;
    const tick = () => {
      const now = snap(); same = now === last ? same + 1 : 0; last = now; frames += 1;
      if (same >= 4 || frames > 180) done(frames <= 180); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
};

const failures = [];
const report = {views: 0, checks: 0, forced: 0, signed: 0, dictionary: null, fieldsDrawn: {}};
const near = (a, b, grain = 0.75) => Math.abs(a - b) <= grain;
if (shots) await mkdir(shots, {recursive: true});
const VIEWS = [[1440, ''], [768, ''], [390, ''], [390, '-200']];
for (const engine of engines) {
const browser = await playwright[engine].launch(engine === 'chromium' ? {...(channel ? {channel} : {}), ignoreDefaultArgs: ['--hide-scrollbars']} : {});
try {
  for (let load = 1; load <= loads; load += 1) for (const [width, zoom] of VIEWS) for (const theme of ['light', 'dark']) for (const dir of ['ltr', 'rtl']) {
    const view = `${engine} ${width}${zoom} ${theme} ${dir}`;
    const expect = (ok, check, detail) => {
      report.checks += 1;
      if (!ok) failures.push({where: `load ${load} ${view}`, check, detail});
    };
    const page = await browser.newPage({viewport: {width, height: 1000}, colorScheme: theme});
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(tools);
    await page.goto(`${base}/${theme}-${dir}${zoom}.html`);
    const drawn = () => page.waitForFunction(() => window.SF?.fieldRenderers?.renderViewField
      && [...document.querySelectorAll('sf-badge, sf-tag, sf-reference-link')].every((host) => host.querySelector('.sf-badge, .sf-tag, .sf-reference-link')), null, {timeout: 20000});
    await drawn();
    await page.evaluate(([long, word]) => window.probeFields(long, word), [LONG, WORD]);
    await drawn();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => ['.sf-badge', '.sf-tag', '.sf-reference-link'].every((one) => getComputedStyle(document.querySelector(one)).boxSizing === 'border-box'
      && getComputedStyle(document.querySelector(one)).display.includes('flex')), null, {timeout: 20000});
    expect(await page.evaluate(() => window.probeSettled()), 'the page comes to rest', {});
    report.views += 1;

    // 0. The dark views are dark: the page's own theme, not the colour scheme alone.
    const dark = await page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--sf-on-surface)';
      document.body.append(probe);
      const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
      canvas.fillStyle = getComputedStyle(probe).color;
      canvas.fillRect(0, 0, 1, 1);
      probe.remove();
      return canvas.getImageData(0, 0, 1, 1).data[0] > 128;
    });
    expect(dark === (theme === 'dark'), 'the theme is the one asked for', {dark});

    // 1. A short value: with the request and without it, the same pixels.
    const twins = {};
    for (const name of Object.keys(FORMS).flatMap((form) => [form, `${form} thin`])) {
      const cell = (overflow) => page.locator(`[data-short="${name}"][data-overflow="${overflow}"]`);
      const [plain, asked] = [await cell('truncate').evaluate((one) => window.probeRead(one)), await cell('wrap').evaluate((one) => window.probeRead(one))];
      twins[name] = plain;
      expect(near(plain.box.width, asked.box.width, 0.02) && near(plain.box.height, asked.box.height, 0.02), 'a short value keeps its box', {name, plain: plain.box, asked: asked.box});
      if (plain.lines === 1) {
        // One element at one place, the setting on and off again: two cells at
        // two places differ by the raster of their edges, wrap or no wrap. A
        // step or two of 255 is the raster of a round corner drawn again (the
        // setting off, on and off gives it too); another corner gives 17 and more.
        const element = cell('truncate').locator(FORMS[name.replace(/ thin$/u, '')][0]);
        const shot = async (value) => {
          await element.evaluate(async (one, overflow) => {
            if (overflow) one.setAttribute('overflow', overflow);
            else one.removeAttribute('overflow');
            await one.updateComplete;
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          }, value);
          const wraps = await cell('truncate').evaluate((one) => window.probeRead(one).wraps);
          expect(wraps === Boolean(value), 'the setting is taken', {name, value});
          return cell('truncate').screenshot({animations: 'disabled'});
        };
        const pixels = [await shot(''), await shot('wrap')];
        await shot('');
        const apart = pixels[0].equals(pixels[1]) ? 0 : await page.evaluate(farthest, pixels.map((one) => one.toString('base64')));
        expect(apart <= 4, 'a short value keeps its pixels', {name, apart});
      }
      expect(!asked.hyphens, 'a short value is not hyphenated', {name});
    }

    // 2. A long value and a long word.
    const dictionary = await page.evaluate(() => {
      const range = document.createRange();
      const ref = document.querySelector('.page-ref');
      range.selectNodeContents(ref);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
      return rects.length > new Set(rects.map((rect) => Math.round(rect.top + rect.height / 2))).size;
    });
    report.dictionary = dictionary;
    for (const place of await page.locator('[data-form]').all()) {
      const {form, kind} = await place.evaluate((one) => ({...one.dataset}));
      const item = await place.evaluate((one) => window.probeRead(one));
      const detail = {form, kind, ...item};
      expect(item.wraps, 'the class stands', detail);
      expect(item.lines >= 2 || (kind === 'word' && !item.hyphens), 'a long value takes several lines', detail);
      expect(item.outside < 1 && !item.cut, 'nothing is cut or leaves the box', detail);
      expect(item.box.width <= item.place + 0.75, 'not wider than its place', detail);
      expect(!item.tooltip, 'a value shown whole has no tooltip', detail);
      if (kind === 'long') {
        // A tag's picture or cross leaves its words less room than its longest
        // word at some widths: then, and only then, the label is hyphenated.
        expect(item.hyphens === item.wide.length > 0 && (item.css === 'auto') === item.hyphens, 'hyphenation only where a word does not fit', detail);
        if (!item.wide.length) expect(item.broken.length === 0, 'ordinary words stay whole', detail);
        else report.narrowLong = (report.narrowLong ?? 0) + 1;
      } else if (item.lines >= 2) {
        report.forced += 1;
        expect(item.hyphens && item.css === 'auto', 'a word wider than the room is hyphenated', detail);
        if (dictionary && engine === 'chromium') expect(item.signs > 0, 'the hyphen is drawn', detail);
        if (item.signs > 0) report.signed += 1;
      }
      const twin = twins[form];
      if (twin.lines === 1 && !form.startsWith('ref-')) {
        expect(near(item.box.height, twin.box.height + (item.lines - 1) * item.line, 1), 'the height is the lines and the one-line rest', {detail, twin: twin.box.height});
      }
      if (form.startsWith('badge') || form === 'tag-status') {
        expect(item.radius.every((corner) => near(corner, twin.box.height / 2)), 'the corner is the round end of one line', {form, radius: item.radius, half: twin.box.height / 2});
      }
      if (form === 'tag-close' || form === 'tag-avatar') {
        expect(item.parts.length > 0 && item.parts.every((off) => Math.abs(off) <= 1), 'the picture and the cross stay on the centre', {form, parts: item.parts});
      }
    }

    // 3. A name and value pair stays one line (C317).
    const pair = await page.evaluate(() => {
      const root = document.querySelector('[data-pair] .sf-badge');
      const plain = document.querySelector('[data-pair-plain] .sf-badge');
      return {name: root.className, plain: plain.className, box: root.getBoundingClientRect().height, twin: plain.getBoundingClientRect().height};
    });
    expect(pair.name === pair.plain && near(pair.box, pair.twin, 0.02), 'a name and value badge does not wrap', pair);

    // 4. A row that does not wrap squeezes no word.
    const row = await page.locator('[data-row]').evaluate((one) => window.probeRead(one));
    if (!zoom) expect(row.broken.length === 0 && row.outside < 1, 'a tight row breaks no word of the badge', row);

    // 5. The class follows the width, there and back, and rests.
    const live = page.locator('[data-live]');
    const walk = [];
    for (const size of [120, 900, 120]) {
      await live.evaluate((one, px) => { one.style.inlineSize = `${px}px`; }, size);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const rests = await page.evaluate(() => window.probeSettled());
      const item = await live.evaluate((one) => window.probeRead(one));
      walk.push({size, rests, hyphens: item.hyphens, lines: item.lines, height: item.box.height});
    }
    expect(walk.every((one) => one.rests) && walk[0].hyphens && !walk[1].hyphens && walk[1].lines === 1 && walk[2].hyphens
      && near(walk[0].height, walk[2].height), 'hyphenation follows the width', walk);

    // 6. A record's fields wrap, a table's cells do not.
    const fields = await page.evaluate(() => [...document.querySelectorAll('.page-field')].map((box) => ({
      field: box.dataset.field,
      mode: box.dataset.mode,
      room: box.clientWidth,
      items: [...box.querySelectorAll('.sf-badge, .sf-tag, .sf-reference-link')].map((root) => {
        const words = root.querySelector('.sf-badge-text, .sf-tag-container, .sf-reference-link__label');
        const range = document.createRange();
        range.selectNodeContents(words);
        const tops = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top / 4)));
        return {name: root.className, asks: /--wrap\b/u.test(root.className), lines: tops.size, width: root.getBoundingClientRect().width};
      }),
    })));
    for (const field of fields) {
      report.fieldsDrawn[`${field.field} ${field.mode}`] = field.items.length;
      if (field.mode === 'view') {
        expect(field.items.length > 0 && field.items.every((one) => one.asks), 'a record\'s field asks for the wrap', field);
        expect(field.items.some((one) => one.lines >= 2) && field.items.every((one) => one.width <= field.room + 0.75), 'a record\'s long value is shown on several lines', field);
      } else {
        expect(field.items.every((one) => !one.asks && one.lines <= 1), 'a table\'s cell keeps its one line', field);
      }
    }

    if (shots && load === 1) await page.screenshot({path: join(shots, `${engine}-${width}${zoom}-${theme}-${dir}.png`), fullPage: true});
    expect(errors.length === 0, 'console clean', errors);
    await page.close();
  }
} finally {
  await browser.close();
}
}
server.close();

const byCheck = {};
for (const failure of failures) byCheck[failure.check] = (byCheck[failure.check] ?? 0) + 1;
console.log(JSON.stringify({browser: channel || asked, mutant: mutant || null, report, failure_count: failures.length, by_check: byCheck, failures: failures.slice(0, 30)}, null, 1));
if (failures.length) {
  console.error(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('OVERFLOW_WRAP_OK');
