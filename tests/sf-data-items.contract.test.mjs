// Page-fed lists (sf.data 1.0, migration plan step D3; design
// ui-control control/standards/backend-data/migration/d3/DESIGN.md): the pure
// helper src/core/js/data/items.mjs -- which field of a record is the title,
// the link, the picture (roles from `view`, the fallback guess, the page's
// override), a record as an item (absent roles stay absent, an unknown type
// is its JSON as plain text, addresses pass the url rule), and the page
// stream as paging state. It is in the chunk core-data: SF.Data.items once
// loaded, and the hook's {items}.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const {rolesOf, itemOf, pageOf, textOf, safeUrl, ROLES, ITEMS} = await import('../src/core/js/data/items.mjs');
const {DATA_MEMBERS, installDataModule} = await import('../src/core/js/data/index.mjs');

const schema = {revision: 's1', fields: {
  number: {type: 'string', label: 'Number'},
  name: {type: 'string', label: 'Name'},
  site: {type: 'url', label: 'Site'},
  photo: {type: 'file', label: 'Photo'},
  status: {type: 'enum', enum: [{value: 'new', label: 'New'}, {value: 'paid', label: 'Paid'}]},
  total: {type: 'money'},
  owner: {type: 'ref', ref: 'people'},
  shape: {type: 'x-acme-shape'},
  legacy: {type: 'string', deprecated: {use: 'name'}},
  count: {type: 'integer'},
}};

test('roles from view: title_field is the title, columns[].role names the others', () => {
  const view = {title_field: 'name', columns: [{field: 'site', role: 'link'}, {field: 'status', role: 'badge'}, {field: 'number', role: 'caption'}, {field: 'photo', role: 'image'}], layout: 'list'};
  assert.deepEqual(rolesOf(schema, view), {title: 'name', link: 'site', badge: 'status', caption: 'number', image: 'photo'});
  // A column role is the title when title_field is absent.
  assert.equal(rolesOf(schema, {columns: [{field: 'name', role: 'title'}]}).title, 'name');
  // title_field wins over a column naming another title.
  assert.equal(rolesOf(schema, {title_field: 'number', columns: [{field: 'name', role: 'title'}]}).title, 'number');
});

test('no view: the first url is the link, the first file the picture, the first string the title', () => {
  assert.deepEqual(rolesOf(schema, null), {link: 'site', image: 'photo', title: 'number'});
  assert.deepEqual(rolesOf({fields: {a: {type: 'integer'}}}), {});
  assert.deepEqual(rolesOf(null), {});
});

test('the override wins per role; fields the schema does not have, and deprecated ones, are left out (V11)', () => {
  const view = {title_field: 'number', columns: [{field: 'site', role: 'link'}]};
  assert.deepEqual(rolesOf(schema, view, 'title:name image:photo'), {title: 'name', image: 'photo', link: 'site'});
  assert.deepEqual(rolesOf(schema, view, {title: 'name'}).title, 'name');
  assert.equal(rolesOf(schema, view, 'title:gone').title, 'number');
  assert.equal(rolesOf(schema, {title_field: 'gone'}).title, 'number');
  assert.equal(rolesOf(schema, {title_field: 'legacy'}).title, 'number');
  assert.equal(rolesOf(schema, null, 'caption:legacy').caption, undefined);
  assert.equal(rolesOf(schema, {columns: [{field: 'name', role: 'x-unknown'}]}).title, 'number');
  assert.deepEqual([...ROLES], ['title', 'link', 'image', 'caption', 'icon', 'badge', 'description']);
});

test('a record as an item: roles read, absent roles absent, types as text', () => {
  const roles = {title: 'name', link: 'site', image: 'photo', caption: 'total', badge: 'status', description: 'owner'};
  const record = {id: 7, revision: 'r3', name: 'Ann', site: 'https://example.com/a', photo: {id: 'f1', name: 'a.jpg', size: 1, mime: 'image/jpeg', url: '/files/a.jpg'},
    total: {amount: '10.50', currency: 'RUB'}, status: 'paid', owner: {id: 'p1', label: 'Bob'}};
  assert.deepEqual(itemOf(record, roles, schema), {id: '7', label: 'Ann', href: 'https://example.com/a', src: '/files/a.jpg', caption: '10.50 RUB', badge: 'Paid', description: 'Bob', revision: 'r3'});
  // Nothing named: only the id.
  assert.deepEqual(itemOf({id: 'x', name: 'n'}, {}, schema), {id: 'x'});
  // A role whose field the record does not carry (not selected, no right) stays absent.
  assert.deepEqual(itemOf({id: 'x'}, {title: 'name'}, schema), {id: 'x'});
  // null is known to be empty: an empty label.
  assert.equal(itemOf({id: 'x', name: null}, {title: 'name'}, schema).label, '');
  // Tree members.
  assert.deepEqual(itemOf({id: 's1', parent: null, has_children: true}, {}, schema), {id: 's1', hasChildren: true, parent: null});
  assert.equal(itemOf({id: 's2', parent: 's1'}, {}, schema).parent, 's1');
  assert.equal(itemOf({id: 's2', parent: {id: 's1', label: 'S'}}, {}, schema).parent, 's1');
  assert.equal(itemOf(null, {}), null);
});

test('an unknown type is its JSON as plain text, never dropped (§11)', () => {
  const item = itemOf({id: '1', shape: {sides: 3}}, {title: 'shape'}, schema);
  assert.equal(item.label, '{"sides":3}');
  assert.equal(textOf('plain', {type: 'x-new'}), 'plain');
  assert.equal(textOf(12, {type: 'integer'}), '12');
  assert.equal(textOf('gone', {type: 'enum', enum: []}), 'gone');
  assert.equal(textOf(['a'], null), '["a"]');
});

test('addresses pass the url rule before they are used (§7, G4)', () => {
  for (const good of ['https://a.example/x', 'http://a.example', '/ru/about/', 'page.html', 'mailto:a@b.c', 'tel:+7000']) assert.equal(safeUrl(good), good, good);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/x', 'https://a b', 'a\\b', '', null, 42]) assert.equal(safeUrl(bad), null, String(bad));
  assert.equal(itemOf({id: '1', site: 'javascript:alert(1)'}, {link: 'site'}, schema).href, undefined);
  assert.equal(itemOf({id: '1', photo: {url: 'javascript:x'}}, {image: 'photo'}, schema).src, undefined);
  assert.equal(itemOf({id: '1', site: '/a'}, {image: 'site'}, schema).src, '/a');
});

test('the page stream as paging state (§5.3)', () => {
  assert.deepEqual(pageOf({size: 10, has_more: true, number: 2, total: 25}), {hasMore: true, total: 25, totalExact: true, number: 2, size: 10});
  assert.deepEqual(pageOf({size: 10, has_more: false, total: 1000, total_exact: false}), {hasMore: false, total: 1000, totalExact: false, number: null, size: 10});
  assert.deepEqual(pageOf({size: 5, has_more: true, next: 'c'}), {hasMore: true, total: null, totalExact: false, number: null, size: 5});
  assert.deepEqual(pageOf(null), {hasMore: false, total: null, totalExact: false, number: null, size: null});
});

test('in the chunk: SF.Data.items and the hook\'s {items}', () => {
  assert.equal(DATA_MEMBERS.items, ITEMS);
  const root = {};
  const api = installDataModule(root);
  assert.equal(api.items.itemOf, itemOf);
  const connect = readFileSync(new URL('../src/core/js/data/connect.mjs', import.meta.url), 'utf8');
  assert.match(connect, /onDataConnected\(binding, \{signal, items: ITEMS\}\)/u);
  // The component side imports no part of SF.Data: no data chunk without
  // data-sf-source. Its one import is page-language.js (words of the page's
  // language before a failure is drawn), which every reader's bundle carries.
  const follow = readFileSync(new URL('../src/core/js/data/follow.mjs', import.meta.url), 'utf8');
  const imports = follow.match(/^\s*import\s.*$/gmu) ?? [];
  assert.deepEqual(imports, ["import {wordsComing} from '../page-language.js';"]);
});
