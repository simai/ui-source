import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {
  RICH_TEXT_ELEMENTS,
  parseHtml,
  richTextFromPlainText,
  richTextHref,
  sanitizeRichText,
} from '../src/smart/input-rich/js/rich-text-html.mjs';

// sf-rich-text keeps its value to the HTML subset of Larena's html@1 type:
// p h2 h3 h4 strong em a[href] ul ol li blockquote br, href only https:,
// mailto:, tel: or a /path on the site. These run the cleaner without a DOM
// (parseHtml, the reader a server or a test uses); the browser probe
// tests/browser/rich-text.browser.mjs runs the same vectors through the
// browser's own parser.

const root = new URL('..', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const clean = (html) => sanitizeRichText(html, {document: null});
const editor = (html) => sanitizeRichText(html, {document: null, mode: 'editor'});

// The vectors, shared with the browser probe.
export const VECTORS = JSON.parse(readFileSync(new URL('fixtures/rich-text-vectors.json', import.meta.url), 'utf8'));

test('each element of the subset is kept', () => {
  assert.deepEqual([...RICH_TEXT_ELEMENTS].sort(), ['a', 'blockquote', 'br', 'em', 'h2', 'h3', 'h4', 'li', 'ol', 'p', 'strong', 'ul']);
  assert.equal(clean('<p>a</p>'), '<p>a</p>');
  for (const tag of ['h2', 'h3', 'h4']) assert.equal(clean(`<${tag}>Title</${tag}>`), `<${tag}>Title</${tag}>`);
  assert.equal(clean('<p><strong>b</strong> <em>i</em></p>'), '<p><strong>b</strong> <em>i</em></p>');
  assert.equal(clean('<p><a href="https://simai.io/docs">x</a></p>'), '<p><a href="https://simai.io/docs">x</a></p>');
  assert.equal(clean('<ul><li>a</li><li>b</li></ul>'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(clean('<ol><li>a</li></ol>'), '<ol><li>a</li></ol>');
  assert.equal(clean('<blockquote><p>q</p></blockquote>'), '<blockquote><p>q</p></blockquote>');
  assert.equal(clean('<p>a<br>b</p>'), '<p>a<br>b</p>');
});

test('elements off the subset are unwrapped and their text kept', () => {
  assert.equal(clean('<p>a <span>b</span> <u>c</u> <code>d</code> <s>e</s> <font color="red">f</font></p>'), '<p>a b c d e f</p>');
  assert.equal(clean('<h1>Top</h1><h5>Low</h5><h6>Lower</h6>'), '<p>Top</p><p>Low</p><p>Lower</p>');
  assert.equal(clean('<div>one</div><div>two</div>'), '<p>one</p><p>two</p>');
  assert.equal(clean('<section><article>a</article></section>'), '<p>a</p>');
  assert.equal(clean('<table><tr><td>1</td><td>2</td></tr></table>'), '<p>1</p><p>2</p>');
  assert.equal(clean('<pre>line 1\nline 2</pre>'), '<p>line 1<br>line 2</p>');
  assert.equal(clean('<button>Press</button><label>Name</label>'), '<p>PressName</p>');
  assert.equal(clean('<li>loose</li>'), '<p>loose</p>');
});

test('script, style and other code containers go with their content', () => {
  assert.equal(clean('<p>a<script>alert(1)</script>b</p>'), '<p>ab</p>');
  assert.equal(clean('<style>p{color:red}</style><p>x</p>'), '<p>x</p>');
  assert.equal(clean('<SCRIPT>alert(1)</SCRIPT >x'), '<p>x</p>');
  assert.equal(clean('<template><p>t</p></template><svg><text>s</text></svg><math><mi>m</mi></math>keep'), '<p>keep</p>');
  assert.equal(clean('<iframe src="https://e.com">i</iframe><img src=x onerror=alert(1)><object>o</object>x'), '<p>x</p>');
  assert.equal(clean('<p>x</p><!-- secret -->'), '<p>x</p>');
});

test('every attribute but href on a link is stripped', () => {
  assert.equal(clean('<p class="lead" id="x" style="color:red" onclick="steal()" data-a="1" title="t">a</p>'), '<p>a</p>');
  assert.equal(clean('<a href="https://e.com/" target="_blank" rel="opener" onclick="x()" title="t">x</a>'), '<p><a href="https://e.com/">x</a></p>');
  assert.equal(clean('<strong style="color:red" class="c">b</strong>'), '<p><strong>b</strong></p>');
  assert.equal(clean('<ul type="square"><li value="3" class="x">a</li></ul>'), '<ul><li>a</li></ul>');
});

test('hrefs: https, mailto, tel and a site path are kept; everything else drops the link, not the text', () => {
  const kept = {
    'https://simai.io/docs?q=1#a': 'https://simai.io/docs?q=1#a',
    'HTTPS://SIMAI.IO': 'https://simai.io/',
    'mailto:team@simai.io': 'mailto:team@simai.io',
    'tel:+74951234567': 'tel:+74951234567',
    '/about': '/about',
    '/docs/a?b=1#c': '/docs/a?b=1#c',
    '  /trimmed  ': '/trimmed',
  };
  for (const [href, expected] of Object.entries(kept)) assert.equal(richTextHref(href), expected, href);
  const refused = [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)',
    'java\u0000script:alert(1)', 'data:text/html,<script>alert(1)</script>', 'DATA:image/png;base64,AAAA', 'vbscript:msgbox(1)',
    '//evil.example/x', '/\\evil.example', '/\t/evil.example', 'http://simai.io', 'ftp://simai.io', 'file:///etc/passwd',
    'relative/path', '#anchor', '?q=1', '', '   ', 'mailto:', 'https://', null, undefined, 42,
  ];
  for (const href of refused) assert.equal(richTextHref(href), null, JSON.stringify(href));
  assert.equal(clean('<a href="javascript:alert(1)">click</a>'), '<p>click</p>');
  assert.equal(clean('<a href="data:text/html,x">data</a>'), '<p>data</p>');
  assert.equal(clean('<a href="//evil.example">host</a>'), '<p>host</p>');
  assert.equal(clean('<a href="&#106;avascript:alert(1)">entity</a>'), '<p>entity</p>');
  assert.equal(clean('<a href="&#x6A;avascript&colon;alert(1)">hex</a>'), '<p>hex</p>');
  assert.equal(clean('<a>no href</a>'), '<p>no href</p>');
  assert.equal(clean('<a href="https://a.example"><a href="https://b.example">inner</a></a>'), '<p><a href="https://a.example/">inner</a></p>');
  assert.equal(clean('<a href="/x?a=1&amp;b=&quot;2&quot;">q</a>'), '<p><a href="/x?a=1&amp;b=&quot;2&quot;">q</a></p>');
});

test('lists nest, and loose items, nested lists and paragraphs in items are normalised', () => {
  assert.equal(clean('<ul><li>a<ul><li>b<ol><li>c</li></ol></li></ul></li><li>d</li></ul>'), '<ul><li>a<ul><li>b<ol><li>c</li></ol></li></ul></li><li>d</li></ul>');
  // An indent command's list right inside a list belongs to the item before it.
  assert.equal(clean('<ul><li>a</li><ul><li>b</li></ul></ul>'), '<ul><li>a<ul><li>b</li></ul></li></ul>');
  assert.equal(clean('<ol><li>one<li>two</ol>'), '<ol><li>one</li><li>two</li></ol>');
  assert.equal(clean('<ul>loose<li>a</li></ul>'), '<ul><li>loose</li><li>a</li></ul>');
  assert.equal(clean('<ul><li><p>a</p><p>b</p></li></ul>'), '<ul><li>a<br>b</li></ul>');
  assert.equal(clean('<ul><li>a</li></ul><ul><li>b</li></ul>'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(clean('<ul><li>a</li></ul><ol><li>b</li></ol>'), '<ul><li>a</li></ul><ol><li>b</li></ol>');
  assert.equal(clean('<ul><li></li><li> </li></ul>'), '');
});

test('loose text is wrapped in a paragraph and blocks are split, not nested', () => {
  assert.equal(clean('plain'), '<p>plain</p>');
  assert.equal(clean('a<p>b</p>c'), '<p>a</p><p>b</p><p>c</p>');
  assert.equal(clean('<p>a<ul><li>b</li></ul>c</p>'), '<p>a</p><ul><li>b</li></ul><p>c</p>');
  assert.equal(clean('<p>a<p>b'), '<p>a</p><p>b</p>');
  assert.equal(clean('<h2>a<p>b</p>c</h2>'), '<h2>a</h2><p>b</p><h2>c</h2>');
  assert.equal(clean('<blockquote>quoted<p>more</p></blockquote>'), '<blockquote><p>quoted</p><p>more</p></blockquote>');
  assert.equal(clean('<strong><p>x</p><p>y</p></strong>'), '<p><strong>x</strong></p><p><strong>y</strong></p>');
  assert.equal(clean('<p>a</p>\n  \n<p>b</p>'), '<p>a</p><p>b</p>');
  assert.equal(clean('<p>  a   <em> b </em>  </p>'), '<p>a <em>b</em></p>');
  assert.equal(clean('<em><strong>x</strong></em>'), '<p><strong><em>x</em></strong></p>');
  assert.equal(clean('<p><strong>a</strong><strong>b</strong></p>'), '<p><strong>ab</strong></p>');
});

test('an empty value is "", never an empty paragraph', () => {
  for (const html of ['', '<p></p>', '<p><br></p>', '<p> </p>', '<p>&nbsp;</p>', '<ul><li></li></ul>', '<blockquote></blockquote>', '<h2></h2><p><br><br></p>', '<script>x</script>', null, undefined]) {
    assert.equal(clean(html), '', JSON.stringify(html));
  }
  assert.equal(clean('<p>a</p><p></p><p><br></p>'), '<p>a</p>');
  assert.equal(clean('<p><br>a<br><br></p>'), '<p>a</p>');
  // The editing surface keeps a line for the caret.
  assert.equal(editor(''), '<p><br></p>');
  assert.equal(editor('<p>a</p><p></p>'), '<p>a</p><p><br></p>');
  assert.equal(editor('<p>a<br><br></p>'), '<p>a<br><br></p>');
});

test('word processor marks: b, i and bold or italic styles; a b that says normal is not bold', () => {
  assert.equal(clean('<b>b</b> <i>i</i>'), '<p><strong>b</strong> <em>i</em></p>');
  assert.equal(clean('<span style="font-weight:700">x</span><span style="font-style: italic">y</span>'), '<p><strong>x</strong><em>y</em></p>');
  assert.equal(clean('<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:700">B</span> text</p></b>'), '<p><strong>B</strong> text</p>');
  assert.equal(clean('<strong>a <span style="font-weight: 400">b</span></strong>'), '<p><strong>a </strong>b</p>');
});

test('entities are decoded and text is escaped on the way out', () => {
  assert.equal(clean('<p>a &amp; b &lt;c&gt; &quot;d&quot; &hellip; &#8212; &#x41;</p>'), '<p>a &amp; b &lt;c&gt; "d" \u2026 \u2014 A</p>');
  assert.equal(clean('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(clean('<p>a&nbsp;b</p>'), '<p>a&nbsp;b</p>');
  assert.equal(clean('<p>5 < 6 and 7 > 3</p>'), '<p>5 &lt; 6 and 7 &gt; 3</p>');
});

test('plain text paste: paragraphs on blank lines, a line break on a single newline', () => {
  assert.equal(richTextFromPlainText('one\ntwo\n\nthree'), '<p>one<br>two</p><p>three</p>');
  assert.equal(richTextFromPlainText('a\r\n\r\n\r\nb'), '<p>a</p><p>b</p>');
  assert.equal(richTextFromPlainText('<b>not markup</b> & more'), '<p>&lt;b&gt;not markup&lt;/b&gt; &amp; more</p>');
  assert.equal(richTextFromPlainText('\n\n'), '');
  assert.equal(richTextFromPlainText(''), '');
});

test('the cleaner is stable: its output cleans to itself', () => {
  for (const vector of VECTORS) {
    const once = clean(vector.input);
    assert.equal(once, vector.value, `value of ${JSON.stringify(vector.input)}`);
    assert.equal(clean(once), once, `stable: ${once}`);
    assert.equal(clean(editor(vector.input)), once, `editor form cleans to the value: ${vector.input}`);
  }
});

test('nothing off the subset survives any vector', () => {
  for (const vector of VECTORS) {
    const tree = parseHtml(clean(vector.input));
    const walk = (node) => {
      for (const child of node.children ?? []) {
        if (child.type !== 'element') continue;
        assert.ok(RICH_TEXT_ELEMENTS.includes(child.name), `${child.name} in ${vector.input}`);
        const attributes = Object.keys(child.attrs);
        assert.deepEqual(attributes, child.name === 'a' ? ['href'] : [], `${child.name} attributes in ${vector.input}`);
        if (child.name === 'a') assert.ok(richTextHref(child.attrs.href), child.attrs.href);
        walk(child);
      }
    };
    walk(tree);
  }
});

test('the manifest: a form field of the input family, its settings, events and words', () => {
  const component = json('src/smart/input-rich/component.json');
  const manifest = json('src/smart/input-rich/smart.manifest.json');
  const en = json('src/smart/input-rich/lang/en.json');
  const ru = json('src/smart/input-rich/lang/ru.json');
  assert.equal(component.tag, 'sf-input-rich');
  assert.equal(component.id, 'smart.input-rich');
  assert.equal(component.family, 'input', 'the family is the first word of the tag (C174, NM-5)');
  assert.deepEqual(Object.keys(component.settings).sort(), [
    'appearance', 'counter', 'disabled', 'error-message', 'help', 'hint', 'invalid', 'label', 'max-rows', 'maxlength', 'name', 'overflow', 'placeholder', 'readonly', 'required', 'rows', 'size',
  ]);
  // C155: the toolbar keeps one row by default, what does not fit under ⋯ «Ещё».
  assert.deepEqual(component.settings.overflow.values, ['more', 'wrap']);
  assert.equal(component.settings.overflow.default, 'more');
  assert.deepEqual(component.settings.size.values, ['1/3', '1/2', '1', '2', '3']);
  assert.deepEqual(component.values.value, {...component.values.value, type: 'string', default: ''});
  assert.deepEqual(Object.keys(component.events).sort(), ['change', 'input']);
  for (const event of Object.values(component.events)) assert.equal(event.carries, 'native');
  assert.equal(component.form.value, 'value');
  assert.equal(component.form.reset, 'default');
  assert.deepEqual(component.form.validity, ['value-missing', 'too-long', 'custom-error']);
  assert.equal(component.accessibility.role, 'textbox');
  for (const key of ['Mod+B', 'Mod+I', 'Mod+K', 'Mod+Z', 'Mod+Shift+Z', 'Mod+Y']) assert.ok(component.keyboard.host[key], key);
  // The generated registry entry says the same.
  assert.equal(manifest.custom_element, 'sf-input-rich');
  assert.equal(manifest.inputs.properties.value.type, 'string');
  assert.ok(manifest.events.input && manifest.events.change);
  assert.ok(manifest.provenance.source_artifacts.some((artifact) => artifact.path === 'src/smart/input-rich/js/rich-text-html.mjs'));
  // The words: one key set in both languages, every toolbar word among them.
  assert.deepEqual(Object.keys(ru.runtime).sort(), Object.keys(en.runtime).sort());
  for (const key of ['toolbar', 'paragraph', 'heading-2', 'heading-3', 'heading-4', 'bold', 'italic', 'link', 'bulleted-list',
    'numbered-list', 'quote', 'undo', 'redo', 'link-address', 'link-invalid', 'link-apply', 'link-remove', 'value-missing', 'text-level', 'more']) {
    assert.ok(en.runtime[key] && ru.runtime[key] && en.runtime[key] !== ru.runtime[key], key);
  }
  // The rule is registered and the bundle has its own sheet.
  assert.match(readFileSync(new URL('src/core/js/rule.src.js', root), 'utf8'), /import '\.\.\/\.\.\/smart\/input-rich\/rule\.js';/u);
  const source = readFileSync(new URL('src/smart/input-rich/index.js', root), 'utf8');
  assert.match(source, /SfRichText\.define\('sf-input-rich'\)/u);
  assert.match(source, /import '\.\/scss\/index\.scss';/u);
});

test('the element makes no server call and puts no string on the page uncleaned', () => {
  const source = readFileSync(new URL('src/smart/input-rich/index.js', root), 'utf8')
    + readFileSync(new URL('src/smart/input-rich/js/templates/default.js', root), 'utf8');
  assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/u);
  assert.doesNotMatch(source, /unsafeHTML/u);
  // Every innerHTML written is the cleaner's output or a history entry of it.
  const writes = [...source.matchAll(/innerHTML = ([^;]+);/gu)].map((match) => match[1].trim());
  assert.deepEqual(writes, [
    "sanitizeRichText(source, {mode: 'value'})",
    "sanitizeRichText(String(html ?? ''), {mode: 'editor'})",
    'clean',
    'clean',
    'entry.html',
  ]);
});

test('1.3.0: the toolbar, the headings and the link editor are drawn by the systems (RT-01, RT-02, RT-04, RT-06)', () => {
  const sheet = readFileSync(new URL('src/smart/input-rich/scss/_smart__rich_text.scss', root), 'utf8');
  const template = readFileSync(new URL('src/smart/input-rich/js/templates/default.js', root), 'utf8');
  const source = readFileSync(new URL('src/smart/input-rich/index.js', root), 'utf8');
  // RT-06: ghost on-surface, the editor toolbar of C15; the pressed look is the icon button's (C12).
  assert.match(template, /sf-icon-button--ghost sf-icon-button--on-surface/u);
  assert.doesNotMatch(template, /sf-icon-button--link/u);
  assert.doesNotMatch(sheet, /secondary-container/u);
  // RT-01: a block level's text stands in the glyph's square, the button rung's line.
  const tool = sheet.match(/\.sf-rich-text-tool \.sf-rich-text-tool-text \{([^}]*)\}/u)[1];
  assert.match(tool, /inline-size: var\(--sf-rich-text--tool-height\);/u);
  assert.match(tool, /block-size: var\(--sf-rich-text--tool-height\);/u);
  // RT-04: headings climb the text ladder from the field's text (C21): h4 the text, h3 a rung above, h2 two.
  for (const [size, [h2, h3, h4]] of Object.entries({'': ['3', '2', '1'], '--size-2': ['4', '3', '2'], '--size-1\\/2': ['2', '1', '1\\/2']})) {
    const selector = size ? `.sf-rich-text.sf-rich-text${size} {` : '.sf-rich-text {';
    const block = sheet.slice(sheet.indexOf(selector), sheet.indexOf('}', sheet.indexOf(selector)));
    assert.ok(block.includes(`--sf-rich-text--h2-size: var(--sf-text-size-${h2});`), `${selector} h2`);
    assert.ok(block.includes(`--sf-rich-text--h3-size: var(--sf-text-size-${h3});`), `${selector} h3`);
    assert.ok(block.includes(`--sf-rich-text--h4-size: var(--sf-text-size-${h4});`), `${selector} h4`);
  }
  // RT-02: the form's width step, and a sheet at the bottom of a phone screen in the top layer (C32).
  assert.match(template, /width="var\(--sf-popup-form-wide-width, 24rem\)"/u);
  const sheetRule = sheet.match(/\[slot='content'\]\[data-sf-sheet\] \{([^}]*)\}/u)[1];
  for (const declaration of ['position: fixed;', 'inset: auto 0 0;', 'max-inline-size: var(--sf-measure-96);' /* C396 */, 'var(--sf-shadow-modal)']) {
    assert.ok(sheetRule.includes(declaration), declaration);
  }
  assert.match(source, /--sf-breakpoint-md/u);
  assert.match(source, /SF\?\.Position\?\.liftToTopLayer\?\.\(surface\)/u);
  // R121, C141 (6): the link form is one rung (field, its hint and the buttons) and one spacing step,
  // the dropping panel's.
  for (const part of ['sf-rich-text-link-input', 'sf-rich-text-link-apply', 'sf-rich-text-link-remove']) {
    assert.match(template, new RegExp(`class="${part}" size=\\$\\{linkSize\\}`, 'u'), part);
  }
  const panel = sheet.match(/\.sf-rich-text \.sf-rich-text-link-panel \{([^}]*)\}/u)[1];
  assert.match(panel, /gap: var\(--sf-space-1\\\/2\);/u);
  assert.match(panel, /padding: var\(--sf-space-1\\\/2\);/u);
  const actions = sheet.match(/\.sf-rich-text \.sf-rich-text-link-actions \{([^}]*)\}/u)[1];
  assert.match(actions, /flex-wrap: nowrap;/u);
  assert.match(actions, /justify-content: flex-start;/u);
  // C105 H5: the two buttons are one group, --sf-space-1/3 apart (C173: its role token).
  assert.match(actions, /gap: var\(--sf-gap--actions\);/u);
  // OV-11 (C144): toolbar icon buttons of one group stand --sf-space-1/4 apart, not edge to edge.
  const group = sheet.match(/\.sf-rich-text \.sf-rich-text-group \{([^}]*)\}/u)[1];
  assert.match(group, /gap: var\(--sf-space-1\\\/4\);/u);
  // C141 (6) (owner 2026-11-14): the field and both buttons are size 1/2 at every field size,
  // «Применить» first.
  assert.match(template, /const linkSize = '1\/2';/u);
  assert.ok(template.indexOf('sf-rich-text-link-apply') < template.indexOf('sf-rich-text-link-remove'));
  // While the link editor is open only the link tool looks active: the others rest, glyph unfilled.
  assert.match(sheet, /:has\(sf-popover\.sf-rich-text-link\[open\]\) \.sf-icon-button\.sf-icon-button\.sf-icon-button\.sf-icon-button\.sf-rich-text-tool:not\(\[data-sf-tool='link'\]\)[^{]*\{\s*--sf-icon-button--background-color: transparent;/u);
  assert.match(sheet, /\[aria-pressed='true'\] \.sf-icon \{\s*--sf-icon--fill: 0;/u);
});

// Owner decision q-1d62dff32f: a narrow field shortens the level's word, the
// tooltip says it whole. The button's own markup of the template and the
// element's own reading of the level run here; the pointer is the browser
// probe's (tests/browser/input-rich-narrow-more.browser.mjs).
test('the text level button: its tooltip is its whole name, at every level, in every language, and follows the caret', () => {
  const template = readFileSync(new URL('src/smart/input-rich/js/templates/default.js', root), 'utf8');
  const source = readFileSync(new URL('src/smart/input-rich/index.js', root), 'utf8');
  const cut = (text, from, to) => {
    const start = text.indexOf(from);
    const end = text.indexOf(to, start);
    assert.ok(start > 0 && end > start, from);
    return text.slice(start, end);
  };
  const tags = cut(source, 'const BLOCK_TAGS = ', '\n');
  const reads = source.match(/^\s+level: (Object\.keys\(BLOCK_TAGS\)\.find\(.+\) \|\| 'paragraph'),$/mu)[1];
  const levelOf = new Function('state', `${tags}\nreturn (function () { return ${reads}; }).call({_state: state});`);
  const draw = new Function('context', 'component', 'html', 'nothing', 'buttonSize', 'disabled', 'readonly',
    `${cut(template, "const level = context.level || 'paragraph';", '  const moreTool = more')}\nreturn levels;`);
  const html = (strings, ...values) => strings.reduce((text, part, n) => text + part + (n < values.length ? String(values[n]) : ''), '');
  const read = (markup, name) => [...markup.matchAll(new RegExp(`\\s${name}="?([^"\\n]+)"?\\n`, 'gu'))].map((match) => match[1].trim());
  const languages = ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt-br', 'ru', 'zh-hans'];
  const states = {p: 'paragraph', h2: 'heading-2', h3: 'heading-3', h4: 'heading-4'};
  let drawn = 0;
  for (const language of languages) {
    const words = json(`src/smart/input-rich/lang/${language}.json`).runtime;
    const component = {sfWord: (key) => words[key]};
    // The caret goes from block to block, and back to the first one.
    for (const tag of ['p', 'h2', 'h3', 'h4', 'p']) {
      const level = levelOf({[tag]: true});
      assert.equal(level, states[tag]);
      const markup = draw({level, state: {}, roving: 'levels'}, component, html, '', '1/2', false, false);
      const whole = `${words['text-level']}: ${words[level]}`;
      assert.deepEqual(read(markup, 'title'), [whole], `${language} ${level}: the tooltip`);
      assert.deepEqual(read(markup, 'aria-label'), [whole], `${language} ${level}: the name`);
      assert.doesNotMatch(markup, /aria-description|aria-describedby/u);
      drawn += 1;
    }
  }
  assert.equal(drawn, 55);
  // The printed first paint says the same: 7 examples have the toolbar, the read-only one has none.
  const printed = ['cleaned', 'disabled', 'empty', 'filled', 'invalid', 'reference', 'size-2'];
  for (const name of printed) {
    const button = readFileSync(new URL(`src/smart/input-rich/static/default/${name}.html`, root), 'utf8').match(/<button[^>]*data-sf-tool="levels"[^>]*>/u)[0];
    assert.match(button, /aria-label="Уровень текста: Абзац"/u, name);
    assert.match(button, /title="Уровень текста: Абзац"/u, name);
  }
});

test('Bold and Italic say the marks only: a heading, bold by its type, is not a mark', () => {
  const source = readFileSync(new URL('src/smart/input-rich/index.js', root), 'utf8');
  // The state is the mark (or the pending mark at a caret), never the browser's computed-style state.
  assert.match(source, /const mark = \(tag\) => this\._pendingMark\(tag, range\) \?\? Boolean\(node && this\._within\(node, MARKS\[tag\]\.selector\)\);/u);
  assert.match(source, /strong: mark\('strong'\),\n\s+em: mark\('em'\),/u);
  assert.doesNotMatch(source, /queryCommandState|execCommand\((?:command|'bold'|'italic')/u);
  // The marks are set by the component; a mark off is a run of normal style the cleaner splits the mark around.
  assert.match(source, /if \(id === 'bold'\) return this\._edit\(\(\) => this\._toggleMark\('strong'\), 'formatBold'\);/u);
  assert.match(source, /strong: \{selector: 'strong, b', off: \['fontWeight', 'normal'\]\}/u);
  assert.equal(editor('<h2><strong>ma<span style="font-weight: normal">Z</span>rk</strong></h2>'), '<h2><strong>ma</strong>Z<strong>rk</strong></h2>');
  assert.equal(editor('<p><em>a<span style="font-style: normal">b</span></em></p>'), '<p><em>a</em>b</p>');
  // A caret's pending marks go to the typed text and are forgotten when the caret moves.
  assert.match(source, /case 'insertText':\n\s+if \(this\._pending && event\.data\) this\._typePending\(event\);/u);
  // Composed text (an IME) takes the marks pending when the composition started.
  assert.match(source, /on\('compositionstart', \(\) => this\._onCompositionStart\(\)\);/u);
  assert.match(source, /_onCompositionStart\(\) \{\n\s+this\._composing = this\._pendingMarks\(\);\n\s+this\._inComposition = true;/u);
  assert.match(source, /on\('compositionend', \(event\) => this\._onCompositionEnd\(event\)\);/u);
  // M1, M2: a composition moves the caret, the pending marks stand until it ends (Bold stays pressed);
  // a cancelled composition (no text, caret back) keeps them.
  assert.match(source, /if \(this\._inComposition\) return this\._pending;/u);
  assert.match(source, /if \(pending && !text && collapsed && end\.start === pending\.at\) this\._pending = pending;/u);
  // M3: one input that is not composing after every composition that changed the text, unless the browser said it.
  assert.equal((source.match(/this\._sayComposed\(before\);/gu) || []).length, 3);
  assert.match(source, /if \(this\._composedSay\) this\._composedSay\.said = true;/u);
  assert.doesNotMatch(source, /this\._say\('insertCompositionText'\);\n\s+\}\n\n\s+_onInput/u);
  // M4: plain-text paste takes the pending marks, rich paste keeps its own.
  assert.match(source, /const marks = data\?\.getData\?\.\('text\/html'\) \? null : this\._pendingMarks\(\);/u);
  // E1: a caret on a mark's end edge reads (and types) in the mark.
  assert.match(source, /if \(!this\._inComposition\) this\._caretIntoMark\(range\);/u);
});

// html@1 breaks and edges (2026-11-10 composition review, Q6; F1.4): every
// row's value and editor output is pinned, and cleaning a value again never
// changes it. Only the rows that carry value_before_2026_11_10 changed: a
// white-space-only run beside an edge break hid the break from the first pass.
test('the html@1 break corpus: pinned outputs, and value cleaning is idempotent', () => {
  const corpus = json('tests/fixtures/html1-break-corpus.json');
  assert.equal(corpus.rows.length, 19);
  for (const row of corpus.rows) {
    const value = sanitizeRichText(row.input, {mode: 'value', document: null});
    assert.equal(value, row.value, `value: ${row.input}`);
    assert.equal(sanitizeRichText(row.input, {mode: 'editor', document: null}), row.editor, `editor: ${row.input}`);
    assert.equal(sanitizeRichText(value, {mode: 'value', document: null}), value, `idempotent: ${row.input}`);
  }
  assert.deepEqual(corpus.rows.filter((row) => 'value_before_2026_11_10' in row).map(({input}) => input), ['<p>&nbsp;<br>a</p>', '<p>a<br>&nbsp;</p>']);
});

test('value cleaning is idempotent for generated values with nbsp, spaces and breaks at block edges', () => {
  let seed = 20261110;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const parts = ['&nbsp;', ' ', '  ', ' ', '<br>', 'a', 'b', '<strong>', '</strong>', '<em>', '</em>', '<a href="/x">', '</a>', '<p>', '</p>', '<ul><li>', '</li></ul>', '<h2>', '</h2>', '<blockquote>', '</blockquote>'];
  let changed = 0;
  for (let index = 0; index < 5000; index += 1) {
    let input = '';
    for (let count = 1 + Math.floor(random() * 8); count > 0; count -= 1) input += parts[Math.floor(random() * parts.length)];
    if (random() < 0.5) input = `<p>${input}</p>`;
    const value = sanitizeRichText(input, {mode: 'value', document: null});
    assert.equal(sanitizeRichText(value, {mode: 'value', document: null}), value, input);
    if (value !== input) changed += 1;
  }
  assert.ok(changed > 1000, 'the generator reaches values the cleaner changes');
});
