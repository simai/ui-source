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
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const {SHIPPED, LOCK_NAME, LOCK_SCHEMA} = await import('../tools/data/sync-standard.mjs');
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
