// sf-input-rich 1.11.2 (Larena msg-1a0594c4): a host that keeps the value
// writes back, as the value attribute, what the person just typed
// (sf-property-view's html edit, renderHtmlEdit in src/smart/field-renderers:
// value=${value} fed from the field's own input). Up to 1.11.1 the element's
// next redraw loaded that attribute again: the surface was rewritten, the
// history began again and the caret went to the start, so x, y, z read "zyx".
// The element's own afterRender, value setter and _holdsValue run here against
// a small stand-in for the element; the browser probe
// tests/browser/input-rich-host-echo.browser.mjs types into the real one.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {sanitizeRichText} from '../src/smart/input-rich/js/rich-text-html.mjs';

const source = readFileSync(new URL('../src/smart/input-rich/index.js', import.meta.url), 'utf8');

// A method of the class, by its first line, to the closing brace at its indent.
function method(head) {
  const start = source.indexOf(`\n  ${head}`);
  assert.ok(start > 0, `${head} is in the element`);
  const end = source.indexOf('\n  }\n', start);
  return source.slice(start + 1, end + 4);
}

const Element = vm.runInNewContext(`(class {
  ${method('get value() {')}
  ${method('set value(next) {')}
  ${method('afterRender() {')}
  ${method('_holdsValue(html) {')}
})`, {sanitizeRichText: (input, options) => sanitizeRichText(typeof input === 'string' ? input : input.html, {...options, document: null})});

// The stand-in: an attribute map, a surface whose HTML is what the person
// typed, and _load counted. Everything afterRender touches besides is a no-op.
function field(attribute) {
  const el = new Element();
  const attributes = new Map(attribute === null ? [] : [['value', attribute]]);
  Object.assign(el, {
    loads: [],
    _loaded: false,
    _loadedAttribute: null,
    surface: {html: ''},
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, String(value)),
    removeAttribute: (name) => attributes.delete(name),
    querySelector: () => null,
    _observeToolbar() {},
    _toolbarKeys: () => null,
    _bindEditor() {},
    _syncEmpty() {},
    sfSyncFormState() {},
  });
  Object.defineProperty(el, 'editor', {get: () => el.surface});
  el.surface.__sfRichText = el;
  el._load = (html) => {
    el.loads.push(html);
    el.surface.html = sanitizeRichText(String(html ?? ''), {mode: 'editor', document: null});
    el._loaded = true;
    el._loadedAttribute = el.getAttribute('value') ?? '';
  };
  return el;
}

const type = (el, html) => { el.surface.html = html; };

test('the first draw loads the attribute', () => {
  const el = field('<p>a</p>');
  el.afterRender();
  assert.deepEqual(el.loads, ['<p>a</p>']);
  assert.equal(el.value, '<p>a</p>');
});

test('the value the field holds, given back as the attribute, is not loaded again', () => {
  const el = field('');
  el.afterRender();
  for (const typed of ['<p>x</p>', '<p>xy</p>', '<p>xyz</p>']) {
    type(el, typed);
    el.setAttribute('value', el.value);
    el.afterRender();
    assert.equal(el._loadedAttribute, typed, 'the attribute is remembered as loaded');
    el.afterRender();
  }
  assert.deepEqual(el.loads, [''], 'loaded once, on the first draw');
  assert.equal(el.value, '<p>xyz</p>');
});

test('the attribute counts as the value once cleaned: markup the cleaner drops changes nothing', () => {
  const el = field('');
  el.afterRender();
  type(el, '<p>a <strong>b</strong></p>');
  el.setAttribute('value', '<p class="x">a <b>b</b><script>1</script></p>');
  el.afterRender();
  assert.deepEqual(el.loads, ['']);
  assert.equal(el._loadedAttribute, '<p class="x">a <b>b</b><script>1</script></p>');
});

test('a different attribute is loaded, as before', () => {
  const el = field('');
  el.afterRender();
  type(el, '<p>typed</p>');
  el.setAttribute('value', '<p>other</p>');
  el.afterRender();
  assert.deepEqual(el.loads, ['', '<p>other</p>']);
  assert.equal(el.value, '<p>other</p>');
  el.setAttribute('value', '');
  el.afterRender();
  assert.deepEqual(el.loads, ['', '<p>other</p>', ''], 'clearing from outside loads too');
});

test('the setter: the value the field holds is kept, a different one is loaded', () => {
  const el = field('');
  el.afterRender();
  type(el, '<p>xyz</p>');
  el.value = '<p>xyz</p>';
  assert.deepEqual(el.loads, ['']);
  assert.equal(el.getAttribute('value'), '<p>xyz</p>');
  assert.equal(el._loadedAttribute, '<p>xyz</p>');
  el.afterRender();
  assert.deepEqual(el.loads, [''], 'the redraw after it loads nothing either');
  el.value = '<p>new</p>';
  assert.deepEqual(el.loads, ['', '<p>new</p>']);
  assert.equal(el.value, '<p>new</p>');
});

test('the setter before the surface is drawn still loads', () => {
  const el = field(null);
  el.value = '<p>early</p>';
  assert.deepEqual(el.loads, ['<p>early</p>']);
});
