import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

// SF_BOOT_CONFIG.themeDefault (Larena letter msg-a4c03fd2, GB27): the site's
// theme for a visitor with no choice of their own. The Loader's own theme code
// (setTheme, checkTheme, the cookie helpers) and core's boot class run here
// against a fake document, cookie jar and device.

const loaderSource = fs.readFileSync(new URL('../src/core/js/loader.js', import.meta.url), 'utf8');
const coreSource = fs.readFileSync(new URL('../src/core/js/index.js', import.meta.url), 'utf8');
const slice = (source, from, to) => {
  const start = source.indexOf(from);
  assert.ok(start >= 0, `anchor ${from}`);
  const end = source.indexOf(to, start);
  assert.ok(end > start, `anchor ${to}`);
  return source.slice(start, end);
};

function page({cookie = '', themeDefault, deviceDark = false} = {}) {
  const jar = new Map();
  for (const part of cookie.split('; ').filter(Boolean)) {
    const at = part.indexOf('=');
    jar.set(part.slice(0, at), part.slice(at + 1));
  }
  const classes = new Set();
  const events = [];
  const document = {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(line) {
      const [pair, ...attrs] = line.split('; ');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      if (attrs.some((a) => /^expires=Thu, 01 Jan 1970/u.test(a))) jar.delete(name);
      else jar.set(name, pair.slice(at + 1));
    },
    documentElement: {
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (n) => classes.has(n),
      },
    },
  };
  const window = {
    SF_BOOT_CONFIG: themeDefault === undefined ? {} : {themeDefault},
    matchMedia: () => ({matches: deviceDark, addEventListener() {}}),
    dispatchEvent: (event) => events.push(JSON.parse(JSON.stringify(event.detail))),
  };
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init.detail; } }
  return {jar, classes, events, document, window, CustomEvent};
}

function loaderOn(env) {
  function SFLoaderPlugin() { this.themeEnabled = true; this.theme = 'light'; }
  SFLoaderPlugin.prototype.sendThemeToPlayground = () => {};
  const context = vm.createContext({
    SFLoaderPlugin, document: env.document, window: env.window, globalThis: {window: env.window},
    CustomEvent: env.CustomEvent, Date, encodeURIComponent, decodeURIComponent,
  });
  vm.runInContext(slice(loaderSource, 'SFLoaderPlugin.prototype.setCookie = function', 'SFLoaderPlugin.prototype.checkCookie'), context);
  vm.runInContext(slice(loaderSource, 'SFLoaderPlugin.prototype.ensureThemePreferenceListener', 'SFLoaderPlugin.prototype.checkForCache'), context);
  return new SFLoaderPlugin();
}

// core.js's boot class, as index.js writes it before the Loader has run.
function bootClass(env) {
  const body = slice(coreSource, 'const applyInitialTheme = () => {', '  applyInitialTheme();');
  vm.runInContext(`${body}\napplyInitialTheme();`, vm.createContext({document: env.document, window: env.window}));
  return [...env.classes].join(' ');
}

const themeOf = (env) => [...env.classes].join(' ');

for (const [themeDefault, deviceDark, expected] of [
  ['light', true, 'theme-light'],
  ['dark', false, 'theme-dark'],
  ['system', true, 'theme-dark'],
  ['system', false, 'theme-light'],
]) {
  test(`no cookie, themeDefault '${themeDefault}', device ${deviceDark ? 'dark' : 'light'}: ${expected}`, () => {
    const boot = page({themeDefault, deviceDark});
    assert.equal(bootClass(boot), expected, 'core boot class');
    const env = page({themeDefault, deviceDark});
    const loader = loaderOn(env);
    assert.equal(loader.checkTheme(), expected.slice(6));
    assert.equal(themeOf(env), expected);
    assert.equal(loader.themePreference, themeDefault, 'the site default is the preference in force');
    assert.deepEqual(env.events, [{theme: expected.slice(6), preference: themeDefault}]);
    assert.equal(env.jar.has('sf-theme'), false, 'nothing is written for the visitor');
  });
}

test('a saved cookie wins over the site default', () => {
  for (const [cookie, themeDefault, expected] of [['sf-theme=light', 'dark', 'theme-light'], ['sf-theme=dark', 'light', 'theme-dark'], ['sf-theme=system', 'dark', 'theme-light']]) {
    assert.equal(bootClass(page({cookie, themeDefault})), expected, `${cookie} boot`);
    const env = page({cookie, themeDefault});
    loaderOn(env).checkTheme();
    assert.equal(themeOf(env), expected, `${cookie} loader`);
  }
});

test('an invalid or missing themeDefault falls back to the device', () => {
  for (const themeDefault of ['Dark', 'auto', '', 1, null, undefined]) {
    for (const deviceDark of [true, false]) {
      const expected = deviceDark ? 'theme-dark' : 'theme-light';
      assert.equal(bootClass(page({themeDefault, deviceDark})), expected, `boot ${String(themeDefault)}`);
      const env = page({themeDefault, deviceDark});
      const loader = loaderOn(env);
      loader.checkTheme();
      assert.equal(themeOf(env), expected, `loader ${String(themeDefault)}`);
      assert.equal(loader.themePreference, 'system');
    }
  }
});

test("the visitor's setTheme('system') means the device, on this page and the next", () => {
  const env = page({themeDefault: 'dark', deviceDark: false});
  const loader = loaderOn(env);
  loader.checkTheme();
  assert.equal(themeOf(env), 'theme-dark');
  assert.equal(loader.setTheme('system'), true);
  assert.equal(themeOf(env), 'theme-light');
  assert.equal(loader.themePreference, 'system');
  assert.equal(env.jar.get('sf-theme'), 'system', 'kept, so the next page is not the site default');
  assert.deepEqual(env.events.at(-1), {theme: 'light', preference: 'system'});
  // The next page: the boot class and the Loader read the kept choice.
  const next = page({cookie: 'sf-theme=system', themeDefault: 'dark', deviceDark: false});
  assert.equal(bootClass(next), 'theme-light');
  loaderOn(next).checkTheme();
  assert.equal(themeOf(next), 'theme-light');
});

test("setTheme('system') with no site default still clears the cookie, as before", () => {
  const env = page({cookie: 'sf-theme=dark', deviceDark: false});
  const loader = loaderOn(env);
  loader.checkTheme();
  assert.equal(themeOf(env), 'theme-dark');
  loader.setTheme('system');
  assert.equal(env.jar.has('sf-theme'), false);
  assert.equal(themeOf(env), 'theme-light');
  assert.equal(loader.themePreference, 'system');
});

test('a light or dark choice over a site default is saved and wins', () => {
  const env = page({themeDefault: 'dark'});
  const loader = loaderOn(env);
  loader.checkTheme();
  loader.setTheme('light');
  assert.equal(env.jar.get('sf-theme'), 'light');
  assert.equal(themeOf(env), 'theme-light');
  assert.deepEqual(env.events.at(-1), {theme: 'light', preference: 'light'});
});
