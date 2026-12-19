// Page-fed lists (sf.data 1.0, migration plan step D3; design
// ui-control control/standards/backend-data/migration/d3/DESIGN.md): sf-list,
// sf-list-feed, sf-pagination, sf-tree, sf-menu and sf-gallery draw a source
// named by data-sf-source through their own properties path. The component
// side is core/js/data/follow.mjs and each component's data.mjs (pure); here
// they run in Node on a stand-in element that records the properties path's
// calls, connected by the real connect-data (connect.mjs) to a real binding:
// over HTTP against the reference mock of the standard (it ships in Core,
// src/core/contracts/data/sf.data/1.0/mock; SF_DATA_MOCK points at another
// copy) and against small in-page sources for what the mock has no source
// for (a feed that starts at its newest page, pictures, failures).
//
// Per component: records -> items, more (or its paging), stale keeps the
// items, and nothing new is drawn on a refusal. The browser half (real
// clicks on the built bundles) is the D3 probe in the evidence.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import net from 'node:net';
import {dirname, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const {createDataClient, functionTransport, httpTransport} = await import('../src/core/js/data/client.mjs');
const {connectData} = await import('../src/core/js/data/connect.mjs');
const {connectDeclared, followData, followFor, nestByParent} = await import('../src/core/js/data/follow.mjs');
const {listData, listItemOf} = await import('../src/smart/list/data.mjs');
const {feedData, feedItemOf} = await import('../src/smart/list-feed/data.mjs');
const {paginationData, paginationFollower, paginationStateOf} = await import('../src/smart/pagination/data.mjs');
const {treeData, treeItemOf} = await import('../src/smart/tree/data.mjs');
const {menuData, menuItemOf} = await import('../src/smart/menu/data.mjs');
const {galleryData, slideOf} = await import('../src/smart/gallery/data.mjs');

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

// ------------------------------------------------------------------ a stand-in element

// The element as follow.mjs sees it: attributes, events by sfEventName, and
// the properties path of the component, recorded.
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
    this.ownerDocument = {
      createElement: (name) => ({localName: name, attributes: new Map(), children: [], textContent: '',
        setAttribute(key, value) { this.attributes.set(key, String(value)); },
        append(...nodes) { this.children.push(...nodes); }}),
    };
  }
  get sfScope() { return this.scope.signal; }
  hasAttribute(name) { return this.attributes.has(name); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); this.calls.push(['attr', name, String(value)]); }
  removeAttribute(name) { this.attributes.delete(name); this.calls.push(['attr', name, null]); }
  sfEventName(verb) { return `${this.localName}-${verb}`; }
  get appearance() { return this.getAttribute('appearance') ?? 'field'; }
  get current() { return Number(this.getAttribute('current') ?? 1); }
  emit(verb, detail, {cancel = false} = {}) {
    const event = new CustomEvent(this.sfEventName(verb), {detail, cancelable: true});
    if (cancel) this.addEventListener(event.type, (e) => e.preventDefault(), {once: true});
    return this.dispatchEvent(event);
  }
  // sf-list / sf-list-feed
  setItems(items, {hasMore = false} = {}) { this.calls.push(['setItems', items.map((item) => item.id), hasMore]); this.items = items; this.hasMore = hasMore; this.loading = false; }
  prependItems(items, {hasMore = false} = {}) { this.calls.push(['prependItems', items.map((item) => item.id), hasMore]); this.items = [...items, ...this.items]; this.hasMore = hasMore; }
  moreFailed() { this.calls.push(['moreFailed']); }
  earlierFailed() { this.calls.push(['earlierFailed']); }
  loadFailed(failure) { this.calls.push(['loadFailed', failure.kind, failure.text ?? null]); this.failure = failure; this.loading = false; }
  // sf-gallery
  setSlot(name, ...nodes) { this.calls.push(['setSlot', name, nodes.length]); this.slides = nodes; }
  count(name) { return this.calls.filter((call) => call[0] === name).length; }
}

/** Connects a stand-in through connect-data with `adapter` as its hook. */
async function connect(stand, adapter, client) {
  stand.onDataConnected = (binding, context) => followData(stand, binding, context, adapter);
  const outcome = connectData(stand, {client});
  assert.equal(outcome.outcome, 'applied');
  return outcome.binding;
}

// ------------------------------------------------------------------ in-page sources

// `list`: the rows of a source; `feed`: a source whose first page is its
// newest one (page.prev given), as a chat or a log answers (SPEC §5.3 prev,
// §5.9 older items); `photos`: a file field; `down`: unavailable from now on.
function pageServer({rows = 12, extensions = [], paging = ['cursor', 'offset'], fields = null, feed = false, refuse = false} = {}) {
  const data = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `Row ${i + 1}`, photo: {id: `f${i + 1}`, name: `p${i + 1}.jpg`, size: 1, mime: 'image/jpeg', url: `/img/${i + 1}.jpg`}, note: `note ${i + 1}`}));
  const schema = {revision: 's1', fields: fields ?? {title: {type: 'string'}, photo: {type: 'file'}, note: {type: 'text'}}};
  const server = {
    data, calls: [], down: false,
    async handle(message) {
      server.calls.push(copy(message));
      const base = {format: 'sf.data/1.0', sequence: message.sequence};
      if (message.op === 'describe') return {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], extensions, sources: {things: {label: 'Things', schema, paging, max_page_size: 50, extensions}}};
      if (server.down) return {...base, answer: 'unavailable', reason: 'temporarily-unavailable', retry_after: 1};
      if (refuse) return {...base, answer: 'refused', reason: 'forbidden'};
      const q = message.query ?? {};
      const size = q.page?.size ?? 5;
      let start;
      if (q.page?.before !== undefined) start = Math.max(0, Number(q.page.before) - size);
      else if (q.page?.after !== undefined) start = Number(q.page.after);
      else if (q.page?.number) start = (q.page.number - 1) * size;
      else start = feed ? Math.max(0, data.length - size) : 0;
      const end = q.page?.before !== undefined ? Number(q.page.before) : start + size;
      const page = {size};
      if (q.page?.before !== undefined) {
        page.has_more = start > 0;
        if (start > 0) page.prev = String(start);
      } else {
        page.has_more = end < data.length;
        if (page.has_more) page.next = String(end);
        if (start > 0) page.prev = String(start);
      }
      if (q.page?.number) { page.number = q.page.number; page.total = data.length; }
      const answer = {...base, answer: 'applied', records: copy(data.slice(start, end)), page, echo: {page: {size}}};
      if (message.known_schema !== schema.revision) answer.schema = schema;
      return answer;
    },
  };
  return server;
}
const clientOver = (server) => createDataClient({transport: functionTransport((message) => server.handle(message)), coalesce: 0, root: {}});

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
    // This test's own server, by its own PID only.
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

// ------------------------------------------------------------------ declarative connection

test('a page without data-sf-source does not connect (no data chunk); with it, once', async () => {
  let asked = 0;
  const plain = new Stand('sf-list');
  plain.connectData = () => { asked += 1; return {outcome: 'applied'}; };
  assert.equal(connectDeclared(plain), null);
  assert.equal(asked, 0);
  const bound = new Stand('sf-list', {'data-sf-source': 'orders'});
  bound.connectData = async () => { asked += 1; return {outcome: 'applied'}; };
  const first = connectDeclared(bound);
  assert.equal(connectDeclared(bound), first, 'a second connect while the first is on its way is the same');
  await first;
  assert.equal(asked, 1);
  bound.__sfDataEntry = {binding: {}};
  assert.equal(connectDeclared(bound), null, 'a connected element is not connected again');
  // Each of the six calls it when it connects, and hands its hook to followData.
  for (const [folder, adapter] of [['list', 'listData'], ['list-feed', 'feedData'], ['pagination', 'paginationData'], ['tree', 'treeData'], ['menu', 'menuData'], ['gallery', 'galleryData']]) {
    const source = readFileSync(resolve(root, `src/smart/${folder}/index.js`), 'utf8');
    assert.match(source, /connectDeclared\(this\);/u, folder);
    assert.match(source, new RegExp(`onDataConnected\\(binding, context\\) \\{\\s+followData\\(this, binding, context, ${adapter}\\);`, 'u'), folder);
    assert.match(source, /from ["']\.\.\/\.\.\/core\/js\/data\/follow\.mjs["']/u, folder);
    assert.doesNotMatch(source, /data\/(client|binding|index|connect)\.mjs/u, `${folder} carries none of the chunk`);
  }
});

// ------------------------------------------------------------------ sf-list

test('sf-list: the mock\'s orders become rows, Show more appends the next page, a cancelled request reads nothing', {skip: noMock}, async () => {
  const server = await startMock();
  await server.reset();
  const {client, sent} = server.client();
  const list = new Stand('sf-list', {'data-sf-source': 'orders'});
  await connect(list, listData, client);
  assert.equal(list.loading, true, 'loading until the first answer');
  await until(() => list.count('setItems') === 1, 'first page');
  // No view: the first string field (number) is the title (DESIGN option 1 fallback).
  assert.equal(list.items.length, 10);
  assert.deepEqual(list.items[0], {id: '1025', text: 'A-1025'});
  assert.equal(list.hasMore, true);
  list.emit('load-more', {direction: 'after', after: '1016'});
  await until(() => list.count('setItems') === 2, 'second page');
  assert.equal(list.items.length, 20);
  assert.equal(list.items[10].id, '1015');
  const reads = sent.filter((message) => message.op === 'read');
  assert.ok(reads.at(-1).query.page.after, 'Show more continued with the cursor (§5.9)');
  // A listener on the page that cancels load-more keeps the binding still.
  const before = sent.length;
  list.emit('load-more', {direction: 'after'}, {cancel: true});
  await tick(30);
  assert.equal(sent.length, before);
  // The override names another field as the title.
  const named = new Stand('sf-list', {'data-sf-source': 'orders', 'data-sf-fields': 'title:note description:number'});
  await connect(named, listData, server.client().client);
  await until(() => named.count('setItems') === 1, 'override page');
  assert.deepEqual(named.items[0], {id: '1025', text: '', supporting: 'A-1025'});
});

test('sf-list: stale keeps the rows and ends the request; a refusal with nothing shown leaves the empty state', async () => {
  const server = pageServer();
  const list = new Stand('sf-list', {'data-sf-source': 'things'});
  const binding = await connect(list, listData, clientOver(server));
  await until(() => list.count('setItems') === 1, 'first page');
  assert.deepEqual(list.items.map((item) => item.id), ['1', '2', '3', '4', '5']);
  assert.equal(list.items[0].avatar['image-url'], '/img/1.jpg', 'the file field is the picture');
  server.down = true;
  list.emit('load-more', {direction: 'after'});
  await until(() => list.count('moreFailed') === 1, 'more failed');
  assert.equal(binding.status, 'stale');
  assert.equal(list.count('setItems'), 1, 'nothing new drawn');
  assert.equal(list.items.length, 5, 'the rows stay');
  server.down = false;
  list.emit('load-more', {direction: 'after'});
  await until(() => list.count('setItems') === 2, 'more after recovery');
  assert.equal(list.items.length, 10);

  const refused = new Stand('sf-list', {'data-sf-source': 'things'});
  await connect(refused, listData, clientOver(pageServer({refuse: true})));
  await until(() => refused.loading === false, 'loading ends');
  assert.equal(refused.count('setItems'), 0);
  // The scope ends: the binding closes and nothing more is drawn.
  list.scope.abort();
  await tick(5);
  assert.equal(binding.status !== undefined, true);
  list.emit('load-more', {direction: 'after'});
  await tick(20);
  assert.equal(list.count('setItems'), 2);
});

// A source whose reads fail as asked: `how` unavailable (a 200 answer), 503
// (the transport throws: transport-failed), forbidden, or another refusal
// with the host's sentence; `how = null` answers (rows 0: no records).
function failingServer({how = 'unavailable', rows = 7} = {}) {
  const data = Array.from({length: rows}, (_, i) => ({id: String(i + 1), revision: 'r1', title: `Row ${i + 1}`}));
  const schema = {revision: 's1', fields: {title: {type: 'string'}}};
  const server = {
    how, calls: [],
    async handle(message) {
      server.calls.push(copy(message));
      if (message.op === 'describe') return {format: 'sf.data/1.0', answer: 'applied', formats: ['1.0'], sources: {things: {label: 'Things', schema, paging: ['cursor'], max_page_size: 50}}};
      const base = {format: 'sf.data/1.0', sequence: message.sequence};
      if (server.how === '503') throw new Error('HTTP 503');
      if (server.how === 'unavailable') return {...base, answer: 'unavailable', reason: 'temporarily-unavailable'};
      if (server.how === 'forbidden') return {...base, answer: 'refused', reason: 'forbidden'};
      if (server.how === 'invalid') return {...base, answer: 'refused', reason: 'query-invalid', message: 'Слишком короткий запрос'};
      const page = {size: 5, has_more: false};
      const answer = {...base, answer: 'applied', records: copy(data.slice(0, 5)), page, echo: {page: {size: 5}}};
      if (message.known_schema !== schema.revision) answer.schema = schema;
      return answer;
    },
  };
  return server;
}

test('first read failure and retry for tree, menu, gallery and pagination', async () => {
  const adapters = [
    ['sf-tree', treeData],
    ['sf-menu', menuData],
    ['sf-gallery', galleryData],
    ['sf-pagination', paginationData],
  ];
  for (const [tag, adapter] of adapters) {
    const server = failingServer();
    const element = new Stand(tag, {'data-sf-source': 'things'});
    const binding = await connect(element, adapter, clientOver(server));
    assert.equal(element.loading, true, `${tag}: loading before the first response`);
    await until(() => element.failure?.kind === 'error', `${tag}: failure after an unavailable response`);
    assert.equal(element.loading, false);
    assert.equal(element.count('setSlot'), 0);
    assert.equal(element.getAttribute('total'), null);

    server.how = null;
    element.emit('retry', {});
    await until(() => binding.status === 'ready', `${tag}: successful retry`);
    const reads = server.calls.filter((call) => call.op === 'read');
    assert.equal(reads.length, 2);
    assert.deepEqual(reads[1].query, reads[0].query, `${tag}: retry keeps the query`);
    assert.equal(element.loading, false);

    const denied = new Stand(tag, {'data-sf-source': 'things'});
    await connect(denied, adapter, clientOver(failingServer({how: 'forbidden'})));
    await until(() => denied.failure?.kind === 'no-access', `${tag}: forbidden is a no-access state`);
  }
});

// ------------------------------------------------------------------ first paint

// A reader with data-sf-source never paints its empty state before its first
// answer (N4 of the sandbox-frame acceptance, 2026-12-14): connectDeclared
// runs in onConnected, before the element's first render, and the connect,
// the chunk core-data and even a printed island's read are asynchronous.
// What the element shows when connectDeclared returns is its first paint:
// the loading state. Then the records, the failure, or the empty state for
// a ready answer with no records.
test('first paint: a reader with data-sf-source is loading from connectDeclared on, never empty, until its first answer (six readers)', async () => {
  const readers = [
    ['sf-list', listData], ['sf-list-feed', feedData], ['sf-tree', treeData],
    ['sf-menu', menuData], ['sf-gallery', galleryData], ['sf-pagination', paginationData],
  ];
  const drawn = (element) => element.count('setItems') + element.count('setSlot') + element.count('loadFailed');
  for (const [tag, adapter] of readers) {
    for (const answer of ['records', 'empty', 'failed-connect', 'unavailable']) {
      const server = answer === 'unavailable' ? failingServer({how: 'unavailable'}) : failingServer({how: null, rows: answer === 'empty' ? 0 : 3});
      const element = new Stand(tag, {'data-sf-source': 'things'});
      element.onDataConnected = (binding, context) => followData(element, binding, context, adapter);
      let release;
      const gate = new Promise((done) => { release = done; });
      // The chunk is late: the connect answers only once released.
      element.connectData = async () => {
        await gate;
        if (answer === 'failed-connect') return {outcome: 'refused', reason: 'data-unavailable'};
        return connectData(element, {client: clientOver(server)});
      };
      const before = element.items;
      const pending = connectDeclared(element);
      // The element's first render comes now: it draws the loading state.
      assert.equal(element.loading, true, `${tag} ${answer}: loading at once, before any answer`);
      assert.equal(drawn(element), 0, `${tag} ${answer}: nothing drawn before the answer`);
      await tick(20);
      assert.equal(element.loading, true, `${tag} ${answer}: still loading while the connect waits`);
      release();
      await pending;
      if (answer === 'records' || answer === 'empty') {
        // The answer is drawn through the properties path (setting items
        // ends a component's loading; the stand-in records the call).
        await until(() => (tag === 'sf-pagination' ? element.loading === false : drawn(element) > 0 || element.items !== before),
          `${tag} ${answer}: the first answer drawn`);
        assert.equal(element.count('loadFailed'), 0, `${tag} ${answer}: a ready answer is not a failure`);
      } else {
        await until(() => element.failure?.kind === 'error', `${tag} ${answer}: the failure state`);
        assert.equal(element.loading, false, `${tag} ${answer}: not busy after the failure`);
      }
    }
  }
  // An element that shows something already keeps it (rows given by property).
  const given = new Stand('sf-list', {'data-sf-source': 'things'});
  given.items = [{id: 'a', text: 'A'}];
  given.connectData = () => new Promise(() => {});
  connectDeclared(given);
  assert.equal(given.loading, false, 'rows given by property: not loading');
  // Without the attribute nothing changes.
  const plain = new Stand('sf-list');
  plain.connectData = () => ({outcome: 'applied'});
  assert.equal(connectDeclared(plain), null);
  assert.equal(plain.loading, false, 'no data-sf-source: not loading');
  // A second connectDeclared while the first is on its way changes nothing.
  const twice = new Stand('sf-menu', {'data-sf-source': 'things'});
  twice.connectData = () => new Promise(() => {});
  const first = connectDeclared(twice);
  twice.loading = false;
  assert.equal(connectDeclared(twice), first);
  assert.equal(twice.loading, false, 'the waiting state is set once, by the first connect');
  // A gallery whose page gave slides keeps them.
  const slides = new Stand('sf-gallery', {'data-sf-source': 'things'});
  slides.getSlotContent = (name) => (name === 'slide' ? [{localName: 'figure'}] : []);
  slides.connectData = () => new Promise(() => {});
  connectDeclared(slides);
  assert.equal(slides.loading, false, 'slides given by the page: not loading');
  // An element without the first-read contract (no load-failed: sf-search,
  // which reads nothing until the person searches) is left as it is.
  const search = new Stand('sf-search', {'data-sf-source': 'things'});
  search.loadFailed = undefined;
  search.connectData = () => new Promise(() => {});
  connectDeclared(search);
  assert.equal(search.loading, false, 'no load-failed: not put in a loading state');
});

test('first paint: a pager following a reader (data-sf-for) is loading until that reader follows its binding', () => {
  const list = new Stand('sf-list', {'data-sf-source': 'things'});
  const pager = new Stand('sf-pagination', {'data-sf-for': 'lst'});
  const doc = {getElementById: (id) => (id === 'lst' ? list : null), readyState: 'complete'};
  pager.getRootNode = () => doc;
  followFor(pager, paginationFollower);
  assert.equal(pager.loading, true, 'the pager waits for the list in its loading state');
  // A target without a source of its own: nothing to wait for.
  const still = new Stand('sf-list');
  const other = new Stand('sf-pagination', {'data-sf-for': 'st'});
  const doc2 = {getElementById: (id) => (id === 'st' ? still : null), readyState: 'complete'};
  other.getRootNode = () => doc2;
  followFor(other, paginationFollower);
  assert.equal(other.loading, false, 'a target with no data-sf-source: not loading');
});

test('a connect that makes no binding is the failure state with «Повторить», never a silent empty; retry connects again (six readers)', async () => {
  const readers = [
    ['sf-list', listData], ['sf-list-feed', feedData], ['sf-tree', treeData],
    ['sf-menu', menuData], ['sf-gallery', galleryData], ['sf-pagination', paginationData],
  ];
  // data-unavailable: no SF.Data on the page in time (action.mjs); a thrown
  // connect: the chunk core-data did not load; no-endpoint: nothing to ask.
  const failures = [
    ['data-unavailable', async () => ({outcome: 'refused', reason: 'data-unavailable'})],
    ['thrown', async () => { throw new Error('chunk core-data'); }],
    ['no-endpoint', async () => ({outcome: 'refused', reason: 'no-endpoint'})],
  ];
  for (const [tag, adapter] of readers) {
    for (const [name, fail] of failures) {
      const server = failingServer({how: null});
      const element = new Stand(tag, {'data-sf-source': 'things'});
      element.onDataConnected = (binding, context) => followData(element, binding, context, adapter);
      let tries = 0;
      element.connectData = async () => {
        tries += 1;
        if (tries < 3) return fail();
        return connectData(element, {client: clientOver(server)});
      };
      const outcome = await connectDeclared(element);
      assert.notEqual(outcome.outcome, 'applied', `${tag} ${name}: the connect failed`);
      assert.equal(element.failure?.kind, 'error', `${tag} ${name}: the error state, «Повторить» offered`);
      assert.equal(element.loading, false, `${tag} ${name}: not busy`);
      assert.equal(element.count('setItems') + element.count('setSlot'), 0, `${tag} ${name}: nothing drawn as empty`);
      assert.equal(element.__sfDataFollow.ctx.binding.failedConnect, true);
      assert.equal(element.__sfDataFollow.ctx.binding.reason, name === 'thrown' ? 'data-unavailable' : name);
      assert.equal(element.__sfDataEntry ?? null, null, `${tag} ${name}: no binding kept`);
      assert.equal(server.calls.length, 0, `${tag} ${name}: nothing read`);
      // A retry the page cancels connects nothing.
      element.emit('retry', {}, {cancel: true});
      await tick(20);
      assert.equal(tries, 1, `${tag} ${name}: a cancelled retry does not connect`);
      // Retry connects again; it fails again: the failure state again.
      element.failure = null;
      element.emit('retry', {});
      await until(() => tries === 2 && element.failure?.kind === 'error', `${tag} ${name}: the second failure drawn`);
      // Retry once more: Core and the chunk are there now; the records come.
      element.emit('retry', {});
      await until(() => element.__sfDataEntry?.binding?.status === 'ready', `${tag} ${name}: ready after retry`);
      assert.equal(tries, 3);
      assert.ok(server.calls.some((call) => call.op === 'read'), `${tag} ${name}: read once connected`);
      assert.equal(element.__sfDataFollow.ctx.binding, element.__sfDataEntry.binding, `${tag} ${name}: follows the real binding`);
      if (tag === 'sf-list' || tag === 'sf-list-feed') await until(() => element.items.length === 5, `${tag} ${name}: rows`);
    }
  }
  // An element that leaves the page before its connect fails draws nothing.
  const gone = new Stand('sf-list', {'data-sf-source': 'things'});
  gone.isConnected = false;
  gone.onDataConnected = (binding, context) => followData(gone, binding, context, listData);
  gone.connectData = async () => ({outcome: 'refused', reason: 'data-unavailable'});
  await connectDeclared(gone);
  assert.equal(gone.count('loadFailed'), 0);
  // An element without the hook (no reader) is left as it is.
  const bare = new Stand('sf-list', {'data-sf-source': 'things'});
  bare.connectData = async () => ({outcome: 'refused', reason: 'data-unavailable'});
  assert.deepEqual(await connectDeclared(bare), {outcome: 'refused', reason: 'data-unavailable'});
});

test('a failure waits for the words of the page language on their way, then draws in it; a pack that hangs holds it at most 2 s (desk N3 of GB35)', async () => {
  // The shared store page-language.js keeps on globalThis; core's fetcher is
  // stood in for: request() records what is asked, pending holds the pack.
  const store = globalThis.__sfPageLanguage;
  assert.ok(store?.packs, 'page-language.js made the shared store');
  const before = {request: store.packs.request, pending: new Map(store.packs.pending)};
  const asked = [];
  store.packs.request = (code, component) => asked.push(`${code}:${component ?? ''}`);
  const russian = (tag) => {
    const element = new Stand(tag, {'data-sf-source': 'things'});
    element.closest = (selector) => (selector === '[lang]' ? {getAttribute: () => 'ru'} : null);
    return element;
  };
  try {
    for (const [tag, adapter] of [['sf-list', listData], ['sf-list-feed', feedData], ['sf-tree', treeData], ['sf-menu', menuData], ['sf-gallery', galleryData]]) {
      let land;
      store.packs.pending.set('ru', new Promise((done) => { land = done; }));
      asked.length = 0;
      const element = russian(tag);
      element.onDataConnected = (binding, context) => followData(element, binding, context, adapter);
      element.connectData = async () => ({outcome: 'refused', reason: 'data-unavailable'});
      await connectDeclared(element);
      await tick(30);
      assert.equal(element.count('loadFailed'), 0, `${tag}: no failure while the ru pack is on its way`);
      assert.equal(element.loading, true, `${tag}: the loading state stays meanwhile`);
      assert.ok(asked.includes(`ru:${tag}`) && asked.includes('ru:sf-empty-state'), `${tag}: the parts of its words and sf-empty-state's are asked for (${asked})`);
      store.packs.pending.delete('ru');
      land([]);
      await until(() => element.count('loadFailed') === 1, `${tag}: the failure once the words are here`);
      assert.equal(element.failure.kind, 'error');
      await tick(30);
      assert.equal(element.count('loadFailed'), 1, `${tag}: drawn once`);
    }
    // Nothing on its way: drawn at once, as before.
    const ready = russian('sf-list');
    ready.onDataConnected = (binding, context) => followData(ready, binding, context, listData);
    ready.connectData = async () => ({outcome: 'refused', reason: 'data-unavailable'});
    await connectDeclared(ready);
    assert.equal(ready.count('loadFailed'), 1, 'no pack pending: the failure at once');
    // An English page never waits, whatever is pending.
    store.packs.pending.set('ru', new Promise(() => {}));
    const english = new Stand('sf-list', {'data-sf-source': 'things'});
    english.onDataConnected = (binding, context) => followData(english, binding, context, listData);
    english.connectData = async () => ({outcome: 'refused', reason: 'data-unavailable'});
    await connectDeclared(english);
    assert.equal(english.count('loadFailed'), 1, 'an English page: at once');
    // A pack that never lands: the failure after WORDS_WAIT, once.
    const hung = russian('sf-list');
    hung.onDataConnected = (binding, context) => followData(hung, binding, context, listData);
    hung.connectData = async () => ({outcome: 'refused', reason: 'data-unavailable'});
    const started = Date.now();
    await connectDeclared(hung);
    await until(() => hung.count('loadFailed') === 1, 'the failure after the cap', 4000);
    assert.ok(Date.now() - started >= 1900, 'held about 2 s');
  } finally {
    store.packs.request = before.request;
    store.packs.pending.clear();
    for (const [code, value] of before.pending) store.packs.pending.set(code, value);
  }
});

test('sf-list and sf-list-feed (R2): a failed first read is the failure state, not the empty one; retry reads the same query; forbidden is no access; a ready empty answer is empty', async () => {
  for (const [tag, adapter] of [['sf-list', listData], ['sf-list-feed', feedData]]) {
    for (const how of ['unavailable', '503']) {
      const server = failingServer({how});
      const element = new Stand(tag, {'data-sf-source': 'things'});
      await connect(element, adapter, clientOver(server));
      assert.equal(element.loading, true, `${tag}: loading while the first read is on its way`);
      await until(() => element.count('loadFailed') >= 1, `${tag} ${how}: failure`);
      assert.deepEqual(element.calls.find((call) => call[0] === 'loadFailed').slice(1, 2), ['error'], `${tag} ${how}: an error, retry offered`);
      assert.equal(element.count('setItems'), 0, `${tag} ${how}: no empty items drawn`);
      // A retry the page cancels reads nothing.
      const reads = () => server.calls.filter((m) => m.op === 'read').length;
      const before = reads();
      element.emit('retry', {}, {cancel: true});
      await tick(20);
      assert.equal(reads(), before, `${tag} ${how}: a cancelled retry reads nothing`);
      // The source is back: retry reads the same query and draws the rows.
      server.how = null;
      element.emit('retry', {});
      await until(() => element.count('setItems') === 1, `${tag} ${how}: rows after retry`);
      assert.equal(element.items.length, 5);
      assert.equal(reads(), before + 1);
    }
    const forbidden = new Stand(tag, {'data-sf-source': 'things'});
    await connect(forbidden, adapter, clientOver(failingServer({how: 'forbidden'})));
    await until(() => forbidden.count('loadFailed') >= 1, `${tag}: forbidden`);
    assert.equal(forbidden.failure.kind, 'no-access');
    const invalid = new Stand(tag, {'data-sf-source': 'things'});
    await connect(invalid, adapter, clientOver(failingServer({how: 'invalid'})));
    await until(() => invalid.count('loadFailed') >= 1, `${tag}: another refusal`);
    assert.equal(invalid.failure.kind, 'refused');
    assert.equal(invalid.failure.text, 'Слишком короткий запрос', 'the host\'s sentence');
    const empty = new Stand(tag, {'data-sf-source': 'things'});
    await connect(empty, adapter, clientOver(failingServer({how: null, rows: 0})));
    await until(() => empty.count('setItems') === 1, `${tag}: an empty answer`);
    assert.equal(empty.items.length, 0, 'drawn as empty');
    assert.equal(empty.count('loadFailed'), 0, 'not a failure');
  }
  // An element without load-failed (an older one) only ends its loading.
  const older = new Stand('sf-list', {'data-sf-source': 'things'});
  older.loadFailed = undefined;
  await connect(older, listData, clientOver(failingServer()));
  await until(() => older.loading === false, 'older: loading ends');
});

test('sf-list: the row mapping', () => {
  assert.deepEqual(listItemOf({id: '1', label: 'A', description: 'd', caption: 'c', icon: 'mail', src: '/a.png', badge: '3'}),
    {id: '1', text: 'A', supporting: 'd', icon: 'mail', avatar: {'image-url': '/a.png', text: 'A'}, badge: {text: '3'}});
  assert.deepEqual(listItemOf({id: '2', caption: 'c'}), {id: '2', supporting: 'c'});
});

// ------------------------------------------------------------------ sf-list-feed

test('sf-list-feed: the newest page first, the earlier button prepends the page before (prev, §5.9), stale keeps it', async () => {
  const server = pageServer({feed: true});
  const feed = new Stand('sf-list-feed', {'data-sf-source': 'things'});
  const binding = await connect(feed, feedData, clientOver(server));
  await until(() => feed.count('setItems') === 1, 'newest page');
  assert.deepEqual(feed.items.map((item) => item.id), ['8', '9', '10', '11', '12']);
  assert.equal(feed.items[0].text, 'Row 8');
  assert.equal(feed.hasMore, true, 'prev: earlier history exists');
  feed.emit('load-more', {direction: 'before', before: '8'});
  await until(() => feed.count('prependItems') === 1, 'earlier page');
  assert.deepEqual(feed.calls.find((call) => call[0] === 'prependItems'), ['prependItems', ['3', '4', '5', '6', '7'], true]);
  assert.equal(server.calls.at(-1).query.page.before, '7');
  feed.emit('load-more', {direction: 'before'});
  await until(() => feed.count('prependItems') === 2, 'the first page');
  assert.deepEqual(feed.calls.at(-1), ['prependItems', ['1', '2'], false]);
  assert.equal(feed.items.length, 12);
  // After has_more false nothing more is asked.
  const sent = server.calls.length;
  feed.emit('load-more', {direction: 'before'});
  await until(() => feed.count('earlierFailed') === 1, 'no more earlier');
  assert.equal(server.calls.length, sent);
  // Stale: kept, the earlier button is pressable again.
  const second = new Stand('sf-list-feed', {'data-sf-source': 'things'});
  const other = pageServer({feed: true});
  await connect(second, feedData, clientOver(other));
  await until(() => second.count('setItems') === 1, 'newest');
  other.down = true;
  second.emit('load-more', {direction: 'before'});
  await until(() => second.count('earlierFailed') === 1, 'earlier failed');
  assert.equal(second.count('setItems') + second.count('prependItems'), 1);
  assert.equal(binding.status, 'ready');
});

test('sf-list-feed: the entry mapping', () => {
  assert.deepEqual(feedItemOf({id: '1', label: 'Hi', caption: 'Ann', revision: 'r2'}), {id: '1', text: 'Hi', 'author-name': 'Ann', revision: 'r2'});
  assert.deepEqual(feedItemOf({id: '2', description: 'body'}), {id: '2', text: 'body'});
});

// ------------------------------------------------------------------ sf-pagination

test('sf-pagination: numbers read the mock\'s orders by page number, a page change reads that page', {skip: noMock}, async () => {
  const server = await startMock();
  await server.reset();
  const {client, sent} = server.client();
  const pagination = new Stand('sf-pagination', {'data-sf-source': 'orders', appearance: 'numbers', 'page-size': '10'});
  const binding = await connect(pagination, paginationData, client);
  await until(() => pagination.getAttribute('total') === '25', 'the count');
  assert.equal(pagination.getAttribute('current'), '1');
  assert.equal(pagination.getAttribute('page-size'), '10');
  assert.equal(pagination.hasAttribute('count-known'), false);
  assert.equal(sent.filter((m) => m.op === 'read')[0].query.page.number, 1, 'offset from the first page');
  pagination.emit('change', {previous: 1, current: 3});
  await until(() => pagination.getAttribute('current') === '3', 'page 3');
  assert.equal(binding.records[0].id, '1005');
  assert.equal(sent.at(-1).query.page.number, 3);
  assert.equal(pagination.hasAttribute('has-next'), false, 'the last page');
});

test('sf-pagination: more appends and counts portions; cursor goes forward by next; stale puts the page back', async () => {
  const server = pageServer({paging: ['cursor']});
  const more = new Stand('sf-pagination', {'data-sf-source': 'things', appearance: 'more', 'page-size': '5'});
  const binding = await connect(more, paginationData, clientOver(server));
  await until(() => more.getAttribute('current') === '1', 'first portion');
  assert.equal(more.getAttribute('count-known'), 'false');
  assert.equal(more.getAttribute('has-next'), '');
  more.emit('load-more', {direction: 'after'});
  await Promise.resolve();
  assert.equal(more.getAttribute('show-more-busy'), '', 'busy while the portion comes');
  await until(() => more.getAttribute('current') === '2', 'second portion');
  assert.equal(more.hasAttribute('show-more-busy'), false);
  assert.equal(binding.records.length, 10);

  const cursor = new Stand('sf-pagination', {'data-sf-source': 'things', appearance: 'cursor', 'page-size': '5'});
  const cursorServer = pageServer({paging: ['cursor']});
  const cursorBinding = await connect(cursor, paginationData, clientOver(cursorServer));
  await until(() => cursor.getAttribute('current') === '1', 'first page');
  cursor.setAttribute('current', '2');
  cursor.emit('change', {previous: 1, current: 2});
  await until(() => cursorBinding.records[0]?.id === '6', 'page after');
  assert.equal(cursor.getAttribute('current'), '2');
  assert.equal(cursorServer.calls.at(-1).query.page.after, '5');
  cursorServer.down = true;
  cursor.setAttribute('current', '3');
  cursor.emit('change', {previous: 2, current: 3});
  await until(() => cursor.getAttribute('current') === '2', 'put back');
  assert.equal(cursorBinding.status, 'stale');
  assert.equal(cursorBinding.records[0].id, '6', 'what is shown stays');
});

test('sf-pagination: the attributes from the page stream', () => {
  assert.deepEqual(paginationStateOf({hasMore: true, total: 25, totalExact: true, number: 2, size: 10}),
    {'page-size': '10', total: '25', 'count-known': null, 'total-exact': null, 'has-next': '', current: '2', 'show-more-busy': null});
  assert.deepEqual(paginationStateOf({hasMore: false, total: 1000, totalExact: false, number: null, size: 20}, {appearance: 'more', shown: 40}),
    {'page-size': '20', total: '1000', 'count-known': null, 'total-exact': 'false', 'has-next': null, current: '2', 'show-more-busy': null});
  assert.equal(paginationStateOf({hasMore: true, total: null, totalExact: false, number: null, size: 5}).total, null);
  assert.equal(paginationStateOf({hasMore: true, total: null, totalExact: false, number: null, size: 5})['count-known'], 'false');
});

// ------------------------------------------------------------------ sf-tree

test('sf-tree: the mock\'s sections, roots by parent null, a branch opened reads its level by parent', {skip: noMock}, async () => {
  const server = await startMock();
  await server.reset();
  const {client, sent} = server.client();
  const tree = new Stand('sf-tree', {'data-sf-source': 'sections'});
  await connect(tree, treeData, client);
  await until(() => tree.items.length === 3, 'roots');
  assert.deepEqual(tree.items.map((item) => [item.id, item['has-children'] ?? false]), [['s1', true], ['s2', false], ['s3', true]]);
  assert.equal(tree.items[0].label, 'Catalogue');
  assert.equal(tree.items[0].children, undefined, 'lazy: no level read yet');
  assert.equal(sent.find((m) => m.op === 'read').query.parent, null);
  tree.emit('toggle', {id: 's1', open: true});
  await until(() => tree.items[0].children?.length === 2, 'level s1');
  assert.deepEqual(tree.items[0].children.map((item) => item.label), ['Phones', 'Laptops']);
  assert.equal(sent.filter((m) => m.op === 'read').at(-1).query.parent, 's1');
  // A closed branch, a leaf and a second open read nothing more.
  const count = sent.length;
  tree.emit('toggle', {id: 's1', open: false});
  tree.emit('toggle', {id: 's2', open: true});
  tree.emit('toggle', {id: 's1', open: true});
  await tick(30);
  assert.equal(sent.length, count);
});

test('sf-tree: a level that does not come shows the error row; retry reads it again', async () => {
  const fields = {title: {type: 'string'}};
  const server = pageServer({rows: 0, extensions: ['tree'], fields, paging: ['offset']});
  server.data.push({id: 'a', title: 'A', parent: null, has_children: true}, {id: 'b', title: 'B', parent: null, has_children: false});
  const levels = {a: [{id: 'a1', title: 'A1', parent: 'a', has_children: false}]};
  const handle = server.handle;
  server.handle = async (message) => {
    if (message.op === 'read' && message.query?.parent) {
      server.calls.push(copy(message));
      if (server.down) return {format: 'sf.data/1.0', sequence: message.sequence, answer: 'unavailable', reason: 'temporarily-unavailable'};
      return {format: 'sf.data/1.0', sequence: message.sequence, answer: 'applied', records: copy(levels[message.query.parent] ?? []), page: {size: 50, has_more: false}, echo: {parent: message.query.parent}, schema: {revision: 's1', fields}};
    }
    return handle(message);
  };
  const tree = new Stand('sf-tree', {'data-sf-source': 'things'});
  await connect(tree, treeData, clientOver(server));
  await until(() => tree.items.length === 2, 'roots');
  server.down = true;
  tree.emit('toggle', {id: 'a', open: true});
  await until(() => tree.items[0].error === true, 'error row');
  server.down = false;
  tree.emit('retry', {id: 'a'});
  await until(() => tree.items[0].children?.length === 1, 'retried');
  assert.equal(tree.items[0].error, undefined);
  assert.deepEqual(tree.items[0].children[0], {id: 'a1', label: 'A1'});
  // The scope ends: the levels' bindings close with the tree's.
  tree.scope.abort();
});

test('sf-tree: the entry mapping', () => {
  assert.deepEqual(treeItemOf({id: '1', label: 'A', href: '/a', icon: 'home', badge: '4', hasChildren: true, revision: 'r'}),
    {id: '1', label: 'A', href: '/a', icon: 'home', note: '4', 'has-children': true, revision: 'r'});
  assert.deepEqual(treeItemOf({id: '2', hasChildren: false}), {id: '2', label: ''});
});

// ------------------------------------------------------------------ sf-menu

test('sf-menu: the mock\'s menu read whole, the url field is the link (href versus url)', {skip: noMock}, async () => {
  const server = await startMock();
  await server.reset();
  const {client} = server.client();
  const menu = new Stand('sf-menu', {'data-sf-source': 'menu.main'});
  await connect(menu, menuData, client);
  await until(() => menu.items.length === 2, 'menu');
  assert.deepEqual(menu.items, [{id: 'm1', label: 'Каталог', href: '/ru/catalogue/'}, {id: 'm2', label: 'О нас', href: '/ru/about/'}]);
  // The mock's sections nest by parent when read whole (a tree source read flat).
  const nested = new Stand('sf-menu', {'data-sf-source': 'sections'});
  await connect(nested, menuData, server.client().client);
  await until(() => nested.items.length === 3, 'nested');
  assert.deepEqual(nested.items[0].children.map((item) => item.label), ['Phones', 'Laptops']);
});

test('sf-menu: every page before drawing; nesting by parent; the item mapping', async () => {
  const server = pageServer({rows: 7, paging: ['cursor']});
  server.data[3].parent = '1';
  server.data[4].parent = '4';
  const menu = new Stand('sf-menu', {'data-sf-source': 'things'});
  await connect(menu, menuData, clientOver(server));
  await until(() => menu.items.length > 0, 'menu');
  assert.equal(server.calls.filter((m) => m.op === 'read').length, 1, 'one page of 50');
  assert.deepEqual(menu.items.map((item) => item.id), ['1', '2', '3', '6', '7']);
  assert.deepEqual(menu.items[0].children.map((item) => item.id), ['4']);
  assert.deepEqual(menu.items[0].children[0].children.map((item) => item.id), ['5']);
  assert.deepEqual(menuItemOf({id: '1', label: 'A', href: '/a', icon: 'home', badge: '2', src: '/x.png'}), {id: '1', label: 'A', href: '/a', icon: 'home', badge: '2'});
  assert.deepEqual(nestByParent([{id: 'a', parent: 'b'}, {id: 'b', parent: 'a'}, {id: 'c', parent: null}]).map((item) => item.id), ['c'], 'a cycle is not drawn');
});

// ------------------------------------------------------------------ sf-gallery

test('sf-gallery: a figure per picture in the slide slot; records without one are left out; stale keeps them', async () => {
  const server = pageServer({rows: 4});
  server.data[2].photo = null;
  const gallery = new Stand('sf-gallery', {'data-sf-source': 'things', 'data-sf-fields': 'caption:note'});
  const binding = await connect(gallery, galleryData, clientOver(server));
  await until(() => gallery.count('setSlot') === 1, 'slides');
  assert.equal(gallery.slides.length, 3);
  const [figure] = gallery.slides;
  assert.equal(figure.localName, 'figure');
  assert.equal(figure.attributes.get('slot'), 'slide');
  assert.equal(figure.children[0].attributes.get('src'), '/img/1.jpg');
  assert.equal(figure.children[0].attributes.get('alt'), 'Row 1');
  assert.equal(figure.children[1].textContent, 'note 1');
  server.down = true;
  await binding.retry();
  assert.equal(binding.status, 'stale');
  assert.equal(gallery.count('setSlot'), 1, 'nothing new drawn');
  assert.deepEqual(slideOf({id: '1', src: '/a.jpg', label: 'A', description: 'd'}), {id: '1', src: '/a.jpg', alt: 'A', caption: 'd'});
  assert.equal(slideOf({id: '2', label: 'no picture'}), null);
});
