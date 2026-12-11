// sf-search over an sf.data source (migration plan step D4; core/js/data/
// follow.mjs): a host of the panel's own port (simai.search-port, js/host.js)
// whose reads go through a binding, so the panel keeps its one code path --
// it raises intents, this host answers envelopes. SPEC §15, the search-port
// row: results -> records (kind and url as fields), more -> page.has_more,
// scopes -> aggregate by group.
//
//   query.change  the words go as query.search through the binding, which
//                 drops a late answer (§5.9): a late read is answered
//                 `unavailable`/`late` and the panel, which has asked again
//                 since, drops it by its own sequence. Records become results
//                 by the roles of core/js/data/items.mjs (title, link; image,
//                 caption as the path, description as the snippet, icon,
//                 badge); the kind is the field of the role `kind`
//                 (data-sf-fields "kind:type" or view.columns[].role), else a
//                 string or enum field named `kind`; `action` is a command,
//                 anything else a page. page.total is the total;
//                 page.has_more with the page's results address
//                 (data-sf-more) is the «all results» row, the address
//                 carrying q= (§14.1 address form).
//   scopes        only when the source declares the extension `aggregate` and
//                 the page names the scope field (data-sf-scope-field): the
//                 aggregate grouped by that field with a count, for the same
//                 search; a pressed scope filters by `eq` where describe
//                 offers it, else the panel splits what it holds.
//   recent        the queries and the pages opened, kept in the settings
//                 layer `personal` (setting `search_recent`, §5.6) when the
//                 source declares `settings`; otherwise where the built-in
//                 hosts keep them (a view preference of the person, local).
//   stale         an unavailable read keeps the last results (the binding
//                 holds them, `status: 'stale'`) and answers them again.
//
// Not offered from a source, because sf.data 1.0 has no member for them:
// popular queries, a spelling correction and the preview of a row. Commands
// (kind `action`) and their next steps need an action the port runs: the
// source's `actions` extension is not mapped here, so `actions` is not
// announced and the panel does not draw command rows. Pure: Node tests run it.

import {PORT_ID, PORT_VERSION, RECENT_LIMIT, RECENT_PAGES_LIMIT, RESULT_LIMIT} from './js/host.js';

export const RECENT_SETTING = 'search_recent';
const KINDS = new Set(['string', 'enum']);
const text = (value) => (value === undefined || value === null ? '' : String(value));
const own = (object, key) => Boolean(object) && Object.prototype.hasOwnProperty.call(object, key);
const fieldsOf = (schema) => (schema && typeof schema.fields === 'object' && schema.fields) || {};

/** The field that says a record's kind: the role `kind` (override, then view), else a string or enum field named `kind`. */
export function kindFieldOf(schema, view = null, override = null) {
  const fields = fieldsOf(schema);
  const known = (key) => typeof key === 'string' && own(fields, key) && !fields[key]?.deprecated;
  if (override && typeof override === 'object' && known(override.kind)) return override.kind;
  if (typeof override === 'string') {
    const match = override.match(/(?:^|[\s,;])kind:([^\s,;]+)/u);
    if (match && known(match[1])) return match[1];
  }
  for (const column of Array.isArray(view?.columns) ? view.columns : []) {
    if (column?.role === 'kind' && known(column.field)) return column.field;
  }
  return known('kind') && KINDS.has(fields.kind?.type) ? 'kind' : null;
}

/** The id of a scope from a value of the scope field: an enum or string value, a ref's id. */
export function scopeIdOf(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return text(value.id ?? '');
  return text(value);
}

/** One record as the port's result; null when it has no title. */
export function resultOf(record, {roles = {}, schema = null, kit, kindField = null, scopeField = null} = {}) {
  const item = kit.itemOf(record, roles, schema);
  if (!item || !text(item.label)) return null;
  const kind = kindField && own(record, kindField) && scopeIdOf(record[kindField]) === 'action' ? 'action' : 'page';
  const result = {
    id: item.id,
    group: scopeField && own(record, scopeField) ? scopeIdOf(record[scopeField]) : '',
    title: item.label,
    path: text(item.caption) || null,
    snippet: text(item.description) || null,
    icon: text(item.icon) || null,
    shortcut: null,
    kind,
    url: kind === 'action' ? null : (item.href ?? null),
  };
  if (text(item.badge)) result.badge = item.badge;
  if (item.src) result.image = item.src;
  return result;
}

/** Aggregate rows (group by the scope field, measure `count`) as the port's scopes, in the server's order. */
export function scopesOf(rows, scopeField, {schema = null, kit} = {}) {
  const descriptor = fieldsOf(schema)[scopeField] ?? null;
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || row.sys?.other || !own(row, scopeField)) continue;
    const id = scopeIdOf(row[scopeField]);
    if (!id || out.some((scope) => scope.id === id)) continue;
    const scope = {id, label: kit.textOf(row[scopeField], descriptor) || id};
    if (Number.isInteger(row.count)) scope.count = row.count;
    out.push(scope);
  }
  return out;
}

/** The read a query asks: the search, a pressed scope as an `eq` filter where describe offers it, a page size. */
export function searchQueryOf({query, scope = '', scopeField = null, offers = null, size = RESULT_LIMIT, maxSize = null}) {
  const out = {};
  if (text(query).trim()) out.search = text(query).trim();
  if (scope && scopeField && (offers?.filter?.[scopeField] ?? []).includes('eq')) {
    out.filter = [{field: scopeField, op: 'eq', value: scope}];
  }
  const limit = Number.isInteger(maxSize) && maxSize > 0 ? Math.min(size, maxSize) : size;
  out.page = {size: limit};
  return out;
}

/** The page's results address with the query as q= (SPEC §14.1); empty without an address. */
export function moreAddressOf(address, query) {
  const base = text(address).trim();
  if (!base || !text(query).trim()) return '';
  const hash = base.indexOf('#');
  const head = hash >= 0 ? base.slice(0, hash) : base;
  const tail = hash >= 0 ? base.slice(hash) : '';
  return `${head}${head.includes('?') ? '&' : '?'}q=${encodeURIComponent(text(query).trim())}${tail}`;
}

/**
 * The recent queries and pages in the settings layer `personal`: read with
 * settings-read, written by compare-and-set; a conflict reads the layer
 * again and writes once more. Other settings of the layer are kept.
 */
export function settingsRecent(binding, {name = RECENT_SETTING, limit = RECENT_LIMIT, pagesLimit = RECENT_PAGES_LIMIT} = {}) {
  let queries = [];
  let pages = [];
  const both = () => [...queries, ...pages];
  const pageOf = (page) => {
    const id = page?.id;
    if (id === undefined || id === null || !text(page?.title) || !text(page?.url)) return null;
    return {id, title: text(page.title), url: text(page.url), path: text(page.path) || null, icon: text(page.icon) || null};
  };
  const take = () => {
    const saved = binding.settings?.personal?.values?.[name];
    queries = (Array.isArray(saved?.queries) ? saved.queries : []).filter((entry) => typeof entry === 'string' && entry).slice(0, limit);
    pages = (Array.isArray(saved?.pages) ? saved.pages : []).map(pageOf).filter(Boolean).slice(0, pagesLimit);
  };
  const persist = async (nextQueries, nextPages) => {
    queries = nextQueries.slice(0, limit);
    pages = nextPages.slice(0, pagesLimit);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const values = {...(binding.settings?.personal?.values ?? {})};
      if (queries.length || pages.length) values[name] = {queries, pages};
      else delete values[name];
      const answer = await binding.writeSettings('personal', values);
      if (answer?.answer !== 'conflict') break;
      await binding.readSettings();
    }
    return both();
  };
  const store = {
    async load() {
      await binding.readSettings();
      take();
      return both();
    },
    read: () => both(),
    record(query) {
      const entry = text(query).trim();
      if (!entry) return both();
      return persist([entry, ...queries.filter((one) => one.toLowerCase() !== entry.toLowerCase())], pages);
    },
    recordPage(page) {
      const entry = pageOf(page);
      if (!entry) return both();
      return persist(queries, [entry, ...pages.filter((one) => String(one.id) !== String(entry.id))]);
    },
    forget: (query) => persist(queries.filter((one) => one !== query), pages),
    forgetPage: (id) => persist(queries, pages.filter((one) => String(one.id) !== String(id))),
    clear: () => persist([], []),
  };
  return store;
}

const applied = (data, sequence) => (sequence === undefined ? {answer: 'applied', data} : {answer: 'applied', sequence, data});

/**
 * The port host over a binding (ctx of followData). `recent` is the store the
 * element keeps locally; it is replaced by the settings store when the source
 * declares `settings`.
 */
export function dataSearchHost(ctx, {recent = null} = {}) {
  const {binding, kit, element} = ctx;
  const attribute = (name) => text(element.getAttribute?.(name)).trim();
  const scopeField = () => {
    const field = attribute('data-sf-scope-field');
    return field && own(fieldsOf(binding.schema), field) ? field : null;
  };
  const extensions = () => binding.describeEntry?.extensions ?? [];
  const scoped = () => extensions().includes('aggregate') && Boolean(scopeField());
  const seen = new Map();
  let store = recent;
  const host = {
    id: PORT_ID,
    port: PORT_ID,
    version: PORT_VERSION,
    source: binding.source,
    data: true,
    get capabilities() {
      return ['recent', ...(scoped() ? ['scopes'] : [])];
    },
    get recentStore() { return store; },
    useRecent(next) { store = next; },

    async raise(intent, payload = {}, _options = {}) {
      const sequence = payload.sequence;
      if (intent === 'query.change') {
        const query = text(payload.query).trim();
        const echo = {query, scope: text(payload.scope) || null};
        // A step and an operator have no sf.data member: nothing to read.
        if (!query || (payload.step !== null && payload.step !== undefined && payload.step !== '')) {
          return applied({results: [], echo, recent: store?.read() ?? []}, sequence);
        }
        await binding.describe();
        const field = scopeField();
        const read = searchQueryOf({query, scope: echo.scope ?? '', scopeField: field, offers: binding.offers(),
          size: Number.isInteger(payload.limit) ? payload.limit : RESULT_LIMIT, maxSize: binding.describeEntry?.max_page_size ?? null});
        const counted = scoped()
          ? binding.aggregate({query: {search: query, group_by: [field]}, measures: [{fn: 'count', as: 'count'}]})
          : null;
        const result = await ctx.read(read);
        const counts = counted ? await counted : null;
        if (!result || result.late) return {answer: 'unavailable', reason: 'late', late: true, sequence: -1};
        const answer = result.answer ?? {};
        if (answer.answer !== 'applied' && binding.status !== 'stale') {
          return {answer: answer.answer ?? 'unavailable', reason: answer.reason ?? null, message: answer.message ?? undefined, sequence};
        }
        // Applied, or stale: the records the binding holds (the last confirmed ones when stale).
        const roles = ctx.roles();
        const kindField = kindFieldOf(binding.schema, binding.view, element.getAttribute?.('data-sf-fields') ?? null);
        const results = binding.records
          .map((record) => resultOf(record, {roles, schema: binding.schema, kit, kindField, scopeField: field}))
          .filter(Boolean).slice(0, RESULT_LIMIT);
        for (const one of results) seen.set(String(one.id), one);
        const data = {results, echo: {query: binding.status === 'stale' ? text(binding.echo?.search ?? query) : query, scope: echo.scope}, recent: store?.read() ?? []};
        if (binding.status === 'stale') data.stale = true;
        if (counts && counts.answer === 'applied' && !counts.late) data.scopes = scopesOf(counts.records, field, {schema: binding.schema, kit});
        const page = kit.pageOf(binding.page);
        if (page.total !== null && page.total > results.length) data.total = page.total;
        const more = page.hasMore ? moreAddressOf(attribute('data-sf-more'), query) : '';
        if (more) data.more = more;
        return applied(data, sequence);
      }
      if (intent === 'result.open') {
        const page = seen.get(String(payload.id));
        if (page && store) await store.recordPage({...page, url: page.url ?? payload.url});
        return applied({recent: store ? await store.record(payload.query) : []});
      }
      if (intent === 'recent.forget') {
        if (!store) return applied({recent: []});
        if (payload.id !== undefined && payload.id !== null) return applied({recent: await store.forgetPage(payload.id)});
        return applied({recent: await store.forget(text(payload.query))});
      }
      if (intent === 'recent.clear') return applied({recent: store ? await store.clear() : []});
      // Popular, correction and preview have no sf.data member; commands are
      // not mapped (above): never announced, so never asked.
      if (intent === 'result.preview' || intent === 'action.run') return {answer: 'unavailable', reason: 'capability-not-provided', sequence};
      return {answer: 'unavailable', reason: 'intent-unknown'};
    },
  };
  return host;
}

/** The followData adapter: makes the host, reads describe (and the personal settings where declared). */
export const searchData = Object.freeze({
  start(ctx) {
    const local = typeof ctx.element.localRecentStore === 'function' ? ctx.element.localRecentStore() : null;
    ctx.host = dataSearchHost(ctx, {recent: local});
    ctx.element.useDataHost?.(ctx.host);
  },
  // Nothing is read until the person searches: describe only, and the
  // recent list where the source keeps settings.
  async first(ctx) {
    await ctx.binding.describe();
    if ((ctx.binding.describeEntry?.extensions ?? []).includes('settings')) {
      const store = settingsRecent(ctx.binding);
      ctx.host.useRecent(store);
      await store.load();
      ctx.element.useDataHost?.(ctx.host, {recentOnly: true});
    }
  },
  draw() {},
  stop(ctx) {
    ctx.element.useDataHost?.(null, {from: ctx.host});
  },
});
