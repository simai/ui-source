#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--no-assert]
// (LF_ENGINES=chromium,firefox,webkit picks the engines; LF_LOADS the loads.)
//
// sf-pagination 1.11.2: seven places or five by the pagination's own room and
// the final face of its figures, not by the face that was there first
// (support/late-face.mjs says what is asked). The unit half is
// tests/late-face-fit.contract.test.mjs.
import {lateFace} from './support/late-face.mjs';

const numbers = (total, current) => `(box) => {
  const host = document.createElement('sf-pagination');
  for (const [name, value] of Object.entries({appearance: 'numbers', total: '${total}', 'page-size': '20', current: '${current}'})) host.setAttribute(name, value);
  box.append(host);
}`;
const reads = "(box) => [...box.querySelectorAll('.sf-pagination-slot')].map((slot) => slot.textContent.trim()).join(' ')";
const rooms = (from, to, step) => Array.from({length: Math.floor((to - from) / step) + 1}, (_, at) => from + at * step);

// Above the sm step only: below it numbers shows five places in any room.
await lateFace({
  name: 'pagination-late-face',
  out: process.argv[2],
  asserting: !process.argv.includes('--no-assert'),
  forms: {
    'two digits': {widths: [768, 1440], rooms: rooms(240, 420, 6), grow: 24, draw: numbers(240, 6), reads},
    'five digits': {widths: [768, 1440], rooms: rooms(320, 620, 10), grow: 40, draw: numbers(480000, 12345), reads},
  },
});
