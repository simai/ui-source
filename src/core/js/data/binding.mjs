// A binding: one component × one source of the shared data client (sf.data
// 1.0.0). It holds what the component shows -- records, schema, page, echo,
// actions, view, settings -- and applies the consumer rules to every answer:
//
//   sequence     per binding and request kind (`read`, `count`, `aggregate`,
//                …), increasing; a read answer whose sequence is older than
//                the last one sent of its kind is late and never shown (§5.9);
//                an answer that does not echo the sequence asked is not this
//                request's and counts as a transport failure.
//   streams      records replace for a new query and append (deduplicated by
//                id) for Show more of the same query; when the echo differs
//                from the previous one in more than `page`, the answer
//                replaces (§5, §5.9); schema is kept by revision and asked
//                with `known_schema`; page, echo and actions replace.
//   continuation cursor (`page.after = next`, `page.before = prev` for older
//                items, prepended) and offset (`page.number + 1`);
//                `cursor-invalid` restarts from the first page of the current
//                query and keeps what is shown until it arrives;
//                `has_more: false` stops offering more.
//   writes first a read that left before the last applied write or notice
//                of this binding does not replace the records that write or
//                notice named: they are kept and read again (§5.9).
//   stale        `unavailable` and transport failures keep the last confirmed
//                data, with `status: 'stale'` and `stale: {reason,
//                retry_after, at}`; `retry()` asks again (§3.4, consumer 5).
//   writes       carry the revision held (§8.1) and an idempotency key that is
//                reused for the same body until it is applied (a confirmed
//                repeat and a retry after a lost answer carry the same key,
//                §8.3); `patch` only when the source declares `patch: true`,
//                otherwise the patch is applied locally and the touched
//                fields go as `set` (§8.1, §8.5); the applied answer merges
//                into the records it names (D1).
//   conflict     keeps the person's edits: the current record goes to
//                `conflicts` (with `current_revision`), what is shown is not
//                replaced, nothing is retried (§3.4, §8.2); `takeCurrent(id)`
//                accepts the current record.
//   confirm      `confirm-required` answers carry `repeat`: `confirm(result)`
//                sends the same request with `confirm_digest` (and, under a
//                filter, `target.expect_count`) and the same key; a
//                `reason-required` answer is repeated by `withReason(result,
//                text)` (§8.2).
//   editing      fields the person is editing are never replaced by a read
//                answer or a notice: the record is marked changed elsewhere
//                (§5.9).
//   offers       what the component may offer comes from describe only:
//                filters, sorts, search, paging modes, extensions, presets,
//                actions by scope; unknown values of open lists are not
//                offered, deprecated fields are not offered for new views and
//                settings naming fields the schema no longer has are ignored
//                (§3.3, §5.2 V11, §11).
//   changes      `follow()` subscribes to the source's change notices (§9.1)
//                and re-reads what they name, coalesced.

import {jcs} from './keys.mjs';
import {applyPatch, fallback, offerable, patchedFields, problemShown} from './lists.mjs';
import {tagMatches} from './tags.mjs';

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const sameQueryBesidesPage = (a, b) => {
  if (!a || !b) return false;
  const strip = (echo) => {
    const out = {...echo};
    delete out.page;
    return out;
  };
  return jcs(strip(a)) === jcs(strip(b));
};
const local = (answer, reason, extra = {}) => ({format: 'sf.data/1.0', answer, reason, local: true, ...extra});

export function createBinding(client, {
  source, select = null, locale = client.locale ?? null, query = {}, host = null,
  paging = 'auto', coalesce = client.coalesce ?? 250,
} = {}) {
  if (!source || typeof source !== 'string') throw new TypeError('a binding needs a source');
  const listeners = new Set();
  const state = {
    status: 'idle',          // idle | loading | ready | stale | refused | unavailable
    records: [],
    schema: null,
    page: null,
    older: null,             // the page answered for the last `before` request
    echo: null,
    actions: [],
    view: null,
    settings: null,
    problems: [],
    cache: null,
    locale: null,
    stale: null,
    reason: null,
    message: null,
    describe: null,
    query: copy(query) ?? {},
    sequences: {},
    lastSent: {},
    epoch: 0,                 // applied writes and notices of this binding
    touched: new Map(),       // record id -> epoch it was last written or noticed at
    conflicts: new Map(),     // record id -> {current, current_revision}
    editing: new Map(),       // record id -> Set of fields being edited
    elsewhere: new Set(),     // ids of edited records changed by someone else
    keys: new Map(),          // write signature -> idempotency key
    feed: null,
    closed: false,
    refreshTimer: null,
    lastAnswer: null,
    confirmed: false,        // an applied read has been shown
  };
  const stats = client.stats;

  const emit = (reason) => {
    for (const listener of [...listeners]) {
      try { listener(binding, reason); } catch (error) { client.root?.console?.error?.('[SIMAI Framework] SF.Data binding listener', error); }
    }
  };

  // ------------------------------------------------------------ describe

  async function loadDescribe() {
    if (state.describe) return state.describe;
    const {entry} = await client.describe(source, {host});
    if (entry) {
      state.describe = entry;
      if (!state.schema && entry.schema?.fields) state.schema = entry.schema;
    }
    return state.describe;
  }

  const extensions = () => state.describe?.extensions ?? [];
  const has = (extension) => extensions().includes(extension);

  function mode() {
    const listed = (state.describe?.paging ?? []).filter((item) => offerable('paging', item));
    if (paging !== 'auto' && listed.includes(paging)) return paging;
    if (listed.includes('cursor')) return 'cursor';
    if (listed.includes('offset')) return 'offset';
    return paging === 'offset' ? 'offset' : 'cursor';
  }

  // ------------------------------------------------------------ sequences

  const nextSequence = (kind) => {
    state.sequences[kind] = (state.sequences[kind] ?? 0) + 1;
    state.lastSent[kind] = state.sequences[kind];
    return state.sequences[kind];
  };
  const isLate = (kind, sequence) => sequence < (state.lastSent[kind] ?? 0);

  // ------------------------------------------------------------ records

  const indexOf = (id) => state.records.findIndex((record) => String(record.id) === String(id));
  const heldRecord = (id) => state.records[indexOf(id)] ?? null;

  // A record from an answer, with the fields the person is editing kept.
  function guarded(incoming, held) {
    const fields = state.editing.get(String(incoming.id));
    if (!fields || !held) return incoming;
    if (incoming.revision != null && held.revision != null && incoming.revision !== held.revision) state.elsewhere.add(String(incoming.id));
    const out = {...incoming};
    for (const field of fields) if (field in held) out[field] = held[field];
    out.revision = held.revision;
    return out;
  }

  function touch(ids) {
    state.epoch += 1;
    for (const id of ids) state.touched.set(String(id), state.epoch);
  }

  // Merges records of a write answer or a values notice (D1): listed fields replace, absent ones stay.
  function merge(records) {
    for (const record of records ?? []) {
      if (!record || record.id == null) continue;
      const index = indexOf(record.id);
      if (record.deleted === true || record.gone === true) {
        if (index >= 0) state.records.splice(index, 1);
        continue;
      }
      if (index >= 0) state.records[index] = guarded({...state.records[index], ...record}, state.records[index]);
    }
  }

  // ------------------------------------------------------------ answers

  function takeStreams(answer) {
    if (answer.schema && typeof answer.schema === 'object') state.schema = answer.schema;
    if (answer.page) state.page = answer.page;
    if (answer.echo) state.echo = answer.echo;
    if (Array.isArray(answer.actions)) state.actions = answer.actions;
    if (answer.view) state.view = answer.view;
    if (answer.settings) state.settings = answer.settings;
    if (answer.locale) state.locale = answer.locale;
    if (answer.cache) state.cache = answer.cache;
    state.problems = (answer.problems ?? []).map(problemShown);
  }

  // A read that is not applied: stale keeps the last data; refused says why.
  function failed(answer) {
    state.reason = answer.reason ?? null;
    state.message = answer.message ?? null;
    state.problems = (answer.problems ?? []).map(problemShown);
    if (answer.answer === 'unavailable') {
      state.stale = {reason: answer.reason ?? 'transport-failed', retry_after: answer.retry_after ?? null, at: state.cache?.at ?? null};
      state.status = state.confirmed ? 'stale' : 'unavailable';
      stats.stale += 1;
    } else {
      state.status = 'refused';
    }
  }

  /**
   * One read of `kind` with continuation `how` ('replace' | 'append' |
   * 'prepend'). Returns {answer, late, from}.
   */
  async function exchange(kind, request, how) {
    // A closed binding sends nothing: its answer would be dropped as late
    // anyway (desk remark, D1 round 1). The local answer says so without a
    // reason the server would give.
    if (state.closed) return {answer: local('unavailable', 'transport-failed', {closed: true}), late: true, from: 'none'};
    const sequence = nextSequence(kind);
    const sentAt = state.epoch;
    const message = {...request, sequence};
    if (state.schema?.revision && !message.known_schema) message.known_schema = state.schema.revision;
    if (state.status === 'idle' || state.status === 'unavailable') state.status = 'loading';
    let result;
    try {
      result = await client.read(message, {host: kind === 'read' && how === 'replace' ? host : null});
    } catch {
      result = {answer: {format: 'sf.data/1.0', answer: 'unavailable', reason: 'transport-failed'}, from: 'server'};
    }
    let {answer} = result;
    if (state.closed) return {answer, late: true, from: result.from};
    if (isLate(kind, sequence)) {
      stats.late += 1;
      return {answer, late: true, from: result.from};
    }
    if (answer.answer !== 'unavailable' && answer.sequence !== sequence) {
      // Not this request's answer: a transport failure, never success (§3.4).
      answer = {format: 'sf.data/1.0', answer: 'unavailable', reason: 'transport-failed'};
    }
    state.lastAnswer = answer;
    if (kind !== 'read') return {answer, late: false, from: result.from};
    if (result.describe && !state.describe) {
      state.describe = result.describe.sources?.[source] ?? result.describe;
    }
    if (answer.answer !== 'applied') {
      if (answer.reason === 'cursor-invalid' && how !== 'replace') {
        // Restart from the first page of the current query; what is shown
        // stays until it arrives.
        const restart = {...state.query, page: {...(state.query.page ?? {})}};
        delete restart.page.after;
        delete restart.page.before;
        delete restart.page.number;
        return exchange('read', buildRead(restart), 'replace');
      }
      failed(answer);
      emit('read');
      return {answer, late: false, from: result.from};
    }
    const previousEcho = state.echo;
    const incoming = Array.isArray(answer.records) ? answer.records : [];
    // Records written or noticed after this read left are kept as held (§5.9).
    const kept = new Set([...state.touched].filter(([, epoch]) => epoch > sentAt).map(([id]) => id));
    const settle = (record) => {
      const held = heldRecord(record.id);
      if (held && kept.has(String(record.id))) return held;
      return guarded(record, held);
    };
    const replace = how === 'replace' || (answer.echo && previousEcho && !sameQueryBesidesPage(answer.echo, previousEcho));
    const page = answer.page ?? null;
    if (replace) {
      state.records = incoming.map(settle);
      state.older = null;
    } else if (how === 'prepend') {
      const known = new Set(state.records.map((record) => String(record.id)));
      state.records = [...incoming.filter((record) => !known.has(String(record.id))).map(settle), ...state.records];
    } else {
      const known = new Map(state.records.map((record, index) => [String(record.id), index]));
      for (const record of incoming) {
        const at = known.get(String(record.id));
        if (at === undefined) state.records.push(settle(record));
        else state.records[at] = settle(record);
      }
    }
    if (how === 'prepend') {
      // The answer to a `before` request: has_more means "more before" (C4).
      state.older = page;
      const keepPage = state.page;
      takeStreams(answer);
      state.page = keepPage;
    } else {
      takeStreams(answer);
    }
    state.status = 'ready';
    state.confirmed = true;
    state.stale = null;
    state.reason = null;
    state.message = answer.message ?? null;
    emit('read');
    if (kept.size && incoming.some((record) => kept.has(String(record.id)))) {
      stats.reread += 1;
      scheduleRefresh(0);
    }
    return {answer, late: false, from: result.from};
  }

  function buildRead(query) {
    const request = {op: 'read', source};
    if (locale) request.locale = locale;
    if (Array.isArray(select) && select.length) request.select = [...select];
    if (query && typeof query === 'object' && Object.keys(query).length) request.query = copy(query);
    return request;
  }

  // ------------------------------------------------------------ reads

  /** Reads `query` (or the current one) from its first page; the answer replaces what is shown. */
  async function read(query = undefined) {
    await loadDescribe();
    if (query !== undefined) state.query = copy(query) ?? {};
    const first = copy(state.query);
    if (first.page) {
      delete first.page.after;
      delete first.page.before;
      if (first.page.number === 1) delete first.page.number;
    }
    if (first.page && !Object.keys(first.page).length) delete first.page;
    state.query = first;
    return exchange('read', buildRead(first), 'replace');
  }

  /**
   * Reads `query` exactly as given, its `page.after` / `page.before` kept: a
   * page reached by a cursor the caller holds (the dataview bridge's numbered
   * pages over a cursor source, bridges/dataview-port.mjs). The answer
   * replaces what is shown; `more()` continues from it.
   */
  async function readAt(query) {
    await loadDescribe();
    state.query = copy(query) ?? {};
    return exchange('read', buildRead(state.query), 'replace');
  }

  /** Show more: the next page of the same query, appended. */
  async function more() {
    if (!state.page?.has_more) return null;
    const next = copy(state.query);
    next.page = {...(next.page ?? {}), size: state.page.size ?? next.page?.size};
    if (mode() === 'cursor' && state.page.next) {
      next.page.after = state.page.next;
      delete next.page.number;
    } else {
      next.page.number = (state.page.number ?? 1) + 1;
      delete next.page.after;
    }
    return exchange('read', buildRead(next), 'append');
  }

  /** Older items of a feed: the page before the first shown, prepended. */
  async function older() {
    const cursor = state.older ? state.older.prev : state.page?.prev;
    if (!cursor || (state.older && !state.older.has_more)) return null;
    const before = copy(state.query);
    before.page = {...(before.page ?? {}), size: state.page?.size ?? before.page?.size, before: cursor};
    delete before.page.after;
    delete before.page.number;
    return exchange('read', buildRead(before), 'prepend');
  }

  /** Reads the current query again (after a failure, an invalidation or a notice). */
  const retry = () => read();

  function scheduleRefresh(wait = coalesce) {
    if (state.closed || state.refreshTimer) return;
    state.refreshTimer = setTimeout(() => {
      state.refreshTimer = null;
      if (!state.closed) read();
    }, Math.max(0, wait));
  }

  async function count(query = state.query) {
    await loadDescribe();
    if (!has('count')) return local('unavailable', 'capability-not-provided');
    const request = {op: 'count', source};
    const q = copy(query) ?? {};
    delete q.page;
    if (Object.keys(q).length) request.query = q;
    if (locale) request.locale = locale;
    const {answer, late} = await exchange('count', request, 'none');
    return late ? {...answer, late: true} : answer;
  }

  async function aggregate(params = {}) {
    await loadDescribe();
    if (!has('aggregate')) return local('unavailable', 'capability-not-provided');
    const request = {op: 'aggregate', source, ...copy(params)};
    if (locale && !request.locale) request.locale = locale;
    const {answer, late} = await exchange('aggregate', request, 'none');
    return late ? {...answer, late: true} : answer;
  }

  // ------------------------------------------------------------ writes

  function keyFor(signature) {
    if (!state.keys.has(signature)) state.keys.set(signature, client.newKey());
    return state.keys.get(signature);
  }

  // The answer of a write or an action, applied to what is shown.
  function settleWrite(request, signature, answer) {
    const result = {...answer, request};
    if (answer.answer === 'applied') {
      state.keys.delete(signature);
      const ids = (answer.records ?? []).map((record) => record.id).filter((id) => id != null);
      touch(ids);
      merge(answer.records);
      for (const id of ids) {
        state.conflicts.delete(String(id));
        state.elsewhere.delete(String(id));
      }
      client.invalidate(answer.cache?.invalidates);
      emit('write');
    } else if (answer.answer === 'conflict') {
      for (const record of answer.records ?? []) {
        if (record?.id == null) continue;
        state.conflicts.set(String(record.id), {current: record, current_revision: record.revision ?? answer.current_revision ?? null});
      }
      if (!(answer.records ?? []).length && answer.current_revision) {
        const first = request.changes?.[0]?.id ?? request.target?.ids?.[0];
        if (first != null) state.conflicts.set(String(first), {current: null, current_revision: answer.current_revision});
      }
      result.current = answer.records ?? [];
      emit('conflict');
    } else if (answer.answer === 'refused' && (answer.reason === 'confirm-required' || answer.reason === 'reason-required')) {
      result.repeat = {request, signature};
    }
    result.problems = (answer.problems ?? []).map(problemShown);
    return result;
  }

  // The revisions the person saw, for each change with an id.
  function withRevision(change) {
    if (change.id == null || change.revision != null) return change;
    const held = heldRecord(change.id);
    return held?.revision != null ? {...change, revision: String(held.revision)} : change;
  }

  // A patch for a source without `patch: true`: applied to the held record
  // locally, the touched fields sent as `set` (§8.1, §8.5).
  function asSet(change) {
    if (!Array.isArray(change.patch) || state.describe?.patch === true) return change;
    const held = heldRecord(change.id);
    if (!held) throw new Error('patch-failed');
    const after = applyPatch(held, change.patch);
    const set = {};
    for (const field of patchedFields(change.patch)) set[field] = after[field] === undefined ? null : after[field];
    const out = {...change, set};
    delete out.patch;
    return out;
  }

  /** A write of several changes, all or nothing (§8.1). */
  async function write(changes, extra = {}) {
    await loadDescribe();
    let prepared;
    try {
      prepared = changes.map(withRevision).map(asSet);
    } catch {
      return local('refused', 'request-invalid', {problems: [{code: 'patch-failed', severity: 'error'}]});
    }
    const request = {op: 'write', source, changes: prepared, ...extra};
    if (locale && !request.locale) request.locale = locale;
    const signature = jcs({op: 'write', source, changes: prepared, extra});
    request.key = extra.key ?? keyFor(signature);
    return settleWrite(request, signature, await client.send(request));
  }

  const save = (id, set, extra = {}) => write([{id: String(id), set}], extra);
  const patch = (id, operations, extra = {}) => write([{id: String(id), patch: operations}], extra);
  const create = (set, extra = {}) => write([{set}], extra);
  const remove = (id, extra = {}) => write([{id: String(id), delete: true}], extra);

  /** The listed action `actionId` on `target` ({ids} or {query}); revisions the person saw go with selected ids (V1). */
  async function action(actionId, target = {}, {values, ...extra} = {}) {
    await loadDescribe();
    const listed = state.actions.find((item) => item.id === actionId);
    if (!listed || !has('actions')) return local('unavailable', 'capability-not-provided');
    const scope = target.query ? 'filter' : (target.ids?.length > 1 ? 'selection' : 'record');
    const scopes = (listed.scope ?? []).filter((item) => offerable('action_scope', item));
    if (!scopes.includes(scope) && !(scope === 'record' && scopes.includes('selection'))) return local('unavailable', 'capability-not-provided');
    const out = copy(target);
    if (Array.isArray(out.ids)) {
      out.ids = out.ids.map(String);
      const revisions = {...(out.revisions ?? {})};
      for (const id of out.ids) if (revisions[id] == null && heldRecord(id)?.revision != null) revisions[id] = String(heldRecord(id).revision);
      if (Object.keys(revisions).length) out.revisions = revisions;
    }
    const request = {op: 'action', source, action: actionId, target: out, ...extra};
    if (values !== undefined) request.values = values;
    if (locale && !request.locale) request.locale = locale;
    const signature = jcs({op: 'action', source, action: actionId, target: out, values: values ?? null});
    request.key = extra.key ?? keyFor(signature);
    return settleWrite(request, signature, await client.send(request));
  }

  /** Repeats a `confirm-required` answer with its digest, the same key (§8.2, §8.3). */
  async function confirm(result) {
    if (!result?.repeat || !result.confirmation?.digest) return local('refused', 'request-invalid');
    const request = {...copy(result.repeat.request), confirm_digest: result.confirmation.digest};
    if (request.target?.query && result.confirmation.count != null) request.target.expect_count = result.confirmation.count;
    return settleWrite(request, result.repeat.signature, await client.send(request));
  }

  /** Repeats a `reason-required` answer with the person's reason (§8.2). */
  async function withReason(result, text) {
    if (!result?.repeat) return local('refused', 'request-invalid');
    const request = {...copy(result.repeat.request), reason_text: String(text)};
    return settleWrite(request, result.repeat.signature, await client.send(request));
  }

  /** Accepts the current record of a conflict: it replaces what is shown; the next save carries its revision. */
  function takeCurrent(id) {
    const conflict = state.conflicts.get(String(id));
    if (!conflict) return false;
    state.conflicts.delete(String(id));
    state.elsewhere.delete(String(id));
    if (conflict.current) {
      const index = indexOf(id);
      if (index >= 0) state.records[index] = {...state.records[index], ...conflict.current};
    }
    emit('conflict');
    return true;
  }

  // ------------------------------------------------------------ editing

  function edit(id, fields) {
    state.editing.set(String(id), new Set(fields));
  }
  function release(id) {
    state.editing.delete(String(id));
    state.elsewhere.delete(String(id));
  }

  // ------------------------------------------------------------ settings

  // A settings answer names the layers it carries (a write answers its own
  // layer, or the current one on a conflict): those replace, the others stay.
  const takeSettings = (settings) => {
    if (settings && typeof settings === 'object') state.settings = {...(state.settings ?? {}), ...copy(settings)};
  };

  /** settings-read (SPEC §5.6): the package, shared and personal layers, each with its revision. */
  async function readSettings() {
    await loadDescribe();
    if (!has('settings')) return local('unavailable', 'capability-not-provided');
    const request = {op: 'settings-read', source};
    if (locale) request.locale = locale;
    const answer = await client.send(request);
    if (answer.answer === 'applied') takeSettings(answer.settings);
    emit('settings');
    return answer;
  }

  async function writeSettings(layer, settings, {revision} = {}) {
    await loadDescribe();
    if (!has('settings')) return local('unavailable', 'capability-not-provided');
    const current = state.settings?.[layer]?.revision;
    const request = {op: 'settings-write', source, layer, revision: revision ?? current, settings};
    const answer = await client.send(request);
    takeSettings(answer.settings);
    emit('settings');
    return answer;
  }

  // ------------------------------------------------------------ invalidation and changes

  const heldTags = () => state.cache?.tags ?? [];
  const stopInvalidate = client.onInvalidate((tags) => {
    if (state.closed || state.status === 'idle') return;
    if (tags.some((tag) => heldTags().some((held) => tagMatches(held, tag)))) scheduleRefresh();
  });

  function notice(event) {
    if (event.overflow || !Array.isArray(event.records)) {
      scheduleRefresh();
      return;
    }
    const values = state.describe?.changes?.values === true;
    let reread = false;
    const ids = [];
    for (const record of event.records) {
      if (record?.id == null) continue;
      const held = heldRecord(record.id);
      if (record.gone || record.deleted) {
        ids.push(record.id);
        if (held) state.records.splice(indexOf(record.id), 1);
        continue;
      }
      if (held && record.revision != null && String(held.revision) === String(record.revision)) continue;
      ids.push(record.id);
      if (values && held && Object.keys(record).some((key) => key !== 'id' && key !== 'revision')) merge([record]);
      else if (held) reread = true;
    }
    if (ids.length) touch(ids);
    if (reread) scheduleRefresh();
    else if (ids.length) emit('notice');
    if (!reread && (event.tags ?? []).some((tag) => tag.startsWith('list:') || tag.startsWith('src:'))
      && heldTags().some((held) => (event.tags ?? []).some((tag) => tagMatches(held, tag)))) scheduleRefresh();
  }

  /** Follows the source's change notices (§9.1). The position is taken before the next read. */
  async function follow(options = {}) {
    await loadDescribe();
    if (!has('changes')) return local('unavailable', 'capability-not-provided');
    if (state.feed) return {answer: 'applied'};
    state.feed = client.changes({
      source, ...options,
      onNotice: notice,
      onResync: () => scheduleRefresh(0),
      describe: state.describe,
    });
    const started = await state.feed.start();
    // A read made before the position was taken may have missed a change.
    if (state.status !== 'idle') scheduleRefresh(0);
    return started;
  }

  function unfollow() {
    state.feed?.stop();
    state.feed = null;
  }

  function close() {
    state.closed = true;
    if (state.refreshTimer) clearTimeout(state.refreshTimer);
    unfollow();
    stopInvalidate();
    listeners.clear();
  }

  // ------------------------------------------------------------ offers

  /** What the component may offer: only what describe lists, and only values it knows (§3.3, §11). */
  function offers() {
    const entry = state.describe ?? {};
    const fields = state.schema?.fields ?? entry.schema?.fields ?? {};
    const filter = {};
    for (const [field, ops] of Object.entries(entry.filter ?? {})) {
      if (!fields[field] || fields[field].deprecated) continue;
      const known = (ops ?? []).filter((op) => offerable('filter_op', op));
      if (known.length) filter[field] = known;
    }
    const presets = {};
    for (const [field, list] of Object.entries(entry.presets ?? {})) {
      if (filter[field]?.includes('preset')) presets[field] = (list ?? []).filter((preset) => preset && typeof preset.id === 'string');
    }
    const actionsBy = {record: [], selection: [], filter: []};
    for (const item of state.actions) {
      for (const scope of item.scope ?? []) if (offerable('action_scope', scope)) actionsBy[scope].push({...item, confirm_mode: fallback('confirm_mode', item.confirm_mode ?? 'always')});
    }
    return {
      fields: Object.keys(fields).filter((key) => !fields[key].deprecated),
      filter,
      presets,
      sort: (entry.sort ?? []).filter((field) => fields[field] && !fields[field].deprecated),
      search: entry.search === true,
      paging: (entry.paging ?? []).filter((item) => offerable('paging', item)),
      extensions: [...extensions()],
      patch: entry.patch === true,
      actions: actionsBy,
      more: Boolean(state.page?.has_more),
    };
  }

  /** A columns setting with entries naming fields the schema no longer has left out (V11). */
  function columns(list) {
    const fields = state.schema?.fields ?? {};
    return (Array.isArray(list) ? list : []).filter((entry) => entry && typeof entry.field === 'string' && fields[entry.field])
      .map((entry) => ({...entry, ...(entry.pin !== undefined ? {pin: fallback('pin', entry.pin)} : {})}));
  }

  const binding = {
    source,
    client,
    read, readAt, more, older, retry, refresh: retry, count, aggregate,
    write, save, patch, create, remove, action, confirm, withReason, takeCurrent,
    edit, release, readSettings, writeSettings, follow, unfollow, close,
    offers, columns, describe: loadDescribe,
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    get status() { return state.status; },
    get records() { return state.records; },
    get schema() { return state.schema; },
    get page() { return state.page; },
    get olderPage() { return state.older; },
    get echo() { return state.echo; },
    get actions() { return state.actions; },
    get view() { return state.view; },
    get settings() { return state.settings; },
    get problems() { return state.problems; },
    get cache() { return state.cache; },
    get locale() { return state.locale; },
    get stale() { return state.stale; },
    get reason() { return state.reason; },
    get message() { return state.message; },
    get query() { return copy(state.query); },
    get conflicts() { return state.conflicts; },
    get changedElsewhere() { return state.elsewhere; },
    get describeEntry() { return state.describe; },
    get lastAnswer() { return state.lastAnswer; },
    get following() { return Boolean(state.feed); },
  };
  return binding;
}
