// sf-upgrade rewrites an old name only where its place in markup says it is
// one (2026-12-30). A check on content a site keeps found that the tool, which
// then matched names by spelling, rewrote words in texts, addresses and JSON
// keys, turned the element <sf-change> into <change> and left </sf-datepicker>
// behind its renamed opening tag. The thirteen samples of that check are here
// as they were, with what the tool must make of each. A word the journal holds
// in stored data alone -- the look link, a badge's danger, the label of a stored
// document -- leaves the markup and stays in a JSON file (2026-12-30).
import assert from 'node:assert/strict';
import test from 'node:test';
import {existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileIndex, piecesOf, requiredWords} from '../scripts/sf-upgrade-index.mjs';

const root = resolve(import.meta.dirname, '..');
// SF_UPGRADE names another copy of the tool, to see these tests fail on it.
const tool = process.env.SF_UPGRADE || resolve(root, 'scripts/sf-upgrade.mjs');

const journal = JSON.parse(readFileSync(resolve(root, 'contracts/changes/journal.json'), 'utf8'));

// Writes the files, reports, applies, applies again.
function upgrade(files) {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-places-'));
  const run = (...flags) => {
    const result = spawnSync(process.execPath, [tool, project, '--json', ...flags], {encoding: 'utf8', maxBuffer: 1 << 28});
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  };
  const now = () => Object.fromEntries(Object.keys(files).map((name) => [name, readFileSync(join(project, name), 'utf8')]));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(project, name)), {recursive: true});
      writeFileSync(join(project, name), text);
    }
    const report = run();
    assert.deepEqual(now(), files, 'a report writes nothing');
    run('--apply', '--without-pair');
    const after = now();
    const second = run('--apply', '--without-pair');
    assert.deepEqual(now(), after, 'a second run changes nothing');
    assert.equal(second.summary.mechanical, 0, 'and finds nothing left to rewrite');
    return {report, after, left: (name, from) => second.findings.filter((row) => row.file === name && row.from === from).length};
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
}

const block = `<section class="bg-surface-0 p-left-1 sf-card">
  <sf-button type="primary" icon-left="add" class="tightness-low">Order</sf-button>
  <sf-button appearance="link">More</sf-button>
  <sf-alert status="danger">Café offline</sf-alert>
  <sf-datepicker input-size="1/2"></sf-datepicker>
  <sf-close></sf-close>
  <p style="color: var(--sf-on-surface-muted)">The scrollbar on the right</p>
</section>`;
const blockAfter = `<section class="bg-surface-0 p-inline-start-1 sf-card">
  <sf-button appearance="primary" icon-start="add" class="spacing-compact">Order</sf-button>
  <sf-button appearance="link">More</sf-button>
  <sf-alert status="error">Café offline</sf-alert>
  <sf-input-date size="1/2"></sf-input-date>
  <sf-button-close></sf-button-close>
  <p style="color: var(--sf-on-surface-muted)">The scrollbar on the right</p>
</section>`;
const ascii = (text) => text.replace(/[\u0080-\uffff]/gu, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
// As PHP's json_encode writes by itself: one line, \/ and \uXXXX.
const php = (html) => `${ascii(JSON.stringify({id: 13, content: html})).replaceAll('/', '\\/').slice(0, -1)},"price":1.50}`;
// As it writes with JSON_HEX_TAG, JSON_HEX_QUOT, JSON_HEX_AMP and JSON_HEX_APOS.
const hex = (html) => ascii(JSON.stringify({id: 14, content: html}).replaceAll('\\"', '\\u0022').replace(/[<>&']/gu, (char) => `\\u00${char.charCodeAt(0).toString(16).toUpperCase()}`));
const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`;
const same = (text) => [text, text];

const samples = {
  '01-block.html': [`${block}\n`, `${blockAfter.replace('"link"', '"ghost"')}\n`],
  '02-block-quotes.json': [pretty({html: block}), pretty({html: blockAfter})],
  '03-block-php.json': [php(block), php(blockAfter)],
  '04-block-hex.json': same(hex(block)),
  '05-view-settings.json': [
    pretty({component: 'sf-data-view', columns: [{control: 'sf-datepicker', class: 'sf-button--link p-left-1'}, {template: '<sf-badge type="tonal" status="danger">{value}</sf-badge>'}], style: {'--sf-disable': '#ccc'}, scrollbar: true, type: 'string'}),
    pretty({component: 'sf-data-view', columns: [{control: 'sf-datepicker', class: 'sf-button--ghost p-inline-start-1'}, {template: '<sf-badge appearance="tonal" status="danger">{value}</sf-badge>'}], style: {'--sf-disable': '#ccc'}, scrollbar: true, type: 'string'})],
  '06-document-old-format.json': [
    pretty({schema: 'simai.composition.document.v1', revision: 7, blocks: [{type: 'button', props: {type: 'primary'}}, {type: 'html', value: '<sf-table></sf-table>'}], effect: {schema: 'simai.effect.v1'}}),
    pretty({schema: 'simai.composition.document.v1', revision: 7, blocks: [{type: 'button', props: {type: 'primary'}}, {type: 'html', value: '<sf-view-table></sf-view-table>'}], effect: {schema: 'simai.effect.v1'}})],
  '07-plain-words.json': same(pretty({title: 'How to hide the scrollbar', text: 'Say ease-in, ring-3, justify-start, bg-left. The class sf-button--link is gone; danger and link are words. If a < b and c > d.', slug: 'scrollbar', tags: ['ring-3', 'sf-close']})),
  '08-article-about-code.json': [
    pretty({html: '<h2 title="scrollbar and ring-3">The scrollbar</h2><p>Write <code>&lt;sf-close&gt;</code> or ease-in, class sf-button--link.</p><!-- scrollbar --><a href="/docs/scrollbar" class="ring-3 scrollbar">next</a>'}),
    pretty({html: '<h2 title="scrollbar and ring-3">The scrollbar</h2><p>Write <code>&lt;sf-close&gt;</code> or ease-in, class sf-button--link.</p><!-- scrollbar --><a href="/docs/scrollbar" class="ring-2 sf-scrollbar">next</a>'})],
  '09-json-in-json.json': [JSON.stringify({page: 5, data: JSON.stringify({items: [{html: block}]})}), JSON.stringify({page: 5, data: JSON.stringify({items: [{html: blockAfter}]})})],
  '10-already-new.json': same(pretty({html: '<sf-change from="1" to="2"></sf-change><sf-button appearance="ghost" status="danger">Delete</sf-button><sf-button-close></sf-button-close><sf-input-date size="1/2"></sf-input-date>'})),
  '11-document-one-line.json': [
    JSON.stringify({schema: 'simai.composition.document.v1', blocks: [{html: '<sf-table></sf-table>'}]}).replaceAll('/', '\\/'),
    JSON.stringify({schema: 'simai.composition.document.v1', blocks: [{html: '<sf-view-table></sf-view-table>'}]}).replaceAll('/', '\\/')],
  '12-hard-markup.html': [
    `<style>.sf-button--link{color:var(--sf-disable)} sf-close{margin:0} a::-webkit-scrollbar{width:1.5rem}</style>
<sf-alert text="Any type of file > 5" title="scrollbar" type="danger" variant='tonal'></sf-alert>
<sf-button type=primary label="a > b" icon-left='add' appearance="link"/><SF-Close></SF-Close>
<sf-badge type="tonal" appearance="outline">x</sf-badge>
<script>document.querySelector('sf-close').addEventListener('sf-datepicker-change', f); // scrollbar</script>
<pre>type="primary" ring-3</pre><div class='md:start-start ring-3
 w-1/1 d1' data-root-class="scrollbar">&lt;sf-close&gt; bg-surface-0</div>
`,
    `<style>.sf-button--ghost{color:var(--sf-disable)} sf-button-close{margin:0} a::-webkit-scrollbar{width:1.5rem}</style>
<sf-alert text="Any type of file > 5" title="scrollbar" status="error" appearance='tonal'></sf-alert>
<sf-button label="a > b" icon-start='add' appearance="ghost"/><sf-button-close></sf-button-close>
<sf-badge appearance="outline">x</sf-badge>
<script>document.querySelector('sf-close').addEventListener('change', f); // scrollbar</script>
<pre>type="primary" ring-3</pre><div class='md:start-start ring-2
 w-1/1 d1' data-root-class="scrollbar">&lt;sf-close&gt; bg-surface-0</div>
`],
  '13-settings-key.json': same(pretty({'sf-table': {columns: [{key: 'date', width: 120}]}, 'sf-table:orders': {per_page: 25}, store: 'sf-table'})),
};

for (const [name, [before, after]] of Object.entries(samples)) {
  test(`sf-upgrade, saved content: ${name}`, () => {
    const result = upgrade({[name]: before});
    assert.equal(result.after[name], after);
    // HTML the tool cannot read is said to be there, not passed over.
    assert.deepEqual(result.report.notices ?? [], name === '04-block-hex.json' ? [{file: name, strings: 1}] : []);
  });
}

test('sf-upgrade: a word outside its place is reported for a person', () => {
  const {left} = upgrade({'words.json': samples['07-plain-words.json'][0], 'page.html': samples['12-hard-markup.html'][0]});
  assert.equal(left('words.json', 'scrollbar'), 2, 'the title and the address');
  assert.equal(left('words.json', 'sf-button--link'), 1);
  assert.ok(left('page.html', 'scrollbar') >= 3, 'a title, a root class, a comment');
  assert.ok(left('page.html', 'sf-close') >= 1, 'the string in the script');
});

/* What today's elements are and take is never an old name, whatever a record
   lists: <sf-change> is an element beside the retired event sf-change, and
   danger is current on sf-confirm while it is the former error elsewhere. */
test('sf-upgrade: a current element with any of its current values stays as it is', () => {
  // A manifest still lists the names in compat; those the journal names on this
  // element, and they move.
  const retired = new Set(journal.records.flatMap(({kind, items}) => items.map((item) => [kind, item.component, item.attribute || '', item.from].join(' '))));
  const lines = ['<sf-gallery root-class="x"></sf-gallery>'];
  for (const name of readdirSync(resolve(root, 'src/smart'))) {
    const path = resolve(root, 'src/smart', name, 'smart.manifest.json');
    if (!existsSync(path)) continue;
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    const tag = manifest.custom_element?.tag || manifest.custom_element;
    if (typeof tag !== 'string') continue;
    lines.push(`<${tag}></${tag}>`);
    for (const [attribute, {enum: values}] of Object.entries(manifest.inputs?.properties || {})) {
      if (retired.has(`attribute ${tag}  ${attribute}`)) continue;
      lines.push(`<${tag} ${attribute}="x"></${tag}>`);
      for (const value of values || []) if (!retired.has(`value ${tag} ${attribute} ${value}`) && !retired.has(`value ${tag}  ${attribute}="${value}"`)) lines.push(`<${tag} ${attribute}="${value}"></${tag}>`);
    }
  }
  assert.ok(lines.length > 500, `${lines.length} lines`);
  const page = `${lines.join('\n')}\n`;
  const {after} = upgrade({'page.html': page});
  assert.deepEqual(after['page.html'].split('\n').map((line, index) => (line === lines[index] || index >= lines.length ? null : `${lines[index]} -> ${line}`)).filter(Boolean), []);
});

/* And what is sure stays rewritten: every rename the journal calls mechanical,
   written once in its own place. */
test('sf-upgrade: every mechanical rename is still made in its place', () => {
  const lines = [];
  for (const {kind, rewrite, items} of journal.records) {
    if (!/^rename-/u.test(rewrite)) continue;
    for (const {component, attribute, from, to, match, held} of items) {
      if (match || held || !to || /[\s,]/u.test(to) || !/^[^\s,=]+$/u.test(from)) continue;
      const tag = component?.startsWith('sf-') ? component : 'sf-alert';
      const line = {
        attribute: `<${tag} ${from}="x"></${tag}>`,
        value: !attribute || (component && !component.startsWith('sf-')) ? null : `<${tag} ${attribute}="${from}"></${tag}>`,
        class: `<i class="x ${from} y"></i>`,
        utility: from.includes('*') ? `<i class="x md:${from.replace('*', '1/2')} y"></i>` : null,
        tag: to === component ? `<${from}></${from}>` : null,
        event: `<script>document.querySelector('${tag}').addEventListener('${from}', f)</script>`,
      }[kind];
      if (line) lines.push(line);
    }
  }
  assert.ok(lines.length > 400, `${lines.length} lines`);
  const {after} = upgrade({'page.html': `${lines.join('\n')}\n`});
  const kept = after['page.html'].split('\n').filter((line) => line && lines.includes(line));
  // lightbox-class, its new name, was retired since; root-class is current.
  assert.deepEqual(kept, ['<sf-gallery root-class="x"></sf-gallery>']);
});

test('sf-upgrade: an element\'s two tags move together or not at all', () => {
  const files = {
    // Opened here, closed in another file.
    'head.php': '<sf-close class="x">\n',
    'tail.php': '</sf-close>\n',
    // Two openings for one closing.
    'either.blade.php': '@if ($a)\n<sf-close a>\n@else\n<sf-close b>\n@endif\n</sf-close>\n',
    // A comment names the element; the pair below it is whole.
    'spoken.js': "// draws <sf-close> beside the title\nconst html = '<sf-close></sf-close>';\n",
    'guide.md': 'Use `<sf-close>` for it:\n\n```html\n<sf-close></sf-close>\n```\n',
    'joined.js': "const html = '<sf-close' + attributes + '>' + '<\\/sf-close>';\n",
    'page.vue': '<template><sf-close :size="x"/></template>\n',
  };
  const {after, left} = upgrade(files);
  assert.equal(after['head.php'], files['head.php']);
  assert.equal(after['tail.php'], files['tail.php']);
  assert.equal(after['either.blade.php'], files['either.blade.php']);
  assert.equal(left('head.php', 'sf-close'), 1);
  assert.equal(left('tail.php', 'sf-close'), 1);
  assert.equal(left('either.blade.php', 'sf-close'), 3);
  assert.equal(after['spoken.js'], "// draws <sf-close> beside the title\nconst html = '<sf-button-close></sf-button-close>';\n");
  assert.equal(after['guide.md'], 'Use `<sf-close>` for it:\n\n```html\n<sf-button-close></sf-button-close>\n```\n');
  assert.equal(after['joined.js'], "const html = '<sf-button-close' + attributes + '>' + '<\\/sf-button-close>';\n");
  assert.equal(after['page.vue'], '<template><sf-button-close :size="x"/></template>\n');
});

test('sf-upgrade: a class is rewritten in class lists and selectors only', () => {
  const script = `el.className = 'ring-3 x';
el.classList.add('ring-3', on ? 'scrollbar' : 'y');
el.setAttribute('class', 'ring-3');
const a = <div className="ring-3" />;
const b = <div className={open ? 'ring-3' : ''} />;
const c = \`<i class="ring-3 \${wide ? 'scrollbar' : ''}"></i>\`;
document.querySelector('.scrollbar').remove();
h('div', {class: 'scrollbar'});
import bar from './scrollbar.js';
const label = 'scrollbar';
const kind = {scrollbar: true};
if (name === 'ring-3') go();
const d = '<i class="ring-3 ' + scrollbar + '"></i>';
const e = <div className={styles['ring-3']} />;
`;
  const blade = `<div class="ring-3 {{ $a == 'scrollbar' ? 'scrollbar' : '' }} {{ $scrollbar }}"></div>
<div @class(['ring-3', 'scrollbar' => $on])></div>
<div :class="{'ring-3': scrollbar}"></div>
<?php $options = ['class' => 'ring-3', 'name' => 'scrollbar'];
`;
  const sheet = `/* scrollbar */
.scrollbar, .md\\:ring-3:hover > a::-webkit-scrollbar { background: url(/i/.scrollbar.svg); transition: scrollbar; }
@media (width > 1rem) { .m-left-1\\/2 { content: ".scrollbar"; } }
`;
  const {after} = upgrade({'a.jsx': script, 'b.blade.php': blade, 'c.css': sheet});
  assert.equal(after['a.jsx'], `el.className = 'ring-2 x';
el.classList.add('ring-2', on ? 'sf-scrollbar' : 'y');
el.setAttribute('class', 'ring-2');
const a = <div className="ring-2" />;
const b = <div className={open ? 'ring-2' : ''} />;
const c = \`<i class="ring-2 \${wide ? 'sf-scrollbar' : ''}"></i>\`;
document.querySelector('.sf-scrollbar').remove();
h('div', {class: 'sf-scrollbar'});
import bar from './scrollbar.js';
const label = 'scrollbar';
const kind = {scrollbar: true};
if (name === 'ring-3') go();
const d = '<i class="ring-2 ' + scrollbar + '"></i>';
const e = <div className={styles['ring-3']} />;
`);
  assert.equal(after['b.blade.php'], `<div class="ring-2 {{ $a == 'scrollbar' ? 'sf-scrollbar' : '' }} {{ $scrollbar }}"></div>
<div @class(['ring-2', 'sf-scrollbar' => $on])></div>
<div :class="{'ring-2': scrollbar}"></div>
<?php $options = ['class' => 'ring-2', 'name' => 'scrollbar'];
`);
  assert.equal(after['c.css'], `/* scrollbar */
.sf-scrollbar, .md\\:ring-2:hover > a::-webkit-scrollbar { background: url(/i/.scrollbar.svg); transition: scrollbar; }
@media (width > 1rem) { .m-inline-start-1\\/2 { content: ".scrollbar"; } }
`);
});

test('sf-upgrade: an attribute is rewritten on its own element only', () => {
  const page = `<sf-button text="Any type = file" type="primary"></sf-button>
<input type="text" icon-left="x">
<sf-button {{ $attributes->merge(['type' => 'a']) }} icon-left="add" @if($a > 1) disabled @endif></sf-button>
<sf-button type="primary" appearance="tonal"></sf-button>
<sf-button :icon-left="icon"></sf-button>
`;
  const script = "const a = '<sf-button ' + type + '>';\nconst b = '<sf-button type=\\'primary\\'>';\nconst c = \"<sf-button icon-left=\\\"add\\\">\";\n";
  const {after, left} = upgrade({'page.blade.php': page, 'page.js': script});
  assert.equal(after['page.blade.php'], `<sf-button text="Any type = file" appearance="primary"></sf-button>
<input type="text" icon-left="x">
<sf-button {{ $attributes->merge(['type' => 'a']) }} icon-start="add" @if($a > 1) disabled @endif></sf-button>
<sf-button appearance="tonal"></sf-button>
<sf-button :icon-start="icon"></sf-button>
`);
  assert.equal(after['page.js'], "const a = '<sf-button ' + type + '>';\nconst b = '<sf-button appearance=\\'primary\\'>';\nconst c = \"<sf-button icon-start=\\\"add\\\">\";\n");
  assert.ok(left('page.js', 'type') >= 1, 'a tag put together by a script is for a person');
});

test('sf-upgrade: a string is an event only where a script names one', () => {
  const script = `document.querySelector('sf-close').hidden = true;
gallery.addEventListener('sf-close', a);
document.querySelector('sf-gallery').addEventListener('sf-close', b);
drawer.addEventListener('drawer:after-close', c);
const names = ['drawer:after-close'];
customElements.get('sf-change');
confirm.addEventListener('sf-change', d);
`;
  const {after, left} = upgrade({'page.js': script});
  assert.equal(after['page.js'], `document.querySelector('sf-close').hidden = true;
gallery.addEventListener('sf-close', a);
document.querySelector('sf-gallery').addEventListener('sf-gallery-closed', b);
drawer.addEventListener('sf-drawer-closed', c);
const names = ['drawer:after-close'];
customElements.get('sf-change');
confirm.addEventListener('sf-change', d);
`);
  assert.ok(left('page.js', 'sf-close') >= 2);
  assert.equal(left('page.js', 'drawer:after-close'), 1);
});

/* A portal's tree (2026-12-30): a link left without its target stopped the
   whole run with ENOENT, and links may lead back into the tree or to
   themselves. Each is said once, and everything real is read once. */
test('sf-upgrade: broken and circular links are skipped and named', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-links-'));
  const outside = mkdtempSync(join(tmpdir(), 'sf-upgrade-outside-'));
  try {
    mkdirSync(join(project, 'a/deep'), {recursive: true});
    mkdirSync(join(project, 'b'));
    writeFileSync(join(project, 'a/page.html'), '<sf-close></sf-close>\n');
    writeFileSync(join(project, 'z.html'), '<sf-close></sf-close>\n');
    writeFileSync(join(outside, 'shared.html'), '<sf-close></sf-close>\n');
    symlinkSync('nowhere.html', join(project, 'a/broken.html'));
    symlinkSync('self.html', join(project, 'a/self.html'));
    symlinkSync('../..', join(project, 'a/deep/up'));
    symlinkSync('../b', join(project, 'a/to-b'));
    symlinkSync('../a', join(project, 'b/to-a'));
    symlinkSync(outside, join(project, 'shared'));
    const run = (...flags) => spawnSync(process.execPath, [tool, project, ...flags], {encoding: 'utf8'});
    const result = run('--json');
    assert.equal(result.stderr, '');
    const {findings, skipped} = JSON.parse(result.stdout);
    assert.deepEqual([...new Set(findings.map(({file}) => file))].sort(), ['a/page.html', 'shared/shared.html', 'z.html']);
    assert.deepEqual(Object.fromEntries(skipped.map(({file, reason}) => [file, reason])), {
      'a/broken.html': 'a broken link',
      'a/self.html': 'a link that leads back to itself',
      'a/deep/up': 'a link to a folder that is read already',
      'a/to-b': 'a link to a folder that is read already',
      'b/to-a': 'a link to a folder that is read already',
    });
    assert.equal(run().stdout.match(/^ {2}skipped .*$/gmu).length, 5, 'one line each');
  } finally {
    rmSync(project, {recursive: true, force: true});
    rmSync(outside, {recursive: true, force: true});
  }
});

/* A file is read by the rules whose words it has. The words are taken from the
   journal's own patterns, so nothing a pattern can match may lack them. */
test('sf-upgrade: the words a pattern is looked up by are in all it matches', () => {
  assert.deepEqual(requiredWords(String.raw`(?<=\bclass=["'][^"']*)(?<![\w-])(?:[a-z]+:)*w-1/2(?![\w-])`), ['w-1/2']);
  assert.deepEqual(requiredWords(String.raw`["']simai\.effect\.v1["']`), ['simai.effect.v1']);
  assert.deepEqual(requiredWords(String.raw`\bSF\??\.LazyLoads?\b`), ['.lazyload']);
  assert.deepEqual(requiredWords(String.raw`<[^>]*sf-loader[^>]*\sdata-w=|<[^>]*\sdata-w=[^>]*sf-loader`), ['sf-loader', 'data-w=']);
  assert.deepEqual(requiredWords('abc|def'), []);
  const text = '<SF-Close size="1/2"> Полоса';
  const has = fileIndex(Buffer.from(text));
  for (const word of ['<sf-close', 'size=', '1/2', 'Полоса', 'x']) assert.ok(has(piecesOf([word])), word);
  assert.ok(!has(piecesOf(['sf-button'])));
});

/* A product's copy of a release changes only with a new pair. It is known by
   the description that came with it, whatever its folder is called, and a
   project's own file beside the description is read like any other. */
test('sf-upgrade: a copy of the Framework is named and not read; own code beside it is', () => {
  const old = '<sf-close></sf-close>\n';
  const commit = '87018fb0417e44798c45131c1a679827e6b441eb';
  const files = {
    // A lock names the pair; the folder of its commit is the copy.
    'theme/kit/lock.json': pretty({runtime: 'simai-framework', pair_id: 'ui-87018fb0417e', ui: {commit}, note: 'sf-button--link'}),
    [`theme/kit/bytes/${commit}/smart/tabs/js/tabs.js`]: `html\`${old}\`;\n`,
    'theme/kit/own.html': old,
    'theme/kit/bytes/own.html': old,
    // A lock with the tree it boots from.
    'web/framework.json': pretty({runtime: {runtime: 'simai-framework', pair_id: 'ui-111111111111', ui: {commit: '1'.repeat(40)}, boot: {ui_base: 'ui/files/', css: 'ui/files/core/css/core.css'}}}),
    'web/ui/files/core/css/core.css': 'sf-close { margin: 0; }\n',
    'web/ui/own.css': 'sf-close { margin: 0; }\n',
    // A manifest and a package receipt list what they hold.
    'assets/any/runtime-manifest.json': pretty({root: 'r', source: {provider: 'simai/ui', revision: commit}, files: {'core/a.html': {sha256: '0'}}}),
    'assets/any/r/core/a.html': old,
    'assets/any/r/core/own.html': old,
    'packs/view/receipt.json': pretty({package_source: {repository: 'simai/ui-view', revision: commit}, files: [{path: 'smart/view.js'}]}),
    'packs/view/smart/view.js': `html\`${old}\`;\n`,
    'packs/view/smart/own.js': `html\`${old}\`;\n`,
    // A project that only names a pair, or its own manifest, is no copy.
    'site/pair.lock.json': pretty({runtime: 'simai-framework', pair_id: 'ui-87018fb0417e', ui: {commit}}),
    'site/page.html': old,
    'mine/manifest.json': pretty({source: {provider: 'someone/else'}, files: {'page.html': {}}}),
    'mine/page.html': old,
  };
  const {report, after} = upgrade(files);
  assert.deepEqual(report.copies.map(({folder, files: count}) => `${folder} ${count}`).sort(),
    ['assets/any 1', 'packs/view 1', `theme/kit/bytes/${commit} 1`, 'web/ui/files 1']);
  const own = ['assets/any/r/core/own.html', 'mine/page.html', 'packs/view/smart/own.js', 'site/page.html', 'theme/kit/bytes/own.html', 'theme/kit/own.html', 'web/ui/own.css'];
  assert.deepEqual([...new Set(report.findings.map(({file}) => file))].sort(), own, 'nothing of a copy or of its description is listed');
  assert.deepEqual(Object.keys(files).filter((name) => after[name] !== files[name]).sort(), own);
});

test('sf-upgrade: the report ends with what is automatic, what is in tags and what is a word', () => {
  const project = mkdtempSync(join(tmpdir(), 'sf-upgrade-sum-'));
  try {
    writeFileSync(join(project, 'page.html'), '<sf-close></sf-close><p title="scrollbar" class="bg-surface-0">The scrollbar</p>\n');
    const lines = spawnSync(process.execPath, [tool, project], {encoding: 'utf8'}).stdout.trim().split('\n');
    assert.match(lines.at(-1), /^In all: 2 rewritten by --apply; by hand 2 in tags and attributes, 1 words elsewhere/u);
  } finally {
    rmSync(project, {recursive: true, force: true});
  }
});
