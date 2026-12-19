# sf-cards

A list of record cards for a site: news, articles, events, products. Each
card has a picture at one ratio, the title, a sentence or two, and the date
beside a badge at the bottom. The whole card opens the record.

```html
<sf-cards label="News" items='[
  {"id": "n1", "title": "A new office opens in Kazan", "text": "Open Monday to Saturday.",
   "url": "/news/1", "image": {"src": "/news/1.jpg"}, "date": "2026-12-12", "badge": "New"}
]'></sf-cards>
```

Where to use it: news and article lists, event announcements, product and
service lists on a site page. For an admin list of records use sf-list or the
View set; for pictures alone use sf-gallery.

## What a card shows

- **Picture** (`image`): an address or `{src, alt, width, height}`. Every
  picture in the list has one ratio (`ratio`, 16:9 by default; 1:1, 4:3, 3:2,
  21:9 or `auto`, C188 (6)) and covers its frame. The picture is decorative
  (`alt=""`) unless the record gives `alt`, because the title already says what
  the card is. It is loaded lazily and carries its width and height, so the
  page does not jump when it arrives.
- **Title** (`title`): a real heading (`heading-level`, 3 by default) holding
  the card's one link (`url`). A record without a title is not drawn.
- **Text** (`text`): a sentence or two, as text.
- **Date and badge** (`date`, `badge`): one row at the bottom of the card. An
  ISO date (`2026-12-12`) is written in the page's language in the long form
  (`December 12, 2026`, `12 декабря 2026 г.`); a calendar day is never moved
  by the reader's time zone. Any other text is shown as given. The badge is an
  `sf-badge` 1/2 tonal: `"New"`, or `{text, scheme}` with sf-badge's scheme or
  a status word (`{text: "Important", status: "warning"}`). The row is as tall
  as the badge, so a card without a badge keeps its date on the same line.
- **Own controls** (`actions`): up to three `{id, text, url?, icon?}` in the
  card's `.sf-actions` row, as sf-button 1/2 outline. With `url` a control is
  a link; without it a button that sends `sf-cards-action {id, record}`.

## The whole card opens the record

The title link is stretched over the card: a press anywhere on the card
follows it, the card shows the link's focus ring, and it rises under the
pointer. A screen reader still reads the title as the link, and Tab stops
once per card. The card's own controls stand above the link, so a press on
one of them is its own; a press on the free part of their row, beside or
between them, still opens the record. A card without `url` is not a link and
does not rise.

Do not wrap a card in `<a>`: the stretched link keeps the card's text
readable as text and its controls pressable.

## Layouts

- `layout="grid"` (default): as many columns as fit at the least card width
  (`card-size`: `s`, `m`, `l` = 224, 288, 352 px at a desktop, the width
  ladder of C396). The cards of a row are one height; the date row sits at
  the bottom of each.
- `layout="list"`: one column; the picture at the start, a third of the
  card up to `--sf-f8`, the text beside it. In a right-to-left page the
  picture is on the right.

## States

- **Loading** (`loading`): three placeholder cards in the card's shape
  (sf-skeleton), the list `aria-busy`, a polite «Loading records». Records
  given, or `load-failed`, end it.
- **Empty**: `sf-empty-state` (no data) with `empty-heading`, `empty-text`
  and `empty-icon`, or its own words.
- **Failure**: `loadFailed({kind, text})` when the first read failed and
  nothing is shown: `error` offers «Retry», which sends `sf-cards-retry`
  (cancelable) and shows the loading sign; `no-access` says access is
  denied; `refused` shows the host's sentence.

## Where the records come from

1. **Attribute or property.** `items` as JSON in the attribute (read again
   when it changes), the `items` property, or `setItems(items)`.
2. **sf.data.** `data-sf-source="news"` names a source of the page's data
   endpoint; the cards read its first page and follow it. The roles map onto
   the card: title, link, image, description (text; without it the first
   text field), badge, caption (date; without it the first date field).
   Name the others with `data-sf-fields="badge:tag description:summary"`.
3. **Server markup.** A server prints the cards' own markup (the first-paint
   snapshot, marked `data-sf-static`) together with the records in the
   settings island. Without script the printed cards are the page: links,
   pictures and dates all work. With script the element draws the same DOM
   in place, without a jump. When the server printed the cards but gave no
   records, the element reads them back from the printed markup.

## Show more

The end of the list is an `sf-pagination appearance="more"` after it (C167
(1)); the cards draw no button of their own.

```html
<sf-cards id="news" data-sf-source="news" label="News"></sf-cards>
<sf-pagination appearance="more" data-sf-for="news"></sf-pagination>
```

With sf.data the pagination reads the next page of the same source and the
cards append it. A page that loads records itself listens for
`sf-pagination-load-more` and calls `appendItems(next)`; a repeated id keeps
its first card. Without script, use `appearance="numbers"` with an `href`
template so each page is a link.

## Settings

| Setting | Values | Default |
| --- | --- | --- |
| `items` | list of records | `[]` |
| `layout` | `grid`, `list` | `grid` |
| `card-size` | `s`, `m`, `l` | `m` |
| `ratio` | `1/1`, `4/3`, `3/2`, `16/9`, `21/9`, `auto` | `16/9` |
| `heading-level` | 2 to 6 | 3 |
| `label` | the list's name for a screen reader | |
| `loading` | boolean | off |
| `empty-heading`, `empty-text`, `empty-icon` | the empty state | sf-empty-state's own |

Methods: `setItems(items)`, `appendItems(items)`, `loadFailed({kind, text})`.
Events: `sf-cards-action {id, record}`, `sf-cards-retry`.

## Public CSS variables

| Variable | What it sets | Default |
| --- | --- | --- |
| `--sf-cards-gap` | between the cards | `--sf-content--space-related` |
| `--sf-cards-min-inline-size` | the least card width of the grid | the `card-size` step |
| `--sf-cards-media-inline-size` | the picture's width in the list layout | `min(33%, --sf-f8)` |
| `--sf-cards-text-color` | the card's text | `--sf-on-surface-variant` |
| `--sf-cards-meta-color` | the date row | `--sf-on-surface-variant` |
| `--sf-cards-hover-shadow` | the card's shadow under the pointer | `--sf-shadow-raised` |
| `--sf-cards-hover-background` | the card's fill under the pointer | `--sf-surface-raised` |

## Accessibility

A `ul` with `role="list"` named by `label`; each card a list item whose title
is a heading at `heading-level` and the card's one link. Pictures are
decorative unless the record gives `alt`. Loading placeholders are hidden from
a screen reader; a polite status says the list is loading. Text under the
stretched link cannot be selected with the pointer: the known cost of the
pattern.
