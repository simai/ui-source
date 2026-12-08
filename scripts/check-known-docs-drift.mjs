#!/usr/bin/env node
// Reads the TAP report of the unit suite and compares its failures with
// tests/known-docs-drift.json. The gate is green only when
//   - the report is whole and agrees with itself and with the suite's exit
//     code: a suite that died midway left no plan line or summary, or a code
//     other than the one its own failures call for;
//   - the failed tests are exactly the listed ones, each once, each with the
//     error text its entry pins;
//   - every listed file, run alone, finishes its own report and runs as many
//     tests as the list holds entries for it.
// An unlisted failure is a real one, and a listed test that passes must leave
// the list, so the list can only shrink.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import process from 'node:process';
import {fileURLToPath} from 'node:url';

// The third argument is for the contract test, which holds stand-ins of the
// listed files in a directory of its own; the gate gives two.
const [tapPath, exitCode, listedRoot = fileURLToPath(new URL('../', import.meta.url))] = process.argv.slice(2);
if (!tapPath || exitCode === undefined) {
  console.error('usage: check-known-docs-drift.mjs <unit.tap> <exit code of the suite> [checkout that holds the listed files]');
  process.exit(2);
}

const known = JSON.parse(readFileSync(fileURLToPath(new URL('../tests/known-docs-drift.json', import.meta.url)), 'utf8')).entries;
const lines = readFileSync(tapPath, 'utf8').split('\n');

// One pass over the report. A result line is followed by its diagnostic block
// (`---` to `...`, two columns deeper); the block is read for the fields below
// and never for results, so report text quoted inside a failure is not counted.
const results = [];
const plans = [];
const summary = {};
for (let index = 0; index < lines.length; index += 1) {
  const line = lines[index];
  const result = /^( *)(not ok|ok) \d+ - (.*)$/u.exec(line);
  if (result) {
    const indent = result[1];
    const todo = / # TODO\b/iu.test(result[3]);
    const one = {
      top: indent === '',
      ok: result[2] === 'ok',
      todo,
      name: result[3].replace(/ # (?:SKIP|TODO)\b.*$/iu, '').replaceAll('\\#', '#'),
      type: 'test',
      file: '',
      error: null,
    };
    results.push(one);
    if (lines[index + 1] !== `${indent}  ---`) continue;
    const key = `${indent}  `;
    let closed = false;
    for (index += 2; index < lines.length; index += 1) {
      const inner = lines[index];
      if (inner === `${key}...`) {
        closed = true;
        break;
      }
      const type = inner.startsWith(`${key}type: '`) && /^'(.*)'$/u.exec(inner.slice(key.length + 6));
      if (type) one.type = type[1];
      const location = inner.startsWith(`${key}location: '`) && /^'(.*?):\d+:\d+'$/u.exec(inner.slice(key.length + 10));
      if (location) one.file = location[1];
      if (inner.startsWith(`${key}error: `)) {
        const value = inner.slice(key.length + 7);
        if (/^[|>]/u.test(value)) {
          const block = [];
          while (index + 1 < lines.length && (lines[index + 1].startsWith(`${key}  `) || lines[index + 1].trim() === '') && lines[index + 1] !== `${key}...`) {
            index += 1;
            block.push(lines[index].slice(key.length + 2));
          }
          one.error = block.join('\n').trim();
        } else {
          one.error = /^'.*'$/u.test(value) ? value.slice(1, -1).replaceAll("''", "'") : value;
        }
      }
    }
    if (!closed) one.unclosed = true;
    continue;
  }
  const plan = /^1\.\.(\d+)$/u.exec(line);
  if (plan) plans.push(Number(plan[1]));
  const count = /^# (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)$/u.exec(line);
  if (count) summary[count[1]] = (summary[count[1]] ?? []).concat(Number(count[2]));
}

const top = results.filter((one) => one.top);
const tests = results.filter((one) => one.type === 'test');
// What the runner itself counts as failed: a failed TODO test is not.
const counted = tests.filter((one) => !one.ok && !one.todo);
// What this gate counts as failed: every top-level result that is not ok. A
// failed subtest fails its parent, a failed TODO test is a failure here.
const failed = top.filter((one) => !one.ok);

const problems = [];
const whole = [];
if (top.length === 0) whole.push('the TAP report holds no test result');
if (results.some((one) => one.unclosed)) whole.push('the TAP report ends inside a test result');
if (plans.length !== 1) {
  whole.push(`the TAP report holds ${plans.length} plan lines (1..N), one is wanted: the suite did not finish its report`);
} else if (plans[0] !== top.length) {
  whole.push(`the plan line says 1..${plans[0]} and the report holds ${top.length} results`);
}
const one = (name) => (summary[name]?.length === 1 ? summary[name][0] : null);
for (const name of ['tests', 'fail', 'cancelled']) {
  if (one(name) === null) whole.push(`the TAP report holds ${summary[name]?.length ?? 0} summary lines "# ${name}", one is wanted: the suite did not finish its report`);
}
if (one('tests') !== null && one('tests') !== tests.length) {
  whole.push(`the summary says # tests ${one('tests')} and the report holds ${tests.length} tests`);
}
if (one('fail') !== null && one('cancelled') !== null && one('fail') + one('cancelled') !== counted.length) {
  whole.push(`the summary says # fail ${one('fail')} and # cancelled ${one('cancelled')}, and the report holds ${counted.length} failed tests`);
}
// The runner leaves with 1 when a test failed and with 0 when none did. Any
// other code, or a code its own report does not call for, is a suite that was
// stopped or broke outside a test.
if (!/^\d+$/u.test(exitCode)) {
  whole.push(`the exit code of the suite is not a number: ${exitCode}`);
} else {
  const wanted = counted.length > 0 ? 1 : 0;
  if (Number(exitCode) !== wanted) whole.push(`the suite left with code ${exitCode}, and its report with ${counted.length} failed tests calls for ${wanted}`);
}
problems.push(...whole);

const matches = (entry, result) => result.name === entry.test && result.file.endsWith(`/${entry.file}`);
for (const result of failed) {
  if (!known.some((entry) => matches(entry, result))) problems.push(`failed and is not a known documentation drift: ${result.name} (${result.file})`);
}
for (const entry of known) {
  const found = failed.filter((result) => matches(entry, result));
  if (found.length === 0) {
    problems.push(`listed as a known documentation drift but did not fail; remove it from tests/known-docs-drift.json: ${entry.test} (${entry.file})`);
    continue;
  }
  if (found.length > 1) problems.push(`${found.length} failed tests carry one listed name, one is forgiven: ${entry.test} (${entry.file})`);
  for (const result of found) {
    if (result.error !== entry.error) {
      problems.push(`a listed test failed for another reason than its entry pins: ${entry.test} (${entry.file}); wanted «${entry.error}», the report says «${String(result.error).split('\n')[0]}»`);
    }
  }
}

// A listed file holds listed tests only: the runner does not report the death
// of a file's process once the file has a failed test of its own, so a test
// standing behind a listed failure could be lost while the report above stays
// whole. The report of the suite cannot say how many tests a file ran (a
// passing result carries no file), and reading the source sees a test only
// under the names it is looked for (acceptance remark 1, 2026-12-08: an alias
// of the runner, a computed member, an imported file are not seen). So each
// listed file is run here, alone and without the runner in between: node
// itself runs the file, the report is the file's own and so is the exit code.
// A process that dies writes no plan line and no summary, and whatever way a
// test was added, it is one more in the count.
// Without UI_DOC_ROOT, so that the run reads no documentation and counts the
// same whatever the pages say; and without the mark of an outer runner, under
// which the file would report to that runner instead.
const aloneEnv = {...process.env};
delete aloneEnv.NODE_TEST_CONTEXT;
delete aloneEnv.UI_DOC_ROOT;
for (const file of [...new Set(known.map((entry) => entry.file))]) {
  const listed = known.filter((entry) => entry.file === file).length;
  const alone = spawnSync(process.execPath, ['--test-reporter=tap', join(listedRoot, file)], {env: aloneEnv, encoding: 'utf8', timeout: 300000});
  const read = (pattern) => [...(alone.stdout ?? '').matchAll(pattern)].map((match) => Number(match[1]));
  const [plan, ran, fail, cancelled] = [/^1\.\.(\d+)$/gmu, /^# tests (\d+)$/gmu, /^# fail (\d+)$/gmu, /^# cancelled (\d+)$/gmu].map(read);
  const left = alone.error ? alone.error.message : alone.signal ? `signal ${alone.signal}` : `code ${alone.status}`;
  if ([plan, ran, fail, cancelled].some((found) => found.length !== 1)) {
    problems.push(`the listed file ${file}, run alone, did not finish its report (${left}; ${plan.length} plan lines, ${ran.length} summary lines "# tests"): its process died or the file is not there`);
    continue;
  }
  if (ran[0] !== listed || plan[0] !== listed) {
    problems.push(`the listed file ${file}, run alone, ran ${ran[0]} tests in ${plan[0]} top-level results and the list holds ${listed} entries for it: a test that is not listed moves to another file`);
  }
  const wanted = fail[0] + cancelled[0] > 0 ? 1 : 0;
  if (alone.status !== wanted) {
    problems.push(`the listed file ${file}, run alone, left with ${left}, and its own report with ${fail[0] + cancelled[0]} failed tests calls for ${wanted}: something failed outside its tests`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`KNOWN_DOCS_DRIFT_FAIL ${problem}`);
  process.exit(1);
}
for (const entry of known) console.log(`KNOWN_DOCS_DRIFT ${entry.file}: ${entry.test} -- ${entry.reason}`);
console.log(`KNOWN_DOCS_DRIFT_PASS tests=${top.length} failed=${failed.length} known=${known.length}`);
