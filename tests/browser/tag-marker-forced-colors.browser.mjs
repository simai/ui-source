#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
//
// In forced colors the status tag's marker follows the user's palette,
// CanvasText, like the standalone dot (C185, extended to the tag marker by the
// coordinator 2026-12-01; Figma UI Kit thread, handoff ho-ace331eb32c6). On the
// pair c408b1c5 the marker painted the background colour (invisible); later it
// kept the status colour. Four statuses (success, error, warning, info) at
// sizes 1/3 and 2, light and dark forced palettes, three loads: the marker's
// painted colour is CanvasText, it is not the page's Canvas, it keeps its
// size, and it does not opt out (forced-color-adjust is auto). The standalone
// dot is read beside it as the reference.
import {resolve, join} from 'node:path';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const styles = ['core/core/css/core.css', 'component/component/dot/css/dot.css', 'component/component/tags/css/tags.css']
  .map((path) => join(out, path));
const absent = styles.filter((path) => !existsSync(path));
if (absent.length) throw new Error(`asset(s) not found: ${absent.join(', ')}`);

const STATUSES = ['success', 'error', 'warning', 'info'];
const SIZES = ['1\\/3', '2'];
const LOADS = 3;
const tag = (status, size) => `<span class="sf-tag sf-tag--size-${size.replace('\\', '')} sf-tag--${status}" data-case="${status} ${size.replace('\\', '')}">
  <span class="sf-dot" aria-hidden="true"><span class="sf-dot-item"></span></span><span class="sf-tag-text">${status}</span></span>`;
const failures = [];
let reads = 0;
const browser = await chromium.launch();
try {
  for (const theme of ['light', 'dark']) {
    for (let load = 0; load < LOADS; load += 1) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.emulateMedia({forcedColors: 'active', colorScheme: theme});
      await page.setContent(`<!doctype html><html lang="en" class="theme-${theme}"><head><meta charset="utf-8"></head><body style="padding:24px">
        ${STATUSES.flatMap((status) => SIZES.map((size) => tag(status, size))).join(' ')}
        <span class="sf-dot" data-case="dot"><span class="sf-dot-item"></span></span></body></html>`);
      for (const path of styles) await page.addStyleTag({path});
      const seen = await page.evaluate(() => {
        const probe = document.createElement('i');
        probe.style.color = 'CanvasText';
        document.body.append(probe);
        const canvasText = getComputedStyle(probe).color;
        const canvas = getComputedStyle(document.body).backgroundColor;
        return {canvasText, canvas, marks: [...document.querySelectorAll('[data-case]')].map((host) => {
          const item = host.querySelector('.sf-dot-item');
          const style = getComputedStyle(item);
          return {case: host.dataset.case, paint: style.backgroundColor, adjust: style.forcedColorAdjust, width: item.getBoundingClientRect().width};
        })};
      });
      for (const mark of seen.marks) {
        reads += 1;
        const problems = [];
        if (mark.paint !== seen.canvasText) problems.push(`paint ${mark.paint}, CanvasText is ${seen.canvasText}`);
        if (mark.paint === seen.canvas) problems.push('paints the Canvas (invisible)');
        if (!(mark.width > 0)) problems.push('no width');
        if (mark.case !== 'dot' && mark.adjust !== 'auto') problems.push(`forced-color-adjust ${mark.adjust}`);
        if (problems.length) failures.push({theme, load, case: mark.case, problems});
      }
      if (errors.length) failures.push({theme, load, errors});
      await page.close();
    }
  }
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(JSON.stringify(failures, null, 2));
  console.log(`TAG_MARKER_FORCED_COLORS_FAIL ${failures.length} of ${reads}`);
  process.exit(1);
}
console.log(`TAG_MARKER_FORCED_COLORS_OK ${reads} reads`);
