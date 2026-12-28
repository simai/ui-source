import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {fileURLToPath} from 'node:url';

// overflow="wrap" of sf-badge, sf-tag and sf-reference-link (owner decision
// 2026-12-26, q-69d8f898b2, option B): a long value wraps inside its badge.
// The browser probe overflow-wrap measures it on the built bytes.
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(read(path));

// The templates import without extensions and carry a sheet, as webpack reads them.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(root.href)) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (existsSync(`${file}.js`)) return next(`${specifier}.js`, context);
      if (existsSync(`${file}/index.js`)) return next(`${specifier}/index.js`, context);
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    return url.endsWith('.css') ? {format: 'module', source: '', shortCircuit: true} : next(url, context);
  },
});
const {renderBadgeTemplate} = await import('../src/smart/badge/js/templates/default.js');
const {renderTagTemplate} = await import('../src/smart/tag/js/templates/default.js');
const {renderReferenceLinkTemplate} = await import('../src/smart/reference-link/js/templates/default.js');
const {createHyphenWatch} = await import('../src/core/js/word-break.js');

const text = (value) => {
  if (value === undefined || value === null || typeof value === 'symbol' || typeof value === 'function') return '';
  if (Array.isArray(value)) return value.map(text).join('');
  if (value.strings) return value.strings.reduce((all, string, index) => all + string + text(value.values[index]), '');
  return String(value);
};
const badge = (context) => text(renderBadgeTemplate({appearance: 'tonal', paintedScheme: 'neutral', size: '1/3', drawnText: 'Long value', valueText: '', valueLabel: 'value', ...context}));
const tag = (context) => text(renderTagTemplate({kind: 'default', type: 'default', size: '1', text: 'Long value', rootClass: '', ...context}));
const reference = (context) => text(renderReferenceLinkTemplate({label: 'Long value', href: '/a', icon: '', ...context}));
const marked = (markup) => /--(?:wrap|hyphens)\b/u.test(markup);

test('the setting: one name and one default on the three elements', () => {
  for (const [folder, version] of Object.entries({badge: '1.10.0', tag: '1.14.2', 'reference-link': '1.4.0'})) {
    const component = json(`src/smart/${folder}/component.json`);
    assert.equal(component.version, version);
    assert.deepEqual(component.settings.overflow.values, ['truncate', 'wrap']);
    assert.equal(component.settings.overflow.default, 'truncate');
    assert.equal(json(`src/smart/${folder}/smart.manifest.json`).version, version);
  }
  // The same two words as on sf-button and sf-list-description (C301 (2)).
  for (const folder of ['button', 'list-description']) {
    assert.deepEqual([...json(`src/smart/${folder}/component.json`).settings.overflow.values].sort(), ['truncate', 'wrap']);
  }
});

test('without the request the markup is what it was', () => {
  for (const [draw, forms] of [
    [badge, [{}, {line: 'text'}, {valueText: '1.5.3'}]],
    [tag, [{}, {closable: true}, {status: 'info', type: 'info'}, {href: '/a'}]],
    [reference, [{}, {line: '1'}, {appearance: 'plain'}, {appearance: 'inline'}]],
  ]) {
    for (const form of forms) {
      assert.equal(draw({...form, overflow: 'truncate'}), draw(form));
      assert.equal(marked(draw({...form, overflow: 'truncate', hyphens: true})), false);
    }
  }
});

test('wrap writes the class, a broken word the second one', () => {
  assert.match(badge({overflow: 'wrap'}), /\bsf-badge--wrap\b/u);
  assert.doesNotMatch(badge({overflow: 'wrap'}), /sf-badge--hyphens/u);
  assert.match(badge({overflow: 'wrap', hyphens: true}), /\bsf-badge--wrap sf-badge--hyphens\b/u);
  for (const form of [{}, {closable: true}, {kind: 'checkbox', type: 'checkbox'}, {kind: 'checkbox', type: 'checkbox', closable: true}, {interactive: true}, {href: '/a'}]) {
    assert.match(tag({...form, overflow: 'wrap', hyphens: true}), /\bsf-tag--wrap sf-tag--hyphens\b/u);
  }
  // A plain status tag draws a badge (C140 (6)), so the badge wraps.
  assert.match(tag({status: 'info', type: 'info', overflow: 'wrap'}), /\bsf-badge--wrap\b/u);
  for (const form of [{}, {line: '1'}, {size: '1'}, {appearance: 'plain'}, {disabled: true}]) {
    assert.match(reference({...form, overflow: 'wrap', hyphens: true}), /\bsf-reference-link--wrap sf-reference-link--hyphens\b/u);
  }
});

test('what never wraps: a name and value pair (C317), a figure, an icon alone; a reference in text wraps by itself', () => {
  for (const form of [{valueText: '1.5.3'}, {drawnText: '5'}, {iconOnly: true, drawnIcon: 'check'}, {drawnText: ''}]) {
    assert.equal(marked(badge({...form, overflow: 'wrap', hyphens: true})), false, JSON.stringify(form));
  }
  assert.equal(marked(reference({appearance: 'inline', overflow: 'wrap', hyphens: true})), false);
});

test('the corner of a wrapping badge is the round end of one line, and the public variable still wins', () => {
  const sheet = read('src/component/badges/scss/_css__badges.scss');
  const rule = /\.sf-badge\.sf-badge--wrap \{([^}]*)\}/u.exec(sheet)[1];
  assert.match(rule, /--sf-badge--one-line: calc\(1lh \+ max\(var\(--sf-badge--padding-block\), var\(--sf-badge--border-top-width\)\) \+ max\(var\(--sf-badge--padding-block\), var\(--sf-badge--border-bottom-width\)\)\);/u);
  for (const corner of ['end-end', 'end-start', 'start-end', 'start-start']) {
    assert.ok(rule.includes(`border-${corner}-radius: var(--sf-badge-radius, calc(var(--sf-badge--one-line) / 2));`), corner);
  }
  assert.match(read('docs/foundation-radius-nesting.md'), /## The one exception: the round end of a line/u);
});

test('the wrap leans on no calc-size(): Firefox and Safari have none', () => {
  const sheet = read('src/component/badges/scss/_css__badges.scss').replace(/\/\*[\s\S]*?\*\//gu, '');
  assert.doesNotMatch(sheet, /calc-size/u);
  assert.match(sheet, /\.sf-badge\.sf-badge--wrap \{[^}]*min-inline-size: auto;/u);
  assert.match(sheet, /> \.sf-badge-text-container \{\s*justify-content: center;\s*min-inline-size: max\(var\(--sf-a0\), calc\(var\(--sf-badge--min-size\)/u, 'the round minimum stands on the text');
});

test('hyphens only under the measured class', () => {
  for (const [file, block] of [['badges/scss/_css__badges.scss', 'sf-badge'], ['tags/scss/_css__tags.scss', 'sf-tag'], ['reference-link/scss/_css__reference_link.scss', 'sf-reference-link']]) {
    const sheet = read(`src/component/${file}`).replace(/\/\*[\s\S]*?\*\//gu, '');
    const rules = [...sheet.matchAll(/([^{}]+)\{[^{}]*\bhyphens:\s*auto/gu)].map((match) => match[1].trim());
    assert.equal(rules.length, 1, file);
    assert.ok(rules[0].includes(`.${block}--hyphens`), rules[0]);
  }
});

test('the default word truncate asks for no utility sheet', () => {
  // The value of a setting, not a class: the three elements draw no .truncate.
  const table = json('src/core/js/template-utilities.generated.json');
  for (const rule of ['cl-badge', 'cl-tag', 'cl-reference-link']) assert.ok(!table[rule].includes('text-overflow/default'), rule);
});

test('one measure: the button and the three elements read one module and keep no copy', () => {
  for (const folder of ['badge', 'tag', 'reference-link']) {
    const source = read(`src/smart/${folder}/index.js`);
    assert.match(source, /import \{ breaksWord, createHyphenWatch \} from '\.\.\/\.\.\/core\/js\/word-break\.js';/u);
    assert.doesNotMatch(source, /widestWord|labelRoom/u);
    // Nothing is watched on an element that does not wrap.
    assert.match(source, /if \(!this\._sfHyphens && !this\.wrapped(?:Text|Name)\(\)\) return;/u);
  }
  assert.match(read('src/smart/reference-link/index.js'), /!root\.matches\('\.sf-reference-link--inline, \.sf-reference-link--wrap'\)/u, 'a name shown whole has no tooltip');
});

test('the watch: one change a frame, new words read again, off without a label', (t) => {
  const frames = new Map();
  let id = 0;
  const observers = [];
  const kept = {raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, ro: globalThis.ResizeObserver};
  t.after(() => {
    globalThis.requestAnimationFrame = kept.raf;
    globalThis.cancelAnimationFrame = kept.caf;
    globalThis.ResizeObserver = kept.ro;
  });
  globalThis.requestAnimationFrame = (run) => { frames.set(++id, run); return id; };
  globalThis.cancelAnimationFrame = (one) => frames.delete(one);
  globalThis.ResizeObserver = class {
    constructor(run) { this.run = run; observers.push(this); }
    observe(element) { this.element = element; }
    disconnect() { this.element = null; }
  };
  const frame = () => { const now = [...frames.values()]; frames.clear(); for (const run of now) run(); };

  let label = {textContent: 'word'};
  let broken = true;
  let changes = 0;
  const watch = createHyphenWatch({label: () => label, breaks: (one) => Boolean(one) && broken, changed: () => { changes += 1; }});
  watch.follow();
  assert.equal(watch.on, false, 'read before the frame is drawn, not while drawing the element');
  frame();
  assert.deepEqual([watch.on, changes], [true, 1]);
  // The observer writes nothing while it delivers: the label's box would change
  // in that pass, and the browser tells the page of a loop. The next frame, once.
  broken = false;
  observers[0].run();
  observers[0].run();
  assert.deepEqual([watch.on, changes, frames.size], [true, 1, 1]);
  frame();
  assert.deepEqual([watch.on, changes], [false, 2]);
  // Other words in the same label: read again though the box did not move.
  frame();
  broken = true;
  label.textContent = 'another';
  watch.follow();
  frame();
  assert.deepEqual([watch.on, changes], [true, 3]);
  // No label any more: off, and nothing is watched.
  label = null;
  watch.follow();
  assert.deepEqual([watch.on, changes, observers[0].element], [false, 4, null]);
  label = {textContent: 'back'};
  watch.follow();
  assert.equal(observers[1].element, label);
  watch.disconnect();
  assert.equal(observers[1].element, null);
});

test('a record\'s fields ask for it, a table\'s cells do not', () => {
  const source = read('src/smart/field-renderers/index.js');
  const part = (name) => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start > 0, name);
    return source.slice(start, source.indexOf('\n}\n', start));
  };
  const elements = (code) => [...code.matchAll(/<sf-(?:badge|tag|reference-link)\b[\s\S]*?><\/sf-/gu)].map((match) => match[0]);
  let asked = 0;
  for (const name of ['renderChoiceView', 'renderChoicesView', 'renderUserView', 'renderReferenceView', 'renderLookupView']) {
    const drawn = elements(part(name));
    assert.ok(drawn.length, name);
    for (const one of drawn) assert.match(one, /overflow="wrap"/u, name);
    asked += drawn.length;
  }
  assert.equal([...source.matchAll(/overflow="wrap"/gu)].length, asked, 'nowhere else');
});

test('a word wider than a badge breaks in it and does not stand out of its ends (GB41, probe overflow-wrap)', () => {
  const sheet = read('src/component/badges/scss/_css__badges.scss').replace(/\/\*[\s\S]*?\*\//gu, '');
  const words = sheet.match(/\.sf-badge\.sf-badge--wrap \.sf-badge-text \{([^}]*)\}/u)?.[1] ?? '';
  // Not cut, so by default never narrower than its longest word.
  assert.match(words, /overflow: visible;/u);
  assert.match(words, /min-inline-size: 0;/u);
});

test('a word a tenth of a pixel wider than its line is known to break', () => {
  const grain = read('src/core/js/word-break.js').match(/const GRAIN = ([\d. /]+);/u)?.[1].split('/').map(Number);
  assert.ok(grain[0] / (grain[1] ?? 1) < 0.11 && grain[0] / (grain[1] ?? 1) > 1 / 64, 'above the layout grain, under what a reader sees');
});

test('the journal says what a host sees', () => {
  const record = json('contracts/changes/journal.json').records.find((one) => one.id === 'behaviour-record-fields-long-value-wraps');
  assert.ok(record);
  assert.equal(json('src/core/passports/module.smart-field-renderers.json').version, '1.33.0');
  for (const [folder, version] of Object.entries({badges: '1.16.0', tags: '1.11.0', 'reference-link': '1.5.0', buttons: '1.26.0'})) {
    assert.equal(json(`src/component/${folder}/passport.json`).version, version);
  }
});

test('before the code arrives a wrapping tag and link keep all their lines (gate 24b)', () => {
  // The bare link held one line, 20, and drew two, 40, at 390 (the first-paint
  // gate of GB41, 2026-12-27). Measured in tests/browser/wrap-before-code.
  const sheet = read('src/core/scss/_sf_css__placeholder.scss').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '');
  const rules = [...sheet.matchAll(/([^{}]*overflow="wrap"[^{}]*)\{([^{}]*)\}/gu)].map(([, selector, body]) => ({selector: selector.trim(), body}));
  for (const [tag, attribute] of [['sf-tag', 'text'], ['sf-reference-link', 'label']]) {
    const own = rules.filter(({selector}) => selector.includes(`${tag}[overflow="wrap"]`));
    const box = own.find(({selector, body}) => !selector.includes('::before') && /block-size: auto;/u.test(body));
    assert.ok(box, `${tag}: the height is the words'`);
    assert.match(box.body, new RegExp(`min-block-size: var\\(--${tag}--box`, 'u'), `${tag}: one line is the least`);
    const words = own.find(({selector}) => selector.includes('::before'));
    assert.match(words?.body ?? '', /white-space: normal;/u, `${tag}: the words wrap`);
    assert.match(sheet, new RegExp(`${tag}[^{]*::before \\{\\s*content: attr\\(${attribute}\\)`, 'u'));
  }
  // Only on request: every rule that names the setting names its value on the
  // element itself, so the default and truncate are untouched.
  for (const {selector} of rules) {
    for (const one of selector.split(/,\s*(?=:where\()/u)) assert.match(one, /^:where\(sf-(?:tag|reference-link)\[overflow="wrap"\]/u, one);
  }
  assert.doesNotMatch(sheet, /overflow(?!="wrap")[~|^$*]?=|\[overflow\]/u);
});
