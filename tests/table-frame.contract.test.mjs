// .table-frame is the frame a table stands in: a bordered, rounded surface
// that scrolls when the columns do not fit with the first column standing
// still, gridlines between the cells and the table's quiet head (C146).
// Consumers used to restyle .table for it -- the documentation site did, with
// its own numbers -- so what the class must keep is written
// here: the numbers come from the ladder, the frame draws the only outer edge,
// and a page that needs other numbers has public variables to set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {unfoldModes} from './support/paint-blocks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');
const stylePath = 'src/utility/table-frame/default/scss/_sf_css__table_frame.scss';
// C273: the frame mixin is split by paint and shape mode and its border
// shorthands by width, style and colour; unfolded, the source reads as one
// rule per part again, the border in its three longhands (group build 10).
const readFrame = () => unfoldModes(fs.readFileSync(path.join(root, stylePath), 'utf8'));

test('the frame is the scroll area and the only outer edge', () => {
  const source = readFrame();

  // The frame's rules stand in one mixin, laid on every frame from the md
  // width up and below it on every frame but one around a table with row
  // actions (C259); the condition is weightless and asked only below md
  // (DF-9).
  assert.match(source, /@mixin frame \{/u);
  assert.match(source, /@media \(min-width: \$table-phone-min\) \{\s*\.table-frame \{\s*@include frame;/u);
  assert.match(source, /@media not all and \(min-width: \$table-phone-min\) \{\s*\.table-frame:not\(:where\(#\{\$table-frame-keyed-actions\}\)\) \{\s*@include frame;/u);
  assert.match(source, /overflow:\s*auto/u);
  assert.match(source, /border-width:\s*var\(--sf-px\);\s*border-style: solid;/u);
  assert.match(source, /border-color:\s*var\(--sf-table-frame-border-color\)/u);
  assert.match(source, /border-radius:\s*var\(--sf-table-frame-radius\)/u);
  // The frame is a surface, so its corner reads the surface role, never a
  // numbered step or the old name.
  assert.match(source, /--sf-table-frame-radius:\s*var\(--sf-radius--surface\)/u);
  assert.doesNotMatch(source, /--sf-radius-(?:default|[0-9])\b/u);
  // The head's container fill and its text role are the table's (C467),
  // not the frame's.
  assert.doesNotMatch(source, /--sf-on-surface-variant:\s*var\(--sf-on-surface-container/u);
  // The first column stands still while the rest scroll (C146 (9)), on the
  // frame's background so the others pass under it.
  // A cell's place is read by position, or by its mark in a table whose
  // cells span (C467): #{$table-cell-first} and the others.
  assert.match(source, /> :not\(caption\) > tr > #\{\$table-cell-first\} \{\s*position: sticky;\s*inset-inline-start: 0;\s*z-index: 1;/u);
  assert.match(source, /> :is\(tbody, tfoot\) > tr > #\{\$table-cell-first\} \{\s*background-color: var\(--sf-table-frame-background\);/u);
  // A column of numbers is end aligned in the frame too (C146 (3)).
  assert.match(source, /> :not\(caption\) > \* > \.table-numeric \{\s*text-align: end;/u);
  // A collapsed border is drawn over the frame's own, and the corners come out
  // square; the table inside keeps its borders separate.
  assert.match(source, /border-collapse:\s*separate/u);
  assert.match(source, /border-spacing:\s*0/u);
  // The frame scrolls, so the table keeps its words whole, against the base
  // typography's break-word on table.
  assert.match(source, />\s*\.table\s*\{[\s\S]*?word-break:\s*normal/u);
  assert.match(source, />\s*\.table\s*\{[\s\S]*?overflow-wrap:\s*normal/u);
  // The table draws the frame (C467): the wrapper only scrolls, so the
  // caption, laid outside the table's border, stands under the frame.
  assert.match(source, />\s*\.table\s*\{[\s\S]*?margin:\s*0/u);
  assert.match(source, />\s*\.table\s*\{\s*inline-size: 100%;\s*margin: 0;\s*border-width: var\(--sf-px\);\s*border-style: solid;\s*border-color: var\(--sf-table-frame-border-color\);\s*background-color: var\(--sf-table-frame-background\);\s*border-radius: var\(--sf-table-frame-radius\);/u);
  assert.doesNotMatch(source, /scroll-padding: var\(--sf-focus-room\);\s*border-width/u);
  // The corner cells take the frame's inner corner, so no fill pokes out.
  assert.match(source, /tr:first-child > #\{\$table-cell-first\} \{\s*border-start-start-radius: calc\(var\(--sf-table-frame-radius\) - var\(--sf-px\)\);/u);
  // The caption's words stand in line with the cells' words.
  assert.match(source, /> caption \{\s*padding-inline: var\(--sf-table-frame-cell-padding-inline\);/u);
  // The last column and the last row leave their edge to the frame.
  assert.match(source, /> #\{\$table-cell-last\}\s*\{\s*border-inline-end-width:\s*var\(--sf-0\)/u);
  // The last row's line is unpainted but keeps its room, so the row stands on
  // the ladder like the others (TB-2).
  // A cell whose row span reaches the last row is marked bottom (C467).
  assert.match(source, /:last-child\s*>\s*tr:last-child\s*>\s*\*,\s*> :not\(caption\) > tr > #\{\$table-cell-bottom\}\s*\{\s*border-block-end-color:\s*transparent/u);
});

test('every number comes from the ladder, through a public variable', () => {
  const source = readFrame();

  const declared = [...source.matchAll(/--sf-table-frame-([a-z-]+):\s*([^;]+);/gu)]
    .map(([, name, value]) => [name, value.trim()]);
  assert.deepEqual(declared.map(([name]) => name), [
    'border-color',
    'radius',
    'background',
    'head-color',
    'head-padding-block',
    'cell-padding-block',
    'cell-padding-inline',
    'cell-min-inline-size',
  ]);
  // The head's fill defaults where it is laid, to the frame's own background
  // (no fill of its own, C146 (2)), and as a fallback, so a value set on the
  // frame still reaches the head.
  assert.doesNotMatch(source, /--sf-table-frame-head-background:/u);
  assert.match(source, /background-color:\s*var\(--sf-table-frame-head-background, var\(--sf-table-frame-background\)\)/u);
  // The quiet head: the supporting role on its container fill (C467), the medium weight.
  assert.match(source, /--sf-table-frame-head-color:\s*var\(--sf-on-surface-container-variant\)/u);
  assert.match(source, /> thead > tr > \* \{[^}]*font-weight: var\(--sf-weight--medium\);/u);
  // Nine public variables, each defaulting to a token of the kit or the
  // ladder formula of a row (C49): no number is typed into the rule.
  const ladderPadding = (step) => `calc((var(--sf-ui-${step}--control-height) - var(--sf-text-height-1) - var(--sf-px)) / 2)`;
  for (const [name, value] of declared) {
    if (name === 'head-padding-block' || name === 'cell-padding-block') continue;
    assert.match(value, /^var\(--sf-[a-z0-9\\/-]+(,\s*var\(--sf-[a-z0-9\\/-]+\))?\)$/u, `${name} is ${value}`);
  }
  // The head and a body row stand on the table's step, size 1 (C146 (1)).
  assert.equal(Object.fromEntries(declared)['head-padding-block'], ladderPadding(1));
  assert.equal(Object.fromEntries(declared)['cell-padding-block'], ladderPadding(1));
  // The frame's border is inside the edge inset (C77): 16 from the outer edge.
  assert.match(source, /#\{\$table-cell-first\}\s*\{\s*padding-inline-start:\s*calc\(var\(--sf-table-frame-cell-padding-inline\) - var\(--sf-px\)\)/u);
  assert.match(source, /#\{\$table-cell-last\}\s*\{\s*padding-inline-end:\s*calc\(var\(--sf-table-frame-cell-padding-inline\) - var\(--sf-px\)\)/u);
  assert.doesNotMatch(source, /:\s*\d+(\.\d+)?(px|rem|em)/u);
});

test('the full utility and RuleLoader entrypoints include table-frame', () => {
  assert.match(read('src/core/utility-full.js'), /utility\/table-frame\/default\/index\.scss/u);
  assert.match(read('src/core/js/rule.src.js'), /utility\/table-frame\/default\/rule\.js/u);
  // The rule matches its own class and nothing of the other table families.
  const rule = read('src/utility/table-frame/default/rule.js');
  const pattern = new RegExp(/^(?:table-frame)(?![\s\S])/u.source, 'u');
  assert.match(rule, /SF\.RuleLoader\['table-frame\/default'\]/u);
  assert.ok(pattern.test('table-frame'));
  assert.ok(!pattern.test('table-frame-head'));
  assert.ok(!pattern.test('table-border'));
});

// The plain table classes stand on the size ladder (C18, C49; TB-2, TB-3) and
// keep a list row's inset at the table's edge (C77, C105 H4; TB-4).
test('the .table classes take their cells from the ladder and the space system', () => {
  const vars = read('src/utility/table/default/scss/_sf_var__table.scss');
  const css = read('src/utility/table/default/scss/_sf_css__table.scss');
  const value = (name) => vars.match(new RegExp(`\\$${name}:\\s*([^;]+);`, 'u'))?.[1].trim();
  assert.equal(value('table-line-height'), 'var(--sf-text-height-1)');
  // A row stands on its step, the head the same (C146 (1)): the step is the
  // cell's least height, and the block padding is what the two-line rung
  // leaves around two lines and the row's line, halved.
  assert.equal(value('table-row-block-size'), 'var(--sf-ui-1--control-height)');
  assert.equal(value('table-row-block-size-sm'), 'var(--sf-ui-1\\/2--control-height)');
  assert.equal(value('table-two-lines-room'), 'calc(var(--sf-ui-2--control-height) - 2 * #{$table-line-height} - var(--sf-px))');
  assert.equal(value('table-two-lines-room-sm'), 'calc(var(--sf-ui-1--control-height) - 2 * #{$table-line-height} - var(--sf-px))');
  assert.equal(value('table-cell-padding-y'), 'calc(#{$table-two-lines-room} / 2)');
  assert.equal(value('table-cell-padding-y-sm'), 'calc(#{$table-two-lines-room-sm} / 2)');
  assert.match(css, /> :not\(caption\) > \* > \* \{\s*block-size: \$table-row-block-size;/u);
  assert.match(css, /> :not\(caption\) > \* > \* \{\s*block-size: \$table-row-block-size-sm;/u);
  assert.match(css, />\s*thead,\s*>\s*tbody,\s*>\s*tfoot \{\s*vertical-align: middle;/u);
  // A name clamped to two lines gives the row's line its pixel, never more.
  assert.match(css, /> \.line-clamp-2 \{\s*margin-block-end: clamp\(calc\(-1 \* var\(--sf-px\)\), #\{\$table-two-lines-room\}, 0px\);/u);
  assert.equal(value('table-cell-padding-x'), 'calc(var(--sf-space-1) / 2)');
  assert.equal(value('table-cell-padding-x-sm'), 'calc(var(--sf-space-1\\/2) / 2)');
  // The same inset as sf-list-item's rows of the step (C77).
  assert.equal(value('table-cell-inset'), 'var(--sf-space-1)');
  assert.equal(value('table-cell-inset-sm'), 'max(var(--sf-space-1\\/2), var(--sf-b2))');
  // No fixed length of the size atoms and no number in the cells.
  assert.doesNotMatch(vars, /--sf-a[0-9]/u);
  assert.doesNotMatch(vars + css, /:\s*-?\d*\.?\d+(px|rem|em)\b/u);
  // The edge rules weigh less than a frame's or a host's cell padding.
  // A cell's place by position, or by its mark when cells span (C467).
  const first = ":where\\(:first-child:not\\(\\[data-sf-cell\\]\\), \\[data-sf-cell~='first'\\]\\)";
  const last = ":where\\(:last-child:not\\(\\[data-sf-cell\\]\\), \\[data-sf-cell~='last'\\]\\)";
  assert.match(css, new RegExp(`> :not\\(caption\\) > \\* > ${first} \\{\\s*padding-inline-start: \\$table-cell-inset;`, 'u'));
  assert.match(css, new RegExp(`> :not\\(caption\\) > \\* > ${last} \\{\\s*padding-inline-end: \\$table-cell-inset;`, 'u'));
  assert.match(css, new RegExp(`> :not\\(caption\\) > \\* > ${first} \\{\\s*padding-inline-start: \\$table-cell-inset-sm;`, 'u'));
  // The caption's words in line with the cells' words (C467).
  assert.match(css, /> caption \{\s*padding-block: var\(--sf-space-1\\\/2\);\s*padding-inline: \$table-cell-inset;/u);
  // A caption only a screen reader reads: sr-only, without the caption's padding.
  assert.match(css, /> caption\.sr-only \{\s*padding: 0;/u);
});

// C146 (2), (3): the quiet head and the number column.
test('the .table head is quiet and a number column keeps its digits on one line', () => {
  const css = read('src/utility/table/default/scss/_sf_css__table.scss');
  // The role comes through the public --sf-table-head-color (utility.table
  // 1.8.0, tests/table-head-color.contract.test.mjs), its default the same role.
  assert.match(css, /> thead > tr > th \{\s*color: var\(#\{\$prefix\}head-color\);\s*font-weight: var\(--sf-weight--medium\);/u);
  // On the head's container fill (C467), the container's quiet role.
  assert.match(read('src/utility/table/default/scss/_sf_var__table.scss'), /\$table-head-color: var\(--sf-on-surface-container-variant\);/u);
  assert.doesNotMatch(css, /> thead > tr > th,[^{]*\{[^}]*font-weight/u);
  assert.match(css, /\.table-numeric \{\s*font-variant-numeric: tabular-nums;\s*text-align: end;\s*white-space: nowrap;/u);
});

// C146 (5), variant В (owner R239): the row's check box and menu «≡» stand in
// narrow cells at the row's start, and the main field is a plain link.
test('the .table row actions: narrow control cells and the name link', () => {
  const css = read('src/utility/table/default/scss/_sf_css__table.scss');
  // A cell that holds one check box or one icon button and nothing else is as
  // narrow as its control, low in weight so an author's column width wins.
  const vars = read('src/utility/table/default/scss/_sf_var__table.scss');
  // A :has() list, not :is(): the build's :is() fallback lays one rule per
  // part, which inside :not() (C259) hid the check box by the button's rule.
  assert.match(vars, /\$table-control-cell: ":has\(> sf-checkbox:only-child, > sf-button-icon:only-child, > sf-icon-button:only-child, > input\[type='checkbox'\]:only-child\)";/u);
  assert.match(css, /> :not\(caption\) > \* > :where\(#\{\$table-control-cell\}\) \{\s*inline-size: 0;\s*white-space: nowrap;/u);
  // In the frame too (DEV msg-85307787: 80 and 80 at 390): the frame's least
  // cell width is for words; a control cell and a head cell holding only a
  // screen reader's name drop it.
  assert.match(readFrame(), /> :not\(caption\) > \* > #\{\$table-control-cell\},\s*> :not\(caption\) > \* > :has\(> \.sr-only:only-child\) \{\s*min-inline-size: var\(--sf-0\);/u);
  // The name link keeps the link colour (visited too), underlined under the
  // pointer and on keyboard focus; a link drawn as a button keeps its look.
  assert.match(css, /> tbody > tr > \* > a:where\(\[href\]:not\(\.sf-button\)\) \{\s*color: var\(--sf-link\);/u);
  assert.match(css, /&:hover,\s*&:focus-visible \{\s*text-decoration-line: underline;/u);
  // No hover-only quick actions: the classes never hide a control until hover.
  assert.doesNotMatch(css, /:hover[^{]*\{[^}]*(?:opacity|visibility)/u);
});
