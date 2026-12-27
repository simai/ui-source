#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--no-assert]
// (LF_ENGINES=chromium,firefox,webkit picks the engines; LF_LOADS the loads.)
//
// sf-bulk-actions 1.4.2: which actions stand in the row, whether the offer
// «Select all N» is in «⋯» (a phone) and whether the list's own row takes two
// lines follow the bar's room and the final face of its words, not the face
// that was there first (support/late-face.mjs says what is asked). The unit
// half is tests/late-face-fit.contract.test.mjs.
import {lateFace} from './support/late-face.mjs';

const bar = (place) => `(box) => {
  const host = document.createElement('sf-bulk-actions');
  for (const [name, value] of Object.entries({place: '${place}', count: '12', 'page-count': '12', total: '240'})) host.setAttribute(name, value);
  host.actions = [{id: 'publish', text: 'Publish', icon: 'public'}, {id: 'move', text: 'Move to a folder', icon: 'folder'}, {id: 'export', text: 'Export', icon: 'download'}, {id: 'delete', text: 'Delete', icon: 'delete'}];
  box.append(host);
}`;
const reads = `(box) => {
  const root = box.querySelector('.sf-bulk-actions:not([hidden])');
  if (!root || getComputedStyle(root).display !== 'flex') return '';
  const id = (one) => one.getAttribute('data-sf-bulk-action') || one.querySelector('[data-sf-bulk-action]')?.getAttribute('data-sf-bulk-action') || '';
  return ['bar', root.querySelector('.sf-bulk-actions__offer') && 'offer', ...[...root.querySelectorAll('.sf-bulk-actions__action')].map(id),
    root.querySelector('.sf-bulk-actions__more') && 'more', root.classList.contains('sf-bulk-actions--wrap') && 'two lines'].filter(Boolean).join(' ');
}`;
const rooms = (from, to, step) => Array.from({length: Math.floor((to - from) / step) + 1}, (_, at) => from + at * step);

await lateFace({
  name: 'bulk-actions-late-face',
  out: process.argv[2],
  asserting: !process.argv.includes('--no-assert'),
  forms: {
    'a wide page': {widths: [1440], rooms: rooms(640, 860, 10), grow: 40, draw: bar('inline'), reads},
    'a phone': {widths: [390, 1440], rooms: rooms(240, 380, 7), grow: 21, draw: bar('inline'), reads},
    "the list's row, narrow": {widths: [390, 1440], rooms: rooms(240, 380, 7), grow: 21, draw: bar('row'), reads},
    "the list's row": {widths: [1440], rooms: rooms(400, 860, 20), grow: 60, draw: bar('row'), reads},
  },
});
