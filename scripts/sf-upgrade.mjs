#!/usr/bin/env node
// Usage: node scripts/sf-upgrade.mjs <project-dir> [--apply [--without-pair]] [--json] [--since YYYY-MM-DD] [--journal path]
//
// Upgrades a product written against an older Framework by reading the change
// journal (contracts/changes/journal.json), not a changelog: every record says
// what changed, what to write instead and whether the rewrite is mechanical.
//
// An old name is found by its spelling and rewritten only by its place
// (scripts/sf-upgrade-places.mjs): a class in a class list or in a selector, an
// attribute on the element its record names, a value inside that attribute, an
// element with both its tags, an event where a script plainly listens to it on
// its component. The same word anywhere else -- in a text, an address, a label,
// a key of a JSON file -- is reported for a person, never rewritten. HTML in a
// string of a JSON file is read where it is written plainly (\" and \/); where
// it is not (\u003C), the tool says so once per file instead of staying silent.
//
// Without --apply it only reports. With --apply it rewrites what is mechanical
// (an attribute, a value, an event name, a class, a token, a utility, an
// element's tag in markup and in a sheet) and leaves
// the rest as a list of manual items, each with its record's instruction and a
// before/after example: that list is the brief for a person or an AI. --since
// limits the run to records deprecated on or after a date, e.g. the date of the
// pair the product was last upgraded to. Removed records (tombstones) are read
// too: a product can be upgraded across names the Framework no longer knows.
//
// Before --apply, delete copies of former Framework releases that carry no
// description (as public/larena/assets/sf5): they are read as the project's
// own files. In a set of packages run it in each package, not at the root.
//
// A component that moved to a component package keeps its name; what a product
// must add is the package declaration. Such an item's `to` names it
// (`SF_BOOT_CONFIG.packages.<name>`), and the item is reported only in a project
// that declares no such package anywhere: `packages: {<name>: ...}`,
// `packages.<name> = ...`, `'packages' => ['<name>' => ...]` or
// `SF.RuleLoader.registerPackage('<name>', ...)`.
//
// A component can move more than once -- the four Larena components went to
// package `pro` and then to `larena` when SIMAI Framework Pro was dropped -- and
// only the last move is what a project owes. The earlier record stays in the
// journal as history; it is not reported, or a project already on `larena`
// would be told to declare `pro`.
//
// A package can also be renamed: an option record whose item moves
// `SF_BOOT_CONFIG.packages.<old>` to `SF_BOOT_CONFIG.packages.<new>` (larena ->
// pro, 2026-11-02). The last move of a component is then owed under the
// package's current name, and while the rename is in compat a project that
// declares the old name has declared the package -- the Loader takes it as an
// alias, and the rename's own item reports the declaration.
//
// A format named with its version (`rewrite: "rename-format"`, owner decision
// 2026-10-11: names carry no version) moves to two fields, `"schema":
// "simai.<name>"` and `"schema_version": <major>`. That is mechanical where the
// label is a declaration: in a JSON file that keeps the standard layout, every
// object's "schema" (the file is parsed, changed and written back in the same
// layout, schema_version right after schema), and in a script a literal
// `schema: '...'` or `'schema' => '...'` when the file names schema_version
// nowhere else. A comparison against the label, a JSON file in another layout
// and an item the journal marks `held` (the Framework itself keeps that format
// in its older form for now) are reported and left.
import {readFileSync, readdirSync, statSync, realpathSync, existsSync, writeSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve, join, extname, relative, basename, dirname, isAbsolute, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {findCopies, findPair} from './sf-upgrade-copies.mjs';
import {boundStrings, boundText, keptSums, KEEPS_SUMS, withinBound} from './sf-upgrade-bound.mjs';
import {storedKind} from './sf-upgrade-data.mjs';
import {fileIndex, requiredWords, piecesOf} from './sf-upgrade-index.mjs';
import {readPlaces, pairTags, unreadHtml} from './sf-upgrade-places.mjs';
import {decode, editable, glimpse, replaceFile, stillParses, writeProtected} from './sf-upgrade-write.mjs';

const args = process.argv.slice(2);
const project = args.find((arg) => !arg.startsWith('--') && args[args.indexOf(arg) - 1] !== '--since' && args[args.indexOf(arg) - 1] !== '--journal');
if (!project) {
  console.error('Usage: node scripts/sf-upgrade.mjs <project-dir> [--apply [--without-pair]] [--json] [--since YYYY-MM-DD] [--journal path]');
  process.exit(2);
}
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const apply = args.includes('--apply');
const asJson = args.includes('--json');
const since = option('--since');
const here = dirname(fileURLToPath(import.meta.url));
const journal = JSON.parse(readFileSync(option('--journal') || resolve(here, '..', 'contracts', 'changes', 'journal.json'), 'utf8'));

const EXTENSIONS = new Set(['.html', '.htm', '.php', '.twig', '.vue', '.js', '.mjs', '.ts', '.jsx', '.tsx', '.css', '.scss', '.md', '.json']);
// A project's copies of the Framework itself -- a distribution, a package
// build's overlay, a site build, the pinned standards -- are the Framework's
// bytes, often pinned by digest; they change by taking another pair, never by
// an edit.
const SKIP = new Set(['node_modules', 'vendor', '.git', 'dist', 'distr', 'build', 'build_production', 'storage', '.artifacts', '.overlay', '.package-build', '.probe-output']);
let files = [];
// Not a product's text, but a checksum of one may stand there.
const sums = [];
const folders = [];
// What the walk could not read, or had read already: said, never fatal. A
// portal's tree has links left without a target and links back into itself.
const skipped = [];
// Files reached through a link, by the link: read, and never written.
const throughLink = new Map();
const base = resolve(project);
const realBase = existsSync(base) ? realpathSync(base) : base;
const skip = (path, reason) => skipped.push({file: relative(base, path), reason});
const walked = new Set();
const linked = [];
// Folders that are repositories of their own: a worktree, a submodule, a clone.
// Another writer's files, or files that change by another commit.
const repositories = [];
// A long run says where it is, on stderr and not before five seconds.
let said = Date.now();
const started = said;
const progress = (what) => {
  if (Date.now() - said < 5000) return;
  said = Date.now();
  writeSync(2, `  ${what()}, ${Math.round((said - started) / 1000)} s\n`);
};
const enter = (dir) => {
  const real = realpathSync(dir);
  if (walked.has(real)) return false;
  walked.add(real);
  return true;
};
// A link is judged by what it leads to. Inside the project that is read under
// its own name, or not read at all (vendor); outside, a vendor's folder is not
// read either.
const linkReason = (path, real, directory) => {
  const way = relative(realBase, real);
  const inside = way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way);
  const steps = (inside ? way : real).split(sep);
  const closed = steps.find((name) => (inside ? SKIP.has(name) || name.startsWith('build_') : name === 'vendor' || name === 'node_modules'));
  if (closed) return `a link into ${closed}, which is not read`;
  return inside && !directory && isRead(real) ? 'a link to a file that is read under its own name' : null;
};
const isRead = (name) => EXTENSIONS.has(extname(name));
const walk = (dir, link = null) => {
  let entries;
  try {
    if (!enter(dir)) return skip(dir, 'a link to a folder that is read already');
    entries = readdirSync(dir, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1));
    if (dir !== base && entries.some(({name}) => name === '.git')) return repositories.push(dir);
  } catch (error) {
    return skip(dir, `not readable (${error.code})`);
  }
  folders.push(dir);
  progress(() => `${files.length} files found`);
  for (const entry of entries) {
    const {name} = entry;
    if (SKIP.has(name) || name.startsWith('build_')) continue;
    if (name === 'pinned' && dir.endsWith('standards')) continue;
    const path = join(dir, name);
    let kind = entry;
    if (entry.isSymbolicLink()) {
      try {
        kind = statSync(path);
        const reason = kind.isDirectory() || (kind.isFile() && isRead(name)) ? linkReason(path, realpathSync(path), kind.isDirectory()) : null;
        if (reason) {
          skip(path, reason);
          continue;
        }
      } catch (error) {
        skip(path, error.code === 'ELOOP' ? 'a link that leads back to itself' : 'a broken link');
        continue;
      }
    }
    // A linked folder waits until every real one is read under its own name.
    if (kind.isDirectory()) {
      if (entry.isSymbolicLink()) linked.push(path);
      else walk(path, link);
    } else if (kind.isFile() && isRead(name)) {
      files.push(path);
      if (link || entry.isSymbolicLink()) throughLink.set(path, link || path);
    } else if (kind.isFile() && !link && KEEPS_SUMS.test(name)) sums.push(path);
  }
};
walk(base);
const ownReal = repositories.map((dir) => realpathSync(dir));
for (let link = linked.shift(); link; link = linked.shift()) {
  const real = realpathSync(link);
  if (ownReal.some((dir) => real === dir || real.startsWith(dir + sep))) skip(link, 'a link into a repository of its own, which is not read');
  else walk(link, link);
}
// A copy of the Framework under any other name is known by its own description
// (scripts/sf-upgrade-copies.mjs) and named, not read.
const {copies, covered} = findCopies(files, folders);
files = files.filter((file) => !covered.has(file));
// What says that the project runs Framework 5. A site on Framework 4 uses many
// of the same words for its own classes.
const pair = copies.length ? `a copy of ${copies[0].release}` : findPair(files, base);
if (apply && !pair && !args.includes('--without-pair')) {
  console.error(`Nothing is rewritten: no SIMAI Framework 5 pair is seen in ${base}.
Looked for: a release lock or manifest of simai/ui, a dependency on @simai-studio/ui, a page that sets SF_BOOT_CONFIG or loads simai/ui at a version.
A site on Framework 4 has classes of the same names, and --apply would rewrite them. Run without --apply to see the list; if this is a Framework 5 project after all, add --without-pair.`);
  process.exit(2);
}
for (const copy of copies) copy.folder = relative(base, copy.folder) || '.';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const PACKAGE_TARGET = /^SF_BOOT_CONFIG\.packages\.([a-z][a-z0-9-]*)$/u;
const declaredPackages = new Map();
let declarations = null;
const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};
// Whether any project file declares the component package `name`.
const declaresPackage = (name) => {
  if (!declaredPackages.has(name)) {
    // The package's key followed by its object: {base: ...} or ['base' => ...].
    const key = `['"]?${escape(name)}['"]?\\s*(?::|=>|=)\\s*[\\[{]`;
    const pattern = new RegExp(`\\bpackages['"]?\\s*(?::|=>|=)\\s*[\\[{][^;]{0,400}?${key}|\\bpackages\\.${key}|registerPackage\\(\\s*['"]${escape(name)}['"]`, 'u');
    // Every declaration has one of the two words; the files with one are read
    // from the disk once, whatever the number of packages asked for.
    declarations ??= files.map(readText).filter((text) => text && /packages|registerPackage/u.test(text));
    declaredPackages.set(name, declarations.some((text) => pattern.test(text)));
  }
  return declaredPackages.get(name);
};
// Package renames, old name -> {to, compat}, in journal order.
const packageRenames = new Map();
for (const record of journal.records) {
  if (record.kind !== 'option') continue;
  for (const item of record.items) {
    const from = PACKAGE_TARGET.exec(item.from || '');
    const to = PACKAGE_TARGET.exec(item.to || '');
    if (from && to) packageRenames.set(from[1], {to: to[1], compat: record.stage === 'compat'});
  }
}
// A package's current name, through every rename.
const packageNow = (name) => {
  const seen = new Set();
  while (packageRenames.has(name) && !seen.has(name)) {
    seen.add(name);
    name = packageRenames.get(name).to;
  }
  return name;
};
// Whether a project declares the package `name` now goes by: under that name,
// or under a former one the Loader still takes.
const declaresCurrentPackage = (name) => {
  const now = packageNow(name);
  if (declaresPackage(now)) return true;
  return [...packageRenames].some(([old, {compat}]) => compat && packageNow(old) === now && declaresPackage(old));
};
// The package each moved component lives in now: the target of the last record
// that moves it, in journal order.
const currentPackage = new Map();
for (const record of journal.records) {
  if (record.kind !== 'component') continue;
  for (const item of record.items) {
    const moved = PACKAGE_TARGET.exec(item.to || '');
    if (moved && item.component) currentPackage.set(item.component, moved[1]);
  }
}

// A value renamed everywhere (no component) and renamed back on one element:
// status danger -> error for every message (2026-10-09), error -> danger on a
// control (C13, 2026-11-08). The general item must not reach the elements a
// later item names in reverse, or it rewrites their canonical value into the
// former one (<sf-button status="danger"> into error). attribute|from|to of
// the general item -> the tags that reverse it.
const reversedOn = new Map();
for (const record of journal.records) {
  if (record.kind !== 'value') continue;
  for (const item of record.items) {
    if (!item.component || !item.component.startsWith('sf-') || !item.to) continue;
    const key = `${item.attribute || ''}\u0000${item.to}\u0000${item.from}`;
    if (!reversedOn.has(key)) reversedOn.set(key, new Set());
    reversedOn.get(key).add(item.component);
  }
}

// A name the journal holds: stored data keeps it, or a published edition is
// pinned with it, and the Framework goes on reading it. Held everywhere, it is
// named with the reason, never rewritten and never put to a person. Held in
// stored data alone (held_in), it is so in a data file; code moves to the new
// name, and where a file may be either a person decides. An item without a new
// name is another matter: it says why the old one is still there, and it goes.
const holding = (item, kind) => {
  if (!item.held || !item.to) return null;
  return !item.held_in || kind === 'data' ? 'stays' : kind === 'unsure' ? 'unsure' : null;
};
const heldFields = (item, how) => (how === 'stays' ? {held: item.held} : how === 'unsure' ? {held_in: item.held_in} : {});
// The labels of stored documents, in both forms, by which a JSON file says that
// it is one.
const STORED_FORMATS = new Set(journal.records.filter(({kind}) => kind === 'format').flatMap(({items}) => items.filter(({held_in}) => held_in).flatMap(({from}) => [from, from.replace(/\.v[0-9]+$/u, '')])));
const declaresStored = (source) => [...source.matchAll(/"schema"\s*:\s*"([^"]+)"/gu)].some(([, label]) => STORED_FORMATS.has(label));
// The elements an item holds apart from a general one: attribute|from -> tags.
const heldOn = new Map();
for (const record of journal.records) {
  if (record.kind !== 'value') continue;
  for (const item of record.items) {
    if (!item.component || !item.held || !item.to) continue;
    const key = `${item.attribute || ''}\u0000${item.from}`;
    heldOn.set(key, (heldOn.get(key) || new Set()).add(item.component));
  }
}

// A rename reversed later: sf-button--ghost -> sf-button--link (2026-10-09),
// then sf-button--link -> sf-button--ghost (decision C15, 2026-11-11). The
// earlier item stays in the journal as history; it is neither reported nor
// rewritten, or every run would turn the current name into the former one and
// the next run back. An item is history when a later record of the same kind
// moves the same attribute on the same component from its `to` to its `from`.
const itemKey = (kind, item, from, to) => [kind, item.component || '', item.attribute || '', from, to].join('\u0000');
const lastMove = new Map();
journal.records.forEach((record, index) => {
  for (const item of record.items || []) {
    if (item.from && item.to) lastMove.set(itemKey(record.kind, item, item.from, item.to), index);
  }
});
const reversedLater = (record, item) => {
  if (!item.from || !item.to) return false;
  const later = lastMove.get(itemKey(record.kind, item, item.to, item.from));
  return later !== undefined && later > journal.records.indexOf(record);
};

// Where a `match` item looks unless it names its own files: scripts, markup and
// JSON. PHP arrays use the same keys (`'title' => ...`) for everything.
const MATCH_FILES = /\.(?:m?js|cjs|ts|tsx|jsx|vue|html?|twig|json)$/u;
const MATCH_REACH = 400;
const JSON_SCHEMA = /"\$schema"\s*:/u;
const SCRIPT_FILES = /\.(?:m?js|cjs|ts|tsx|jsx|vue|php)$/u;

// A new name that was itself retired since, with nothing in its place:
// sf-gallery root-class -> lightbox-class (2026-10-09), lightbox-class gone
// with the old lightbox (2026-11-14). root-class is a current attribute of
// every element, so the word on a gallery is a person's to read.
const retiredSince = (record, item) => journal.records.slice(journal.records.indexOf(record) + 1)
  .some((later) => later.kind === record.kind && later.items.some((next) => next.from === item.to && next.component === item.component && !next.to));
// An event renamed twice moves to its last name at once.
const lastEvent = (record, item) => {
  const names = [item.from, item.to];
  for (;;) {
    const next = record.items.find(({component, from}) => component === item.component && from === names.at(-1))?.to;
    if (!next || names.includes(next)) return names.at(-1);
    names.push(next);
  }
};

// The values an element takes today, from its manifest beside this tool: a word
// that is current on an element is not its old name. Null when there is none.
const manifests = new Map();
const currentValues = (tag, attribute) => {
  if (!manifests.has(tag)) {
    const path = resolve(here, '..', 'src', 'smart', tag.replace(/^sf-/u, ''), 'smart.manifest.json');
    manifests.set(tag, existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
  }
  return manifests.get(tag)?.inputs?.properties?.[attribute]?.enum ?? null;
};

const plain = (name) => name.replace(/^(?:v-bind:|x-bind:|[:.?])/u, '');
// An attribute's value as its author wrote it: a JSON string may keep its slash
// as \/ (size=\"1\/3\").
const written = ({value, quote}) => (quote.length > 1 ? value?.replaceAll('\\/', '/') : value);
const splice = (start, end, text) => ({start, end, text});
// An attribute taken out of its tag with the space before it; the space stays
// where it is all that parts the neighbours (a value and the next name or />).
const without = ({start, end, before, after}) => splice(/[\s>]/u.test(after) ? start - before.length : start, end, '');
// Every hit of `pattern`, for a person.
const byHand = (pattern) => (source) => [...source.matchAll(pattern)].map((match) => ({index: match.index, end: match.index + match[0].length}));

// Hits of an attribute or of its value on the tags `on` accepts. `hit` returns
// {edit} for a rewrite, {} for a place a person decides, null for no hit.
function attributeHits(pattern, on, hit) {
  return (source, places) => {
    const rows = [];
    const claimed = new Set();
    for (const tag of places.tags()) {
      if (!on(tag.name)) continue;
      for (const attribute of tag.attributes) {
        const found = hit(attribute, tag);
        if (!found) continue;
        const code = tag.loose !== null && (attribute.start > tag.loose || attribute.value === null);
        claimed.add(tag.start).add(attribute.start + attribute.name.length - plain(attribute.name).length);
        rows.push({index: attribute.start, edit: code ? null : found.edit ?? null});
      }
    }
    // The spelling where no attribute was read: a tag a script puts together,
    // a template's own string, or the same word inside another value.
    const rest = [...source.matchAll(pattern)].filter((match) => !claimed.has(match.index) && (!match[1] || on(match[1]))).map(({index}) => ({index}));
    return [...rows, ...rest].sort((a, b) => a.index - b.index);
  };
}

// Hits of a class name: `to` is written where it is an item of a class list or
// a class in a selector. A selector writes `/`, `:` and `.` escaped.
function classHits(pattern, rename) {
  return (source, places) => [...source.matchAll(pattern)].map((match) => {
    const start = match.index;
    const end = start + match[0].length;
    const place = places.classPlace(start, end);
    if (!place) return {index: start};
    const to = rename(match[0].replaceAll('\\', ''), match);
    return {index: start, edit: splice(start, end, place === 'selector' ? to.replace(/[/:.]/gu, '\\$&') : to)};
  });
}

const LISTENS = /(?:(?:add|remove)EventListener\s*(?:\?\.)?\(\s*|new\s+(?:Custom)?Event\(\s*|\.(?:on|off|once)\(\s*)$/u;
// Whether the string at `start` is the event `item` names: an argument that
// names an event, and either a name of the component's own (sf-drawer:snap) or
// a listener on that component in the same statement. A shared word (sf-close,
// sf-change) is an element or another component's event as well.
const namesEvent = (item, source, start) => {
  const statement = source.slice(Math.max(0, start - 300), start).split(/[;\n]/u).at(-1);
  if (!LISTENS.test(statement)) return false;
  const component = item.component || '';
  const own = component.replace(/^sf-/u, '').split('-').some((word) => item.from.toLowerCase().includes(word.replace(/s$/u, '')));
  return own || (component.startsWith('sf-') && new RegExp(`(?<![\\w-])${escape(component)}(?![\\w-])`, 'u').test(statement));
};

// One rule per item: `find(source, places)` lists the hits, each with the edit
// that rewrites it or none when a person decides.
const IN_CLASS = '(?<=\\bclass(?:Name)?=["\'][^"\']*)';

// Words a file must have for a rule to find anything in it, so that a file is
// read by the few rules it concerns and not by the whole journal.
const wordsOf = (kind, item) => {
  const words = item.from.split(/[*\s]/u)[0].split(/[/"=]/u);
  const tag = item.component?.startsWith('sf-') ? item.component : null;
  if (kind === 'attribute' && tag) words.push(`<${tag}`);
  if (kind === 'value' && !/^sf-/u.test(item.from)) words.push(tag ? `<${tag}` : '<sf-', item.attribute || '');
  return words.filter(Boolean).map((word) => word.toLowerCase());
};

function rulesFor(record) {
  const rules = [];
  // A class or a token is matched by its name alone, whatever component the item
  // names: two items with the same `from` (tightness-low on sf-button and on
  // sf-icon-button) made two identical rules, and every use was reported twice.
  const names = new Set();
  for (const listed of record.items) {
    if (reversedLater(record, listed)) continue;
    let item = listed;
    if (record.kind === 'class' || record.kind === 'token') {
      const key = `${item.from}\u0000${item.to ?? ''}`;
      if (names.has(key)) continue;
      names.add(key);
    }
    const moved = record.kind === 'component' && PACKAGE_TARGET.exec(item.to || '');
    if (moved && item.component && currentPackage.get(item.component) !== moved[1]) continue;
    // Asked when the component is met: the answer reads the whole project.
    const settled = moved ? () => declaresCurrentPackage(moved[1]) : null;
    // Owed under the package's current name.
    if (moved && packageNow(moved[1]) !== moved[1]) item = {...item, to: `SF_BOOT_CONFIG.packages.${packageNow(moved[1])}`};
    const tag = item.component && item.component.startsWith('sf-') ? item.component : null;
    if (record.kind === 'event' && item.to) item = {...item, to: lastEvent(record, item)};
    if (item.match) {
      // An object key (an option or a property record: `type: 'string'`,
      // `key:`) is a common shape, so its match is scoped (GB26, Larena answers
      // item 11a): only the files the item names (`files`, else scripts, markup
      // and JSON, not PHP, whose arrays use the same keys for everything), never
      // a JSON Schema document, and with `near`, only where that context stands
      // within MATCH_REACH characters before the match. Other kinds (a token, a
      // tag in a template) keep every file.
      const keyed = record.kind === 'option' || record.kind === 'property';
      // A pattern that starts by looking back does so from every character;
      // what it looks for itself is asked first: the same places, found sooner.
      const behind = /^\(\?<=(?:[^()[\]\\]|\\.|\[(?:[^\]\\]|\\.)*\]|\((?:[^()])*\))*\)/u.exec(item.match)?.[0];
      const pattern = new RegExp(behind && !/\\[1-9k]/u.test(item.match) ? `(?=${item.match.slice(behind.length)})${item.match}` : item.match, 'gu');
      rules.push({item, find: byHand(pattern), settled, words: requiredWords(item.match), inClass: item.match.startsWith(IN_CLASS),
        files: item.files ? new RegExp(item.files, 'u') : (keyed ? MATCH_FILES : null),
        skipSchema: keyed, near: item.near ? new RegExp(item.near, 'u') : null});
      continue;
    }
    const mechanical = record.rewrite !== 'manual' && record.rewrite !== 'none' && item.to && !item.to.includes(' ') && !item.to.includes(',');
    const to = mechanical && !(record.kind === 'attribute' && retiredSince(record, item)) ? item.to : null;
    if (record.kind === 'attribute') {
      const pattern = tag ? new RegExp(`<${escape(tag)}(?![\\w-])[^>]*?\\s${escape(item.from)}(?:=|[\\s/>])[^>]*>`, 'gu') : new RegExp(`(?<=\\s)${escape(item.from)}(?==)`, 'gu');
      rules.push({item, find: attributeHits(pattern, (name) => !tag || name.toLowerCase() === tag, (attribute, on) => {
        if (plain(attribute.name) !== item.from) return null;
        // A binding (:type="x") is the same attribute; its name moves with it.
        const start = attribute.start + attribute.name.length - item.from.length;
        if (!to) return {};
        // On a tag that already carries the new name the canonical one wins at
        // runtime: the legacy one is dropped, not renamed into a duplicate.
        // Only where both are always there: in a tag a template or a script puts
        // together they may stand in two branches of a choice.
        if (on.attributes.some(({name}) => plain(name) === to)) return on.template || on.loose !== null ? {} : {edit: without(attribute)};
        return {edit: splice(start, start + item.from.length, to)};
      })});
    } else if (record.kind === 'value' && /^[a-z-]+="[^"]*"$/u.test(item.from)) {
      // The item writes the attribute too: dots-type="light".
      const [, attribute, from] = /^([a-z-]+)="([^"]*)"$/u.exec(item.from);
      const [, next, value] = /^([a-z-]+)="([^"]*)"$/u.exec(item.to || '') || [];
      rules.push({item, find: attributeHits(new RegExp(`<${escape(tag || 'sf-')}[^>]*?\\s${escape(attribute)}=\\\\*["']${escape(from)}\\\\*["']`, 'gu'), (name) => name.toLowerCase() === tag, (found) => {
        if (plain(found.name) !== attribute || written(found) !== from) return null;
        return to && next === attribute && found.name === attribute ? {edit: splice(found.valueStart, found.valueStart + found.value.length, value)} : {};
      })});
    } else if (record.kind === 'value' && /^sf-[\w-]+--[\w-]+$/u.test(item.from)) {
      rules.push({item, find: mechanical ? classHits(new RegExp(`(?<![\\w-])${escape(item.from)}(?![\\w-])`, 'gu'), () => item.to)
        : byHand(new RegExp(`(?<![\\w-])${escape(item.from)}(?![\\w-])`, 'gu'))});
    } else if (record.kind === 'value') {
      // A class component's item (quantity, no sf-) speaks of its own element,
      // never of every element: size="1/3" is current on a button.
      const own = tag || (item.component ? `sf-${item.component}` : null);
      const attribute = escape(item.attribute || '[a-z-]+');
      const named = new RegExp(`^${attribute}$`, 'u');
      const reversed = new Set(reversedOn.get(`${item.attribute || ''}\u0000${item.from}\u0000${item.to}`) || []);
      const held = heldOn.get(`${item.attribute || ''}\u0000${item.from}`);
      const current = (name) => reversed.has(name) || Boolean(held?.has(name)) || Boolean(currentValues(name, item.attribute)?.includes(item.from));
      const on = (name) => (own ? name.toLowerCase() === own : /^sf-/iu.test(name) && !current(name.toLowerCase()));
      const pattern = new RegExp(`<(${own ? escape(own) : 'sf-[a-z-]+'})(?![\\w-])[^>]*?\\s${attribute}=\\\\*["']${escape(item.from)}\\\\*["']`, 'gu');
      rules.push({item, find: attributeHits(pattern, on, (found, element) => {
        if (!named.test(plain(found.name)) || written(found) !== item.from) return null;
        // An item for every element is sure of those that say they take its new
        // word; a package's element may have the old one for its own.
        const sure = own || currentValues(element.name.toLowerCase(), item.attribute)?.includes(item.to);
        return to && sure && found.name === plain(found.name) ? {edit: splice(found.valueStart, found.valueStart + found.value.length, to)} : {};
      })});
    } else if (record.kind === 'event') {
      rules.push({item, find: (source) => [...source.matchAll(new RegExp(`(?<=(['"\`]))${escape(item.from)}(?=\\1)`, 'gu'))].map((match) => ({index: match.index,
        edit: to && namesEvent(item, source, match.index - 1) ? splice(match.index, match.index + item.from.length, to) : null}))});
    } else if (record.kind === 'token') {
      // A custom property is a name of its own wherever a sheet or a script
      // reads or sets it; in a text, a comment or a JSON file a person looks.
      rules.push({item, find: (source, places) => [...source.matchAll(new RegExp(`(?<![\\w-])${escape(item.from)}(?![\\w-])`, 'gu'))].map((match) => {
        const start = match.index;
        const end = start + item.from.length;
        const named = item.from.startsWith('--') && !places.comment(start)
          && (/var\(\s*$/u.test(source.slice(Math.max(0, start - 20), start)) || places.json === false && (/^\s*:/u.test(source.slice(end, end + 20)) || (/["'`]/u.test(source[start - 1] ?? '') && source[end] === source[start - 1])));
        return {index: start, edit: to && named ? splice(start, end, to) : null};
      })});
    } else if (record.kind === 'class') {
      // A selector writes the name's `/` escaped.
      const pattern = new RegExp(`(?<![\\w-])${escape(item.from).replaceAll('/', '\\\\?/')}(?![\\w-])`, 'gu');
      rules.push({item, find: to ? classHits(pattern, () => to) : byHand(pattern)});
    } else if (record.kind === 'utility' && item.from.includes('*')) {
      const [before] = item.from.split('*');
      const [after] = (item.to || '').split('*');
      const pattern = new RegExp(`(?<![\\w-])${escape(before)}(?:[\\w.-]|\\\\?/)+`, 'gu');
      rules.push({item, find: item.to ? classHits(pattern, (whole) => after + whole.slice(before.length)) : byHand(pattern)});
    } else if (record.kind === 'tag') {
      // A renamed element (rename-tag). A tag record lists the element's events
      // beside it; those are strings of a script, never tags: <sf-change> is an
      // element of today, not the old sf-change event.
      const old = escape(item.from);
      const element = item.to === item.component;
      if (element) {
        // Markup names it in an opening and a closing tag, and the two move
        // together or not at all: with one half missing -- a template that opens
        // here and closes elsewhere -- a person decides for the whole file.
        rules.push({item, find: (source, places) => pairTags(source, places, old).map(({at, start, end, sure}) => ({index: at, edit: to && sure ? splice(start, end, to) : null}))});
        // A sheet names it as a type selector; a class (.sf-close), a custom
        // property (--sf-close-color) or an id is another name and is left.
        rules.push({item, find: (source, places) => [...source.matchAll(new RegExp(`(?<![\\w.#$@%<-]|<\\\\*/)${old}(?![\\w-])`, 'gu'))].flatMap((match) => {
          const start = match.index;
          if (places.selector(start, start + item.from.length)) return [{index: start, edit: to ? splice(start, start + item.from.length, to) : null}];
          return places.sheet ? [{index: start}] : [];
        })});
      }
      // A script names it in a string -- a selector, createElement, a
      // localName comparison -- or names a class of the same spelling, so a
      // person decides (the Framework's own code asks SF.tags / tagSelector).
      rules.push({item, files: SCRIPT_FILES, find: byHand(new RegExp(`(['"\`])(?:[^'"\`\\n]*[\\s>+~,(])?${old}(?![\\w-])`, 'gu'))});
    } else if (record.kind === 'component' || record.kind === 'option' || record.kind === 'utility') {
      const word = item.from.split(' ')[0];
      rules.push({item, find: byHand(new RegExp(`(?<![\\w-])${escape(word)}(?![\\w-])`, 'gu')), settled});
    }
  }
  return rules.map((rule) => {
    const words = rule.words ?? wordsOf(record.kind, rule.item);
    return {...rule, words, pieces: piecesOf(words)};
  });
}

const VERSIONED = /^(.+)\.v([0-9]+)$/u;
const JSON_LAYOUTS = [2, 4, '\t'];

// A JSON text's layout when it is what JSON.stringify writes, or null.
function jsonLayout(source, value) {
  const tail = source.endsWith('\n') ? '\n' : '';
  return JSON_LAYOUTS.find((indent) => JSON.stringify(value, null, indent) + tail === source) ?? null;
}

// Every object whose "schema" is one of `labels` ({label: {name, version}}),
// in place: schema becomes the name and schema_version follows it. Returns the
// number moved, or -1 when an object already says another schema_version.
function moveSchemas(value, labels) {
  let moved = 0;
  let conflict = false;
  const visit = (node) => {
    if (Array.isArray(node)) return node.map(visit);
    if (!node || typeof node !== 'object') return node;
    const out = {};
    const label = typeof node.schema === 'string' ? labels[node.schema] : null;
    if (label && node.schema_version !== undefined && node.schema_version !== label.version) conflict = true;
    for (const [key, child] of Object.entries(node)) {
      if (label && key === 'schema_version') continue;
      if (label && key === 'schema') {
        out.schema = label.name;
        out.schema_version = label.version;
        moved += 1;
        continue;
      }
      out[key] = visit(child);
    }
    return out;
  };
  const next = visit(value);
  return conflict ? {moved: -1, value} : {moved, value: next};
}

// A JSON text without its schema fields: what moving them must leave alone.
// (Its spaces and commas are those of the layout, on both sides.)
const besideFormats = (text) => text.replace(/"schema(?:_version)?"\s*:\s*(?:"(?:[^"\\]|\\.)*"|[\d.]+)/gu, '').replace(/[\s,]+/gu, '');

// Where a script declares the format `label`: the value of a `schema` key that
// stands in an object (or, with =>, in a PHP array) and ends there. The same
// spelling is the last choice of `given ? schema : 'x'`, an arrow function or
// a named argument; a second field after those is an error.
function declaredFormats(file, source, label) {
  const found = [];
  const clean = (text) => text.replace(/\/\*[\s\S]*?\*\/|(["'`])(?:\\[\s\S]|(?!\1)[^\\])*\1|(?<![:\w])\/\/[^\n]*/gu, (part) => (/^["'`]/u.test(part) ? '0'.repeat(part.length) : ' '.repeat(part.length)));
  for (const match of source.matchAll(new RegExp(`(\\bschema|(["'])schema\\2)(\\s*(:|=>)\\s*)(["'])${escape(label)}\\5`, 'gu'))) {
    const [whole, key, quoted, , sign, quote] = match;
    const arrow = sign === '=>';
    if (arrow && !quoted) continue;
    // In a Markdown text the code begins at its fence, after words with quotes
    // of their own.
    const fence = file.endsWith('.md') ? source.lastIndexOf('```', match.index) : -1;
    const before = clean(source.slice(fence < 0 ? 0 : fence + 3, match.index)).trimEnd();
    const after = source.slice(match.index + whole.length).replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)+/u, '');
    if (!(arrow ? /[[(,]$/u : /[{,]$/u).test(before) || !(arrow ? /^[,\])]/u : /^[,}]/u).test(after)) continue;
    let depth = 0;
    let at = before.length - 1;
    for (; at >= 0; at -= 1) {
      if (/[)\]}]/u.test(before[at])) depth += 1;
      else if (/[([{]/u.test(before[at]) && (depth -= 1) < 0) break;
    }
    const opens = before[at];
    if (arrow ? !(opens === '[' || (opens === '(' && /\barray\s*$/u.test(before.slice(0, at)))) : opens !== '{') continue;
    const end = match.index + whole.length;
    found.push({at: end - label.length - 2, end, quote, arrow, key});
  }
  return found;
}

// The findings of a rename-format record in one file, and the file rewritten
// where that is mechanical.
function formatFindings(record, file, source, kind) {
  const findings = [];
  const labels = {};
  for (const item of record.items) {
    const versioned = VERSIONED.exec(item.from);
    if (versioned && (!item.held || (item.held_in && !holding(item, kind)))) labels[item.from] = {name: versioned[1], version: Number(versioned[2])};
  }
  const declarations = (label) => (extname(file) === '.json' ? [] : declaredFormats(file, source, label));
  let next = null;
  const edits = [];
  let jsonMoves = false;
  if (extname(file) === '.json') {
    try {
      const value = JSON.parse(source);
      const layout = jsonLayout(source, value);
      if (layout !== null) {
        const result = moveSchemas(value, labels);
        if (result.moved > 0) {
          next = JSON.stringify(result.value, null, layout) + (source.endsWith('\n') ? '\n' : '');
          jsonMoves = besideFormats(source) === besideFormats(next);
        }
      }
    } catch {
      // Not JSON after all: every label stays a finding for a person.
    }
  }
  // A file that carries a format the Framework holds is pinned as a whole --
  // a port conformance kit is pinned by digest beside what it checks -- so
  // nothing in it moves.
  const jsonDeclared = (label) => (jsonMoves ? [...source.matchAll(new RegExp(`("schema"\\s*:\\s*)"${escape(label)}"`, 'gu'))].map((match) => match.index + match[1].length) : []);
  const holds = record.items.find((item) => holding(item, kind) === 'stays' && source.includes(item.from));
  if (holds) jsonMoves = false;
  const scriptMoves = !holds && extname(file) !== '.json' && !/schema_version/u.test(source);
  for (const item of record.items) {
    const pattern = new RegExp(item.match || `["']${escape(item.from)}["']`, 'gu');
    const own = declarations(item.from);
    const declared = new Set([...own.map(({at}) => at), ...jsonDeclared(item.from)]);
    for (const match of source.matchAll(pattern)) {
      const line = source.slice(0, match.index).split('\n').length;
      const mechanical = Boolean(labels[item.from]) && declared.has(match.index) && (jsonMoves || scriptMoves);
      // A data file with a held format is left whole, its other labels too.
      const how = holding(item, kind);
      const reason = how === 'stays' ? item.held : how ? null : (holds && extname(file) === '.json' ? `the file carries ${holds.from}, which stays` : null);
      findings.push({file: relative(resolve(project), file), line, record: record.id, stage: record.stage, from: item.from, to: item.to ?? null, mechanical, held: reason, ...(how === 'unsure' ? heldFields(item, how) : {}), ...(mechanical ? {} : reason ? {stays: true} : {place: 'word'})});
    }
    if (scriptMoves && labels[item.from]) {
      const {name, version} = labels[item.from];
      for (const {at, end, quote, arrow, key} of own) edits.push(splice(at, end, arrow ? `${quote}${name}${quote}, ${quote}schema_version${quote} => ${version}` : `${quote}${name}${quote}, ${/^["']/u.exec(key) ?? ''}schema_version${/^["']/u.exec(key) ?? ''}: ${version}`));
    }
  }
  if (jsonMoves) edits.push(splice(0, source.length, next));
  return {findings, edits};
}

// The line of an index; the line starts of one text are counted once.
let counted = {source: null, starts: []};
const lineAt = (source, index) => {
  if (counted.source !== source) counted = {source, starts: [...source.matchAll(/\n/gu)].map((match) => match.index)};
  let [low, high] = [0, counted.starts.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (counted.starts[middle] < index) low = middle + 1;
    else high = middle;
  }
  return low + 1;
};

const records = journal.records.filter((record) => !since || record.deprecated_on >= since);
const report = [];
const notices = [];
const rules = new Map(records.map((record) => [record, rulesFor(record)]));
const formats = new Map(records.filter((record) => record.kind === 'format' && record.rewrite === 'rename-format')
  .map((record) => [record, record.items.map((item) => [item.from.toLowerCase()]).map((words) => ({words, pieces: piecesOf(words)}))]));
// Files left as they were though something was to be rewritten, and files whose
// letters are not UTF-8, with an old name in them and without.
const left = [];
const foreign = [];
const checks = {parsed: 0, unchecked: 0};
// Why this file is not to be written, before anything in it is looked at.
const closed = (file) => {
  if (throughLink.has(file)) return 'reached through a link: read, not written';
  if (realpathSync(file) !== join(realBase, relative(base, file))) return 'outside the project';
  return writeProtected(file);
};
const allWords = [...rules.values(), ...formats.values()].flat().map(({words}) => words).filter((words) => words.length);
// A project may hold the same file a hundred times over (a runtime kept for each
// release): what the first said, the next says too, unless something in it is to
// be rewritten or the place makes another kind of file of it.
const known = new Map();
const again = new Set();
const pending = [];
for (const [at, file] of files.entries()) {
  progress(() => `${at} of ${files.length} files read, now ${relative(base, file)}`);
  try {
    upgradeFile(file);
  } catch (error) {
    skip(file, error.code ? `not readable (${error.code})` : `the tool failed on it (${error.message})`);
  }
}
function upgradeFile(file) {
  const bytes = readFileSync(file);
  const same = `${basename(file).replace(/^[^.]*/u, '')} ${createHash('sha1').update(bytes).digest('latin1')}`;
  const name = relative(base, file);
  const before = known.get(same);
  if (before && (!before.rows.length || before.kind === storedKind(name, () => declaresStored(bytes.toString('utf8'))))) {
    report.push(...before.rows.map((row) => ({...row, file: name})));
    return again.add(file);
  }
  let source = decode(bytes);
  if (source === null) {
    const seen = glimpse(bytes);
    if (allWords.some((words) => words.every((word) => seen.includes(word)))) skip(file, 'not UTF-8 text, so not read; it has words of old names, look by hand');
    else foreign.push(relative(base, file));
    return;
  }
  const original = source;
  const text = apply ? editable(original, bytes) : null;
  const rows = [];
  let index = fileIndex(bytes);
  let changed = false;
  let tied = false;
  let bound = null;
  let places = null;
  let lower = null;
  let kind = null;
  const fileKind = () => (kind ??= storedKind(relative(base, file), () => declaresStored(original)));
  const present = new Map();
  // A file is searched when a rule may find something in it.
  const has = ({words, pieces}) => {
    if (!index(pieces)) return false;
    lower ??= source.toLowerCase();
    return words.every((word) => {
      let known = present.get(word);
      if (known === undefined) present.set(word, known = lower.includes(word));
      return known;
    });
  };
  const rewrite = (edits) => { source = text.apply(source, edits); index = fileIndex(Buffer.from(source)); changed = true; bound = null; places = null; lower = null; present.clear(); };
  // An edit within a string whose length stands before it (the format of a whole
  // JSON file moves around its strings; that is asked at the end).
  const ties = (edits) => { tied ||= edits.some((edit) => edit.end - edit.start < source.length && withinBound(bound ??= boundStrings(source), edit)); };
  let unread = 0;
  if (extname(file) === '.json') {
    const strings = unread = unreadHtml(source);
    if (strings) notices.push({file: relative(base, file), strings});
  }
  for (const record of records) {
    if (formats.has(record)) {
      if (!formats.get(record).some(has)) continue;
      const result = formatFindings(record, file, source, fileKind());
      rows.push(...result.findings);
      if (result.edits.length) ties(result.edits);
      if (apply && result.edits.length) rewrite(result.edits);
      continue;
    }
    for (const rule of rules.get(record)) {
      if (rule.files && !rule.files.test(file)) continue;
      if (!has(rule)) continue;
      if (rule.skipSchema && file.endsWith('.json') && JSON_SCHEMA.test(source)) continue;
      places ??= readPlaces(source, file);
      if (rule.inClass && !rule.words.every((word) => places.classAttributes().includes(word))) continue;
      const hits = rule.find(source, places);
      if (!hits.length || rule.settled?.()) continue;
      const edits = [];
      const how = rule.item.held ? holding(rule.item, fileKind()) : null;
      for (const {index: at, end, edit: rewritten = null} of hits) {
        const edit = how ? null : rewritten;
        if (rule.near && !rule.near.test(source.slice(Math.max(0, at - MATCH_REACH), end))) continue;
        const line = lineAt(source, at);
        rows.push({file: relative(resolve(project), file), line, record: record.id, stage: record.stage, from: rule.item.from, to: rule.item.to ?? null, mechanical: Boolean(edit),
          ...heldFields(rule.item, how), ...(rule.item.held && !rule.item.to ? {held: rule.item.held} : {}), ...(edit ? {} : how === 'stays' ? {stays: true} : {place: places.inTag(at) ? 'markup' : 'word'})});
        if (edit) edits.push(edit);
      }
      if (edits.length) ties(edits);
      if (apply && edits.length) rewrite(edits);
    }
  }
  report.push(...rows);
  if (!before && !unread && !rows.some((row) => row.mechanical)) known.set(same, {rows, kind: rows.length ? fileKind() : null});
  if (!rows.some((row) => row.mechanical)) return;
  let reason = closed(file);
  if (!reason && (tied || (changed && boundText(original) !== boundText(source)))) reason = 'an old name stands in a string of PHP serialize, which keeps its length: unserialize, change and serialize it again';
  let next = null;
  let parses = null;
  if (!reason && changed) {
    next = text.bytes(source);
    parses = next && stillParses(file, original, source);
    if (!next) reason = 'the rewritten text differs outside the replacements';
    else if (parses === false) reason = 'it would no longer parse';
  }
  if (reason) leave(file, rows, reason);
  else pending.push({file, rows, bytes, next, parses});
}
// Written when all are read: a checksum of one file stands in another.
const kept = !pending.length ? new Map() : keptSums(pending.map(({file, bytes}) => [file, bytes]), (function* texts() {
  for (const [at, file] of [...files, ...sums].entries()) {
    if (file.endsWith('.md') || again.has(file)) continue;
    progress(() => `checksums: ${at} files looked in`);
    try { yield [file, readFileSync(file, 'latin1')]; } catch { /* named above */ }
  }
}()));
for (const {file, rows, bytes, next, parses} of pending) {
  let reason = kept.has(file) ? `its checksum stands in ${relative(base, kept.get(file))}: change both, by what writes the checksum` : null;
  if (!reason && next) {
    try {
      replaceFile(file, bytes, next);
      checks[parses ? 'parsed' : 'unchecked'] += 1;
    } catch (error) {
      reason = `not written (${error.code || error.message})`;
    }
  }
  if (reason) leave(file, rows, reason);
}
function leave(file, rows, reason) {
  // What was to be rewritten here is a person's now.
  const link = throughLink.get(file);
  const name = relative(base, link || file);
  if (!left.some((row) => row.file === name)) left.push({file: name, reason});
  for (const row of rows) if (row.mechanical) Object.assign(row, {mechanical: false, place: 'markup', left: reason});
}

const manual = [...new Set(report.filter((row) => !row.mechanical && !row.stays).map((row) => row.record))]
  .map((id) => journal.records.find((record) => record.id === id))
  .map((record) => ({id: record.id, summary: record.summary, manual: record.manual || null, examples: record.examples || null,
    places: report.filter((row) => row.record === record.id && !row.mechanical && !row.stays).map((row) => `${row.file}:${row.line} ${row.from}${row.held ? ` (held: ${row.held})` : ''}${row.held_in ? ' (may be stored data, where it stays)' : ''}`)}));
const summary = {project: resolve(project), files: files.length, repositories: repositories.length, findings: report.length, stays: report.filter((row) => row.stays).length, mechanical: report.filter((row) => row.mechanical).length,
  applied: apply, manual: manual.length, unread: notices.length, skipped: skipped.length, copies: copies.length, left: left.length, foreign: foreign.length, pair, ...(apply ? checks : {}),
  // The manual list by where a name stands: in a tag or an attribute, where it
  // is most likely the old name, or anywhere else, where it is mostly a word.
  markup: report.filter((row) => row.place === 'markup').length, words: report.filter((row) => row.place === 'word').length};
if (asJson) {
  console.log(JSON.stringify({summary, findings: report, manual, notices, skipped, repositories: repositories.map((dir) => relative(base, dir)), copies, left, foreign}, null, 1));
} else {
  console.log(`${summary.findings - summary.stays} legacy uses in ${summary.files} files: ${summary.mechanical} mechanical${apply ? ' (rewritten)' : ' (run with --apply to rewrite)'}, ${report.length - summary.mechanical - summary.stays} for a person or an AI.`);
  for (const row of report) if (!row.stays) console.log(`  ${row.mechanical ? (apply ? 'fixed ' : 'auto  ') : 'manual'} ${row.file}:${row.line}  ${row.from} → ${row.to ?? '—'}  [${row.record}]${row.held ? ` held: ${row.held}` : ''}${row.held_in ? ' may be stored data, where it stays' : ''}`);
  // What stays on purpose, by its reason: nothing here is to be changed.
  const kept = new Map();
  for (const row of report) if (row.stays) kept.set(`${row.from}  [${row.record}]: ${row.held}`, [...(kept.get(`${row.from}  [${row.record}]: ${row.held}`) || []), `${row.file}:${row.line}`]);
  if (kept.size) console.log(`\nStays on purpose, nothing to change (${summary.stays}):`);
  for (const [what, where] of kept) console.log(`  stays  ${what}\n         ${where.join(', ')}`);
  if (repositories.length) {
    const named = repositories.slice(0, 3).map((dir) => relative(base, dir)).join(', ');
    console.log(`  not read: ${repositories.length} folder${repositories.length === 1 ? '' : 's'} with a .git of ${repositories.length === 1 ? 'its' : 'their'} own (a worktree, a submodule, a clone): ${named}${repositories.length > 3 ? ` and ${repositories.length - 3} more, listed with --json` : ''}; run the tool in each by itself`);
  }
  for (const copy of copies) console.log(`  copy ${copy.folder}: SIMAI Framework, ${copy.release}, ${copy.files} files not read; it changes only with a new pair`);
  for (const {file, reason} of skipped) console.log(`  skipped ${file}: ${reason}`);
  for (const {file, reason} of left) console.log(`  left ${file}: ${reason}`);
  if (foreign.length) console.log(`  not UTF-8: ${foreign.length} more file${foreign.length === 1 ? '' : 's'} without a word of an old name (listed with --json)`);
  for (const {file, strings} of notices) console.log(`  not read ${file}: HTML in ${strings} JSON string${strings === 1 ? '' : 's'}; written with escapes the tool does not read, so its old names may be missing here`);
  for (const entry of manual) {
    console.log(`\n${entry.id}: ${entry.summary}`);
    if (entry.manual) console.log(`  do: ${entry.manual}`);
    if (entry.examples) console.log(`  before: ${entry.examples.before}\n  after:  ${entry.examples.after}`);
  }
  if (apply && checks.parsed + checks.unchecked) console.log(`\nParsed again after the rewrite: ${checks.parsed} files (JSON, JS, PHP). Not checked so: ${checks.unchecked} (HTML, Vue, JSX, TypeScript, Twig, CSS, Markdown, PHP where no php is at hand, and what did not parse before); look through their changes.`);
  if (!pair && !apply) console.log('\nNo Framework 5 pair is seen here, so --apply asks for --without-pair as well: on a Framework 4 site it would rewrite names that are right.');
  console.log(`\nIn all: ${summary.mechanical} rewritten by --apply${summary.left ? ` (${summary.left} files left as they were)` : ''}; by hand ${summary.markup} in tags and attributes, ${summary.words} words elsewhere (a text, a script, a sheet, a key), most of which may be right as they are; ${summary.stays} stay on purpose.`);
}
process.exitCode = report.some((row) => !row.stays && (!row.mechanical || !apply)) ? 1 : 0;
