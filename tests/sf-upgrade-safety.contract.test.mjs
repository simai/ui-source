// sf-upgrade --apply leaves every file whole (2026-12-30). A check of the tool
// found ways it still damaged a project: a bracket eaten beside a dropped
// attribute, a windows-1251 page turned into question marks, a run stopped half
// way by one read-only file, files written through links outside the project, a
// choice in a script turned into a syntax error. Its examples are here as they
// were, with the neighbouring cases.
import assert from 'node:assert/strict';
import test from 'node:test';
import {chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';

const root = resolve(import.meta.dirname, '..');
// SF_UPGRADE names another copy of the tool, to see these tests fail on it.
const tool = process.env.SF_UPGRADE || resolve(root, 'scripts/sf-upgrade.mjs');

const run = (project, ...flags) => spawnSync(process.execPath, [tool, project, ...flags], {encoding: 'utf8', maxBuffer: 1 << 28});
const read = (result) => {
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
};
// A folder with a project in it, and room beside the project.
function inProject(files, check) {
  const room = mkdtempSync(join(tmpdir(), 'sf-upgrade-safety-'));
  const project = join(room, 'project');
  const put = (name, bytes) => { mkdirSync(dirname(join(project, name)), {recursive: true}); writeFileSync(join(project, name), bytes); };
  const get = (name) => readFileSync(join(project, name));
  try {
    mkdirSync(project);
    for (const [name, bytes] of Object.entries(files)) put(name, bytes);
    return check({room, project, put, get});
  } finally {
    rmSync(room, {recursive: true, force: true});
  }
}
// What --apply makes of the files, with its report.
const applied = (files, ...flags) => inProject(files, ({project, get}) => {
  const report = read(run(project, '--json', '--apply', '--without-pair', ...flags));
  return {report, after: Object.fromEntries(Object.keys(files).map((name) => [name, get(name).toString('utf8')]))};
});
const byHand = (report, file) => report.findings.filter((row) => row.file === file && !row.mechanical);

test('R1: an attribute dropped beside its new name takes no neighbour with it', () => {
  const cases = {
    'glued-before.html': ['<sf-button appearance="ghost"type="link" text="x"></sf-button>', '<sf-button appearance="ghost" text="x"></sf-button>'],
    'glued-after.html': ['<sf-button appearance="ghost" type="link"text="x"></sf-button>', '<sf-button appearance="ghost" text="x"></sf-button>'],
    'last.html': ['<sf-button appearance="ghost" type="link"></sf-button>', '<sf-button appearance="ghost"></sf-button>'],
    'first.html': ['<sf-button type="link" appearance="ghost"></sf-button>', '<sf-button appearance="ghost"></sf-button>'],
    'slash.html': ['<sf-button appearance=ghost type="link"/>', '<sf-button appearance=ghost />'],
    'lines.html': ['<sf-button\n  appearance="ghost"\n  type="link"\n  text="x"></sf-button>', '<sf-button\n  appearance="ghost"\n  text="x"></sf-button>'],
    'value.html': ['<sf-button appearance="ghost" text="{{ $a }}" type="link"></sf-button>', '<sf-button appearance="ghost" text="{{ $a }}"></sf-button>'],
    'string.json': ['{"html":"<sf-button appearance=\\"ghost\\" type=\\"link\\"><\\/sf-button>"}', '{"html":"<sf-button appearance=\\"ghost\\"><\\/sf-button>"}'],
  };
  const {after} = applied(Object.fromEntries(Object.entries(cases).map(([name, [before]]) => [name, before])));
  for (const [name, [, expected]] of Object.entries(cases)) assert.equal(after[name], expected, name);
});

test('R1: old and new names in two branches of a template are left to a person', () => {
  const files = {
    'blade.blade.php': '<sf-button @if($a) type="link" @else appearance="ghost" @endif text="x"></sf-button>\n',
    'php.php': '<sf-button <?php if($a): ?>type="link"<?php else: ?>appearance="outline"<?php endif ?> text="x"></sf-button>\n',
    'twig.twig': '<sf-button {% if a %}type="link"{% else %}appearance="ghost"{% endif %}></sf-button>\n',
    'script.js': 'const a = `<sf-button ${b ? "x" : ""} type="link" appearance="ghost"></sf-button>`;\n',
    'joined.js': 'const a = \'<sf-button type="link" \' + (b ? \'appearance="ghost"\' : \'\') + \'></sf-button>\';\n',
  };
  const {report, after} = applied(files);
  for (const name of Object.keys(files)) {
    assert.match(after[name], /type="link"|type="ghost"/u, `${name} keeps its look`);
    assert.ok(byHand(report, name).some((row) => row.from === 'type'), `${name} is listed`);
  }
  for (const name of ['blade.blade.php', 'php.php', 'twig.twig']) assert.equal(after[name].replace('type="ghost"', 'type="link"'), files[name], name);
});

test('R2: a file that is not UTF-8 is named and not touched', () => {
  const latin = (text) => Buffer.from(text, 'latin1');
  const files = {
    // «Привет» and «Далее» in windows-1251.
    'cp1251.php': latin('<?php /* \xcf\xf0\xe8\xe2\xe5\xf2 */ ?>\n<sf-button type="link" text="\xc4\xe0\xeb\xe5\xe5"></sf-button>\n'),
    'latin1.md': latin('caf\xe9 <sf-button type="link" text="x"></sf-button>\n'),
    'utf16.html': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<sf-button type="link" text="Далее"></sf-button>\n', 'utf16le')]),
    'utf16-plain.html': Buffer.from('<sf-button type="link" text="x"></sf-button>\n', 'utf16le'),
    'data.json': latin('{"html": "<sf-button type=\\"link\\">\xc4\xe0</sf-button>"}\n'),
    'quiet.php': latin('<?php /* \xcf\xf0\xe8\xe2\xe5\xf2 */\n'),
    'page.html': '<sf-close></sf-close>\n',
  };
  inProject(files, ({project, get}) => {
    const report = read(run(project, '--json', '--apply', '--without-pair'));
    for (const [name, bytes] of Object.entries(files)) if (name !== 'page.html') assert.ok(get(name).equals(Buffer.from(bytes)), `${name} is as it was`);
    assert.equal(get('page.html').toString(), '<sf-button-close></sf-button-close>\n');
    const named = report.skipped.filter(({reason}) => /UTF-8/u.test(reason)).map(({file}) => file).sort();
    assert.deepEqual(named, ['cp1251.php', 'data.json', 'latin1.md', 'utf16-plain.html', 'utf16.html']);
    assert.deepEqual(report.foreign, ['quiet.php'], 'one without an old name is counted apart');
    const said = run(project).stdout;
    assert.match(said, /^ {2}skipped cp1251\.php: not UTF-8/mu);
    assert.match(said, /^ {2}not UTF-8: 1 more file /mu);
  });
});

test('R2: a rewritten file differs from the former in the replacements alone', () => {
  const texts = {
    'bom.html': '\uFEFF<sf-button type="link" text="Далее"></sf-button>\n',
    'crlf.html': '<p>Да — 😀</p>\r\n<sf-button type="link" text="Далее"></sf-button>\r\n\r\n<sf-close></sf-close>',
    'doc.md': 'Write `<sf-button type="link">` or\n\n```html\n<sf-button type="link" text="x"></sf-button>\n```\n',
    'jsx.jsx': 'const A=()=> <sf-button type={kind === "link" ? "link" : "ghost"} text="x"/>;\nconst B=`<sf-button type="link" text="${a > 1 ? "b" : "c"}"></sf-button>`;\n',
  };
  const {after} = applied(texts);
  const expected = Object.fromEntries(Object.entries(texts).map(([name, text]) => [name, text.replaceAll('type="link"', 'appearance="ghost"').replaceAll('type={', 'appearance={').replaceAll('sf-close', 'sf-button-close')]));
  assert.deepEqual(after, expected);
});

test('R3: a file that cannot be read or written is named, and the run goes on', {skip: process.getuid?.() === 0}, () => {
  const old = '<sf-close></sf-close>\n';
  const now = '<sf-button-close></sf-button-close>\n';
  inProject({'a.html': old, 'b-locked.html': old, 'c-closed.html': old, 'd/held.html': old, 'e.html': old, 'run.php': old}, ({project, get}) => {
    chmodSync(join(project, 'b-locked.html'), 0o444);
    chmodSync(join(project, 'c-closed.html'), 0o000);
    chmodSync(join(project, 'd'), 0o555);
    chmodSync(join(project, 'run.php'), 0o754);
    try {
      const result = run(project, '--apply', '--without-pair');
      assert.equal(result.stderr, '');
      assert.match(result.stdout, /^ {2}left b-locked\.html: write-protected$/mu);
      assert.match(result.stdout, /^ {2}skipped c-closed\.html: not readable \(EACCES\)$/mu);
      assert.match(result.stdout, /^ {2}left d\/held\.html: not written \(EACCES\)$/mu);
      assert.match(result.stdout, /^ {2}manual b-locked\.html:1 /mu, 'its places are a person\'s');
      assert.match(result.stdout, /^In all: 6 rewritten by --apply \(2 files left as they were\)/mu);
      assert.deepEqual(['a.html', 'e.html', 'run.php'].map((name) => get(name).toString()), [now, now, now]);
      assert.deepEqual(['b-locked.html', 'd/held.html'].map((name) => get(name).toString()), [old, old]);
      assert.equal(statSync(join(project, 'run.php')).mode & 0o777, 0o754, 'the mode is kept');
      assert.deepEqual(readdirSync(project).concat(readdirSync(join(project, 'd'))).filter((name) => name.includes('sf-upgrade')), [], 'nothing is left beside the files');
    } finally {
      chmodSync(join(project, 'd'), 0o755);
    }
  });
});

test('R4: nothing is written through a link, outside the project or in vendor', () => {
  const old = '<sf-close></sf-close>\n';
  inProject({'real/page.html': old, 'vendor/x/page.html': old, 'pub/own.html': old}, ({room, project, get}) => {
    mkdirSync(join(room, 'out'));
    writeFileSync(join(room, 'out/page.html'), old);
    writeFileSync(join(room, 'out/other.html'), old);
    mkdirSync(join(room, 'app/vendor/y'), {recursive: true});
    writeFileSync(join(room, 'app/vendor/y/page.html'), old);
    writeFileSync(join(project, 'real/part.inc'), old);
    symlinkSync('../../out', join(project, 'pub/out'));
    symlinkSync('../../out/other.html', join(project, 'pub/f.html'));
    symlinkSync('../vendor/x', join(project, 'pub/lib'));
    symlinkSync('../../app/vendor/y', join(project, 'pub/far'));
    symlinkSync('../real/page.html', join(project, 'pub/same.html'));
    symlinkSync('../real/part.inc', join(project, 'pub/part.html'));
    const report = read(run(project, '--json', '--apply', '--without-pair'));
    for (const path of ['out/page.html', 'out/other.html', 'app/vendor/y/page.html']) assert.equal(readFileSync(join(room, path), 'utf8'), old, path);
    for (const path of ['vendor/x/page.html', 'real/part.inc']) assert.equal(get(path).toString(), old, path);
    for (const path of ['real/page.html', 'pub/own.html']) assert.equal(get(path).toString(), '<sf-button-close></sf-button-close>\n', path);
    assert.deepEqual(Object.fromEntries(report.skipped.map(({file, reason}) => [file, reason])), {
      'pub/far': 'a link into vendor, which is not read',
      'pub/lib': 'a link into vendor, which is not read',
      'pub/same.html': 'a link to a file that is read under its own name',
    });
    assert.deepEqual(report.left.map(({file}) => file).sort(), ['pub/f.html', 'pub/out', 'pub/part.html'], 'the rest is read, listed and left');
    assert.deepEqual([...new Set(report.findings.filter((row) => !row.mechanical).map(({file}) => file))].sort(), ['pub/f.html', 'pub/out/other.html', 'pub/out/page.html', 'pub/part.html']);
  });
});

test('R4: a project given by a link is itself rewritten', () => {
  inProject({'page.html': '<sf-close></sf-close>\n'}, ({room, project, get}) => {
    symlinkSync('project', join(room, 'site'));
    run(join(room, 'site'), '--apply', '--without-pair');
    assert.equal(get('page.html').toString(), '<sf-button-close></sf-button-close>\n');
    assert.ok(project);
  });
});

test('R5: a format label at the end of a choice is a person\'s; a declaration still moves', () => {
  const label = 'simai.composition.capability-fixtures.v1';
  const left = {
    'tern.mjs': `const label = (given, schema) => (given ? schema : '${label}');\nexport default label;\n`,
    'tern.php': `<?php $label = $given ? schema : '${label}';\n`,
    'quoted.php': `<?php $label = [$given ? 'schema' : '${label}', 1];\n`,
    'inside.js': `const a = {label: given ? schema : '${label}'};\n`,
    'nested.js': `const a = {label: given\n  ? schema\n  : '${label}', next: 1};\n`,
    'arrow.js': `const a = [schema => '${label}', 1];\n`,
    'named.php': `<?php read(schema: '${label}', deep: true);\n`,
    'match.php': `<?php $a = match ($x) { 'schema' => '${label}', default => null };\n`,
    'tail.js': `const a = {schema: '${label}' + tail};\n`,
    'case.js': `switch (a) { case b: schema: '${label}'; }\n`,
  };
  const moved = {
    'plain.js': [`const a = {schema: '${label}'};\n`, "const a = {schema: 'simai.composition.capability-fixtures', schema_version: 1};\n"],
    'second.js': [`const a = {id: b ? 1 : 2, /* the format */ 'schema': '${label}', next: [1]};\n`, "const a = {id: b ? 1 : 2, /* the format */ 'schema': 'simai.composition.capability-fixtures', 'schema_version': 1, next: [1]};\n"],
    'doc.md': [`It's a \`name\`:\n\n\`\`\`json\n{\n  "schema": "${label}",\n  "id": 1\n}\n\`\`\`\n`, "It's a `name`:\n\n```json\n{\n  \"schema\": \"simai.composition.capability-fixtures\", \"schema_version\": 1,\n  \"id\": 1\n}\n```\n"],
    'array.php': [`<?php $a = ['id' => f($b), 'schema' => '${label}'];\n`, "<?php $a = ['id' => f($b), 'schema' => 'simai.composition.capability-fixtures', 'schema_version' => 1];\n"],
    'old.php': [`<?php $a = array('schema' => "${label}",\n);\n`, "<?php $a = array('schema' => \"simai.composition.capability-fixtures\", \"schema_version\" => 1,\n);\n"],
  };
  const {report, after} = applied({...left, ...Object.fromEntries(Object.entries(moved).map(([name, [before]]) => [name, before]))});
  for (const [name, text] of Object.entries(left)) {
    assert.equal(after[name], text, name);
    assert.equal(byHand(report, name).length, 1, `${name} is listed`);
  }
  for (const [name, [, expected]] of Object.entries(moved)) assert.equal(after[name], expected, name);
});

test('N1: a tag with a `>` in a template\'s condition is listed for a person', () => {
  const files = {
    'gt.blade.php': '<sf-button @if($a > 1) disabled @endif type="link"></sf-button>\n',
    'class.blade.php': '<sf-button @class(["b" => $c]) type="link"></sf-button>\n',
    'nested.js': 'const x = `<sf-button ${a > 1 ? `b ${c}` : ""} type="link"></sf-button>`;\n',
  };
  const {report, after} = applied(files);
  assert.deepEqual(after, files);
  for (const name of Object.keys(files)) {
    assert.ok(byHand(report, name).some((row) => row.from === 'type' && row.place === 'markup'), name);
  }
});

test('N2: without a sign of a Framework 5 pair --apply refuses, and one key allows it', () => {
  const page = '<p class="tightness-low">Site</p>\n<sf-close></sf-close>\n';
  // A Framework 4 site speaks of simai-framework and simai.framework too.
  const four = {'index.html': page, 'local/panel.php': '<?php Asset::getInstance()->load("simai-framework"); CModule::IncludeModule("simai.framework");\n', 'data.json': '{"id": "simai-framework"}\n', 'notes.md': 'We may take @simai-studio/ui@5.0.0/ and SF_BOOT_CONFIG.\n'};
  inProject(four, ({project, get}) => {
    const refused = run(project, '--apply');
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /no SIMAI Framework 5 pair is seen/u);
    assert.match(refused.stderr, /--without-pair/u);
    assert.equal(get('index.html').toString(), page);
    assert.match(run(project).stdout, /No Framework 5 pair is seen here/u, 'the report says so beforehand');
    run(project, '--apply', '--without-pair');
    assert.notEqual(get('index.html').toString(), page);
  });
  const signs = {
    'lock.json': '{"runtime": "simai-framework", "pair_id": "ui-1", "ui": {"commit": "x"}}',
    'framework-lock.json': '{"schema_id": "simai.framework.release-lock"}',
    'manifest.json': '{"source": {"provider": "simai/ui"}}',
    'package.json': '{"dependencies": {"@simai-studio/ui": "^5.0.0"}}',
    'head.html': '<script>window.SF_BOOT_CONFIG = {};</script>',
    'cdn.php': '<script src="https://cdn.jsdelivr.net/gh/simai/ui@87018fb0417e/distr/core/js/core.js"></script>',
  };
  for (const [name, text] of Object.entries(signs)) {
    inProject({'index.html': page, [name]: text}, ({project, get}) => {
      const result = run(project, '--apply');
      assert.equal(result.stderr, '', name);
      assert.notEqual(get('index.html').toString(), page, name);
    });
  }
});

/* The last guard: a rename that would break a file is not written, whatever
   rule made it. The journal here renames a class to a name with quotes in it. */
test('a file that parsed before --apply parses after it, or is left and named', () => {
  const journal = JSON.stringify({records: [{id: 'break', kind: 'class', stage: 'compat', deprecated_on: '2026-01-01', summary: 'x', rewrite: 'rename-class', items: [{from: 'old-word', to: '"\'new'}]}]});
  const php = spawnSync('php', ['-v']).status === 0;
  const files = {
    'journal.json': journal,
    'a.js': "document.body.classList.add('old-word');\n",
    'b.mjs': "import a from './a.js';\na.classList.add('old-word');\n",
    'c.js': "export default {className: 'old-word'};\n",
    'd.json': '{"class": "old-word"}\n',
    'e.php': "<?php $a = ['class' => 'old-word'];\n",
    'broken.js': "document.body.classList.add('old-word'); }\n",
    'page.html': '<p class="old-word"></p>\n',
  };
  inProject(files, ({project, get}) => {
    const report = read(run(project, '--json', '--apply', '--without-pair', '--journal', join(project, 'journal.json')));
    const guarded = ['a.js', 'b.mjs', 'c.js', 'd.json', ...(php ? ['e.php'] : [])];
    assert.deepEqual(report.left, guarded.map((file) => ({file, reason: 'it would no longer parse'})));
    for (const file of guarded) assert.equal(get(file).toString(), files[file], file);
    assert.notEqual(get('page.html').toString(), files['page.html'], 'no parser speaks for HTML');
    assert.equal(report.summary.unchecked, php ? 2 : 3, 'the page and the script that was broken before');
  });
});

/* What the journal holds everywhere is named with its reason, apart from the
   list for a person, and an upgrade is finished with it in place. */
const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`;
const stored = pretty({schema: 'simai.composition.document.v1', html: '<sf-button appearance="link"></sf-button>', effect: {schema: 'simai.effect.v1'}});
const markup = '<sf-button appearance="link"></sf-button>\n<sf-badge status="danger"></sf-badge>\n<sf-icon icon="add" size="2"></sf-icon>\n';
test('a name held everywhere stays on purpose: not rewritten, not asked of anybody', () => {
  const files = {
    'port.json': pretty({schema: 'simai.composite.host-port.v1', effect: {schema: 'simai.effect.v1'}}),
    'port.js': "const port = {schema: 'simai.composite.host-port.v1'};\n",
  };
  inProject(files, ({project, get, put}) => {
    const report = read(run(project, '--json', '--apply', '--without-pair'));
    for (const name of Object.keys(files)) assert.equal(get(name).toString(), files[name], name);
    assert.deepEqual(report.findings.map((row) => [row.file, row.from, row.stays, row.mechanical]).sort(), [
      ['port.js', 'simai.composite.host-port.v1', true, false],
      ['port.json', 'simai.composite.host-port.v1', true, false], ['port.json', 'simai.effect.v1', true, false],
    ]);
    assert.deepEqual(report.manual, []);
    assert.deepEqual([report.summary.stays, report.summary.markup, report.summary.words], [3, 0, 0]);
    const result = run(project);
    assert.equal(result.status, 0, 'nothing is left to do');
    assert.match(result.stdout, /^0 legacy uses .* 0 for a person/u);
    assert.match(result.stdout, /^Stays on purpose, nothing to change \(3\):$/mu);
    assert.match(result.stdout, /^ {2}stays {2}simai\.composite\.host-port\.v1 {2}\[format-names-without-version\]: published port editions .*\n {9}port\.js:1, port\.json:2$/mu);
    assert.doesNotMatch(result.stdout, /^ {2}manual/mu);
    // A name held only until it goes, with nothing in its place, is a person's.
    put('page.html', '<p style="box-shadow: var(--sf-shadow--rim)"></p>\n');
    assert.deepEqual(read(run(project, '--json')).findings.filter(({file}) => file === 'page.html').map((row) => [row.from, row.mechanical, Boolean(row.stays)]), [['--sf-shadow--rim', false, false]]);
  });
});

/* A name held in stored data alone (held_in) leaves the code of a product in
   January like any other: the tool reminds of it there. */
test('a name held in stored data leaves the code: rewritten where it is sure, else listed', () => {
  const files = {
    'page.html': markup,
    'view.blade.php': markup,
    'card.js': `const a = \`${markup}\`;\n`,
    'static/default/card.html': markup,
    'doc.js': "const doc = {schema: 'simai.composition.document.v1'};\nif (doc.schema === 'simai.composition.document.v1') go();\n",
    'view.js': "save({'level': 'package'});\n",
  };
  const {report, after} = applied(files);
  const now = markup.replace('"link"', '"ghost"').replace('"danger"', '"error"');
  for (const name of ['page.html', 'view.blade.php', 'static/default/card.html']) assert.equal(after[name], now, name);
  assert.equal(after['card.js'], files['card.js'].replace(markup, now));
  assert.equal(after['doc.js'], "const doc = {schema: 'simai.composition.document', schema_version: 1};\nif (doc.schema === 'simai.composition.document.v1') go();\n");
  assert.deepEqual(report.findings.filter((row) => row.stays || row.held || row.held_in), [], 'nothing of the code stays on purpose');
  assert.deepEqual(byHand(report, 'page.html').map((row) => row.from), ['2'], 'an icon\'s size is a person\'s');
  assert.deepEqual(byHand(report, 'doc.js').map((row) => row.line), [2]);
  assert.deepEqual(byHand(report, 'view.js').map((row) => row.from), ['package']);
});

test('a name held in stored data stays in the data, and a doubtful file is a person\'s', () => {
  const data = {
    'pages/home.json': stored,
    'pages/new.json': pretty({schema: 'simai.composition.document', schema_version: 1, html: markup}),
    'tests/Fixtures/page.html': markup,
    'src/__snapshots__/page.html': markup,
    'card.snapshot.html': markup,
    'export/pages.json': pretty({html: markup}),
    'tests/page.json': pretty({html: markup}),
  };
  const unsure = {
    'settings.json': pretty({html: markup}),
    'tests/render.test.mjs': `render(\`${markup}\`);\nrender({schema: 'simai.composition.document.v1'});\n`,
    'src/RenderTest.php': `<?php $doc = ['schema' => 'simai.composition.document.v1'];\n`,
    'component.json': pretty({accepts: 'simai.composition.document.v1'}),
  };
  const {report, after} = applied({...data, ...unsure});
  for (const [name, text] of Object.entries({...data, ...unsure})) assert.equal(after[name], text, name);
  const rows = (name) => report.findings.filter(({file}) => file === name);
  for (const name of Object.keys(data)) {
    assert.ok(rows(name).length > 0, name);
    assert.ok(rows(name).every((row) => row.stays && row.held.length > 20), `${name}: on purpose, with the reason`);
  }
  for (const name of Object.keys(unsure)) {
    assert.ok(rows(name).length > 0, name);
    assert.ok(rows(name).every((row) => !row.stays && !row.mechanical && row.held_in === 'stored-data'), `${name}: a person's, with the note`);
  }
});

test('an old name nothing holds is rewritten in stored data too', () => {
  const {after} = applied({'pages/home.json': pretty({schema: 'simai.composition.document.v1', html: '<sf-close></sf-close>'})});
  assert.match(after['pages/home.json'], /<sf-button-close><\/sf-button-close>/u);
});
