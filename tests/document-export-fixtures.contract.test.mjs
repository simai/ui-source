import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { BUILTIN_TYPE_MANIFESTS } from '../src/core/js/composition/builtins.mjs';
import { normalizedTree, stable, withoutIds } from '../src/core/js/composition/foreign.mjs';
import { validate } from '../src/core/js/composition/index.mjs';
import * as markdownModule from '../src/core/js/composition/markdown.mjs';

const { fromMarkdown, toMarkdown } = markdownModule;

// Document export, phases 1 and 2 of the converters study (ui-control
// control/studies/2026-12-01-composition-converters): the content matrix as
// data, thirteen fixtures (F01-F13) as Composition Documents, and the
// Markdown converter over all of them. Every matrix row of the Markdown
// column is checked against F01 and F02, every fixture prints to its expected
// bytes and losses, and a block with no loss reads back as itself.

const folder = new URL('fixtures/document-export/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, folder), 'utf8'));
const matrix = read('matrix.json');
const fixtures = readdirSync(folder).filter((name) => /^F\d\d-.*\.json$/u.test(name)).sort().map(read);
// The loss codes of the guarantee table (simai.composition 1.1.0 adds media_unresolved, asset_unresolved, field_missing; 1.2.0 losses_truncated, content_truncated).
const LOSS_CODES = JSON.parse(readFileSync(new URL('../contracts/standards/simai.composition/1.2.0/standard.json', import.meta.url), 'utf8')).extensions['simai.composition'].loss_codes;
const under = (losses, path) => losses.filter((loss) => loss.path === path || loss.path.startsWith(`${path}.`));

test('the fixtures are current: their generator writes the files committed', () => {
  const output = execFileSync(process.execPath, [new URL('../scripts/generate-document-export-fixtures.mjs', import.meta.url).pathname, '--check'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.match(output, /document export fixtures are current: 13 fixtures/u);
});

test('the set is F01-F13 and the matrix names every structured-content type', () => {
  assert.deepEqual(fixtures.map(({ id }) => id.slice(0, 3)), Array.from({ length: 13 }, (unused, index) => `F${String(index + 1).padStart(2, '0')}`));
  const types = BUILTIN_TYPE_MANIFESTS.filter(({ type, profiles }) => type.startsWith('content.') && profiles.includes('structured-content') && type !== 'content.outlet').map(({ type }) => type).sort();
  // 24 types, and since contract edition 1.1 (2026-12-04) content.page-break and content.signatures.
  assert.equal(types.length, 26);
  assert.deepEqual([...Object.keys(matrix.blocks), 'content.document'].sort(), types);
  for (const row of [...matrix.document, ...Object.values(matrix.blocks), ...matrix.inline]) {
    assert.ok(['exact', 'partial', 'form', 'loss', 'not applicable'].includes(row.markdown.status), row.part);
    assert.equal(typeof row.docx, 'string', row.part);
    assert.equal(typeof row.pdf, 'string', row.part);
  }
});

// The path of the node with this id in a Document.
function pathOf(node, id, path = '$.root') {
  if (!node || typeof node !== 'object') return null;
  if (node.id === id) return path;
  for (const [name, children] of Object.entries(node.slots || {})) {
    for (const [index, child] of children.entries()) {
      const found = pathOf(child, id, `${path}.slots.${name}[${index}]`);
      if (found) return found;
    }
  }
  return null;
}

test('F01: the Markdown column of the matrix is what the converter does, type by type', async () => {
  const f01 = fixtures.find(({ id }) => id === 'F01-every-type').documents.main;
  const { losses } = await toMarkdown(f01);
  for (const [type, row] of Object.entries(matrix.blocks)) {
    const path = pathOf(f01.root, matrix.f01[type]);
    assert.ok(path, `${type} is in F01`);
    const found = under(losses, path);
    if (row.markdown.status === 'exact') assert.deepEqual(found, [], `${type}: exact, no loss`);
    else assert.ok(found.length, `${type}: ${row.markdown.status}, reported`);
  }
  // Document level: title and locale are reported when present.
  const titled = await toMarkdown({ ...f01, locale: 'ru', root: { ...f01.root, data: { title: 'Title' } } });
  assert.ok(titled.losses.some(({ path, what }) => path === '$.root.data.title' && what === 'document title'));
  assert.ok(titled.losses.some(({ path, what }) => path === '$.locale' && what === 'document locale'));
});

test('F02: inline rows; the button and an extension key are reported, the rest is exact', async () => {
  const f02 = fixtures.find(({ id }) => id === 'F02-inline').documents.main;
  const { value, losses } = await toMarkdown(f02);
  const blockLosses = losses.filter(({ path }) => path !== '$');
  assert.deepEqual(blockLosses.map(({ what }) => what).sort(), ['inline component button', 'inline extension x:note']);
  assert.match(value, /\*\*strong\*\* \*em\* `code` ~~strike~~ \*\*\*both\*\*\*/u);
  assert.match(value, /:kbd\[Ctrl\] :badge\[New\]\{status=success\} :icon\[check\]\{label=Done\}/u);
  // The value of a marked run is written; only its mark is lost.
  assert.match(value, /Buyer: LLC Romashka/u);
});

test('every fixture: validation and Markdown bytes and losses are the expected ones', async () => {
  for (const fixture of fixtures) {
    for (const [name, document] of Object.entries(fixture.documents)) {
      const expect = fixture.expect[name];
      const validation = validate(document);
      assert.equal(validation.valid, expect.valid, `${fixture.id}/${name}: valid`);
      const out = await toMarkdown(document);
      assert.equal(out.value, expect.markdown, `${fixture.id}/${name}: bytes`);
      assert.deepEqual(out.losses, expect.losses, `${fixture.id}/${name}: losses`);
      for (const loss of out.losses) {
        assert.ok(LOSS_CODES.includes(loss.code), `${fixture.id}/${name}: code ${loss.code}`);
        assert.equal(typeof loss.what, 'string');
        assert.match(loss.path, /^\$/u);
      }
    }
  }
});

test('every fixture: a block with no loss of its own reads back as itself', async () => {
  let checked = 0;
  for (const fixture of fixtures) {
    for (const [name, document] of Object.entries(fixture.documents)) {
      if (!fixture.expect[name].valid) continue;
      const { losses } = fixture.expect[name];
      for (const [index, block] of document.root.slots.default.entries()) {
        if (under(losses, `$.root.slots.default[${index}]`).length) continue;
        const alone = { ...document, root: { id: 'root', type: 'content.document', slots: { default: [block] } } };
        delete alone.locale;
        const out = await toMarkdown(alone);
        const back = await fromMarkdown(out.value);
        assert.equal(stable(withoutIds(back.value.root.slots.default)), stable(withoutIds(normalizedTree([block]))), `${fixture.id}/${name} block ${index}\n${out.value}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 500, `${checked} blocks read back`);
});

test('F06-F08: business documents keep every word; field marks and signatures are text and pictures', async () => {
  for (const id of ['F06-contract', 'F07-invoice', 'F08-act']) {
    const fixture = fixtures.find((entry) => entry.id === id);
    const { value, losses } = await toMarkdown(fixture.documents.main);
    // Every loss is a form field written as text (edition 1.1 inline field) or the block ids.
    for (const loss of losses) assert.ok(loss.path === '$' || (/^form field /u.test(loss.what) && /\/data\/content\/\d+$/u.test(loss.pointer)), `${id}: ${loss.path} ${loss.what}`);
    assert.equal(JSON.stringify(fixture.documents.main).includes('mirai:fields'), false, `${id}: no superseded mirai:fields`);
    assert.match(value, /!\[Signature: [^\]]+\]\(\/signatures\//u, id);
  }
  const contract = (await toMarkdown(fixtures.find(({ id }) => id === 'F06-contract').documents.main)).value;
  // A missing value is visible, never a blank.
  assert.match(contract, /Срок оплаты: \\_\\_\\_\\_\\_\\_\\_\\_ банковских дней\./u);
});

test('F12: limits are printed whole; F13: an invalid Document and an unknown type are reported', async () => {
  const f12 = fixtures.find(({ id }) => id === 'F12-limits').documents;
  const long = await toMarkdown(f12['long-paragraph']);
  assert.equal(long.value.length, 100001);
  const many = await toMarkdown(f12['many-blocks']);
  assert.equal(many.value.split('\n\n').length, 500);
  const deep = await toMarkdown(f12['deep-nesting']);
  assert.match(deep.value, /^> > > > > > > > The deepest paragraph\.\n$/u);
  const f13 = fixtures.find(({ id }) => id === 'F13-refused-and-unknown');
  assert.equal(f13.expect['no-root'].valid, false);
  assert.ok(f13.expect['no-root'].losses.length, 'no root: reported');
  assert.ok(f13.expect['unknown-type'].losses.some(({ what }) => what === 'type vendor.poll'));
  assert.match(f13.expect['unknown-type'].markdown, /^Before\.\n\nAfter\.\n$/u);
});

test('media and file: the picture then its blocks, a file as a link; what follows is still checked', async () => {
  const doc = (nodes) => ({ schema: 'simai.composition.document', schema_version: 1, id: 'd', profile: 'structured-content', root: { id: 'root', type: 'content.document', slots: { default: nodes } } });
  const out = await toMarkdown(doc([
    { id: 'm', type: 'content.media', data: { src: '/a.png', alt: 'A' }, slots: { default: [{ id: 'p', type: 'content.paragraph', data: { content: [{ type: 'text', value: 'Beside.' }] } }] } },
    { id: 'f', type: 'content.file', data: { href: '/files/a.pdf' } },
    { id: 'x', type: 'content.foreign', data: { source: 'markdown', raw: '    indented code' } },
  ]));
  assert.equal(out.value, '![A](/a.png)\n\nBeside.\n\n[/files/a.pdf](/files/a.pdf)\n\n    indented code\n');
  assert.deepEqual(out.losses.map(({ path }) => path), ['$', '$.root.slots.default[0]', '$.root.slots.default[1]']);
});

test('no new public names: markdown.mjs exports what it did', () => {
  assert.deepEqual(Object.keys(markdownModule).sort(), ['default', 'fromMarkdown', 'toMarkdown']);
  assert.deepEqual(Object.keys(markdownModule.default).sort(), ['fromMarkdown', 'toMarkdown']);
});
