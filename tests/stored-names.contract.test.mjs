import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';
import {render, validate} from '../src/core/js/composition/index.mjs';
import {isSchema} from '../src/core/js/composition/schema-name.mjs';
import {menuMemoryKey} from '../src/core/js/menu-view.js';

/* Names that live in data, not in code: the format labels inside documents
   that sites keep in their databases, and the keys a person's own choices are
   kept under. No release can rewrite them, so the removal of the old names
   (January 2027) leaves them alone. */
const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const formats = JSON.parse(read('contracts/changes/journal.json')).records.find(({id}) => id === 'format-names-without-version');

const page = (schema) => ({
  ...schema, id: 'stored', profile: 'ui-layout',
  root: {id: 'p', type: 'layout.page', slots: {default: [{id: 'a', type: 'content.paragraph', data: {content: [{type: 'text', value: 'Kept'}]}}]}},
});

test('a stored document under the older label is valid and draws as the new form does', async () => {
  const older = page({schema: 'simai.composition.document.v1'});
  const current = page({schema: 'simai.composition.document', schema_version: 1});
  assert.deepEqual(validate(older).diagnostics, []);
  assert.equal(validate(older).valid, true);
  assert.equal((await render(older)).html, (await render(current)).html);
  assert.ok(validate(page({schema: 'simai.composition.document.v2'})).diagnostics.some(({code}) => code === 'schema_unknown'), 'another major is still refused');
});

test('the labels stored data carries are held in the journal and read in both forms', () => {
  for (const name of ['document', 'dependencies', 'recipe', 'recipe-manifest', 'inputs']) {
    const label = `simai.composition.${name}.v1`;
    const item = formats.items.find(({from}) => from === label);
    assert.ok(item?.held?.length > 20, `${label}: held, with the reason: it is in stored data`);
    assert.ok(isSchema({schema: label}, `simai.composition.${name}`, 1), `${label}: read`);
  }
});

/* The keys of a person's choices. Several are spelled like an old tag or an
   old name (sf-color-recent, sf-table/): they are data all the same. A key
   changed here silently loses what people have set. */
const KEYS = [
  ['src/core/js/preferences.js', "const PREFIX = 'sf-pref:'"],
  ['src/core/js/preferences.js', "localStorage.getItem('sf-pref:'+key)"],
  ['src/core/js/display-settings.js', "STORAGE_KEY = 'sf-display-settings'"],
  ['src/core/js/assembly/host.mjs', '`sf-assembly:${this.core.id}:${name}`'],
  ['src/core/js/workspace.js', '`sf-resizer/${'],
  ['src/smart/resizer/index.js', '`sf-resizer/${'],
  ['src/smart/resizer/index.js', '`sf-resizer:${key}`'],
  ['src/smart/language/index.js', '`sf-language/${'],
  ['src/smart/search/js/host.js', '`sf-search/${key}`'],
  ['src/smart/settings/js/settings.js', '`sf-settings/${text}`'],
  ['src/smart/wizard/index.js', "STORE = 'sf-wizard/'"],
  ['src/smart/input-color/js/recent.js', "RECENT_KEY = 'sf-color-recent'"],
  ['src/component/country-code/js/_country_code.js', "RECENT_KEY = 'sf-input-country:recent'"],
];

test('a person\'s choices keep their keys', () => {
  for (const [file, text] of KEYS) assert.ok(read(file).includes(text), `${file}: ${text}`);
  assert.equal(menuMemoryKey('docs'), 'sf-menu/docs');
});

test('sf-upgrade reports a stored document and leaves its bytes', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-stored-'));
  try {
    const text = `${JSON.stringify(page({schema: 'simai.composition.document.v1'}), null, 2)}\n`;
    writeFileSync(join(project, 'page.json'), text);
    const result = spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json', '--apply', '--without-pair'], {encoding: 'utf8'});
    const rows = JSON.parse(result.stdout).findings.filter(({record}) => record === formats.id);
    assert.deepEqual(rows.map(({from, mechanical}) => [from, mechanical]), [['simai.composition.document.v1', false]]);
    assert.match(rows[0].held, /^stored documents/u);
    assert.equal(readFileSync(join(project, 'page.json'), 'utf8'), text);
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

test('sf-upgrade leaves the keys of a person\'s choices as they are', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-stored-'));
  try {
    const script = "SF.Preferences.read('sf-table/orders');\nSF.Preferences.read('sf-table/*');\nSF.Preferences.read('sf-view/*');\nSF.Preferences.read('sf-view-properties/client');\nSF.Preferences.read('sf-color-recent');\nlocalStorage.getItem('sf-pref:sf-table/orders');\n";
    const block = '<script type="application/json" data-sf-preferences>{"sf-table/orders":{"v":1},"sf-view/*":{"v":1},"sf-color-recent":["#005bbe"]}</script>\n';
    writeFileSync(join(project, 'page.js'), script);
    writeFileSync(join(project, 'page.html'), block);
    const result = spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json', '--apply', '--without-pair'], {encoding: 'utf8'});
    assert.equal(result.stderr, '');
    assert.equal(readFileSync(join(project, 'page.js'), 'utf8'), script);
    assert.equal(readFileSync(join(project, 'page.html'), 'utf8'), block);
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});
