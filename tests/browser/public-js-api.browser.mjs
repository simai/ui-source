#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// src/core/contracts/public-js-api.json against the runtime, on the built
// bytes: every name the runtime puts on window.SF -- core, the Smart base, the
// field renderers, the theme generator -- is in the contract, public or
// internal, and every public name and member it lists is there. A name added
// to window.SF without a line here fails, so the reference the documentation
// prints cannot fall behind (week audit, 2026-10-18).
//
// The page keeps the Loader's theme on (no theme: false), so the members a
// theme sets -- SF.Loader.themePreference -- are there to hold.
//
// Two pages (desk return B1, 2026-12-13): one with icons off, one with icons
// on and icons on the page, so the Loader's icon paths that start lazily run
// on every load. The surface of an object a Framework constructor made
// (SF.Loader) is its own enumerable keys and the names its prototypes give:
// dropping a public prototype method such as SF.Loader.ready from the contract
// fails (desk N2), as does any member listed but not there.
//
// ENGINE=chromium (default), firefox or webkit picks the browser;
// PUBLIC_JS_API_CONTRACT names another contract file (mutant runs).
import {readFileSync, existsSync} from 'node:fs';
import {resolve, join} from 'node:path';
import playwright from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const contract = JSON.parse(readFileSync(process.env.PUBLIC_JS_API_CONTRACT || new URL('../../src/core/contracts/public-js-api.json', import.meta.url), 'utf8'));
const engine = process.env.ENGINE || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw new Error(`ENGINE ${engine}`);

const PAGES = [
  ['icons-off', "icons: {enabled: false}", ''],
  ['icons-on', "icons: {enabled: true}", '<i class="sf-icon">home</i><sf-button text="Go" icon="search"></sf-button>'],
];

const failures = [];
const note = (detail) => failures.push(detail);
const browser = await playwright[engine].launch(engine === 'chromium' ? {ignoreDefaultArgs: ['--hide-scrollbars']} : {});
try {
 for (const [label, icons, extra] of PAGES) {
  const page = await browser.newPage();
  page.on('pageerror', (error) => note({page: label, said: `page error: ${error.message}`}));
  await page.route('http://probe.test/**', (route) => {
    const url = new URL(route.request().url());
    // The blank page names its encoding in markup: Playwright's WebKit drops the
    // charset of a fulfilled Content-Type, so without the meta the document is
    // windows-1252, page.setContent keeps that encoding, and every script the
    // route serves decodes as windows-1252 too (three Framework files with
    // non-ASCII identifiers or ranges then fail to parse; Chromium and Firefox
    // keep UTF-8). Evidence: ui-control 2026-12-13-webkit-script-parse.
    if (url.pathname === '/') return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'});
    const [product, ...rest] = url.pathname.replace(/^\/distr\//u, '').split('/');
    const file = join(out, product, product, ...rest);
    return existsSync(file)
      ? route.fulfill({status: 200, contentType: file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', body: readFileSync(file)})
      : route.fulfill({status: 404, body: ''});
  });
  await page.goto('http://probe.test/');
  await page.setContent(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
    <script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = {cacheVersion: 'js-api', pluginListVersion: 'js-api', preloader: {enabled: false}, ${icons}};
      window.__sfAt = {}; window.addEventListener('sf-loader-init', () => { window.__sfAt.loader = Object.keys(window.SF || {}); });</script>
    </head><body><sf-badge text="x"></sf-badge>${extra}<sf-theme-generator></sf-theme-generator><script src="/distr/core/js/core.js"></script>
    <script>window.__sfAt.core = Object.keys(window.SF || {});</script></body></html>`);
  await page.waitForFunction(() => window.SF?.Loader && window.SF?.SfBaseElement, null, {timeout: 10000});
  await page.evaluate(() => window.SF.whenFieldRenderers?.());
  await page.waitForFunction(() => customElements.get('sf-theme-generator'), null, {timeout: 10000}).catch(() => {});
  await page.waitForTimeout(500);
  if (label === 'icons-on') await page.waitForFunction(() => window.SF.Loader.iconFontReady || window.SF.Loader.iconSubsetReady, null, {timeout: 10000}).catch(() => {});
  const runtime = await page.evaluate((globals) => {
    const keys = Object.keys(window.SF).map((key) => `SF.${key}`);
    // The member surface: own enumerable keys and, for an object a Framework
    // constructor made, the names its prototypes give (not a built-in's).
    const surface = (value, entry) => {
      const names = new Set(Object.keys(value));
      if (entry.kind === 'object') {
        for (let proto = Object.getPrototypeOf(value); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
          const maker = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
          if (typeof maker !== 'function' || /\[native code\]/u.test(Function.prototype.toString.call(maker))) break;
          for (const key of Object.getOwnPropertyNames(proto)) if (key !== 'constructor') names.add(key);
        }
      }
      return [...names];
    };
    // The Framework itself reads its runtime's names from SF.__internal: a
    // page that only loads it notes no old global name (journal
    // global-sf-internal). Read before the member checks below, which read a
    // dated getter (SF.Effects) themselves.
    const oldNames = (window.SF.deprecations?.list?.() ?? []).filter((note) => note.kind === 'global').map((note) => note.from);
    const missing = [];
    const undeclared = [];
    const stale = [];
    for (const entry of globals) {
      const name = entry.name.slice(3);
      // What this page loads has to be there; a component's script API comes
      // with its component, which the page does not load, and is read only
      // when it is present.
      const loaded = ['core', 'core-loader', 'smart-base', 'smart/field-renderers', 'smart/theme-generator'].includes(entry.loaded_by);
      if (!(name in window.SF)) { if (loaded && entry.status === 'public') missing.push(entry.name); continue; }
      const value = window.SF[name];
      for (const member of entry.members ?? []) {
        if (value === null || value === undefined || !(member in Object(value))) missing.push(`${entry.name}.${member}`);
      }
      // The declared members against the runtime object, for every name the
      // page has (DEV msg-00990ba8, 2026-11-11: SF.Position had seven members
      // and the contract four): every enumerable key is a member or an
      // internal member, unless the keys are data (open_members), and every
      // internal member is still there.
      if (value !== null && (typeof value === 'object' || typeof value === 'function')) {
        const declared = new Set([...(entry.members ?? []), ...(entry.internal_members ?? [])]);
        if (!entry.open_members) for (const key of surface(value, entry)) if (!declared.has(key)) undeclared.push(`${entry.name}.${key}`);
        for (const key of entry.internal_members ?? []) if (!(key in value)) stale.push(`${entry.name}.${key}`);
      }
    }
    // When each name exists, as loaded_by says: core right after core.js ran,
    // core-loader by the time the Loader announced itself.
    const early = [];
    for (const entry of globals) {
      if (entry.status !== 'public') continue;
      const name = entry.name.slice(3);
      if (entry.loaded_by === 'core' && !(window.__sfAt.core ?? []).includes(name)) early.push(`${entry.name}: not there right after core.js`);
      if (entry.loaded_by === 'core-loader' && !(window.__sfAt.loader ?? []).includes(name)) early.push(`${entry.name}: not there at sf-loader-init`);
      if (entry.loaded_by === 'core-loader' && (window.__sfAt.core ?? []).includes(name)) early.push(`${entry.name}: there right after core.js -- it is core`);
    }
    return {keys, missing, undeclared, stale, oldNames, early};
  }, contract.globals);
  if (runtime.early.length) note({page: label, case: 'each name exists when loaded_by says', got: runtime.early});
  if (runtime.oldNames.length) note({page: label, case: 'the Framework reads none of its old global names itself', got: runtime.oldNames});
  const listed = new Set(contract.globals.map((entry) => entry.name));
  const unlisted = runtime.keys.filter((key) => !listed.has(key));
  if (unlisted.length) note({page: label, case: 'every name on window.SF is in the contract', unlisted});
  if (runtime.missing.length) note({page: label, case: 'every public name and member the contract lists is on window.SF', missing: runtime.missing});
  if (runtime.undeclared.length) note({page: label, case: 'every member at runtime (own enumerable keys and the names of a Framework prototype) is declared, as a member or an internal member', undeclared: runtime.undeclared});
  if (runtime.stale.length) note({page: label, case: 'every internal member the contract lists is still there', stale: runtime.stale});
  console.log(JSON.stringify({engine, page: label, names: runtime.keys.length, listed: listed.size}));
  await page.close();
 }
} finally {
  await browser.close();
}
if (failures.length) { console.error(JSON.stringify({failures}, null, 1)); process.exit(1); }
console.log('PUBLIC_JS_API_OK');
