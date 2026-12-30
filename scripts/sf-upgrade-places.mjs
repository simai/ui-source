// Where a name stands in a file, for sf-upgrade.mjs. The tool finds an old name
// by its spelling; whether a word of that spelling *is* the name is decided by
// its place: `scrollbar` in a class list is the class, in a title it is a word.
// Only a place read here is rewritten; every other hit goes to the manual list.
//
// The readers work on markup inside any file the tool opens (HTML, Blade, Twig,
// Vue, a string of a script), so they are written to miss rather than to guess.

const TEMPLATE = String.raw`\{\{[\s\S]*?\}\}|\{!![\s\S]*?!!\}|\{%[\s\S]*?%\}|<\?[\s\S]*?\?>|\$\{[^{}]*\}`;
const STRING = /(?<!\\)(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/gu;
const STYLE_FILE = /\.(?:css|scss|sass|less)$/u;
const MARKUP_FILE = /\.(?:html?|php|twig|vue|md)$/u;
const SCRIPT_FILE = /\.(?:m?js|cjs|ts|tsx|jsx|vue|php)$/u;

const QUOTE = /["']/gu;
const blank = (text) => text.replace(/[^\n]/gu, ' ');

const TEMPLATE_HERE = new RegExp(TEMPLATE, 'yu');
const NAME_HERE = /[^\s"'<>/=\\{}$+,;()]+/yu;
const EQUALS_HERE = /\s*=\s*/yu;
const QUOTE_HERE = /\\*["']/yu;
const take = (pattern, source, at) => { pattern.lastIndex = at; return pattern.exec(source)?.[0] ?? null; };

// A Blade directive with its condition: @if($a > 1), @class([...]).
const CALL_HERE = /@[a-z]\w*\s*\(/iyu;
const space = (source, end) => {
  let start = end;
  while (/\s/u.test(source[start - 1] ?? '')) start -= 1;
  return source.slice(start, end);
};
// The end of the bracket at `at`, strings aside, or null when it does not close
// within a tag's reach.
function closing(source, at) {
  let depth = 0;
  for (let index = at; index < source.length && index < at + 2000; index += 1) {
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      index = source.indexOf(char, index + 1);
      if (index < 0) return null;
    } else if (/[([{]/u.test(char)) depth += 1;
    else if (/[)\]}]/u.test(char) && (depth -= 1) === 0) return index + 1;
  }
  return null;
}

// One opening tag from its `<`: its attributes and its end, or null when it
// has no readable end. `loose` is where the tag stops being plain markup -- a
// quote that belongs to no attribute, as in '<sf-x ' + type + '>' -- and what
// stands after it is code as much as markup. `template` says that a template's
// or a script's part stands among the attributes.
function readTag(source, at, name) {
  const attributes = [];
  let loose = null;
  let parts = false;
  let index = at + 1 + name.length;
  const attribute = (row, end) => attributes.push({...row, end, before: space(source, row.start), after: source[end] ?? ''});
  while (index < source.length) {
    const char = source[index];
    const template = take(TEMPLATE_HERE, source, index);
    if (template) { parts = true; index += template.length; continue; }
    // A directive's condition or a script's braces: a `>` or a quote in there
    // is code, and what follows is no longer sure.
    const call = take(CALL_HERE, source, index) ?? (char === '{' && name.includes('-') ? '{' : null);
    if (call) {
      parts = true;
      const end = closing(source, index + call.length - 1);
      if (end && /[>"'`]/u.test(source.slice(index, end)) && (char === '@' || source.slice(index, end).includes('>'))) {
        loose ??= index;
        index = end;
        continue;
      }
    }
    if (char === '>') return {name, start: at, end: index + 1, attributes, loose, template: parts, closed: /\/\s*$/u.test(source.slice(at, index))};
    if (char === '<') return null;
    const stray = take(QUOTE_HERE, source, index);
    if (stray) {
      loose ??= index;
      const end = source.indexOf(stray, index + stray.length);
      if (end < 0) return null;
      index = end + stray.length;
      continue;
    }
    const word = take(NAME_HERE, source, index);
    if (!word) { index += 1; continue; }
    const start = index;
    index += word.length;
    const equals = take(EQUALS_HERE, source, index);
    if (!equals) {
      if (word.startsWith('@')) parts = true;
      attribute({name: word, start, value: null, quote: '', valueStart: null}, index);
      continue;
    }
    index += equals.length;
    const quote = take(QUOTE_HERE, source, index);
    if (quote) {
      const end = source.indexOf(quote, index + quote.length);
      if (end < 0) return null;
      attribute({name: word, start, value: source.slice(index + quote.length, end), quote, valueStart: index + quote.length}, end + quote.length);
      index = end + quote.length;
      continue;
    }
    // Unquoted, or a JSX value in braces.
    let depth = 0;
    const from = index;
    while (index < source.length && (depth > 0 || !/[\s>"']/u.test(source[index]))) {
      if (source[index] === '{') depth += 1;
      if (source[index] === '}') depth -= 1;
      index += 1;
    }
    attribute({name: word, start, value: source.slice(from, index), quote: '', valueStart: from}, index);
  }
  return null;
}

// Ranges sorted by start, asked for the one that holds an index.
function ranges(list) {
  const sorted = list.sort((a, b) => a.start - b.start);
  return (start, end = start) => sorted.find((range) => range.start <= start && range.end >= end) || null;
}

export function readPlaces(source, file) {
  const json = file.endsWith('.json');
  const cache = {};
  const once = (name, build) => (cache[name] ??= build());

  // Comments, and the inline code of a Markdown text: what is written there
  // speaks about markup, and a tag may stand there without its other half.
  const comments = () => once('comments', () => {
    const list = [];
    const add = (pattern) => { for (const match of source.matchAll(pattern)) list.push({start: match.index, end: match.index + match[0].length}); };
    if (json) return ranges(list);
    if (MARKUP_FILE.test(file) || SCRIPT_FILE.test(file)) add(/<!--[\s\S]*?-->|\{\{--[\s\S]*?--\}\}|\{#[\s\S]*?#\}/gu);
    if (!file.endsWith('.md')) add(/(?<![\w"'`:/*])\/\*[\s\S]*?\*\//gu);
    if (SCRIPT_FILE.test(file)) add(/(?:^|(?<=[\s;{}(),]))\/\/[^\n]*/gmu);
    if (file.endsWith('.md')) add(/(?<!`)`[^`\n]+`(?!`)/gu);
    return ranges(list);
  });

  // Opening tags with their attributes; a tag whose end cannot be read (an
  // attribute list put together by a script) is not here.
  const tags = () => once('tags', () => [...source.matchAll(/<([a-z][\w-]*)(?=[\s/>\\]|$)/giu)]
    .map((match) => readTag(source, match.index, match[1])).filter(Boolean));

  // The bodies of <style> in markup, or the whole of a sheet, with everything
  // but its selectors blanked: comments, strings, url() and declarations.
  const selectors = () => once('selectors', () => {
    const sheets = [];
    if (STYLE_FILE.test(file)) sheets.push({start: 0, text: source});
    else if (MARKUP_FILE.test(file) || SCRIPT_FILE.test(file)) {
      for (const match of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/giu)) sheets.push({start: match.index + match[0].indexOf('>') + 1, text: match[1]});
    }
    let out = '';
    for (const {start, text} of sheets) {
      let clean = text.replace(/\/\*[\s\S]*?\*\/|url\([^)]*\)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/gu, blank);
      if (/\.(?:scss|less)$/u.test(file)) clean = clean.replace(/(?<!:)\/\/[^\n]*/gu, blank);
      // A selector is what stands before a `{`; a declaration or a statement
      // ends with `;` or with the block.
      clean = clean.replace(/[^{};]*(?:[{};]|$)/gu, (part) => (part.endsWith('{') && !/^\s*(?:@(?!media|supports|container|layer|at-root|scope|nest)|--)/u.test(part) ? part : blank(part)));
      out += blank(source.slice(out.length, start)) + clean;
    }
    return out + blank(source.slice(out.length));
  });

  // Where class names are listed. A bound or assigned value is code, so only its
  // strings are lists, and a string that is compared with something, or that
  // picks a member (styles['x']), is not one.
  const classes = () => once('classes', () => {
    const list = [];
    const strings = (text, at) => {
      for (const match of text.matchAll(STRING)) {
        const before = text.slice(0, match.index).trimEnd();
        const after = text.slice(match.index + match[0].length).trimStart();
        if (/[=!]=$|\bin$|\bcase$|[\w)\]]\[$/u.test(before) || /^(?:[=!]=)/u.test(after)) continue;
        const start = at + match.index + 1;
        words(match[2], start);
      }
    };
    // A class list without the parts a template puts in; their own strings are
    // lists where the template chooses one. From a quote on it is code: a list
    // a script or PHP puts together, class="x ' + name + '".
    const words = (text, at) => {
      const code = text.replace(new RegExp(TEMPLATE, 'gu'), blank).search(/["'`]/u);
      if (code >= 0) text = text.slice(0, code);
      let from = 0;
      for (const match of text.matchAll(new RegExp(TEMPLATE, 'gu'))) {
        list.push({start: at + from, end: at + match.index});
        for (const chosen of match[0].matchAll(STRING)) {
          if (/(?:[?:]|\|\||&&)\s*$/u.test(match[0].slice(0, chosen.index))) list.push({start: at + match.index + chosen.index + 1, end: at + match.index + chosen.index + chosen[0].length - 1});
        }
        from = match.index + match[0].length;
      }
      list.push({start: at + from, end: at + text.length});
    };
    // class="..." and className="...", quoted as the file quotes it.
    for (const match of source.matchAll(/(?<![\w\-:.@$[])class(?:Name)?\s*=\s*(\\*["'])([\s\S]*?)\1/gu)) words(match[2], match.index + match[0].length - match[1].length - match[2].length);
    if (json) {
      for (const match of source.matchAll(/"class(?:Name)?"\s*:\s*"((?:[^"\\]|\\.)*)"/gu)) list.push({start: match.index + match[0].length - 1 - match[1].length, end: match.index + match[0].length - 1});
      return ranges(list);
    }
    // [class~="..."] in a selector.
    for (const match of source.matchAll(/\[class\s*[~^$*|]?=\s*(\\*["'])([^"'\]]*)\1/gu)) words(match[2], match.index + match[0].length - match[1].length - match[2].length);
    // Vue and Alpine: a bound list.
    for (const match of source.matchAll(/(?<![\w-])(?:v-bind|x-bind)?:class\s*=\s*(["'])([\s\S]*?)\1/gu)) strings(match[2], match.index + match[0].length - 1 - match[2].length);
    // className={...}, classList.add(...), @class([...]), setAttribute('class', ...).
    for (const match of source.matchAll(/(?<![\w-])(?:class(?:Name)?\s*=\s*\{|classList\s*\??\.\s*(?:add|remove|toggle|contains|replace)\s*\(|@class\s*\(|setAttribute\(\s*["']class["']\s*,)([^;{}]*?(?:\{[^{}]*\}[^;{}]*?)*)(?=[)}]\s*(?:[;,)\s>/.&|?:\]]|$))/gu)) strings(match[1], match.index + match[0].length - match[1].length);
    // className = '...', className: '...', 'class' => '...', class: '...'.
    for (const match of source.matchAll(/(?<![\w\-$@])(?:className|(["'])class(?:Name)?\1|class(?=\s*:))\s*(?:\+?=(?!=)|=>|:)\s*(["'`])((?:\\[\s\S]|(?!\2)[^\\])*)\2/gu)) words(match[3], match.index + match[0].length - 1 - match[3].length);
    return ranges(list);
  });

  // The selectors a script asks the document with.
  const queries = () => once('queries', () => ranges(json ? [] : [...source.matchAll(/(?<![\w$])(?:querySelector(?:All)?|closest|matches|\$)\s*\(\s*(["'`])((?:\\[\s\S]|(?!\1)[^\\\n])*)\1/gu)]
    .map((match) => ({start: match.index + match[0].length - 1 - match[2].length, end: match.index + match[0].length - 1}))));

  // What every class="..." says up to its first quote, in small letters: a
  // pattern of the journal that looks inside a class attribute sees no more.
  const classAttributes = () => once('classAttributes', () => [...source.matchAll(/\bclass(?:Name)?=["']/gu)]
    .map((match) => { QUOTE.lastIndex = match.index + match[0].length; return source.slice(QUOTE.lastIndex, QUOTE.exec(source)?.index ?? source.length); })
    .join('\n').toLowerCase());

  return {
    json,
    classAttributes,
    // Whether an index stands in a tag: its name, an attribute or a value.
    inTag(index) {
      const list = once('tagStarts', () => [...source.matchAll(/<\/?[a-z][\w-]*(?=[\s/>\\]|$)/giu)].map(({index: start, 0: head}) => ({start, end: start + head.length})));
      let [low, high] = [0, list.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (list[middle].start <= index) low = middle + 1;
        else high = middle;
      }
      const head = list[low - 1];
      if (!head) return false;
      if (index < head.end) return true;
      head.tag ??= source[head.start + 1] === '/' ? {end: head.end} : readTag(source, head.start, source.slice(head.start + 1, head.end)) ?? {end: head.end};
      return index < head.tag.end;
    },
    sheet: STYLE_FILE.test(file),
    tags,
    comment: (index) => comments()(index),
    // Whether the word start..end is an item of a class list, or a class in a
    // selector ('selector': there `/` and `:` are written escaped).
    classPlace(start, end) {
      const list = classes()(start, end);
      if (list) {
        const before = source.slice(list.start, start).match(/\S*$/u)[0];
        return /^(?:[!-]|[\w[\]&>*@./()%-]+:)*$/u.test(before) && !/[/.]/u.test(source[start - 1] ?? '') && !/[/.:=]/u.test(source[end] ?? '') ? 'list' : null;
      }
      if (source[start - 1] !== '.' && !/\\:$/u.test(source.slice(Math.max(0, start - 2), start))) return null;
      if (selectors().slice(start, end).trim()) return 'selector';
      return queries()(start, end) ? 'selector' : null;
    },
    selector: (start, end) => selectors().slice(start, end).trim() !== '',
  };
}

// Whether the opening and the closing tags of `name` outside comments make
// pairs, and where every one of them stands.
export function pairTags(source, places, name) {
  const found = [...source.matchAll(new RegExp(`<(\\\\*/)?${name}(?![\\w-])`, 'giu'))].map((match) => ({
    start: match.index + match[0].length - name.length,
    end: match.index + match[0].length,
    at: match.index,
    closing: Boolean(match[1]),
    comment: places.comment(match.index),
  }));
  const paired = new Set();
  const pair = (list) => {
    const open = [];
    const closed = [];
    for (const tag of list) {
      if (tag.closing) {
        const start = open.pop();
        if (!start) return false;
        closed.push(start, tag);
      } else if (places.tags().find(({start}) => start === tag.at)?.closed) closed.push(tag);
      else open.push(tag);
    }
    if (open.length) return false;
    for (const tag of closed) paired.add(tag);
    return true;
  };
  pair(found.filter(({comment}) => !comment));
  const spoken = new Map();
  for (const tag of found) if (tag.comment) spoken.set(tag.comment, [...(spoken.get(tag.comment) || []), tag]);
  for (const list of spoken.values()) pair(list);
  return found.map((tag) => ({...tag, sure: paired.has(tag)}));
}

// How many strings of a JSON file hold HTML the readers above cannot see
// whole: its `<` or its quotes written as \\u003C and \\u0022, or a name right
// after a written-out line break (class=\\"a\\nb\\").
export function unreadHtml(source) {
  let count = 0;
  for (const [string] of source.matchAll(/"(?:[^"\\]|\\[\s\S])*"/gu)) {
    const plain = string.replace(/\\+u003c/giu, '<');
    if (!/<[a-z]/iu.test(plain)) continue;
    if (plain !== string || /\\u00(?:22|27)/u.test(string) || /<[a-z][^<>]*\\[nrt]\w/iu.test(string)) count += 1;
  }
  return count;
}
