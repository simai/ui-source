import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

// A native checkbox or radio without `value` submits "on". The checkable Smart
// elements wrote their empty `value` setting into the inner input's `value`
// property, so a checked <sf-switch name="notify"> submitted "" (simai/ui-source#38).
// The value is now an attribute that stays off when the setting is empty, and the
// platform default applies.
test('a checkable element without a value leaves the platform default "on"', async () => {
  for (const [name, expr] of [
    ['switch', 'value'],
    ['toggle', 'context.value'],
    ['checkbox', 'value'],
    ['radio', 'value'],
  ]) {
    const template = await read(`src/smart/${name}/js/templates/default.js`);
    assert.ok(template.includes(`value=\${${expr} || nothing}`), `sf-${name} must omit an empty value`);
    assert.doesNotMatch(template, /\.value=\$\{/u, `sf-${name} must not write an empty value property`);
  }
});
