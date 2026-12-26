// sf-header-site, collapsed: a wrapper of several settings (language and theme
// in one row) was labelled «Язык» in the open panel. It is a row of tools:
// «Инструменты» / «Tools», a group by that name. Since 1.18.0 a wrapper that
// holds other tools too stays in the bar and gives up the setting alone
// (q-cc03c96cb8; the rest in header-site-tools-overflow.contract.test.mjs).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const runtime = read('src/smart/header-site/index.js');
const template = read('src/smart/header-site/js/templates/default.js');

test('a wrapper of several settings is the tools row, one with other tools is taken apart first', () => {
  const kind = runtime.slice(runtime.indexOf('function settingKind'), runtime.indexOf('let sequence'));
  assert.match(kind, /if \(setting !== node && node\.children\.length > 1\) return 'tools';/u);
  assert.match(runtime, /this\._settingPlaces\.take\(node, SETTING_TOOLS\)/u);
  // A setting alone, or wrapped alone, keeps its own word.
  assert.match(kind, /return setting\.localName === 'sf-language' \? 'language' : 'theme';/u);
});

test('the tools row is a group named by its word', () => {
  assert.match(template, /role=\$\{kind === 'tools' \? 'group' : nothing\} aria-label=\$\{kind === 'tools' \? word : nothing\}/u);
  assert.match(runtime, /kind: settingKind\(element\), label: this\.sfWord\(settingKind\(element\)\)/u);
});

test('the word is in the en and ru files', () => {
  assert.equal(JSON.parse(read('src/smart/header-site/lang/ru.json')).runtime.tools, 'Инструменты');
  assert.equal(JSON.parse(read('src/smart/header-site/lang/en.json')).runtime.tools, 'Tools');
});
