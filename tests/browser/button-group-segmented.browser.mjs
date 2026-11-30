#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// The segmented appearance of sf-button-group (simai/ui-source#4), measured on
// the built bytes:
//   - the track is exactly as tall as a button of the same size and spacing, at
//     every step of the ladder and on both sides of the 60rem breakpoint, and
//     the segments inside take the compact step (simai/ui-source#9) -- text,
//     icon-only, spacing="compact" and the theme switch alike;
//   - the plate sits under the selected segment, moves with the selection, and
//     never changes a segment's width;
//   - the dimmed ink of a segment that is not selected, and its count, reach
//     4.5:1 over the track composited over the surfaces 0 to 3, in both themes;
//     the ink on either plate reaches 4.5:1 over the plate;
//   - full-width fills its container; each segment starts at its own width and
//     the rest is shared equally, a label on one line (owner decision C47 A);
//   - an icon-only segment is square and keeps its label as its name, and a
//     count is part of the name;
//   - the keyboard is the group's own: arrows, Home and End, one tab stop,
//     disabled items skipped, change on the host; the ring is visible;
//   - labels that do not fit on one line fold the track into an sf-dropdown of
//     the same size, the track out of sight, the page not wider (C47 C); a
//     track of a size sf-dropdown lacks (1/3) scrolls inside itself instead;
//   - no join border reaches a segment, a narrow page does not scroll sideways,
//     reduced motion stops the transitions and forced colours keep the plate;
//   - radius, as on sf-button (R14, VL-113): the track takes the radius a
//     button of that value has and the plate is it less the padding, never
//     under a2 (rounded: both pills, square: both square),
//     --sf-button-group-radius sets the track's, and a joined group rounds its
//     outer corners;
//   - with a name the group is a form field: the submitted FormData holds
//     name=value, a reset brings back the written value, a disabled group is
//     left out, and a group without a name adds nothing.
import {resolve, join} from 'node:path';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);

const SHEETS = ['core/core/css/core.css', 'component/component/icons/css/icons.css', 'component/component/buttons/css/buttons.css', 'component/component/button-group/css/button-group.css'];
const SCRIPTS = ['core/core/js/core.js', 'core/core/js/smart-base.js', 'smart/smart/icon/js/icon.js', 'smart/smart/button/js/button.js',
  'component/component/button-group/js/button-group.js', 'smart/smart/segmented/js/segmented.js'];
const SIZES = ['1/3', '1/2', '1', '2', '3'];

const failures = [];
const evidence = {};
const check = (name, pass, detail = {}) => { if (!pass) failures.push({name, ...detail}); };

const browser = await chromium.launch();

async function open({width = 1000, theme = 'light', body = '', reducedMotion = 'no-preference', forcedColors = 'none', motion = false} = {}) {
  const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion, forcedColors});
  // core.js added as an inline module cannot work out its own address; every
  // probe that adds it this way sees that one error, and it changes nothing here.
  page.on('pageerror', (error) => { if (!/publicPath/u.test(error.message)) failures.push({name: 'page error', said: error.message}); });
  await page.setContent(`<!doctype html><html lang="ru" class="theme-${theme}"><head><meta charset="utf-8">${motion ? '' : '<style>*,*::before,*::after{transition:none!important;animation:none!important}</style>'}</head><body style="margin:16px">${body}</body></html>`);
  for (const path of SHEETS) await page.addStyleTag({path: join(out, path)});
  for (const path of SCRIPTS) await page.addScriptTag({path: join(out, path), type: 'module'}).catch(() => {});
  await page.waitForFunction(() => customElements.get('sf-button-group') && customElements.get('sf-button'));
  await page.waitForTimeout(600);
  return page;
}

const items = (list) => `items='${JSON.stringify(list)}'`;
const THREE = [{value: 'all', label: 'Все', count: 24}, {value: 'light', label: 'Светлые', count: 17}, {value: 'dark', label: 'Тёмные', count: 7}];
const ICONS = [{value: 'list', label: 'Список', icon: 'list', 'icon-only': true}, {value: 'grid', label: 'Сетка', icon: 'grid_view', 'icon-only': true}];

try {
  // 1. The ladder (simai/ui-source#9): the track is as tall as a button of the
  //    same size and spacing; a segment takes the compact step, and at 1/3, where
  //    compact is no smaller, it is the button less a2 on each side. The same
  //    holds for an icon-only group, a compact group and the theme switch.
  for (const width of [1000, 390]) {
    const body = SIZES.map((size) => `<div data-row="${size}" style="display:flex;gap:16px;align-items:flex-start;margin-block-end:8px">
      <sf-button size="${size}" text="Кнопка" class="normal"></sf-button>
      <sf-button size="${size}" spacing="compact" text="Кнопка" class="compact"></sf-button>
      <sf-segmented appearance="track" size="${size}" aria-label="Период" value="all" class="text" ${items(THREE)}></sf-segmented>
      <sf-segmented appearance="track" size="${size}" aria-label="Вид" value="list" class="icons" ${items(ICONS)}></sf-segmented>
      <sf-segmented appearance="track" size="${size}" spacing="compact" aria-label="Период" value="all" class="dense" ${items(THREE)}></sf-segmented>
      <sf-segmented appearance="track" size="${size}" theme-switch class="theme"></sf-segmented>
    </div>`).join('');
    const page = await open({width, body});
    await page.waitForFunction(() => document.querySelectorAll('sf-segmented.theme .sf-button-group > button').length === 15);
    const ladder = await page.evaluate((sizes) => sizes.map((size) => {
      const row = document.querySelector(`[data-row="${size}"]`);
      const height = (node) => node.getBoundingClientRect().height;
      const measure = (name) => {
        const group = row.querySelector(`sf-segmented.${name} .sf-button-group`);
        const style = getComputedStyle(group);
        const nodes = [...group.querySelectorAll(':scope > button')];
        return {
          track: height(group), padding: parseFloat(style.paddingTop), gap: parseFloat(style.columnGap),
          segments: nodes.map(height), widths: nodes.map((node) => node.getBoundingClientRect().width),
          borders: nodes.flatMap((node) => {
            const own = getComputedStyle(node);
            return [own.borderTopWidth, own.borderRightWidth, own.borderBottomWidth, own.borderLeftWidth];
          }),
          radius: parseFloat(style.borderTopLeftRadius), plateRadius: parseFloat(getComputedStyle(nodes[0]).borderTopLeftRadius),
        };
      };
      return {
        size, button: height(row.querySelector('sf-button.normal > button')), compact: height(row.querySelector('sf-button.compact > button')),
        buttonRadius: parseFloat(getComputedStyle(row.querySelector('sf-button.normal > button')).borderTopLeftRadius),
        a2: ((probe) => { probe.style.borderTopLeftRadius = 'var(--sf-a2)'; row.append(probe); const value = parseFloat(getComputedStyle(probe).borderTopLeftRadius); probe.remove(); return value; })(document.createElement('div')),
        text: measure('text'), icons: measure('icons'), dense: measure('dense'), theme: measure('theme'),
      };
    }), SIZES);
    evidence[`ladder@${width}`] = ladder.map(({size, button, compact, text, dense, theme}) => ({
      size, button, compact, track: text.track, segment: text.segments[0], padding: text.padding, denseTrack: dense.track, themeTrack: theme.track,
    }));
    const near = (a, b) => Math.abs(a - b) < 0.01;
    for (const row of ladder) {
      const at = `size ${row.size} at ${width}px`;
      // The compact step, or at 1/3 (no smaller compact button) the button less a2 on each side.
      const segment = row.compact < row.button ? row.compact : row.button - 2 * row.text.padding;
      for (const kind of ['text', 'icons', 'theme']) {
        const group = row[kind];
        check(`${at} ${kind}: the track is as tall as the button`, near(group.track, row.button), {size: row.size, button: row.button, ...group});
        check(`${at} ${kind}: a segment takes the compact step`, group.segments.every((value) => near(value, segment)) && segment < row.button, {size: row.size, segment, ...group});
        check(`${at} ${kind}: the gap is the padding`, near(group.gap, group.padding) && group.padding > 0, group);
        // R14 (VL-113, group build 23 F4): the track has the button's radius;
        // the plate is the track's less the padding, never under a2.
        check(`${at} ${kind}: the track has the button's radius (R14)`, near(group.radius, row.buttonRadius), {buttonRadius: row.buttonRadius, ...group});
        check(`${at} ${kind}: the plate is max(a2, track radius - padding) (R14)`, near(group.plateRadius, Math.max(row.a2, group.radius - group.padding)), {a2: row.a2, ...group});
        check(`${at} ${kind}: no segment has a border`, group.borders.every((value) => value === '0px'), group);
      }
      check(`${at}: an icon-only segment is square`, row.icons.segments.every((value, index) => near(value, row.icons.widths[index])), row.icons);
      check(`${at}: a compact group is as tall as a compact button`, near(row.dense.track, row.compact) && row.dense.segments.every((value) => value < row.compact), {compact: row.compact, ...row.dense});
    }
    await page.close();
  }

  // 2. The plate follows the selection and keeps the widths; no join border.
  {
    // motion: the page keeps the transitions, so the slide can be read.
    const page = await open({motion: true, body: `<sf-segmented id="g" appearance="track" aria-label="Тема" value="all" ${items(THREE)}></sf-segmented>`});
    // Since 1.4.0 (owner decision D11c) the plate is one element that slides
    // under the selected segment: the segments draw no fill of their own.
    const read = () => page.evaluate(() => {
      const plate = document.querySelector('#g .sf-button-group-plate');
      const box = plate.getBoundingClientRect();
      const style = getComputedStyle(plate);
      return {
        plate: {state: plate.parentElement.dataset.plate || null, fill: style.backgroundColor, x: box.x, y: box.y, width: box.width, height: box.height, transition: style.transitionDuration},
        rows: [...document.querySelectorAll('#g .sf-button-group > button')].map((node) => {
          const own = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          return {
            value: node.dataset.sfButtonGroupValue, checked: node.getAttribute('aria-checked'), fill: own.backgroundColor,
            x: rect.x, y: rect.y, width: rect.width, height: rect.height,
            borders: [own.borderTopWidth, own.borderRightWidth, own.borderBottomWidth, own.borderLeftWidth],
            segmentClass: [...node.classList].some((name) => name.startsWith('segment-')),
          };
        }),
      };
    });
    const transparent = (fill) => fill === 'rgba(0, 0, 0, 0)' || fill === 'transparent';
    const before = await read();
    await page.evaluate(() => document.getElementById('g').select('dark'));
    await page.waitForTimeout(40);
    const moving = await read();
    await page.waitForTimeout(400);
    const after = await read();
    evidence.plate = {before, moving: moving.plate, after};
    for (const [label, state, selected] of [['before', before, 'all'], ['after', after, 'dark']]) {
      const {plate, rows} = state;
      const chosen = rows.find((row) => row.value === selected);
      check(`plate ${label}: no segment paints a fill of its own`, rows.every((row) => transparent(row.fill)), {rows});
      check(`plate ${label}: the plate is filled and stands under the selected segment`,
        plate.state === 'placed' && !transparent(plate.fill) && Math.abs(plate.x - chosen.x) < 0.5 && Math.abs(plate.y - chosen.y) < 0.5
          && Math.abs(plate.width - chosen.width) < 0.5 && Math.abs(plate.height - chosen.height) < 0.5, {plate, chosen});
      check(`plate ${label}: aria-checked follows`, rows.every((row) => (row.value === selected) === (row.checked === 'true')), {rows});
      check(`plate ${label}: no join border and no join class`, rows.every((row) => row.borders.every((width) => width === '0px') && !row.segmentClass), {rows});
    }
    check('plate moving: it slides in about 0.2s', moving.plate.state === 'moving' && moving.plate.transition.split(',').some((value) => Math.abs(parseFloat(value) - 0.2) < 0.001), moving.plate);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.evaluate(() => document.getElementById('g').select('light'));
    await page.waitForTimeout(40);
    const reduced = await read();
    check('plate under reduced motion: it moves at once', reduced.plate.transition.split(',').every((value) => parseFloat(value) === 0), reduced.plate);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    check('the plate does not change a segment width', before.rows.every((row, index) => Math.abs(row.width - after.rows[index].width) < 0.01), {before: before.rows, after: after.rows});
    await page.close();
  }

  // 3. Contrast over the track on surfaces 0 to 3, both themes; ink on both plates.
  for (const theme of ['light', 'dark']) {
    const body = [0, 1, 2, 3].map((step) => `<div class="surface" style="background-color:var(--sf-surface-${step});padding:8px">
      <sf-segmented appearance="track" aria-label="Тема" value="all" data-step="${step}" ${items(THREE)}></sf-segmented>
      <sf-segmented appearance="track" plate="raised" aria-label="Тема" value="all" data-raised="${step}" ${items(THREE)}></sf-segmented>
      <sf-segmented appearance="track" scheme="secondary" aria-label="Тема" value="all" data-secondary="${step}" ${items(THREE)}></sf-segmented>
      <sf-segmented appearance="track" scheme="on-surface" aria-label="Тема" value="all" data-on-surface="${step}" ${items(THREE)}></sf-segmented>
    </div>`).join('');
    const page = await open({theme, body});
    const rows = await page.evaluate(() => {
      const probe = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
      // The browser resolves every colour syntax it computes (rgb, color(srgb),
      // color-mix results) into straight sRGB bytes with alpha.
      const rgba = (value) => {
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = '#000';
        probe.fillStyle = value;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
      };
      const over = (top, bottom) => top.slice(0, 3).map((channel, index) => channel * top[3] + bottom[index] * (1 - top[3]));
      const luminance = (rgb) => {
        const [r, g, b] = rgb.map((value) => {
          const channel = value / 255;
          return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (a, b) => {
        const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (high + 0.05) / (low + 0.05);
      };
      const result = [];
      for (const surface of document.querySelectorAll('.surface')) {
        const page = rgba(getComputedStyle(surface).backgroundColor);
        for (const host of surface.querySelectorAll('sf-segmented')) {
          const kind = host.dataset.raised ? 'raised' : host.dataset.secondary ? 'secondary' : host.dataset.onSurface ? 'on-surface' : 'primary';
          const root = host.querySelector('.sf-button-group');
          const track = over(rgba(getComputedStyle(root).backgroundColor), page);
          const [selected, rest] = [root.querySelector('button.active'), root.querySelector('button:not(.active)')];
          const ink = over(rgba(getComputedStyle(rest.querySelector('.sf-button-text-container')).color), track);
          const count = over(rgba(getComputedStyle(rest.querySelector('.sf-button-group-count')).color), track);
          const plate = over(rgba(getComputedStyle(selected).backgroundColor), track);
          const plateInk = over(rgba(getComputedStyle(selected.querySelector('.sf-button-text-container')).color), plate);
          result.push({
            step: Number(host.dataset.step ?? host.dataset.raised ?? host.dataset.secondary ?? host.dataset.onSurface), kind,
            text: Number(contrast(ink, track).toFixed(2)), count: Number(contrast(count, track).toFixed(2)), plate: Number(contrast(plateInk, plate).toFixed(2)),
          });
        }
      }
      return result;
    });
    evidence[`contrast-${theme}`] = rows;
    for (const row of rows) {
      check(`${theme} surface ${row.step} ${row.kind}: unselected text over the track ≥ 4.5:1`, row.text >= 4.5, row);
      check(`${theme} surface ${row.step} ${row.kind}: unselected count over the track ≥ 4.5:1`, row.count >= 4.5, row);
      check(`${theme} surface ${row.step} ${row.kind}: ink on the plate ≥ 4.5:1`, row.plate >= 4.5, row);
    }
    await page.close();
  }

  // 4. Full width, icon-only names, counts in the name, narrow pages.
  {
    const page = await open({width: 390, body: `
      <div id="box" style="inline-size:320px"><sf-segmented id="full" appearance="track" full-width aria-label="Период" value="d" ${items([{value: 'd', label: 'День'}, {value: 'w', label: 'Неделя'}, {value: 'm', label: 'Месяц'}])}></sf-segmented></div>
      <sf-segmented id="icons" appearance="track" aria-label="Вид" value="list" ${items(ICONS)}></sf-segmented>
      <sf-segmented id="named" appearance="track" aria-label="Фильтр" value="all" ${items([{value: 'all', label: 'Все', count: 24}, {value: 'dark', label: 'Тёмные', count: 7, 'aria-label': 'Тёмные эффекты'}])}></sf-segmented>
      <sf-segmented id="long" appearance="track" aria-label="Много" value="a" ${items('abcdefghij'.split('').map((value) => ({value, label: `Пункт ${value}`})))}></sf-segmented>
      <sf-segmented id="small" appearance="track" size="1/3" aria-label="Мелко" value="a" ${items('abcdefghij'.split('').map((value) => ({value, label: `Пункт ${value}`})))}></sf-segmented>`});
    const full = await page.evaluate(() => {
      const box = document.getElementById('box').getBoundingClientRect();
      const root = document.querySelector('#full .sf-button-group');
      const segments = [...root.querySelectorAll(':scope > button')];
      return {box: box.width, track: root.getBoundingClientRect().width,
        segments: segments.map((node) => node.getBoundingClientRect().width),
        labels: segments.map((node) => node.querySelector('.sf-button-text-container')?.getBoundingClientRect().width ?? 0),
        lines: segments.map((node) => (() => { const text = node.querySelector('.sf-button-text-container'); if (!text) return 0; const range = document.createRange(); range.selectNodeContents(text); return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size; })())};
    });
    evidence.fullWidth = full;
    check('full-width fills its container', Math.abs(full.track - full.box) < 0.01, full);
    // C47 A: a segment is as wide as its label plus an equal share of the rest
    // (flex 1 1 auto), so the labels' differences stay the segments'.
    const extra = full.segments.map((width, index) => width - full.labels[index]);
    check('full-width segments start at their labels\' widths and share the rest equally', full.segments.length === 3
      && full.labels.every((width) => width > 0) && extra.every((value) => Math.abs(value - extra[0]) < 0.5), {...full, extra});
    check('full-width labels stay on one line', full.lines.every((count) => count === 1), full);
    for (const name of ['Список', 'Сетка']) {
      check(`icon-only segment is named ${name}`, (await page.getByRole('radio', {name, exact: true}).count()) === 1);
    }
    const hidden = await page.evaluate(() => [...document.querySelectorAll('#icons .sf-button-group-label--hidden')].map((node) => node.getBoundingClientRect().width));
    check('an icon-only label is not seen', hidden.length === 2 && hidden.every((width) => width <= 1), {hidden});
    check('a count is part of the name', (await page.getByRole('radio', {name: 'Все 24', exact: true}).count()) === 1);
    check('an aria-label carries the count', (await page.getByRole('radio', {name: 'Тёмные эффекты 7', exact: true}).count()) === 1);
    const narrow = await page.evaluate(() => {
      const host = document.getElementById('long');
      const root = host.querySelector('.sf-button-group');
      const dropdown = host.querySelector('sf-dropdown');
      // sf-dropdown draws no box of its own: its place is the fold's box.
      const rect = host.querySelector('.sf-button-group-narrow')?.getBoundingClientRect();
      const small = document.querySelector('#small .sf-button-group');
      return {page: document.documentElement.scrollWidth, viewport: innerWidth, folded: host.hasAttribute('data-sf-folded'),
        dropdown: Boolean(dropdown), dropdownLeft: rect?.left ?? null, dropdownRight: rect?.right ?? null,
        trackVisibility: getComputedStyle(root).visibility, trackInert: Boolean(root.closest('[inert]')) || root.inert === true,
        smallFolded: document.getElementById('small').hasAttribute('data-sf-folded'), smallTrack: small.scrollWidth, smallVisible: small.clientWidth};
    });
    evidence.narrow = narrow;
    check('a track whose labels do not fit folds into an sf-dropdown (C47 C)', narrow.folded && narrow.dropdown, narrow);
    check('the folded track is out of sight; the dropdown stays in the page', narrow.trackVisibility === 'hidden'
      && narrow.dropdownLeft >= 0 && narrow.dropdownRight <= narrow.viewport + 0.5, narrow);
    check('a long size 1/3 track scrolls inside itself (no dropdown of that size)', !narrow.smallFolded && narrow.smallTrack > narrow.smallVisible, narrow);
    check('a narrow page does not scroll sideways', narrow.page <= narrow.viewport, narrow);
    await page.close();
  }

  // 5. The keyboard is the group's own; the ring is seen.
  {
    const page = await open({body: `<button id="before">до</button>
      <sf-segmented id="k" appearance="track" aria-label="Тема" value="a" ${items([{value: 'a', label: 'А'}, {value: 'b', label: 'Б', disabled: true}, {value: 'c', label: 'В'}, {value: 'd', label: 'Г'}])}></sf-segmented>`});
    await page.evaluate(() => { window.__changes = []; document.getElementById('k').addEventListener('change', (event) => window.__changes.push(event.detail.value)); });
    await page.focus('#before');
    await page.keyboard.press('Tab');
    const state = () => page.evaluate(() => {
      const host = document.getElementById('k');
      const buttons = [...host.querySelectorAll('button[role="radio"]')];
      const focused = document.activeElement;
      const style = getComputedStyle(focused);
      return {
        value: host.value, focused: focused.dataset?.sfButtonGroupValue, stops: buttons.filter((node) => node.tabIndex === 0).map((node) => node.dataset.sfButtonGroupValue),
        ring: focused.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0, role: host.querySelector('.sf-button-group').getAttribute('role'),
      };
    });
    const start = await state();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    const right = await state();
    await page.keyboard.press('End');
    await page.waitForTimeout(150);
    const end = await state();
    await page.keyboard.press('Home');
    await page.waitForTimeout(150);
    const home = await state();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(150);
    const wrap = await state();
    const changes = await page.evaluate(() => window.__changes);
    evidence.keyboard = {start, right, end, home, wrap, changes};
    check('Tab lands on the selected segment, with a visible ring', start.focused === 'a' && start.ring && start.role === 'radiogroup', start);
    check('one tab stop', [start, right, end, home, wrap].every((row) => row.stops.length === 1 && row.stops[0] === row.value), {start, right, end, home, wrap});
    check('ArrowRight skips the disabled segment', right.value === 'c' && right.focused === 'c', right);
    check('End and Home', end.value === 'd' && home.value === 'a', {end, home});
    check('ArrowLeft wraps to the last', wrap.value === 'd' && wrap.focused === 'd' && wrap.ring, wrap);
    check('change fires once per move', JSON.stringify(changes) === JSON.stringify(['c', 'd', 'a', 'd']), {changes});
    await page.close();
  }

  // 6. Reduced motion, right to left, forced colours.
  {
    const page = await open({reducedMotion: 'reduce', body: `<div dir="rtl"><sf-segmented id="r" appearance="track" aria-label="Тема" value="a" ${items([{value: 'a', label: 'Первый'}, {value: 'b', label: 'Второй'}])}></sf-segmented></div>`});
    // The probe's own reset turns transitions off everywhere; read the sheet's rule instead.
    const motion = await page.evaluate(() => {
      document.head.querySelector('style').remove();
      const buttons = [...document.querySelectorAll('#r button')];
      return {duration: getComputedStyle(buttons[0]).transitionDuration, firstRight: buttons[0].getBoundingClientRect().left > buttons[1].getBoundingClientRect().left};
    });
    evidence.motion = motion;
    check('reduced motion: no transition', motion.duration.split(',').every((value) => parseFloat(value) === 0), motion);
    check('right to left: the first segment stands at the start', motion.firstRight, motion);
    await page.close();
    const forced = await open({forcedColors: 'active', body: `<sf-segmented id="f" appearance="track" aria-label="Тема" value="a" ${items([{value: 'a', label: 'Первый'}, {value: 'b', label: 'Второй'}])}></sf-segmented>`});
    const colors = await forced.evaluate(() => [...document.querySelectorAll('#f button')].map((node) => getComputedStyle(node).backgroundColor));
    evidence.forcedColors = colors;
    check('forced colours: the selected plate still differs', colors[0] !== colors[1], {colors});
    await forced.close();
  }

  // 7. radius: the track takes it, the plate stays concentric.
  {
    const RADII = ['', 'default', 'square', 'rounded'];
    const body = ['1', '3'].flatMap((size) => RADII.map((radius) => `<div style="margin-block-end:8px"><sf-segmented appearance="track" size="${size}" ${radius ? `radius="${radius}"` : ''} data-size="${size}" data-radius="${radius || 'none'}" aria-label="Период" value="all" ${items(THREE)}></sf-segmented></div>`)).join('')
      + `<div style="--sf-button-group-radius:10px"><sf-segmented id="var" appearance="track" aria-label="Период" value="all" ${items(THREE)}></sf-segmented></div>`
      + `<div style="--sf-button-group-radius:10px"><sf-segmented id="var-square" appearance="track" radius="square" aria-label="Период" value="all" ${items(THREE)}></sf-segmented></div>`
      + `<sf-segmented id="joined" appearance="buttons" radius="rounded" aria-label="Период" value="all" ${items(THREE)}></sf-segmented>`;
    const page = await open({body});
    const rows = await page.evaluate(() => {
      const read = (host) => {
        const root = host.querySelector('.sf-button-group');
        const plate = root.querySelector('button.active');
        const style = getComputedStyle(root);
        return {
          size: host.dataset.size, radius: host.dataset.radius ?? host.id,
          track: parseFloat(style.borderTopLeftRadius), trackHeight: root.getBoundingClientRect().height,
          plate: parseFloat(getComputedStyle(plate).borderTopLeftRadius), plateHeight: plate.getBoundingClientRect().height,
          padding: parseFloat(style.paddingTop),
        };
      };
      const probe = document.createElement('div');
      probe.style.borderTopLeftRadius = 'var(--sf-radius--ui)';
      document.body.append(probe);
      const named = parseFloat(getComputedStyle(probe).borderTopLeftRadius);
      probe.style.borderTopLeftRadius = 'var(--sf-a2)';
      const a2 = parseFloat(getComputedStyle(probe).borderTopLeftRadius);
      probe.remove();
      const joined = [...document.querySelectorAll('#joined .sf-button-group > sf-button > .sf-button')].map((node) => {
        const style = getComputedStyle(node);
        return {start: parseFloat(style.borderStartStartRadius), end: parseFloat(style.borderStartEndRadius), height: node.getBoundingClientRect().height};
      });
      return {
        rows: [...document.querySelectorAll('sf-segmented[data-radius]')].map(read),
        variable: read(document.getElementById('var')), variableSquare: read(document.getElementById('var-square')),
        named, a2, joined,
      };
    });
    evidence.radius = rows;
    // R14 (VL-113, group build 23 F4): the radius names the track's corners,
    // a button's; the plate is the track's less the padding, never under a2.
    const concentric = (row) => Math.abs(row.plate - (row.track === 0 ? 0 : Math.max(rows.a2, row.track - row.padding))) < 0.01;
    for (const row of rows.rows) {
      check(`radius ${row.radius} size ${row.size}: the plate is max(a2, the track's radius - the padding)`, concentric(row), {row, a2: rows.a2});
      if (row.radius === 'none') check(`radius none size ${row.size}: the plate has the button's UI radius`, row.plate > 0, row);
      if (row.radius === 'default') check(`radius default size ${row.size}: the track takes --sf-radius--ui, as sf-button`, Math.abs(row.track - rows.named) < 0.01 && row.plate > 0, {row, named: rows.named});
      if (row.radius === 'square') check(`radius square size ${row.size}: track and plate are square`, row.plate === 0 && row.track === 0, row);
      if (row.radius === 'rounded') check(`radius rounded size ${row.size}: plate and track are pills`, row.track >= row.trackHeight / 2 && row.plate >= row.plateHeight / 2, row);
    }
    check('--sf-button-group-radius sets the track, the plate follows', rows.variable.track === 10 && concentric(rows.variable), rows.variable);
    check('the radius attribute wins over --sf-button-group-radius', rows.variableSquare.plate === 0 && concentric(rows.variableSquare), rows.variableSquare);
    const [first, middle, last] = rows.joined;
    check('a joined group with radius rounded rounds its outer corners, not its joins',
      first.start >= first.height / 2 && first.end === 0 && middle.start === 0 && middle.end === 0 && last.start === 0 && last.end >= last.height / 2, rows.joined);
    await page.close();
  }

  // 8. A named group is a form field.
  {
    const PERIOD = [{value: 'd', label: 'День'}, {value: 'w', label: 'Неделя'}, {value: 'm', label: 'Месяц'}];
    const page = await open({body: `<form id="form">
      <sf-segmented id="period" appearance="track" name="period" value="w" aria-label="Период" ${items(PERIOD)}></sf-segmented>
      <sf-segmented id="off" appearance="track" name="off" value="d" disabled aria-label="Выключено" ${items(PERIOD)}></sf-segmented>
      <sf-segmented id="nameless" appearance="track" value="d" aria-label="Без имени" ${items(PERIOD)}></sf-segmented>
      <button id="send" type="submit">Отправить</button>
    </form>`});
    await page.evaluate(() => {
      window.__payloads = [];
      document.getElementById('form').addEventListener('submit', (event) => {
        event.preventDefault();
        window.__payloads.push([...new FormData(event.target)]);
      });
    });
    const submit = async () => {
      await page.click('#send');
      return page.evaluate(() => window.__payloads.at(-1));
    };
    const initial = await submit();
    await page.locator('#period').getByRole('radio', {name: 'Месяц', exact: true}).click();
    await page.waitForTimeout(150);
    const chosen = await submit();
    await page.evaluate(() => document.getElementById('form').reset());
    await page.waitForTimeout(150);
    const reset = await page.evaluate(() => ({value: document.getElementById('period').value, checked: document.querySelector('#period button[aria-checked="true"]')?.dataset.sfButtonGroupValue}));
    const afterReset = await submit();
    await page.evaluate(() => document.getElementById('off').removeAttribute('disabled'));
    await page.waitForTimeout(150);
    const enabled = await submit();
    evidence.form = {initial, chosen, reset, afterReset, enabled};
    check('the form submits name=value', JSON.stringify(initial) === JSON.stringify([['period', 'w']]), {initial});
    check('a choice is submitted', JSON.stringify(chosen) === JSON.stringify([['period', 'm']]), {chosen});
    check('a reset brings back the written value', reset.value === 'w' && reset.checked === 'w' && JSON.stringify(afterReset) === JSON.stringify([['period', 'w']]), {reset, afterReset});
    check('a disabled group is left out, and joins once enabled', JSON.stringify(enabled) === JSON.stringify([['period', 'w'], ['off', 'd']]), {enabled});
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify(evidence));
if (failures.length) { console.error(JSON.stringify({failures}, null, 1)); process.exit(1); }
console.log('BUTTON_GROUP_SEGMENTED_OK');
