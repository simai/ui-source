import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const {entries} = JSON.parse(read('tests/known-docs-drift.json'));

// The number may only go down. Raising it is a decision made here, in review,
// and never a side effect of a red run.
// 2 since the acceptance return R2 (2026-12-08): the one badge entry became
// two tests, the former-names guide and the class reference, so that the
// second page is read while the first still fails. One drift, no new one.
const KNOWN_DOCS_DRIFT_LIMIT = 2;

test('the known documentation drift list is counted, reasoned and points at real tests', () => {
  assert.equal(entries.length, KNOWN_DOCS_DRIFT_LIMIT, 'an entry left: lower the limit; an entry came: it needs a decision, not a longer list');
  assert.equal(new Set(entries.map((entry) => `${entry.file}\n${entry.test}`)).size, entries.length, 'no entry twice');
  for (const entry of entries) {
    assert.match(entry.file, /^tests\/[a-z0-9-]+\.contract\.test\.mjs$/u);
    assert.ok(existsSync(new URL(`../${entry.file}`, import.meta.url)), entry.file);
    // Once: two tests of one name in one file would both answer to the entry.
    assert.equal(read(entry.file).split(entry.test).length - 1, 1, `${entry.file} holds the name «${entry.test}» once`);
    assert.ok(read(entry.file).includes(`test('${entry.test}', {`), `${entry.file} holds the test «${entry.test}»`);
    // The pinned error is the message of an assertion of that file (a message
    // built per class is found by its fixed part).
    assert.equal(typeof entry.error, 'string');
    assert.ok(entry.error.length > 0 && read(entry.file).includes(entry.error.replace(/sf-badge--\w+$/u, 'sf-badge--')), `${entry.file} holds the assertion message «${entry.error}»`);
    assert.match(read(entry.file), /UI_DOC_ROOT/u, `${entry.file} reads ui-doc: only a documentation contract is listed`);
    assert.match(entry.reason, /ui-doc .*\d{4}-\d{2}-\d{2}/u, 'the reason names the ui-doc change and its date');
  }
});

test('the gate compares the failures with the list and nothing else lets a failure through', () => {
  const gate = read('scripts/run-content-spacing-ci-gate.sh');
  assert.match(gate, /node scripts\/check-known-docs-drift\.mjs "\$unit_report" "\$unit_status"/u);
  assert.doesNotMatch(read('.github/workflows/validation.yml'), /continue-on-error/u);
  assert.doesNotMatch(gate, /\|\| true/u);
});

// ---- the checker itself, over written reports ----
// A report as the runner's TAP reporter writes it: one result per test with
// its diagnostic block, the plan line, the summary.
const checker = fileURLToPath(new URL('../scripts/check-known-docs-drift.mjs', import.meta.url));
const listedFailure = (entry, error = entry.error) => ({name: entry.test, file: `/checkout/${entry.file}`, error});
const honest = () => [{name: 'first passes'}, ...entries.map((entry) => listedFailure(entry)), {name: 'last passes'}];
const report = (results, {plan = results.length, fail = results.filter((one) => one.error).length, cut = false} = {}) => {
  const lines = ['TAP version 13'];
  results.forEach((one, index) => {
    lines.push(`# Subtest: ${one.name}`, `${one.error ? 'not ok' : 'ok'} ${index + 1} - ${one.name}`, '  ---', '  duration_ms: 1', "  type: 'test'");
    if (one.error) lines.push(`  location: '${one.file}:10:1'`, "  failureType: 'testCodeFailure'", `  error: '${one.error.replaceAll("'", "''")}'`, "  code: 'ERR_ASSERTION'");
    lines.push('  ...');
  });
  if (!cut) lines.push(`1..${plan}`, `# tests ${results.length}`, '# suites 0', `# pass ${results.length - fail}`, `# fail ${fail}`, '# cancelled 0', '# skipped 0', '# todo 0', '# duration_ms 1');
  return `${lines.join('\n')}\n`;
};
const check = (text, exitCode) => {
  const directory = mkdtempSync(join(tmpdir(), 'known-docs-drift-'));
  try {
    const path = join(directory, 'unit.tap');
    writeFileSync(path, text);
    const result = spawnSync(process.execPath, [checker, path, String(exitCode)], {encoding: 'utf8'});
    return {code: result.status, output: `${result.stdout}${result.stderr}`};
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
};
const honestExit = entries.length > 0 ? 1 : 0;
const red = (text, exitCode, message) => {
  const {code, output} = check(text, exitCode);
  assert.equal(code, 1, `${message}: ${output}`);
  assert.match(output, /KNOWN_DOCS_DRIFT_FAIL/u, message);
  assert.doesNotMatch(output, /KNOWN_DOCS_DRIFT_PASS/u, message);
  return output;
};

test('a whole report with exactly the listed failures passes the checker', () => {
  const {code, output} = check(report(honest()), honestExit);
  assert.equal(code, 0, output);
  assert.match(output, new RegExp(`KNOWN_DOCS_DRIFT_PASS tests=${entries.length + 2} failed=${entries.length} known=${entries.length}`, 'u'));
});

// Acceptance return R1 (2026-12-08): the listed test is an early result of the
// suite; a suite that died after it left a report that read as green.
test('a report cut after the listed failures is red whatever the exit code', () => {
  const results = honest().slice(0, -1);
  for (const exitCode of [137, 1, 0]) {
    assert.match(red(report(results, {cut: true}), exitCode, `cut report, exit ${exitCode}`), /did not finish its report/u);
  }
  // Cut inside the last diagnostic block.
  const text = report(results, {cut: true});
  red(text.slice(0, text.lastIndexOf('  ...')), 137, 'cut inside a result');
});

test('a report that disagrees with itself or with the exit code is red', () => {
  assert.match(red(report(honest(), {plan: entries.length + 3}), honestExit, 'plan line counts one more'), /plan line says/u);
  assert.match(red(report(honest(), {fail: entries.length + 1}), 1, 'summary counts one more failure'), /# fail/u);
  assert.match(red(report(honest()), 137, 'whole report, suite killed'), /left with code 137/u);
  assert.match(red(report(honest()), honestExit === 0 ? 1 : 0, 'whole report, the other exit code'), /left with code/u);
  assert.match(red(report(honest()), 'x', 'exit code is not a number'), /not a number/u);
  red(`${report(honest())}${report(honest())}`, honestExit, 'two reports in one file');
});

test('an unlisted failure is red, and a listed test that passes is red', () => {
  const extra = [...honest(), {name: 'a new failure', file: '/checkout/tests/other.contract.test.mjs', error: 'new'}];
  assert.match(red(report(extra), 1, 'unlisted failure'), /is not a known documentation drift: a new failure/u);
  if (entries.length === 0) return;
  const passing = honest().map((one) => (one.name === entries[0].test ? {name: one.name} : one));
  assert.match(red(report(passing), entries.length > 1 ? 1 : 0, 'listed test passes'), /did not fail/u);
});

// Acceptance return R2: a listed test is forgiven one failure, the pinned one.
test('a listed test that fails with another error text is red', {skip: entries.length === 0}, () => {
  for (const error of ["ENOENT: no such file or directory, open 'names.md'", 'an unrelated new defect', `${entries[0].error} `]) {
    const results = honest().map((one) => (one.name === entries[0].test ? listedFailure(entries[0], error) : one));
    assert.match(red(report(results), 1, error), /failed for another reason than its entry pins/u);
  }
});

// Acceptance return R3: one entry forgives one failure.
test('two failures of one listed name in the listed file are red', {skip: entries.length === 0}, () => {
  assert.match(red(report([...honest(), listedFailure(entries[0])]), 1, 'same name twice'), /carry one listed name/u);
});
