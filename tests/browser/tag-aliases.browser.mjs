#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// Dated tag aliases on a build (rename plan R0; the contract half is
// tests/tag-aliases.contract.test.mjs). For every `tag` row of the build's
// Smart manifests (compatibility.aliases "<sf-old>"), through the real Loader:
//
//   1. a page whose markup names only the old tag loads the renamed bundle
//      (smart/<new folder>/js/...) and upgrades the element; the old tag's
//      class is a subclass of the new tag's;
//   2. the old tag draws as the new one: the same computed geometry and
//      colours of the element and its parts, also where another component's
//      sheet names the tag (an icon button's close glyph, :is(new, old));
//   3. the first old-tag element is named once on the console with the new tag
//      and the date, however many there are, and noted in SF.deprecations;
//      a page with the new tag alone prints nothing.
//
// Everything is asked on both sides of the tags' last day (UNTIL): the page is
// given its day, never today's. On the day the console says the old tag works
// until then; from the next midnight UTC it says the tag was due to leave. The
// tag loads and draws the same on both.
//
// sf-close -> sf-button-close is the first row, with the glyph inside a close
// icon button as the case of another component's sheet.
//
// Wave R1 (2026-11-03) adds a sample of the renamed tags, each on two pages
// that differ only in the tag (4. below): sf-datepicker, sf-context-menu,
// sf-site-header, sf-icon-button and sf-composition-overlay. The old page loads
// the renamed bundle from its markup alone, every element of the drawn
// subtree has the same box and colours as on the new page, the console names
// the old tag once, and the new page prints no tag note.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join, resolve, sep} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const smartRoot = join(out, 'smart', 'smart');
const mounts = [
  ['/distr/core/', join(out, 'core', 'core')],
  ['/distr/rule/', join(out, 'core', 'rule')],
  ['/distr/component/', join(out, 'component', 'component')],
  ['/distr/utility/', join(out, 'utility', 'utility')],
  ['/distr/smart/', smartRoot],
];
for (const path of [join(out, 'core', 'core', 'js', 'core.js'), join(out, 'core', 'core', 'css', 'core.css')]) {
  if (!existsSync(path)) throw new Error(`asset not found: ${path}`);
}

// The rows, as the build ships them.
const rows = readdirSync(smartRoot)
  .filter((folder) => existsSync(join(smartRoot, folder, 'smart.manifest.json')))
  .flatMap((folder) => {
    const manifest = JSON.parse(readFileSync(join(smartRoot, folder, 'smart.manifest.json'), 'utf8'));
    return (manifest.compatibility?.aliases ?? [])
      .filter((alias) => /^<sf-[a-z0-9-]+>$/u.test(alias))
      .map((alias) => ({from: alias.slice(1, -1), to: manifest.custom_element, folder}));
  });
if (!rows.some((row) => row.from === 'sf-close' && row.to === 'sf-button-close')) throw new Error('the build carries no sf-close -> sf-button-close alias');

const head = (title) => `<!doctype html><html lang="ru" class="theme-light"><head><meta charset="utf-8"><title>${title}</title>
<link rel="stylesheet" href="/distr/core/css/core.css">
<script>
  window.sfPath = '/distr/';
  window.SF_BOOT_CONFIG = {cacheVersion: 'tag-aliases', pluginListVersion: 'tag-aliases',
    preloader: {enabled: false}, icons: {enabled: false}, smart: {base: true}, theme: false};
</script></head><body style="margin:16px">`;
const tail = '<script src="/distr/core/js/core.js"></script></body></html>';

// A close glyph inside a close icon button in the class markup, so the icon
// button's own sheet (smart/icon-button, :is(sf-button-close, sf-close)) is what
// colours it; <sf-icon-button> on the page asks the Loader for that sheet.
const inButton = (id, tag) => `<button id="${id}" type="button" class="sf-icon-button sf-icon-button--close sf-icon-button--default sf-icon-button--primary sf-icon-button--size-1 flex items-cross-center" aria-label="Закрыть"><${tag} size="1"></${tag}></button>`;

const pages = {
  // Only the old tag: the Loader has nothing else to go by.
  'old.html': `${head('old tag only')}
<div id="fixture" style="display:flex;gap:24px;align-items:center">
  <sf-close id="a" size="2"></sf-close>
  <sf-close id="b" size="1/2"></sf-close>
</div>${tail}`,
  // Both names side by side, alone and inside a close icon button.
  'both.html': `${head('old and new tag')}
<div id="fixture" style="display:flex;gap:24px;align-items:center">
  <sf-button-close id="new" size="3"></sf-button-close>
  <sf-close id="old" size="3"></sf-close>
  ${inButton('new-in-button', 'sf-button-close')}
  ${inButton('old-in-button', 'sf-close')}
  <sf-button-close id="plain" size="1"></sf-button-close>
  <sf-button-icon id="loader-asks-icon-button" icon="edit" aria-label="Редактировать"></sf-button-icon>
</div>${tail}`,
  // The new tag alone: a page that moved hears nothing.
  'new.html': `${head('new tag only')}
<div id="fixture"><sf-button-close id="n" size="2"></sf-button-close></div>${tail}`,
};

// 4. The R1 sample: the same markup under either name, the part that shows
// it drew, and the folder the Loader takes it from.
const SAMPLE = [
  {from: 'sf-datepicker', to: 'sf-input-date', folder: 'input-date', drawn: 'sf-input input',
    markup: (tag) => `<${tag} id="host" name="d" label="Дата" value="2026-09-03" locale="ru" style="inline-size:320px"></${tag}>`},
  {from: 'sf-context-menu', to: 'sf-menu-context', folder: 'menu-context', drawn: '.sf-context-menu-item',
    markup: (tag) => `<${tag} id="host" aria-label="Действия" entries='[{"id":"edit","text":"Изменить"},{"id":"copy","text":"Копировать"},{"id":"delete","text":"Удалить"}]'></${tag}>`},
  {from: 'sf-site-header', to: 'sf-header-site', folder: 'header-site', drawn: '.sf-site-header-row',
    markup: (tag) => `<${tag} id="host" collapse="none" size="1"></${tag}>`},
  {from: 'sf-icon-button', to: 'sf-button-icon', folder: 'button-icon', drawn: '.sf-icon-button',
    markup: (tag) => `<${tag} id="host" icon="edit" appearance="tonal" size="2" aria-label="Редактировать"></${tag}>`},
  {from: 'sf-composition-overlay', to: 'sf-editor-overlay', folder: 'editor-overlay', drawn: '[data-sf-overlay="connected"]',
    markup: (tag) => `<div id="canvas" style="position:relative;inline-size:600px;block-size:160px"><p>Абзац</p><p>Ещё абзац</p></div>
  <${tag} id="host" for="canvas" accepts="blocks" label="Структура страницы"></${tag}>`},
];
for (const one of SAMPLE) {
  for (const [kind, tag] of [['old', one.from], ['new', one.to]]) {
    pages[`${kind}-${one.folder}.html`] = `${head(`${tag}`)}
<div id="fixture" style="inline-size:900px">${one.markup(tag)}</div>${tail}`;
  }
}

const types = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8'};
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (pages[path.slice(1)]) {
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    return response.end(pages[path.slice(1)]);
  }
  const mount = mounts.find(([prefix]) => path.startsWith(prefix));
  if (!mount) { response.writeHead(404); return response.end(); }
  const file = resolve(mount[1], path.slice(mount[0].length));
  if (!file.startsWith(mount[1] + sep)) { response.writeHead(403); return response.end(); }
  try {
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream'});
    response.end(body);
  } catch {
    response.writeHead(404); response.end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;

const failures = [];
const evidence = {};

// The last day of the old tags, and the two sides of it.
const UNTIL = '2027-01-01';
const SIDES = [
  {name: 'on the last day', now: '2027-01-01T12:00:00Z', expired: false,
    note: (from, to) => new RegExp(`<${from}> is now <${to}>; the old tag works until (\\d{4}-\\d{2}-\\d{2})`, 'u')},
  {name: 'after the last day', now: '2027-01-02T00:00:00Z', expired: true,
    note: (from, to) => new RegExp(`${to}: tag ${from} was due to leave after (\\d{4}-\\d{2}-\\d{2}); write ${to}\\.`, 'u')},
];
// Any console line about an old tag, on either side.
const TAG_NOTE = /<sf-[a-z0-9-]+> is now <sf-|: tag sf-[a-z0-9-]+ was due to leave/u;

// The page's Date starts at `now` and runs on: a frozen clock would hold the
// Loader's own waits.
const setDay = (now) => {
  const shift = Date.parse(now) - Date.now();
  globalThis.Date = new Proxy(Date, {
    construct: (Real, args, target) => (args.length ? Reflect.construct(Real, args, target === globalThis.Date ? Real : target) : new Real(Real.now() + shift)),
    apply: (Real) => new Real(Real.now() + shift).toString(),
    get: (Real, key) => (key === 'now' ? () => Real.now() + shift : Reflect.get(Real, key)),
  });
};
async function newTab(browser, side) {
  const tab = await browser.newPage({viewport: {width: 1000, height: 600}});
  await tab.addInitScript(setDay, side.now);
  return tab;
}

// What draws: the host box and the glyph's parts, as the browser computes them.
const DRAWN = ['display', 'width', 'height', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'background-color', 'color'];
const ICON = ['width', 'height', 'background-color', 'mask-image', 'mask-size', 'mask-repeat'];
const drawn = (tab, selector) => tab.evaluate(([selector, drawnProps, iconProps]) => {
  const host = document.querySelector(selector);
  const root = host?.querySelector('.sf-close');
  const icon = host?.querySelector('.sf-close-icon');
  const pick = (node, props) => (node ? Object.fromEntries(props.map((prop) => [prop, getComputedStyle(node).getPropertyValue(prop)])) : null);
  const box = (node) => (node ? (({width, height}) => ({width: Math.round(width * 100) / 100, height: Math.round(height * 100) / 100}))(node.getBoundingClientRect()) : null);
  return {host: pick(host, ['display']), root: pick(root, drawnProps), icon: pick(icon, iconProps), rootBox: box(root), iconBox: box(icon)};
}, [selector, DRAWN, ICON]);

async function open(browser, side, name, ready) {
  const tab = await newTab(browser, side);
  const warnings = [];
  const errors = [];
  const scripts = [];
  tab.on('console', (message) => { if (message.type() === 'warning') warnings.push(message.text()); });
  tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
  tab.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname); });
  await tab.goto(`${base}/${name}`);
  await tab.waitForFunction(ready, null, {timeout: 15000});
  await tab.waitForTimeout(400);
  return {tab, warnings, errors, scripts};
}

async function probe(browser, side) {
  const evidence = {};
  const check = (name, pass, detail = {}) => { if (!pass) failures.push({name: `${side.name}: ${name}`, ...detail}); };
  const NOTE = side.note('sf-close', 'sf-button-close');
  // 1. Only the old tag.
  {
    const {tab, warnings, errors, scripts} = await open(browser, side, 'old.html',
      () => customElements.get('sf-close') && document.querySelectorAll('#fixture .sf-close').length === 2);
    const state = await tab.evaluate(() => ({
      oldIsSubclass: customElements.get('sf-close')?.prototype instanceof customElements.get('sf-button-close'),
      sizes: [...document.querySelectorAll('#fixture > sf-close')].map((host) => host.querySelector('.sf-close')?.className),
      deprecations: (window.SF?.deprecations?.list?.() ?? []).filter((note) => note.kind === 'tag'),
      selector: window.SF?.tags?.selector?.('sf-button-close'),
      canonical: window.SF?.tags?.canonical?.('sf-close'),
    }));
    const notes = warnings.filter((text) => NOTE.test(text));
    evidence.oldOnly = {scripts: scripts.filter((path) => /\/smart\//u.test(path)), state, notes, errors};
    check('old-tag markup alone loads the renamed bundle', scripts.some((path) => /\/smart\/button-close\/js\/button-close(\.min)?\.js$/u.test(path)), {scripts});
    check('the old tag is a subclass of the new tag\'s class', state.oldIsSubclass === true);
    check('both old-tag elements draw with their sizes', state.sizes[0]?.includes('sf-close--size-2') && state.sizes[1]?.includes('sf-close--size-1/2'), {sizes: state.sizes});
    check('the console names the new tag and the date once for two elements', notes.length === 1 && NOTE.exec(notes[0])?.[1] === UNTIL && warnings.filter((text) => TAG_NOTE.test(text)).length === 1, {notes, warnings});
    const note = state.deprecations.find((entry) => entry.from === 'sf-close');
    check('SF.deprecations notes the old tag with its replacement, its date and both uses', note?.to === 'sf-button-close' && note?.remove_after === UNTIL && (note?.expired === true) === side.expired && note?.count === 2, {deprecations: state.deprecations});
    check('SF.tags answers for both names', state.selector === ':is(sf-button-close, sf-close)' && state.canonical === 'sf-button-close', {selector: state.selector, canonical: state.canonical});
    check('no page error', errors.length === 0, {errors});
    await tab.close();
  }

  // 2. Old and new side by side.
  {
    const {tab, warnings, errors} = await open(browser, side, 'both.html',
      () => customElements.get('sf-close') && customElements.get('sf-button-close') && customElements.get('sf-button-icon')
        && document.querySelectorAll('#fixture .sf-close-icon').length === 5 && document.querySelector('#loader-asks-icon-button .sf-icon-button'));
    // The icon button's sheet is on the page before the glyphs are compared.
    await tab.waitForFunction(() => [...document.styleSheets].some((sheet) => /\/smart\/button-icon\/css\//u.test(sheet.href || '')), null, {timeout: 10000}).catch(() => {});
    const alone = {new: await drawn(tab, '#new'), old: await drawn(tab, '#old')};
    const inside = {new: await drawn(tab, '#new-in-button'), old: await drawn(tab, '#old-in-button'), plain: await drawn(tab, '#plain')};
    const notes = warnings.filter((text) => NOTE.test(text));
    evidence.sideBySide = {alone, inside, notes, errors};
    check('alone: the old tag draws exactly as the new one', JSON.stringify(alone.old) === JSON.stringify(alone.new) && alone.new.root !== null, {alone});
    check('in a close icon button: the old tag draws exactly as the new one', JSON.stringify(inside.old) === JSON.stringify(inside.new) && inside.new.icon !== null, {inside});
    check('the icon button\'s sheet reaches the glyph (its colour is not the glyph\'s own)',
      inside.new.icon?.['background-color'] !== inside.plain.icon?.['background-color'], {button: inside.new.icon, plain: inside.plain.icon});
    check('one console note for the old tag', notes.length === 1, {notes});
    check('no page error', errors.length === 0, {errors});
    await tab.close();
  }

  // 4. The R1 sample.
  evidence.sample = {};
  for (const one of SAMPLE) {
    const ready = ([tag, drawnSelector]) => customElements.get(tag) && document.querySelector('#host')?.matches(':defined')
      && (document.querySelector(`#host${drawnSelector}`) || document.querySelector(`#host ${drawnSelector}`));
    const note = side.note(one.from, one.to);
    const shots = {};
    for (const [kind, tag] of [['old', one.from], ['new', one.to]]) {
      const tab = await newTab(browser, side);
      const warnings = [];
      const errors = [];
      const scripts = [];
      tab.on('console', (message) => { if (message.type() === 'warning') warnings.push(message.text()); });
      tab.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) errors.push(error.message); });
      tab.on('request', (request) => { if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname); });
      await tab.goto(`${base}/${kind}-${one.folder}.html`);
      const settled = await tab.waitForFunction(ready, [tag, one.drawn], {timeout: 15000}).then(() => true, () => false);
      await tab.waitForTimeout(600);
      // Every element the host drew, in document order: its box and colours.
      const print = await tab.evaluate(() => {
        const host = document.querySelector('#host');
        const props = ['display', 'color', 'background-color', 'border-top-color', 'border-top-width', 'font-size', 'line-height', 'opacity', 'visibility'];
        const round = (value) => Math.round(value * 100) / 100;
        return [host, ...host.querySelectorAll('*')].slice(0, 80).map((node, index) => {
          const {x, y, width, height} = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {at: index ? node.localName : 'host', box: [round(x), round(y), round(width), round(height)],
            ...Object.fromEntries(props.map((prop) => [prop, style.getPropertyValue(prop)]))};
        });
      });
      const tagNotes = await tab.evaluate(() => (window.SF?.deprecations?.list?.() ?? []).filter((entry) => entry.kind === 'tag').map(({from, to, remove_after: until}) => ({from, to, until})));
      shots[kind] = {settled, print, notes: warnings.filter((text) => note.test(text)), tagWarnings: warnings.filter((text) => TAG_NOTE.test(text)), tagNotes, errors,
        bundles: scripts.filter((path) => /\/smart\//u.test(path))};
      await tab.close();
    }
    const {old, new: fresh} = shots;
    const sameDrawing = JSON.stringify(old.print) === JSON.stringify(fresh.print);
    const firstDiff = sameDrawing ? null : old.print.findIndex((entry, index) => JSON.stringify(entry) !== JSON.stringify(fresh.print[index]));
    evidence.sample[one.from] = {to: one.to, elements: fresh.print.length, host: fresh.print[0]?.box, sameDrawing,
      firstDiff: firstDiff === null ? null : {old: old.print[firstDiff], new: fresh.print[firstDiff]},
      oldBundles: old.bundles, oldNotes: old.notes, newTagWarnings: fresh.tagWarnings, errors: [...old.errors, ...fresh.errors]};
    const where = `${one.from} -> ${one.to}`;
    check(`${where}: both pages draw`, old.settled && fresh.settled && fresh.print.length > 1, {old: old.settled, new: fresh.settled});
    check(`${where}: old-tag markup alone loads smart/${one.folder}/`, old.bundles.some((path) => new RegExp(`/smart/${one.folder}/js/${one.folder}(\\.min)?\\.js$`, 'u').test(path)), {bundles: old.bundles});
    check(`${where}: the old tag draws exactly as the new one (geometry and colours of ${fresh.print.length} elements)`, sameDrawing, evidence.sample[one.from].firstDiff ?? {});
    check(`${where}: one console note naming the new tag and the date`, old.notes.length === 1 && note.exec(old.notes[0])?.[1] === UNTIL, {notes: old.notes, tagWarnings: old.tagWarnings});
    check(`${where}: SF.deprecations notes the old tag`, old.tagNotes.some((entry) => entry.from === one.from && entry.to === one.to && entry.until === UNTIL), {tagNotes: old.tagNotes});
    check(`${where}: the new tag alone prints no tag note`, fresh.tagWarnings.length === 0 && fresh.tagNotes.length === 0, {warnings: fresh.tagWarnings, tagNotes: fresh.tagNotes});
    check(`${where}: no page error`, old.errors.length === 0 && fresh.errors.length === 0, {errors: [...old.errors, ...fresh.errors]});
  }

  // 3. The new tag alone.
  {
    const {tab, warnings, errors} = await open(browser, side, 'new.html', () => document.querySelector('#n .sf-close-icon'));
    const tagNotes = await tab.evaluate(() => (window.SF?.deprecations?.list?.() ?? []).filter((note) => note.kind === 'tag'));
    evidence.newOnly = {warnings, tagNotes, errors};
    check('a page with the new tag alone prints no tag note', !warnings.some((text) => TAG_NOTE.test(text)) && tagNotes.length === 0, {warnings, tagNotes});
    check('no page error', errors.length === 0, {errors});
    await tab.close();
  }
  return evidence;
}

const browser = await chromium.launch();
try {
  for (const side of SIDES) evidence[side.name] = await probe(browser, side);
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify({rows, evidence, failures}, null, 2));
if (failures.length) process.exitCode = 1;
