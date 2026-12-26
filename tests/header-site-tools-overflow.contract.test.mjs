// sf-header-site 1.18.0 (owner decision q-cc03c96cb8, 2026-12-26): a collapsed
// bar is one line, what does not fit stands in its menu. The decision's
// arithmetic here, on widths measured on a phone (control 36, gap 12, tools'
// gap 8); the drawn bar is tests/browser/header-site-tools-to-menu.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {leaveOrder, planBar} from '../src/smart/header-site/js/tools-overflow.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const GAP = 8;

// tools: numbers are controls, {name} is a name; the row laid out flat.
function bar({screen, scale = 1, tools, logo = 96, ranks = {}, kept = null}) {
  const names = tools.filter((tool) => typeof tool === 'object').map(({name, least = 24}) => ({whole: name * scale, least: least * scale}));
  const list = tools.map((tool, at) => (typeof tool === 'object' ? {kind: 'words'} : {kind: tool < 0 ? 'fixed' : 'control', rank: ranks[at] ?? 3, element: at}));
  const width = (state) => {
    let name = 0;
    const shown = tools.map((tool, at) => {
      if (typeof tool === 'object') return state.names[name++];
      return state.out.includes(at) ? 0 : Math.abs(tool) * scale;
    }).filter((one) => one > 0);
    return shown.reduce((sum, one) => sum + one, 0) + GAP * scale * Math.max(0, shown.length - 1);
  };
  const room = screen - 24 * scale;
  const plan = planBar({room, menu: 36 * scale, gap: 12 * scale, brand: logo ? {whole: logo * scale, least: logo * scale} : null, names, order: leaveOrder(list, kept), width});
  const parts = [36 * scale, plan.brand ? logo * scale : 0, width(plan)].filter((one) => one > 0);
  return {...plan, over: parts.reduce((sum, one) => sum + one, 0) + 12 * scale * (parts.length - 1) - room};
}
const READER = [-36, 36, {name: 238}, 84];

test('a bar with room keeps everything whole', () => {
  assert.deepEqual(bar({screen: 768, tools: READER}).names, [238]);
  const plan = bar({screen: 390, tools: [-36, 36, 36], logo: 96});
  assert.equal(plan.brand, true);
  assert.deepEqual(plan.out, []);
});

test('the reader bar at 390: the name is cut, the brand and every control stay', () => {
  const plan = bar({screen: 390, tools: READER});
  assert.equal(plan.brand, true);
  assert.deepEqual(plan.out, []);
  assert.ok(plan.names[0] >= 24 && plan.names[0] < 238);
  assert.ok(plan.over <= 0.5);
});

test('at 320 the brand leaves whole and the name takes the room it left', () => {
  const plan = bar({screen: 320, tools: READER});
  assert.equal(plan.brand, false);
  assert.deepEqual(plan.out, []);
  assert.ok(plan.names[0] > 24);
  assert.ok(plan.over <= 0.5);
});

test('at 200% text the name leaves before a control does, and search never', () => {
  const plan = bar({screen: 320, scale: 2, tools: READER});
  assert.equal(plan.brand, false);
  assert.deepEqual(plan.names, [0]);
  assert.deepEqual(plan.out, [3]);
  assert.ok(plan.over <= 0.5);
  const tight = bar({screen: 130, tools: READER});
  assert.deepEqual([...tight.out].sort(), [1, 3]);
});

test('controls leave by rank, the last of equals first; the profile last', () => {
  const tools = [-36, 36, 36, 36, 36, 36, 36, 36];
  const ranks = {7: 1, 2: 2};
  assert.deepEqual(bar({screen: 320, tools, ranks}).out, [6, 5, 4]);
  assert.deepEqual(bar({screen: 140, tools, ranks}).out, [6, 5, 4, 3, 1, 2, 7]);
  // A control chosen in the panel stands in the bar while its menu is open.
  assert.ok(!bar({screen: 140, tools, ranks, kept: 6}).out.includes(6));
});

test('at every width the row fits, and a narrower bar never shows a control a wider one hid', () => {
  for (const scale of [1, 2]) {
    let before = null;
    for (let screen = 1000; screen >= 150 * scale; screen -= 1) {
      const plan = bar({screen, scale, tools: [-36, 36, {name: 238}, 84, 36]});
      assert.ok(plan.over <= 0.5, `${scale} ${screen}: over by ${plan.over}`);
      if (before) for (const at of before.out) assert.ok(plan.out.includes(at), `${scale} ${screen}`);
      if (before && !before.brand) assert.equal(plan.brand, false);
      if (plan.out.length) assert.deepEqual([plan.brand, plan.names], [false, [0]]);
      before = plan;
    }
  }
});

test('the panel draws the rows, names the group and presses the page\'s own control', () => {
  const source = read('src/smart/header-site/index.js');
  const template = read('src/smart/header-site/js/templates/default.js');
  const sheet = read('src/smart/header-site/scss/_smart__site_header.scss');
  assert.match(template, /class="sf-site-header-moved" role="group" aria-label=\$\{movedLabel\}/u);
  assert.match(source, /movedLabel: this\.sfWord\('tools'\)/u);
  assert.match(source, /this\.runClose\(\{reason: 'api', restoreFocus: !back\}\);/u);
  assert.match(source, /control\?\.click\(\);/u);
  assert.match(sheet, /\.sf-site-header-out \{\s*@if paint\.writes-shape\(\) \{\s*display: none !important;/u);
  // One line: the row has no wrap in any state.
  assert.doesNotMatch(sheet, /flex-wrap/u);
});

test('the docs say the order and what stays, and no setting was added', () => {
  const component = JSON.parse(read('src/smart/header-site/component.json'));
  assert.equal(component.version, '1.18.0');
  assert.deepEqual(Object.keys(component.settings), ['collapse', 'fit', 'menu-placement', 'sticky', 'size', 'navigation-align', 'label', 'menu-label', 'close-label']);
  assert.match(read('src/smart/header-site/docs.md'), /### Не поместилось — в меню/u);
});
