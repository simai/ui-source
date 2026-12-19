# Study: editing a Composition Region at its origin level (simai.document-port 1.1.0 proposal)

Status: study and contract proposal. No runtime code, no port edition folder,
no version bump: `src/core/contracts/ports/simai.document-port/1.1.0/` is
written only after the owner's yes and goes out with a pair from the train.
The owner page in Russian is [index.html](index.html).

## Why

The editor study `simai/ui-editor` `docs/studies/page-parts` (commit cab2fe8,
sf-editor 1.15.0) draws the whole page and edits one part (Composition Region)
at a time. The document port 1.0.3 already tells the editor where each area of
the resolved page comes from (`extensions["simai:area"]`: `origin`
site|section|page, `origin_ref`, `state` inherited|replaced|cleared, `locked`)
and lists `target.parents`. Three things are missing:

1. A way to open the origin level of an area: the editor holds one port bound
   to one element, so a header that comes from the site has nowhere to be
   saved from the page.
2. The reader's rights at each parent level: without them the editor cannot
   decide whether to show «Изменить шапку» or say who changes it.
3. Shared words for the parts (header, menu, content, sidebar, footer).

Decided already (owner, 2026-12-15, via the coordinator): editing a part in
place edits it at its origin level; «replace for this page» stays only as an
explicit action. In 1.0.3 the opposite is the default: the save rule says «the
editor marks an area it changed replaced», so an in-place edit of an inherited
header silently becomes a page copy. 1.1.0 must turn that around without
breaking 1.0.x hosts and editors.

## What the hosts do today (read-only check, 2026-12-15)

- **Larena** (`larena` 4e516822e, `vendor/larena/storage` 07a7e48,
  `vendor/larena/layout`). The port is `Larena\Storage\DocumentPort\*`
  (`DocumentPort`, `DatabaseDocumentPorts`, `DocumentPortBinding`,
  `AccessDocumentPortRights`); `Admin\StorageDocumentEditor::bind()` binds one
  record field per request with `target {level: page, ref:
  record:<structure>/<record>/<field>}` and **no parents**. Capabilities:
  `history`, and `publish` when the binding names a site. **`levels` is not
  announced** ("levels comes later, so every page carries all of its areas").
  The page parts themselves live elsewhere: the site template's areas are
  Settings values `layout.area.<area>` per level (site, section, page as
  section, page), read by `Larena\Layout\SiteTemplate\SettingPageLayoutLevels`
  and resolved by `InheritedPageAssembly`; locks are the Settings lock
  («Запретить менять ниже»). Area names: `header`, `footer`, `sidebar`,
  `aside`, `after`, `main`, with Larena's own words
  (`larena-layout::settings.areas`, English fallback map `NAMES`) and its own
  landmark map (`after` is `none`). Rights: `storage.workbench.record.update`
  for save, `storage.publication.publish` for publish, per record scope.
- **Docara** (`docara` 208086988). No document port host. Pages are Markdown
  plus inherited JSON (`docara.json` site, `section.json`, page sidecars),
  compiled at build time into a Recipe and a Composition Document
  (`docs/composition-recipe.md`); `src/Declarative/Layout/LayoutRegion.php`
  holds layout regions by key. Editing is file editing in git. The port's own
  summary names Docara as an answering host; that is not implemented yet.
- **Bitrix (simai.layout)**: not checked in this study.
- **The editor** (`larena-specs/smart/editor`, sf-editor 1.6.3 build there):
  the host hands a JS object `{id: "simai.document-port", capabilities,
  send(intent, payload)}` through the `connect-port` action; one
  `DocumentSession` per port. A second port means a second session.

So no host answers `levels` today. 1.1.0 is a contract the first levels host
implements, not a retrofit.

## 1. Opening the origin level of an area

The baseline without any new mechanism (ИКР): the host already owns
navigation, so «Изменить шапку» could be a host link to its own site-level
editor page. It needs no contract, but it leaves the page: the owner's chosen
picture (the whole page, one part current) is lost, and the person edits the
header on a page that is not the one they were looking at. It stays the
fallback for hosts without the new capability (see open question 3).

### Option A — an intent `document.open-level {area}` (recommended)

The editor asks, on the page's port, for the level an area comes from. The
host resolves the area's origin itself (it never trusts the editor's copy of
the mark), checks the reader's rights there, and answers:

- `applied` with `data.target` (the origin level, with its own `parents`),
  `data.rights` at that level, and `data.port`: a document port bound to that
  level, same contract, its own revision, history and publication; or
  `data.same: true` when the area's origin is this level (no new port: edit in
  place);
- `refused` with a reason: `not-found` (no such area), `access-denied` (the
  reader may not read that level), `capability-not-provided`, or the new
  `level-not-editable` (the area comes from something the host does not hold
  as a document: a theme preset, a code template, a file in git).

| | Pros | Cons |
|---|---|---|
| A. intent on demand | The editor still never names a target: it names an area of the document it was given, and the host binds. A port is opened only for the part the person chooses (one part at a time, so at most two sessions). Rights are checked at the moment of use; a refusal has a reason the editor words. Additive: a new intent and a new reason are a minor edition. One code path for site and section. | One round trip before the part becomes editable (the switch shows a short wait). The editor juggles two sessions (two revisions, two histories). A JS port object in an answer: a host in PHP answers `target` and `rights`, and its client shim makes the port. |
| B. the host hands one port per level at connect (`port.levels[]` or `connect-port` with several ports) | Synchronous: what can be edited is known when the page opens. No new intent. | The host opens and signs up to 33 bindings on every page open, most never used (Larena reads the record, structure and rights per binding). Every open port is a live write handle the page holds: a larger surface for the same work. The editor must map `origin_ref` to a port, i.e. read refs it should treat as opaque. A host whose levels are not documents (Docara files, presets) has no way to say why. Changing what a host hands at connect is a change of the connect contract, not only of this port. |
| C. host link (`parents[i].href`), no contract change to intents | No new mechanism; works for any host today. | Leaves the page; not the owner's picture; unsaved input must be flushed first; the editor cannot show the part current over the page. |

**Recommendation: A.** Objection first: B is simpler for the editor (no
waiting, no refusal path at click time), and A makes the editor hold two
sessions, which is where conflicts and lost input usually come from. Why A
still wins: under the owner's rule only one part is edited at a time, so the
editor flushes the current session before switching and at most one session is
dirty; B pays its cost on every page open, A only on a click; and A keeps the
1.0 principle «the editor never names a target». Confidence: **скорее да**
(likely right). What would change it: a host that must know all editable
levels before drawing (then 2 below — rights in `parents` — already answers
the drawing question without ports).

## 2. Rights per parent level

`target.parents[i]` gains `rights {save, publish}` (the same shape as the
element's `rights`, `languages` allowed) and `changed_by`: the people or roles
who may save that level, as the host words them for the reader (at most 5
entries, each `{label}` up to 120 characters, the host's display name of a
role such as «Администратор сайта» or of a person). With `origin-levels` every
parent carries `rights`; `changed_by` is optional (a host that may not name
people names a role or leaves it out).

The editor shows «Изменить <часть>» on a part from another level only when
that level's `rights.save` is true; otherwise it shows «<Часть> меняется на
уровне сайта (раздела)» and, when given, «Изменяет: <label>, …». The rights in
`parents` are for drawing; the answer to `document.open-level` and every write
at the opened port are checked again by the host (`access-denied` stays the
authority).

## 3. Shared part words

The words name a part in the part switch, on «Изменить <часть>» and in
messages. They are different from the existing landmark option words
(`sf.composition.layout_region.landmark.*`: «Навигация», «Основное
содержимое»), which name the accessibility role in the region's settings and
stay as they are.

| landmark | key | ru | en |
|---|---|---|---|
| banner | `sf.composition.region.part.banner` | Шапка | Header |
| navigation | `sf.composition.region.part.navigation` | Меню | Menu |
| main | `sf.composition.region.part.main` | Содержимое | Content |
| complementary | `sf.composition.region.part.complementary` | Боковая колонка | Sidebar |
| contentinfo | `sf.composition.region.part.contentinfo` | Подвал | Footer |

Where they live: the Framework localization registry
(`src/core/contracts/language-registry.v1.json`, decision L4), as entries of
`src/core/contracts/composition-editor-words.v1.json` (owner `sf-composition`,
en and ru), built into the language packs `core/lang/<code>/editor.json` for
every registered language by `scripts/build-language-packs.mjs` (translation
priority as the registry orders it). Hosts read them with the Framework; they
do not keep their own copies.

Which word a part gets (one rule, editor and hosts alike):

1. the region's `label` in the document language, when it has one;
2. else the part word of its landmark (table above);
3. `region` always has a label (Regions 1.0.0 `region_label_required`);
4. `none` may not have a label (`region_label_forbidden`): its `name` is shown
   as is.

How the label becomes recommended: Regions 1.0.0 stays unchanged (a new
validation error would refuse stored documents, which is a major change). The
recommendation lives in the editor: the `label` field of `layout.region` is
marked «рекомендуется» when two parts would get the same word (two
`navigation` or two `complementary` regions — already required by
`region_label_required` for repeated landmarks — and a `none` part, for which
the editor suggests the `region` landmark with a label). The words file gets
the hint key `sf.composition.layout_region.label_recommended`. A future Core
helper `partLabel(region, language)` can carry the rule; not part of this
study.

## 4. In-place edit goes to the origin; replacing is explicit

- An edit made in a part from another level is saved at that level through the
  port `document.open-level` gave; the page's own value does not change.
- «Заменить для этой страницы» is an explicit action: the editor copies the
  inherited content into the page value and marks the region `replaced`.
- «Вернуть общую» removes the area from the page value (left out inherits,
  as in 1.0).
- To make the host able to tell an explicit replacement from an accidental
  one, `document.save` gains the optional `replace`: the names of the areas
  this save turns from inherited (as stored) into replaced by the person's
  explicit action. When `replace` is present (an empty list included), a
  region that the stored value inherits and the saved value carries, but that
  `replace` does not name, is refused `would-lose` with the diagnostic
  `inherited-area-replaced-implicitly` at its path, and nothing is stored.
  Without `replace` the save behaves exactly as in 1.0.3, so a 1.0.x editor is
  unaffected. A 1.1 editor sends `replace` (often `[]`) on every save to a
  host that announces `origin-levels`.
- A locked area (`locked: true`) cannot be replaced or cleared below
  (`area-locked`, as in 1.0); editing it at its origin is allowed when the
  reader has the right there.

## Proposed contract: simai.document-port 1.1.0

A minor edition: one capability, one intent, one refusal reason, optional
fields. Nothing is removed and no answer must carry more than before for a
host that does not announce the new capability. New folder
`src/core/contracts/ports/simai.document-port/1.1.0/` (port.json,
document-port.schema.json, kit with the 44 cases of 1.0.3 unchanged plus the
new ones); 1.0.3 stays as released.

### port.json

```diff
-  "version": "1.0.3",
+  "version": "1.1.0",
   "capabilities": {
     "levels": { ... },
+    "origin-levels": {
+      "summary": "Requires levels. An area that comes from another level can be opened there: document.open-level answers that level's target, the reader's rights there and a document port bound to it. Every entry of target.parents carries rights, and may carry changed_by. A save may carry replace, and then an inherited area is replaced only when replace names it.",
+      "intents": ["document.open-level"],
+      "data": ["target", "rights", "port", "same"]
+    },
     "history": { ... },
```

```diff
   "intents": {
+    "document.open-level": {
+      "summary": "Open the level an area of the resolved document comes from. The editor names the area by its region name, never a level or a ref; the host finds the origin itself from what it stored, not from the editor's marks. Applied: data.target is the origin level (its own parents), data.rights the reader's rights there, data.port a document port bound to that level with the same contract (in a transport-neutral host, the client side makes the port from the binding it answers; the editor sees a port). When the area's origin is this element, data.same is true and no port is given: the area is edited here. Opening writes nothing. Refused: not-found (no such area in the resolved document), access-denied (the reader may not read that level), level-not-editable (the area comes from something the host does not keep as a document: a preset, a template in code, a file), capability-not-provided, session-expired. The opened port lives no longer than this one; a save there does not move this element's revision, so the editor loads this port again (document.load) after an applied save at the opened level to redraw the page.",
+      "event": "document-port:open-level",
+      "payload": {
+        "type": "object",
+        "additionalProperties": false,
+        "required": ["area"],
+        "properties": {
+          "area": {"type": "string", "pattern": "^[a-z][a-z0-9-]{0,31}$"}
+        }
+      },
+      "carries_revision": false,
+      "answers": ["applied", "refused", "unavailable"],
+      "capability": "origin-levels",
+      "answer_data": {"type": "object", "required": ["target", "rights"]}
+    },
     "document.save": {
-      "summary": "... the editor marks an area it changed replaced. ...",
+      "summary": "... the editor marks an area replaced only by an explicit action (replace for this page); with origin-levels an edit of an inherited area is saved at its origin through document.open-level. replace (origin-levels only): the areas this save turns from inherited into replaced; when it is present, a carried region that the stored value inherits and replace does not name is refused would-lose with the diagnostic inherited-area-replaced-implicitly at its path. Without replace the save is as in 1.0.3. ...",
       "payload": {
         "properties": {
           "values": ...,
           "expected_revision": ...,
-          "client_key": ...
+          "client_key": ...,
+          "replace": {
+            "type": "array", "maxItems": 32, "uniqueItems": true,
+            "items": {"type": "string", "pattern": "^[a-z][a-z0-9-]{0,31}$"}
+          }
         }
       }
```

```diff
   "answer": { "schema": { "properties": { "reason": { "enum": [
        "invalid", "too-large", "structure-mismatch", "area-locked", "would-lose",
        "unknown-language", "missing-translation", "not-found", "access-denied",
-       "session-expired", "capability-not-provided", "unknown-intent",
+       "session-expired", "capability-not-provided", "unknown-intent",
+       "level-not-editable",
        "stale-revision", "environment-changed", "idempotency-conflict",
        "storage-unavailable"
```

(`level-not-editable` is added to the refused branch of the `allOf` too.)

```diff
   "compatibility": {
     "recheck": [
+      "1.1.0 (minor): capability origin-levels (requires levels), intent document.open-level, refusal level-not-editable, optional target.parents[].rights and changed_by, optional document.save replace with the diagnostic inherited-area-replaced-implicitly; a host without origin-levels answers as 1.0.3 and passes the 1.0.3 cases unchanged; an editor sends replace only to a host that announces origin-levels (a 1.0.x host refuses an unknown payload key invalid)",
+      "owner decision 2026-12-15: an edit in place goes to the area's origin level; replacing for this page is an explicit action only",
+      "the editor still never names a target: it names an area of the document it was given, and the host binds the origin level",
       ...
```

### document-port.schema.json

```diff
   "target": { "properties": { "parents": { "items": {
       "additionalProperties": false,
       "required": ["level", "ref"],
       "properties": {
         "level": ..., "ref": ..., "title": ...,
+        "rights": {"$ref": "#/$defs/rights", "description": "The reader's rights at this level (origin-levels: required on every entry). For drawing only; the host checks again on open and on every write."},
+        "changed_by": {
+          "type": "array", "maxItems": 5,
+          "description": "Who may save this level, as the host words it for the reader: a role or a person's display name. Optional; a host that may not name people names a role or leaves it out.",
+          "items": {"type": "object", "additionalProperties": false, "required": ["label"],
+                    "properties": {"label": {"type": "string", "minLength": 1, "maxLength": 120}}}
+        }
       }
```

```diff
   "area_mark": { "properties": {
       "origin": ..., 
-      "origin_ref": {"$ref": "#/$defs/ref"},
+      "origin_ref": {"$ref": "#/$defs/ref", "description": "With origin-levels always given: the ref of the level in target.parents (or the target's own) the area comes from."},
```

## Compatibility

- 1.0.x editors with a 1.1.0 host: they never send `document.open-level` or
  `replace`; the host answers them as 1.0.3. Extra `rights`/`changed_by` in
  `parents` are new optional keys of an answer; the 1.0.x editor reads only
  `level`, `ref`, `title` (to check in the editor tests before the pair).
- 1.1 editor with a 1.0.x host (no `origin-levels`): parts from other levels
  are drawn as background with «меняется на уровне сайта (раздела)», no
  «Изменить», no implicit replacement; «Заменить для этой страницы» stays the
  only way to change such a part from the page, and is a plain 1.0.3 save.
- **Larena must**: (1) implement `levels` first (target `parents`, `resolved`,
  `areas`, `document.resolve`) over the Settings levels it already resolves
  (`SettingPageLayoutLevels`, `InheritedPageAssembly`), with locks from the
  Settings lock; (2) add a second element kind beside the record field: a
  binding to a `layout.area.<area>` Settings value at a site or section scope
  (`DocumentPortBinding` is record-specific today: structure, record, field),
  answering load and save (history and publish only if Settings keeps
  versions/publications for it; otherwise not announced); (3) answer
  `document.open-level` and its client shim turning the answer into a port;
  (4) rights per parent from Settings write permission at that scope, and
  `changed_by` from the Access roles holding it (roles, not people, unless
  the owner decides otherwise); (5) check `replace`; (6) take part words from
  the Framework words, keep `larena-layout::settings.areas` only for the area
  names its settings screens already show, or map them to the shared words;
  give `after` (landmark `none`) a label by switching it to `region`.
- **Docara must**: nothing now — it has no document port host. When it gets
  one, it is a host without `levels` first (a page carries its areas), or with
  levels from `docara.json` → `section.json` → page sidecar; site and section
  parts are files in git, so `document.open-level` would answer
  `level-not-editable` until Docara writes those files through the port. Its
  layout region keys should take the shared part words.
- Bitrix (`simai.layout`): not checked; same order as Larena.

## Migration

1. Owner yes on this study.
2. Framework: port edition folder 1.1.0 (port.json, schema, kit = 44 cases of
   1.0.3 + new cases), words in `composition-editor-words.v1.json` and the
   language packs, `tests/document-port.contract.test.mjs` moved to the new
   edition (it pins 1.0.3 today); released by the train in one pair.
3. sf-editor 1.15.0 (simai/ui-editor): pins port 1.1.0, reads area marks,
   part words, rights in parents; `open-level` behind the capability; the
   deprecated `inheritedBlocks` path removed on its own schedule.
4. Larena: `levels` (its own step, may ship on 1.0.3), then `origin-levels`
   on 1.1.0, accepted by the 1.1.0 kit.
5. Docara and Bitrix: when they add a host.

## Tests to add

Kit cases (1.1.0, transport-neutral):

- `open-level-answers-the-origin-target-and-rights` — header from the site:
  `target.level` site, `rights` there, a port (JS harness) or a binding.
- `open-level-of-an-area-of-this-level-is-the-same-element` — `same: true`,
  no port.
- `open-level-of-an-unknown-area-is-not-found`.
- `open-level-without-the-capability-is-refused-by-name` —
  `capability-not-provided`.
- `open-level-of-a-level-the-reader-cannot-read-is-access-denied`.
- `open-level-of-a-preset-area-is-level-not-editable`.
- `open-level-payload-with-a-ref-is-refused-invalid` — the editor cannot name
  a level or a ref.
- `open-level-writes-nothing` — revision unchanged after.
- `load-gives-rights-on-every-parent-with-origin-levels`.
- `save-with-replace-refuses-an-implicit-replacement` — would-lose,
  `inherited-area-replaced-implicitly`, nothing stored.
- `save-with-replace-replaces-the-named-area`.
- `save-without-replace-is-as-in-1.0.3`.
- `save-at-the-origin-changes-the-resolved-page` (needs a two-port harness;
  optional in the neutral kit, required in the JS reference host).

Framework unit tests (`tests/document-port.contract.test.mjs` for 1.1.0):
schema of the new payloads and answers, the reference host in memory with
`origin-levels`, 1.0.3 kit still passing on it, the kit digest pinned; a words
test that every registered language pack holds the five part keys and the
label hint.

## Open questions

1. Publishing a part changed at the site level: it is the site element's
   publication and reaches every page at once. Should `document.open-level`
   answer a reach hint (`data.reach.pages`) so the editor can warn «изменится
   на N страницах»? Proposed as optional, not in the diff above.
2. `changed_by`: roles only, or may a host name people (privacy, and the
   owner's rule that names are critical)? The diff allows a display name;
   Larena should start with roles.
3. Should a host without `origin-levels` be able to give `parents[i].href`, a
   link to its own editor of that level (option C as a fallback)? Cheap, but
   a URL in the port is new.
4. Larena: do Settings values of `layout.area.<area>` have history and
   publication, or is a change live at once? That decides which capabilities
   the opened port announces and whether «Изменить шапку» publishes at save.
5. Should the editor reload the page port after a save at the opened level
   (proposed), or should the host push a change notice? A push needs a new
   port event, which 1.x does not have.
