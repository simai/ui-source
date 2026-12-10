#!/usr/bin/env python3
"""SIMAI Framework Data Format (sf.data) conformance kit runner (standard library only).

  python3 kit/run.py --url http://127.0.0.1:8765/data   # any server, over HTTP
  python3 kit/run.py --inproc                           # the reference mock, in process

The server under test loads kit/fixtures.json and answers op x-kit-reset
(restore the fixtures; options.unavailable lists sources to answer as down).
Core cases must pass. An extension case runs only when describe lists that
extension for the case's source; otherwise it is reported not applicable.

Every answer is checked against schemas/response.schema.json and, for reads,
against the semantic rules of SPEC §4: has_more, page.size and locale present,
sequence echoed, values typed per schema, echo canonical with the id
tiebreaker, records in echo order (code points, nulls last ascending) and
inside echo filter, a rec: tag per record or record_tags false, and the read
key computed as §12.1 for public sources (partition from fixtures.json).

A step may name an actor ("as": "guest"); the runner sends it in the
test-only X-Kit-Actor header (in process: as the engine's context), never in
the message. A step {"sse": "<query>"} reads the change stream by GET. A step
{"http": {"method", "query", "headers", "body" | "raw"}} sends one raw HTTP
request to the endpoint (HTTP binding, §3.5); its answer is the JSON body plus
"_status" and "_headers" (lower-case names). In process, the mock's own
server.respond() stands in for the socket.
"""
import argparse
import copy
import json
import pathlib
import re
import sys
import urllib.error
import urllib.request
from decimal import Decimal

KIT = pathlib.Path(__file__).resolve().parent
ROOT = KIT.parent
sys.path.insert(0, str(ROOT / 'tools'))
from minischema import Validator  # noqa: E402
from readkey import canonical_echo, read_key, request_key  # noqa: E402

VALIDATOR = Validator(ROOT / 'schemas')
URL_RE = re.compile(json.loads((ROOT / 'schemas' / 'defs.schema.json').read_text())['$defs']['url']['pattern'][:-1] + r'\Z')
META = {'id', 'revision', 'rights', 'parent', 'has_children', 'deleted', 'sys'}
FIXTURES = json.loads((KIT / 'fixtures.json').read_text())


# ----- transport ---------------------------------------------------------
class Http:
    def __init__(self, url, extra_headers=None):
        self.url = url
        self.extra = dict(extra_headers or {})  # --header: e.g. a token a server requires (D14)
        self.base = re.match(r'^(https?://[^/]+)', url).group(1)

    def send(self, msg, actor=None):
        headers = dict(self.extra, **{'Content-Type': 'application/json; charset=utf-8'})
        if actor:
            headers['X-Kit-Actor'] = actor
        req = urllib.request.Request(self.url, json.dumps(msg).encode('utf-8'), headers, method='POST')
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:  # SPEC §3.5: read the body whatever the status
            return json.loads(e.read().decode('utf-8'))

    def sse(self, query, actor=None, last_event_id=None):
        headers = dict(self.extra, Accept='text/event-stream')
        if actor:
            headers['X-Kit-Actor'] = actor
        if last_event_id:
            headers['Last-Event-ID'] = last_event_id
        req = urllib.request.Request(self.url + '?' + query, headers=headers, method='GET')
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.headers.get('Content-Type', ''), r.read().decode('utf-8')

    def http(self, method, query, headers, body):
        headers = dict(self.extra, **headers)  # a case's own headers win
        req = urllib.request.Request(self.url + (('?' + query) if query else ''), body, headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()
        except urllib.error.HTTPError as e:
            return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()

    def put(self, url, data):
        full = url if url.startswith('http') else self.base + url
        req = urllib.request.Request(full, data, dict(self.extra, **{'Content-Type': 'application/octet-stream'}), method='PUT')
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode('utf-8'))


class InProc:
    def __init__(self):
        sys.path.insert(0, str(ROOT / 'mock'))
        from engine import Engine
        self.engine = Engine()

    def send(self, msg, actor=None):
        return json.loads(json.dumps(self.engine.handle(json.loads(json.dumps(msg)), actor)))

    def sse(self, query, actor=None, last_event_id=None):
        from urllib.parse import parse_qsl
        prev = self.engine.actor_name
        self.engine.actor_name = actor or prev
        try:
            return 'text/event-stream; charset=utf-8', self.engine.sse(parse_qsl(query), last_event_id)
        finally:
            self.engine.actor_name = prev

    def http(self, method, query, headers, body):
        import server
        h = dict(headers, Host='kit.test')
        status, out, data = server.respond(self.engine, method, '/data' + (('?' + query) if query else ''), h, body or b'')
        return status, {k.lower(): v for k, v in out.items()}, data

    def put(self, url, data):
        return self.engine.upload_put(url.rsplit('/', 1)[1], data)


# ----- helpers -----------------------------------------------------------
def pointer(doc, ptr):
    if ptr in ('', '/'):
        return doc
    node = doc
    for part in ptr.split('/')[1:]:
        part = part.replace('~1', '/').replace('~0', '~')
        if isinstance(node, list):
            node = node[int(part)]
        else:
            node = node[part]
    return node


MISSING = object()


def get(doc, ptr):
    try:
        return pointer(doc, ptr)
    except (KeyError, IndexError, ValueError, TypeError):
        return MISSING


def tamper(text):
    """Change the first character of an opaque token (its bits are all used)."""
    return ('B' if text[0] != 'B' else 'C') + text[1:]


def fill(value, env):
    if isinstance(value, str):
        m = re.fullmatch(r'\{\{(\w+)\|tamper\}\}', value)
        if m:
            return tamper(env[m.group(1)])
        m = re.fullmatch(r'\{\{(\w+)\}\}', value)
        if m:
            return copy.deepcopy(env[m.group(1)])
        return re.sub(r'\{\{(\w+)\}\}', lambda x: str(env[x.group(1)]), value)
    if isinstance(value, list):
        return [fill(v, env) for v in value]
    if isinstance(value, dict):
        return {k: fill(v, env) for k, v in value.items()}
    return value


def typed_ok(ftype, v, f):
    if v is None:
        return bool(f.get('nullable'))
    if ftype in ('string', 'text', 'html'):
        return isinstance(v, str)
    if ftype == 'time':
        return isinstance(v, str) and re.fullmatch(r'\d{2}:\d{2}:\d{2}', v) is not None
    if ftype == 'url':
        return isinstance(v, str) and URL_RE.match(v) is not None
    if ftype == 'integer':
        return isinstance(v, int) and not isinstance(v, bool)
    if ftype == 'number':
        return isinstance(v, (int, float)) and not isinstance(v, bool)
    if ftype == 'decimal':
        return isinstance(v, str) and re.fullmatch(r'-?\d+(\.\d+)?', v) is not None
    if ftype == 'money':
        return isinstance(v, dict) and isinstance(v.get('amount'), str) and re.fullmatch(r'-?\d+(\.\d+)?', v['amount']) is not None and re.fullmatch(r'[A-Z]{3}', str(v.get('currency'))) is not None
    if ftype == 'boolean':
        return isinstance(v, bool)
    if ftype == 'date':
        return isinstance(v, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', v) is not None
    if ftype == 'datetime':
        return isinstance(v, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})', v) is not None
    if ftype == 'enum':
        return v in [e['value'] for e in f.get('enum') or []]
    if ftype == 'ref':
        return isinstance(v, str) or (isinstance(v, dict) and 'id' in v)
    if ftype == 'file':
        return isinstance(v, dict) and 'id' in v and 'name' in v
    if ftype in ('object', 'localized'):
        return isinstance(v, dict)
    if ftype == 'list':
        return isinstance(v, list)
    return True  # unknown types are shown as JSON (SPEC §11)


def comparable(ftype, v):
    try:
        return _comparable(ftype, v)
    except (TypeError, KeyError, ValueError, ArithmeticError):
        return str(v)  # a mistyped value is reported by the type check; order falls back to text


def _comparable(ftype, v):
    if v is None:
        return None
    if ftype == 'money':
        return Decimal(v['amount'])
    if ftype == 'decimal':
        return Decimal(v)
    if ftype == 'datetime':
        import datetime
        return datetime.datetime.fromisoformat(v.replace('Z', '+00:00'))
    if ftype == 'ref' and isinstance(v, dict):
        return v.get('id')
    return v


def holds(cond, rec, fields):
    if cond['field'] not in rec:
        return True  # not selected: cannot be checked here
    t = fields.get(cond['field'], {}).get('type')
    v, want, op = comparable(t, rec[cond['field']]), cond.get('value'), cond['op']
    c = lambda x: comparable(t, x)  # noqa: E731
    if op == 'null':
        return (v is None) == want
    if op == 'preset':
        return True  # bounds depend on the server's clock and time zone; query.filter-preset compares with explicit bounds (V3)
    if v is None:
        return op in ('ne', 'nin')
    return {
        'eq': lambda: v == c(want), 'ne': lambda: v != c(want), 'in': lambda: v in [c(x) for x in want],
        'nin': lambda: v not in [c(x) for x in want], 'between': lambda: c(want[0]) <= v <= c(want[1]),
        'lt': lambda: v < c(want), 'lte': lambda: v <= c(want), 'gt': lambda: v > c(want), 'gte': lambda: v >= c(want),
        'starts': lambda: str(v).lower().startswith(str(c(want)).lower()), 'contains': lambda: str(c(want)).lower() in str(v).lower(),
    }[op]()


# ----- the run -----------------------------------------------------------
class Run:
    def __init__(self, transport):
        self.t = transport
        self.describe = transport.send({'format': 'sf.data/1.0', 'op': 'describe'})
        self.full = {}
        for sid in self.describe.get('sources') or {}:  # the list carries revisions only (E4)
            d = transport.send({'format': 'sf.data/1.0', 'op': 'describe', 'source': sid})
            self.full[sid] = (d.get('sources') or {}).get(sid) or {}
        self.schemas = {sid: s.get('schema') for sid, s in self.full.items()}

    def applicable(self, case):
        need = case.get('needs')
        if not need:
            return True
        if 'source' not in need:
            return need.get('extension') in (self.describe.get('extensions') or [])
        src = (self.describe.get('sources') or {}).get(need['source'])
        return bool(src) and need.get('extension') in (src.get('extensions') or []) if need.get('extension') else bool(src)

    def semantic(self, req, ans, fails, actor=None):
        if 'sequence' in req and isinstance(req['sequence'], int) and req['sequence'] >= 1 and ans.get('sequence') != req['sequence']:
            fails.append(f"sequence not echoed: sent {req['sequence']}, got {ans.get('sequence')}")
        if ans.get('answer') in ('conflict', 'refused', 'unavailable') and not ans.get('reason'):
            fails.append('no reason on a non-applied answer')
        if req.get('op') == 'batch':
            for i, (r, a) in enumerate(zip(req.get('requests') or [], ans.get('answers') or [])):
                sub = []
                self.semantic(r, a, sub, actor)
                fails += [f'answers/{i}: {x}' for x in sub]
            return
        src = req.get('source')
        if ans.get('schema') and req.get('op') == 'read' and not actor:
            self.schemas[src] = ans['schema']
        own = req.get('op') in ('aggregate', 'history', 'history-read') or actor or req.get('locale') == '*'
        fields = ((ans.get('schema') if own else self.schemas.get(src)) or self.schemas.get(src) or {}).get('fields', {})
        for i, rec in enumerate(ans.get('records') or []):
            if rec.get('deleted') or req.get('op') in ('changes', 'move-targets'):
                continue
            for k, v in rec.items():
                if k in META:
                    continue
                f = fields.get(k)
                if f is None:
                    fails.append(f'records/{i}/{k}: field not in schema')
                elif not typed_ok(f['type'], v, f):
                    fails.append(f"records/{i}/{k}: {json.dumps(v, ensure_ascii=False)} is not a valid {f['type']}{'' if f.get('nullable') else ' (not nullable)'}")
        if req.get('op') != 'read' or ans.get('answer') != 'applied':
            return
        page, echo = ans.get('page') or {}, ans.get('echo')
        if 'has_more' not in page:
            fails.append('read answer without page.has_more')
        if 'size' not in page:
            fails.append('read answer without page.size')
        if not ans.get('locale'):
            fails.append('read answer without the applied locale')
        if 'schema' not in ans and req.get('known_schema') is None:
            fails.append('read answer without schema although the request had no known_schema')
        if 'total' in page and not page.get('has_more') and page.get('number') and len(ans.get('records') or []) > page['total']:
            fails.append('more records than total')
        if not isinstance(echo, dict):
            fails.append('read answer without echo')
            return
        types = {k: f.get('type') for k, f in fields.items()}
        if canonical_echo(echo, types) != echo:
            fails.append(f'echo is not canonical (§12.1): {json.dumps(echo, ensure_ascii=False)[:160]}')
        cache = ans.get('cache') or {}
        if cache.get('record_tags') is not False:
            from readkey import tag
            for r in ans.get('records') or []:
                if tag('rec', src, r['id']) not in (cache.get('tags') or []):
                    fails.append(f"no {tag('rec', src, r['id'])} tag and no record_tags: false")
                    break
        sort = echo.get('sort') or []
        if not sort or sort[-1].get('field') != 'id' and not any(s.get('field') == 'id' for s in sort):
            fails.append('echo.sort has no id tiebreaker')
        recs = ans.get('records') or []
        for c in echo.get('filter') or []:
            for i, rec in enumerate(recs):
                if not holds(c, rec, fields):
                    fails.append(f"records/{i} breaks echo filter {c['field']} {c['op']}")
        if all(all(s['field'] in r or s['field'] == 'id' for s in sort) for r in recs) and not req.get('locale'):
            def key(r):
                out = []
                for s in sort:
                    t = fields.get(s['field'], {}).get('type')
                    v = r['id'] if s['field'] == 'id' else comparable(t, r.get(s['field']))
                    out.append((v is None, v if v is not None else 0))
                return out
            for a, b in zip(recs, recs[1:]):
                for s, ka, kb in zip(sort, key(a), key(b)):
                    if ka == kb:
                        continue
                    try:
                        wrong = (ka > kb) if s['dir'] == 'asc' else (ka < kb)
                    except TypeError:
                        wrong = False
                    if wrong:
                        fails.append(f"records out of echo order at {a['id']} / {b['id']} by {s['field']}")
                    break
        if cache.get('scope') == 'public' and cache.get('key'):
            schema_rev = (ans.get('schema') or self.schemas.get(src) or {}).get('revision')
            want = read_key(src, 'public', FIXTURES['partition'], ans.get('locale'), schema_rev, echo, req.get('select'))
            if ans['cache']['key'] != want:
                fails.append(f"cache.key {ans['cache']['key']} differs from the §12.1 key {want}")

    def check(self, a, ans, env, answers, fails):
        op, arg = next(iter(a.items()))
        if op == 'eq':
            got = get(ans, arg[0])
            if got != fill(arg[1], env):
                fails.append(f"{arg[0]} = {json.dumps(None if got is MISSING else got, ensure_ascii=False)[:120]}, want {json.dumps(fill(arg[1], env), ensure_ascii=False)[:120]}")
        elif op == 'ne':
            if get(ans, arg[0]) == fill(arg[1], env):
                fails.append(f'{arg[0]} must not be {arg[1]}')
        elif op == 'present':
            if get(ans, arg) is MISSING:
                fails.append(f'{arg} missing')
        elif op == 'absent':
            if get(ans, arg) is not MISSING:
                fails.append(f'{arg} must be absent')
        elif op in ('len', 'len_gte', 'len_lte'):
            got = get(ans, arg[0])
            n = len(got) if isinstance(got, (list, dict)) else -1
            ok = {'len': n == arg[1], 'len_gte': n >= arg[1], 'len_lte': 0 <= n <= arg[1]}[op]
            if not ok:
                fails.append(f'{arg[0]} has {n} items, {op} {arg[1]}')
        elif op == 'contains':
            got = get(ans, arg[0])
            want = fill(arg[1], env)
            if got is MISSING or want not in got:
                fails.append(f"{arg[0]} does not contain {json.dumps(want, ensure_ascii=False)}")
        elif op == 'not_contains':
            got = get(ans, arg[0])
            want = fill(arg[1], env)
            if got is not MISSING and want in got:
                fails.append(f"{arg[0]} must not contain {json.dumps(want, ensure_ascii=False)}")
        elif op == 'problem':
            want = fill(arg, env)
            if not any(all(p.get(k) == v for k, v in want.items()) for p in ans.get('problems') or []):
                fails.append(f"no problem {json.dumps(want)} in {json.dumps(ans.get('problems'))[:200]}")
        elif op == 'each':
            lst = get(ans, arg[0])
            for i, item in enumerate(lst if isinstance(lst, list) else []):
                if get(item, arg[1]) != fill(arg[2], env):
                    fails.append(f'{arg[0]}/{i}{arg[1]} = {get(item, arg[1])}, want {arg[2]}')
        elif op == 'key_eq_step':
            if (ans.get('cache') or {}).get('key') != (answers[arg].get('cache') or {}).get('key'):
                fails.append(f'cache.key differs from step {arg}')
        elif op == 'key_ne_step':
            if (ans.get('cache') or {}).get('key') == (answers[arg].get('cache') or {}).get('key'):
                fails.append(f'cache.key equals step {arg}')
        elif op == 'disjoint_ids_with_step':
            a_ids = {r['id'] for r in ans.get('records') or []}
            b_ids = {r['id'] for r in answers[arg].get('records') or []}
            if a_ids & b_ids:
                fails.append(f'records repeat ids of step {arg}: {sorted(a_ids & b_ids)}')
        elif op == 'keys_subset':
            lst = get(ans, arg[0])
            for i, item in enumerate(lst if isinstance(lst, list) else []):
                extra = set(item) - set(arg[1])
                if extra:
                    fails.append(f'{arg[0]}/{i} carries {sorted(extra)}, only {arg[1]} allowed')
        elif op == 'island':
            self.check_island(ans, fill(arg, env), fails)
        elif op == 'canonical_echo':
            e = get(ans, '/echo')
            if e is MISSING or canonical_echo(e) != e:
                fails.append('echo is not canonical')
        elif op == 'one_of':
            branches = []
            for branch in arg:
                sub = []
                for b in branch:
                    self.check(b, ans, env, answers, sub)
                if not sub:
                    return
                branches.append('; '.join(sub))
            fails.append('none of the allowed answers: ' + ' | '.join(branches))
        else:
            fails.append(f'unknown assertion {op}')

    def check_island(self, ans, want, fails):
        html = ans.get('island') or ''
        m = re.fullmatch(r'<script type="application/json" data-sf-data>(.*)</script>', html, re.S)
        if not m:
            fails.append('island is not one <script type="application/json" data-sf-data> element')
            return
        text = m.group(1)
        for ch in ('<', '>', '&', '\u2028', '\u2029'):
            if ch in text:
                fails.append(f'island text holds a raw {ch!r} (§14: written as a \\u escape)')
        try:
            island = json.loads(text)
        except ValueError as e:
            fails.append(f'island text is not JSON: {e}')
            return
        if island.get('request_key') != request_key(island.get('request') or {}):
            fails.append('island request_key is not the request key of its request')
        if island.get('request_key') != request_key(want['request']):
            fails.append(f"island request_key {island.get('request_key')} differs from the kit's own request key {request_key(want['request'])}")
        for alt in want.get('same_key_as') or []:
            if request_key(alt) != island.get('request_key'):
                fails.append(f'request key of an equivalent request differs (R17): {json.dumps(alt)[:120]}')
        if (island.get('response') or {}).get('answer') != 'applied':
            fails.append('island response is not applied')
        if want.get('describe'):
            d = island.get('describe') or {}
            for m in ('schema', 'filter', 'sort', 'paging'):
                if m not in d:
                    fails.append(f'island describe without {m} (A8)')
        if want.get('text') and want['text'] not in json.dumps(island, ensure_ascii=False):
            fails.append(f"island does not carry {want['text']!r} after decoding")

    def case(self, case):
        reset = {'format': 'sf.data/1.0', 'op': 'x-kit-reset', 'options': case.get('reset') or {}}
        self.t.send(reset)
        self.schemas = {sid: s.get('schema') for sid, s in self.full.items()}
        env, answers, fails = {}, [], []
        for n, step in enumerate(case['steps']):
            sf = []
            actor = step.get('as')
            if 'upload' in step:
                ans = self.t.put(fill(step['upload']['url'], env), step['upload']['text'].encode('utf-8'))
                req = {}
            elif 'http' in step:
                hs = fill(step['http'], env)
                headers = dict(hs.get('headers') or {})
                if actor:
                    headers['X-Kit-Actor'] = actor
                body = hs['raw'].encode('utf-8') if 'raw' in hs else (json.dumps(hs['body']).encode('utf-8') if 'body' in hs else None)
                status, rh, data = self.t.http(hs.get('method', 'POST'), hs.get('query', ''), headers, body)
                try:
                    ans = json.loads(data.decode('utf-8'))
                except ValueError:
                    ans = {}
                if not isinstance(ans, dict):
                    ans = {}
                if 'answer' in ans:
                    for err in VALIDATOR.validate(ans, 'response.schema.json'):
                        sf.append(f'schema: {err}')
                ans = dict(ans, _status=status, _headers=rh)
                req = {}
            elif 'sse' in step:
                ctype, text = self.t.sse(fill(step['sse'], env), actor, fill(step.get('last_event_id'), env))
                ans = self.parse_sse(ctype, text, sf)
            else:
                req = fill(step['send'], env)
                ans = self.t.send(req, actor)
                for err in VALIDATOR.validate(ans, 'response.schema.json'):
                    sf.append(f'schema: {err}')
                self.semantic(req, ans, sf, actor)
            for a in step.get('expect', []):
                self.check(a, ans, env, answers, sf)
            for name, ptr in (step.get('save') or {}).items():
                val = get(ans, ptr)
                if val is MISSING:
                    sf.append(f'cannot save {name} from {ptr}')
                else:
                    env[name] = val
            answers.append(ans)
            fails += [f'step {n}: {x}' for x in sf]
            if sf and step.get('stop_on_fail', True):
                break
        return fails


def _parse_sse(ctype, text, fails):
    """{events: [{id, data}], comments: n} of a text/event-stream body (SPEC §9.1)."""
    if not ctype.startswith('text/event-stream'):
        fails.append(f'stream Content-Type is {ctype!r}')
    out = {'events': [], 'comments': 0}
    for block in [b for b in text.split('\n\n') if b.strip()]:
        ev = {}
        for line in block.split('\n'):
            if line.startswith(':'):
                out['comments'] += 1
            elif line.startswith('id: '):
                ev['id'] = line[4:]
            elif line.startswith('data: '):
                ev['data'] = json.loads(line[6:])
        if 'data' in ev:
            for err in VALIDATOR.validate(ev['data'], 'response.schema.json'):
                fails.append(f'event schema: {err}')
            if ev.get('id') != ev['data'].get('since'):
                fails.append(f"event id {ev.get('id')} is not the since of its data")
            out['events'].append(ev)
    return out


Run.parse_sse = staticmethod(_parse_sse)


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--url')
    g.add_argument('--inproc', action='store_true')
    ap.add_argument('--case', help='run only cases whose id contains this text')
    ap.add_argument('--json', help='write the result as JSON to this file')
    ap.add_argument('--header', action='append', default=[], metavar="'Name: value'",
                    help='add a header to every HTTP request (repeatable), e.g. a token the server requires (SPEC 3.5, D14)')
    args = ap.parse_args()
    extra = {}
    for h in args.header:
        name, sep, value = h.partition(':')
        if not sep or not name.strip():
            ap.error(f'--header needs "Name: value", got {h!r}')
        extra[name.strip()] = value.strip()
    if extra and not args.url:
        ap.error('--header applies to --url only')
    run = Run(Http(args.url, extra) if args.url else InProc())
    kit = json.loads((KIT / 'cases.json').read_text())
    cases = kit['cases']
    print(f"kit {kit.get('version', '?')} ({kit.get('format', '?')}), {len(cases)} cases")
    results = []
    for case in cases:
        if args.case and args.case not in case['id']:
            continue
        if not run.applicable(case):
            results.append({'id': case['id'], 'status': 'n/a'})
            print(f"  n/a   {case['id']}")
            continue
        fails = run.case(case)
        results.append({'id': case['id'], 'status': 'fail' if fails else 'pass', 'fails': fails, 'covers': case.get('covers', [])})
        print(f"  {'FAIL' if fails else 'pass'}  {case['id']}")
        for f in fails:
            print(f'          {f}')
    counts = {s: sum(r['status'] == s for r in results) for s in ('pass', 'fail', 'n/a')}
    core_fail = [r['id'] for r in results if r['status'] == 'fail']
    print(f"pass {counts['pass']}, fail {counts['fail']}, not applicable {counts['n/a']}")
    if args.json:
        pathlib.Path(args.json).write_text(json.dumps({'kit_version': kit.get('version'), 'format': kit.get('format'), 'counts': counts, 'results': results}, ensure_ascii=False, indent=2) + '\n')
    sys.exit(1 if core_fail else 0)


if __name__ == '__main__':
    main()
