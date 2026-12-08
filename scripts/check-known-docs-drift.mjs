#!/usr/bin/env node
// Reads the TAP report of the unit suite and compares its failures with
// tests/known-docs-drift.json. The gate is green only when
//   - the report is whole and agrees with itself and with the suite's exit
//     code: a suite that died midway left no plan line or summary, or a code
//     other than the one its own failures call for;
//   - the failed tests are exactly the listed ones, each once, each with the
//     error text its entry pins.
// An unlisted failure is a real one, and a listed test that passes must leave
// the list, so the list can only shrink.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const [tapPath, exitCode] = process.argv.slice(2);
if (!tapPath || exitCode === undefined) {
  console.error('usage: check-known-docs-drift.mjs <unit.tap> <exit code of the suite>');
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

if (problems.length > 0) {
  for (const problem of problems) console.error(`KNOWN_DOCS_DRIFT_FAIL ${problem}`);
  process.exit(1);
}
for (const entry of known) console.log(`KNOWN_DOCS_DRIFT ${entry.file}: ${entry.test} -- ${entry.reason}`);
console.log(`KNOWN_DOCS_DRIFT_PASS tests=${top.length} failed=${failed.length} known=${known.length}`);
