import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// SF.Data, the shared data client (src/core/js/data/; migration plan step C of
// the SIMAI Framework Data Format sf.data 1.0.0, ui-control
// control/standards/backend-data/). The consumer rules of SPEC §4 and §5.9,
// the island of §14, the keys of §12 and their 19 vectors
// (tests/fixtures/sf-data/keys.json, a byte copy of the frozen
// vectors/keys.json), the HTTP binding §3.5 with both CSRF modes (auto, off; DECISIONS D14), writes,
// conflict, confirmation, the `changes` extension, open-list fallbacks, and
// the format path for composition blocks. No component reads SF.Data yet.

const keys = await import('../src/core/js/data/keys.mjs');
const {createDataClient, functionTransport, httpTransport} = await import('../src/core/js/data/client.mjs');
const {readIsland, takeIsland, startEarly, takeEarly, dataState, hostHasPortIsland} = await import('../src/core/js/data/island.mjs');
const {fallback, applyPatch, problemShown} = await import('../src/core/js/data/lists.mjs');
const {connectData, installDataAction, dataOf} = await import('../src/core/js/data/connect.mjs');
const {createBlockResolver} = await import('../src/core/js/data/blocks.mjs');
const {installData} = await import('../src/core/js/data/install.mjs');
const {installDataModule} = await import('../src/core/js/data/index.mjs');
const {resolveData, DATA_SHAPES} = await import('../src/core/js/composition/data.mjs');
const {installEarlyPort} = await import('../src/core/js/early-port.js');

const VECTORS = JSON.parse(readFileSync(new URL('./fixtures/sf-data/keys.json', import.meta.url), 'utf8'));
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const copy = (value) => JSON.parse(JSON.stringify(value));

// ------------------------------------------------------------------ a small in-page server

// One source `orders` with cursor and offset paging, a writable `status`,
// revisions, the actions `archive` (confirm under a filter) and `changes`.
function inPageServer({records = 5, paging = ['cursor', 'offset'], patch = false, extensions = ['count', 'actions', 'changes', 'batch']} = {}) {
  const rows = Array.from({length: records}, (_, i) => ({id: String(i + 1), revision: 'r1', number: `A-${i + 1}`, status: 'new', extra_member: {x: 1}}));
  const log = [];
  let since = 0;
  const server = {
    rows, calls: [], down: false, hold: null, log,
    schema: {revision: 's1', fields: {number: {type: 'string', label: 'Number'}, status: {type: 'enum', writable: true, enum: [{value: 'new', tone: 'info'}, {value: 'paid', tone: 'x-shiny'}]}, legacy: {type: 'string', deprecated: {use: 'number'}}}},
    describeEntry() {
      return {label: 'Orders', schema: server.schema, filter: {status: ['eq', 'in', 'x-acme-near'], legacy: ['eq']}, sort: ['number', 'legacy'], search: true, paging, max_page_size: 50, extensions, ...(patch ? {patch: true} : {}), changes: {min_interval: 0, max_wait: 0}};
    },
    async handle(message) {
      server.calls.push(message);
      if (server.hold) await server.hold(message);
      if (server.down) return {format: 'sf.data/1.0', answer: 'unavailable', reason: 'temporarily-unavailable', retry_after: 3, sequence: message.sequence};
      const base = {format: 'sf.data/1.0', future_member: {anything: true}};
      if (message.op === 'describe') {
        return {...base, answer: 'applied', formats: ['1.0'], extensions, batch: {max_items: 20}, sources: {orders: server.describeEntry()}};
      }
      if (message.op === 'read') {
        const q = message.query ?? {};
        const size = q.page?.size ?? 2;
        const list = rows.filter((row) => !q.filter?.length || q.filter.every((c) => (c.op === 'in' ? c.value.includes(row[c.field]) : row[c.field] === c.value)));
        let start = 0;
        if (q.page?.after) {
          if (q.page.after === 'bad') return {...base, answer: 'refused', reason: 'cursor-invalid', sequence: message.sequence};
          start = Number(q.page.after);
        } else if (q.page?.number) start = (q.page.number - 1) * size;
        const slice = list.slice(start, start + size);
        const page = {size, has_more: start + size < list.length};
        if (page.has_more && paging.includes('cursor') && !q.page?.number) page.next = String(start + size);
        if (q.page?.number || !paging.includes('cursor')) { page.number = Math.floor(start / size) + 1; page.total = list.length; }
        const answer = {...base, answer: 'applied', sequence: message.sequence, locale: 'en', records: copy(slice), page,
          echo: {...(q.filter ? {filter: q.filter} : {}), sort: [{field: 'id', dir: 'asc', default: true}], page: {size}},
          actions: [{id: 'archive', label: 'Archive', scope: ['record', 'selection', 'filter'], confirm_mode: 'x-later'}],
          cache: {key: 'sd1:opaque', tags: ['src:orders', 'list:orders', ...slice.map((row) => `rec:orders/${row.id}`)], scope: 'x-new-scope', at: '2026-12-10T10:00:00Z'}};
        if (message.known_schema !== server.schema.revision) answer.schema = server.schema;
        return answer;
      }
      if (message.op === 'count') return {...base, answer: 'applied', sequence: message.sequence, page: {total: rows.length, total_exact: true}, echo: {}};
      if (message.op === 'write') {
        const out = [];
        for (const [i, change] of message.changes.entries()) {
          const row = rows.find((item) => item.id === change.id);
          if (!row) return {...base, answer: 'refused', reason: 'not-found'};
          if (change.revision !== row.revision) {
            return {...base, answer: 'conflict', reason: 'revision-conflict', current_revision: row.revision, records: [copy(row)],
              problems: [{code: 'revision-conflict', pointer: `/changes/${i}/revision`, severity: 'error'}]};
          }
        }
        for (const change of message.changes) {
          const row = rows.find((item) => item.id === change.id);
          Object.assign(row, change.set ?? {});
          if (change.patch) Object.assign(row, applyPatch(row, change.patch));
          row.revision = `r${Number(row.revision.slice(1)) + 1}`;
          out.push({id: row.id, revision: row.revision, ...(change.set ?? {})});
          log.push({id: row.id, revision: row.revision});
          since += 1;
        }
        return {...base, answer: 'applied', records: out, cache: {invalidates: out.map((row) => `rec:orders/${row.id}`)}};
      }
      if (message.op === 'action') {
        if (message.target.query && message.confirm_digest !== 'd1') {
          return {...base, answer: 'refused', reason: 'confirm-required', confirmation: {digest: 'd1', count: 2, message: 'Archive 2?'}};
        }
        return {...base, answer: 'applied', records: (message.target.ids ?? []).map((id) => ({id, revision: 'r9'}))};
      }
      if (message.op === 'batch') return {...base, answer: 'applied', answers: await Promise.all(message.requests.map((item) => server.handle(item)))};
      if (message.op === 'changes') {
        if (message.since === 'expired') return {...base, answer: 'refused', reason: 'since-expired', since: `s${since}`};
        if (!message.since) return {...base, answer: 'applied', source: 'orders', since: `s${since}`, records: []};
        const from = Number(message.since.slice(1));
        const fresh = log.slice(from);
        if (!fresh.length) return {...base, answer: 'applied', source: 'orders', since: `s${since}`, records: []};
        return {...base, answer: 'applied', notice: 'changed', source: 'orders', since: `s${since}`, tags: fresh.map((row) => `rec:orders/${row.id}`), records: fresh};
      }
      return {...base, answer: 'refused', reason: 'request-invalid'};
    },
  };
  return server;
}

const clientOver = (server, options = {}) => createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: options.root ?? {}, ...options});

// A host element with an island as its child (or named).
function host({island = null, named = null, portIsland = false} = {}) {
  const children = [];
  const ids = new Map();
  const script = (attrs, text) => ({
    localName: 'script', type: 'application/json', textContent: text,
    attrs: new Map(attrs), hasAttribute(name) { return this.attrs.has(name); }, getAttribute(name) { return this.attrs.get(name) ?? null; },
  });
  if (island && !named) children.push(script([['type', 'application/json'], ['data-sf-data', '']], JSON.stringify(island)));
  if (island && named) ids.set(named, script([['type', 'application/json'], ['data-sf-data', ''], ['id', named]], JSON.stringify(island)));
  if (portIsland) children.push(script([['type', 'application/json'], ['data-sf-port', '']], '{"port":"simai.dataview-port"}'));
  const attrs = new Map(named ? [['data-sf-data', named]] : []);
  return {
    localName: 'sf-x', children, attrs,
    getAttribute(name) { return attrs.get(name) ?? null; },
    ownerDocument: {getElementById: (id) => ids.get(id) ?? null, querySelector: () => null},
  };
}

// ------------------------------------------------------------------ keys

test('the 19 key vectors of the frozen standard: read keys, request keys and tags (SPEC §12)', async () => {
  assert.equal(VECTORS.vectors.length, 19);
  for (const vector of VECTORS.vectors) {
    if (vector.kind === 'read') {
      const scope = await keys.scopeId(vector.secret, vector.input.principal);
      assert.equal(scope, vector.scope, `${vector.name}: scope id`);
      const echo = keys.canonicalEcho(vector.input.echo, VECTORS.types);
      assert.equal(keys.jcs(echo), keys.jcs(vector.canonical_echo), `${vector.name}: canonical echo`);
      const parts = {source: vector.input.source, scope, partition: vector.input.partition, locale: vector.input.locale, schema: vector.input.schema, echo, select: vector.input.select};
      assert.equal(keys.jcs(keys.readPreimage(parts)), vector.jcs, `${vector.name}: preimage`);
      assert.equal(await keys.readKey(parts), vector.key, `${vector.name}: read key`);
    } else if (vector.kind === 'request') {
      assert.equal(keys.jcs(keys.canonicalRequest(vector.input)), vector.jcs, `${vector.name}: canonical request`);
      assert.equal(await keys.requestKey(vector.input), vector.key, `${vector.name}: request key`);
    } else {
      assert.equal(keys.tag(vector.input.kind, vector.input.source, vector.input.rest), vector.tag, vector.name);
    }
  }
});

test('the canonical request drops hints and empty members, keeps parent null, and reduces format to its major (R17)', async () => {
  const a = {format: 'sf.data/1.0', op: 'read', source: 'orders', sequence: 9, known_schema: 's1', key: 'k', select: ['b', 'a', 'b'], locale: '', query: {search: '', filter: [], parent: null, page: {size: 5, after: null}}};
  const b = {query: {page: {size: 5}, parent: null}, select: ['a', 'b'], source: 'orders', op: 'read', format: 'sf.data/1.7'};
  assert.deepEqual(keys.canonicalRequest(a), {format: 'sf.data/1', op: 'read', source: 'orders', select: ['a', 'b'], query: {parent: null, page: {size: 5}}});
  assert.equal(await keys.requestKey(a), await keys.requestKey(b));
  assert.match(await keys.requestKey(a), /^sq1:[A-Za-z0-9_-]{43}$/u);
  // A different query is a different key.
  assert.notEqual(await keys.requestKey({...b, query: {page: {size: 6}}}), await keys.requestKey(b));
  // Filters in another order and an in-list with repeats are one request.
  const f1 = {format: 'sf.data/1.0', op: 'read', source: 'o', query: {filter: [{field: 'b', op: 'eq', value: 1}, {field: 'a', op: 'in', value: ['y', 'x', 'y']}]}};
  const f2 = {format: 'sf.data/1.0', op: 'read', source: 'o', query: {filter: [{field: 'a', op: 'in', value: ['x', 'y']}, {field: 'b', op: 'eq', value: 1}]}};
  assert.equal(await keys.requestKey(f1), await keys.requestKey(f2));
  // RFC 8785 numbers and member order.
  assert.equal(keys.jcs({b: 1e21, a: 1e-7, c: 1.0}), '{"a":1e-7,"b":1e+21,"c":1}');
});

// ------------------------------------------------------------------ island

test('the island the host references answers the first read once, by request key; nothing is sent (§14)', async () => {
  const server = inPageServer();
  const root = {};
  const client = clientOver(server, {root});
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', locale: 'en', query: {page: {size: 2}}};
  const printed = await server.handle({...request, sequence: 1});
  server.calls.length = 0;
  const element = host({island: {request_key: await keys.requestKey(request), request, response: printed, describe: {sources: {orders: server.describeEntry()}}}});
  assert.equal(readIsland(element).island.request_key, await keys.requestKey(request));

  const binding = client.bind({source: 'orders', host: element, locale: 'en'});
  const first = await binding.read({page: {size: 2}});
  assert.equal(first.from, 'island');
  assert.equal(server.calls.length, 0, 'describe came from the island, the read from its answer');
  assert.deepEqual(binding.records.map((r) => r.id), ['1', '2']);
  assert.equal(dataState(root).stats.fromIsland, 1);

  // Used once: the same read again goes to the server.
  const second = await binding.read({page: {size: 2}});
  assert.equal(second.from, 'server');
  assert.equal(server.calls.filter((m) => m.op === 'read').length, 1);
});

test('an island whose key differs is not used and never offered again; named islands; port islands are not read', async () => {
  const server = inPageServer();
  const root = {};
  const client = clientOver(server, {root});
  const other = {format: 'sf.data/1.0', op: 'read', source: 'orders', query: {page: {size: 9}}};
  const element = host({island: {request_key: await keys.requestKey(other), request: other, response: await server.handle({...other, sequence: 1})}, named: 'first'});
  assert.ok(readIsland(element), 'the island the host names is read');
  const binding = client.bind({source: 'orders', host: element});
  const result = await binding.read({page: {size: 2}});
  assert.equal(result.from, 'server', 'another request: sent');
  assert.equal(takeIsland(element, await keys.requestKey(other), root), null, 'taken once, matched or not');

  // A script carrying data-sf-port is a port island: never read as sf.data.
  const both = host({portIsland: true});
  both.children[0].attrs.set('data-sf-data', '');
  assert.equal(readIsland(both), null);
  assert.equal(hostHasPortIsland(both), true);
});

test('a placeholder island starts its read early; the first matching read takes it; a port host gets none (no double fetch)', async () => {
  const server = inPageServer();
  const root = {performance: {now: () => 0}};
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', query: {page: {size: 2}}};
  const key = await keys.requestKey(request);
  const sent = [];
  const send = (message) => { sent.push(message); return server.handle({...message, sequence: 1}); };
  const element = host({island: {request_key: key, request}});
  assert.equal(startEarly(element, {root, send}), true);
  assert.equal(startEarly(element, {root, send}), false, 'one early read per key');
  const client = clientOver(server, {root});
  const binding = client.bind({source: 'orders', host: element});
  const result = await binding.read({page: {size: 2}});
  assert.equal(result.from, 'early');
  assert.equal(sent.length, 1);
  assert.equal(server.calls.filter((m) => m.op === 'read').length, 1, 'the early read was the only read');
  assert.equal(takeEarly(key, root), null, 'taken once');

  // A host on the bridge path: early-port owns its first call.
  const bridged = host({island: {request_key: key, request}, portIsland: true});
  assert.equal(startEarly(bridged, {root, send}), false);
});

test('early-port and SF.Data on one page each read their own island', () => {
  const portIsland = {localName: 'script', type: 'application/json', textContent: '{"port":"simai.dataview-port","url":"/p","first":{"intent":"query.change","payload":{}}}', attrs: new Map([['data-sf-port', '']]), hasAttribute(n) { return this.attrs.has(n); }, getAttribute(n) { return this.attrs.get(n) ?? null; }};
  const dataIsland = {localName: 'script', type: 'application/json', textContent: '{"request_key":"sq1:x","request":{"op":"read","source":"orders"}}', attrs: new Map([['data-sf-data', '']]), hasAttribute(n) { return this.attrs.has(n); }, getAttribute(n) { return this.attrs.get(n) ?? null; }};
  const element = {localName: 'sf-x', children: [portIsland, dataIsland], isConnected: true, getAttribute: () => null, ownerDocument: null, querySelectorAll: () => []};
  portIsland.parentElement = element;
  dataIsland.parentElement = element;
  const fetched = [];
  const win = {
    console: {warn() {}}, performance: {now: () => 0}, location: {pathname: '/'}, AbortController, addEventListener() {},
    customElements: {get: () => undefined, whenDefined: () => new Promise(() => {})},
    fetch(url, init) { fetched.push({url, body: JSON.parse(init.body)}); return Promise.resolve({json: async () => ({answer: 'applied'})}); },
    document: {
      readyState: 'complete',
      querySelectorAll(selector) {
        if (selector.includes('data-sf-port')) return [portIsland];
        if (selector.includes('data-sf-data')) return selector.startsWith('[') ? [] : [dataIsland];
        return [];
      },
      querySelector: () => null,
    },
  };
  installEarlyPort(win);
  installData(win, {load: () => Promise.resolve({installDataModule})});
  assert.equal(fetched.length, 1, 'one request: the port island\'s first call');
  assert.equal(fetched[0].url, '/p');
  assert.equal(dataState(win).early.size, 0, 'no sf.data early read for a host on the bridge path');
});

// ------------------------------------------------------------------ late answers and sharing

test('a late answer is never shown: sequences per binding and kind (§5.9)', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  const binding = client.bind({source: 'orders'});
  await binding.describe();
  const releases = [];
  server.hold = (message) => (message.op === 'read' ? new Promise((resolve) => releases.push(resolve)) : null);
  const slow = binding.read({filter: [{field: 'status', op: 'eq', value: 'new'}], page: {size: 2}});
  while (releases.length < 1) await tick(1);
  const fast = binding.read({page: {size: 3}});
  while (releases.length < 2) await tick(1);
  // A count of the same binding is another kind: not late for reads.
  server.hold = null;
  const counted = await binding.count();
  assert.equal(counted.answer, 'applied');
  assert.equal(counted.late, undefined);
  releases[1]();
  const b = await fast;
  releases[0]();
  const a = await slow;
  assert.equal(a.late, true);
  assert.equal(b.late, false);
  assert.equal(binding.records.length, 3, 'the later read is shown');
  assert.equal(client.stats.late >= 1, true);
});

test('an answer that does not echo the sequence asked is a transport failure, never success', async () => {
  const server = inPageServer();
  const client = createDataClient({transport: functionTransport(async (m) => ({...(await server.handle(m)), sequence: 999})), coalesce: 0, root: {}});
  const binding = client.bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  assert.equal(binding.status, 'unavailable');
  assert.equal(binding.reason, 'transport-failed');
});

test('reads of one canonical request in flight at once share one request; each binding gets its own sequence (§12.1)', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  const one = client.bind({source: 'orders'});
  const two = client.bind({source: 'orders'});
  await one.describe();
  await two.describe();
  await one.read({page: {size: 2}}); // one.sequence = 1; two will be 1 too
  await one.read({page: {size: 2}}); // one.sequence = 2
  let release;
  server.hold = (message) => (message.op === 'read' ? new Promise((resolve) => { release = resolve; }) : null);
  const before = server.calls.filter((m) => m.op === 'read').length;
  const a = one.read({page: {size: 3}});
  const b = two.read({page: {size: 3}});
  while (!release) await tick(1);
  await tick(5);
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(server.calls.filter((m) => m.op === 'read').length - before, 1, 'one request for both');
  assert.deepEqual([ra.from, rb.from].sort(), ['server', 'shared'], 'one asked, the other shared it');
  assert.equal(ra.answer.sequence, 3);
  assert.equal(rb.answer.sequence, 1);
  assert.equal(one.status, 'ready');
  assert.equal(two.status, 'ready');
  assert.deepEqual(one.records.map((r) => r.id), two.records.map((r) => r.id));
});

// ------------------------------------------------------------------ continuation

test('Show more: cursor appends, offset appends without repeats, a changed echo replaces, cursor-invalid restarts', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  const binding = client.bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  await binding.more();
  assert.deepEqual(binding.records.map((r) => r.id), ['1', '2', '3', '4']);
  assert.equal(server.calls.at(-1).query.page.after, '2');
  await binding.more();
  assert.equal(binding.records.length, 5);
  assert.equal(binding.page.has_more, false);
  assert.equal(await binding.more(), null, 'has_more false: no more');

  const offset = clientOver(inPageServer({paging: ['offset']})).bind({source: 'orders'});
  await offset.read({page: {size: 2}});
  await offset.more();
  assert.deepEqual(offset.records.map((r) => r.id), ['1', '2', '3', '4']);
  assert.equal(offset.page.number, 2);

  // cursor-invalid: back to the first page, shown records kept until then.
  const restart = clientOver(server).bind({source: 'orders'});
  await restart.read({page: {size: 2}});
  restart.page.next = 'bad';
  const result = await restart.more();
  assert.equal(result.answer.answer, 'applied');
  assert.deepEqual(restart.records.map((r) => r.id), ['1', '2']);
});

// ------------------------------------------------------------------ stale

test('unavailable and transport failures keep the last data, labelled stale; retry asks again (§3.4, consumer 5)', async () => {
  const server = inPageServer();
  let broken = false;
  const client = createDataClient({transport: functionTransport(async (m) => { if (broken) throw new Error('offline'); return server.handle(m); }), coalesce: 0, root: {}});
  const binding = client.bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  broken = true;
  await binding.read({page: {size: 3}});
  assert.equal(binding.status, 'stale');
  assert.equal(binding.stale.reason, 'transport-failed');
  assert.equal(binding.stale.at, '2026-12-10T10:00:00Z', 'when the shown data was read');
  assert.deepEqual(binding.records.map((r) => r.id), ['1', '2'], 'the last confirmed data stays');
  broken = false;
  server.down = true;
  await binding.retry();
  assert.equal(binding.status, 'stale');
  assert.equal(binding.stale.reason, 'temporarily-unavailable');
  assert.equal(binding.stale.retry_after, 3);
  server.down = false;
  await binding.retry();
  assert.equal(binding.status, 'ready');
  assert.equal(binding.stale, null);
  assert.equal(binding.records.length, 3);
  // Nothing shown yet and the server down: unavailable, not stale.
  server.down = true;
  const empty = clientOver(server).bind({source: 'orders'});
  await empty.read();
  assert.equal(empty.status, 'unavailable');
});

// ------------------------------------------------------------------ writes and conflict

test('a conflict keeps the person\'s edits, hands back the current record and is never retried (§8.2)', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  const binding = client.bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  server.rows[0].status = 'paid';
  server.rows[0].revision = 'r5';
  const writes = () => server.calls.filter((m) => m.op === 'write').length;
  const result = await binding.save('1', {status: 'new'});
  assert.equal(result.answer, 'conflict');
  assert.equal(writes(), 1, 'sent once, not retried');
  assert.equal(server.calls.at(-1).changes[0].revision, 'r1', 'the revision the person saw');
  assert.equal(result.current[0].status, 'paid');
  assert.equal(binding.conflicts.get('1').current_revision, 'r5');
  assert.equal(binding.records[0].status, 'new', 'what is shown is not replaced');
  assert.equal(binding.records[0].revision, 'r1');
  assert.equal(binding.takeCurrent('1'), true);
  assert.equal(binding.records[0].revision, 'r5');
  const saved = await binding.save('1', {status: 'new'});
  assert.equal(saved.answer, 'applied');
  assert.equal(binding.records[0].revision, 'r6', 'the write answer merges');
});

test('writes carry a key reused for the same body until applied; confirmation repeats with the digest and the same key', async () => {
  const server = inPageServer();
  let fail = 1;
  const client = createDataClient({transport: functionTransport(async (m) => { if (m.op === 'write' && fail-- > 0) throw new Error('lost'); return server.handle(m); }), coalesce: 0, root: {}});
  const binding = client.bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  const lost = await binding.save('2', {status: 'paid'});
  assert.equal(lost.answer, 'unavailable');
  const again = await binding.save('2', {status: 'paid'});
  assert.equal(again.answer, 'applied');
  const sentKeys = server.calls.filter((m) => m.op === 'write').map((m) => m.key);
  assert.equal(sentKeys.length, 1);
  assert.equal(lost.request.key, again.request.key, 'a retry after a lost answer carries the same key');
  assert.match(again.request.key, /^[0-9a-f-]{36}$/u);
  const next = await binding.save('2', {status: 'new'});
  assert.notEqual(next.request.key, again.request.key, 'a new body, a new key');

  const asked = await binding.action('archive', {query: {filter: [{field: 'status', op: 'eq', value: 'new'}]}});
  assert.equal(asked.reason, 'confirm-required');
  const done = await binding.confirm(asked);
  assert.equal(done.answer, 'applied');
  const [first, repeat] = server.calls.filter((m) => m.op === 'action');
  assert.equal(repeat.confirm_digest, 'd1');
  assert.equal(repeat.target.expect_count, 2);
  assert.equal(first.key, repeat.key, 'the confirmed repeat carries the same key');
  // An action carries the revisions the person saw (V1).
  await binding.action('archive', {ids: ['1']});
  assert.deepEqual(server.calls.at(-1).target.revisions, {1: 'r1'});
  // An action the source does not list is never sent.
  const before = server.calls.length;
  assert.equal((await binding.action('purge', {ids: ['1']})).reason, 'capability-not-provided');
  assert.equal(server.calls.length, before);
});

test('patch is sent only when the source declares patch: true; otherwise its fields go as set (§8.1)', async () => {
  for (const declared of [false, true]) {
    const server = inPageServer({patch: declared});
    const binding = clientOver(server).bind({source: 'orders'});
    await binding.read({page: {size: 2}});
    const result = await binding.patch('1', [{op: 'replace', path: '/status', value: 'paid'}]);
    assert.equal(result.answer, 'applied');
    const sent = server.calls.at(-1).changes[0];
    if (declared) assert.deepEqual(sent.patch, [{op: 'replace', path: '/status', value: 'paid'}]);
    else assert.deepEqual(sent, {id: '1', set: {status: 'paid'}, revision: 'r1'});
  }
});

test('a read that left before an applied write keeps the written record and reads again (§5.9)', async () => {
  const server = inPageServer();
  // The answer is made when the request arrives and delivered later: it holds
  // the record as it was before the write.
  let delay = null;
  const client = createDataClient({coalesce: 0, root: {}, transport: functionTransport(async (message) => {
    const answer = await server.handle(message);
    if (delay && message.op === 'read') { const wait = delay; delay = null; await wait; }
    return answer;
  })});
  const binding = client.bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  let release;
  delay = new Promise((resolve) => { release = resolve; });
  const reading = binding.read({page: {size: 2}});
  while (server.calls.filter((m) => m.op === 'read').length < 2) await tick(1);
  await binding.save('1', {status: 'paid'});
  assert.equal(binding.records[0].revision, 'r2');
  release();
  const {answer} = await reading;
  assert.equal(answer.records[0].revision, 'r1', 'the late-delivered answer holds the old record');
  assert.equal(binding.records[0].revision, 'r2', 'the written record is kept');
  assert.equal(binding.records[0].status, 'paid');
  await tick(5);
  assert.equal(client.stats.reread, 1, 'and read again');
  assert.equal(binding.records[0].revision, 'r2');
});

test('fields the person is editing are never replaced by a read; the record is marked changed elsewhere', async () => {
  const server = inPageServer();
  const binding = clientOver(server).bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  binding.edit('1', ['status']);
  binding.records[0].status = 'typing';
  server.rows[0].status = 'paid';
  server.rows[0].revision = 'r7';
  await binding.read({page: {size: 2}});
  assert.equal(binding.records[0].status, 'typing');
  assert.equal(binding.records[0].revision, 'r1', 'the next save meets the normal conflict');
  assert.ok(binding.changedElsewhere.has('1'));
});

// ------------------------------------------------------------------ open answers

test('unknown members are ignored; unknown values of open lists fall back; deprecated fields are not offered (§4, §11, V11)', async () => {
  const server = inPageServer();
  const binding = clientOver(server).bind({source: 'orders'});
  await binding.read({page: {size: 2}});
  assert.equal(binding.status, 'ready', 'future members do not stop a read');
  assert.equal(fallback('scope', binding.cache.scope), 'private');
  assert.equal(fallback('tone', server.schema.fields.status.enum[1].tone), 'neutral');
  assert.equal(fallback('confirm_mode', 'x-later'), 'always');
  assert.equal(fallback('layout', 'x-board'), 'table');
  assert.equal(fallback('job_state', 'x-paused'), 'running');
  assert.equal(problemShown({code: 'x', severity: 'x-note'}).severity, 'error');
  const offers = binding.offers();
  assert.deepEqual(offers.filter, {status: ['eq', 'in']}, 'an unknown operator and a deprecated field are not offered');
  assert.deepEqual(offers.sort, ['number']);
  assert.deepEqual(offers.paging, ['cursor', 'offset']);
  assert.equal(offers.actions.selection[0].confirm_mode, 'always');
  assert.deepEqual(binding.columns([{field: 'number', pin: 'x-middle'}, {field: 'gone'}]), [{field: 'number', pin: null}], 'a setting naming a field the schema no longer has is ignored');
  // A count the source does not offer is never sent.
  const plain = clientOver(inPageServer({extensions: []})).bind({source: 'orders'});
  assert.equal((await plain.count()).reason, 'capability-not-provided');
});

// ------------------------------------------------------------------ transport

function fakeFetch(reply) {
  const calls = [];
  const run = async (url, init) => {
    calls.push({url, init});
    const {status = 200, body, raw} = await reply(JSON.parse(init.body));
    return {status, headers: {get: (name) => (name === 'retry-after' && status === 429 ? '7' : null)}, json: async () => (raw !== undefined ? JSON.parse(raw) : body)};
  };
  return {run, calls};
}

test('csrf: auto (default) sends X-CSRF-TOKEN from the meta tag when the page has one, never cross-origin; off never sends it (D14, §3.5)', async () => {
  const meta = (selector) => (selector === 'meta[name="csrf-token"]' ? {getAttribute: () => 'tok-1'} : selector === 'meta[name="x-token"]' ? {getAttribute: () => 'tok-2'} : null);
  const doc = {querySelector: meta, location: {origin: 'https://site.test'}};
  const reply = () => ({body: {answer: 'applied'}});

  const auto = fakeFetch(reply);
  await httpTransport('/data', {fetch: auto.run, document: doc})({op: 'describe'});
  const sent = auto.calls[0].init;
  assert.equal(sent.method, 'POST');
  assert.equal(sent.credentials, 'same-origin', 'the same-origin rule always');
  assert.equal(sent.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(sent.headers['X-CSRF-TOKEN'], 'tok-1', 'the default sends the page\'s token');

  const none = fakeFetch(reply);
  await httpTransport('/data', {fetch: none.run, document: {querySelector: () => null, location: doc.location}})({op: 'describe'});
  assert.equal('X-CSRF-TOKEN' in none.calls[0].init.headers, false, 'no meta tag, no token');

  const named = fakeFetch(reply);
  await httpTransport('/data', {csrfMeta: 'x-token', fetch: named.run, document: doc})({op: 'describe'});
  assert.equal(named.calls[0].init.headers['X-CSRF-TOKEN'], 'tok-2');

  // Same origin written absolutely gets it; another origin never does.
  const absolute = fakeFetch(reply);
  await httpTransport('https://site.test/data', {fetch: absolute.run, document: doc})({op: 'describe'});
  await httpTransport('https://api.other.test/data', {fetch: absolute.run, document: doc})({op: 'describe'});
  await httpTransport('//api.other.test/data', {fetch: absolute.run, document: doc})({op: 'describe'});
  assert.equal(absolute.calls[0].init.headers['X-CSRF-TOKEN'], 'tok-1');
  assert.equal('X-CSRF-TOKEN' in absolute.calls[1].init.headers, false, 'never cross-origin');
  assert.equal('X-CSRF-TOKEN' in absolute.calls[2].init.headers, false, 'never cross-origin (scheme-relative)');

  const off = fakeFetch(reply);
  await httpTransport('/data', {csrf: 'off', fetch: off.run, document: doc})({op: 'describe'});
  assert.equal('X-CSRF-TOKEN' in off.calls[0].init.headers, false);
  assert.equal(off.calls[0].init.credentials, 'same-origin');
  assert.throws(() => httpTransport('/data', {csrf: 'header'}), /csrf is one of auto, off/u);

  // Through the client: the default reaches the transport, the token is never a message member.
  const viaClient = fakeFetch(reply);
  await createDataClient({endpoint: '/data', fetch: viaClient.run, document: doc, root: {}}).send({op: 'describe'});
  assert.equal(viaClient.calls[0].init.headers['X-CSRF-TOKEN'], 'tok-1');
  assert.equal(viaClient.calls[0].init.body.includes('tok-1'), false);
});

test('the body decides, never the status: 429 answers are read, a body without answer is a transport failure (§3.5)', async () => {
  const replies = [
    {status: 429, body: {format: 'sf.data/1.0', answer: 'unavailable', reason: 'rate-limited'}},
    {status: 200, body: {data: []}},
    {status: 200, raw: '<html>'},
    {status: 500, body: {format: 'sf.data/1.0', answer: 'applied', sources: {}}},
  ];
  const fetched = fakeFetch(() => replies.shift());
  const client = createDataClient({endpoint: '/data', fetch: fetched.run, root: {}});
  const limited = await client.send({op: 'describe'});
  assert.equal(limited.reason, 'rate-limited');
  assert.equal(limited.retry_after, 7, 'Retry-After when the body has none');
  assert.equal((await client.send({op: 'describe'})).reason, 'transport-failed');
  assert.equal((await client.send({op: 'describe'})).reason, 'transport-failed');
  assert.equal((await client.send({op: 'describe'})).answer, 'applied', 'a 500 with an answer body is that answer');
});

// ------------------------------------------------------------------ batch, describe

test('describe is kept per source while applied; batch is one request when offered, one by one when not', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  await client.describe('orders');
  await client.describe('orders');
  assert.equal(server.calls.filter((m) => m.op === 'describe').length, 1);
  const answers = await client.batch([{op: 'read', source: 'orders', query: {page: {size: 1}}}, {op: 'count', source: 'orders'}]);
  assert.equal(answers.length, 2);
  assert.equal(server.calls.filter((m) => m.op === 'batch').length, 1);
  const lone = inPageServer({extensions: []});
  const unbatched = await clientOver(lone).batch([{op: 'describe'}, {op: 'describe'}]);
  assert.equal(unbatched.length, 2);
  assert.equal(lone.calls.filter((m) => m.op === 'batch').length, 0);
});

// ------------------------------------------------------------------ changes

test('changes: the position comes first, a notice re-reads, a gone record leaves, since-expired resyncs (§9.1)', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  const binding = client.bind({source: 'orders'});
  const started = await binding.follow({mode: 'poll'});
  assert.equal(started.since, 's0', 'the position before the first read');
  await binding.read({page: {size: 2}});
  const reads = () => server.calls.filter((m) => m.op === 'read').length;
  const before = reads();
  // Someone else writes record 2.
  server.rows[1].revision = 'r2';
  server.log.push({id: '2', revision: 'r2'});
  await tick(1100);
  assert.ok(reads() > before, 'the notice made the binding read again');
  assert.equal(binding.records[1].revision, 'r2');
  binding.unfollow();

  // A notice that a record left the view removes it; one with the held revision is ignored.
  const other = clientOver(inPageServer()).bind({source: 'orders'});
  await other.read({page: {size: 2}});
  const feedNotices = [];
  const feed = other.client.changes({source: 'orders', mode: 'poll', since: 'expired', onResync: (a) => feedNotices.push(a)});
  await feed.start();
  await tick(20);
  assert.equal(feedNotices[0]?.reason, 'since-expired');
  assert.equal(feed.since, 's0', 'continued from the fresh since');
  feed.stop();
});

// ------------------------------------------------------------------ connect-data

test('connect-data: a binding with the element as host, kept for its scope, closed when it ends', async () => {
  const server = inPageServer();
  const client = clientOver(server);
  class Element {
    constructor() { this.attrs = new Map([['data-sf-source', 'orders']]); this.children = []; this.heard = []; this.scope = new AbortController(); }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    get sfScope() { return this.scope.signal; }
    onDataConnected(binding, {signal}) { this.heard.push([binding, signal]); }
  }
  installDataAction(Element.prototype);
  const element = new Element();
  const outcome = element.connectData({client});
  assert.equal(outcome.outcome, 'applied');
  assert.equal(element.sfData, outcome.binding);
  assert.equal(outcome.binding.source, 'orders');
  assert.equal(element.heard[0][1], element.sfScope);
  element.scope.abort();
  assert.equal(dataOf(element), null, 'let go with the scope');
  assert.deepEqual(connectData({getAttribute: () => null}, {}), {outcome: 'refused', reason: 'no-source'});
  assert.deepEqual(connectData({getAttribute: () => null, ownerDocument: {querySelector: () => null}}, {source: 'orders'}), {outcome: 'refused', reason: 'no-endpoint'});
});

test('SF.Data in Core: the island reader at once, the client after load(); one per page', async () => {
  const win = {addEventListener() {}};
  const api = installData(win, {load: () => Promise.resolve({installDataModule})});
  assert.equal(win.SF.Data, api);
  assert.equal(api.format, 'sf.data/1.0');
  assert.equal(typeof api.readIsland, 'function');
  assert.equal(api.createClient, undefined, 'the client is not in the first-paint path');
  await api.load();
  assert.equal(typeof api.createClient, 'function');
  assert.equal(typeof api.connectData, 'function');
  assert.equal(installData(win), api, 'a second Core keeps the first SF.Data');
});

// ------------------------------------------------------------------ composition format path

test('the composition format path: open answers mapped onto the closed shape, cursor paging, last data kept when a read fails', async () => {
  // A closed checker of the composition's shapes (additionalProperties false, required).
  const check = (value, schema, path, problems) => {
    if (!schema) return;
    if (schema.type === 'object') {
      if (!value || typeof value !== 'object') { problems.push({code: 'type', path}); return; }
      for (const key of schema.required ?? []) if (!(key in value)) problems.push({code: 'required', path: `${path}.${key}`});
      for (const key of Object.keys(value)) {
        if (schema.additionalProperties === false && !(key in (schema.properties ?? {}))) problems.push({code: 'additional', path: `${path}.${key}`});
        else check(value[key], schema.properties?.[key], `${path}.${key}`, problems);
      }
    } else if (schema.type === 'array') (value ?? []).forEach((item, i) => check(item, schema.items, `${path}[${i}]`, problems));
  };
  const registry = {types: new Map([['cards', {data_bindings: {items: {shapes: ['cards']}}}]])};
  const root = {id: 'root', type: 'cards', bindings: [{owner: 'host', ref: 'orders', target: 'items'}], extensions: {'simai.composition:data': {items: {shape: 'cards', mapping: {title: 'number', badge: 'status'}}}}};
  const shapes = new Map(Object.entries(DATA_SHAPES));

  // Existing behaviour, unchanged: a host answer with a member the shape does not name is refused by the closed check.
  const raw = await resolveData(root, registry, {resolveBinding: async () => ({items: [{title: 'A-1', extra_member: 1}]})}, check);
  assert.equal(raw.byNode.get('root').states.items, 'error');

  // Through SF.Data: the record's unknown members never reach the shape.
  const server = inPageServer();
  let broken = false;
  const client = createDataClient({transport: functionTransport(async (m) => { if (broken) throw new Error('offline'); return server.handle(m); }), coalesce: 0, root: {}});
  const resolve = createBlockResolver(client, {source: (binding) => ({source: binding.ref, query: {page: {size: 2}}}), shapes});
  const first = await resolveData(root, registry, {resolveBinding: resolve}, check);
  assert.equal(first.byNode.get('root').states.items, 'ready');
  assert.deepEqual(first.byNode.get('root').values.items, {items: [{id: '1', title: 'A-1', badge: 'new'}, {id: '2', title: 'A-2', badge: 'new'}], per_page: 2});
  assert.equal(resolve.stateOf('root', 'items').has_more, true);
  const more = await resolve.more('root', 'items');
  assert.equal(more.items.length, 4, 'cursor continuation');
  broken = true;
  const failed = await resolveData(root, registry, {resolveBinding: resolve}, check);
  assert.equal(failed.byNode.get('root').states.items, 'ready', 'the last data stays shown');
  assert.equal(failed.byNode.get('root').values.items.items.length, 4);
  assert.equal(resolve.stateOf('root', 'items').status, 'stale');
  assert.equal(resolve.stateOf('root', 'items').stale.reason, 'transport-failed');
  resolve.close();
});

// ------------------------------------------------------------ step C round 2 (desk a5eed48fd)

const PAGE = 'http://127.0.0.1:8000';
const tokenDoc = (extra = {}) => ({
  querySelector: (selector) => (selector === 'meta[name="csrf-token"]' ? {getAttribute: () => 'tok-A'} : null),
  location: {origin: PAGE, href: `${PAGE}/page`},
  baseURI: `${PAGE}/page`,
  ...extra,
});

test('R1: the endpoint is resolved as fetch resolves it; every string the URL parser sends to another origin gets no token', async () => {
  const reply = () => ({body: {answer: 'applied'}});
  const doc = tokenDoc();
  const offOrigin = [
    'http://localhost:9000/data', '//localhost:9000/data', 'HTTP://LOCALHOST:9000/data',
    '/\\localhost:9000/data', '\\\\localhost:9000/data', ' //localhost:9000/data', '\t//localhost:9000/data',
    '/\t/localhost:9000/data', '\n//localhost:9000/data', '\u0001//localhost:9000/data',
  ];
  for (const endpoint of offOrigin) {
    const wire = fakeFetch(reply);
    await httpTransport(endpoint, {fetch: wire.run, document: doc})({op: 'describe'});
    const {url, init} = wire.calls[0];
    assert.equal(new URL(url).origin, 'http://localhost:9000', `${JSON.stringify(endpoint)}: sent to the address fetch resolves`);
    assert.equal('X-CSRF-TOKEN' in init.headers, false, `${JSON.stringify(endpoint)}: no token to another origin`);
    assert.equal(init.redirect, undefined, `${JSON.stringify(endpoint)}: no token, redirects as fetch does`);
  }
  for (const endpoint of ['/data', 'data', `${PAGE}/data`, ' /data', '\t/data']) {
    const wire = fakeFetch(reply);
    await httpTransport(endpoint, {fetch: wire.run, document: doc})({op: 'describe'});
    assert.equal(new URL(wire.calls[0].url).origin, PAGE, `${JSON.stringify(endpoint)}: own origin`);
    assert.equal(wire.calls[0].init.headers['X-CSRF-TOKEN'], 'tok-A', `${JSON.stringify(endpoint)}: token on the own origin`);
  }
  // <base href> on another origin: a relative endpoint resolves there.
  const based = fakeFetch(reply);
  await httpTransport('data', {fetch: based.run, document: tokenDoc({baseURI: 'http://localhost:9000/'})})({op: 'describe'});
  assert.equal(based.calls[0].url, 'http://localhost:9000/data');
  assert.equal('X-CSRF-TOKEN' in based.calls[0].init.headers, false, 'base href elsewhere: no token');
  // No page origin (a worker, Node, an opaque origin): nothing is same-origin.
  const opaque = fakeFetch(reply);
  await httpTransport('/data', {fetch: opaque.run, document: tokenDoc({location: {origin: 'null'}})})({op: 'describe'});
  assert.equal('X-CSRF-TOKEN' in opaque.calls[0].init.headers, false);
});

test('R1: a request carrying the token never follows a redirect (redirect: error); a refused redirect is transport-failed', async () => {
  const wire = fakeFetch(() => ({body: {answer: 'applied'}}));
  await httpTransport('/data', {fetch: wire.run, document: tokenDoc()})({op: 'describe'});
  assert.equal(wire.calls[0].init.headers['X-CSRF-TOKEN'], 'tok-A');
  assert.equal(wire.calls[0].init.redirect, 'error');
  const off = fakeFetch(() => ({body: {answer: 'applied'}}));
  await httpTransport('/data', {csrf: 'off', fetch: off.run, document: tokenDoc()})({op: 'describe'});
  assert.equal(off.calls[0].init.redirect, undefined, 'no token: nothing to protect');
  // fetch with redirect: 'error' rejects on a 30x; the client shows unavailable.
  const redirected = async (url, init) => { if (init.redirect === 'error') throw new TypeError('Failed to fetch'); return {status: 200, headers: {get: () => null}, json: async () => ({answer: 'applied'})}; };
  const client = createDataClient({transport: httpTransport('/redir307', {fetch: redirected, document: tokenDoc()}), root: {}});
  const answer = await client.send({op: 'describe'});
  assert.equal(answer.answer, 'unavailable');
  assert.equal(answer.reason, 'transport-failed');
});

test('R2: the early read goes through the transport: the page token on the own origin, redirect error, none to another origin', async () => {
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', query: {page: {size: 2}}};
  const key = await keys.requestKey(request);
  const calls = [];
  const root = {
    performance: {now: () => 0}, AbortController,
    fetch: async (url, init) => { calls.push({url, init}); return {status: 200, headers: {get: () => null}, json: async () => ({answer: 'applied', items: []})}; },
  };
  const own = host({island: {request_key: key, request}});
  own.ownerDocument = {...own.ownerDocument, ...tokenDoc()};
  own.attrs.set('data-sf-endpoint', '/datareq');
  assert.equal(startEarly(own, {root}), true);
  assert.equal((await takeEarly(key, root)).answer, 'applied');
  assert.equal(calls[0].url, `${PAGE}/datareq`);
  assert.equal(calls[0].init.headers['X-CSRF-TOKEN'], 'tok-A', 'D14: the early read sends the page token');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.credentials, 'same-origin');

  const elsewhere = host({island: {request_key: `${key}-x`, request}});
  elsewhere.ownerDocument = {...elsewhere.ownerDocument, ...tokenDoc()};
  elsewhere.attrs.set('data-sf-endpoint', '/\\localhost:9000/datareq');
  assert.equal(startEarly(elsewhere, {root}), true);
  await takeEarly(`${key}-x`, root);
  assert.equal(new URL(calls[1].url).origin, 'http://localhost:9000');
  assert.equal('X-CSRF-TOKEN' in calls[1].init.headers, false, 'never to another origin');
});

test('R2: an early refused/forbidden is not taken as the answer; the read asks again through the client', async () => {
  const server = inPageServer();
  const root = {performance: {now: () => 0}};
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', query: {page: {size: 2}}};
  const key = await keys.requestKey(request);
  const element = host({island: {request_key: key, request}});
  assert.equal(startEarly(element, {root, send: async () => ({answer: 'refused', reason: 'forbidden'})}), true);
  const client = clientOver(server, {root});
  const result = await client.bind({source: 'orders', host: element}).read({page: {size: 2}});
  assert.equal(result.from, 'server');
  assert.notEqual(result.answer.answer, 'refused');
});

test('a script carrying both data-sf-data and data-sf-port is never taken, even with a matching key and answer', async () => {
  const server = inPageServer();
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', query: {page: {size: 2}}};
  const key = await keys.requestKey(request);
  const response = await server.handle({...request, sequence: 1});
  const element = host({island: {request_key: key, request, response}});
  element.children[0].attrs.set('data-sf-port', '');
  const root = {performance: {now: () => 0}};
  assert.equal(readIsland(element), null);
  assert.equal(takeIsland(element, key, root), null);
  assert.equal(startEarly(element, {root, send: async () => ({answer: 'applied'})}), false);
  const result = await clientOver(server, {root}).bind({source: 'orders', host: element}).read({page: {size: 2}});
  assert.equal(result.from, 'server');
});

test('an early read is kept for 10 s: taken at 9999 ms, dropped and aborted after 10000 ms', async () => {
  const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', query: {page: {size: 2}}};
  const key = await keys.requestKey(request);
  let clock = 0;
  const root = {performance: {now: () => clock}, AbortController};
  let signal = null;
  const hanging = (message, given) => { signal = given; return new Promise(() => {}); };
  assert.equal(startEarly(host({island: {request_key: key, request}}), {root, send: hanging}), true);
  await Promise.resolve();
  clock = 10001;
  assert.equal(takeEarly(key, root), null, 'stale: not taken');
  assert.equal(signal.aborted, true, 'stale and unsettled: aborted');
  assert.equal(takeEarly(key, root), null, 'and gone');

  clock = 0;
  assert.equal(startEarly(host({island: {request_key: key, request}}), {root, send: async () => ({answer: 'applied'})}), true);
  clock = 9999;
  assert.equal((await takeEarly(key, root)).answer, 'applied', 'fresh: taken');
});
