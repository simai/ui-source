import assert from 'node:assert/strict';
import test from 'node:test';

// SF.EarlyPort (core/js/early-port.js; standard simai.smart-component §4.9
// proposal, stand 27 variant c): a port declared on the element as a
// data-sf-port island. Core sends its first call when it runs and hands the
// element the port when it is defined; the port's first matching call takes
// that answer. One request; a call that differs asks again; a malformed island
// changes nothing; a page with no island is left as it was.

const {installEarlyPort, callKey, canonical, islandOf} = await import('../src/core/js/early-port.js');

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeWindow() {
  const defined = new Map();
  const waiters = new Map();
  const calls = [];
  const warnings = [];
  const listeners = {};
  const answers = [];
  const all = [];
  const win = {
    console: {warn: (...args) => warnings.push(args.map(String).join(' '))},
    performance: {now: () => win.clock},
    clock: 0,
    location: {pathname: '/admin/catalog'},
    AbortController,
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    dispatch(type, event) { (listeners[type] || []).forEach((fn) => fn(event)); },
    customElements: {
      get: (tag) => defined.get(tag),
      whenDefined: (tag) => new Promise((resolve) => (waiters.get(tag) ?? waiters.set(tag, []).get(tag)).push(resolve)),
      define(tag, ctor) {
        defined.set(tag, ctor);
        (waiters.get(tag) || []).forEach((resolve) => resolve(ctor));
        waiters.delete(tag);
      },
    },
    // The host: answers in order; `hold` keeps an answer until released.
    fetch(url, init) {
      const body = JSON.parse(init.body);
      const call = {url, init, body};
      calls.push(call);
      const reply = answers.shift() ?? ((sent) => ({answer: 'applied', sequence: sent.payload?.sequence ?? null, data: {records: [{id: calls.length}]}}));
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => { call.aborted = true; reject(Object.assign(new Error('aborted'), {name: 'AbortError'})); });
        Promise.resolve().then(() => reply(body)).then((value) => {
          if (value instanceof Error) reject(value);
          else resolve({json: async () => value});
        });
      });
    },
    document: {
      readyState: 'interactive',
      querySelectorAll(selector) {
        assert.equal(selector, 'script[type="application/json"][data-sf-port]');
        return all.filter((node) => node.localName === 'script' && node.attrs.has('data-sf-port') && node.isConnected);
      },
      querySelector() { return null; },
      addEventListener() {},
    },
  };
  return {win, calls, warnings, answers, all, define: (tag, ctor = class {}) => win.customElements.define(tag, ctor)};
}

function node(world, localName, {attrs = {}, text = '', parent = null} = {}) {
  const n = {
    localName, attrs: new Map(Object.entries(attrs)), textContent: text, children: [], parentElement: parent, isConnected: true,
    get type() { return this.attrs.get('type') ?? ''; },
    hasAttribute(name) { return this.attrs.has(name); },
    getAttribute(name) { return this.attrs.get(name) ?? null; },
    querySelectorAll() { const out = []; const walk = (x) => x.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; },
  };
  if (parent) parent.children.push(n);
  world.all.push(n);
  return n;
}

const QUERY = {filters: {}, search: '', sort: [], page: 1, per_page: 20};
const DECLARED = {
  port: 'simai.dataview-port', version: '1.12.0', url: '/host/cms/dataview', capabilities: ['row-actions', 'count-on-request'],
  first: {intent: 'query.change', payload: {query: QUERY}},
};

// An element that takes its port by the base action, as the Smart base gives it.
function listElement(world, declared = DECLARED, {island = true, raw = null} = {}) {
  const element = node(world, 'sf-view', {attrs: {id: 'list'}});
  if (island) node(world, 'script', {attrs: {type: 'application/json', 'data-sf-port': ''}, text: raw ?? JSON.stringify(declared), parent: element});
  node(world, 'sf-pagination', {attrs: {slot: 'pagination'}, parent: element});
  element.connected = [];
  element.connectPort = (params) => { element.connected.push(params.port); element.sfPort = params.port; return {outcome: 'applied'}; };
  return element;
}

test('canonical JSON and the call key: keys sorted, the asker\'s sequence and reason left out', () => {
  assert.equal(canonical({b: 1, a: [2, {d: null, c: undefined}]}), '{"a":[2,{"c":null,"d":null}],"b":1}');
  const one = callKey({port: 'p', version: '1', intent: 'query.change', payload: {query: {a: 1, b: 2}, sequence: 4, reason: 'connected'}});
  const two = callKey({port: 'p', version: '1', intent: 'query.change', payload: {query: {b: 2, a: 1}}});
  assert.equal(one, two);
  assert.notEqual(one, callKey({port: 'p', version: '1.1', intent: 'query.change', payload: {query: {a: 1, b: 2}}}));
});

test('one request: the first call leaves when core runs, the element takes it when defined (§4.9)', async () => {
  const world = fakeWindow();
  const element = listElement(world);
  const api = installEarlyPort(world.win);
  assert.equal(world.win.SF.EarlyPort, api);
  assert.equal(world.calls.length, 1, 'the early call left before the element was defined');
  assert.deepEqual(world.calls[0].body, {intent: 'query.change', payload: {query: QUERY, sequence: 1}, page: '/admin/catalog'});
  assert.equal(world.calls[0].init.credentials, 'same-origin');
  assert.ok(islandOf(element), 'the island stays: the element reads its capabilities and first query from it');
  assert.deepEqual([...api.firstTags()].sort(), ['sf-pagination', 'sf-view']);

  world.define('sf-view');
  await tick();
  assert.equal(element.connected.length, 1, 'core handed the port in the definition task');
  const port = element.connected[0];
  assert.equal(port.port, 'simai.dataview-port');
  assert.equal(port.version, '1.12.0');
  assert.deepEqual(port.capabilities, ['row-actions', 'count-on-request']);

  const answer = await port.raise('query.change', {sequence: 3, query: {...QUERY}, reason: 'host-connected'});
  assert.equal(answer.answer, 'applied');
  assert.equal(answer.sequence, 3, 'the early answer carries the asker\'s sequence');
  assert.equal(world.calls.length, 1, 'one request in all');
  assert.deepEqual(api.firstTags(), new Set(), 'nothing waits once the element is defined');

  // Taken once: the next call asks the port.
  const next = await port.raise('query.change', {sequence: 4, query: {...QUERY, page: 2}, reason: 'page'});
  assert.equal(next.sequence, 4);
  assert.equal(world.calls.length, 2);
  assert.deepEqual(api.log.map((entry) => entry.what), ['declare', 'start', 'connect', 'adopt']);
});

test('a query that changed before the element took the answer asks again, and the early call is let go', async () => {
  const world = fakeWindow();
  let release;
  world.answers.push(() => new Promise((resolve) => { release = resolve; }));
  const element = listElement(world);
  installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  const port = element.connected[0];
  // The person kept page size 40: the view's first query is not the declared one.
  const answer = await port.raise('query.change', {sequence: 1, query: {...QUERY, per_page: 40}, reason: 'connected'});
  assert.equal(world.calls.length, 2);
  assert.equal(world.calls[0].aborted, true, 'the early call still running is aborted');
  assert.equal(world.calls[1].body.payload.query.per_page, 40);
  assert.equal(answer.sequence, 1);
  release?.({answer: 'applied', sequence: 0, data: {records: []}});
  assert.deepEqual(world.win.SF.EarlyPort.log.map((entry) => entry.what).slice(-1), ['mismatch']);
});

// simai.dataview-port: query.change requires `sequence`, an integer from 1. A
// host that checks it refuses anything else, and a refusal taken as the early
// answer would be the list's first answer.
function strictHost(world) {
  const reply = (sent) => (Number.isInteger(sent.payload?.sequence) && sent.payload.sequence >= 1
    ? {answer: 'applied', sequence: sent.payload.sequence, data: {records: [{id: 'a'}]}}
    : {answer: 'refused', reason: 'sequence_invalid'});
  for (let index = 0; index < 4; index += 1) world.answers.push(reply);
}

test('the early call carries a sequence the port takes: a host that checks it answers, and that answer is the one adopted', async () => {
  const world = fakeWindow();
  strictHost(world);
  const element = listElement(world);
  installEarlyPort(world.win);
  const sent = world.calls[0].body.payload.sequence;
  assert.equal(sent, 1, 'the first sequence an element sends');
  assert.ok(Number.isInteger(sent) && sent >= 1, 'query.change: sequence is an integer from 1');
  world.define('sf-view');
  await tick();
  // sf-view numbers its queries from 1: its first refresh sends sequence 1.
  const answer = await element.connected[0].raise('query.change', {sequence: 1, query: {...QUERY}, reason: 'host-connected'});
  assert.equal(answer.answer, 'applied', 'not a sequence_invalid refusal');
  assert.equal(answer.sequence, 1);
  assert.deepEqual(answer.data, {records: [{id: 'a'}]});
  assert.equal(world.calls.length, 1, 'one request in all');
  assert.deepEqual(world.win.SF.EarlyPort.log.map((entry) => entry.what).slice(-1), ['adopt']);

  // The page's registry: the adapter's early raise carries the same sequence.
  const other = fakeWindow();
  const {url, ...declared} = DECLARED;
  void url;
  listElement(other, declared);
  const raised = [];
  installEarlyPort(other.win).register('simai.dataview-port', {port: 'simai.dataview-port', version: '1.12.0',
    raise: async (intent, payload) => { raised.push(payload); return {answer: 'applied', sequence: payload.sequence, data: {}}; }});
  assert.equal(raised[0].sequence, 1);
});

test('empty filters printed as [] and asked as {} are the same call; filters that hold anything are compared as they are', async () => {
  const PRINTED = {...QUERY, filters: []}; // PHP's empty array
  assert.equal(callKey({port: 'p', intent: 'query.change', payload: {query: PRINTED}}),
    callKey({port: 'p', intent: 'query.change', payload: {query: {...QUERY, filters: {}}}}));
  assert.notEqual(callKey({port: 'p', intent: 'query.change', payload: {query: {...QUERY, filters: ['a']}}}),
    callKey({port: 'p', intent: 'query.change', payload: {query: {...QUERY, filters: {0: 'a'}}}}), 'only empty is loosened');
  assert.notEqual(callKey({port: 'p', intent: 'query.change', payload: {query: {...QUERY, sort: []}}}),
    callKey({port: 'p', intent: 'query.change', payload: {query: {...QUERY, sort: {}}}}), 'only filters');

  const world = fakeWindow();
  const element = listElement(world, {...DECLARED, first: {intent: 'query.change', payload: {query: PRINTED}}});
  installEarlyPort(world.win);
  assert.deepEqual(world.calls[0].body.payload.query.filters, [], 'sent as printed');
  world.define('sf-view');
  await tick();
  const answer = await element.connected[0].raise('query.change', {sequence: 1, query: {...QUERY, filters: {}}, reason: 'host-connected'});
  assert.equal(answer.answer, 'applied');
  assert.equal(world.calls.length, 1, 'the early answer is taken');
  assert.deepEqual(world.win.SF.EarlyPort.log.map((entry) => entry.what).slice(-1), ['adopt']);

  // The other way round, and a filter the page did not print: asked again.
  for (const [printed, asked, calls] of [
    [{}, [], 1],
    [[], {status: {op: 'eq', value: 'open'}}, 2],
    [{status: {op: 'eq', value: 'open'}}, {}, 2],
    [{status: {op: 'eq', value: 'open'}}, {status: {op: 'eq', value: 'closed'}}, 2],
  ]) {
    const next = fakeWindow();
    const list = listElement(next, {...DECLARED, first: {intent: 'query.change', payload: {query: {...QUERY, filters: printed}}}});
    installEarlyPort(next.win);
    next.define('sf-view');
    await tick();
    await list.connected[0].raise('query.change', {sequence: 1, query: {...QUERY, filters: asked}});
    assert.equal(next.calls.length, calls, `${JSON.stringify(printed)} asked as ${JSON.stringify(asked)}`);
    assert.deepEqual(next.win.SF.EarlyPort.log.map((entry) => entry.what).slice(-1), [calls === 1 ? 'adopt' : 'mismatch']);
  }
});

test('an early answer too old, or from a page restored from the back/forward cache, is not taken', async () => {
  const world = fakeWindow();
  const element = listElement(world);
  installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  world.win.clock = 10001;
  await element.connected[0].raise('query.change', {sequence: 1, query: {...QUERY}});
  assert.equal(world.calls.length, 2, 'older than 10 s: asked again');

  const again = fakeWindow();
  const restored = listElement(again);
  installEarlyPort(again.win);
  again.win.dispatch('pageshow', {persisted: true});
  again.define('sf-view');
  await tick();
  await restored.connected[0].raise('query.change', {sequence: 1, query: {...QUERY}});
  assert.equal(again.calls.length, 2, 'restored from the cache: asked again');
});

test('a later call answered out of turn: the early answer keeps its own sequence, the element drops it', async () => {
  // «late» (stand 27): the person searches while the early answer is on its way.
  const world = fakeWindow();
  let release;
  world.answers.push(() => new Promise((resolve) => { release = resolve; }));
  const element = listElement(world);
  installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  const port = element.connected[0];
  const first = port.raise('query.change', {sequence: 1, query: {...QUERY}, reason: 'connected'});
  const search = await port.raise('query.change', {sequence: 2, query: {...QUERY, search: 'invoice'}, reason: 'search'});
  assert.equal(search.sequence, 2);
  release({answer: 'applied', sequence: 0, data: {records: []}});
  assert.equal((await first).sequence, 1, 'the superseded answer is the first call\'s, which the element\'s sequence check drops');
  assert.equal(world.calls.length, 2);
});

test('an early call that failed is asked again, not reported as the element\'s failure', async () => {
  const world = fakeWindow();
  world.answers.push(() => new Error('offline'));
  const element = listElement(world);
  installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  const answer = await element.connected[0].raise('query.change', {sequence: 1, query: {...QUERY}});
  assert.equal(answer.answer, 'applied');
  assert.equal(world.calls.length, 2);
});

test('a malformed island is warned about and changes nothing: no call, no port, the page connects its own', async () => {
  for (const raw of ['{"port": "simai.dataview-port", ', '[]', '{"url": "/x"}', '{"port": "p", "url": 5}']) {
    const world = fakeWindow();
    const element = listElement(world, null, {raw});
    const api = installEarlyPort(world.win);
    world.define('sf-view');
    await tick();
    assert.equal(world.calls.length, 0, raw);
    assert.equal(element.connected.length, 0, raw);
    assert.equal(world.warnings.length, 1, raw);
    assert.deepEqual(api.firstTags(), new Set(), raw);
  }
  // A first call without an intent: the port is still declared, no early call.
  const world = fakeWindow();
  const element = listElement(world, {...DECLARED, first: {payload: {}}});
  installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  assert.equal(world.calls.length, 0);
  assert.equal(element.connected.length, 1);
  assert.equal(world.warnings.length, 1);
});

test('no island, no change: nothing is sent, connected or preferred', async () => {
  const world = fakeWindow();
  const element = listElement(world, null, {island: false});
  const api = installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  assert.equal(world.calls.length, 0);
  assert.equal(element.connected.length, 0);
  assert.deepEqual(api.firstTags(), new Set());
  assert.equal(api.take({port: 'simai.dataview-port', url: '/host/cms/dataview', intent: 'query.change', payload: {}}), null);
  assert.deepEqual(world.warnings, []);
});

test('a port the page connected first is left alone', async () => {
  const world = fakeWindow();
  const element = listElement(world);
  installEarlyPort(world.win);
  element.sfPort = {port: 'simai.dataview-port', raise() {}};
  world.define('sf-view');
  await tick();
  assert.equal(element.connected.length, 0);
});

test('an island without a url takes its port from the page\'s registry, registered before or after core', async () => {
  const world = fakeWindow();
  const {url, ...declared} = DECLARED;
  void url;
  const element = listElement(world, declared);
  const api = installEarlyPort(world.win);
  assert.equal(world.calls.length, 0, 'no url, no adapter yet: nothing sent');
  const raised = [];
  const adapter = {port: 'simai.dataview-port', version: '1.12.0', capabilities: ['row-actions'],
    raise: async (intent, payload) => { raised.push([intent, payload]); return {answer: 'applied', sequence: payload.sequence, data: {}}; }};
  assert.equal(api.register('simai.dataview-port', adapter), true);
  assert.equal(raised.length, 1, 'the early call is the adapter\'s');
  world.define('sf-view');
  await tick();
  const port = element.connected[0];
  assert.deepEqual(port.capabilities, ['row-actions']);
  const answer = await port.raise('query.change', {sequence: 7, query: {...QUERY}});
  assert.equal(answer.sequence, 7);
  assert.equal(raised.length, 1, 'one call to the host');
  await port.raise('record.open', {record_id: 'a'});
  assert.equal(raised.length, 2);
});

test('connect: false starts the call only; the page\'s own adapter takes it; first.body is sent as is with a CSRF header', async () => {
  const world = fakeWindow();
  world.win.document.querySelector = (selector) => (selector === 'meta[name="csrf-token"]' ? {getAttribute: () => 'tok'} : null);
  const element = listElement(world, {...DECLARED, connect: false, csrf: 'meta:csrf-token',
    first: {...DECLARED.first, body: {scope_ref: 's1', structure_id: 9, query: QUERY}}});
  const api = installEarlyPort(world.win);
  assert.deepEqual(world.calls[0].body, {scope_ref: 's1', structure_id: 9, query: QUERY});
  assert.equal(world.calls[0].init.headers['x-csrf-token'], 'tok');
  world.define('sf-view');
  await tick();
  assert.equal(element.connected.length, 0);
  const taken = api.take({port: DECLARED.port, version: DECLARED.version, url: DECLARED.url, intent: 'query.change', payload: {query: {...QUERY}, sequence: 5}});
  assert.ok(taken);
  assert.equal((await taken).sequence, 5);
  assert.equal(api.take({port: DECLARED.port, version: DECLARED.version, url: DECLARED.url, intent: 'query.change', payload: {query: QUERY}}), null, 'taken once');
});

const DESCRIBED = {
  fields: [{key: 'title', label: 'Title', type: 'text'}, {key: 'status', label: 'Status', type: 'enum'}],
  layouts: ['table', 'list'],
  permissions: {export: true, share: false},
};

const ROWS = (sent) => ({answer: 'applied', sequence: sent.payload.sequence, data: {records: []}});

async function connectedPort(world, declared) {
  const element = listElement(world, declared);
  installEarlyPort(world.win);
  world.define('sf-view');
  await tick();
  return element.connected[0];
}

test('an island without describe gives the port it gave before: no describe(), no call for it', async () => {
  const world = fakeWindow();
  const port = await connectedPort(world, DECLARED);
  assert.deepEqual(Object.keys(port).sort(), ['capabilities', 'port', 'raise', 'version']);
  assert.equal('describe' in port, false);
  assert.equal(world.calls.length, 1);
  assert.deepEqual(world.warnings, []);
});

test('describe printed in the island: describe() returns it at once, nothing is asked', async () => {
  const world = fakeWindow();
  const port = await connectedPort(world, {...DECLARED, describe: DESCRIBED});
  assert.equal(typeof port.describe, 'function');
  const described = port.describe();
  assert.deepEqual(described, DESCRIBED, 'a value, not a promise');
  assert.deepEqual(await port.describe(), DESCRIBED);
  assert.equal(world.calls.length, 1, 'only the first query');
  assert.deepEqual(world.warnings, []);
});

test('describe: "intent" asks the host once on the same wire and keeps the answer', async () => {
  const world = fakeWindow();
  world.win.document.querySelector = (selector) => (selector === 'meta[name="csrf-token"]' ? {getAttribute: () => 'tok-1'} : null);
  world.answers.push(ROWS, () => ({answer: 'applied', data: DESCRIBED}));
  const port = await connectedPort(world, {...DECLARED, csrf: 'meta:csrf-token', describe: 'intent'});
  assert.equal(world.calls.length, 1, 'describe is not asked until someone asks for it');
  const [first, second] = await Promise.all([port.describe(), port.describe()]);
  assert.deepEqual(first, DESCRIBED);
  assert.equal(second, first);
  assert.deepEqual(await port.describe(), DESCRIBED);
  assert.equal(world.calls.length, 2, 'asked once');
  const call = world.calls[1];
  assert.equal(call.url, DECLARED.url);
  assert.deepEqual(call.body, {intent: 'describe', payload: {}, page: '/admin/catalog'});
  assert.equal(call.init.headers['x-csrf-token'], 'tok-1');
  assert.equal(call.init.credentials, 'same-origin');
  // Asked before the first query, describe did not take the early answer.
  const rows = await port.raise('query.change', {sequence: 1, query: {...QUERY}});
  assert.equal(rows.answer, 'applied');
  assert.equal(rows.sequence, 1);
  assert.equal(world.calls.length, 2);
  assert.equal(world.calls[0].aborted, undefined);
});

test('a host that refuses describe: describe() gives null, once; a host out of reach is asked again', async () => {
  const world = fakeWindow();
  world.answers.push(ROWS, () => ({answer: 'refused', reason: 'unknown_intent'}));
  const port = await connectedPort(world, {...DECLARED, describe: 'intent'});
  assert.equal(await port.describe(), null);
  assert.equal(await port.describe(), null);
  assert.equal(world.calls.length, 2, 'a refusal is not asked again');
  assert.ok(world.win.SF.EarlyPort.log.some((entry) => entry.what === 'describe-refused' && entry.reason === 'unknown_intent'));

  const offline = fakeWindow();
  offline.answers.push(ROWS, () => new Error('offline'), () => ({answer: 'applied', data: DESCRIBED}));
  const again = await connectedPort(offline, {...DECLARED, describe: 'intent'});
  assert.equal(await again.describe(), null);
  assert.deepEqual(await again.describe(), DESCRIBED);
  assert.equal(offline.calls.length, 3);
});

test('a describe that is neither an object nor "intent" is warned about; the port is declared without it', async () => {
  for (const describe of [true, 'ask', ['fields'], null, 7]) {
    const world = fakeWindow();
    const port = await connectedPort(world, {...DECLARED, describe});
    assert.equal('describe' in port, false, JSON.stringify(describe));
    assert.equal(world.warnings.length, 1);
    assert.match(world.warnings[0], /describe/u);
    assert.equal(world.calls.length, 1);
  }
});

test('a registered adapter\'s own describe() is passed on; the island\'s printed one comes first', async () => {
  const own = {port: 'simai.dataview-port', version: '1.12.0', capabilities: [], raise: async () => ({answer: 'applied'}), describe: async () => ({fields: [], layouts: ['table']})};
  const noUrl = {...DECLARED};
  delete noUrl.url;
  const world = fakeWindow();
  installEarlyPort(world.win).register('simai.dataview-port', own);
  const element = listElement(world, noUrl);
  world.win.SF.EarlyPort.scan();
  world.define('sf-view');
  await tick();
  assert.deepEqual(await element.connected[0].describe(), {fields: [], layouts: ['table']});

  const printed = fakeWindow();
  installEarlyPort(printed.win).register('simai.dataview-port', own);
  const other = listElement(printed, {...noUrl, describe: DESCRIBED});
  printed.win.SF.EarlyPort.scan();
  printed.define('sf-view');
  await tick();
  assert.deepEqual(other.connected[0].describe(), DESCRIBED);
});

test('installed once: a second copy finds the first', () => {
  const world = fakeWindow();
  listElement(world);
  const one = installEarlyPort(world.win);
  const two = installEarlyPort(world.win);
  assert.equal(one, two);
  assert.equal(world.calls.length, 1);
});
