// The focus a script gives a reference in the task that draws it (desk note N1
// on GB42, 2026-12-28). Whether the name is cut is read at the start of the next
// frame (core/js/measure-pass.js), so the focus comes before the tooltip is
// linked, and the tooltip's controller never hears of it: the whole name did
// not show until the focus left and came back. The real element and the real
// controller run here over a measured page; how it looks is for
// tests/browser/reference-link-layouts.browser.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import {installPage} from './support/smart-dom.mjs';

const document = installPage();
let queue = [];
globalThis.requestAnimationFrame = (call) => queue.push(call);
globalThis.cancelAnimationFrame = () => {};
const turn = () => new Promise((done) => { setTimeout(done, 0); });
const frame = async () => { const now = queue; queue = []; for (const call of now) { call(0); await turn(); } };
const rest = async () => { for (let at = 0; at < 4; at += 1) await frame(); };

const width = (node) => node.textContent.trim().length * 10;
const page = {room: 100, visible: true};
const define = (name, get) => Object.defineProperty(HTMLElement.prototype, name, {configurable: true, get});
define('clientWidth', function () { return Math.min(page.room, width(this)); });
define('scrollWidth', function () { return width(this); });
define('clientHeight', () => 20);
define('scrollHeight', () => 20);
// A Smart host is display: contents: no box, so its focus goes to its link.
HTMLElement.prototype.getClientRects = function () { return this.isConnected && !this.localName.includes('-') ? [1] : []; };
document.getElementById = (id) => { const find = (node) => { for (const one of node.children) { if (one.id === id) return one; const inside = find(one); if (inside) return inside; } return null; }; return find(document.documentElement); };

// The focus, as the browser gives it: focusin bubbles from the control.
const matches = HTMLElement.prototype.matches;
Object.defineProperty(HTMLElement.prototype, 'matches', {configurable: true, value(selector) { return selector === ':focus-visible' ? page.visible && document.activeElement === this : matches.call(this, selector); }});
const told = (node, type) => {
  for (let at = node, first = true; at; at = at.parentNode, first = false) {
    const event = new Event(type);
    Object.defineProperty(event, 'target', {value: node});
    if (first || at.nodeType) EventTarget.prototype.dispatchEvent.call(at, event);
  }
};
const focus = (node) => { const was = document.activeElement; if (was === node) return; document.activeElement = node; if (was) told(was, 'focusout'); if (node) told(node, 'focusin'); };
const base = Object.getPrototypeOf(HTMLElement.prototype);
base.focus = function () { if (this.localName === 'a' && this.isConnected) focus(this); };

await import('../src/smart/reference-link/index.js');
// The place of the tooltip is Position's work, not this test's.
// The controller watches the whole page, which smart-dom's observer does not:
// it is told of each data-tooltip in a microtask, as by a browser.
const Observer = globalThis.MutationObserver;
let linked = null;
globalThis.MutationObserver = class extends Observer { constructor(callback) { super(callback); linked ??= callback; } };
globalThis.SF ||= {};
const {default: Controller} = await import('../src/component/tooltip/js/_tooltip.js');
globalThis.MutationObserver = Observer;
const write = base.write;
base.write = function (name, value) {
  write.call(this, name, value);
  if (name === 'data-tooltip' && this.isConnected) queueMicrotask(() => linked([{type: 'attributes', target: this, attributeName: name}]));
};
Controller.prototype.startPosition = () => {};
Controller.prototype.stopPosition = () => {};

const LONG = 'A name longer than its place';
const make = (given = {}) => {
  const one = document.createElement('sf-reference-link');
  for (const [name, value] of Object.entries({href: '/a', line: '1', label: LONG, ...given})) one.setAttribute(name, value);
  return one;
};
const linkOf = (one) => one.querySelector('a.sf-reference-link__link');
const surfaceOf = (one) => one.querySelector('.sf-tooltip');
const shown = (one) => { const surface = surfaceOf(one); return Boolean(surface && !surface.hidden); };
const clean = async () => { focus(null); document.body.replaceChildren(); page.room = 100; page.visible = true; await turn(); await rest(); };

for (const [name, give] of [
  // Before 1.4.1 this one showed: the name was measured in the task that drew.
  ['its drawing waited for, then its link focused', async (one) => { await one.whenRendered(); for (let step = 0; step < 5; step += 1) await null; linkOf(one).focus(); }],
  // The base gives the focus as soon as the link is drawn; this one never did.
  ['the host asked at once', async (one) => { one.focus(); await turn(); }],
]) {
  test(`focused before the frame, ${name}: the whole name shows`, async () => {
    await clean();
    const one = make();
    document.body.append(one);
    await give(one);
    assert.ok(document.activeElement && document.activeElement === linkOf(one), 'the focus is on the link before the frame');
    await rest();
    assert.equal(shown(one), true);
    assert.equal(surfaceOf(one).querySelector('.sf-tooltip-text').textContent, LONG);
    focus(null);
    await turn();
    assert.equal(shown(one), false, 'it goes with the focus');
    focus(linkOf(one));
    assert.equal(shown(one), true, 'and comes with it');
  });
}

test('focused in the rest state: at once, as before', async () => {
  await clean();
  const one = make();
  document.body.append(one);
  await turn(); await rest();
  focus(linkOf(one));
  assert.equal(shown(one), true);
});

test('nothing shows where it did not: a name that fits, a focus that is not visible, one that left', async () => {
  await clean();
  const short = make({label: 'Short'});
  document.body.append(short);
  short.focus();
  await turn(); await rest();
  assert.ok(document.activeElement === linkOf(short));
  assert.ok(!surfaceOf(short));

  await clean();
  page.visible = false;
  const pressed = make();
  document.body.append(pressed);
  pressed.focus();
  await turn(); await rest();
  assert.equal(shown(pressed), false, 'the focus a mouse leaves');

  await clean();
  const left = make();
  document.body.append(left);
  left.focus();
  await turn();
  focus(null);
  await rest();
  assert.equal(shown(left), false, 'the focus went before the frame');
});

test('a name cut later, under a focus that was there: the tooltip does not jump out', async () => {
  await clean();
  page.room = 1000;
  const one = make();
  document.body.append(one);
  one.focus();
  await turn(); await rest();
  assert.ok(!surfaceOf(one));
  page.room = 100;
  one.markCutName();
  await rest();
  assert.ok(surfaceOf(one));
  assert.equal(shown(one), false);
});

test('another trigger that gets a tooltip under the focus is left alone', async () => {
  await clean();
  const trigger = document.createElement('a');
  const surface = document.createElement('span');
  surface.className = 'sf-tooltip';
  surface.id = 'words';
  surface.hidden = true;
  document.body.append(trigger, surface);
  focus(trigger);
  trigger.setAttribute('data-tooltip', 'words');
  await turn();
  assert.equal(surface.hidden, true);
});
