// Copies of the Framework inside a project, for sf-upgrade.mjs. A product may
// keep a release's files among its own, in a folder of any name; they change by
// taking another pair, never by an edit. A copy is known by the description
// that came with it, not by where it lies:
//
// - a manifest that names its source (simai/ui, simai/ui-view ...) and lists
//   the files it holds: a runtime manifest, a component package's receipt;
// - a runtime or a release lock that names the pair's commit: the folder of
//   that name beside or below it, and the Framework tree it says to boot from;
// - a provenance that names the commit, in a folder of the release's name;
// - a bundle that names the commit of each tree it was put together from and the
//   folder it lies in, with a checksum of the whole tree (Larena's published assets);
// - the package.json of a published package (@simai-studio/...).
//
// Only what the description covers is a copy. A project's own file beside it is
// read like any other.
import {existsSync, readFileSync} from 'node:fs';
import {basename, dirname, join, sep} from 'node:path';

const SOURCE = /^simai\/ui(?:-[a-z]+)?$/u;
const COMMIT = /^[0-9a-f]{40}$/u;
const BUNDLE = 'larena.core_assets.immutable_bundle';
const SPOKEN = ['simai/ui', 'simai-framework', 'simai.framework.release-lock', '@simai-studio/', BUNDLE, '"compatibilityId"'];

const parse = (file) => {
  try {
    const bytes = readFileSync(file);
    return SPOKEN.some((word) => bytes.includes(word)) ? JSON.parse(bytes.toString('utf8')) : null;
  } catch {
    return null;
  }
};
const listed = (files) => (Array.isArray(files) ? files.map((entry) => entry?.path ?? entry) : files && typeof files === 'object' ? Object.keys(files) : [])
  .filter((path) => typeof path === 'string');

// {copies: [{folder, release, files}], covered: Set of files}, from the files
// and the folders of a walk.
export function findCopies(files, folders) {
  const known = new Set(files);
  const covered = new Set();
  const copies = new Map();
  const cover = (folder, release, held) => {
    const fresh = held.filter((file) => known.has(file) && !covered.has(file));
    for (const file of fresh) covered.add(file);
    const copy = copies.get(folder);
    if (copy) copy.files += fresh.length;
    else if (fresh.length) copies.set(folder, {folder, release, files: fresh.length});
    return fresh.length > 0;
  };
  const inside = (folder) => files.filter((file) => file.startsWith(folder + sep));

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const text = parse(file);
    if (!text || typeof text !== 'object') continue;
    const folder = dirname(file);
    let found = false;

    const source = text.source || text.package_source;
    if (source && SOURCE.test(source.provider || source.repository || '')) {
      const roots = [folder, ...(typeof text.root === 'string' ? [join(folder, text.root)] : [])];
      found = cover(folder, `${source.provider || source.repository} ${String(source.revision || '').slice(0, 12)}`.trim(),
        [...listed(text.files), ...listed(text.smart?.files)].flatMap((path) => roots.map((root) => join(root, path))));
    }

    for (const lock of [text, text.runtime]) {
      const commits = lock?.runtime === 'simai-framework' ? [lock.ui?.commit, lock.ui_smart?.commit, ...Object.values(lock.packages || {}).map((entry) => entry?.commit)]
        : lock?.schema_id === 'simai.framework.release-lock' ? Object.values(lock.runtime_sources || {}).map((entry) => entry?.commit) : null;
      if (!commits) continue;
      const names = new Set(commits.filter((commit) => COMMIT.test(commit || '')));
      const release = lock.pair_id || lock.compatibility_id || [...names][0]?.slice(0, 12) || 'a pair';
      for (const dir of folders) if (names.has(basename(dir)) && dir.startsWith(folder + sep)) found = cover(dir, release, inside(dir)) || found;
      const {css, ui_base: base} = lock.boot || {};
      if (css && base && css.startsWith(base) && existsSync(join(folder, css))) found = cover(join(folder, base), release, inside(join(folder, base).replace(/[/\\]$/u, ''))) || found;
    }

    // A release laid out in a folder of its name: ui-, pro-<the commit's first twelve>.
    const commit = text.commit || (SOURCE.test(source?.repository || '') ? source.revision : null);
    if (COMMIT.test(commit || '') && /^[a-z]+-[0-9a-f]{12}$/u.test(text.compatibilityId || '') && text.compatibilityId.endsWith(`-${commit.slice(0, 12)}`) && basename(folder) === text.compatibilityId) {
      found = cover(folder, `simai/${text.compatibilityId}`, inside(folder)) || found;
    }

    if (text.schema === BUNDLE) {
      const held = (Array.isArray(text.sources) ? text.sources : []).filter((one) => COMMIT.test(one?.commit || '') && typeof one.mount === 'string' && /^[\w-]+$/u.test(one.mount) && one.tree_fingerprint_sha256);
      if (held.length) found = cover(folder, text.bundle_id || held[0].commit.slice(0, 12), held.flatMap(({mount}) => inside(join(folder, mount)))) || found;
    }

    if (basename(file) === 'package.json' && /^@simai-studio\//u.test(text.name || '')) {
      const held = listed(text.files).map((path) => join(folder, path.replace(/\/?\*{0,2}$/u, '')));
      found = cover(folder, `${text.name} ${text.version || ''}`.trim(), files.filter((one) => held.some((path) => one === path || one.startsWith(path + sep)))) || found;
    }
    // The description belongs to what it describes.
    if (found) covered.add(file);
  }
  return {copies: [...copies.values()], covered};
}

// What says that a project runs a Framework 5 pair, or null: its lock, a
// manifest that names the source, the published package among the dependencies,
// a page that configures the Loader or loads the pair at a version. The words
// "simai-framework" and "simai.framework" alone are Framework 4's as well.
const LOADS = /\bSF_BOOT_CONFIG\b|(?:@simai-studio\/ui|simai\/ui)@[\w.-]+\/|(?:from|import|require\()\s*["']@simai-studio\/ui/u;
export function findPair(files, base) {
  for (const file of files) {
    if (file.endsWith('.md')) continue;
    let bytes;
    try { bytes = readFileSync(file); } catch { continue; }
    const name = file.slice(base.length + 1);
    if (file.endsWith('.json')) {
      if (!SPOKEN.some((word) => bytes.includes(word))) continue;
      const text = parse(file);
      if (!text || typeof text !== 'object') continue;
      const source = text.source || text.package_source;
      const locked = [text, text.runtime].some((lock) => (lock?.runtime === 'simai-framework' && (lock.ui || lock.pair_id)) || lock?.schema_id === 'simai.framework.release-lock');
      const depends = ['dependencies', 'devDependencies', 'peerDependencies'].some((list) => Object.keys(text[list] || {}).some((key) => key.startsWith('@simai-studio/')))
        || Object.values(text).some((entry) => entry && typeof entry === 'object' && /^@simai-studio\/ui$/u.test(entry.package || entry.npm || ''));
      if (locked || depends || (source && SOURCE.test(source.provider || source.repository || ''))) return name;
    } else if (['SF_BOOT_CONFIG', 'simai/ui', '@simai-studio/ui'].some((word) => bytes.includes(word)) && LOADS.test(bytes.toString('latin1'))) return name;
  }
  return null;
}
