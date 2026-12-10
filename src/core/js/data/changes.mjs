// Change notices of the shared data client: the `changes` extension of sf.data
// 1.0.0 (SPEC §9.1).
//
//   const feed = client.changes({source: 'orders', onNotice, onResync});
//   await feed.start();   // the position, taken before the first read
//   …
//   feed.stop();
//
// Transports, in order of preference (`mode: 'auto'`):
//   sse     the browser's EventSource on `GET <endpoint>?op=changes&source=…&since=…`
//           (one `subscribe=` per source for several, a filter in the address
//           form §14.1). Each event's id is the notice's `since`, so the
//           browser resumes with Last-Event-ID by itself.
//   stream  where there is no EventSource (a worker, Node): the same GET read
//           through fetch, Last-Event-ID sent by hand; a stream the server
//           closes is opened again from the last `since`.
//   poll    `POST {op: 'changes', source, since, wait}`: long polling, `wait`
//           at most `describe.changes.max_wait`; the fallback when the stream
//           cannot be opened and the only mode of a function transport.
// What every mode does:
//   - the position is taken first (an answer with `since` and no notice), so a
//     read made after start() misses nothing (§9.1);
//   - `since-expired` (a refused answer, or an event carrying it) gives a fresh
//     `since`: the feed continues from it and calls onResync, and the binding
//     re-reads everything it shows;
//   - an `overflow` notice is passed on: the binding re-reads what it shows;
//   - notices of several sources (`subscribe`) are passed on one by one;
//   - while the page is hidden for longer than `pauseAfter` seconds the
//     stream is closed and opened again with the last `since` when the page is
//     shown (§9.1 "pause the stream while the page is hidden for long");
//   - `unavailable` answers wait `retry_after` (or a growing delay up to 30 s)
//     before asking again.

import {changesUrl, parseEventStream} from './transport.mjs';

const MAX_BACKOFF = 30;

export function createChangeFeed(client, {
  source = null, subscribe = null, filter = null, since = null,
  onNotice = () => {}, onResync = () => {}, onError = () => {},
  mode = 'auto', wait = null, pauseAfter = 60, describe = null, root = client.root ?? globalThis,
} = {}) {
  if (!source && !(Array.isArray(subscribe) && subscribe.length)) throw new TypeError('a change feed needs a source or subscribe');
  const settings = describe?.changes ?? {};
  const state = {
    since, running: false, stream: null, controller: null, timer: null, hiddenAt: null, backoff: 1,
    mode: null, events: 0,
  };
  const endpoint = client.transport?.endpoint ?? client.endpoint ?? null;
  const http = client.transport?.kind === 'http' && endpoint;
  const pickMode = () => {
    if (mode !== 'auto') return mode;
    if (http && typeof root.EventSource === 'function') return 'sse';
    if (http && typeof root.fetch === 'function') return 'stream';
    return 'poll';
  };

  const base = () => {
    const request = {op: 'changes'};
    if (subscribe?.length) request.subscribe = [...subscribe];
    else request.source = source;
    if (filter?.length && !subscribe?.length) request.filter = filter;
    return request;
  };

  // One answer or event: a position, notices, or a refusal.
  function handle(answer) {
    if (!answer || typeof answer !== 'object') return false;
    if (answer.answer === 'refused' && answer.reason === 'since-expired') {
      if (answer.since) state.since = answer.since;
      else state.since = null;
      onResync(answer);
      return true;
    }
    if (answer.answer !== 'applied') {
      onError(answer);
      return false;
    }
    if (answer.since) state.since = answer.since;
    const notices = Array.isArray(answer.notices) ? answer.notices : answer.notice ? [answer] : [];
    for (const notice of notices) {
      state.events += 1;
      try { onNotice(notice); } catch (error) { root.console?.error?.('[SIMAI Framework] SF.Data notice', error); }
    }
    return true;
  }

  const delay = (seconds) => new Promise((resolve) => { state.timer = setTimeout(resolve, Math.max(0, seconds) * 1000); });

  // ------------------------------------------------------------ poll

  async function pollLoop() {
    while (state.running && state.mode === 'poll') {
      const request = {...base(), since: state.since};
      const longest = settings.max_wait ?? null;
      const asked = wait ?? longest;
      if (asked) request.wait = longest ? Math.min(asked, longest) : asked;
      let answer;
      try {
        answer = await client.send(request);
      } catch {
        answer = {answer: 'unavailable', reason: 'transport-failed'};
      }
      if (!state.running || state.mode !== 'poll') return;
      if (answer.answer === 'unavailable' || (answer.answer === 'refused' && answer.reason !== 'since-expired')) {
        if (answer.answer === 'refused') { onError(answer); state.running = false; return; }
        onError(answer);
        await delay(answer.retry_after ?? state.backoff);
        state.backoff = Math.min(state.backoff * 2, MAX_BACKOFF);
        continue;
      }
      state.backoff = 1;
      handle(answer);
      // Without a long poll, ask again after the coalescing window.
      if (!request.wait) await delay(Math.max(settings.min_interval ?? 0.25, 1));
    }
  }

  // ------------------------------------------------------------ stream (fetch)

  async function streamLoop() {
    while (state.running && state.mode === 'stream') {
      const controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
      state.controller = controller;
      const url = changesUrl(endpoint, {source: subscribe?.length ? null : source, subscribe, since: null, filter: subscribe?.length ? null : filter});
      const headers = {Accept: 'text/event-stream'};
      if (state.since) headers['Last-Event-ID'] = state.since;
      const extra = client.transport?.streamHeaders?.() ?? {};
      Object.assign(headers, extra);
      let ok = false;
      try {
        const response = await root.fetch(url, {method: 'GET', credentials: 'same-origin', headers, signal: controller?.signal});
        if (!/^text\/event-stream/iu.test(response.headers?.get?.('content-type') ?? '')) throw new Error('not a stream');
        ok = true;
        let buffer = '';
        if (response.body?.getReader) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          for (;;) {
            const {value, done} = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, {stream: true});
            const {events, rest} = parseEventStream(buffer);
            buffer = rest;
            for (const event of events) take(event);
          }
        } else {
          const {events} = parseEventStream(`${await response.text()}\n\n`);
          for (const event of events) take(event);
        }
      } catch {
        if (!state.running) return;
        onError({answer: 'unavailable', reason: 'transport-failed'});
        if (!ok) {
          // The stream cannot be opened here: fall back to polling.
          state.mode = 'poll';
          pollLoop();
          return;
        }
      }
      if (!state.running) return;
      // The server closed the stream: open it again from the last since.
      await delay(Math.max(settings.min_interval ?? 0.25, 1));
    }
  }

  function take(event) {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    handle(data);
  }

  // ------------------------------------------------------------ sse (EventSource)

  function openSse() {
    const url = changesUrl(endpoint, {source: subscribe?.length ? null : source, subscribe, since: state.since, filter: subscribe?.length ? null : filter});
    const stream = new root.EventSource(url, {withCredentials: false});
    state.stream = stream;
    stream.onmessage = (event) => take(event);
    stream.onerror = () => {
      // EventSource reconnects by itself with Last-Event-ID; a stream the
      // server refused for good (CLOSED) falls back to polling.
      if (stream.readyState === 2 && state.running) {
        state.stream = null;
        state.mode = 'poll';
        pollLoop();
      }
    };
  }

  // ------------------------------------------------------------ lifecycle

  function open() {
    state.mode = pickMode();
    if (state.mode === 'sse') openSse();
    else if (state.mode === 'stream') streamLoop();
    else pollLoop();
  }

  function close() {
    state.stream?.close?.();
    state.stream = null;
    state.controller?.abort?.();
    state.controller = null;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
  }

  const doc = root.document;
  const onVisibility = () => {
    if (!state.running) return;
    if (doc.visibilityState === 'hidden') {
      state.hiddenAt = Date.now();
      state.pauseTimer = setTimeout(() => {
        // Loops end when their mode is gone; the last since is kept.
        if (doc.visibilityState === 'hidden' && state.running) { state.paused = true; close(); state.mode = null; }
      }, pauseAfter * 1000);
    } else {
      clearTimeout(state.pauseTimer);
      if (state.paused) { state.paused = false; open(); }
    }
  };

  /** Takes the position (unless one was given) and opens the stream. Resolves the first answer. */
  async function start() {
    if (state.running) return {answer: 'applied', since: state.since};
    let first = {answer: 'applied', since: state.since};
    if (!state.since) {
      first = await client.send(base());
      if (first.answer !== 'applied') {
        onError(first);
        return first;
      }
      handle(first);
    }
    state.running = true;
    doc?.addEventListener?.('visibilitychange', onVisibility);
    open();
    return first;
  }

  function stop() {
    state.running = false;
    close();
    clearTimeout(state.pauseTimer);
    doc?.removeEventListener?.('visibilitychange', onVisibility);
  }

  return {
    start, stop,
    get since() { return state.since; },
    get mode() { return state.mode; },
    get running() { return state.running; },
    get events() { return state.events; },
  };
}
