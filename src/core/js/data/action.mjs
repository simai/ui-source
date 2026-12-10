// The base action connect-data as the Smart base carries it (smart-base.js,
// beside connect-port): `element.connectData({source, client | endpoint})`,
// the hook `onDataConnected(binding, {signal})` and the read-only `sfData`.
//
// This file is all the Smart base takes of the data client: it holds no
// client code. The action goes through SF.Data, which Core installs at first
// paint (install.mjs); SF.Data.connectData() loads the chunk core-data on
// the first call and runs connect.mjs there, so a component that never calls
// connectData costs no data client at all (migration plan step C, done-when 5).
//
// Answers a promise of the connect.mjs outcome: `{outcome: 'applied',
// binding}`, or `refused` with `no-source`, `no-endpoint`, `data-unsupported`
// (the hook threw), and, here, `data-unavailable` when the page has no
// SF.Data (no Core) or the chunk could not be loaded.

/** The binding an element holds now, or null. */
export function dataOf(element) {
  return element?.__sfDataEntry?.binding ?? null;
}

/** connect-data {source, client | endpoint, …} on `element`, through the page's SF.Data. */
export async function connectDataAction(element, params, root = globalThis) {
  const api = root?.SF?.Data;
  if (!api || typeof api.connectData !== 'function') return {outcome: 'refused', reason: 'data-unavailable'};
  try {
    return await api.connectData(element, params);
  } catch {
    return {outcome: 'refused', reason: 'data-unavailable'};
  }
}
