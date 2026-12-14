import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import net from 'node:net';
import {dirname, join, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

// The dataview bridge of SF.Data (src/core/js/data/bridges/dataview-port.mjs;
// SIMAI Framework Data Format sf.data 1.0, SPEC §15; migration plan step D1,
// read slice) and the base action connect-data (src/core/js/data/action.mjs,
// smart-base.js).
//
// 1. The released port's own conformance kit
//    (src/core/contracts/ports/simai.dataview-port/1.17.0/kit, every case of
//    its manifest) is run against the bridge: each case's `given` becomes an
//    in-page sf.data source behind functionTransport, its `when` is raised on
//    the bridge, its `then` is checked, and every answer and data member is
//    validated against the port's own schemas. A case whose capability the
//    read slice does not announce, and every intent of the write slice, must
//    be answered as the contract answers a capability the host does not
//    provide: unavailable, capability-not-provided, nothing sent.
// 2. The read rules over an in-page server: island first read, late answers
//    dropped, stale on unavailable, offset and cursor pages, count, filters.
// 3. The same over HTTP against the reference mock of the standard
//    (ui-control control/standards/backend-data/mock/server.py): set
//    SF_DATA_MOCK=<path to server.py>; a sibling ui-control checkout is found
//    by itself. Without it those tests are skipped and say so.
// 4. connect-data: the Smart base reaches the client only through SF.Data.
//
// With UI_CORE_ROOT=<ui root> the contract read here is checked byte-equal to
// the released one in distr/ (bridges are written against the released
// contract, plan conflict 4).

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const {createDataClient, functionTransport, httpTransport} = await import('../src/core/js/data/client.mjs');
const {requestKey} = await import('../src/core/js/data/keys.mjs');
const {createDataViewPort, PORT_ID, PORT_VERSION, READ_INTENTS} = await import('../src/core/js/data/bridges/dataview-port.mjs');
const {installDataModule, DATA_MEMBERS} = await import('../src/core/js/data/index.mjs');
const {installData} = await import('../src/core/js/data/install.mjs');
const {DATA_WAIT, DATA_WAITING, connectDataAction, dataOf} = await import('../src/core/js/data/action.mjs');

const CONTRACT_DIR = join(root, 'src/core/contracts/ports/simai.dataview-port', PORT_VERSION);
const PORT = JSON.parse(readFileSync(join(CONTRACT_DIR, 'port.json'), 'utf8'));
const KIT = JSON.parse(readFileSync(join(CONTRACT_DIR, 'kit/manifest.json'), 'utf8'));
const CASES = KIT.cases.map((id) => JSON.parse(readFileSync(join(CONTRACT_DIR, 'kit/cases', `${id}.json`), 'utf8')));

const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const copy = (value) => JSON.parse(JSON.stringify(value));

// ------------------------------------------------------------------ the port's schemas

// The subset of JSON Schema the port contract uses.
function validate(value, schema, path = '$', problems = []) {
  if (!schema || typeof schema !== 'object') return problems;
  const types = schema.type === undefined ? null : [].concat(schema.type);
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
  if (types && !types.some((t) => t === typeOf(value) || (t === 'number' && typeof value === 'number'))) {
    problems.push(`${path}: type ${typeOf(value)} is not ${types.join('|')}`);
    return problems;
  }
  if (schema.enum && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) problems.push(`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) problems.push(`${path}: not ${schema.const}`);
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) problems.push(`${path}: below ${schema.minimum}`);
  if (typeof value === 'string' && schema.minLength !== undefined && value.length < schema.minLength) problems.push(`${path}: shorter than ${schema.minLength}`);
  if (Array.isArray(value)) {
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) problems.push(`${path}: items repeat`);
    value.forEach((item, index) => validate(item, schema.items, `${path}[${index}]`, problems));
  } else if (value && typeof value === 'object') {
    for (const key of schema.required ?? []) if (!(key in value)) problems.push(`${path}: ${key} required`);
    for (const [key, item] of Object.entries(value)) {
      if (schema.properties?.[key]) validate(item, schema.properties[key], `${path}.${key}`, problems);
      else if (schema.additionalProperties === false) problems.push(`${path}.${key}: not allowed`);
    }
  }
  return problems;
}

/** Every answer against the port's answer schema, its data against the data schemas and the intent's answer_data. */
function conforms(intent, answer) {
  const problems = validate(answer, PORT.answer.schema, 'answer');
  if (answer.data) {
    validate(answer.data, PORT.intents[intent]?.answer_data, 'data', problems);
    for (const [key, value] of Object.entries(answer.data)) if (PORT.data[key]) validate(value, PORT.data[key].schema, `data.${key}`, problems);
  }
  assert.deepEqual(problems, [], `${intent}: the answer conforms to port ${PORT_VERSION}`);
}

/** `then.echo_must_include`: objects by subset, arrays and scalars exactly. */
function includes(actual, expected, path = 'echo') {
  if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
    assert.ok(actual && typeof actual === 'object', `${path}: an object`);
    for (const [key, value] of Object.entries(expected)) includes(actual[key], value, `${path}.${key}`);
    return;
  }
  assert.deepEqual(actual, expected, path);
}

// ------------------------------------------------------------------ an in-page source from a kit case

const PROPERTY_TO_TYPE = {string: 'string', text: 'text', integer: 'integer', number: 'number', date: 'date', datetime: 'datetime', boolean: 'boolean', choice: 'enum', record: 'ref', file: 'file', color: 'string'};

// One sf.data source `items` in the state a kit case's `given` describes.
// What the case does not name is this host's own choice (kit README).
function kitServer(given = {}) {
  const caps = given.capabilities ?? [];
  const records = (given.records ?? [{id: 1, revision: 'r1'}]).map((record) => {
    const out = {...copy(record), id: String(record.id), revision: String(record.revision ?? 'r1')};
    delete out.actions;
    return out;
  });
  const fields = {};
  const viewColumns = [];
  for (const column of given.columns ?? []) {
    fields[column.key] = {type: PROPERTY_TO_TYPE[column.property_type] ?? 'string', label: column.label ?? column.key,
      ...(column.options ? {enum: column.options.map((option) => ({value: option.value, label: option.label}))} : {})};
    viewColumns.push({field: column.key, ...(column.role ? {role: column.role} : {}), ...(column.list ? {list: column.list} : {})});
  }
  for (const [key, place] of Object.entries(given.stored_list_places ?? {})) {
    fields[key] ??= {type: 'string', label: key};
    viewColumns.push({field: key, list: place, ...(place === 'title' ? {role: 'title'} : {})});
  }
  const typeOfValue = (v) => (typeof v === 'boolean' ? 'boolean' : typeof v === 'number' ? 'number' : v && typeof v === 'object' ? 'object' : 'string');
  for (const record of records) for (const [key, value] of Object.entries(record)) if (!['id', 'revision', 'parent', 'has_children'].includes(key)) fields[key] ??= {type: typeOfValue(value), label: key};
  // A case that names no filters leaves them to this host: it filters by status.
  const supported = given.filters_supported ?? ['status'];
  for (const key of supported) fields[key] ??= {type: 'string', label: key};
  fields.name ??= {type: 'string', label: 'Name'};
  const paging = given.counts === false ? ['cursor'] : ['offset'];
  const extensions = ['view', ...(caps.includes('count-on-request') ? ['count'] : [])];
  const entry = {
    label: 'Items', schema: {revision: 's1', fields},
    filter: Object.fromEntries(supported.map((key) => [key, ['eq', 'in']])),
    // A board (kit view-switch-reports-dropped) does not sort.
    sort: given.switch_to === 'board' ? [] : Object.keys(fields),
    search: true, paging, max_page_size: 100, extensions,
  };
  const server = {
    calls: [], hold: null, entry,
    async handle(message) {
      server.calls.push(message);
      if (server.hold) await server.hold(message);
      if (given.store === 'slow') await tick(15);
      const base = {format: 'sf.data/1.0', sequence: message.sequence};
      if (given.store === 'down') return {...base, answer: 'unavailable', reason: 'temporarily-unavailable', retry_after: 5};
      if (message.op === 'describe') return {...base, answer: 'applied', formats: ['1.0'], extensions, sources: {items: entry}};
      const q = message.query ?? {};
      const echo = {};
      if (q.search) echo.search = q.search;
      const filter = (q.filter ?? []).filter((condition) => (entry.filter[condition.field] ?? []).includes(condition.op));
      if (filter.length) echo.filter = filter;
      const last = q.sort?.at(-1)?.dir ?? 'asc';
      echo.sort = [...(q.sort ?? []), {field: 'id', dir: last, default: true}];
      if (message.op === 'count') return {...base, answer: 'applied', page: {total: records.length, total_exact: true}, echo};
      if (message.op !== 'read') return {...base, answer: 'refused', reason: 'request-invalid'};
      const size = q.page?.size ?? 20;
      const page = {size};
      let rows = records;
      if (paging.includes('offset')) {
        const number = q.page?.number ?? 1;
        Object.assign(page, {number, total: records.length, has_more: number * size < records.length});
        rows = records.slice((number - 1) * size, number * size);
        echo.page = {size, number};
      } else {
        page.has_more = given.has_next === true;
        if (page.has_more) page.next = 'c2';
        echo.page = {size, ...(q.page?.after ? {after: q.page.after} : {})};
      }
      const answer = {...base, answer: 'applied', locale: 'en', records: copy(rows), page, echo,
        cache: {key: 'sd1:x', tags: ['src:items'], scope: 'private'}};
      if (message.known_schema !== 's1') answer.schema = entry.schema;
      if (viewColumns.length) answer.view = {columns: viewColumns};
      return answer;
    },
  };
  return server;
}

const clientOver = (server, options = {}) => createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: options.root ?? {}, ...options});
const portOver = (server, options = {}) => createDataViewPort({client: clientOver(server, options), source: options.source ?? 'items', host: options.host ?? null, paging: options.paging ?? 'auto'});

// ------------------------------------------------------------------ 1. the released kit

test('the contract read is the released one: port 1.17.0, kit of 57 cases (and byte-equal to UI_CORE_ROOT when given)', () => {
  assert.equal(PORT.version, '1.17.0');
  assert.equal(PORT.port ?? PORT.id ?? PORT_ID, PORT_ID);
  assert.equal(KIT.version, '1.17.0');
  assert.equal(CASES.length, 57);
  const distr = process.env.UI_CORE_ROOT ? resolve(process.env.UI_CORE_ROOT, 'distr/core/contracts/ports/simai.dataview-port', PORT_VERSION) : null;
  if (distr && existsSync(distr)) {
    const files = (dir, prefix = '') => readdirSync(join(dir, prefix), {withFileTypes: true})
      .flatMap((item) => (item.isDirectory() ? files(dir, join(prefix, item.name)) : [join(prefix, item.name)]));
    for (const file of files(CONTRACT_DIR)) assert.equal(readFileSync(join(distr, file), 'utf8'), readFileSync(join(CONTRACT_DIR, file), 'utf8'), `${file} equals the release`);
  }
});

const WRITE_INTENTS = Object.keys(PORT.intents).filter((intent) => !READ_INTENTS.includes(intent));

test('the released kit, every case: read cases conform, unannounced capabilities and the write slice are answered capability-not-provided', async () => {
  const tally = {run: [], notAnnounced: [], writeSlice: []};
  for (const kase of CASES) {
    const server = kitServer(kase.given);
    const port = portOver(server);
    await port.ready;
    const intent = kase.when.intent;
    const announced = kase.capability === null || port.capabilities.includes(kase.capability);
    if (!READ_INTENTS.includes(intent) || !announced) {
      // Never offered by this host; raised anyway, answered honestly and nothing sent.
      if (kase.capability) assert.ok(!port.capabilities.includes(kase.capability) || READ_INTENTS.includes(intent), `${kase.id}: ${kase.capability} is not announced`);
      const sent = server.calls.length;
      const answer = await port.raise(intent, copy(kase.when.payload));
      if (READ_INTENTS.includes(intent) && intent === 'query.change') {
        // A read case of a capability the read slice does not announce
        // (row-actions, tree, personal-preferences): the read is served, the
        // capability's own data is not invented.
        assert.equal(answer.answer, 'applied', kase.id);
        for (const key of ['row_actions', 'tree', 'preferences']) assert.equal(answer.data[key], undefined, `${kase.id}: no ${key}`);
        assert.ok(answer.data.records.every((record) => record.actions.length === 0), `${kase.id}: no record actions in the read slice`);
        conforms(intent, answer);
        tally.notAnnounced.push(kase.id);
        continue;
      }
      assert.deepEqual(answer, {answer: 'unavailable', reason: 'capability-not-provided'}, kase.id);
      assert.equal(server.calls.length, sent, `${kase.id}: nothing sent`);
      conforms(intent, answer);
      (READ_INTENTS.includes(intent) ? tally.notAnnounced : tally.writeSlice).push(kase.id);
      continue;
    }
    let answer;
    if (kase.given.in_flight) {
      // Two requests in flight; the older one's answer arrives last.
      const [older, newer] = kase.given.in_flight;
      let release;
      const gate = new Promise((done) => { release = done; });
      server.hold = async (message) => { if (message.op === 'read' && message.query?.page?.number === undefined) await gate; };
      const first = port.raise(intent, {sequence: older, query: {...kase.when.payload.query, page: 1}});
      await tick(1);
      const second = port.raise(intent, copy(kase.when.payload));
      answer = await second;
      release();
      const dropped = await first;
      assert.equal(kase.when.payload.sequence, newer);
      assert.notEqual(dropped.answer, 'applied', `${kase.id}: the older answer is never shown`);
      assert.equal(dropped.sequence, older);
      conforms(intent, dropped);
    } else {
      answer = await port.raise(intent, copy(kase.when.payload));
    }
    const then = kase.then;
    assert.equal(answer.answer, then.answer, `${kase.id}: answer`);
    for (const key of then.answer_must_include ?? []) assert.ok(key in answer, `${kase.id}: answer carries ${key}`);
    for (const key of then.data_must_include ?? []) assert.ok(answer.data && key in answer.data, `${kase.id}: data carries ${key}`);
    if ('sequence' in (kase.when.payload ?? {})) assert.equal(answer.sequence, kase.when.payload.sequence, `${kase.id}: the request's sequence`);
    if (then.echo_must_equal) {
      for (const [key, value] of Object.entries(then.echo_must_equal)) assert.deepEqual(answer.data.echo[key], value, `${kase.id}: echo.${key}`);
      assert.deepEqual(answer.data.echo.filters_chosen, kase.when.payload.query.filters ?? {}, `${kase.id}: filters_chosen is what was asked`);
      assert.deepEqual(answer.data.echo.filters_rejected, [], `${kase.id}: nothing rejected`);
    }
    if (then.echo_must_include) includes(answer.data.echo, then.echo_must_include);
    conforms(intent, answer);
    tally.run.push(kase.id);
  }
  assert.equal(tally.run.length + tally.notAnnounced.length + tally.writeSlice.length, 57);
  assert.deepEqual(tally.run.sort(), [
    'columns-list-place-is-one-of-five', 'columns-name-the-title-role', 'columns-name-their-list-place', 'columns-name-what-they-hold',
    'count-on-request-answers-the-number', 'count-without-the-capability-is-not-offered', 'data-states-declared',
    'query-answer-names-its-sequence', 'query-echoes-applied', 'query-rejects-unknown-filter', 'query-stale-sequence-dropped',
    'query-unavailable-is-honest', 'query-without-total-carries-has-next', 'view-switch-reports-dropped',
  ].filter((id) => id !== 'count-without-the-capability-is-not-offered'));
  assert.deepEqual(tally.notAnnounced.sort(), ['count-without-the-capability-is-not-offered', 'preferences-come-with-the-first-answer', 'records-carry-permissions',
    'row-actions-are-labelled-and-grouped', 'tree-flat-plane-is-a-list', 'tree-nodes-name-their-icon', 'tree-search-is-flattened']);
  assert.equal(tally.writeSlice.length, 57 - 13 - 7);
});

// ------------------------------------------------------------------ 2. the read rules, in page

// 7 orders with a money total, an enum status, a created_at date; offset and cursor.
function ordersServer({paging = ['offset', 'cursor'], extensions = ['count', 'view'], rows = 7} = {}) {
  const records = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', number: `A-${i + 1}`, status: i % 2 ? 'paid' : 'new',
    total: {amount: `${100 + i}.50`, currency: 'RUB'}, created_at: `2026-11-0${i + 1}`, note: i === 0 ? null : 'x'}));
  const entry = {
    label: 'Orders',
    schema: {revision: 's1', fields: {
      number: {type: 'string', label: 'Number'},
      status: {type: 'enum', label: 'Status', enum: [{value: 'new', label: 'New', tone: 'info'}, {value: 'paid', label: 'Paid', tone: 'danger'}, {value: 'x', tone: 'x-odd'}]},
      total: {type: 'money', label: 'Total'}, created_at: {type: 'date', label: 'Created'}, note: {type: 'text', label: 'Note', nullable: true},
      slot: {type: 'time', label: 'Slot'}, body: {type: 'html', label: 'Body'},
    }},
    filter: {status: ['eq', 'in'], created_at: ['between', 'preset'], number: ['starts']},
    presets: {created_at: [{id: 'today', label: 'Today'}, {id: 'last-month', label: 'Last month'}]},
    sort: ['number', 'created_at'], search: true, paging, max_page_size: 50, extensions,
  };
  const server = {
    calls: [], hold: null, down: false, records, entry, cursorEpoch: 'e1',
    reads: () => server.calls.filter((message) => message.op === 'read'),
    async handle(message) {
      server.calls.push(message);
      if (server.hold) await server.hold(message);
      const base = {format: 'sf.data/1.0', ...(message.sequence !== undefined ? {sequence: message.sequence} : {})};
      if (server.down) return {...base, answer: 'unavailable', reason: 'temporarily-unavailable', retry_after: 3};
      if (message.op === 'describe') return {...base, answer: 'applied', formats: ['1.0'], extensions, sources: {orders: entry}};
      const q = message.query ?? {};
      let list = records.filter((row) => (q.filter ?? []).every((c) => (c.op === 'in' ? c.value.includes(row[c.field])
        : c.op === 'eq' ? row[c.field] === c.value : c.op === 'starts' ? String(row[c.field]).startsWith(c.value)
          : c.op === 'between' ? row[c.field] >= c.value[0] && row[c.field] <= c.value[1] : c.op === 'preset' ? c.value === 'today' && row.id === '3' : true)));
      if (q.search) list = list.filter((row) => row.number.includes(q.search));
      for (const s of [...(q.sort ?? [])].reverse()) list = [...list].sort((a, b) => (a[s.field] < b[s.field] ? -1 : a[s.field] > b[s.field] ? 1 : 0) * (s.dir === 'desc' ? -1 : 1));
      const echo = {...(q.search ? {search: q.search} : {}), ...(q.filter?.length ? {filter: q.filter} : {}),
        sort: [...(q.sort ?? [{field: 'created_at', dir: 'desc', default: true}]), {field: 'id', dir: 'asc', default: true}]};
      if (message.op === 'count') return {...base, answer: 'applied', page: {total: list.length, total_exact: true}, echo};
      const size = q.page?.size ?? 20;
      const page = {size};
      let start = 0;
      if (q.page?.after) {
        const [epoch, at] = q.page.after.split(':');
        if (epoch !== server.cursorEpoch) return {...base, answer: 'refused', reason: 'cursor-invalid'};
        start = Number(at);
      } else if (q.page?.number) start = (q.page.number - 1) * size;
      // A page without a number or a cursor is read in the first listed mode (§6.4).
      const offset = q.page?.number !== undefined || (!q.page?.after && paging[0] === 'offset');
      page.has_more = start + size < list.length;
      if (offset) Object.assign(page, {number: start / size + 1, total: list.length});
      else if (page.has_more) page.next = `${server.cursorEpoch}:${start + size}`;
      echo.page = {size, ...(offset ? {number: start / size + 1} : {}), ...(q.page?.after ? {after: q.page.after} : {})};
      const answer = {...base, answer: 'applied', locale: 'ru', records: copy(list.slice(start, start + size)), page, echo,
        view: {columns: [{field: 'number', role: 'title', list: 'title'}, {field: 'status', list: 'status'}, {field: 'total', list: 'badge'}, {field: 'created_at'}, {field: 'slot'}, {field: 'body'}, {field: 'gone'}]},
        cache: {key: 'sd1:x', tags: ['src:orders'], scope: 'private'}};
      if (message.known_schema !== 's1') answer.schema = entry.schema;
      return answer;
    },
  };
  return server;
}

const view = (sequence, query = {}) => ({sequence, query: {page: 1, per_page: 2, ...query}});

// A host element with the island of its first read as its child.
function hostWith(island) {
  const script = {localName: 'script', type: 'application/json', textContent: JSON.stringify(island),
    attrs: new Map([['type', 'application/json'], ['data-sf-data', '']]),
    hasAttribute(name) { return this.attrs.has(name); }, getAttribute(name) { return this.attrs.get(name) ?? null; }};
  return {localName: 'sf-view', children: [script], getAttribute: () => null, ownerDocument: {getElementById: () => null, querySelector: () => null}};
}

test('offset pages: page n is page.number n; total, echo and sort as the person chose them; columns in the port vocabulary', async () => {
  const server = ordersServer();
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  assert.equal(port.port, 'simai.dataview-port');
  assert.equal(port.version, '1.17.0');
  assert.deepEqual(port.capabilities, ['count-on-request']);
  assert.equal(port.mode, 'offset');
  const first = await port.raise('query.change', view(1, {sort: [{key: 'number', direction: 'desc'}, {key: 'secret', direction: 'asc'}]}));
  conforms('query.change', first);
  assert.equal(first.sequence, 1);
  assert.equal(first.data.total, 7);
  assert.equal(first.data.has_next, undefined);
  assert.deepEqual(first.data.records.map((r) => r.id), ['7', '6']);
  assert.deepEqual(server.reads().at(-1).query, {sort: [{field: 'number', dir: 'desc'}], page: {size: 2}}, 'page 1 has no number; an unsortable key is not sent');
  assert.deepEqual(first.data.echo.sort, [{key: 'number', direction: 'desc'}], 'keys the server added (default: true) are not the person\'s');
  const unsorted = await port.raise('query.change', view(9));
  assert.deepEqual(server.reads().at(-1).query.sort, undefined);
  assert.deepEqual(unsorted.data.echo.sort, [], 'the source\'s default sort (created_at, default: true) is not shown as chosen (V5)');
  const third = await port.raise('query.change', view(2, {page: 3, sort: [{key: 'number', direction: 'desc'}]}));
  assert.deepEqual(server.reads().at(-1).query.page, {size: 2, number: 3});
  assert.deepEqual(third.data.records.map((r) => r.id), ['3', '2']);
  assert.equal(third.data.echo.page, 3);
  assert.equal(third.data.echo.per_page, 2);
  // Columns: the view stream's order, enum options with the badge scheme,
  // money as number (the View's numeric cell asks formatFieldValue first:
  // desk return R1), time / html without a port word, list places of the five only.
  const byKey = Object.fromEntries(third.data.columns.map((column) => [column.key, column]));
  assert.deepEqual(Object.keys(byKey), ['number', 'status', 'total', 'created_at', 'slot', 'body']);
  assert.equal(byKey.number.role, 'title');
  assert.equal(byKey.number.list, 'title');
  assert.equal(byKey.status.list, 'status');
  assert.equal(byKey.total.list, undefined, 'badge is not a list place');
  assert.deepEqual(byKey.status.options.map((o) => o.scheme), ['info', 'error', 'neutral']);
  assert.equal(byKey.total.property_type, 'number', 'money is drawn by a typed cell, which asks formatFieldValue');
  for (const key of ['slot', 'body']) assert.equal(byKey[key].property_type, undefined, `${key}: no port word`);
  assert.equal(byKey.created_at.property_type, 'date');
  // Values the port has no renderer for are drawn by formatFieldValue.
  assert.match(port.formatFieldValue({key: 'total'}, {amount: '1234567.50', currency: 'RUB'}), /^1\s234\s567,50\s₽$/u);
  assert.equal(port.formatFieldValue({key: 'note'}, null), '—');
  assert.equal(port.formatFieldValue({key: 'number'}, 'A-1'), undefined);
});

test('cursor pages: page n is walked to from the last cursor known, then read from its cursor; cursor-invalid walks again once', async () => {
  const server = ordersServer({paging: ['cursor']});
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  assert.equal(port.mode, 'cursor');
  const third = await port.raise('query.change', view(1, {page: 3}));
  conforms('query.change', third);
  assert.deepEqual(third.data.records.map((r) => r.id), ['5', '6']);
  assert.equal(third.data.total, undefined, 'no total in cursor mode');
  assert.equal(third.data.has_next, true);
  assert.equal(third.data.echo.page, 3);
  assert.deepEqual(server.reads().map((m) => m.query.page), [{size: 2}, {size: 2, after: 'e1:2'}, {size: 2, after: 'e1:4'}]);
  server.calls.length = 0;
  const second = await port.raise('query.change', view(2, {page: 2}));
  assert.deepEqual(second.data.records.map((r) => r.id), ['3', '4']);
  assert.deepEqual(server.reads().map((m) => m.query.page), [{size: 2, after: 'e1:2'}], 'a known cursor: one read');
  // The server no longer takes the cursors it gave: forgotten, walked again.
  server.cursorEpoch = 'e2';
  server.calls.length = 0;
  const again = await port.raise('query.change', view(3, {page: 2}));
  assert.equal(again.answer, 'applied');
  assert.deepEqual(again.data.records.map((r) => r.id), ['3', '4']);
  assert.deepEqual(server.reads().map((m) => m.query.page), [{size: 2, after: 'e1:2'}, {size: 2}, {size: 2, after: 'e2:2'}]);
  // Past the end: the last page there is, named by its own number.
  const past = await port.raise('query.change', view(4, {page: 9}));
  assert.deepEqual(past.data.records.map((r) => r.id), ['7']);
  assert.equal(past.data.echo.page, 4);
  assert.equal(past.data.has_next, false);
});

test('filters: both forms of the view, presets the source lists, typed values; what describe does not list is rejected, never sent', async () => {
  const server = ordersServer();
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  const answer = await port.raise('query.change', view(1, {per_page: 10, search: 'A-', filters: {
    status: ['new'], number: {operator: 'startsWith', value: 'A-'}, created_at: {operator: 'today'},
    note: ['x'], secret: {operator: 'eq', value: 1}, any: {operator: 'any'}, empty: [],
  }}));
  conforms('query.change', answer);
  assert.deepEqual(server.reads().at(-1).query.filter, [
    {field: 'status', op: 'eq', value: 'new'}, {field: 'number', op: 'starts', value: 'A-'}, {field: 'created_at', op: 'preset', value: 'today'},
  ]);
  assert.deepEqual(answer.data.echo.filters_rejected, ['note', 'secret']);
  assert.deepEqual(Object.keys(answer.data.echo.filters), ['status', 'number', 'created_at']);
  assert.equal(answer.data.echo.search, 'A-');
  assert.deepEqual(answer.data.records.map((r) => r.id), ['3']);
  const range = await port.raise('query.change', view(2, {filters: {created_at: {operator: 'between', from: '2026-11-02', to: '2026-11-04'}, status: {operator: 'in', values: ['new', 'paid']}}}));
  assert.deepEqual(server.reads().at(-1).query.filter.map((c) => [c.field, c.op]), [['created_at', 'between'], ['status', 'in']]);
  assert.equal(range.data.total, 3);
  // A preset the source does not list is rejected (V3).
  const month = await port.raise('query.change', view(3, {filters: {created_at: {operator: 'month'}}}));
  assert.deepEqual(month.data.echo.filters_rejected, ['created_at']);
  assert.equal(server.reads().at(-1).query.filter, undefined);
  // The filter bar offers only what describe lists, in the view's words.
  const bar = Object.fromEntries(port.filterFields().map((f) => [f.key, f.filter]));
  assert.deepEqual(Object.keys(bar), ['status', 'created_at', 'number']);
  assert.deepEqual(bar.created_at.operators, ['between', 'today']);
  assert.deepEqual(bar.number.operators, ['startsWith']);
});

test('the island the host references answers the first read: describe and records without a round trip (§14, A8)', async () => {
  const server = ordersServer();
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', locale: 'ru', query: {page: {size: 2}}};
  const printed = await server.handle({...request, sequence: 1});
  server.calls.length = 0;
  const host = hostWith({request_key: await requestKey(request), request, response: printed, describe: {sources: {orders: server.entry}}});
  const port = createDataViewPort({client: clientOver(server), source: 'orders', host, locale: 'ru'});
  await port.ready;
  const first = await port.raise('query.change', view(5));
  assert.equal(first.answer, 'applied');
  assert.equal(first.sequence, 5);
  assert.deepEqual(first.data.records.map((r) => r.id), ['1', '2']);
  assert.equal(server.calls.length, 0, 'nothing sent: describe and the first portion came from the island');
  assert.equal(port.binding.client.stats.fromIsland, 1);
  // Taken once: the same read again is sent.
  await port.raise('query.change', view(6));
  assert.equal(server.reads().length, 1);
});

test('a late answer is never shown: the newer query.change wins whichever answer arrives last (§5.9)', async () => {
  const server = ordersServer();
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  let release;
  const gate = new Promise((done) => { release = done; });
  server.hold = async (message) => { if (message.query?.search === 'slow') await gate; };
  const older = port.raise('query.change', view(1, {search: 'slow'}));
  await tick(1);
  const newer = await port.raise('query.change', view(2, {search: 'A-7'}));
  release();
  const late = await older;
  assert.deepEqual(newer.data.records.map((r) => r.id), ['7']);
  assert.deepEqual({answer: late.answer, sequence: late.sequence}, {answer: 'unavailable', sequence: 1});
  assert.equal(late.data, undefined, 'no data from the superseded request');
  assert.deepEqual(port.binding.records.map((r) => r.id), ['7'], 'what is shown is the newer answer');
  // A cursor walk stops when a newer query.change starts.
  const walkServer = ordersServer({paging: ['cursor']});
  const walker = portOver(walkServer, {source: 'orders'});
  await walker.ready;
  let open;
  const held = new Promise((done) => { open = done; });
  walkServer.hold = async (message) => { if (message.query?.page?.after === 'e1:2') await held; };
  const deep = walker.raise('query.change', view(1, {page: 3}));
  await tick(1);
  const fresh = walker.raise('query.change', view(2, {search: 'A-1'}));
  open();
  assert.equal((await deep).answer, 'unavailable');
  assert.deepEqual((await fresh).data.records.map((r) => r.id), ['1']);
  assert.ok(!walkServer.reads().some((m) => m.query?.page?.after === 'e1:4'), 'the walk sent nothing after the newer request started');
  // The newer request has started but not sent yet when a walk step is
  // answered: the walk stops there, or its next step would outrun the newer
  // request and make the newer answer the late one.
  const stepServer = ordersServer({paging: ['cursor']});
  const real = clientOver(stepServer).bind({source: 'orders'});
  let sendNewer;
  const newerHeld = new Promise((done) => { sendNewer = done; });
  const slowStart = Object.create(real);
  slowStart.read = async (query) => { if (query.search) await newerHeld; return real.read(query); };
  const stepper = createDataViewPort({binding: slowStart});
  await stepper.ready;
  let answerStep;
  const stepHeld = new Promise((done) => { answerStep = done; });
  stepServer.hold = async (message) => { if (message.query?.page?.after === 'e1:2') await stepHeld; };
  const walking = stepper.raise('query.change', view(1, {page: 3}));
  await tick(1);
  const starting = stepper.raise('query.change', view(2, {search: 'A-1'}));
  await tick(1);
  answerStep();
  assert.equal((await walking).answer, 'unavailable');
  sendNewer();
  assert.deepEqual((await starting).data.records.map((r) => r.id), ['1']);
  assert.ok(!stepServer.reads().some((m) => m.query?.page?.after === 'e1:4'), 'no step after the newer request started');
});

test('unavailable keeps the last confirmed data, labelled stale; the view is told, total is not reset; retry reads again', async () => {
  const server = ordersServer();
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  const shown = await port.raise('query.change', view(1));
  assert.equal(port.stale, null);
  server.down = true;
  const failed = await port.raise('query.change', view(2, {page: 2}));
  conforms('query.change', failed);
  assert.deepEqual(failed, {answer: 'unavailable', reason: 'temporarily-unavailable', sequence: 2});
  assert.equal(port.binding.status, 'stale');
  assert.deepEqual(port.stale.reason, 'temporarily-unavailable');
  assert.equal(port.stale.retry_after, 3);
  assert.deepEqual(port.binding.records.map((r) => r.id), shown.data.records.map((r) => r.id), 'the last confirmed records are kept');
  server.down = false;
  const again = await port.raise('query.change', view(3, {page: 2}));
  assert.equal(again.answer, 'applied');
  assert.equal(port.stale, null);
  // A transport failure is unavailable too, never success.
  const broken = createDataViewPort({client: createDataClient({transport: async () => { throw new Error('offline'); }, root: {}}), source: 'orders'});
  await broken.ready;
  assert.deepEqual(broken.capabilities, []);
  assert.deepEqual(await broken.raise('query.change', view(1)), {answer: 'unavailable', reason: 'transport-failed', sequence: 1});
});

test('query.count: count with the query and no page; offered only with the count extension', async () => {
  const server = ordersServer();
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  const counted = await port.raise('query.count', {query: {search: '', filters: {status: ['paid']}}, reason: 'total'});
  conforms('query.count', counted);
  assert.deepEqual(counted, {answer: 'applied', data: {total: 3}});
  const message = server.calls.find((m) => m.op === 'count');
  assert.deepEqual(message.query, {filter: [{field: 'status', op: 'eq', value: 'paid'}]});
  assert.equal(typeof message.sequence, 'number', 'count carries its own sequence (§5.9)');
  const without = ordersServer({extensions: ['view']});
  const plain = portOver(without, {source: 'orders'});
  await plain.ready;
  assert.deepEqual(plain.capabilities, []);
  assert.deepEqual(await plain.raise('query.count', {query: {}}), {answer: 'unavailable', reason: 'capability-not-provided'});
  assert.equal(without.calls.filter((m) => m.op === 'count').length, 0);
});

test('the write slice is not in this block: every other intent of 1.17.0 is unavailable capability-not-provided, nothing sent', async () => {
  const server = ordersServer();
  const port = portOver(server, {source: 'orders'});
  await port.ready;
  await port.raise('query.change', view(1));
  const sent = server.calls.length;
  assert.equal(WRITE_INTENTS.length, 18);
  for (const intent of WRITE_INTENTS) {
    const payload = intent === 'record.set' ? {record_id: '1', key: 'status', value: 'paid', revision: 'r1'}
      : intent.startsWith('bulk.') || intent.startsWith('record.') ? {action_id: 'archive', record_ids: ['1']} : {};
    assert.deepEqual(await port.raise(intent, payload), {answer: 'unavailable', reason: 'capability-not-provided'}, intent);
  }
  assert.equal(server.calls.length, sent, 'no write, action or settings request left');
  for (const capability of Object.keys(PORT.capabilities)) if (capability !== 'count-on-request') assert.ok(!port.capabilities.includes(capability), capability);
  assert.ok(port.binding.records.length && port.binding.records.every((record) => !('actions' in record) || record.actions.length === 0));
  assert.equal(port.binding.client.stats.bridge[PORT_ID], 1 + WRITE_INTENTS.length);
});

// ------------------------------------------------------------------ 3. over HTTP, the reference mock

// The reference mock ships in Core with the standard (plan G1), so the bridge
// runs over HTTP wherever python3 is there; SF_DATA_MOCK points at another copy.
function findMock() {
  const candidates = [
    process.env.SF_DATA_MOCK,
    resolve(root, 'src/core/contracts/data/sf.data/1.0/mock/server.py'),
    resolve(root, '../ui-control/control/standards/backend-data/mock/server.py'),
  ].filter(Boolean);
  return candidates.find((path) => existsSync(path)) ?? null;
}
const PYTHON = spawnSync('python3', ['--version']).status === 0;
const MOCK = PYTHON ? findMock() : null;
const noMock = MOCK ? false : (PYTHON ? 'set SF_DATA_MOCK=<ui-control>/control/standards/backend-data/mock/server.py to run the bridge over HTTP' : 'python3 is not available: the bridge over HTTP needs the reference mock');

async function freePort() {
  return new Promise((done, fail) => {
    const probe = net.createServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const {port} = probe.address();
      probe.close(() => done(port));
    });
  });
}

async function startMock() {
  const port = await freePort();
  const child = spawn('python3', ['-I', '-B', MOCK, '--port', String(port)], {stdio: ['ignore', 'pipe', 'pipe']});
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('mock did not start')), 10000);
    child.stdout.on('data', (chunk) => { if (String(chunk).includes('mock on')) { clearTimeout(timer); done(); } });
    child.once('exit', (code) => { clearTimeout(timer); fail(new Error(`mock exited ${code}`)); });
  });
  const endpoint = `http://127.0.0.1:${port}/data`;
  return {
    endpoint, child,
    // Stops this test's own server by its own PID only.
    stop: () => new Promise((done) => { child.once('exit', done); process.kill(child.pid, 'SIGTERM'); }),
    control: async (message) => (await fetch(endpoint, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({format: 'sf.data/1.0', ...message})})).json(),
  };
}

// A transport over HTTP that records what it sent.
function recording(endpoint) {
  const send = httpTransport(endpoint, {csrf: 'off'});
  const sent = [];
  const transport = async (message, options) => { sent.push(message); return send(message, options); };
  return {sent, transport};
}

test('over HTTP against the reference mock: describe, offset and cursor pages agree, count, presets, island, stale, late', {skip: noMock}, async () => {
  const mock = await startMock();
  try {
    await mock.control({op: 'x-kit-reset'});
    // Offset (numbered) pages of the 25 orders, newest first, size capped at max_page_size 10.
    const {sent, transport} = recording(mock.endpoint);
    const offset = createDataViewPort({client: createDataClient({transport, root: {}}), source: 'orders', locale: 'en', paging: 'offset'});
    await offset.ready;
    assert.deepEqual(offset.capabilities, ['count-on-request']);
    const page3 = await offset.raise('query.change', {sequence: 1, query: {page: 3, per_page: 25, sort: [{key: 'number', direction: 'asc'}]}});
    conforms('query.change', page3);
    assert.equal(page3.data.total, 25);
    assert.equal(page3.data.echo.per_page, 10);
    assert.equal(page3.data.echo.page, 3);
    assert.deepEqual(page3.data.echo.sort, [{key: 'number', direction: 'asc'}]);
    assert.equal(page3.data.records.length, 5);
    assert.deepEqual(sent.filter((m) => m.op === 'read').at(-1).query.page, {size: 10, number: 3});
    // Cursor pages walk to the same records.
    const cursor = createDataViewPort({client: createDataClient({endpoint: mock.endpoint, csrf: 'off', root: {}}), source: 'orders', locale: 'en', paging: 'cursor'});
    await cursor.ready;
    assert.equal(cursor.mode, 'cursor');
    const walked = await cursor.raise('query.change', {sequence: 1, query: {page: 3, per_page: 10, sort: [{key: 'number', direction: 'asc'}]}});
    conforms('query.change', walked);
    assert.deepEqual(walked.data.records.map((r) => r.id), page3.data.records.map((r) => r.id));
    assert.equal(walked.data.has_next, false);
    assert.equal(walked.data.total, undefined);
    // Filters and a preset, echoed by the server; count of the same query.
    const paid = await offset.raise('query.change', {sequence: 2, query: {page: 1, per_page: 10, filters: {status: {operator: 'in', values: ['paid']}, created_at: {operator: 'month'}}}});
    conforms('query.change', paid);
    assert.deepEqual(Object.keys(paid.data.echo.filters), ['status', 'created_at']);
    const byStatus = await offset.raise('query.change', {sequence: 3, query: {page: 1, per_page: 10, filters: {status: ['paid']}}});
    assert.ok(byStatus.data.total > 0);
    const counted = await offset.raise('query.count', {query: {filters: {status: ['paid']}}, reason: 'total'});
    assert.deepEqual(counted, {answer: 'applied', data: {total: byStatus.data.total}});
    assert.deepEqual(sent.filter((m) => m.op === 'read').at(-1).query.page, {size: 10, number: 1}, 'orders read cursor first: an offset page 1 names its number');
    // An island printed by the server answers the first read; nothing is sent.
    // The printed first page is the source's first mode (cursor for orders),
    // so the port reads in it.
    const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', locale: 'en', query: {page: {size: 10}}};
    const printed = await mock.control({op: 'x-kit-island', request});
    const text = printed.island.replace(/^<script[^>]*>/u, '').replace(/<\/script>$/u, '');
    const island = recording(mock.endpoint);
    const printedPort = createDataViewPort({client: createDataClient({transport: island.transport, root: {}}), source: 'orders', locale: 'en', paging: 'cursor', host: hostWith(JSON.parse(text))});
    await printedPort.ready;
    const first = await printedPort.raise('query.change', {sequence: 1, query: {page: 1, per_page: 10}});
    conforms('query.change', first);
    assert.equal(first.data.records.length, 10);
    assert.deepEqual(island.sent, [], 'describe and the first portion from the island');
    // Stale: the source cannot answer; the last data stays.
    await mock.control({op: 'x-kit-reset', options: {unavailable: ['orders']}});
    const down = await offset.raise('query.change', {sequence: 4, query: {page: 2, per_page: 10}});
    assert.deepEqual({answer: down.answer, reason: down.reason, sequence: down.sequence}, {answer: 'unavailable', reason: 'temporarily-unavailable', sequence: 4});
    assert.equal(offset.stale.retry_after, 5);
    assert.equal(offset.binding.records.length, byStatus.data.records.length);
    await mock.control({op: 'x-kit-reset'});
    // Late: the older request's answer is held back by the transport.
    let release;
    const gate = new Promise((done) => { release = done; });
    const slow = httpTransport(mock.endpoint, {csrf: 'off'});
    const late = createDataViewPort({client: createDataClient({transport: async (m, o) => { if (m.query?.search === 'A-1001') await gate; return slow(m, o); }, root: {}}), source: 'orders', locale: 'en'});
    await late.ready;
    const older = late.raise('query.change', {sequence: 1, query: {page: 1, per_page: 10, search: 'A-1001'}});
    await tick(5);
    const newer = await late.raise('query.change', {sequence: 2, query: {page: 1, per_page: 10, search: 'A-1002'}});
    release();
    assert.equal((await older).answer, 'unavailable');
    assert.deepEqual(newer.data.records.map((r) => r.number), ['A-1002']);
    // The write slice sends nothing to the server.
    const before = sent.length;
    assert.deepEqual(await offset.raise('record.set', {record_id: '1001', key: 'status', value: 'paid', revision: 'r1'}), {answer: 'unavailable', reason: 'capability-not-provided'});
    assert.equal(sent.length, before);
  } finally {
    await mock.stop();
  }
});

// ------------------------------------------------------------------ 4. connect-data on the Smart base

test('connect-data: through SF.Data, loaded on the first call; the binding is kept for the scope; no SF.Data is data-unavailable', async () => {
  class Element {
    constructor() { this.attrs = new Map(); this.heard = []; this.scope = new AbortController(); this.children = []; }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    get sfScope() { return this.scope.signal; }
    onDataConnected(binding, {signal}) { this.heard.push([binding, signal]); }
  }
  assert.deepEqual(await connectDataAction(new Element(), {source: 'orders'}, {}, {wait: 0}), {outcome: 'refused', reason: 'data-unavailable'});
  let loads = 0;
  const win = {addEventListener() {}};
  installData(win, {load: () => { loads += 1; return Promise.resolve({installDataModule}); }});
  assert.equal(win.SF.Data.bridges, undefined, 'the bridge is not in the first-paint path');
  const server = ordersServer();
  const client = clientOver(server);
  const element = new Element();
  const outcome = await connectDataAction(element, {source: 'orders', client}, win);
  assert.equal(outcome.outcome, 'applied');
  assert.equal(loads, 1, 'the chunk core-data is loaded by the first call');
  assert.equal(dataOf(element), outcome.binding);
  assert.equal(element.heard[0][0], outcome.binding);
  assert.equal(element.heard[0][1], element.sfScope);
  assert.equal(win.SF.Data.bridges.dataview, createDataViewPort, 'SF.Data.bridges.dataview after load()');
  assert.equal(DATA_MEMBERS.bridges.dataview, createDataViewPort);
  element.scope.abort();
  assert.equal(dataOf(element), null, 'let go with the scope');
  assert.deepEqual(await connectDataAction(new Element(), {client}, win), {outcome: 'refused', reason: 'no-source'});
  // A chunk that fails to load is data-unavailable, not a thrown error.
  const broken = {addEventListener() {}};
  installData(broken, {load: () => Promise.reject(new Error('chunk'))});
  assert.deepEqual(await connectDataAction(new Element(), {source: 'orders', client}, broken), {outcome: 'refused', reason: 'data-unavailable'});
});

test('connect-data before Core: the action waits for SF.Data, Core\'s installData lets it go on; none in time is data-unavailable', async () => {
  class Element {
    constructor() { this.attrs = new Map(); this.scope = new AbortController(); }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    get sfScope() { return this.scope.signal; }
  }
  const client = clientOver(ordersServer());
  // A bundle connects first (a host put Core last); Core runs 30 ms later.
  const win = {addEventListener() {}};
  const started = Date.now();
  const waiting = connectDataAction(new Element(), {source: 'orders', client}, win);
  assert.equal(win[Symbol.for('simai.sf.data.waiting')].length, 1, 'waits on the shared global');
  await new Promise((done) => setTimeout(done, 30));
  installData(win, {load: () => Promise.resolve({installDataModule})});
  const outcome = await waiting;
  assert.equal(outcome.outcome, 'applied', 'connected once Core installed SF.Data');
  assert.ok(Date.now() - started < 2000, 'went on at install, not at the time limit');
  assert.equal(win[Symbol.for('simai.sf.data.waiting')].length, 0);
  // No Core in time: data-unavailable at the limit, and the waiter is gone.
  const bare = {};
  assert.deepEqual(await connectDataAction(new Element(), {source: 'orders', client}, bare, {wait: 40}), {outcome: 'refused', reason: 'data-unavailable'});
  assert.equal(bare[Symbol.for('simai.sf.data.waiting')].length, 0);
  // Core already there: no wait.
  assert.equal((await connectDataAction(new Element(), {source: 'orders', client}, win, {wait: 0})).outcome, 'applied');
  assert.equal(DATA_WAIT, 10000);
  assert.equal(DATA_WAITING, Symbol.for('simai.sf.data.waiting'));
});

test('the Smart base carries connect-data beside connect-port and takes nothing of the client into first paint', () => {
  const base = readFileSync(join(root, 'src/core/js/smart-base.js'), 'utf8');
  const action = readFileSync(join(root, 'src/core/js/data/action.mjs'), 'utf8');
  const dataImports = [...base.matchAll(/^import[^;]*?from\s+['"](\.\/data\/[^'"]+)['"]/gmu)].map((m) => m[1]);
  assert.deepEqual(dataImports, ['./data/action.mjs'], 'the Smart base imports action.mjs alone from the data client');
  assert.doesNotMatch(action, /^\s*import\b/mu, 'action.mjs imports nothing');
  assert.doesNotMatch(action, /import\(/u, 'and loads nothing itself: SF.Data does');
  assert.match(base, /connectData\(params\) \{\s*return connectDataAction\(this, params\);\s*\}/u);
  assert.match(base, /get sfData\(\) \{\s*return dataOf\(this\);\s*\}/u);
  // connect.mjs keeps one dataOf: the one the base reads.
  assert.match(readFileSync(join(root, 'src/core/js/data/connect.mjs'), 'utf8'), /import \{dataOf\} from '\.\/action\.mjs';/u);
});

test('a closed binding sends nothing: a read, a page more and a count after close answer locally as late', async () => {
  const server = ordersServer();
  const binding = clientOver(server).bind({source: 'orders', query: {page: {size: 2}}});
  await binding.read();
  const sent = server.calls.length;
  binding.close();
  const read = await binding.read();
  const more = await binding.more();
  const count = await binding.count();
  assert.equal(server.calls.length, sent, 'nothing went to the server after close');
  assert.equal(read.late, true);
  assert.equal(read.answer.closed, true);
  assert.equal(read.answer.local, true);
  assert.equal(count.late, true);
  assert.ok(more === null || more.late === true);
});
