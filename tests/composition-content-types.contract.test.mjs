import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import './support/russian-language-file.mjs';

import { BUILTIN_EDITOR_MANIFESTS, BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { resolveFieldKind, validateFieldKinds } from '../src/core/js/composition/fields.mjs';
import { createRegistry, extendRegistry, render, validate, validateEditorManifest } from '../src/core/js/composition/index.mjs';
import { FILE_ICONS, fileIcon } from '../src/core/js/composition/file-size.mjs';

// The first edition of the structured-content types (the content standard's
// step 3, owner's decision 2026-10-31): each validates against its schema, each
// is refused where it breaks it, and each renderer's HTML is pinned here.

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (id, value) => ({ id, type: 'content.paragraph', data: { content: [text(value)] } });
const documentOf = (...blocks) => ({
  schema: 'simai.composition.document',
  schema_version: 1,
  id: 'doc',
  profile: 'structured-content',
  root: { id: 'root', type: 'content.document', slots: { default: blocks } },
});
const codes = (result) => [...new Set(result.diagnostics.map(({ code }) => code))].sort();
const inner = (html) => html.replace(/^<article data-sf-composition-id="root">/u, '').replace(/<\/article>$/u, '');

const FIRST_EDITION = [
  'content.document', 'content.list', 'content.list-item', 'content.quote', 'content.code', 'content.divider',
  'content.table', 'content.figure', 'content.alert', 'content.details', 'content.tabs', 'content.tab',
  'content.steps', 'content.step', 'content.grid', 'content.card', 'content.media', 'content.html',
  'content.diagram', 'content.math', 'content.outlet', 'content.file',
];

// One valid block per type and the HTML its renderer draws.
const CASES = {
  'content.list': {
    node: { id: 'l', type: 'content.list', props: { ordered: true, start: 3 }, slots: { items: [
      { id: 'a', type: 'content.list-item', data: { content: [text('One')] }, slots: { default: [
        { id: 'n', type: 'content.list', slots: { items: [{ id: 'b', type: 'content.list-item', data: { content: [text('Nested', ['em'])] } }] } },
      ] } },
      { id: 'c', type: 'content.list-item', data: { content: [text('Two '), { type: 'component', name: 'kbd', props: { text: 'Enter' } }] } },
    ] } },
    html: '<ol start="3" data-sf-composition-id="l"><li data-sf-composition-id="a">One<ul data-sf-composition-id="n"><li data-sf-composition-id="b"><em>Nested</em></li></ul></li><li data-sf-composition-id="c">Two <kbd>Enter</kbd></li></ol>',
  },
  'content.quote': {
    node: { id: 'q', type: 'content.quote', slots: { default: [p('qp', 'Quoted.')] } },
    html: '<blockquote data-sf-composition-id="q"><p data-sf-composition-id="qp">Quoted.</p></blockquote>',
  },
  'content.code': {
    node: { id: 'k', type: 'content.code', data: { code: 'if (a < b) {}' }, props: { lang: 'js', numbers: true } },
    html: '<div class="sf-highlight" data-sf-composition-id="k"><pre><code class="language-js" data-lang="js" data-lines>if (a &lt; b) {}</code></pre></div>',
  },
  'content.divider': {
    node: { id: 'd', type: 'content.divider' },
    html: '<hr class="sf-divider sf-divider-horizontal" data-sf-composition-id="d">',
  },
  'content.table': {
    node: { id: 't', type: 'content.table', data: { caption: [text('Sizes')], rows: [[[text('Name')], [text('Size')]], [[text('A')], [text('1')]]] }, props: { header: 'both', align: ['start', 'end'] } },
    html: '<div class="table-frame" data-sf-composition-id="t"><table class="table"><caption>Sizes</caption><thead><tr><th scope="col">Name</th><th scope="col" class="text-end">Size</th></tr></thead><tbody><tr><th scope="row">A</th><td class="text-end">1</td></tr></tbody></table></div>',
  },
  'content.figure': {
    node: { id: 'f', type: 'content.figure', data: { src: '/a.webp', alt: 'A "scene"', width: 1280, height: 720, caption: [text('Caption')] }, props: { ratio: '21/9', fit: 'contain' } },
    html: '<figure class="sf-figure sf-figure--ratio-21x9 sf-figure--contain" data-sf-composition-id="f"><div class="sf-figure-media"><img src="/a.webp" alt="A &quot;scene&quot;" width="1280" height="720" loading="lazy" decoding="async"></div><figcaption class="sf-figure-caption">Caption</figcaption></figure>',
  },
  'content.alert': {
    node: { id: 'w', type: 'content.alert', data: { title: [text('Careful')] }, props: { status: 'error', appearance: 'flat' }, slots: { default: [p('wp', 'Body.')] } },
    html: '<div class="sf-alert sf-alert--error sf-alert--flat flex items-start" data-sf-composition-id="w"><i class="sf-icon" aria-hidden="true">error</i><div class="sf-alert-wrap flex flex-col flex-1"><div class="sf-alert-content flex flex-col flex-1"><div class="sf-alert-text">Careful</div><div class="sf-alert-supporting-text"><p data-sf-composition-id="wp">Body.</p></div></div></div></div>',
  },
  'content.details': {
    node: { id: 'x', type: 'content.details', data: { summary: [text('More')] }, props: { open: true, layout: 'lines' }, slots: { default: [p('xp', 'Hidden.')] } },
    html: '<details class="border-bottom-1 border-bottom-solid border-outline-variant p-y-1" data-sf-composition-id="x" open><summary class="weight-medium cursor-pointer">More</summary><div class="p-top-1"><p data-sf-composition-id="xp">Hidden.</p></div></details>',
  },
  'content.tabs': {
    node: { id: 'tb', type: 'content.tabs', data: { label: 'Install' }, slots: { tabs: [
      { id: 't1', type: 'content.tab', data: { label: 'npm' }, slots: { default: [p('t1p', 'One.')] } },
      { id: 't2', type: 'content.tab', data: { label: '<yarn>' }, slots: { default: [p('t2p', 'Two.')] } },
    ] } },
    html: '<div class="sf-tabs sf-tabs--underline flex flex-col" data-sf-composition-id="tb"><div class="sf-tabs-top-container"><div class="sf-tabs-top flex" aria-label="Install"><button type="button" class="sf-button sf-button--default sf-button--primary sf-button--size-1 selected"><span class="sf-button-text-container">npm</span></button><button type="button" class="sf-button sf-button--default sf-button--primary sf-button--size-1"><span class="sf-button-text-container">&lt;yarn&gt;</span></button></div></div><div class="sf-tabs-main-container"><div class="sf-tabs-main-tab selected" data-sf-composition-id="t1"><p data-sf-composition-id="t1p">One.</p></div><div class="sf-tabs-main-tab" data-sf-composition-id="t2" hidden><p data-sf-composition-id="t2p">Two.</p></div></div></div>',
  },
  'content.steps': {
    node: { id: 's', type: 'content.steps', props: { current: 2 }, slots: { steps: [
      { id: 's1', type: 'content.step', data: { title: [text('First')] }, slots: { default: [p('s1p', 'Do this.')] } },
      { id: 's2', type: 'content.step', data: { title: [text('Second')] } },
      { id: 's3', type: 'content.step', slots: { default: [p('s3p', 'No title.')] } },
    ] } },
    html: '<ol class="sf-procedure" data-sf-composition-id="s"><li class="sf-procedure-step sf-procedure-step--complete" data-sf-composition-id="s1"><div class="sf-procedure-title">First</div><div class="sf-procedure-content"><p data-sf-composition-id="s1p">Do this.</p></div></li><li class="sf-procedure-step sf-procedure-step--current" data-sf-composition-id="s2" aria-current="step"><div class="sf-procedure-title">Second</div><div class="sf-procedure-content"></div></li><li class="sf-procedure-step" data-sf-composition-id="s3"><div class="sf-procedure-content"><p data-sf-composition-id="s3p">No title.</p></div></li></ol>',
  },
  'content.grid': {
    node: { id: 'g', type: 'content.grid', props: { columns: 2, gap: 3 }, slots: { default: [
      { id: 'c1', type: 'content.card', slots: { default: [p('c1p', 'One.')] } },
      { id: 'c2', type: 'content.card', props: { variant: 'plain' }, slots: { default: [p('c2p', 'Two.')] } },
    ] } },
    html: '<div class="grid grid-col-1 md:grid-col-2 gap-3" data-sf-composition-id="g"><div class="min-w-0"><div class="sf-card" data-sf-composition-id="c1"><p data-sf-composition-id="c1p">One.</p></div></div><div class="min-w-0"><div class="sf-card sf-card--plain" data-sf-composition-id="c2"><p data-sf-composition-id="c2p">Two.</p></div></div></div>',
  },
  'content.card': {
    node: { id: 'cd', type: 'content.card', slots: { default: [{ id: 'ch', type: 'content.heading', data: { level: 4, content: [text('Title')] } }, p('cp', 'Text.')] } },
    html: '<div class="sf-card" data-sf-composition-id="cd"><h4 data-sf-composition-id="ch">Title</h4><p data-sf-composition-id="cp">Text.</p></div>',
  },
  'content.media': {
    node: { id: 'm', type: 'content.media', data: { src: 'https://cdn.test/m.webp', alt: '' }, props: { side: 'left', ratio: '4/3' }, slots: { default: [p('mp', 'Beside.')] } },
    html: '<div class="grid grid-col-1 md:grid-col-2 gap-3 items-cross-center" data-sf-composition-id="m"><figure class="sf-figure sf-figure--ratio-4x3"><div class="sf-figure-media"><img src="https://cdn.test/m.webp" alt="" loading="lazy" decoding="async"></div></figure><div class="min-w-0"><p data-sf-composition-id="mp">Beside.</p></div></div>',
  },
  'content.file': {
    node: { id: 'fl', type: 'content.file', data: { value: 'file-42', href: '/files/report.pdf?v=2', label: 'Report "Q3" <2026>', mime: 'application/pdf', size: 1468006 } },
    html: '<a class="sf-download-file" href="/files/report.pdf?v=2" download type="application/pdf" data-sf-composition-id="fl"><span class="sf-download-file__body sf-download-file-wrap"><span class="sf-download-file__main sf-download-file-container"><i class="sf-download-file__icon sf-icon" aria-hidden="true">picture_as_pdf</i><span class="sf-download-file__name sf-download-file-file-name">Report &quot;Q3&quot; &lt;2026&gt;</span></span><span class="sf-download-file__size sf-download-file-file-size">1.4 MB</span></span></a>',
  },
  'content.html': {
    node: { id: 'h', type: 'content.html', data: { markup: '<h2 class="x" style="color:red">Raw</h2><p onclick="steal()">Text <a href="javascript:alert(1)">bad</a> <a href="https://simai.io/a">good</a></p><script>window.pwned = 1</script><img src="x" onerror="window.pwned = 1"><style>p{}</style>' } },
    html: '<div data-sf-composition-id="h"><h2>Raw</h2><p>Text bad <a href="https://simai.io/a">good</a></p></div>',
  },
};

test('the registry carries the first edition, each type at 1.0.0 with a builtin or a registered renderer', () => {
  const types = new Map(BUILTIN_TYPE_MANIFESTS.map((manifest) => [manifest.type, manifest]));
  for (const type of FIRST_EDITION) {
    const manifest = types.get(type);
    assert.ok(manifest, type);
    // content.table 1.0.1 (2026-11-10): column alignment by class; 1.1.0 and
    // every other type with an inline field at 1.1.0: inline model 1.2.0;
    // 1.2.0 (content.figure 1.3.0, above a branch's 1.2.0): inline model
    // 1.3.0, the badge atom's icon-only (C134, 2026-11-16); content.media 1.1.0
    // (C230): the ratio 3/4; content.card 1.1.0 (C231): the header.
    // Contract edition 1.1 (2026-12-04): inline model 1.4.0, the form field,
    // one minor more for each type with an inline field; content.table 1.3.0
    // also takes widths, content.document 1.1.0 its page settings. Contract
    // edition 1.2 (2026-12-07): content.foreign 1.1.0, the optional text.
    // Edition 1.5 (2026-12-13): content.table 1.4.0, merged cells and the look.
    // Contract edition 1.6 (2026-12-14, in-place actions): content.step
    // 1.4.0, the step's own kind.
    const inlineFields = {'content.foreign': '1.1.0', 'content.document': '1.1.0', 'content.table': '1.4.0', 'content.list-item': '1.3.0', 'content.figure': '1.4.0', 'content.alert': '1.3.0', 'content.details': '1.3.0', 'content.step': '1.4.0', 'content.media': '1.1.0', 'content.card': '1.2.0'};
    assert.equal(manifest.version, inlineFields[type] ?? '1.0.0', type);
    assert.equal(manifest.category, 'content', type);
    assert.equal(manifest.renderer.kind, ['content.diagram', 'content.math'].includes(type) ? 'registered' : 'builtin', type);
    assert.ok(manifest.profiles.includes(type === 'content.outlet' ? 'ui-layout' : 'structured-content'), type);
  }
  assert.deepEqual(types.get('content.outlet').profiles, ['ui-layout'], 'the outlet stands in a layout only');
  assert.deepEqual(types.get('content.document').profiles, ['structured-content'], 'the content root is no layout node');
  assert.equal(types.get('content.heading').version, '1.5.0', 'content.heading 1.2.0 takes alignment and visibility, 1.3.0 inline model 1.2.0, 1.4.0 inline model 1.3.0 (badge icon-only), 1.5.0 inline model 1.4.0 (form field)');
  assert.equal(types.get('content.paragraph').version, '1.6.0', 'content.paragraph 1.2.0 prints its modifiers (G-39), 1.3.0 takes alignment and visibility, 1.4.0 inline model 1.2.0, 1.5.0 inline model 1.3.0 (badge icon-only), 1.6.0 inline model 1.4.0 (form field)');
  assert.equal(types.get('content.foreign').version, '1.1.0', 'content.foreign 1.0.0 (2026-11-10), 1.1.0 the optional plain text (contract edition 1.2, 2026-12-07)');
});

test('the generated registry file is the builtins', async () => {
  const file = JSON.parse(await readFile(new URL('../src/core/contracts/composition-types.v1.json', import.meta.url), 'utf8'));
  assert.deepEqual(file.entries.map(({ type, version }) => `${type}@${version}`), BUILTIN_TYPE_MANIFESTS.map(({ type, version }) => `${type}@${version}`));
});

test('every type validates and renders the pinned HTML', async () => {
  for (const [type, { node, html }] of Object.entries(CASES)) {
    const document = documentOf(node);
    assert.deepEqual(validate(document), { valid: true, diagnostics: [] }, type);
    const result = await render(document);
    assert.deepEqual(result.diagnostics, [], type);
    assert.equal(inner(result.html), html, type);
  }
});

test('content.html is cleaned at render: no script, no handler, no unsafe link survives', async () => {
  const { html } = await render(documentOf(CASES['content.html'].node));
  assert.doesNotMatch(html, /<script|onerror|onclick|javascript:|style=|<img|<style/iu);
  assert.match(html, /<a href="https:\/\/simai\.io\/a">good<\/a>/u);
});

test('content.details is the native element: open without a script, closed unless it says so', async () => {
  const open = await render(documentOf(CASES['content.details'].node));
  assert.match(open.html, /^<article[^>]*><details [^>]*\bopen><summary /u);
  const closed = await render(documentOf({ id: 'x', type: 'content.details', data: { summary: [text('More')] } }));
  assert.equal(inner(closed.html), '<details class="bg-surface-page border-1 border-solid border-outline-variant radius-2 p-2" data-sf-composition-id="x"><summary class="weight-medium cursor-pointer">More</summary><div class="p-top-1"></div></details>');
});

test('defaults render without their props: an unordered list, a neutral alert, three columns, a code block without a title', async () => {
  const cases = [
    [{ id: 'l', type: 'content.list', slots: { items: [{ id: 'i', type: 'content.list-item', data: { content: [text('x')] } }] } }, '<ul data-sf-composition-id="l"><li data-sf-composition-id="i">x</li></ul>'],
    [{ id: 'a', type: 'content.alert' }, '<div class="sf-alert sf-alert--neutral sf-alert--default flex items-start" data-sf-composition-id="a"><i class="sf-icon" aria-hidden="true">info</i><div class="sf-alert-wrap flex flex-col flex-1"><div class="sf-alert-content flex flex-col flex-1"></div></div></div>'],
    [{ id: 'g', type: 'content.grid', slots: { default: [p('gp', 'x')] } }, '<div class="grid grid-col-1 md:grid-col-2 lg:grid-col-3 gap-2" data-sf-composition-id="g"><div class="min-w-0"><p data-sf-composition-id="gp">x</p></div></div>'],
    [{ id: 'k', type: 'content.code', data: { code: 'plain' }, props: { title: 'a <b>' } }, '<figure class="flex flex-col gap-1/2 m-0" data-sf-composition-id="k"><figcaption class="text-1/2 weight-medium color-on-surface-variant">a &lt;b&gt;</figcaption><div class="sf-highlight"><pre><code>plain</code></pre></div></figure>'],
    [{ id: 'f', type: 'content.figure', data: { src: './a.png', alt: 'A' } }, '<figure class="sf-figure" data-sf-composition-id="f"><div class="sf-figure-media"><img src="./a.png" alt="A" loading="lazy" decoding="async"></div></figure>'],
    [{ id: 'm', type: 'content.media', data: { src: './a.png', alt: 'A' } }, '<div class="grid grid-col-1 md:grid-col-2 gap-3 items-cross-center" data-sf-composition-id="m"><div class="min-w-0"></div><figure class="sf-figure sf-figure--ratio-16x9"><div class="sf-figure-media"><img src="./a.png" alt="A" loading="lazy" decoding="async"></div></figure></div>'],
    [{ id: 's', type: 'content.steps', props: { layout: 'list' }, slots: { steps: [{ id: 's1', type: 'content.step' }] } }, '<ol class="sf-procedure sf-procedure--list" data-sf-composition-id="s"><li class="sf-procedure-step" data-sf-composition-id="s1"><div class="sf-procedure-content"></div></li></ol>'],
    [{ id: 't', type: 'content.table', data: { rows: [[[text('a')], [text('b')]]] }, props: { header: 'none' } }, '<div class="table-frame" data-sf-composition-id="t"><table class="table"><tbody><tr><td>a</td><td>b</td></tr></tbody></table></div>'],
    [{ id: 'fl', type: 'content.file', data: { href: 'https://cdn.test/files/Price%20list.xlsx#sheet' } }, '<a class="sf-download-file" href="https://cdn.test/files/Price%20list.xlsx#sheet" download data-sf-composition-id="fl"><span class="sf-download-file__body sf-download-file-wrap"><span class="sf-download-file__main sf-download-file-container"><i class="sf-download-file__icon sf-icon" aria-hidden="true">download</i><span class="sf-download-file__name sf-download-file-file-name">Price list.xlsx</span></span></span></a>'],
  ];
  for (const [node, html] of cases) {
    const result = await render(documentOf(node));
    assert.deepEqual(result.diagnostics, [], node.type);
    assert.equal(inner(result.html), html, node.type);
  }
  const titled = await render({ ...documentOf(p('x', 'y')), root: { id: 'root', type: 'content.document', data: { title: 'Guide & <notes>' }, slots: { default: [p('x', 'y')] } } });
  assert.equal(titled.html, '<article data-sf-composition-id="root"><h1>Guide &amp; &lt;notes&gt;</h1><p data-sf-composition-id="x">y</p></article>');
});

test('each type refuses what its schema does not allow', () => {
  const NEGATIVE = [
    [{ id: 'l', type: 'content.list', slots: { items: [] } }, ['slot_cardinality']],
    [{ id: 'l', type: 'content.list', props: { ordered: 'yes' }, slots: { items: [{ id: 'i', type: 'content.list-item', data: { content: [] } }] } }, ['schema_type']],
    [{ id: 'l', type: 'content.list', slots: { items: [p('i', 'not an item')] } }, ['slot_child_type_forbidden']],
    [{ id: 'i', type: 'content.list-item', data: {} }, ['content_parent_invalid', 'schema_required']],
    [{ id: 'q', type: 'content.quote' }, ['slot_required']],
    [{ id: 'k', type: 'content.code', data: { code: 'x' }, props: { lang: 'Java Script' } }, ['schema_pattern']],
    [{ id: 'k', type: 'content.code', data: {} }, ['schema_required']],
    [{ id: 'd', type: 'content.divider', data: { label: 'x' } }, ['schema_additional_property']],
    [{ id: 't', type: 'content.table', data: { rows: [] } }, ['schema_min_items']],
    [{ id: 't', type: 'content.table', data: { rows: [[[text('a')]]] }, props: { header: 'top' } }, ['schema_enum']],
    [{ id: 't', type: 'content.table', data: { rows: [[[{ type: 'link', href: 'javascript:x', children: [text('a')] }]]] } }, ['unsafe_url']],
    [{ id: 'f', type: 'content.figure', data: { src: 'javascript:alert(1)', alt: '' } }, ['unsafe_url']],
    [{ id: 'f', type: 'content.figure', data: { src: '/a.png' } }, ['schema_required']],
    [{ id: 'f', type: 'content.figure', data: { src: '/a.png', alt: '' }, props: { ratio: '16x9' } }, ['schema_enum']],
    [{ id: 'w', type: 'content.alert', props: { status: 'danger' } }, ['schema_enum']],
    [{ id: 'w', type: 'content.alert', props: { appearance: 'outline' } }, ['schema_enum']],
    [{ id: 'w', type: 'content.alert', data: { title: [{ type: 'link', href: 'data:text/html,x', children: [text('a')] }] } }, ['unsafe_url']],
    [{ id: 'x', type: 'content.details', data: {} }, ['schema_required']],
    [{ id: 'x', type: 'content.details', data: { summary: [text('s')] }, props: { open: 'true' } }, ['schema_type']],
    [{ id: 'tb', type: 'content.tabs', slots: { tabs: [p('t', 'not a tab')] } }, ['slot_child_type_forbidden']],
    [{ id: 'tb', type: 'content.tabs', slots: { tabs: [] } }, ['slot_cardinality']],
    [{ id: 't', type: 'content.tab', data: { label: 'x' } }, ['content_parent_invalid']],
    [{ id: 'tb', type: 'content.tabs', slots: { tabs: [{ id: 't', type: 'content.tab', data: { label: '' } }] } }, ['schema_min_length']],
    [{ id: 's', type: 'content.steps', props: { current: 0 }, slots: { steps: [{ id: 's1', type: 'content.step' }] } }, ['schema_minimum']],
    [{ id: 's1', type: 'content.step' }, ['content_parent_invalid']],
    [{ id: 'c', type: 'content.card', slots: { default: [{ id: 'cc', type: 'content.card', slots: { default: [{ id: 'i', type: 'content.list-item', data: { content: [] } }] } }] } }, ['content_parent_invalid']],
    [{ id: 'g', type: 'content.grid', props: { columns: 5 }, slots: { default: [p('x', 'y')] } }, ['schema_maximum']],
    [{ id: 'g', type: 'content.grid', slots: { default: [{ id: 'r', type: 'layout.section' }] } }, ['slot_child_category_forbidden', 'type_profile_unsupported']],
    [{ id: 'c', type: 'content.card', props: { variant: 'outlined' } }, ['schema_enum']],
    [{ id: 'm', type: 'content.media', data: { src: '//evil.test/a.png', alt: '' } }, ['unsafe_url']],
    [{ id: 'm', type: 'content.media', data: { src: '/a.png', alt: '' }, props: { side: 'top' } }, ['schema_enum']],
    [{ id: 'h', type: 'content.html', data: { html: '<p>x</p>' } }, ['executable_or_secret_field_forbidden', 'schema_additional_property', 'schema_required']],
    [{ id: 'dg', type: 'content.diagram', data: { source: 'graph LR' }, props: { engine: 'plantuml' } }, ['schema_enum']],
    [{ id: 'mt', type: 'content.math', data: {} }, ['schema_required']],
    [{ id: 'o', type: 'content.outlet' }, ['type_profile_unsupported']],
    [{ id: 'fl', type: 'content.file', data: { label: 'No address' } }, ['schema_required']],
    [{ id: 'fl', type: 'content.file', data: { href: 'javascript:alert(1)' } }, ['unsafe_url']],
    [{ id: 'fl', type: 'content.file', data: { href: '//evil.test/a.pdf' } }, ['unsafe_url']],
    [{ id: 'fl', type: 'content.file', data: { href: 'data:application/pdf;base64,AA' } }, ['unsafe_url']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', mime: 'Application/PDF' } }, ['schema_pattern']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', mime: 'application/pdf; charset=binary' } }, ['schema_pattern']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', size: -1 } }, ['schema_minimum']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', size: 1.5 } }, ['schema_type']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', size: '12 KB' } }, ['schema_type']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', label: '' } }, ['schema_min_length']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf', name: 'a.pdf' } }, ['schema_additional_property']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf' }, props: { download: true } }, ['schema_additional_property']],
    [{ id: 'fl', type: 'content.file', data: { href: '/a.pdf' }, slots: { default: [] } }, ['leaf_slots_forbidden', 'slot_unknown']],
  ];
  for (const [node, expected] of NEGATIVE) {
    const result = validate(documentOf(node));
    assert.equal(result.valid, false, `${node.type} ${JSON.stringify(node)}`);
    assert.deepEqual(codes(result), expected, `${node.type} ${JSON.stringify(node)}`);
  }
});

test('a content Document is valid from its root and a layout may hold content blocks', () => {
  const layout = {
    schema: 'simai.composition.document', schema_version: 1, id: 'layout', profile: 'ui-layout',
    root: { id: 'page', type: 'layout.page', slots: { default: [CASES['content.card'].node, { id: 'o', type: 'content.outlet' }] } },
  };
  assert.deepEqual(validate(layout), { valid: true, diagnostics: [] });
  const twice = structuredClone(layout);
  twice.root.slots.default.push({ id: 'o2', type: 'content.outlet' });
  assert.deepEqual(codes(validate(twice)), ['outlet_duplicate']);
  const asContent = { ...layout, profile: 'structured-content' };
  assert.ok(codes(validate(asContent)).includes('type_profile_unsupported'), 'layout.page is no content root');
});

test('content.outlet draws the page content in a layout, with its assets', async () => {
  const layout = {
    schema: 'simai.composition.document', schema_version: 1, id: 'layout', profile: 'ui-layout',
    root: { id: 'regions', type: 'layout.regions', slots: { regions: [
      { id: 'top', type: 'layout.region', props: { name: 'top', landmark: 'banner' }, slots: { default: [p('brand', 'Brand')] } },
      { id: 'main', type: 'layout.region', props: { name: 'main', landmark: 'main' }, slots: { default: [{ id: 'outlet', type: 'content.outlet' }] } },
    ] } },
  };
  const content = documentOf(CASES['content.figure'].node);
  const result = await render(layout, { content });
  assert.deepEqual(result.diagnostics, []);
  assert.match(result.html, /<main class="sf-composition-region"[^>]*><div data-sf-outlet="" data-sf-composition-id="outlet"><article data-sf-composition-id="root"><figure class="sf-figure /u);
  assert.ok(result.assets.includes('component/figure'), 'the page content brings its assets');
  const empty = await render(layout);
  assert.match(empty.html, /<div data-sf-outlet="" data-sf-composition-id="outlet"><\/div>/u);
  const wrong = await render(layout, { content: layout });
  assert.deepEqual(wrong.diagnostics.map(({ code }) => code), ['outlet_content_invalid']);
  const bad = await render(layout, { content: documentOf({ id: 'f', type: 'content.figure', data: { src: 'javascript:x', alt: '' } }) });
  assert.deepEqual(bad.diagnostics.map(({ code, path }) => `${code} ${path}`), ['unsafe_url $.content.root.slots.default[0].data.src']);
  assert.match(bad.html, /<div data-sf-outlet="" data-sf-composition-id="outlet"><\/div>/u, 'invalid content draws nothing');
});

test('diagram and math draw through a renderer the host registers, and report its absence', async () => {
  const document = documentOf(
    { id: 'dg', type: 'content.diagram', data: { source: 'graph LR\n A --> B' }, props: { title: 'Flow' } },
    { id: 'mt', type: 'content.math', data: { source: 'e^{i\\pi} + 1 = 0' }, props: { label: 'Euler' } },
  );
  assert.deepEqual(validate(document), { valid: true, diagnostics: [] });
  const bare = await render(document);
  assert.deepEqual(bare.diagnostics.map(({ code, path }) => `${code} ${path}`), ['renderer_unavailable node:dg', 'renderer_unavailable node:mt']);
  assert.deepEqual(bare.assets, ['composition/diagram', 'composition/math'], 'the host learns which assets to load');
  const registry = extendRegistry([], {
    'content.diagram': ({ node }) => `<figure data-engine="${node.props.engine ?? 'mermaid'}">${node.data.source.length}</figure>`,
    'content.math': ({ node }) => `<div role="math" aria-label="${node.props.label}"></div>`,
  });
  const hosted = await render(document, { registry });
  assert.deepEqual(hosted.diagnostics, []);
  assert.equal(inner(hosted.html), '<figure data-engine="mermaid">17</figure><div role="math" aria-label="Euler"></div>');
});

test('the content.file icon table is exported from file-size.mjs, frozen, and the renderer reads it', async () => {
  assert.ok(Object.isFrozen(FILE_ICONS) && FILE_ICONS.every((entry) => Object.isFrozen(entry)));
  assert.deepEqual(FILE_ICONS.map(([, icon]) => icon), ['picture_as_pdf', 'image', 'movie', 'audio_file', 'folder_zip', 'table_chart', 'slideshow', 'description']);
  assert.equal(fileIcon(undefined), 'download');
  assert.equal(fileIcon('application/x-unknown'), 'download');
  assert.equal(fileIcon('application/vnd.openxmlformats-officedocument.presentationml.presentation'), 'slideshow');
  const source = await readFile(new URL('../src/core/js/composition/index.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /FILE_ICONS/u, 'the renderer keeps no copy of the table');
});

test('content.file reads its size in the Document\'s language and its icon from the media type', async () => {
  const file = (data) => ({ id: 'fl', type: 'content.file', data: { href: '/a', ...data } });
  const drawn = async (data, locale) => {
    const { html, diagnostics } = await render({ ...documentOf(file(data)), ...(locale ? { locale } : {}) });
    assert.deepEqual(diagnostics, []);
    return { icon: html.match(/aria-hidden="true">([^<]*)</u)[1], size: html.match(/file-size">([^<]*)</u)?.[1] ?? null, name: html.match(/file-name">([^<]*)</u)[1] };
  };
  assert.deepEqual(await drawn({ size: 0 }), { icon: 'download', size: '0 B', name: 'a' });
  assert.deepEqual(await drawn({ size: 2048, mime: 'image/png' }), { icon: 'image', size: '2 KB', name: 'a' });
  assert.deepEqual(await drawn({ size: 1468006, mime: 'text/csv' }, 'ru'), { icon: 'table_chart', size: '1,4 МБ', name: 'a' });
  assert.deepEqual(await drawn({ size: 5 * 1024 ** 3, mime: 'video/mp4' }, 'ru-RU'), { icon: 'movie', size: '5 ГБ', name: 'a' });
  assert.deepEqual(await drawn({ size: 1536, mime: 'audio/mpeg' }, 'de'), { icon: 'audio_file', size: '1,5 KB', name: 'a' });
  assert.deepEqual(await drawn({ mime: 'application/x-unknown' }), { icon: 'download', size: null, name: 'a' });
  const assets = (await render(documentOf(file({})))).assets;
  assert.deepEqual(assets, ['component/download-file']);
});

test('the fixture Document holding every type validates', async () => {
  const fixture = JSON.parse(await readFile(new URL('./fixtures/composition/structured-content.json', import.meta.url), 'utf8'));
  assert.deepEqual(validate(fixture), { valid: true, diagnostics: [] });
  const used = new Set();
  const visit = (node) => { used.add(node.type); Object.values(node.slots || {}).flat().forEach(visit); };
  visit(fixture.root);
  for (const type of FIRST_EDITION.filter((entry) => entry !== 'content.outlet')) assert.ok(used.has(type), type);
});

test('editor manifests bind each parameterised type and map every field to one kind', () => {
  const registry = createRegistry();
  const withEditor = ['content.paragraph', 'content.heading', 'content.quote', 'content.list', 'content.list-item', 'content.code', 'content.table', 'content.figure', 'content.alert', 'content.details', 'content.tabs', 'content.tab', 'content.steps', 'content.step', 'content.grid', 'content.card', 'content.media', 'content.file', 'content.diagram', 'content.math'];
  for (const type of withEditor) {
    const manifest = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === type);
    assert.ok(manifest, type);
    // Since the block standard F5 the conversions name registered targets and no block warns of too few quick fields.
    assert.deepEqual(validateEditorManifest(manifest, registry.types.get(type), { types: registry.types }), { valid: true, diagnostics: [], warnings: [] }, type);
    assert.deepEqual(validateFieldKinds(manifest), [], type);
    for (const field of manifest.fields) assert.ok(resolveFieldKind(field), `${type}.${field.key}`);
  }
  const alert = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.alert');
  // Since core.runtime 1.97.0 its title is typed in place, first.
  assert.deepEqual(alert.fields.map(({ key, choices, default: value }) => [key, choices, value]), [
    ['title', undefined, undefined],
    ['status', ['neutral', 'info', 'success', 'warning', 'error'], 'neutral'],
    ['appearance', ['default', 'outlined', 'flat'], 'default'],
  ], 'the alert speaks sf-alert\'s words');
  const file = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.file');
  assert.deepEqual(file.fields.map(({ key, plane, constraints }) => [key, plane, constraints.max_length]), [['label', 'data', 300], ['href', 'data', 2048]], 'the file names its label and its address');
  // core.runtime 1.88.0 (ui-editor 1.12.0 usability pass): the addresses a host
  // may fill from its media say so, as a picture's src does; the label does not.
  const formats = Object.fromEntries(['content.figure', 'content.media', 'content.file'].map((type) => [type,
    BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === type).fields.filter((entry) => entry.property.format).map((entry) => `${entry.key}:${entry.property.format}`)]));
  assert.deepEqual(formats, { 'content.figure': ['src:media'], 'content.media': ['src:media'], 'content.file': ['href:media'] });
  assert.equal(resolveFieldKind(file.fields.find((entry) => entry.key === 'href')).kind, 'text', 'the kind is read from type and version alone');
  // A form drawn from the manifest alone sets every field the type requires
  // (simai/ui-source#64): figure and media name their src.
  for (const type of ['content.figure', 'content.media']) {
    const manifest = BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === type);
    const src = manifest.fields.find((entry) => entry.key === 'src');
    assert.deepEqual([src.plane, src.target, resolveFieldKind(src).kind, src.constraints.max_length], ['data', 'src', 'text', 2048], type);
    const required = registry.types.get(type).data_schema.required || [];
    const offered = new Set(manifest.fields.filter((entry) => entry.plane === 'data').map((entry) => entry.target));
    for (const key of required) assert.ok(offered.has(key), `${type} offers data.${key}`);
  }
  // content.list-item has one field since core.runtime 1.81.0: its text, edited in place (the block standard).
  // content.quote has a manifest without fields since 1.84.0: it declares its conversions (F5).
  assert.deepEqual(BUILTIN_EDITOR_MANIFESTS.find((entry) => entry.type === 'content.quote').fields, []);
  // content.step has a manifest since core.runtime 1.97.0: its title in place and its kind.
  for (const type of ['content.document', 'content.divider', 'content.html', 'content.outlet']) {
    assert.equal(BUILTIN_EDITOR_MANIFESTS.some((entry) => entry.type === type), false, `${type} has no parameters`);
  }
});

test('every class a renderer writes is a SIMAI Framework class: a utility rule or a component sheet', async () => {
  const { readFileSync, readdirSync, existsSync } = await import('node:fs');
  const vm = await import('node:vm');
  const root = new URL('../', import.meta.url);
  const SF = { RuleLoader: {} };
  for (const name of readdirSync(new URL('src/utility/', root))) {
    for (const variant of ['default', 'md', 'lg']) {
      const file = new URL(`src/utility/${name}/${variant}/rule.js`, root);
      if (existsSync(file)) vm.runInNewContext(readFileSync(file, 'utf8'), { SF, RegExp });
    }
  }
  const utilities = Object.values(SF.RuleLoader).filter((rule) => rule instanceof RegExp);
  const sheets = (folder) => readdirSync(new URL(`src/component/${folder}/scss/`, root)).map((file) => readFileSync(new URL(`src/component/${folder}/scss/${file}`, root), 'utf8')).join('\n');
  const componentSheets = ['alerts', 'card', 'contentDivider', 'download-file', 'figure', 'procedure', 'tabs', 'buttons', 'icons'].map(sheets).join('\n') + ['highlight/js/index.js', 'tabs/js/_tabs.js'].map((file) => readFileSync(new URL(`src/component/${file}`, root), 'utf8')).join('\n');
  const fixture = JSON.parse(await readFile(new URL('./fixtures/composition/structured-content.json', import.meta.url), 'utf8'));
  const documents = [fixture, ...Object.values(CASES).map(({ node }) => documentOf(node))];
  const classes = new Set();
  for (const document of documents) {
    const { html } = await render(document, { registry: extendRegistry([], { 'content.diagram': () => '', 'content.math': () => '' }) });
    for (const [, list] of html.matchAll(/class="([^"]*)"/gu)) for (const name of list.split(/\s+/u)) if (name) classes.add(name);
  }
  for (const name of classes) {
    if (/^language-/u.test(name)) continue;
    if (name.startsWith('sf-') || name === 'selected') {
      if (name !== 'selected') assert.ok(componentSheets.includes(name.replace('/', '\\/')) || componentSheets.includes(name), `${name} is drawn by a component sheet`);
      continue;
    }
    assert.ok(utilities.some((rule) => rule.test(name)), `${name} names a utility rule`);
  }
});

test('render takes a host source resolver: a stored picture name draws from a blob: address (simai/ui-source#71)', async () => {
  const stored = documentOf(
    { id: 'f', type: 'content.figure', data: { src: 'media:42', alt: 'Kept' } },
    { id: 'm', type: 'content.media', data: { src: 'media:7', alt: '' }, slots: { default: [p('mt', 'Text')] } },
  );
  // A stored name is the Document port's media reference: valid without a
  // resolver (render draws its placeholder, below); a blob: address is not.
  assert.deepEqual(codes(validate(stored)), []);
  const blob = documentOf({ id: 'f', type: 'content.figure', data: { src: 'blob:https://editor.test/1b2c', alt: '' } });
  assert.deepEqual(codes(await render(blob)), ['unsafe_url']);
  // With one, the stored name is the host's and the answer is drawn.
  const asked = [];
  const resolveSource = async (src, { node }) => {
    asked.push(`${node.id} ${src}`);
    return `blob:https://editor.test/${src.slice('media:'.length)}`;
  };
  const drawn = await render(stored, { resolveSource });
  assert.deepEqual(drawn.diagnostics, []);
  assert.deepEqual(asked, ['f media:42', 'm media:7']);
  assert.match(drawn.html, /<img src="blob:https:\/\/editor\.test\/42" alt="Kept"/u);
  assert.match(drawn.html, /<img src="blob:https:\/\/editor\.test\/7" alt=""/u);
  // An ordinary address passes through a resolver unchanged.
  const plain = await render(documentOf({ id: 'f', type: 'content.figure', data: { src: './a.png', alt: '' } }), { resolveSource: (src) => src });
  assert.deepEqual(plain.diagnostics, []);
  assert.match(plain.html, /<img src="\.\/a\.png"/u);
  // The answer is held to the URL rule: a script address draws nothing.
  for (const answer of ['javascript:alert(1)', 'data:text/html,x', '//evil.test/a.png', 'blob:null/1', undefined]) {
    const refused = await render(stored, { resolveSource: () => answer });
    assert.deepEqual(refused.diagnostics.map(({ code, path }) => `${code} ${path}`), ['unsafe_url node:f.data.src', 'unsafe_url node:m.data.src'], String(answer));
    assert.doesNotMatch(refused.html, /<img/u, String(answer));
  }
  // It reaches a layout's page content too.
  const layout = {
    schema: 'simai.composition.document', schema_version: 1, id: 'layout', profile: 'ui-layout',
    root: { id: 'regions', type: 'layout.regions', slots: { regions: [
      { id: 'main', type: 'layout.region', props: { name: 'main', landmark: 'main' }, slots: { default: [{ id: 'outlet', type: 'content.outlet' }] } },
    ] } },
  };
  const page = await render(layout, { content: stored, resolveSource });
  assert.deepEqual(page.diagnostics, []);
  assert.match(page.html, /blob:https:\/\/editor\.test\/42/u);
});

// simai.document-port keeps a media reference (media:<id>) in a picture's src
// and a file's href; ui-editor msg-05617659 (2026-11-26): render refused the
// whole page for one. The render option media(ref) gives the address before
// the URL check; without it the block draws its placeholder.
test('render takes the media option: a media:<id> picture or file draws from the host\'s address, or a placeholder without it', async () => {
  const stored = documentOf(
    { id: 'f', type: 'content.figure', data: { src: 'media:42', alt: 'Kept', caption: [text('Cap')] }, props: { ratio: '4/3' } },
    { id: 'm', type: 'content.media', data: { src: 'media:7', alt: '' }, props: { side: 'left' }, slots: { default: [p('mt', 'Text')] } },
    { id: 'x', type: 'content.file', data: { href: 'media:9', label: 'Report.pdf', mime: 'application/pdf' } },
    { id: 'y', type: 'content.file', data: { href: 'media:10' } },
    { id: 'a', type: 'content.figure', data: { src: './a.png', alt: '' } },
  );
  assert.deepEqual(validate(stored).diagnostics, [], 'a media reference is valid');
  // Not a reference: an empty id, a space, markup characters.
  for (const src of ['media:', 'media: 1', 'media:"x', 'media:<b>']) {
    assert.deepEqual(codes(validate(documentOf({ id: 'f', type: 'content.figure', data: { src, alt: '' } }))), ['unsafe_url'], src);
  }
  // 1. With the option: asked once per reference, with the field, before the URL check.
  const asked = [];
  const media = async (ref, { node, field }) => {
    asked.push(`${node.id} ${field} ${ref}`);
    return `/media/${ref.slice('media:'.length)}`;
  };
  const drawn = await render(stored, { media });
  assert.deepEqual(drawn.diagnostics, []);
  assert.deepEqual(asked, ['f src media:42', 'm src media:7', 'x href media:9', 'y href media:10']);
  assert.match(drawn.html, /<figure class="sf-figure sf-figure--ratio-4x3" data-sf-composition-id="f"><div class="sf-figure-media"><img src="\/media\/42" alt="Kept"/u);
  assert.match(drawn.html, /<img src="\/media\/7" alt=""/u);
  assert.match(drawn.html, /<a class="sf-download-file" href="\/media\/9" download type="application\/pdf" data-sf-composition-id="x">/u);
  assert.match(drawn.html, /<a class="sf-download-file" href="\/media\/10" download data-sf-composition-id="y">.*>10<\/span>/u);
  assert.match(drawn.html, /<img src="\.\/a\.png"/u, 'an address is not a reference: drawn as it is');
  assert.doesNotMatch(drawn.html, /media:|data-sf-media-unresolved/u);
  // The answer is held to the URL rule: an unsafe one draws nothing and is reported.
  for (const answer of ['javascript:alert(1)', 'data:text/html,x', '//evil.test/a.png', 'media:42']) {
    const refused = await render(stored, { media: () => answer });
    assert.deepEqual(refused.diagnostics.map(({ code, path }) => `${code} ${path}`), ['unsafe_url node:f.data.src', 'unsafe_url node:m.data.src', 'unsafe_url node:x.data.href', 'unsafe_url node:y.data.href'], answer);
    assert.doesNotMatch(refused.html, /<img src="(?!\.\/a)|sf-download-file/u, answer);
  }
  // 2. Without it (or with no address for one): the page is drawn, each
  // reference as its placeholder, one media_unresolved per block.
  for (const context of [{}, { media: () => null }, { media: async () => '' }]) {
    const placeholder = await render(stored, context);
    assert.deepEqual(placeholder.diagnostics.map(({ code, path, reference }) => `${code} ${path} ${reference}`), [
      'media_unresolved node:f.data.src media:42', 'media_unresolved node:m.data.src media:7',
      'media_unresolved node:x.data.href media:9', 'media_unresolved node:y.data.href media:10',
    ]);
    const body = inner(placeholder.html);
    assert.ok(body.startsWith('<figure class="sf-figure sf-figure--ratio-4x3" data-sf-media-unresolved="media:42" data-sf-composition-id="f"><div class="sf-figure-media" role="img" aria-label="Kept"></div><figcaption class="sf-figure-caption">Cap</figcaption></figure>'), body);
    assert.match(body, /<div class="grid grid-col-1 md:grid-col-2 gap-3 items-cross-center" data-sf-composition-id="m"><figure class="sf-figure sf-figure--ratio-16x9" data-sf-media-unresolved="media:7"><div class="sf-figure-media" aria-hidden="true"><\/div><\/figure><div class="min-w-0"><p data-sf-composition-id="mt">Text<\/p><\/div><\/div>/u);
    assert.match(body, /<span class="sf-download-file" aria-disabled="true" data-sf-media-unresolved="media:9" data-sf-composition-id="x">.*picture_as_pdf.*>Report\.pdf<\/span>/u);
    // A file without a label prints nothing on a page (core.runtime 1.88.0): never its reference, no element.
    assert.doesNotMatch(body, /data-sf-composition-id="y"/u);
    assert.doesNotMatch(body, />media:/u, 'a reference is never a word on the page');
    assert.doesNotMatch(body, /<img src="media:|href="media:/u, 'a reference is never drawn as an address');
    assert.match(body, /<img src="\.\/a\.png"/u);
  }
  // The option wins over resolveSource for a reference; resolveSource still draws an address.
  const both = await render(stored, { media, resolveSource: (src) => (src.startsWith('media:') ? 'https://wrong.test/x.png' : src) });
  assert.deepEqual(both.diagnostics, []);
  assert.doesNotMatch(both.html, /wrong\.test/u);
  // resolveSource alone keeps answering pictures, as before; a file reference has no resolver then.
  const source = await render(stored, { resolveSource: (src) => `blob:https://editor.test/${src.slice('media:'.length)}` });
  assert.deepEqual(source.diagnostics.map(({ code, path }) => `${code} ${path}`), ['media_unresolved node:x.data.href', 'media_unresolved node:y.data.href']);
  assert.match(source.html, /<img src="blob:https:\/\/editor\.test\/42"/u);
});
