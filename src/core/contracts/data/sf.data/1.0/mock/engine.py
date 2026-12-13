"""Reference mock server of the SIMAI Framework Data Format (sf.data) 1.0.0, standard library only.

An in-memory engine over kit/fixtures.json. It implements the mandatory core
(SPEC §4) and every extension of §9 except `group`, and is the server the
conformance kit must be green on. It is a reference for meaning, not for
speed: everything is a linear scan.

handle(message, actor) -> answer is the whole server; server.py puts it on
HTTP. The actor comes from the server's own context (here the kit-only
X-Kit-Actor header), never from the message (SPEC §3.1).
"""
import copy
import datetime
import hashlib
import hmac
import json
import pathlib
import re
import sys
import unicodedata
from decimal import Decimal
from urllib.parse import quote, unquote

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / 'tools'))
from minischema import Validator  # noqa: E402
from readkey import b64, canonical_echo, jcs, read_key, request_key, scope_id, tag  # noqa: E402

FORMAT = 'sf.data/1.0'
SUPPORTED = ['1.0']
SECRET = 'mock-server-secret'  # server-side only: salts scope ids, signs cursors, since tokens and digests
META = {'id', 'revision', 'rights', 'parent', 'has_children', 'deleted', 'sys'}
READ_OPS = {'read', 'count', 'aggregate', 'history', 'history-read', 'move-targets', 'address', 'settings-read', 'changes'}
EXT_OF_OP = {'count': 'count', 'aggregate': 'aggregate', 'action': 'actions', 'history': 'history', 'history-read': 'history',
             'restore': 'history', 'upload-begin': 'files', 'changes': 'changes', 'settings-read': 'settings',
             'settings-write': 'settings', 'move-targets': 'tree', 'address': 'address', 'undelete': 'trash', 'purge': 'trash'}
CLOCK = '2026-12-09T12:00:00+03:00'
DEFS = json.loads((ROOT / 'schemas' / 'defs.schema.json').read_text())['$defs']
URL_RE = re.compile(DEFS['url']['pattern'][:-1] + r'\Z')
STRICT = {'public': 0, 'shared': 1, 'private': 2}


def strictest(*scopes):
    """The strictest of cache scopes; absent or unknown is private (SPEC §12.3)."""
    return max((s if s in STRICT else 'private' for s in scopes), key=STRICT.get, default='public')


def nfc(v):
    return unicodedata.normalize('NFC', v) if isinstance(v, str) else v
CLOCK_EPOCH = int(datetime.datetime(2026, 12, 9, 9, 0, 0, tzinfo=datetime.timezone.utc).timestamp())


def _mac(*parts):
    return b64(hmac.new(SECRET.encode(), jcs(list(parts)).encode('utf-8'), hashlib.sha256).digest())[:22]


def _hash(value):
    return b64(hashlib.sha256(jcs(value).encode('utf-8')).digest())[:16]


def _seal(payload):
    """An integrity-protected opaque token (cursor, since): payload.mac (G2)."""
    body = b64(jcs(payload).encode('utf-8'))
    return body + '.' + _mac('token', body)


def _open(token):
    body, _, mac = (token or '').partition('.')
    if not body or not hmac.compare_digest(mac, _mac('token', body)):
        raise ValueError('bad token')
    import base64
    return json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))


class Refusal(Exception):
    def __init__(self, answer, reason, problems=None, **extra):
        super().__init__(reason)
        self.body = {'answer': answer, 'reason': reason}
        if problems:
            self.body['problems'] = problems
        self.body.update(extra)


def problem(code, pointer=None, severity='error', title=None):
    p = {'code': code, 'severity': severity}
    if pointer is not None:
        p['pointer'] = pointer
    if title:
        p['title'] = title
    return p


def _next_rev(rev):
    return 'r' + str(int(re.sub(r'\D', '', rev) or 0) + 1)


class Engine:
    def __init__(self, fixtures=None):
        self.fixtures_path = pathlib.Path(fixtures or ROOT / 'kit' / 'fixtures.json')
        self.validator = Validator(ROOT / 'schemas')
        self.reset({})

    # ----- state -------------------------------------------------------
    def reset(self, options):
        fx = json.loads(self.fixtures_path.read_text())
        self.fx = fx
        self.actors = fx['actors']
        self.actor_name = fx['default_actor']
        self.sources = {}
        for sid, src in fx['sources'].items():
            src = copy.deepcopy(src)
            src['rows'] = {}
            for r in src.pop('records'):
                r = dict(r)
                r['revision'] = 'r1'
                src['rows'][r['id']] = r
            src['next_id'] = 1 + max((int(re.sub(r'\D', '', i) or 0) for i in src['rows']), default=0)
            src['binned'] = {}  # the trash (V8)
            src['history'] = {i: [{'revision': 'r1', 'summary': 'Created', 'patch': None, 'at': CLOCK}] for i in src['rows']}
            self.sources[sid] = src
        self.down = set(options.get('unavailable', []))
        self.changes_keep = options.get('changes_keep')
        self.keys = {}
        self.settings = {}
        self.uploads = {}
        self.files = {}
        self.log = []
        self.log_base = 0
        return {'format': FORMAT, 'answer': 'applied'}

    @property
    def actor(self):
        return self.actors[self.actor_name]

    # ----- entry -------------------------------------------------------
    def handle(self, msg, actor=None):
        prev = self.actor_name
        if actor:
            if actor not in self.actors:
                return {'format': FORMAT, 'answer': 'refused', 'reason': 'forbidden'}
            self.actor_name = actor
        try:
            return self._handle(msg)
        finally:
            self.actor_name = prev

    def _handle(self, msg):
        try:
            if not isinstance(msg, dict):
                raise Refusal('refused', 'request-invalid')
            fmt = msg.get('format')
            m = re.match(r'^sf\.data/(\d+)\.(\d+)$', fmt or '')
            if not m:
                raise Refusal('refused', 'request-invalid', [problem('value-required' if fmt is None else 'value-type', '/format')])
            if m.group(1) != '1':
                raise Refusal('unavailable', 'format-unsupported', formats=SUPPORTED)
            if msg.get('op') == 'x-kit-reset':
                return self.reset(msg.get('options') or {})
            seq = msg.get('sequence')
            if 'sequence' in msg and not (isinstance(seq, int) and not isinstance(seq, bool) and seq >= 1):
                raise Refusal('refused', 'sequence-invalid', [problem('value-type', '/sequence')])
            errs = self.validator.validate(msg, 'request.schema.json')
            if errs:
                raise Refusal('refused', 'request-invalid', self._schema_problems(errs))
            answer = self._dispatch(msg)
        except Refusal as r:
            answer = dict(r.body)
        out = {'format': FORMAT}
        out.update(answer)
        if isinstance(msg, dict) and isinstance(msg.get('sequence'), int) and 'sequence' not in out and out.get('reason') != 'sequence-invalid':
            out['sequence'] = msg['sequence']
        return out

    def _schema_problems(self, errs):
        out, seen = [], set()
        for e in errs:
            ptr, text = Validator.split(e)
            if ptr in seen:
                continue
            seen.add(ptr)
            code = 'value-required' if text.startswith('missing ') else 'field-unknown' if text == 'not allowed' else 'request-invalid'
            out.append(problem(code, ptr, title=text[:120]))
        return out[:5]

    def _dispatch(self, msg):
        op = msg['op']
        if op == 'describe':
            return self.describe(msg.get('source'))
        if op == 'batch':
            return self.batch(msg)
        if op == 'x-kit-island':
            return self.island(msg)
        if op == 'changes':
            return self.changes(msg)
        src = self._source(msg['source'])
        if op in EXT_OF_OP and EXT_OF_OP[op] not in src['extensions']:
            raise Refusal('unavailable', 'capability-not-provided')
        if msg['source'] in self.down:
            raise Refusal('unavailable', 'temporarily-unavailable', retry_after=5, message='The source cannot answer now.')
        fn = {'read': self.read, 'count': self.count, 'aggregate': self.aggregate, 'write': self.write, 'action': self.action,
              'history': self.history, 'history-read': self.history_read, 'restore': self.restore, 'upload-begin': self.upload_begin,
              'settings-read': self.settings_read, 'settings-write': self.settings_write, 'move-targets': self.move_targets,
              'address': self.address, 'undelete': self.undelete, 'purge': self.purge}.get(op)
        if fn is None:
            raise Refusal('unavailable', 'capability-not-provided', [problem('capability-not-provided', '/op')])
        if op in READ_OPS:
            return fn(msg, src)
        return self._idempotent(msg, lambda: fn(msg, src))

    def _source(self, sid):
        if sid not in self.sources or sid in self.actor.get('denied', []):  # no access answers like no source (R24)
            raise Refusal('refused', 'source-unknown', [problem('source-unknown', '/source')])
        return self.sources[sid]

    def _sid(self, src):
        return next(k for k, v in self.sources.items() if v is src)

    def _scope_class(self, src):
        return src['scope']

    def _scope_id(self, src):
        """Opaque salted scope id (A2): public for public sources, else per actor."""
        return 'public' if src['scope'] == 'public' else scope_id(SECRET, self.actor['principal'])

    # ----- what the actor may see (G1) ----------------------------------
    def _visible(self, src, row):
        """Record visibility for the actor (R4, R5): the actor's filters of the source."""
        if row is None:
            return False
        for c in self.actor.get('filters', {}).get(self._sid(src), []):
            if not self._match(src, row, c, None):
                return False
        return True

    def _row(self, src, rid):
        row = src['rows'].get(rid)
        return row if self._visible(src, row) else None

    def _hidden(self, src):
        return set(self.actor.get('hidden', {}).get(self._sid(src), []))

    def _fields(self, src):
        hidden = self._hidden(src)
        return {k: f for k, f in src['schema']['fields'].items() if k not in hidden}

    def _schema_rev(self, src):
        hidden = sorted(self._hidden(src))
        return src['schema']['revision'] + ('.' + _hash(hidden)[:6] if hidden else '')

    def _types(self, src):
        return {k: f['type'] for k, f in self._fields(src).items()}

    # ----- describe ----------------------------------------------------
    def describe(self, only):
        sources = {}
        for sid, s in self.sources.items():
            if only and sid != only or sid in self.actor.get('denied', []):
                continue
            if not only:  # E4: the list carries revisions only
                sources[sid] = {'label': s['label'], 'schema': {'revision': self._schema_rev(s)}, 'extensions': s['extensions']}
                continue
            d = {'label': s['label'], 'schema': self._schema(s), 'filter': {k: v for k, v in s['filter'].items() if k in self._fields(s)},
                 'sort': [x for x in s['sort'] if x in self._fields(s)], 'search': bool(s['search']), 'paging': s['paging'],
                 'max_page_size': s['max_page_size'], 'extensions': s['extensions'], 'scope': s['scope']}
            for k in ('actions', 'locales', 'max_page_number', 'changes', 'presets', 'timezone', 'trash', 'job'):
                if s.get(k):
                    d[k] = s[k]
            if 'history' in s['extensions']:
                d['history'] = s.get('history_policy', {'coalesce': 0, 'retention': 31536000})
            sources[sid] = d
        if only and not sources:
            raise Refusal('refused', 'source-unknown', [problem('source-unknown', '/source')])
        exts = sorted({e for s in self.sources.values() for e in s['extensions']} | set(self.fx.get('extensions', [])))
        ans = {'answer': 'applied', 'formats': SUPPORTED, 'extensions': exts, 'sources': sources, 'deprecated': {}}
        if 'batch' in exts:
            ans['batch'] = dict(self.fx.get('batch') or {'max_items': 10})
        # describe depends on the actor (hidden fields, denied sources): it carries its storage class (R7)
        personal = self.actor.get('hidden') or self.actor.get('denied') or self.actor.get('filters')
        ans['cache'] = {'scope': 'private' if personal or any(s['scope'] == 'private' for s in self.sources.values() if not only or s is self.sources.get(only)) else 'public'}
        return ans

    def _schema(self, s):
        fields = {k: {x: y for x, y in f.items() if x != 'localized'} for k, f in self._fields(s).items()}
        return {'revision': self._schema_rev(s), 'fields': fields}

    # ----- query -------------------------------------------------------
    def _locale(self, msg, src):
        loc = msg.get('locale')
        if not src.get('locales'):
            return self.fx['default_locale']
        if loc == '*':
            return '*'
        return loc if loc in src['locales'] else src['default_locale']

    def _value(self, src, row, key, locale):
        v = row.get(key)
        f = src['schema']['fields'].get(key, {})
        if f.get('localized') and isinstance(v, dict) and locale != '*':
            return v.get(locale)
        return v

    def _normalise(self, q, src, ptr='/query'):
        """Applied query (canonical echo, without page) and warning problems; refusals raise."""
        q = q or {}
        fields = self._fields(src)
        warnings = []
        echo = {}
        if q.get('search'):
            if not src['search']:
                raise Refusal('refused', 'search-unsupported', [problem('search-unsupported', f'{ptr}/search')])
            echo['search'] = nfc(q['search'])  # strings compare after NFC (R23)
        flt = []
        for i, c in enumerate(q.get('filter') or []):
            field, op = c['field'], c['op']
            if field not in fields:  # missing and hidden fields are refused alike (G1)
                raise Refusal('refused', 'filter-unsupported', [problem('filter-unsupported', f'{ptr}/filter/{i}')])
            if op not in src['filter'].get(field, []):
                warnings.append(problem('filter-dropped', f'{ptr}/filter/{i}', 'warning', f'{field} cannot be filtered by {op}'))
                continue
            value = c.get('value')
            if op == 'preset':  # a named range the source declares (V3)
                if value not in [x['id'] for x in (src.get('presets') or {}).get(field, [])]:
                    raise Refusal('refused', 'filter-unsupported', [problem('filter-unsupported', f'{ptr}/filter/{i}/value')])
                flt.append({'field': field, 'op': op, 'value': value})
                continue
            self._check_filter_value(src, field, op, value, f'{ptr}/filter/{i}/value')
            if src['schema']['fields'][field]['type'] in ('string', 'text'):
                value = [nfc(x) for x in value] if isinstance(value, list) else nfc(value)
            flt.append({'field': field, 'op': op, 'value': value})
        if flt:
            echo['filter'] = flt
        for i, g in enumerate(q.get('group_by') or []):
            if g not in fields:
                raise Refusal('refused', 'request-invalid', [problem('field-unknown', f'{ptr}/group_by/{i}')])
        if q.get('group_by'):
            echo['group_by'] = list(q['group_by'])
        sort = []
        asked = [s for s in q.get('sort') or [] if not s.get('default')]  # keys marked default are the server's, not asked (V5)
        chosen = bool(asked)
        for i, s in enumerate(asked or src['default_sort']):
            if s['field'] != 'id' and (s['field'] not in src['sort'] or s['field'] not in fields):
                raise Refusal('refused', 'sort-unsupported', [problem('sort-unsupported', f'{ptr}/sort/{i}')])
            sort.append({'field': s['field'], 'dir': s['dir']} if chosen else {'field': s['field'], 'dir': s['dir'], 'default': True})
        if not any(s['field'] == 'id' for s in sort):  # the server's additions are marked (V5)
            sort.append({'field': 'id', 'dir': sort[-1]['dir'] if sort else 'asc', 'default': True})
        echo['sort'] = sort
        if q.get('deleted'):
            if 'trash' not in src['extensions']:
                raise Refusal('unavailable', 'capability-not-provided', [problem('capability-not-provided', f'{ptr}/deleted')])
            echo['deleted'] = True
        if 'parent' in q:
            if 'tree' not in src['extensions']:
                raise Refusal('unavailable', 'capability-not-provided', [problem('capability-not-provided', f'{ptr}/parent')])
            if not q.get('search'):
                echo['parent'] = q['parent']
        return canonical_echo(echo, self._types(src)), warnings

    def _check_filter_value(self, src, field, op, value, ptr):
        f = src['schema']['fields'].get(field, {})
        ok = lambda v: self._typed_ok(f.get('type'), v, f)  # noqa: E731
        if op in ('in', 'nin'):
            good = isinstance(value, list) and all(v is not None and ok(v) for v in value)
        elif op == 'between':
            good = isinstance(value, list) and len(value) == 2 and all(v is not None and ok(v) for v in value)
        elif op == 'null':
            good = isinstance(value, bool)
        else:
            good = value is not None and ok(value)  # eq null is refused: use op null (R23)
        if not good:
            raise Refusal('refused', 'request-invalid', [problem('value-type', ptr)])

    def _cmp_value(self, ftype, v):
        if v is None:
            return None
        if ftype == 'money':
            return Decimal(v['amount'])
        if ftype == 'decimal':
            return Decimal(v)
        if ftype == 'datetime':
            return datetime.datetime.fromisoformat(v.replace('Z', '+00:00'))  # instants (C3)
        if ftype == 'ref' and isinstance(v, dict):
            return v.get('id')
        return v

    def _match(self, src, row, cond, locale):
        ftype = src['schema']['fields'][cond['field']]['type']
        v = nfc(self._cmp_value(ftype, self._value(src, row, cond['field'], locale)))
        op, want = cond['op'], cond.get('value')
        if op == 'preset':
            lo, hi, _ = self._preset_bounds(src, want)
            if v is None:
                return False
            if ftype == 'date':
                v = datetime.datetime.fromisoformat(v + 'T00:00:00').replace(tzinfo=lo.tzinfo)
            return lo <= v < hi
        if op == 'null':
            return (v is None) == want
        if v is None:
            return op in ('ne', 'nin')  # OData: ne and nin match nulls (C3)
        conv = lambda x: nfc(self._cmp_value(ftype, x))  # noqa: E731
        if op == 'eq':
            return v == conv(want)
        if op == 'ne':
            return v != conv(want)
        if op == 'in':
            return v in [conv(x) for x in want]
        if op == 'nin':
            return v not in [conv(x) for x in want]
        if op == 'between':
            return conv(want[0]) <= v <= conv(want[1])
        if op == 'contains':
            return str(conv(want)).lower() in str(v).lower()
        if op == 'starts':
            return str(v).lower().startswith(str(conv(want)).lower())
        return {'lt': v < conv(want), 'lte': v <= conv(want), 'gt': v > conv(want), 'gte': v >= conv(want)}[op]

    def _preset_bounds(self, src, preset):
        """[start, end) of a named range in the source's time zone, and the next moment it moves (V3)."""
        import zoneinfo
        tz = zoneinfo.ZoneInfo(src.get('timezone') or 'UTC')
        now = datetime.datetime.fromisoformat(CLOCK).astimezone(tz)
        day = now.replace(hour=0, minute=0, second=0, microsecond=0)
        month = day.replace(day=1)
        nxt = lambda d: (d.replace(day=28) + datetime.timedelta(days=4)).replace(day=1)  # noqa: E731  first of the next month
        if preset == 'today':
            lo, hi = day, day + datetime.timedelta(days=1)
        elif preset == 'this-week':
            lo = day - datetime.timedelta(days=day.isoweekday() - 1)
            hi = lo + datetime.timedelta(days=7)
        elif preset == 'this-month':
            lo, hi = month, nxt(month)
        elif preset == 'last-month':
            lo, hi = (month - datetime.timedelta(days=1)).replace(day=1), month
        else:
            raise Refusal('refused', 'filter-unsupported')
        moves = hi if preset != 'last-month' else nxt(month)
        return lo, hi, moves

    def _expires(self, src, echo):
        """cache.expires_at of an answer under a preset: the next moment its bounds change (V3, B3)."""
        out = [self._preset_bounds(src, c['value'])[2] for c in echo.get('filter') or [] if c['op'] == 'preset']
        return min(out).astimezone(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ') if out else None

    def _select_rows(self, src, echo, locale):
        rows = [r for r in (src['binned'] if echo.get('deleted') else src['rows']).values() if self._visible(src, r)]
        if 'parent' in echo:
            rows = [r for r in rows if r.get('parent') == echo['parent']]
        if echo.get('search'):
            needle = echo['search'].lower()
            rows = [r for r in rows if any(needle in nfc(str(self._value(src, r, f, locale) or '')).lower() for f in src['search'] if f in self._fields(src))]
        for c in echo.get('filter', []):
            rows = [r for r in rows if self._match(src, r, c, locale)]
        for s in reversed(echo['sort']):
            ftype = src['schema']['fields'].get(s['field'], {}).get('type', 'string')

            def key(r, f=s['field'], t=ftype):
                # code-point order, ids as strings, nulls last ascending (first descending) (C2)
                v = r['id'] if f == 'id' else self._cmp_value(t, self._value(src, r, f, locale))
                return (v is None, v if v is not None else 0)
            rows.sort(key=key, reverse=s['dir'] == 'desc')
        return rows

    def _project(self, src, row, select, locale, rights=True):
        out = {'id': row['id'], 'revision': row['revision']}
        for k in self._fields(src):
            if select and k not in select:
                continue
            out[k] = copy.deepcopy(self._value(src, row, k, locale))
        if 'tree' in src['extensions']:
            out['has_children'] = any(r.get('parent') == row['id'] for r in src['rows'].values())
        if rights and src['scope'] == 'private' and src.get('actions'):
            closed = row.get('status') == 'closed'
            out['rights'] = {'edit': not closed, 'delete': not closed}
        if row.get('_deleted_at'):  # a record in the trash (V8)
            out['sys'] = {'deleted_at': row['_deleted_at'], 'purge_at': row['_purge_at']}
        return out

    def _read_types(self, src, locale):
        types = self._types(src)
        if locale == '*':
            for k, f in src['schema']['fields'].items():
                if f.get('localized') and k in types:
                    types[k] = 'localized'
        return types

    # ----- read --------------------------------------------------------
    def read(self, msg, src):
        sid = msg['source']
        locale = self._locale(msg, src)
        q = msg.get('query') or {}
        echo, warnings = self._normalise(q, src)
        select = msg.get('select')
        for i, k in enumerate(select or []):
            if k not in self._fields(src):
                raise Refusal('refused', 'request-invalid', [problem('field-unknown', f'/select/{i}')])
        page_req = q.get('page') or {}
        size = min(page_req.get('size', min(20, src['max_page_size'])), src['max_page_size'])
        if 'number' in page_req:
            mode = 'offset'
        elif page_req.get('after') or page_req.get('before'):
            mode = 'cursor'
        else:
            mode = src['paging'][0]
        if mode not in src['paging']:
            raise Refusal('refused', 'paging-unsupported', [problem('paging-unsupported', '/query/page')])
        if mode == 'offset' and src.get('max_page_number') and page_req.get('number', 1) > src['max_page_number']:
            raise Refusal('refused', 'too-large', [problem('too-large', '/query/page/number')])
        rows = self._select_rows(src, echo, locale)
        # a cursor is bound to the scope id, the echo without page, the size and the schema revision (G2, C4)
        bound = {'s': sid, 'scope': self._scope_id(src), 'q': _hash(echo), 'l': locale, 'r': self._schema_rev(src), 'n': size}
        page = {'size': size}
        start = 0
        backwards = False
        if mode == 'offset':
            number = page_req.get('number', 1)
            start = (number - 1) * size
            page.update({'number': number, 'total': len(rows), 'total_exact': True})
        else:
            cur = page_req.get('after') or page_req.get('before')
            if cur:
                where = 'after' if page_req.get('after') else 'before'
                try:
                    c = _open(cur)
                    assert c['b'] == _hash(bound) and c['w'] == where
                except Exception:
                    raise Refusal('refused', 'cursor-invalid', [problem('cursor-invalid', '/query/page/' + where)])
                if where == 'after':
                    start = c['o']
                else:
                    backwards = True
                    start = max(0, c['o'] - size)
                    size_here = c['o'] - start
        if backwards:
            chunk = rows[start:start + size_here]
            page['has_more'] = start > 0  # with before, has_more means "more before" (C4)
            if start > 0:
                page['prev'] = _seal({'b': _hash(bound), 'o': start, 'w': 'before'})
            page['next'] = _seal({'b': _hash(bound), 'o': start + size_here, 'w': 'after'})
        else:
            chunk = rows[start:start + size]
            page['has_more'] = start + size < len(rows)
            if mode == 'cursor':
                if page['has_more']:
                    page['next'] = _seal({'b': _hash(bound), 'o': start + size, 'w': 'after'})
                if start > 0:
                    page['prev'] = _seal({'b': _hash(bound), 'o': start, 'w': 'before'})
        echo_out = dict(echo)
        echo_out['page'] = {k: v for k, v in {'size': size, 'number': page.get('number'), 'after': page_req.get('after'), 'before': page_req.get('before')}.items() if v is not None}
        records = [self._project(src, r, select, locale) for r in chunk]
        ans = {'answer': 'applied', 'locale': locale, 'records': records, 'page': page, 'echo': echo_out}
        schema = self._schema(src)
        if locale == '*':
            for k, t in self._read_types(src, locale).items():
                schema['fields'][k]['type'] = t
        if msg.get('known_schema') != schema['revision']:
            ans['schema'] = schema
        if src.get('actions'):
            ans['actions'] = [dict(a) for a in src['actions']]
        if warnings:
            ans['problems'] = warnings
        tags = [tag('src', sid), tag('list', sid)]
        if 'parent' in echo:
            tags.append(tag('tree', sid, echo['parent']))
        cache = {'key': read_key(sid, self._scope_id(src), self.fx['partition'], locale, schema['revision'], echo_out, select),
                 'scope': src['scope']}
        if src.get('record_tags') is False:
            cache['record_tags'] = False  # fallback (B1): list: is invalidated on any change of a shown record
        else:
            tags += [tag('rec', sid, r['id']) for r in records]
        cache['tags'] = tags
        if self._expires(src, echo):
            cache['expires_at'] = self._expires(src, echo)
        ans['cache'] = cache
        return ans

    def count(self, msg, src):
        locale = self._locale(msg, src)
        echo, warnings = self._normalise(msg.get('query'), src)
        n = len(self._select_rows(src, echo, locale))
        sid = msg['source']
        ans = {'answer': 'applied', 'locale': locale, 'page': {'total': n, 'total_exact': True}, 'echo': echo,
               'cache': {'key': read_key(sid, self._scope_id(src), self.fx['partition'], locale, self._schema_rev(src) + '-count', echo),
                         'tags': [tag('src', sid), tag('list', sid)], 'scope': src['scope']}}
        if self._expires(src, echo):
            ans['cache']['expires_at'] = self._expires(src, echo)
        if warnings:
            ans['problems'] = warnings
        return ans

    # ----- aggregate (E1) ----------------------------------------------
    def aggregate(self, msg, src):
        sid = msg['source']
        locale = self._locale(msg, src)
        q = dict(msg.get('query') or {})
        page_req = q.pop('page', None) or {}
        sort_req = q.pop('sort', None)
        echo, warnings = self._normalise(q, src)
        echo.pop('sort', None)
        fields = self._fields(src)
        group_by = echo.get('group_by') or []
        bucket = msg.get('bucket')
        tz_name = msg.get('timezone') or 'UTC'
        try:
            import zoneinfo
            tz = zoneinfo.ZoneInfo(tz_name)
        except Exception:
            raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/timezone')])
        measures = []
        out_fields = {}
        for g in group_by:
            out_fields[g] = dict(fields[g])
            if bucket and fields[g]['type'] in ('date', 'datetime'):
                out_fields[g]['type'] = 'date'
        for i, m in enumerate(msg.get('measures') or [{'fn': 'count'}]):
            fn = m['fn']
            if fn not in ('count', 'count_distinct', 'sum', 'avg', 'min', 'max'):
                raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', f'/measures/{i}/fn')])
            name = m.get('as') or (fn if fn == 'count' else f"{fn}_{m.get('field')}")
            entry = {'fn': fn, 'as': name}
            if fn == 'count':
                out_fields[name] = {'type': 'integer', 'label': 'Count'}
            elif fn == 'count_distinct':  # distinct non-null values of any field (V9)
                if fields.get(m.get('field') or '') is None:
                    raise Refusal('refused', 'request-invalid', [problem('field-unknown', f'/measures/{i}/field')])
                out_fields[name] = {'type': 'integer', 'label': 'Distinct ' + fields[m['field']].get('label', '')}
                entry['field'] = m['field']
            else:
                f = fields.get(m.get('field') or '')
                if f is None:  # missing and hidden alike (G1)
                    raise Refusal('refused', 'request-invalid', [problem('field-unknown', f'/measures/{i}/field')])
                if f['type'] not in ('integer', 'number', 'decimal', 'money'):
                    raise Refusal('refused', 'request-invalid', [problem('value-type', f'/measures/{i}/field')])
                t = f['type']
                if fn == 'avg' and t in ('integer', 'number'):
                    t = 'decimal'
                out_fields[name] = {'type': t, 'label': f"{fn} {f.get('label', '')}".strip(), 'nullable': True}
                entry['field'] = m['field']
            measures.append(entry)
        rows = self._select_rows(src, dict(echo, sort=[{'field': 'id', 'dir': 'asc'}]), locale)
        groups = {}
        for r in rows:
            key = []
            for g in group_by:
                v = self._value(src, r, g, locale)
                if bucket and fields[g]['type'] in ('date', 'datetime') and v:
                    v = self._bucket(v, fields[g]['type'], bucket, tz)
                key.append(v)
            groups.setdefault(jcs(key), (key, []))[1].append(r)
        records = []
        for k in sorted(groups):
            key, members = groups[k]
            rec = {'id': jcs(key)}  # row id = JCS of the group values (E1)
            for g, v in zip(group_by, key):
                rec[g] = v
            for m in measures:
                if m['fn'] == 'count':
                    rec[m['as']] = len(members)
                    continue
                if m['fn'] == 'count_distinct':
                    rec[m['as']] = len({jcs(self._value(src, r, m['field'], locale)) for r in members if self._value(src, r, m['field'], locale) is not None})
                    continue
                f = fields[m['field']]
                vals = [v for v in (self._value(src, r, m['field'], locale) for r in members) if v is not None]
                if f['type'] == 'money' and len({v['currency'] for v in vals}) > 1:
                    raise Refusal('refused', 'currency-mixed', [problem('currency-mixed', f"/measures/{measures.index(m)}/field")])
                rec[m['as']] = self._measure(m['fn'], f['type'], vals)
            records.append(rec)
        # groups may be ordered by a group field or a measure, then by row id (V9: top N)
        order = []
        for i, s_ in enumerate(sort_req or []):
            if s_['field'] not in group_by and s_['field'] not in [m['as'] for m in measures]:
                raise Refusal('refused', 'sort-unsupported', [problem('sort-unsupported', f'/query/sort/{i}')])
            order.append({'field': s_['field'], 'dir': s_['dir']})
        order.append({'field': 'id', 'dir': order[-1]['dir'] if order else 'asc', 'default': True} if not order else {'field': 'id', 'dir': order[-1]['dir'], 'default': True})
        for s_ in reversed(order):
            t = out_fields.get(s_['field'], {}).get('type')
            records.sort(key=lambda r, f=s_['field'], t=t: (r.get(f) is None, self._cmp_value(t, r.get(f)) if r.get(f) is not None else 0), reverse=s_['dir'] == 'desc')
        size = min(page_req.get('size', 50), 50)
        number = page_req.get('number', 1)
        chunk = records[(number - 1) * size:number * size]
        echo_out = dict(echo)
        echo_out.update({'bucket': bucket} if bucket else {})
        echo_out['timezone'] = tz_name
        echo_out['measures'] = measures
        echo_out['sort'] = order
        echo_out['page'] = {'size': size, 'number': number}
        echo_out = canonical_echo(echo_out, self._types(src))
        schema = {'revision': self._schema_rev(src) + '-agg', 'fields': out_fields}
        ans = {'answer': 'applied', 'locale': locale, 'records': chunk, 'schema': schema,
               'page': {'size': size, 'number': number, 'has_more': number * size < len(records), 'total': len(records), 'total_exact': True},
               'echo': echo_out,
               'cache': {'key': read_key(sid, self._scope_id(src), self.fx['partition'], locale, schema['revision'], echo_out),
                         'tags': [tag('src', sid), tag('agg', sid)], 'scope': src['scope'], 'record_tags': False}}
        if warnings:
            ans['problems'] = warnings
        return ans

    def _bucket(self, v, ftype, bucket, tz):
        if ftype == 'datetime':
            d = datetime.datetime.fromisoformat(v.replace('Z', '+00:00')).astimezone(tz).date()
        else:
            d = datetime.date.fromisoformat(v[:10])
        if bucket == 'week':  # ISO week, starting Monday
            d = d - datetime.timedelta(days=d.isoweekday() - 1)
        elif bucket == 'month':
            d = d.replace(day=1)
        elif bucket == 'quarter':
            d = d.replace(month=(d.month - 1) // 3 * 3 + 1, day=1)
        elif bucket == 'year':
            d = d.replace(month=1, day=1)
        return d.isoformat()

    def _measure(self, fn, ftype, vals):
        if not vals:
            return None
        currency = None
        if ftype == 'money':
            currency = vals[0]['currency']
            nums = [Decimal(v['amount']) for v in vals]
        elif ftype == 'decimal':
            nums = [Decimal(v) for v in vals]
        else:
            nums = vals
        res = {'sum': lambda: sum(nums), 'min': lambda: min(nums), 'max': lambda: max(nums),
               'avg': lambda: sum(Decimal(str(n)) for n in nums) / len(nums)}[fn]()
        if ftype == 'money':
            return {'amount': str(Decimal(res).quantize(Decimal('0.01'))), 'currency': currency}
        if ftype == 'decimal' or fn == 'avg':
            return str(Decimal(res).quantize(Decimal('0.001')))
        return res

    # ----- batch (E3) --------------------------------------------------
    def batch(self, msg):
        limit = (self.fx.get('batch') or {}).get('max_items', 10)
        if len(msg['requests']) > limit:  # describe.batch.max_items (R9)
            raise Refusal('refused', 'too-large', [problem('too-large', '/requests')])
        answers = []
        for i, item in enumerate(msg['requests']):
            if isinstance(item, dict) and item.get('op') in ('batch', 'x-kit-reset'):
                answers.append({'format': FORMAT, 'answer': 'refused', 'reason': 'request-invalid',
                                'problems': [problem('request-invalid', f'/requests/{i}/op')]})
                continue
            answers.append(self._handle(item))
        # the envelope is stored like its strictest item (R9)
        scope = strictest(*[(a.get('cache') or {}).get('scope', 'public' if 'cache' not in a and a.get('answer') != 'applied' else None) for a in answers])
        return {'answer': 'applied', 'answers': answers, 'cache': {'scope': scope}}

    # ----- island (test-only, A1 A7 A8) --------------------------------
    def island(self, msg):
        req = msg['request']
        if req.get('op') != 'read':
            raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/request/op')])
        resp = self._handle(req)
        body = {'request_key': request_key(req), 'request': req, 'response': resp}
        scopes = [(resp.get('cache') or {}).get('scope')]
        if resp.get('answer') == 'applied':
            d = self.describe(req['source'])
            body['describe'] = d['sources'][req['source']]
            scopes.append(d['cache']['scope'])
        text = json.dumps(body, ensure_ascii=False, separators=(',', ':'))
        for ch, esc in (('&', '\\u0026'), ('<', '\\u003c'), ('>', '\\u003e'), (' ', '\\u2028'), (' ', '\\u2029')):
            text = text.replace(ch, esc)
        # an island is stored like the strictest of its parts (R7)
        return {'answer': 'applied', 'island': f'<script type="application/json" data-sf-data>{text}</script>', 'cache': {'scope': strictest(*scopes)}}

    # ----- writes ------------------------------------------------------
    def _idempotent(self, msg, run):
        key = msg.get('key')
        if not key:
            return run()
        scope = (self.actor['principal'], msg.get('source'), msg['op'])  # key scope: actor + source + op (D4)
        body = {k: v for k, v in msg.items() if k != 'sequence'}
        digest = _hash(body)
        if (scope, key) in self.keys:
            first_digest, first_answer = self.keys[(scope, key)]
            if first_digest != digest:
                raise Refusal('refused', 'key-reused', [problem('key-reused', '/key')])
            return copy.deepcopy(first_answer)
        answer = run()
        if answer.get('answer') == 'applied':  # a refused or conflicting answer does not consume the key
            self.keys[(scope, key)] = (digest, copy.deepcopy(answer))
        return answer

    def _typed_ok(self, ftype, v, f):
        if v is None:
            return True
        if ftype in ('string', 'text', 'html'):
            return isinstance(v, str)
        if ftype == 'time':
            return isinstance(v, str) and re.fullmatch(r'\d{2}:\d{2}:\d{2}', v) is not None  # HH:MM:SS (R23)
        if ftype == 'url':
            return isinstance(v, str) and URL_RE.match(v) is not None  # no control characters, no //, no other scheme (R3)
        if ftype == 'integer':
            return isinstance(v, int) and not isinstance(v, bool)
        if ftype == 'number':
            return isinstance(v, (int, float)) and not isinstance(v, bool)
        if ftype == 'decimal':
            return isinstance(v, str) and re.match(r'^-?\d+(\.\d+)?$', v) is not None
        if ftype == 'money':
            return isinstance(v, dict) and isinstance(v.get('amount'), str) and re.match(r'^-?\d+(\.\d+)?$', v['amount']) is not None and isinstance(v.get('currency'), str) and re.match(r'^[A-Z]{3}$', v['currency']) is not None
        if ftype == 'boolean':
            return isinstance(v, bool)
        if ftype == 'date':
            return isinstance(v, str) and re.match(r'^\d{4}-\d{2}-\d{2}$', v) is not None
        if ftype == 'datetime':
            return isinstance(v, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})', v) is not None  # seconds required (R23)
        if ftype == 'enum':
            return v in [e['value'] for e in f.get('enum') or []]
        if ftype == 'ref':
            return isinstance(v, (str, dict))
        if ftype == 'file':
            return isinstance(v, dict) and 'id' in v
        if ftype in ('object', 'localized'):
            return isinstance(v, dict)
        if ftype == 'list':
            return isinstance(v, list)
        return True

    def _check_set(self, src, change, i, problems, creating):
        fields = self._fields(src)
        for k, v in (change.get('set') or {}).items():
            ptr = f'/changes/{i}/set/{k}'
            f = fields.get(k)
            if f is None:  # missing and hidden alike (G1)
                problems.append(problem('field-unknown', ptr))
                continue
            if not f.get('writable'):
                problems.append(problem('field-not-writable', ptr))
                continue
            if v is None and not f.get('nullable'):
                problems.append(problem('value-required', ptr))
                continue
            if f['type'] == 'ref' and isinstance(v, dict):
                v = v.get('id')
            if not self._typed_ok(f['type'], v, f):
                problems.append(problem('value-not-allowed' if f['type'] in ('enum', 'url') else 'value-type', ptr))
                continue
            if f.get('required') and (v is None or (isinstance(v, str) and not v.strip())):
                problems.append(problem('value-required', ptr, title='Required'))
            if f.get('max_length') and isinstance(v, str) and len(v.strip()) > f['max_length']:
                problems.append(dict(problem('value-too-long', ptr), params={'max_length': f['max_length']}))  # V10
            if k in (src.get('unique') or []) and any(r.get(k) == v and r['id'] != change.get('id') for r in src['rows'].values()):
                problems.append(problem('x-kit-value-taken', ptr, title='Already used'))
            if f['type'] == 'money' and v is not None and Decimal(v['amount']) < 0:
                problems.append(problem('x-kit-value-negative', ptr, title='Must not be negative'))
            if f['type'] == 'file' and v is not None:
                held = self.files.get(v.get('id'))
                if not held or held['owner'] != self.actor['principal'] or held['field'] != k or held['used']:
                    problems.append(problem('value-not-allowed', ptr, title='Unknown file'))
        if creating:
            for k, f in fields.items():
                if f.get('required') and not (change.get('set') or {}).get(k):
                    ptr = f'/changes/{i}/set/{k}'
                    if not any(p.get('pointer') == ptr for p in problems):
                        problems.append(problem('value-required', ptr))

    def _apply_patch(self, row, patch, i, problems):
        target = copy.deepcopy(row)
        for j, p in enumerate(patch):
            parts = [x.replace('~1', '/').replace('~0', '~') for x in p['path'].split('/')[1:]]
            try:
                if not parts:
                    raise ValueError('root')
                node = target
                for part in parts[:-1]:
                    node = node[int(part)] if isinstance(node, list) else node[part]
                last = parts[-1]
                if p['op'] in ('replace', 'add'):
                    if isinstance(node, list):
                        idx = len(node) if last == '-' else int(last)
                        if p['op'] == 'add':
                            node.insert(idx, p['value'])
                        else:
                            node[idx] = p['value']
                    else:
                        if p['op'] == 'replace' and last not in node:
                            raise KeyError(last)
                        node[last] = p['value']
                elif p['op'] == 'remove':
                    if isinstance(node, list):
                        node.pop(int(last))
                    else:
                        del node[last]
                elif p['op'] == 'test':
                    cur = node[int(last)] if isinstance(node, list) else node[last]
                    if cur != p['value']:
                        raise ValueError('test failed')
                else:
                    raise ValueError('unsupported op')
            except (KeyError, IndexError, ValueError, TypeError):
                problems.append(problem('patch-failed', f'/changes/{i}/patch/{j}'))
                return None
            if parts[0] in META or parts[0] in self._hidden_any():
                problems.append(problem('field-not-writable', f'/changes/{i}/patch/{j}'))
                return None
        return target

    def _hidden_any(self):
        return {f for fs in self.actor.get('hidden', {}).values() for f in fs}

    def _descendants(self, src, rid):
        out, todo = set(), [rid]
        while todo:
            cur = todo.pop()
            for r in src['rows'].values():
                if r.get('parent') == cur and r['id'] not in out:
                    out.add(r['id'])
                    todo.append(r['id'])
        return out

    def _readable_patch(self, src, patch):
        """Patch operations on fields the reader may see now (R4)."""
        fields = self._fields(src)
        return [op for op in patch or [] if op['path'].split('/')[1].replace('~1', '/').replace('~0', '~') in fields]

    def _by(self, v):
        """Who wrote a version: only for readers with the right to see authors (R10)."""
        if 'history.authors' not in self.actor['rights']:
            return {}
        return {'by': {'id': v.get('by', 'user:kit'), 'label': v.get('by', 'user:kit')}}

    def _changes_since(self, src, rid, revision):
        """History entries after the client's revision, oldest first (D3), filtered by the reader's rights (R4)."""
        out = []
        for v in src['history'].get(rid, []):
            if v['revision'] == revision:
                break
            out.append(dict({'revision': v['revision'], 'at': v['at'], 'patch': self._readable_patch(src, v['patch'])}, **self._by(v)))
        return list(reversed(out))

    def write(self, msg, src):
        sid = msg['source']
        locale = self._locale(msg, src)
        problems, plan, stale = [], [], []
        for i, ch in enumerate(msg['changes']):
            rid = ch.get('id')
            if rid is None:
                if ch.get('delete') or ch.get('patch'):
                    problems.append(problem('request-invalid', f'/changes/{i}'))
                    continue
                self._check_set(src, ch, i, problems, creating=True)
                plan.append(('create', i, ch))
                continue
            row = self._row(src, rid)
            if row is None:  # not found and not visible answer alike, without current_revision (G6)
                raise Refusal('refused', 'not-found', [problem('not-found', f'/changes/{i}/id')])
            if src['scope'] == 'private' and src.get('actions') and row.get('status') == 'closed':
                raise Refusal('refused', 'forbidden', [problem('forbidden', f'/changes/{i}/id')], message='This record is read-only.')
            if ch.get('revision') == '*' and not src.get('unconditional_writes'):
                problems.append(problem('value-not-allowed', f'/changes/{i}/revision'))
                continue
            if ch.get('revision') not in (row['revision'], '*'):
                stale.append((row, i, ch.get('revision')))
                continue
            if ch.get('delete'):
                plan.append(('delete', i, ch))
                continue
            self._check_set(src, ch, i, problems, creating=False)
            if 'parent' in (ch.get('set') or {}):
                newp = ch['set']['parent']
                newp = newp.get('id') if isinstance(newp, dict) else newp
                if newp is not None and (newp == rid or newp in self._descendants(src, rid) or newp not in src['rows']):
                    problems.append(problem('move-cycle' if newp in src['rows'] or newp == rid else 'value-not-allowed', f'/changes/{i}/set/parent'))
            if ch.get('patch'):
                if self._apply_patch(row, ch['patch'], i, problems) is None:
                    continue
            plan.append(('update', i, ch))
        if stale:
            ans = {'answer': 'conflict', 'reason': 'revision-conflict', 'current_revision': stale[0][0]['revision'],
                   'records': [self._project(src, row, None, locale) for row, _, _ in stale],
                   'problems': [problem('revision-conflict', f'/changes/{i}/revision') for _, i, _ in stale]}
            last = stale[0][0].get('_key')
            if last and last[0] == self.actor['principal'] and last[1] != msg.get('key'):
                ans['own_key'] = last[1]  # the newer revision came from this actor's own earlier key (D4)
            if 'history' in src['extensions']:
                ans['changes_since'] = self._changes_since(src, stale[0][0]['id'], stale[0][2])
            return ans
        if problems:
            return {'answer': 'refused', 'reason': 'validation-failed', 'problems': problems}
        out, inval, notes = [], {tag('list', sid)} if any(p[0] in ('create', 'delete') for p in plan) else set(), []
        if 'aggregate' in src['extensions'] and any(p[0] in ('create', 'delete') for p in plan):
            inval.add(tag('agg', sid))  # create and delete change every aggregate (R13)
        filter_fields = set(src['filter']) | set(src['sort']) | set(src['search'])
        for kind, i, ch in plan:
            if kind == 'create':
                rid = (re.sub(r'\d+$', '', next(iter(src['rows']), 'x')) or '') + str(src['next_id'])
                src['next_id'] += 1
                row = {'id': rid, 'revision': 'r1'}
                for k, f in src['schema']['fields'].items():
                    row[k] = self._default(f)
                row.update(self._stored(src, ch.get('set') or {}, locale, row))
                row['_key'] = (self.actor['principal'], msg.get('key'))
                src['rows'][rid] = row
                src['history'][rid] = [{'revision': 'r1', 'summary': 'Created', 'patch': None, 'at': CLOCK}]
                out.append(self._project(src, row, None, locale))
                inval.add(tag('rec', sid, rid))
                notes.append((row, None))
                if row.get('parent') is not None or 'tree' in src['extensions']:
                    inval.add(tag('tree', sid, row.get('parent')))
                continue
            row = src['rows'][ch['id']]
            if kind == 'delete':
                del src['rows'][ch['id']]
                if 'trash' in src['extensions']:  # the record moves to the trash with a new revision (V8)
                    binned = dict(row, revision=_next_rev(row['revision']), _deleted_at=CLOCK,
                                  _purge_at=datetime.datetime.fromtimestamp(CLOCK_EPOCH + src['trash']['retention'], datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'))
                    src['binned'][ch['id']] = binned
                    out.append({'id': ch['id'], 'revision': binned['revision'], 'deleted': True})
                else:
                    out.append({'id': ch['id'], 'deleted': True})
                inval.add(tag('rec', sid, ch['id']))
                notes.append(({'id': ch['id'], 'revision': row['revision'], 'deleted': True}, row))
                continue
            old_parent = row.get('parent')
            new = self._apply_patch(row, ch['patch'], i, []) if ch.get('patch') else dict(row)
            new.update(self._stored(src, ch.get('set') or {}, locale, row))
            changed = {k for k in src['schema']['fields'] if new.get(k) != row.get(k)}
            new['revision'] = _next_rev(row['revision'])
            new['_key'] = (self.actor['principal'], msg.get('key'))
            src['rows'][row['id']] = new
            src['history'].setdefault(row['id'], []).insert(0, {
                'revision': new['revision'], 'at': CLOCK, 'summary': 'Changed ' + ', '.join(sorted(changed)) if changed else 'Saved',
                'patch': ch.get('patch') or [{'op': 'replace', 'path': '/' + k, 'value': new.get(k)} for k in sorted(changed)]})
            out.append(self._project(src, new, None, locale))  # the whole record: every normalised field is in it (D1)
            inval.add(tag('rec', sid, row['id']))
            if changed & filter_fields or src.get('record_tags') is False:
                inval.add(tag('list', sid))
            if 'parent' in changed:
                inval.add(tag('tree', sid, old_parent))
                inval.add(tag('tree', sid, new.get('parent')))
            if 'aggregate' in src['extensions']:
                inval.add(tag('agg', sid))
            notes.append((new, row))
        for new, before in notes:  # a notice names the tags the write invalidated (R14)
            self._note(sid, new, inval, before)
        return {'answer': 'applied', 'records': out, 'cache': {'invalidates': sorted(inval)}}

    def _default(self, f):
        """A value the server owns on create (SPEC §8.1): never null where not nullable."""
        if f.get('nullable'):
            return None
        return {'string': '', 'text': '', 'html': '', 'integer': 0, 'boolean': False, 'datetime': CLOCK,
                'date': CLOCK[:10], 'enum': (f.get('enum') or [{'value': None}])[0]['value'],
                'money': {'amount': '0.00', 'currency': 'RUB'}, 'object': {}, 'list': []}.get(f['type'])

    def _stored(self, src, values, locale, row):
        out = {}
        for k, v in values.items():
            f = src['schema']['fields'][k]
            if f['type'] == 'ref' and isinstance(v, dict):
                v = v.get('id')
            if f['type'] == 'string' and isinstance(v, str) and k == 'number':
                v = v.strip()  # the server normalises; the answer shows it (D1)
            if f['type'] == 'file' and v is not None:
                held = self.files[v['id']]
                held['used'] = True
                v = copy.deepcopy(held['value'])
            if f.get('localized'):
                if locale == '*' and isinstance(v, dict):
                    pass
                else:
                    cur = dict(row.get(k) or {})
                    cur[locale or src.get('default_locale')] = v
                    v = cur
            out[k] = v
        return out

    def _note(self, sid, row, tags, before=None):
        self.log.append({'source': sid, 'id': row['id'], 'revision': row['revision'], 'deleted': bool(row.get('deleted')),
                         'tags': sorted(tags), 'before': copy.deepcopy(before)})
        if self.changes_keep is not None and len(self.log) > self.changes_keep:
            drop = len(self.log) - self.changes_keep
            self.log = self.log[drop:]
            self.log_base += drop

    # ----- actions -----------------------------------------------------
    def _digest(self, msg, count):
        """Confirmation digest: a MAC over actor, the request, the count and an expiry (D5)."""
        body = {k: v for k, v in msg.items() if k not in ('sequence', 'confirm_digest', 'key')}
        body['target'] = {k: v for k, v in body.get('target', {}).items() if k != 'expect_count'}
        exp = CLOCK_EPOCH + 600
        return f'{exp}.' + _mac('confirm', self.actor['principal'], body, count, exp)

    def action(self, msg, src):
        sid = msg['source']
        act = next((a for a in src.get('actions') or [] if a['id'] == msg.get('action')), None)
        if act is None:
            raise Refusal('unavailable', 'capability-not-provided', [problem('capability-not-provided', '/action')])
        target = msg['target']
        locale = self._locale(msg, src)
        values = self._action_values(act, msg)
        if 'ids' in target:
            if 'selection' not in act['scope'] and not ('record' in act['scope'] and len(target['ids']) == 1):
                raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/target')])
            rows = []
            for i, rid in enumerate(target['ids']):
                row = self._row(src, rid)
                if row is None:
                    raise Refusal('refused', 'not-found', [problem('not-found', f'/target/ids/{i}')])
                if row.get('status') == 'closed' and act['id'] not in ('archive', 'export'):
                    raise Refusal('refused', 'forbidden', [problem('forbidden', f'/target/ids/{i}', title=f"{row.get('number')} is closed")])
                rows.append(row)
            stale = self._stale(target, rows)
            if stale:
                return stale
        else:
            if 'filter' not in act['scope']:
                raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/target')])
            echo, _ = self._normalise(target['query'], src, '/target/query')
            rows = self._select_rows(src, echo, locale)
            digest = self._digest(msg, len(rows))
            if target.get('expect_count') != len(rows) or msg.get('confirm_digest') != digest:
                raise Refusal('refused', 'confirm-required', confirmation={
                    'digest': digest, 'count': len(rows), 'message': f"{act['label']}: {len(rows)} records?",
                    'expires_at': datetime.datetime.fromtimestamp(CLOCK_EPOCH + 600, datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')})
        if act.get('job'):
            return self._start_job(sid, act, rows)
        if act['id'] == 'cancel':  # a job source: a queued or running job becomes canceled (V7)
            field, value = 'state', 'canceled'
            rows = [r for r in rows if r.get('state') in ('queued', 'running')] or []
        else:
            field, value = 'status', {'archive': 'closed', 'mark-paid': 'paid', 'set-status': values.get('status')}[act['id']]
        notes = []
        for row in rows:
            if row.get(field) != value:
                new = dict(row, **{field: value})
                new['revision'] = _next_rev(row['revision'])
                src['rows'][row['id']] = new
                src['history'].setdefault(row['id'], []).insert(0, {'revision': new['revision'], 'at': CLOCK, 'summary': act['label'], 'patch': [{'op': 'replace', 'path': '/' + field, 'value': value}]})
                notes.append((new, row))
        if 'ids' in target:
            inval = [tag('list', sid)] + [tag('rec', sid, r['id']) for r in rows]
        else:
            inval = [tag('list', sid), tag('rec', sid, '*')]  # source-wide record invalidation (B6)
        if 'aggregate' in src['extensions']:
            inval.append(tag('agg', sid))
        for new, before in notes:
            self._note(sid, new, inval, before)
        ans = {'answer': 'applied', 'cache': {'invalidates': sorted(set(inval))}}
        if 'ids' in target:
            ans['records'] = [self._project(src, src['rows'][rid], None, locale) for rid in target['ids']]
        return ans

    def _action_values(self, act, msg):
        """An action's input is checked like a write: problems point at /values/<field> (V6)."""
        fields, values, problems = act.get('fields') or {}, msg.get('values') or {}, []
        for k, v in values.items():
            f = fields.get(k)
            if f is None:
                problems.append(problem('field-unknown', f'/values/{k}'))
            elif v is None and not f.get('nullable'):
                problems.append(problem('value-required', f'/values/{k}'))
            elif v is not None and not self._typed_ok(f['type'], v, f):
                problems.append(problem('value-not-allowed' if f['type'] in ('enum', 'url') else 'value-type', f'/values/{k}'))
        for k, f in fields.items():
            if f.get('required') and values.get(k) in (None, '') and not any(p['pointer'] == f'/values/{k}' for p in problems):
                problems.append(problem('value-required', f'/values/{k}'))
        if problems:
            raise Refusal('refused', 'validation-failed', problems)
        return values

    def _stale(self, target, rows):
        """target.revisions: an action on records seen at an older revision is a conflict, like a write (V1)."""
        seen = target.get('revisions') or {}
        stale = [r for r in rows if r['id'] in seen and seen[r['id']] != r['revision']]
        if not stale:
            return None
        src_rows = stale
        esc = lambda x: x.replace('~', '~0').replace('/', '~1')  # noqa: E731
        return {'answer': 'conflict', 'reason': 'revision-conflict', 'current_revision': src_rows[0]['revision'],
                'records': [dict(id=r['id'], revision=r['revision']) for r in src_rows],
                'problems': [problem('revision-conflict', '/target/revisions/' + esc(r['id'])) for r in src_rows]}

    def _start_job(self, sid, act, rows):
        """A long action answers a job record of the job source; its progress arrives as notices (V7, D11)."""
        jobs = self.sources['jobs']
        jid = 'j' + str(jobs['next_id'])
        jobs['next_id'] += 1
        fid = 'f-' + _hash({'job': jid})
        name = f'{sid}.csv'
        result = {'id': fid, 'name': name, 'size': 64 * len(rows), 'mime': 'text/csv', 'url': f'/files/{fid}/{name}'}
        row = {'id': jid, 'revision': 'r1', 'title': act['label'], 'state': 'succeeded', 'done': len(rows), 'total': len(rows), 'result': result, 'reason': None}
        jobs['rows'][jid] = row
        jobs['history'][jid] = [{'revision': 'r1', 'summary': 'Created', 'patch': None, 'at': CLOCK}]
        self._note('jobs', row, {tag('list', 'jobs'), tag('rec', 'jobs', jid)})
        return {'answer': 'applied', 'job': {'source': 'jobs', 'id': jid}}

    # ----- trash (V8) --------------------------------------------------
    def _binned(self, src, msg):
        rows = []
        for i, rid in enumerate(msg['target'].get('ids') or []):
            row = src['binned'].get(rid)
            if row is None or not self._visible(src, row):  # not in the trash, or not visible: alike
                raise Refusal('refused', 'not-found', [problem('not-found', f'/target/ids/{i}')])
            rows.append(row)
        if not rows:
            raise Refusal('refused', 'request-invalid', [problem('value-required', '/target/ids')])
        return rows

    def undelete(self, msg, src):
        """Bring records back from the trash: an ordinary write, every check runs again (V8)."""
        sid = msg['source']
        rows = self._binned(src, msg)
        stale = self._stale(msg['target'], rows)
        if stale:
            return stale
        problems = []
        for i, row in enumerate(rows):
            for k in src.get('unique') or []:
                if any(r.get(k) == row.get(k) for r in src['rows'].values()):
                    problems.append(problem('x-kit-value-taken', f'/target/ids/{i}', title='Already used'))
        if problems:
            return {'answer': 'refused', 'reason': 'validation-failed', 'problems': problems}
        out, inval = [], {tag('list', sid)}
        if 'aggregate' in src['extensions']:
            inval.add(tag('agg', sid))
        for row in rows:
            new = {k: v for k, v in row.items() if k not in ('_deleted_at', '_purge_at')}
            new['revision'] = _next_rev(row['revision'])
            del src['binned'][row['id']]
            src['rows'][row['id']] = new
            src['history'].setdefault(row['id'], []).insert(0, {'revision': new['revision'], 'at': CLOCK, 'summary': 'Restored from the trash', 'patch': None})
            inval.add(tag('rec', sid, row['id']))
            out.append(self._project(src, new, None, self._locale(msg, src)))
        for row in rows:
            self._note(sid, src['rows'][row['id']], inval, None)
        return {'answer': 'applied', 'records': out, 'cache': {'invalidates': sorted(inval)}}

    def purge(self, msg, src):
        """Remove records from the trash for good; a right of its own (V8, AIP-164 expunge)."""
        sid = msg['source']
        if f'{sid}.purge' not in self.actor['rights']:
            raise Refusal('refused', 'forbidden', [problem('forbidden', '/op')])
        rows = self._binned(src, msg)
        stale = self._stale(msg['target'], rows)
        if stale:
            return stale
        inval = {tag('list', sid)}
        for row in rows:
            del src['binned'][row['id']]
            src['history'].pop(row['id'], None)
            inval.add(tag('rec', sid, row['id']))
        return {'answer': 'applied', 'records': [{'id': r['id'], 'deleted': True} for r in rows], 'cache': {'invalidates': sorted(inval)}}

    # ----- history (D9) ------------------------------------------------
    def _one_target(self, msg, src):
        ids = msg['target'].get('ids') or []
        if len(ids) != 1:
            raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/target')])
        if self._row(src, ids[0]) is None:  # invisible answers like missing (R4)
            raise Refusal('refused', 'not-found', [problem('not-found', '/target/ids/0')])
        return ids[0]

    def history(self, msg, src):
        rid = self._one_target(msg, src)
        versions = src['history'].get(rid, [])
        page_req = (msg.get('query') or {}).get('page') or {}
        size = min(page_req.get('size', 10), src['max_page_size'])
        start = 0
        bound = {'h': rid, 'scope': self._scope_id(src), 'n': size}
        if page_req.get('after'):
            try:
                c = _open(page_req['after'])
                assert c['b'] == _hash(bound)
                start = c['o']
            except Exception:
                raise Refusal('refused', 'cursor-invalid', [problem('cursor-invalid', '/query/page/after')])
        chunk = versions[start:start + size]
        more = start + size < len(versions)
        recs = [dict({'id': v['revision'], 'revision': v['revision'], 'at': v['at'], 'summary': v['summary']}, **self._by(v)) for v in chunk]
        page = {'size': size, 'has_more': more}
        if more:
            page['next'] = _seal({'b': _hash(bound), 'o': start + size})
        return {'answer': 'applied', 'records': recs,
                'schema': {'revision': 'history-1', 'fields': {'summary': {'type': 'string'}, 'by': {'type': 'ref'}, 'at': {'type': 'datetime'}}},
                'page': page, 'cache': {'tags': [tag('rec', msg['source'], rid)], 'scope': src['scope']}}

    def history_read(self, msg, src):
        rid = self._one_target(msg, src)
        want = msg['revision']
        if not any(v['revision'] == want for v in src['history'][rid]):
            raise Refusal('refused', 'not-found', [problem('not-found', '/revision')])
        state = self._snapshot(src, rid, want)
        rec = {'id': rid, 'revision': want}
        rec.update({k: v for k, v in state.items() if k in self._fields(src)})
        ans = {'answer': 'applied', 'records': [rec], 'schema': self._schema(src),
               'cache': {'tags': [tag('rec', msg['source'], rid)], 'scope': src['scope']}}
        if msg.get('diff_from'):
            if not any(v['revision'] == msg['diff_from'] for v in src['history'][rid]):
                raise Refusal('refused', 'not-found', [problem('not-found', '/diff_from')])
            old = self._snapshot(src, rid, msg['diff_from'])
            ans['diff'] = [{'op': 'replace', 'path': '/' + k, 'value': state.get(k)} for k in sorted(state) if state.get(k) != old.get(k) and k in self._fields(src)]  # readable fields only (R4)
        return ans

    def restore(self, msg, src):
        rid = self._one_target(msg, src)
        want = msg['from_revision']
        row = src['rows'][rid]
        versions = src['history'][rid]
        if not any(v['revision'] == want for v in versions):
            raise Refusal('refused', 'not-found', [problem('not-found', '/from_revision')])
        if msg['revision'] != row['revision']:  # restore is checked against the current revision (D9)
            return {'answer': 'conflict', 'reason': 'revision-conflict', 'current_revision': row['revision'],
                    'records': [self._project(src, row, None, None)], 'problems': [problem('revision-conflict', '/revision')]}
        snap = self._snapshot(src, rid, want)
        # restore is an ordinary write of the version's readable fields, with every check (R8)
        fields = self._fields(src)
        values = {k: v for k, v in snap.items() if k in fields and fields[k].get('writable') and v != row.get(k)}
        problems = []
        self._check_set(src, {'id': rid, 'set': values}, 0, problems, creating=False)
        if problems:
            for p in problems:
                p['pointer'] = '/from_revision'
            return {'answer': 'refused', 'reason': 'validation-failed', 'problems': problems}
        new = dict(row, **values)
        new['revision'] = _next_rev(row['revision'])
        src['rows'][rid] = new
        versions.insert(0, {'revision': new['revision'], 'at': CLOCK, 'summary': f'Restored {want}',
                            'patch': [{'op': 'replace', 'path': '/' + k, 'value': values[k]} for k in sorted(values)]})
        inval = sorted({tag('list', msg['source']), tag('rec', msg['source'], rid)})
        self._note(msg['source'], new, inval, row)
        return {'answer': 'applied', 'records': [self._project(src, new, None, None)], 'cache': {'invalidates': inval}}

    def _snapshot(self, src, rid, revision):
        fx = self.fx['sources'][self._sid(src)]
        base = next((r for r in fx['records'] if r['id'] == rid), {})
        state = {k: copy.deepcopy(base.get(k)) for k in src['schema']['fields']}
        for v in reversed(src['history'][rid]):
            if v['patch']:
                patched = self._apply_patch({'id': rid, **state}, v['patch'], 0, [])
                if patched:
                    state = {k: patched.get(k) for k in src['schema']['fields']}
            if v['revision'] == revision:
                break
        return state

    # ----- files -------------------------------------------------------
    def upload_begin(self, msg, src):
        f = msg['file']
        field = self._fields(src).get(f['field'])
        if not field or field['type'] != 'file' or not field.get('writable'):
            raise Refusal('refused', 'request-invalid', [problem('field-not-writable', '/file/field')])
        if (f.get('size') or 0) > 1000000:
            raise Refusal('refused', 'too-large', [problem('too-large', '/file/size')])
        if f.get('mime') not in ('application/pdf', 'image/png'):
            raise Refusal('refused', 'validation-failed', [problem('value-not-allowed', '/file/mime')])  # R24
        token = 'u-' + _hash({'n': len(self.uploads), 'f': f, 'a': self.actor['principal']})
        self.uploads[token] = dict(f, owner=self.actor['principal'])
        return {'answer': 'applied', 'upload': {'url': f'/upload/{token}', 'method': 'PUT', 'expires_at': '2026-12-31T23:59:00+03:00'}}

    def upload_put(self, token, data):
        f = self.uploads.pop(token, None)
        if f is None:
            return {'format': FORMAT, 'answer': 'refused', 'reason': 'not-found'}
        magic = {'application/pdf': b'%PDF', 'image/png': b'\x89PNG\r\n\x1a\n'}[f['mime']]
        if not data.startswith(magic):  # the bytes are checked, not the declared type (G4)
            return {'format': FORMAT, 'answer': 'refused', 'reason': 'validation-failed', 'problems': [problem('value-not-allowed')]}
        fid = 'f-' + _hash({'t': token})
        value = {'id': fid, 'name': f['name'], 'size': len(data), 'mime': f['mime'], 'url': f"/files/{fid}/{f['name']}"}
        self.files[fid] = {'value': value, 'owner': f['owner'], 'field': f['field'], 'used': False}
        return {'format': FORMAT, 'answer': 'applied', 'file': value}

    # ----- changes (§9.1) ----------------------------------------------
    def _since(self, position):
        return _seal({'c': position, 'scope': scope_id(SECRET, self.actor['principal'])})

    def changes(self, msg):
        sids = msg.get('subscribe') or [msg.get('source')]
        for i, sid in enumerate(sids):
            ptr = f'/subscribe/{i}' if msg.get('subscribe') else '/source'
            if sid not in self.sources or sid in self.actor.get('denied', []):  # unreadable answers like unknown (R5)
                raise Refusal('refused', 'source-unknown', [problem('source-unknown', ptr)])
            if 'changes' not in self.sources[sid]['extensions']:
                raise Refusal('unavailable', 'capability-not-provided', [problem('capability-not-provided', ptr)])
            if sid in self.down:
                raise Refusal('unavailable', 'temporarily-unavailable', retry_after=5)
        flt = self._subscription_filter(msg)
        now = self.log_base + len(self.log)
        if 'since' not in msg:
            ans = {'answer': 'applied', 'since': self._since(now)}
            if msg.get('source'):
                ans['source'] = msg['source']
                ans['records'] = []
            else:
                ans['notices'] = []
            return ans
        try:
            c = _open(msg['since'])
            assert c['scope'] == scope_id(SECRET, self.actor['principal'])
            start = int(c['c'])
        except Exception:
            start = -1
        if start < self.log_base or start > now:
            raise Refusal('refused', 'since-expired', [problem('since-expired', '/since')], since=self._since(now))
        notices = []
        for sid in sids:
            entries = [e for e in self.log[start - self.log_base:] if e['source'] == sid]
            n = self._notice(sid, entries, now, flt) if entries else None
            if n:
                notices.append(n)
        if msg.get('source'):
            if notices:
                return dict(notices[0], answer='applied')
            return {'answer': 'applied', 'source': msg['source'], 'since': self._since(now), 'records': []}
        return {'answer': 'applied', 'since': self._since(now), 'notices': notices}

    def _subscription_filter(self, msg):
        """A subscription filter: conditions on the fields the source declares in changes.filter (V12)."""
        if not msg.get('filter'):
            return []
        src = self.sources[msg['source']]
        allowed = (src.get('changes') or {}).get('filter') or {}
        out = []
        for i, c in enumerate(msg['filter']):
            if c['field'] not in self._fields(src) or c['op'] not in allowed.get(c['field'], []):
                raise Refusal('refused', 'filter-unsupported', [problem('filter-unsupported', f'/filter/{i}')])
            self._check_filter_value(src, c['field'], c['op'], c['value'], f'/filter/{i}/value')
            out.append(c)
        return out

    def _notice(self, sid, entries, now, flt=None):
        """One coalesced notice for this subscriber, built at send time (R5): records it cannot see
        are left out with their tags; a record that left its view is announced {id, gone: true}."""
        src = self.sources[sid]
        cfg = src.get('changes') or {}
        latest, first = {}, {}
        for e in entries:  # coalesced per record, in order of first change
            first.setdefault(e['id'], e)
            latest[e['id']] = e
        tags = set()
        records, hidden_ids = [], set()
        for i, e in latest.items():
            before = first[i]['before']
            saw = before is not None and self._visible(src, before)
            row = src['rows'].get(i)
            sees = row is not None and self._visible(src, row)
            if flt:  # a filtered subscription: the record matched before or after the change (V12)
                saw = saw and all(self._match(src, before, c, None) for c in flt)
                sees = sees and all(self._match(src, row, c, None) for c in flt)
                if not saw and not sees:
                    hidden_ids.add(i)
                    continue
            if e['deleted'] or row is None:
                if saw:
                    records.append({'id': i, 'deleted': True})
                else:
                    hidden_ids.add(i)
            elif not sees:
                if saw:
                    records.append({'id': i, 'gone': True})  # it left the view; the subscriber saw it before
                else:
                    hidden_ids.add(i)
            elif cfg.get('values'):
                records.append(self._project(src, row, None, self._locale({}, src)))  # readable fields only (R4)
            else:
                records.append({'id': i, 'revision': row['revision']})
        for e in entries:
            if e['id'] not in hidden_ids:
                tags |= set(e['tags'])
        tags -= {tag('rec', sid, i) for i in hidden_ids}
        if not records:
            return None
        n = {'notice': 'changed', 'source': sid, 'since': self._since(now)}
        if len(records) > cfg.get('max_notice_records', 50):
            n.update({'overflow': True, 'tags': [tag('src', sid)]})  # too many to list: re-read what you show
            return n
        n.update({'tags': sorted(tags), 'records': records})  # the tags the writes invalidated (R14)
        return n

    def sse(self, params, last_event_id=None):
        """text/event-stream body for GET <endpoint>?op=changes&source=…&since=… (SPEC §9.1).

        params is a list of (name, value) pairs; subscribe may repeat (R24).
        Last-Event-ID, when present, takes the place of since. Every event's
        id is the since of the notice in its data. Without since the stream opens
        with one event carrying the current position; with since and nothing new
        the body is a heartbeat comment. The mock answers what it holds and closes.
        """
        pairs = list(params.items()) if isinstance(params, dict) else list(params)
        one = dict(pairs)
        msg = {'format': FORMAT, 'op': 'changes'}
        subscribe = [v for k, v in pairs if k == 'subscribe']
        if subscribe:
            msg['subscribe'] = subscribe
        elif one.get('source'):
            msg['source'] = one['source']
        since = last_event_id or one.get('since')
        if since:
            msg['since'] = since
        flt = []  # a subscription filter in the address form: f.<field>.<op>=<values> (V12)
        for k, v in pairs:
            if k.startswith('f.') and k.count('.') == 2:
                _, field, op = k.split('.')
                flt.append({'field': field, 'op': op, 'value': v.split(',') if op in ('in', 'nin') else v})
        if flt:
            msg['filter'] = flt
        ans = self._handle(msg)
        events = []
        if ans.get('answer') != 'applied':
            events.append((ans.get('since', ''), ans))
        elif not since:
            events.append((ans['since'], ans))  # the stream opens with the current position
        else:
            for n in ans.get('notices') or ([ans] if ans.get('notice') else []):
                events.append((n['since'], dict({'format': FORMAT, 'answer': 'applied'}, **{k: v for k, v in n.items() if k not in ('format', 'answer')})))
        if not events:
            return ': heartbeat\n\n'
        return ''.join(f'id: {i}\ndata: {json.dumps(d, ensure_ascii=False)}\n\n' for i, d in events)

    # ----- settings ----------------------------------------------------
    def _layer(self, sid, layer):
        key = (sid, layer, self.actor['principal'] if layer == 'personal' else '*')
        return self.settings.setdefault(key, {'revision': 'v0', 'values': {}})

    def _readable_settings(self, src, layer):
        """A columns entry naming a field the reader cannot read is left out (V4, G1)."""
        out = copy.deepcopy(layer)
        cols = (out.get('values') or {}).get('columns')
        if isinstance(cols, list):
            out['values']['columns'] = [c for c in cols if c.get('field') in self._fields(src)]
        return out

    def settings_read(self, msg, src):
        sid = msg['source']
        return {'answer': 'applied', 'settings': {
            'package': {'values': {'page_size': 20}},
            'shared': self._readable_settings(src, self._layer(sid, 'shared')),
            'personal': self._readable_settings(src, self._layer(sid, 'personal'))}}

    def settings_write(self, msg, src):
        layer = msg['layer']
        if layer not in ('shared', 'personal'):
            raise Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/layer')])
        if f'settings.{layer}' not in self.actor['rights']:
            raise Refusal('refused', 'forbidden', [problem('forbidden', '/layer')])
        cols = msg['settings'].get('columns')
        if cols is not None:  # the standard columns setting (V4)
            problems = []
            if not isinstance(cols, list):
                problems.append(problem('value-type', '/settings/columns'))
            for i, c in enumerate(cols if isinstance(cols, list) else []):
                if not isinstance(c, dict) or c.get('field') not in self._fields(src):  # missing and hidden alike (G1)
                    problems.append(problem('field-unknown', f'/settings/columns/{i}/field'))
                elif set(c) - {'field', 'hidden', 'width', 'pin'}:
                    problems.append(problem('field-unknown', f'/settings/columns/{i}'))
            if problems:
                return {'answer': 'refused', 'reason': 'validation-failed', 'problems': problems}
        cur = self._layer(msg['source'], layer)
        if msg['revision'] != cur['revision']:
            return {'answer': 'conflict', 'reason': 'revision-conflict', 'current_revision': cur['revision'], 'settings': {layer: dict(cur)}}
        cur['values'] = copy.deepcopy(msg['settings'])
        cur['revision'] = 'v' + str(int(cur['revision'][1:]) + 1)
        return {'answer': 'applied', 'settings': {layer: dict(cur)}}

    # ----- tree helpers ------------------------------------------------
    def move_targets(self, msg, src):
        rid = self._one_target(msg, src)
        bad = self._descendants(src, rid) | {rid}
        recs = [{'id': r['id'], 'revision': r['revision'], 'title': r.get('title')} for r in src['rows'].values() if r['id'] not in bad]
        return {'answer': 'applied', 'records': recs, 'page': {'has_more': False}}

    # ----- address (§14.1) ---------------------------------------------
    CODE_RE = re.compile(r'(x-)?[a-z][a-z0-9]*(-[a-z0-9]+)*')
    FIELD_RE = re.compile(r'[a-z][a-z0-9_]*')

    def address(self, msg, src):
        """Normalise an address to an echo (R18): q, s, f. and p. are reserved; anything malformed
        or unknown under them is refused; other parameters are ignored. + decodes as a space,
        raw : is allowed, a repeated f.<field>.in or nin merges. The answer also carries the
        canonical address printed from the echo without defaults."""
        text = msg['address']
        text = text.split('?', 1)[1] if '?' in text else text
        prefix = (msg['prefix'] + '.') if msg.get('prefix') else ''
        fields = src['schema']['fields']
        dec = lambda x: unquote(x.replace('+', ' '))  # noqa: E731  (form encoding: + is a space)
        q, flt, sort, page = {}, [], [], {}
        merged = {}

        def bad(name):
            return Refusal('refused', 'request-invalid', [problem('value-not-allowed', '/address', title=f'Malformed parameter {name[:40]}')])
        for part in [x for x in text.split('&') if x]:
            raw_name, eq, raw = part.partition('=')
            name = dec(raw_name)
            if prefix:
                if not name.startswith(prefix):
                    continue
                name = name[len(prefix):]
            if name == 'q':
                if not eq or 'search' in q:
                    raise bad(name)
                q['search'] = dec(raw)
            elif name.startswith('f.'):
                body = name[2:]
                field, _, op = body.rpartition('.')
                if not eq or not self.FIELD_RE.fullmatch(field or '') or not self.CODE_RE.fullmatch(op or ''):
                    raise bad(name)
                ftype = fields.get(field, {}).get('type')

                def conv(x, t=ftype):
                    x = dec(x)  # split on the raw comma first: a comma inside a value is %2C
                    if t == 'integer':
                        try:
                            return int(x)
                        except ValueError:
                            raise bad(name)
                    if t == 'boolean':
                        if x not in ('true', 'false'):
                            raise bad(name)
                        return x == 'true'
                    if t == 'money':
                        amount, _, cur = x.partition(' ')
                        return {'amount': amount, 'currency': cur}
                    return x
                if op in ('in', 'nin'):
                    vals = [conv(x) for x in raw.split(',')]
                    if (field, op) in merged:  # a repeated in or nin merges (HTML GET forms)
                        merged[(field, op)]['value'] += vals
                        continue
                    cond = {'field': field, 'op': op, 'value': vals}
                    merged[(field, op)] = cond
                elif op == 'between':
                    vals = raw.split(',')
                    if len(vals) != 2:
                        raise bad(name)
                    cond = {'field': field, 'op': op, 'value': [conv(x) for x in vals]}
                elif op == 'null':
                    if dec(raw) not in ('true', 'false'):
                        raise bad(name)
                    cond = {'field': field, 'op': op, 'value': dec(raw) == 'true'}
                else:
                    cond = {'field': field, 'op': op, 'value': conv(raw)}
                flt.append(cond)
            elif name == 's':
                if not eq or sort:
                    raise bad(name)
                for x in dec(raw).split(','):
                    if not self.FIELD_RE.fullmatch(x.lstrip('-')) or x.startswith('--'):
                        raise bad(name)
                    sort.append({'field': x.lstrip('-'), 'dir': 'desc' if x.startswith('-') else 'asc'})
            elif name.startswith('p.'):
                key = name[2:]
                if key in ('size', 'number'):
                    if not raw.isdigit() or int(raw) < 1 or key in page:
                        raise bad(name)
                    page[key] = int(raw)
                elif key in ('after', 'before'):
                    if not raw or key in page:
                        raise bad(name)
                    page[key] = dec(raw)
                else:
                    raise bad(name)  # unknown under a reserved prefix (R18)
            elif name in ('q', 's') or name.split('.')[0] in ('f', 'p'):
                raise bad(name)
            # anything else is ignored and never enters the key
        if flt:
            q['filter'] = flt
        if sort:
            q['sort'] = sort
        echo, warnings = self._normalise(q, src, '/address')
        if page:
            echo['page'] = page
        ans = {'answer': 'applied', 'echo': echo, 'address': self._print_address(src, echo, prefix)}
        if warnings:
            ans['problems'] = warnings
        return ans

    def _print_address(self, src, echo, prefix=''):
        """The canonical address of an echo: defaults left out (default sort, tiebreaker, default size)."""
        enc = lambda x: quote(str(x), safe='-._~:')  # noqa: E731
        out = []
        if echo.get('search'):
            out.append(f"{prefix}q={enc(echo['search'])}")
        for c in echo.get('filter') or []:
            v = c['value']
            vals = v if isinstance(v, list) else [v]
            text = ','.join(enc(f"{x['amount']} {x['currency']}" if isinstance(x, dict) else ('true' if x is True else 'false' if x is False else x)) for x in vals)
            out.append(f"{prefix}f.{c['field']}.{c['op']}={text}")
        sort = [{'field': s['field'], 'dir': s['dir']} for s in echo.get('sort') or [] if s['field'] != 'id' and not s.get('default')]
        default = [dict(s) for s in src['default_sort']]
        if sort and sort != default:
            out.append(f"{prefix}s=" + ','.join(('-' if s['dir'] == 'desc' else '') + s['field'] for s in sort))
        page = echo.get('page') or {}
        if page.get('size') and page['size'] != min(20, src['max_page_size']):
            out.append(f"{prefix}p.size={page['size']}")
        for k in ('number', 'after', 'before'):
            if page.get(k) and not (k == 'number' and page[k] == 1):
                out.append(f"{prefix}p.{k}={enc(page[k])}")
        return '&'.join(out)
