// sf-header-site 1.18.0 (owner decision q-cc03c96cb8, 2026-12-26): a collapsed
// bar is one line, what does not fit stands in its menu. The decision's
// arithmetic here, on widths measured on a phone (control 36, gap 12, tools'
// gap 8); the drawn bar is tests/browser/header-site-tools-to-menu.browser.mjs.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import {SettingPlaces, describeTool, leaveOrder, planBar, settingsBesideTools, toolLeaves} from '../src/smart/header-site/js/tools-overflow.js';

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
  return {...plan, over: Boolean(plan.over), excess: parts.reduce((sum, one) => sum + one, 0) + 12 * scale * (parts.length - 1) - room};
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
  assert.ok(plan.excess <= 0.5);
});

test('at 320 the brand leaves whole and the name takes the room it left', () => {
  const plan = bar({screen: 320, tools: READER});
  assert.equal(plan.brand, false);
  assert.deepEqual(plan.out, []);
  assert.ok(plan.names[0] > 24);
  assert.ok(plan.excess <= 0.5);
});

test('at 200% text the name leaves before a control does, and search never', () => {
  const plan = bar({screen: 320, scale: 2, tools: READER});
  assert.equal(plan.brand, false);
  assert.deepEqual(plan.names, [0]);
  assert.deepEqual(plan.out, [3]);
  assert.ok(plan.excess <= 0.5);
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
      assert.ok(plan.excess <= 0.5, `${scale} ${screen}: over by ${plan.excess}`);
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
  // The bar's row never wraps; only a setting of the panel may (200% text).
  assert.deepEqual([...sheet.replace(/\/\*[\s\S]*?\*\//gu, '').matchAll(/([^{}]*)\{\s*@if [^{]*\{[^}]*flex-wrap/gu)].map(([, selector]) => selector.trim()), ['.sf-site-header-setting']);
  assert.equal(sheet.match(/flex-wrap/gu).length, 1);
});

test('the docs say the order and what stays, and no setting was added', () => {
  const component = JSON.parse(read('src/smart/header-site/component.json'));
  assert.equal(component.version, '1.18.1'); // GB42: the words of a panel row without the glyph's
  assert.deepEqual(Object.keys(component.settings), ['collapse', 'fit', 'menu-placement', 'sticky', 'size', 'navigation-align', 'label', 'menu-label', 'close-label']);
  assert.match(read('src/smart/header-site/docs.md'), /### Не поместилось — в меню/u);
});

// A page's markup in as much of a DOM as the tools' walk reads.
class Node {
  constructor(localName, attributes = {}, ...nodes) {
    Object.assign(this, {localName, attributes, nodeType: localName === '#comment' ? 8 : localName === '#text' ? 3 : 1, childNodes: [], parentNode: null});
    this.ownerDocument = {createComment: () => new Node('#comment')};
    for (const node of nodes) {
      const child = typeof node === 'string' ? Object.assign(new Node('#text'), {words: node}) : node;
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  get children() { return this.childNodes.filter((node) => node.nodeType === 1); }
  get classList() { return (this.attributes.class ?? '').split(' ').filter(Boolean); }
  get textContent() { return this.words ?? this.childNodes.map((node) => node.textContent).join(''); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) { return name in this.attributes; }
  matches(list) {
    if (list === '*') return true;
    return list.split(',').map((one) => one.trim()).some((one) => {
      const not = one.match(/:not\((.+)\)/u)?.[1];
      if (not && this.matches(not)) return false;
      const [, tag, attribute, , value] = one.replace(/:not\(.+\)/u, '').match(/^([\w-]*)(?:\[([\w-]+)(="([^"]*)")?\])?$/u) ?? [];
      return (!tag || tag === this.localName) && (!attribute || (this.hasAttribute(attribute) && (value === undefined || this.getAttribute(attribute) === value))) && Boolean(tag || attribute);
    });
  }
  querySelectorAll(list) {
    const last = list.replace(/:scope > /gu, '');
    return this.children.flatMap((child) => [...(child.matches(last) ? [child] : []), ...child.querySelectorAll(last)]);
  }
  querySelector(list) { return this.querySelectorAll(list)[0] ?? null; }
  contains(node) { return node === this || this.childNodes.some((child) => child.contains(node)); }
  remove() { this.parentNode?.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; }
  put(node, drop) { const {parentNode: parent} = this; const at = parent.childNodes.indexOf(this); node.remove(); parent.childNodes.splice(at, drop, node); node.parentNode = parent; if (drop) this.parentNode = null; }
  before(node) { this.put(node, 0); }
  replaceWith(node) { this.put(node, 1); }
}
const el = (name, attributes, ...nodes) => new Node(name, attributes, ...nodes);
const isSetting = 'sf-language, [theme-switch]';
const reader = () => el('div', {}, el('span', {}, 'Анна'), el('form', {}, el('input', {type: 'hidden'}), el('sf-button', {text: 'Выйти'}, el('button', {}))));
const searchTool = () => el('sf-button', {'icon-start': 'search', text: 'Поиск'}, el('button', {}));

test('the tools are read through the page\'s wrappers, and search is fixed in the bar', () => {
  const wrapper = el('div', {}, searchTool(), el('sf-button-icon', {icon: 'tune', 'aria-label': 'Настройки'}, el('button', {})), reader());
  const tools = toolLeaves(wrapper).map(describeTool);
  assert.deepEqual(tools.map((tool) => tool.kind), ['fixed', 'control', 'words', 'control']);
  // Nothing to name it by, a field, a set of switches: they stay.
  for (const stays of [el('sf-button-icon', {icon: 'tune'}, el('button', {})), el('input', {type: 'text'}), el('sf-segmented', {}, el('button', {}), el('button', {}))]) assert.equal(describeTool(stays).kind, 'fixed');
});

test('the language leaves a wrapper it shares with search, the wrapper stays, and it comes back to its place', () => {
  const language = el('sf-language', {});
  const nested = el('div', {}, searchTool(), el('div', {}, language, el('sf-button-icon', {'aria-label': 'Настройки'}, el('button', {}))), reader());
  const was = nested.children[1].childNodes.slice();
  const places = new SettingPlaces();
  assert.deepEqual(places.take(nested, isSetting), [language]);
  assert.ok(!nested.contains(language));
  assert.equal(nested.children.length, 3);
  assert.equal(toolLeaves(nested).length, 4);
  // Drawn again while collapsed: the same answer, nothing taken twice.
  assert.deepEqual(places.take(nested, isSetting), [language]);
  places.putBack();
  assert.deepEqual(nested.children[1].childNodes, was);
  assert.equal(places.marks.size, 0);
});

test('a wrapper of settings alone, and a setting alone, go whole as before', () => {
  assert.deepEqual(settingsBesideTools(el('div', {}, el('sf-language', {}), el('sf-segmented', {'theme-switch': ''})), isSetting), []);
  assert.deepEqual(settingsBesideTools(el('div', {}, el('sf-language', {})), isSetting), []);
  assert.deepEqual(settingsBesideTools(el('sf-language', {}), isSetting), []);
});

test('sf-search with a glyph of its own stays, by the port its manifest declares', () => {
  const {port} = JSON.parse(read('src/smart/search/component.json'));
  assert.equal(port.id, 'simai.search-port');
  class SearchHost extends Node { static manifest = {port}; }
  const button = () => el('sf-button-icon', {icon: 'explore', 'aria-label': 'Найти'}, el('button', {}));
  const search = () => new SearchHost('sf-search', {}, button());
  assert.equal(describeTool(button()).kind, 'control');
  assert.equal(describeTool(search()).kind, 'fixed');
  const plain = el('sf-button-icon', {icon: 'tune', 'aria-label': 'Настройки'}, el('button', {}));
  const tools = toolLeaves(el('div', {}, search(), plain)).map(describeTool);
  assert.deepEqual(leaveOrder(tools), [1]);
  // The language leaves it alone in a wrapper with words of its own, too.
  const language = el('sf-language', {});
  assert.deepEqual(settingsBesideTools(el('div', {}, 'Сайт', search(), language), isSetting), [language]);
  // Its code has not come: not known yet, so it stays, and stays after.
  globalThis.customElements = {get: (name) => (name === 'sf-search' ? undefined : class {})};
  try {
    assert.equal(describeTool(el('sf-search', {}, button())).kind, 'fixed');
    assert.equal(describeTool(button()).kind, 'control');
  } finally { delete globalThis.customElements; }
  assert.match(read('src/smart/header-site/index.js'), /customElements\.whenDefined\(name\)\.then\(\(\) => \{ if \(this\.isConnected\) this\.queueFit\(\); \}\);/u);
});

test('a switch of plain buttons, and a wrapper with words of its own, give up the setting alone', () => {
  const theme = el('div', {'theme-switch': ''}, el('button', {}), el('button', {}));
  assert.deepEqual(settingsBesideTools(el('div', {}, searchTool(), theme), isSetting), [theme]);
  assert.deepEqual(settingsBesideTools(theme, isSetting), []);
  const language = el('sf-language', {});
  const worded = el('div', {}, 'Сайт', searchTool(), language);
  assert.deepEqual(settingsBesideTools(worded, isSetting), [language]);
  assert.deepEqual(settingsBesideTools(el('div', {}, worded, reader()), isSetting), [language]);
});

test('a glyph is no name: an icon button without one stays in the bar', () => {
  // Its text is the glyph's own word; the menu drew a row «tune» for it.
  const glyph = () => el('i', {class: 'sf-icon', 'aria-hidden': 'true'}, 'tune');
  assert.equal(describeTool(el('sf-button-icon', {icon: 'tune'}, el('button', {}, glyph()))).kind, 'fixed');
  assert.equal(describeTool(el('sf-button-icon', {icon: 'tune', 'aria-label': 'Настройки'}, el('button', {}, glyph()))).kind, 'control');
  assert.equal(describeTool(el('sf-button-icon', {icon: 'tune'}, el('button', {'aria-label': 'Настройки'}, glyph()))).kind, 'control');
  assert.equal(describeTool(el('sf-button', {}, el('button', {}, glyph(), 'Выйти'))).kind, 'control');
});

test('the panel does not scroll sideways: a long word of a row or a setting breaks in it (GB41, 200% text)', () => {
  const sheet = read('src/smart/header-site/scss/_smart__site_header.scss');
  assert.match(sheet, /\.sf-site-header-moved-row \.sf-button-text-container,\s*\.sf-site-header-setting \.sf-button-text-container \{\s*@if paint\.writes-shape\(\) \{\s*min-inline-size: 0;\s*overflow-wrap: break-word;/u);
  assert.match(sheet, /\n  \.sf-site-header-setting \{\s*@if paint\.writes-shape\(\) \{[^}]*flex-wrap: wrap;/u);
});

test('Larena at 320 and 200%: what cannot leave, and when it is wider than the bar', () => {
  // Search and one icon without a name: 256 of 272.
  assert.equal(bar({screen: 320, scale: 2, tools: [-36, -36, {name: 238}, 84]}).over, false);
  // Two such icons: 344, over; a field of 100 px at 100% beside search: 320.
  assert.equal(bar({screen: 320, scale: 2, tools: [-36, -36, -36, {name: 238}, 84]}).over, true);
  assert.equal(bar({screen: 320, scale: 2, tools: [-36, -100]}).over, true);
  const sheet = read('src/smart/header-site/scss/_smart__site_header.scss');
  assert.match(sheet, /\.sf-site-header-menu-button > button \{\s*@if paint\.writes-shape\(\) \{\s*flex: none;/u);
  assert.match(sheet, /\.sf-site-header-row--over \.sf-site-header-tools \{[^}]*overflow-x: auto;/u);
});

test('the printed first paint holds no state that only a measure gives', () => {
  const code = read('src/smart/header-site/index.js');
  const template = read('src/smart/header-site/js/templates/default.js');
  const sheet = read('src/smart/header-site/scss/_smart__site_header.scss');
  // What the printer saves is the bar after its measure: a mark the measure
  // puts on and never takes off would be printed as if the reader's bar had
  // been measured. The measure only takes off the mark the drawing put on.
  const names = (pattern) => [...code.matchAll(pattern)].map((match) => match[1]);
  const added = names(/row\.classList\.add\('([\w-]+)'\)/gu);
  const removed = names(/row\.classList\.remove\('([\w-]+)'\)/gu);
  assert.ok(added.length > 0);
  for (const name of added) assert.ok(removed.includes(name), `${name} stays on the measured row and is printed`);
  assert.match(template, /class="sf-site-header-row sf-site-header-row--unmeasured /u);
  // Both ways out of the measure, collapsed or not.
  assert.equal(removed.filter((name) => name === 'sf-site-header-row--unmeasured').length, 2);
  // The printed row and a row just drawn do not widen the page.
  assert.match(sheet, /&\[data-sf-static\] \.sf-site-header-row \{\s*@if paint\.writes-shape\(\) \{\s*overflow-x: clip;/u);
  // Wide or collapsed: a wide row at 200% was 12 px wider than the page for a
  // frame. It keeps the mark while its menu has not drawn (navNeeds is null).
  assert.match(sheet, /\n\.sf-site-header-row--unmeasured \{\s*overflow-x: clip;/u);
  assert.match(read('src/smart/header-site/index.js'), /if \(!nav\?\.firstElementChild \|\| this\.navNeeds\(nav\)\) row\.classList\.remove\('sf-site-header-row--unmeasured'\);/u);
  const folder = new URL('../src/smart/header-site/static/default/', import.meta.url);
  const printed = readdirSync(folder).filter((name) => name.endsWith('.html'));
  assert.ok(printed.length >= 4);
  for (const name of printed) {
    const html = readFileSync(new URL(name, folder), 'utf8');
    assert.match(html, /<header class="sf-site-header [^>]*data-sf-static/u, name);
    assert.doesNotMatch(html, /sf-site-header-(?:row--|out\b|cut\b)/u, name);
  }
});
