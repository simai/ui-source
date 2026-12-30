// How sf-upgrade.mjs reads and writes a project's files: a file is rewritten
// whole and right, or left as it was and named with the reason.
import {isUtf8} from 'node:buffer';
import {accessSync, chmodSync, chownSync, constants, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {basename, dirname, extname, join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Script} from 'node:vm';

// The text of a file, or null when its bytes are not UTF-8 text: a site in
// windows-1251 or UTF-16 cannot be written back from what a decoder guesses.
// A byte order mark stays a character of the text.
export const decode = (bytes) => (isUtf8(bytes) && !bytes.includes(0) ? bytes.toString('utf8') : null);
// What can be seen of the names in such a file, in small letters.
export const glimpse = (bytes) => bytes.toString('latin1').replaceAll('\0', '').toLowerCase();

// A text under edits that remembers which of its parts are the file's own
// bytes. `edits` are {start, end, text} on the text as it stands.
export function editable(original, bytes) {
  let pieces = [{start: 0, end: original.length}];
  const length = (piece) => (piece.text === undefined ? piece.end - piece.start : piece.text.length);
  const part = (piece, from, to) => (piece.text === undefined ? {start: piece.start + from, end: piece.start + to} : {text: piece.text.slice(from, to)});
  return {
    apply(text, edits) {
      const next = [];
      const queue = pieces.slice();
      let at = 0;
      let out = '';
      // Moves the pieces up to `to` on, kept or dropped.
      const until = (to, keep) => {
        while (at < to) {
          const piece = queue.shift();
          const size = length(piece);
          const taken = Math.min(size, to - at);
          if (keep) next.push(part(piece, 0, taken));
          if (taken < size) queue.unshift(part(piece, taken, size));
          at += taken;
        }
      };
      for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
        if (edit.start < at || edit.end < edit.start) throw new Error('two edits meet');
        out += text.slice(at, edit.start);
        until(edit.start, true);
        until(edit.end, false);
        if (edit.text) next.push({text: edit.text});
        out += edit.text;
      }
      out += text.slice(at);
      pieces = [...next, ...queue];
      return out;
    },
    // The file to write: its own bytes, cut out of what was read, with the new
    // words between them; null when that is not the text the rules ended with.
    bytes(text) {
      const parts = [];
      let char = 0;
      let byte = 0;
      for (const piece of pieces) {
        if (piece.text !== undefined) { parts.push(Buffer.from(piece.text)); continue; }
        const start = byte + Buffer.byteLength(original.slice(char, piece.start));
        const end = start + Buffer.byteLength(original.slice(piece.start, piece.end));
        parts.push(bytes.subarray(start, end));
        [char, byte] = [piece.end, end];
      }
      const next = Buffer.concat(parts);
      return next.equals(Buffer.from(text)) ? next : null;
    },
  };
}

let hasPhp;
const phpReads = (text) => {
  const lint = (...flags) => spawnSync('php', ['-n', ...flags, '-l'], {input: text, encoding: 'utf8'});
  hasPhp ??= spawnSync('php', ['-n', '-v'], {encoding: 'utf8'}).status === 0;
  if (!hasPhp) return null;
  // A site's pages may open with <?; where that is not PHP, it is asked without.
  return [['-d', 'short_open_tag=1'], ['-d', 'short_open_tag=0']].map((flags) => lint(...flags).status === 0);
};
const scriptReads = (file, text) => {
  if (extname(file) === '.js') {
    try {
      new Script(text.replace(/^\uFEFF/u, ''));
      return true;
    } catch {
      // A module, or not a script.
    }
  }
  return spawnSync(process.execPath, ['--check', '--input-type=module', '-'], {input: text, encoding: 'utf8'}).status === 0;
};
const jsonReads = (text) => {
  try {
    JSON.parse(text.replace(/^\uFEFF/u, ''));
    return true;
  } catch {
    return false;
  }
};

// Whether a rewritten file still parses: true, false, or null when nothing here
// can say -- no parser for its kind, or it did not parse before either.
export function stillParses(file, before, after) {
  const kind = extname(file);
  if (kind === '.php') {
    const was = phpReads(before);
    if (!was?.includes(true)) return null;
    return phpReads(after)[was.indexOf(true)];
  }
  const reads = kind === '.json' ? jsonReads : kind === '.js' || kind === '.mjs' ? (text) => scriptReads(file, text) : null;
  return reads?.(before) ? reads(after) : null;
}

// Why a file may not be written, or null. Root may write everything, so the
// mode is asked as well.
export function writeProtected(file) {
  try {
    if (!(statSync(file).mode & 0o222)) return 'write-protected';
    accessSync(file, constants.W_OK);
    return null;
  } catch (error) {
    return error.code === 'EACCES' || error.code === 'EPERM' ? 'write-protected' : `not writable (${error.code})`;
  }
}

// Writes through a file beside it and a rename, so that a run cut short leaves
// the old file or the new one, never half of one. The mode and, where allowed,
// the owner are kept.
export function replaceFile(file, was, bytes) {
  const beside = join(dirname(file), `.${basename(file)}.sf-upgrade-${process.pid}`);
  const {mode, uid, gid} = statSync(file);
  try {
    writeFileSync(beside, bytes, {flag: 'wx'});
    const mine = statSync(beside);
    if (mine.uid !== uid || mine.gid !== gid) chownSync(beside, uid, gid);
    chmodSync(beside, mode & 0o7777);
    if (!readFileSync(file).equals(was)) throw Object.assign(new Error('changed'), {code: 'changed by another program meanwhile'});
    renameSync(beside, file);
  } catch (error) {
    if (error.code !== 'EEXIST') rmSync(beside, {force: true});
    throw error;
  }
}
