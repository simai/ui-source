// Group build 26: the sweep of 2026-12-01 (item 1), sf-upgrade's scoped
// matches (Larena answers 11a), the include value framed from its first frame
// (item 3) and sf-list-timeline 1.7.0 (FO-1, FO-2).
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const journal = JSON.parse(read('contracts/changes/journal.json'));
const record = (id) => journal.records.find((one) => one.id === id);

/* Two of the 59 were renames decision C15 had already turned back
   (sf-button--ghost -> sf-button--link, appearance ghost -> link): their old
   name is the current one, so they are marked removed on the day C15 reversed
   them, not extended into the sweep group, and nothing of ghost is removed. */
const TURNED_BACK = ['class-button-ghost-to-link', 'value-button-ghost-to-link'];

test('item 1: the 59 records due on 2026-12-01 are removed or extended once, each with its reason', () => {
  const due = journal.records.filter((one) => one.remove_after === '2026-12-01' && !TURNED_BACK.includes(one.id) && (one.stage === 'removed' ? one.removed_on === '2026-12-04' : true));
  const removed = due.filter((one) => one.stage === 'removed' && one.removed_on === '2026-12-04').map((one) => one.id).sort();
  assert.deepEqual(removed, ['class-hide-show-legacy', 'class-modal-positon-to-position', 'global-effect-schema-constant']);
  const extended = due.filter((one) => one.stage === 'compat');
  for (const one of extended) {
    assert.equal(one.extended_to, '2026-12-31', `${one.id}: once, to the policy's limit`);
    assert.ok(one.extension_reason.length > 60, `${one.id}: a reason`);
  }
  const turnedBack = TURNED_BACK.map(record);
  for (const one of turnedBack) {
    assert.equal(one.stage, 'removed', `${one.id}: turned back, not swept`);
    assert.equal(one.removed_on, '2026-11-11', `${one.id}: the day C15 reversed it`);
    assert.equal(one.remove_after, '2026-12-01');
    assert.match(one.manual, /^Change nothing: .*must not be removed.*C15/u, `${one.id}: says its old name stays`);
    assert.ok(!('extended_to' in one), `${one.id}: no extension into the sweep group`);
  }
  assert.equal(removed.length + extended.length + turnedBack.length, 59);
});

test('item 1: the removed names are gone from the code', () => {
  assert.doesNotMatch(read('src/core/js/effects.js'), /EFFECT_SCHEMA/u);
  assert.ok(!JSON.parse(read('src/core/contracts/public-js-api.json')).globals.find(({name}) => name === 'SF.Effects').members.includes('EFFECT_SCHEMA'));
  for (const path of ['src/component/modal/js/_modal.js', 'src/smart/modal/js/templates/default.js', 'src/smart/modal/static/default/inline.html']) {
    assert.doesNotMatch(read(path), /sf-modal--positon-(?:\$|center)/u, path);
  }
  assert.doesNotMatch(read('src/component/hideShow/js/_hide-show.js'), /'hidden>block'|'block>hidden'/u);
});

test('11a: a match on an object key is scoped: no JSON Schema, no PHP, only near its component', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-scope-'));
  try {
    mkdirSync(join(project, 'src'));
    writeFileSync(join(project, 'src', 'record.schema.json'), JSON.stringify({$schema: 'https://json-schema.org/draft/2020-12/schema', properties: {name: {type: 'string'}}}, null, 2));
    writeFileSync(join(project, 'src', 'menu.php'), "<?php return ['title' => 'Docs', 'text' => 'Read', 'key' => 'docs'];\n");
    writeFileSync(join(project, 'src', 'other.js'), `${'// filler\n'.repeat(60)}const card = {title: 'Docs', text: 'Read'};\n`);
    writeFileSync(join(project, 'src', 'menu.js'), "const menu = document.querySelector('sf-menu');\nmenu.items = [{key: 'docs', text: 'Docs'}];\n");
    writeFileSync(join(project, 'src', 'table.js'), "view.fields = [{key: 'sum', type: 'number', filter: {control: 'range'}}];\n");
    // sf-upgrade exits 1 when it reports anything.
    const out = JSON.parse(spawnSync('node', [resolve(root, 'scripts/sf-upgrade.mjs'), project, '--json'], {encoding: 'utf8', maxBuffer: 1 << 26}).stdout);
    const rows = (id) => out.findings.filter((row) => row.record === id).map((row) => `${row.file}:${row.from}`).sort();
    assert.deepEqual(rows('sf-menu-item-field-aliases'), ['src/menu.js:key', 'src/menu.js:text']);
    assert.deepEqual(rows('option-field-renderers-control-names'), ['src/table.js:field.type', 'src/table.js:filter.control']);
    assert.deepEqual(rows('sf-dropdown-option-text-to-label'), [], 'text: away from an option list is not an option');
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});

test('item 3: the include value is built framed, and core sizes the frame as Highlight does', () => {
  const source = read('src/smart/field-renderers/index.js');
  const directive = source.slice(source.indexOf('class IncludeBlock extends Directive'), source.indexOf('const includeBlock = directive(IncludeBlock);'));
  assert.match(directive, /root\.className = 'sf-highlight sf-code-surface';/u);
  assert.match(directive, /head\.className = 'sf-highlight__head sf--highlight-head';/u);
  assert.match(directive, /wrap\.className = 'sf-highlight__wrap sf--highlight-wrap sf-scrollbar';/u);
  assert.match(directive, /pre\.className = 'sf-field-include sf-code-surface__scroll sf-scrollbar__viewport';/u);
  assert.match(directive, /box\.replaceChildren\(root\);/u);
  // Every sizing declaration core repeats is the Highlight sheet's, same selector, same value.
  const core = read('src/core/scss/_sf_css__code_surface.scss');
  const highlight = read('src/component/highlight/scss/_default.scss');
  const blocks = [...core.matchAll(/^ {2}([^\n{}@/][^\n{]*)\{\n([^}]*)\}/gmu)];
  assert.ok(blocks.length >= 8, 'the frame rules');
  for (const [, selector, body] of blocks) {
    for (const line of body.split('\n').map((one) => one.trim()).filter(Boolean)) {
      assert.ok(highlight.includes(line), `${selector.trim()}: ${line} is Highlight's`);
    }
  }
  assert.match(read('src/core/scss/index.scss'), /@use 'sf_css__code_surface';/u);
});

test('FO-1, FO-2: sf-list-timeline 1.7.0 draws placeholder rows while loading and a note in the outline', () => {
  const template = read('src/smart/list-timeline/js/templates/default.js');
  assert.match(template, /count === 0\n?\s*\? \(loading \? placeholder\(context\) : html`<p class="sf-list-timeline-quiet">/u);
  assert.match(template, /sf-list-timeline-comment sf-list-timeline-note/u);
  assert.match(read('src/smart/list-timeline/index.js'), /note: text\(item\.note\)/u);
  assert.equal(JSON.parse(read('src/smart/list-timeline/component.json')).version, '1.7.0');
});
