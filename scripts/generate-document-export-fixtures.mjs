#!/usr/bin/env node
// Writes, or with --check verifies, the document export fixtures
// (tests/fixtures/document-export): the content matrix of the export study
// (ui-control control/studies/2026-12-01-composition-converters, phases 1 and
// 2) as data, and thirteen Composition Documents a converter must handle,
// with what the Markdown converter answers for each. The Documents are
// written here; the expectations are composition/markdown.mjs's, so a change
// of behaviour shows as a drift of the fixtures.
//
// Only the existing public surface is used: validate() and toMarkdown(). The
// Documents use the model as it is: a form value is the inline form field of
// contract edition 1.1 (F06 and F08 since edition 1.2; the interim node
// extension mirai:fields is superseded, sunset 2027-03-31), F02 carries one
// inline extension key, signatures are a content.grid of paragraphs and
// figures.
//
//   node scripts/generate-document-export-fixtures.mjs          write
//   node scripts/generate-document-export-fixtures.mjs --check  verify

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validate } from '../src/core/js/composition/index.mjs';
import { toMarkdown } from '../src/core/js/composition/markdown.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = resolve(root, 'tests/fixtures/document-export');

// ---------------------------------------------------------------------------
// Building blocks

let counter = 0;
const next = (prefix) => `${prefix}${(counter += 1)}`;
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const link = (href, ...children) => ({ type: 'link', href, children: children.map((entry) => (typeof entry === 'string' ? text(entry) : entry)) });
const runs = (content) => content.map((entry) => (typeof entry === 'string' ? text(entry) : entry));
const p = (...content) => ({ id: next('p'), type: 'content.paragraph', data: { content: runs(content) } });
const h = (level, value) => ({ id: next('h'), type: 'content.heading', data: { level, content: [text(value)] } });
const li = (value, children) => ({ id: next('li'), type: 'content.list-item', data: { content: runs([value]) }, ...(children ? { slots: { default: children } } : {}) });
const list = (items, props) => ({ id: next('l'), type: 'content.list', ...(props ? { props } : {}), slots: { items } });
const table = (rows, { props, caption } = {}) => ({ id: next('t'), type: 'content.table', ...(props ? { props } : {}), data: { rows: rows.map((row) => row.map((cell) => runs([cell]))), ...(caption ? { caption: [text(caption)] } : {}) } });
const figure = (src, alt, extra = {}) => ({ id: next('f'), type: 'content.figure', data: { src, alt, ...extra } });
const grid = (columns, cells) => ({ id: next('g'), type: 'content.grid', props: { columns }, slots: { default: cells } });
const document = (id, nodes, { title, locale, extensions } = {}) => ({
  schema: 'simai.composition.document',
  schema_version: 1,
  id,
  profile: 'structured-content',
  ...(locale ? { locale } : {}),
  ...(extensions ? { extensions } : {}),
  root: { id: 'root', type: 'content.document', ...(title ? { data: { title } } : {}), slots: { default: nodes } },
});

// A form value as the inline form field (inline model 1.4.0, contract
// edition 1.1): a missing value has no value and is written as a blank,
// reported field_missing, never silent.
const field = (before, value, after, ref) => ({
  id: next('p'),
  type: 'content.paragraph',
  data: { content: [...(before ? [text(before)] : []), { type: 'field', ref, ...(value === null ? {} : { value }) }, ...(after ? [text(after)] : [])] },
});

// Signatures as the study proposes for v1 (Q2 B): a grid of paragraphs and
// figures, one column per party.
const signatures = (parties) => grid(parties.length, parties.map((party) => ({
  id: next('c'),
  type: 'content.card',
  props: { variant: 'plain' },
  slots: { default: [
    p(text(party.role, ['strong'])),
    p(party.name),
    figure(party.signature, `Signature: ${party.name}`),
    ...(party.stamp ? [figure(party.stamp, `Stamp: ${party.role}`)] : []),
  ] },
})));

// ---------------------------------------------------------------------------
// The content matrix (the study's tables) as data. markdown is what this
// converter does today, checked by the test against F01 and F02: exact (no
// loss), partial (some parameters reported), form (written in another form,
// reported), loss (not written, reported). docx and pdf are the plan.

const M = (part, markdown, docx, pdf) => ({ part, markdown, docx, pdf });
const MATRIX = {
  document: [
    M('content.document data.title', { status: 'loss', what: 'document title' }, 'exact: dc:title, Title paragraph by option', 'exact: <title>, heading by option'),
    M('locale', { status: 'loss', what: 'document locale' }, 'exact: w:lang, ar sets w:bidi', 'exact: <html lang dir>'),
    M('node id', { status: 'partial', what: 'block ids (directive blocks keep theirs with the ids option)' }, 'exact: bookmark per node', 'exact: element id'),
    M('extensions', { status: 'loss', what: 'extensions' }, 'option embedSource', 'loss'),
    M('presentation, bindings', { status: 'loss', what: 'presentation, bindings' }, 'loss', 'loss'),
    M('page size, orientation, margins (content.document data.page, contract edition 1.1)', { status: 'loss', what: 'document page' }, 'exact: w:sectPr', 'exact: @page'),
    M('header, footer, page numbers', { status: 'not applicable' }, 'converter options', 'converter options, @page'),
  ],
  blocks: {
    'content.heading': M('heading 1-6', { status: 'exact' }, 'exact', 'exact'),
    'content.paragraph': M('paragraph', { status: 'exact' }, 'exact', 'exact'),
    'content.list': M('list (ordered, start, nesting)', { status: 'exact', what: 'a list right after a list of its kind is reported' }, 'exact', 'exact'),
    'content.list-item': M('list item', { status: 'exact' }, 'exact', 'exact'),
    'content.quote': M('quote', { status: 'exact' }, 'form', 'exact'),
    'content.code': M('code (lang, title, numbers)', { status: 'exact' }, 'form', 'form'),
    'content.divider': M('divider', { status: 'exact' }, 'form', 'exact'),
    // content.table 1.4.0 (edition 1.5): the caption, the header, merged
    // cells and the look are written in a :::table block; widths have no place.
    'content.table': M('table (rows, caption, header, align, spans, look, widths)', { status: 'partial', what: 'widths' }, 'exact: widths as w:gridCol', 'exact: widths as col'),
    'content.figure': M('figure (src, alt, caption, size, fit, ratio)', { status: 'partial', what: 'width, height' }, 'hook', 'hook'),
    'content.alert': M('alert (status, title)', { status: 'exact', what: 'an alert without a title is reported' }, 'form', 'form'),
    'content.details': M('details (summary, open)', { status: 'exact' }, 'form', 'form'),
    'content.tabs': M('tabs', { status: 'exact' }, 'form', 'form'),
    'content.tab': M('tab', { status: 'exact' }, 'form', 'form'),
    'content.steps': M('steps (current, layout)', { status: 'exact' }, 'form', 'form'),
    'content.step': M('step', { status: 'exact' }, 'form', 'form'),
    'content.grid': M('grid (columns, gap)', { status: 'exact' }, 'form', 'form'),
    'content.card': M('card (title, action, variant)', { status: 'partial', what: 'title, action_href, action_label, action_icon' }, 'form', 'form'),
    'content.media': M('media (picture and text, side)', { status: 'form', what: 'the picture, then its blocks; side, ratio, size reported' }, 'hook', 'hook'),
    'content.file': M('file (href, label, mime, size)', { status: 'form', what: 'a link; mime, size, value reported' }, 'form', 'form'),
    'content.html': M('html (html@1 subset)', { status: 'exact' }, 'form', 'exact'),
    'content.foreign': M('foreign (markdown, editorjs, html)', { status: 'partial', what: 'editorjs and html go in a :::preserved carrier, reported' }, 'form; editorjs loss', 'form; editorjs loss'),
    'content.diagram': M('diagram (mermaid source)', { status: 'exact' }, 'hook', 'hook'),
    'content.math': M('math (TeX)', { status: 'exact' }, 'hook', 'hook'),
    // Contract edition 1.1 (2026-12-04).
    'content.page-break': M('page break', { status: 'loss', what: 'page break' }, 'exact: w:br w:type=page', 'exact: break-before: page'),
    'content.signatures': M('signatures and seals (role, name, position, date, signature, seal)', { status: 'form', what: 'paragraphs and pictures, one party after another' }, 'form: borderless table kept on one page; pictures through media', 'form: grid, break-inside: avoid; pictures through media'),
  },
  inline: [
    M('text, marks strong/em/code/strike', { status: 'exact' }, 'exact', 'exact'),
    M('link (external, #id)', { status: 'exact' }, 'exact', 'exact'),
    M('break', { status: 'exact' }, 'exact', 'exact'),
    M('component kbd', { status: 'exact' }, 'form', 'form'),
    M('component badge', { status: 'exact' }, 'form', 'form'),
    M('component icon', { status: 'exact' }, 'loss without label', 'loss without label'),
    M('component button', { status: 'loss', what: 'inline component button' }, 'form', 'form'),
    M('extension key on a run', { status: 'loss', what: 'inline extension <key>; the value text is written' }, 'loss', 'loss'),
    M('form field (inline model 1.4.0, contract edition 1.1)', { status: 'form', what: 'the value (not_expressible), else the label or a blank (field_missing)' }, 'value; missing: placeholder, field_missing; option content control', 'value; missing: underlined blank, field_missing'),
  ],
};

// ---------------------------------------------------------------------------
// Fixtures F01-F13

const FIXTURES = [];
const fixture = (id, summary, why, documents) => FIXTURES.push({ id, summary, why, documents });

counter = 0;
// F01: one node of each of the 26 structured-content types (the document is
// the 26th; 24 before contract edition 1.1), with their parameters, so every matrix row is tested.
const every = {};
const everyNodes = [
  (every['content.heading'] = { id: 'heading', type: 'content.heading', data: { level: 2, content: [text('Heading')] } }),
  (every['content.paragraph'] = { id: 'paragraph', type: 'content.paragraph', data: { content: [text('Paragraph.')] } }),
  (every['content.list'] = { id: 'list', type: 'content.list', props: { ordered: true, start: 3 }, slots: { items: [(every['content.list-item'] = { id: 'item', type: 'content.list-item', data: { content: [text('Item')] } })] } }),
  (every['content.quote'] = { id: 'quote', type: 'content.quote', slots: { default: [{ id: 'quote-p', type: 'content.paragraph', data: { content: [text('Quoted.')] } }] } }),
  (every['content.code'] = { id: 'code', type: 'content.code', props: { lang: 'js', title: 'a.js', numbers: true }, data: { code: 'const a = 1;' } }),
  (every['content.divider'] = { id: 'divider', type: 'content.divider' }),
  (every['content.table'] = { id: 'table', type: 'content.table', props: { header: 'both', align: ['start', 'end'], widths: [70, 30] }, data: { caption: [text('Caption')], rows: [[[text('Name')], [text('Sum')]], [[text('A')], [text('1')]]] } }),
  (every['content.figure'] = { id: 'figure', type: 'content.figure', props: { ratio: '4/3', fit: 'cover' }, data: { src: '/images/a.png', alt: 'A picture', width: 640, height: 480, caption: [text('Figure caption')] } }),
  (every['content.alert'] = { id: 'alert', type: 'content.alert', props: { status: 'warning', appearance: 'outlined' }, data: { title: [text('Mind')] }, slots: { default: [{ id: 'alert-p', type: 'content.paragraph', data: { content: [text('Alert body.')] } }] } }),
  (every['content.details'] = { id: 'details', type: 'content.details', props: { open: true, layout: 'surface' }, data: { summary: [text('More')] }, slots: { default: [{ id: 'details-p', type: 'content.paragraph', data: { content: [text('Hidden body.')] } }] } }),
  (every['content.tabs'] = { id: 'tabs', type: 'content.tabs', slots: { tabs: [(every['content.tab'] = { id: 'tab', type: 'content.tab', data: { label: 'First' }, slots: { default: [{ id: 'tab-p', type: 'content.paragraph', data: { content: [text('Tab body.')] } }] } })] } }),
  (every['content.steps'] = { id: 'steps', type: 'content.steps', props: { current: 1, layout: 'timeline' }, slots: { steps: [(every['content.step'] = { id: 'step', type: 'content.step', data: { title: [text('Step one')] }, slots: { default: [{ id: 'step-p', type: 'content.paragraph', data: { content: [text('Step body.')] } }] } })] } }),
  (every['content.grid'] = { id: 'grid', type: 'content.grid', props: { columns: 2, gap: 2 }, slots: { default: [{ id: 'grid-a', type: 'content.paragraph', data: { content: [text('Left.')] } }, { id: 'grid-b', type: 'content.paragraph', data: { content: [text('Right.')] } }] } }),
  (every['content.card'] = { id: 'card', type: 'content.card', props: { variant: 'default' }, data: { title: [text('Card')], action_href: '/more', action_label: 'More' }, slots: { default: [{ id: 'card-p', type: 'content.paragraph', data: { content: [text('Card body.')] } }] } }),
  (every['content.media'] = { id: 'media', type: 'content.media', props: { side: 'left', ratio: '16/9' }, data: { src: '/images/m.jpg', alt: 'Beside', width: 800, height: 450 }, slots: { default: [{ id: 'media-p', type: 'content.paragraph', data: { content: [text('Text beside the picture.')] } }] } }),
  (every['content.file'] = { id: 'file', type: 'content.file', data: { href: '/files/price.xlsx', label: 'Price list', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 24576 } }),
  (every['content.html'] = { id: 'html', type: 'content.html', data: { markup: '<p>Markup <strong>kept</strong>.</p>' } }),
  (every['content.foreign'] = { id: 'foreign', type: 'content.foreign', data: { source: 'editorjs', raw: '{"id":"x1","type":"checklist","data":{"items":[]}}' } }),
  (every['content.diagram'] = { id: 'diagram', type: 'content.diagram', props: { title: 'Flow' }, data: { source: 'flowchart LR\n  A --> B' } }),
  (every['content.math'] = { id: 'math', type: 'content.math', props: { label: 'Energy' }, data: { source: 'E = mc^2' } }),
  // Contract edition 1.1 (2026-12-04).
  (every['content.page-break'] = { id: 'page-break', type: 'content.page-break' }),
  (every['content.signatures'] = { id: 'signatures', type: 'content.signatures', data: { parties: [{ role: 'Supplier', name: [text('A. Ivanov')], signature: { src: '/images/sign.png', alt: 'Signature' } }] } }),
];
fixture('F01-every-type', 'One node of each structured-content type, with its parameters.', 'matrix rows are tested, not claimed', { main: document('f01', everyNodes) });

// F02: inline.
fixture('F02-inline', 'Every mark, nested marks, external and #id links, a break, the four inline components, one extension key on a run.', 'inline mapping', { main: document('f02', [
  { id: 'marks', type: 'content.paragraph', data: { content: [text('strong', ['strong']), text(' '), text('em', ['em']), text(' '), text('code', ['code']), text(' '), text('strike', ['strike']), text(' '), text('both', ['strong', 'em'])] } },
  { id: 'links', type: 'content.paragraph', data: { content: [link('https://simai.io/a', 'external'), text(' and '), link('#marks', 'inside'), { type: 'break' }, text('after a break')] } },
  { id: 'atoms', type: 'content.paragraph', data: { content: [text('Press '), { type: 'component', name: 'kbd', props: { text: 'Ctrl' } }, text(' '), { type: 'component', name: 'badge', props: { text: 'New', status: 'success' } }, text(' '), { type: 'component', name: 'icon', props: { icon: 'check', label: 'Done' } }, text(' '), { type: 'component', name: 'button', props: { text: 'Go' } }] } },
  { id: 'extension', type: 'content.paragraph', data: { content: [text('Buyer: '), { type: 'text', value: 'LLC Romashka', 'x:note': { ref: 'buyer' } }] } },
]) });

// F03: lists.
counter = 0;
fixture('F03-lists', 'Ordered and unordered, start 5, nesting depth 3, a list right after a list of its kind.', 'numbering', { main: document('f03', [
  list([li('one'), li('two')]),
  list([li('five'), li('six', [list([li('nested', [list([li('deepest')], { ordered: true })])])])], { ordered: true, start: 5 }),
  list([li('right after')], { ordered: true }),
]) });

// F04: long table.
counter = 0;
const longCell = 'Поставка оборудования по спецификации, включая доставку, монтаж и пусконаладочные работы на объекте заказчика';
const longRows = [['№', 'Наименование', 'Кол-во', 'Сумма']];
for (let row = 1; row <= 60; row += 1) longRows.push([String(row), row % 7 === 0 ? '' : `${longCell} ${row}`, String(row * 2), `${row * 1000},00`]);
fixture('F04-long-table', '60 rows, header row/column/both/none, align, caption, empty cells, long Cyrillic cells.', 'header repeat and page split', { main: document('f04', [
  table(longRows, { props: { align: ['center', 'start', 'end', 'end'] }, caption: 'Спецификация' }),
  table([['', 'A'], ['Row', '1']], { props: { header: 'column' } }),
  table([['', 'A'], ['Row', '1']], { props: { header: 'both' } }),
  table([['a', 'b'], ['c', 'd']], { props: { header: 'none' } }),
]) });

// F05: media.
counter = 0;
fixture('F05-media', 'Figures with PNG, JPEG and SVG, no size, alt only, a sized one, a media block with text.', 'hooks (DOCX, PDF) and figure losses', { main: document('f05', [
  figure('/images/photo.png', 'PNG picture', { caption: [text('A PNG')] }),
  figure('/images/photo.jpg', 'JPEG picture'),
  figure('/images/scheme.svg', 'SVG scheme', { width: 1200, height: 800 }),
  figure('/images/alt-only.png', 'Alt only'),
  { id: 'media', type: 'content.media', data: { src: '/images/side.png', alt: 'Side picture' }, slots: { default: [p('Text that stands beside the picture.')] } },
]) });

// F06: contract (договор), hand-written in the target form (Q3 A).
counter = 0;
fixture('F06-contract', 'A contract: headings, clause numbers, filled and missing fields, a requisites grid, signatures with stamp and signature images.', 'the first consumer case', { main: document('f06', [
  h(1, 'Договор поставки № 42'),
  field('г. Москва, ', '1 декабря 2026 г.', '', 'contract.date'),
  field('', 'ООО «Ромашка»', ', именуемое в дальнейшем «Поставщик», и ООО «Лютик», именуемое в дальнейшем «Покупатель», заключили настоящий договор.', 'supplier.name'),
  h(2, '1. Предмет договора'),
  list([li('Поставщик обязуется передать товар по спецификации.'), li('Покупатель обязуется принять и оплатить товар.')], { ordered: true }),
  h(2, '2. Цена и порядок расчётов'),
  field('Цена договора составляет ', '120 000,00 руб.', ', в том числе НДС.', 'contract.amount'),
  field('Срок оплаты: ', null, ' банковских дней.', 'contract.payment_days'),
  h(2, '3. Реквизиты сторон'),
  grid(2, [
    { id: next('c'), type: 'content.card', props: { variant: 'plain' }, slots: { default: [p(text('Поставщик', ['strong'])), p('ООО «Ромашка»', { type: 'break' }, 'ИНН 7700000000', { type: 'break' }, 'р/с 40702810000000000001')] } },
    { id: next('c'), type: 'content.card', props: { variant: 'plain' }, slots: { default: [p(text('Покупатель', ['strong'])), p('ООО «Лютик»', { type: 'break' }, 'ИНН 7800000000', { type: 'break' }, 'р/с 40702810000000000002')] } },
  ]),
  signatures([
    { role: 'Поставщик', name: 'Иванов И. И.', signature: '/signatures/ivanov.png', stamp: '/stamps/romashka.png' },
    { role: 'Покупатель', name: 'Петров П. П.', signature: '/signatures/petrov.png', stamp: '/stamps/lyutik.png' },
  ]),
]) });

// F07: invoice (счёт).
counter = 0;
fixture('F07-invoice', 'An invoice: an item table with a totals row, amounts as text, stamp and signature.', 'table and images', { main: document('f07', [
  h(1, 'Счёт на оплату № 105 от 1 декабря 2026 г.'),
  p(text('Поставщик:', ['strong']), ' ООО «Ромашка», ИНН 7700000000'),
  p(text('Покупатель:', ['strong']), ' ООО «Лютик», ИНН 7800000000'),
  table([
    ['№', 'Товар', 'Кол-во', 'Цена', 'Сумма'],
    ['1', 'Стол офисный', '4', '15 000,00', '60 000,00'],
    ['2', 'Кресло', '4', '15 000,00', '60 000,00'],
    ['', 'Итого', '', '', '120 000,00'],
  ], { props: { align: ['center', 'start', 'end', 'end', 'end'] } }),
  p('Всего к оплате: ', text('сто двадцать тысяч рублей 00 копеек', ['strong'])),
  signatures([{ role: 'Руководитель', name: 'Иванов И. И.', signature: '/signatures/ivanov.png', stamp: '/stamps/romashka.png' }]),
]) });

// F08: act (акт).
counter = 0;
fixture('F08-act', 'An act of completed work: a works table, a statement, both parties sign.', 'second business case', { main: document('f08', [
  h(1, 'Акт № 17 выполненных работ'),
  field('Исполнитель: ', 'ООО «Ромашка»', '', 'executor.name'),
  field('Заказчик: ', 'ООО «Лютик»', '', 'customer.name'),
  table([['Работа', 'Ед.', 'Кол-во', 'Сумма'], ['Монтаж', 'шт.', '4', '20 000,00'], ['Наладка', 'ч', '10', '15 000,00']], { props: { align: ['start', 'center', 'end', 'end'] } }),
  p('Работы выполнены полностью и в срок. Заказчик претензий по объёму, качеству и срокам не имеет.'),
  signatures([
    { role: 'Исполнитель', name: 'Иванов И. И.', signature: '/signatures/ivanov.png' },
    { role: 'Заказчик', name: 'Петров П. П.', signature: '/signatures/petrov.png' },
  ]),
]) });

// F09: report.
counter = 0;
fixture('F09-report', 'A report: headings, figures, alert, details, tabs, steps, code, diagram, math.', 'interactive types flattened (DOCX, PDF)', { main: document('f09', [
  h(1, 'Quarterly report'),
  p('Summary of the quarter.'),
  figure('/images/chart.png', 'Revenue chart', { caption: [text('Revenue by month')] }),
  { id: 'alert', type: 'content.alert', props: { status: 'info' }, data: { title: [text('Note')] }, slots: { default: [p('Figures are preliminary.')] } },
  { id: 'details', type: 'content.details', data: { summary: [text('Method')] }, slots: { default: [p('Numbers come from the ledger.')] } },
  { id: 'tabs', type: 'content.tabs', slots: { tabs: [
    { id: 'tab-a', type: 'content.tab', data: { label: 'Sales' }, slots: { default: [p('Sales grew.')] } },
    { id: 'tab-b', type: 'content.tab', data: { label: 'Costs' }, slots: { default: [p('Costs fell.')] } },
  ] } },
  { id: 'steps', type: 'content.steps', slots: { steps: [
    { id: 'step-a', type: 'content.step', data: { title: [text('Collect')] } },
    { id: 'step-b', type: 'content.step', data: { title: [text('Check')] } },
  ] } },
  { id: 'code', type: 'content.code', props: { lang: 'sql' }, data: { code: 'select sum(amount) from sales;' } },
  { id: 'diagram', type: 'content.diagram', data: { source: 'flowchart LR\n  Plan --> Do --> Check' } },
  { id: 'math', type: 'content.math', data: { source: '\\sum_{i=1}^{n} x_i' } },
]) });

// F10: foreign and html.
counter = 0;
fixture('F10-foreign-and-html', 'content.foreign from Markdown, Editor.js and HTML, and the content.html subset.', 'read-through and losses', { main: document('f10', [
  { id: 'fm', type: 'content.foreign', data: { source: 'markdown', raw: ':::example\nkept as it came\n:::' } },
  { id: 'fe', type: 'content.foreign', data: { source: 'editorjs', raw: '{"id":"e","type":"checklist","data":{"items":[{"text":"a","checked":true}]}}' } },
  { id: 'fh', type: 'content.foreign', data: { source: 'html', raw: '<section><p>a</p></section>' } },
  { id: 'html', type: 'content.html', data: { markup: '<p>Subset <em>markup</em>.</p>' } },
]) });

// F11: RTL.
counter = 0;
fixture('F11-rtl', 'Locale ar: a paragraph, a list and a table in Arabic.', 'bidi in DOCX and PDF; Markdown has no place for the locale', { main: document('f11', [
  h(1, 'عقد توريد'),
  p('يلتزم المورد بتسليم البضائع وفقا للمواصفات.'),
  list([li('البند الأول'), li('البند الثاني')], { ordered: true }),
  table([['الاسم', 'المبلغ'], ['طاولة', '١٥٬٠٠٠']]),
], { locale: 'ar' }) });

// F12: limits.
counter = 0;
const longText = 'Длинный абзац без разрывов. '.repeat(3572).slice(0, 100000);
const many = Array.from({ length: 500 }, (unused, index) => p(`Paragraph ${index + 1}.`));
const deep = (depth) => (depth === 0 ? [p('The deepest paragraph.')] : [{ id: next('q'), type: 'content.quote', slots: { default: deep(depth - 1) } }]);
fixture('F12-limits', 'A 100000-character paragraph, 500 blocks in one slot, quotes nested eight deep.', 'size and time limits', {
  'long-paragraph': document('f12a', [p(longText)]),
  'many-blocks': document('f12b', many),
  'deep-nesting': document('f12c', deep(8)),
});

// F13: refused and unknown.
counter = 0;
fixture('F13-refused-and-unknown', 'An invalid Document (no root) and an unknown type vendor.poll.', 'validate first; an unknown type is a loss', {
  'no-root': { schema: 'simai.composition.document', schema_version: 1, id: 'f13a', profile: 'structured-content' },
  'unknown-type': document('f13b', [p('Before.'), { id: 'poll', type: 'vendor.poll', data: { question: 'Yes?' } }, p('After.')]),
});

// ---------------------------------------------------------------------------
// Expectations

const stringify = (value) => `${JSON.stringify(value, null, 2)}\n`;
const outputs = new Map();
outputs.set('matrix.json', stringify({ kind: 'document-export-matrix', study: 'ui-control control/studies/2026-12-01-composition-converters', ...MATRIX, f01: Object.fromEntries(Object.entries(every).map(([type, node]) => [type, node.id])) }));
for (const entry of FIXTURES) {
  const expect = {};
  for (const [name, doc] of Object.entries(entry.documents)) {
    const validation = validate(doc);
    const markdown = await toMarkdown(doc);
    expect[name] = { valid: validation.valid, diagnostics: validation.diagnostics.map(({ code, path }) => ({ code, path })), markdown: markdown.value, losses: markdown.losses };
  }
  outputs.set(`${entry.id}.json`, stringify({ kind: 'document-export-fixture', id: entry.id, summary: entry.summary, why: entry.why, documents: entry.documents, expect }));
}

const current = (relative) => { try { return readFileSync(join(folder, relative), 'utf8'); } catch { return null; } };
const present = (() => { try { return readdirSync(folder).filter((name) => name.endsWith('.json')); } catch { return []; } })();
const stale = present.filter((relative) => !outputs.has(relative));
if (process.argv.includes('--check')) {
  const drift = [...outputs].filter(([relative, output]) => current(relative) !== output).map(([relative]) => relative);
  if (drift.length || stale.length) {
    process.stderr.write(`document_export_fixtures_drift: ${[...drift, ...stale.map((relative) => `${relative} (stale)`)].join(', ')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`document export fixtures are current: ${FIXTURES.length} fixtures\n`);
  }
} else {
  mkdirSync(folder, { recursive: true });
  for (const relative of stale) rmSync(join(folder, relative));
  for (const [relative, output] of outputs) writeFileSync(join(folder, relative), output);
  process.stdout.write(`document export fixtures: ${FIXTURES.length} fixtures written to ${folder}\n`);
}
