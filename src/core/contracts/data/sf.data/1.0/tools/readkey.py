#!/usr/bin/env python3
"""Keys of the SIMAI Framework Data Format (sf.data) (SPEC §12.1, §12.2), standard library only.

- jcs(value): RFC 8785 canonical JSON (keys sorted by UTF-16 code units,
  ECMAScript number form, UTF-8 strings, no whitespace).
- canonical_echo(echo, types): the canonical echo of SPEC §12.1 (A6).
- read_key(...): `sd1:` key over source, opaque scope id, partition, applied
  locale, schema revision, select and canonical echo (A2-A4).
- request_key(request): `sq1:` key of the canonical request (A1, R17): format
  major only, no sequence, known_schema or key, empty members dropped, query
  canonical like the echo (structural rules); computed before any answer.
- scope_id(secret, principal): an opaque salted scope id (A2).
- tag(kind, source, rest): a cache tag with percent-encoded parts (B4).

  python3 tools/readkey.py --write-vectors   # regenerate vectors/keys.json
  python3 tools/readkey.py --check           # recompute and compare
"""
import base64
import datetime
import hashlib
import hmac
import json
import pathlib
import re
import sys
from decimal import Decimal

ROOT = pathlib.Path(__file__).resolve().parent.parent
VECTORS = ROOT / 'vectors' / 'keys.json'
MAJOR = 1


# ----- RFC 8785 ----------------------------------------------------------
def es_number(x):
    """ECMAScript Number::toString of a finite IEEE double (RFC 8785 §3.2.2.3)."""
    if isinstance(x, bool):
        raise TypeError('bool is not a number')
    if isinstance(x, int):
        if abs(x) <= 2 ** 53:
            return str(x)
        x = float(x)
    if x != x or x in (float('inf'), float('-inf')):
        raise ValueError('JCS has no NaN or Infinity')
    if x == 0:
        return '0'
    sign = '-' if x < 0 else ''
    t = Decimal(repr(abs(x))).as_tuple()
    digits = ''.join(map(str, t.digits)).lstrip('0')
    # strip trailing zeros into the exponent
    stripped = digits.rstrip('0')
    exp = t.exponent + (len(digits) - len(stripped))
    digits = stripped
    k = len(digits)
    n = exp + k
    if k <= n <= 21:
        out = digits + '0' * (n - k)
    elif 0 < n <= 21:
        out = digits[:n] + '.' + digits[n:]
    elif -6 < n <= 0:
        out = '0.' + '0' * (-n) + digits
    else:
        e = n - 1
        mant = digits if k == 1 else digits[0] + '.' + digits[1:]
        out = f"{mant}e{'+' if e >= 0 else '-'}{abs(e)}"
    return sign + out


def _utf16(s):
    return s.encode('utf-16-be')


def jcs(value):
    if isinstance(value, dict):
        return '{' + ','.join(json.dumps(k, ensure_ascii=False) + ':' + jcs(value[k]) for k in sorted(value, key=_utf16)) + '}'
    if isinstance(value, list):
        return '[' + ','.join(jcs(v) for v in value) + ']'
    if isinstance(value, bool) or value is None:
        return json.dumps(value)
    if isinstance(value, (int, float)):
        return es_number(value)
    return json.dumps(value, ensure_ascii=False)


def b64(data):
    return base64.urlsafe_b64encode(data).decode('ascii').rstrip('=')


def _digest(text):
    return b64(hashlib.sha256(text.encode('utf-8')).digest())


# ----- canonical values --------------------------------------------------
DECIMAL = re.compile(r'^-?[0-9]+(\.[0-9]+)?$')
DATETIME = re.compile(r'^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$')


def canonical_decimal(s):
    """No leading zeros, no trailing fraction zeros, no '-0' (SPEC §7)."""
    if not isinstance(s, str) or not DECIMAL.match(s):
        return s
    neg = s.startswith('-')
    whole, _, frac = s.lstrip('-').partition('.')
    whole = whole.lstrip('0') or '0'
    frac = frac.rstrip('0')
    out = whole + ('.' + frac if frac else '')
    return '-' + out if neg and out != '0' else out


def canonical_datetime(s):
    """The same instant in UTC: YYYY-MM-DDTHH:MM:SS[.f]Z, fraction without trailing zeros."""
    m = DATETIME.match(s) if isinstance(s, str) else None
    if not m:
        return s
    y, mo, d, h, mi, sec, frac, off = m.groups()
    dt = datetime.datetime(int(y), int(mo), int(d), int(h), int(mi), int(sec or 0))
    if off != 'Z':
        sign = 1 if off[0] == '+' else -1
        dt -= sign * datetime.timedelta(hours=int(off[1:3]), minutes=int(off[4:6]))
    frac = (frac or '').rstrip('0')
    return dt.strftime('%Y-%m-%dT%H:%M:%S') + ('.' + frac if frac else '') + 'Z'


def canonical_value(ftype, v):
    if v is None:
        return None
    if ftype == 'decimal':
        return canonical_decimal(v)
    if ftype == 'money' and isinstance(v, dict):
        return {'amount': canonical_decimal(v.get('amount')), 'currency': v.get('currency')}
    if ftype == 'datetime':
        return canonical_datetime(v)
    if ftype == 'ref' and isinstance(v, dict):
        return v.get('id')
    return v


def canonical_echo(echo, types=None):
    """SPEC §12.1 canonical echo (A6). types maps field key -> schema type."""
    types = types or {}
    out = {}
    for k, v in echo.items():
        if k == 'search':
            if v:
                out[k] = v
        elif k == 'filter':
            conds = []
            for c in v or []:
                t = types.get(c['field'])
                val = c.get('value')
                if c['op'] in ('in', 'nin'):
                    vals = {jcs(x): x for x in (canonical_value(t, x) for x in val)}
                    val = [vals[j] for j in sorted(vals)]
                elif c['op'] == 'between':
                    val = [canonical_value(t, x) for x in val]
                elif c['op'] not in ('null', 'preset'):  # a preset value is its id (V3)
                    val = canonical_value(t, val)
                conds.append({'field': c['field'], 'op': c['op'], 'value': val})
            conds.sort(key=lambda c: (c['field'], c['op'], jcs(c['value'])))
            if conds:
                out[k] = conds
        elif k == 'page':
            p = {x: y for x, y in (v or {}).items() if y is not None}
            if p:
                out[k] = p
        elif k == 'select':
            if v:
                out[k] = sorted(set(v))
        else:
            out[k] = v
    return out


# ----- keys --------------------------------------------------------------
def scope_id(secret, principal):
    """Opaque salted scope id. 'public' stays 'public'; anything else is an HMAC."""
    if principal == 'public':
        return 'public'
    return 'k' + b64(hmac.new(secret.encode('utf-8'), principal.encode('utf-8'), hashlib.sha256).digest())[:22]


def read_preimage(source, scope, partition, locale, schema_revision, echo, select=None):
    body = {'source': source, 'scope_id': scope, 'partition': partition, 'locale': locale,
            'schema': schema_revision, 'query': echo}
    if select:
        body['select'] = sorted(set(select))
    return body


def read_key(source, scope, partition, locale, schema_revision, echo, select=None, major=MAJOR):
    """The read key of SPEC §12.1. echo must already be canonical."""
    return f'sd{major}:' + _digest(jcs(read_preimage(source, scope, partition, locale, schema_revision, echo, select)))


REQUEST_KEY_DROPS = ('sequence', 'known_schema', 'key')


def _empty(v):
    return v is None or v == '' or v == [] or v == {}


def request_preimage(request):
    """The canonical request (SPEC §12.1, R17): format major only; sequence, known_schema
    and key dropped; empty and absent members dropped; select sorted and de-duplicated;
    query in the structural canonical form of the echo (rules 1, 3, 4: no types needed)."""
    out = {}
    for k, v in request.items():
        if k in REQUEST_KEY_DROPS:
            continue
        if k == 'format' and isinstance(v, str):
            v = re.sub(r'^(sf\.data/\d+)(\.\d+)?$', r'\1', v)
        elif k == 'query' and isinstance(v, dict):
            v = {a: b for a, b in canonical_echo(v).items() if a == 'parent' or not _empty(b)}
        elif k == 'select' and isinstance(v, list):
            v = sorted(set(v))
        if _empty(v):
            continue
        out[k] = v
    return out


def request_key(request, major=MAJOR):
    """The request key of SPEC §12.1 (A1): computable by the consumer before any answer."""
    return f'sq{major}:' + _digest(jcs(request_preimage(request)))


SAFE = set('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._')


def tag_part(text):
    """Percent-encode every byte outside A-Z a-z 0-9 - . _ (SPEC §12.2, B4)."""
    return ''.join(ch if ch in SAFE else ''.join(f'%{b:02X}' for b in ch.encode('utf-8')) for ch in str(text))


def tag(kind, source, rest=None):
    if kind in ('src', 'list', 'agg') and rest is None:
        return f'{kind}:{tag_part(source)}'
    if kind == 'tree':
        return f'tree:{tag_part(source)}/' + ('~' if rest is None else tag_part(rest))
    if kind == 'rec':
        return f'rec:{tag_part(source)}/' + ('*' if rest == '*' else tag_part(rest))
    if kind == 'list':
        field, value = rest
        return f'list:{tag_part(source)}/{tag_part(field)}={tag_part(value)}'
    raise ValueError(kind)


# ----- vectors -----------------------------------------------------------
ORDER_TYPES = {'status': 'enum', 'total': 'money', 'created_at': 'datetime', 'share': 'decimal', 'title': 'string', 'qty': 'integer', 'ratio': 'number'}
SECRET = 'vector-secret'


def _vector_inputs():
    S = [{'field': 'created_at', 'dir': 'desc'}, {'field': 'id', 'dir': 'desc'}]
    reads = [
        ('read: minimal public', dict(source='orders', principal='public', partition='site-1', locale='en', schema='s3', echo={'sort': S, 'page': {'size': 20}})),
        ('read: empty search and empty filter vanish', dict(source='orders', principal='public', partition='site-1', locale='en', schema='s3', echo={'search': '', 'filter': [], 'sort': S, 'page': {'size': 20, 'after': None}})),
        ('read: filter order and in-list order do not matter', dict(source='orders', principal='public', partition='site-1', locale='en', schema='s3', echo={'filter': [{'field': 'status', 'op': 'in', 'value': ['paid', 'new', 'paid']}, {'field': 'created_at', 'op': 'gte', 'value': '2026-12-01T00:00:00+03:00'}], 'sort': S, 'page': {'size': 20}})),
        ('read: decimal and money canonical', dict(source='orders', principal='public', partition='site-1', locale='en', schema='s3', echo={'filter': [{'field': 'share', 'op': 'gte', 'value': '000.500'}, {'field': 'total', 'op': 'lte', 'value': {'amount': '-0.00', 'currency': 'RUB'}}], 'sort': S})),
        ('read: datetime is the same instant in UTC', dict(source='orders', principal='public', partition='site-1', locale='en', schema='s3', echo={'filter': [{'field': 'created_at', 'op': 'between', 'value': ['2026-12-01T00:00:00.500+03:00', '2026-12-31T23:59:00Z']}], 'sort': S})),
        ('read: non-ASCII search and source with a slash', dict(source='каталог/товары', principal='public', partition='site-1', locale='ru', schema='t1', echo={'search': 'чай «улун» 🍵', 'sort': [{'field': 'id', 'dir': 'asc'}]})),
        ('read: private actor A', dict(source='orders', principal='user:1', partition='site-1', locale='en', schema='s3', echo={'sort': S, 'page': {'size': 20}})),
        ('read: private actor B differs from A', dict(source='orders', principal='user:2', partition='site-1', locale='en', schema='s3', echo={'sort': S, 'page': {'size': 20}})),
        ('read: another partition differs', dict(source='orders', principal='public', partition='site-2', locale='en', schema='s3', echo={'sort': S, 'page': {'size': 20}})),
        ('read: select sorted, tree root parent null, numbers', dict(source='sections', principal='public', partition='site-1', locale='en', schema='t1', select=['title', 'position', 'title'], echo={'filter': [{'field': 'ratio', 'op': 'gt', 'value': 1e21}, {'field': 'qty', 'op': 'eq', 'value': 1.0}, {'field': 'ratio', 'op': 'lt', 'value': 1e-7}], 'parent': None, 'sort': [{'field': 'position', 'dir': 'asc'}, {'field': 'id', 'dir': 'asc'}]})),
        ('read: aggregate members in the echo', dict(source='orders', principal='role:managers', partition='site-1', locale='en', schema='s3', echo={'group_by': ['created_at'], 'bucket': 'week', 'timezone': 'Europe/Moscow', 'measures': [{'fn': 'count', 'as': 'orders'}, {'fn': 'sum', 'field': 'total', 'as': 'revenue'}], 'sort': S})),
    ]
    requests = [
        ('request: sequence, known_schema and key never enter', {'format': 'sf.data/1.0', 'op': 'read', 'source': 'orders', 'sequence': 7, 'known_schema': 's3', 'locale': 'en', 'query': {'page': {'size': 20}}}),
        ('request: same read without hints, another minor, empty members', {'format': 'sf.data/1.3', 'op': 'read', 'source': 'orders', 'locale': 'en', 'select': [], 'query': {'search': '', 'filter': [], 'page': {'size': 20, 'after': None}}}),
        ('request: member order does not matter, non-ASCII escapes nothing', {'query': {'search': 'Ёлка </script>', 'page': {'size': 5}}, 'source': 'news', 'op': 'read', 'format': 'sf.data/1.0'}),
        ('request: UTF-16 key order', {'format': 'sf.data/1.0', 'op': 'read', 'source': 'x', 'query': {'filter': [{'field': 'a', 'op': 'eq', 'value': {'\U0001F600': 1, 'ﬁ': 2, 'z': 3}}]}}),
    ]
    return reads, requests


def build_vectors():
    reads, requests = _vector_inputs()
    out = []
    for name, i in reads:
        scope = scope_id(SECRET, i['principal'])
        echo = canonical_echo(i['echo'], ORDER_TYPES)
        pre = read_preimage(i['source'], scope, i['partition'], i['locale'], i['schema'], echo, i.get('select'))
        out.append({'name': name, 'kind': 'read', 'input': i, 'secret': SECRET, 'scope': scope, 'canonical_echo': echo,
                    'jcs': jcs(pre), 'key': read_key(i['source'], scope, i['partition'], i['locale'], i['schema'], echo, i.get('select'))})
    for name, r in requests:
        out.append({'name': name, 'kind': 'request', 'input': r, 'jcs': jcs(request_preimage(r)), 'key': request_key(r)})
    tags = [('tree', 'sections', None), ('tree', 'sections', 'root'), ('rec', 'files', 'a/b c~'), ('list', 'orders', ('status', 'new'))]
    for kind, source, rest in tags:
        out.append({'name': f'tag: {kind} {source} {rest!r}', 'kind': 'tag', 'input': {'kind': kind, 'source': source, 'rest': list(rest) if isinstance(rest, tuple) else rest}, 'tag': tag(kind, source, rest)})
    return {'summary': 'SIMAI Framework Data Format (sf.data) key test vectors (SPEC §12). Generated by tools/readkey.py --write-vectors; a server in any language must produce the same jcs, key and tag strings.',
            'types': ORDER_TYPES, 'vectors': out}


def check_vectors():
    """Errors between vectors/keys.json and a fresh computation."""
    want = json.loads(VECTORS.read_text())
    got = build_vectors()
    errors = []
    if len(want['vectors']) != len(got['vectors']):
        errors.append('vector count differs')
    for a, b in zip(want['vectors'], got['vectors']):
        for k in ('jcs', 'key', 'tag', 'canonical_echo', 'scope'):
            if a.get(k) != b.get(k):
                errors.append(f"{a['name']}: {k} differs")
    keys = [v['key'] for v in want['vectors'] if v['kind'] == 'read']
    if len(set(keys)) != len(keys) - 1:  # vectors 0 and 1 are the same read
        errors.append('read vectors: expected exactly one pair of equal keys (empty members vanish)')
    rk = [v['key'] for v in want['vectors'] if v['kind'] == 'request']
    if rk[0] != rk[1]:
        errors.append('request vectors 0 and 1 must be equal (hints never enter)')
    return errors, len(want['vectors'])


def main():
    if '--write-vectors' in sys.argv:
        VECTORS.parent.mkdir(exist_ok=True)
        VECTORS.write_text(json.dumps(build_vectors(), ensure_ascii=False, indent=2) + '\n')
        print(f"{len(build_vectors()['vectors'])} vectors written to {VECTORS.relative_to(ROOT)}")
    else:
        errors, n = check_vectors()
        print(f'{n} vectors, {len(errors)} errors')
        for e in errors:
            print('  ' + e)
        sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
