import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import process from 'node:process';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const {entries} = JSON.parse(read('tests/known-docs-drift.json'));

// The number may only go down. Raising it is a decision made here, in review,
// and never a side effect of a red run.
// 2 since the acceptance return R2 (2026-12-08): the one badge entry became
// two tests, the former-names guide and the class reference, so that the
// second page is read while the first still fails. One drift, no new one.
// 0 since 2026-12-31: ui-doc main (a0d704865) names sf-badge--error in the
// former-names guide and in the badge's class reference; both tests pass.
const KNOWN_DOCS_DRIFT_LIMIT = 0;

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
// The checker also runs each listed file alone (further down). A written
// report is about the report: the files run beside it are stand-ins that hold
// the listed names and nothing else, written once, so that a report is red by
// the one thing it breaks whatever the listed files of this checkout do.
let standIns = null;
const standInRoot = () => {
  if (standIns === null) {
    standIns = mkdtempSync(join(tmpdir(), 'known-docs-drift-listed-'));
    for (const file of listedFiles) {
      mkdirSync(dirname(join(standIns, file)), {recursive: true});
      writeFileSync(join(standIns, file), standIn(file));
    }
  }
  return standIns;
};
after(() => {
  if (standIns !== null) rmSync(standIns, {recursive: true, force: true});
});
const check = (text, exitCode) => {
  const directory = mkdtempSync(join(tmpdir(), 'known-docs-drift-'));
  try {
    const path = join(directory, 'unit.tap');
    writeFileSync(path, text);
    const result = spawnSync(process.execPath, [checker, path, String(exitCode), standInRoot()], {encoding: 'utf8'});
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

// ---- acceptance follow-up N2 (2026-12-08): one written report per check ----
// The reports above break several things at once (a cut report lacks the plan
// line and the summary together), so a check could be taken out of the checker
// while another one kept the test red. Each report here breaks one thing,
// names the message of the one check it aims at and is red by that line and
// no other.
const changed = (text, change) => `${change(text.trimEnd().split('\n')).join('\n')}\n`;
const without = (pattern) => (all) => all.filter((line) => !pattern.test(line));
const doubled = (pattern) => (all) => all.flatMap((line) => (pattern.test(line) ? [line, line] : [line]));
const put = (pattern, to) => (all) => all.map((line) => (pattern.test(line) ? to : line));
const summaryLine = (name) => new RegExp(`^# ${name} \\d+$`, 'u');
const failLines = (output) => output.split('\n').filter((line) => line.startsWith('KNOWN_DOCS_DRIFT_FAIL'));
const PLAN = /^1\.\.\d+$/u;
const count = honest().length;
const otherExit = honestExit === 0 ? 1 : 0;
const alone = [
  ['no plan line', changed(report(honest()), without(PLAN)), honestExit, /holds 0 plan lines/u],
  ['two plan lines over one set of results', changed(report(honest()), doubled(PLAN)), honestExit, /holds 2 plan lines/u],
  ['a plan line that counts one result more', report(honest(), {plan: count + 1}), honestExit, new RegExp(`plan line says 1\\.\\.${count + 1} and the report holds ${count} results`, 'u')],
  ...['tests', 'fail', 'cancelled'].flatMap((name) => [
    [`no summary line # ${name}`, changed(report(honest()), without(summaryLine(name))), honestExit, new RegExp(`holds 0 summary lines "# ${name}"`, 'u')],
    [`the summary line # ${name} twice`, changed(report(honest()), doubled(summaryLine(name))), honestExit, new RegExp(`holds 2 summary lines "# ${name}"`, 'u')],
  ]),
  ['# tests one more than the tests read', changed(report(honest()), put(summaryLine('tests'), `# tests ${count + 1}`)), honestExit, new RegExp(`summary says # tests ${count + 1} and the report holds ${count} tests`, 'u')],
  ['# fail one more than the failures read', changed(report(honest()), put(summaryLine('fail'), `# fail ${entries.length + 1}`)), honestExit, new RegExp(`summary says # fail ${entries.length + 1} and # cancelled 0, and the report holds ${entries.length} failed tests`, 'u')],
  ['# cancelled 1 beside the failures read', changed(report(honest()), put(summaryLine('cancelled'), '# cancelled 1')), honestExit, new RegExp(`and # cancelled 1, and the report holds ${entries.length} failed tests`, 'u')],
  ['an exit code that is not a number', report(honest()), 'x', /exit code of the suite is not a number: x/u],
  ['the suite killed (137) after a whole report', report(honest()), 137, new RegExp(`left with code 137, and its report with ${entries.length} failed tests calls for ${honestExit}`, 'u')],
  ['the other of the two exit codes', report(honest()), otherExit, new RegExp(`left with code ${otherExit}, and its report with ${entries.length} failed tests calls for ${honestExit}`, 'u')],
];
if (entries.length > 0) {
  const withError = (error) => honest().map((one) => (one.name === entries[0].test ? listedFailure(entries[0], error) : one));
  alone.push(
    ['a second failure of a listed name with the pinned text', report([...honest(), listedFailure(entries[0])]), 1, /2 failed tests carry one listed name/u],
    ['a listed test with another error text', report(withError('an unrelated new defect')), 1, /failed for another reason than its entry pins/u],
    ['a listed test whose error text only begins with the pinned one', report(withError(`${entries[0].error} and one more defect`)), 1, /failed for another reason than its entry pins/u],
  );
}
for (const [name, text, exitCode, message] of alone) {
  test(`alone: ${name} is red by its own check`, () => {
    const output = red(text, exitCode, name);
    assert.match(output, message, name);
    assert.equal(failLines(output).length, 1, `${name}: one check answers and nothing stands behind it: ${output}`);
  });
}

// A report that ends inside a result cannot stand alone: the open block takes
// every line after it, the plan line and the summary too. Its own message is
// asserted instead.
test('a report that ends inside its last result says so, whatever follows', () => {
  const text = report(honest());
  const last = text.lastIndexOf('  ...\n');
  const output = red(`${text.slice(0, last)}${text.slice(last + 6)}`, honestExit, 'the last block never closes, the plan line and the summary follow');
  assert.match(output, /the TAP report ends inside a test result/u);
});

// An empty report is red by other checks too (no plan line, no summary); its
// own message is the one that says what happened.
test('an empty report says that it holds no result', () => {
  for (const text of ['', 'TAP version 13\n']) {
    assert.match(red(text, 1, 'empty report'), /the TAP report holds no test result/u);
  }
});

// ---- acceptance follow-up N1 (2026-12-08): a listed file holds nothing else ----
// The runner writes a failed result named after a file whose process died
// only when that file had no failed test of its own. A file with a listed
// failure always has one, so its process could die after the listed tests and
// take every later test of the file with it: whole report, exit 1, pinned
// texts, green gate. A listed file therefore holds listed tests only; then a
// death can take nothing but a listed result, and that is red already.
const strays = (source, listed) => {
  const code = source.split('\n').filter((line) => !/^\s*\/\//u.test(line)).join('\n');
  const calls = code.match(/\b(?:test|it|describe|suite)\s*(?:\.\s*[a-z]+\s*)?\(/gu)?.length ?? 0;
  const names = [...code.matchAll(/^test\('((?:[^'\\]|\\.)*)', \{$/gmu)].map((match) => match[1]);
  const problems = [];
  if (calls !== names.length) problems.push(`${calls} calls of test/it/describe/suite, ${names.length} of them a top-level test('<name>', {`);
  for (const name of names) if (!listed.includes(name)) problems.push(`declared and not listed: ${name}`);
  for (const name of listed) if (!names.includes(name)) problems.push(`listed and not declared: ${name}`);
  return problems;
};
const listedFiles = [...new Set(entries.map((entry) => entry.file))];
const listedIn = (file) => entries.filter((entry) => entry.file === file).map((entry) => entry.test);

test('every test of a listed file is listed', () => {
  for (const file of listedFiles) {
    assert.deepEqual(strays(read(file), listedIn(file)), [], `${file}: a test that is not listed moves to another file; behind a listed failure its loss would go unseen`);
  }
});

// What the reader above sees and what it does not (acceptance remark 1,
// 2026-12-08). It reads the source of one file and finds a test by the name
// it is called under: test, it, describe, suite, with or without a member.
// A test declared any other way is not seen here: under another name for the
// runner (`const add = test`, `import {test as check}`), through a computed
// member (`test['skip']`), in a file the listed file imports. Those are held
// by the count of the real run, further down.
test('a test added to a listed file under one of the runner\'s own names is seen by the reader of its source', {skip: entries.length === 0}, () => {
  const [file] = listedFiles;
  const source = read(file);
  assert.deepEqual(strays(source, listedIn(file)), []);
  for (const added of [
    "test('a later test', () => {});",
    "test('a later test', async () => {\n  assert.equal(1, 2);\n});",
    "test('a later test', {\n  skip: false,\n}, () => {});",
    "test.skip('a later test', {\n}, () => {});",
    "test.only('a later test', () => {});",
    "test ('a later test', () => {});",
    "it('a later test', () => {});",
    "describe('a later suite', () => {});",
    "suite('a later suite', () => {});",
    `test('${entries[0].test} ', {\n}, () => {});`,
  ]) {
    assert.notDeepEqual(strays(`${source}\n${added}\n`, listedIn(file)), [], added);
  }
  // A subtest inside a listed test, and a listed test under another name.
  const body = '}, async () => {';
  assert.ok(source.includes(body));
  assert.notDeepEqual(strays(source.replace(body, "}, async (t) => {\n  await t.test('inner', () => {});"), listedIn(file)), [], 'a subtest');
  assert.notDeepEqual(strays(source.replace(`test('${entries[0].test}', {`, "test('renamed', {"), listedIn(file)), [], 'a renamed test');
});

// Real runs of the runner over a stand-in for every listed file (the listed
// names, each failing with its pinned text) and one green file, in a
// directory of their own.
const fails = (entry) => `assert.fail(${JSON.stringify(entry.error)});`;
const standIn = (file, bodyOf = fails) => `import assert from 'node:assert/strict';\nimport test from 'node:test';\n${entries.filter((entry) => entry.file === file).map((entry) => `test(${JSON.stringify(entry.test)}, async () => { ${bodyOf(entry)} });`).join('\n')}\n`;
const realRun = (changedFiles = {}) => {
  const files = {...Object.fromEntries(listedFiles.map((file) => [file, standIn(file)])), 'tests/green.test.mjs': "import test from 'node:test';\ntest('passes', () => {});\n", ...changedFiles};
  const directory = mkdtempSync(join(tmpdir(), 'known-docs-drift-run-'));
  try {
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, name)), {recursive: true});
      writeFileSync(join(directory, name), body);
    }
    const tap = join(directory, 'unit.tap');
    // A runner started from inside a test file runs nothing while it carries
    // the mark of the outer runner.
    const env = {...process.env};
    delete env.NODE_TEST_CONTEXT;
    const suite = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-reporter-destination=${tap}`, ...Object.keys(files).filter((name) => name.endsWith('.test.mjs'))], {cwd: directory, env, encoding: 'utf8'});
    // The checker runs each listed file alone: here the stand-ins, not the
    // files of this checkout.
    const result = spawnSync(process.execPath, [checker, tap, String(suite.status), directory], {encoding: 'utf8'});
    return {suite: suite.status, code: result.status, output: `${result.stdout}${result.stderr}`};
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
};

test('real run: stand-ins of the listed files with their pinned failures pass the checker', {skip: entries.length === 0}, () => {
  const {suite, code, output} = realRun();
  assert.equal(suite, 1, output);
  assert.equal(code, 0, output);
  assert.match(output, new RegExp(`KNOWN_DOCS_DRIFT_PASS tests=${entries.length + 1} failed=${entries.length} known=${entries.length}`, 'u'));
});

// The process of a file that holds listed tests only dies: whatever it takes
// is a listed result, and the gate is red.
for (const [how, death] of [['leaves with process.exit(3)', 'process.exit(3);'], ['is killed (SIGKILL)', "process.kill(process.pid, 'SIGKILL'); await new Promise(() => {});"]]) {
  test(`real run: the process of a listed file ${how} in its last listed test, and the gate is red`, {skip: entries.length === 0}, () => {
    const last = entries.at(-1);
    const {code, output} = realRun({[last.file]: standIn(last.file, (entry) => (entry === last ? death : fails(entry)))});
    assert.equal(code, 1, output);
    assert.match(output, /KNOWN_DOCS_DRIFT_FAIL (?:listed as a known documentation drift but did not fail|failed and is not a known documentation drift)/u);
    assert.doesNotMatch(output, /KNOWN_DOCS_DRIFT_PASS/u);
  });
}

// ---- acceptance remark 1 (2026-12-08): the count of the listed file run alone ----
// The checker runs each listed file alone and compares the number of tests it
// ran with the number of its entries. Each form below adds one passing test
// that the reader of the source does not see; the report of the suite stays
// whole and holds exactly the listed failures, so the count is the one check
// that answers.
const COUNTED = /KNOWN_DOCS_DRIFT_FAIL the listed file \S+, run alone, ran \d+ tests in \d+ top-level results and the list holds \d+ entries for it/u;
const lastListed = listedFiles.at(-1);
const added = (file, {before = '', after = '', inside = ''}) => {
  const body = standIn(file).replace("import test from 'node:test';\n", `import test from 'node:test';\n${before}`).replace('async () => {', inside ? `async (t) => { ${inside}` : 'async () => {');
  return `${body}${after}`;
};
const helper = "import test from 'node:test';\ntest('a later test in a helper', () => {});\n";
for (const [form, change, extra = {}] of [
  ['under another name for the runner (const add = test)', {after: "const add = test;\nadd('a later test', () => {});\n"}],
  ['under an imported name (import {test as check})', {before: "import {test as check} from 'node:test';\n", after: "check('a later test', () => {});\n"}],
  ["through a computed member (test['skip'])", {after: "test['skip']('a later test', () => {});\n"}],
  ['through a call that is not by name ((0, test)(...))', {after: "(0, test)('a later test', () => {});\n"}],
  ['in a helper file the listed file imports', {before: "import './later-helper.mjs';\n"}, {'tests/later-helper.mjs': helper}],
  ['in a helper file imported at the end (await import)', {after: "await import('./later-helper.mjs');\n"}, {'tests/later-helper.mjs': helper}],
  ['in another test file the listed file imports', {before: "import './green.test.mjs';\n"}],
  ['as a subtest of a listed test', {inside: "await t.test('inner', () => {});"}],
  ['as an empty suite (describe)', {before: "import {describe} from 'node:test';\n", after: "describe('a later suite', () => {});\n"}],
]) {
  test(`real run: a test added to a listed file ${form} is one more in the count, and the gate is red`, {skip: entries.length === 0}, () => {
    const body = added(lastListed, change);
    assert.notEqual(body, standIn(lastListed), form);
    const {code, output} = realRun({[lastListed]: body, ...extra});
    assert.equal(code, 1, output);
    assert.match(output, COUNTED, form);
    assert.doesNotMatch(output, /KNOWN_DOCS_DRIFT_PASS/u);
  });
}

// The shape the count is for: a test the reader does not see waits until the
// listed results are written, then takes the process with it. The runner says
// nothing (the file has failed tests of its own) and the report of the suite
// is whole; run alone, the file writes no summary.
test('real run: an unseen test that takes the process of a listed file with it leaves the file without a report of its own, and the gate is red', {skip: entries.length === 0}, () => {
  const {suite, code, output} = realRun({[lastListed]: added(lastListed, {after: "const add = test;\nadd('leaves', async () => { await new Promise((resolve) => setTimeout(resolve, 2000)); process.exit(3); });\n"})});
  assert.equal(suite, 1, output);
  assert.equal(code, 1, output);
  assert.match(output, /KNOWN_DOCS_DRIFT_FAIL the listed file \S+, run alone, did not finish its report \(code 3; 0 plan lines/u);
  assert.equal(failLines(output).length, 1, `the report of the suite is whole, only the file run alone answers: ${output}`);
});

test('real run: a listed file that is not where the checker looks for it is red', {skip: entries.length === 0}, () => {
  const directory = mkdtempSync(join(tmpdir(), 'known-docs-drift-empty-'));
  try {
    const path = join(directory, 'unit.tap');
    writeFileSync(path, report(honest()));
    const result = spawnSync(process.execPath, [checker, path, String(honestExit), directory], {encoding: 'utf8'});
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /run alone, did not finish its report/u);
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
});

// The exit code of the file run alone is its own, with no runner in between:
// a code its report does not call for is a failure outside the tests.
test('real run: a listed file whose exit code disagrees with its own report is red', {skip: entries.length === 0}, () => {
  const {code, output} = realRun({[lastListed]: added(lastListed, {after: "process.on('exit', () => { process.exitCode = 0; });\n"})});
  assert.equal(code, 1, output);
  assert.match(output, /run alone, left with code 0, and its own report with \d+ failed tests calls for 1/u);
});
