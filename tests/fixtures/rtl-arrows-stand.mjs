// The stand of the rtl arrows probes (menu-rtl-arrows, language-rtl-arrows,
// segmented-vertical-arrows): a page on a fake origin that loads the
// Framework as a host does -- core.css, core.js and window.sfPath, the loader
// brings the components -- from a build workspace (<pkg>/<pkg>/..., the rule
// package under core/rule, as .artifacts/<name>-ws/wave-1/output) or a ui
// distr folder (<pkg>/..., as ui/distr), so one probe reads a candidate and
// the released pair it is built over. Requests outside the origin are refused,
// but the icon font's sheet, answered empty.
import {existsSync, readFileSync, statSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';

export const ORIGIN = 'https://stand.probe';
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};

export function standRoot(argument) {
  if (!argument) throw new Error('Build output root is required');
  const out = resolve(argument);
  const ws = existsSync(join(out, 'core/core/js/core.js'));
  if (!ws && !existsSync(join(out, 'core/js/core.js'))) throw new Error(`no core.js under ${out}`);
  const file = (pkg, rest) => (ws ? (pkg === 'rule' ? join(out, 'core', 'rule', rest) : join(out, pkg, pkg, rest)) : join(out, pkg, rest));
  return {out, layout: ws ? 'workspace' : 'distr', file};
}

export function head({dir, theme, lang = 'ru'}) {
  return `<!doctype html><html lang="${lang}" dir="${dir}" class="theme-${theme}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>window.sfPath='${ORIGIN}/distr/';window.sfSmartPath='${ORIGIN}/distr/';</script>
<link rel="stylesheet" href="${ORIGIN}/distr/core/css/core.css">
<script src="${ORIGIN}/distr/core/js/core.js"></script>
<style>body{margin:16px}</style></head>`;
}

export async function serve(page, root, html) {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    // The icon font's sheet (icons.simai.io) is answered empty: the probes
    // read keys and focus, not glyphs, and a refused request is a console
    // error of its own.
    if (url.hostname === 'icons.simai.io') return route.fulfill({status: 200, contentType: 'text/css; charset=utf-8', headers: {'access-control-allow-origin': '*'}, body: ''});
    if (url.origin !== ORIGIN) return route.abort();
    if (url.pathname === '/') return route.fulfill({status: 200, contentType: 'text/html; charset=utf-8', body: html});
    const match = decodeURIComponent(url.pathname).match(/^\/distr\/([^/]+)\/(.+)$/u);
    const file = match ? root.file(match[1], match[2]) : '';
    if (!file || !existsSync(file) || statSync(file).isDirectory()) return route.fulfill({status: 404, body: ''});
    const type = TYPES[extname(file)] || 'application/octet-stream';
    return route.fulfill({status: 200, headers: {'content-type': type.startsWith('text/') ? `${type}; charset=utf-8` : type, 'access-control-allow-origin': '*'}, body: readFileSync(file)});
  });
  await page.goto(`${ORIGIN}/`);
}

// The matrix every rtl arrows probe walks; FD_* narrow it.
export function matrix() {
  const list = (name, fallback) => (process.env[name] || fallback).split(',').filter(Boolean);
  return {
    engines: list('FD_ENGINES', 'chromium,firefox,webkit'),
    dirs: list('FD_DIRS', 'ltr,rtl'),
    widths: list('FD_WIDTHS', '1440,390').map(Number),
    themes: list('FD_THEMES', 'light,dark'),
    loads: Number(process.env.FD_LOADS || 3),
  };
}

// Console errors and page errors of one load; warnings are kept apart (the
// Firefox preload notice is the loader's, seen on every pair).
export function listen(page) {
  const errors = [];
  const warnings = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    else if (message.type() === 'warning') warnings.push(message.text());
  });
  return {errors, warnings};
}
