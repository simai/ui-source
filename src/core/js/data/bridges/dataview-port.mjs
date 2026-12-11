// The dataview bridge of the shared data client (SPEC §15, row
// "dataview-port"; migration plan steps C and D1): an UNCHANGED consumer of
// the released port simai.dataview-port 1.17.0 (sf-view and its table, list
// and tree) takes a host port object of that contract, and the port's read
// intents are served by an SF.Data binding that speaks sf.data to a server.
// The consumer never learns which server answers.
//
//   const client = SF.Data.client('/data');                    // after SF.Data.load()
//   const port = SF.Data.bridges.dataview({client, source: 'orders', host: view});
//   await port.ready;                                           // describe: island or one round trip
//   view.connectPort(port);                                     // or setHostPort(port)
//
// Grown from the stage 5 adapter (ui-control
// control/standards/backend-data/adapter/sf-data-adapter.js, which mapped port
// 1.14.0 and drove released sf-view 80/80): its mapping of the read intents is
// kept here; what the adapter did itself -- format and sequence on every read,
// the island taken once by request key, late answers, keep-last-confirmed,
// known_schema -- is the binding's now (binding.mjs, island.mjs), so the
// bridge holds no second copy of a consumer rule.
//
// Written and checked against the RELEASED contract
// (src/core/contracts/ports/simai.dataview-port/1.17.0/, byte-equal to the ui
// distribution at pair GB29). 1.14.0 -> 1.17.0 as the read slice meets it:
//   1.15.0 columns[].list: a view stream column's `list` place is passed on
//          when it is one of the five (status, title, supporting, fact,
//          hidden); any other word leaves the column without a place, as the
//          contract says a host must (`columns-list-place-is-one-of-five`).
//   1.16.0 saved view levels and personal-preferences: not announced (saved
//          views and preferences are the write slice); a host that does not
//          announce personal-preferences leaves them to the browser.
//   1.17.0 confirm.reason and record.open picture: write slice; not announced.
//
// READ SLICE ONLY (plan D1, first block). Intent -> format operation:
//   query.change -> read (search, filter incl. date presets, sort, numbered
//                   pages over offset paging, or over cursor paging by
//                   walking the cursors from the last page known); the view's
//                   sequence is answered back; an answer to a request a newer
//                   query.change has superseded is never shown.
//   query.count  -> count, when describe lists the extension `count`.
// Announced capabilities: `count-on-request` (with the `count` extension)
// and nothing else.
//
// NOT IN THIS BLOCK (the write slice, its own block and release):
// record.set, record.mutate, record.open, bulk.apply_selected,
// bulk.apply_under_filter, settings.save_personal, settings.save_shared,
// view.open, view.save, view.save_shared, view.delete, view.create_record,
// preferences.save, record.reorder, node.targets, node.move, list.open, and
// tree.expand with the tree capability. The bridge announces none of their
// capabilities, gives every record an empty `actions` list and no
// row_actions, and answers each of these intents as the contract answers an
// intent whose capability the host does not provide: `unavailable` with
// reason `capability-not-provided` (kit `capability-absent-is-explained`,
// `count-without-the-capability-is-not-offered`). Nothing is sent for them.
//
// Deviation from the adapter, kept on purpose: the adapter gave money, time
// and html columns the property_type words `money`, `time`, `html`; the
// released column schema lists none of them (property_type is an enum and
// columns are additionalProperties: false). A money column is `number`, as
// a decimal is: the View asks formatFieldValue only from a typed cell, and
// the numeric cell takes the host's text first, so «2 500,50 ₽» is drawn
// (desk return R1, D1 round 1; an untyped money cell was blank). A time or
// html column has no enum word whose cell asks the host and carries none:
// the View prints the stored text («09:30»).
//
// Retirement (SPEC §15): this bridge is retired when every consumer of
// simai.dataview-port reads sf.data directly (connectData) and the server
// answers it natively (plan step E).

export const PORT_ID = 'simai.dataview-port';
export const PORT_VERSION = '1.17.0';

/** The intents this block serves; every other intent is answered unavailable. */
export const READ_INTENTS = Object.freeze(['query.change', 'query.count']);

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const canonical = (value) => {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
};

// Port filter operator <-> format operator (SPEC §6.2).
const OPS_TO_FORMAT = {eq: 'eq', ne: 'ne', gt: 'gt', gte: 'gte', lt: 'lt', lte: 'lte', in: 'in', nin: 'nin', between: 'between', contains: 'contains', startsWith: 'starts'};
const OPS_TO_PORT = Object.fromEntries(Object.entries(OPS_TO_FORMAT).map(([port, format]) => [format, port]));

// Format value type -> the port's property_type (released enum). A type the
// port has no word for gets none: time, html, list, object, localized.
const PROPERTY_TYPE = {string: 'string', text: 'text', url: 'string', integer: 'integer', number: 'number', decimal: 'number', money: 'number', boolean: 'boolean', date: 'date', datetime: 'datetime', enum: 'choice', ref: 'record', file: 'file'};

// The five list places of columns[].list (since 1.15.0).
const LIST_PLACES = new Set(['status', 'title', 'supporting', 'fact', 'hidden']);

// Enum tone (SPEC §5.2, V2) -> Framework badge scheme; unknown or absent is neutral.
const TONE_SCHEME = {neutral: 'neutral', info: 'info', success: 'success', warning: 'warning', danger: 'error'};
const schemeOf = (item) => TONE_SCHEME[item?.tone] ?? 'neutral';

// The View's relative date operators -> standard preset ids (SPEC §6.2, V3),
// offered only where the source lists the preset for the field.
const VIEW_PRESET = {today: 'today', week: 'this-week', month: 'this-month'};
const PRESET_VIEW = Object.fromEntries(Object.entries(VIEW_PRESET).map(([view, id]) => [id, view]));

const unavailable = (reason, extra = {}) => ({answer: 'unavailable', reason, ...extra});

export function createDataViewPort({
  client = null, binding: given = null, source = given?.source ?? null, host = null,
  locale, paging = 'auto', numberLocale = null,
} = {}) {
  const dataClient = client ?? given?.client ?? null;
  if (!dataClient || typeof dataClient.bind !== 'function') throw new TypeError('createDataViewPort: an SF.Data client or binding is required');
  if (!source) throw new TypeError('createDataViewPort: source is required');
  const binding = given ?? dataClient.bind({source, host, ...(locale !== undefined ? {locale} : {}), paging});
  const wordsLocale = numberLocale ?? locale ?? dataClient.locale ?? 'ru';
  const stats = dataClient.stats;
  const state = {
    current: 0,              // the newest query.change started (its own counter)
    cursors: new Map(),      // query shape -> [, , cursor of page 2, cursor of page 3, …]
  };

  const entry = () => binding.describeEntry ?? null;
  const fields = () => binding.schema?.fields ?? entry()?.schema?.fields ?? {};
  const extensions = () => entry()?.extensions ?? [];

  // The paging mode the port's numbered pages are read in: offset when the
  // source lists it (it answers a total and a page number), else cursor. A
  // first page carries no cursor, so a source answers it in its first listed
  // mode (§6.4): `paging: 'cursor'` is taken only from a source whose first
  // mode is cursor; an offset read of such a source names page 1 itself.
  function mode() {
    const listed = entry()?.paging ?? [];
    if (paging === 'cursor' && listed[0] === 'cursor') return 'cursor';
    return listed.includes('offset') ? 'offset' : 'cursor';
  }

  function capabilities() {
    return extensions().includes('count') ? ['count-on-request'] : [];
  }

  // describe first; a source that cannot be described answers that failure.
  async function described() {
    if (entry()) return null;
    const result = await dataClient.describe(source, {host});
    if (!result?.entry) return {answer: result?.answer === 'unavailable' ? 'unavailable' : 'refused', reason: result?.reason ?? 'transport-failed'};
    await binding.describe();
    port.capabilities = capabilities();
    return null;
  }

  // ── port query -> format query ──

  // A chosen filter in either of the view's forms: {operator, value | values
  // | from, to}, or the kit's list of values ({status: ['active']}).
  function chosenOf(raw) {
    if (Array.isArray(raw)) return {values: raw};
    if (raw && typeof raw === 'object') return raw;
    if (raw === undefined || raw === null || raw === '') return null;
    return {value: raw};
  }
  const hasValue = (chosen) => Boolean(chosen) && (chosen.operator in VIEW_PRESET
    || (Array.isArray(chosen.values) ? chosen.values.length > 0 : chosen.value !== undefined)
    || 'from' in chosen || 'to' in chosen);

  function formatFilter(filters = {}) {
    const conditions = [];
    const rejected = [];
    const offered = entry()?.filter ?? {};
    for (const [key, raw] of Object.entries(filters ?? {})) {
      const chosen = chosenOf(raw);
      if (!hasValue(chosen) || chosen.operator === 'any') continue;
      // A relative date operator is a preset: the server takes the range in
      // its own time zone (V3).
      if (VIEW_PRESET[chosen.operator]) {
        const id = presetFor(key, chosen.operator);
        if (id) conditions.push({field: key, op: 'preset', value: id});
        else rejected.push(key);
        continue;
      }
      const values = Array.isArray(chosen.values) ? chosen.values : chosen.value !== undefined ? [chosen.value] : [];
      const op = OPS_TO_FORMAT[chosen.operator ?? (values.length > 1 ? 'in' : 'eq')];
      const field = fields()[key];
      // Only what describe lists is sent (consumer 6); the rest is named as
      // rejected, never dropped silently (§6.5, kit query-rejects-unknown-filter).
      if (!op || !field || !(offered[key] ?? []).includes(op)) { rejected.push(key); continue; }
      let value;
      if (op === 'in' || op === 'nin') value = values.map((item) => typedValue(field, item));
      else if (op === 'between') {
        const [from, to] = 'from' in chosen ? [chosen.from, chosen.to] : values;
        value = [typedValue(field, from, 'start'), typedValue(field, to, 'end')];
      } else value = typedValue(field, values[0]);
      conditions.push({field: key, op, value});
    }
    return {conditions, rejected};
  }

  function presetFor(key, viewOperator) {
    const id = VIEW_PRESET[viewOperator];
    const type = fields()[key]?.type;
    if (!id || (type !== 'date' && type !== 'datetime')) return null;
    if (!(entry()?.filter?.[key] ?? []).includes('preset')) return null;
    return (entry()?.presets?.[key] ?? []).some((preset) => preset.id === id) ? id : null;
  }

  function typedValue(field, value, edge = null) {
    switch (field.type) {
      case 'integer': return Number.parseInt(value, 10);
      case 'number': return Number(value);
      case 'decimal': return String(value);
      case 'boolean': return value === true || value === 'true' || value === 1 || value === '1';
      case 'date': return String(value).slice(0, 10);
      case 'datetime': {
        const text = String(value);
        if (/^\d{4}-\d{2}-\d{2}$/u.test(text)) {
          // A day chosen in a date picker is a day in the browser's zone.
          const [y, m, d] = text.split('-').map(Number);
          const at = edge === 'end' ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d, 0, 0, 0);
          return at.toISOString().replace(/\.\d{3}Z$/u, 'Z');
        }
        return text;
      }
      default: return value;
    }
  }

  const pageSize = (query) => Math.max(1, Math.min(Number(query.per_page) || 20, entry()?.max_page_size ?? 100));
  const shapeOf = (query) => canonical({search: query.search ?? '', filters: query.filters ?? {}, sort: query.sort ?? [], per_page: pageSize(query)});

  /** The format query of a port query: page 1 has no number and no cursor. */
  function formatQuery(query, {page = Number(query.page) || 1, after = null} = {}) {
    const {conditions, rejected} = formatFilter(query.filters);
    const q = {};
    if (query.search && entry()?.search) q.search = String(query.search);
    if (conditions.length) q.filter = conditions;
    const sortable = entry()?.sort ?? [];
    const sort = (query.sort ?? []).filter((item) => item?.key && sortable.includes(item.key))
      .map((item) => ({field: item.key, dir: item.direction === 'desc' ? 'desc' : 'asc'}));
    if (sort.length) q.sort = sort;
    const size = pageSize(query);
    if (mode() === 'offset') q.page = page > 1 ? {size, number: page} : {size};
    else q.page = after ? {size, after} : {size};
    return {query: q, rejected};
  }

  // ── format answer -> port data ──

  function columns() {
    const all = fields();
    const view = binding.view;
    const viewColumns = Array.isArray(view?.columns) ? view.columns : Object.keys(all).map((field) => ({field}));
    const sortable = new Set(entry()?.sort ?? []);
    return viewColumns.filter((column) => column && all[column.field]).map((column) => {
      const field = all[column.field];
      const out = {key: column.field, label: field.label ?? column.field, sortable: sortable.has(column.field)};
      if (PROPERTY_TYPE[field.type]) out.property_type = PROPERTY_TYPE[field.type];
      if (field.type === 'enum' && Array.isArray(field.enum)) {
        out.options = field.enum.map((item) => ({value: item.value, label: item.label ?? String(item.value), scheme: schemeOf(item)}));
      }
      if (column.role === 'title' || view?.title_field === column.field) out.role = 'title';
      if (LIST_PLACES.has(column.list)) out.list = column.list;
      return out;
    });
  }

  // A record as the port draws it. Its actions are empty in the read slice:
  // the row actions arrive with the write slice that can carry them out.
  function portRecord(record) {
    const out = {...record, revision: record.revision ?? '', actions: []};
    delete out.rights;
    return out;
  }

  function portEcho(query, answer, rejected, reason, reached) {
    const echo = answer.echo ?? {};
    const normalized = Object.fromEntries(Object.entries(query.filters ?? {}).map(([key, raw]) => [key, chosenOf(raw)]));
    const appliedFields = new Set((echo.filter ?? []).map((condition) => condition.field));
    const chosen = copy(query.filters ?? {});
    const applied = Object.fromEntries(Object.entries(chosen).filter(([key]) => appliedFields.has(key)));
    const dropped = Object.keys(chosen).filter((key) => !appliedFields.has(key) && !rejected.includes(key)
      && hasValue(normalized[key]) && normalized[key].operator !== 'any');
    // The view's sort is what the server applied of the person's choice:
    // keys the server added carry `default: true` and are not shown (§5.4, V5).
    const sortable = new Set(entry()?.sort ?? []);
    const sort = (echo.sort ?? []).filter((item) => item.default !== true && sortable.has(item.field))
      .map((item) => ({key: item.field, direction: item.dir === 'desc' ? 'desc' : 'asc'}));
    const out = {
      filters_chosen: chosen, filters: applied, filters_rejected: [...rejected, ...dropped],
      search: echo.search ?? '', sort,
      page: mode() === 'offset' ? (echo.page?.number ?? 1) : (reached ?? (Number(query.page) || 1)),
      per_page: echo.page?.size ?? answer.page?.size ?? pageSize(query),
    };
    // A view switch: what carried over is what the server applied, and a
    // member asked for and not found in the echo was dropped (§5.4, C1).
    if (reason === 'view-switch') {
      const carried = {};
      const lost = [];
      if (Object.keys(applied).length) carried.filters = copy(applied);
      if (out.filters_rejected.length) lost.push('filters');
      if (query.search) { if (out.search) carried.search = out.search; else lost.push('search'); }
      if ((query.sort ?? []).length) { if (sort.length) carried.sort = sort; else lost.push('sort'); }
      out.switch = {query: carried, dropped: lost};
    }
    return out;
  }

  function portFailure(answer, extra = {}) {
    const out = {answer: answer.answer, reason: answer.reason ?? 'transport-failed', ...extra};
    const words = answer.message || (answer.problems ?? []).map((problem) => problem.detail || problem.title).filter(Boolean).join(' ');
    if (words) out.message = words;
    return out;
  }

  // ── reads ──

  // Reads page `query.page` of `query`. Over offset paging that is one read;
  // over cursor paging page n is the cursor page n-1 answered, and a page not
  // reached yet is walked to from the last one known. `turn` is this
  // query.change's place: a newer one stops the walk before it sends again.
  async function readPage(query, turn) {
    const wanted = Number(query.page) || 1;
    if (mode() !== 'cursor' || wanted <= 1) {
      const {query: q, rejected} = formatQuery(query);
      // Page 1 without a number is read in the source's first mode: when
      // that is cursor, an offset read names page 1 (and is sent as given).
      const named = mode() === 'offset' && !q.page.number && (entry()?.paging ?? [])[0] !== 'offset';
      if (named) q.page.number = 1;
      return {...(named ? await binding.readAt(q) : await binding.read(q)), rejected};
    }
    const shape = shapeOf(query);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const known = state.cursors.get(shape) ?? [];
      let page = wanted;
      while (page > 1 && !known[page]) page -= 1;
      let result = null;
      for (let walk = page; walk <= wanted; walk += 1) {
        if (turn !== state.current) return {late: true};
        const {query: q, rejected} = formatQuery(query, {page: walk, after: known[walk] ?? null});
        result = {...(walk === 1 ? await binding.read(q) : await binding.readAt(q)), rejected, reached: walk};
        if (result.late || result.answer?.answer !== 'applied') break;
        if (result.answer.page?.next) known[walk + 1] = result.answer.page.next;
        if (walk < wanted && !result.answer.page?.next) break;
      }
      state.cursors.set(shape, known);
      // A cursor the server no longer takes: forget this query's cursors and
      // walk again from the first page, once.
      if (result?.answer?.reason === 'cursor-invalid' && attempt === 0) { state.cursors.delete(shape); continue; }
      return result;
    }
    return null;
  }

  async function queryChange({sequence, query = {}, reason} = {}) {
    const turn = (state.current += 1);
    const failedDescribe = await described();
    if (failedDescribe) return {...failedDescribe, sequence};
    const result = await readPage(query, turn);
    // An answer to a request a newer one superseded is never shown (§5.9):
    // the binding dropped it, and the view drops it by its sequence.
    if (!result || result.late || turn !== state.current) {
      if (result && !result.late) stats.late += 1;
      return unavailable('superseded', {sequence});
    }
    const {answer, rejected} = result;
    // Not applied: the binding keeps the last confirmed records (stale, §3.4,
    // consumer 5); the view keeps its rows and shows the failure and retry.
    if (answer.answer !== 'applied') return portFailure(answer, {sequence});
    if (mode() === 'cursor' && answer.page?.next) {
      const known = state.cursors.get(shapeOf(query)) ?? [];
      known[(Number(query.page) || 1) + 1] = answer.page.next;
      state.cursors.set(shapeOf(query), known);
    }
    const data = {
      records: binding.records.map(portRecord),
      columns: columns(),
      echo: portEcho(query, answer, rejected, reason, result.reached),
    };
    // A missing total is unknown, never zero (consumer 3): has_next instead.
    if (Number.isSafeInteger(answer.page?.total)) {
      data.total = answer.page.total;
      if (answer.page.total_exact === false) data.total_exact = false;
    } else {
      data.has_next = answer.page?.has_more === true;
    }
    const out = {answer: 'applied', sequence, data};
    const warnings = (answer.problems ?? []).filter((problem) => problem.severity === 'warning');
    if (warnings.length) out.message = warnings.map((problem) => problem.title || problem.code).join(' ');
    return out;
  }

  async function queryCount({query = {}, sequence} = {}) {
    const failedDescribe = await described();
    const echoSequence = sequence !== undefined ? {sequence} : {};
    if (failedDescribe) return {...failedDescribe, ...echoSequence};
    const {query: q} = formatQuery({...query, page: 1});
    delete q.page;
    const answer = await binding.count(q);
    if (answer.late) return unavailable('superseded', echoSequence);
    if (answer.answer !== 'applied') return portFailure(answer, echoSequence);
    // A count answer carries only total and total_exact (§5.3).
    if (!Number.isSafeInteger(answer.page?.total)) return unavailable('transport-failed', echoSequence);
    return {answer: 'applied', ...echoSequence, data: {total: answer.page.total}};
  }

  // ── what the view calls ──
  const port = {
    port: PORT_ID,
    version: PORT_VERSION,
    capabilities: [],
    binding,
    async raise(intent, payload = {}, {signal} = {}) {
      await port.ready;
      if (signal?.aborted) return unavailable('aborted');
      stats.bridge[PORT_ID] = (stats.bridge[PORT_ID] ?? 0) + 1;
      switch (intent) {
        case 'query.change': return queryChange(payload);
        case 'query.count': return capabilities().includes('count-on-request') ? queryCount(payload) : unavailable('capability-not-provided');
        // The write slice and the tree are not in this block: as for any
        // capability the host does not provide (see the header).
        default: return unavailable('capability-not-provided');
      }
    },
    // Typed values are drawn by the consumer (SPEC §7): money, decimal and
    // dates here, in the page's language; undefined leaves the cell to the view.
    formatFieldValue(column, value) {
      const field = fields()[column?.key];
      if (!field) return undefined;
      // null is «known to be empty» (§7): a dash, not a blank that reads as «not loaded».
      if (value === null) return '—';
      if (field.type === 'decimal' && typeof value === 'string') return decimalText(value);
      if (field.type === 'money' && value && typeof value.amount === 'string') return moneyText(value);
      if (field.type === 'datetime' && typeof value === 'string') {
        return new Intl.DateTimeFormat(wordsLocale, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value));
      }
      if (field.type === 'date' && typeof value === 'string') {
        const [y, m, d] = value.split('-').map(Number);
        return new Intl.DateTimeFormat(wordsLocale, {dateStyle: 'medium'}).format(new Date(y, m - 1, d));
      }
      return undefined;
    },
    // Filter fields for the view's filter bar, from describe: only what the
    // source lists is offered (SPEC §3.3).
    filterFields() {
      const offered = entry()?.filter ?? {};
      return Object.entries(offered).filter(([key]) => fields()[key] && !fields()[key].deprecated).map(([key, ops]) => {
        const field = fields()[key];
        const operators = ops.map((op) => OPS_TO_PORT[op]).filter(Boolean);
        if (ops.includes('preset')) for (const preset of entry()?.presets?.[key] ?? []) {
          if (PRESET_VIEW[preset.id] && !operators.includes(PRESET_VIEW[preset.id])) operators.push(PRESET_VIEW[preset.id]);
        }
        const filter = {enabled: true, operators, defaultOperator: operators[0]};
        if (field.type === 'enum') Object.assign(filter, {control: 'multi-select', defaultOperator: operators.includes('in') ? 'in' : operators[0], options: (field.enum ?? []).map((item) => ({value: item.value, label: item.label ?? String(item.value), scheme: schemeOf(item)}))});
        else if (field.type === 'boolean') Object.assign(filter, {control: 'single-select', options: [{value: 'true', label: 'Да'}, {value: 'false', label: 'Нет'}]});
        else if (field.type === 'date' || field.type === 'datetime') Object.assign(filter, {control: operators.includes('between') ? 'date-range' : 'date', defaultOperator: operators.includes('between') ? 'between' : operators[0]});
        else if (['integer', 'number', 'decimal'].includes(field.type)) filter.control = 'number';
        else filter.control = 'text';
        return {key, label: field.label ?? key, filter};
      });
    },
    /** The binding's state when the last read failed: {reason, retry_after, at} while the last data is kept. */
    get stale() { return binding.status === 'stale' ? binding.stale : null; },
    get mode() { return mode(); },
  };

  function decimalText(value) {
    const [whole, fraction] = value.split('.');
    const grouped = new Intl.NumberFormat(wordsLocale).format(BigInt(whole.replace('-', '')));
    const sign = whole.startsWith('-') ? '−' : '';
    const separator = new Intl.NumberFormat(wordsLocale).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? ',';
    return fraction ? `${sign}${grouped}${separator}${fraction}` : `${sign}${grouped}`;
  }

  // Money from its digits (never through a float), the currency's sign where
  // the language puts it.
  function moneyText({amount, currency}) {
    const number = decimalText(amount);
    if (!currency) return number;
    let parts;
    try {
      parts = new Intl.NumberFormat(wordsLocale, {style: 'currency', currency}).formatToParts(1);
    } catch {
      return `${number} ${currency}`;
    }
    const sign = parts.find((part) => part.type === 'currency')?.value ?? currency;
    const before = parts.findIndex((part) => part.type === 'currency') < parts.findIndex((part) => part.type === 'integer');
    return before ? `${sign}${number}` : `${number} ${sign}`;
  }

  port.ready = described().catch(() => null).then(() => {
    port.capabilities = capabilities();
    return port;
  });
  return port;
}
