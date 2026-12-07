import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL(`../${path}`,import.meta.url),'utf8');
test('Both Modal renderers reserve natural header space without absolute action defaults',async()=>{
  for(const path of ['src/component/modal/js/_modal.js','src/smart/modal/js/templates/default.js']){
    const text=await read(path);
    assert.match(text,/sf-modal-header-content/);
    assert.match(text,/sf-modal-header-action/);
    assert.doesNotMatch(text,/sf-modal-(close|hide)-button[^'\n]*\babsolute\b/);
    assert.doesNotMatch(text,/p-right-2/);
    assert.doesNotMatch(text,/sf-modal-(close|hide)-button[^'\n]*\bradius-default\b/);
  }
});
test('Header wrapping and target geometry use semantic controls and preserve other close contexts',async()=>{
  const text=await read('src/component/modal/scss/_css__modal_buttons.scss');
  assert.match(text,/overflow-wrap: anywhere/);
  assert.match(text,/--sf-modal-close-inline-end/);
});
test('C461 (amending C205 (2)) and C447: every end button of every window header, the minimise too, stands at the head\'s 1/2 step; in a bar without corner offsets',async()=>{
  const text=await read('src/component/modal/scss/_css__modal_buttons.scss');
  const rule=text.slice(text.indexOf('.sf-modal-header-action {'));
  assert.ok(rule.length<text.length);
  assert.match(rule,/^[^}]*min-block-size: var\(--sf-ui-1\\\/2--control-height\);[^}]*min-inline-size: var\(--sf-ui-1\\\/2--control-height\);/);
  assert.doesNotMatch(text,/--sf-ui-1\\\/3--control-height/);
  // The title centres on the close's line, so that line is the 1/2 step too.
  const custom=await read('src/component/modal/scss/_css__modal_custom.scss');
  assert.doesNotMatch(custom,/--sf-ui-1\\\/3--control-height/);
  assert.match(text,/\.sf-modal-header\.sf-bar \.sf-modal-hide-button \{\n\s+inset: auto;/);
  const smart=await read('src/smart/modal/js/templates/default.js');
  assert.match(smart,/const endSize = '1\/2';/);
  assert.doesNotMatch(smart,/sf-icon-button--size-1\/3/);
  const klass=await read('src/component/modal/js/_modal.js');
  assert.match(klass,/'sf-icon-button sf-icon-button--size-1\/2 sf-icon-button--close/);
  assert.match(klass,/sf-close sf-close--size-1\/2 /);
  // The inline window's first-paint snapshot (generated from the build): host and drawn button at 1/2.
  const inline=await read('src/smart/modal/static/default/inline.html');
  assert.match(inline,/<sf-button-close[^>]*\bsize="1\/2"[^>]*><button[^>]*sf-icon-button--size-1\/2/);
  assert.doesNotMatch(inline,/size-1\/3/);
});
