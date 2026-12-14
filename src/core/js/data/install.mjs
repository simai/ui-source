// SF.Data as Core installs it at first paint: the format's island reader and
// the early read of placeholder islands (SPEC §14), nothing else. The client
// itself (transport, bindings, changes) is the chunk core-data, fetched by
// SF.Data.load() -- or by connectData(), which loads it -- so a page that
// reads no sf.data pays for none of it (migration plan step C, done-when 5).
//
//   SF.Data.format          'sf.data/1.0'
//   SF.Data.readIsland(host) the island a host references, parsed, not taken
//   SF.Data.scanEarly()     starts the reads of placeholder islands (Core does
//                           it when it runs and again at DOMContentLoaded)
//   SF.Data.load()          resolves SF.Data with every member of the client
//   SF.Data.connectData(element, params)  loads, then connect-data
//   SF.Data.stats           counters shared by every bundle on the page
//
// Collision with early-port.js (SF.EarlyPort) is ruled out in island.mjs:
// the two readers read different islands (data-sf-data, data-sf-port) by
// different keys, a script carrying both attributes is a port island, and a
// host that holds a port island gets no early sf.data read.

import {dataState, readIsland, scanEarly} from './island.mjs';

// The connects waiting for SF.Data (action.mjs DATA_WAITING): the same
// shared-global key, written here too so Core imports nothing of the action.
const DATA_WAITING = Symbol.for('simai.sf.data.waiting');

export const FORMAT = 'sf.data/1.0';

/** Installs SF.Data on `win` and returns it; a second call returns the one in place. */
export function installData(win = globalThis, {load = null} = {}) {
  const SF = (win.SF = win.SF || {});
  const state = dataState(win);
  if (state.api) {
    if (!SF.Data) SF.Data = state.api;
    return state.api;
  }
  let loading = null;
  const api = {
    format: FORMAT,
    readIsland: (host) => readIsland(host)?.island ?? null,
    scanEarly: (doc = win.document) => scanEarly(doc, win),
    load() {
      if (!loading) {
        loading = (load ? load() : Promise.reject(new Error('SF.Data: no module loader')))
          .then((module) => module.installDataModule(win))
          .catch((error) => { loading = null; throw error; });
      }
      return loading;
    },
    async connectData(element, params) {
      await api.load();
      return state.members.connectData(element, params);
    },
    get stats() { return state.stats; },
  };
  state.api = api;
  SF.Data = api;
  // Connects that ran before Core (action.mjs whenData) go on now.
  const waiting = win[DATA_WAITING];
  if (Array.isArray(waiting)) {
    for (const go of waiting.splice(0)) {
      try { go(); } catch { /* each connect answers for itself */ }
    }
  }
  const doc = win.document;
  if (doc) {
    scanEarly(doc, win);
    if (doc.readyState === 'loading') doc.addEventListener?.('DOMContentLoaded', () => scanEarly(doc, win), {once: true});
  }
  // A page restored from the back/forward cache keeps no early answer.
  win.addEventListener?.('pageshow', (event) => {
    if (!event?.persisted) return;
    for (const entry of state.early.values()) if (!entry.settled) entry.controller?.abort();
    state.early.clear();
  });
  return api;
}
