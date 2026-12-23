import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {NAMED, answerOf, checksOf, fieldName, fieldsFor, isPeriod, periodOf, putAnswer, putDraft} from '../src/smart/wizard/js/fields.js';

// sf-wizard and sf-wizard-step 1.0.0 (owner decision 2026-11-06, ui-control
// control/decisions/2026-11-06-sf-wizard.md), with sf-steps 1.2.0 (an item's
// own state, skipped and running) and sf-button 1.5.0 (form, name, value):
// what the source promises, held without a browser. The behaviour is probed
// on the built bytes by tests/browser/wizard.browser.mjs and
// src/smart/wizard/probe.json (tests/browser/manifest-probes.browser.mjs).
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const manifest = json('src/smart/wizard/component.json');
const step = json('src/smart/wizard-step/component.json');
const source = read('src/smart/wizard/index.js');
const template = read('src/smart/wizard/js/templates/default.js');
const sheet = read('src/smart/wizard/scss/_smart__wizard.scss');
const code = source.split('\n').filter((line) => !line.trimStart().startsWith('//')).join('\n');

test('the manifest: places, navigation, progress, one value, seven events, four actions', () => {
  assert.equal(manifest.tag, 'sf-wizard');
  assert.equal(manifest.family, 'wizard');
  assert.equal(manifest.version, '1.5.7'); // drafts: periods and checkables // a field is found by the name it submits under // LF-6: the phone footer in every place // C210: the column takes the one bar // C208 patch // group build 7: the integrated number (the branch wrote 1.3.4) // group build 9: 1.4.4 moved on by the merged branches or a GB9 patch // C282: 1.4.7 moved on by the language-file patch (Russian is a language file) // group build 10: 1.5.1 moved on by the merged branches or a GB10 patch // group build 14: 1.5.4 moved on by the merged branches or the C278 language patch
  assert.deepEqual(manifest.settings.place.values, ['inline', 'modal', 'drawer', 'pages']);
  assert.deepEqual(manifest.settings.navigation.values, ['linear', 'free', 'visited']);
  assert.deepEqual(manifest.settings.progress.values, ['auto', 'row', 'count', 'column']);
  assert.equal(manifest.settings['action-name'].default, 'wizard-action');
  assert.deepEqual(Object.keys(manifest.values), ['current', 'open', 'value']);
  assert.deepEqual(Object.keys(manifest.events), ['change', 'submit', 'invalid', 'navigate', 'open', 'close', 'completed']);
  for (const verb of ['submit', 'navigate', 'open', 'close']) assert.equal(manifest.events[verb].cancelable, true, verb);
  assert.equal(manifest.events.invalid['own-verb'], true);
  assert.deepEqual(Object.keys(manifest.actions), ['open', 'close', 'go-to-step', 'next']);
  assert.deepEqual(manifest.relations.map((relation) => relation.name),
    ['cl-wizard-step', 'cl-steps', 'cl-button', 'cl-progress-bar', 'cl-alert', 'cl-spinner', 'cl-modal', 'cl-drawer', 'cl-icon', 'scrollbar']);
});

test('the step: five types, an optional mark, an address and a state', () => {
  assert.equal(step.tag, 'sf-wizard-step');
  assert.equal(step.family, 'wizard');
  assert.deepEqual(step.settings.type.values, ['info', 'form', 'action', 'review', 'result']);
  for (const name of ['name', 'label', 'heading', 'description', 'optional', 'href', 'action-text', 'message']) assert.ok(step.settings[name], name);
  assert.deepEqual(step.values.state.values, ['', 'done', 'skipped', 'running', 'error']);
});

test('the names are registered in the Framework\'s family wizard', () => {
  const framework = json('contracts/registry/names.json').owners.find(({id}) => id === 'framework');
  assert.ok(framework.families.includes('wizard'));
  for (const name of ['sf-wizard', 'sf-wizard-step']) assert.ok(framework.names.some(({element}) => element === name), name);
  const rules = read('src/core/js/rule.src.js');
  assert.match(rules, /import '\.\.\/\.\.\/smart\/wizard\/rule\.js';/u);
  assert.match(rules, /import '\.\.\/\.\.\/smart\/wizard-step\/rule\.js';/u);
});

test('the primary button: one per step, its word from the step\'s type and state', () => {
  assert.match(source, /export const ROW_LIMIT = 7;/u);
  // An action runs, retries after an error and goes on after success; a
  // review applies; a result or the last step is done.
  assert.match(source, /if \(step\.state === 'error'\) return \{action: 'retry', word: 'retry'\};/u);
  assert.match(source, /if \(step\.state !== 'done'\) return \{action: 'run', word: 'run', text: step\.actionText\};/u);
  assert.match(source, /if \(step\.type === 'review' && step\.state !== 'done'\) return \{action: 'apply'/u);
  assert.match(source, /if \(step\.type === 'result' \|\| last\) return \{action: 'done'/u);
  assert.equal((template.match(/class="sf-wizard-primary"/gu) ?? []).length, 1);
  // Back, Skip and the primary are sf-button; no hand-made button in the footer.
  assert.match(template, /<sf-button class="sf-wizard-back"/u);
  assert.match(template, /<sf-button class="sf-wizard-skip"/u);
  assert.doesNotMatch(template, /<button class="sf-button/u);
});

test('place pages: the footer posts the step\'s form with the button\'s word, nothing hidden is added', () => {
  assert.match(template, /native-type=\$\{pages && form \? 'submit' : 'button'\} form=\$\{pages && form \? form\.id : nothing\}/u);
  assert.match(template, /name=\$\{pages && form \? actionName : nothing\} value=\$\{pages && form \? primary\.action : nothing\}/u);
  assert.doesNotMatch(code, /type="hidden"|type = 'hidden'|createElement\('input'\)/u);
  // The running state is set after the browser has read the form.
  assert.match(source, /markRunning\(step\) \{\n\s+setTimeout\(\(\) => step\.element\.setAttribute\('state', 'running'\)\);/u);
  // sf-button 1.5.0 passes form, name and value to its native button.
  const button = read('src/smart/button/js/templates/default.js');
  assert.match(button, /form=\$\{context\.formId \|\| nothing\}/u);
  // At least the minor that added them; later patches keep them.
  const [major, minor] = json('src/smart/button/component.json').version.split('.').map(Number);
  assert.ok(major > 1 || (major === 1 && minor >= 5), 'sf-button 1.5.0 or later');
});

test('the steps are printed once: a live container the first paint fills in place', () => {
  assert.match(template, /<div class="sf-wizard-live" data-sf-live>\$\{stepNodes\}<\/div>/u);
  const page = read('scripts/first-paint-page.js');
  assert.match(page, /el\.hasAttribute\('data-sf-live'\)/u);
  assert.match(page, /placed\.has\(node\)/u);
});

test('C179 (6): the draft is kept by the wizard, closing is continue later without a question', () => {
  assert.match(source, /sf-pref:sf-wizard\//u);
  assert.doesNotMatch(template, /sf-confirm/u);
  assert.match(source, /const key = text\(this\.remember\) \|\| text\(this\.id\);/u);
  assert.match(source, /this\.keepSoon\(\);/u);
  assert.match(template, /class="sf-wizard-saved"/u);
  const ru = json('src/smart/wizard/lang/ru.json');
  const en = json('src/smart/wizard/lang/en.json');
  assert.deepEqual(Object.keys(en.runtime).sort(), Object.keys(ru.runtime).sort());
  assert.equal(ru.runtime.position, 'Шаг {n} из {count}');
  assert.equal(ru.runtime['close-question'], undefined);
  assert.equal(ru.runtime.required, 'Заполните поле');
  assert.equal(ru.runtime.invalid, 'Проверьте значение');
  assert.equal(ru.runtime.saved, 'Черновик сохранён в {time}');
});

test('accessibility: a named region, aria-current, a focusable title, a status line', () => {
  assert.match(template, /role="region" aria-label=\$\{name \|\| nothing\}/u);
  assert.match(template, /aria-current=\$\{step\.current \? 'step' : nothing\}/u);
  assert.match(template, /class="sf-wizard-title" id=\$\{`\$\{id\}-title`\} role="heading" aria-level=\$\{String\(level\)\} tabindex="-1"/u);
  assert.match(template, /class="sf-wizard-announce sr-only" role="status"/u);
  assert.match(template, /aria-busy=\$\{busy \? 'true' : nothing\}/u);
});

test('the sheet: one rung, the container widths, 44px under a coarse pointer, theme roles only', () => {
  assert.match(sheet, /@container sf-wizard \(min-width: #\{mq\.container-step\(h0\)\}\)/u);
  assert.match(sheet, /@container sf-wizard \(width < #\{mq\.container-step\(h0\)\}\)/u);
  assert.match(sheet, /@media \(pointer: coarse\) \{\n\s+@layer sf\.states \{/u);
  assert.match(sheet, /min-block-size: var\(--sf-d1\);/u);
  for (const name of ['gap', 'padding', 'background', 'border-color', 'radius', 'max-width']) {
    assert.ok(sheet.includes(`var(--sf-wizard-${name},`), name);
  }
  assert.doesNotMatch(sheet, /#[0-9a-f]{3,8}\b|rgb\(/iu);
});

test('sf-steps 1.4.3 (C101, C105, C61 round 5): the wizard row is a row, its reachable steps buttons, the states in today\'s words', () => {
  const steps = json('src/smart/steps/component.json');
  assert.equal(steps.version, '1.5.1'); // look answers: auto is a column below 30rem // C282: 1.4.3 moved on by the language-file patch (Russian is a language file) // group build 13: 1.4.5 moved on by the merged branches or the C278 language patch // group build 15: moved on by the merged branches or a GB15 assembly item
  assert.deepEqual(steps.settings.items.of.state.values, ['done', 'ahead', 'skipped', 'running', 'error', 'completed', 'default']);
  const template = read('src/smart/wizard/js/templates/default.js');
  assert.match(template, /layout="row" navigation="free"/u);
  assert.match(template, /const STAGES = \{done: 'done', skipped: 'skipped', running: 'running', error: 'error', '': 'ahead'\};/u);
  assert.doesNotMatch(template, /'completed'|'default'/u);
});

test('the conformance probe covers the frame, validation, moves, the post and go-to-step', () => {
  const probe = json('src/smart/wizard/probe.json');
  assert.deepEqual(probe.probes.map((one) => one.id), ['p1-frame', 'p2-invalid', 'p3-next', 'p4-back', 'p5-pages-submit', 'p6-go-to-step']);
});

// C105 (spacing audit W1, W2, W3): the list of steps is a row list -- mark → label
// H2, row edge → mark H4 (C77) -- and the frame is a window's H6 inset, the edge inside.
test('C105: the step list is a row list and the frame a window inset', () => {
  assert.match(sheet, /--sf-wizard--row-gap: var\(--sf-space-1\\\/2\);/);
  assert.match(sheet, /--sf-wizard--row-inset: var\(--sf-space-1\);/);
  assert.match(sheet, /--sf-wizard--row-inset: max\(var\(--sf-space-1\\\/2\), var\(--sf-b2\)\);/);
  const step = sheet.match(/\.sf-wizard-list-step \{[^}]*\}/)[0];
  assert.match(step, /gap: var\(--sf-wizard--row-gap\);/);
  assert.match(step, /padding-inline: var\(--sf-wizard--row-inset\);/);
  assert.doesNotMatch(step, /space-x/);
  assert.equal((sheet.match(/--sf-wizard--padding: var\(--sf-wizard-padding, calc\(var\(--sf-space-2\) - var\(--sf-px\)\)\);/g) || []).length, 2);
});

// C179 (1)-(4) and the study's defects WZ-1, WZ-3, WZ-4, WZ-6.
test('C179: footer gap, names, window sizes, the phone footer and the Framework words', () => {
  // (1), (7), WZ-1: one group of buttons, 8 (4 compact), Back first, the main last.
  assert.match(sheet, /--sf-wizard--actions-gap: var\((?:--sf-space-1\\\/3|--sf-gap--actions)\);/u);
  for (const rule of ['.sf-wizard-footer {', '.sf-wizard-footer-end {']) {
    const body = sheet.slice(sheet.indexOf(rule), sheet.indexOf('}', sheet.indexOf(rule)));
    assert.match(body, /gap: var\(--sf-wizard--actions-gap\);/u, rule);
  }
  // (2), WZ-4: the name h4, the step's title h5 medium.
  assert.match(sheet, /--sf-wizard--name-size: var\(--sf-heading-4--size\);/u);
  assert.match(sheet, /--sf-wizard--title-size: var\(--sf-heading-5--size\);/u);
  // (3), WZ-3: a window by name with its header (no show-header="false", no own width), a drawer 30rem.
  assert.match(template, /<sf-modal class="sf-wizard-modal" heading=\$\{name\} size=\$\{size\}>/u);
  assert.match(template, /context\.phone \? 'full' : context\.shape === 'column' \? 'wide' : 'form'/u);
  assert.match(template, /<sf-drawer class="sf-wizard-drawer" heading=\$\{name\} size="2" placement="inline-end">/u);
  assert.doesNotMatch(template, /show-header="false"|width="min\(48rem/u);
  // (4): the footer sticks to the window's bottom on a phone -- by the
  // wizard's own width below the container step g5, not the screen's
  // (C181 (2), 1.3.3; the browser test wizard-container-c181 measures it).
  const narrow = sheet.indexOf('@container sf-wizard (width < #{mq.container-step(g5)}) {');
  assert.ok(narrow > 0, 'the window footer rule is a container condition at g5');
  assert.match(sheet.slice(narrow + 1), /^[^@]*\.sf-wizard \.sf-wizard-footer \{\n\s+position: sticky;/u); // LF-6: every place, not the window alone
  assert.doesNotMatch(sheet, /@media[^{]*(?:breakpoint-array|min-width|max-width|width <)/u, 'no screen-width query in the sheet');
  // (5), WZ-6: no browser words.
  assert.doesNotMatch(code, /: control\.validationMessage;/u);
  assert.match(source, /typeof field\?\.sfShownMessage === 'function'/u);
  // 1.4.6, WZ-6: a plain control's bubble says the Framework's words (its
  // custom validity), never over the page's own; taken off before each check
  // and on the person's edit (tests/browser/wizard-words-wz6.browser.mjs).
  assert.match(code, /sayInWords\(control, fieldMessage\(control, \(key\) => this\.sfWord\(key\)\)\);/u);
  assert.match(code, /if \(control\.validity\?\.customError && !control\.hasAttribute\(OWN_WORDS\)\) return;/u);
  assert.match(code, /controls\.forEach\(dropWords\);/u);
  assert.match(code, /node\.removeAttribute\('aria-invalid'\);\n\s+dropWords\(node\);/u);
  // The examples' patterns compile under the browser's v flag.
  const patterns = [...read('src/smart/wizard/examples.json').matchAll(/pattern=\\"([^"\\]*(?:\\\\.[^"\\]*)*)\\"/gu)];
  assert.ok(patterns.length >= 3, 'the examples carry the address pattern');
  for (const pattern of patterns) {
    assert.doesNotThrow(() => new RegExp(JSON.parse(`"${pattern[1]}"`), 'v'), pattern[1]);
  }
});

test('progress auto: the row while it fits the wizard\'s own width, else the count (C101 (4), 1.3.4)', () => {
  // The wizard measures the row at its one-line width (data-sf-measure on the
  // frame and on sf-steps' root) against the room the head gives it, and marks
  // the frame; the sheet draws the count line on the mark. Measured after each
  // drawing, after sf-steps' own, and on a change of the frame's width.
  assert.match(code, /fitProgress\(\) \{/u);
  assert.match(code, /root\.setAttribute\('data-sf-measure', ''\);/u);
  assert.match(code, /const fit = need > room \+ FIT_SLACK \? 'count' : 'row';/u);
  assert.match(code, /frame\.setAttribute\('data-sf-progress-fit', fit\)/u);
  // Only the count is marked, so a printed first paint carries nothing measured.
  assert.match(code, /frame\.removeAttribute\('data-sf-progress-fit'\);\n    \}/u);
  assert.match(code, /new ResizeObserver\(/u);
  assert.match(code, /addEventListener\('sf-after-render', this\._onStepsDrawn\)/u);
  // Only auto measures: an explicit row stays a row.
  assert.match(code, /if \(!auto \|\| !frame\.classList\.contains\('sf-wizard--progress-row'\)\)/u);
  assert.match(sheet, /\.sf-wizard\[data-sf-progress-fit="count"\]:not\(\[data-sf-measure\]\) \.sf-wizard-steps > \.sf-steps \{\s*display: none;/u);
  assert.match(sheet, /\.sf-wizard\[data-sf-progress-fit="count"\] \.sf-wizard-compact \{\s*display: flex;/u);
  assert.match(sheet, /\.sf-wizard\[data-sf-measure\] \.sf-wizard-steps > \.sf-steps \{\s*display: block;/u);
});

// 1.5.6: the answers, the kept draft and the invalid event read a field's name
// in one place. The browser side: tests/browser/wizard-field-names.browser.mjs.
const field = (localName, attributes) => ({localName, getAttribute: (name) => attributes[name] ?? null});
const stepWith = (...fields) => ({querySelectorAll: (selector) => { assert.equal(selector, NAMED); return fields; }});

test('a field goes by the name it submits under: input-name, else name', () => {
  assert.equal(fieldName(field('sf-input-date', {name: 'date'})), 'date');
  assert.equal(fieldName(field('sf-input-date', {'input-name': 'at'})), 'at');
  assert.equal(fieldName(field('sf-input-date', {name: 'at', 'input-name': 'at'})), 'at');
  assert.equal(fieldName(field('sf-input-date', {name: 'date', 'input-name': 'at'})), 'at');
  assert.equal(fieldName(field('sf-input-date', {name: 'date', 'input-name': ''})), 'date');
  assert.equal(fieldName(field('input', {name: 'date', 'input-name': 'at'})), 'date'); // a native control submits under name
  assert.equal(fieldName(field('sf-input', {})), '');
  assert.equal(fieldName(null), '');
});

test('a kept answer goes to the field that submits under its name; an old draft\'s to the one that carries it', () => {
  const both = field('sf-input-date', {name: 'date', 'input-name': 'at'});
  const plain = field('sf-input', {name: 'date'});
  const radios = [field('input', {name: 'kind'}), field('input', {name: 'kind'})];
  assert.deepEqual(fieldsFor(stepWith(both), 'at'), [both]);
  assert.deepEqual(fieldsFor(stepWith(both), 'date'), []);
  assert.deepEqual(fieldsFor(stepWith(both, plain), 'date'), [plain]);
  assert.deepEqual(fieldsFor(stepWith(...radios), 'kind'), radios);
  // A draft of 1.5.5 and earlier: by the name attribute.
  assert.deepEqual(fieldsFor(stepWith(both), 'date', true), [both]);
  assert.deepEqual(fieldsFor(stepWith(both, plain), 'date', true), []); // whose answer it is cannot be told
  assert.deepEqual(fieldsFor(stepWith(...radios), 'kind', true), radios);
  // Two dates with crossed names: each its own answer, new draft and old.
  const ab = field('sf-input-date', {name: 'a', 'input-name': 'b'});
  const ba = field('sf-input-date', {name: 'b', 'input-name': 'a'});
  assert.deepEqual([fieldsFor(stepWith(ab, ba), 'a'), fieldsFor(stepWith(ab, ba), 'b')], [[ba], [ab]]);
  assert.deepEqual([fieldsFor(stepWith(ab, ba), 'a', true), fieldsFor(stepWith(ab, ba), 'b', true)], [[ab], [ba]]);
  assert.match(code, /const DRAFT_VERSION = 2;/u);
});

test('one lookup: the wizard reads no name attribute of a field by itself', () => {
  assert.doesNotMatch(code, /querySelectorAll\('\[name\]'\)|closest\('\[name\]'\)/u);
  assert.equal((code.match(/getAttribute\??\.?\('name'\)/gu) ?? []).length, 0);
});

// 1.5.7: what the kept draft puts back. The browser side:
// tests/browser/wizard-drafts.browser.mjs.
const element = (localName, attributes = {}, properties = {}) => {
  const held = new Map(Object.entries(attributes));
  return Object.assign({
    localName,
    getAttribute: (name) => held.get(name) ?? null,
    hasAttribute: (name) => held.has(name),
    setAttribute: (name, value) => { held.set(name, String(value)); },
    removeAttribute: (name) => { held.delete(name); },
  }, properties);
};

test('a kept period is read as [start, end], whichever way it was kept', () => {
  assert.deepEqual(periodOf('2026-12-17/2026-12-22'), ['2026-12-17', '2026-12-22']);
  assert.deepEqual(periodOf('2026-12-17'), ['2026-12-17', '']); // no end chosen yet
  assert.deepEqual(periodOf(''), ['', '']);
  assert.deepEqual(periodOf(['2026-12-17', '2026-12-22']), ['2026-12-17', '2026-12-22']); // 1.5.6 outside a form
  assert.deepEqual(periodOf(['2026-12-17', '']), ['2026-12-17', '']);
  // The answers of several fields under one name are nobody's period.
  assert.equal(periodOf(['2026-12-01/2026-12-02', '2026-12-17/2026-12-22']), null);
  assert.equal(periodOf(['2026-12-01', '2026-12-02', '2026-12-17', '2026-12-22']), null);
  assert.equal(periodOf('a/b/c'), null);
  for (const odd of [null, undefined, 5, {start: 'a'}, [1, 2]]) assert.equal(periodOf(odd), null);
});

test('a period is sf-input-date with range, in date mode, before its code came and after', () => {
  assert.equal(isPeriod(element('sf-input-date', {range: ''})), true);
  assert.equal(isPeriod(element('sf-datepicker', {range: 'true', mode: 'date'})), true);
  assert.equal(isPeriod(element('sf-input-date', {range: 'false'})), false);
  assert.equal(isPeriod(element('sf-input-date', {range: '', mode: 'datetime'})), false);
  assert.equal(isPeriod(element('sf-input-date')), false);
  assert.equal(isPeriod(element('input', {range: ''})), false);
  assert.equal(isPeriod(element('sf-input-date', {}, {range: true})), true);
});

test('a kept period goes back into the field as [start, end]; a preset gives way to it', () => {
  for (const kept of ['2026-12-17/2026-12-22', ['2026-12-17', '2026-12-22']]) {
    for (const properties of [{}, {range: true, value: ['', '']}]) {
      const period = element('sf-input-date', {name: 'p', range: '', preset: 'last-7-days'}, properties);
      putAnswer(period, kept);
      assert.deepEqual(period.value, ['2026-12-17', '2026-12-22']);
      assert.equal(period.hasAttribute('preset'), false);
    }
  }
  // What cannot be read leaves the field as the page gave it.
  const period = element('sf-input-date', {range: '', preset: 'last-7-days'}, {range: true, value: ['a', 'b']});
  putAnswer(period, ['1/2', '3/4']);
  assert.deepEqual(period.value, ['a', 'b']);
  assert.equal(period.hasAttribute('preset'), true);
  // The field reads a value set before its code came.
  assert.match(read('src/smart/input-date/index.js'), /connectedCallback\(\) \{[\s\S]{0,500}this\.upgradeProperty\('value'\);/u);
});

test('any other field takes its answer as before; a list goes to none', () => {
  const drawn = element('sf-input', {}, {value: ''});
  putAnswer(drawn, 'text');
  assert.equal(drawn.value, 'text');
  const waiting = element('sf-input');
  putAnswer(waiting, 'text');
  assert.equal(waiting.getAttribute('value'), 'text');
  putAnswer(drawn, ['a', 'b']);
  assert.equal(drawn.value, 'text');
});

test('outside a form a period answers start/end, as a form gets it; other fields their value', () => {
  const period = (value, form) => element('sf-input-date', {range: ''}, {range: true, value, sfFormValue: () => form});
  assert.equal(answerOf(period(['2026-12-17', '2026-12-22'], '2026-12-17/2026-12-22')), '2026-12-17/2026-12-22');
  assert.equal(answerOf(period(['2026-12-17', ''], '2026-12-17')), '2026-12-17');
  assert.equal(answerOf(period(['', ''], '')), '');
  assert.equal(answerOf(period(['', ''], null)), '');
  assert.equal(answerOf(element('sf-input-date', {}, {range: false, value: '2026-12-17', sfFormValue: () => 'x'})), '2026-12-17');
  // Another field's list stays what it was.
  assert.deepEqual(answerOf(element('sf-dropdown', {}, {value: ['a', 'b'], sfFormValue: () => 'x'})), ['a', 'b']);
  assert.equal(answerOf(element('sf-input', {}, {value: undefined})), '');
  assert.match(code, /add\(fieldName\(control\), answerOf\(control\)\);/u);
});

// Boxes: a host whose state is its attribute, drawn or not, and a native input.
class Box { static manifest = {form: json('src/smart/checkbox/component.json').form}; }
const box = (tag, name, attributes = {}, {drawn = true, disabled = false} = {}) => {
  const native = tag === 'input';
  const {checked, ...rest} = attributes;
  const held = element(tag, {name, ...rest, ...(!native && checked !== undefined ? {checked} : {})}, {
    disabled, matches: () => disabled, closest: () => ({}), parentElement: null, ...(drawn ? {constructor: Box} : {}),
  });
  if (native) return Object.assign(held, {type: attributes.type ?? 'checkbox', value: attributes.value ?? 'on', checked: checked !== undefined});
  if (drawn) {
    Object.defineProperty(held, 'checked', {get: () => held.hasAttribute('checked') && held.getAttribute('checked') !== 'false'});
    Object.defineProperty(held, 'value', {get: () => held.getAttribute('value') ?? 'on', set: () => assert.fail('a box keeps its own value')});
  }
  return held;
};
const isMarked = (one) => (one.localName === 'input' ? one.checked : one.hasAttribute('checked') && one.getAttribute('checked') !== 'false');
const marks = (...boxes) => boxes.map(isMarked);

// The page's registry: the tags whose code came.
const registry = (t, ...tags) => {
  const come = [];
  globalThis.customElements = {
    get: (tag) => (tags.includes(tag) ? Box : undefined),
    whenDefined: (tag) => new Promise((done) => { come.push([tag, done]); }),
  };
  t.after(() => { delete globalThis.customElements; });
  return (tag) => { tags.push(tag); for (const [one, done] of come) if (one === tag) done(); };
};

test('a box is told by its manifest, and all three of the Framework say it', () => {
  for (const name of ['checkbox', 'switch', 'radio']) assert.equal(json(`src/smart/${name}/component.json`).form.value, 'checked', name);
  assert.notEqual(json('src/smart/input-date/component.json').form.value, 'checked');
  assert.ok(json('src/smart/input-date/component.json').settings.range);
});

test('an old draft and a box whose code comes later: its own value stays, its mark comes with the code', async (t) => {
  const arrive = registry(t);
  const boxes = ['red', 'green', null].map((value) => box('sf-checkbox', 'colour', value ? {value} : {}, {drawn: false}));
  const input = element('sf-input', {name: 'text'});
  putDraft(stepWith(...boxes, input), {colour: 'red', text: 'hello'});
  assert.equal(input.getAttribute('value'), 'hello'); // a field takes its answer at once
  for (const one of boxes) one.constructor = Box;
  arrive('sf-checkbox');
  await new Promise((done) => { setImmediate(done); });
  assert.deepEqual(boxes.map((one) => one.getAttribute('value')), ['red', 'green', null]);
  assert.deepEqual(marks(...boxes), [true, false, false]);
});

test('a kept mark comes back, on and off, before the field\'s code came and after', (t) => {
  for (const tag of ['sf-checkbox', 'sf-switch', 'sf-radio', 'input']) {
    for (const drawn of [true, false]) {
      registry(t, ...(drawn ? [tag] : []));
      // The page: a off, b on. The person: a on, b off.
      const kept = checksOf(stepWith(box(tag, 'a', {value: 'yes', checked: ''}), box(tag, 'b', {})));
      assert.deepEqual(kept, {a: [{value: 'yes', checked: true}], b: [{value: 'on', checked: false}]});
      const [a, b, c] = [box(tag, 'a', {value: 'yes'}, {drawn}), box(tag, 'b', {checked: ''}, {drawn}), box(tag, 'c', {checked: ''}, {drawn})];
      putDraft(stepWith(a, b, c), {a: 'yes'}, JSON.parse(JSON.stringify(kept)));
      assert.deepEqual(marks(a, b, c), [true, false, true], `${tag} ${drawn}`); // c is new to the draft: as the page gave it
    }
  }
});

test('several boxes under one name each get their own mark, by value, then by place', () => {
  for (const tag of ['sf-checkbox', 'input']) {
    const filled = (...on) => ['red', 'green', 'blue'].map((value) => box(tag, 'colour', {value, ...(on.includes(value) ? {checked: ''} : {})}));
    for (const on of [[], ['green'], ['red', 'blue'], ['red', 'green', 'blue']]) {
      const fresh = filled('green').reverse(); // the page's order changed, green is on by default
      putDraft(stepWith(...fresh), {colour: on}, checksOf(stepWith(...filled(...on))));
      assert.deepEqual(fresh.filter(isMarked).map((one) => one.getAttribute('value')).sort(), [...on].sort());
    }
    // No values: three "on".
    const kept = checksOf(stepWith(box(tag, 'x'), box(tag, 'x', {checked: ''}), box(tag, 'x')));
    const fresh = [box(tag, 'x'), box(tag, 'x'), box(tag, 'x', {checked: ''})];
    putDraft(stepWith(...fresh), {x: 'on'}, kept);
    assert.deepEqual(marks(...fresh), [false, true, false]);
  }
});

test('a draft of 1.5.6 and earlier has no marks: the answers of the name say them, no answer leaves the page\'s', () => {
  const [a, b, c] = [box('sf-checkbox', 'a', {value: 'yes'}), box('sf-switch', 'b', {checked: ''}), box('sf-checkbox', 'c', {value: '1', checked: ''})];
  putDraft(stepWith(a, b, c), {a: 'yes', c: '0'}, undefined, true);
  assert.deepEqual(marks(a, b, c), [true, true, false]);
  const colours = ['red', 'green', 'blue'].map((value) => box('sf-checkbox', 'colour', {value}));
  putDraft(stepWith(...colours), {colour: ['red', 'blue']});
  assert.deepEqual(marks(...colours), [true, false, true]);
  // One of two boxes with the same value: which one cannot be told.
  const twins = [box('sf-checkbox', 'x'), box('sf-checkbox', 'x')];
  putDraft(stepWith(...twins), {x: 'on'});
  assert.deepEqual(marks(...twins), [false, false]);
  putDraft(stepWith(...twins), {x: ['on', 'on']});
  assert.deepEqual(marks(...twins), [true, true]);
});

test('a draft that is not as expected breaks nothing', () => {
  for (const checks of [null, 'text', 5, [], {a: 'yes'}, {a: null}, {a: [null, 5, {value: 'on'}, {value: 'on', checked: 'yes'}]}]) {
    for (const answers of [undefined, null, {}, 'text']) {
      const one = box('sf-checkbox', 'a', {checked: ''});
      assert.doesNotThrow(() => putDraft(stepWith(one), answers, checks));
      assert.equal(isMarked(one), true);
    }
  }
});

test('the marks: a disabled box is the page\'s, a dash goes with a press, an inherited switch keeps «no state of its own»', () => {
  assert.deepEqual(checksOf(stepWith(box('sf-checkbox', 'a', {checked: ''}, {disabled: true}), element('sf-input', {name: 'text'}, {matches: () => false}), box('sf-checkbox', ''))), {});
  const dash = box('sf-checkbox', 'a', {indeterminate: ''});
  putDraft(stepWith(dash), {}, {a: [{value: 'on', checked: false}]});
  assert.equal(dash.hasAttribute('indeterminate'), true); // nobody pressed it
  putDraft(stepWith(dash), {}, {a: [{value: 'on', checked: true}]});
  assert.equal(dash.hasAttribute('indeterminate'), false);
  const inherited = (attributes = {}) => box('sf-switch', 's', {'inherited-value': 'on', ...attributes});
  for (const [attributes, state] of [[{}, null], [{checked: 'false'}, false], [{checked: ''}, true]]) {
    const kept = checksOf(stepWith(inherited(attributes)));
    assert.equal(kept.s[0].checked, state);
    for (const page of [{}, {checked: 'false'}, {checked: ''}]) {
      const fresh = inherited(page);
      putDraft(stepWith(fresh), {}, kept);
      assert.equal(fresh.getAttribute('checked'), attributes.checked ?? null);
    }
  }
});

test('the draft keeps the marks beside the answers; value and the events do not carry them', () => {
  assert.match(code, /value: this\.value, checks: this\.checks\}\);/u);
  assert.match(code, /putDraft\(element, value\?\.\[name\], checks\?\.\[name\], !\(kept\.v >= DRAFT_VERSION\)\);/u);
  assert.equal((code.match(/this\.checks/gu) ?? []).length, 1);
  assert.equal(manifest.values.checks, undefined);
});

test('a file input keeps out of the draft: its name is no file, and writing it throws', () => {
  const file = Object.defineProperty(element('input', {name: 'scan'}, {type: 'file'}), 'value', {get: () => '', set: () => { throw new Error('InvalidStateError'); }});
  const after = element('sf-input', {name: 'text'}, {value: ''});
  assert.doesNotThrow(() => putDraft(stepWith(file, after), {scan: 'scan.pdf', text: 'hello'}));
  assert.equal(after.value, 'hello');
});
