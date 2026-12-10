// Transports of the shared data client (sf.data 1.0.0, SPEC §3.5).
//
// A transport is a function `(request, {signal}) → Promise<answer>`: it sends
// one sf.data message and resolves to one answer. It never decides success by
// an HTTP status: the body decides (§3.4). A body without `answer`, a body
// that is not JSON, or no response at all rejects with a TransportError; the
// client turns it into `unavailable` / `transport-failed` (§3.4), never into
// success.
//
// httpTransport(endpoint, options): the HTTP binding.
//   POST <endpoint>, Content-Type application/json; charset=utf-8, the body
//   one request; every answer is read from the body whatever the status (a
//   server may send 429 rate-limited and 503 temporarily-unavailable with
//   Retry-After; their bodies carry `retry_after`).
//   The request always relies on the same-origin rule (§3.5, R11): cookies
//   go with `credentials: 'same-origin'` and the server checks Origin /
//   Sec-Fetch-Site. Beside it (DECISIONS D14, SPEC 1.0.1 §3.5):
//   csrf: 'auto' (default) -- X-CSRF-TOKEN is sent whenever the page provides
//     one: the content of `<meta name="csrf-token">` (or `csrfMeta`), the
//     meta tag early-port.js reads. A server may require it only as a second
//     check after the same-origin rule. It is never sent to an endpoint of
//     another origin: the endpoint is resolved the way fetch resolves it
//     (new URL(endpoint, document.baseURI), so `/\host`, `\\host`, leading
//     spaces, tabs and <base href> count) and the request goes to that
//     resolved address; a request that carries the token never follows a
//     redirect (redirect: 'error'), so a same-origin address cannot hand it
//     on. A header is not a format member.
//   csrf: 'off' -- never send the token.
//   headers: extra headers, an object or a function of the request (a bearer
//     token, a test actor). Never part of the message.
//
// functionTransport(handle): a server function in the page (built-in hosts,
// in-page sources, tests), called through JSON as a wire would be.

export class TransportError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'TransportError';
    this.reason = 'transport-failed';
    Object.assign(this, details);
  }
}

export const CSRF_MODES = Object.freeze(['auto', 'off']);
const DEFAULT_CSRF_META = 'csrf-token';

/** The content of a `<meta name="…">`, or null. */
export function metaContent(doc, name) {
  if (!doc?.querySelector || !name) return null;
  const safe = String(name).replace(/["\\]/gu, '');
  return doc.querySelector(`meta[name="${safe}"]`)?.getAttribute?.('content') ?? null;
}

/** The page's own origin, or null (a worker, Node, an opaque origin). */
function pageOrigin(doc) {
  const origin = doc?.location?.origin ?? doc?.defaultView?.location?.origin ?? null;
  return origin && origin !== 'null' ? origin : null;
}

/**
 * Resolves `endpoint` the way fetch will: against the document's base URL
 * (<base href> included), with the URL parser's rules (leading C0 and space
 * stripped, tabs and newlines dropped, `\` read as `/`). Returns {url,
 * sameOrigin}: url is the resolved address (the endpoint unchanged without a
 * page), sameOrigin whether it is on the page's own origin. Without a page
 * origin nothing counts as same-origin.
 */
export function resolveEndpoint(endpoint, doc = globalThis.document) {
  const page = pageOrigin(doc);
  if (!page) return {url: endpoint, sameOrigin: false};
  const base = doc?.baseURI || doc?.location?.href || page;
  try {
    const url = new URL(endpoint, base);
    return {url: url.href, sameOrigin: url.origin === page};
  } catch {
    return {url: endpoint, sameOrigin: false};
  }
}

/** Whether `endpoint`, resolved as fetch resolves it, is on the page's own origin. */
export function sameOrigin(endpoint, doc = globalThis.document) {
  return resolveEndpoint(endpoint, doc).sameOrigin;
}

/** Seconds from a Retry-After header (seconds form only), or null. */
function retryAfterHeader(response) {
  const value = response?.headers?.get?.('retry-after');
  return value != null && /^\d+$/u.test(String(value).trim()) ? Number(value) : null;
}

export function httpTransport(endpoint, {
  csrf = 'auto', csrfMeta = DEFAULT_CSRF_META, headers = null,
  credentials = 'same-origin', fetch: fetchImpl = null, document: doc = globalThis.document,
} = {}) {
  if (typeof endpoint !== 'string' || !endpoint) throw new TypeError('httpTransport: endpoint is required');
  if (!CSRF_MODES.includes(csrf)) throw new TypeError(`httpTransport: csrf is one of ${CSRF_MODES.join(', ')}`);
  const send = async (request, {signal} = {}) => {
    const run = fetchImpl ?? globalThis.fetch;
    if (typeof run !== 'function') throw new TransportError('no fetch');
    const out = {'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json'};
    const target = resolveEndpoint(endpoint, doc);
    let token = null;
    if (csrf === 'auto' && target.sameOrigin) {
      token = metaContent(doc, csrfMeta);
      if (token) out['X-CSRF-TOKEN'] = token;
    }
    const extra = typeof headers === 'function' ? headers(request) : headers;
    for (const [name, value] of Object.entries(extra ?? {})) if (value != null) out[name] = String(value);
    let response;
    try {
      // A request carrying the token never follows a redirect: a 30x would
      // hand the header to wherever it points.
      const init = {method: 'POST', credentials, signal, headers: out, body: JSON.stringify(request)};
      if (token) init.redirect = 'error';
      response = await run(target.url, init);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new TransportError('no response', {cause: error});
    }
    let body;
    try {
      body = await response.json();
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new TransportError('the body is not JSON', {status: response?.status ?? null});
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.answer !== 'string') {
      throw new TransportError('the body carries no answer', {status: response?.status ?? null});
    }
    // 429 / 503 carry retry_after in the body; the header is a fallback.
    if (body.retry_after == null && (response.status === 429 || response.status === 503)) {
      const seconds = retryAfterHeader(response);
      if (seconds != null) body.retry_after = seconds;
    }
    return body;
  };
  // Headers a GET of the change stream carries too (never the CSRF token:
  // a GET changes nothing).
  const streamHeaders = () => {
    const extra = typeof headers === 'function' ? headers(null) : headers;
    return Object.fromEntries(Object.entries(extra ?? {}).filter(([, value]) => value != null).map(([name, value]) => [name, String(value)]));
  };
  return Object.assign(send, {endpoint, csrf, kind: 'http', streamHeaders});
}

/** A server function in the page, called through JSON as a wire would be. */
export function functionTransport(handle) {
  if (typeof handle !== 'function') throw new TypeError('functionTransport: a function is required');
  const send = async (request, options = {}) => {
    const answer = await handle(JSON.parse(JSON.stringify(request)), options);
    if (!answer || typeof answer !== 'object' || typeof answer.answer !== 'string') throw new TransportError('the function gave no answer');
    return JSON.parse(JSON.stringify(answer));
  };
  return Object.assign(send, {kind: 'function'});
}

// ---------------------------------------------------------------- streams

/**
 * The address of the change stream (SPEC §9.1): `GET <endpoint>?op=changes`
 * with `source` or one `subscribe=` per source, `since`, and a filter in the
 * address form of §14.1 (`f.<field>.<op>=<values>`).
 */
export function changesUrl(endpoint, {source = null, subscribe = null, since = null, filter = null} = {}) {
  const params = [['op', 'changes']];
  if (source) params.push(['source', source]);
  for (const item of subscribe ?? []) params.push(['subscribe', item]);
  if (since) params.push(['since', since]);
  for (const condition of filter ?? []) {
    const values = Array.isArray(condition.value) ? condition.value : [condition.value];
    params.push([`f.${condition.field}.${condition.op}`, values.map((value) => encodeAddressValue(value)).join(',')]);
  }
  const query = params.map(([name, value]) => `${encodeURIComponent(name).replace(/%2E/giu, '.')}=${name.startsWith('f.') ? value : encodeURIComponent(value)}`).join('&');
  return `${endpoint}${endpoint.includes('?') ? '&' : '?'}${query}`;
}

// A value in the address form (§14.1): a space as %20, `+` as %2B, a literal
// comma as %2C; money as `<amount>%20<currency>`.
function encodeAddressValue(value) {
  const text = value && typeof value === 'object' && 'amount' in value ? `${value.amount} ${value.currency}` : String(value);
  return encodeURIComponent(text).replace(/%3A/giu, ':');
}

/**
 * Splits a text/event-stream body into events (SSE parsing rules: `data:`
 * lines joined by newlines, `id:` kept, comment lines ignored). Returns
 * {events: [{id, data}], rest} where rest is an unfinished tail.
 */
export function parseEventStream(text) {
  const events = [];
  const blocks = String(text).replace(/\r\n?/gu, '\n').split('\n\n');
  const rest = blocks.pop();
  for (const block of blocks) {
    let id = null;
    const data = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      let value = colon < 0 ? '' : line.slice(colon + 1);
      if (value.startsWith(' ')) value = value.slice(1);
      if (field === 'data') data.push(value);
      else if (field === 'id') id = value;
    }
    if (data.length) events.push({id, data: data.join('\n')});
  }
  return {events, rest};
}
