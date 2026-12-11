#!/usr/bin/env node
// The sf-* tags this distribution ships, one entry per custom element tag:
// src/core/contracts/component-tags.v1.json (distr/core/contracts/ in a build).
// Asked for by Larena's block registry (bus letter msg-6128c686, 2026-12-11): a
// block's element is checked by its name against what the distribution really
// defines, not only by the form of the name.
//
// Generated, never written by hand, from the sources the build already reads:
// - src/smart/<folder>/component.json: the Smart component's tag, id and
//   version (its passport, scripts/linkage.mjs);
// - every src/**/rule.js: the Loader's rules (the build joins them into
//   core/js/core-rules.js); a tag a rule lists is fetched by the Loader when a
//   page shows it;
// - the dated tag aliases (scripts/tag-alias-table.mjs): an old tag is defined
//   beside the element it was renamed to, until remove_after;
// - the core runtime's own elements: a literal define('sf-...') under
//   src/core/js, defined by core/js/core.js when it runs (version: the
//   core.runtime passport).
//
// A component package (pro) is a distribution of its own: its folders are not in
// ui-source, so its tags are not here; the file names the package and its
// reference instead (elsewhere). Laid over ui-source (the package overlay), a
// folder a package reference provides is read with that package's name.
//
// Usage:
//   node scripts/generate-component-tags.mjs --write
//   node scripts/generate-component-tags.mjs --check    exit 1 when the committed file differs
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import {tagAliasRows} from './tag-alias-table.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUTPUT = 'src/core/contracts/component-tags.v1.json';
const TAG = /^sf-[a-z0-9]+(?:-[a-z0-9]+)*$/u;
// A core element: `registry.define('sf-x', ...)` or `customElements.define('sf-x', ...)`.
const CORE_DEFINE = /\.define\(\s*['"](sf-[a-z0-9-]+)['"]/gu;

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function walk(directory, keep, found = []) {
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full, keep, found);
    else if (keep(entry.name)) found.push(full);
  }
  return found;
}

// The Loader's rules: tag -> {rule, file}. A tag listed by two rules throws.
export function loaderRuleTags(repositoryRoot = root) {
  const tags = new Map();
  // The per-unit rules; src/core's rule.js files set up the registry itself.
  const files = ['component', 'plugin', 'smart', 'utility']
    .flatMap((layer) => (existsSync(path.join(repositoryRoot, 'src', layer)) ? walk(path.join(repositoryRoot, 'src', layer), (name) => name === 'rule.js') : []))
    .sort();
  const context = vm.createContext({SF: {RuleLoader: {}}});
  for (const file of files) {
    const registered = {};
    context.SF.RuleLoader = registered;
    vm.runInContext(readFileSync(file, 'utf8'), context, {timeout: 1000});
    for (const [name, rule] of Object.entries(registered)) {
      for (const tag of rule?.tags ?? []) {
        if (!TAG.test(tag)) continue;
        if (tags.has(tag)) throw new Error(`${tag}: listed by rule ${tags.get(tag).rule} and by rule ${name}`);
        tags.set(tag, {rule: name, file: path.relative(repositoryRoot, file)});
      }
    }
  }
  return tags;
}

// The package references' folders: folder -> package (alias references skipped).
function packageFolders(repositoryRoot) {
  const directory = path.join(repositoryRoot, 'src/core/contracts/packages');
  const folders = new Map();
  const references = [];
  if (!existsSync(directory)) return {folders, references};
  for (const name of readdirSync(directory).filter((file) => file.endsWith('.package.json')).sort()) {
    const reference = readJson(path.join(directory, name));
    if (reference.alias_of) continue;
    references.push({package: reference.package, reference: `packages/${name}`});
    for (const item of reference.provides ?? []) folders.set(item.folder, reference.package);
  }
  return {folders, references};
}

// The literal definitions under a source folder: tag -> source file.
function literalDefines(repositoryRoot, folder) {
  const tags = new Map();
  const directory = path.join(repositoryRoot, folder);
  if (!existsSync(directory)) return tags;
  const files = walk(directory, (name) => /\.(?:m?js)$/u.test(name)).sort();
  for (const file of files) {
    for (const [, tag] of readFileSync(file, 'utf8').matchAll(CORE_DEFINE)) {
      if (!tags.has(tag)) tags.set(tag, path.relative(repositoryRoot, file));
    }
  }
  return tags;
}

// The core runtime's own elements: tag -> source file.
export const coreElementTags = (repositoryRoot = root) => literalDefines(repositoryRoot, 'src/core/js');
// Every literal definition in the Smart source (SfBaseElement.define,
// customElements.define): tag -> source file.
export const smartElementDefines = (repositoryRoot = root) => literalDefines(repositoryRoot, 'src/smart');

// What the sources register but no entry lists: a literal definition in the
// Smart source, a tag a Loader rule lists with no component.json behind it.
// -> messages; empty when every registered tag has its entry.
export function sourceGaps({entries, rules, smartDefines}) {
  const listed = new Set(entries.map((entry) => entry.tag));
  const gaps = [];
  for (const [tag, file] of smartDefines) if (!listed.has(tag)) gaps.push(`${tag}: defined in ${file}, but no entry lists it (no component.json names it)`);
  for (const [tag, {rule, file}] of rules) if (!listed.has(tag)) gaps.push(`${tag}: listed by rule ${rule} (${file}), but no component.json or tag alias defines it`);
  return gaps.sort();
}

export function componentTags(repositoryRoot = root) {
  const rules = loaderRuleTags(repositoryRoot);
  const {folders: providedBy, references} = packageFolders(repositoryRoot);
  const entries = [];
  const byTag = new Map();
  const add = (entry) => {
    if (byTag.has(entry.tag)) throw new Error(`${entry.tag}: defined by ${byTag.get(entry.tag).id} and by ${entry.id}`);
    byTag.set(entry.tag, entry);
    entries.push(entry);
  };
  const loader = (tag) => {
    const rule = rules.get(tag);
    return {loaded_by: rule ? 'loader' : 'page', rule: rule ? rule.rule : null};
  };

  const smart = path.join(repositoryRoot, 'src/smart');
  const included = new Set();
  for (const folder of readdirSync(smart).sort()) {
    const file = path.join(smart, folder, 'component.json');
    if (!existsSync(file)) continue;
    const component = readJson(file);
    if (!TAG.test(component.tag ?? '')) throw new Error(`src/smart/${folder}/component.json: tag ${component.tag} is not an sf-* tag`);
    included.add(folder);
    add({tag: component.tag, package: providedBy.get(folder) ?? 'smart', version: component.version, ...loader(component.tag), id: component.id || `smart.${folder}`});
  }

  const runtime = readJson(path.join(repositoryRoot, 'src/core/passports/core.runtime.json'));
  // core/js/core.js defines its own elements when it runs: a page that has the
  // Framework (and so the Loader) has them, no rule needed. A core element a
  // Smart component also defines (sf-editor-overlay) is the component's entry.
  for (const [tag] of coreElementTags(repositoryRoot)) {
    if (byTag.has(tag)) continue;
    const rule = rules.get(tag);
    add({tag, package: 'core', version: runtime.version, loaded_by: 'core', rule: rule ? rule.rule : null, id: runtime.id});
  }

  for (const row of tagAliasRows(repositoryRoot)) {
    if (!included.has(row.folder)) continue;
    const target = byTag.get(row.to);
    if (!target) throw new Error(`${row.from}: renamed to ${row.to}, which no component here defines`);
    add({tag: row.from, package: target.package, version: target.version, ...loader(row.from), id: target.id, alias_of: row.to, since: row.since, remove_after: row.remove_after});
  }

  const gaps = sourceGaps({entries, rules, smartDefines: smartElementDefines(repositoryRoot)});
  if (gaps.length) throw new Error(`component tags: the sources register tags no entry lists:\n  ${gaps.join('\n  ')}`);

  entries.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const counts = {};
  for (const entry of entries) counts[entry.package] = (counts[entry.package] ?? 0) + 1;
  const shipped = new Set(entries.map((entry) => entry.package));
  return {
    $schema: './component-tags.v1.schema.json',
    schema: 'simai.framework.component-tags',
    schema_version: 1,
    summary: 'Every sf-* custom element tag this distribution ships, one entry per tag: the package that ships it '
      + '(core: core/js/core.js defines it when it runs; smart: a Smart component under smart/), the version of the '
      + 'component that defines it (its passport), and loaded_by: loader when the Loader fetches the rule named in rule '
      + 'as the tag appears, core when core/js/core.js defines it at start (rule null), page when the page must load its '
      + 'script itself. An old tag kept for a renamed element is an entry of its own with alias_of, since and '
      + 'remove_after. A component package (pro) is a '
      + 'distribution of its own and ships its own file in this format; elsewhere names it. Generated by '
      + 'scripts/generate-component-tags.mjs; do not edit.',
    counts,
    elsewhere: references.filter((reference) => !shipped.has(reference.package)),
    entries,
  };
}

export const render = (contract) => `${JSON.stringify(contract, null, 2)}\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(root, OUTPUT);
  let want;
  try {
    want = render(componentTags());
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
  if (process.argv.includes('--write')) {
    writeFileSync(file, want);
    console.log(`${OUTPUT} written`);
  } else {
    const have = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (have !== want) {
      console.error(`${OUTPUT} is stale: it is not what component.json, the rules and the tag aliases say; run node scripts/generate-component-tags.mjs --write`);
      process.exit(1);
    }
    console.log(`${OUTPUT} ok`);
  }
}
