import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import test from 'node:test';

// Dated tag aliases (rename plan R0, ui-control RENAME-PLAN-2026-11-03): a Smart
// component renamed to a new tag keeps the old one until its sweep day. The
// runtime half is core/js/tag-aliases.js (the Smart base defines the old tag as
// a subclass); the browser half, on a build, is tests/browser/tag-aliases.browser.mjs.
// Here: the helpers on fakes, and for every `tag` row of every component, a
// journal record, the policy's dates, a definition, the rule, the manifest,
// sheet coverage, and no source that still names the old tag as a tag.

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const readJson = (path) => JSON.parse(read(path));
const {readAliasTable, readTagAliases} = await import('../src/core/js/alias-table.js');
const {tagAliasRows, tableSource, TABLE} = await import('../scripts/tag-alias-table.mjs');
const {renameSheet, renameProse, renameScript, renameSelectorCalls, removeAfter, CONTAINER_NAME} = await import('../scripts/rename-smart-tag.mjs');
const journal = readJson('contracts/changes/journal.json');
const policy = readJson('contracts/lifecycle-policy.json');
const forwards = readJson('src/core/contracts/smart-rule-forwards.v1.json').forwards;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const word = (tag) => new RegExp(`(?<![\\w.#$@%/-])${escape(tag)}(?![\\w-])`, 'gu');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.git', 'output'].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(relative(root, full));
  }
  return out;
}
const sources = walk(resolve(root, 'src'));

// Every `tag` row of every component, with its folder.
const components = readdirSync(resolve(root, 'src/smart'))
  .filter((name) => existsSync(resolve(root, `src/smart/${name}/component.json`)))
  .map((folder) => ({folder, component: readJson(`src/smart/${folder}/component.json`)}));
const rows = components.flatMap(({folder, component}) => (component.aliases?.rows ?? [])
  .filter((row) => row.kind === 'tag')
  .map((row) => ({...row, folder, component})));

// The alias machinery names an old tag on purpose: the runtime, the table, the
// forwarding folder of a moved path, the journal and this test's companions.
// A published contract that pins its markup by hash keeps the tag it was
// published with: composition routing 1.0.0 locked the sf-table port manifest
// and its corpus (src/core/contracts/composition-routing-v1/contract.lock.json),
// and the routing renders <sf-table>, which draws as sf-view-table while the
// alias lives. The next routing version names the new tag.
const FROZEN = [/^src\/core\/contracts\/composition-routing-v1\//u, /^tests\/fixtures\/composition-capabilities\//u, /^tests\/composition-routing\.contract\.test\.mjs$/u];
const frozen = (file) => FROZEN.some((pattern) => pattern.test(file));
const machinery = (file, row) => [
  'src/core/js/tag-aliases.js', 'src/core/js/tag-aliases.generated.js', 'src/core/js/alias-table.js',
  `src/smart/${row.from.replace(/^sf-/u, '')}/index.js`,
].includes(file) || file.endsWith('/aliases.json') || file.endsWith('/component.json');

test('tag rows: the Smart base defines them, the element alias shim leaves them', () => {
  const table = {component: 'sf-new-name', aliases: [
    {from: 'sf-old-name', to: 'sf-new-name', kind: 'tag', since: '2026-11-03', remove_after: '2027-01-01'},
    {from: 'title', to: 'heading', kind: 'setting', since: '2026-11-03', remove_after: '2027-01-01'},
    {from: 'sf-other', to: 'sf-third', kind: 'tag', since: '2026-11-03', remove_after: '2027-01-01'},
    {from: 'Bad', to: 'sf-new-name', kind: 'tag', since: '2026-11-03', remove_after: '2027-01-01'},
    {from: 'sf-older', to: 'sf-new-name', kind: 'tag', since: '2026-11-03', remove_after: '2026-11-01'},
  ]};
  const element = readAliasTable(table, {tag: 'sf-new-name'});
  assert.deepEqual(element.rows.map((row) => row.kind), ['setting'], 'a tag row is not an element alias');
  assert.deepEqual(element.refused, [], 'and is not refused there either');
  const tags = readTagAliases(table);
  assert.deepEqual(tags.rows.map((row) => row.from), ['sf-old-name']);
  assert.deepEqual(tags.refused.map((row) => row.reason), ['not-this-tag', 'bad-old-tag', 'remove-after-before-since']);
});

test('tag helpers: both names, one selector, the definition and one note per page', async (t) => {
  // The rows end on 2027-01-01; the test names its day and does not take today's.
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2027-01-01T23:59:59Z')});
  const defined = new Map();
  const warnings = [];
  const saved = {customElements: globalThis.customElements, console: globalThis.console, document: globalThis.document};
  globalThis.customElements = {get: (name) => defined.get(name), define: (name, Class) => defined.set(name, Class)};
  globalThis.console = {...saved.console, warn: (text) => warnings.push(text)};
  globalThis.document = {documentElement: {dataset: {}}};
  try {
    const tags = await import('../src/core/js/tag-aliases.js');
    const {listDeprecations, clearDeprecations} = await import('../src/core/js/deprecations.js');
    clearDeprecations();
    class Base { connectedCallback() { this.connected = (this.connected ?? 0) + 1; } }
    class Element extends Base {}
    Element.aliases = {component: 'sf-test-new', aliases: [{from: 'sf-test-old', to: 'sf-test-new', kind: 'tag', since: '2026-11-03', remove_after: '2099-01-01'}]};
    const queued = [];
    const rowsDefined = tags.defineTagAliases(Element, 'sf-test-new', {define: (name, Class) => { queued.push(name); defined.set(name, Class); }});
    assert.deepEqual(rowsDefined.map((row) => row.from), ['sf-test-old']);
    assert.deepEqual(queued, ['sf-test-old'], 'the old tag goes through the definition queue it is given');
    const Alias = defined.get('sf-test-old');
    assert.ok(Alias.prototype instanceof Element, 'a subclass of the new tag\'s class');
    assert.equal(Alias.sfTagAliasOf, 'sf-test-new');
    assert.deepEqual(tags.tagNames('sf-test-new'), ['sf-test-new', 'sf-test-old']);
    assert.equal(tags.tagSelector('sf-test-new'), ':is(sf-test-new, sf-test-old)');
    assert.equal(tags.tagSelector('sf-unrenamed'), 'sf-unrenamed');
    assert.equal(tags.canonicalTag('SF-TEST-OLD'), 'sf-test-new');
    assert.ok(tags.isTag({localName: 'sf-test-old'}, 'sf-test-new'));
    assert.ok(!tags.isTag({localName: 'sf-test-other'}, 'sf-test-new'));
    assert.deepEqual(tags.defineTagAliases(Element, 'sf-test-new', {define: () => assert.fail('defined twice')}), [], 'a defined old tag is left');
    const one = new Alias();
    const two = new Alias();
    one.connectedCallback();
    two.connectedCallback();
    assert.equal(one.connected, 1, 'the class\'s own connectedCallback runs');
    assert.equal(warnings.length, 1, `one console note per page: ${JSON.stringify(warnings)}`);
    assert.match(warnings[0], /<sf-test-old> is now <sf-test-new>; the old tag works until 2099-01-01/u);
    const note = listDeprecations().find((entry) => entry.kind === 'tag' && entry.from === 'sf-test-old');
    assert.equal(note?.to, 'sf-test-new');
    assert.equal(note?.count, 2, 'each element is counted in SF.deprecations');
    assert.equal(note?.remove_after, '2099-01-01');
    assert.equal(note?.package, undefined, 'a Framework element names no package');
    // A package's old tag (C174 NM-3: sf-table and the other old Pro names)
    // says which package ships the new one, in the note and on the console.
    const table = tags.listTagAliases().find((row) => row.from === 'sf-table');
    assert.equal(table?.package, 'pro', 'the static table keeps the package of a package row');
    tags.noteTagAlias(table);
    assert.match(warnings.at(-1), /<sf-table> is now <sf-view-table>; the old tag works until 2027-01-01\. Write <sf-view-table> from the component package pro\./u);
    assert.equal(listDeprecations().find((entry) => entry.kind === 'tag' && entry.from === 'sf-table')?.package, 'pro', 'SF.deprecations points to the package');
    // The other side of the day: the row is expired, and the console says so once.
    t.mock.timers.setTime(Date.parse('2027-01-02T00:00:00Z'));
    const before = warnings.length;
    const lookup = tags.listTagAliases().find((row) => row.from === 'sf-lookup');
    tags.noteTagAlias(lookup);
    tags.noteTagAlias(lookup);
    assert.equal(warnings.length, before + 1, 'once');
    assert.match(warnings.at(-1), /was due to leave after 2027-01-01/u);
    assert.doesNotMatch(warnings.at(-1), /works until/u);
    assert.equal(listDeprecations().find((entry) => entry.kind === 'tag' && entry.from === 'sf-lookup')?.expired, true);
    assert.equal(typeof globalThis.SF.tags.selector, 'function', 'SF.tags for scripts that are not bundles');
  } finally {
    Object.assign(globalThis, saved);
  }
});

test('the static tag table is what the aliases.json files say', () => {
  assert.equal(read(TABLE), tableSource(tagAliasRows()), 'run node scripts/tag-alias-table.mjs --write');
});

test('the rename script: markup, sheets and selectors move; classes, properties and other names stay', () => {
  assert.equal(renameProse('<sf-a x="1"></sf-a> `sf-a` class="sf-a sf-a--big" sf-a-icon --sf-a-color .sf-a', 'sf-a', 'sf-b-a'),
    '<sf-b-a x="1"></sf-b-a> `sf-b-a` class="sf-a sf-a--big" sf-a-icon --sf-a-color .sf-a');
  assert.equal(renameSheet('.x > sf-a > .sf-a, sf-a:hover { --sf-a-c: 1; } /* sf-a draws */ a::after { content: "sf-a"; }', 'sf-a', 'sf-b-a'),
    '.x > :is(sf-b-a, sf-a) > .sf-a, :is(sf-b-a, sf-a):hover { --sf-a-c: 1; } /* sf-b-a draws */ a::after { content: "sf-a"; }');
  assert.equal(renameScript("x.className = 'sf-a flex';\nhtml`<sf-a></sf-a>`;\nA.define('sf-a');\n// sf-a here", 'sf-a', 'sf-b-a', {comments: true}),
    "x.className = 'sf-a flex';\nhtml`<sf-b-a></sf-b-a>`;\nA.define('sf-b-a');\n// sf-b-a here");
  assert.equal(renameSelectorCalls("q.querySelector('#i button sf-a'); e.classList.contains('sf-a'); q.closest(\".sf-a\")", 'sf-a', 'sf-b-a'),
    "q.querySelector('#i button sf-b-a'); e.classList.contains('sf-a'); q.closest(\".sf-a\")");
  assert.equal(renameSheet('sf-a { container: sf-a / inline-size; } @container sf-a (inline-size < 2rem) { sf-a > i {} }', 'sf-a', 'sf-b-a'),
    ':is(sf-b-a, sf-a) { container: sf-a / inline-size; } @container sf-a (inline-size < 2rem) { :is(sf-b-a, sf-a) > i {} }');
  assert.equal(removeAfter('2026-11-03'), '2027-01-01');
});

for (const row of rows) {
  const {from, to, folder, component} = row;
  const where = `${from} -> ${to}`;

  test(`${where}: a dated row, a journal record and the policy's day`, () => {
    assert.equal(component.tag, to, `${where}: the row renames its own component`);
    assert.match(row.since, /^\d{4}-\d{2}-\d{2}$/u);
    assert.equal(row.remove_after, removeAfter(row.since, policy), `${where}: remove_after follows the policy`);
    const record = journal.records.find((entry) => entry.kind === 'tag' && entry.items.some((item) => item.from === from && item.to === to));
    assert.ok(record, `${where}: no kind "tag" record in contracts/changes/journal.json`);
    assert.equal(record.rewrite, 'rename-tag');
    assert.equal(record.deprecated_on, row.since, `${record.id}: deprecated_on is the row's since`);
    // An extension moves the removal, not the day the page is told.
    assert.equal(record.remove_after, row.remove_after, `${record.id}: the same day as the row`);
    if (record.stage === 'compat') assert.ok(existsSync(resolve(root, `src/smart/${folder}/aliases.json`)));
    // The events whose name carried the tag keep their old names too.
    const aliases = readJson(`src/smart/${folder}/aliases.json`).aliases;
    const manifest = readJson(`src/smart/${folder}/smart.manifest.json`);
    for (const name of Object.keys(manifest.events ?? {}).filter((event) => event.startsWith(`${to}-`) && !manifest.events[event].alias_of)) {
      const old = `${from}-${name.slice(to.length + 1)}`;
      assert.ok(aliases.some((alias) => alias.kind === 'event' && alias.from === old && alias.to === name), `${where}: event ${name} has no alias ${old}`);
    }
  });

  test(`${where}: defined, loaded and declared under both names`, () => {
    const index = read(`src/smart/${folder}/index.js`);
    const defines = new RegExp(`\\.define\\(\\s*['"]${escape(to)}['"]`, 'u');
    if (new RegExp(`customElements\\.define\\(\\s*['"]${escape(to)}['"]`, 'u').test(index)) {
      // An element that is not a Smart base element (a package's composite,
      // sf-view) defines its tag itself, and its old tags beside it.
      assert.match(index, new RegExp(`defineTagAliases\\(\\w+, ['"]${escape(to)}['"]`, 'u'), `${where}: index.js defines the old tags beside customElements.define`);
    } else if (defines.test(index)) {
      assert.match(read('src/core/js/smart-base.js'), /defineTagAliases\(this, resolvedTagName, \{ define: queueDefinition \}\)/u, 'the Smart base defines the old tags with the new one');
    } else {
      // An editor surface over a plain host (core/js/composition/*.mjs, called
      // by index.js) defines its tag there, and its old tags beside it.
      const imported = [...index.matchAll(/from '\.\.\/\.\.\/(core\/js\/composition\/[\w-]+\.mjs)'/gu)].map((match) => read(`src/${match[1]}`));
      const definer = imported.find((text) => defines.test(text));
      assert.ok(definer, `${where}: index.js, or the composition module it calls, defines the new tag`);
      assert.match(definer, new RegExp(`defineTagAliases\\(\\w+, '${escape(to)}'`, 'u'), `${where}: and defines the old tags beside it`);
    }
    const tags = {};
    new Function('SF', read(`src/smart/${folder}/rule.js`))({RuleLoader: tags});
    const rule = Object.values(tags)[0];
    assert.equal(rule.tags[0], to, 'the rule names the new tag first');
    assert.ok(rule.tags.includes(from), `${where}: the rule maps the old tag to the same bundle`);
    const aliases = readJson(`src/smart/${folder}/aliases.json`);
    assert.ok(readTagAliases(aliases).rows.some((alias) => alias.from === from), `${where}: aliases.json carries the row`);
    const manifest = readJson(`src/smart/${folder}/smart.manifest.json`);
    assert.equal(manifest.custom_element, to);
    assert.ok(manifest.compatibility.aliases.includes(`<${from}>`), `${where}: the manifest lists the old tag`);
    assert.ok(manifest.compatibility.deprecations.some((entry) => entry.path === `<${from}>` && entry.replacement === `<${to}>`));
    assert.ok(read(TABLE).includes(`from: '${from}', to: '${to}'`), `${where}: the static table carries it`);
    // A folder that moved keeps its old path as a forward.
    const oldFolder = from.replace(/^sf-/u, '');
    if (oldFolder !== folder && existsSync(resolve(root, `src/smart/${oldFolder}/index.js`))) {
      assert.equal(forwards[`cl-${oldFolder}`]?.to, `cl-${folder}`, `${where}: cl-${oldFolder} forwards to cl-${folder}`);
      assert.ok(journal.records.some((entry) => entry.id === forwards[`cl-${oldFolder}`].journal), `${where}: the forward has its record`);
    }
  });

  test(`${where}: every sheet selector naming the tag names the old one beside it`, () => {
    const group = `:is(${to}, ${from})`;
    const bare = [];
    for (const file of sources.filter((name) => /\.s?css$/u.test(name))) {
      const text = read(file);
      if (!text.includes(to) && !text.includes(from)) continue;
      // Comments and strings are not selectors.
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/gu, (match) => match.replace(/[^\n]/gu, ' '));
      // A container's name spelled like the tag is not a selector.
      const masked = code.split(group).join(' '.repeat(group.length))
        .replace(new RegExp(CONTAINER_NAME.source, 'gu'), (match) => ' '.repeat(match.length));
      for (const tag of [to, from]) {
        for (const match of masked.matchAll(word(tag))) bare.push(`${file}:${lineOf(text, match.index)} ${tag}`);
      }
    }
    assert.deepEqual(bare, [], `write ${group} (scripts/rename-smart-tag.mjs does)`);
  });

  test(`${where}: no source names the old tag as a tag`, () => {
    const found = [];
    const markup = new RegExp(`</?${escape(from)}(?![\\w-])`, 'gu');
    const definition = new RegExp(`\\.define\\(\\s*['"\`]${escape(from)}['"\`]`, 'gu');
    const call = /(?:querySelector(?:All)?|closest|matches|createElement)\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/gu;
    const comparison = new RegExp(`(?:localName|tagName)[^;\\n]{0,40}(?:===|!==|==|!=)\\s*['"\`]${escape(from)}['"\`]`, 'giu');
    for (const file of [...sources, ...walk(resolve(root, 'tests'))]) {
      // The probes of former names and the tests of sf-upgrade write the old
      // markup on purpose.
      if (machinery(file, row) || /tag-aliases\.(?:contract|browser)|former-names\.browser|sf-upgrade-(?:places|safety)\.contract/u.test(file) || frozen(file)) continue;
      if (!/\.(?:m?js|cjs|html|md|json)$/u.test(file)) continue;
      let text = read(file);
      if (!text.includes(from)) continue;
      // A manifest declares the old tag as its alias: compatibility is that list.
      if (file.endsWith('smart.manifest.json')) text = JSON.stringify({...JSON.parse(text), compatibility: null}, null, 2);
      for (const pattern of [markup, definition, comparison]) {
        for (const match of text.matchAll(pattern)) found.push(`${file}:${lineOf(text, match.index)} ${match[0]}`);
      }
      for (const match of text.matchAll(call)) {
        if (word(from).test(match[2])) found.push(`${file}:${lineOf(text, match.index)} ${match[0]}`);
      }
    }
    assert.deepEqual(found, [], `name ${to}; a lookup that must find old markup asks tagSelector('${to}') / isTag()`);
  });

  test(`${where}: the Framework's code finds the element through the helper`, () => {
    const found = [];
    const call = /(?:querySelector(?:All)?|closest|matches)\(\s*(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/gu;
    const comparison = new RegExp(`(?:localName|tagName)[^;\\n]{0,40}(?:===|!==|==|!=)\\s*['"\`]${escape(to)}['"\`]`, 'giu');
    for (const file of sources.filter((name) => /\.m?js$/u.test(name) && !machinery(name, row))) {
      const text = read(file);
      if (!text.includes(to)) continue;
      for (const match of text.matchAll(comparison)) found.push(`${file}:${lineOf(text, match.index)} ${match[0]}`);
      for (const match of text.matchAll(call)) {
        if (word(to).test(match[2])) found.push(`${file}:${lineOf(text, match.index)} ${match[0]}`);
      }
    }
    assert.deepEqual(found, [], `while ${from} lives, ask tagSelector('${to}') or isTag(element, '${to}') from the Smart base`);
  });
}

test('SF.tags is documented, and the Smart base hands the helpers to every bundle', () => {
  const api = readJson('src/core/contracts/public-js-api.json');
  assert.ok(api.globals.some((entry) => entry.name === 'SF.tags' && entry.status === 'public'));
  const runtime = readJson('src/core/contracts/shared-runtime.v1.json');
  for (const name of ['tagNames', 'tagSelector', 'isTag', 'canonicalTag']) assert.ok(runtime.modules['smart-base'].exports.includes(name), name);
  const schema = readJson('contracts/schema/change-journal.v1.schema.json').$defs.record.properties;
  assert.ok(schema.kind.enum.includes('tag') && schema.rewrite.enum.includes('rename-tag'));
});

// A component type names its element ({type: 'icon-button'} in a descriptor,
// SF.create('icon-button')). An old name draws the current tag, so a
// descriptor written before the rename draws what the sheets and docs name.
test('a component type with an old name draws the current tag (renderSmartElement, SF.create, litHtml)', async () => {
  const {canonicalTag} = await import('../src/core/js/tag-aliases.js');
  const vm = await import('node:vm');
  const base = read('src/core/js/smart-base.js');
  const start = base.indexOf('function smartTagName(type) {');
  assert.ok(start > 0, 'smart-base has smartTagName');
  const body = base.slice(start, base.indexOf('\n}\n', start) + 3);
  const context = {canonicalTag};
  vm.runInNewContext(`${body}\nglobalThis.smartTagName = smartTagName;`, context);
  for (const [type, tag] of [
    ['icon-button', 'sf-button-icon'], ['sf-icon-button', 'sf-button-icon'], ['context-menu', 'sf-menu-context'],
    ['close', 'sf-button-close'], ['datepicker', 'sf-input-date'], ['button-icon', 'sf-button-icon'], ['button', 'sf-button'],
  ]) assert.equal(context.smartTagName(type), tag, type);
  assert.throws(() => context.smartTagName('Bad Name'), /Invalid SF tag name/u);
  // renderSmartElement draws through smartTagName.
  assert.match(base, /render\(type, props = \{\}\) \{\n    const tagName = smartTagName\(type\);/u);
  assert.match(base, /renderSmartElement\(type, props = \{\}\) \{\n    return smartElement\(type, props\);/u);
  // SF.create and the template helper resolve the name the same way.
  const loader = read('src/core/js/loader.js');
  assert.match(loader, /function createSmartElement\(name, params = \{\}\) \{\n[^\n]*\n  const tagName = canonicalTag\(normalizeSmartTagName\(name\)\);/u);
  assert.match(loader, /SF\.__internal\.litHtml = [\s\S]{0,400}?tagName = canonicalTag\(tagName\);/u);
});

test('every Smart component whose aliases.json carries more than tag rows hands the table to its element', async () => {
  const {readdir, readFile} = await import('node:fs/promises');
  const root = new URL('../src/smart/', import.meta.url);
  const missing = [];
  for (const entry of await readdir(root, {withFileTypes: true})) {
    if (!entry.isDirectory()) continue;
    let table;
    try { table = JSON.parse(await readFile(new URL(`${entry.name}/aliases.json`, root), 'utf8')); } catch { continue; }
    const shimmed = (table.aliases ?? []).filter((row) => row.kind !== 'tag');
    if (!shimmed.length) continue;
    let source = '';
    try { source = await readFile(new URL(`${entry.name}/index.js`, root), 'utf8'); } catch { /* a stub */ }
    if (!/import\s+aliases\s+from\s+['"]\.\/aliases\.json['"]/u.test(source) || !/[{(,\s]aliases\s*[,})]|^\s*aliases,?$|\.aliases\b/mu.test(source.replace(/^import.*$/gmu, ''))) missing.push(entry.name);
  }
  assert.deepEqual(missing, []);
});

// A component package's element renamed with a dated alias (rename plan R2:
// the Pro components, simai/ui-pro): its folder is not in ui-source, so what
// ui-source holds is the reference's element_aliases, the journal's records,
// the runtime's table and the Loader's forward of the former bundle name. The
// package's own half (its aliases.json, rule, sheets) is checked where the
// package is tested, in the overlay, by the tests above.
const packageDirectory = 'src/core/contracts/packages';
const references = readdirSync(resolve(root, packageDirectory)).filter((name) => name.endsWith('.package.json'))
  .map((name) => ({name, reference: readJson(`${packageDirectory}/${name}`)}));
const packageRows = references.filter(({reference}) => !reference.alias_of)
  .flatMap(({name, reference}) => reference.provides.flatMap((item) => (item.element_aliases ?? []).map((row) => ({...row, item, name}))));

test('package element aliases: the static table reads them, and a folder laid over ui-source must agree', async () => {
  const {packageTagAliasRows} = await import('../scripts/tag-alias-table.mjs');
  const rows = packageTagAliasRows();
  assert.deepEqual(rows.map((row) => `${row.from}>${row.to}`).sort(), packageRows.map((row) => `${row.from}>${row.item.element}`).sort());
  for (const row of packageRows) assert.ok(read(TABLE).includes(`from: '${row.from}', to: '${row.item.element}'`), `${row.from}: the static table carries it`);
  // A refused row stops the table: a bad date, an old tag that is not a tag.
  const {mkdtempSync, mkdirSync, writeFileSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const scratch = mkdtempSync(join(tmpdir(), 'tag-alias-table-'));
  try {
    mkdirSync(join(scratch, packageDirectory), {recursive: true});
    mkdirSync(join(scratch, 'src/smart/widget'), {recursive: true});
    const reference = (aliases) => JSON.stringify({package: 'demo', provides: [{id: 'smart.widget', element: 'sf-widget', rule_name: 'cl-widget', folder: 'widget', requires: [], element_aliases: aliases}]});
    writeFileSync(join(scratch, packageDirectory, 'demo.package.json'), reference([{from: 'sf-old-widget', since: '2026-11-03', remove_after: '2027-01-01'}]));
    const folder = (rows) => writeFileSync(join(scratch, 'src/smart/widget/aliases.json'), JSON.stringify({component: 'sf-widget', aliases: rows}));
    folder([{from: 'sf-old-widget', to: 'sf-widget', kind: 'tag', since: '2026-11-03', remove_after: '2027-01-01'}]);
    assert.deepEqual(tagAliasRows(scratch).map((row) => `${row.from}>${row.to} ${row.package}`), ['sf-old-widget>sf-widget demo'], 'read once, from the reference');
    folder([]);
    assert.throws(() => tagAliasRows(scratch), /the package reference says sf-old-widget>sf-widget/u, 'a laid folder that disagrees');
    rmSync(join(scratch, 'src/smart/widget/aliases.json'));
    writeFileSync(join(scratch, packageDirectory, 'demo.package.json'), reference([{from: 'sf-old-widget', since: '2026-11-03', remove_after: '2026-11-01'}]));
    assert.throws(() => tagAliasRows(scratch), /remove-after-before-since/u);
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
});

for (const row of packageRows) {
  const {from, item, name} = row;
  const to = item.element;
  const where = `${from} -> ${to} (${name})`;
  const oldFolder = from.replace(/^sf-/u, '');

  test(`${where}: dated by the policy, recorded in the journal, forwarded by the Loader`, () => {
    assert.match(row.since, /^\d{4}-\d{2}-\d{2}$/u);
    assert.equal(row.remove_after, removeAfter(row.since, policy), `${where}: remove_after follows the policy`);
    const record = journal.records.find((entry) => entry.id === row.journal);
    assert.ok(record, `${where}: element_aliases names the journal record ${row.journal}`);
    assert.equal(record.kind, 'tag');
    assert.equal(record.rewrite, 'rename-tag');
    assert.equal(record.deprecated_on, row.since);
    assert.equal(record.remove_after, row.remove_after);
    assert.ok(record.items.some((entry) => entry.from === from && entry.to === to && entry.component === to), `${where}: the record's item`);
    // Every event the record renames is <old>-<verb> -> <new>-<verb>.
    for (const entry of record.items.filter((one) => one.from.startsWith(`${from}-`) && one.to.startsWith(`${to}-`))) {
      assert.equal(entry.from.slice(from.length), entry.to.slice(to.length), `${where}: ${entry.from} keeps its verb`);
    }
    // The former bundle name forwards to the package rule, with its record.
    assert.notEqual(oldFolder, item.folder, `${where}: the folder follows the tag`);
    assert.equal(item.rule_name, `cl-${item.folder}`);
    assert.equal(item.id, `smart.${item.folder}`, `${where}: the id follows the folder`);
    const forward = forwards[`cl-${oldFolder}`];
    assert.equal(forward?.to, item.rule_name, `${where}: cl-${oldFolder} forwards to ${item.rule_name}`);
    assert.equal(forward.since, row.since);
    assert.equal(forward.remove_after, row.remove_after);
    const pathRecord = journal.records.find((entry) => entry.id === forward.journal);
    assert.ok(pathRecord?.items.some((entry) => entry.component === 'loader' && entry.from === `cl-${oldFolder}` && entry.to === item.rule_name), `${where}: the forward's record`);
    assert.ok(pathRecord.items.some((entry) => entry.component === 'registry' && entry.to === item.id), `${where}: the former registry id is recorded`);
    assert.ok(!existsSync(resolve(root, `src/smart/${oldFolder}`)) && !existsSync(resolve(root, `src/smart/${item.folder}`)), `${where}: no package folder in the free source`);
  });
}


// A pair whose table knows sf-table -> sf-view-table may meet a package built
// before the rename (rules naming sf-table alone, an element of that name):
// the old name is then that element's own and is not rewritten, so SF.create
// and a descriptor still draw what the page can upgrade.
test('canonicalTag leaves an old tag the page still has as an element of its own', async () => {
  const {canonicalTag} = await import('../src/core/js/tag-aliases.js');
  const saved = {customElements: globalThis.customElements, SF: globalThis.SF};
  const defined = new Map();
  globalThis.customElements = {get: (name) => defined.get(name), define: (name, Class) => defined.set(name, Class)};
  try {
    globalThis.SF = {...(saved.SF ?? {}), Loader: undefined};
    assert.equal(canonicalTag('sf-table'), 'sf-view-table', 'nothing known: the current name');
    globalThis.SF.Loader = {getCustomElementRules: () => ({'sf-table': 'cl-table'})};
    assert.equal(canonicalTag('sf-table'), 'sf-table', 'only the old tag has a rule: a package from before the rename');
    globalThis.SF.Loader = {getCustomElementRules: () => ({'sf-view-table': 'cl-view-table', 'sf-table': 'cl-view-table'})};
    assert.equal(canonicalTag('sf-table'), 'sf-view-table', 'the renamed package lists both');
    class Alias {}
    Alias.sfTagAliasOf = 'sf-view-table';
    defined.set('sf-table', Alias);
    assert.equal(canonicalTag('sf-table'), 'sf-view-table', 'the alias subclass is not an element of its own');
    defined.set('sf-table', class Own {});
    assert.equal(canonicalTag('sf-table'), 'sf-table', 'an element of its own under the old name');
  } finally {
    Object.assign(globalThis, saved);
  }
});
