#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// The action set-error {message} on the form fields that declare it
// (standard simai.smart-component §17.2): sf-input, sf-input-textarea,
// sf-input-quantity, sf-input-image and sf-dropdown. On the built bytes, for
// each field in a form: setError({message}) answers the outcome applied (§4.4:
// an action returns the outcome, not the element), writes error-message and
// invalid, sets custom-error so the form does not submit, draws the message
// once the field has redrawn, and an empty message clears all three. Then
// sf-dropdown's own action methods (openDropdown, closeDropdown,
// toggleDropdown, written on the class) answer an outcome too: applied, or
// refused with unchanged / inactive. Last, SF.whenDefined loads nothing (a tag
// the page does not have stays pending and no script is asked for), while
// SF.Loader.ensure loads it. Docs pre-review of guide/smart-components,
// 2026-11-10: GS-F1, GS-F6, GS-F7; redone on the GB32 line (fix/smart-guide-gs-r2).
//
// Options: --loads N (default 3) reloads the page and runs every case again.
import {readFileSync, existsSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const FIELDS = ['sf-input', 'sf-input-textarea', 'sf-input-quantity', 'sf-input-image', 'sf-dropdown'];
const loadsAt = process.argv.indexOf('--loads');
const LOADS = loadsAt > 0 ? Math.max(1, Number(process.argv[loadsAt + 1]) || 3) : 3;

const failures = [];
const note = (detail) => failures.push(detail);
const browser = await chromium.launch();
try {
  for (let load = 1; load <= LOADS; load += 1) {
  // A fresh page per load: a reused one keeps the custom element registry.
  const page = await browser.newPage();
  const consoleLines = [];
  page.on('pageerror', (error) => note({said: `page error: ${error.message}`}));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) consoleLines.push(`${message.type()}: ${message.text()}`);
  });
  const asked = [];
  await page.route('http://probe.test/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><body></body></html>'});
    asked.push(url.pathname);
    const [product, ...rest] = url.pathname.replace(/^\/distr\//u, '').split('/');
    const file = join(out, product, product, ...rest);
    return existsSync(file)
      ? route.fulfill({status: 200, contentType: file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8', body: readFileSync(file)})
      : route.fulfill({status: 404, body: ''});
  });
  const at = failures.length;
  await page.goto('http://probe.test/');
  await page.setContent(`<!doctype html><html lang="ru"><head><meta charset="utf-8">
    <script>window.sfPath = '/distr/'; window.SF_BOOT_CONFIG = {cacheVersion: 'set-error', pluginListVersion: 'set-error', preloader: {enabled: false}, icons: {enabled: false}, theme: false};</script>
    <link rel="stylesheet" href="/distr/core/css/core.css">
    </head><body><form id="form">
      <sf-input name="a" label="A"></sf-input>
      <sf-input-textarea name="b" label="B"></sf-input-textarea>
      <sf-input-quantity name="c" label="C"></sf-input-quantity>
      <sf-input-image name="d" label="D"></sf-input-image>
      <sf-dropdown name="e" label="E"><sf-list-item text="One" value="1"></sf-list-item><sf-list-item text="Two" value="2"></sf-list-item></sf-dropdown>
      <sf-dropdown id="off" name="f" label="F" disabled><sf-list-item text="One" value="1"></sf-list-item></sf-dropdown>
    </form><script src="/distr/core/js/core.js"></script></body></html>`);
  await page.waitForFunction((tags) => tags.every((tag) => customElements.get(tag)), FIELDS, {timeout: 15000});
  const fields = await page.evaluate(async (tags) => {
    const form = document.getElementById('form');
    const rows = [];
    for (const tag of tags) {
      const element = document.querySelector(`${tag}:not([disabled])`);
      await element.whenRendered?.();
      if (typeof element.setError !== 'function') {
        rows.push({tag, missing: true});
        continue;
      }
      const set = await element.setError({message: 'Taken'});
      // The attributes redraw the field on its next update.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const afterSet = {
        outcome: set?.outcome,
        isElement: set === element,
        message: element.getAttribute('error-message'),
        invalid: element.hasAttribute('invalid'),
        customError: element.validity?.customError === true,
        formValid: form.checkValidity(),
        shown: (element.textContent || '').includes('Taken'),
      };
      const cleared = await element.setError({message: ''});
      const afterClear = {
        outcome: cleared?.outcome,
        message: element.getAttribute('error-message'),
        invalid: element.hasAttribute('invalid'),
        customError: element.validity?.customError === true,
      };
      const positional = await element.setError('Again');
      const afterPositional = element.getAttribute('error-message');
      element.setError({message: ''});
      rows.push({tag, afterSet, afterClear, positional: positional?.outcome, afterPositional});
    }
    return rows;
  }, FIELDS);
  for (const row of fields) {
    if (row.missing) {
      note({case: 'the field has setError (the action set-error)', load, tag: row.tag});
      continue;
    }
    const {tag, afterSet, afterClear} = row;
    if (afterSet.outcome !== 'applied' || afterSet.isElement) note({case: 'setError answers the outcome applied', load, tag, got: afterSet});
    if (afterSet.message !== 'Taken' || !afterSet.invalid) note({case: 'setError writes error-message and invalid', load, tag, got: afterSet});
    if (!afterSet.customError || afterSet.formValid) note({case: 'setError sets custom-error, so the form does not submit', load, tag, got: afterSet});
    if (!afterSet.shown) note({case: 'the message is drawn', load, tag, got: afterSet});
    if (afterClear.outcome !== 'applied' || afterClear.message !== null || afterClear.invalid || afterClear.customError) note({case: 'an empty message clears all three', load, tag, got: afterClear});
    if (row.positional !== 'applied' || row.afterPositional !== 'Again') note({case: 'setError(message) positionally (§4.4 MAY)', load, tag, got: row});
  }
  const formValidAtEnd = await page.evaluate(() => document.getElementById('form').checkValidity());
  if (!formValidAtEnd) note({case: 'the form is valid again once every error is cleared', load});

  // sf-dropdown's action methods are written on the class and shadow the
  // generated ones: they answer an outcome as well (§4.4), not the element.
  const dropdown = await page.evaluate(async () => {
    const element = document.querySelector('sf-dropdown[name="e"]');
    const off = document.getElementById('off');
    const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const shape = (answer) => (answer === element || answer === off ? 'element' : answer && typeof answer === 'object' ? [answer.outcome, answer.reason ?? ''].join(':') : String(answer));
    const rows = {};
    rows.open = shape(element.openDropdown()); await frames();
    rows.openIsOpen = element.getAttribute('aria-expanded') ?? element.querySelector('[aria-expanded]')?.getAttribute('aria-expanded');
    rows.openAgain = shape(element.openDropdown());
    rows.close = shape(element.closeDropdown()); await frames();
    rows.closeAgain = shape(element.closeDropdown());
    rows.toggleOpen = shape(element.toggleDropdown()); await frames();
    rows.toggleClose = shape(element.toggleDropdown()); await frames();
    rows.disabledOpen = shape(off.openDropdown());
    rows.disabledToggle = shape(off.toggleDropdown());
    return rows;
  });
  const expected = {open: 'applied:', openAgain: 'refused:unchanged', close: 'applied:', closeAgain: 'refused:unchanged', toggleOpen: 'applied:', toggleClose: 'applied:', disabledOpen: 'refused:inactive', disabledToggle: 'refused:inactive'};
  for (const [key, want] of Object.entries(expected)) {
    if (dropdown[key] !== want) note({case: 'sf-dropdown action methods answer an outcome', load, call: key, want, got: dropdown[key]});
  }
  if (dropdown.openIsOpen !== 'true') note({case: 'openDropdown still opens the list', load, got: dropdown.openIsOpen});

  // GS-F1: SF.whenDefined waits and loads nothing; SF.Loader.ensure loads.
  const before = asked.length;
  const waited = await page.evaluate(async () => {
    let settled = false;
    window.SF.whenDefined('slider-range').then(() => { settled = true; });
    await new Promise((done) => setTimeout(done, 1500));
    return {settled, defined: Boolean(customElements.get('sf-slider-range'))};
  });
  const askedForSlider = asked.slice(before).filter((path) => /slider-range/u.test(path));
  if (waited.settled || waited.defined || askedForSlider.length) note({case: 'SF.whenDefined loads nothing', load, got: {...waited, askedForSlider}});
  const ensured = await page.evaluate(() => window.SF.Loader.ensure('slider-range', {timeout: 10000}));
  if (!ensured.ready.includes('sf-slider-range')) note({case: 'SF.Loader.ensure loads the tag', load, got: ensured});
  await page.waitForTimeout(300);
  if (consoleLines.length) note({case: 'console clean', load, got: consoleLines.splice(0)});
  await page.close();
  console.log(JSON.stringify({load, failures: failures.length - at, fields: fields.map((row) => (row.missing ? {tag: row.tag, missing: true} : {tag: row.tag, outcome: row.afterSet.outcome, customError: row.afterSet.customError, formValid: row.afterSet.formValid, shown: row.afterSet.shown})), dropdown, whenDefined: waited, ensure: {ready: ensured.ready}}));
  }
} finally {
  await browser.close();
}
if (failures.length) { console.error(JSON.stringify({failures}, null, 1)); process.exit(1); }
console.log('FIELD_SET_ERROR_OK');
