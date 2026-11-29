#!/usr/bin/env node
// Usage: node this-file /absolute/path/to/output
// A component whose root queries its own width (container-type: inline-size)
// has no width of its own content: inside a flex row that sizes its items by
// their content -- a record's value cell -- it gets 0 px unless the root takes
// the width it is given. sf-input-image drew a 16 px frame there with
// «200×150» one character per line (FK-1, View round 22, R38). The gate: each
// such root of the file field family stands wider than 200 px inside a
// `display: flex` parent with no width of its own, in a 600 px column:
//   - sf-input-image (.sf-image-field), empty and holding a picture;
//   - the file list of a file field (.sf-file-preview-list), read and edited;
//   - a failed row of the list (.sf-file-preview--error, a size container).
import {resolve, join} from 'node:path';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';

if (!process.argv[2]) throw new Error('Build output root is required');
const out = resolve(process.argv[2]);
const styles = [
  'core/core/css/core.css', 'core/core/css/utility.full.css',
  'component/component/file-upload/css/file-upload.css',
  'component/component/file-preview/css/file-preview.css',
  'component/component/progress-bar/css/progress-bar.css',
  'component/component/buttons/css/buttons.css',
  'smart/smart/input-image/css/input-image.css',
].map((p) => join(out, p));
const modules = [
  'core/core/js/core.js', 'core/core/js/smart-base.js', 'smart/smart/icon/js/icon.js', 'smart/smart/button/js/button.js',
  'smart/smart/button-icon/js/button-icon.js', 'smart/smart/progress-bar/js/progress-bar.js',
  'smart/smart/file-preview/js/file-preview.js', 'smart/smart/input-image/js/input-image.js',
  'smart/smart/field-renderers/js/field-renderers.js',
].map((p) => join(out, p));
const absent = [...styles, ...modules].filter((path) => !existsSync(path));
if (absent.length) {
  console.error(JSON.stringify({missingAssets: absent, root: out}, null, 2));
  throw new Error(`${absent.length} build asset(s) not found under ${out}`);
}

const browser = await chromium.launch();
const failures = [];
try {
  const page = await browser.newPage({viewport: {width: 900, height: 900}});
  const cells = ['image-empty', 'image-filled', 'list-view', 'list-edit', 'list-error'];
  await page.setContent(`<!doctype html><html class="theme-light" lang="ru"><body style="margin:0">${cells
    .map((id) => `<div style="width:600px"><div id="${id}" style="display:flex;flex-wrap:wrap"></div></div>`).join('')}</body></html>`);
  for (const path of styles) await page.addStyleTag({path}).catch(() => {});
  await page.addScriptTag({path: join(out, 'core/core/lang/ru.js')});
  for (const path of modules) await page.addScriptTag({path, type: 'module'}).catch(() => {});
  await page.waitForTimeout(1300);

  const measured = await page.evaluate(async () => {
    const set = window.SF?.fieldRenderers;
    const {render} = window.SF || {};
    if (!set?.renderEditField || !render) return {missing: true};
    const picture = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22150%22/%3E';
    const host = {setFieldValue() {}, startFieldUpload() {}, getFieldUploads: (field) => (field.key === 'failed'
      ? [{name: 'Фото накладной.heic', state: 'error', errorMessage: 'файл больше 20 МБ'}] : []), retryFieldUpload() {}};
    const image = {key: 'photo', label: 'Фото', propertyType: 'file', template: 'image'};
    const files = {key: 'docs', label: 'Файлы', propertyType: 'file', multiple: true};
    const one = [{label: 'Счёт №2003.pdf', mime: 'application/pdf', size: 184320, href: '#/a'}];
    render(set.renderEditField(image, null, host), document.getElementById('image-empty'));
    render(set.renderEditField(image, {label: 'упаковка.svg', mime: 'image/svg+xml', href: picture, width: 200, height: 150}, host),
      document.getElementById('image-filled'));
    render(set.renderViewField(files, one, host), document.getElementById('list-view'));
    render(set.renderEditField(files, one, host), document.getElementById('list-edit'));
    render(set.renderEditField({...files, key: 'failed'}, [], host), document.getElementById('list-error'));
    await new Promise((done) => setTimeout(done, 900));
    const width = (id, selector) => {
      const node = document.querySelector(`#${id} ${selector}`);
      return node ? Math.round(node.getBoundingClientRect().width) : null;
    };
    return {
      'image-empty': width('image-empty', '.sf-image-field'),
      'image-filled': width('image-filled', '.sf-image-field'),
      'list-view': width('list-view', '.sf-file-preview-list'),
      'list-edit': width('list-edit', '.sf-file-preview-list'),
      'list-error': width('list-error', '.sf-file-preview--error'),
    };
  });
  if (measured.missing) failures.push({case: 'the set is reachable from the page', got: measured});
  else for (const [id, w] of Object.entries(measured)) {
    if (!(w > 200)) failures.push({case: `${id}: an inline-size root in a flex row with no width stands wider than 200 px`, got: w});
  }
  console.error(JSON.stringify(measured));
  await page.close();
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(JSON.stringify(failures, null, 2));
  process.exit(1);
}
console.log('INLINE_SIZE_ROOTS_OK');
