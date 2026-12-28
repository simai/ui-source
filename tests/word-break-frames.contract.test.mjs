// The frames in which a word wider than its place stands without its hyphen
// (core/js/word-break.js createHyphenWatch). The watch reads at the start of a
// frame, so a label the frame's own callbacks could not read is right in the
// next one: one wrong frame and no more. An answer written while the observer
// delivers would leave none, and tell the page «ResizeObserver loop completed
// with undelivered notifications» (GB41). Desk note N1 on GB41, its model of
// the frame: tasks, the frame's callbacks (one asked inside a callback waits
// for the next frame), layout, the observers, paint. How it looks is for
// tests/browser/word-break-watch.browser.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';

let queue = new Map();
let observers = new Set();
let ids = 0;
globalThis.requestAnimationFrame = (call) => { ids += 1; queue.set(ids, call); return ids; };
globalThis.cancelAnimationFrame = (id) => queue.delete(id);
globalThis.ResizeObserver = class {
  constructor(call) { this.call = call; this.seen = new Map(); observers.add(this); }
  observe(node) { this.seen.set(node, ''); }
  disconnect() { this.seen.clear(); observers.delete(this); }
};
const {createHyphenWatch} = await import(process.env.WORD_BREAK_MODULE || '../src/core/js/word-break.js');
const micro = async () => { for (let turn = 0; turn < 5; turn += 1) await null; };

// acts[n]: what a task or a callback of frame n does. Answers a sign a frame:
// "-" nothing drawn, "." right, "X" wrong; and the loop errors.
async function frames(acts) {
  queue = new Map(); observers = new Set();
  let undelivered = 0;
  const page = {width: 300, shown: true, drawn: false, word: 200, text: 'a'};
  const node = {get textContent() { return page.text; }, isConnected: true, getClientRects: () => (page.shown ? [1] : [])};
  const wide = () => page.shown && page.word > page.width;
  const watch = createHyphenWatch({label: () => (page.drawn ? node : null), breaks: (label) => Boolean(label) && wide(), changed: () => queueMicrotask(() => watch.follow())});
  const box = () => (page.shown ? `${page.width}/${watch.on}` : '0');
  const tools = {page, watch, draw() { page.drawn = true; watch.follow(); }};
  let seen = '';
  for (let at = 0; at < 8; at += 1) {
    if (acts[at]?.task) { acts[at].task(tools); await micro(); }
    const now = [...queue.values()]; queue = new Map();
    if (acts[at]?.frame) { acts[at].frame(tools); await micro(); }
    for (const call of now) { call(); await micro(); }
    for (const one of [...observers]) for (const [label, was] of one.seen) {
      if (box() === was) continue;
      one.seen.set(label, box()); one.call(); await micro();
      if (one.seen.has(label) && box() !== one.seen.get(label)) undelivered += 1;
    }
    seen += !page.drawn || !page.shown ? '-' : watch.on === wide() ? '.' : 'X';
  }
  assert.equal(queue.size, 0, 'nothing is asked for ever');
  return {seen, undelivered};
}
const narrow = ({page}) => { page.width = 100; };

for (const [name, seen, acts] of [
  ['drawn by a task: right in the frame that draws it first', '........', [{task: (one) => { narrow(one); one.draw(); }}]],
  ['drawn inside a frame callback: right in the next frame', 'X.......', [{frame: (one) => { narrow(one); one.draw(); }}]],
  ['drawn in a hidden block: right in the frame after it is shown', '--X.....', [{task: (one) => { narrow(one); one.page.shown = false; one.draw(); }}, null, {task: ({page}) => { page.shown = true; }}]],
  ['narrowed while hidden: right in the frame after it is shown', '.---X...', [{task: (one) => one.draw()}, {task: ({page}) => { page.shown = false; }}, {task: narrow}, null, {task: ({page}) => { page.shown = true; }}]],
  ['shown again as it was: right from the first frame', '.--.....', [{task: (one) => { narrow(one); one.draw(); }}, {task: ({page}) => { page.shown = false; }}, null, {task: ({page}) => { page.shown = true; }}]],
  ['a place that changed: right in the next frame', '...X....', [{task: (one) => one.draw()}, null, null, {task: narrow}]],
]) {
  test(name, async () => assert.deepEqual(await frames(acts), {seen, undelivered: 0}));
}
