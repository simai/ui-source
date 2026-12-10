#!/usr/bin/env node
// Copies the frozen SIMAI Framework Data Format (sf.data) into Core's
// contracts, so every pair ships it at distr/core/contracts/data/sf.data/<line>/
// (migration plan G1), and writes the lock that pins the copy to its source.
//
//   node tools/data/sync-standard.mjs --standard <ui-control>/control/standards/backend-data
//   node tools/data/sync-standard.mjs --standard <dir> --check   exit 1 when the copy differs
//
// The standard is owned by ui-control (control/standards/backend-data); this
// folder is a copy, never edited by hand. The lock (contract.lock.json, the
// build's normative-file lock shape) records the version and a SHA-256 per
// file, and the build ships exactly those files; tests/sf-data-standard.contract.test.mjs checks the copy
// against the lock without the standard checkout.

import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const SHIPPED = Object.freeze([
  'SPEC.md',
  'CHANGELOG.md',
  'registry.json',
  'descriptor.json',
  'schemas/defs.schema.json',
  'schemas/request.schema.json',
  'schemas/response.schema.json',
  'schemas/descriptor.schema.json',
  'vectors/keys.json',
  'kit/README.md',
  'kit/cases.json',
  'kit/fixtures.json',
  'kit/run.py',
  'tools/minischema.py',
  'tools/readkey.py',
  'mock/server.py',
  'mock/engine.py',
]);

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');
export const LOCK_NAME = 'contract.lock.json';
export const LOCK_SCHEMA = 'simai.sf-data.standard-contract-lock';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The line (major.minor) and version from a standard folder's descriptor. */
function readLine(folder) {
  const descriptor = JSON.parse(readFileSync(join(folder, 'descriptor.json'), 'utf8'));
  const [major, minor] = descriptor.version.split('.');
  return {line: `${major}.${minor}`, version: descriptor.version, format: descriptor.format};
}

export function targetFolder(line, repo = REPO) {
  return join(repo, 'src', 'core', 'contracts', 'data', 'sf.data', line);
}

function listFiles(folder) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(relative(folder, path).split('\\').join('/'));
    }
  };
  if (existsSync(folder)) walk(folder);
  return out.sort();
}

export function expectedLock(standard) {
  const {line, version, format} = readLine(standard);
  const normativeFiles = {};
  for (const name of SHIPPED) normativeFiles[name] = `sha256:${sha256(readFileSync(join(standard, name)))}`;
  // The shape of the build's normative-file locks (ui-builder
  // libs/generatedPackaging.js): every file listed here is shipped whatever its
  // extension, after its digest is checked.
  return {
    schema: LOCK_SCHEMA,
    schema_version: 1,
    standard: 'ui-control control/standards/backend-data',
    format, version, line,
    normativeFiles,
  };
}

function main(argv) {
  const index = argv.indexOf('--standard');
  if (index < 0 || !argv[index + 1]) {
    process.stderr.write('usage: node tools/data/sync-standard.mjs --standard <dir> [--check]\n');
    return 2;
  }
  const standard = resolve(argv[index + 1]);
  const check = argv.includes('--check');
  const lock = expectedLock(standard);
  const target = targetFolder(lock.line);
  const lockText = `${JSON.stringify(lock, null, 2)}\n`;
  if (check) {
    const problems = [];
    for (const name of SHIPPED) {
      const path = join(target, name);
      if (!existsSync(path)) problems.push(`missing ${name}`);
      else if (`sha256:${sha256(readFileSync(path))}` !== lock.normativeFiles[name]) problems.push(`differs ${name}`);
    }
    for (const name of listFiles(target)) if (name !== LOCK_NAME && !SHIPPED.includes(name)) problems.push(`extra ${name}`);
    const current = existsSync(join(target, LOCK_NAME)) ? readFileSync(join(target, LOCK_NAME), 'utf8') : '';
    if (current !== lockText) problems.push(`${LOCK_NAME} is not current`);
    if (problems.length) {
      process.stdout.write(`sf.data ${lock.version}: the copy differs from the standard:\n  ${problems.join('\n  ')}\n`);
      return 1;
    }
    process.stdout.write(`sf.data ${lock.version}: ${SHIPPED.length} files equal to the standard\n`);
    return 0;
  }
  rmSync(target, {recursive: true, force: true});
  for (const name of SHIPPED) {
    const path = join(target, name);
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, readFileSync(join(standard, name)));
  }
  writeFileSync(join(target, LOCK_NAME), lockText);
  process.stdout.write(`sf.data ${lock.version}: ${SHIPPED.length} files copied to ${relative(REPO, target)}\n`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
