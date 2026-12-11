// SF.Data, the shared data client of the SIMAI Framework: the whole module,
// loaded on demand (SF.Data.load(), the chunk core-data) so it stays out of
// Core's first-paint path. What Core carries at first paint is install.mjs:
// the island reader and the early read of placeholder islands.
//
// Files (src/core/js/data/):
//   keys.mjs       RFC 8785, canonical request, request key sq1:, canonical
//                  echo, read key sd1:, scope id, tags (SPEC §12)
//   transport.mjs  httpTransport (POST JSON, csrf 'auto' | 'off'),
//                  functionTransport, the change stream address and parser
//   island.mjs     the island a host references, taken once; early reads
//   client.mjs     createDataClient / clientFor: send, read (island, early,
//                  in-flight sharing), describe cache, write, action, batch,
//                  invalidation
//   binding.mjs    one component × one source: the consumer rules
//   changes.mjs    the `changes` extension: SSE, fetch stream, long poll
//   lists.mjs      open lists and their fallbacks, RFC 6902 applied locally
//   tags.mjs       tag matching
//   connect.mjs    connect-data, the component's helper
//   blocks.mjs     the format path for composition data blocks
//   items.mjs      page-fed lists (plan D3): roles from view, a record as a
//                  row, the page as paging state; SF.Data.items and the
//                  hook's {items}
//
// Bridges (SPEC §15) come with their family steps (bridges/<port>.mjs) and
// are reached after load() as SF.Data.bridges.<name>:
//   bridges/dataview-port.mjs  SF.Data.bridges.dataview({client, source, host}):
//                  a simai.dataview-port 1.17.0 host port served by a
//                  binding; read slice (query.change, query.count), plan D1.
// Each
// is written and tested against the RELEASED port contract the pair carries
// (ui distr/core/contracts/ports/<port>/<edition>/, read through UI_CORE_ROOT
// in the gates), never against a ui-source branch alone: the migration plan
// found ui-source behind the release once (conflict 4). At pair
// ui-3d3993ba74b4 the two are byte-equal for all six ports.

import {CLIENT_VERSION, FORMAT, clientFor, createDataClient, newKey} from './client.mjs';
import {base64url, canonicalDatetime, canonicalDecimal, canonicalEcho, canonicalRequest, canonicalValue, jcs, readKey, requestKey, scopeId, sha256, tag, tagPart} from './keys.mjs';
import {changesUrl, functionTransport, httpTransport, parseEventStream, TransportError} from './transport.mjs';
import {dataState, islandDescribe, readIsland, scanEarly, startEarly, takeEarly, takeIsland} from './island.mjs';
import {createBinding} from './binding.mjs';
import {createChangeFeed} from './changes.mjs';
import {applyPatch, fallback, KNOWN, offerable, patchedFields, plainText} from './lists.mjs';
import {tagMatches} from './tags.mjs';
import {connectData, dataOf, installDataAction} from './connect.mjs';
import {createBlockResolver, mapRecord, shapeData} from './blocks.mjs';
import {ITEMS, itemOf, pageOf, rolesOf} from './items.mjs';
import {createDataViewPort} from './bridges/dataview-port.mjs';

export {
  CLIENT_VERSION, FORMAT, ITEMS, KNOWN, TransportError,
  applyPatch, base64url, canonicalDatetime, canonicalDecimal, canonicalEcho, canonicalRequest, canonicalValue,
  changesUrl, clientFor, connectData, createBinding, createBlockResolver, createChangeFeed, createDataClient, createDataViewPort,
  dataOf, dataState, fallback, functionTransport, httpTransport, installDataAction, islandDescribe, itemOf, jcs,
  mapRecord, newKey, offerable, pageOf, parseEventStream, patchedFields, plainText, readIsland, readKey, requestKey, rolesOf,
  scanEarly, scopeId, sha256, shapeData, startEarly, tag, tagMatches, tagPart, takeEarly, takeIsland,
};

/** The members SF.Data gains when the module is loaded. */
export const DATA_MEMBERS = Object.freeze({
  createClient: createDataClient,
  client: clientFor,
  connectData,
  dataOf,
  installDataAction,
  createBlockResolver,
  httpTransport,
  functionTransport,
  requestKey,
  canonicalRequest,
  jcs,
  fallback,
  applyPatch,
  newKey,
  items: ITEMS,
  bridges: Object.freeze({dataview: createDataViewPort}),
});

/** Adds the loaded members to SF.Data on `root`; returns SF.Data. */
export function installDataModule(root = globalThis) {
  const SF = (root.SF = root.SF || {});
  const state = dataState(root);
  const api = state.api ?? SF.Data ?? {};
  for (const [name, value] of Object.entries(DATA_MEMBERS)) if (!(name in api)) api[name] = value;
  if (!('version' in api)) api.version = CLIENT_VERSION;
  if (!('format' in api)) api.format = FORMAT;
  state.members = DATA_MEMBERS;
  state.api = api;
  if (!SF.Data) SF.Data = api;
  return api;
}
