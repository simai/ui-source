#!/usr/bin/env node
// Reads the TAP report of the unit suite and compares its failures with
// tests/known-docs-drift.json. The gate is green only when the two lists are
// the same: an unlisted failure is a real one, and a listed test that passes
// must leave the list, so the list can only shrink.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const [tapPath, exitCode] = process.argv.slice(2);
if (!tapPath || exitCode === undefined) {
  console.error('usage: check-known-docs-drift.mjs <unit.tap> <exit code of the suite>');
  process.exit(2);
}

const known = JSON.parse(readFileSync(fileURLToPath(new URL('../tests/known-docs-drift.json', import.meta.url)), 'utf8')).entries;
const lines = readFileSync(tapPath, 'utf8').split('\n');

// Top-level results only: a failed subtest fails its parent, which is listed here.
const failed = [];
let total = 0;
for (let index = 0; index < lines.length; index += 1) {
  const match = /^(not ok|ok) \d+ - (.*)$/u.exec(lines[index]);
  if (!match) continue;
  total += 1;
  if (match[1] === 'ok') continue;
  const name = match[2].replace(/ # (?:SKIP|TODO)\b.*$/iu, '').replaceAll('\\#', '#');
  let file = '';
  for (let next = index + 1; next < lines.length && !/^(?:not ok|ok) \d+ - /u.test(lines[next]); next += 1) {
    const location = /^ {2}location: '(.*?):\d+:\d+'$/u.exec(lines[next]);
    if (location) {
      file = location[1];
      break;
    }
  }
  failed.push({name, file});
}

const problems = [];
if (total === 0) problems.push('the TAP report holds no test result');
const isKnown = (one) => known.find((entry) => entry.test === one.name && one.file.endsWith(`/${entry.file}`));
for (const one of failed) {
  if (!isKnown(one)) problems.push(`failed and is not a known documentation drift: ${one.name} (${one.file})`);
}
for (const entry of known) {
  if (!failed.some((one) => one.name === entry.test && one.file.endsWith(`/${entry.file}`))) {
    problems.push(`listed as a known documentation drift but did not fail; remove it from tests/known-docs-drift.json: ${entry.test} (${entry.file})`);
  }
}
if (failed.length === 0 && Number(exitCode) !== 0) problems.push(`the suite left with code ${exitCode} and no failed test in the report`);

if (problems.length > 0) {
  for (const problem of problems) console.error(`KNOWN_DOCS_DRIFT_FAIL ${problem}`);
  process.exit(1);
}
for (const entry of known) console.log(`KNOWN_DOCS_DRIFT ${entry.file}: ${entry.test} -- ${entry.reason}`);
console.log(`KNOWN_DOCS_DRIFT_PASS tests=${total} failed=${failed.length} known=${known.length}`);
