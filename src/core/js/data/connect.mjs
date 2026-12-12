// connect-data: how a component takes a binding of the shared data client
// (sf.data 1.0.0), the data counterpart of connect-port (core/js/host-port.js).
//
//   element.connectData({source: 'orders', client})        // a client the page made
//   element.connectData({source: 'orders', endpoint: '/data'})
//   <sf-x data-sf-source="orders" data-sf-endpoint="/data">  // declarative
//   <meta name="sf-data-endpoint" content="/data">            // the page's endpoint
//
// The binding is made with the element as its host, so the element's island
// (SPEC §14) answers its first read; it is kept on the instance for its scope
// (the element's `sfScope` signal, standard simai.smart-component §7.7) and
// closed when the scope ends. A component reacts through the optional hook
// `onDataConnected(binding, {signal, items})`; `items` is items.mjs (rolesOf,
// itemOf, pageOf: page-fed lists, plan D3), so a component bundle carries
// none of the chunk.
//
// Answers an outcome: `{outcome: 'applied', binding}`; `refused` with
// `no-source` (no source named), `no-endpoint` (neither a client nor an
// endpoint) or `data-unsupported` (the hook threw; the binding is closed and
// not kept).
//
// The Smart base carries the action beside connect-port (step D1):
// smart-base.js calls action.mjs, which reaches this function through
// SF.Data.connectData() once the chunk core-data is loaded. A class on
// another base gets it from installDataAction below.

import {clientFor} from './client.mjs';
import {endpointOf} from './island.mjs';
import {dataOf} from './action.mjs';
import {ITEMS} from './items.mjs';

export {dataOf};

/** connect-data {source, client | endpoint, query?, select?, locale?, paging?} on `element`. */
export function connectData(element, params = {}) {
  const options = params && typeof params === 'object' ? params : {};
  const source = options.source ?? element?.getAttribute?.('data-sf-source') ?? null;
  if (!source) return {outcome: 'refused', reason: 'no-source'};
  let client = options.client ?? null;
  if (!client) {
    const endpoint = options.endpoint ?? endpointOf(element);
    if (!endpoint) return {outcome: 'refused', reason: 'no-endpoint'};
    client = clientFor(endpoint, options.clientOptions ?? {});
  }
  const binding = client.bind({
    source, host: element,
    query: options.query ?? {}, select: options.select ?? null,
    locale: options.locale ?? client.locale ?? null, paging: options.paging ?? 'auto',
  });
  const previous = element.__sfDataEntry ?? null;
  const signal = element.sfScope;
  const entry = {binding, signal};
  element.__sfDataEntry = entry;
  if (signal && typeof signal.addEventListener === 'function' && !signal.aborted) {
    signal.addEventListener('abort', () => {
      binding.close();
      if (element.__sfDataEntry === entry) element.__sfDataEntry = null;
    }, {once: true});
  }
  try {
    if (typeof element.onDataConnected === 'function') element.onDataConnected(binding, {signal, items: ITEMS});
  } catch {
    binding.close();
    element.__sfDataEntry = previous;
    return {outcome: 'refused', reason: 'data-unsupported'};
  }
  if (previous && previous.binding !== binding) previous.binding.close();
  element.requestComponentUpdate?.('data');
  return {outcome: 'applied', binding};
}

/** Gives a class `connectData` and the read-only `sfData` where it has none. */
export function installDataAction(proto) {
  if (!proto || typeof proto.connectData === 'function') return;
  Object.defineProperty(proto, 'connectData', {
    configurable: true,
    writable: true,
    value: function connectDataAction(params) { return connectData(this, params); },
  });
  if (!Object.prototype.hasOwnProperty.call(proto, 'sfData')) {
    Object.defineProperty(proto, 'sfData', {configurable: true, get() { return dataOf(this); }});
  }
}
