# Changelog

All notable changes to the SIMAI Framework Data Format (`sf.data`) are recorded here. The format follows the change rules of SPEC §11.1: 1.x only adds; breaking changes wait for 2.0, which ships with a bridge, and 1.x stays supported for 24 months after 2.0 is released. Every entry comes with kit cases (`kit/cases.json`).

The style follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

Nothing yet. The first 1.1 candidate is the `x.publish` extension (draft and published records, `GAPS.md`).

## [1.0.2] — 2026-12-10

Publication only; no member, operation, code or meaning changes, no kit case changes (§11.1). Migration plan step G1.

### Published

- Every schema `$id` is now its public address, `https://ui.simai.io/schemas/sf.data/1.0/<name>.schema.json` (was `https://simai.io/schemas/…`, which never served the files). Schemas refer to each other by relative `$ref`, so validation is unchanged.
- `descriptor.json`, the machine-readable descriptor (§16), with `schemas/descriptor.schema.json`; `tools/gen_descriptor.py` derives it from SPEC, `registry.json` and `kit/cases.json` and checks it (`--check`).
- The standard ships with every SIMAI Framework pair at `distr/core/contracts/data/sf.data/1.0/` (§16).

## [1.0.1] — 2026-12-10

Clarification only; no member, operation, code or meaning changes (§11.1). Agreed with Larena through the coordinator (DECISIONS D14).

### Clarified

- §3.5 (R11): behind a reverse proxy the server's own origin is its configured public site address, not the `Host` the application sees.
- §3.5 (R11): a server MAY also require a token header such as `X-CSRF-TOKEN`, as a second check only; it never admits a request the same-origin rule refuses. Consumers send the token when the page provides one.

### Kit

- `kit/run.py --header 'Name: value'` (repeatable) adds headers to every HTTP request, for servers that require a token. No case changed; the existing `http.*` cases cover the same-origin rule.

## [1.0.0] — 2026-12-10

The frozen standard (owner decision, DECISIONS D13). Wire id `sf.data/1.0`; public API from this version.

### Named

- Public name **SIMAI Framework Data Format**, short `sf.data`; every message carries `format: "sf.data/<major>.<minor>"`. The working identifier of the drafts was `simai.data`; request keys hash the format major, so the key vectors and example islands were regenerated.
- The shared View adapter is `adapter/sf-data-adapter.js`.
- Support window: the previous major is answered for 24 months after the next one is released (§11). Change rules added (§11.1).

### Summary of the drafts (1.0.0-draft.1 to 1.0.0-draft.5)

- **Core (draft.1, draft.2, stage 2–3).** One JSON message format for every SIMAI Framework consumer and any server: `describe`, `read`, `write`; four answers (`applied`, `conflict`, `refused`, `unavailable`) with stable kebab-case reasons and RFC 9457 problems with JSON Pointers; separate streams (`records`, `schema`, `page`, `echo`, `view`, `settings`, `actions`, `problems`, `cache`) each with its owner and replacement rule; typed values (money, decimal, datetime, `null` versus absent); cursor and offset paging with Show more; revisions on every write with `conflict`; idempotency keys; bulk actions with confirmation; extensions declared in `describe` (count, aggregate, tree, actions, reorder, settings, view, history, files, changes, address, group, batch); the reference mock and the conformance kit (§18).
- **Critics round 1 and the realtime study (draft.3).** Two cache keys (client request key `sq1:`, server read key `sd1:` with an opaque salted scope id, partition and locale), canonical echo and RFC 8785 key vectors; cache tags and lifetime; island escaping and the inline first portion; strict refusal of unknown request members; late-answer and continuation rules; HTTP binding; `url` and `html` safety; editor merge option B with history; change notices over SSE and polling (§19).
- **Critics round 2 (draft.4).** `simai-html-1` as an allowlist; RE2-safe patterns; per-subscriber notices with `gone`; same-origin rules with cookies; registry marks reads and stored reads; the canonical request; the address grammar with reserved names; vendor `x-<vendor>-` namespace; durations in seconds; `patch: true` declared per source (§20).
- **Coverage and the component probe (draft.5).** Compared with OData, JSON:API, GraphQL, Google AIP, the Microsoft guidelines, Siren, FHIR and three sync protocols; sixteen real gaps closed: `target.revisions` on actions (V1), enum `tone` (V2), relative filter presets with `expires_at` (V3), the standard `columns` setting (V4), `default: true` on server-added sort keys (V5), action input `fields` and `values` (V6), jobs as records of a job source (V7), the `trash` extension (V8), `count_distinct` and top-N groups (V9), typed problem `params` (V10), field deprecation (V11), filtered subscriptions (V12), `trace` (V13), four more named deviations (V14) (§21).

### Checked

- Kit 115 cases (`kit/cases.json` `version` 1.0.0), 70 selftest mutations, 19 key vectors, 23 examples; `tools/check_stage2.py` and `tools/check_stage3.py` green (`evidence/stage-6/freeze/`).

[Unreleased]: #unreleased
[1.0.1]: #101--2026-12-10
[1.0.0]: #100--2026-12-10
