// The SIMAI Framework Data Format (sf.data) shipped in Core (migration plan G1):
// src/core/contracts/data/sf.data/<line>/ holds the frozen standard copied by
// tools/data/sync-standard.mjs from ui-control control/standards/backend-data,
// and every pair ships it at distr/core/contracts/data/sf.data/<line>/.
//
// Checked here, without the standard checkout:
//   - every shipped file is present, equals its hash in the lock, and nothing else is there;
//   - SPEC title, registry, kit and descriptor carry one version;
//   - every schema $id is its public address on ui.simai.io and the descriptor names the same;
//   - SF.Data.format and the format the client writes come from one constant equal to the descriptor's.

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const {SHIPPED, LOCK_NAME, LOCK_SCHEMA, checkBuilt} = await import('../tools/data/sync-standard.mjs');
const {FORMAT, CLIENT_VERSION} = await import('../src/core/js/data/client.mjs');
const {installDataModule} = await import('../src/core/js/data/index.mjs');

const LINES = readdirSync(join(ROOT, 'src/core/contracts/data/sf.data'));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

function files(folder) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(relative(folder, path).split('\\').join('/'));
    }
  };
  walk(folder);
  return out.sort();
}

test('one shipped line of sf.data, the one the client speaks', () => {
  assert.deepEqual(LINES, [FORMAT.slice('sf.data/'.length)]);
});

for (const line of LINES) {
  const folder = join(ROOT, 'src/core/contracts/data/sf.data', line);
  const lock = json(join(folder, LOCK_NAME));
  const descriptor = json(join(folder, 'descriptor.json'));

  test(`sf.data ${line}: every shipped file equals its hash in the lock; nothing else is shipped`, () => {
    assert.equal(lock.schema, LOCK_SCHEMA);
    assert.equal(lock.schema_version, 1);
    assert.deepEqual(Object.keys(lock.normativeFiles).sort(), [...SHIPPED].sort());
    for (const name of SHIPPED) {
      const path = join(folder, name);
      assert.ok(existsSync(path), `${name} is shipped`);
      assert.equal(`sha256:${sha256(readFileSync(path))}`, lock.normativeFiles[name], `${name}: the copy is the standard's (run tools/data/sync-standard.mjs, never edit by hand)`);
    }
    assert.deepEqual(files(folder), [...SHIPPED, LOCK_NAME].sort());
  });

  test(`sf.data ${line}: SPEC, registry, kit, descriptor and lock carry one version and one format`, () => {
    const title = readFileSync(join(folder, 'SPEC.md'), 'utf8').split('\n', 1)[0];
    const version = descriptor.version;
    assert.match(version, /^\d+\.\d+\.\d+$/u);
    assert.equal(title, `# SIMAI Framework Data Format (sf.data) ${version}`);
    assert.equal(json(join(folder, 'registry.json')).version, version);
    assert.equal(json(join(folder, 'kit/cases.json')).version, version);
    assert.equal(lock.version, version);
    assert.ok(version.startsWith(`${line}.`), 'the version is of this line');
    assert.equal(descriptor.format, `sf.data/${line}`);
    assert.equal(lock.format, descriptor.format);
    assert.equal(descriptor.status, 'frozen');
    assert.equal(descriptor.shipped_at, `distr/core/contracts/data/sf.data/${line}/`);
  });

  test(`sf.data ${line}: every schema $id is its public address on ui.simai.io, the descriptor names the same`, () => {
    const schemas = SHIPPED.filter((name) => name.startsWith('schemas/'));
    const ids = {};
    for (const name of schemas) {
      const file = name.slice('schemas/'.length);
      const schema = json(join(folder, name));
      assert.equal(schema.$id, `https://ui.simai.io/schemas/sf.data/${line}/${file}`, `${name}: $id`);
      ids[file.replace(/\.schema\.json$/u, '')] = schema.$id;
      // A $ref never leaves the folder: relative to a sibling or to itself.
      const refs = JSON.stringify(schema).match(/"\$ref":"[^"]*"/gu) ?? [];
      for (const ref of refs) assert.doesNotMatch(ref, /"\$ref":"(https?:|\/)/u, `${name}: ${ref} is relative`);
    }
    assert.deepEqual(descriptor.schemas, ids);
    assert.equal(descriptor.$schema, ids.descriptor);
    for (const key of ['home', 'spec', 'changelog', 'registry', 'key_vectors', 'change_rules']) {
      assert.ok(descriptor[key].startsWith(`https://ui.simai.io/sf.data/${line}/`), `${key} is under the line's page`);
    }
  });

  test(`sf.data ${line}: SF.Data reports the format the client writes, from one constant`, () => {
    assert.equal(FORMAT, descriptor.format);
    assert.match(CLIENT_VERSION, /^\d+\.\d+\.\d+$/u);
    const api = installDataModule({});
    assert.equal(api.format, descriptor.format);
    assert.equal(api.version, CLIENT_VERSION);
  });
}

// The build and the gate read what was built (desk return R2, G1 round 1): a
// builder that ships by extension drops the Markdown and Python files, and
// nothing noticed. The release gate names the build with UI_CORE_ROOT.
const BUILT = process.env.UI_CORE_ROOT ? resolve(process.env.UI_CORE_ROOT) : null;

test('sf.data: the build named by UI_CORE_ROOT ships every file of the standard, byte-equal to the lock', {skip: BUILT ? false : 'UI_CORE_ROOT names no build'}, () => {
  assert.deepEqual(checkBuilt(BUILT), []);
});

test('sf.data: a build that dropped files or changed one is named, file by file', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'sf-data-built-'));
  try {
    for (const line of LINES) {
      const target = join(scratch, 'distr', 'core', 'contracts', 'data', 'sf.data', line);
      cpSync(join(ROOT, 'src/core/contracts/data/sf.data', line), target, {recursive: true});
    }
    assert.deepEqual(checkBuilt(scratch), [], 'a whole copy passes');
    // What the GB29 builder ships: only its extensions, so .md and .py go.
    for (const line of LINES) {
      for (const name of SHIPPED.filter((file) => /\.(md|py)$/u.test(file))) rmSync(join(scratch, 'distr/core/contracts/data/sf.data', line, name));
    }
    const dropped = checkBuilt(scratch);
    assert.equal(dropped.length, LINES.length);
    assert.match(dropped[0], /the build shipped 9 of 17 files of the standard; missing CHANGELOG\.md, SPEC\.md, kit\/README\.md, kit\/run\.py, mock\/engine\.py, mock\/server\.py, tools\/minischema\.py, tools\/readkey\.py\./u);
    // No Core build at all is named too, never a silent pass.
    assert.match(checkBuilt(join(scratch, 'nothing'))[0], /no Core build under/u);
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
});
