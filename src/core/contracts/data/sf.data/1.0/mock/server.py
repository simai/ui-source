#!/usr/bin/env python3
"""HTTP face of the reference mock server (standard library only), SPEC §3.5.

  python3 mock/server.py --port 8765

POST /data          one SIMAI Framework Data Format (sf.data) message in, one answer out (application/json; charset=utf-8)
GET  /data?op=changes&source=…[&since=…]   the change stream as text/event-stream (§9.1);
                    subscribe=… may repeat; Last-Event-ID takes the place of since;
                    the mock sends what it holds and closes
GET  /data?op=address&source=…&address=…   the only other GET: an address read (R11)
PUT  /upload/<tok>  the bytes of an upload begun with op upload-begin
Binds 127.0.0.1 only. Every answer is HTTP 200 (§3.5). A GET never writes.

X-Kit-Actor names the actor for the conformance kit: a test-only stand-in for
the session or token a real server reads; it is never part of the message.
A request carrying a Cookie is cookie-authenticated: it must be same-origin
(Sec-Fetch-Site: same-origin, or an Origin equal to the host); with both
headers absent it is treated as cross-site and refused forbidden (R11). An
explicit cross-site Origin is refused with or without a cookie. Origin is never
reflected; no Access-Control-Allow-* header is sent. A POST whose
Content-Type is not application/json is refused request-invalid.

respond() is the whole HTTP decision as a pure function, so the kit can run
the binding cases in process too.
"""
import argparse
import json
import pathlib
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlsplit

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from engine import Engine  # noqa: E402

FORMAT = 'sf.data/1.0'


def _json(status, body):
    return status, 'application/json; charset=utf-8', json.dumps(body, ensure_ascii=False).encode('utf-8')


def _refused(reason):
    return _json(200, {'format': FORMAT, 'answer': 'refused', 'reason': reason})


def cross_site(headers):
    """SPEC §3.5 (R11): with cookie authentication only same-origin requests pass."""
    h = {k.lower(): v for k, v in headers.items()}
    origin, site, host = h.get('origin'), h.get('sec-fetch-site'), h.get('host')
    if origin and urlsplit(origin).netloc != host:
        return True
    if site and site != 'same-origin' and site != 'none':
        return True
    if 'cookie' in h and not origin and not site:
        return True  # both headers absent with a cookie: treated as cross-site
    return False


def respond(engine, method, target, headers, body=b''):
    """(status, headers, bytes) of one HTTP request; every answer carries nosniff (§3.5)."""
    status, ctype, data = _respond(engine, method, target, headers, body)
    return status, {'Content-Type': ctype, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
                    'Content-Length': str(len(data))}, data


def _respond(engine, method, target, headers, body):
    h = {k.lower(): v for k, v in headers.items()}
    url = urlsplit(target)
    actor = h.get('x-kit-actor')
    if method == 'PUT':
        if not url.path.startswith('/upload/'):
            return _json(404, {'error': 'not found'})
        return _json(200, engine.upload_put(url.path[len('/upload/'):], body))
    if url.path != '/data':
        return _json(404, {'error': 'not found'})
    if cross_site(h):
        return _refused('forbidden')
    if method == 'POST':
        ctype = h.get('content-type', '').split(';')[0].strip().lower()
        if ctype != 'application/json':
            return _refused('request-invalid')  # other content types are refused (R11)
        try:
            msg = json.loads(body.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            return _refused('request-invalid')
        return _json(200, engine.handle(msg, actor))
    if method == 'GET':
        pairs = parse_qsl(url.query)
        params = dict(pairs)
        if params.get('op') == 'address':
            msg = {'format': FORMAT, 'op': 'address'}
            msg.update({k: v for k, v in params.items() if k in ('source', 'address', 'prefix')})
            return _json(200, engine.handle(msg, actor))
        if params.get('op') != 'changes':
            return _json(405, {'error': 'GET carries only op=address and op=changes'})
        prev = engine.actor_name
        if actor in engine.actors:
            engine.actor_name = actor
        try:
            text = engine.sse(pairs, h.get('last-event-id'))
        finally:
            engine.actor_name = prev
        return 200, 'text/event-stream; charset=utf-8', text.encode('utf-8')
    return _json(405, {'error': 'method not allowed'})


ENGINE = None


class Handler(BaseHTTPRequestHandler):
    server_version = 'sf-data-mock/1.0'

    def _answer(self, method):
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0)) if method in ('POST', 'PUT') else b''
        status, headers, data = respond(ENGINE, method, self.path, dict(self.headers.items()), body)
        self.send_response(status)
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):  # noqa: N802
        self._answer('POST')

    def do_GET(self):  # noqa: N802
        self._answer('GET')

    def do_PUT(self):  # noqa: N802
        self._answer('PUT')

    def log_message(self, fmt, *args):
        pass


def main():
    global ENGINE
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8765)
    args = ap.parse_args()
    ENGINE = Engine()
    httpd = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print(f'sf.data mock on http://127.0.0.1:{args.port}/data', flush=True)
    httpd.serve_forever()


if __name__ == '__main__':
    main()
