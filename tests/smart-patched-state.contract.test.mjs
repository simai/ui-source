// A Smart element that changes a drawn attribute itself, past lit, and later
// draws its template again: lit remembers the value it wrote last, sees no
// change and leaves the element's own write standing. sf-button-icon 1.15.0
// (reported on 1.14.3, group build 33): disabled at first, then on, then
// disabled together with scheme -- the host was disabled, the button inside
// took the press.
//
// The rule: whatever way an element came to its settings, it draws what a new
// element with the same settings draws. The real classes run here over the
// real lit (tests/support/smart-dom.mjs); the browser probe
// tests/browser/smart-patched-state.browser.mjs presses the built ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import {installPage, settled} from './support/smart-dom.mjs';

const document = installPage();
for (const folder of ['button', 'button-icon', 'avatar', 'list-item', 'progress-scale', 'slider', 'slider-range']) {
  await import(`../src/smart/${folder}/index.js`);
}

// What is drawn inside the host, without what differs by instance.
const drawn = (host) => {
  const say = (node) => {
    if (node.nodeType === 3) return node.data.trim();
    if (node.nodeType !== 1) return '';
    const attributes = node.attributes
      // The runtime's marks, and what the scale's class component and the
      // sliders' engines write for themselves on the box they bind.
      .filter(({name, value}) => !/^data-sf-(?:style-|started|slider-)|^data-start$/u.test(name) && !(name === 'data-tone' && !value))
      .filter(({name}) => !(name === 'aria-hidden' && node.classList.contains('sf-progress-scale-container')))
      .map(({name, value}) => ` ${name}="${name === 'class' ? value.split(/\s+/u).sort().join(' ') : value}"`).sort();
    if (node.localName === 'input') attributes.push(` .checked=${node.checked}`);
    return `<${node.localName}${attributes.join('')}>${node.childNodes.map(say).join('')}</${node.localName}>`;
  };
  return host.childNodes.map(say).join('').replace(/(-)\d+(?=[-"])/gu, '$1N');
};
const write = (host, settings) => {
  for (const [name, value] of Object.entries(settings)) {
    if (value === null) host.removeAttribute(name); else host.setAttribute(name, value);
  }
};
async function make(tag, settings) {
  const host = document.createElement(tag);
  write(host, settings);
  document.body.append(host);
  await settled();
  return host;
}

// Start with one value, go to the other alone, come back together with a
// setting that draws the whole template.
async function comesBack(tag, base, name, first, second, along) {
  const modes = [];
  const host = await make(tag, {...base, [name]: first});
  // Swiper needs a layout to start; a slider patches its box only beside a
  // running engine, so one stands in for it here.
  if (tag === 'sf-slider') host._boundSlider = {destroyed: false};
  host.addEventListener('sf-updated', (event) => modes.push(event.detail.updateMode));
  write(host, {[name]: second});
  await settled();
  const between = await make(tag, {...base, [name]: second});
  assert.equal(drawn(host), drawn(between), `${tag} ${name}: ${first} -> ${second}`);
  write(host, {[name]: first, ...along});
  await settled();
  const fresh = await make(tag, {...base, [name]: first, ...along});
  assert.ok(drawn(fresh).length > 20, `${tag} drew`);
  assert.equal(drawn(host), drawn(fresh), `${tag} ${name}: ${second} -> ${first} with ${Object.keys(along)}`);
  assert.ok(modes.length >= 2, `${tag} ${name}: both changes were drawn`);
  // The sliders still patch their box, so that the engine stays.
  if (/^root-/u.test(name)) assert.deepEqual([modes[0], modes.at(-1)], ['dom', 'lit'], `${tag} ${name}`);
  for (const one of [host, between, fresh]) one.remove();
  return modes;
}
const both = (tag, base, name, one, other, along) => {
  test(`${tag}: ${name} ${one} -> ${other} -> ${one} with ${Object.keys(along)}`, () => comesBack(tag, base, name, one, other, along));
  test(`${tag}: ${name} ${other} -> ${one} -> ${other} with ${Object.keys(along)}`, () => comesBack(tag, base, name, other, one, along));
};

const icon = {icon: 'add', 'aria-label': 'Add'};
test('sf-button-icon: disabled put back together with scheme takes no press', async () => {
  const host = await make('sf-button-icon', {...icon, disabled: ''});
  const button = () => host.querySelector('button');
  assert.equal(button().disabled, true);
  host.removeAttribute('disabled');
  await settled();
  assert.equal(button().disabled, false);
  write(host, {disabled: '', scheme: 'on-surface'});
  await settled();
  assert.equal(button().disabled, true, 'the button inside is disabled as its host is');
  host.remove();
});

both('sf-button', {text: 'Add'}, 'disabled', '', null, {scheme: 'on-surface'});
both('sf-button-icon', icon, 'disabled', '', null, {scheme: 'on-surface'});
both('sf-button-icon', {...icon, 'focusable-disabled': ''}, 'disabled', '', null, {scheme: 'on-surface'});
both('sf-button-icon', {...icon, disabled: ''}, 'focusable-disabled', '', null, {scheme: 'on-surface'});
both('sf-button-icon', {...icon, disabled: ''}, 'loading', '', null, {scheme: 'on-surface'});
both('sf-button-icon', {...icon, loading: ''}, 'disabled', '', null, {'native-type': 'submit'});
both('sf-button-icon', icon, 'aria-label', 'Add', 'Take', {scheme: 'on-surface'});
both('sf-button-icon', icon, 'aria-label', 'Add', null, {scheme: 'on-surface'});
both('sf-button-icon', {...icon, 'badge-count': '3'}, 'aria-label', 'Add', 'Take', {scheme: 'on-surface'});
both('sf-button-icon', icon, 'icon', 'add', 'close', {scheme: 'on-surface'});
both('sf-button-icon', icon, 'title', 'Why', 'Else', {scheme: 'on-surface'});
both('sf-button-icon', icon, 'title', 'Why', null, {scheme: 'on-surface'});
both('sf-button-icon', {...icon, title: 'Why'}, 'tooltip', 'off', null, {scheme: 'on-surface'});

both('sf-avatar', {text: 'AB', 'aria-label': 'Anna', 'aria-haspopup': 'menu'}, 'disabled', '', null, {size: '2'});

const row = {kind: 'checkbox', text: 'Row'};
for (const name of ['disabled', 'selected', 'checked']) both('sf-list-item', row, name, '', null, {'root-class': 'own'});
both('sf-list-item', row, 'text', 'Row', 'Line', {'root-class': 'own'});
both('sf-list-item', {text: 'Row'}, 'text', 'Row', 'Line', {'root-class': 'own'});
both('sf-list-item', {kind: 'color', text: 'Row'}, 'text', 'Row', 'Line', {size: '2'});
both('sf-list-item', {kind: 'color', text: 'Row'}, 'disabled', '', null, {size: '2'});

for (const [name, one, other] of [['value', '40', '60'], ['status', 'error', null], ['meter', '', null], ['label', 'Disk', 'Memory'], ['label', 'Disk', null], ['value-text', 'four', null], ['warning-at', '30', null]]) {
  both('sf-progress-scale', {value: '40'}, name, one, other, {size: '2'});
  both('sf-progress-scale', {value: '40', steps: '5', 'show-text': ''}, name, one, other, {size: '2'});
}

for (const name of ['root-class', 'root-style']) {
  const [one, other] = name === 'root-class' ? ['one', 'other'] : ['width: 1px', 'width: 2px'];
  both('sf-slider', {}, name, one, other, {arrows: 'false'});
  both('sf-slider', {}, name, one, null, {arrows: 'false'});
}
both('sf-slider-range', {value: '40'}, 'root-style', 'width: 1px', 'width: 2px', {size: '2'});
both('sf-slider-range', {value: '40'}, 'root-style', 'width: 1px', null, {size: '2'});
both('sf-slider-range', {}, 'value', '40', '60', {size: '2'});

test('sf-list-item: a mark the person moved follows the host again', async () => {
  const host = await make('sf-list-item', {...row, checked: ''});
  const input = host.querySelector('input');
  assert.equal(input.checked, true);
  input.checked = false; // the press, before the page answers
  host.setAttribute('selected', '');
  await settled();
  assert.equal(host.querySelector('input').checked, true);
  assert.equal(host.querySelector('input'), input, 'the same input');
  host.remove();
});
