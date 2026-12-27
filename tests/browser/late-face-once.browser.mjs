#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output [--no-assert]
// (LF_ENGINES=chromium,firefox,webkit picks the engines; LF_LOADS the loads.)
//
// The components that waited for the page's faces once: what each shows follows
// its room and the final face of its words, not the face that was there first
// (support/late-face.mjs says what is asked). The unit half is
// tests/late-face-once.contract.test.mjs; of the group of class buttons
// tests/button-group-late-face.contract.test.mjs.
import {lateFace} from './support/late-face.mjs';

const element = (tag, attributes, more = '') => `(box) => {
  const host = document.createElement('${tag}');
  for (const [name, value] of Object.entries(${JSON.stringify(attributes)})) host.setAttribute(name, value);
  ${more}
  box.append(host);
}`;
const buttons = (more) => `(box) => {
  const root = document.createElement('div'); root.className = 'sf-button-group'; root.setAttribute('role', 'group'); root.setAttribute('aria-label', 'View');
  ${more ? "root.setAttribute('overflow', 'more');" : ''}
  for (const text of ['Table', 'List', 'Map', 'Calendar']) { const one = document.createElement('sf-button'); one.setAttribute('appearance', 'outline'); one.setAttribute('text', text); root.append(one); }
  box.append(root);
}`;
const LABELS = ['Address', 'Database', 'Mail', 'Finish'];
const LONG = LABELS.map((label) => `${label} of the server`);
const rooms = (from, to, step) => Array.from({length: Math.floor((to - from) / step) + 1}, (_, at) => from + at * step);

await lateFace({
  name: 'late-face-once',
  out: process.argv[2],
  asserting: !process.argv.includes('--no-assert'),
  forms: {
    // sf-segmented 1.8.10: the track, or the dropdown in its place.
    'sf-segmented': {
      widths: [390, 1440], rooms: rooms(220, 380, 8), grow: 24,
      draw: element('sf-segmented', {'full-width': '', value: 'Mail', items: JSON.stringify(LABELS.map((label) => ({label, value: label})))}),
      reads: `(box) => (box.querySelector('.sf-button-group-narrow sf-dropdown') ? 'dropdown' : box.querySelector('.sf-button-group') ? 'track' : '')`,
      // Unfolded it stands on a line of its own and makes the page taller.
      bars: {rooms: rooms(220, 380, 4), tall: ['.sf-button-group:not(.sf-button-group--folded)']},
    },
    // sf-steps 1.5.2: a row, or a column where it does not fit.
    'sf-steps': {
      widths: [1440], rooms: rooms(500, 1040, 18), grow: 54,
      draw: element('sf-steps', {current: '1', items: JSON.stringify(LONG.map((label) => ({label})))}),
      reads: `(box) => /sf-steps--layout-(\\w+)/u.exec(box.querySelector('.sf-steps')?.className)?.[1] ?? ''`,
      // Near 20rem the column is taller than the count line.
      bars: {rooms: rooms(296, 356, 4), tall: ['.sf-steps--layout-column']},
    },
    // sf-wizard 1.5.8: the row of its steps, or the count line.
    'sf-wizard': {
      widths: [1440], rooms: rooms(500, 1040, 18), grow: 54,
      draw: element('sf-wizard', {}, `for (const label of ${JSON.stringify(LONG)}) { const step = document.createElement('sf-wizard-step'); step.setAttribute('name', label); step.setAttribute('label', label); host.append(step); }`),
      reads: `(box) => (box.querySelector('.sf-wizard .sf-steps') ? box.querySelector('.sf-wizard').getAttribute('data-sf-progress-fit') ?? 'row' : '')`,
    },
    // sf-tag-group 1.2.6: the tags in the row and «+N».
    'sf-tag-group': {
      widths: [390, 1440], rooms: rooms(120, 360, 12), grow: 36, density: true,
      draw: element('sf-tag-group', {'aria-label': 'Cities'}, `for (const text of ['Kazan', 'Samara', 'Perm', 'Ufa', 'Omsk', 'Tver']) { const tag = document.createElement('sf-tag'); tag.setAttribute('text', text); host.append(tag); }`),
      reads: `(box) => [...box.querySelectorAll('sf-tag-group:not([data-sf-tag-group-copy]) > sf-tag:not([data-sf-tag-over]), sf-tag-group:not([data-sf-tag-group-copy]) > [data-sf-tag-group-more] sf-tag[slot="trigger"]')].map((tag) => tag.getAttribute('text')).join(' ')`,
    },
    // sf-tag 1.14.2: the same tags in a row of the page's own, no group.
    'a row of sf-tag': {
      widths: [390, 1440], rooms: rooms(120, 360, 12), grow: 36, density: true,
      draw: `(box) => {
  const row = document.createElement('div'); row.style.cssText = 'display:flex;flex-wrap:nowrap;gap:4px';
  for (const text of ['Kazan', 'Samara', 'Perm', 'Ufa', 'Omsk', 'Tver']) { const tag = document.createElement('sf-tag'); tag.setAttribute('text', text); row.append(tag); }
  box.append(row);
}`,
      reads: `(box) => (box.querySelector('sf-tag .sf-tag-container') ? [...box.firstElementChild.children].filter((one) => !one.hasAttribute('data-sf-tag-over')).map((one) => one.getAttribute('text') ?? one.textContent.trim()).join(' ') : '')`,
    },
    // component.button-group 1.7.3: the row, or the column where it does not
    // fit; with overflow="more" the buttons in the row and «⋯».
    'a group that stacks': {
      widths: [390, 1440], rooms: rooms(240, 460, 10), grow: 30, density: true,
      draw: buttons(false),
      reads: `(box) => { const root = box.firstElementChild; return root?.hasAttribute('data-orientation') && [...root.children].every((one) => one.querySelector('.sf-button')) ? (root.hasAttribute('data-sf-stacked') ? 'column' : 'row') : ''; }`,
    },
    'a group with overflow="more"': {
      widths: [390, 1440], rooms: rooms(180, 460, 14), grow: 42, density: true,
      draw: buttons(true),
      reads: `(box) => { const root = box.firstElementChild; return root?.hasAttribute('data-sf-row-laid') && [...root.children].every((one) => one.querySelector('.sf-button')) ? [...root.children].filter((one) => !one.classList.contains('sf-button-group-out')).map((one) => one.getAttribute('text') ?? '⋯').join(' ') : ''; }`,
    },
    // sf-file-preview 1.6.2: where the name is cut.
    'sf-file-preview': {
      widths: [390, 1440], rooms: rooms(180, 360, 9), grow: 27,
      draw: element('sf-file-preview', {'file-name': 'contract-with-the-supplier-2026-signed-by-both-sides.pdf', 'file-size': '248000'}),
      reads: `(box) => { const name = box.querySelector('.sf-file-preview-name'); return name?.querySelector(name.hasAttribute('data-fitted') ? '.sf-file-preview-fit' : '.sf-file-preview-full')?.textContent.trim() ?? ''; }`,
    },
  },
});
