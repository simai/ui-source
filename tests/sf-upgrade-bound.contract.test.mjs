// What sf-upgrade.mjs leaves alone though a name in it is old (2026-12-30, a second check of
// the tool): a string of PHP's serialize keeps its own length, a checksum of a file stands in
// another file, and a folder with a .git of its own is somebody else's.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {boundStrings} from '../scripts/sf-upgrade-bound.mjs';

const root = resolve(import.meta.dirname, '..');
// SF_UPGRADE names another copy of the tool, to see these tests fail on it.
const tool = process.env.SF_UPGRADE || resolve(root, 'scripts/sf-upgrade.mjs');
const run = (files, flags, links = {}) => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-bound-'));
  try {
    for (const [name, bytes] of Object.entries(files)) { mkdirSync(dirname(join(project, name)), {recursive: true}); writeFileSync(join(project, name), bytes); }
    for (const [name, to] of Object.entries(links)) symlinkSync(join(project, to), join(project, name));
    const result = spawnSync(process.execPath, [tool, project, ...flags], {encoding: 'utf8', maxBuffer: 1 << 28});
    assert.equal(result.stderr, '');
    return {out: result.stdout, after: Object.fromEntries(Object.keys(files).map((name) => [name, readFileSync(join(project, name), 'utf8')]))};
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
};
const applied = (files, links) => {
  const {out, after} = run(files, ['--json', '--apply', '--without-pair'], links);
  return {report: JSON.parse(out), after};
};
const OLD = '<sf-button type="link" text="y"></sf-button>';
const NEW = '<sf-button appearance="ghost" text="y"></sf-button>';
const s = (text) => `s:${Buffer.byteLength(text)}:"${text}";`;
const a = (key, value) => `a:1:{${s(key)}${value}}`;
const quoted = (text) => `'${text.replace(/[\\']/gu, '\\$&')}'`;
const attribute = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

const value = a('CONTENT', s(OLD));
const SERIALIZED = {
  'cache.php': `<?php\nreturn ${quoted(value)};\n`,
  'double.php': `<?php\nreturn ${JSON.stringify(value)};\n`,
  'russian.php': `<?php\nreturn ${quoted(a('ТЕКСТ', s(`<p>Цена "от"; и до</p>${OLD}<p>it's \\ here</p>`)))};\n`,
  'nested.php': `<?php\nreturn ${quoted(a('inner', s(value)))};\n`,
  'option.json': JSON.stringify({value}, null, 4),
  'escaped.json': JSON.stringify({value: a('Т', s(`Ж${OLD}`))}).replace(/[^\0-\x7F]/gu, (one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, '0')}`),
  'twice.json': JSON.stringify({value: JSON.stringify({html: value})}),
  'nested.json': JSON.stringify({value: a('inner', s(value))}),
  'in-php.json': JSON.stringify({code: `return ${quoted(value)};`}),
  'session.php': `<?php $was = ${quoted(`page|${value}user|i:1;`)};\n`,
  'object.php': `<?php\nreturn ${quoted(`C:4:"Page":${OLD.length}:{${OLD}}`)};\n`,
  'field.html': `<input type="hidden" value="${value.replaceAll('"', '&quot;')}">\n`,
  'broken.php': `<?php\nreturn 'a:1:{s:7:"CONTENT";s:9:"${OLD}";}';\n`,
};

test('S1: a file with an old name in a string of PHP serialize is left as it was and named', () => {
  const {report, after} = applied({...SERIALIZED, 'beside.html': OLD});
  assert.equal(after['beside.html'], NEW);
  for (const [name, text] of Object.entries(SERIALIZED)) assert.equal(after[name], text, name);
  const named = report.left.filter(({reason}) => /PHP serialize/u.test(reason)).map(({file}) => file);
  assert.deepEqual(named.sort(), Object.keys(SERIALIZED).sort());
  assert.ok(report.findings.filter(({file}) => file === 'cache.php').every((row) => !row.mechanical));
  const {out} = run(SERIALIZED, []);
  assert.match(out, /left cache\.php: an old name stands in a string of PHP serialize/u, 'the report without --apply says it too');
});

test('S1: PHP still reads every value after the run', (t) => {
  if (spawnSync('php', ['-n', '-v']).status !== 0) return t.skip('no php here');
  const {after} = applied(SERIALIZED);
  const php = (code, input) => spawnSync('php', ['-n', '-r', code], {input, encoding: 'utf8'}).stdout;
  for (const name of ['cache.php', 'double.php', 'russian.php', 'nested.php']) assert.equal(php("$v = eval('?>' . stream_get_contents(STDIN)); echo unserialize($v) === false ? 'lost' : 'read';", after[name]), 'read', name);
  for (const name of ['option.json', 'escaped.json', 'nested.json']) assert.equal(php("$v = json_decode(stream_get_contents(STDIN), true)['value']; echo unserialize($v) === false ? 'lost' : 'read';", after[name]), 'read', name);
});

test('S1: a serialized value beside the markup, or a word that only looks like one, stops nothing', () => {
  const files = {
    'beside.php': `<?php $old = ${quoted(a('name', s('plain "text"; here')))}; ?>\n${OLD}\n`,
    'between.php': `<?php $x = ${quoted(value.replace(OLD, 'none').replace(/s:\d+:"none"/u, 's:4:"none"'))}; ?>${OLD}<?php $y = ${quoted(a('b', s('c')))}; ?>\n`,
    'word.html': `<p>s:5: no quote</p>${OLD}`,
    'time.js': `const css = 'transition: opacity .2s:2:';\nconst html = \`${OLD}\`;\n`,
  };
  const {report, after} = applied(files);
  for (const [name, text] of Object.entries(files)) assert.equal(after[name], text.replace(OLD, NEW), name);
  assert.deepEqual(report.left, []);
});

test('S1: the string ends where its length says, not at a quote in it', () => {
  const text = 'one";} s:3:"two"; three';
  const source = `x ${s(text)}s:2:"ab"; y`;
  assert.deepEqual(boundStrings(source).map(({start, end}) => source.slice(start, end)), [text, 'ab']);
  const deep = JSON.stringify(JSON.stringify(source));
  assert.deepEqual(boundStrings(deep).map(({start, end}) => JSON.parse(`"${JSON.parse(`"${deep.slice(start, end)}"`)}"`)), [text, 'ab'], 'escaped twice');
  // A long value of values, escaped: one string from its first letter to its last.
  const long = `a:9:{${Array.from({length: 5000}, (_, nth) => s(`k${nth}`) + s(`value "q"; ${nth}`)).join('')}}`;
  for (const place of [JSON.stringify(s(long)), JSON.stringify(JSON.stringify(s(long))), quoted(JSON.stringify(s(long))), JSON.stringify(quoted(s(long))), attribute(s(long)), attribute(attribute(s(long)))]) {
    const whole = boundStrings(place);
    assert.equal(whole.length, 1, place.slice(0, 40));
    assert.ok(whole[0].start < 40 && place.length - whole[0].end < 40, place.slice(0, 40));
  }
  assert.deepEqual(boundStrings(attribute(source)).length, 2, 'in an attribute');
});

test('a file whose checksum the project keeps is left and named with the place', () => {
  const sum = (kind, form, text = OLD) => createHash(kind).update(text).digest(form);
  const page = (nth) => `${OLD}<!-- ${nth} -->\n`;
  const files = {
    'css/a.html': page(1), 'manifest.json': JSON.stringify({files: [{path: 'css/a.html', sha256: sum('sha256', 'hex', page(1))}]}),
    'css/a-again.html': page(1), 'b.html': page(2), 'SHA256SUMS': `${sum('sha256', 'hex', page(2)).toUpperCase()}  b.html\n`,
    'c.js': `el.innerHTML = \`${OLD}\`;\n`, 'index.html': '',
    'd.html': page(4), 'd.html.md5': sum('md5', 'hex', page(4)),
    'e.html': page(5), 'tree.json': JSON.stringify({blob: createHash('sha1').update(`blob ${Buffer.byteLength(page(5))}\0${page(5)}`).digest('hex')}),
    'f.html': page(6), 'other.json': JSON.stringify({sha256: sum('sha256', 'hex', 'another text')}), 'notes.md': `f.html was ${sum('sha256', 'hex', page(6))}\n`,
  };
  // A tool's own inventory is made anew: it holds only what lies beside it.
  Object.assign(files, {'g.html': page(7), '.tool/state/own.html': page(8), '.tool/state/inventory.json': JSON.stringify([7, 8].map((nth) => sum('sha256', 'hex', page(nth))))});
  files['index.html'] = `<script src="c.js" integrity="sha384-${sum('sha384', 'base64', files['c.js'])}"></script>\n`;
  const {report, after} = applied(files);
  assert.deepEqual(Object.fromEntries(report.left.map(({file, reason}) => [file, /stands in ([^:]+):/u.exec(reason)?.[1]])),
    {'css/a.html': 'manifest.json', 'css/a-again.html': 'manifest.json', 'b.html': 'SHA256SUMS', 'c.js': 'index.html', 'd.html': 'd.html.md5', 'e.html': 'tree.json', '.tool/state/own.html': '.tool/state/inventory.json'});
  for (const [name, text] of Object.entries(files)) assert.equal(after[name], ['f.html', 'g.html'].includes(name) ? text.replace(OLD, NEW) : text, name);
});

test('S2: a folder with a .git of its own is not read; one line says how many', () => {
  const files = {
    'src/a.html': OLD, '.git': 'gitdir: /elsewhere\n',
    '.claude/worktrees/x/a.html': OLD, '.claude/worktrees/x/.git': 'gitdir: ../../../.git/worktrees/x\n',
    'modules/sub/a.html': OLD, 'modules/sub/.git/HEAD': 'ref: refs/heads/main\n', 'modules/sub/deep/b.html': OLD,
    'modules/own/a.html': OLD,
  };
  const {report, after} = applied(files, {'to-sub': 'modules/sub/deep'});
  for (const [name, text] of Object.entries(files)) assert.equal(after[name], ['src/a.html', 'modules/own/a.html'].includes(name) ? NEW : text, name);
  assert.deepEqual([report.summary.repositories, report.repositories], [2, ['.claude/worktrees/x', 'modules/sub']]);
  assert.deepEqual([...new Set(report.findings.map(({file}) => file))].sort(), ['modules/own/a.html', 'src/a.html']);
  assert.deepEqual(report.skipped, [{file: 'to-sub', reason: 'a link into a repository of its own, which is not read'}]);
  const {out} = run(files, []);
  assert.equal(out.split('\n').filter((line) => /\.git of/u.test(line)).length, 1);
  assert.match(out, /not read: 2 folders with a \.git of their own \(a worktree, a submodule, a clone\): \.claude\/worktrees\/x, modules\/sub; run the tool in each by itself/u);
});

test('saved pages of exports, archives and *.bak.html are data like their JSON', () => {
  const names = ['exports/a.html', 'archive/a.html', 'local/test_data/a.html', 'page.bak.html', 'kit/cases/a.html'];
  const held = '<sf-button appearance="link" text="y"></sf-button>';
  const files = Object.fromEntries([...names, 'export.html', 'archive.html'].map((name) => [name, held]));
  const {report, after} = applied(files);
  for (const name of names) {
    assert.equal(after[name], held, name);
    assert.ok(report.findings.filter(({file}) => file === name).every((row) => row.stays), name);
  }
  assert.notEqual(after['export.html'], held);
  assert.equal(applied({'exports/a.js': `const x = \`${held}\`;\n`}).after['exports/a.js'], 'const x = `<sf-button appearance="ghost" text="y"></sf-button>`;\n', 'a script there is code');
});

test('the same file kept many times over is reported for each place, by the kind of each', () => {
  const page = '<sf-icon size="2"></sf-icon><sf-button appearance="link" text="y"></sf-button>\n';
  const word = 'The package level was named so.\n<sf-icon size="2"></sf-icon>\n';
  const files = {'a/page.html': page, 'b/page.html': page, 'tests/page.html': page, 'tests/more/page.html': page, 'a/note.html': word, 'b/note.html': word, 'b/note.txt.html': word, 'snapshots/note.html': word};
  const all = JSON.parse(run(files, ['--json']).out).findings;
  for (const [name, text] of Object.entries(files)) {
    const alone = JSON.parse(run({[name]: text}, ['--json']).out).findings;
    assert.ok(alone.length > 0, name);
    assert.deepEqual(all.filter(({file}) => file === name), alone, name);
  }
});

test('a published bundle that keeps a checksum of each tree in it is a copy, and only those trees', () => {
  const source = (mount, more = {}) => ({commit: 'a'.repeat(40), tree: 'smart', mount, tree_fingerprint_sha256: 'b'.repeat(64), ...more});
  const files = {
    'assets/x/.larena-bundle.json': JSON.stringify({schema: 'larena.core_assets.immutable_bundle', bundle_id: 'ui-x', sources: [source('ui'), source('pro'), source('loose', {tree_fingerprint_sha256: undefined}), source('../../src')]}),
    'assets/x/ui/lib/a.html': OLD, 'assets/x/pro/smart/a.html': OLD, 'assets/x/loose/a.html': OLD, 'assets/x/own.html': OLD, 'src/a.html': OLD,
  };
  const {report, after} = applied(files);
  assert.deepEqual(report.copies, [{folder: 'assets/x', release: 'ui-x', files: 2}]);
  for (const name of Object.keys(files).filter((one) => one.endsWith('.html'))) assert.equal(after[name], /\/(?:ui|pro)\//u.test(name) ? OLD : NEW, name);
});

test('a runtime kept for a release is a copy: by the folder of its name, or by the files its package lists', () => {
  const commit = '0123456789ab'.padEnd(40, 'c');
  const provenance = (id) => JSON.stringify({compatibilityId: id, commit, files: [{path: 'core/a.js', sha256: 'd'.repeat(64)}]});
  const files = {
    '.runtime/ui-0123456789ab/provenance.json': provenance('ui-0123456789ab'), '.runtime/ui-0123456789ab/smart/a.html': OLD,
    'site/provenance.json': provenance('ui-0123456789ab'), 'site/a.html': OLD,
    'ui-9/provenance.json': provenance('ui-9'), 'ui-9/a.html': OLD,
    '.runtime/pro-1/simai-package.provenance.json': JSON.stringify({package: 'pro', source: {repository: 'simai/ui-pro', revision: commit}, smart: {files: [{path: 'table/a.html'}]}}),
    '.runtime/pro-0123456789ab/simai-package.provenance.json': JSON.stringify({package: 'pro', compatibilityId: 'pro-0123456789ab', source: {repository: 'simai/ui-pro', revision: commit}, smart: {files: []}}), '.runtime/pro-0123456789ab/b.html': OLD,
    '.runtime/pro-1/table/a.html': OLD, '.runtime/pro-1/own.html': OLD,
  };
  const {report, after} = applied(files);
  assert.deepEqual(report.copies.map(({folder, files: held}) => [folder, held]), [['.runtime/pro-0123456789ab', 2], ['.runtime/pro-1', 1], ['.runtime/ui-0123456789ab', 2]]);
  for (const name of Object.keys(files).filter((one) => one.endsWith('.html'))) assert.equal(after[name], ['site/a.html', 'ui-9/a.html', '.runtime/pro-1/own.html'].includes(name) ? NEW : OLD, name);
});
