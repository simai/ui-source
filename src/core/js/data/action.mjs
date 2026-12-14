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
//
// Core may run after the Smart bundles: a host that inserts the Framework's
// scripts in its own order (a documentation example frame puts Core last)
// defines a component, which connects, before SF.Data is installed. The
// action then waits for SF.Data, at most DATA_WAIT ms: Core's installData()
// calls the waiting connects as it installs SF.Data. The list is on the
// shared global under DATA_WAITING, as each bundle carries its own copy of
// this module. Only when no SF.Data came in that time is the answer
// data-unavailable.

/** The shared-global key of the connects waiting for SF.Data (install.mjs calls them). */
export const DATA_WAITING = Symbol.for('simai.sf.data.waiting');
/** How long a connect waits for Core to install SF.Data, in ms. */
export const DATA_WAIT = 10000;

const usable = (api) => (api && typeof api.connectData === 'function' ? api : null);

/** SF.Data of `root`, now or once Core installs it (at most `wait` ms); null when it does not come. */
export function whenData(root, wait = DATA_WAIT) {
  const now = usable(root?.SF?.Data);
  if (now || !root || typeof root !== 'object' || !(wait > 0)) return Promise.resolve(now);
  return new Promise((resolve) => {
    const waiting = Array.isArray(root[DATA_WAITING]) ? root[DATA_WAITING] : (root[DATA_WAITING] = []);
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      const at = waiting.indexOf(done);
      if (at !== -1) waiting.splice(at, 1);
      resolve(usable(root.SF?.Data));
    };
    waiting.push(done);
    timer = setTimeout(done, wait);
  });
}

/** The binding an element holds now, or null. */
export function dataOf(element) {
  return element?.__sfDataEntry?.binding ?? null;
}

/** connect-data {source, client | endpoint, …} on `element`, through the page's SF.Data. */
export async function connectDataAction(element, params, root = globalThis, {wait = DATA_WAIT} = {}) {
  const api = await whenData(root, wait);
  if (!api) return {outcome: 'refused', reason: 'data-unavailable'};
  try {
    return await api.connectData(element, params);
  } catch {
    return {outcome: 'refused', reason: 'data-unavailable'};
  }
}
