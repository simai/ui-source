// The first paint of a Smart component (standard simai.smart-component 1.3.8
// §5.4, §7.3, gate 24; owner decision 2026-10-27: the static markup is a build
// snapshot). Shared by scripts/snapshot-first-paint.mjs, which writes the
// snapshots, and tests/browser/first-paint-gate.browser.mjs, which measures
// them. Node side only: a server for a build output, the page an example
// renders on, and what a component's folder declares.
//
// A component's first paint lives in its folder and ships with it (ui-builder
// copies every .html and .json under the entry's folder):
//
//   static/<template>/<example>.html           the host as a server prints it:
//                                              its attributes, a JSON island for
//                                              list and object settings, the
//                                              rendered markup marked
//                                              data-sf-static and the page's own
//                                              children
//   static/<template>/<example>.skeleton.html  the same with every text a bar
//                                              and every image a fill, for a
//                                              component whose data arrives late
//   static/sheets.json                         the sheets the markup needs
//
// An assembly's first paint is composed the same way per layout:
// static/<layout>/<example>.html.
//
// A component package (standard simai.component-package; ui-pro's) runs the
// same tools over its own build output: it declares its packages in a JSON
// file given as --config=<file> or FIRST_PAINT_CONFIG (see readConfig).
import {createServer} from 'node:http';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, extname, isAbsolute, join, resolve, sep} from 'node:path';

export const repo = resolve(new URL('..', import.meta.url).pathname);
export const smartRoot = join(repo, 'src', 'smart');

// Types whose values cannot live in an attribute (core/js/element-manifest.js
// PROPERTY_ONLY): a server gives them as a JSON island (§5.4).
export const PROPERTY_ONLY = new Set(['list', 'object', 'state']);

// What the runtime writes on a host that a server does not print: the
// markers of a started, styled element.
export const RUNTIME_ATTRIBUTES = [
  'data-sf-started', 'data-sf-style-ready', 'data-sf-style-pending', 'data-sf-snap-page',
  'data-sf-instance', 'data-sf-loaded', 'data-sf-upgraded', 'data-sf-ready', 'data-sf-masonry',
];

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/**
 * The run's configuration: --config=<file> on the command line, else the file
 * FIRST_PAINT_CONFIG names, else none. A package declares itself there instead
 * of editing these tools:
 *
 *   {
 *     "packages": {
 *       "pro": {
 *         "output": "<the package's built smart/ directory: rule.js and its component folders>",
 *         "base": "/distr/package/pro/"
 *       }
 *     }
 *   }
 *
 * Each package's output is served under its base (default
 * /distr/package/<name>/) and declared on every page as
 * SF_BOOT_CONFIG.packages.<name> = {base}, so the Loader fetches its rule.js
 * before the first scan, as on a page that uses the package. A base under a
 * free mount (/distr/smart/) is served after the free output: a package adds
 * to the Framework and never shadows it. Relative paths are read from the
 * file's folder. A top-level "now" (an ISO date-time) sets the package's
 * frozen clock (see clockOf).
 */
export function readConfig(argv = process.argv, env = process.env) {
  const flag = argv.find((one) => one.startsWith('--config='));
  const file = flag ? flag.slice('--config='.length) : env.FIRST_PAINT_CONFIG;
  if (!file) return {packages: {}};
  const config = readJson(file);
  const from = dirname(resolve(file));
  const packages = {};
  for (const [name, one] of Object.entries(config.packages ?? {})) {
    if (!/^[a-z][a-z0-9-]*$/u.test(name)) throw new Error(`${file}: "${name}" is not a package name`);
    if (!one?.output) throw new Error(`${file}: package ${name} names no output`);
    const output = isAbsolute(one.output) ? one.output : resolve(from, one.output);
    if (!existsSync(join(output, 'rule.js'))) throw new Error(`${file}: package ${name}: no rule.js in ${output}`);
    const base = `/${String(one.base ?? `/distr/package/${name}/`).replace(/^\/+|\/+$/gu, '')}/`;
    if (!base.startsWith('/distr/')) throw new Error(`${file}: package ${name}: its base must be under /distr/`);
    packages[name] = {output, base};
  }
  if (config.now === undefined) return {packages};
  if (!isInstant(config.now)) throw new Error(`${file}: "now" must be an ISO date-time with its offset, e.g. ${FIRST_PAINT_NOW}`);
  return {packages, now: config.now};
}

/**
 * The clock of a first-paint page is frozen (dispatcher decision 2026-10-28):
 * a component that reads the date (sf-chat-threads groups by today, yesterday
 * and earlier) would otherwise print a different snapshot every midnight.
 * Before any page code runs, Date and Date.now give one instant -- the
 * example's "first-paint": {"now": "<ISO>"}, else the run configuration's
 * "now", else FIRST_PAINT_NOW; timers and performance.now() keep running.
 * The snapshot and gate 24 freeze the same instant, so the gate measures
 * what was printed.
 */
export const FIRST_PAINT_NOW = '2026-10-27T12:00:00+03:00';
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/u;
export const isInstant = (value) => typeof value === 'string' && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value));
export function clockOf(example, run = config) {
  const declared = example?.['first-paint']?.now;
  if (declared !== undefined) {
    if (!isInstant(declared)) throw new Error(`${example.name}: "first-paint" now must be an ISO date-time with its offset, e.g. ${FIRST_PAINT_NOW}`);
    return declared;
  }
  return run?.now ?? FIRST_PAINT_NOW;
}
/**
 * The platform every first-paint page reports (group build 25; ui-editor set
 * gates, run 46751067131). sf-kbd and every shortcut label read the
 * platform (component.kbd isApplePlatform: navigator.userAgentData.platform,
 * else navigator.platform) and print ⌘ ⇧ ⌥ on a Mac, Ctrl Shift Alt
 * elsewhere, so a snapshot printed on a Mac was stale on a Linux runner and
 * the other way round. The snapshots are the Mac's, as they were printed.
 */
export const SNAPSHOT_PLATFORM = Object.freeze({platform: 'MacIntel', userAgentDataPlatform: 'macOS'});

/** Pins the page's platform to SNAPSHOT_PLATFORM in every frame; call before page.goto. */
export async function pinPlatform(page) {
  await page.addInitScript(({platform, userAgentDataPlatform}) => {
    const define = (target, value) => {
      if (target) Object.defineProperty(target, 'platform', {get: () => value, configurable: true});
    };
    const nav = globalThis.navigator;
    if (!nav) return;
    define(Object.getPrototypeOf(nav), platform);
    if (nav.userAgentData) define(Object.getPrototypeOf(nav.userAgentData), userAgentDataPlatform);
  }, SNAPSHOT_PLATFORM);
}

/**
 * Freezes the page's clock at the example's instant and pins its platform
 * (pinPlatform), so a snapshot is the same on every machine; call before
 * page.goto.
 */
export async function freezeClock(page, example, run = config) {
  await page.clock.setFixedTime(new Date(clockOf(example, run)));
  await pinPlatform(page);
}

export const config = readConfig();

// Assemblies whose composed first paint is snapshotted and gated besides the
// components' own: src/smart/<folder> with "kind": "assembly", and the test
// assemblies of Framework parts here.
export const assemblyFixtures = join(repo, 'tests', 'fixtures', 'first-paint');

const kindOf = (root, folder) => readJson(join(root, folder, 'component.json')).kind ?? 'leaf';

/** Every component folder with a component.json, sorted, with what the first paint needs of it. */
export function components(root = smartRoot, only = []) {
  return readdirSync(root)
    .filter((folder) => existsSync(join(root, folder, 'component.json')) && kindOf(root, folder) !== 'assembly')
    .filter((folder) => !only.length || only.includes(folder))
    .sort()
    .map((folder) => describe(root, folder));
}

export function describe(root, folder) {
  const dir = join(root, folder);
  const manifest = readJson(join(dir, 'component.json'));
  const examplesFile = join(dir, typeof manifest.examples === 'string' ? manifest.examples : 'examples.json');
  let examples = existsSync(examplesFile) ? readJson(examplesFile).examples : null;
  // A component without examples is drawn with its defaults.
  if (!Array.isArray(examples) || !examples.length) examples = [{name: 'default', title: 'Defaults', settings: {}}];
  const skeleton = manifest.presentation?.skeleton ?? null;
  return {
    folder,
    dir,
    tag: manifest.tag,
    manifest,
    examples,
    // An overlay is closed at the first paint: its first paint is its trigger
    // (a closed dropdown's field), never the open surface (dispatcher decision,
    // 2026-10-27).
    overlay: Boolean(manifest.layer) || (manifest['side-effects'] ?? []).includes('portal'),
    // Late data (§5.4): settings that arrive after the first paint. The
    // skeleton is derived from the snapshot unless skeleton.html is declared.
    late: Array.isArray(skeleton?.late) ? skeleton.late : (manifest.port ? Object.keys(manifest.settings ?? {}).filter((name) => PROPERTY_ONLY.has(manifest.settings[name]?.type)) : []),
    skeletonFile: skeleton?.file ? join(dir, skeleton.file) : null,
    skeletonRepeat: skeleton?.repeat ?? null,
    hasPort: Boolean(manifest.port),
  };
}

/**
 * Whether an example gives late data (§5.4): a late setting with a value. An
 * explicitly empty list is data too -- the empty state -- but nothing to hold a
 * box for: its first paint is its static markup, and it has no skeleton.
 */
export function givesLateData(component, example) {
  return lateGiven(component, example).length > 0;
}

/** The late settings an example gives (a value, not an empty list). */
export function lateGiven(component, example) {
  const settings = example.settings ?? {};
  return component.late.filter((name) => name in settings && settings[name] !== null && settings[name] !== undefined
    && !(Array.isArray(settings[name]) && !settings[name].length));
}

/**
 * The late lists a skeleton names in data-sf-late (element-manifest.js
 * sfLateHeld): only for a component with more than one late list, so a job
 * printed without steps holds its counters alone. A component with one late
 * list prints none -- its skeleton holds that list, as it always did.
 */
export function lateHeld(component, names) {
  return component.late.length > 1 ? component.late.filter((name) => names.includes(name)) : [];
}

/**
 * How large a snapshot may be (owner decision 2026-10-27): 8 KB, a first
 * paint is the closed, resting element. An example whose first paint is
 * larger by nature (a palette of swatches) says so and why:
 *   "first-paint": {"max-bytes": 20000, "why": "..."}
 * Answers the problem with a file of `bytes`, or null.
 */
export const SNAPSHOT_MAX_BYTES = 8192;
export function sizeProblem(example, bytes) {
  const first = example['first-paint'] ?? null;
  // "now" alone (clockOf) declares no size.
  const declared = first && ('max-bytes' in first || 'why' in first || !('now' in first)) ? first : null;
  if (declared && (!Number.isInteger(declared['max-bytes']) || !String(declared.why ?? '').trim())) {
    return `${example.name}: "first-paint" needs an integer max-bytes and a why`;
  }
  const max = declared ? declared['max-bytes'] : SNAPSHOT_MAX_BYTES;
  if (bytes <= max) return null;
  return declared
    ? `${example.name}: ${bytes} bytes, over its declared ${max}`
    : `${example.name}: ${bytes} bytes, over ${SNAPSHOT_MAX_BYTES} (a closed surface prints closed; a larger first paint declares "first-paint": {"max-bytes", "why"} in its example)`;
}

/**
 * An example's port answers (§4.9): a component fed through a host port, not
 * a setting, declares in its example what a fake port answers, and the gate
 * hands that port over as the late data of phase 3. The example's `port`:
 *
 *   {"id": "<port id, default the manifest's>", "version": "...", "capabilities": ...,
 *    "answers": {"<intent>": <answer>, "*": <any other intent>},
 *    "methods": {"<method>": <answer>}, "delay": <ms, default 0>}
 *
 * `raise(intent, payload)` answers answers[intent] (else answers["*"], else
 * {outcome: "refused", reason: "not-in-example"}); every name of `methods` is a
 * method answering its value. Answers are copied, so a component may keep them.
 */
export function portOf(component, example) {
  const port = example.port;
  if (!port) return null;
  if (typeof port !== 'object' || Array.isArray(port)) throw new Error(`${component.folder}/${example.name}: port must be an object`);
  if (!component.hasPort) throw new Error(`${component.folder}/${example.name}: gives a port, the manifest declares none`);
  const id = port.id ?? component.manifest.port?.id ?? '';
  return {id, version: port.version ?? component.manifest.port?.version ?? '', capabilities: port.capabilities ?? null,
    answers: port.answers ?? {}, methods: port.methods ?? {}, delay: Number(port.delay ?? 0)};
}

// The page side of portOf: a function source that builds the fake port from
// its description in the page.
export const FAKE_PORT = `(spec) => {
  const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const later = (value) => new Promise((settle) => setTimeout(() => settle(copy(value)), spec.delay || 0));
  const port = {id: spec.id, port: spec.id, version: spec.version, calls: [],
    raise(intent, payload) {
      port.calls.push(intent);
      const answers = spec.answers || {};
      return later(Object.prototype.hasOwnProperty.call(answers, intent) ? answers[intent]
        : Object.prototype.hasOwnProperty.call(answers, '*') ? answers['*'] : {outcome: 'refused', reason: 'not-in-example'});
    }};
  if (spec.capabilities !== null && spec.capabilities !== undefined) port.capabilities = copy(spec.capabilities);
  for (const [name, answer] of Object.entries(spec.methods || {})) port[name] = () => { port.calls.push(name); return later(answer); };
  return port;
}`;

/** The member of a setting or value name, or null for a plain attribute (aria-label). */
export function memberOf(manifest, name) {
  return manifest.settings?.[name] ?? manifest.values?.[name] ?? null;
}

/**
 * How an example is put on a page: the host's attributes, its JSON island and
 * its children. Overlays drop `open` (closed at the first paint). `drop`
 * leaves out settings (the late data of a skeleton).
 */
export function hostSpec(component, example, {drop = []} = {}) {
  const {manifest, overlay} = component;
  const attributes = [];
  const island = {};
  for (const [name, value] of Object.entries(example.settings ?? {})) {
    if (drop.includes(name)) continue;
    if (overlay && name === 'open') continue;
    const member = memberOf(manifest, name);
    const type = member?.type ?? 'string';
    if (PROPERTY_ONLY.has(type)) { island[name] = value; continue; }
    if (value === null || value === undefined) continue;
    if (type === 'boolean') {
      if (value === true) attributes.push([name, '']);
      else if (member?.optional || member?.default === true) attributes.push([name, 'false']);
      continue;
    }
    // A boolean given to a setting that is not one (star: false for an enum
    // of '', off, on): present when true, absent when false.
    if (typeof value === 'boolean') {
      if (value) attributes.push([name, '']);
      continue;
    }
    attributes.push([name, typeof value === 'object' ? JSON.stringify(value) : String(value)]);
  }
  for (const [name, value] of Object.entries(example.attributes ?? {})) {
    if (value === false || value === null) continue;
    attributes.push([name, value === true ? '' : String(value)]);
  }
  const children = [].concat(example.children ?? []).join('');
  const slots = Object.entries(example.slots ?? {});
  return {tag: component.tag, attributes, island, children, slots, markup: example.markup ?? null, parent: example.parent ?? null};
}

export const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// A JSON island must not end its <script> early.
export const islandText = (data) => JSON.stringify(data).replace(/</g, '\\u003c');

/** The folder of a template's snapshots, and the files of one example. */
export const staticDir = (component, template = 'default') => join(component.dir, 'static', template);
export const exampleFiles = (component, example) => {
  const template = example.template && example.template !== 'skeleton' ? example.template : 'default';
  const dir = staticDir(component, template);
  return {dir, html: join(dir, `${example.name}.html`), skeleton: join(dir, `${example.name}.skeleton.html`)};
};

// ---------- a server for a build output ----------

const TYPES = new Map([
  ['.js', 'text/javascript'], ['.mjs', 'text/javascript'], ['.css', 'text/css'], ['.json', 'application/json'],
  ['.woff2', 'font/woff2'], ['.woff', 'font/woff'], ['.svg', 'image/svg+xml'], ['.html', 'text/html'], ['.png', 'image/png'],
]);

/**
 * Whether a root is a distribution (the published `distr/` of a pair:
 * core/js/core.js, rule/, component/, utility/, smart/ side by side) rather
 * than a build output (ui-builder's core/core, core/rule, component/component,
 * utility/utility, smart/smart).
 */
export const isDistribution = (root) => existsSync(join(root, 'core', 'js', 'core.js')) && existsSync(join(root, 'smart'));

/** The /distr/ mounts of a build output or of a distribution. */
export function outputMounts(given) {
  // Absolute: a file is served only from inside its mount (a relative root
  // served nothing).
  const out = resolve(given);
  if (isDistribution(out)) return ['core', 'rule', 'component', 'utility', 'smart'].map((part) => [`/distr/${part}/`, join(out, part)]);
  return [
    ['/distr/core/', join(out, 'core', 'core')],
    ['/distr/rule/', join(out, 'core', 'rule')],
    ['/distr/component/', join(out, 'component', 'component')],
    ['/distr/utility/', join(out, 'utility', 'utility')],
    ['/distr/smart/', join(out, 'smart', 'smart')],
  ];
}

/**
 * Serves <output>/{core,component,utility,smart} under /distr/ (or a
 * distribution's core/, rule/, component/, utility/, smart/; isDistribution) and the pages
 * put in `pages` (path -> html). `onRequest(path)` hears every request;
 * `delay(path)` holds a response back (ms). Port 0 by default: never a fixed
 * port unless the caller names one (`port`).
 */
export async function serveOutput(out, {pages = new Map(), onRequest = () => {}, delay = () => 0, packages = config.packages, fonts = 'measured', port = 0} = {}) {
  const mounts = outputMounts(out);
  for (const [, path] of mounts) if (!existsSync(path)) throw new Error(`${path} not found: the build output root holds core/, component/, utility/, smart/`);
  // The declared packages, after the free output (never in its place).
  for (const {base, output} of Object.values(packages)) mounts.push([base, output]);
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    onRequest(path, url);
    const wait = delay(path);
    if (wait) await new Promise((settle) => setTimeout(settle, wait));
    if (pages.has(path)) {
      const type = TYPES.get(extname(path)) ?? 'text/html';
      response.writeHead(200, {'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store'});
      response.end(pages.get(path));
      return;
    }
    // The first mount that holds the file: the free output, then a package.
    let file = '';
    for (const [prefix, root] of mounts) {
      if (!path.startsWith(prefix)) continue;
      const one = resolve(root, path.slice(prefix.length));
      if (one.startsWith(root + sep) && existsSync(one) && !statSync(one).isDirectory()) { file = one; break; }
    }
    if (!file) {
      response.writeHead(404);
      response.end();
      return;
    }
    const type = TYPES.get(extname(file)) ?? 'application/octet-stream';
    response.writeHead(200, {'content-type': /^(text|application\/json|image\/svg)/u.test(type) ? `${type}; charset=utf-8` : type});
    const bytes = readFileSync(file);
    response.end(type === 'text/css' && fonts === 'measured' ? measuredFonts(bytes.toString('utf8')) : bytes);
  });
  await new Promise((settle, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', settle); });
  return {server, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((settle) => server.close(settle))};
}

/**
 * The text faces a snapshot is measured in (decision 2026-10-27, recorded in
 * docs/developer/first-paint-snapshots.md): Inter, always. On a page the faces
 * are `font-display: optional` -- a cold visit stays on the metric fallback
 * rather than move its layout late -- so which face a snapshot page set its
 * text in was a race, and a width the code measured moved by 1-2 px from run
 * to run. The server of these tools serves the sheets with the text faces
 * `block` instead, and the pages wait for them (fontsReady), so the snapshots
 * and the gate are measured in the face the page is designed in. The sheets a
 * page gets are not touched. `fonts: 'as-shipped'` serves them unchanged.
 */
export function measuredFonts(css) {
  return css.replace(/@font-face\s*\{[^}]*\}/gu, (face) => (/font-family:\s*["']?Inter Variable/u.test(face)
    ? face.replace(/font-display:\s*optional/u, 'font-display: block') : face));
}

/**
 * In the page: every Inter face the stage's text needs is loaded, and the
 * text is set in it. Fails (an Error) when Inter is not there, so a snapshot
 * is never taken in the fallback.
 */
export const fontsReady = async (selector = '#stage') => {
  const root = document.querySelector(selector) ?? document.body;
  const text = root.textContent || '';
  // No text at all (an icon-only control): no face to wait for.
  if (!text.trim()) return 0;
  const styles = new Set([...root.querySelectorAll('*')].concat(root).map((el) => {
    const style = getComputedStyle(el);
    return /Inter Variable/u.test(style.fontFamily) ? `${style.fontStyle} ${style.fontWeight} 16px "Inter Variable"` : null;
  }).filter(Boolean));
  await Promise.all([...styles].map((font) => document.fonts.load(font, text)));
  await document.fonts.ready;
  const inter = [...document.fonts].filter((face) => face.family.replace(/["']/gu, '') === 'Inter Variable');
  const used = inter.filter((face) => face.status !== 'unloaded');
  if (styles.size && (!used.length || used.some((face) => face.status !== 'loaded'))) {
    throw new Error(`Inter is not loaded (${used.map((face) => face.status).join(', ') || 'no face asked for'})`);
  }
  return used.length;
};

// ---------- taking a first paint in the browser ----------
// Shared by scripts/snapshot-first-paint.mjs (a component's examples) and
// tools/first-paint/print.mjs (a page's own markup): the same page, the same
// settling, the same serializer (first-paint-page.js).

/** The browser context of a first-paint page. */
export const PAGE_CONTEXT = {viewport: {width: 1280, height: 800}, reducedMotion: 'reduce'};

const pause = (ms) => new Promise((settle) => setTimeout(settle, ms));

/**
 * Watches a page's requests: `sheets` collects the path of every stylesheet
 * it asks for, `quiet(until)` waits until nothing is in flight and nothing was
 * asked for in 600 ms (or `until`, a Date.now() deadline).
 */
export function watchRequests(page) {
  const net = {inflight: 0, last: Date.now(), sheets: []};
  page.on('request', (request) => {
    net.inflight += 1;
    net.last = Date.now();
    const url = new URL(request.url());
    if (url.pathname.endsWith('.css')) net.sheets.push(url.pathname);
  });
  const settle = () => { net.inflight -= 1; net.last = Date.now(); };
  page.on('requestfinished', settle);
  page.on('requestfailed', settle);
  net.quiet = async (until) => {
    while ((net.inflight > 0 || Date.now() - net.last < 600) && Date.now() < until) await pause(50);
  };
  return net;
}

/**
 * The drawn page's first paint (window.__sfFirstPaintSerialize), once it has
 * settled: Inter loaded (measuredFonts), the network quiet, and three
 * serializations 250 ms apart agree (a measured style, such as the
 * composition overlay's clip-path, takes a while on a loaded machine).
 */
export async function serializeSettled(page, net, prefix) {
  // Measured in Inter, never the fallback (measuredFonts).
  await page.evaluate(fontsReady);
  await net.quiet(Date.now() + 15000);
  let html = '';
  let agreed = 0;
  for (let tries = 0; tries < 16 && agreed < 2; tries += 1) {
    await page.evaluate(() => new Promise((settle) => requestAnimationFrame(() => requestAnimationFrame(settle))));
    const next = await page.evaluate((prefix) => window.__sfFirstPaintSerialize({prefix}), prefix);
    agreed = next === html ? agreed + 1 : 0;
    html = next;
    await page.waitForTimeout(250);
  }
  return html;
}

/**
 * A sheet the Loader asks for a moment later (a utility its idle scan finds)
 * belongs to the first paint too: the list is taken once the page has been
 * idle and then quiet again.
 */
export async function settleSheets(page, net) {
  const settled = Date.now() + 10000;
  await page.evaluate(() => new Promise((settle) => requestIdleCallback(() => requestIdleCallback(settle, {timeout: 3000}), {timeout: 3000})));
  await pause(400);
  await net.quiet(settled);
}

/** The boot of a page with the Framework: core.css, the theme class, core.js. */
export const BOOT_CONFIG = {
  cacheVersion: 'first-paint',
  pluginListVersion: 'first-paint',
  preloader: {enabled: false},
  // A closed window's or drawer's first paint is the layer at rest, before
  // its content starts (core layer-stack.js startClosedLayerContent): that
  // start waits for the browser to be idle, and the picture and its sheets
  // must not depend on when that came.
  startClosedLayerContent: false,
  // The snapshot asks the elements for their printed stand-ins: parts only
  // the static markup shows, at a step the live element draws otherwise
  // (sf-menu's tablet rail, C436 section 10, GB22 return R1). A live page
  // never sets it, so its elements carry no such part.
  printStandIns: true,
  ...(Object.keys(config.packages).length
    ? {packages: Object.fromEntries(Object.entries(config.packages).map(([name, {base}]) => [name, {base}]))} : {}),
};
export const head = ({sheets = ['/distr/core/css/core.css'], scripts = true, title = 'first paint', extra = '', lang = 'ru'} = {}) => `<!doctype html>
<html lang="${esc(lang)}" class="theme-light"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><link rel="icon" href="data:,">
${sheets.map((href) => `<link rel="stylesheet" href="${href}">`).join('\n')}
${scripts ? `<script>window.sfPath='/distr/';window.sfSmartPath='/distr/';window.SF_BOOT_CONFIG=${JSON.stringify(BOOT_CONFIG)};</script>` : ''}
${scripts ? languageScriptOf(lang) : ''}
${extra}</head>`;
// The page is Russian: its words come from the ru language file, included
// before core as a site does (owner decision C282). Without it the Loader
// would hold the components for the parts' fetch and the picture would wait
// on the network; with it the words are in the registry before core runs.
export const languageScript = '<script src="/distr/core/lang/ru.js"></script>';
// Another page language (a site's English page): its own language file, the
// same way. A language the build has no file for is refused by the caller
// (tools/first-paint/render.mjs), never drawn in the wrong words.
export const languageScriptOf = (lang = 'ru') => (lang === 'ru' ? languageScript : `<script src="/distr/core/lang/${esc(lang)}.js"></script>`);
export const coreScript = '<script src="/distr/core/js/core.js"></script>';

// ---------- drawing one example ----------
// Shared by scripts/snapshot-first-paint.mjs (the committed snapshots) and
// tools/first-paint/render.mjs (a component from settings): one page, one
// wait, one settling, so a render from an example's settings is its snapshot.

// Every snapshot is taken on one clock: sf-time prints the zone it writes in
// (owner decision C183 (3): «…, Москва (UTC+3)»), so a snapshot taken on a
// machine elsewhere would differ by its zone. Moscow, as the manifest probes
// (fix/time-probes-tz).
export const SNAPSHOT_TIME_ZONE = 'Europe/Moscow';

/** The page spec of an example: its host (hostSpec) and its late data. */
export function exampleSpec(component, example) {
  return {...hostSpec(component, example), late: component.late, lateHeld: lateHeld(component, lateGiven(component, example))};
}

/**
 * Draws one example on a page of its own and serializes its first paint: the
 * stage, first-paint-page.js marking what the page gave, the Loader, then
 * the element drawn (a closed overlay: started) and settled. `site` serves
 * `pages`, which must hold /first-paint-page.js; `after(page, html)` runs on
 * the drawn page before it closes (the skeleton). Answers {html, sheets,
 * errors, after}: sheets are request paths (/distr/...), in request order.
 */
export async function drawExample({browser, site, pages, path, title = path, component, example, spec = exampleSpec(component, example), prefix, lang = 'ru', timezoneId = SNAPSHOT_TIME_ZONE, timeout = 20000, run = config, after = null, address = null}) {
  const html = `${head({title, lang, extra: '<script src="/first-paint-page.js"></script>'})}<body>
<main id="stage"></main>
<script>window.__sfFirstPaintBuild(${JSON.stringify(spec).replace(/</g, '\\u003c')});</script>
${coreScript}
</body></html>`;
  if (!address) pages.set(path, html);
  const context = await browser.newContext({...PAGE_CONTEXT, timezoneId});
  const page = await context.newPage();
  // A page with an address of its own (tools/first-paint/render.mjs `url`):
  // the page is answered at that address and every request under its origin
  // is served by `site`, so what a component resolves against the page's
  // address (a link's full URL) is the same on every run, whatever port the
  // server took.
  let target = `${site.origin}${path}`;
  if (address) {
    const at = new URL(address);
    target = at.href;
    await page.route((url) => url.origin === at.origin, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === at.pathname && url.search === at.search) return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: html});
      return route.fetch({url: `${site.origin}${url.pathname}${url.search}`}).then((response) => route.fulfill({response}), () => route.abort());
    });
  }
  await freezeClock(page, example, run);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // The sheets this page asks for: the first paint needs every one.
  const net = watchRequests(page);
  try {
    await page.goto(target, {waitUntil: 'load'});
    // Drawn; a closed overlay draws nothing until it opens (its first paint
    // is what it has then, often nothing).
    await page.waitForFunction((overlay) => {
      const host = window.__sfFirstPaintHost;
      if (!host || !customElements.get(host.localName)) return false;
      if (window.__sfFirstPaintHosts.some((one) => 'isRendered' in one && !overlay && one.isRendered !== true)) return false;
      if (overlay) return host.hasAttribute('data-sf-started') || !host.constructor.manifest;
      return 'isRendered' in host ? host.isRendered === true : true;
    }, component.overlay, {timeout});
    const drawn = await serializeSettled(page, net, prefix);
    const later = after ? await after(page, drawn) : null;
    await settleSheets(page, net);
    return {html: drawn, sheets: [...new Set(net.sheets)], errors, after: later};
  } finally {
    await context.close();
    if (!address) pages.delete(path);
  }
}

/** The assemblies, each with its layouts' HTML and the folders of its parts. */
export function assemblies(only = []) {
  const found = [];
  for (const root of [smartRoot, assemblyFixtures]) {
    if (!existsSync(root)) continue;
    for (const folder of readdirSync(root).sort()) {
      if (!existsSync(join(root, folder, 'component.json')) || kindOf(root, folder) !== 'assembly') continue;
      if (only.length && !only.includes(folder)) continue;
      const one = describe(root, folder);
      one.layouts = Object.fromEntries(Object.entries(one.manifest.layouts ?? {}).map(([name, file]) => [name, readFileSync(join(one.dir, file), 'utf8')]));
      one.parts = [...new Set(Object.values(one.manifest.roles ?? {}).map((role) => role.part))];
      found.push(one);
    }
  }
  return found;
}

/** The folder of a Framework part by its tag (sf-profile-picker -> profile-picker). */
export const partFolder = (tag) => String(tag).replace(/^sf-/u, '');

// The page of an assembly: its element in the stage, then the runtime
// defines it from its manifest and layouts, its parts' interfaces from their
// component.json (§7.3).
export const assemblyModule = (assembly) => `<script type="module">
import Assembly from '/distr/core/js/assembly/index.mjs';
const parts = ${JSON.stringify(assembly.parts)};
for (const tag of parts) Assembly.interfaces.register(tag, await (await fetch('/distr/smart/' + tag.replace(/^sf-/u, '') + '/component.json')).json());
Assembly.define(${JSON.stringify(assembly.manifest).replace(/</g, '\\u003c')}, {layouts: ${JSON.stringify(assembly.layouts).replace(/</g, '\\u003c')}});
window.__sfAssemblyDefined = true;
</script>`;

// A start tag's attributes in name order (GB17 L7). The snapshot is printed in
// the order the element holds its attributes, and a component may set two of
// them in either order depending on timing (sf-button-icon's inner button:
// title before or after aria-haspopup), so the same markup printed twice could
// differ by order alone and a check called the snapshot stale (the Editor set's
// release stopped on it). The written files keep the printed order; the
// writer and the check compare this form, so a file whose markup differs only
// by attribute order is unchanged. The printer writes a value in double
// quotes (escaped) or a bare name; single-quoted and unquoted values are read
// too. Text and comments are left as they are.
const START_TAG = /<([a-zA-Z][\w:.-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)(\s*\/?)>/gu;
const ATTRIBUTE = /\s+([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/gu;
export function sortedAttributes(html) {
  return String(html).replace(START_TAG, (whole, tag, attrs, end) => {
    if (!attrs) return whole;
    const list = [...attrs.matchAll(ATTRIBUTE)].map(([, name, value]) => [name, value === undefined ? '' : `=${value}`]);
    if (list.length < 2) return whole;
    list.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `<${tag}${list.map(([name, value]) => ` ${name}${value}`).join('')}${end}>`;
  });
}

/**
 * The committed snapshots of a distribution's Smart components, by their
 * markup: body -> "smart/<folder>/static/<template>/<example>.html". A printed
 * element that is byte for byte one of them names it (`snapshot`).
 */
export function snapshotIndex(distr) {
  const index = new Map();
  const smart = isDistribution(distr) ? join(distr, 'smart') : join(distr, 'smart', 'smart');
  if (!existsSync(smart)) return index;
  for (const folder of readdirSync(smart).sort()) {
    const dir = join(smart, folder, 'static');
    if (!existsSync(dir)) continue;
    for (const template of readdirSync(dir, {withFileTypes: true}).filter((one) => one.isDirectory()).map((one) => one.name).sort()) {
      for (const file of readdirSync(join(dir, template)).filter((one) => one.endsWith('.html') && !one.endsWith('.skeleton.html')).sort()) {
        const text = readFileSync(join(dir, template, file), 'utf8');
        // The generated header line, then the markup and one line end.
        const body = text.replace(/^<!--[^\n]*-->\n/u, '').replace(/\n$/u, '');
        if (!index.has(body)) index.set(body, `smart/${folder}/static/${template}/${file}`);
      }
    }
  }
  return index;
}

/** Two snapshot bodies are the same markup when they are equal with every start tag's attributes in name order. */
export function sameSnapshot(a, b) {
  return a === b || sortedAttributes(a) === sortedAttributes(b);
}

// ---------- the printed page: what the gate prints and the snapshot reads ----------
// The strict gate (tests/browser/first-paint-gate.browser.mjs, 24d) prints a
// committed snapshot on a page and counts every component or Smart sheet the
// Loader fetches for the printed parts until the element has drawn and the
// page has had PRINTED_SETTLE_MS more, before any late data or port. The
// snapshot script took an example's sheet list from the full render alone,
// so a derived skeleton that prints parts the full render does not draw
// (sf-skeleton rows under sf-admin-menu's object menu, Admin 1.2.1) got a
// list the gate then rejected (GB19, msg-c0a09a5a1e0b4e23a254). Both now
// build the printed page from printedBody and wait for the same drawn moment
// (DRAWN), so the list the script writes holds what the gate counts.

/** Milliseconds the gate waits after the element drew (and the fonts) before it counts the printed parts' sheets. */
export const PRINTED_SETTLE_MS = 400;

/**
 * Drawn, as the gate reads it: defined and drawn, or keeping its printed
 * skeleton for its data; a closed overlay is drawn once it started. Source
 * text of a function (el, overlay) => boolean, for a page script.
 */
export const DRAWN = "(el, overlay) => el.matches(':defined') && ((overlay && el.hasAttribute('data-sf-started')) || !('isRendered' in el) || el.isRendered || el.sfAwaitingData?.() === true)";

/** A printed snapshot without its generated header comment(s). */
export const stripHeader = (html) => html.replace(/<!--[\s\S]*?-->\n?/gu, '').trim();

/**
 * The example's own surroundings (markup around the element, a parent), with
 * the printed host in the element's place.
 */
export function placed(example, tag, host) {
  if (example.markup && new RegExp(`<${tag}[\\s>]`, 'u').test(example.markup)) {
    // Each element of the markup in turn takes its printed host (the file
    // holds them in order, one per line).
    const printed = host.split(new RegExp(`\\n(?=<${tag}[\\s>])`, 'u'));
    let markup = example.markup;
    let from = 0;
    for (const one of printed) {
      const start = markup.indexOf(`<${tag}`, from);
      const end = markup.indexOf(`</${tag}>`, start);
      if (start < 0 || end < 0) break;
      markup = `${markup.slice(0, start)}${one}${markup.slice(end + tag.length + 3)}`;
      from = start + one.length;
    }
    return markup;
  }
  // The page around the element: the element comes after it, in its parent.
  const before = example.markup ?? '';
  if (example.parent) {
    const at = example.parent.lastIndexOf('</');
    return `${before}${example.parent.slice(0, at)}${host}${example.parent.slice(at)}`;
  }
  return `${before}${host}`;
}

/**
 * The body of a printed page: the stage with the printed snapshot (`html`,
 * header stripped) in its place, the text below it, and for an assembly its
 * module. `written` is markup after the stage (the gate's bare tag builder).
 */
export function printedBody({component, example, html, assembly = false, bare = false, written = ''}) {
  return `<main id="stage">${bare ? '' : assembly ? html : placed(example, component.tag, html)}</main>${written}
${assembly ? `<script>window.__fpPrinted = [...document.querySelectorAll('#stage [data-sf-role]')];</script>` : ''}
<p id="after">Текст под элементом</p>
${assembly ? assemblyModule(component) : ''}`;
}

/**
 * The sheets the Loader asks for while a printed snapshot draws (the gate's
 * 24d moment): the page links core.css alone, so every other sheet the
 * printed markup needs is a request. Waits until the element (an assembly:
 * every part) has drawn, the fonts are in and PRINTED_SETTLE_MS have passed,
 * then for the Loader's idle scan (settleSheets); no late data, no port.
 * Answers request paths (/distr/...), in request order, and the page errors.
 */
export async function printedSheets({browser, site, pages, path, component, example, html, assembly = false, timezoneId = 'Europe/Moscow', timeout = 20000}) {
  pages.set(path, `${head({title: path})}<body>
${printedBody({component, example, html, assembly})}
${coreScript}
</body></html>`);
  const context = await browser.newContext({...PAGE_CONTEXT, timezoneId});
  const page = await context.newPage();
  await freezeClock(page, example);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const net = watchRequests(page);
  try {
    await page.goto(`${site.origin}${path}`, {waitUntil: 'load'});
    await page.waitForFunction(({tag, overlay, assembly, drawn}) => {
      // eslint-disable-next-line no-eval
      const isDrawn = (0, eval)(drawn);
      const host = document.querySelector(`#stage ${tag}`);
      if (!host || !isDrawn(host, overlay)) return false;
      if (!assembly) return true;
      const parts = [...host.querySelectorAll('[data-sf-role]')];
      return parts.length > 0 && parts.every((part) => isDrawn(part, overlay));
    }, {tag: component.tag, overlay: Boolean(component.overlay), assembly, drawn: DRAWN}, {timeout});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(PRINTED_SETTLE_MS);
    await settleSheets(page, net);
    return {sheets: [...new Set(net.sheets)], errors};
  } finally {
    await context.close();
    pages.delete(path);
  }
}
