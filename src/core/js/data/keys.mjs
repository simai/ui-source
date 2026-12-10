// Keys of the SIMAI Framework Data Format (sf.data 1.0.0, SPEC §12): RFC 8785
// canonical JSON, the canonical request and its request key `sq1:`, the
// canonical echo, the read key `sd1:` and cache tags. Dependency-free; the
// hashes go through SubtleCrypto (`crypto.subtle`), so every function that
// returns a key is async.
//
// Which key is whose (SPEC §12.1):
//   - the request key `sq<major>:` is the consumer's: computed before any
//     answer from the canonical request. The client matches an inline island
//     by it (§14) and shares an in-flight read between bindings by it. It never
//     keys a persistent or shared store.
//   - the read key `sd<major>:` is the server's: it arrives in `cache.key` and
//     is opaque to the client (the scope id behind it is salted with a secret
//     the client never holds). `readKey` and `scopeId` are here for in-page
//     servers and for the conformance vectors (vectors/keys.json), not for the
//     client's own decisions.
//
// The functions follow the frozen reference tools/readkey.py of the standard
// one to one; the unit tests replay its 19 vectors.

export const FORMAT_MAJOR = 1;

// ---------------------------------------------------------------- ordering

/** Compares two strings by Unicode code points (Python's str order). */
export function compareCodePoints(a, b) {
  const left = String(a);
  const right = String(b);
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    const x = left.codePointAt(i);
    const y = right.codePointAt(j);
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  if (i < left.length) return 1;
  if (j < right.length) return -1;
  return 0;
}

// ---------------------------------------------------------------- RFC 8785

/**
 * RFC 8785 canonical JSON: object members ordered by UTF-16 code units (the
 * order of JavaScript's default string sort), numbers in ECMAScript form,
 * strings as JSON.stringify writes them, no whitespace. `undefined` members
 * are left out, as JSON.stringify leaves them out.
 */
export function jcs(value) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('JCS: no NaN or Infinity');
    if (value === undefined) return 'null';
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? 'null' : jcs(item))).join(',')}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${jcs(value[key])}`).join(',')}}`;
}

const byJcs = (a, b) => compareCodePoints(jcs(a), jcs(b));

// ---------------------------------------------------------------- digests

const cryptoOf = () => {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('sf.data keys need SubtleCrypto (a secure context)');
  return subtle;
};

/** RFC 4648 §5 base64url without padding (R24). */
export function base64url(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text = '';
  for (let i = 0; i < view.length; i += 1) text += String.fromCharCode(view[i]);
  const encoded = typeof btoa === 'function' ? btoa(text) : globalThis.Buffer.from(view).toString('base64');
  return encoded.replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

/** SHA-256 of a text's UTF-8 bytes, base64url. */
export async function sha256(text) {
  return base64url(await cryptoOf().digest('SHA-256', new TextEncoder().encode(text)));
}

// ---------------------------------------------------------------- values

const DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/u;
const DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/u;

/** A decimal without leading zeros, trailing fraction zeros or `-0` (SPEC §7). */
export function canonicalDecimal(value) {
  if (typeof value !== 'string' || !DECIMAL.test(value)) return value;
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = value.replace(/^-/u, '').split('.');
  const head = whole.replace(/^0+/u, '') || '0';
  const tail = fraction.replace(/0+$/u, '');
  const out = tail ? `${head}.${tail}` : head;
  return negative && out !== '0' ? `-${out}` : out;
}

const pad = (number, width = 2) => String(number).padStart(width, '0');

/** The same instant in UTC: `YYYY-MM-DDTHH:MM:SS[.f]Z`, fraction without trailing zeros. */
export function canonicalDatetime(value) {
  const match = typeof value === 'string' ? DATETIME.exec(value) : null;
  if (!match) return value;
  const [, y, mo, d, h, mi, s, fraction = '', offset] = match;
  let at = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  if (offset !== 'Z') {
    const sign = offset[0] === '+' ? 1 : -1;
    at -= sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6))) * 60000;
  }
  const date = new Date(at);
  // Date.UTC maps years 0-99 to 1900-1999; set the year back as written.
  if (Number(y) < 100) date.setUTCFullYear(date.getUTCFullYear() - 1900);
  const stamp = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
    + `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
  const tail = fraction.replace(/0+$/u, '');
  return `${stamp}${tail ? `.${tail}` : ''}Z`;
}

/** A filter value in its canonical form by the field's type (SPEC §12.1 rule 2). */
export function canonicalValue(type, value) {
  if (value === null || value === undefined) return value ?? null;
  if (type === 'decimal') return canonicalDecimal(value);
  if (type === 'money' && value && typeof value === 'object') return {amount: canonicalDecimal(value.amount), currency: value.currency};
  if (type === 'datetime') return canonicalDatetime(value);
  if (type === 'ref' && value && typeof value === 'object') return value.id;
  if (typeof value === 'string' && typeof value.normalize === 'function') return value.normalize('NFC');
  return value;
}

// ---------------------------------------------------------------- echo

/**
 * The canonical echo (SPEC §12.1, A6). `types` maps a field key to its schema
 * type; without it value forms are left as they are (the structural rules 1,
 * 3 and 4 only), which is what the canonical request needs.
 */
export function canonicalEcho(echo, types = null) {
  const out = {};
  for (const [name, value] of Object.entries(echo ?? {})) {
    if (name === 'search') {
      if (value) out.search = types && typeof value === 'string' ? value.normalize('NFC') : value;
    } else if (name === 'filter') {
      const conditions = [];
      for (const condition of Array.isArray(value) ? value : []) {
        const type = types?.[condition.field];
        const normal = (item) => (types ? canonicalValue(type, item) : item);
        let next = condition.value;
        if (condition.op === 'in' || condition.op === 'nin') {
          const seen = new Map();
          for (const item of Array.isArray(next) ? next : []) {
            const typed = normal(item);
            seen.set(jcs(typed), typed);
          }
          next = [...seen.keys()].sort(compareCodePoints).map((key) => seen.get(key));
        } else if (condition.op === 'between') {
          next = Array.isArray(next) ? next.map(normal) : next;
        } else if (condition.op !== 'null' && condition.op !== 'preset') {
          // A preset value is its id (V3); null takes a boolean.
          next = normal(next);
        }
        conditions.push({field: condition.field, op: condition.op, value: next});
      }
      conditions.sort((a, b) => compareCodePoints(a.field, b.field)
        || compareCodePoints(a.op, b.op) || byJcs(a.value, b.value));
      if (conditions.length) out.filter = conditions;
    } else if (name === 'page') {
      const page = {};
      for (const [key, item] of Object.entries(value ?? {})) if (item !== null && item !== undefined) page[key] = item;
      if (Object.keys(page).length) out.page = page;
    } else if (name === 'select') {
      if (Array.isArray(value) && value.length) out.select = [...new Set(value)].sort(compareCodePoints);
    } else {
      out[name] = value;
    }
  }
  return out;
}

// ---------------------------------------------------------------- request key

const REQUEST_KEY_DROPS = new Set(['sequence', 'known_schema', 'key']);
const isEmpty = (value) => value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0)
  || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);

/**
 * The canonical request (SPEC §12.1, R17): `format` reduced to its major;
 * `sequence`, `known_schema` and `key` dropped; every top-level member whose
 * value is null, "", [] or {} dropped; `select` sorted and de-duplicated;
 * `query` in the structural canonical echo form (rules 1, 3, 4), with
 * `parent: null` kept.
 */
export function canonicalRequest(request) {
  const out = {};
  for (const [name, raw] of Object.entries(request ?? {})) {
    if (REQUEST_KEY_DROPS.has(name)) continue;
    let value = raw;
    if (name === 'format' && typeof value === 'string') {
      value = value.replace(/^(sf\.data\/\d+)(\.\d+)?$/u, '$1');
    } else if (name === 'query' && value && typeof value === 'object' && !Array.isArray(value)) {
      const query = {};
      for (const [key, item] of Object.entries(canonicalEcho(value))) if (key === 'parent' || !isEmpty(item)) query[key] = item;
      value = query;
    } else if (name === 'select' && Array.isArray(value)) {
      value = [...new Set(value)].sort(compareCodePoints);
    }
    if (isEmpty(value)) continue;
    out[name] = value;
  }
  return out;
}

const majorOf = (request) => String(request?.format ?? '').match(/^sf\.data\/(\d+)/u)?.[1] ?? String(FORMAT_MAJOR);

/** The request key `sq<major>:` of a request (SPEC §12.1, A1). */
export async function requestKey(request) {
  return `sq${majorOf(request)}:${await sha256(jcs(canonicalRequest(request)))}`;
}

// ---------------------------------------------------------------- read key

/** The preimage of a read key: echo must already be canonical. */
export function readPreimage({source, scope, partition, locale, schema, echo, select = null}) {
  const body = {source, scope_id: scope, partition, locale, schema, query: echo};
  if (Array.isArray(select) && select.length) body.select = [...new Set(select)].sort(compareCodePoints);
  return body;
}

/** The read key `sd<major>:` (SPEC §12.1). Servers compute it; the client receives it opaque. */
export async function readKey(parts, major = FORMAT_MAJOR) {
  return `sd${major}:${await sha256(jcs(readPreimage(parts)))}`;
}

/** An opaque salted scope id (A2): `public` stays `public`, anything else is an HMAC. */
export async function scopeId(secret, principal) {
  if (principal === 'public') return 'public';
  const subtle = cryptoOf();
  const key = await subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const mac = await subtle.sign('HMAC', key, new TextEncoder().encode(principal));
  return `k${base64url(mac).slice(0, 22)}`;
}

// ---------------------------------------------------------------- tags

const SAFE = /[A-Za-z0-9._-]/u;

/** Percent-encodes every byte outside `A-Z a-z 0-9 - . _` (SPEC §12.2, B4). */
export function tagPart(text) {
  let out = '';
  for (const character of String(text)) {
    if (SAFE.test(character)) out += character;
    else for (const byte of new TextEncoder().encode(character)) out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** A cache tag (SPEC §12.2): `src`, `list`, `agg`, `tree`, `rec`; `list` with `[field, value]` is a partition tag. */
export function tag(kind, source, rest = null) {
  const head = tagPart(source);
  if ((kind === 'src' || kind === 'list' || kind === 'agg') && rest === null) return `${kind}:${head}`;
  if (kind === 'tree') return `tree:${head}/${rest === null ? '~' : tagPart(rest)}`;
  if (kind === 'rec') return `rec:${head}/${rest === '*' ? '*' : tagPart(rest)}`;
  if (kind === 'list' && Array.isArray(rest)) return `list:${head}/${tagPart(rest[0])}=${tagPart(rest[1])}`;
  throw new TypeError(`tag kind ${kind}`);
}
