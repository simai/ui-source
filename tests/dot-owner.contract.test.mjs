import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import process from 'node:process';
import test from 'node:test';
import {URL} from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const uiDocRoot = process.env.UI_DOC_ROOT
  ? new URL(`file://${process.env.UI_DOC_ROOT.replace(/\/$/, '')}/`)
  : null;
const readUiDoc = (path) => readFile(new URL(path, uiDocRoot), 'utf8');

test('Dot owns visible inline geometry without utility classes', async () => {
  const css = await read('src/component/dot/scss/_css_dot.scss');

  assert.match(css, /display: inline-flex/);
  assert.match(css, /display: block/);
  assert.match(css, /flex: 0 0 auto/);
  // The sizes are core's small steps (C132): 8 by default and at 1, 6 at 1/4,
  // 1/3 and 1/2, 12 at 2, 16 at 3 (C185 (8)).
  assert.match(css, /\.sf-dot \{[^}]*--sf-dot-item--size: #\{size\.small-step\(8\)\};/u);
  for (const [size, step] of [['1\\/4', 6], ['1\\/3', 6], ['1\\/2', 6], ['1', 8], ['2', 12], ['3', 16]]) {
    assert.ok(css.includes(`.sf-dot.sf-dot--size-${size} .sf-dot-item {\n    --sf-dot-item--size: #{size.small-step(${step})};`), `size ${size}`);
  }
  assert.doesNotMatch(css, /var\(--sf-a4\)|var\(--sf-b0\)/u);
  assert.match(css, /block-size: var\(--sf-dot-item--height, var\(--sf-dot-item--size\)\)/);
  assert.match(css, /inline-size: var\(--sf-dot-item--width, var\(--sf-dot-item--size\)\)/);
  assert.doesNotMatch(css, /utility-hint/);
});

test('Dot publishes a closed semantic size and tone matrix', async () => {
  const css = await read('src/component/dot/scss/_css_dot.scss');

  for (const size of ['1\\/4', '1\\/3', '1\\/2', '1', '2', '3']) {
    assert.ok(css.includes(`sf-dot--size-${size}`));
  }
  for (const [tone, token] of [
    ['primary', 'primary'],
    ['info', 'info'],
    ['success', 'success'],
    ['warning', 'warning'],
    ['error', 'error'],
    ['neutral', 'on-surface-variant'],
  ]) {
    assert.match(css, new RegExp(`sf-dot\\.sf-dot--${tone}[\\s\\S]*var\\(--sf-${token}\\)`));
  }
  assert.match(css, /--sf-radius-circle/);
  assert.match(css, /forced-colors: active/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
});

test('Dot Loader rule is bounded and CSS-only', async () => {
  const rule = await read('src/component/dot/rule.js');

  assert.match(rule, /\(\?:\^\|\["'/);
  assert.match(rule, /sf-dot/);
  assert.match(rule, /css: true/);
  assert.match(rule, /js: false/);
});

test('Dot documentation covers size, tone and accessible naming', {
  skip: uiDocRoot === null,
}, async () => {
  const [page, basic, sizes, tones, label] = await Promise.all([
    readUiDoc('content/ru/components/feedback/dot.md'),
    readUiDoc('examples/components/dot/basic/index.html'),
    readUiDoc('examples/components/dot/overview/index.html'),
    readUiDoc('examples/components/dot/tones/index.html'),
    readUiDoc('examples/components/dot/label/index.html'),
  ]);

  // The dot is an indicator, not a control: the first paragraph says it in
  // plain words (D12), so the fact is read from the examples themselves.
  assert.doesNotMatch(`${basic}${sizes}${tones}${label}`, /<button\b|<a\b|tabindex|role="button"/);
  // Six sizes (C132, C185 (8)), the same six the stylesheet test above pins.
  assert.match(page, /`sf-dot--size-1\/4`, `sf-dot--size-1\/3`, `sf-dot--size-1\/2`, `sf-dot--size-1`, `sf-dot--size-2`, `sf-dot--size-3`/);
  assert.match(page, /Шесть ступеней/);
  // C185 (7): the word is written inside the dot, after the disc, so the disc
  // alone is hidden from the reader; a dot without a word is a named image.
  assert.match(page, /Слово пишите внутри `sf-dot`, после `sf-dot-item`/);
  assert.match(basic, /<span class="sf-dot [^"]*"><span class="sf-dot-item" aria-hidden="true"><\/span>Сервис доступен<\/span>/);
  assert.match(label, /class="sf-dot [^"]*" role="img" aria-label="[^"]+"><span class="sf-dot-item" aria-hidden="true">/);
  for (const size of ['1/4', '1/3', '1/2', '1', '2', '3']) {
    assert.ok(sizes.includes(`sf-dot--size-${size} `), `size ${size}`);
  }
  for (const tone of ['info', 'success', 'warning', 'error', 'neutral']) {
    assert.match(tones, new RegExp(`sf-dot--${tone}`));
  }
  assert.doesNotMatch(`${basic}${sizes}${tones}${label}`, /style=/);
});
