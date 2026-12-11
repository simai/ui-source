import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

import {validateWithSchema} from '../scripts/manifest-schema.mjs';
import {OUTPUT, componentTags, loaderRuleTags, render} from '../scripts/generate-component-tags.mjs';
import {tagAliasRows} from '../scripts/tag-alias-table.mjs';

// The sf-* tags the distribution ships (Larena's block registry, bus letter
// msg-6128c686, 2026-12-11): src/core/contracts/component-tags.v1.json, written
// by scripts/generate-component-tags.mjs. One entry per tag the distribution
// registers, the version of each its passport's.

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const schema = read('src/core/contracts/component-tags.v1.schema.json');
const contract = read(OUTPUT);
const said = (value) => validateWithSchema(schema, value).map(({path, message}) => `${path} ${message}`);
const byTag = new Map(contract.entries.map((entry) => [entry.tag, entry]));
const fresh = render(componentTags());
const ruleTags = loaderRuleTags(root);
const aliasRows = tagAliasRows(root);
const smartFolders = readdirSync(join(root, 'src/smart')).filter((folder) => existsSync(join(root, 'src/smart', folder, 'component.json'))).sort();

function sources(directory, found = []) {
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) sources(full, found);
    else if (/\.(?:m?js)$/u.test(entry.name)) found.push(full);
  }
  return found;
}

test('component tags: the file validates against its schema and names it', () => {
  assert.equal(contract.$schema, './component-tags.v1.schema.json');
  assert.deepEqual(said(contract), []);
});

test('component tags: the committed file is what the generator writes (a stale file fails)', () => {
  assert.equal(readFileSync(join(root, OUTPUT), 'utf8'), fresh, `${OUTPUT} is stale: node scripts/generate-component-tags.mjs --write`);
  const checked = spawnSync(process.execPath, ['scripts/generate-component-tags.mjs', '--check'], {cwd: root, encoding: 'utf8'});
  assert.equal(checked.status, 0, checked.stderr);
  // The check compares bytes: one changed entry is caught.
  const stale = structuredClone(contract);
  stale.entries[0].version = '0.0.0';
  assert.notEqual(render(stale), fresh);
});

test('component tags: entries are sorted, one per tag, and counted per package', () => {
  const tags = contract.entries.map((entry) => entry.tag);
  assert.deepEqual(tags, [...tags].sort(), 'sorted by tag');
  assert.equal(new Set(tags).size, tags.length, 'no tag twice');
  const counts = {};
  for (const entry of contract.entries) counts[entry.package] = (counts[entry.package] ?? 0) + 1;
  assert.deepEqual(contract.counts, counts);
});

test('component tags: every registered sf-* tag appears exactly once', () => {
  const registered = new Map();
  const note = (tag, where) => registered.set(tag, [...(registered.get(tag) ?? []), where]);
  // The Smart components' passports.
  for (const folder of smartFolders) note(read(`src/smart/${folder}/component.json`).tag, `src/smart/${folder}/component.json`);
  // The Loader's rules, aliases included (the build joins them into core-rules.js).
  for (const [tag, {file}] of ruleTags) note(tag, file);
  // The dated tag aliases of the components in this source.
  for (const row of aliasRows) if (smartFolders.includes(row.folder)) note(row.from, `aliases ${row.folder}`);
  // Every literal definition in the source: the Smart bundles' and core's own.
  for (const file of sources(join(root, 'src'))) {
    for (const [, tag] of readFileSync(file, 'utf8').matchAll(/\.define\(\s*['"](sf-[a-z0-9-]+)['"]/gu)) note(tag, file);
  }
  const missing = [...registered.keys()].filter((tag) => !byTag.has(tag)).sort();
  assert.deepEqual(missing, [], 'registered tags the file leaves out');
  const unsourced = contract.entries.filter((entry) => !registered.has(entry.tag)).map((entry) => entry.tag);
  assert.deepEqual(unsourced, [], 'entries no source registers');
});

test('component tags: versions are the passports\' versions', () => {
  const runtime = read('src/core/passports/core.runtime.json');
  for (const folder of smartFolders) {
    const component = read(`src/smart/${folder}/component.json`);
    const manifest = read(`src/smart/${folder}/smart.manifest.json`);
    const entry = byTag.get(component.tag);
    assert.equal(entry.version, component.version, `${component.tag}: component.json`);
    assert.equal(entry.version, manifest.version, `${component.tag}: smart.manifest.json`);
    assert.equal(manifest.custom_element, component.tag, `${folder}: the manifest's element is the passport's tag`);
    assert.equal(entry.id, component.id, component.tag);
    assert.equal(entry.package, 'smart', component.tag);
  }
  for (const entry of contract.entries.filter((one) => one.package === 'core')) {
    assert.equal(entry.version, runtime.version, `${entry.tag}: core.runtime`);
    assert.equal(entry.id, 'core.runtime', entry.tag);
  }
  for (const entry of contract.entries.filter((one) => one.aliasOf)) {
    const target = byTag.get(entry.aliasOf);
    assert.ok(target && !target.aliasOf, `${entry.tag}: renamed to a current tag`);
    assert.equal(entry.version, target.version, entry.tag);
    assert.equal(entry.package, target.package, entry.tag);
    const row = aliasRows.find((one) => one.from === entry.tag);
    assert.deepEqual([entry.aliasOf, entry.since, entry.removeAfter], [row.to, row.since, row.remove_after], entry.tag);
  }
});

test('component tags: loaderLoaded says whether a rule or core brings the element', () => {
  const rules = ruleTags;
  for (const entry of contract.entries) {
    if (entry.package === 'core') {
      assert.equal(entry.loaderLoaded, true, `${entry.tag}: core defines it at start`);
      continue;
    }
    assert.equal(entry.rule, rules.get(entry.tag)?.rule ?? null, entry.tag);
    assert.equal(entry.loaderLoaded, rules.has(entry.tag), entry.tag);
  }
});

test('component tags: pro ships its own file; this one names it under elsewhere', () => {
  const references = readdirSync(join(root, 'src/core/contracts/packages')).filter((name) => name.endsWith('.package.json'))
    .map((name) => ({name, reference: read(`src/core/contracts/packages/${name}`)})).filter(({reference}) => !reference.alias_of);
  assert.deepEqual(contract.elsewhere, references.map(({name, reference}) => ({package: reference.package, reference: `packages/${name}`})));
  for (const {reference} of references) {
    for (const item of reference.provides) assert.ok(!byTag.has(item.element), `${item.element} is ${reference.package}'s, not this distribution's`);
  }
});

// The built distribution, when the gate names one (UI_CORE_ROOT=<ui root>).
const distribution = process.env.UI_CORE_ROOT ? resolve(process.env.UI_CORE_ROOT, 'distr') : null;
const noBuild = distribution ? false : 'UI_CORE_ROOT names no build';

test('component tags: the build ships the file as written', {skip: noBuild}, () => {
  assert.equal(readFileSync(join(distribution, 'core/contracts/component-tags.v1.json'), 'utf8'), readFileSync(join(root, OUTPUT), 'utf8'));
  assert.equal(readFileSync(join(distribution, 'core/contracts/component-tags.v1.schema.json'), 'utf8'),
    readFileSync(join(root, 'src/core/contracts/component-tags.v1.schema.json'), 'utf8'));
});

test('component tags: the built Loader registry lists exactly the rule tags, the built manifests the versions', {skip: noBuild}, () => {
  const rules = readFileSync(join(distribution, 'core/js/core-rules.js'), 'utf8');
  const built = new Set([...rules.matchAll(/tags:\s*\[([^\]]*)\]/gu)].flatMap(([, list]) => [...list.matchAll(/['"](sf-[a-z0-9-]+)['"]/gu)].map(([, tag]) => tag)));
  const listed = new Set(contract.entries.filter((entry) => entry.rule).map((entry) => entry.tag));
  assert.deepEqual([...built].sort(), [...listed].sort());
  for (const entry of contract.entries.filter((one) => one.package === 'smart' && !one.aliasOf)) {
    const folder = entry.id.slice('smart.'.length);
    const manifest = JSON.parse(readFileSync(join(distribution, 'smart', folder, 'smart.manifest.json'), 'utf8'));
    assert.equal(manifest.version, entry.version, entry.tag);
    assert.equal(manifest.custom_element, entry.tag, entry.tag);
  }
});
