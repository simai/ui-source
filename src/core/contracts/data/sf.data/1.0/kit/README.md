# SIMAI Framework Data Format (sf.data) conformance kit

Checks that a server speaks the SIMAI Framework Data Format (sf.data) 1.0.0 (SPEC §17); `cases.json` `version` names the SPEC version the cases check. Python 3 standard library only; nothing to install.

## Run it against your server

1. Load `fixtures.json` into your server: six sources (`orders`, `sections`, `sales.monthly`, `menu.main`, `pages`, `jobs`) with their schema, filters, sorts, paging, extensions, actions, change settings and records, the site `partition` (it enters every read key) and the `default_locale`. `rules` in each source say the behaviour the cases expect (a closed order is read-only, archive sets closed, number is stored trimmed, file limits and byte checks, move cycles, per-language values, code-point order, record_tags fallback, unique page titles, restore re-validated).
2. Read the actor of each request from the test-only header `X-Kit-Actor` (`kit`, `other`, `guest` in `fixtures.json` `actors`; absent means `default_actor`). `guest` cannot read `orders.total` or `pages.notes` (unknown to it everywhere, SPEC §6.5), cannot read the source `jobs` at all (`source-unknown`), and sees only pages whose `audience` is `all` (an invisible page answers `not-found` and never appears in a list, a history or a notice; SPEC §9, §9.1). `other` cannot read `jobs.total`. Only `kit` has the right `history.authors` (versions show `by`) and the right `orders.purge` (SPEC §9 trash); only `other` may write the `shared` settings layer. The actor is never in the message.

   Draft.5 adds to `orders`: enum tones, the `created_at` presets in `Europe/Moscow` at the fixed clock 2026-12-09T12:00:00+03:00 (an answer under a preset carries `cache.expires_at`), the `trash` extension, the actions `set-status` (input `values.status`) and `export` (answers a job of `jobs`), a subscription filter on `status`, and `params.max_length` on `value-too-long`. `jobs` is a job source (`job: true`, states `queued` … `canceled`, `result` file) with the action `cancel`.
3. Answer the test-only operations:
   - `{"op": "x-kit-reset", "options": {...}}`: restore the fixtures; `options.unavailable` lists sources to answer as `temporarily-unavailable` until the next reset; `options.changes_keep` is how many changes you hold for `since` (older ones are `since-expired`).
   - `{"op": "x-kit-island", "request": {...}}`: answer `{"answer": "applied", "island": "<script type=\"application/json\" data-sf-data>…</script>"}`, the exact element you would print for that read (SPEC §14).
   Never offer them outside a test setup.
4. Accept `POST <url>` with one JSON message and answer one JSON answer; accept `PUT <upload url>` for files; answer `GET <url>?op=changes&source=…` (or repeated `subscribe=`; with `since` or `Last-Event-ID`) as `text/event-stream`, sending what you hold and closing (a long-lived stream is fine as long as it ends within the runner's 30 s timeout); answer `GET <url>?op=address&source=…&address=…`. Treat a request carrying a `Cookie` as cookie-authenticated (SPEC §3.5): the `http.*` cases send raw requests with and without `Origin`, `Sec-Fetch-Site` and other content types.
5. Run `python3 kit/run.py --url http://127.0.0.1:<port>/data` (add `--json result.json` for a record, `--case <text>` to run some). A server that requires a token header besides the same-origin rule (SPEC §3.5, D14) gets it with `--header 'X-CSRF-TOKEN: <token>'` (repeatable); a case's own headers win.

Core cases must pass. A case marked with `needs` runs only when your `describe` lists that extension for that source (or, for `batch`, server-wide); otherwise it is reported not applicable.

## What every answer is checked for

Besides each case's own expectations (115 cases), every answer is validated against `schemas/response.schema.json`, and every read answer against SPEC §4: `has_more`, `page.size` and the applied `locale` present, `schema` present unless `known_schema` matched, `sequence` echoed, values typed per schema (money and decimals as strings, RFC 3339 dates, `url` rules (§7), `null` only where nullable), the echo in canonical form (§12.1) with the id tiebreaker, records in echo order (code points, nulls last ascending) and inside the echoed filter, a `rec:` tag per record or `cache.record_tags: false`, and, for public reads, `cache.key` equal to the §12.1 key the kit computes itself with the fixtures' partition. Stream events are checked for `text/event-stream`, schema-valid data, and an `id` equal to the data's `since`.

## The reference

`python3 mock/server.py --port 8765` is the reference mock server; `python3 kit/run.py --inproc` runs the kit against it without HTTP (the `http.*` cases then go through the mock's own `server.respond()`). `python3 kit/selftest.py` breaks the mock in 70 ways (15 from stage 3, 29 for draft.3, 15 for draft.4, 11 for draft.5) and shows that the kit fails each one.
