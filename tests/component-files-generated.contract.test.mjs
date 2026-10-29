import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import test from 'node:test';
import {ALIAS_KINDS, readAliasTable, signatureOf as runtimeSignatureOf} from '../src/core/js/alias-table.js';
import {GENERATED, domEvent, eventsOf, genAliases, genManifest, itemContractOf, methodsOf, run, signatureOf, stampProvenance} from '../scripts/generate-component-files.mjs';

// Standard simai.smart-component 1.4, phase 1: scripts/generate-component-files.mjs
// makes seven files of a Smart component from the five a person writes. Until
// phase A rewrites the folders, the files the generator already gives back
// (semantically: JSON with sorted keys, rule.js as the evaluated rule) are
// checked here, so a hand edit to one of them cannot drift from its source.
// The rest are pending, each with the number of differences it has today
// (docs/developer/component-files-1.4-report.md classifies them): a count never
// rises -- a new difference is a new stale fact -- and one that falls is lowered
// here in the same commit, down to removing the pin.

const root = resolve(import.meta.dirname, '..');

const CHECKED = ['rule.js', 'aliases.json', 'studio.fixture.json', 'studio.scenario.json', 'probe.json'];

// smart.manifest.json and meta.mjs: a committed file that differs from the
// generated one, pinned with its number of differences (a count never rises; one
// that falls is lowered in the same commit, down to removing the pin). Phase A
// waves 3 to 6 (2026-10-28) regenerated the last of them: none is pending.
const PENDING_MANIFEST = {};
const PENDING_META = {};

// Phase A (waves 1 and 2, then 3 to 6, 2026-10-28): these folders are in the
// 1.4 form -- component.json carries relations, aliases, x-rule and x-registry,
// examples.json the studio example and the conformance page -- and every
// generated file, meta.mjs among them, is byte for byte what the generator
// writes from them. Every Smart component of this repository is listed.
const PHASE_A = [
  'close', 'help-mark', 'reference-link', 'avatar', 'avatars', 'slider', 'breadcrumbs', 'empty-state', 'download-file',
  'color', 'switch', 'page-header', 'menu', 'inline-editor', 'sortable', 'copy-button', 'code-input', 'radio', 'checkbox',
  'accordion', 'resizer', 'tabs', 'icon', 'gallery', 'steps', 'profile-picker', 'range-slider', 'theme-generator',
  'datepicker', 'tree',
  // waves 3 to 6: the meta.mjs families, the small conflicts, the large ones
  'skeleton', 'tooltip', 'alert', 'progress-bar', 'progress-scale', 'toggle', 'badge', 'button', 'icon-button',
  'button-group', 'input', 'textarea', 'dropdown', 'list-item', 'file-preview', 'country-code', 'tag', 'pagination',
  'image-field', 'drawer', 'context-menu', 'toast', 'tree-item', 'spinner', 'popover', 'modal', 'quantity',
  'file-upload', 'composition-overlay',
  // new in the 1.4 form
  'progress-ring',
  // Made in the 1.4 form from the start (2026-10-28).
  'site-header',
];

// Gate 1 (§4): the top-level fields of component.json are a closed list; 1.4
// adds relations and aliases. A tool's field starts with x-, $comment is kept.
const TOP_FIELDS = ['id', 'tag', 'version', 'kind', 'family', 'package', 'traits', 'implements', 'settings', 'values', 'events',
  'actions', 'keys', 'roles', 'rules', 'layouts', 'slots', 'form', 'validity', 'selection', 'entry-state', 'window', 'computed',
  'layer', 'side-effects', 'keyboard', 'port', 'connects', 'templates', 'presentation', 'styles', 'examples', 'docs', 'lang',
  'accessibility', 'host-states', 'css-variables', 'parts', 'relations', 'aliases'];

const results = await run({packages: [root], components: []});

test('phase A folders are in the 1.4 form and generate every file byte for byte', () => {
  const problems = [];
  for (const name of PHASE_A) {
    const result = results.find((item) => item.component === name);
    if (!result) { problems.push(`${name}: no such component`); continue; }
    if (result.log?.form !== '1.4') problems.push(`${name}: component.json has no relations (not in the 1.4 form)`);
    for (const [file, entry] of Object.entries(result.files)) {
      if (entry.status !== 'identical') problems.push(`${name}/${file}: ${entry.status}${entry.differences ? ` (${entry.differences.slice(0, 3).map((d) => d.path).join(', ')})` : ''}`);
    }
    for (const field of Object.keys(result.view?.component ?? {})) {
      if (field === '$comment' || field.startsWith('x-') || TOP_FIELDS.includes(field)) continue;
      problems.push(`${name}/component.json: unknown top-level field ${field} (gate 1, §4)`);
    }
  }
  assert.deepEqual(problems, [], 'edit component.json or examples.json, then node scripts/generate-component-files.mjs --write --component <name>');
});

test('every Smart component folder of this repository is in the 1.4 form', () => {
  const left = results.filter((result) => result.log?.form !== '1.4').map((result) => result.component);
  assert.deepEqual(left, []);
});

// Rules waves 3 to 6 added to the generator, each pinned on the component it came from.
test('an object setting is a property input, as a list is (context-menu search, image-field value)', () => {
  const manifest = (name) => JSON.parse(results.find((result) => result.component === name).generated['smart.manifest.json']);
  assert.equal(manifest('context-menu').inputs.properties.search.type, 'object');
  assert.deepEqual({type: manifest('image-field').inputs.properties.value.type, default: manifest('image-field').inputs.properties.value.default}, {type: 'object', default: null});
});

test('item_contract is the schema of one item, derived from the collection\'s `of` (§4.2)', () => {
  const manifest = (name) => JSON.parse(results.find((result) => result.component === name).generated['smart.manifest.json']);
  // Every component that renders a collection says what one item is. Eleven of
  // them carried `{}`, so nothing read the `of` they already declared.
  for (const name of ['avatars', 'breadcrumbs', 'composition-overlay', 'dropdown', 'empty-state', 'file-upload', 'profile-picker', 'steps', 'tabs', 'tree', 'tree-item']) {
    const contract = manifest(name).item_contract;
    assert.equal(contract.type, 'object', `${name} says what one item is`);
    assert.ok(Object.keys(contract.properties ?? {}).length > 0, `${name} names the item's fields`);
    assert.equal(contract.additionalProperties, false);
  }
  // A field is required unless it says optional, and an id never is: the
  // component places an item without one (sf-tree, sf-menu).
  assert.deepEqual(manifest('tree').item_contract.required, ['label']);
  assert.equal('id' in manifest('tree').item_contract.properties, true);
  assert.equal(manifest('avatars').item_contract.required, undefined, 'an image or its text: neither alone is required');
  // A hyphenated field is the camel name the item data carries
  // (breadcrumbs index.js:76 item.ariaLabel, tree-item index.js:164 openIcon).
  assert.ok('ariaLabel' in manifest('breadcrumbs').item_contract.properties);
  assert.ok('openIcon' in manifest('tree-item').item_contract.properties);
  // A nested list holds items of the same kind.
  assert.deepEqual(manifest('tree').item_contract.properties.children, {type: 'array', items: {type: 'object'}});
  // An authored contract wins: the six that carry one say more than `of` can,
  // and for the two written as a schema the derivation reproduces it exactly,
  // descriptions aside -- so dropping one later moves no bytes.
  for (const name of ['menu', 'accordion']) {
    const component = JSON.parse(readFileSync(resolve(root, `src/smart/${name}/component.json`), 'utf8'));
    const authored = component['x-registry'].item_contract;
    assert.deepEqual(manifest(name).item_contract, authored, `${name} keeps its authored contract`);
    delete component['x-registry'].item_contract;
    const bare = (schema) => JSON.stringify(schema, (key, value) => (key === 'description' ? undefined : value));
    assert.equal(bare(itemContractOf(component)), bare(authored), `${name}: the derivation says the same`);
  }
  // A component with no collection says nothing rather than inventing one.
  assert.deepEqual(manifest('toggle').item_contract, {});
});

test('a native event name with a detail (x-detail) describes that detail (dropdown, quantity change)', () => {
  const manifest = (name) => JSON.parse(results.find((result) => result.component === name).generated['smart.manifest.json']);
  assert.deepEqual(Object.keys(manifest('dropdown').events.change.payload.properties), ['value', 'label', 'values', 'item', 'multiple']);
  assert.equal(manifest('quantity').events.input.payload.type, 'object');
  assert.equal(manifest('toggle').events.change.payload.type, 'null');
});

test('a dated attribute alias of a setting is an input until it ends (modal hide, unclose inverted)', () => {
  const inputs = JSON.parse(results.find((result) => result.component === 'modal').generated['smart.manifest.json']).inputs.properties;
  assert.equal(inputs.hide.type, 'boolean');
  assert.match(inputs.unclose.description, /dismissible .*inverted/u);
  assert.equal(inputs['aria-label'].type, 'string');
});

test('a folder in the 1.4 form is listed in phase A', () => {
  const unlisted = results.filter((result) => result.log?.form === '1.4' && !PHASE_A.includes(result.component)).map((result) => result.component);
  assert.deepEqual(unlisted, []);
});

test('every Smart component folder reads as a 1.4 view', () => {
  assert.ok(results.length >= 59, `only ${results.length} components`);
  const failed = results.filter((result) => result.error).map((result) => `${result.component}: ${result.error}`);
  assert.deepEqual(failed, []);
});

// In phase 1 these five files are also the bridge's inputs (relations come
// from rule.js, rows from aliases.json, the studio example from the fixture),
// so their equality proves the generator loses nothing on the way to 1.4 --
// phase A can switch their source -- while what protects them from drift
// today is that they name their own component (below) and the manifest pins.
test('fixture, scenario and probe name their own component', () => {
  const wrong = results.flatMap((result) => (result.log?.identity ?? []).map((line) => `${result.component}: ${line}`));
  assert.deepEqual(wrong, []);
});

test(`${CHECKED.join(', ')}: generated equals committed`, () => {
  const drifted = [];
  let compared = 0;
  for (const result of results) {
    for (const file of CHECKED) {
      const entry = result.files[file];
      if (!entry) continue;
      compared += 1;
      if (entry.status === 'identical' || entry.status === 'semantic') continue;
      const first = entry.differences?.slice(0, 3).map((d) => `${d.path}: committed ${d.committed}, generated ${d.generated}`).join('; ') ?? '';
      drifted.push(`${result.component}/${file}: ${entry.status} ${first}`);
    }
  }
  assert.ok(compared > 250, `only ${compared} files compared`);
  assert.deepEqual(drifted, [], 'a generated file differs from its committed copy: change component.json/examples.json/aliases.json, not the generated file (node scripts/generate-component-files.mjs --check)');
});

for (const [file, pending] of [['smart.manifest.json', PENDING_MANIFEST], ['meta.mjs', PENDING_META]]) {
  test(`${file}: known pending, no new differences`, () => {
    const problems = [];
    for (const result of results) {
      const entry = result.files[file];
      if (!entry) continue;
      const count = entry.differences?.length ?? 0;
      const pinned = pending[result.component];
      if (pinned === undefined) {
        if (count) problems.push(`${result.component}/${file}: ${count} differences, and it is not pending`);
      } else if (count > pinned) {
        const paths = entry.differences.map((d) => d.path).join(', ');
        problems.push(`${result.component}/${file}: ${count} differences, pinned ${pinned} (${paths})`);
      } else if (count < pinned) {
        problems.push(`${result.component}/${file}: ${count} differences, fewer than the pinned ${pinned}: lower the pin${count ? '' : ' (remove it: the file is generated now)'}`);
      }
    }
    for (const name of Object.keys(pending)) {
      if (!results.some((result) => result.component === name && result.files[file])) problems.push(`${name}/${file}: pinned, but there is no such file`);
    }
    assert.deepEqual(problems, []);
  });
}

/* The provenance digests are the generator's, not a refresh script's: a digest
   is a pure function of the file it names, so --write refreshes it and --check
   refuses a hand-edited one. What the generator must NOT invent is the commit
   that wrote those sources (source_revision) and the built bundle beside them
   (generated_runtime): neither exists while it runs. */
test('provenance: the generator computes every source digest, and only the digests', () => {
  const wrong = [];
  for (const result of results) {
    const manifest = JSON.parse(result.generated?.['smart.manifest.json'] ?? 'null');
    const artifacts = manifest?.provenance?.source_artifacts ?? [];
    for (const artifact of artifacts) {
      const digest = createHash('sha256').update(readFileSync(resolve(root, artifact.path))).digest('hex');
      if (artifact.sha256 !== digest) wrong.push(`${result.component}: ${artifact.path}`);
    }
  }
  assert.deepEqual(wrong, [], 'run node scripts/generate-component-files.mjs --write');

  const committed = JSON.parse(readFileSync(resolve(root, 'src/smart/switch/smart.manifest.json'), 'utf8')).provenance;
  const stale = {...committed, source_revision: '0'.repeat(40), source_artifacts: committed.source_artifacts.map((one) => ({...one, sha256: 'f'.repeat(64)}))};
  const stamped = stampProvenance(stale, root);
  assert.deepEqual(stamped.source_artifacts, committed.source_artifacts, 'a stale digest is recomputed');
  assert.equal(stamped.source_revision, '0'.repeat(40), 'source_revision is carried, never guessed');
});

/* Two kinds of event §8's derivation alone cannot place: one sent under a name
   that belongs to a trait or a convention rather than to this component
   (sf-field-reset, sf-host-port-request), and one the component listens to
   (sf-chat-window hears its parts). Both had to be kept in
   x-registry.alias-events, which calls them former names of this component.
   They are declared now, so the manifest says which way an event goes and who
   owns its name. */
test('events: "shared" drops the tag from the name, "direction": "in" says the component listens', () => {
  const component = {
    id: 'smart.probe', tag: 'sf-probe', version: '1.0.0',
    events: {
      open: {carries: {id: 'id'}, summary: 'The component opened something.'},
      'field-reset': {shared: 'field-inherit@1', carries: {tag: 'string'}, summary: 'A field was reset to the inherited value.'},
      'host-port-request': {shared: 'host-port', carries: {component: 'object'}, summary: 'Asks the page for a host port.'},
      'thread-list-open': {direction: 'in', carries: {id: 'id'}, summary: 'A thread list inside asked for a conversation.'},
    },
  };
  assert.equal(domEvent(component, 'open'), 'sf-probe-open', 'a name of the component\'s own keeps its tag');
  assert.equal(domEvent(component, 'field-reset'), 'sf-field-reset');
  assert.equal(domEvent(component, 'host-port-request'), 'sf-host-port-request');

  const events = eventsOf(component);
  assert.deepEqual(Object.keys(events), ['sf-probe-open', 'sf-field-reset', 'sf-host-port-request', 'sf-probe-thread-list-open']);
  assert.equal(events['sf-field-reset'].shared, 'field-inherit@1');
  assert.equal(events['sf-host-port-request'].shared, 'host-port');
  assert.equal(events['sf-probe-open'].shared, undefined, 'only a shared name says who owns it');
  assert.equal(events['sf-probe-thread-list-open'].direction, 'in');
  assert.equal(events['sf-probe-open'].direction, undefined, 'out is the default and is never written');
  assert.deepEqual(Object.keys(events['sf-field-reset'].payload.properties), ['tag'], 'a shared event keeps its own detail');

  // A composition document binds what the component sends, never what it hears.
  const declarative = genManifest({...component, 'x-registry': {'composition-declarative': {events: []}}}, {}).composition.declarative;
  assert.deepEqual(declarative.events, ['sf-probe-open', 'sf-field-reset', 'sf-host-port-request']);
});

/* A method a member of the interface replaced (§4.4: no reader methods, no
   set-<name> action for a writable setting) had no alias kind: it could only be
   written as a retired action, which keeps the date and loses what to call
   instead, so ui-pro's sf-table parked 23 of them in x-registry.methods. The
   kind `accessor` goes from a method name to a member -- the one row whose two
   names are different kinds of thing -- and the manifest names the method with
   the member's own signature. */
test('aliases: an accessor row is a method a setting or a value replaced', () => {
  assert.ok(ALIAS_KINDS.includes('accessor'), 'the runtime table knows the kind');
  const component = {
    id: 'smart.probe', tag: 'sf-probe', version: '1.0.0',
    settings: {columns: {type: 'list', default: [], summary: 'The columns, as the host gives them.'}},
    values: {sort: {type: 'string', summary: 'The sort shown on the headers.'}},
    aliases: {
      since: '2026-10-27', 'remove-after': '2026-12-01',
      rows: [
        {from: 'setColumns', to: 'columns', kind: 'accessor'},
        {from: 'getSort', to: 'sort', kind: 'accessor'},
        {from: 'treeColumnKey', to: 'sort', kind: 'accessor', signature: 'read', summary: 'The column a tree hangs from.'},
      ],
    },
  };
  // The one rule that tells a reader from a writer, read the same way by the
  // build and by the shim.
  for (const row of component.aliases.rows) assert.equal(signatureOf(row), runtimeSignatureOf(row), row.from);
  assert.deepEqual(component.aliases.rows.map(signatureOf), ['write', 'read', 'read']);

  const methods = methodsOf(component);
  assert.deepEqual(methods.setColumns, {
    summary: 'Dated accessor of columns until 2026-12-01: write columns instead.',
    arguments: [{name: 'columns', schema: {type: 'array', description: 'The columns, as the host gives them.'}}],
    returns: {type: 'object'},
  });
  assert.deepEqual(methods.getSort, {
    summary: 'Dated accessor of sort until 2026-12-01: read sort instead.',
    arguments: [],
    returns: {type: 'string', description: 'The sort shown on the headers.'},
  });
  assert.equal(methods.treeColumnKey.summary, 'The column a tree hangs from.', 'an authored summary is kept');

  // The row ships with its signature: the shim installs the method by it.
  const shipped = genAliases(component).aliases;
  assert.deepEqual(shipped[0], {from: 'setColumns', to: 'columns', kind: 'accessor', component: 'sf-probe', since: '2026-10-27', remove_after: '2026-12-01'});
  assert.equal(shipped[2].signature, 'read');
  const read = readAliasTable({tag: 'sf-probe', aliases: shipped});
  assert.deepEqual(read.refused, [], 'the runtime table takes every accessor row');
  assert.deepEqual(read.rows.map((row) => `${row.from}:${row.signature}`), ['setColumns:write', 'getSort:read', 'treeColumnKey:read']);

  // A method name is a method name: an accessor and an action cannot both own it.
  const clash = readAliasTable({tag: 'sf-probe', aliases: [
    {...shipped[0]}, {from: 'setColumns', to: 'replaceColumns', kind: 'action', since: '2026-10-27', remove_after: '2026-12-01'},
  ]});
  assert.deepEqual(clash.refused.map(({reason}) => reason), ['conflict']);
  // Each side is checked by its own rule: a method name on the left, a member
  // on the right.
  const wrong = readAliasTable({tag: 'sf-probe', aliases: [{from: 'set-columns', to: 'columns', kind: 'accessor', since: '2026-10-27', remove_after: '2026-12-01'}]});
  assert.deepEqual(wrong.refused.map(({reason}) => reason), ['bad-accessor-name']);
});

test('the generator makes the seven files of standard 1.4', () => {
  assert.deepEqual([...GENERATED].sort(), ['aliases.json', 'meta.mjs', 'probe.json', 'rule.js', 'smart.manifest.json', 'studio.fixture.json', 'studio.scenario.json']);
});
