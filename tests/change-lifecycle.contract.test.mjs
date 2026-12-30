import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {resolve, join} from 'node:path';
import {tmpdir} from 'node:os';
import {isSchema} from '../src/core/js/composition/schema-name.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const journal = JSON.parse(read('contracts/changes/journal.json'));
const policy = JSON.parse(read('contracts/lifecycle-policy.json'));
const schema = JSON.parse(read('contracts/schema/change-journal.v1.schema.json'));
const recordSchema = schema.$defs.record;
const january = JSON.parse(read('contracts/changes/january-2027-removal.json'));
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

// The first sweep day on or after deprecated_on + compat_days.
const removeAfter = (deprecatedOn) => {
  const date = new Date(`${deprecatedOn}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + policy.compat_days);
  if (date.getUTCDate() !== policy.sweep_day_of_month) {
    date.setUTCMonth(date.getUTCMonth() + 1, policy.sweep_day_of_month);
  }
  return date.toISOString().slice(0, 10);
};
// The day is the UTC date: it turns at 00:00 UTC, 03:00 in Moscow.
const today = process.env.SF_TODAY || new Date().toISOString().slice(0, 10);

// The last day a compat record may stay: its extension or its sweep day; for
// the records the January exception names, and only for them, its day.
const heldByException = (record) => january.records.includes(record.id);
const lastDay = (record) => (heldByException(record) ? january.until : record.extended_to || record.remove_after);
const overdueOn = (records, day) => records
  .filter((record) => record.stage === 'compat' && day > lastDay(record))
  .map((record) => `${record.id} (due ${lastDay(record)})`);

/* Legacy leaves the Framework on a calendar: a public name kept for
   compatibility is recorded in the journal with the date it was deprecated and
   the sweep day it goes, and the gate holds both stages. A record is never
   deleted: once removed it is a tombstone an older consumer upgrades by. */
test('change journal: every record is well formed and dated by the policy', () => {
  assert.ok(isSchema(journal, 'simai.change-journal', 1), 'either form of the format name');
  assert.equal(journal.policy, 'contracts/lifecycle-policy.json');
  const ids = new Set();
  let previous = '';
  for (const record of journal.records) {
    const where = record.id;
    assert.deepEqual(Object.keys(record).filter((key) => !(key in recordSchema.properties)), [], `${where}: unknown keys`);
    for (const key of recordSchema.required) assert.ok(key in record, `${where}: ${key} is required`);
    assert.match(record.id, new RegExp(recordSchema.properties.id.pattern, 'u'), `${where}: id`);
    assert.ok(!ids.has(record.id), `${where}: id listed twice`);
    ids.add(record.id);
    assert.ok(recordSchema.properties.stage.enum.includes(record.stage), `${where}: stage`);
    assert.ok(recordSchema.properties.kind.enum.includes(record.kind), `${where}: kind`);
    assert.ok(recordSchema.properties.rewrite.enum.includes(record.rewrite), `${where}: rewrite`);
    for (const key of ['recorded_on', 'deprecated_on', 'remove_after', 'extended_to', 'removed_on']) {
      if (key in record) assert.match(record[key], DATE, `${where}: ${key}`);
    }
    assert.ok(record.recorded_on >= previous, `${where}: the journal is chronological by recorded_on`);
    previous = record.recorded_on;
    assert.equal(record.remove_after, removeAfter(record.deprecated_on), `${where}: remove_after follows the policy`);
    assert.ok(record.items.length > 0 && record.items.every((item) => item.from), `${where}: items name what changed`);
    const itemSchema = recordSchema.properties.items.items.properties;
    for (const item of record.items) {
      if ('held_in' in item) assert.ok(itemSchema.held_in.enum.includes(item.held_in), `${where} ${item.from}: held_in`);
      // A reason that speaks of stored data says where the item is held, or
      // sf-upgrade would leave the old name in a product's code.
      assert.equal('held_in' in item, /^stored (?:values|documents): /u.test(item.held ?? ''), `${where} ${item.from}: held_in goes with a reason of stored data`);
    }
    if (record.rewrite === 'manual' || record.rewrite === 'none') assert.ok(record.manual, `${where}: a manual record says what to do`);
    if (record.extended_to) {
      assert.ok(record.extension_reason && record.extension_reason.length > 20, `${where}: an extension names its reason`);
      const limit = new Date(`${record.remove_after}T00:00:00Z`);
      limit.setUTCDate(limit.getUTCDate() + policy.extension.max_days);
      assert.ok(record.extended_to <= limit.toISOString().slice(0, 10), `${where}: an extension is at most ${policy.extension.max_days} days`);
    }
    if (record.stage === 'removed') assert.ok(record.removed_on, `${where}: a removed record says when`);
  }
});

/* sf-upgrade compiles every `match` with the u flag, under which an escaped
   hyphen outside a class is an error: one such record stopped the tool on
   every project from the day it was written. */
test('change journal: every match compiles as sf-upgrade compiles it', () => {
  for (const record of journal.records) {
    for (const item of record.items.filter(({match}) => match)) {
      assert.doesNotThrow(() => new RegExp(item.match, 'gu'), `${record.id} ${item.from}: match`);
    }
  }
});

/* A component that moved to a component package keeps its tag; what a product
   adds is the package declaration, so sf-upgrade reports the tag only where
   no project file declares the package. The four Larena components moved
   twice -- to package pro, then to larena when SIMAI Framework Pro was dropped
   -- and only the last move is owed: the pro record stays as history and is
   never reported. Then the package itself was renamed larena -> pro
   (option-package-larena-to-pro, 2026-11-02): the last move is owed under the
   current name, pro, and while the rename is in compat a project declaring
   larena has declared the package; the rename reports that declaration. */
test('sf-upgrade: a moved component is reported only without its package declaration', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  const findings = () => {
    const result = spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json'], {encoding: 'utf8'});
    assert.equal(result.stderr, '', 'sf-upgrade runs through the whole journal');
    const all = JSON.parse(result.stdout).findings;
    assert.deepEqual(all.filter(({record}) => record === 'component-pro-package-move'), [], 'the earlier move is history, never owed');
    return all;
  };
  const run = () => findings().filter(({record}) => record === 'component-larena-package-move');
  const renamed = () => findings().filter(({record}) => record === 'option-package-larena-to-pro');
  try {
    writeFileSync(join(project, 'page.html'), '<sf-table table-settings-key="orders"></sf-table>\n<div class="sf-admin-menu"></div>\n');
    assert.deepEqual(run().map(({from, to, line}) => `${from}:${line}:${to}`), ['sf-table:1:SF_BOOT_CONFIG.packages.pro'],
      'the tag, not the free CSS class, owed under the current name');
    writeFileSync(join(project, 'package.json'), '{"packages": ["a"], "dependencies": {"larena": "1", "pro": "1"}}\n');
    assert.equal(run().length, 1, 'a key named larena or pro is not a package declaration');
    assert.deepEqual(renamed(), [], 'nor is it a declaration under the old name');
    for (const declaration of [
      "window.SF_BOOT_CONFIG = {packages: {pro: {base: '/assets/ui-pro/smart'}}};",
      "SF_BOOT_CONFIG.packages.pro = {base: '/assets/ui-pro/smart'};",
      "<?php return ['packages' => ['pro' => ['base' => '/assets/ui-pro/smart']]];",
    ]) {
      writeFileSync(join(project, 'boot.js'), `${declaration}\n`);
      assert.deepEqual(run(), [], declaration);
      assert.deepEqual(renamed(), [], declaration);
    }
    for (const declaration of [
      "window.SF_BOOT_CONFIG = {icons: {type: 'outlined'}, packages: {larena: {base: '/assets/larena/smart'}}};",
      "SF_BOOT_CONFIG.packages.larena = {base: '/assets/larena/smart'};",
      "<?php return ['packages' => ['larena' => ['base' => '/assets/larena/smart']]];",
    ]) {
      writeFileSync(join(project, 'boot.js'), `${declaration}\n`);
      assert.deepEqual(run(), [], `the alias declares the package: ${declaration}`);
      assert.deepEqual(renamed().map(({file, line, to}) => `${file}:${line}:${to}`), ['boot.js:1:SF_BOOT_CONFIG.packages.pro'], declaration);
    }
    writeFileSync(join(project, 'boot.js'), "SF.RuleLoader.registerPackage('larena', {rules: {}});\n");
    assert.deepEqual(renamed().map(({from}) => from), ["SF.RuleLoader.registerPackage('larena')"], 'a package of its own under the old name');
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

/* A class is matched by its name whatever component an item names, so two
   items with the same `from` reported every use twice (tightness-low on
   sf-button and sf-icon-button). */
test('sf-upgrade: a class shared by two components is reported once per use', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  try {
    writeFileSync(join(project, 'page.html'), '<button class="sf-button tightness-low"></button>\n');
    const result = spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json'], {encoding: 'utf8'});
    const findings = JSON.parse(result.stdout).findings.filter((row) => row.from === 'tightness-low');
    assert.equal(findings.length, 1);
    assert.equal(findings[0].to, 'spacing-compact');
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

/* status danger -> error is general (2026-10-09) and error -> danger is the
   control's (C13, 2026-11-08): the general rename must not turn a control's
   canonical danger into its former error. */
test('sf-upgrade: a general value rename skips the elements that rename it back', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  try {
    writeFileSync(join(project, 'page.html'), '<sf-button status="danger"></sf-button>\n<sf-button-icon status="danger"></sf-button-icon>\n<sf-alert status="danger"></sf-alert>\n<sf-button status="error"></sf-button>\n');
    const result = spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json'], {encoding: 'utf8'});
    const findings = JSON.parse(result.stdout).findings.filter((row) => row.from === 'danger' || row.from === 'error');
    assert.deepEqual([...new Set(findings.map((row) => `${row.line} ${row.from}->${row.to}`))].sort(), ['3 danger->error', '4 error->danger']);
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

/* sf-theme-change is two events: the Loader's light/dark event on window
   (SF.Loader.setTheme), current API, and the theme generator's first name for
   its change, which leaves on 2026-12-01. Only a listener on something other
   than the window is the generator's, so only that is reported, and nothing
   is rewritten: Docara's window listener (PortableMarkdownRenderer) was turned
   into the generator's name by the event rule before (2026-11-18). */
test('sf-upgrade: the Loader\'s sf-theme-change on window is not the theme generator\'s', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  try {
    const page = join(project, 'page.js');
    const source = "window.addEventListener('sf-theme-change', a);\nglobalThis.addEventListener?.(\"sf-theme-change\", b);\ngenerator.addEventListener('sf-theme-change', c);\n";
    writeFileSync(page, source);
    const run = (...extra) => spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json', ...extra], {encoding: 'utf8'});
    const findings = JSON.parse(run().stdout).findings.filter((row) => row.from === 'sf-theme-change');
    assert.deepEqual([...new Set(findings.map((row) => `${row.line} ${row.mechanical}`))], ['3 false']);
    run('--apply', '--without-pair');
    assert.equal(readFileSync(page, 'utf8'), source, 'nothing rewritten');
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

/* A rename reversed by a later record (sf-button--ghost -> sf-button--link,
   2026-10-09; sf-button--link -> sf-button--ghost, C15, 2026-11-11): the
   earlier item is history, so the current name is never reported or turned
   back into the former one, and an applied run is stable. */
test('sf-upgrade: a rename a later record reverses is history', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  try {
    const page = join(project, 'page.html');
    writeFileSync(page, '<button class="sf-button sf-button--ghost"></button>\n<button class="sf-button sf-button--link"></button>\n<sf-button appearance="ghost"></sf-button>\n');
    const run = (...extra) => spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json', ...extra], {encoding: 'utf8'});
    const findings = JSON.parse(run().stdout).findings.filter((row) => /ghost|link/u.test(`${row.from} ${row.to}`));
    assert.deepEqual(findings.map((row) => `${row.line} ${row.from}->${row.to} ${row.record}`), ['2 sf-button--link->sf-button--ghost class-button-link-to-ghost']);
    run('--apply', '--without-pair');
    assert.equal(readFileSync(page, 'utf8'), '<button class="sf-button sf-button--ghost"></button>\n<button class="sf-button sf-button--ghost"></button>\n<sf-button appearance="ghost"></sf-button>\n');
    run('--apply', '--without-pair');
    assert.match(readFileSync(page, 'utf8'), /^<button class="sf-button sf-button--ghost"><\/button>\n<button class="sf-button sf-button--ghost">/u, 'a second run changes nothing');
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

/* Format names without versions, step 3: sf-upgrade moves a project's
   declarations of a format to two fields -- a JSON file in the standard
   layout, a literal in a script -- and reports what it must not touch: a
   comparison, a JSON file in another layout, a format the Framework holds. */
test('sf-upgrade: a format declaration moves to a name and schema_version', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  const run = (...flags) => JSON.parse(spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json', ...flags], {encoding: 'utf8'}).stdout);
  try {
    writeFileSync(join(project, 'doc.json'), `${JSON.stringify({schema: 'simai.composition.type-manifest.v1', root: {effect: {schema: 'simai.effect.v1', schema_version: 1}}}, null, 2)}\n`);
    writeFileSync(join(project, 'ports.json'), `${JSON.stringify({ports: [{schema: 'simai.composite.host-port.v1'}]}, null, 2)}\n`);
    writeFileSync(join(project, 'odd.json'), '{"schema":   "simai.effect.v1"}\n');
    writeFileSync(join(project, 'page.js'), "const doc = {schema: 'simai.composition.type-manifest.v1'};\nif (doc.schema === 'simai.composition.type-manifest.v1') go();\n");
    writeFileSync(join(project, 'reader.php'), "<?php $d = ['schema' => 'simai.effect.v1'];\n");
    // A file holding a held format is pinned as a whole; a copy of the
    // Framework is not the project's to edit.
    // (A recipe is not held since Recipe 1.1.0 reads both forms; a port
    // conformance kit still is.)
    const fixture = `${JSON.stringify({kit: {schema: 'simai.composite.host-port.conformance.v1'}, expected: {schema: 'simai.composition.type-manifest.v1'}}, null, 2)}\n`;
    writeFileSync(join(project, 'fixture.json'), fixture);
    mkdirSync(join(project, 'public/ui/distr/core'), {recursive: true});
    writeFileSync(join(project, 'public/ui/distr/core/flags.json'), `${JSON.stringify({schema: 'simai.framework.flag-set.v1'}, null, 2)}\n`);
    const before = run().findings.filter((row) => row.record === 'format-names-without-version');
    assert.equal(before.length, 9);
    assert.ok(!before.some((row) => row.file.includes('distr')), 'a distribution copy is not searched');
    assert.equal(before.find((row) => row.from === 'simai.composite.host-port.v1')?.held, 'published port editions are pinned by digest');
    run('--apply', '--without-pair');
    assert.deepEqual(JSON.parse(readFileSync(join(project, 'doc.json'), 'utf8')), {schema: 'simai.composition.type-manifest', schema_version: 1, root: {effect: {schema: 'simai.effect', schema_version: 1}}});
    assert.match(readFileSync(join(project, 'doc.json'), 'utf8'), /^\{\n {2}"schema": "simai\.composition\.type-manifest",\n {2}"schema_version": 1,/u, 'the layout is kept, schema_version right after schema');
    assert.equal(readFileSync(join(project, 'odd.json'), 'utf8'), '{"schema":   "simai.effect.v1"}\n', 'another layout is left');
    assert.equal(readFileSync(join(project, 'page.js'), 'utf8'), "const doc = {schema: 'simai.composition.type-manifest', schema_version: 1};\nif (doc.schema === 'simai.composition.type-manifest.v1') go();\n");
    assert.equal(readFileSync(join(project, 'reader.php'), 'utf8'), "<?php $d = ['schema' => 'simai.effect', 'schema_version' => 1];\n");
    assert.equal(readFileSync(join(project, 'fixture.json'), 'utf8'), fixture, 'a file with a held format is left whole');
    const after = run().findings.filter((row) => row.record === 'format-names-without-version');
    assert.deepEqual(after.map((row) => `${row.file}:${row.mechanical}`).sort(), ['fixture.json:false', 'fixture.json:false', 'odd.json:false', 'page.js:false', 'ports.json:false']);
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

test('change journal: what comes due within the notice period is announced', (context) => {
  const horizon = new Date(`${today}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + (policy.notice_days || 7));
  const soon = journal.records
    .filter((record) => record.stage === 'compat' && lastDay(record) <= horizon.toISOString().slice(0, 10))
    .map((record) => `${record.id} (due ${lastDay(record)})`);
  // Not a failure: the reminder that a sweep, or an extension made before the
  // day, is due.
  if (soon.length) context.diagnostic(`sweep due soon: ${soon.join(', ')}`);
});

test('change journal: nothing stays in compat past its sweep day', () => {
  assert.deepEqual(overdueOn(journal.records, today), [], 'sweep: remove the code, mark the record removed, or extend it once with a reason');
});

/* The owner's one exception (2026-12-08: the old names leave in one January
   removal). The one-extension rule stands for every record; the 54 that had
   used their extension are held by name to the last day of January. The list
   is closed: its size, its names and its day are pinned here, so a 55th
   record, another one in its place or a later day fails. */
test('change journal: the January exception is 54 named records and one day, no more', () => {
  assert.equal(january.until, '2027-01-31', 'the owner set January; a later day is a new decision');
  assert.equal(january.records.length, 54, 'the list is closed');
  assert.equal(createHash('sha256').update([...january.records].sort().join('\n')).digest('hex'),
    '42e4ed3f678edcdc2532501b8693efae8c05beea71e767ec4ab619b93bb7be87', 'the same 54 names');
  const byId = new Map(journal.records.map((record) => [record.id, record]));
  for (const id of january.records) {
    const record = byId.get(id);
    assert.ok(record, `${id}: a record of the journal`);
    assert.equal(record.extended_to, '2026-12-31', `${id}: it had used its one extension`);
  }
  // Both sides of both days, whatever today is.
  const compat = {stage: 'compat', remove_after: '2026-12-01', extended_to: '2026-12-31'};
  const held = {...compat, id: january.records[0]};
  assert.deepEqual(overdueOn([held], '2027-01-31'), []);
  assert.deepEqual(overdueOn([held], '2027-02-01'), [`${held.id} (due 2027-01-31)`]);
  assert.deepEqual(overdueOn([{...compat, id: 'not-in-the-list'}], '2026-12-31'), []);
  assert.deepEqual(overdueOn([{...compat, id: 'not-in-the-list'}], '2027-01-01'), ['not-in-the-list (due 2026-12-31)']);
});

test('change journal: records are appended, never deleted', (context) => {
  let previous;
  try {
    previous = JSON.parse(execFileSync('git', ['show', 'HEAD:contracts/changes/journal.json'], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}));
  } catch {
    context.skip('no committed journal to compare with');
    return;
  }
  const now = new Map(journal.records.map((record) => [record.id, record]));
  for (const record of previous.records) {
    assert.ok(now.has(record.id), `${record.id}: a record is never deleted; a removed name stays as a tombstone`);
    if (record.stage === 'removed') assert.equal(now.get(record.id).stage, 'removed', `${record.id}: a removed record stays removed`);
  }
});

/* Every alias table the code keeps is in the journal, so nothing is kept for
   compatibility without a date to leave by. Component prop aliases are checked
   on the built classes by tests/browser/change-lifecycle.browser.mjs. */
test('change journal: every declared alias table is recorded', () => {
  const recorded = new Set(journal.records.flatMap((record) => record.items.map((item) => `${item.component || ''}|${item.from}`)));
  const known = (component, from) => recorded.has(`${component}|${from}`) || recorded.has(`|${from}`);
  const missing = [];
  const axes = JSON.parse(read('contracts/public-api-axes.json'));
  for (const [from] of Object.entries(axes.status_aliases || {})) if (!known('', from) && ![...recorded].some((key) => key.endsWith(`|${from}`))) missing.push(`status_aliases ${from}`);
  for (const entry of axes.change_event?.aliases || []) {
    for (const from of entry.legacy) if (!known(`sf-${entry.component}`, from)) missing.push(`change_event sf-${entry.component} ${from}`);
  }
  for (const entry of axes.size_ladder?.value_aliases || []) {
    const legacy = Array.isArray(entry.legacy) ? entry.legacy : Object.values(entry.legacy || {}).flat();
    for (const from of legacy) if (!known(`sf-${entry.component}`, from)) missing.push(`value_aliases sf-${entry.component} ${from}`);
  }
  for (const entry of axes.size_ladder?.name_aliases || []) {
    for (const from of entry.legacy) if (!known(`sf-${entry.component}`, from)) missing.push(`name_aliases sf-${entry.component} ${from}`);
  }
  for (const name of readdirSync(resolve(root, 'src/smart'))) {
    const path = `src/smart/${name}/smart.manifest.json`;
    if (!existsSync(resolve(root, path))) continue;
    const manifest = JSON.parse(read(path));
    const tag = manifest.custom_element?.tag || manifest.custom_element;
    for (const [event, spec] of Object.entries(manifest.events || {})) {
      if (spec.alias_of && !known(tag, event)) missing.push(`${tag} event ${event}`);
    }
  }
  const sizes = read('src/component/field-size.js').match(/RETIRED_FIELD_SIZES = Object\.freeze\((\{[^}]*\})\)/u)[1];
  for (const [, from] of sizes.matchAll(/'([^']+)':/gu)) {
    if (![...recorded].some((key) => key.endsWith(`|${from}`))) missing.push(`field size ${from}`);
  }
  const modules = JSON.parse(read('src/core/contracts/utility-module-aliases.v1.json'));
  for (const from of Object.keys(modules.aliases)) if (!known('loader', from)) missing.push(`utility module ${from}`);
  assert.deepEqual(missing, [], 'record the alias in contracts/changes/journal.json');
});

test('change journal: the policy, the schema, the runtime note and the docs agree', () => {
  assert.ok(isSchema(policy, 'simai.lifecycle-policy', 1), 'either form of the format name');
  assert.ok(policy.compat_days > 0 && policy.sweep_day_of_month >= 1 && policy.sweep_day_of_month <= 28);
  const base = read('src/core/js/smart-base.js');
  assert.match(base, /import \{ noteDeprecated \} from '\.\/deprecations\.js';/u);
  assert.match(base, /if \(legacy\) \{\n {6}noteDeprecated\(\{component: this\.localName, kind: 'attribute', from: legacy/u);
  const runtime = read('src/core/js/deprecations.js');
  assert.match(runtime, /dataset\?\.sfDeprecations === 'warn'/u, 'console warnings are opt-in');
  assert.ok(read('docs/developer/change-lifecycle.md').includes('contracts/changes/journal.json'));
  assert.ok(existsSync(resolve(root, 'scripts/sf-upgrade.mjs')));
});

/* Value types named without a version (2026-10-19): sf-upgrade reports each
   older label where a project names one -- an effect type, a port manifest, a
   rendered route -- and rewrites nothing, since both forms are read. Names
   that merely contain a label (context.v1, simai.text.v1) are not reported. */
test('sf-upgrade: an older value-type label is reported, never rewritten', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-'));
  try {
    const page = "answer({effects: [{type: 'record-removed.v1', value}, {type: 'record-removed', value}]});\nconst other = 'context.v1 simai.text.v1';\n";
    const ports = '{"outputs": {"picked": {"value": "record-ids.v1"}}, "inputs": {"query": {"value": "text.v1"}}}\n';
    writeFileSync(join(project, 'page.js'), page);
    writeFileSync(join(project, 'ports.json'), ports);
    const result = spawnSync(process.execPath, [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json', '--apply', '--without-pair'], {encoding: 'utf8'});
    assert.equal(result.stderr, '');
    const rows = JSON.parse(result.stdout).findings.filter(({record}) => record === 'value-types-without-version');
    assert.deepEqual(rows.map(({file, line, from, to, mechanical}) => `${file}:${line} ${from}→${to} ${mechanical}`).sort(),
      ['page.js:1 record-removed.v1→record-removed false', 'ports.json:1 record-ids.v1→record-ids false', 'ports.json:1 text.v1→text false']);
    assert.equal(readFileSync(join(project, 'page.js'), 'utf8'), page, 'nothing is rewritten');
    assert.equal(readFileSync(join(project, 'ports.json'), 'utf8'), ports);
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});
