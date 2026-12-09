import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import {withoutPublicVariables} from './support/public-variables.mjs';

const source = (file) => readFile(new URL(`../src/${file}`, import.meta.url), 'utf8').then(withoutPublicVariables);

test('Radio and Switch use the Framework hairline token', async () => {
  for (const [kind, file] of [
    ['radio', '_css_radio.scss'],
    ['switch', '_css_switch.scss'],
  ]) {
    const css = await source(`component/${kind}/scss/${file}`);
    assert.match(css, /--sf-[\w-]+--border:\s*var\(--sf-px\) solid/);
    assert.match(css, /--sf-[\w-]+--border-width:\s*var\(--sf-px\)/);
    assert.doesNotMatch(css, /(?:^|[\s:])1px(?:[\s;]|$)/m);
  }
});

test('Radio and Switch expose their whole enabled label as interactive', async () => {
  for (const [kind, file, root] of [
    ['radio', '_css_radio_custom.scss', 'sf-radio-button'],
    ['switch', '_css_switch_custom.scss', 'sf-switch'],
  ]) {
    const css = await source(`component/${kind}/scss/${file}`);
    assert.match(css, new RegExp(`\\.${root}:not\\(\\.disabled\\):has\\(input:not\\(:disabled\\)\\)\\s*\\{[^}]*cursor:\\s*pointer`, 's'));
    assert.match(css, new RegExp(`\\.${root}:has\\(input:disabled\\)\\s*\\{[^}]*cursor:\\s*default`, 's'));
  }
});

test('the Switch constructor preserves native switch semantics', async () => {
  for (const kind of ['switch']) {
    const js = await source(`component/${kind}/js/_${kind}.js`);
    assert.match(js, /input\.type\s*=\s*['"]checkbox['"]/);
    assert.match(js, /input\.setAttribute\(['"]role['"],\s*['"]switch['"]\)/);
    assert.match(js, /(?:this\.)?input\.defaultChecked\s*=\s*(?:this\.)?input\.checked/);
  }
});

test('font Radio remains a named native group with a complete visual state contract', async () => {
  const js = await source('component/radio/js/_radio.js');
  const css = await source('component/radio/scss/_css_radio_custom.scss');
  assert.match(js, /input\.setAttribute\('aria-label', optionLabel\)/);
  assert.match(js, /input\.defaultChecked\s*=\s*input\.checked/);
  assert.match(css, /\.sf-radio-button--type-font/);
  assert.match(css, /\.sf-radio-text\.active/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media\s*\(forced-colors:\s*active\)/);
});

test('the Smart Switch template preserves native switch semantics', async () => {
  for (const kind of ['switch']) {
    const template = await source(`smart/${kind}/js/templates/default.js`);
    assert.match(template, /type="checkbox"/);
    assert.match(template, /role="switch"/);
    assert.match(template, /\.checked=\$\{/);
  }
});

test('selection owner manifests declare base composition, closed variants and native state', async () => {
  const expectations = {
    radio: { sizes: ['1/2', '1', '2'], types: null, role: 'radio' },
    switch: { sizes: ['1/2', '1', '2'], types: null, role: 'switch' },
  };

  for (const [kind, expected] of Object.entries(expectations)) {
    const manifest = JSON.parse(await source(`smart/${kind}/smart.manifest.json`));
    // Generated from the relations (standard 1.4): its own class bundle first
    // among what the Loader fetches with it.
    assert.ok(manifest.composition.uses.includes(`component.${kind}`), `${kind} uses component.${kind}`);
    assert.deepEqual(manifest.inputs.properties.size.enum, expected.sizes);
    if (expected.types) assert.deepEqual(manifest.inputs.properties.type.enum, expected.types);
    assert.equal(manifest.contracts.state_owner.const, 'native_input');
    assert.equal(manifest.accessibility.role, expected.role);
    assert.ok(manifest.contracts[`${kind}_states`].enum.includes('checked'));
    assert.ok(manifest.state.visual_states.includes('disabled'));
    assert.match(manifest.ai_guidance.use_when, /./);
  }
});

test('ui-doc documents each selection owner and its source-backed examples', {
  skip: !process.env.UI_DOC_ROOT,
}, async () => {
  const root = process.env.UI_DOC_ROOT;
  const expectations = {
    radio: ['components/radio/overview', 'components/radio/state-checked', 'components/radio/state-disabled', 'components/radio/state-error', 'components/radio/sizes'],
    switch: ['components/switch/overview', 'components/switch/state-checked', 'components/switch/state-disabled', 'components/switch/sizes'],
  };
  // Toggle was replaced by the switch and removed on the 2026-11-01 sweep. While
  // ui-doc keeps its page, the page carries the migration, not a second
  // catalogue of variants, and its one example is written in the markup the
  // migration leads to — the check below holds it to that.
  const togglePage = join(root, 'content/ru/components/forms/toggle.md');
  if (existsSync(togglePage)) expectations.toggle = ['components/toggle/overview'];

  for (const [kind, examples] of Object.entries(expectations)) {
    const markdown = await readFile(join(root, `content/ru/components/forms/${kind}.md`), 'utf8');
    assert.match(markdown, /^## (?:Пример|После переноса)$/m);
    if (kind !== 'toggle') {
      for (const heading of ['Разметка', 'Состояния', 'Доступность']) {
        assert.match(markdown, new RegExp(`^## ${heading}$`, 'm'));
      }
    }
    for (const example of examples) {
      assert.match(markdown, new RegExp(`id="${example.replace('/', '\\/')}"`));
      const html = await readFile(join(root, `examples/${example}/index.html`), 'utf8');
      assert.match(html, /<(?:input|sf-)/);
    }
  }

  // A replaced owner must not leave live markup of the component that is going
  // away: whoever copies from this page has to land on the replacement.
  if (expectations.toggle) {
    const toggleExample = await readFile(join(root, 'examples/components/toggle/overview/index.html'), 'utf8');
    assert.match(toggleExample, /class="sf-switch/u, 'the migration example is written as a switch');
    assert.doesNotMatch(toggleExample, /class="[^"]*\bsf-toggle\b/u, 'no sf-toggle markup is left to copy');
  }

  // C222: the font tiles are a deprecated look (they draw until 2027-01-01,
  // pinned in the font Radio test above). The radio page shows no example of
  // them and sends the choice of a typeface to the segmented control.
  const radioPage = await readFile(join(root, 'content/ru/components/forms/radio.md'), 'utf8');
  assert.doesNotMatch(radioPage, /id="components\/radio\/types"/);
  assert.match(radioPage, /\[Сегментный переключатель\]\(\/ru\/smart\/actions\/segmented\/\) — выбор начертания/);
  const radioExamples = [...radioPage.matchAll(/:::example \{id="(components\/radio\/[a-z-]+)"/g)].map((match) => match[1]);
  assert.ok(radioExamples.length >= expectations.radio.length);
  for (const example of radioExamples) {
    const html = await readFile(join(root, `examples/${example}/index.html`), 'utf8');
    assert.match(html, /type="radio"/);
    assert.doesNotMatch(html, /sf-radio-(?:wrap|button)--type-font/);
  }

  for (const kind of ['switch', 'toggle'].filter((name) => expectations[name])) {
    for (const example of expectations[kind]) {
      const html = await readFile(join(root, `examples/${example}/index.html`), 'utf8');
      assert.match(html, /role="switch"/);
    }
  }
});

// The Smart layer builds its size class straight from the attribute:
// `sf-switch--size-${size}`. When the ladder moved to two rungs the stylesheets
// followed and the manifests did not, so size="1/3" still passed the contract
// and produced a class no stylesheet defines — the control quietly fell back to
// its base size — while size="2", which the stylesheets do define, was refused.
// Neither side may move alone again.
test('the size a Smart element accepts is a size its stylesheet draws', async () => {
  const selectors = {
    checkbox: 'sf-checkbox',
    radio: 'sf-radio-button',
    switch: 'sf-switch',
  };

  for (const [kind, prefix] of Object.entries(selectors)) {
    const styles = await source(`component/${kind}/scss/_css_${kind}.scss`)
      .catch(() => source(`component/${kind}/scss/_css__${kind}.scss`));
    const drawn = [...styles.matchAll(new RegExp(`${prefix}--size-([0-9]+(?:\\\\/[0-9]+)?)`, 'gu'))]
      .map((match) => match[1].replace('\\', ''));
    const manifest = JSON.parse(await source(`smart/${kind}/smart.manifest.json`));
    const accepted = manifest.inputs.properties.size.enum;

    assert.ok(drawn.length > 0, `${kind}: no size modifier found in the stylesheet`);
    for (const size of accepted) {
      assert.ok(
        drawn.includes(size),
        `${kind}: the manifest accepts size ${size}, which the stylesheet never draws`,
      );
    }
    for (const size of new Set(drawn)) {
      assert.ok(
        accepted.includes(size),
        `${kind}: the stylesheet draws size ${size}, which the manifest refuses`,
      );
    }
  }
});
