// The shared data client of the SIMAI Framework (SF.Data): one client per
// endpoint, shared by every binding on the page, speaking the SIMAI Framework
// Data Format sf.data 1.0.0 (ui-control control/standards/backend-data/SPEC.md,
// frozen 2026-12-10). Grown from the stage 5 probe adapter
// (control/standards/backend-data/adapter/sf-data-adapter.js).
//
//   const client = createDataClient({endpoint: '/data'});            // HTTP binding (§3.5)
//   const client = createDataClient({transport: functionTransport(f)}); // in-page source
//   const binding = client.bind({source: 'orders', host: element});
//   await binding.read({sort: [{field: 'created_at', dir: 'desc'}], page: {size: 20}});
//
// What the client does (consumer rules, SPEC §4 consumer 1-7):
//   send     one message: `format` added; a transport failure (no response,
//            not JSON, no `answer`) becomes `unavailable` / `transport-failed`,
//            never success (§3.4); every answer is read from the body.
//   read     the island the host references, taken once by the request key
//            (§14); an early read started from a placeholder island; reads of
//            the same canonical request in flight at once share one request
//            (§12.1), each caller getting its own `sequence` back.
//   describe kept per source (§3.3); never kept when it is not applied; an
//            island's describe entry is used without a round trip (A8).
//   write, action, batch: helpers that build the messages; bindings use them.
//   invalidate: `cache.invalidates` of a write answer and the tags of a change
//            notice reach every binding whose last read carries one of them,
//            coalesced per tag within a short window (§12.2).
// Unknown response members are kept on the answer and ignored (§4, §11).
//
// State that must be one per page (the client per endpoint, islands taken,
// early reads, counters) lives on Symbol.for('simai.sf.data'): every bundle
// carries its own copy of this module.

import {jcs, requestKey, tagPart} from './keys.mjs';
import {functionTransport, httpTransport, TransportError} from './transport.mjs';
import {dataState, islandDescribe, takeEarly, takeIsland} from './island.mjs';
import {createBinding} from './binding.mjs';
import {createChangeFeed} from './changes.mjs';
import {tagMatches} from './tags.mjs';

export const FORMAT = 'sf.data/1.0';
export const CLIENT_VERSION = '1.0.0';

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** A client-generated idempotency key: 122 random bits (UUID v4), §8.3. */
export function newKey() {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const bytes = c.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The answer a consumer acts on when no valid answer arrived (§3.4). */
export const transportFailed = (detail = {}) => ({format: FORMAT, answer: 'unavailable', reason: 'transport-failed', ...detail});

export function createDataClient(options = {}) {
  const {
    endpoint = null, transport: given = null, locale = null, root = globalThis,
    coalesce = 250, csrf = 'auto', csrfMeta, headers = null, credentials, fetch: fetchImpl, document: doc,
  } = options;
  const transport = given
    ?? (endpoint ? httpTransport(endpoint, {csrf, csrfMeta, headers, credentials, fetch: fetchImpl, document: doc ?? root.document}) : null);
  if (typeof transport !== 'function') throw new TypeError('createDataClient: an endpoint or a transport is required');
  const shared = dataState(root);
  const stats = shared.stats;
  const inflight = new Map();     // request key -> promise of the answer
  const describes = new Map();    // source ('' for the list) -> promise of the entry
  const listeners = new Set();    // (tags, origin) => void
  let pendingTags = null;
  let flushTimer = null;

  // ------------------------------------------------------------ send

  // `raw: true` sends the message exactly as given (no `format` added): for a
  // conformance driver that replays messages a server must judge as they are.
  async function send(request, {signal, raw = false} = {}) {
    const message = raw ? request : {format: FORMAT, ...request};
    stats.sent += 1;
    try {
      const answer = await transport(copy(message), {signal});
      if (!answer || typeof answer !== 'object' || typeof answer.answer !== 'string') return transportFailed();
      return answer;
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) throw error;
      return transportFailed(error instanceof TransportError && error.status != null ? {status: error.status} : {});
    }
  }

  // ------------------------------------------------------------ read

  /**
   * One read: from the host's island (taken once, by request key), from an
   * early read, from a read of the same canonical request in flight, or sent.
   * Resolves {answer, from, key}; the answer carries the caller's sequence.
   */
  async function read(request, {host = null} = {}) {
    const message = {format: FORMAT, ...request};
    const key = await requestKey(message);
    const own = (answer) => {
      const out = copy(answer);
      if (message.sequence !== undefined) out.sequence = message.sequence;
      return out;
    };
    if (host) {
      const island = takeIsland(host, key, root);
      if (island) return {answer: own(island.response), from: 'island', key, describe: island.describe};
    }
    const early = takeEarly(key, root);
    if (early) {
      const answer = await early;
      // An early read is sent with the transport's defaults; a `forbidden`
      // refusal may be the client's own options away (a token header the
      // early read could not know), so the read asks again through them.
      if (answer && !(answer.answer === 'refused' && answer.reason === 'forbidden')) return {answer: own(answer), from: 'early', key};
    }
    let entry = inflight.get(key);
    if (entry) {
      stats.shared += 1;
      const answer = await entry.promise;
      // The sharer gets its own sequence only when the answer is the first
      // asker's; a mismatch stays visible as one (a transport failure).
      const ours = entry.sequence === undefined || answer.sequence === entry.sequence;
      return {answer: ours ? own(answer) : copy(answer), from: 'shared', key};
    }
    entry = {sequence: message.sequence};
    entry.promise = send(message).finally(() => { if (inflight.get(key) === entry) inflight.delete(key); });
    inflight.set(key, entry);
    return {answer: copy(await entry.promise), from: 'server', key};
  }

  // ------------------------------------------------------------ describe

  /** The describe entry of one source (or the server's list with no source), kept while applied. */
  function describe(source = null, {host = null} = {}) {
    const name = source ?? '';
    if (host && source) {
      const printed = islandDescribe(host);
      const entry = printed?.sources?.[source] ?? (printed?.schema ? printed : null);
      if (entry && !describes.has(name)) describes.set(name, Promise.resolve({answer: 'applied', entry: copy(entry), from: 'island'}));
    }
    if (!describes.has(name)) {
      const asked = send(source ? {op: 'describe', source} : {op: 'describe'}).then((answer) => {
        if (answer.answer !== 'applied') {
          describes.delete(name);
          return {answer: answer.answer, reason: answer.reason, entry: null, raw: answer};
        }
        const entry = source ? answer.sources?.[source] ?? null : answer;
        if (!entry) {
          describes.delete(name);
          return {answer: 'refused', reason: 'source-unknown', entry: null, raw: answer};
        }
        return {answer: 'applied', entry, server: answer, from: 'server'};
      });
      describes.set(name, asked);
    }
    return describes.get(name);
  }

  // ------------------------------------------------------------ writes

  function write(source, changes, {key = newKey(), ...rest} = {}) {
    return send({op: 'write', source, key, changes, ...rest});
  }

  function action(source, actionId, {target, values, key = newKey(), ...rest} = {}) {
    const request = {op: 'action', source, action: actionId, target, key, ...rest};
    if (values !== undefined) request.values = values;
    return send(request);
  }

  /**
   * A batch (§9 batch): one round trip when the server lists `batch`, each
   * item handled alone; without it, or when it is not offered, each request
   * is sent by itself. Resolves the answers in order.
   */
  async function batch(requests) {
    const items = requests.map((request) => ({format: FORMAT, ...request}));
    const listed = await describe().catch(() => null);
    const offered = listed?.entry?.extensions?.includes?.('batch');
    const max = listed?.entry?.batch?.max_items ?? 100;
    if (offered && items.length <= max) {
      const answer = await send({op: 'batch', requests: items});
      if (answer.answer === 'applied' && Array.isArray(answer.answers) && answer.answers.length === items.length) return answer.answers;
      if (answer.reason !== 'capability-not-provided' && answer.reason !== 'too-large') return items.map(() => copy(answer));
    }
    return Promise.all(items.map((item) => send(item)));
  }

  // ------------------------------------------------------------ invalidation

  function flush() {
    flushTimer = null;
    const tags = [...(pendingTags ?? [])];
    pendingTags = null;
    if (!tags.length) return;
    for (const tag of tags) if (tag.startsWith('src:')) {
      for (const name of [...describes.keys()]) if (name && `src:${tagPart(name)}` === tag) describes.delete(name);
    }
    for (const listener of [...listeners]) {
      try { listener(tags); } catch (error) { root.console?.error?.('[SIMAI Framework] SF.Data listener', error); }
    }
  }

  /** Tags made stale (a write's cache.invalidates, a notice's tags): coalesced, then every binding is told. */
  function invalidate(tags) {
    if (!Array.isArray(tags) || !tags.length) return;
    pendingTags ??= new Set();
    for (const tag of tags) if (typeof tag === 'string') pendingTags.add(tag);
    if (coalesce <= 0) { flush(); return; }
    flushTimer ??= setTimeout(flush, coalesce);
  }

  const onInvalidate = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const client = {
    format: FORMAT,
    endpoint,
    transport,
    locale,
    coalesce,
    root,
    stats,
    send,
    read,
    describe,
    write,
    action,
    batch,
    invalidate,
    onInvalidate,
    flush,
    newKey,
    signature: (value) => jcs(value),
    bind: (bindingOptions) => createBinding(client, bindingOptions),
    changes: (feedOptions) => createChangeFeed(client, feedOptions),
  };
  return client;
}

/**
 * The page's client for an endpoint: one per endpoint, kept on the shared
 * global so every bundle reuses it. Options apply when it is first made.
 */
export function clientFor(endpoint, options = {}) {
  const root = options.root ?? globalThis;
  const shared = dataState(root);
  const id = `${endpoint}`;
  if (!shared.clients.has(id)) shared.clients.set(id, createDataClient({...options, endpoint}));
  return shared.clients.get(id);
}

export {functionTransport, httpTransport, tagMatches};
