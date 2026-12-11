#!/usr/bin/env node
// Copies the frozen SIMAI Framework Data Format (sf.data) into Core's
// contracts, so every pair ships it at distr/core/contracts/data/sf.data/<line>/
// (migration plan G1), and writes the lock that pins the copy to its source.
//
//   node tools/data/sync-standard.mjs --standard <ui-control>/control/standards/backend-data
//   node tools/data/sync-standard.mjs --standard <dir> --check   exit 1 when the copy differs
//   node tools/data/sync-standard.mjs --built <ui root | build output>   exit 1 when the build dropped or changed a file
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

/**
 * The built copy against the source lock (desk return R2, G1 round 1). A
 * builder that ships by extension drops the Markdown and Python files of
 * the standard and says nothing, so the build and the gate read what was
 * built: `root` is a ui checkout (distr/core/...), a build output
 * (core/core/...) or a Core folder itself. Answers the problems, each named;
 * [] when every line in src/core/contracts/data/sf.data is shipped whole.
 */
export function checkBuilt(root, repo = REPO) {
  const candidates = [join(root, 'distr', 'core'), join(root, 'core', 'core'), root];
  const core = candidates.find((dir) => existsSync(join(dir, 'contracts'))) ?? null;
  const source = join(repo, 'src', 'core', 'contracts', 'data', 'sf.data');
  const problems = [];
  const lines = existsSync(source) ? readdirSync(source).sort() : [];
  for (const line of lines) {
    const lockPath = join(source, line, LOCK_NAME);
    if (!existsSync(lockPath)) {
      problems.push(`sf.data ${line}: src/core/contracts/data/sf.data/${line} has no ${LOCK_NAME}; nothing would ship its Markdown and Python files`);
      continue;
    }
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    const names = Object.keys(lock.normativeFiles).sort();
    if (!core) {
      problems.push(`sf.data ${line}: no Core build under ${root} (looked for distr/core, core/core and contracts/)`);
      continue;
    }
    const built = join(core, 'contracts', 'data', 'sf.data', line);
    const missing = names.filter((name) => !existsSync(join(built, name)));
    const differs = names.filter((name) => existsSync(join(built, name)) && `sha256:${sha256(readFileSync(join(built, name)))}` !== lock.normativeFiles[name]);
    if (missing.length === names.length) {
      problems.push(`sf.data ${line}: the build has no contracts/data/sf.data/${line}/; build Core from a ui-source that carries it, with a ui-builder that ships the sf.data normative-file lock`);
    } else if (missing.length) {
      problems.push(`sf.data ${line}: the build shipped ${names.length - missing.length} of ${names.length} files of the standard; missing ${missing.join(', ')}. `
        + 'The builder dropped files its extension rule does not copy: build Core with a ui-builder that ships the sf.data normative-file lock.');
    }
    if (differs.length) problems.push(`sf.data ${line}: the build changed ${differs.join(', ')} (digest differs from ${LOCK_NAME})`);
  }
  return problems;
}

function main(argv) {
  const built = argv.indexOf('--built');
  if (built >= 0) {
    if (!argv[built + 1]) {
      process.stderr.write('usage: node tools/data/sync-standard.mjs --built <ui root | build output | core folder>\n');
      return 2;
    }
    const problems = checkBuilt(resolve(argv[built + 1]));
    if (problems.length) {
      process.stdout.write(`SF_DATA_STANDARD_NOT_SHIPPED\n  ${problems.join('\n  ')}\n`);
      return 1;
    }
    process.stdout.write('sf.data: the build ships every file of the standard\n');
    return 0;
  }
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
