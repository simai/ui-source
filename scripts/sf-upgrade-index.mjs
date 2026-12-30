// Which words a file may hold, for sf-upgrade.mjs: the journal has more than a
// thousand rules and a portal two hundred thousand files, and nearly every pair
// of the two has nothing in common. One pass over a file's bytes notes every
// three and every five characters in a row it has; a word with a piece the file
// lacks is not in it.

// Six bits a character, both cases alike, and the fives hashed: two different
// pieces may share a mark, so a word may seem to be there -- the caller then
// looks -- but one that is there is never denied.
const THREES = 1 << 18;
const FIVES = 1 << 20;
const marks = new Uint32Array(THREES + FIVES);
let turn = 0;
const five = (key) => THREES + (Math.imul(key, 0x9E3779B1) >>> 12);

// The pieces of every word, each once: what `fileIndex` answers by.
export function piecesOf(words) {
  const list = new Set();
  for (const word of words) {
    let key = 0;
    Buffer.from(word).forEach((byte, at) => {
      key = ((key << 6) | ((byte | 32) & 63)) & 0x3FFFFFFF;
      if (at > 3) list.add(five(key));
      if (at > 1) list.add(key & (THREES - 1));
    });
  }
  // A five is rarer than a three, so it settles more files.
  return Int32Array.from([...list].sort((a, b) => b - a));
}

// The answer for one file, good until the next file is indexed.
export function fileIndex(bytes) {
  turn += 1;
  const own = turn;
  let key = 0;
  for (let at = 0; at < bytes.length; at += 1) {
    key = ((key << 6) | ((bytes[at] | 32) & 63)) & 0x3FFFFFFF;
    if (at > 1) marks[key & (THREES - 1)] = own;
    if (at > 3) marks[five(key)] = own;
  }
  return (pieces) => {
    for (let at = 0; at < pieces.length; at += 1) if (marks[pieces[at]] !== own) return false;
    return true;
  };
}

// The words every match of a regular expression contains, read from its source:
// the runs of plain characters outside groups, sets and optional parts, and of
// several patterns to choose from the words all of them have.
export function requiredWords(source) {
  const branches = [[]];
  let run = '';
  let depth = 0;
  const close = () => { if (run.length > 2) branches.at(-1).push(run.toLowerCase()); run = ''; };
  for (let at = 0; at < source.length; at += 1) {
    const char = source[at];
    if (char === '[') {
      close();
      for (at += 1; source[at] !== ']'; at += 1) if (source[at] === '\\') at += 1;
    } else if (char === '(' || char === ')') {
      close();
      depth += char === '(' ? 1 : -1;
    } else if (depth > 0) {
      if (char === '\\') at += 1;
    } else if (char === '|') {
      close();
      branches.push([]);
    } else if ('?*{+'.includes(char)) {
      // The character before may be missing; after `+` it may repeat.
      run = run.slice(0, -1);
      close();
      if (char === '{') at = source.indexOf('}', at);
    } else if (char === '\\') {
      at += 1;
      if (/[\w]/u.test(source[at])) close();
      else run += source[at];
    } else if (char === '.' || char === '^' || char === '$') close();
    else run += char;
  }
  close();
  const [first, ...others] = branches;
  return first.filter((word) => others.every((words) => words.some((other) => other.includes(word))));
}
