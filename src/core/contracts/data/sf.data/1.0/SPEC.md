# SIMAI Framework Data Format (sf.data) 1.0.2

Status: **1.0.0, frozen** (2026-12-10, owner decision D13). Frozen from 1.0.0-draft.5: revised in stage 4 after two rounds of independent critics and the realtime study (§19, §20) and in stage 5 after the coverage comparison with other data standards (§21). Changes from here follow the change rules (§11.1) and are recorded in `CHANGELOG.md`. Public API from 1.0.0; the previous major is supported for 24 months after a new one is released (§11).

Name: **SIMAI Framework Data Format**, short `sf.data`; messages carry `format: "sf.data/<major>.<minor>"` (owner decision, DECISIONS D13). Alias note: until the naming pass of 2026-12-10 the working identifier was `simai.data`; dated text (DECISIONS entries before D13, `review/critics-round-*.md`, `evidence/` and the coordination log) keeps it as written, and it means this format.

Inputs: the stage 1 catalogue (`catalogue/`), the six released ports (`ui` 7ad90d6e0), the Expert study (d1ad977d4), the Larena speed study (larena-specs 06e28ebcb), critics rounds 1 and 2 (`review/critics-round-1.md`, `review/critics-round-2.md`), the realtime study (`review/realtime.md`), the sf-view component probe (`probe/`) and the coverage matrix against OData, JSON:API, GraphQL, Google AIP, the Microsoft guidelines, Siren, FHIR and three sync protocols (`review/coverage-matrix.md`).

The key words MUST, MUST NOT, SHOULD, MAY are used as in RFC 2119.

## 1. What this format is

One JSON format in which any server answers any SIMAI Framework consumer: Smart components, View, charts, editor data blocks, ui-pro screens and Larena's own pages. A component that speaks it works with any conforming server without a per-project adapter (owner decision, path 1).

It is a **message format**, not a database API. A message is the same whether it is:

- printed into the page by the server (first portion, server print — Larena option B);
- embedded as a JSON island next to the component;
- returned by an AJAX call (HTTP binding, §3.5);
- held by an in-page provider function.

It lifts the core the six ports already share (catalogue finding 1) and gives one name to each meaning that today has several (finding 2).

## 2. Principles

1. **One meaning, one name.** Every member of the format has exactly one spelling. Machine codes and operation names are kebab-case; member names are snake_case (the ports' existing style).
2. **Separate streams.** A response is made of streams, each with its own owner and replacement rule (§5). They may travel together; a consumer never infers one from another.
3. **Small mandatory core, optional extensions.** The core is what every server and every consumer must implement (§4). Extensions are declared by the server (§3.3) and used only when declared.
4. **Typed values, never formatted.** Numbers, dates, money and nulls travel typed; formatting is the consumer's (§7).
5. **The server is the authority.** It decides access, applied query, totals, revisions and what actions exist. The client asks and shows what was answered.
6. **Reuse proven standards.** JSON:API (resource identity, links), OData (query operators), Relay (opaque cursors), RFC 9457 (problem details), RFC 6902 (JSON Patch), RFC 8785 (canonical JSON), RFC 3339 (dates), ISO 4217 (currency), BCP 47 (languages), Server-Sent Events. Deviations are written in §13.
7. **Additive evolution, nothing silent.** Readers ignore unknown response members; servers refuse request members they do not know, so an older server never answers a narrower question than was asked (§4, §11).

## 3. Messages

### 3.1 Request

```json
{
  "format": "sf.data/1.0",
  "op": "read",
  "source": "orders",
  "sequence": 3,
  "locale": "ru",
  "select": ["id", "number", "total", "created_at"],
  "query": {
    "search": "",
    "filter": [{"field": "status", "op": "in", "value": ["new", "paid"]}],
    "sort": [{"field": "created_at", "dir": "desc"}],
    "page": {"size": 20}
  }
}
```

| Member | Core | Meaning |
|---|---|---|
| `format` | MUST | `sf.data/<major>.<minor>` the client speaks. |
| `op` | MUST | The operation, kebab-case: core `describe`, `read`, `write`; extension operations in §9. |
| `source` | MUST except `describe`, `batch` and a multi-source `changes` (`subscribe`) | Server-defined collection id. Opaque to the client. |
| `sequence` | hint, SHOULD on reads | Positive integer, per binding and request kind, increasing. Echoed in the answer (§5.9). |
| `locale` | hint | BCP 47 language the values are wanted in, or `*` for every language (§7 `localized`). Absent, or not offered by the source: the server's default; the answer's `locale` says which was used. |
| `known_schema` | hint | The schema revision the client already holds for this source; the server then omits `schema` when it is the same. |
| `select` | MAY | Fields wanted (projection). Absent: the server's default projection. An unknown field is refused `request-invalid`, problem `field-unknown`. |
| `query` | MAY on reads | §6. |
| `target`, `changes`, `key`, `confirm_digest`, `reason_text`, `values` | on writes | §8. |

Each operation lists its members (`schemas/request.schema.json`, one schema per operation). A member an operation does not list — at the top level, inside `query`, a condition, a sort key, `page`, `target`, a change or a patch operation — is refused `request-invalid` with a problem pointing at it (C1). The three hints `sequence`, `locale`, `known_schema` are the only members a server may leave unused; it still validates them.

The access scope (who asks, which site) is **never** in the message: the server takes it from its own context (session, token, host). A message cannot widen access.

### 3.2 Response

```json
{
  "format": "sf.data/1.0",
  "answer": "applied",
  "sequence": 3,
  "locale": "ru",
  "records": [{"id": "1042", "revision": "r7", "number": "A-1042", "total": {"amount": "1250.00", "currency": "RUB"}, "created_at": "2026-12-01T10:15:00+03:00"}],
  "schema": {"revision": "s3", "fields": {"number": {"type": "string"}, "total": {"type": "money"}, "created_at": {"type": "datetime"}}},
  "page": {"size": 20, "has_more": true, "next": "eyJjIjoiMjAyNi0xMi0wMVQxMDoxNSJ9.Hk2…"},
  "echo": {"filter": [{"field": "status", "op": "in", "value": ["new", "paid"]}], "sort": [{"field": "created_at", "dir": "desc"}, {"field": "id", "dir": "desc"}], "page": {"size": 20}},
  "cache": {"key": "sd1:7d0c…", "tags": ["src:orders", "list:orders", "rec:orders/1042"], "scope": "private"}
}
```

| Member | Core | Meaning |
|---|---|---|
| `format` | MUST | Version the server answered in (§11). |
| `answer` | MUST | `applied`, `conflict`, `refused` or `unavailable` (§3.4). |
| `reason` | MUST unless `applied` | Stable machine code (§10). |
| `sequence` | MUST if the request had one | The request this answers. |
| `locale` | MUST on reads | The locale applied (it enters the read key). |
| `records` | stream | §5.1. |
| `schema` | stream | §5.2. |
| `page` | stream | §5.3. |
| `echo` | stream | Applied query in canonical form, §5.4. |
| `view` | extension stream | §5.5. |
| `settings` | extension stream | §5.6. |
| `actions` | extension stream | §5.7. |
| `problems` | stream | §5.8. |
| `cache` | MUST on reads | §12. |
| `current_revision`, `own_key`, `changes_since` | on conflict | §8.2. |
| `confirmation` | on `confirm-required` | §8.2. |
| `retry_after` | on `rate-limited`, `temporarily-unavailable` | Seconds to wait before asking again (§3.5). |
| `job` | on a long action | `{source, id}`: the job record that carries the work (§8.4, V7). |
| `message` | MAY | Words the consumer may show, in `locale`. Never server diagnostics, never HTML. |
| `trace` | MAY | An opaque id (`[A-Za-z0-9._:-]`, at most 128 characters) a person can quote to support, so that no diagnostics ever need to travel in `message` or problems. It carries no personal data and is never part of a key. Over HTTP a server MAY derive it from W3C `traceparent` (V13). |

A member that does not apply is **absent**, not `null`, except where this document gives `null` a meaning (values §7, `query.parent`).

### 3.3 Describe

`{"format": "sf.data/1.0", "op": "describe"}` lists what the server offers; each source carries its label, `schema.revision` and extensions only (E4). `describe` with `source` answers that source in full:

```json
{
  "format": "sf.data/1.0",
  "answer": "applied",
  "formats": ["1.0"],
  "extensions": ["count", "aggregate", "actions", "changes", "batch"],
  "deprecated": {},
  "batch": {"max_items": 20},
  "cache": {"scope": "private"},
  "sources": {
    "orders": {
      "label": "Orders",
      "schema": {"revision": "s3", "fields": {"...": {}}},
      "filter": {"status": ["eq", "in"], "created_at": ["gte", "lte", "between"], "number": ["eq", "starts"]},
      "sort": ["created_at", "number", "total"],
      "search": true,
      "paging": ["cursor", "offset"],
      "max_page_size": 100,
      "max_page_number": 100,
      "extensions": ["count", "actions", "changes"],
      "changes": {"values": false, "min_interval": 0.25, "max_wait": 25, "max_notice_records": 50, "max_streams": 4}
    }
  }
}
```

Per-source members beside the lists: `max_page_number` (offset paging stops there, §6.4), `unconditional_writes: true` (the source accepts `revision: "*"`, §8.1), `patch: true` (the source accepts `patch` changes, §8.1; without it a consumer sends `set` only), `locales`, `timezone` (IANA, default `UTC`: the zone date presets and day boundaries are taken in, §6.2), `presets` (per field, the named ranges it offers as `[{"id", "label"}]`, §6.2), `job: true` (the source holds job records, §8.4), and one object per extension that has settings — `changes` (§9.1; `filter` lists the fields and operators a subscription may filter on), `history` (`coalesce`, `retention`), `files` (`max_size`, `types`, `upload_host`), `trash` (`retention`, §9). At the top level, `batch.max_items` caps a batch (§9). Every duration is a number of seconds and its name carries no unit (`min_interval`, `max_wait`, `coalesce`, `retention`, `max_age`, `retry_after`, `wait`) (R19). `deprecated` maps a member, operation, code or extension to `{"since": "1.x", "use": "<replacement>"}`; deprecated items keep working for the whole major.

A consumer MUST NOT offer a filter, sort, paging mode or extension that `describe` does not list (dataview kit `capability-absent-is-explained`, `count-without-the-capability-is-not-offered`). `describe` replaces the per-port `capabilities` lists. Fields the person cannot read are absent from `describe` too (§6.5), and sources the person cannot read are absent from the list. Because it depends on the actor, `describe` carries `cache.scope` like a read (`private` when anything in it depends on the actor); it carries no read key and is stored, if at all, under that scope only (R7).

### 3.4 The four answers

| `answer` | Meaning | Consumer behaviour |
|---|---|---|
| `applied` | Done; the streams describe the result. An empty `records` list is a valid zero (h.empty). | Replace or append per §5. |
| `conflict` | A write met a newer revision. Carries `current_revision` and, when the person may see it, each current record in `records` (§8.2). | Keep the person's edits; show what changed; never retry by itself (h.conflict). |
| `refused` | The server will not do it: rights, validation, unknown member, confirmation needed. `reason` and `problems` say why. | Show the reason at the place it concerns (field, action, whole view). |
| `unavailable` | Cannot answer now or does not offer it: extension absent, source down, rate limit. | Keep the last confirmed data labelled as stale, offer retry (h.stale-on-error). |

A transport failure (no response, non-JSON, a body without `answer`) is not an answer; consumers treat it like `unavailable` with reason `transport-failed` and never as success. HTTP status alone never establishes success (Larena finding, §3.5).

### 3.5 HTTP binding

When messages travel over HTTP (G3):

- A message is sent as `POST <endpoint>` with `Content-Type: application/json; charset=utf-8`; the body is one request, the answer is one response in the same media type. A POST with any other content type (a form, `text/plain`) is refused `request-invalid` (R11). Writes travel **only** by POST.
- Every answer that carries `answer` is sent with status **200**. A server MAY send 429 with `reason: "rate-limited"` and 503 with `reason: "temporarily-unavailable"` (with `Retry-After` equal to `retry_after`); no other status carries an answer. Clients read the body whatever the status; a body without `answer` is a transport failure.
- With cookie authentication the server MUST accept only **same-origin** requests (R11): `Sec-Fetch-Site: same-origin`, or an `Origin` equal to the server's own origin. A foreign `Origin`, `Sec-Fetch-Site: same-site` or `cross-site`, and a cookie-carrying request with **both** headers absent are refused `forbidden`. A server never sends `Access-Control-Allow-Origin` reflecting the request's `Origin` together with `Access-Control-Allow-Credentials`; cross-origin consumers use bearer tokens. A bearer-token server needs none of this. Behind a reverse proxy, the server's own origin is its configured public site address, never the `Host` or scheme the application sees from the proxy. A server MAY additionally require a token header (for example `X-CSRF-TOKEN`); the token is a second check and never admits a request the same-origin rule refuses. A consumer sends such a token when the page provides one (SF.Data reads it from the page) and otherwise relies on the same-origin rule.
- Every answer carries `X-Content-Type-Options: nosniff`. A server MAY mirror `cache` in `Cache-Control`, `ETag` and `Surrogate-Key`.
- GET carries exactly two things: an address read, `GET <endpoint>?op=address&source=…&address=…[&prefix=…]` (§14.1), answered like the POST of `op: address`, and the change stream, `GET <endpoint>?op=changes&…` answered `text/event-stream` (§9.1). Any other GET is answered 405 and never reads or writes data.

## 4. The mandatory core

A **conforming server** MUST:

1. answer `describe` and `read` for each source it lists, and `write` where it lists writable fields; support at least one paging mode per source;
2. put `format`, `answer`, `reason` (when not applied) and `sequence` (when asked) in every answer;
3. give every record a stable `id` (string; integers are sent as strings), and a `revision` when the record is writable;
4. send values typed per §7, with `schema` in every read answer unless the request's `known_schema` equals its revision, and the applied `locale`;
5. paginate per §6.4 and fill `page.size` and `page.has_more` on every read; never send a `total` it does not know exactly unless marked `total_exact: false`;
6. echo the applied query in `echo` in canonical form (§12.1), including the defaults it filled and the id tiebreaker it added to `sort`;
7. refuse or report, never silently drop, a filter, sort or search it cannot apply (§6.5), and refuse request members an operation does not list (§3.1);
8. compare every write against the revision it names and answer `conflict` when it is stale;
9. answer field errors in `problems` with a JSON Pointer (§5.8);
10. use only the reason codes of §10 for core situations;
11. never ignore `format`'s major version;
12. send `cache` with `key`, `tags` and `scope` on every stored read — the operations `registry.json` marks `stored`: `read`, `aggregate`, `count` (R16) — with a `rec:` tag per record or `record_tags: false`; never a read key on the others (`history`, `history-read`, `move-targets`, `address`, `settings-read`, `changes`), which are never stored.

A **conforming consumer** MUST:

1. send `format`, and `sequence` on reads it may repeat;
2. apply the late-answer rules of §5.9;
3. treat a missing `total` as unknown, never as zero;
4. ignore response members it does not know, and show an unknown value of an open list by its fallback (§11);
5. keep the last confirmed data on `unavailable` or transport failure, labelled;
6. offer only what `describe` lists, and compare `echo` with what it asked (§5.4);
7. never retry a non-idempotent write without its `key` (§8.3).

The smallest conforming server (C9):

| Operation | Member | Server |
|---|---|---|
| `describe` | `formats`, `sources.<id>.{label, schema, filter, sort, search, paging, max_page_size, extensions}` | MUST |
| `read` | `records`, `schema`, `page.{size, has_more}`, `echo`, `locale`, `cache.{key, tags, scope}` | MUST |
| `read` | one paging mode (`cursor` or `offset`); `page.total` in offset mode | MUST |
| `read` | the second paging mode, `search`, `select` | MAY |
| `write` | `set`, `delete`, create without `id`, `conflict`, `validation-failed`, `key` | MUST where a field is writable |
| `write` | `patch` | SHOULD for `object` and `list` fields, declared by `patch: true`; MUST for a source that declares `history` (§8.5) |
| any | `problems` with pointers, `message` | MUST / MAY |
| extensions (§9), `actions` included | | MAY, each only when declared |

Consumers handle both paging modes.

## 5. Streams

Each stream has one owner and one replacement rule. The owner is who may change it; the rule is what a consumer does when a new answer arrives.

| Stream | Owner | Replacement rule |
|---|---|---|
| `records` | source (server) | Replace for a new query. Append only when the request continued the same query (§5.9), deduplicating by `id`. A write's answer **merges** into the records it names by `id`: listed fields replace, absent fields are kept (D1). |
| `schema` | source | Keep until `schema.revision` changes. |
| `page` | source | Replace on every read. |
| `echo` | caller asks, source decides | Replace on every read. What the consumer shows as the active query is `echo`, not what it asked. |
| `view` | view author | Changes locally; never changes the `records` key. |
| `settings` | person and site | Written separately against its own revision; a page refresh preserves them. |
| `actions` | source | Replace on every read. Never inferred from rights on one record. |
| `problems` | source | Belong to the answer they came with. |
| `cache` | source | Belongs to the answer. |

### 5.1 records

An array of objects. Members are field keys (`[a-z][a-z0-9_]*`) with typed values (§7). Reserved members, frozen for major 1 (F2, R21): `id`, `revision`, `deleted`, `gone`, `rights`, `parent`, `has_children`, `position`, `group`, `sys`. Any future system member goes under `sys` only. A source field whose name is reserved is exposed under another key (for example `group_name`).

| Member | Meaning |
|---|---|
| `id` | MUST. Stable string. |
| `revision` | Opaque string the next write is compared against. MUST on writable records. |
| `deleted` | `true` in a write answer or a notice for a deleted record. |
| `gone` | `true` in a notice for a record that left the subscriber's view (§9.1, R5). |
| `rights` | Optional `{"edit": bool, "delete": bool, "<action>": bool}` per record (h.denied). Absent: as the source's `actions`. |
| `parent`, `has_children` | Tree extension. |
| `position` | Manual order (`reorder`, tree moves); a source that has such a field uses this name with this meaning. |
| `group` | Grouped views. |
| `sys` | Reserved object for future system members. |

### 5.2 schema

`{"revision": "<opaque>", "fields": {"<key>": FieldDescriptor}}`. A FieldDescriptor:

```json
{"type": "money", "label": "Total", "nullable": true, "writable": false, "required": false, "scale": 2}
```

`type` is one of §7. `label` is in the answer's `locale`. `ref` names the source a `ref` value points into (lookup options come from there). `enum` is `[{"value": …, "label": …, "tone": …}]` for closed choices; `tone` is optional, from the open list `neutral`, `info`, `success`, `warning`, `danger` shared with Framework badges, and an unknown or absent tone is shown as `neutral` (V2). `deprecated: {"use": "<field key>"}` marks a field the source still sends but will drop in a later schema revision, naming its replacement when there is one (V11); a consumer stops offering it for new views, and a setting, saved view or view binding that names a field the schema no longer has ignores that entry instead of failing. `max_length`, `scale`, `items` (list), `fields` (object), `personal: true` (§7), `profile` (html), `collation` (a BCP 47 tag, §6.3). A member that does not apply is absent, never `null`. Presentation (order, width, title role) is not schema: it is `view`. The schema answers what the person may read: a hidden field is absent (§6.5).

### 5.3 page

| Member | Meaning |
|---|---|
| `size` | MUST on reads. Page size the server applied (it may cap it at `max_page_size`). |
| `has_more` | MUST on every `read` answer. There are records after this page — or, for a `before` request, before it. A `count` answer carries only `total` and `total_exact`. |
| `next` | Opaque cursor for the next page (cursor mode). **Absent** when there is none; never `null` (C4). |
| `prev` | Opaque cursor backwards (feeds: h.cursor `c.list`). Absent on the first page. |
| `number` | Page number (offset mode), from 1. |
| `total` | Number of matching records. Absent means unknown. |
| `total_exact` | `false` when `total` is an estimate. Default `true` when `total` is present. |

### 5.4 echo

The applied query in the shape of §6, in the canonical form of §12.1: defaults filled, the id tiebreaker added to `sort`, dropped parts removed, empty members absent. Every sort key the server added — the source's default sort and the id tiebreaker — carries `default: true`, so a consumer can show only what the person chose (V5). A request MAY resend an echo as its query: the server ignores sort keys marked `default` and applies its own default and tiebreaker again, so a saved view follows a changed default. Two reads with the same `echo`, `source`, `select`, applied `locale`, scope id, partition and schema revision are the same read (§12). A consumer compares `echo` with what it asked: a part it asked for and does not find was not applied (C1).

### 5.5 view (extension `view`)

Presentation the view author chose: title field, column order, list roles, chart axes, block binding map. It maps field keys to presentation; it never carries data. Personal overrides are in `settings`. Only `layout` is part of the 1.0 interoperability promise; every other member is defined by the component that reads it (E2, gap `ext.view`).

```json
{"title_field": "number", "columns": [{"field": "number", "role": "title"}, {"field": "total", "align": "end"}], "layout": "table"}
```

### 5.6 settings (extension `settings`)

Person and site settings in layers `package`, `shared`, `personal`, each with its own `revision`; read by `op: "settings-read"`, written by compare-and-set (`op: "settings-write"`), never deleted (a reset is a write of an empty layer). Saved views are named entries of the `views` setting. Columns are the `columns` setting (V4): a list in display order of `{"field", "hidden"?, "width"?, "pin"?}` — `width` in CSS pixels, `pin` from the open list `start`, `end` (fallback: not pinned). A write naming a field the person cannot read, or a member outside these four, is refused `validation-failed` with `field-unknown` at the entry, as a missing field is (G1); a read leaves out entries naming fields the reader cannot read, so a shared layer never shows a hidden field's name. Setting names are an open list (`views`, `columns`, `page_size`): a consumer keeps one it does not know and does not apply it. A personal setting cannot grant a right. Lifted from dataview, property-view and admin-navigation `settings`.

### 5.7 actions (extension `actions`)

`[{"id": "archive", "label": "Archive", "scope": ["record", "selection", "filter"], "confirm_mode": "always" | "server" | "never", "idempotent": false, "group": "more", "fields": {…}, "job": true}]`. Only listed actions are offered. `fields` (FieldDescriptors, §5.2) is the input the action takes; the request carries it in `values`, checked like a write's `set` — a member the action does not list is `field-unknown`, a missing required one `value-required`, a value outside the type or enum `value-not-allowed` — with problems pointing at `/values/<field>` (V6). `job: true` says the action answers a job (§8.4). `actions` is an extension (C9): a source without it lists none. Kit lineage: dataview `row-actions-are-labelled-and-grouped`, `records-carry-permissions`.

### 5.8 problems

RFC 9457 problem objects inside the JSON body, extended:

```json
{"code": "value-too-long", "title": "Too long", "detail": "At most 120 characters.", "pointer": "/changes/0/set/title", "severity": "error"}
```

| Member | Meaning |
|---|---|
| `code` | MUST. Stable kebab-case code (§10). Takes the role of RFC 9457 `type`; a server MAY also send `type` as a URI. |
| `title`, `detail` | Words for a person, in `locale`. Never server diagnostics (stack traces, SQL, paths, internal ids) — this covers every `title`, `detail` and `message` (G6). |
| `pointer` | JSON Pointer (RFC 6901) into the **request** (for a field: the value it sent) or, with `in: "response"`, into the answer. |
| `severity` | `error` (the op was refused) or `warning` (applied with a remark, e.g. a dropped filter). Open list: an unknown severity is shown as `error`. |
| `params` | Optional object of the values the words name, typed (for `value-too-long`: `{"max_length": 20}`; for `too-large`: `{"max": 100}`), so a consumer that writes its own words never parses `detail` (V10). Member names are snake_case. It never carries personal data or a value of a field the reader cannot read. |

### 5.9 Continuation and late answers

How a consumer continues a list and which answer wins (C5, C6):

| Situation | Consumer |
|---|---|
| Show more, cursor mode | Same query with `page.after = next`; append. |
| Show more, offset mode | Same query with `page.number + 1`; append, deduplicating by `id`. |
| Older items (feed) | Same query with `page.before = prev`; prepend; `has_more` means "more before". |
| The answer's `echo` differs from the previous one in more than `page` | Replace instead of append; show the new echo. |
| `cursor-invalid` (expired, other query, other size) | Restart from the first page of the current query; keep shown records until it arrives. |
| `has_more: false` | Stop offering more. |

Sequences are compared **per binding and request kind** (`read`, `count`, `aggregate`, …): a later read does not make an earlier `count` late. A write's applied answer and a change notice (§9.1) count as applied writes: a read answer whose request left before the last applied write or notice of the binding does not replace the records that write or notice named — the consumer keeps them and re-reads them. A notice whose revision equals the one held is ignored; a notice record `{id, gone: true}` removes that record from what the consumer shows. Fields the person is editing are never replaced by a read answer or a notice: the record is marked "changed elsewhere" and the next save meets the normal `conflict` (§8.2).

## 6. Query

`query` holds `search`, `filter`, `sort`, `page`, `parent` (tree), `group_by` (aggregate, grouped views) and `deleted` (trash, §9). Any other member is refused (§3.1).

### 6.1 search

A string. Absent or empty means no search. Whether search exists for a source is in `describe`. A search that may touch `personal` fields SHOULD travel by POST, never in an address or a GET (R24).

### 6.2 filter

An array of conditions, all of which must hold (AND). OR within one field is `in`; arbitrary OR trees are an extension not in v1.

`{"field": "<key>", "op": "<operator>", "value": <typed value>}` — all three members are required (R23, R24).

Operators (OData meaning): `eq`, `ne`, `lt`, `lte`, `gt`, `gte`, `in`, `nin`, `between` (value `[from, to]`, inclusive), `contains`, `starts`, `null` (value `true` = is null, `false` = is not null), `preset` (value: the id of a named range, below). Values are typed as the field (§7). With `null` the value is a boolean; with every other operator it is never `null` and a list holds no `null`: `eq null` is refused `request-invalid` (use `null`) (R23). Semantics (C3): `ne` and `nin` match records whose value is null (OData); `contains` and `starts` compare by Unicode simple case folding unless the field declares a `collation`; `datetime` values compare as instants whatever their offset; `decimal` and `money` compare numerically (money only within one currency). Strings — values, search text and stored text — are compared after Unicode NFC normalisation, and the echo carries them in NFC (R23).

**Presets (V3).** A relative range ("today", "this month") is not a pair of bounds the client computes: the source lists, per `date` or `datetime` field, the named ranges it offers in `describe.sources.<id>.presets` (`[{"id": "last-month", "label": "Last month"}]`) and `preset` among that field's operators, and a consumer sends `{"field": "created_at", "op": "preset", "value": "last-month"}`. The server takes the range in the source's `timezone`, start inclusive, end exclusive; weeks are ISO weeks. The echo carries the preset by its id, so a saved view keeps "last month" rather than dates. Because the answer changes when the range moves, every answer under a preset MUST carry `cache.expires_at`: the next moment its bounds change (§12.3). Preset ids are an open list with standard ids in `registry.json` (`today`, `yesterday`, `this-week`, `last-week`, `this-month`, `last-month`, `this-quarter`, `last-quarter`, `this-year`, `last-year`, `last-7-days`, `last-30-days`); vendors add `x-<vendor>-` ids. A preset the source does not list for the field is refused `filter-unsupported` with a problem at the value; a consumer offers only listed presets, with their labels.

### 6.3 sort

`[{"field": "<key>", "dir": "asc" | "desc"}]`. The server MUST make the order total by appending `{"field": "id", "dir": <the last key's dir, or asc>}` if absent, and MUST show it in `echo`. With no `sort` the source's default sort applies and is echoed.

Order (C2): strings compare by Unicode code point unless the field declares a `collation` in `describe` — a BCP 47 tag with `-u-` extensions, as in `ru-u-co-standard` or `und-u-ks-level2` (R23); `null` sorts last ascending and first descending; ids compare as strings by code point (`"10"` before `"9"`); numbers, decimals and money numerically; dates and datetimes as instants.

### 6.4 page

Exactly one mode per request:

- **cursor**: `{"size": 20, "after": "<next>"}` (or `"before": "<prev>"`). `after` absent or `null` is the first page. Preferred for large sets (h.large) and Show more. A cursor fixes size, filter, sort, search and schema revision: changing any of them makes it `cursor-invalid`. `before` returns the records just before the cursor **in display order**, and `has_more` then means "more before" (C4).
- **offset**: `{"size": 20, "number": 3}`. For numbered pages when the source can count. A source MAY declare `max_page_number`; a deeper page is refused `too-large` (C8).

Which modes a source supports is in `describe.sources.<id>.paging`. Show more works in both modes (§5.9).

Cursors are opaque, integrity-protected by the server (a MAC or encryption), bound to the reader's scope id, the echo without `page` and the schema revision, and carry no readable personal values (G2). A tampered cursor, or one from another reader, is `cursor-invalid`.

### 6.5 What the server cannot apply

A filter on a field the source does not have is always refused (`filter-unsupported`). A field the person cannot read is **unknown everywhere** — `select`, `filter`, `sort`, `search`, `group_by`, measures, writes, `describe` — and is refused with exactly the code a missing field gets (G1). For a known field with an operator the source does not offer, and for each other part it cannot apply, the server either:

- refuses the whole read: `answer: "refused"`, `reason: "filter-unsupported"` (or `sort-unsupported`, `search-unsupported`) with a problem pointing at the part; or
- applies the rest and answers `applied` with a `warning` problem `filter-dropped` pointing at the part, and leaves it out of `echo`.

It MUST NOT drop silently. Lineage: dataview `query-rejects-unknown-filter`, Larena `filters_rejected`.

### 6.6 Address form

A read can be written into a page address for links and server print: `?q=<search>&f.status.in=new,paid&s=-created_at&p.size=20&p.after=…` (§14.1 gives the grammar). The server normalises an address to a query, and prints links from `echo`. This is how numbered pages and Show more work without script.

## 7. Values

| `type` | JSON | Rule |
|---|---|---|
| `string` | string | Plain text. Consumers escape it. |
| `text` | string | Multi-line plain text. |
| `html` | string | Cleaned HTML in the profile `simai-html-1` unless the field names another `profile`. The profile is an **allowlist** (`registry.json` `html_profiles`, R2): the tags `p br hr h2–h6 strong b em i u s sub sup small mark code pre kbd blockquote q cite abbr ul ol li dl dt dd a img figure figcaption table caption thead tbody tfoot tr th td span div`; the attributes `lang dir title` on any of them, `href rel` on `a`, `src alt width height` on `img`, `start reversed` on `ol`, `colspan rowspan scope` on table cells; `href` and `src` follow the `url` rules (and `src` MAY be `data:image/png`, `jpeg`, `gif` or `webp`). Everything else is removed — in particular `script`, `style`, `base`, `meta`, `link`, `svg`, `math`, `iframe`, `object`, `embed`, `form`, `template`, `on*`, `style`, `class`, `id`, every `data-*` attribute (so never a `data-sf-*` one), `formaction` and `srcset`. The server cleans; consumers insert as HTML only for this type and sanitise again with the same allowlist (G5). |
| `integer` | number | No fraction; within ±2^53. Larger integers use `decimal`. |
| `number` | number | Binary floating point; for measurements. |
| `decimal` | string | Exact decimal `-?(0|[1-9][0-9]*)(\.[0-9]+)?`: no plus sign, no exponent, no leading zeros, no `-0`. Values keep their `scale`; the echo and keys strip trailing fraction zeros (§12.1). |
| `money` | object | `{"amount": "<decimal>", "currency": "<ISO 4217>"}`. |
| `boolean` | boolean | |
| `date` | string | `YYYY-MM-DD`, no zone. |
| `datetime` | string | RFC 3339 with seconds and an offset: `YYYY-MM-DDTHH:MM:SS[.f](Z|±HH:MM)`, a fraction of at most 9 digits (R23). |
| `time` | string | `HH:MM:SS` (R23). |
| `enum` | string or number | One of `schema.enum[].value`. |
| `ref` | object | `{"id": "…", "label": "…"}`: a record in `schema.ref` source, with its label so no lookup is needed to show it (property kit `lookup-arrives-with-its-label`). |
| `url` | string | An absolute `http` or `https` URL with an authority (`https://host/…`), a `mailto:` or `tel:` URL (schemes in lower case), or a relative reference that has no scheme and does not start with `//`. No control characters, spaces or backslashes anywhere. Anything else is refused on write (`value-not-allowed`) and never sent (G4, R3). The pattern in `schemas/defs.schema.json` has no lookaround, so RE2 engines (Go, Rust) compile it. A string pattern is not the check that matters: a consumer parses the URL (WHATWG URL parser) and checks the parsed scheme and host before it uses the value. |
| `file` | object | `{"id", "name", "size", "mime", "url"}` (§9 files). Serving the file checks the reader's right to read that record and field (R24). |
| `list` | array | Of one item type (`items` in schema). Items of an edited object list carry a stable `id` (§8.1). |
| `object` | object | Nested; `fields` in schema. |
| `localized` | object | `{"ru": "…", "en": "…"}`, answered when the request's `locale` is `*` (editor); reads in one locale send plain values (D7). |

`null` means "known to be empty". A field that is absent from a record means "not sent" (not selected, or no right to see it). Zero is zero. A chart draws `null` as a gap (h.typed).

A field marked `personal: true` holds personal data: an answer that carries it is never `public` (§12.3), its values never enter an address (§14.1), a tag or a cursor, and servers keep it out of logs (G6).

## 8. Writes

### 8.1 Shape

```json
{
  "format": "sf.data/1.0",
  "op": "write",
  "source": "orders",
  "key": "5f1c3a9e-7b2d-4e61-9c0a-2d8b6f4e1a37",
  "changes": [
    {"id": "1042", "revision": "r7", "set": {"status": "paid"}},
    {"set": {"number": "A-1043", "status": "new"}},
    {"id": "1001", "revision": "r2", "delete": true},
    {"id": "1050", "revision": "r4", "patch": [{"op": "test", "path": "/body/blocks/3/id", "value": "b17"}, {"op": "replace", "path": "/body/blocks/3/text", "value": "New"}]}
  ]
}
```

- `set` changes named fields; `patch` (RFC 6902) changes nested values — autosave sends small patches, history stores them (h.autosave-history);
- a change with `id` MUST carry `revision` (D2); `"*"` (write whatever the current revision) is allowed only where the source declares `unconditional_writes`, otherwise refused with a problem at `/changes/<i>/revision`;
- a change without `id` creates; the server fills the fields it owns (creation time, defaults) and never answers `null` for a field that is not nullable; `delete: true` deletes;
- patch paths address the **stored** shape (with `locale: "*"`, `/title/ru`); items of edited object lists carry `id`, and a positional operation SHOULD be guarded by a `test` on the item's id (D6, D7);
- all changes of one write are applied together or not at all (dataview kit `bulk-selected-all-or-nothing`).

The answer `applied` carries each written record (created ones with their new `id`, in the order of `changes`) with its new `revision`. It **merges** (D1): fields it lists replace, fields it leaves out keep their value; it MUST list every field whose stored value differs from what was sent (normalised, defaulted, computed). A deleted record is answered as `{"id": "1001", "deleted": true}`; on a source with the `trash` extension the record moves to the trash and the answer also carries its new `revision`, which `undelete` and `purge` are checked against (§9 trash).

### 8.2 Conflict, refusal, confirmation

- Stale revision: `answer: "conflict"`, `reason: "revision-conflict"`, `current_revision` (of the first stale change), and for each stale change the current record with its `revision` in `records` when the person may see it, plus one problem pointing at `/changes/<i>/revision` (D3). When the source has `history`, `changes_since` lists the versions after the client's revision, oldest first, as `{revision, at, by, patch}`, filtered by the reader's current rights: patch operations on fields the reader cannot see are left out, and `by` is present only for a reader with the right to see authors (R4, R10). When the newer revision was written by the same actor under another key, `own_key` names that key, so a client sees its own lost answer instead of someone else's edit (D4). Nothing of the write is applied. How an editor merges on conflict is §8.5; the server never merges.
- A record the person cannot see answers `refused`, `not-found`, without `current_revision` — the same answer as a record that does not exist (G6).
- Field errors: `answer: "refused"`, `reason: "validation-failed"`, one problem per field with `pointer` to `/changes/<i>/set/<field>`.
- Confirmation: `answer: "refused"`, `reason: "confirm-required"`, `confirmation: {"digest": "…", "message": "…", "count": 120, "expires_at": "…"}`. The client repeats the same request with `"confirm_digest": "<digest>"` (and, under a filter, `target.expect_count`). The digest is a server MAC over the actor, the JCS of the request without `sequence`, `key`, `confirm_digest` and `target.expect_count`, the count and the expiry (D5); a digest that does not match, or has expired, is asked again (property kit `a-stale-confirmation-is-asked-again`).
- A required change reason: `reason: "reason-required"`; the client repeats with `reason_text`.

### 8.3 Idempotency

A non-idempotent write SHOULD carry `key`: a client-generated string with at least 122 random bits (a UUID v4 or 22 base64url characters; the schema refuses fewer than 22 characters, R24). A key is scoped to actor, source and operation and kept at least 24 hours. Requests are compared by the JCS of the request without `sequence`. The server MUST answer a repeated key with the first answer and not apply it again; the same key with a different body is refused `key-reused`; the same key while its first request is still running is refused `key-in-progress`, and the client repeats it later (R24). A `refused` or `conflict` answer does **not** consume the key, so a confirmed repeat may carry it (D4). A client SHOULD keep at most one unconfirmed write per record. Lineage: chat kit `send-same-key-is-one-message`, `send-changed-body-same-key-conflict`; Larena document receipts.

### 8.4 Bulk

`target` instead of per-record `changes`:

```json
{"format": "sf.data/1.0", "op": "action", "source": "orders", "action": "archive",
 "target": {"query": {"filter": [{"field": "status", "op": "eq", "value": "new"}]}, "expect_count": 1840},
 "confirm_digest": "…", "key": "…"}
```

`target` is `{"ids": [...]}` (selected) or `{"query": …, "expect_count": n}` (under a filter). Selected ids MAY carry `revisions: {"<id>": "<revision>"}`, the revisions the person saw: when one is stale nothing applies and the answer is `conflict` exactly as for a write (§8.2), with `current_revision`, the current records and one problem per stale id at `/target/revisions/<id>` (V1). Under a filter the server MUST refuse with `confirm-required` and the current count if `expect_count` is absent or differs (dataview kit `bulk-under-filter-count-confirmed`). A bulk answer invalidates `rec:<source>/*` (§12.2).

**Jobs (V7).** There is no separate job mechanism (D11): work that outlives the request is a record of a **job source**, an ordinary source that declares `job: true` in `describe` and reads, filters and subscribes like any other. The long action (one whose descriptor says `job: true`, or any write the server cannot finish in the request) answers `applied` with `job: {"source", "id"}` and no other records; the consumer reads the job record and follows its change notices (§9.1). A job source gives these field keys these meanings (`registry.json` `job_fields`): `state` from the open list `queued`, `running`, `succeeded`, `failed`, `canceled` (an unknown state is shown as `running` and followed further); `done` and `total`, integers of work done and work in all (`total` absent when unknown); `result`, what the job made — a `file` for an export, a `ref` to a created record; `reason`, a reason or problem code when the state is `failed`, and `message`, words for a person. A job source MAY offer the action `cancel` (scope `record`), which moves a queued or running job to `canceled` and leaves a finished one as it is. Job records are visible only to whom the source lets read them, like any record; a server SHOULD keep a finished job at least 24 hours and MAY declare `describe.sources.<jobs>.job.retention` in seconds. **Export** is an action whose job's `result` is a `file`; **import** is an upload (§9 files) followed by an action whose `values` name the file id and which answers a job; neither needs an operation of its own.

### 8.5 Editor merge (option B)

How an editor saves concurrently with others (owner choice B, editor study ui-editor a586c82; D10). The format adds nothing for it; these rules bind editors and the servers they write to:

- The client keeps an **operation log**: each autosave is a `write` of small patches with a `key` (§8.3), addressed by block id and field and guarded by a `test` on the item id (§8.1). There is no separate id-keyed path form.
- **One revision per record** (a page): languages are in the path (`/blocks/3/text/ru`, with `locale: "*"`); there are no per-language revisions.
- On `conflict` the client **replays** its pending patches on the current version, using `changes_since` (§8.2): patches to other blocks or fields apply as they are; for the same field the last writer wins, and the client marks that block "changed by someone else". The replay is an ordinary write against `current_revision`. The server does not merge.
- A source that declares `history` MUST declare and accept `patch` (§3.3 `patch: true`). A source without it (a mail or static-file store) takes the whole value as an ordinary `set` of the field; that is a normal write, not a bridge, and the editor follows what the source declares.
- The server MUST keep **every applied write as a history entry** (within the declared retention), so an overwritten text stays readable by `history-read` (§9 history). Autosaves within `history.coalesce` seconds MAY be coalesced into one version; the product declares it in `describe`.

## 9. Extensions

Each extension is listed in `describe.extensions` and per source. A consumer uses one only when listed; otherwise the server answers `unavailable`, `reason: "capability-not-provided"`.

| Extension | Adds | Catalogue need |
|---|---|---|
| `count` | `op: "count"` with `query` → `page: {total, total_exact: true}` and `echo`, no records | h.unknown-total |
| `aggregate` | `op: "aggregate"` with `query` (`group_by` inside it), `measures: [{"field", "fn": "count|sum|avg|min|max", "as"}]`, `bucket` (`day|week|month|quarter|year`; weeks are ISO weeks named by their Monday) and `timezone` (IANA; default `UTC`). The echo carries `group_by`, `bucket`, `timezone` and `measures` with `as` filled, so all of them enter the key. A measure's `as` is never a reserved record member (§5.1) — `id`, `position` and the rest are refused `request-invalid` (R21). Rows are records whose `id` is the JCS of the group values (`["2026-11-30"]`) and the answer says `cache.record_tags: false`, since rows are not records of the source (R24); groups are paged by `query.page` with `has_more`, and MAY end with a row `{"id": "other", "sys": {"other": true}}` summing the rest. Types: `count` → integer; `sum`, `min`, `max` keep the field type; `avg` → decimal (money stays money); `count_distinct` (any field type, nulls not counted) → integer (V9). Mixed currencies are refused `currency-mixed` (E1). `query.sort` MAY name a `group_by` field or a measure's `as`, so the first page is a top N (V9); the id tiebreaker follows; any other sort key is refused `sort-unsupported`. | charts, h.large |
| `tree` | `query.parent` (null = roots), records `parent`, `has_children`. A search in a tree is answered flattened, without `parent` in the echo. A move is an ordinary write of `parent` (and `position`) against the revision; a move under the node itself or a descendant is refused `validation-failed` with problem `move-cycle`; it invalidates the tree tags of both parents. `op: "move-targets"` with `target: {"ids": [id]}` answers the records the node may move under. | h.tree |
| `actions` | `op: "action"`, `actions` stream, bulk `target` with optional `revisions` (§8.4), action input `fields` and request `values` (§5.7), jobs (§8.4) | h.bulk |
| `reorder` | Manual order is a writable `position` field (integer or decimal) declared in `schema`; moving a row is a write of `position` against its revision (dataview `record.reorder`, kit `rows-reorder-stale-revision`) | View rows, kanban columns |
| `settings` | `settings` stream `{package: {values}, shared: {revision, values}, personal: {revision, values}}`; `op: "settings-read"`; `op: "settings-write"` with `layer`, `revision`, `settings` (compare-and-set: `conflict` with `current_revision` when stale; `forbidden` without the right for the layer) | user settings of View, card, menu |
| `view` | `view` stream (§5.5) | View, blocks |
| `history` | `op: "history"` with `target: {"ids": [id]}` → versions newest first as records `{id: <revision>, revision, at, by, summary}` with cursor paging; `by` is present only for a reader with the right to see authors (R10). `op: "history-read"` with `target`, `revision` and optional `diff_from` → the record as of that revision in `records`, and `diff` (RFC 6902 from `diff_from` to `revision`); record and diff carry only the fields the reader may see **now** (R4). `op: "restore"` with `target`, `from_revision` (what to restore), `revision` (the current one, checked: stale is `conflict`) and `key` is an **ordinary write** of the version's readable, writable fields: every write check runs again — types, required, uniqueness and domain rules, rights, `reason-required`, confirmation — and fields the restorer cannot see keep their current value (R8). History operations on a record the reader cannot see answer `not-found`, exactly like a missing record (R4). `describe` declares `history.coalesce` (seconds; autosaves within it become one version) and `history.retention` (seconds) (D9, R19). Erasure: when a person's data must be erased (152-FZ art. 21, GDPR art. 17) the server MAY redact `personal` fields in every stored version; the redaction is itself recorded as a history entry, and a redacted value reads as `null` (R10). | h.autosave-history |
| `files` | `op: "upload-begin"` with `file: {field, name, size, mime}` → `{upload: {url, method, fields, expires_at}}`, or `refused` `too-large`, or `validation-failed` with problem `value-not-allowed` at `/file/mime` (R24); the consumer checks that `upload.url` is same-origin or on the declared `files.upload_host` before it sends any byte (R24); the bytes go to that URL; the server checks the bytes, not the declared type, and answers a `file` value; a write then sets it. A file id is bound to its uploader, field and expiry, and is set once. Files are served with `nosniff` and as attachments unless their type is on the source's inline list, and only to a reader who may read that record and field (G4, R24). Removing a file is a write of `null`. | h.files |
| `changes` | Change notices over SSE or polling, optionally filtered, §9.1. | h.realtime |
| `trash` | Soft delete (V8). On a source that declares it, `delete: true` moves a record to the trash instead of removing it (the write answer carries the new `revision`, §8.1). Reads leave trashed records out; `query.deleted: true` reads the trash instead, with the same filters, sorts, paging and tags, and the echo carries `deleted: true`. Records in the trash carry `sys.deleted_at` and, with a retention, `sys.purge_at` (RFC 3339). A trashed record is `not-found` to every other operation. `op: "undelete"` with `target: {"ids", "revisions"?}` and `key` brings records back: an ordinary write, every write check runs again (uniqueness and domain rules, rights), stale revisions answer `conflict`, the answer carries each record with its new revision and invalidates `list:` and `rec:`. `op: "purge"` with `target` removes trashed records for good; it needs a right of its own, separate from delete (refused `forbidden` without it), MAY ask for confirmation like a bulk action, and answers `{id, deleted: true}`. `describe.sources.<id>.trash.retention` (seconds) says when the server purges by itself. Erasure of personal data (§9 history) applies to the trash too. | c.larena-property (media trash) |
| `address` | `op: "address"` with `address` (the query string of §14.1) and optional `prefix` (the block prefix) → the normalised `echo` a read with that address applies, and `address`: the canonical address of that echo. Malformed parameters under the reserved names are refused, other unknown parameters ignored, a well-formed filter on an unknown field refused as §6.5 (R18). Also served by GET (§3.5). | server print, h.inline-first |
| `group` | `query.group_by` on a read for grouped views (kanban): records carry `group`; `page` per group in `groups: [{"value", "count", "page"}]` | c.view-cards |
| `batch` | `op: "batch"` with `requests: [<request>…]` → `answers: [<answer>…]` in the same order; each item is handled as if sent alone (own `sequence`, own access checks, pointers into the item); no atomicity across items (E3). At most `describe.batch.max_items` items — more is refused `too-large`; the schema caps any batch at 100. A `batch` inside a batch and a `changes` with `wait` inside a batch are refused `request-invalid` (the schema says so). The envelope carries `cache.scope`: the strictest scope of its items (R9). | dashboards, c.blocks |

### 9.1 changes: notices and their transport

Realtime adds no mechanism beside `changes` (realtime study). Job progress, notifications and chat are ordinary sources whose records change.

**Notice.** One shape: `{"format", "answer": "applied", "notice": "changed", "source", "since", "tags": [...], "records": [{"id", "revision"} | {"id", "deleted": true} | {"id", "gone": true}]}`. Records carry only id and revision by default; the consumer re-reads what it shows, and access is checked on the re-read. A source MAY declare `changes.values: true`: its notices then carry full typed records with merge semantics (§8.1) and the consumer applies them without a re-read — only on channels scoped to one subscriber's access, never with fields that subscriber cannot read, and never for `shared` or redacted answers. Aggregates and counts are never pushed as numbers: an `agg:` tag makes a chart re-read.

**Per subscriber (R5).** A notice is built for each subscriber when it is sent, never once for everyone. Records the subscriber cannot see now are left out, together with their `rec:` tags; a record it could see before the change and cannot see now is announced `{"id", "gone": true}` (the subscriber saw it, so nothing new leaks) and the consumer removes it; `values: true` records carry only the fields the subscriber may read now (R4). A stream ends with the session that opened it. Subscribing to a source the subscriber cannot read is refused `source-unknown`, exactly like an unknown source. A server MAY cap the open streams of one actor (`describe.sources.<id>.changes.max_streams`); one more is refused `too-large`.

**Tags (R14).** A notice's `tags` equal the `cache.invalidates` of the writes it reports — including the old and the new partition and the old and the new parent, which the server takes from the stored record before the write — unioned when coalesced, minus the tags of records the subscriber cannot see. A change of a source's schema or access rules sends a notice with only the `src:` tag.

**Filtered subscriptions (V12).** A subscription to one `source` MAY carry `filter`: conditions of §6.2 on the fields and operators the source lists in `describe.sources.<id>.changes.filter` (a chat window subscribes to its own conversation, a job panel to running jobs). A notice then names only records that matched the filter before or after the change; a record that matched before and does not match now is announced `{"id", "gone": true}`, exactly like a record that left the subscriber's view; records that matched neither are left out with their tags. Any other field or operator is refused `filter-unsupported` with a problem at `/filter/<i>`; a `subscribe` list carries no filter (refused `request-invalid`). Over SSE the filter travels in the address form of §14.1 (`&f.status.eq=paid`). The filter only narrows the notices: access is still checked per subscriber and on every re-read.

**Polling.** `op: "changes"` with `source` (or `subscribe: [...]`, the list of sources, R19), optional `filter`, `since` and `wait` (seconds, long poll, at most `describe.changes.max_wait`). Without `since` the answer is the current position: `{"answer": "applied", "source", "since", "records": []}` with no notice. With `since` it is a notice of everything after it, coalesced per record, or the same empty position. With `subscribe` the answer is `{"answer": "applied", "since", "notices": [<notice>…]}`, each notice naming its source. The consumer takes the position **before** its first read, so nothing between read and subscription is lost.

**SSE.** `GET <endpoint>?op=changes&source=…&since=…` (or one `subscribe=` parameter per source: `subscribe=a&subscribe=b`, R24) answered `text/event-stream; charset=utf-8`. Each event's `data:` is one notice and its `id:` is that notice's `since`, so the browser's `Last-Event-ID` resumes the stream; `Last-Event-ID` takes the place of `since`. Opened without either, the stream starts with one event carrying the current position (an answer with `since` and no notice). A comment line (`: heartbeat`) at least every 30 seconds. WebSocket is not part of 1.0; a server that has one sends the same answers as text frames.

**Resume and limits.** A `since` the server no longer holds (or never issued) is refused `since-expired` with a fresh `since`; the consumer re-reads everything it shows and continues from it. `since` tokens are opaque, integrity-protected and bound to the subscriber like cursors (§6.4); opaque tokens are base64url without padding (R24). The server coalesces notices per source within `describe.changes.min_interval` (seconds, default 0.25); a burst with more records than `max_notice_records` is one notice with `overflow: true` and only the `src:` tag, and the consumer re-reads what it shows. Consumers coalesce re-reads per tag within the same window, pause the stream while the page is hidden for long and resume with `since`. Notices travel only on channels scoped to the subscriber (G6).

**Order with reads and edits.** A notice counts like an applied write for §5.9; fields the person is editing are never replaced.

## 10. Reason and problem codes

Core codes (kebab-case, stable across languages). Servers MAY add their own as `x-<vendor>-<code>` (for example `x-shop-value-negative`); `x-kit-…` is the conformance kit's (F3). The same `x-<vendor>-` namespace is the only one for vendor operations, extensions, request and response members, `describe` members and tag kinds; a vendor name is listed in `registry.json` `vendors` before first use, so two vendors never share one (R22).

| Code | Answer | When |
|---|---|---|
| `format-unsupported` | unavailable | Major version not spoken; `formats` lists what is. |
| `request-invalid` | refused | Malformed request, or a member the operation does not list (§3.1). |
| `sequence-invalid` | refused | `sequence` not a positive integer. |
| `source-unknown` | refused | No such source, or a source this caller may not read: the same answer (R24). |
| `forbidden` | refused | No right to read or do this; cross-site request (§3.5). |
| `not-found` | refused | Record does not exist or is not visible (same answer, §8.2). |
| `filter-unsupported`, `sort-unsupported`, `search-unsupported`, `paging-unsupported` | refused | §6.5. |
| `filter-dropped` | applied (warning problem) | §6.5. |
| `cursor-invalid` | refused | Cursor unknown, tampered, expired, from another reader or another query, size or schema revision. |
| `since-expired` | refused | §9.1; carries a fresh `since`. |
| `revision-conflict` | conflict | §8.2. |
| `validation-failed` | refused | Field problems follow. |
| `confirm-required` | refused | §8.2. |
| `reason-required` | refused | §8.2. |
| `key-reused` | refused | §8.3. |
| `key-in-progress` | refused | §8.3: the first request with this key is still running. |
| `currency-mixed` | refused | Aggregate over money in several currencies. |
| `capability-not-provided` | unavailable | Extension or action not offered. |
| `too-large` | refused | Page size, page number, bulk size, batch size, streams per actor or body over the limit. |
| `rate-limited` | unavailable | With `retry_after` seconds. |
| `temporarily-unavailable` | unavailable | Source down; retry later. |
| `transport-failed` | — | Client-side only: no valid answer arrived. |

### 10.1 Core problem codes

Beside the reason codes above, which may also appear as problem codes, field and request problems use: `value-required`, `value-type`, `value-not-allowed` (outside an enum, an unknown reference, a `url` outside the rules of §7, a file type the source does not take, a file id that is not the person's), `value-too-long`, `field-unknown`, `field-not-writable`, `patch-failed` (a JSON Patch operation that does not apply, a failed `test` included), `move-cycle`. Domain rules use `x-<vendor>-` codes.

Bridge spellings: `sequence_invalid` → `sequence-invalid`, `port_request_invalid` → `request-invalid`, `port_failed` → `temporarily-unavailable`, `confirm_required` → `confirm-required`, `reason_required` → `reason-required` (Larena ListPort and PropertyViewPort).

## 11. Versioning

- Every message carries `format: "sf.data/<major>.<minor>"`.
- **Minor** versions only add: new optional members, new extensions, new codes, new types, new values of open lists (each with a fallback). Readers ignore unknown response members; consumers MUST NOT validate answers with closed schemas of an older minor (catalogue finding 3). A client sends only request members of the minor the server answered `describe` in; a server refuses others (§3.1), so nothing is silently narrowed.
- **Major** versions may break. A server keeps answering the previous major for a support window; a request in an unsupported major gets `unavailable`, `format-unsupported`, `formats: [...]`. The support window is **24 months** after the next major is released (owner decision D13, F3).
- The server answers in the highest minor it supports within the requested major, and never in a higher major.
- Deprecation: an item listed in `describe.deprecated` keeps working until the next major.
- `registry.json` lists every operation, extension, type, code and list of this major with its status; a new entry lands there first. It also says which operations are reads and which of those are stored (carry `cache`) (R16), and which vendor names are taken (R22).
- Vendor additions of every kind use `x-<vendor>-` (§10, R22).
- Durations are seconds and their names carry no unit (R19).
- Port versions (dataview-port 1.15.0 etc.) are not format versions; a bridge maps one to the other (§15).

Lists and their fallbacks (F1). Closed lists never grow in major 1; open lists are published as `anyOf: [enum, code pattern]`:

| List | Kind | Fallback for an unknown value |
|---|---|---|
| `answer` | closed | — |
| `sort.dir`, patch `op`, problem `in` | closed | — |
| `url` schemes, notice record forms, registry status words | closed | — |
| field `type` | open | show the JSON value as plain text, never drop it |
| filter `op` (`preset` added), `bucket`, measure `fn` (`count_distinct` added), settings `layer` | open | the server refuses (`filter-unsupported`, `request-invalid`); a consumer does not offer it |
| `cache.scope` | open | treat as `private` |
| problem `severity` | open | treat as `error` |
| action `confirm_mode`, action `scope` (`record`, `selection`, `filter`) | open | treat as `always`; do not offer the action for that scope |
| paging modes (`cursor`, `offset`) | open | use a mode it knows; `describe` lists at least one |
| `view.layout` | open | show as a table |
| tag kinds (`src`, `list`, `rec`, `tree`, `agg`) | open | a store keeps the tag and drops the entry when that tag is invalidated |
| html profiles (`simai-html-1`) | open | insert the value as plain text |
| collation names (BCP 47) | open | compare by code point |
| `notice` | open | re-read what the notice's tags name |
| enum `tone` | open | show as `neutral` |
| filter presets | open | the server refuses `filter-unsupported`; a consumer offers only the presets `describe` lists, with their labels |
| job `state` | open | show as `running` and keep following the job |
| setting names (`views`, `columns`, `page_size`), column `pin` | open | keep the setting and do not apply it; do not pin |
| reason and problem codes | open | show `message` or `title`; act on the `answer` |

### 11.1 Change rules

The format is frozen as **1.0.0** (DECISIONS D13). From here on:

1. **1.x changes are additive only:** new optional members, new operations, new codes, new extensions, new values of open lists (each with its fallback, §11). A reader ignores members it does not know, by rule (§2.7, §4), so an addition never breaks a 1.0 consumer.
2. **Nothing in 1.x removes, renames or changes the meaning of anything** already in 1.0.0: members, operations, codes, types, list values, key and tag forms, defaults.
3. **Deprecated items keep working for the whole major.** A deprecation is listed in `describe.deprecated` and `registry.json` with its replacement; servers keep answering it until 2.0.
4. **Breaking changes only in 2.0**, shipped together with a bridge from 1.x (§15). Servers and clients keep speaking 1.x for **24 months** after 2.0 is released (owner decision D13).
5. **Every change goes through a `CHANGELOG.md` entry plus kit cases** (`kit/cases.json`; a new rule also gets a `kit/selftest.py` mutation). `registry.json` gets the new entry first (§11).

The kit and the registry carry the version they check (`kit/cases.json` `version`, `registry.json` `version`); both move with the SPEC version.

## 12. Cache keys and invalidation

### 12.1 Keys

Two keys (A1):

**Request key** — computed by the consumer before any answer:

```
request_key = "sq" + major + ":" + base64url(SHA-256(JCS(canonical request)))
```

The **canonical request** (R17): `format` reduced to its major (`sf.data/1`); `sequence`, `known_schema` and `key` dropped; every top-level member whose value is `null`, `""`, `[]` or `{}` dropped; `select` sorted and de-duplicated; `query` in the canonical echo form by the structural rules 1, 3 and 4 below (rule 2 needs the field types, which a consumer may not hold before its first answer, so value forms are not normalised here; `parent: null` stays). The consumer matches an inline island by it (§14), and bindings in one page share an in-flight read by it. It **never** keys a persistent or shared store; only the read key does.

**Read key** — computed by the server, sent in `cache.key`, used by stores and for sharing after the answer:

```
read_key = "sd" + major + ":" + base64url(SHA-256(JCS({
  "source":    source,
  "scope_id":  scope id,
  "partition": partition,
  "locale":    applied locale,
  "schema":    schema.revision,
  "select":    sorted, de-duplicated select (absent when none),
  "query":     canonical echo
})))
```

- **scope id** (A2, R19, R24): `"public"` for public answers; otherwise an opaque id the server alone derives with a secret salt it never publishes (for example an HMAC of the actor, or for `shared` of the whole set of roles the answer depends on — one id for the set {A, B}, not one per role). It is never the word `private`, never a readable user id, and no client can compute another reader's id.
- **partition** (A3): the site or tenant the server answers for; present for every scope, public included.
- **locale** (A4): the applied locale, always (the server default when the source has one language).
- `sequence`, `view`, `settings` and request members that were not applied never enter the key: a layout change does not change the records key (catalogue h.cache). An aggregate read is keyed the same way; its echo carries `group_by`, `bucket`, `timezone` and `measures`.
- A stored entry under a read key holds `records`, `schema`, `page` and `echo`, and beside them the answer's `cache.tags`, `cache.expires_at` and `cache.at` (A4, R24). Only `applied` answers are stored (R15).
- `base64url` is RFC 4648 §5 without padding (R24).

**Canonical echo** (A6). `echo` is sent in this form, and the key hashes it as sent:

1. `search` absent when empty; `filter` absent when empty; `page.after`/`page.before` absent when null; `select` sorted and de-duplicated;
2. each condition is exactly `{field, op, value}`; values in canonical form by field type: `decimal` and `money.amount` without leading zeros, trailing fraction zeros or `-0`; `datetime` as the same instant in UTC, `YYYY-MM-DDTHH:MM:SS[.f]Z` without trailing fraction zeros; a `ref` value as its id; strings in NFC (R23);
3. `in`/`nin` value lists de-duplicated and ordered by the JCS of each value (code points);
4. conditions ordered by `field`, then `op`, then the JCS of `value` (code points);
5. `sort`, `group_by`, `measures` keep their order; `parent` keeps `null`;
6. JCS is RFC 8785: object members ordered by UTF-16 code units, numbers in ECMAScript form, strings as UTF-8 without escaping beyond JSON's.

`vectors/keys.json` gives 19 test vectors — full input, canonical echo, the JCS preimage as a string and the key — including non-ASCII text, a `/` in a source, empty members, a request in another minor with empty members (same request key, R17), decimal, money and datetime forms, ECMAScript numbers (`1e+21`, `1e-7`), UTF-16 member order, two private actors and two partitions. `tools/readkey.py` produces them; a server in any language MUST reproduce them.

### 12.2 Tags

`cache.tags` lists what the answer depends on, so a change can find every stored copy. A tag is `<kind>:<source>[/<rest>]`; the source and every id or value in a tag are percent-encoded: every byte outside `A-Z a-z 0-9 - . _` as `%XX` with upper-case hex digits (B4, R24). Vendor tag kinds are `x-<vendor>-<kind>:` (R22). The root parent is the token `~`, which no encoded id can produce.

| Tag | Set by | Invalidated when |
|---|---|---|
| `src:<source>` | every read | schema or access rules of the source change; an overflow notice |
| `list:<source>` | every list read | a record is created or deleted, or changes a field used in any filter, sort or search (R13); with `record_tags: false`, any change of a shown record |
| `list:<source>/<field>=<value>` | optional partition tag of a list read under an `eq` filter on a partition field, MAY replace the plain `list:` tag of that read; the value is written in its canonical echo form before encoding | a record enters or leaves that partition: the write invalidates the old and the new partition (B2, R13, R24) |
| `rec:<source>/<id>` | each record in the answer, MUST unless `record_tags: false` (B1) | that record changes |
| `rec:<source>/*` | — (only invalidated) | a bulk action changed records of the source (B6); drops every `rec:` tag of the source |
| `tree:<source>/<parent or ~>` | tree reads | a child is added, removed or moved under that parent (both old and new parent on a move) |
| `agg:<source>` | aggregate reads | a record is created or deleted, or changes a field an aggregate filters on, measures or groups by (R13) |

An answer that lists too many records for per-record tags MAY say `cache.record_tags: false`; the server then invalidates `list:<source>` on any change to a record such an answer showed. Larena's page store adds its own tags for blocks and pages (view, block, Framework edition, generation; larena-specs rule 2) and inherits the data tags of every read the page used. A write answer carries `cache.invalidates`: the tags it made stale — old and new values both, taken from the stored record before the write (old and new partition, old and new parent) — so the client drops its own copies too, and the change notices of that write carry the same tags (§9.1, R14). Consumers SHOULD coalesce invalidations per tag within a short window (`describe.sources.<id>.changes.min_interval`, seconds). Stale-while-revalidate is deferred (gap `x.swr`).

### 12.3 Scope and lifetime

`cache.scope` is the storage class (A5):

- `public`: the same for every reader; may be stored in a shared page file;
- `shared`: one answer for everyone holding the same scope id (a role or group); storable in a shared store under that scope id only;
- `private`: depends on who reads; never stored in a shared store.

An absent `cache` or `scope` means `private`. Any actor-dependent part — `rights`, `actions`, personal `settings`, a field hidden for some readers, a `personal` field — makes the answer at least `shared` (when it depends only on the role) or `private`. `describe`, a batch envelope and an island are stored like the strictest of their parts (R7, R9).

Shared page files (R12, larena-specs rule 2): a stored shared page file never contains a `private` answer, nor a `shared` answer outside the file's own scope id. Such blocks are printed as placeholders — their request and request key, no data — and filled per request by the server or by the client. The rest of the page stays shareable (Larena option B).

Lifetime: `cache.max_age` (seconds) MAY be given; absent means "valid until a tag is invalidated". `cache.expires_at` (RFC 3339) MUST be given when the source has time-gated visibility (publication windows, embargoes), and on every answer under a filter preset (§6.2): it is the next moment a visibility change or a moving range could alter this answer (R24, V3); a page store keeps the minimum over the reads it holds (B3). A stored entry's `expires_at` is at most the lifetime of any cursor it holds, so a stored page never offers a dead cursor (R15). Only `applied` answers are stored; `refused`, `conflict` and `unavailable` never are (R15). `cache.at` (RFC 3339) MAY say when the data was read, so a stale label can say "data from 10:15" (B7).

Stored files (B5): only canonical addresses — links printed from `echo` (§14.1) — are stored as files, up to the page depth the store declares; addresses with a cursor are never stored.

## 13. Deviations from the reused standards, and why

| Standard | Deviation | Why |
|---|---|---|
| JSON:API | No `data/attributes/relationships` nesting; records are flat objects with `id`. No `included`. | Every SIMAI consumer reads flat field maps; nesting adds a mapping in each component. A `ref` value carries the label a list needs, which covers the common reason for `included`. |
| JSON:API | One endpoint with `op`, not URL per resource and HTTP verbs. | Server print, inline islands and in-page providers carry the same message without URLs; existing ports already work this way (Core adapter posts `{intent, payload}`). A REST mapping can be added later as an extension. |
| OData | Filter is a JSON list, not a string expression. | No parser on every backend; operators are advertised per field in `describe`. |
| Relay | Cursors in `page.next`/`prev`, no `edges`. | Flat records; Relay's `pageInfo` meaning is kept. |
| RFC 9457 | Problems travel inside the 200 body in a list; `code` is required, `type` optional. | One answer can carry several field problems and warnings; existing ports answer handled outcomes with HTTP 200 (Larena ListPort). |
| HTTP caching | Keys and tags are in the body, not only in headers. | Server print and in-page providers have no HTTP layer. A server MAY also send `Cache-Control`, `ETag` and `Surrogate-Key` from the same values. |
| SSE | Event `id` is the notice's opaque `since`, not a counter. | One resume token for SSE and polling. |
| OData | `null` sorts **last** ascending and first descending; OData 4.01 Part 1 §11.2.6.2 sorts nulls first ascending (V14). | The list and chart consumers show empty values after real ones (catalogue c.view-table, c.chart); a bridge to an OData source flips the order or sorts by `null` first. |
| OData, JSON:API, GraphQL, FHIR | No `$expand` / `include` / nested selection of related collections (V14). | A `ref` carries the label a list needs, owned sub-data travels as `object` and `list` fields, and several reads travel in one round trip by `batch` (§9). No catalogue consumer shows a related collection inside a record view; the coverage matrix keeps the return trigger. |
| Google AIP-164 | A soft-deleted record is `not-found` outside a trash read; AIP-164 returns it from Get (V14). | One rule for every operation: a record is either in the live set or in the trash, never both, and nothing outside the trash read can leak a deleted record. |
| Google AIP-151, Azure LRO | A job is a record of an ordinary source, not an Operation resource with its own polling endpoint (V14). | Reads, filters, access and change notices already exist for records (D11); a status monitor would be a second read path to secure. |

## 14. Inline first portion and server print

A server that prints a component MAY embed its first answer:

```html
<script type="application/json" data-sf-data>{"request_key": "sq1:…", "request": {…}, "response": {…}, "describe": {…}}</script>
```

- `request_key` is the request key (§12.1) of `request` (R19); `response` is an ordinary answer; `describe` MAY carry the source's `describe` entry so the component can build its toolbar without a round trip (A8). The island is stored like the strictest of its parts: `response.cache.scope` and the `describe` scope (R7).
- An island is a `<script type="application/json" data-sf-data>` element that the **component host references**: a child of the host element, or named by the host (`data-sf-data="<id>"` on the host, the island carrying that `id`). The consumer reads only the island its host references, never one found elsewhere in the page. The `html` profile can never produce a `script`, an `id` or a `data-*` attribute (§7), so stored content cannot plant one (R6).
- The server MUST write five characters inside the element as JSON escapes of six characters each — a backslash, the letter u, then four hex digits: less-than `<` as `\u003c`, greater-than `>` as `\u003e`, ampersand `&` as `\u0026`, U+2028 (line separator) as `\u2028` and U+2029 (paragraph separator) as `\u2029` (A7, R1). The printed text holds these escape sequences, never the characters themselves; `tools/check_stage2.py` checks this sentence byte for byte. The consumer reads the island by `textContent` of the element its host references, and `JSON.parse` — never by evaluating it or reading `innerHTML`.
- The consumer computes the request key of its own first request; if it equals the island's `request_key`, it takes the embedded answer and sends nothing (h.inline-first). This generalises `early-port.js`'s canonical-payload match.
- Server print renders the same `records` into HTML with the same field meaning; links for pages and Show more are printed from `echo` by the address form (§14.1), so a page without script can still page.

### 14.1 Address form

Grammar (RFC 5234 ABNF over the query string; `pct-encoded`, `unreserved` from RFC 3986) (C7):

```
address    = [ "?" ] param *( "&" param )
param      = [ prefix "." ] ( search / filter / sort / size / number / after / before ) / other
prefix     = lcalpha *( lcalpha / DIGIT / "_" )   ; block prefix, chosen by the page author
search     = "q=" text
filter     = "f." field "." op "=" values
values     = value *( "," value )            ; in, nin: one or more; between: exactly two; others: one
sort       = "s=" key *( "," key )
key        = [ "-" ] field                    ; "-" = desc
size       = "p.size=" 1*DIGIT
number     = "p.number=" 1*DIGIT
after      = "p.after=" text
before     = "p.before=" text
field      = lcalpha *( lcalpha / DIGIT / "_" )
op         = [ "x-" ] lcalpha *( lcalpha / DIGIT ) *( "-" 1*( lcalpha / DIGIT ) )  ; the code pattern (§10); "null" takes "true" or "false"
value      = text                             ; a literal "," inside a value is %2C
text       = *( unreserved / pct-encoded / "+" / ":" )   ; "+" decodes as a space
other      = 1*( unreserved / pct-encoded ) [ "=" text ]  ; any name that is not reserved
lcalpha    = %x61-7A
```

- **Reserved names** (R18): `q`, `s`, and every name that starts with `f.` or `p.` (after the block prefix, when one is used). A parameter under a reserved name that does not match its rule — a filter without an operator, an operator outside the code pattern, a size that is not a number, an unknown `p.` member, an empty sort key, `q` or `s` given twice — is refused `request-invalid` with a problem at `/address`; it is never dropped. Every other parameter is ignored and never enters the key.
- **Decoding** (R18): `+` decodes as a space, then percent-decoding, as HTML GET forms send it; a raw `:` is allowed (datetimes). Values are split on the raw `,` first, then decoded; they are typed by the field (`integer`, `boolean`, `date`, `datetime`, `decimal`, `money` as `<amount>%20<currency>`).
- **Repeats** (R18): a repeated `f.<field>.in` or `f.<field>.nin` merges its values (forms send one parameter per checked box); any other reserved parameter given twice is refused.
- **Block prefix** (R18): a page with several components gives each its own prefix (`b1.q=…&b2.p.number=2`), chosen by the page author; `op: address` takes it as `prefix` and reads only the parameters under it.
- **Canonical address** (R18): printed from `echo` in the order `q`, `f.*` (in canonical condition order, §12.1), `s`, `p.size`, `p.number`, `p.after`, `p.before`, leaving out every default — the source's default sort, the id tiebreaker, the default page size, page number 1. Encoders write a space as `%20` and `+` as `%2B`. Each echo has exactly one canonical address; `op: address` returns it as `address`, and only canonical addresses are stored as files (§12.3).
- A well-formed filter on an unknown or hidden field is refused as §6.5. A `personal` field never appears in an address.
- Non-normative: PHP rewrites `.` in `$_GET` names to `_`; read `$_SERVER['QUERY_STRING']` and split it yourself. Go's `url.ParseQuery` and PHP's `parse_str` decode `+` as a space, as this grammar does.

## 15. Bridges (path 2, temporary)

A bridge maps a working port to this format until the port's family is migrated (TZ §2). Each bridge carries a retirement condition: **retired when every consumer of the port reads this format directly and the server answers it natively.**

| Port | Mapping |
|---|---|
| dataview-port | `data.records` → `records`; `data.columns` → `schema` (types) + `view.columns` (presentation); `data.echo` → `echo`; `data.total` → `page.total`; `data.has_next` → `page.has_more`; `row_actions` → `actions`; `column_settings`, `saved_views` → `settings`; `tree.expand` → `read` with `query.parent`; `query.count` → `count`; `bulk.*` → `action` with `target`. The port contract's `describe()` → `op: describe` for the source (schema, filters, sorts, paging, extensions); its filter → `query` (and, on the no-JS path of the core URL adapter `data-sf-port`, the address form §14.1, normalised by `op: address`); its settings save → `settings-write` against the layer's revision; server print → the island (§14), which carries the source's `describe` so the adapter needs no describe round trip (A8). |
| property-view-port | `record` → one record in `records` + `schema` from field descriptors + `view` from sections and groups; beside-answer fields (`record`, `revision`, `view`, `file`, `errors`) → streams; `field.options` → `read` on the field's `ref` source; `field.upload` → `files`. |
| search-port | `results` → `records` (kind, url as fields); `more` → `page.has_more`; `scopes` → `aggregate` by group or an extension member `scopes`. |
| document-port | `values` per language → a record with `localized` fields; `history.list` → `history`; `more` → `page.has_more`. |
| admin-navigation-port | `navigation.items` → tree `records`; profiles → `settings`; preferences → `settings.personal`. |
| chat-port | `messages` → `records`; older history → cursor `before`; send key → `key`; live → `changes`. |
| Lookup provider | `{items, nextCursor}` → `records` + `page.next`; `{status: "unavailable"}` → `answer: "unavailable"`. |
| Larena REST | `{data, error, meta}` → `records` / `problems` / `page`; HTTP status → `answer` and `reason`. |

## 16. Files of this standard

- `schemas/request.schema.json` (one schema per operation, closed), `schemas/response.schema.json` (open), `schemas/defs.schema.json` — JSON Schema 2020-12. Every schema `$id` is its public address, `https://ui.simai.io/schemas/sf.data/<major>.<minor>/<name>.schema.json`, which serves the same bytes; schemas refer to each other by relative `$ref`.
- `descriptor.json` — the machine-readable descriptor (name, format, version, status, addresses of the SPEC and schemas, extensions with their kit cases, the kit command, the support window), checked against `schemas/descriptor.schema.json` and generated from this SPEC, `registry.json` and `kit/cases.json` by `tools/gen_descriptor.py`. Every SIMAI Framework pair ships this folder at `distr/core/contracts/data/sf.data/<major>.<minor>/`.
- `CHANGELOG.md` — every released version and what it changed (§11.1).
- `registry.json` — every operation, extension, type, code and list of major 1 with its status (F3).
- `vectors/keys.json` — key, canonical echo and tag test vectors (§12).
- `examples/<case>.json` — one request/answer pair per catalogue hard case, plus `aggregate`, `batch`, `history-read`, `coverage`; checked against the core rules by `tools/check_stage2.py`.
- `MAPPING.md` — every catalogue consumer and hard case mapped to a section, or listed as a gap.
- `review/coverage-matrix.md` — every capability of OData 4.01, JSON:API 1.1, GraphQL with Relay, Google AIP, the Microsoft REST guidelines, Siren, FHIR R5 and the CouchDB, Firestore and Replicache sync models, with where this format has it, or why it does not.
- `DECISIONS.md` — the architecture choices with their three options.
- `kit/` — conformance kit: `fixtures.json` (sources and test actors every server under test loads), `cases.json`, `run.py`, `selftest.py`. `mock/` — reference mock server.

## 17. Conformance

A server conforms to the SIMAI Framework Data Format (sf.data) 1.0 when `kit/run.py` against it passes every core case and every case of each extension it lists in `describe`. To run the kit, the server loads `kit/fixtures.json` and answers the test-only operations `x-kit-reset` (restore the fixtures; `options.unavailable` names sources to answer as `temporarily-unavailable`, `options.changes_keep` how many changes to hold for `since`) and `x-kit-island` (answer `island`: the exact element it would print for `request`). It reads the actor of a request from the test-only header `X-Kit-Actor` (the fixtures' `actors`, with their hidden fields, denied sources, record filters and rights), never from the message. The `http.*` cases send raw HTTP requests to the endpoint (§3.5); in process the mock's `server.respond()` answers them. None of these MAY be offered outside a test setup.

Consumer conformance (late answers, keeping stale data labelled, offering only what `describe` lists, never retrying a write without its key, the island match) is checked in the shared Framework data client at stage 6; this kit checks servers.

## 18. Changes since draft.1

Found by implementing the reference mock and running the kit (stage 3):

1. `count` answers `page.total` without `has_more`; `has_more` is required on every `read` answer (§5.3).
2. A tree move is an ordinary write of `parent`; `op: "move"` is gone; `move-targets` and problem `move-cycle` added (§9 tree).
3. `known_schema` lets a client skip a repeated schema (§3.1, §4).
4. Core problem codes listed (§10.1).
5. `address` extension: the server normalises an address form to an echo (§9, §14).
6. A locale the source does not offer falls back to the default and the answer says which (§3.1).
7. The id tiebreaker takes the last key's direction; the default sort is echoed (§6.3).
8. An unknown filter field is always refused; only an operator not offered may be dropped with a warning (§6.5).
9. A create fills server-owned fields; never `null` where not nullable (§8.1). The first kit run caught the mock answering `created_at: null`.
10. A conflict also points at the stale revision with a problem; nothing of the write applies (§8.2).
11. The aggregate read key, the history record shape, the settings stream shape and the `changes` answer are written out (§9, §12.1).
12. Conformance and the test hook `x-kit-reset` (§17).


## 19. Changes since draft.2

From critics round 1 (`review/critics-round-1.md`, ids A1–G6) and the realtime study (`review/realtime.md`). Deferred items are in `GAPS.md` with the trigger that reopens them.

| Id | Change | Where |
|---|---|---|
| A1 | Two keys: a client-computable request key `sq1:` (request without `sequence`, `known_schema`, `key`) matches the island and shares in-flight reads; the read key `sd1:` stays server-side. | §12.1, §14 |
| A2 | The read key hashes an opaque salted scope id, never the word `private`; kit case with two actors. | §12.1 |
| A3 | `partition` (site or tenant) in every read key, public included. | §12.1 |
| A4 | The applied `locale` always enters the key and is answered on every read; a stored entry holds `records`, `schema`, `page`, `echo` only. | §3.2, §12.1 |
| A5 | Absent `cache`/`scope` means private; actor-dependent parts make an answer private; new class `shared`. | §12.3 |
| A6 | Canonical echo algorithm and `vectors/keys.json` (19 vectors) checked by `check_stage2`. | §12.1 |
| A7 | Island escaping of `<`, `>`, `&`, U+2028, U+2029 is a MUST; read by `textContent` + `JSON.parse`; kit case with `</script>`. | §14 |
| A8 | The island MAY carry `describe`. | §14 |
| B1 | A `rec:` tag per record is a MUST, with the declared fallback `record_tags: false`. | §12.2 |
| B2 | Optional partition tags `list:<source>/<field>=<value>`; consumers coalesce invalidations. Accepted part only: stale-while-revalidate deferred (`x.swr`). | §12.2 |
| B3 | `cache.expires_at`, MUST with time-gated visibility. | §12.3 |
| B4 | Tag parts percent-encoded; root parent token `~`. | §12.2 |
| B5 | Only canonical addresses are stored as files; cursor addresses never. | §12.3 |
| B6 | Bulk answers invalidate `rec:<source>/*`. | §8.4, §12.2 |
| B7 | Optional `cache.at`. | §12.3 |
| C1 | Members an operation does not list are refused `request-invalid` with a pointer, at every level; only the hints `sequence`, `locale`, `known_schema` may go unused. *Reading taken:* the triage names `query`, `target`, `changes`; the safest reading refuses unknown top-level members too, so the draft.2 case "unknown member ignored" became "refused". | §3.1, §4 |
| C2 | Code-point order unless a collation is declared; nulls last ascending, first descending; ids as strings. | §6.3 |
| C3 | `contains`/`starts` case-insensitive; `ne`/`nin` match nulls; datetimes as instants. | §6.2 |
| C4 | A cursor fixes size, filter, sort, search; `before` in display order with `has_more` = more before; `next: null` forbidden; `changes` uses `since`. | §5.3, §6.4, §9.1 |
| C5 | Continuation table. | §5.9 |
| C6 | Sequences per request kind; a read that left before a write or notice does not replace what it named. | §5.9 |
| C7 | Address grammar (ABNF), list separator and escape, `between`, `null`, `p.before`, canonical order, unknown field refused, PHP and Go notes. | §14.1 |
| C8 | `max_page_number`, deeper pages `too-large`. Accepted part only: total on read deferred (`x.read-total`). | §6.4 |
| C9 | Minimal-server table; one paging mode per source, consumers handle both; `actions` is an extension. | §4, §5.7 |
| D1 | Write answers merge; they list every field stored differently from what was sent. | §5, §8.1 |
| D2 | `revision` required with `id`; `"*"` only with `unconditional_writes`. | §8.1 |
| D3 | Conflict: per-record `revision`, one problem per stale change, optional `changes_since`. Server-side merge stays out: the client replays (§8.5, D10). | §8.2 |
| D4 | Key scope, 24 h retention, 122 random bits, JCS comparison, refused answers do not consume the key, `own_key`, one unconfirmed write per record. `large.json` keeps one key across the refused and the confirmed request, which this rule makes correct. | §8.3 |
| D5 | Confirmation digest is a server MAC over actor, request, count and expiry. | §8.2 |
| D6 | List items carry `id`; positional patches guarded by `test`. Accepted part only: the id-keyed path form is rejected with editor option B (§8.5, D10). | §8.1 |
| D7 | `locale: "*"` answers `localized` values; patch paths use the stored shape. Accepted part only: per-language revisions are rejected with editor option B (§8.5, D10). | §7, §8.1 |
| D9 | `history-read` (with `diff_from`), checked `restore` (`from_revision` + `revision` + `key`), `history.coalesce_seconds` and `retention_days`. | §9 |
| D11 | Accepted through the realtime study: long actions answer a job record of an ordinary source; progress arrives as notices. Gap `ext.jobs` closed. | §8.4, §9.1 |
| E1 | Aggregate: `timezone`, ISO weeks, paged groups, optional `other` row, row id = JCS of group values, result types, `currency-mixed`; example and kit cases. *Reading taken:* avg of money stays money (one currency), avg of numbers is decimal. | §9 |
| E2 | Only `view.layout` is in the 1.0 promise. | §5.5 |
| E3 | `batch` extension: `requests` → `answers`, no atomicity. | §9 |
| E4 | `describe` without `source` lists revisions only. Accepted part only: enum size limit deferred. | §3.3 |
| F1 | Closed and open lists with fallbacks; open lists published as `anyOf: [enum, pattern]`. | §11, schemas |
| F2 | Reserved record members frozen; future ones under `sys`. | §5.1 |
| F3 | Per-extension settings in `describe`, vendor codes `x-<vendor>-…`, `describe.deprecated`, `registry.json`. **The support window for the previous major is open for the owner** (proposal 24 months). | §3.3, §10, §11 |
| F4 | Kebab-case operations (`settings-read`, `settings-write`, `history-read`), `confirm_digest` / `confirm_mode` / `confirmation`, one `group_by` (in `query`), `to` removed, one schema per operation, canonical decimal pattern, no `null` in schema descriptors. | §3, §5.2, §7, §8, schemas |
| F5 | Examples rebuilt; `check_stage2` checks every example against the core rules. | §16 |
| G1 | A field the person cannot read is unknown everywhere, refused like a missing one; kit case with a test actor. | §6.5 |
| G2 | Cursors integrity-protected, bound to scope id, echo and schema revision; kit case with a tampered and a foreign cursor. | §6.4 |
| G3 | HTTP binding. | §3.5 |
| G4 | `url` type with a scheme allowlist; upload host, byte checks, bound single-use file ids, `nosniff`. | §7, §9 files |
| G5 | `html` profile `simai-html-1`. | §7 |
| G6 | Invisible records answer `not-found` without `current_revision`; no diagnostics in any text; notices only on scoped channels; `personal` field flag. | §5.8, §7, §8.2, §9.1 |
| D10 | Editor merge, owner choice B: operation log of id-guarded patches with keys, one revision per page with the language in the path, client replay on `conflict` with `changes_since` (last writer wins per field, block marked), every applied write kept as a history entry; gap `x.autosave-merge` closed. Kit cases for different blocks and for the same field. | §8.5 |
| §15 | dataview bridge names how `describe()`, filter, settings save and server print of the core URL adapter map (coordinator input); kit case for the no-JS path. | §15 |
| realtime | `changes` made concrete: SSE binding with `Last-Event-ID` = `since`, polling with `since` and `wait`, multi-source subscriptions, `since-expired`, `values: true` per source, `overflow`, `min_interval_ms` and `max_wait` in `describe`, notices count as writes for late answers, open edits never replaced. Kit: polling and SSE framing (the runner reads the stream by GET; the mock sends what it holds and closes). | §9.1, §5.9 |

Not decided here: the support window for the previous major (owner, at freeze).

## 20. Changes since draft.3

From critics round 2 (`review/critics-round-2.md`, ids R1–R24): four roles re-read draft.3; this is the second and last check-and-fix round. Every row was accepted except the second half of R19.

| Id | Change | Where |
|---|---|---|
| R1 | The island escaping sentence names the five escapes as literal six-character sequences and in words; `check_stage2` asserts the sequences are in that line and that SPEC.md holds no raw U+2028 or U+2029. | §14, tools |
| R2 | `simai-html-1` is an allowlist of tags and attributes (`registry.json` `html_profiles`); no `script`, `style`, `base`, `meta`, `link`, `svg`, `math`, `class`, `id`, `data-*`, `formaction`, `srcset`. | §7 |
| R3 | `url` and `decimal` patterns without lookaround (RE2); control characters, spaces, backslashes, `//` and upper-case or broken schemes refused; consumers check the parsed URL. Kit case with seven bypass strings. | §7, schemas |
| R4 | `changes_since`, `history-read` records and diffs and `values: true` notices carry only fields the reader may see now; history operations on an invisible record answer `not-found`. Kit cases with a hidden field and an invisible record. | §8.2, §9, §9.1 |
| R5 | Notices built per subscriber at send time; invisible records and their tags left out; a record that leaves the view is announced `{id, gone: true}`; streams end with the session; an unreadable source is refused `source-unknown`; `max_streams`. Kit case. | §5.1, §9.1 |
| R6 | An island is read only through the component host that references it; the html profile cannot produce one. | §14 |
| R7 | `describe` carries `cache.scope`; an island and a batch envelope are stored like their strictest part. | §3.3, §12.3, §14 |
| R8 | `restore` is an ordinary write of the version with every check. Kit case: a restored title another page now uses is refused. *Reading taken:* fields the restorer cannot see keep their current value rather than refusing the restore. | §9 |
| R9 | `describe.batch.max_items`, schema `maxItems` 100, no nested batch, no `changes` with `wait` inside a batch, envelope scope. *Reading taken:* a nested batch now refuses the whole batch (schema), where draft.3 refused only that item. | §9 |
| R10 | Personal fields in history MAY be redacted on erasure, the redaction recorded; `by` only with the right to see authors. | §8.2, §9 |
| R11 | HTTP: same-origin only with cookies (`Sec-Fetch-Site: same-origin` or own `Origin`; both absent with a cookie is cross-site); no reflected `Origin` with credentials; other content types refused; GET carries only `op=address` and the change stream. Kit cases send raw HTTP. *Reading taken:* the mock also refuses an explicit foreign `Origin` without a cookie. 1.0.1 clarification (D14): own origin behind a proxy is the configured site address; a token header MAY be required in addition, never instead. | §3.5 |
| R12 | A shared page file never holds a private answer or a shared answer outside its scope id; such blocks are placeholders filled per request. | §12.3 |
| R13 | `list:` invalidated by a change to a searched field; `agg:` by create, delete and filtered, measured or grouped fields; partition tag MAY replace `list:`. Kit case. | §12.2 |
| R14 | Notice tags equal the write's `invalidates` (old and new partition and parent), unioned when coalesced; schema or access-rule changes send a `src:` notice. Kit case compares the two. | §9.1, §12.2 |
| R15 | A stored entry's `expires_at` is at most its cursor's lifetime; only `applied` answers are stored. | §12.1, §12.3 |
| R16 | `registry.json` marks every operation as a read or not and as stored or not: `read`, `aggregate`, `count` carry `cache`; `history-read`, `move-targets` and the other reads are never stored. `count` answers now carry `cache` and `locale`. `check_stage2` and a kit case check it. | §4, registry |
| R17 | The request key hashes the canonical request: format major only, hints and empty members dropped, `select` sorted, `query` in the structural canonical form. It never keys a persistent or shared store. Vectors regenerated; kit case with an equivalent request in another minor. *Reading taken:* only the structural rules apply (no field types before the first answer). | §12.1 |
| R18 | Address form: reserved `q`, `s`, `f.`, `p.` refuse anything malformed or unknown; `+` is a space, raw `:` allowed, repeated `f.<field>.in` merges; one canonical address per echo without defaults, returned by `op: address`; optional block prefix; `op` grammar is the code pattern. Kit case. | §14.1, §9 |
| R19 | Accepted: `scope_id` in the read-key preimage, `request_key` on the island, durations in seconds without unit suffixes (`min_interval`, `history.coalesce`, `history.retention`), the subscription list named `subscribe`. **Rejected:** renaming `changes` — the operation, the extension and the write payload are told apart by position, and a rename costs every consumer; the text names each place. | §3.3, §9.1, §12.1, §14 |
| R20 | Open or closed marked for paging modes, `view.layout`, tag kinds, url schemes, html profiles, collation names, registry status words and notice record forms; `action.scope` is `record`, `selection`, `filter` in SPEC and schema. | §11, registry |
| R21 | `position` and `gone` reserved; a measure's `as` cannot be a reserved member (schema). Kit case. | §5.1, §9 |
| R22 | `x-<vendor>-` for operations, extensions, members, describe members and tag kinds; vendor names listed in `registry.json`. | §10, §11, §12.2 |
| R23 | BCP 47 collation names; NFC before comparing strings; `eq` with `null` refused; `time` as `HH:MM:SS`; datetimes need seconds, fraction at most 9 digits. Kit case. *Reading taken:* `condition.value` is required for every operator, a boolean with `null` (the triage's "required except for null" read as "may be null only with op null"). | §6.2, §6.3, §7 |
| R24 | base64url without padding; scope id derivation server-private, one id per role set; upper-case hex in tags; partition tag values in canonical form; `expires_at` is the next visibility change; a stored entry keeps tags, `expires_at`, `at`; `retry_after` in §3.2; `key-in-progress`; `condition.value` required; keys at least 22 characters (kit case); `source-unknown` also without access; personal search by POST; SSE `subscribe` repeated; file serving checks read rights; the consumer checks `upload.url`; the files refusal uses `value-not-allowed`; aggregate rows `record_tags: false`; `max_streams`. | §3.2, §6, §7, §8.3, §9, §9.1, §10, §12 |

| P1 | After the editor format check (ui-editor 9f3aefb, 9f32388) and the coordinator's port decision: a source declares `patch: true` in `describe`; it is MUST for a source with `history`; a source without it takes a whole-value `set`, an ordinary write. Text only; the mock already accepts patches. | §3.3, §4, §8.5 |

Not changed: owner decisions D1–D5 and D10, the coordinator's D7, and the support window for the previous major (owner, at freeze).

## 21. Changes since draft.4 (coverage)

From the coverage comparison with other data standards (`review/coverage-matrix.md`) and the five gaps the sf-view component probe found (`GAPS.md`, f4b08f66f). Every change is additive: a 1.0 consumer that ignores it keeps working, and a server that does not declare the new extension, setting or member is still conforming. Deliberately-out items with their return triggers are in `GAPS.md`.

| Id | Change | Where | Source |
|---|---|---|---|
| V1 | Selected ids of an action (and of `undelete`, `purge`) MAY carry `target.revisions`; a stale one answers `conflict` like a write, with problems at `/target/revisions/<id>`. | §8.4 | probe `x.action-revision`; AIP-154 etags on custom methods |
| V2 | Enum entries MAY carry `tone` (open list `neutral`, `info`, `success`, `warning`, `danger`; fallback `neutral`). | §5.2 | probe `x.enum-tone` |
| V3 | Filter operator `preset` with source-declared named ranges per field, evaluated in the source `timezone`, echoed by id; answers under a preset MUST carry `cache.expires_at`. | §3.3, §6.2, §12.3 | probe `x.filter-presets` |
| V4 | `columns` is a standard setting (`field`, `hidden`, `width`, `pin`); a hidden field is refused like a missing one and left out on read. | §5.6 | probe `x.column-settings` |
| V5 | Echo marks the sort keys the server added `default: true`; a resent echo ignores them. | §5.4 | probe `x.default-sort-echo` |
| V6 | Actions declare input `fields`; the request carries `values`, checked like a write with pointers into `/values`. | §5.7 | Siren actions and fields; dataview `bulk.*` |
| V7 | Jobs: a long action answers `job: {source, id}`; a job source (`job: true`) gives `state`, `done`, `total`, `result`, `reason`, `message` fixed meanings; optional `cancel`; export and import are actions answered by jobs. | §3.2, §8.4 | AIP-151, OData async (Part 1 §11.6), Azure long-running operations, FHIR async |
| V8 | Extension `trash`: delete moves to the trash, `query.deleted` reads it, `op: undelete` (an ordinary write) and `op: purge` (a right of its own). | §8.1, §9 | AIP-164; catalogue c.larena-property (media trash) |
| V9 | Aggregate: measure `count_distinct`; groups MAY be ordered by a group field or a measure (top N). | §9 aggregate | OData aggregation §3.2.1.3.5, §3.3.1.1 |
| V10 | Problems MAY carry typed `params`. | §5.8 | AIP-193 ErrorInfo.metadata |
| V11 | FieldDescriptor `deprecated: {use}`; settings and views naming an unknown field ignore that entry. | §5.2 | GraphQL `@deprecated` (§3.6.2), AIP-180 |
| V12 | A change subscription to one source MAY carry `filter` on declared fields; a record that leaves the filter is `gone`. | §3.3, §9.1 | GraphQL subscription arguments (§6.2.3), Firestore query listeners, FHIR subscription filters, CouchDB filtered changes |
| V13 | Optional response member `trace`. | §3.2 | Microsoft guidelines, Distributed Tracing & Telemetry |
| V14 | §13 names four more deliberate deviations (null order, no expand/include, soft delete, jobs). | §13 | OData Part 1 §11.2.6.2; AIP-164; AIP-151 |

Kit: 11 new cases (115 in all) and 11 new selftest mutations (70 in all); `tools/check_stage2.py` also checks the `default` marks and `expires_at` under a preset in every example. Not changed: owner decisions D1–D5 and D10, the coordinator's D7, the working name `simai.data`, and the support window for the previous major (owner, at freeze).
