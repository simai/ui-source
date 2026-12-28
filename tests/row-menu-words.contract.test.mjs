import assert from 'node:assert/strict';
import test from 'node:test';
import {actionEntry} from '../src/core/js/overflow-row.js';

// The words of a menu row that stands for a button of a row («Ещё» of
// sf-header-page and .sf-button-group, the panel of sf-header-site). A glyph
// is drawn as the text of its icon ("tune") and is no word of the button.

// As much of an element as the rule reads. Children: strings and nodes.
const node = (name, attributes = {}, ...children) => {
  const classes = (attributes.class ?? '').split(' ').filter(Boolean);
  const one = {
    nodeType: 1, localName: name, disabled: false,
    childNodes: children.map((child) => (typeof child === 'string' ? {nodeType: 3, textContent: child} : child)),
    getAttribute: (key) => attributes[key] ?? null,
    hasAttribute: (key) => key in attributes,
    get textContent() { return one.childNodes.map((child) => child.textContent).join(''); },
    matches: (selector) => selector.split(',').some((part) => {
      const text = part.trim();
      if (text === 'button') return name === 'button';
      if (text === 'a[href]') return name === 'a' && 'href' in attributes;
      if (text === '[aria-hidden="true"]') return attributes['aria-hidden'] === 'true';
      return text.startsWith('.') ? classes.includes(text.slice(1)) : name === text;
    }),
    querySelector: (selector) => {
      for (const child of one.childNodes) {
        if (child.nodeType !== 1) continue;
        if (child.matches(selector.replaceAll(':scope >', ''))) return child;
        const deeper = child.querySelector(selector);
        if (deeper) return deeper;
      }
      return null;
    },
  };
  return one;
};
const glyph = (word, attributes = {'aria-hidden': 'true'}) => node('i', {class: 'sf-icon', ...attributes}, word);

test('the word of a glyph is not in the words of the row', () => {
  const label = node('span', {class: 'sf-button-text-container'}, 'Settings');
  for (const [what, button] of [
    ['hidden glyph', node('button', {class: 'sf-button'}, glyph('tune'), label)],
    ['a glyph the page did not hide', node('button', {class: 'sf-button'}, glyph('tune', {}), label)],
    ['a glyph at the end', node('a', {class: 'sf-button', href: '#'}, label, glyph('expand_more'))],
    ['inside a host', node('sf-button', {}, node('button', {}, glyph('tune'), label))],
  ]) assert.equal(actionEntry(button, 1).text, 'Settings', what);
  // The glyph is still the row's icon.
  assert.equal(actionEntry(node('button', {}, glyph('tune'), label), 1).icon, 'tune');
});

test('a count hidden from a reader is no word either; words kept out of sight are', () => {
  assert.equal(actionEntry(node('button', {}, 'Inbox', node('span', {'aria-hidden': 'true'}, '12')), 1).text, 'Inbox');
  assert.equal(actionEntry(node('button', {}, glyph('mail'), node('span', {class: 'sr-only'}, 'Inbox')), 1).text, 'Inbox');
});

test('a name the page gave goes first, as before', () => {
  assert.equal(actionEntry(node('sf-button', {text: 'Save'}, node('button', {}, glyph('save'), 'x')), 1).text, 'Save');
  assert.equal(actionEntry(node('button', {'aria-label': 'Save the page'}, 'Save'), 1).text, 'Save the page');
  assert.equal(actionEntry(node('sf-button-icon', {}, node('button', {'aria-label': 'Close'}, glyph('close'))), 1).text, 'Close');
});

test('a button with nothing but a glyph keeps its row: a filtered row would lose the action', () => {
  assert.equal(actionEntry(node('button', {}, glyph('tune')), 1).text, 'tune');
});
