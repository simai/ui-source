// The inline first portion of the SIMAI Framework Data Format (sf.data 1.0.0,
// SPEC §14): the island a server prints for a component.
//
//   <sf-x data-sf-source="orders">
//     <script type="application/json" data-sf-data>{"request_key": "sq1:…",
//       "request": {…}, "response": {…}, "describe": {…}}</script>
//   </sf-x>
//
// or named by the host: `<sf-x data-sf-data="orders-first">` and the island
// `<script type="application/json" data-sf-data id="orders-first">`.
//
// Rules this module keeps:
//   - only the island the component host references is read: its own child,
//     or the element its `data-sf-data` names; never one found elsewhere in
//     the page (§14, R6);
//   - it is read by textContent and JSON.parse, never evaluated, never through
//     innerHTML;
//   - it is taken once: the first read of the binding whose request key equals
//     the island's `request_key` gets the printed answer and nothing is sent;
//     taken or not, the island is never offered again (a later read never meets
//     an old answer);
//   - a placeholder island (request and request_key, no response: a private
//     block in a shared page file, §12.3) starts that read now, before the
//     component's code arrives, and the first matching read takes its promise
//     (the job early-port.js does for ports, with the format's key).
//
// Two islands, two readers (conflict 1 of the migration plan). early-port.js
// (SF.EarlyPort) reads `<script type="application/json" data-sf-port>` and
// matches its own port|version|intent|payload key; this module reads only
// `data-sf-data` and matches the format's `sq1:` request key. They cannot
// collide:
//   - a script carrying both attributes is refused here (it is a port island;
//     early-port reads it), so one element is never read by both;
//   - a host that holds a `data-sf-port` island is on the bridge path: the
//     port's early call is early-port's, and this module starts no early read
//     for that host, so the same first portion is never fetched twice;
//   - each reader keeps its own taken-once state on its own shared global
//     (`simai.sf.early-port`, `simai.sf.data`).
// early-port.js stays as it is for the ports behind a bridge and is retired
// with the last bridge (migration step E).
//
// The state lives on the shared global Symbol.for('simai.sf.data'): every
// bundle carries its own copy of this module, and the page has one set of
// islands.

import {httpTransport} from './transport.mjs';

export const DATA_STATE = Symbol.for('simai.sf.data');
export const ISLAND_SELECTOR = 'script[type="application/json"][data-sf-data]';
const PORT_ISLAND = 'script[type="application/json"][data-sf-port]';
const EARLY_TTL = 10000;

/** The shared state of SF.Data on `root` (created once per page). */
export function dataState(root = globalThis) {
  let state = root[DATA_STATE];
  if (!state) {
    state = {
      taken: new WeakSet(),        // islands already offered
      early: new Map(),            // request key -> {promise, t, controller, settled}
      clients: new Map(),          // endpoint -> client (one per endpoint, shared by bundles)
      stats: {sent: 0, fromIsland: 0, fromEarly: 0, shared: 0, late: 0, reread: 0, stale: 0, bridge: {}},
      log: [],
      api: null,
    };
    try {
      Object.defineProperty(root, DATA_STATE, {value: state, configurable: true});
    } catch {
      root[DATA_STATE] = state;
    }
  }
  return state;
}

const isDataIsland = (node) => node?.localName === 'script'
  && node.hasAttribute?.('data-sf-data')
  && !node.hasAttribute?.('data-sf-port')
  && /^application\/json$/iu.test(node.type || node.getAttribute?.('type') || '');

/** The island element a host references: its own child, or the one its data-sf-data names. */
export function islandElementOf(host) {
  if (!host) return null;
  const named = host.getAttribute?.('data-sf-data');
  if (named) {
    const element = host.ownerDocument?.getElementById?.(named) ?? null;
    return isDataIsland(element) ? element : null;
  }
  for (const child of Array.from(host.children ?? [])) if (isDataIsland(child)) return child;
  return null;
}

/** Whether the host is on the bridge path: it holds a data-sf-port island. */
export function hostHasPortIsland(host) {
  for (const child of Array.from(host?.children ?? [])) {
    if (child?.localName === 'script' && child.hasAttribute?.('data-sf-port')) return true;
  }
  return Boolean(host?.querySelector?.(`:scope > ${PORT_ISLAND}`));
}

/**
 * Parses the island a host references, without taking it. Returns
 * {element, island} with island = {request_key, request?, response?,
 * describe?}, or null when there is none or it is malformed.
 */
export function readIsland(host) {
  const element = islandElementOf(host);
  if (!element) return null;
  let island;
  try {
    island = JSON.parse(element.textContent || '');
  } catch {
    return null;
  }
  if (!island || typeof island !== 'object' || Array.isArray(island) || typeof island.request_key !== 'string') return null;
  if (island.response !== undefined && (!island.response || typeof island.response !== 'object' || typeof island.response.answer !== 'string')) return null;
  return {element, island};
}

/**
 * Takes the host's island for a read whose request key is `key`: the
 * printed answer when the keys are equal, else null. Taken once either way.
 */
export function takeIsland(host, key, root = globalThis) {
  const found = readIsland(host);
  if (!found) return null;
  const state = dataState(root);
  if (state.taken.has(found.element)) return null;
  state.taken.add(found.element);
  if (found.island.request_key !== key || !found.island.response) return null;
  state.stats.fromIsland += 1;
  return {
    response: JSON.parse(JSON.stringify(found.island.response)),
    describe: found.island.describe && typeof found.island.describe === 'object' ? JSON.parse(JSON.stringify(found.island.describe)) : null,
  };
}

/** The describe entry an island carries for its source (A8), without taking it. */
export function islandDescribe(host) {
  const found = readIsland(host);
  const entry = found?.island?.describe;
  return entry && typeof entry === 'object' ? entry : null;
}

// ---------------------------------------------------------------- early read

/** The endpoint a host reads from: data-sf-endpoint, else the page's <meta name="sf-data-endpoint">. */
export function endpointOf(host, doc = host?.ownerDocument ?? globalThis.document) {
  const own = host?.getAttribute?.('data-sf-endpoint');
  if (own) return own;
  return doc?.querySelector?.('meta[name="sf-data-endpoint"]')?.getAttribute?.('content') ?? null;
}

/**
 * Starts the read of a placeholder island now (no response printed): POST
 * of its request to the host's endpoint, kept for 10 s under its request key.
 * The request goes through httpTransport with its defaults, so the early read
 * keeps the same rules as every other read (DECISIONS D14, SPEC §3.5): the
 * endpoint resolved as fetch resolves it, X-CSRF-TOKEN from the page's meta
 * tag on the own origin only, no redirect followed while the token rides.
 * Returns true when a read was started.
 */
export function startEarly(host, {root = globalThis, send = null} = {}) {
  if (!host || hostHasPortIsland(host)) return false;
  const found = readIsland(host);
  if (!found || found.island.response || !found.island.request || typeof found.island.request !== 'object') return false;
  const state = dataState(root);
  const key = found.island.request_key;
  if (state.early.has(key)) return false;
  const doc = host.ownerDocument ?? root.document ?? null;
  const endpoint = endpointOf(host, doc);
  let run = send;
  if (!run && endpoint && typeof root.fetch === 'function') {
    const transport = httpTransport(endpoint, {fetch: (url, init) => root.fetch(url, init), document: doc});
    run = (request, signal) => transport(request, {signal});
  }
  if (!run) return false;
  const controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
  const now = () => (root.performance?.now ? root.performance.now() : Date.now());
  const entry = {t: now(), controller, settled: false};
  entry.promise = Promise.resolve()
    .then(() => run(JSON.parse(JSON.stringify(found.island.request)), controller?.signal))
    .then((answer) => (answer && typeof answer === 'object' && typeof answer.answer === 'string' ? answer : null), () => null)
    .finally(() => { entry.settled = true; });
  entry.now = now;
  state.early.set(key, entry);
  return true;
}

/** The early read under `key`, taken once and only while it is fresh; else null. */
export function takeEarly(key, root = globalThis) {
  const state = dataState(root);
  const entry = state.early.get(key);
  if (!entry) return null;
  state.early.delete(key);
  if (entry.now() - entry.t > EARLY_TTL) {
    if (!entry.settled) entry.controller?.abort();
    return null;
  }
  state.stats.fromEarly += 1;
  return entry.promise;
}

/** Starts the early reads of every placeholder island under `root` (the document by default). */
export function scanEarly(doc = globalThis.document, root = globalThis) {
  let started = 0;
  const hosts = new Set();
  // Islands held as a child of their host…
  for (const element of Array.from(doc?.querySelectorAll?.(ISLAND_SELECTOR) ?? [])) {
    const host = element.parentElement;
    if (host && host.localName?.includes('-') && isDataIsland(element)) hosts.add(host);
  }
  // …and hosts that name theirs.
  for (const host of Array.from(doc?.querySelectorAll?.('[data-sf-data]:not(script)') ?? [])) {
    if (host.localName?.includes('-')) hosts.add(host);
  }
  for (const host of hosts) if (startEarly(host, {root})) started += 1;
  return started;
}
