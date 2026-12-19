// The component side of page-fed lists (migration plan step D3, design
// control/standards/backend-data/migration/d3/DESIGN.md): how sf-list,
// sf-list-feed, sf-pagination, sf-tree, sf-menu and sf-gallery draw an sf.data
// source named by data-sf-source. Imported by those components' bundles; it
// imports only page-language.js, which those bundles carry anyway, and no
// part of SF.Data, so a page without data-sf-source loads no data chunk:
// connectDeclared() asks for the chunk (through the element's connectData,
// SF.Data) only when the attribute is there.
//
//   onConnected():               connectDeclared(this)
//   onDataConnected(binding, c): followData(this, binding, c, adapter)
//
// An adapter is the component's mapping (its data.mjs, pure): it draws
// through the component's own properties path (setItems, items, setSlot, its
// attributes), so a page that gives properties keeps working unchanged. The
// rules every component shares:
//   - status ready: the adapter draws the records (mapped by items.mjs);
//   - status stale: the last items stay, nothing new is shown;
//   - refused or unavailable with nothing shown: the adapter's failure state
//     (empty(ctx, failure), failure = {kind, text} from ctx.failure()): an
//     error with «Повторить» when the source is unavailable, no access when it
//     is forbidden, the host's sentence for any other refusal; a ready answer
//     with no records is the component's empty state, never a failure;
//   - before the first answer the reader is on its way, never empty: the
//     connect puts a reader of a first answer (one with the first-read
//     contract, loading and load-failed) in its loading state at once,
//     before its first render, so the first paint is the loading state,
//     then the records (from a printed island too: its read needs the chunk
//     core-data, which comes later), or the failure; the empty state is drawn
//     only for a ready answer with no records;
//   - a connect that made no binding (SF.Data never came, the chunk
//     core-data did not load, no endpoint): the same failure state, an error
//     with «Повторить», never the empty state; Retry connects again
//     (failedBinding);
//   - a failure is said in the page's language from its first frame: while
//     that language's pack is on its way (core fetches it), the reader stays
//     in its loading state and draws the failure once the words are here;
//   - a request the component makes (Show more, an earlier page, a page
//     change, a branch opened) drives the binding, unless a listener on the
//     page cancelled the event; a continuation that is not applied tells the
//     component it failed (its moreFailed / earlierFailed / error row).
//
// A component that draws no records of its own (sf-pagination) can follow
// the binding of another element instead: data-sf-for="<id>" (design D3,
// "After the build"): followFor() waits for that element's followData and
// follows the same binding -- its state in, its requests out. An element
// with its own data-sf-source keeps its own binding and ignores data-sf-for.
// While a pager follows it, the followed element is paged
// (element.__sfDataPager is the pager): its own continuation does not run
// (ctx.more() does nothing and reports no failure, the adapter draws no more
// of its own), and its first read is the pager's page (the pager adapter's
// lead(): its page-size, its current page by number over an offset source).

// The one import: page-language.js is in every bundle that draws a reader
// already (element-manifest.js reads its words), so nothing new is carried.
import {wordsComing} from '../page-language.js';

/**
 * Connects the element to its data-sf-source once; null when it names none.
 * The reader waits for its first answer in its loading state (waitingFor),
 * set at once, before the connect is asked for, so a reader connected from
 * onConnected never draws its empty state first (the connect and the first
 * read, even of a printed island, are asynchronous: the chunk core-data
 * comes later).
 * A connect that makes no binding (no SF.Data on the page in time, the chunk
 * core-data not loaded, no endpoint, the hook threw) is not silent: the
 * element follows a binding that holds only that failure (failedBinding), so
 * it draws its failure state, an error with «Повторить», and Retry connects
 * again.
 */
export function connectDeclared(element) {
  if (!element?.hasAttribute?.('data-sf-source') || typeof element.connectData !== 'function') return null;
  if (element.__sfDataEntry) return null;
  if (element.__sfDataPending) return element.__sfDataPending;
  waitingFor(element);
  const pending = Promise.resolve()
    .then(() => element.connectData())
    .catch(() => ({outcome: 'refused', reason: 'data-unavailable'}))
    .then((outcome) => {
      if (element.__sfDataPending === pending) element.__sfDataPending = null;
      if (outcome?.outcome !== 'applied' && !element.__sfDataEntry && element.isConnected !== false) connectFailed(element, outcome);
      return outcome;
    });
  element.__sfDataPending = pending;
  return pending;
}

// The reader's loading state until its first answer. Only a reader of a
// first answer has one: the first-read contract (standard D5) is the setting
// loading and the action load-failed (sf-list, sf-list-feed, sf-tree,
// sf-menu, sf-gallery, sf-pagination); sf-search, which reads nothing until
// the person searches, has neither and is left as it is. An element that
// already shows something keeps it: rows or items given by property, a
// gallery's slides given by the page. The adapter's start() sets the same
// state once the binding is followed; this only moves it to the first render.
function waitingFor(element) {
  if (typeof element?.loadFailed !== 'function' || !('loading' in element) || element.loading) return;
  const items = element.items;
  if (Array.isArray(items) && items.length) return;
  if (typeof element.getSlotContent === 'function' && element.getSlotContent('slide')?.length) return;
  try { element.loading = true; } catch { /* the element keeps what it shows */ }
}

// The connect did not make a binding: the element follows one that holds the
// failure alone, through its own hook (onDataConnected -> followData), so
// each reader draws it with its own failure state.
function connectFailed(element, outcome) {
  if (typeof element.onDataConnected !== 'function') return;
  const signal = element.sfScope ?? null;
  if (signal?.aborted) return;
  try {
    element.onDataConnected(failedBinding(element, outcome), {signal, items: globalThis.SF?.Data?.items ?? null});
  } catch { /* the element keeps what it shows */ }
}

/**
 * A binding that holds only a failed connect: status unavailable, its
 * reason the connect's (data-unavailable, no-endpoint, data-unsupported);
 * nothing to read. Any request of the element (Retry, a page, more)
 * connects again; the connect that follows replaces this binding, so the
 * element follows the real one, or a new failed one.
 */
export function failedBinding(element, outcome = null) {
  const again = () => connectDeclared(element) ?? Promise.resolve(null);
  return Object.freeze({
    failedConnect: true,
    status: 'unavailable',
    reason: outcome?.reason ?? 'data-unavailable',
    message: null,
    records: Object.freeze([]),
    schema: null,
    view: null,
    page: null,
    olderPage: null,
    query: Object.freeze({}),
    describeEntry: null,
    onChange: () => () => {},
    describe: () => Promise.resolve(null),
    read: again,
    readAt: again,
    more: again,
    older: again,
    retry: again,
    close() {},
  });
}

const applied = (result) => Boolean(result?.answer && result.answer.answer === 'applied');

/**
 * Follows `binding` for `element` with `adapter`; answers the controller
 * {view, more, older, read, readAt, readAll, stop}. `items` is the helper set the hook
 * receives (SF.Data.items).
 */
export function followData(element, binding, {signal = null, items = null} = {}, adapter = {}) {
  const kit = items ?? globalThis.SF?.Data?.items ?? null;
  // A failed connect has nothing to map: it needs no helper set (the chunk
  // that carries it may be what did not load).
  if (!binding?.failedConnect && (!kit || typeof kit.itemOf !== 'function')) throw new Error('data-unsupported');
  let shown = false;
  let stopped = false;
  let waitingWords = false;
  // What a failed read with nothing shown is (SPEC §3.4): an unavailable
  // source offers to try again, a forbidden one says there is no access, any
  // other refusal is the host's sentence (its message) alone.
  const failure = () => {
    const reason = binding.reason ?? null;
    const text = binding.message ?? null;
    if (binding.status === 'refused') return {kind: reason === 'forbidden' ? 'no-access' : 'refused', reason, text};
    return {kind: 'error', reason: reason ?? 'transport-failed', text};
  };
  const roles = () => kit.rolesOf(binding.schema, binding.view, element.getAttribute?.('data-sf-fields') ?? null);
  const view = () => {
    const map = roles();
    return {
      items: binding.records.map((record) => kit.itemOf(record, map, binding.schema)).filter(Boolean),
      page: kit.pageOf(binding.page),
      older: binding.olderPage ? kit.pageOf(binding.olderPage) : null,
      roles: map,
      status: binding.status,
    };
  };
  const ctx = {element, binding, kit, signal, view, roles, failure, shown: () => shown, paged: () => Boolean(element.__sfDataPager)};
  const draw = () => {
    if (stopped) return;
    if (binding.status === 'ready') {
      shown = true;
      adapter.draw?.(ctx, view());
    } else if (binding.status === 'stale') {
      adapter.stale?.(ctx, view());
    } else if ((binding.status === 'refused' || binding.status === 'unavailable') && !shown) {
      // Said in the page's language from its first frame: while that
      // language's pack is on its way the reader keeps its loading state
      // (at most WORDS_WAIT ms), and the failure is drawn once its words --
      // the reader's and sf-empty-state's, which draws it -- are here.
      if (waitingWords) return;
      const coming = wordsComing(element, [element.localName, 'sf-empty-state']);
      if (!coming) {
        adapter.empty?.(ctx, failure());
        return;
      }
      waitingWords = true;
      let timer = null;
      const go = () => {
        if (!waitingWords) return;
        waitingWords = false;
        globalThis.clearTimeout?.(timer);
        if (stopped || shown || (binding.status !== 'refused' && binding.status !== 'unavailable')) return;
        adapter.empty?.(ctx, failure());
      };
      timer = globalThis.setTimeout?.(go, WORDS_WAIT) ?? null;
      coming.then(go, go);
    }
  };
  const off = binding.onChange((_binding, reason) => {
    if (reason === 'read') draw();
  });
  // A continuation: its failure is the component's to show.
  const continued = (promise, kind) => Promise.resolve(promise).then((result) => {
    if (stopped) return result;
    if (result && !applied(result) && !result.late) adapter.failed?.(ctx, kind, result);
    if (result === null) adapter.failed?.(ctx, kind, null);
    return result;
  }, (error) => {
    if (!stopped) adapter.failed?.(ctx, kind, null);
    throw error;
  });
  // A paged element's own continuation does not run: the pager reads its
  // pages; nothing failed, so nothing is reported.
  ctx.more = () => (ctx.paged() ? Promise.resolve(null) : continued(binding.more(), 'more'));
  ctx.older = () => continued(binding.older(), 'older');
  ctx.read = (query) => continued(binding.read(query), 'read');
  ctx.readAt = (query) => continued(binding.readAt(query), 'read');
  // «Повторить» of the failure state: the same query once more.
  ctx.retry = () => {
    const pager = element.__sfDataPager;
    if (!pager) return continued(binding.retry(), 'read');
    if (!shown) pager.loading = true;
    return ctx.readAt(binding.query);
  };
  // Draws what is shown again (a pager came or went: the continuation the
  // adapter draws changes); only a ready binding has anything to draw.
  ctx.redraw = () => {
    if (!stopped && binding.status === 'ready') draw();
  };
  // A whole small list (a menu, a tree level): the first page at the
  // source's largest size, then Show more until has_more is false.
  ctx.readAll = async (query = {}) => {
    await binding.describe();
    const size = binding.describeEntry?.max_page_size ?? 50;
    const first = {...query, page: {...(query.page ?? {}), size}};
    let result = await ctx.read(first);
    for (let step = 0; step < 50 && applied(result) && binding.page?.has_more && !stopped; step += 1) {
      result = await ctx.more();
    }
    return result;
  };
  const stop = () => {
    stopped = true;
    off();
    adapter.stop?.(ctx);
    if (element.__sfDataFollow === controller) element.__sfDataFollow = null;
  };
  const controller = {view, more: ctx.more, older: ctx.older, read: ctx.read, readAt: ctx.readAt, readAll: ctx.readAll, retry: ctx.retry, redraw: ctx.redraw, stop, ctx};
  element.__sfDataFollow?.stop?.();
  element.__sfDataFollow = controller;
  // Elements following this one by data-sf-for take the new binding.
  for (const follower of [...(element.__sfDataFollowers ?? [])]) {
    try { follower(controller); } catch { /* a follower's failure is its own */ }
  }
  if (signal && typeof signal.addEventListener === 'function') {
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, {once: true});
  }
  // The component's own requests: acted on once the event has reached the
  // page's listeners and none cancelled it.
  for (const [verb, handler] of Object.entries(adapter.events ?? {})) {
    const name = typeof element.sfEventName === 'function' ? element.sfEventName(verb) : `${element.localName}-${verb}`;
    element.addEventListener?.(name, (event) => {
      globalThis.queueMicrotask(() => {
        if (stopped || event.defaultPrevented) return;
        handler(ctx, event.detail ?? {}, event);
      });
    }, signal ? {signal} : undefined);
  }
  adapter.start?.(ctx);
  // The first read of a paged element is the pager's page.
  const firstRead = () => {
    if (stopped) return null;
    if (!ctx.paged()) return adapter.first ? adapter.first(ctx) : ctx.read();
    return Promise.resolve(leadOf(element.__sfDataPager, binding)).then((lead) => {
      if (stopped) return null;
      if (lead) return lead.at ? ctx.readAt(lead.query) : ctx.read(lead.query);
      return adapter.first ? adapter.first(ctx) : ctx.read();
    });
  };
  // A failed connect reads nothing: its failure is drawn at once.
  if (binding.failedConnect) {
    draw();
    return controller;
  }
  const waiting = binding.status === 'ready' ? null : pagerComing(element);
  if (binding.status === 'ready') draw();
  else if (waiting) waiting.then(firstRead).catch(() => {});
  else Promise.resolve(firstRead()).catch(() => {});
  return controller;
}

// How long a failure waits for the words of the page's language (a pack on
// its way, wordsComing): a pack that hangs does not keep the reader loading.
const WORDS_WAIT = 2000;

// A pager on the page that names this element (data-sf-for) and does not
// follow it yet -- its element not defined or not connected: the first read
// waits for it (at most PAGER_WAIT ms), so the list reads the pager's page
// once instead of its own first page and then the pager's. Null when none.
const PAGER_WAIT = 1500;
function pagerComing(element) {
  const id = element?.id || element?.getAttribute?.('id');
  const root = element?.getRootNode?.() ?? element?.ownerDocument ?? null;
  if (!id || element.__sfDataPager || typeof root?.querySelectorAll !== 'function') return null;
  const pager = [...root.querySelectorAll('[data-sf-for]')].find((one) => one.getAttribute('data-sf-for') === id
    && one !== element && !one.hasAttribute('data-sf-source') && !one.__sfDataFor);
  if (!pager) return null;
  const defined = globalThis.customElements?.whenDefined?.(pager.localName);
  if (!defined) return null;
  const later = (ms) => new Promise((done) => setTimeout(done, ms));
  return Promise.race([defined.then(() => later(0)), later(PAGER_WAIT)]);
}

// The first query of an element a pager follows: the pager adapter's lead(),
// null when it has none.
function leadOf(pager, binding) {
  const lead = pager?.__sfDataFor?.adapter?.lead;
  return typeof lead === 'function' ? lead(pager, binding) : null;
}

/**
 * Follows the binding of the element named by data-sf-for (an id in the same
 * document or shadow root) with `adapter`, as soon as that element follows
 * one, and again whenever it takes another. Null when the element names no
 * target, or carries its own data-sf-source.
 */
export function followFor(element, adapter = {}) {
  const id = element?.getAttribute?.('data-sf-for');
  if (!id || element.hasAttribute?.('data-sf-source')) return null;
  if (element.__sfDataFor) return element.__sfDataFor;
  const signal = element.sfScope ?? null;
  const take = (target) => {
    const ctx = target?.ctx;
    if (!ctx?.binding || (signal && signal.aborted)) return;
    followData(element, ctx.binding, {signal, items: ctx.kit}, adapter);
  };
  const entry = {target: null, stop: null, adapter};
  const attach = () => {
    const root = element.getRootNode?.() ?? element.ownerDocument ?? null;
    const target = root?.getElementById?.(id) ?? element.ownerDocument?.getElementById?.(id) ?? null;
    if (!target || target === element) return false;
    entry.target = target;
    const followers = target.__sfDataFollowers ?? (target.__sfDataFollowers = new Set());
    followers.add(take);
    // The target is paged while the pager follows it: its own continuation
    // stops, and what it shows is drawn again without it.
    target.__sfDataPager = element;
    entry.stop = () => {
      followers.delete(take);
      if (target.__sfDataPager === element) {
        target.__sfDataPager = null;
        target.__sfDataFollow?.redraw?.();
      }
    };
    target.__sfDataFollow?.redraw?.();
    if (target.__sfDataFollow) take(target.__sfDataFollow);
    // The target's first answer is on its way: the follower waits for it in
    // its loading state, as the target does.
    else if (target.hasAttribute?.('data-sf-source')) waitingFor(element);
    return true;
  };
  element.__sfDataFor = entry;
  const end = () => {
    entry.stop?.();
    element.__sfDataFollow?.stop?.();
    if (element.__sfDataFor === entry) element.__sfDataFor = null;
  };
  if (signal && typeof signal.addEventListener === 'function') signal.addEventListener('abort', end, {once: true});
  if (!attach()) {
    // The target may stand later in the page: tried again once it is parsed.
    const doc = element.ownerDocument;
    if (doc?.readyState === 'loading') doc.addEventListener('DOMContentLoaded', () => { if (element.__sfDataFor === entry) attach(); }, {once: true});
    else globalThis.queueMicrotask?.(() => { if (element.__sfDataFor === entry && !entry.target) attach(); });
  }
  return entry;
}

/** Items nested by parent: a record whose parent is not in the list is a root. */
export function nestByParent(items, of = (item) => ({...item})) {
  const byId = new Map(items.map((item) => [item.id, {item, out: of(item), children: []}]));
  const roots = [];
  for (const node of byId.values()) {
    const parent = node.item.parent;
    const holder = parent != null && parent !== node.item.id ? byId.get(parent) : null;
    if (holder) holder.children.push(node);
    else roots.push(node);
  }
  const build = (node, seen) => {
    if (seen.has(node.item.id)) return node.out;
    seen.add(node.item.id);
    if (node.children.length) node.out.children = node.children.map((child) => build(child, seen));
    return node.out;
  };
  const seen = new Set();
  return roots.map((node) => build(node, seen));
}
