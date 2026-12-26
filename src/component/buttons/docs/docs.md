# Buttons

`buttons` defines the ordinary native action button used by Framework and by
the Smart `sf-button` projection.

## Markup and semantics

- Use a native `<button class="sf-button" type="button">` for an immediate
  action. Use `submit` or `reset` only when that form behaviour is intended.
- Keep a visible, stable action label. An icon-only action belongs to the
  dedicated Icon Button component and needs an accessible name.
- Decorative `.sf-icon` elements use `aria-hidden="true"`.
- A toggle -- a button that stays pressed: bold in an editor, a filter, a
  notification switch -- says its state with `aria-pressed="true"` or
  `"false"` and keeps one label («Жирный»). Pressed, it wears the pressed look
  (1.5.0, owner decision 2026-11-07, rule C12) whatever its emphasis or
  scheme: the primary container fill (`--sf-primary-container`), the label
  and the icons in `--sf-on-primary-container`, and a second cue: an outline
  toggle's frame turns `--sf-primary` and its icons keep their outline weight
  (1.23.0, owner decision C439, R16 variant D); a ghost or link toggle keeps
  the border's width transparent, so the height of the size does not move,
  and its icons are filled (`FILL 1`): two cues, not colour alone,
  the same roles in both themes. Hover and press over it step the container;
  a tonal toggle (1.10.2, TB-3), whose resting plate is already the container,
  takes the container's pressed step when pressed (`--sf-primary-container-active`,
  20 % light / 32 % dark) so the fill differs from its unpressed plate, and
  hover and press over it lay the surface's state layer
  (`--sf-surface-state-hover` / `-active`) on that fill. A tonal on-surface
  toggle rests on the neutral fill, which the dark theme draws as a light
  tone, so the pressed container alone barely differs from it: pressed, it
  also carries the selected state's layer (`--sf-surface-state-select`, 8);
  hover over it takes the press layer (12) and press adds the hover layer
  (12 and 4). The label of a tonal, outline, ghost or link on-surface or
  secondary button keeps `--sf-on-surface` under the pointer in the dark
  theme (the light theme keeps `--sf-on-surface-hover` / `-active`): the
  stepped ink fell to 3.89:1 pressed on a popup. Secondary outline, surface,
  ghost and link labels step along the secondary's ladder under the pointer
  (`--sf-secondary-hover` / `-active`), as primary's do;
  focus draws the ring; disabled wears the disabled look and keeps the filled
  icon. `sf-button--pressed` draws the same look without `aria-pressed`
  (below). Both are public on a toggle: an `outline` or `ghost` button
  in the neutral scheme (decision C211 (1)), and a filled (`default`) button
  of any scheme (decision C309 (2)): a filled button pressed keeps its fill
  at the scheme's pressed step (`--sf-primary-active`,
  `--sf-on-surface-active`, `--sf-error-active`) with its own ink and a
  filled icon. A tonal button, or an outline or ghost in another scheme, is
  an action, not a toggle; do not write either on it.
  With the Loader's icon subset, give the icon of a pressed toggle
  `sf-icon--filled` too (the Smart button writes `filled` on its `sf-icon`):
  the subset holds the filled glyph only for an icon marked filled.
  `--sf-button-pressed-background-color` and `--sf-button-pressed-color`
  recolour the resting pressed look.
- A toggle whose label changes («В избранное» → «В избранном») does not carry
  `aria-pressed`: the label already says the state, and both at once read
  «В избранном, нажата». Write the class instead:

  ```html
  <button class="sf-button sf-button--outline sf-button--on-surface sf-button--size-1 sf-button--pressed" type="button">
    <i class="sf-icon" aria-hidden="true">star</i>
    <span class="sf-button-text-container">В избранном</span>
  </button>
  ```

  and swap the label and the class together in code. `sf-button` does it with
  `text-pressed`. The `active` class is the momentary press and the current
  item, not a toggle.

## Public axes

- emphasis: `sf-button--default`, `sf-button--tonal`,
  `sf-button--outline`, `sf-button--ghost`; `sf-button--plain` beside
  `sf-button--ghost` (1.22.0) is the ghost that never takes a plate;
  `sf-button--link` is the former name of `ghost` (decision C15), drawn the
  same until 2027-01-01 (journal `class-button-link-to-ghost`); the Smart
  `sf-button` writes both until then. `sf-button--surface` is deprecated
  (1.17.0, owner decision C116 (6)): write `sf-button--tonal
  sf-button--on-surface` instead -- the soft grey button. Until 2027-01-01 a
  surface button of any scheme but danger is drawn exactly as tonal
  on-surface, in every state; a danger surface keeps its former look (a
  faint neutral fill, a hairline edge, the error ink) until then;
- scheme: `primary` and `on-surface` for every emphasis.
  `sf-button--secondary` is deprecated (1.17.0, owner decision C116 (3)):
  write `sf-button--on-surface` instead. Until 2027-01-01 a secondary button
  is drawn exactly as the on-surface button of the same emphasis -- fill,
  edge, label, icons, hover, press, focus and disabled; before, default and
  tonal secondary had a secondary fill and the others a secondary label. The
  secondary colour stays in the core for badges, tabs and segments. Both
  former classes are noted once in `SF.deprecations` (journal
  `class-button-set-c116`). The shared check (`js/button-checks.js`, 1.18.0)
  also says the icon button's former looks (`sf-icon-button--surface`,
  `--link`) and its density classes (owner decision C213) once per button;
  see Icon Buttons;
- status: `sf-button--danger` for a destructive button, in every emphasis
  (decision C13: danger is what the control does, error is a message's
  status); `sf-button--error` is its former name on a button, the same rules,
  until 2027-01-01 (journal class-c13-control-error-to-danger). sf-button
  writes both, and calls `--link` the ghost appearance (C15). Only the danger
  outline has a coloured border (1.12.0, owner decision C118): the error role
  at the ink family's 64 step, 3.4:1 light and 5.1:1 dark on the page, the
  same red as its hover plate; the primary and on-surface outlines keep the
  shared grey `--sf-outline`, and a disabled danger outline greys as they do;
- on a place with its own ink (1.14.0, places states 2026-11-14) -- a strong
  coloured place (`bg-primary` ... `bg-error`, a strong alert bar), the duo
  gradient, glass (`sf-surface-media`) or an inverse place: the `outline`
  and `ghost` danger buttons write their label and icons in the place's ink
  in every state (the hue read 1.00:1 on a colour); the fill and the danger
  edge keep their hue. A filled `on-surface` button
  there is the place's ink with the place's accent label (`--sf-on-primary`:
  the place's colour, black on glass), not `--sf-on-surface-inverse`, which
  read 1.29:1 on the white. A card or a popup on such a place takes the
  theme's look back;
- size: `size-1\/3`, `size-1\/2`, `size-1`, `size-2`, `size-3`;
- density (deprecated, decision C27, until 2027-01-01; journal
  class-c27-button-spacing-to-height): the default, `spacing-compact`,
  `spacing-comfortable` or `spacing-spacious` (less, more and most side
  space). Write a height class instead; the constructor's `spacing` option
  is deprecated with them. Density moves the side
  padding only: a button of a size is as tall at every density as at every
  appearance (one height per size, 1.4.0). The older
  `tightness-low`, `tightness-high` and `tightness-highest` are the same steps
  under names that read backwards -- `low` is the least space -- and stay as
  compatibility names. Put one density class on a button; the constructor's
  `spacing` option wins over `tightness`, as on the Smart element;
- height (1.8.0, decision C27): the default, `sf-button--height-low`,
  `sf-button--height-high` or `sf-button--height-highest` -- the size's
  tightness step as the block padding, so the control stands at line height +
  2 x the step (size 1 on desktop 32 / 40 / 48 / 56), and the side padding grows
  by the same step less the default one; the constructor's option is `height`.
  Declared after the density classes: a button that carries both takes its
  sides from the height. The Smart `spacing` is deprecated in favour of it;
- radius: the normal control radius `--sf-radius--ui`, or the explicit
  `radius-square` and `radius-rounded` overrides;
- full width (1.9.0, owner decision C36): `sf-button--full-width` -- the
  control fills its container and its content stays in the middle, as
  sf-segmented's `full-width`; the constructor's option is `fullWidth`.
- one line with an ellipsis (1.20.0, owner decision C301 (2)):
  `sf-button--truncate` -- the label stays on one line and is cut at
  `--sf-button-max-width` or at the width the container gives, whichever is
  less; the icons and the keys keep their size. The Smart `sf-button` writes
  it for `overflow="truncate"` and shows the whole label in a tooltip while
  it is cut; a class button gives its own `title` or tooltip.
- a label wider than its button (1.24.0, owner decision of 2026-12-10, D + B):
  no class. A button the page makes narrower than its words -- a width of its
  own, an answer in half a row -- keeps a label that stands alone in the
  middle; the label gives up the button's side padding first, down to its own
  inset (`--sf-ui-<size>--text-space-x`, 8 at size 1), and a word still wider
  than that wraps inside itself onto the next line, the button taller by the
  line. Nothing is cut and no letter leaves the button. A phrase wraps between
  its words at the button's own inset, as before. A button as wide as its
  content, a row of buttons that does not fit, a label beside an icon or keys
  and `sf-button--truncate` are unchanged. A browser without `calc-size()`
  wraps the word at the button's own inset.
- `sf-button--hyphens` (1.25.0, owner decision of 2026-12-10, option B): the
  word wider than its button breaks with a hyphen. The Smart `sf-button`
  measures its label and writes the class only while that label stands alone,
  is not cut and its widest word is wider than the room the label has
  (`js/label-hyphens.js`); a class button may write it itself. The label then
  takes `hyphens: auto` (no piece under three letters) and keeps the room D
  gives it. The dictionary is the browser's for the language of the button or
  the page (`lang`); where the browser has none, the word breaks as above,
  without the sign. Only where the browser has `calc-size()` (the room rule
  of D): elsewhere (WebKit, Firefox today) the class is not written and the
  sheet draws no hyphens, so the label cannot shrink out of its button. Not on every label: hyphenation lowers a label's least
  size, so a row that does not fit would break its short words.
  Since 1.26.0 the measure and its watch are `core/js/word-break.js`
  (`breaksWord`, `createHyphenWatch`) and serve `sf-badge`, `sf-tag` and `sf-reference-link` too, which break a word
  this way with `overflow="wrap"`; nothing changes on a button.

`radius-default` is the control radius `--sf-radius--ui`, the same as no
radius class; it stays for the Smart `radius="default"` value. The utility
class of that name and the `--sf-radius-default` token were removed on
2026-11-02 (journal `token-radius-default`).

A split button (1.12.0, owner decision C119): `<span class="sf-button-split">`
holding an `.sf-button` (the label part, the action) and an `.sf-icon-button`
of the same size and height with `expand_more` (the arrow part, square, which
opens a menu: `aria-haspopup="menu"`, `aria-expanded`). They join as a button
group: inner corners square and a 1 px seam -- the page between two filled
parts, one shared border between two outlined ones; the focused part stands
above its neighbour. `sf-button-split--full-width` with a full-width label
part fills the row. The main (default primary) and the regular (outline) look
only. The Smart form is `sf-button` with `menu` and `split`.

Joined positions `segment-start`, `segment-middle` and `segment-end` square
the corners two neighbours share and draw one line at each join: the end edge
of the segment before it (a segment that follows another has no start edge).
An outline segment among others owns both of its joins, so a selected outline
segment is framed whole. Between filled segments the line is the label's ink
of the look at 24 % (1.22.5, owner remark VL-77): it reads alike on a light
and a dark fill, as the label does (about 1.5-2:1 on its fill in both themes);
a disabled segment draws it in the disabled ink. Ghost segments, buttons and
icon buttons alike, draw the group's outline (`--sf-outline`) around them.

Six emphases, each in an accent (`primary`) and a neutral (`on-surface`)
scheme:

- `default` — the one action a screen is about;
- `tonal` — an important action beside it: a tinted fill. `tonal primary`
  tints with the primary container role; `tonal secondary` is kept, but the
  secondary palette is close to neutral, so it reads almost like
  `tonal on-surface`;
- `outline` — a second weighted action such as Export, Filters or Back, in
  `on-surface` (decision C116); «Отмена» / Cancel is never outlined, it is the
  quiet `ghost on-surface`; `outline primary` is only the second call to
  action of a site's hero;
- `surface` — an action that needs its own plate on a coloured background or
  an image: a faint fill from the neutral alpha ramp and a hairline boundary,
  the same in both themes;
- `ghost` — the lightest action, in a table row, a card or next to text: no
  fill or edge until it is hovered.
- `plain`, written `sf-button--ghost sf-button--plain` (1.22.0; the sign-in
  screen's language, C381; the name of the icon
  button's look without a plate, `sf-icon-button--plain`, C201) — a quiet
  text tool beside text or fields that never takes a plate: no fill and no
  edge in any state, so hover, press, an open menu (`aria-expanded="true"`)
  and focus leave the background transparent. The label wears ghost's ink and
  steps; the state signal is the link's (C186, its form in a menu or a
  navigation): a line under the label at full ink under the pointer, on a
  press, while its menu is open and on keyboard focus, none at rest. The
  focus ring is every button's. The box is its content: no side padding and
  no outer space beside the label, so the first glyph or letter stands on the
  line the button is placed on; the control height of the size stays, the
  hit area and the row. An icon-only plain button keeps its square; for a
  glyph inside a field write `sf-icon-button--plain`. It is not a toggle
  (C211) and not a segment. Its label is a button label (medium, the
  size's text step); a recipe that wants the field label's role beside size
  2 fields (the sign-in screen) says so on the page.

  ```html
  <button class="sf-button sf-button--ghost sf-button--plain sf-button--on-surface sf-button--size-1" type="button" aria-haspopup="menu" aria-expanded="false">
    <i class="sf-icon" aria-hidden="true">translate</i>
    <span class="sf-button-text-container">Русский</span>
  </button>
  ```

`ghost` is the name of the look (decision C15, CB-01). `sf-button--link` is
its former name: the sheets draw it the same until 2027-01-01 (journal
`class-button-link-to-ghost`), and a page that writes it without
`sf-button--ghost` is noted once in `SF.deprecations` (a console line with
`data-sf-deprecations="warn"`). The Smart `sf-button`, `sf-segmented` and
`sf-alert` write both classes until then, so a selector that reached
`sf-button--link` still does; the constructor's `type: 'link'` draws ghost
the same way and is noted as the former option value. The earlier record
`class-button-ghost-to-link` (2026-10-09) went the other way and is history:
`sf-upgrade` neither reports nor rewrites an item a later record reverses.

## States and motion

Native `disabled` is the source of truth for an unavailable action. Loading
uses `loading sf-button-state-loading`, `aria-busy="true"` and native
`disabled`, so the same action cannot be triggered twice. A loading button
keeps its scheme colour (1.9.0, owner decision C36): the disabled look's rules
skip `sf-button-state-loading`, so the fill, the edge and the label are the
resting button's. One that is disabled as well adds the `disabled` class and
wears the disabled look; the constructor does that for `loading` with
`disabled`. Markup with the bare `loading` class and no state class keeps the
disabled look.

`sf-button--loading` is not the loading state: it only clears the fill of a
`default` button (primary, secondary or danger), so a page that draws its own
progress over the button sees through it. It draws no spinner, sets no
`aria-busy` and does not disable the button; for a button that waits, write
`loading sf-button-state-loading` as above. No script writes it.

`aria-disabled="true"` is disabled for the look as well (1.15.0, owner remark
2026-11-15 on the copy button): a button that keeps its focus while it cannot
act wears the disabled look, takes no hover or press fill and shows the arrow
cursor; it still takes focus and draws the ring, and the page decides what a
press does. Before, only native `disabled` and `.disabled` turned the states
off, so an `aria-disabled` button lit up on hover as a working one. In forced
colours it draws its frame, label, glyph and shortcut caps' text in
`GrayText`, as the browser draws a natively disabled button, so it does not
wear the ink of a live button beside it (1.25.1). A loading button keeps its
loading look (C36), as in every disabled-look rule: a loading `sf-button href`
says `aria-disabled` and still draws in its own ink, its label transparent
under the spinner. Disabled and loading, it takes the disabled ink, but its
label stays transparent under the spinner. Its focus ring stays the
system's focus colour (`Highlight`) in Chromium, as on a live button; Firefox
draws it in `GrayText`. `<sf-button aria-disabled="true">`
hands the attribute to its native button, so the element gets the same look.

A loading button shows the spinner, the Framework's one loading indicator, at
the size of its icon (simai/ui-source#10):

- with an icon, the spinner takes the place of the icon (the start icon, else
  the end one);
- without an icon, the spinner lies over the label: the label keeps its place,
  painted transparent, so the button keeps its width to the pixel and the
  label stays its accessible name. Reserving room beside the label was
  rejected: it would widen every resting button, or change a loading one by
  the icon and its gap;
- an icon-only button shows the spinner in place of its icon.

The spinner takes the label's ink (the disabled ink on a disabled button)
unless `--sf-loader--color` is set; its background ring is that ink at 16 %
(the fill family of the alpha scale, drawn whole, so it shows on a light
filled button in dark; since 1.9.2 it is the spinner's own ring, the button
sets only the colour; `--sf-spinner-track-color` wins),
and under `prefers-reduced-motion` it is a still arc. The constructor draws it;
in hand-written markup put it where the icon was, or before the label with the
`--overlay` class:

```html
<button type="button" class="sf-button sf-button--default sf-button--primary sf-button--size-1 loading sf-button-state-loading" disabled aria-busy="true">
  <span class="sf-loader-container sf-loader--infinite sf-button-spinner sf-button-spinner--overlay" data-infinite="true" aria-hidden="true"></span>
  <span class="sf-button-text-container">Save</span>
</button>
```

The moving stripes are no longer the loading look. `--sf-button-loading-stripe`
is no longer set; a page that sets it still gets still stripes in that colour
until 2026-12-01 (journal `token-button-loading-stripe`).

Pointer activation does not publish a focus ring. Keyboard navigation uses
the shared `:focus-visible` treatment, including a forced-colours fallback.

In forced colours (Windows High Contrast) the system paints every button's
fill the same, so a `default` or `tonal` button draws a one-pixel border in
`ButtonText` (`GrayText` when disabled) and stays distinguishable next to an
`outline` one. The border is inside the control height: the button does not
grow. Probe: `tests/browser/button-forced-colors-edge.browser.mjs`. A button
marked `aria-disabled="true"` draws in `GrayText` like a natively disabled one
(1.25.1). Probe: `tests/browser/button-aria-disabled-forced-colours.browser.mjs`.

Layout without the script (1.16.0, RG-B-53): the layout the component's
script gives the parts it builds (`json/*.utility.json`) is in the stylesheet
too, so markup a page writes draws the same without the script and where the
script never builds the part: `.sf-button`, `.sf-button .sf-icon`, `.sf-button .sf-button-text-container`. It stands in `@layer sf.base`, under
the utilities and the component rules, so a utility class on the element still
wins; a root a Smart element drew (a child of `[data-sf-started]`, or printed
`[data-sf-static]`) is left as it was. Generated by
`scripts/generate-utility-hint-layout.mjs` into
`scss/_css__utility_hint_layout.scss`.

The button set's former words and the toggle (1.17.0, owner decisions C116
(3), (6) and C211, 2026-11-16; RG-B-54, -55, -57, -58):

- `sf-button--secondary` draws as `sf-button--on-surface` and
  `sf-button--surface` (but danger) as `sf-button--tonal
  sf-button--on-surface`, in every state; both are noted in `SF.deprecations`
  and leave after 2027-01-01 (journal `class-button-set-c116`).
- The pressed look (`aria-pressed="true"` or `sf-button--pressed`, C12) is a
  toggle's: `outline` or `ghost` in `on-surface`, and since C309 (2)
  (2026-11-18) a filled `default` button of any scheme, drawn at its
  scheme's pressed step. A `tonal` button, or an outline or ghost in another
  scheme, keeps its own look under `aria-pressed`, and the runtime says once
  per button in the console that it is no toggle. A choice of one among several -- a view, a width, a theme --
  is not a set of toggles: write `sf-segmented` (the chosen segment takes a
  soft fill and keeps its regular icon).
- A button with an icon and no label (no `.sf-button-text-container`, or an
  empty one) is square, as `sf-icon-button` of the same size and height
  (size 1: 40 x 40 on desktop; it was 56 x 40): its side padding is its block
  padding, in the sheet, so the first frame is square. It needs `aria-label`;
  without one the runtime says so once in the console. While the words of the
  page's language are on their way (`SF_BOOT_CONFIG.languageWait`), a button a
  Smart element drew without its word yet is asked again after them (1.25.2).

**An open window's trigger (decision C440, remark R17).** A button whose
window or menu is open -- `aria-expanded="true"` on the button, written by
sf-popover, a menu button or the page -- wears its appearance's pressed look
(the press step it draws under a press) for as long as the window is open,
in every appearance; plain keeps its line under the label. `aria-expanded="false"` is the
rest look. No page class is needed to say which button owns the window.

**When to write plain (decision C458, the owner's rule of remark R39,
2026-11-29).** An icon or text button is `plain` when both hold: (a) it has
no background at rest, and (b) its hover fill would touch or overlap a
neighbour or its container's edge with no gap -- a row's «≡» handle, a
board card's «⋯» one pixel from the card's top, sf-settings' pin over its
row. A button with a gap of its own around it (the head's «Вид», a pager, a
drawer's close: 6-8 px) keeps its look with a plate. Tab items are not
buttons for this rule: they have their own underline look.
