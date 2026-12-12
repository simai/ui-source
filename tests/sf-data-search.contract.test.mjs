// sf-search over an sf.data source (sf.data 1.0, migration plan step D4) and
// data-sf-for on sf-pagination (design D3, "After the build"). sf-search's
// side is src/smart/search/data.mjs: a host of the panel's own port
// (simai.search-port) whose reads go through a binding. Here it runs in Node
// on a stand-in element, connected by the real connect-data to a real
// binding: over HTTP against the reference mock of the standard (it ships in
// Core; SF_DATA_MOCK points at another copy) and against small in-page
// sources for what the mock has no source for (a late answer, a failure, a
// source without aggregate or settings).
//
// sf-search: records -> results, a late answer dropped, has_more -> the
// results address, scopes only with aggregate and data-sf-scope-field,
// recent in the settings layer personal (else local), stale keeps the
// results. sf-pagination with data-sf-for: the list's page state in, its
// page change read through the list's binding (readAt). The browser half is
// the D4 probe in the evidence.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import net from 'node:net';
import {dirname, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const {createDataClient, functionTransport, httpTransport} = await import('../src/core/js/data/client.mjs');
const {connectData} = await import('../src/core/js/data/connect.mjs');
const {followData, followFor} = await import('../src/core/js/data/follow.mjs');
const {ITEMS} = await import('../src/core/js/data/items.mjs');
const {searchData, dataSearchHost, resultOf, scopesOf, kindFieldOf, searchQueryOf, moreAddressOf, settingsRecent, RECENT_SETTING} = await import('../src/smart/search/data.mjs');
const {listData} = await import('../src/smart/list/data.mjs');
const {paginationFollower} = await import('../src/smart/pagination/data.mjs');

const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));
const copy = (value) => JSON.parse(JSON.stringify(value));
async function until(check, what, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await tick(5);
  }
  assert.fail(`timed out: ${what}`);
}

// ------------------------------------------------------------------ stand-in elements

const page = new Map();
class Stand extends EventTarget {
  constructor(tag, attributes = {}) {
    super();
    this.localName = tag;
    this.attributes = new Map(Object.entries(attributes));
    this.calls = [];
    this.items = [];
    this.loading = false;
    this.hasMore = false;
    this.scope = new AbortController();
    this.ownerDocument = {readyState: 'complete', getElementById: (id) => page.get(id) ?? null,
      querySelectorAll: (selector) => (selector === '[data-sf-for]' ? [...page.values()].filter((one) => one.hasAttribute('data-sf-for')) : [])};
    if (attributes.id || attributes['data-sf-for']) page.set(attributes.id ?? `for-${page.size}`, this);
  }
  get sfScope() { return this.scope.signal; }
  getRootNode() { return this.ownerDocument; }
  hasAttribute(name) { return this.attributes.has(name); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); this.calls.push(['attr', name, String(value)]); }
  removeAttribute(name) { this.attributes.delete(name); this.calls.push(['attr', name, null]); }
  sfEventName(verb) { return `${this.localName}-${verb}`; }
  get appearance() { return this.getAttribute('appearance') ?? 'field'; }
  get current() { return Number(this.getAttribute('current') ?? 1); }
  emit(verb, detail) { return this.dispatchEvent(new CustomEvent(this.sfEventName(verb), {detail, cancelable: true})); }
  setItems(items, {hasMore = false} = {}) { this.calls.push(['setItems', items.map((item) => item.id), hasMore]); this.items = items; this.hasMore = hasMore; this.loading = false; }
  moreFailed() { this.calls.push(['moreFailed']); }
  count(name) { return this.calls.filter((call) => call[0] === name).length; }
}

// sf-search as data.mjs sees it: the hooks the element gives the adapter.
class SearchStand extends Stand {
  constructor(attributes = {}) {
    super('sf-search', attributes);
    this.local = localRecent();
    this.dataHost = null;
    this.recentShown = null;
  }
  localRecentStore() { return this.local; }
  useDataHost(host, {recentOnly = false, from = null} = {}) {
    if (!host && from && this.dataHost !== from) return;
    if (!recentOnly) this.dataHost = host;
    this.recentShown = host?.recentStore?.read() ?? null;
  }
}

// The local store's shape (js/host.js recentStore), in memory.
function localRecent() {
  let queries = [];
  return {
    local: true,
    read: () => [...queries],
    record(query) { if (query) queries = [query, ...queries.filter((one) => one !== query)]; return [...queries]; },
    recordPage: () => [...queries],
    forget(query) { queries = queries.filter((one) => one !== query); return [...queries]; },
    forgetPage: () => [...queries],
    clear() { queries = []; return []; },
  };
}

async function connect(stand, adapter, client) {
  stand.onDataConnected = (binding, context) => followData(stand, binding, context, adapter);
  const outcome = connectData(stand, {client});
  assert.equal(outcome.outcome, 'applied');
  return outcome.binding;
}
const query = (host, words, sequence, extra = {}) => host.raise('query.change', {sequence, query: words, scope: null, limit: 50, offset: 0, ...extra});

// ------------------------------------------------------------------ in-page sources

// `docs`: pages of a site with a title, a link, a section, a kind and a
// summary; search matches the title. Options: extensions, a delayed first
// answer (late), a source down (stale), describe's filter.
function docsServer({extensions = [], rows = 30, filter = {section: ['eq']}, settings = null} = {}) {
  const sections = ['guide', 'api', 'blog'];
  const data = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `Страница ${i + 1}`, link: `/docs/${i + 1}/`,
    section: sections[i % 3], kind: i === 0 ? 'action' : 'page', summary: `О странице ${i + 1}`}));
  const schema = {revision: 'd1', fields: {title: {type: 'string'}, link: {type: 'url'}, section: {type: 'enum', enum: [{value: 'guide', label: 'Руководство'}, {value: 'api', label: 'API'}, {value: 'blog', label: 'Блог'}]},
    kind: {type: 'string'}, summary: {type: 'text'}}};
  const view = {columns: [{field: 'summary', role: 'description'}]};
  const server = {
    data, calls: [], down: false, delay: null, settings: settings ?? {personal: {revision: 'v0', values: {}}},
    async handle(message) {
      server.calls.push(copy(message));
      const base = {format: 'sf.data/1.0', sequence: message.sequence};
      if (message.op === 'describe') return {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], extensions, sources: {docs: {label: 'Docs', schema, search: true, filter, paging: ['cursor'], max_page_size: 10, extensions}}};
      if (server.delay) { const wait = server.delay; server.delay = null; await tick(wait); }
      if (server.down) return {...base, answer: 'unavailable', reason: 'temporarily-unavailable', retry_after: 1};
      const q = message.query ?? {};
      let rows_ = data.filter((row) => !q.search || row.title.toLowerCase().includes(q.search.toLowerCase()));
      for (const f of q.filter ?? []) rows_ = rows_.filter((row) => row[f.field] === f.value);
      if (message.op === 'settings-read') return {...base, answer: 'applied', settings: copy(server.settings)};
      if (message.op === 'settings-write') {
        const layer = server.settings[message.layer];
        if (message.revision !== layer.revision) return {...base, answer: 'conflict', reason: 'revision-conflict', settings: {[message.layer]: copy(layer)}};
        server.settings[message.layer] = {revision: `v${Number(layer.revision.slice(1)) + 1}`, values: copy(message.settings)};
        return {...base, answer: 'applied', settings: {[message.layer]: copy(server.settings[message.layer])}};
      }
      if (message.op === 'aggregate') {
        const counts = new Map();
        for (const row of rows_) counts.set(row.section, (counts.get(row.section) ?? 0) + 1);
        return {...base, answer: 'applied', records: [...counts].map(([section, count]) => ({id: JSON.stringify([section]), section, count})), page: {size: 50, has_more: false}, cache: {record_tags: false}};
      }
      const size = q.page?.size ?? 10;
      const start = q.page?.after ? Number(q.page.after) : 0;
      const end = start + size;
      const page_ = {size, has_more: end < rows_.length, total: rows_.length};
      if (page_.has_more) page_.next = String(end);
      const echo = {page: {size}};
      if (q.search) echo.search = q.search;
      if (q.filter) echo.filter = q.filter;
      const answer = {...base, answer: 'applied', records: copy(rows_.slice(start, end)), page: page_, echo, view};
      if (message.known_schema !== schema.revision) answer.schema = schema;
      return answer;
    },
  };
  return server;
}
const clientOver = (server) => createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: {}});

async function searchOver(server, attributes = {}) {
  const stand = new SearchStand({'data-sf-source': 'docs', ...attributes});
  const binding = await connect(stand, searchData, clientOver(server));
  await until(() => Boolean(binding.describeEntry), 'describe');
  await tick(10);
  return {stand, binding, host: stand.dataHost};
}

// ------------------------------------------------------------------ the reference mock over HTTP

function findMock() {
  return [process.env.SF_DATA_MOCK, resolve(root, 'src/core/contracts/data/sf.data/1.0/mock/server.py'),
    resolve(root, '../ui-control/control/standards/backend-data/mock/server.py')].filter(Boolean).find((path) => existsSync(path)) ?? null;
}
const PYTHON = spawnSync('python3', ['--version']).status === 0;
const MOCK = PYTHON ? findMock() : null;
const noMock = MOCK ? false : 'the reference mock needs python3 (or SF_DATA_MOCK=<path to server.py>)';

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

let mock = null;
async function startMock() {
  if (mock) return mock;
  const port = await freePort();
  const child = spawn('python3', ['-I', '-B', MOCK, '--port', String(port)], {stdio: ['ignore', 'pipe', 'pipe']});
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('mock did not start')), 10000);
    child.stdout.on('data', (chunk) => { if (String(chunk).includes('mock on')) { clearTimeout(timer); done(); } });
    child.once('exit', (code) => { clearTimeout(timer); fail(new Error(`mock exited ${code}`)); });
  });
  child.unref();
  const endpoint = `http://127.0.0.1:${port}/data`;
  mock = {
    endpoint, child,
    stop: () => new Promise((done) => { if (child.exitCode !== null) { done(); return; } child.once('exit', done); process.kill(child.pid, 'SIGTERM'); }),
    reset: async () => (await fetch(endpoint, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({format: 'sf.data/1.0', op: 'x-kit-reset'})})).json(),
    client: () => {
      const send = httpTransport(endpoint, {csrf: 'off'});
      const sent = [];
      const client = createDataClient({transport: async (message, options) => { sent.push(copy(message)); return send(message, options); }, coalesce: 0, root: {}});
      return {client, sent};
    },
  };
  return mock;
}
test.after(async () => { await mock?.stop(); });

// ------------------------------------------------------------------ sf-search

test('sf-search: the mock\'s orders searched by query.search; scopes by aggregate on status; recent in the personal settings layer', {skip: noMock}, async () => {
  const server = await startMock();
  await server.reset();
  const {client, sent} = server.client();
  const stand = new SearchStand({'data-sf-source': 'orders', 'data-sf-scope-field': 'status'});
  const binding = await connect(stand, searchData, client);
  await until(() => sent.some((m) => m.op === 'settings-read') && stand.recentShown !== null, 'settings read');
  assert.equal(sent.filter((m) => m.op === 'read').length, 0, 'nothing is read before a search');
  const host = stand.dataHost;
  assert.deepEqual(host.capabilities, ['recent', 'scopes'], 'orders declare aggregate');
  const answer = await query(host, 'A-102', 1);
  assert.equal(answer.answer, 'applied');
  assert.equal(answer.sequence, 1);
  const read = sent.filter((m) => m.op === 'read').at(-1);
  assert.equal(read.query.search, 'A-102');
  assert.ok(answer.data.results.length > 0 && answer.data.results.every((r) => r.title.startsWith('A-102')), JSON.stringify(answer.data.results.map((r) => r.title)));
  assert.ok(answer.data.results.every((r) => ['new', 'paid', 'closed'].includes(r.group)), 'group is the status value');
  const aggregate = sent.find((m) => m.op === 'aggregate');
  assert.deepEqual(aggregate.query, {search: 'A-102', group_by: ['status']});
  assert.deepEqual(aggregate.measures, [{fn: 'count', as: 'count'}]);
  assert.ok(answer.data.scopes.length > 0);
  for (const scope of answer.data.scopes) {
    assert.equal(scope.count, answer.data.results.filter((r) => r.group === scope.id).length, `count of ${scope.id}`);
    assert.ok(['New', 'Paid', 'Closed'].includes(scope.label), 'label from the enum');
  }
  // A pressed scope: status offers eq, so the read filters by it.
  const scoped = await query(host, 'A-10', 2, {scope: 'paid'});
  assert.deepEqual(sent.filter((m) => m.op === 'read').at(-1).query.filter, [{field: 'status', op: 'eq', value: 'paid'}]);
  assert.ok(scoped.data.results.every((r) => r.group === 'paid'));
  // Recent: written to the personal layer, read back by a new binding.
  const opened = await host.raise('result.open', {id: answer.data.results[0].id, query: 'A-102', url: null});
  assert.deepEqual(opened.data.recent, ['A-102']);
  const write = sent.find((m) => m.op === 'settings-write');
  assert.equal(write.layer, 'personal');
  assert.deepEqual(write.settings[RECENT_SETTING].queries, ['A-102']);
  assert.deepEqual(binding.settings.personal.values[RECENT_SETTING].queries, ['A-102']);
  assert.ok(binding.settings.package, 'the other layers stay after a write');
  const again = server.client();
  const second = new SearchStand({'data-sf-source': 'orders'});
  await connect(second, searchData, again.client);
  await until(() => Array.isArray(second.recentShown) && second.recentShown.length === 1, 'recent read back');
  assert.deepEqual(second.recentShown, ['A-102']);
  const cleared = await second.dataHost.raise('recent.clear', {});
  assert.deepEqual(cleared.data.recent, []);
});

test('sf-search: records become results by roles; kind from the kind field; total and the results address from the page stream', async () => {
  const server = docsServer();
  const {stand, host} = await searchOver(server, {'data-sf-more': '/search/?from=box'});
  const answer = await query(host, 'страница 1', 7);
  assert.equal(answer.sequence, 7);
  const {results, total, more} = answer.data;
  assert.equal(results.length, 10, 'one page');
  assert.equal(total, 11, 'page.total');
  assert.equal(more, '/search/?from=box&q=%D1%81%D1%82%D1%80%D0%B0%D0%BD%D0%B8%D1%86%D0%B0%201', 'has_more: the page\'s results address with q=');
  assert.deepEqual(results[1], {id: '10', group: '', title: 'Страница 10', path: null, snippet: 'О странице 10', icon: null, shortcut: null, kind: 'page', url: '/docs/10/'});
  assert.equal(results[0].kind, 'action', 'kind field');
  assert.equal(results[0].url, null, 'a command has no url');
  assert.deepEqual(host.capabilities, ['recent'], 'no aggregate: no scopes');
  assert.equal(answer.data.scopes, undefined);
  assert.equal(server.calls.filter((m) => m.op === 'aggregate').length, 0);
  // No results address on the page: has_more alone gives no link.
  stand.attributes.delete('data-sf-more');
  assert.equal((await query(host, 'страница 1', 8)).data.more, undefined);
  // The last page: no has_more, no address.
  stand.setAttribute('data-sf-more', '/search/');
  assert.equal((await query(host, 'страница 30', 9)).data.more, undefined);
});

test('sf-search: the empty query reads nothing and answers the recent list; recent stays local without settings', async () => {
  const server = docsServer();
  const {stand, host} = await searchOver(server);
  const empty = await query(host, '', 1);
  assert.deepEqual(empty.data, {results: [], echo: {query: '', scope: null}, recent: []});
  assert.equal(server.calls.filter((m) => m.op === 'read').length, 0);
  await query(host, 'страница 2', 2);
  const opened = await host.raise('result.open', {id: '2', query: 'страница 2'});
  assert.deepEqual(opened.data.recent, ['страница 2']);
  assert.deepEqual(stand.local.read(), ['страница 2'], 'kept where the built-in hosts keep it');
  assert.equal(server.calls.filter((m) => m.op.startsWith('settings')).length, 0, 'no settings op on a source without settings');
  assert.deepEqual((await host.raise('recent.forget', {query: 'страница 2'})).data.recent, []);
});

test('sf-search: a late answer is dropped by the binding; the panel gets nothing to draw from it', async () => {
  const server = docsServer();
  const {binding, host} = await searchOver(server);
  server.delay = 60;
  const first = query(host, 'страница 1', 1);
  await tick(5);
  const second = await query(host, 'страница 2', 2);
  const late = await first;
  assert.equal(second.answer, 'applied');
  assert.deepEqual(second.data.results.map((r) => r.title), ['Страница 2', 'Страница 20', 'Страница 21', 'Страница 22', 'Страница 23', 'Страница 24', 'Страница 25', 'Страница 26', 'Страница 27', 'Страница 28']);
  assert.notEqual(late.answer, 'applied', 'the late read is not answered as applied');
  assert.equal(late.late, true);
  assert.notEqual(late.sequence, 1, 'its sequence is not the one asked, so the panel drops it');
  assert.equal(binding.echo.search, 'страница 2', 'the binding holds the newer answer');
});

test('sf-search: scopes need aggregate and data-sf-scope-field; a scope without eq in describe is split by the panel', async () => {
  const withoutField = await searchOver(docsServer({extensions: ['aggregate']}));
  assert.deepEqual(withoutField.host.capabilities, ['recent']);
  assert.equal((await query(withoutField.host, 'страница', 1)).data.scopes, undefined);
  const plain = docsServer();
  const withoutAggregate = await searchOver(plain, {'data-sf-scope-field': 'section'});
  assert.deepEqual(withoutAggregate.host.capabilities, ['recent'], 'the field alone is no scope');
  assert.equal((await query(withoutAggregate.host, 'страница', 1)).data.scopes, undefined);
  assert.equal(plain.calls.filter((m) => m.op === 'aggregate').length, 0);
  const server = docsServer({extensions: ['aggregate'], filter: {}});
  const {host} = await searchOver(server, {'data-sf-scope-field': 'section'});
  assert.deepEqual(host.capabilities, ['recent', 'scopes']);
  const answer = await query(host, 'страница', 1);
  assert.deepEqual(answer.data.scopes, [{id: 'guide', label: 'Руководство', count: 10}, {id: 'api', label: 'API', count: 10}, {id: 'blog', label: 'Блог', count: 10}]);
  await query(host, 'страница', 2, {scope: 'api'});
  assert.equal(server.calls.filter((m) => m.op === 'read').at(-1).query.filter, undefined, 'no eq offered: no filter sent');
  const unknownField = await searchOver(docsServer({extensions: ['aggregate']}), {'data-sf-scope-field': 'nope'});
  assert.deepEqual(unknownField.host.capabilities, ['recent'], 'a field the schema lacks is no scope');
});

test('sf-search: stale keeps the last results; a refusal passes through', async () => {
  const server = docsServer();
  const {binding, host} = await searchOver(server);
  const shown = await query(host, 'страница 3', 1);
  server.down = true;
  const stale = await query(host, 'страница 4', 2);
  assert.equal(binding.status, 'stale');
  assert.equal(stale.answer, 'applied');
  assert.equal(stale.data.stale, true);
  assert.deepEqual(stale.data.results, shown.data.results, 'the last results kept');
  assert.equal(stale.data.echo.query, 'страница 3', 'the question those results answer');
  // Never shown, then down: unavailable, the panel's error row.
  const fresh = docsServer();
  fresh.down = true;
  const other = await searchOver(fresh);
  const failed = await query(other.host, 'x', 1);
  assert.equal(failed.answer, 'unavailable');
  assert.equal(failed.sequence, 1);
  assert.equal((await other.host.raise('result.preview', {sequence: 2, id: '1'})).reason, 'capability-not-provided');
});

test('sf-search: settings recent writes again after a conflict and keeps the layer\'s other settings', async () => {
  const server = docsServer({extensions: ['settings'], settings: {personal: {revision: 'v3', values: {columns: [{field: 'title'}]}}}});
  const {stand, binding, host} = await searchOver(server);
  await until(() => Array.isArray(stand.recentShown), 'recent read');
  // Someone else writes the layer meanwhile.
  server.settings.personal = {revision: 'v4', values: {columns: [{field: 'title'}], [RECENT_SETTING]: {queries: ['чужой'], pages: []}}};
  const opened = await host.raise('result.open', {id: 'x', query: 'мой'});
  assert.deepEqual(opened.data.recent, ['мой']);
  const writes = server.calls.filter((m) => m.op === 'settings-write');
  assert.equal(writes.length, 2, 'conflict, read, write again');
  assert.equal(writes[1].revision, 'v4');
  assert.deepEqual(server.settings.personal.values.columns, [{field: 'title'}], 'other settings kept');
  assert.equal(binding.settings.personal.revision, 'v5');
});

test('sf-search: the mappings', () => {
  const schema = {fields: {name: {type: 'string'}, url: {type: 'url'}, type: {type: 'enum', enum: [{value: 'action', label: 'Команда'}]}, kind: {type: 'string'}, area: {type: 'ref'}}};
  assert.equal(kindFieldOf(schema), 'kind');
  assert.equal(kindFieldOf(schema, null, 'title:name kind:type'), 'type');
  assert.equal(kindFieldOf(schema, {columns: [{field: 'type', role: 'kind'}]}), 'type');
  assert.equal(kindFieldOf({fields: {kind: {type: 'integer'}}}), null, 'a kind field that is not a string or enum');
  const roles = ITEMS.rolesOf(schema);
  const result = resultOf({id: 5, name: 'Оплата', url: 'javascript:alert(1)', type: 'x', kind: 'page', area: {id: 'a1', label: 'Финансы'}}, {roles, schema, kit: ITEMS, kindField: 'kind', scopeField: 'area'});
  assert.equal(result.url, null, 'an address that fails the url rule is no link');
  assert.equal(result.group, 'a1', 'a ref scope is its id');
  assert.equal(resultOf({id: 6, url: '/x'}, {roles, schema, kit: ITEMS}), null, 'no title, no result');
  assert.deepEqual(scopesOf([{id: '["a1"]', area: {id: 'a1', label: 'Финансы'}, count: 2}, {id: 'other', sys: {other: true}, count: 9}, {id: '[null]', area: null, count: 1}], 'area', {schema, kit: ITEMS}),
    [{id: 'a1', label: 'Финансы', count: 2}]);
  assert.deepEqual(searchQueryOf({query: '  счёт ', scope: 'a1', scopeField: 'area', offers: {filter: {area: ['eq']}}, size: 50, maxSize: 20}),
    {search: 'счёт', filter: [{field: 'area', op: 'eq', value: 'a1'}], page: {size: 20}});
  assert.deepEqual(searchQueryOf({query: 'x', scope: 'a1', scopeField: 'area', offers: {filter: {}}}), {search: 'x', page: {size: 50}});
  assert.equal(moreAddressOf('/search/#top', 'a b'), '/search/?q=a%20b#top');
  assert.equal(moreAddressOf('', 'a'), '');
});

test('sf-search: dataSearchHost answers the port\'s envelope (intent unknown, commands not announced)', async () => {
  const server = docsServer();
  const {host} = await searchOver(server);
  assert.equal(host.port, 'simai.search-port');
  assert.ok(!host.capabilities.includes('actions') && !host.capabilities.includes('popular') && !host.capabilities.includes('preview') && !host.capabilities.includes('spelling'));
  assert.equal((await host.raise('nope', {})).reason, 'intent-unknown');
  assert.equal((await host.raise('action.run', {sequence: 1})).reason, 'capability-not-provided');
  const step = await query(host, 'x', 3, {step: 'cmd'});
  assert.deepEqual(step.data.results, [], 'a step has no sf.data member');
  assert.equal(typeof dataSearchHost, 'function');
  assert.equal(typeof settingsRecent, 'function');
});

// ------------------------------------------------------------------ sf-pagination data-sf-for

// An offset source with its total, the way a numbered pager wants it.
function offsetServer(rows = 23) {
  const data = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `Row ${i + 1}`}));
  const schema = {revision: 's1', fields: {title: {type: 'string'}}};
  const server = {
    calls: [],
    async handle(message) {
      server.calls.push(copy(message));
      if (message.op === 'describe') return {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], sources: {things: {label: 'Things', schema, paging: ['offset'], max_page_size: 50}}};
      const q = message.query ?? {};
      const size = q.page?.size ?? 10;
      const number = q.page?.number ?? 1;
      const start = (number - 1) * size;
      const page_ = {size, has_more: start + size < data.length};
      if (q.page?.number) { page_.number = number; page_.total = data.length; }
      const answer = {format: 'sf.data/1.0', sequence: message.sequence, answer: 'applied', records: copy(data.slice(start, start + size)), page: page_, echo: {page: {size}}};
      if (message.known_schema !== schema.revision) answer.schema = schema;
      return answer;
    },
  };
  return server;
}

test('sf-pagination data-sf-for: the list\'s page state in, a page change read through the list\'s binding', async () => {
  page.clear();
  const server = offsetServer();
  const client = createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: {}});
  const list = new Stand('sf-list', {id: 'orders-list', 'data-sf-source': 'things'});
  const pager = new Stand('sf-pagination', {'data-sf-for': 'orders-list', appearance: 'numbers', 'page-size': '5'});
  // The pager stands before the list connects: it waits for its binding.
  const entry = followFor(pager, paginationFollower);
  assert.ok(entry);
  const binding = await connect(list, listData, client);
  await until(() => pager.getAttribute('total') === '23', 'the total from the list\'s binding');
  assert.equal(pager.getAttribute('current'), '1');
  assert.deepEqual(list.items.map((row) => row.id), ['1', '2', '3', '4', '5'], 'the list shows the pager\'s page');
  // The list is paged from its first read: the pager's page (size 5, page 1
  // by number over an offset source), read once (desk return R1 (3)).
  const reads = server.calls.filter((m) => m.op === 'read');
  assert.equal(reads.length, 1, 'one read: the pager\'s page');
  assert.deepEqual(reads[0].query.page, {size: 5, number: 1});
  pager.emit('change', {previous: 1, current: 2});
  await until(() => pager.getAttribute('current') === '2' && list.items[0]?.id === '6', 'page 2');
  assert.equal(server.calls.at(-1).query.page.number, 2);
  assert.deepEqual(list.items.map((row) => row.id), ['6', '7', '8', '9', '10']);
  assert.equal(pager.__sfDataFollow.ctx.binding, binding, 'one binding');
  // The list takes another binding: the pager follows it.
  const before = pager.__sfDataFollow;
  connect(list, listData, client);
  await until(() => pager.__sfDataFollow !== before, 'refollowed');
  assert.equal(pager.__sfDataFollow.ctx.binding, list.__sfDataEntry.binding);
  // The pager's scope ends: it stops following.
  pager.scope.abort();
  assert.equal(pager.__sfDataFor, null);
});

// A source that names offset paging first and answers its own default size
// (20) with a page number when none was asked for -- the desk's `staff` (R1);
// cursor-first, it answers by cursor without a number.
function pagedServer({rows = 36, paging = ['offset', 'cursor']} = {}) {
  const data = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `Row ${i + 1}`}));
  const schema = {revision: 's1', fields: {title: {type: 'string'}}};
  const offsetFirst = paging[0] === 'offset';
  const server = {
    calls: [],
    async handle(message) {
      server.calls.push(copy(message));
      if (message.op === 'describe') return {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], sources: {things: {label: 'Things', schema, paging, max_page_size: 20}}};
      const q = message.query ?? {};
      const size = Math.min(20, q.page?.size ?? 20);
      let start = 0;
      if (q.page?.after !== undefined) start = Number(q.page.after);
      else if (q.page?.number) start = (q.page.number - 1) * size;
      const page_ = {size, has_more: start + size < data.length};
      if (page_.has_more) page_.next = String(start + size);
      if (q.page?.number || (offsetFirst && q.page?.after === undefined)) { page_.number = Math.floor(start / size) + 1; page_.total = data.length; }
      const answer = {format: 'sf.data/1.0', sequence: message.sequence, answer: 'applied', records: copy(data.slice(start, start + size)), page: page_, echo: {page: {size}}};
      if (message.known_schema !== schema.revision) answer.schema = schema;
      return answer;
    },
  };
  return server;
}
const clientFor = (server) => createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: {}});
const ids = (stand) => stand.items.map((row) => row.id);

test('sf-pagination data-sf-for (R1 1, 2): the followed list is paged while the pager follows it -- no more of its own, its load-more reads nothing', async () => {
  page.clear();
  const server = pagedServer({paging: ['cursor']});
  const list = new Stand('sf-list', {id: 'paged-list', 'data-sf-source': 'things'});
  await connect(list, listData, clientFor(server));
  await until(() => list.count('setItems') === 1, 'the list\'s own first page');
  assert.equal(list.hasMore, true, 'alone, the list draws its own continuation');
  const pager = new Stand('sf-pagination', {'data-sf-for': 'paged-list', appearance: 'numbers', 'page-size': '20'});
  const entry = followFor(pager, paginationFollower);
  assert.equal(list.__sfDataPager, pager, 'paged while followed');
  assert.equal(list.count('setItems'), 2, 'drawn again at once');
  assert.equal(list.hasMore, false, 'paged: no Show more, no end-of-list request');
  // The list's own request (a scroll to its end before the redraw): no read,
  // no failure, drawn again without more.
  const before = server.calls.length;
  list.emit('load-more', {direction: 'after'});
  await tick(20);
  assert.equal(server.calls.length, before, 'nothing read');
  assert.equal(list.count('moreFailed'), 0, 'not a failure');
  assert.equal(list.hasMore, false);
  assert.deepEqual(await list.__sfDataFollow.more(), null, 'more() is a no-op while paged');
  // The pager stops following: the list draws its own continuation again.
  pager.scope.abort();
  assert.equal(entry.target.__sfDataPager, null);
  assert.equal(list.hasMore, true);
});

test('sf-pagination data-sf-for (R1 3): over an offset-first source the list\'s first read is the pager\'s page -- page-size 5, page 1 by number; page 2 stays after the list asks for more', async () => {
  page.clear();
  const server = pagedServer();
  const list = new Stand('sf-list', {id: 'staff-list', 'data-sf-source': 'things'});
  const pager = new Stand('sf-pagination', {'data-sf-for': 'staff-list', appearance: 'numbers', 'page-size': '5'});
  followFor(pager, paginationFollower);
  await connect(list, listData, clientFor(server));
  await until(() => pager.getAttribute('total') === '36', 'the total');
  const reads = () => server.calls.filter((m) => m.op === 'read');
  assert.equal(reads().length, 1);
  assert.deepEqual(reads()[0].query.page, {size: 5, number: 1});
  assert.deepEqual(ids(list), ['1', '2', '3', '4', '5']);
  assert.equal(pager.getAttribute('page-size'), '5', 'the page\'s size is kept');
  assert.equal(list.hasMore, false);
  pager.emit('change', {previous: 1, current: 2});
  // The list's end comes into reach as the person scrolls to the pager.
  list.emit('load-more', {direction: 'after'});
  await until(() => pager.getAttribute('current') === '2' && ids(list)[0] === '6', 'page 2');
  await tick(30);
  assert.deepEqual(ids(list), ['6', '7', '8', '9', '10'], 'page 2 alone, not pages 1 and 2');
  assert.equal(reads().length, 2, 'the list\'s request read nothing');
  assert.ok(!pager.calls.some((call) => call[1] === 'page-size' && call[2] !== '5'), 'page-size never written other than 5');
});

test('sf-pagination data-sf-for (R1 3, browser order): a pager on the page not yet defined is waited for; the list reads the pager\'s page once', async () => {
  page.clear();
  const server = pagedServer();
  const list = new Stand('sf-list', {id: 'waits', 'data-sf-source': 'things'});
  const pager = new Stand('sf-pagination', {'data-sf-for': 'waits', appearance: 'numbers', 'page-size': '5'});
  let define;
  const defined = new Promise((done) => { define = done; });
  const before = globalThis.customElements;
  globalThis.customElements = {whenDefined: () => defined};
  try {
    await connect(list, listData, clientFor(server));
    await tick(30);
    assert.equal(server.calls.filter((m) => m.op === 'read').length, 0, 'no read while the pager is coming');
    // The pager's element is defined and connects: it follows the list.
    followFor(pager, paginationFollower);
    define();
    await until(() => pager.getAttribute('total') === '36', 'the pager\'s page');
    const reads = server.calls.filter((m) => m.op === 'read');
    assert.equal(reads.length, 1, 'one read');
    assert.deepEqual(reads[0].query.page, {size: 5, number: 1});
    assert.deepEqual(ids(list), ['1', '2', '3', '4', '5']);
  } finally {
    globalThis.customElements = before;
  }
});

test('sf-pagination data-sf-for (R1 4): a first page at another size is read again at the page\'s size, the wrong size never written; a capped size is not read in a loop', async () => {
  // A numbered pager reads by number whenever the source pages by offset at
  // all; a cursor-only source is read again from its first page.
  for (const paging of [['offset', 'cursor'], ['cursor']]) {
    page.clear();
    const server = pagedServer({paging});
    const list = new Stand('sf-list', {id: 'late-pager', 'data-sf-source': 'things'});
    // The list reads before the pager follows it: its own default size (20).
    await connect(list, listData, clientFor(server));
    await until(() => list.count('setItems') === 1, `${paging[0]}: the list's own first page`);
    assert.equal(list.items.length, 20);
    const pager = new Stand('sf-pagination', {'data-sf-for': 'late-pager', appearance: 'numbers', 'page-size': '5'});
    followFor(pager, paginationFollower);
    await until(() => list.items.length === 5 && pager.getAttribute('has-next') === '', `${paging[0]}: read again at 5`);
    const last = server.calls.filter((m) => m.op === 'read').at(-1);
    assert.equal(last.query.page.size, 5);
    if (paging[0] === 'offset') {
      assert.equal(last.query.page.number, 1, 'offset: by number');
      assert.equal(pager.getAttribute('total'), '36');
    } else {
      assert.equal(last.query.page.number, undefined, 'cursor: the first page');
    }
    assert.ok(!pager.calls.some((call) => call[1] === 'page-size' && call[2] === '20'), `${paging[0]}: 20 never written into page-size`);
    assert.equal(pager.getAttribute('page-size'), '5');
    assert.equal(server.calls.filter((m) => m.op === 'read').length, 2, `${paging[0]}: read again once`);
  }
  // A size the source caps (page-size 50 over max 20): asked once, drawn at
  // the page's size, never read again in a loop.
  page.clear();
  const capped = pagedServer();
  const list = new Stand('sf-list', {id: 'capped', 'data-sf-source': 'things'});
  const pager = new Stand('sf-pagination', {'data-sf-for': 'capped', appearance: 'numbers', 'page-size': '50'});
  followFor(pager, paginationFollower);
  await connect(list, listData, clientFor(capped));
  await until(() => pager.getAttribute('total') === '36', 'capped: drawn');
  await tick(30);
  assert.equal(capped.calls.filter((m) => m.op === 'read').length, 1, 'capped: one read');
  assert.equal(pager.getAttribute('page-size'), '50', 'the page\'s page-size wins over the answer\'s');
});

test('sf-pagination data-sf-for (desk remark 1): a new query read on page 2 brings the pager to page 1 with its number and total, offset-first and cursor-first', async () => {
  for (const paging of [['offset', 'cursor'], ['cursor', 'offset']]) {
    page.clear();
    const server = pagedServer({paging});
    const list = new Stand('sf-list', {id: 'narrowed', 'data-sf-source': 'things'});
    const pager = new Stand('sf-pagination', {'data-sf-for': 'narrowed', appearance: 'numbers', 'page-size': '5'});
    followFor(pager, paginationFollower);
    await connect(list, listData, clientFor(server));
    await until(() => pager.getAttribute('total') === '36', `${paging[0]}: page 1`);
    pager.emit('change', {previous: 1, current: 2});
    await until(() => pager.getAttribute('current') === '2' && ids(list)[0] === '6', `${paging[0]}: page 2`);
    // The list's query is read anew (as a search narrowing it would be).
    await list.__sfDataFollow.read({page: {size: 5}});
    await until(() => pager.getAttribute('current') === '1' && ids(list)[0] === '1', `${paging[0]}: back to page 1`);
    assert.equal(pager.getAttribute('total'), '36', `${paging[0]}: the total comes with page 1`);
    assert.equal(pager.getAttribute('page-size'), '5');
  }
});

test('sf-pagination data-sf-for: its own data-sf-source keeps its own binding; an unknown id follows nothing', async () => {
  page.clear();
  new Stand('sf-list', {id: 'a'});
  const own = new Stand('sf-pagination', {'data-sf-for': 'a', 'data-sf-source': 'things'});
  assert.equal(followFor(own, paginationFollower), null);
  const lost = new Stand('sf-pagination', {'data-sf-for': 'missing'});
  const entry = followFor(lost, paginationFollower);
  await tick(5);
  assert.equal(entry.target, null);
  assert.equal(lost.__sfDataFollow, undefined);
});

test('sf-search and sf-pagination wire the adapters; neither carries the data chunk', async () => {
  const {readFileSync} = await import('node:fs');
  const search = readFileSync(resolve(root, 'src/smart/search/index.js'), 'utf8');
  assert.match(search, /connectDeclared\(this\);/u);
  assert.match(search, /onDataConnected\(binding, context\) \{\s+followData\(this, binding, context, searchData\);/u);
  // The page's port first, then the source's host, then the built-in one.
  assert.match(search, /if \(connected && typeof connected\.raise === 'function'\) return connected;\s+if \(this\._dataHost\) return this\._dataHost;\s+return this\.builtinHost\(\);/u);
  const pagination = readFileSync(resolve(root, 'src/smart/pagination/index.js'), 'utf8');
  assert.match(pagination, /connectDeclared\(this\);[\s\S]{0,200}followFor\(this, paginationFollower\);/u);
  for (const source of [search, pagination]) assert.doesNotMatch(source, /data\/(client|binding|index|connect)\.mjs/u);
});
