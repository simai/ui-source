#!/usr/bin/env node
// The sf.data conformance kit run THROUGH SF.Data (migration plan step C,
// done-when 2): the kit's runner talks to a proxy, and the proxy sends every
// kit message to the reference mock through the shared data client's own
// transport and answer checks (createDataClient(...).send(message, {raw:
// true}) over httpTransport). An answer the client would turn into a
// transport failure reaches the kit as `unavailable` / `transport-failed`,
// so a client defect fails kit cases.
//
//   node tools/data/kit-through-client.mjs --standard <ui-control>/control/standards/backend-data [--json out.json] [--log out.txt]
//
// What goes through what:
//   POST <proxy>/data            -> SF.Data client.send (httpTransport, csrf 'origin';
//                                   the test-only actor header X-Kit-Actor through
//                                   the transport's `headers` hook)
//   GET  ?op=changes (SSE)       -> fetched by the proxy, every event re-framed by
//                                   SF.Data's event-stream parser (parseEventStream)
//   GET  ?op=address, raw http.* -> passed through as raw HTTP: they check the
//   PUT  /upload/<token>            server's HTTP binding (other content types,
//                                   foreign Origin, GET of a read, upload bytes),
//                                   which the client never sends; counted apart.
// Then a short binding scenario runs against the same mock over HTTP (describe,
// paging, island, conflict, stale-on-error, changes) and the mock is stopped by
// the PID this tool started.
//
// Python 3 runs the mock and the kit; Node runs the client. Nothing is written
// outside the paths given.

import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';
import {createServer as netServer} from 'node:net';
import path from 'node:path';
import {createDataClient} from '../../src/core/js/data/client.mjs';
import {parseEventStream} from '../../src/core/js/data/transport.mjs';
import {requestKey} from '../../src/core/js/data/keys.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, item, index, all) => (item.startsWith('--') ? [...pairs, [item.slice(2), all[index + 1]?.startsWith('--') ? true : all[index + 1] ?? true]] : pairs), []));
const STANDARD = args.standard;
if (!STANDARD) {
  console.error('usage: node tools/data/kit-through-client.mjs --standard <dir> [--json out.json] [--log out.txt]');
  process.exit(2);
}

const freePort = () => new Promise((resolve) => {
  const server = netServer();
  server.listen(0, '127.0.0.1', () => { const {port} = server.address(); server.close(() => resolve(port)); });
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const lines = [];
const say = (text) => { lines.push(text); console.log(text); };

// ------------------------------------------------------------------ the mock

const mockPort = await freePort();
const mock = spawn('python3', [path.join(STANDARD, 'mock/server.py'), '--port', String(mockPort)], {stdio: ['ignore', 'pipe', 'pipe']});
say(`mock pid ${mock.pid} on 127.0.0.1:${mockPort}`);
const MOCK = `http://127.0.0.1:${mockPort}`;
for (let i = 0; i < 100; i += 1) {
  try {
    const answer = await fetch(`${MOCK}/data`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"format":"sf.data/1.0","op":"describe"}'});
    if (answer.ok) break;
  } catch { /* not up yet */ }
  await sleep(100);
}

// ------------------------------------------------------------------ the proxy

const counts = {client: 0, sse: 0, raw: 0, transportFailed: 0};
const clients = new Map(); // actor -> client
const clientFor = (actor) => {
  const id = actor ?? '';
  if (!clients.has(id)) {
    clients.set(id, createDataClient({endpoint: `${MOCK}/data`, root: {}, coalesce: 0, headers: actor ? {'X-Kit-Actor': actor} : null}));
  }
  return clients.get(id);
};

const readBody = (request) => new Promise((resolve) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => resolve(Buffer.concat(chunks)));
});

async function rawForward(request, body, response) {
  counts.raw += 1;
  const headers = {};
  for (const [name, value] of Object.entries(request.headers)) if (!['host', 'connection', 'content-length'].includes(name)) headers[name] = value;
  const answer = await fetch(`${MOCK}${request.url}`, {method: request.method, headers, body: ['GET', 'HEAD'].includes(request.method) ? undefined : body, redirect: 'manual'});
  const out = Buffer.from(await answer.arrayBuffer());
  const sent = {};
  answer.headers.forEach((value, name) => { if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection'].includes(name)) sent[name] = value; });
  response.writeHead(answer.status, sent);
  response.end(out);
}

const proxy = createServer(async (request, response) => {
  try {
    const body = await readBody(request);
    const url = new URL(request.url, 'http://proxy');
    const ctype = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const plainPost = request.method === 'POST' && url.pathname === '/data' && ctype === 'application/json'
      && !request.headers.cookie && !request.headers.origin && !request.headers['sec-fetch-site'];
    if (plainPost) {
      let message;
      try { message = JSON.parse(body.toString('utf8')); } catch { return rawForward(request, body, response); }
      counts.client += 1;
      const answer = await clientFor(request.headers['x-kit-actor']).send(message, {raw: true});
      if (answer.reason === 'transport-failed') counts.transportFailed += 1;
      const out = Buffer.from(JSON.stringify(answer), 'utf8');
      response.writeHead(200, {'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Content-Length': out.length});
      return response.end(out);
    }
    if (request.method === 'GET' && url.pathname === '/data' && url.searchParams.get('op') === 'changes') {
      counts.sse += 1;
      const headers = {Accept: 'text/event-stream'};
      for (const name of ['x-kit-actor', 'last-event-id']) if (request.headers[name]) headers[name] = request.headers[name];
      const answer = await fetch(`${MOCK}${request.url}`, {headers});
      const text = await answer.text();
      const {events} = parseEventStream(`${text}\n\n`);
      const comments = text.split('\n').filter((line) => line.startsWith(':'));
      const framed = events.map((event) => `${event.id != null ? `id: ${event.id}\n` : ''}data: ${event.data}\n\n`).join('')
        + comments.map((line) => `${line}\n\n`).join('');
      response.writeHead(answer.status, {'Content-Type': answer.headers.get('content-type') ?? 'text/event-stream; charset=utf-8', 'X-Content-Type-Options': 'nosniff'});
      return response.end(framed);
    }
    return rawForward(request, body, response);
  } catch (error) {
    response.writeHead(502, {'Content-Type': 'text/plain'});
    response.end(String(error));
    return undefined;
  }
});
const proxyPort = await freePort();
await new Promise((resolve) => proxy.listen(proxyPort, '127.0.0.1', resolve));
say(`proxy through SF.Data on 127.0.0.1:${proxyPort}`);

// ------------------------------------------------------------------ the kit

const kitArgs = [path.join(STANDARD, 'kit/run.py'), '--url', `http://127.0.0.1:${proxyPort}/data`];
if (args.json) kitArgs.push('--json', args.json);
const kit = spawn('python3', kitArgs, {stdio: ['ignore', 'pipe', 'pipe']});
let kitOut = '';
kit.stdout.on('data', (chunk) => { kitOut += chunk; });
kit.stderr.on('data', (chunk) => { kitOut += chunk; });
const kitCode = await new Promise((resolve) => kit.on('close', resolve));
for (const line of kitOut.trim().split('\n')) say(`kit: ${line}`);
say(`kit exit ${kitCode}; through SF.Data client.send ${counts.client} messages (${counts.transportFailed} transport failures), SSE re-framed by SF.Data ${counts.sse}, raw HTTP pass-through ${counts.raw}`);

// ------------------------------------------------------------------ a binding scenario over HTTP

const checks = [];
const check = (name, ok, detail = '') => { checks.push({name, ok: Boolean(ok)}); say(`  ${ok ? 'pass' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`); };
say('bindings against the mock over HTTP:');
const reset = (options = {}) => fetch(`${MOCK}/data`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({format: 'sf.data/1.0', op: 'x-kit-reset', options})});
await reset();
const client = createDataClient({endpoint: `${MOCK}/data`, root: {}, coalesce: 0});
const orders = client.bind({source: 'orders', paging: 'cursor', locale: 'en'});
await orders.read({page: {size: 4}});
check('read: records, schema, page, echo with the id tiebreaker', orders.status === 'ready' && orders.records.length === 4 && orders.schema?.fields?.number && orders.page?.has_more === true && orders.echo?.sort?.at(-1)?.field === 'id');
check('read key arrives opaque', /^sd1:/u.test(orders.cache?.key ?? ''));
const firstIds = orders.records.map((record) => record.id);
await orders.more();
check('Show more by cursor appends without repeats', orders.records.length === 8 && new Set(orders.records.map((record) => record.id)).size === 8 && firstIds.every((id, i) => orders.records[i].id === id));
const sequences = orders.lastAnswer?.sequence;
check('sequence echoed per kind', sequences === 2);
const counted = await orders.count();
check('count (extension, describe-gated)', counted.answer === 'applied' && Number.isInteger(counted.page?.total));
const offsetBinding = client.bind({source: 'orders', paging: 'offset', locale: 'en'});
await offsetBinding.read({page: {size: 4}});
await offsetBinding.more();
check('Show more by offset appends page 2', offsetBinding.records.length === 8 && offsetBinding.page?.number === 2);

// Island: the mock prints the island for a request; a host holding it answers the first read with nothing sent.
const request = {format: 'sf.data/1.0', op: 'read', source: 'orders', locale: 'en', query: {page: {size: 3}}};
const printed = await (await fetch(`${MOCK}/data`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({format: 'sf.data/1.0', op: 'x-kit-island', request})})).json();
const text = /<script type="application\/json" data-sf-data>(.*)<\/script>/su.exec(printed.island ?? '')?.[1] ?? '';
const island = JSON.parse(text || '{}');
check('the mock\'s island key equals the client\'s request key', island.request_key === await requestKey(request));
const element = {
  localName: 'sf-x', getAttribute: () => null, ownerDocument: null,
  children: [{localName: 'script', type: 'application/json', textContent: text, hasAttribute: (name) => name === 'data-sf-data', getAttribute: () => null}],
};
const sentBefore = client.stats.sent;
const islandBinding = client.bind({source: 'orders', host: element, locale: 'en'});
await islandBinding.describe();
const sentAfterDescribe = client.stats.sent;
const fromIsland = await islandBinding.read({page: {size: 3}});
check('island taken once, nothing sent for it', fromIsland.from === 'island' && client.stats.sent === sentAfterDescribe && islandBinding.records.length === 3, `sent ${client.stats.sent - sentBefore} (describe ${sentAfterDescribe - sentBefore})`);
const again = await islandBinding.read({page: {size: 3}});
check('the second read goes to the server', again.from === 'server');

// Conflict: someone else writes 1001 (an open order) first.
await reset();
const editor = client.bind({source: 'orders', locale: 'en'});
await editor.read({filter: [{field: 'number', op: 'eq', value: 'A-1001'}]});
const held = editor.records[0];
const other = createDataClient({endpoint: `${MOCK}/data`, root: {}, coalesce: 0, headers: {'X-Kit-Actor': 'other'}});
const otherWrite = await other.write('orders', [{id: held.id, revision: held.revision, set: {note: 'theirs'}}]);
const mine = await editor.save(held.id, {note: 'mine'});
check('conflict hands back the current record, nothing replaced', otherWrite.answer === 'applied' && mine.answer === 'conflict' && editor.conflicts.get(held.id)?.current?.note === 'theirs' && editor.records[0].note === held.note);
editor.takeCurrent(held.id);
const retried = await editor.save(held.id, {note: 'mine'});
check('after taking the current record the save applies', retried.answer === 'applied' && editor.records[0].note === 'mine');

// Stale on error: the source goes down after a good read.
await reset();
const watcher = client.bind({source: 'orders', locale: 'en'});
await watcher.read({page: {size: 2}});
await reset({unavailable: ['orders']});
await watcher.retry();
check('unavailable keeps the last data, labelled stale', watcher.status === 'stale' && watcher.records.length === 2 && watcher.stale?.reason === 'temporarily-unavailable');
await reset();
await watcher.retry();
check('retry after the source is back', watcher.status === 'ready');

// Changes: position first, a write by someone else, the binding reads again (polling and the fetch stream).
for (const mode of ['poll', 'stream']) {
  await reset();
  const follower = client.bind({source: 'orders', locale: 'en'});
  await follower.follow({mode});
  await follower.read({filter: [{field: 'number', op: 'eq', value: 'A-1004'}]});
  const before = follower.records[0]?.revision;
  await other.write('orders', [{id: '1004', revision: before, set: {note: `seen by ${mode}`}}]);
  for (let i = 0; i < 40 && follower.records[0]?.note !== `seen by ${mode}`; i += 1) await sleep(100);
  check(`changes (${mode}): a notice re-reads the record`, follower.records[0]?.note === `seen by ${mode}`, `revision ${before} -> ${follower.records[0]?.revision}`);
  follower.close();
}
// since-expired: a since the server no longer holds gives a fresh one.
await reset({changes_keep: 1});
let resynced = null;
const expiring = client.changes({source: 'orders', mode: 'poll', since: 'AAAA', onResync: (answer) => { resynced = answer; }});
await expiring.start();
for (let i = 0; i < 30 && !resynced; i += 1) await sleep(100);
expiring.stop();
check('since-expired gives a fresh since and a resync', resynced?.reason === 'since-expired' && typeof expiring.since === 'string' && expiring.since !== 'AAAA');

// ------------------------------------------------------------------ the end

const passed = checks.filter((item) => item.ok).length;
say(`bindings: ${passed}/${checks.length} pass`);
proxy.close();
mock.kill('SIGTERM');
await new Promise((resolve) => mock.once('exit', resolve));
say(`mock pid ${mock.pid} stopped`);
if (args.log) writeFileSync(args.log, `${lines.join('\n')}\n`);
process.exit(kitCode === 0 && passed === checks.length ? 0 : 1);
