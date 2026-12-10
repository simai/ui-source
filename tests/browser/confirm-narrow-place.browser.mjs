#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// sf-confirm 1.6.1 on the built bytes: the narrow form of the answers turns on
// by the width of the place, not only by the screen (View round 36, return R1;
// ui-control control/evidence/2026-12-08-confirm-narrow-by-own-width).
// Light and dark, ltr and rtl, three loads each; presses are real.
// - a narrow place on a wide screen (288 px with --sf-space-1 inside, 1440):
//   the answers' row does not fit even with its labels broken, so the row is
//   marked data-narrow and the answers stand in the narrow form, inside the
//   plate, the place does not scroll sideways, its padding holds on four
//   sides, the group's gap between the answers; both answers are pressed;
// - a wide place on a wide screen: the row, no mark;
// - a place where the row fits with its labels broken: still the row, no mark
//   (the form changes only when the row does not fit);
// - the place made wide and narrow again: the row comes back and goes;
// - a label that wraps in its half (sf-confirm 1.6.2, GB30, coordinator
//   decision (a): sf-button 1.24.0 wraps a word wider than its button inside
//   it): a word wider than half the place stands the answers one under the
//   other, at size 1 and 1/2; the same words in a wide place keep the row;
//   short labels in the narrow place keep the row, no mark;
// - at the threshold (desk return R1 of 1.6.2, mutant m4): «Да» / «Нет» at
//   size 1 in a 208 px place at 1440 take the narrow form, and in their
//   halves the labels would give up only part of the button's padding (less
//   than their own text inset): the answers stand one under the other;
// - below sm the screen's halves are unchanged by 1.6.2 (mutant m5): at a 511
//   px screen «Достопримечательность» / «Отмена» at size 1 keep the halves,
//   the word giving up part of its padding without standing them under;
// - a narrow screen (375): the sheet's own narrow form, no mark;
// - no error reaches the page (a resize loop is one; the bundles' own
//   publicPath error of a page without a script address is left out, as in
//   the other probes of this kind).
import {resolve, join} from 'node:path';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const styles = [
  'core/core/css/core.css', 'core/core/css/utility.full.css',
  'component/component/buttons/css/buttons.css',
  'smart/smart/confirm/css/confirm.css',
].map((p) => join(out, p));
const modules = [
  'core/core/lang/ru.js', 'core/core/js/core.js', 'core/core/js/smart-base.js', 'smart/smart/icon/js/icon.js',
  'smart/smart/button/js/button.js',
  'smart/smart/confirm/js/confirm.js',
].map((p) => join(out, p));
const absent = [...styles, ...modules].filter((path) => !existsSync(path));
if (absent.length) throw new Error(`${absent.length} build asset(s) not found under ${out}: ${absent.join(', ')}`);

const failures = [];
const errors = [];
const seen = [];
const browser = await chromium.launch({headless: true, channel: process.env.PROBE_CHANNEL || undefined, ignoreDefaultArgs: ['--hide-scrollbars']});

// The place, the plate and the answers, as drawn.
const read = () => {
  const box = document.getElementById('box');
  const ask = document.getElementById('ask');
  const plate = ask.querySelector('.sf-confirm');
  const actions = ask.querySelector('.sf-confirm__actions');
  const style = getComputedStyle(box);
  const plateStyle = getComputedStyle(plate);
  const e = box.getBoundingClientRect();
  const p = plate.getBoundingClientRect();
  const inner = {left: p.left + parseFloat(plateStyle.paddingLeft), right: p.right - parseFloat(plateStyle.paddingRight)};
  const rects = [...actions.querySelectorAll('button')].map((node) => node.getBoundingClientRect());
  const round = (value) => Math.round(value * 100) / 100;
  const ruler = document.createElement('div');
  ruler.style.cssText = 'position: absolute; inline-size: var(--sf-gap--actions); block-size: 0';
  box.append(ruler);
  const gapToken = round(ruler.getBoundingClientRect().width);
  ruler.remove();
  const beside = rects.length === 2 && Math.abs(rects[0].top - rects[1].top) < 1;
  return {
    narrow: actions.hasAttribute('data-narrow'), stacked: actions.hasAttribute('data-stacked'), display: getComputedStyle(actions).display,
    form: rects.length === 2 ? (beside ? 'beside' : 'under') : null,
    gap: rects.length === 2 ? round(beside ? Math.max(rects[1].left - rects[0].right, rects[0].left - rects[1].right) : rects[1].top - rects[0].bottom) : null,
    gapToken,
    widths: rects.map((rect) => round(rect.width)),
    wordOut: round(Math.max(0, ...[...actions.querySelectorAll('button')].map((button) => {
      const range = document.createRange();
      range.selectNodeContents(button.querySelector('.sf-button-text-container') || button);
      const half = button.getBoundingClientRect();
      return Math.max(0, ...[...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.max(half.left - rect.left, rect.right - half.right)));
    }))),
    overPlate: round(Math.max(0, ...rects.map((rect) => Math.max(inner.left - rect.left, rect.right - inner.right)))),
    sideways: box.scrollWidth - box.clientWidth,
    bar: box.offsetHeight - box.clientHeight,
    padding: [style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight].map(parseFloat),
    plateFrom: [round(p.top - e.top), round(e.bottom - p.bottom), round(p.left - e.left), round(e.right - p.right)],
    errors: window.__errors.slice(),
    events: window.__events.slice(),
  };
};

try {
  for (const theme of ['light', 'dark']) {
    for (const dir of ['ltr', 'rtl']) {
      for (let load = 1; load <= 3; load += 1) {
        const tag = `${theme} ${dir} load ${load}`;
        const note = (name, got) => failures.push({case: `${tag}: ${name}`, got});
        const page = await browser.newPage({viewport: {width: 1440, height: 900}});
        page.on('pageerror', (error) => { if (!/Automatic publicPath/u.test(error.message)) errors.push(`${tag}: ${error.message}`); });
        await page.setContent(`<!doctype html><html class="theme-${theme}" lang="ru" dir="${dir}"><head><meta charset="utf-8">
<script>window.__errors = []; window.__events = []; window.addEventListener('error', (event) => { if (!/Automatic publicPath/u.test(String(event.message))) window.__errors.push(String(event.message)); });</script>
</head><body style="margin:0;padding:24px"><div id="box" style="box-sizing:border-box;inline-size:288px;padding:var(--sf-space-1);overflow:auto"></div></body></html>`);
        for (const style of styles) await page.addStyleTag({path: style});
        for (const module of modules) await page.addScriptTag(module.endsWith('/lang/ru.js') ? {path: module} : {path: module, type: 'module'});
        await page.waitForFunction(() => Boolean(customElements.get('sf-confirm') && customElements.get('sf-button')));
        const put = (width, words = ['Подтвердить и сохранить', 'Вернуться к правке'], step = '') => page.evaluate(async ([inlineSize, accept, decline, size]) => {
          const box = document.getElementById('box');
          box.style.inlineSize = inlineSize;
          box.replaceChildren();
          window.__events.length = 0;
          const ask = document.createElement('sf-confirm');
          ask.id = 'ask';
          ask.setAttribute('question', 'Количество изменится на 6. Сохранить?');
          ask.setAttribute('accept-text', accept);
          ask.setAttribute('decline-text', decline);
          if (size) ask.setAttribute('size', size);
          ask.addEventListener('sf-confirm-answer', (event) => { window.__events.push(event.detail.accepted ? 'accept' : 'decline'); event.preventDefault(); });
          box.append(ask);
          await new Promise((done) => setTimeout(done, 350));
        }, [width, ...words, step]);
        const resize = (width) => page.evaluate(async (inlineSize) => {
          document.getElementById('box').style.inlineSize = inlineSize;
          await new Promise((done) => setTimeout(done, 250));
        }, width);

        // 1. A narrow place on a wide screen.
        await put('288px');
        let now = await page.evaluate(read);
        seen.push({tag, case: 'narrow place', ...now});
        if (!now.narrow || now.display !== 'grid') note('a row that does not fit its place takes the narrow form', now);
        if (now.overPlate > 0.02) note('the answers stand inside the plate', now);
        if (now.sideways !== 0 || now.bar !== 0) note('the place does not scroll sideways', now);
        if (new Set(now.padding).size !== 1 || now.plateFrom.some((side) => Math.abs(side - now.padding[0]) > 0.02)) note('the place keeps its padding on four sides', now);
        if (Math.abs(now.gap - now.gapToken) > 0.02) note('the answers are the group\'s gap apart', now);
        if (now.form === 'under' ? !now.stacked || Math.abs(now.widths[0] - now.widths[1]) > 0.02 : Math.abs(now.widths[0] - now.widths[1]) > 1) note('the narrow form: equal halves, or one under the other at one width', now);
        // Both answers are pressed for real; the host keeps the question open.
        await page.click('#ask .sf-confirm__actions button >> nth=1');
        await page.waitForTimeout(250);
        await page.click('#ask .sf-confirm__actions button >> nth=0');
        await page.waitForTimeout(250);
        now = await page.evaluate(read);
        if (JSON.stringify(now.events) !== JSON.stringify(['decline', 'accept'])) note('both answers are pressed in the narrow form', now.events);
        if (!now.narrow || now.sideways !== 0) note('the narrow form holds after the presses', now);

        // 2. The place made wide: the row comes back; narrow again: it goes.
        await resize('560px');
        now = await page.evaluate(read);
        seen.push({tag, case: 'made wide', ...now});
        if (now.narrow || now.stacked || now.form !== 'beside' || now.display !== 'flex') note('in a place with the room the row comes back', now);
        await resize('288px');
        now = await page.evaluate(read);
        if (!now.narrow || now.overPlate > 0.02 || now.sideways !== 0) note('narrow again, the narrow form is back', now);

        // 3. A wide place from the start: the row, no mark.
        await put('560px');
        now = await page.evaluate(read);
        seen.push({tag, case: 'wide place', ...now});
        if (now.narrow || now.stacked || now.form !== 'beside' || now.display !== 'flex' || now.overPlate > 0.02) note('a wide place keeps the row', now);
        const oneLine = now.widths[0] + now.widths[1] + now.gap;

        // 4. A place the row fits with its labels broken: the plate's room is
        // the narrow place's row and a pixel, under the one-line row.
        await put('288px');
        const need = await page.evaluate(() => {
          const actions = document.querySelector('#ask .sf-confirm__actions');
          const room = parseFloat(getComputedStyle(actions.parentElement).inlineSize);
          actions.removeAttribute('data-narrow');
          actions.removeAttribute('data-stacked');
          const row = parseFloat(getComputedStyle(actions).inlineSize);
          return {room, row};
        });
        if (!(need.row > need.room)) note('the row of the narrow place needs more than its room', need);
        const fitting = Math.ceil(288 + need.row - need.room + 1);
        if (!(fitting - 288 + need.room < oneLine)) note('the fitting place is narrower than the one-line row', {fitting, oneLine, need});
        await put(`${fitting}px`);
        now = await page.evaluate(read);
        seen.push({tag, case: `fits broken (${fitting})`, ...now});
        if (now.narrow || now.stacked || now.form !== 'beside' || now.display !== 'flex') note('a row that fits with broken labels stays a row', now);
        if (now.overPlate > 0.02 || now.sideways !== 0) note('the fitting row stands inside the plate', now);

        // 5. One-word answers (the element's own words) in the narrow place:
        // a word that runs out of its half stands the answers one under the
        // other, and no word is outside its button; in a wide place, the row.
        for (const size of ['1', '1/2']) {
          await put('288px', ['Подтвердить', 'Отмена'], size);
          now = await page.evaluate(read);
          seen.push({tag, case: `one word, size ${size}`, ...now});
          if (!now.narrow || !now.stacked || now.form !== 'under') note(`size ${size}: a word wider than its half stands the answers one under the other`, now);
          if (now.wordOut > 0.02) note(`size ${size}: no word is outside its button`, now);
          if (now.overPlate > 0.02 || now.sideways !== 0 || now.bar !== 0) note(`size ${size}: one-word answers stand inside the plate`, now);
          if (Math.abs(now.gap - now.gapToken) > 0.02) note(`size ${size}: one under the other, the group's gap apart`, now);
        }
        await put('560px', ['Подтвердить', 'Отмена']);
        now = await page.evaluate(read);
        if (now.narrow || now.stacked || now.form !== 'beside' || now.wordOut > 0.02) note('one-word answers keep the row in a wide place', now);

        // 5b. A label that wraps in its half (1.6.2): a word wider than half
        // the place, in the half it breaks onto a second line inside its
        // button; the answers stand one under the other instead. In a wide
        // place the same words keep the row; short labels keep it in the
        // narrow place.
        const long = ['Достопримечательность', 'Отмена'];
        for (const size of ['1', '1/2']) {
          await put('288px', long, size);
          now = await page.evaluate(read);
          seen.push({tag, case: `wrapped word, size ${size}`, ...now});
          if (!now.narrow || !now.stacked || now.form !== 'under') note(`size ${size}: a label that wraps in its half stands the answers one under the other`, now);
          if (now.wordOut > 0.02 || now.overPlate > 0.02 || now.sideways !== 0 || now.bar !== 0) note(`size ${size}: the wrapped word stands inside its button and the plate`, now);
          if (Math.abs(now.gap - now.gapToken) > 0.02) note(`size ${size}: the wrapped word's answers are the group's gap apart`, now);
        }
        await put('560px', long);
        now = await page.evaluate(read);
        seen.push({tag, case: 'wrapped word, wide place', ...now});
        if (now.narrow || now.stacked || now.form !== 'beside' || now.wordOut > 0.02) note('a long word keeps the row in a wide place', now);
        await put('288px', ['Да', 'Нет']);
        now = await page.evaluate(read);
        seen.push({tag, case: 'short labels', ...now});
        if (now.narrow || now.stacked || now.form !== 'beside' || now.display !== 'flex') note('short labels keep the row in the narrow place', now);

        // 5c. At the threshold: the label's own text inset counts. «Да» /
        // «Нет» at size 1 in 208 px: in halves each label would keep its
        // text but not all of the button's padding, so they stand one under
        // the other (the desk measured it from 196 to 214 px).
        await put('208px', ['Да', 'Нет'], '1');
        now = await page.evaluate(read);
        seen.push({tag, case: 'threshold, short labels 208', ...now});
        if (!now.narrow || !now.stacked || now.form !== 'under') note('at the threshold: labels that would give up part of their padding in halves stand the answers one under the other', now);
        if (now.wordOut > 0.02 || now.overPlate > 0.02 || now.sideways !== 0) note('at the threshold: the answers stand inside their buttons and the plate', now);

        // 6. A narrow screen: the sheet's own narrow form, no mark.
        await page.setViewportSize({width: 375, height: 700});
        await put('343px');
        now = await page.evaluate(read);
        seen.push({tag, case: 'narrow screen', ...now});
        if (now.narrow || now.display !== 'grid' || now.overPlate > 0.02 || now.sideways !== 0) note('below sm the sheet draws the narrow form, without the mark', now);

        // 6b. Just below sm (511): the screen's halves as in 1.6.1. The long
        // word gives up part of its padding in its half and stays on one
        // line: the halves stay (the coordinator's decision: nothing changes
        // below sm).
        await page.setViewportSize({width: 511, height: 700});
        await put('463px', long, '1');
        now = await page.evaluate(read);
        seen.push({tag, case: 'below sm 511, long word', ...now});
        if (now.narrow || now.stacked || now.form !== 'beside' || now.display !== 'grid') note('below sm: a word that gives up part of its padding keeps the screen\'s halves', now);
        if (now.wordOut > 0.02 || now.overPlate > 0.02 || now.sideways !== 0) note('below sm: the long word stands inside its button and the plate', now);

        // The resize loop of the screen's own form (data-stacked set inside
        // the watch's notice) is gone with the same change.
        if (now.errors.length) note('no error reaches the page', now.errors);
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}

const narrowPlace = seen.filter((row) => row.case === 'narrow place');
console.log(JSON.stringify({
  probe: 'confirm-narrow-place', loads: narrowPlace.length,
  narrowPlace: [...new Set(narrowPlace.map((row) => JSON.stringify({narrow: row.narrow, stacked: row.stacked, form: row.form, gap: row.gap, widths: row.widths, overPlate: row.overPlate, sideways: row.sideways, padding: row.padding, plateFrom: row.plateFrom})))].map((row) => JSON.parse(row)),
  others: [...new Set(seen.filter((row) => row.case !== 'narrow place').map((row) => JSON.stringify({case: row.case, narrow: row.narrow, stacked: row.stacked, form: row.form, widths: row.widths, overPlate: row.overPlate, sideways: row.sideways})))].map((row) => JSON.parse(row)),
  failures, errors,
}, null, 2));
if (failures.length || errors.length) process.exit(1);
