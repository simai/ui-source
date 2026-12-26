# Conformance kit — data view host port 1.19.0

The 70 case files of kit 1.18.0 are here, unchanged, and five more about the default mark of a saved
filter and the message of an applied answer (Larena, 2026-12-25 and 2026-12-26):

- `filter-default-false-clears-the-mark` -- A person takes the default mark off the saved filter their list opens with; no other gets it.
- `filter-default-false-on-another-keeps-the-mark` -- Taking the mark off a saved filter that does not carry it changes nothing.
- `filter-default-true-is-as-without-the-key` -- default true says what the intent without the key says.
- `applied-with-work-left-is-a-warning` -- A write that is done and leaves something to do is applied, with the words and the status warning.
- `an-unknown-message-status-is-no-failure` -- A word the component does not know is read as if the field were absent.

A host that stays on 1.18.0 changes nothing: a component sends `default` only to a host that declares
1.19.0 or later. A host that declares 1.19.0 and announces `saved-filters` owes the three
`filter-default-*` cases: one that ignored `default` would make the filter the default it was asked to
clear. `message_status` is the host's to send: a host whose writes leave nothing to do never sends it.

## What kit 1.18.0 added

The 57 case files of kit 1.17.0 are here, unchanged, and thirteen more about the saved filters of the
list head (Larena order Z-032, desk note N4; simai.view-config/1 section 2a) and the view document:

- `saved-filters-come-with-the-answer` -- A host that keeps saved filters lists them with the answer to query.change: id, name, whose each is, the fields and conditions it was saved with.
- `no-saved-filters-is-an-empty-list` -- A host that keeps saved filters and holds none for this person sends an empty list, not nothing.
- `filter-save-answers-with-the-list` -- Saving the conditions on screen makes a new own saved filter, and the answer lists it.
- `filter-update-writes-the-conditions` -- Save beside the open own saved filter writes the fields and conditions on screen into it, against its revision.
- `filter-update-stale-revision-is-a-conflict` -- Writing into a saved filter someone changed since it was listed is a conflict.
- `filter-rename-changes-the-name-only` -- Renaming an own saved filter changes its name and nothing else.
- `filter-default-keeps-one` -- Making a saved filter the default takes the mark from the one that had it.
- `filter-share-may-be-refused` -- Sharing an own saved filter needs the right to share; a person without it is refused.
- `filter-delete-answers-with-what-is-left` -- Deleting an own saved filter answers with the saved filters that are left.
- `saved-filter-is-echoed` -- A query opened from a saved filter names it, and the echo repeats it.
- `saved-filters-without-the-capability-are-not-offered` -- A host that neither announces saved-filters nor sends a list of saved filters is never asked to save one, and says so plainly if it is.
- `saved-filters-list-reads-as-the-capability-until-2027-02-01` -- Until 2027-02-01 a host that sends data.saved_filters, an empty list too, without announcing saved-filters is read as announcing it.
- `view-config-comes-with-the-answer` -- A host may send the open view's simai.view-config/1 document with the answer: each display kind's settings, the head, the locked paths and its revision.

Every addition is optional, so a host that passes kit 1.17.0 passes this one: a host that keeps no saved
filters announces no saved-filters, sends no data.saved_filters and is never raised filter.*; a host that
sends no view_config leaves the view to its own defaults. Until 2027-02-01 a host that sends
data.saved_filters is read as announcing saved-filters and owes the filter.* cases.

## What kit 1.17.0 added

The 53 case files of kit 1.16.0 are here, unchanged, and four more about the reason a host may ask with a
confirmation (Larena's tree, msg-5196f9ae) and the picture a card names when it opens a record (C443):

- `confirm-may-ask-a-reason` -- A host that records why a move is made refuses it with confirm_required and a confirm that carries reason: offered, required, the limit and the hint.
- `confirmed-write-carries-the-reason` -- Raised again with the digest and the reason, the move is applied and the host records the reason with it.
- `reason-refusal-keeps-the-confirmation` -- A reason the host does not accept is refused reason_invalid (or Larena's approval_reason_invalid) with a message; nothing is written and the view keeps the confirmation open with the message under the field.
- `record-open-names-the-picture` -- A card pressed on its picture opens the record naming which picture it showed (picture, picture_src); a host that reads neither opens the record as before.

Every addition is optional, so a host that passes kit 1.16.0 passes this one: a host that offers no
reason never receives one, and a host that reads no picture opens the record as before.

## What kit 1.16.0 added

The 47 case files of kit 1.15.0 are here, unchanged, and six more about the
levels of a saved view and the person's own view state (owner decision C298):

- `saved-views-name-their-level` -- each saved view names its level: `system`
  (the product's own), `shared` (for everyone) or `personal` (the person's).
  The views menu is grouped by them. `package`, the name 1.0.0 to 1.15.0 gave
  the system level, is read as `system` until 2027-01-01.
- `system-view-is-not-written` -- a system view is never written through the
  port: `view.save` on it is refused, and the person's change is saved as a
  new view of their own (or for everyone).
- `preferences-come-with-the-first-answer` -- with `personal-preferences` the
  first answer to `query.change` carries `data.preferences`: the page size,
  whether the view zone is open, the view opened last, and the revision.
- `preferences-save-merges-the-changed-fields` -- `preferences.save` names
  only what changed and is merged into the layer against its revision.
- `preferences-save-conflict` -- a save against an old revision is a conflict
  naming the current one; the view raises the same change again.
- `preferences-without-the-capability-stay-in-the-browser` -- a host that
  keeps no state for this person (a guest) is not asked; the view keeps it in
  the browser.

Every addition is optional, so a host that passes kit 1.15.0 passes this one:
a host that names no level and does not announce `personal-preferences` passes
the new cases by never receiving `preferences.save` and by refusing a write to
a view it ships itself.

A host claims this port only after it passes every case here and records the
kit version, its own revision and the result.

Each case is a plain document: `given` is the state the host is put in, `when`
is the intent the component raises with its payload, `then` is the answer the
host owes and what that answer must carry. Nothing here names an address, a
format, a framework or a language, so a host on any transport can pass it.

## How a host runs the kit

1. Put the store in the state `given` describes. Anything the case does not
   name is the host's own choice.
2. Deliver the payload of `when` as the named intent. A host may call its own
   handler directly; the browser is not required.
3. Compare the answer with `then`:
   - `answer` — one of `applied`, `conflict`, `refused`, `unavailable`;
   - `answer_must_include` — fields the answer carries, such as the current
     revision of a conflict or the reason of a refusal;
   - `data_must_include` — keys of the port's data the answer supplies;
   - `echo_must_equal` / `echo_must_include` — the request the answer repeats;
   - `note` — what else the case checks, in words.
4. A case with a `capability` applies only to a host that announces it. A host
   that does not announce it passes the case by never receiving the intent.

## Digest

`sha256` in `port.json` is over the listing of this directory: for every file,
sorted by path, the line `<path relative to the kit> <sha256 of the bytes>\n`,
then the sha256 of that listing.
