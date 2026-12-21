// simai.dataview-port 1.18.0, an additive edition (minor-is-additive, standard
// simai.composite-host-port): the list head's saved filters and the view
// document, named as sf-view 1.52.0 (view 1.28.1, Larena order Z-032) sends and
// reads them. The capability saved-filters, data.saved_filters, the six filter.*
// intents (raised through the port, no DOM event), echo.saved_filter and
// data.view_config (simai.view-config/1). Until 2027-02-01 a host that sends
// data.saved_filters without announcing the capability is read as announcing it
// (compatibility.deprecated; desk note N4): the first sweep day after
// deprecated_on 2026-12-21 plus the policy's compat days, recorded in the change
// journal. Saved filter ids are compared as strings (desk note N3).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PORTS = new URL('../src/core/contracts/ports/', import.meta.url);
const PORT = 'simai.dataview-port';
const edition = (version) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/port.json`, PORTS), 'utf8'));
const kit = (version) => JSON.parse(readFileSync(new URL(`${PORT}/${version}/kit/manifest.json`, PORTS), 'utf8'));
const caseBytes = (version, id) => readFileSync(new URL(`${PORT}/${version}/kit/cases/${id}.json`, PORTS));
const kitCase = (version, id) => JSON.parse(caseBytes(version, id).toString('utf8'));

// Everything the previous edition declared is in the next one, unchanged, except
// where `grows` says a key grows: an object may gain properties (never lose or
// change one), a string may gain sentences at its end, a list may gain items.
const contains = (before, after, path, grows) => {
  if (Array.isArray(before)) {
    assert.ok(Array.isArray(after), `${path}: still a list`);
    if (grows(path)) for (const item of before) assert.ok(after.some((one) => JSON.stringify(one) === JSON.stringify(item)), `${path}: keeps ${JSON.stringify(item).slice(0, 80)}`);
    else assert.deepEqual(after, before, path);
    return;
  }
  if (before && typeof before === 'object') {
    assert.ok(after && typeof after === 'object', `${path}: still an object`);
    for (const [key, value] of Object.entries(before)) {
      assert.ok(key in after, `${path}.${key} is kept`);
      contains(value, after[key], `${path}.${key}`, grows);
    }
    return;
  }
  if (typeof before === 'string' && grows(path)) {
    assert.ok(after.startsWith(before.replace(/\.$/u, '')), `${path}: the earlier text, with sentences more`);
    return;
  }
  assert.deepEqual(after, before, path);
};
const grows = (path) => /summary$|\.description$|\.recheck$/u.test(path);

// The names sf-view 1.52.0 uses (index.js SAVED_FILTER_INTENTS, js/head.js).
const FILTER_INTENTS = ['filter.save', 'filter.update', 'filter.rename', 'filter.default', 'filter.share', 'filter.delete'];
const PAYLOAD_KEYS = {
  'filter.save': ['filter'],
  'filter.update': ['id', 'fields', 'filters', 'revision'],
  'filter.rename': ['id', 'name'],
  'filter.default': ['id'],
  'filter.share': ['id', 'shared'],
  'filter.delete': ['id'],
};
const UNTIL = '2027-02-01';
const RECORD = 'behaviour-dataview-saved-filters-list-as-capability';
const DEPRECATED_ON = '2026-12-21';

test('dataview-port 1.18.0 keeps 1.17.0 and adds only optional parts', () => {
  const before = edition('1.17.0');
  const after = edition('1.18.0');
  assert.equal(after.version, '1.18.0');
  const comparable = (doc) => ({ ...doc, version: undefined, conformance: undefined });
  contains(comparable(before), comparable(after), '', grows);
  assert.deepEqual(Object.keys(after.capabilities).filter((name) => !(name in before.capabilities)), ['saved-filters']);
  assert.deepEqual(after.capabilities['saved-filters'].intents, FILTER_INTENTS);
  assert.deepEqual(after.capabilities['saved-filters'].data, ['saved_filters']);
  assert.deepEqual(Object.keys(after.data).filter((name) => !(name in before.data)), ['saved_filters', 'view_config']);
  assert.equal(after.data.saved_filters.required, false);
  assert.equal(after.data.view_config.required, false);
  assert.deepEqual(Object.keys(after.intents).filter((name) => !(name in before.intents)), FILTER_INTENTS);
  // Nothing an earlier intent sends is required anew, and only query.change's answer grows.
  for (const name of Object.keys(before.intents)) {
    assert.deepEqual(after.intents[name].payload.required, before.intents[name].payload.required, `${name}: nothing new required`);
    assert.deepEqual(Object.keys(after.intents[name].payload.properties ?? {}), Object.keys(before.intents[name].payload.properties ?? {}), `${name}: no new payload key`);
  }
  assert.deepEqual(Object.keys(after.intents['query.change'].answer_data.properties).slice(-2), ['saved_filters', 'view_config']);
  assert.deepEqual(after.intents['query.change'].answer_data.required, before.intents['query.change'].answer_data.required);
  // The echo stays closed and gains one optional key.
  const echo = after.data.echo.schema;
  assert.equal(echo.additionalProperties, false);
  assert.deepEqual(echo.required, before.data.echo.schema.required);
  assert.deepEqual(Object.keys(echo.properties).filter((key) => !(key in before.data.echo.schema.properties)), ['saved_filter']);
  assert.deepEqual(after.answer, before.answer, 'the answer is unchanged');
  assert.match(after.summary, / Since 1\.18\.0 \(a minor; Larena order Z-032, desk note N4\)/u);
});

test('dataview-port 1.18.0: the filter.* intents as sf-view 1.52.0 raises them', () => {
  const after = edition('1.18.0');
  for (const name of FILTER_INTENTS) {
    const intent = after.intents[name];
    assert.equal(intent.capability, 'saved-filters', name);
    assert.equal(intent.event, undefined, `${name}: raised through the port, no DOM event`);
    assert.equal(intent.payload.additionalProperties, false, `${name}: the payload is closed`);
    assert.deepEqual(Object.keys(intent.payload.properties), PAYLOAD_KEYS[name], `${name}: the keys sf-view sends`);
    assert.equal(intent.carries_revision, name === 'filter.update', `${name}: carries_revision`);
    assert.equal(intent.answers.includes('conflict'), name === 'filter.update', `${name}: a conflict only against a revision`);
    assert.deepEqual(intent.answer_data.required, ['saved_filters'], `${name}: answered with the list`);
    assert.match(intent.summary, /^Since 1\.18\.0\. /u);
  }
  assert.deepEqual(Object.keys(after.intents['filter.save'].payload.properties.filter.properties), ['name', 'fields', 'filters', 'shared', 'default']);
  assert.deepEqual(after.intents['filter.save'].payload.properties.filter.required, ['name', 'fields', 'filters']);
  assert.equal(after.intents['filter.save'].payload.properties.filter.additionalProperties, false);
  assert.deepEqual(after.intents['filter.update'].payload.required, ['id', 'fields', 'filters'], 'revision only when the filter carries one');
  // The saved filter, as js/head.js reads it.
  const item = after.data.saved_filters.schema.items;
  assert.deepEqual(item.required, ['id', 'name']);
  assert.deepEqual(Object.keys(item.properties), ['id', 'name', 'kind', 'mine', 'fields', 'filters', 'shared', 'default', 'default_for', 'may_share', 'owner_name', 'revision']);
  assert.deepEqual(item.properties.kind.enum, ['system', 'own', 'shared']);
  // The view document, as index.js, js/head.js, js/cards.js and js/calendar.js read it.
  const config = after.data.view_config.schema;
  assert.deepEqual(Object.keys(config.properties), ['revision', 'locked', 'layouts', 'head', 'fields']);
  assert.deepEqual(Object.keys(config.properties.head.properties), ['look', 'chrome', 'menu']);
  assert.deepEqual(config.properties.head.properties.menu.enum, ['outline', 'tonal', 'ghost']);
  assert.match(after.data.view_config.summary, /simai\.view-config\/1/u);
});

test('dataview-port 1.18.0: the list reads as the capability until 2027-02-01', () => {
  const after = edition('1.18.0');
  const rule = after.compatibility.deprecated['data.saved_filters without the capability saved-filters'];
  assert.equal(rule.read_until, UNTIL);
  assert.match(rule.instead, /announces saved-filters/u);
  assert.match(after.capabilities['saved-filters'].summary, new RegExp(`Until ${UNTIL}`, 'u'));
  assert.ok(after.compatibility.recheck.some((line) => line.startsWith(`until ${UNTIL} a host that sends data.saved_filters`)));
  assert.equal(after.compatibility.supported_until, null);
  assert.equal(after.compatibility.previous_major, null);
});

test('dataview-port 1.18.0 kit: 1.17.0\'s cases byte for byte and thirteen more, each payload declared', () => {
  const [before, after] = [kit('1.17.0'), kit('1.18.0')];
  assert.equal(after.version, '1.18.0');
  assert.deepEqual(after.cases.slice(0, before.cases.length), before.cases);
  for (const id of before.cases) assert.ok(caseBytes('1.18.0', id).equals(caseBytes('1.17.0', id)), `${id}: byte for byte`);
  const added = after.cases.slice(before.cases.length);
  assert.equal(added.length, 13);
  const port = edition('1.18.0');
  assert.equal(port.conformance.cases, after.cases.length);
  const touched = new Set();
  for (const id of added) {
    const one = kitCase('1.18.0', id);
    assert.equal(one.id, id);
    assert.equal(one.when.intent, one.intent, `${id}: the intent it names`);
    const payload = port.intents[one.when.intent].payload;
    for (const key of Object.keys(one.when.payload)) assert.ok(key in payload.properties, `${id}: ${key} is declared`);
    for (const key of payload.required) assert.ok(key in one.when.payload, `${id}: ${key} is sent`);
    touched.add(one.intent);
    if (FILTER_INTENTS.includes(one.intent)) {
      assert.equal(one.capability, 'saved-filters', `${id}: the capability`);
      if (one.then.answer === 'applied') assert.deepEqual(one.then.data_must_include, ['saved_filters'], `${id}: answered with the list`);
    }
    for (const item of one.given.saved_filters ?? []) {
      assert.ok(item.id && item.name, `${id}: a saved filter has id and name`);
      for (const key of Object.keys(item)) assert.ok(key in port.data.saved_filters.schema.items.properties, `${id}: ${key} is a declared saved filter key`);
    }
  }
  for (const name of FILTER_INTENTS) assert.ok(touched.has(name), `${name} has a case`);
  const conflict = kitCase('1.18.0', 'filter-update-stale-revision-is-a-conflict');
  assert.equal(conflict.then.answer, 'conflict');
  assert.notEqual(conflict.when.payload.revision, conflict.given.saved_filters[0].revision);
  const absent = kitCase('1.18.0', 'saved-filters-without-the-capability-are-not-offered');
  assert.equal(absent.then.answer, 'unavailable');
  assert.ok(!absent.given.capabilities.includes('saved-filters') && !('saved_filters' in absent.given));
  const transition = kitCase('1.18.0', 'saved-filters-list-reads-as-the-capability-until-2027-02-01');
  assert.ok(!transition.given.capabilities.includes('saved-filters'));
  assert.deepEqual(transition.given.saved_filters, []);
  const echoed = kitCase('1.18.0', 'saved-filter-is-echoed');
  assert.equal(echoed.when.payload.query.saved_filter, echoed.then.echo_must_include.saved_filter);
  assert.ok(kitCase('1.18.0', 'view-config-comes-with-the-answer').then.data_must_include.includes('view_config'));
});

test('dataview-port 1.18.0: the transition is a journal record dated by the lifecycle policy', () => {
  const policy = JSON.parse(readFileSync(new URL('../contracts/lifecycle-policy.json', import.meta.url), 'utf8'));
  const due = new Date(`${DEPRECATED_ON}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + policy.compat_days);
  while (due.getUTCDate() !== policy.sweep_day_of_month) due.setUTCDate(due.getUTCDate() + 1);
  assert.equal(due.toISOString().slice(0, 10), UNTIL, 'the first sweep day on or after deprecated_on + compat_days');
  const journal = JSON.parse(readFileSync(new URL('../contracts/changes/journal.json', import.meta.url), 'utf8'));
  const record = journal.records.find((one) => one.id === RECORD);
  assert.ok(record, 'the journal records the transition');
  assert.equal(record.stage, 'compat');
  assert.equal(record.deprecated_on, DEPRECATED_ON);
  assert.equal(record.remove_after, UNTIL);
  assert.deepEqual(record.items.map(({component}) => component), ['simai.dataview-port']);
  const after = edition('1.18.0');
  assert.equal(after.compatibility.deprecated['data.saved_filters without the capability saved-filters'].read_until, record.remove_after);
  assert.match(after.compatibility.deprecated['data.saved_filters without the capability saved-filters'].instead, new RegExp(RECORD, 'u'));
  assert.doesNotMatch(JSON.stringify(after), /2027-03-31/u, 'no other end date is left');
});

test('dataview-port 1.18.0: saved filter ids are compared as strings', () => {
  const after = edition('1.18.0');
  assert.match(after.data.saved_filters.schema.items.properties.id.description, /Compare ids as strings/u);
  for (const name of FILTER_INTENTS.filter((one) => one !== 'filter.save')) {
    assert.match(after.intents[name].payload.properties.id.description, /compared as a string/u, name);
  }
  assert.match(after.data.echo.schema.properties.saved_filter.description, /as a string/u);
  assert.ok(after.compatibility.recheck.some((line) => line.startsWith('saved filter ids are compared as strings')));
});
