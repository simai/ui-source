// sf-form 1.18.0: the slot footer-action (View round 31 order, owner decision C460 variant R-B; name and shape
// by the coordinator's decision q-2472f3908f). One more action of the edit footer, the page's own node, at the
// far end of the row of «Сохранить» and «Отмена»; drawn only while editing under apply submit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const component = json('src/smart/form/component.json');
const manifest = json('src/smart/form/smart.manifest.json');
const template = read('src/smart/form/js/templates/default.js');
const source = read('src/smart/form/index.js');
const sheet = read('src/smart/form/scss/_smart__form.scss');
const docs = read('src/smart/form/docs.md');

test('the slot is declared: descriptor, manifest, version and journal', () => {
  assert.equal(component.version, '1.18.2');
  assert.equal(manifest.version, '1.18.2');
  assert.deepEqual(Object.keys(component.slots), ['footer-action'], 'one public slot');
  assert.match(component.slots['footer-action']['x-summary'], /far end/u);
  assert.ok(manifest.contracts.slots.properties['footer-action'].description, 'the manifest names the slot');
  assert.deepEqual(Object.keys(manifest.contracts.slots.properties), ['footer-action']);
  const entry = component['x-decisions'].find((one) => one.startsWith('version 1.18.0 '));
  assert.match(entry, /^version 1\.18\.0 \(2026-12-08/u);
  assert.match(entry, /footer-action/u);
  assert.match(entry, /a minor, a slot added/u);
});

test('the context gives the slot only to the editing footer of apply submit', () => {
  const at = source.indexOf('footerAction:');
  assert.ok(at > 0);
  const line = source.slice(at, source.indexOf('groups,', at));
  assert.match(line, /editing && !instant && !answer && !this\.isReadOnly && this\.hasSlotContent\('footer-action'\)/u);
  assert.match(line, /this\.getSlotContent\('footer-action'\) : null/u, 'the page\'s live node, by reference');
});

test('the template draws it once, last in the row of «Сохранить» and «Отмена»', () => {
  assert.equal(template.split('sf-form-footer-action').length - 1, 1, 'one place');
  const answer = template.slice(template.indexOf('function answerFooter'), template.indexOf('function footerBlock'));
  assert.doesNotMatch(answer, /footerAction/u, 'not under apply answer');
  const footer = template.slice(template.indexOf('function footerBlock'), template.indexOf('export function renderFormTemplate'));
  const editing = footer.slice(footer.lastIndexOf('return html`'));
  const submit = editing.indexOf('class="sf-form-submit"');
  const cancel = editing.indexOf('class="sf-form-cancel"');
  const action = editing.indexOf('class="sf-form-footer-action"');
  const state = editing.indexOf('class="sf-form-state"');
  assert.ok(submit > 0 && submit < cancel && cancel < action && action < state, 'Save, Cancel, the slot, then the state line');
  assert.match(editing, /<div class="sf-form-actions" data-end=\$\{context\.footerAction \? '' : nothing\}>/u);
  assert.match(editing, /\$\{context\.footerAction \? html`<div class="sf-form-footer-action">\$\{context\.footerAction\}<\/div>` : nothing\}/u);
  // No line break before it: a break is one more text node in every editing
  // footer, and the first-paint snapshots of a form without the slot move.
  assert.match(editing, /<\/sf-button>\$\{context\.footerAction \? html`/u, 'right after «Отмена», no text node between');
  assert.doesNotMatch(footer.slice(0, footer.lastIndexOf('return html`')), /footerAction/u, 'not in view nor in a readonly form');
  assert.doesNotMatch(editing.slice(action, state), /size=|disabled|loading/u, 'the form sets nothing on the page\'s node');
});

test('the far end is the free room of the row; the two buttons keep the group gap', () => {
  assert.match(sheet, /\.sf-form-actions \{[^}]*flex-wrap: wrap;[^}]*gap: var\(--sf-gap--actions\);/u);
  assert.match(sheet, /\.sf-form-actions\[data-end\] \{\s*align-self: stretch;\s*\}/u);
  assert.match(sheet, /\.sf-form-footer-action \{[^}]*margin-inline-start: auto;[^}]*\}/u, 'a logical margin: rtl follows');
  const rule = sheet.slice(sheet.indexOf('.sf-form-footer-action {'), sheet.indexOf('}', sheet.indexOf('.sf-form-footer-action {')));
  assert.doesNotMatch(rule, /\d+(px|rem)/u, 'no value of its own');
});

test('the docs say the slot, where it stands and when it is drawn', () => {
  assert.match(docs, /### Ещё одно действие \(`slot="footer-action"`\)/u);
  assert.match(docs, /<sf-button slot="footer-action" appearance="ghost" scheme="on-surface"/u);
  assert.match(docs, /только в правке при `apply="submit"`/u);
  assert.match(docs, /form\.setSlot\('footer-action', button\)/u);
});
