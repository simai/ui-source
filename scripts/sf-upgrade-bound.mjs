// Text whose length or checksum stands beside it, for sf-upgrade.mjs. Changed
// without the other half it is destroyed, and the file still parses:
//
// - a string of PHP's serialize: s:74:"<sf-button ...>" -- unserialize answers
//   false for the whole value when the length is another. It stands in PHP and
//   JSON files, in a page's hidden field, escaped as its place asks, and one
//   may stand within another;
// - a file whose checksum the project keeps: an integrity attribute, a manifest,
//   a list of sums, a lock.
import {createHash} from 'node:crypto';

const OPEN = /\b[sS]:(\d+):(\\*"|&(?:amp;)*(?:quot|#0*34|#x0*22);)/gu;
const GOES_ON = /^(?:\}|$|[\s"'\\<&]|[abdiOsSCNrRE][:;])/u;
const CUSTOM = /\bC:\d+:(\\*)"[\w\\]+\1":(\d+):\{/gu;
// The place a text stands in escapes it: a script or JSON (e), a string of PHP in
// single quotes (s), a page (h), one within another. Reads one UTF-16 unit of what the text
// says at `at`: [unit, the place after it].
const NAMED = {n: 10, r: 13, t: 9, b: 8, f: 12, v: 11, e: 27, 0: 0};
const ENTITY = /&(?:(quot|amp|lt|gt|apos)|#(\d+)|#x([0-9a-fA-F]+));/uy;
const ENTITIES = {quot: 34, amp: 38, lt: 60, gt: 62, apos: 39};
function unit(source, ways, depth, at) {
  if (depth === 0) return at < source.length ? [source.charCodeAt(at), at + 1] : null;
  if (ways[depth - 1] === 'h') {
    // A page within a page: the inner entity has its & written as &amp;.
    let head = unit(source, ways, depth - 1, at);
    if (!head || head[0] !== 38) return head;
    let text = '&';
    for (let next = head[1]; text.length < 12;) {
      const one = unit(source, ways, depth - 1, next);
      if (!one) break;
      text += String.fromCharCode(one[0]);
      next = one[1];
      if (one[0] !== 59) continue;
      ENTITY.lastIndex = 0;
      const match = ENTITY.exec(text);
      if (match) head = [match[1] ? ENTITIES[match[1]] : match[2] ? Number(match[2]) : Number.parseInt(match[3], 16), next];
      break;
    }
    return head;
  }
  const first = unit(source, ways, depth - 1, at);
  if (!first || first[0] !== 92) return first;
  const second = unit(source, ways, depth - 1, first[1]);
  if (!second) return first;
  if (ways[depth - 1] === 's') return second[0] === 92 || second[0] === 39 ? second : first;
  const digits = second[0] === 117 ? 4 : second[0] === 120 ? 2 : 0;
  if (!digits) return [NAMED[String.fromCharCode(second[0])] ?? second[0], second[1]];
  let code = '';
  let next = second[1];
  while (code.length < digits) {
    const one = unit(source, ways, depth - 1, next);
    if (!one || !/[0-9a-fA-F]/u.test(String.fromCharCode(one[0]))) return second;
    code += String.fromCharCode(one[0]);
    next = one[1];
  }
  return [Number.parseInt(code, 16), next];
}
// Where `length` bytes of UTF-8 end, read so, or -1.
function reach(source, ways, start, length) {
  let at = start;
  let bytes = 0;
  while (bytes < length) {
    const one = unit(source, ways, ways.length, at);
    if (!one) return -1;
    const [code] = one;
    bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xD800 && code < 0xE000) ? 2 : code < 0x10000 ? 3 : 4;
    at = one[1];
  }
  return bytes === length ? at : -1;
}
// The ways a quote as this one is written may be read. Which it was is not said,
// and a wrong one may meet a quote by chance: the farthest end holds them all.
const PAGE = ['h', 'hh'];
const PLAIN = ['', 's'];
const SCRIPT = ['e', 'ee', 'es', 'se', 'eee', 'ees', 'ese', 'ses', 'see'];
const waysOf = (quote) => (quote === '"' ? PLAIN : quote.startsWith('&') ? PAGE : SCRIPT);

// The serialized strings of a text: [{start, end}] of what stands in each. The
// end is where the length says; where no quote stands there -- the value is
// broken already, or escaped in a way not known here -- it is the quote after
// which such a value goes on or ends.
export function boundStrings(source) {
  if (!/\b[sSC]:\d+:/u.test(source)) return [];
  const found = [];
  OPEN.lastIndex = 0;
  for (let match = OPEN.exec(source); match; match = OPEN.exec(source)) {
    const [, size, quote] = match;
    const length = Number(size);
    const start = OPEN.lastIndex;
    const close = `${quote};`;
    let end = -1;
    let likely = -1;
    for (const ways of waysOf(quote)) {
      const at = reach(source, ways, start, length);
      if (at > end && source.startsWith(close, at)) end = at;
    }
    if (end < 0) {
      const seek = source.indexOf(close, start);
      if (seek < 0) continue;
      for (let at = seek; at >= 0 && at - seek < 4096; at = source.indexOf(close, at + 1)) {
        if (!GOES_ON.test(source.slice(at + close.length, at + close.length + 2))) continue;
        likely = at;
        break;
      }
      if (likely < 0) likely = seek;
    }
    if (end >= 0) OPEN.lastIndex = end + close.length;
    if (end < 0) end = likely;
    if (end > start) found.push({start, end});
  }
  for (const match of source.matchAll(CUSTOM)) found.push({start: match.index + match[0].length, end: match.index + match[0].length + Number(match[2])});
  return found;
}

// A run of the letters of a sum, of the length one has: md5, sha1, sha256, sha384, sha512 as hex or base64.
const SUM = /[0-9a-zA-Z+/]{22,}={0,2}/gu;
const LENGTHS = new Set([24, 28, 32, 40, 44, 64, 88, 96, 128]);
const sumsOf = (bytes) => ['md5', 'sha1', 'sha256', 'sha384', 'sha512'].map((kind) => createHash(kind).update(bytes))
  .concat(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes)).map((hash) => hash.digest())
  .flatMap((sum) => [sum.toString('hex'), sum.toString('base64')]);
// Files a project keeps sums in beside those the tool reads.
export const KEEPS_SUMS = /\.(?:md5|sha\d+|sums?|lock|integrity|ya?ml|xml|txt|cjs)$|sums$/iu;
// Which of `files` ({name: bytes}) have a checksum in the project, and where:
// Map name -> the place. `texts` gives [name, text] of every file to look in.
// A tool's own state (.simai/inventory.json, .cache/...) lists the sums of all it
// saw and is made anew; it holds only what stands beside it.
const foreignState = (place, name) => {
  const own = /^(.*[\\/]\.[^\\/]+[\\/])/u.exec(place);
  return Boolean(own) && !name.startsWith(own[1]);
};
export function keptSums(files, texts) {
  const sums = new Map();
  for (const [name, bytes] of files) for (const sum of sumsOf(bytes)) sums.set(sum, [...(sums.get(sum) || []), name]);
  const kept = new Map();
  for (const [place, text] of texts) {
    for (const [sum] of text.matchAll(SUM)) {
      if (!LENGTHS.has(sum.length)) continue;
      for (const name of sums.get(sum) ?? sums.get(sum.toLowerCase()) ?? []) {
        if (name !== place && !kept.has(name) && !foreignState(place, name)) kept.set(name, place);
      }
    }
  }
  return kept;
}
export const withinBound = (strings, {start, end}) => strings.some((one) => start < one.end && end > one.start);
export const boundText = (source) => boundStrings(source).map(({start, end}) => source.slice(start, end)).join('\u0000');
